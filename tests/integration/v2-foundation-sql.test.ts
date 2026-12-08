/**
 * TEKA V2 Phase 02 (migration 0024, schema teka_v2) on a disposable PostgreSQL 17 database, real roles,
 * the real reviewed migrations. ONE database for the whole file, in this order:
 * - baseline: every migration up to 0023, then V1 family data written as the runtime role would;
 * - legacy rollback compatibility: a broken migration after 0024 leaves the exact 0023 state; 0024
 *   alone applies, then is a no-op; every V1 row, the whole public catalog (tables, columns, ACLs,
 *   constraints, functions, triggers, policies, memberships) and the readiness marker are unchanged;
 *   DROP SCHEMA teka_v2 CASCADE (rolled back) restores the exact 0023 public catalog;
 * - Drizzle parity: every table, column (type, NOT NULL, default), key, check and index of the SQL is
 *   the one declared in src/server/db/schema/v2.ts (the generated snapshot is checked by
 *   `drizzle-kit generate`, see docs/v2-phase02/STORAGE.md);
 * - seed repeat and the dynamic grade registry (a new grade is a row, never a schema change);
 * - SQL-boundary integrity: composite FKs (grade, year, household), bounded JSON, bound digests,
 *   immutable versions, draft-only writes, the one-way publication, its audit and pointer;
 * - roles and RLS as the restricted runtime role teka_app: no content DML, default-deny toggles,
 *   published reads, staff draft reads through the existing editorial MFA probe only, and the child
 *   sidecar through public.child_profile's own row-level security (archived / revoked /
 *   cross-household / no context refused), V1 deletion paths unchanged.
 * The labelled superuser fixture (t.fixtureHandle) only ARRANGES V1 states and READS ground truth;
 * no authorisation assertion runs as it.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { V2_TABLES } from "@/server/db/schema/v2";
import { EXPECTED_SCHEMA_RELEASE } from "@/server/health";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { failsWith, fictional, inTx, rawAdult, rawSession, rowCount, rows, type Ids } from "./helpers/rls";
import { createTestDb, type TestDb } from "./helpers/test-db";

type Journal = { version: string; dialect: string; entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] };
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as Journal;
const V2_IDX = journal.entries.findIndex((e) => e.tag === "0024_v2_foundations");
const ALL = journal.entries.length;
const scratch: string[] = [];

/** A temporary copy of the first `count` reviewed migrations, optionally plus a broken one (the migrations.test.ts pattern). */
function folderWith(count: number, broken?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "teka-v2-mig-"));
  scratch.push(dir);
  mkdirSync(path.join(dir, "meta"));
  const entries = journal.entries.slice(0, count);
  for (const e of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), path.join(dir, `${e.tag}.sql`));
  if (broken) {
    const last = journal.entries[journal.entries.length - 1]!;
    entries.push({ idx: entries.length, version: "7", when: last.when + 1000, tag: "9999_broken_for_test", breakpoints: true });
    writeFileSync(path.join(dir, "9999_broken_for_test.sql"), broken);
  }
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  return dir;
}
const BROKEN = "CREATE TABLE public.teka_should_not_exist (id int);\n--> statement-breakpoint\nSELECT 1 / 0;";

let t: TestDb;
let app: pg.Client;
let mig: pg.Client;
let ownerA: Ids;
let ownerB: Ids;
let care: Ids;
let hidA: string;
let hidB: string;
let childA: string;
let childB: string;
let careMembership: string;

const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(c: pg.Client | pg.Pool | pg.PoolClient, statement: string, params: unknown[] = []) => (await c.query<T>(statement, params)).rows;
const fx = <T extends pg.QueryResultRow = Record<string, unknown>>(statement: string, params: unknown[] = []) => q<T>(t.fixtureHandle().pool, statement, params);

/** The whole public catalog (role-independent catalog reads, run on the given connection). */
async function publicCatalog(c: pg.Client | pg.Pool | pg.PoolClient): Promise<Record<string, string>> {
  const one = async (s: string) => JSON.stringify(await q(c, s));
  return {
    relations: await one(
      "select c.relname as n, c.relkind::text as k, c.relacl::text as acl, c.relrowsecurity as r, c.relforcerowsecurity as f, pg_get_userbyid(c.relowner) as o from pg_class c where c.relnamespace = 'public'::regnamespace order by 1, 2",
    ),
    columns: await one(
      "select c.relname || '.' || a.attname as c, format_type(a.atttypid, a.atttypmod) as t, a.attnotnull as nn, a.attacl::text as acl, pg_get_expr(d.adbin, d.adrelid) as def from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped order by 1",
    ),
    constraints: await one("select conrelid::regclass::text as t, conname as n, pg_get_constraintdef(oid) as d from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2"),
    functions: await one(
      "select p.oid::regprocedure::text as sig, md5(pg_get_functiondef(p.oid)) as d, p.proacl::text as acl, pg_get_userbyid(p.proowner) as o, p.prosecdef as sd, p.proconfig::text as cfg from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1",
    ),
    triggers: await one(
      "select tg.tgrelid::regclass::text as t, tg.tgname as g, pg_get_triggerdef(tg.oid) as d, tg.tgenabled::text as e from pg_trigger tg join pg_class c on c.oid = tg.tgrelid where c.relnamespace = 'public'::regnamespace and not tg.tgisinternal order by 1, 2",
    ),
    policies: await one("select tablename, policyname, permissive, roles::text as roles, cmd, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2"),
    schema: await one("select nspacl::text as acl, pg_get_userbyid(nspowner) as o from pg_namespace where nspname = 'public'"),
    memberships: await one(
      "select r.rolname as r, m.rolname as m, am.inherit_option as i, am.set_option as s from pg_auth_members am join pg_roles r on r.oid = am.roleid join pg_roles m on m.oid = am.member where r.rolname like 'teka\\_%' or m.rolname like 'teka\\_%' order by 1, 2",
    ),
  };
}

/**
 * Phase 07-C: migration 0029 is the first V2 migration that changes public (four Superadmin security functions and the
 * migrator's EXECUTE on teka_ctx_user()). That exact delta is removed IN A ROLLED-BACK TRANSACTION before comparing with
 * the 0023 catalog (what docs/v2-phase07c/security/rollback-0029.sql does; tests/integration/security-0029-rollback.test.ts
 * proves the delta is exactly this). Everything else in public must still be byte-identical.
 */
const DROP_0029_DELTA = [
  "drop function public.teka_admin_audit_page(bigint, integer, text, text, timestamptz, timestamptz, text), public.teka_admin_revoke_staff_grant(uuid, text, text), public.teka_admin_staff_grants(boolean), public.teka_admin_actor()",
  "set local role teka_authz",
  "revoke execute on function public.teka_ctx_user() from teka_migrator",
  "reset role",
];
async function without0029Delta(c: pg.Client | pg.PoolClient): Promise<void> {
  if ((await q<{ x: string | null }>(c, "select to_regprocedure('public.teka_admin_actor()')::text as x"))[0]!.x === null) return;
  for (const s of DROP_0029_DELTA) await c.query(s);
}
async function publicCatalogBefore0029(pool: pg.Pool): Promise<Record<string, string>> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await without0029Delta(c);
    return await publicCatalog(c);
  } finally {
    await c.query("rollback").catch(() => undefined);
    c.release();
  }
}

/** Every V1 row (md5 per public table, superuser fixture), the journal length and the public catalog (0029 delta removed). */
async function legacyState(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const { n } of await fx<{ n: string }>("select tablename as n from pg_tables where schemaname = 'public' order by 1")) {
    if (!/^[a-z_0-9]+$/.test(n)) throw new Error("unexpected table name");
    out[`rows:${n}`] = (await fx<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${n} x`))[0]!.h;
  }
  out["journal"] = String((await fx<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n);
  out["teka_v2"] = String((await fx<{ x: string | null }>("select to_regnamespace('teka_v2')::text as x"))[0]!.x);
  Object.assign(out, await publicCatalogBefore0029(t.fixtureHandle().pool));
  return out;
}

/** An MFA staff actor (password_totp, staff_absolute, verified factor) holding `roles`, at SQL level. */
async function staffActor(label: string, roles: ("pedagogical_admin" | "editorial_owner" | "superadmin")[]): Promise<Ids> {
  const a = await rawAdult(app, fictional(label));
  await inTx(app, null, async () => {
    await app.query("insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('s', 'c', $1, true)", [a.userId]);
    await app.query("update auth_user set two_factor_enabled = true where id = $1", [a.userId]);
  });
  for (const r of roles) {
    await mig.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, $2, 'local-test-operator', 'V2 Phase 02 SQL test (fixture)')", [a.userId, r]);
  }
  // A grant bumps the security epoch and deletes older sessions (0008): the staff session is issued last.
  const sessionId = await rawSession(app, a.userId, "1 hour", { assurance: "password_totp", lifetime: "staff_absolute" });
  return { userId: a.userId, sessionId };
}

/** A calendar version passing the V2 calendar contract: since 0027 a daily assignment must fall on a learning day of it. */
const SETTINGS = JSON.stringify({
  schema: "teka-v2-calendar/1",
  id: "drc-2026-27",
  version: 1,
  jurisdiction: "CD",
  academicYear: "2026-2027",
  range: { start: "2026-09-01", end: "2027-07-02" },
  eligibleWeekdays: [1, 2, 3, 4, 5],
  defaultVacationPolicy: "recommend",
  jurisdictionTimeZones: ["Africa/Kinshasa"],
  provenance: { referenceTable: "content/v2/foundations/fixture-calendar.csv", note: "FICTIF : calendrier de test, aucune donnée réelle." },
  holidays: [{ kind: "statutory", date: "2026-12-25", key: "noel" }],
  vacations: [],
});
const content = (title: string) => JSON.stringify({ schema: "teka-lesson/2", title, activities: [{ kind: "observe", prompt: "[FICTIF] Observer" }] });
const sha = (hex: string) => hex.repeat(64).slice(0, 64);

type Built = { objectiveVersion: string; calendarVersion: string; mediaVersion: string; lessonVersion: string };

/** A small but complete draft release, written as the migrator (the only content writer). */
async function buildRelease(rel: string, o: { grade: string; vno: number; lesson: string; objective: string; asset: string; profile: string; digest: string; date: string }): Promise<Built> {
  return inTx(mig, null, async () => {
    await mig.query("select teka_v2.create_draft_release($1, '2026-2027', $2)", [rel, `Brouillon ${rel}`]);
    const src = `SRC.${rel}`;
    const ref = `REF.${rel}`;
    await mig.query("insert into teka_v2.source_edition (id, release_id, title, publisher, uri) values ($1, $2, 'Programme du cycle 1', 'MEN', 'https://eduscol.education.gouv.fr/')", [src, rel]);
    await mig.query("insert into teka_v2.source_reference (id, release_id, source_edition_id, locator) values ($1, $2, $3, 'pp. 7-8')", [ref, rel, src]);
    await mig.query("insert into teka_v2.objective (id, grade_code) values ($1, $2) on conflict do nothing", [o.objective, o.grade]);
    const ov = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, source_reference_id, family, statement) values ($1, $2, $3, $4, $5, 'LAN.VOC', 'identify familiar object and action words') returning id::text",
        [o.objective, o.grade, o.vno, rel, ref],
      )
    )[0]!.id;
    await mig.query(
      "insert into teka_v2.progression_step (release_id, academic_year_id, year_start, year_end, grade_code, month, role, objective_version_id, position) select r.id, r.academic_year_id, r.year_start, r.year_end, $2::text, '2026-09', 'introduce', $3::uuid, 1 from teka_v2.curriculum_release r where r.id = $1",
      [rel, o.grade, ov],
    );
    await mig.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, '2026-2027', 'Calendrier RDC 2026-2027') on conflict do nothing", [o.profile]);
    const cv = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256) select $1::text, $2::integer, r.id, r.academic_year_id, r.year_start, r.year_end, r.year_start, $4::jsonb, public.teka_jsonb_sha256($4::jsonb) from teka_v2.curriculum_release r where r.id = $3 returning id::text",
        [o.profile, o.vno, rel, SETTINGS],
      )
    )[0]!.id;
    await mig.query("insert into teka_v2.media_asset (id) values ($1) on conflict do nothing", [o.asset]);
    const mv = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.media_asset_version (asset_id, version_no, release_id, sha256, media_type, byte_size, width, height, metadata) values ($1, $2, $3, $4, 'image/png', 2048, 640, 480, '{\"altFr\":\"[FICTIF] Un ballon\"}'::jsonb) returning id::text",
        [o.asset, o.vno, rel, sha(o.digest)],
      )
    )[0]!.id;
    await mig.query("insert into teka_v2.lesson (id, grade_code) values ($1, $2) on conflict do nothing", [o.lesson, o.grade]);
    const lv = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ($1, $2, $3, $4, 'teka-lesson-template/1', 'teka-lesson/2', $5::jsonb, public.teka_jsonb_sha256($5::jsonb)) returning id::text",
        [o.lesson, o.grade, o.vno, rel, content(`[FICTIF] ${o.lesson} v${o.vno}`)],
      )
    )[0]!.id;
    await mig.query("insert into teka_v2.lesson_media (lesson_version_id, release_id, slot, media_version_id) values ($1, $2, 'cover', $3)", [lv, rel, mv]);
    await mig.query(ASSIGN, [rel, cv, o.grade, o.date, lv]);
    return { objectiveVersion: ov, calendarVersion: cv, mediaVersion: mv, lessonVersion: lv };
  });
}

/** An assignment insert, as the migrator (parameters: release, calendar version, grade, date, lesson version). */
const ASSIGN =
  "insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, lesson_version_id) select $1::text, c.id, c.academic_year_id, c.year_start, c.year_end, $3::text, $4::date, $5::uuid from teka_v2.calendar_profile_version c where c.id = $2::uuid";
/**
 * A V2 enrolment as the runtime role (parameters: household, child, grade, calendar version, created_by). VALUES, not
 * INSERT ... SELECT from the RLS-filtered calendar table: an invisible calendar version must be REFUSED, not skipped.
 */
const ENROL =
  "insert into teka_v2.child_grade_enrollment (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, created_by_user_id) values ($1, $2, $3, $4, '2026-2027', '2026-09-01', '2027-07-02', $5) returning id::text";
/** Codepoint order (independent of the database collation). */
const sorted = (xs: string[]) => [...xs].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
const toggle = (col: "published_read" | "staff_draft_read" | "family_enrollment_write", on: boolean) =>
  mig.query(`update teka_v2.runtime_toggle set ${col} = $1 where id = 1`, [on]);

let A: Built;
let B: Built;
let ped: Ids;
let superadmin: Ids;
let enrolA: string;

beforeAll(async () => {
  expect(V2_IDX).toBe(24);
  t = await createTestDb("v2found", { migrate: false });
  expect(await runMigrations(t.migratorUrl, folderWith(V2_IDX))).toEqual({ applied: V2_IDX, total: V2_IDX });
  app = new pg.Client({ connectionString: t.appUrl });
  await app.connect();
  mig = new pg.Client({ connectionString: t.migratorUrl });
  await mig.connect();
  // V1 family data at 0023, written as the runtime role could.
  // Address labels are lowercase: auth_user_email_lowercase (0000) refuses any uppercase letter.
  ownerA = await rawAdult(app, fictional("v2.owner-a"));
  ownerB = await rawAdult(app, fictional("v2.owner-b"));
  care = await rawAdult(app, fictional("v2.care"));
  hidA = crypto.randomUUID();
  hidB = crypto.randomUUID();
  childA = crypto.randomUUID();
  childB = crypto.randomUUID();
  for (const [o, hid, child, name] of [
    [ownerA, hidA, childA, "Ama"],
    [ownerB, hidB, childB, "Lina"],
  ] as const) {
    await inTx(app, o, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer V2', $2)", [hid, o.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, $3, $4)", [child, hid, name, o.userId]);
      await app.query(
        "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, '2026-2027', '2026-09-01', '2027-07-02', 'PS', $3)",
        [hid, child, o.userId],
      );
    });
  }
  // A granted caregiver of household A (arranged by the labelled fixture, as tests/integration/helpers/scenario.ts).
  careMembership = (await fx<{ id: string }>("insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver') returning id::text as id", [hidA, care.userId]))[0]!.id;
  await fx("insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, 'read', $4)", [hidA, careMembership, childA, ownerA.userId]);
}, 600_000);

afterAll(async () => {
  await app?.end();
  await mig?.end();
  await t?.drop();
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

describe("legacy compatibility: 0023 baseline -> 0024 (additive), rollback evidence", () => {
  let before: Record<string, string>;
  let catalogBefore: Record<string, string>;

  it("a broken migration after 0024 leaves the exact 0023 state (no teka_v2, rows, catalog, journal)", async () => {
    before = await legacyState();
    catalogBefore = await publicCatalog(mig);
    expect(before.journal).toBe(String(V2_IDX));
    expect(before.teka_v2).toBe("null");
    await expect(runMigrations(t.migratorUrl, folderWith(V2_IDX + 1, BROKEN))).rejects.toThrow();
    expect(await legacyState()).toEqual(before);
  });

  it("0024 alone applies, then is a no-op; every V1 row and the whole public catalog are byte-identical; the readiness marker stays 0023", async () => {
    expect(await runMigrations(t.migratorUrl, folderWith(V2_IDX + 1))).toEqual({ applied: 1, total: V2_IDX + 1 });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - (V2_IDX + 1), total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    const after = await legacyState();
    expect({ ...after, journal: before.journal, teka_v2: before.teka_v2 }).toEqual(before);
    expect([after.journal, after.teka_v2]).toEqual([String(ALL), "teka_v2"]);
    // The runtime readiness facts the 0023 application checks (src/server/health.ts) are unchanged.
    expect((await q<{ r: string }>(app, "select public.teka_schema_release() as r"))[0]!.r).toBe(EXPECTED_SCHEMA_RELEASE);
    expect(EXPECTED_SCHEMA_RELEASE).toBe("0023_production_purpose");
    // The V1 owner still reads exactly its own child through the runtime role with a valid context, nothing without one.
    expect((await rows<{ id: string }>(app, ownerA, "select id::text from child_profile")).map((r) => r.id)).toEqual([childA]);
    expect(await rows(app, null, "select id from child_profile")).toEqual([]);
  });

  it("rollback compatibility: DROP SCHEMA teka_v2 CASCADE (rolled back) restores the exact 0023 public catalog; nothing in public depends on teka_v2", async () => {
    await mig.query("begin");
    try {
      await mig.query("drop schema teka_v2 cascade");
      await without0029Delta(mig);
      expect(await publicCatalog(mig)).toEqual(catalogBefore);
    } finally {
      await mig.query("rollback");
    }
    expect((await q<{ x: string }>(mig, "select to_regnamespace('teka_v2')::text as x"))[0]!.x).toBe("teka_v2");
  });

  it("the only public-side catalog effect is the pair of INTERNAL RI triggers of the sidecar foreign key on public.child_profile", async () => {
    // Every trigger on a public table that belongs to a teka_v2 constraint: the RI action triggers of the one sidecar FK.
    expect(
      await q(
        mig,
        "select c.conname::text as n, tg.tgisinternal as internal, count(*)::int as k from pg_trigger tg join pg_constraint c on c.oid = tg.tgconstraint join pg_class r on r.oid = tg.tgrelid where r.relnamespace = 'public'::regnamespace and c.connamespace = 'teka_v2'::regnamespace group by 1, 2",
      ),
    ).toEqual([{ n: "child_grade_enrollment_child_household_fk", internal: true, k: 2 }]);
    // ... and no teka_v2 object is referenced by any public object (policies, functions, views): see the DROP SCHEMA test above.
  });
});

describe("Drizzle parity: src/server/db/schema/v2.ts is the SQL of 0024", () => {
  const fkAction: Record<string, string> = { r: "restrict", c: "cascade", a: "no action", n: "set null", d: "set default" };

  it("the same 22 tables, in schema teka_v2", async () => {
    const declared = V2_TABLES.map((x) => getTableConfig(x)).map((c) => `${c.schema}.${c.name}`);
    const actual = (await q<{ n: string }>(mig, "select 'teka_v2.' || c.relname as n from pg_class c where c.relnamespace = 'teka_v2'::regnamespace and c.relkind = 'r'")).map((r) => r.n);
    expect(sorted(declared)).toEqual(sorted(actual));
    expect(actual).toHaveLength(22);
  });

  it("columns (order, type, NOT NULL, default presence), keys, foreign keys (columns, target, delete action), checks and indexes", async () => {
    for (const table of V2_TABLES) {
      const cfg = getTableConfig(table);
      const rel = `teka_v2.${cfg.name}`;
      const cols = await q(
        mig,
        "select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as nn, d.adbin is not null as def from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum",
        [rel],
      );
      expect([rel, cols]).toEqual([rel, cfg.columns.map((c) => ({ name: c.name, type: c.getSQLType(), nn: c.notNull, def: c.hasDefault }))]);
      const cons = await q<{ n: string; k: string }>(mig, "select conname::text as n, contype::text as k from pg_constraint where conrelid = $1::regclass and contype in ('p', 'f', 'u', 'c')", [rel]);
      const by = (k: string) => sorted(cons.filter((c) => c.k === k).map((c) => c.n));
      expect([rel, by("p")]).toEqual([rel, cfg.primaryKeys.length ? cfg.primaryKeys.map((p) => p.getName()) : [`${cfg.name}_pkey`]]);
      expect([rel, by("u")]).toEqual([rel, sorted(cfg.uniqueConstraints.map((u) => u.getName()!))]);
      expect([rel, by("c")]).toEqual([rel, sorted(cfg.checks.map((c) => c.name))]);
      const fks = await q(
        mig,
        `select c.conname::text as name,
                (select array_agg(a.attname::text order by k.i) from unnest(c.conkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n) as cols,
                (select n.nspname || '.' || r.relname from pg_class r join pg_namespace n on n.oid = r.relnamespace where r.oid = c.confrelid) as ref,
                (select array_agg(a.attname::text order by k.i) from unnest(c.confkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n) as refcols,
                c.confdeltype::text as del
           from pg_constraint c where c.conrelid = $1::regclass and c.contype = 'f'`,
        [rel],
      );
      fks.sort((x, y) => (String(x.name) < String(y.name) ? -1 : 1));
      const expectedFks = cfg.foreignKeys
        .map((f) => {
          const r = f.reference();
          const target = getTableConfig(r.foreignTable);
          return {
            name: f.getName(),
            cols: r.columns.map((c) => c.name),
            ref: `${target.schema ?? "public"}.${target.name}`,
            refcols: r.foreignColumns.map((c) => c.name),
            del: f.onDelete ?? "no action",
          };
        })
        .sort((x, y) => (x.name < y.name ? -1 : 1));
      expect([rel, fks.map((f) => ({ ...f, del: fkAction[f.del as string] }))]).toEqual([rel, expectedFks]);
      const idx = await q<{ n: string; u: boolean }>(
        mig,
        "select i.relname::text as n, x.indisunique as u from pg_index x join pg_class i on i.oid = x.indexrelid where x.indrelid = $1::regclass and not exists (select 1 from pg_constraint c where c.conrelid = x.indrelid and c.conindid = x.indexrelid)",
        [rel],
      );
      idx.sort((x, y) => (x.n < y.n ? -1 : 1));
      expect([rel, idx]).toEqual([rel, cfg.indexes.map((i) => ({ n: i.config.name!, u: i.config.unique })).sort((x, y) => (x.n < y.n ? -1 : 1))]);
    }
  });
});

describe("seed, seed repeat and the dynamic grade registry", () => {
  it("seeds PS / MS / GS, the 2026-2027 year and an all-deny toggle row; ensure_grade and create_draft_release are idempotent and never overwrite", async () => {
    expect(await q(mig, "select code, display_name, sort_order, active from teka_v2.grade order by sort_order")).toEqual([
      { code: "PS", display_name: "Petite section", sort_order: 10, active: true },
      { code: "MS", display_name: "Moyenne section", sort_order: 20, active: true },
      { code: "GS", display_name: "Grande section", sort_order: 30, active: true },
    ]);
    expect(await q(mig, "select id, start_date::text as s, end_date::text as e from teka_v2.academic_year")).toEqual([{ id: "2026-2027", s: "2026-09-01", e: "2027-07-02" }]);
    expect(await q(mig, "select id, published_read, staff_draft_read, family_enrollment_write from teka_v2.runtime_toggle")).toEqual([
      { id: 1, published_read: false, staff_draft_read: false, family_enrollment_write: false },
    ]);
    const grades = await q(mig, "select code, created_at::text as c from teka_v2.grade order by code");
    expect(
      (await q<{ a: string; b: string; c: string }>(mig, "select teka_v2.ensure_grade('PS', 'Petite section', 10) as a, teka_v2.ensure_grade('MS', 'Moyenne section', 20) as b, teka_v2.ensure_grade('GS', 'Grande section', 30) as c"))[0],
    ).toEqual({ a: "unchanged", b: "unchanged", c: "unchanged" });
    expect(await q(mig, "select code, created_at::text as c from teka_v2.grade order by code")).toEqual(grades);
    expect(await failsWith(mig, null, "select teka_v2.ensure_grade('MS', 'Moyenne Section', 20)")).toBe("23514");
    expect(await failsWith(mig, null, "select teka_v2.ensure_grade('ms', 'minuscule', 50)")).toBe("23514");
    expect((await q<{ r: string }>(mig, "select teka_v2.create_draft_release('r-2026-z', '2026-2027', 'Brouillon z') as r"))[0]!.r).toBe("created");
    expect((await q<{ r: string }>(mig, "select teka_v2.create_draft_release('r-2026-z', '2026-2027', 'Brouillon z') as r"))[0]!.r).toBe("unchanged");
    expect(await failsWith(mig, null, "select teka_v2.create_draft_release('r-2026-z', '2026-2027', 'Autre libellé')")).toBe("23514");
    expect(await failsWith(mig, null, "select teka_v2.create_draft_release('r-2027-x', '2027-2028', 'Année inconnue')")).toBe("23514");
    expect(await q(mig, "select kind, digest from teka_v2.release_event where release_id = 'r-2026-z'")).toEqual([{ kind: "created", digest: null }]);
  });

  it("a grade code is permanent (no rename, no delete); its display facts and active flag may change; TRUNCATE is refused", async () => {
    expect(await failsWith(mig, null, "update teka_v2.grade set code = 'PX' where code = 'PS'")).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.grade where code = 'MS'")).toBe("23514");
    expect(await failsWith(mig, null, "truncate teka_v2.grade cascade")).toBe("23514");
    await inTx(mig, null, () => mig.query("update teka_v2.grade set active = false where code = 'MS'"));
    await inTx(mig, null, () => mig.query("update teka_v2.grade set active = true where code = 'MS'"));
    expect(await failsWith(mig, null, "insert into teka_v2.runtime_toggle (id) values (2)")).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.runtime_toggle")).toBe("23514");
  });
});

describe("SQL-boundary integrity on a draft release, then the one-way publication", () => {
  beforeAll(async () => {
    A = await buildRelease("r-2026-a", { grade: "PS", vno: 1, lesson: "TK-L-PS-0001", objective: "LAN.VOC.PS.01", asset: "TK-M-0001", profile: "drc-2026-27", digest: "a1", date: "2026-09-01" });
  });

  it("grade, year and household integrity by composite foreign keys; dates and months inside the academic year", async () => {
    const z = "r-2026-a";
    // A lesson of an unknown grade; a version whose grade is not its lesson's; an assignment whose grade is not its lesson's.
    expect(await failsWith(mig, null, "insert into teka_v2.lesson (id, grade_code) values ('TK-L-XX-0001', 'XX')")).toBe("23503");
    // A fresh PS lesson with no version anywhere: no (lesson, release) or (lesson, version_no) key can be hit first,
    // so the (lesson_id, grade_code) composite foreign key is the only violation of the GS version below.
    await inTx(mig, null, () => mig.query("insert into teka_v2.lesson (id, grade_code) values ('TK-L-PS-0090', 'PS')"));
    expect(
      await failsWith(
        mig,
        null,
        "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ('TK-L-PS-0090', 'GS', 1, $1, 'teka-lesson-template/1', 'teka-lesson/2', $2::jsonb, public.teka_jsonb_sha256($2::jsonb))",
        [z, content("x")],
      ),
    ).toBe("23503");
    expect(await failsWith(mig, null, ASSIGN, [z, A.calendarVersion, "GS", "2026-09-02", A.lessonVersion])).toBe("23503");
    // Dates outside the year, and an assignment that states other year bounds than its calendar version's.
    expect(await failsWith(mig, null, ASSIGN, [z, A.calendarVersion, "PS", "2027-08-02", A.lessonVersion])).toBe("23514");
    expect(await failsWith(mig, null, ASSIGN, [z, A.calendarVersion, "PS", "2026-08-31", A.lessonVersion])).toBe("23514");
    expect(
      await failsWith(
        mig,
        null,
        "insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, lesson_version_id) values ($1, $2, '2026-2027', '2026-09-02', '2027-07-02', 'PS', '2026-09-03', $3)",
        [z, A.calendarVersion, A.lessonVersion],
      ),
    ).toBe("23503");
    expect(await failsWith(mig, null, ASSIGN, [z, A.calendarVersion, "PS", "2026-09-01", A.lessonVersion])).toBe("23505"); // same (calendar, grade, date, slot) twice
    const step = (month: string, grade: string) =>
      failsWith(
        mig,
        null,
        "insert into teka_v2.progression_step (release_id, academic_year_id, year_start, year_end, grade_code, month, role, objective_version_id, position) select r.id, r.academic_year_id, r.year_start, r.year_end, $2::text, $3::text, 'practice', $4::uuid, 7 from teka_v2.curriculum_release r where r.id = $1",
        [z, grade, month, A.objectiveVersion],
      );
    expect(await step("2027-08", "PS")).toBe("23514");
    expect(await step("2026-13", "PS")).toBe("23514");
    expect(await step("2026-08", "PS")).toBe("23514");
    expect(await step("2026-10", "GS")).toBe("23503"); // the objective is a PS objective
    expect(
      await failsWith(mig, null, "insert into teka_v2.objective_prerequisite (release_id, objective_version_id, prerequisite_version_id) values ($1, $2, $2)", [z, A.objectiveVersion]),
    ).toBe("23514");
  });

  it("bounded JSON, refs formats and digests bound at insert; versions immutable; draft rows deletable only while draft", async () => {
    const z = "r-2026-a";
    // Each case has its own version_no, so a case that wrongly passed could not turn the next one into a 23505.
    const cal = (vno: number, settings: string, digest: string | null) =>
      failsWith(
        mig,
        null,
        "insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256) select 'drc-2026-27', $4::integer, r.id, r.academic_year_id, r.year_start, r.year_end, r.year_start, $2::jsonb, coalesce($3::text, public.teka_jsonb_sha256($2::jsonb)) from teka_v2.curriculum_release r where r.id = $1",
        [z, settings, digest, vno],
      );
    expect(await cal(11, "[]", null)).toBe("23514");
    expect(await cal(12, JSON.stringify({ holidays: [] }), null)).toBe("23514"); // schema member missing
    expect(await cal(13, JSON.stringify({ schema: null, holidays: [] }), null)).toBe("23514"); // schema member JSON null
    expect(await cal(14, JSON.stringify({ schema: 1, holidays: [] }), null)).toBe("23514"); // schema member not a string
    expect(await cal(15, JSON.stringify({ schema: "teka-calendar-settings/1", pad: "x".repeat(70_000) }), null)).toBe("23514");
    expect(await cal(16, SETTINGS, sha("0"))).toBe("23514"); // digest not the JSON's
    // The release already holds its one legitimate calendar version (buildRelease, version_no 1): only the rows under test count.
    expect(await q(mig, "select count(*)::int as n from teka_v2.calendar_profile_version where profile_id = 'drc-2026-27' and version_no between 11 and 16")).toEqual([{ n: 0 }]);
    const lv = (lesson: string, template: string, body: string, digest: string | null) =>
      failsWith(
        mig,
        null,
        "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ($1, 'PS', 9, $2, $3, 'teka-lesson/2', $4::jsonb, coalesce($5::text, public.teka_jsonb_sha256($4::jsonb)))",
        [lesson, z, template, body, digest],
      );
    expect(await lv("TK-L-PS-0001", "Template Libre", content("x"), null)).toBe("23514");
    expect(await lv("TK-L-PS-0001", "teka-lesson-template/1", content("x"), sha("f"))).toBe("23514");
    expect(await lv("TK-L-PS-0001", "teka-lesson-template/1", JSON.stringify({ pad: "y".repeat(270_000) }), null)).toBe("23514");
    expect(await failsWith(mig, null, "update teka_v2.lesson_version set template_ref = 'teka-lesson-template/2' where id = $1", [A.lessonVersion])).toBe("23514");
    expect(await failsWith(mig, null, "update teka_v2.lesson set grade_code = 'GS' where id = 'TK-L-PS-0001'")).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.lesson_version where id = $1", [A.lessonVersion])).toBe("23503"); // still referenced
    expect(await failsWith(mig, null, "truncate teka_v2.daily_assignment")).toBe("23514");
    // An unreferenced draft row can be removed while the release is a draft.
    const extra = await inTx(mig, null, async () =>
      (
        await q<{ id: string }>(
          mig,
          "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ('TK-L-PS-0001', 'PS', 2, 'r-2026-z', 'teka-lesson-template/1', 'teka-lesson/2', $1::jsonb, public.teka_jsonb_sha256($1::jsonb)) returning id::text",
          [content("draft extra")],
        )
      )[0]!.id,
    );
    expect(await inTx(mig, null, async () => (await mig.query("delete from teka_v2.lesson_version where id = $1", [extra])).rowCount)).toBe(1);
  });

  it("publication: refused while a used media version is unapproved; then publishes once with a digest, an audit event and the pointer; the release is then frozen", async () => {
    expect(await failsWith(mig, null, "select teka_v2.publish_release('r-2026-a')")).toBe("23514");
    // The release itself only changes through publish_release (no direct update, insert as published, delete).
    expect(await failsWith(mig, null, "update teka_v2.curriculum_release set status = 'published', published_at = now() where id = 'r-2026-a'")).toBe("23514");
    expect(await failsWith(mig, null, "select set_config('teka_v2.publishing', 'r-2026-z', true); update teka_v2.curriculum_release set label = 'x' where id = 'r-2026-z'")).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.curriculum_release where id = 'r-2026-z'")).toBe("23514");
    expect(
      await failsWith(mig, null, "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label, status, published_at) values ('r-2026-p', '2026-2027', '2026-09-01', '2027-07-02', 'x', 'published', now())"),
    ).toBe("23514");
    expect(await failsWith(mig, null, "insert into teka_v2.release_event (release_id, kind, digest, actor) values ('r-2026-a', 'published', $1, 'x')", [sha("c")])).toBe("23514");
    expect(await failsWith(mig, null, "insert into teka_v2.published_release (academic_year_id, release_id, published_at) values ('2026-2027', 'r-2026-a', now())")).toBe("23514");
    await inTx(mig, null, () => mig.query("insert into teka_v2.media_review (media_version_id, status, decided_by, note) values ($1, 'approved', 'local-test-reviewer', '[FICTIF] Validé')", [A.mediaVersion]));
    expect(await failsWith(mig, null, "update teka_v2.media_review set status = 'rejected' where media_version_id = $1", [A.mediaVersion])).toBe("23514");
    const out = await inTx(mig, null, async () => (await q<{ r: { releaseId: string; academicYear: string; digest: string } }>(mig, "select teka_v2.publish_release('r-2026-a') as r"))[0]!.r);
    expect(out).toMatchObject({ releaseId: "r-2026-a", academicYear: "2026-2027" });
    expect(out.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await q(mig, "select status, published_at is not null as p from teka_v2.curriculum_release where id = 'r-2026-a'")).toEqual([{ status: "published", p: true }]);
    expect(await q(mig, "select kind, digest from teka_v2.release_event where release_id = 'r-2026-a' order by kind")).toEqual([
      { kind: "created", digest: null },
      { kind: "published", digest: out.digest },
    ]);
    expect(await q(mig, "select academic_year_id, release_id from teka_v2.published_release")).toEqual([{ academic_year_id: "2026-2027", release_id: "r-2026-a" }]);
    // Frozen: no insert, update or delete into a published release; no second publication; the pointer cannot be moved by hand.
    expect(await failsWith(mig, null, "insert into teka_v2.lesson_media (lesson_version_id, release_id, slot, media_version_id) values ($1, 'r-2026-a', 'extra', $2)", [A.lessonVersion, A.mediaVersion])).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.lesson_media where release_id = 'r-2026-a'")).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.daily_assignment where release_id = 'r-2026-a'")).toBe("23514");
    expect(await failsWith(mig, null, "update teka_v2.daily_assignment set slot = 2 where release_id = 'r-2026-a'")).toBe("23514");
    expect(await failsWith(mig, null, "select teka_v2.publish_release('r-2026-a')")).toBe("23514");
    expect(await failsWith(mig, null, "update teka_v2.published_release set published_at = now()")).toBe("23514");
    expect(await failsWith(mig, null, "delete from teka_v2.published_release")).toBe("23514");
    expect(await failsWith(mig, null, "update teka_v2.release_event set actor = 'x' where release_id = 'r-2026-a'")).toBe("23514");
  });

  it("independent lesson references: a later draft reuses the PUBLISHED lesson, calendar and media versions; another DRAFT's rows are refused; a prerequisite cycle blocks publication", async () => {
    B = await buildRelease("r-2026-b", { grade: "PS", vno: 2, lesson: "TK-L-PS-0001", objective: "LAN.VOC.PS.01", asset: "TK-M-0001", profile: "drc-2026-27", digest: "b2", date: "2026-09-02" });
    await inTx(mig, null, () => mig.query(ASSIGN, ["r-2026-b", A.calendarVersion, "PS", "2026-09-03", A.lessonVersion]));
    await inTx(mig, null, () => mig.query("insert into teka_v2.lesson_media (lesson_version_id, release_id, slot, media_version_id) values ($1, 'r-2026-b', 'reused', $2)", [B.lessonVersion, A.mediaVersion]));
    // r-2026-z is still a draft: none of its rows may be referenced from r-2026-b.
    const zLesson = await inTx(mig, null, async () => {
      await mig.query("insert into teka_v2.lesson (id, grade_code) values ('TK-L-PS-0002', 'PS')");
      return (
        await q<{ id: string }>(
          mig,
          "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ('TK-L-PS-0002', 'PS', 1, 'r-2026-z', 'teka-lesson-template/1', 'teka-lesson/2', $1::jsonb, public.teka_jsonb_sha256($1::jsonb)) returning id::text",
          [content("z")],
        )
      )[0]!.id;
    });
    expect(await failsWith(mig, null, ASSIGN, ["r-2026-b", A.calendarVersion, "PS", "2026-09-04", zLesson])).toBe("23514");
    // A cycle in r-2026-b's own prerequisite graph (B's objective version <-> a second objective's version).
    const second = await inTx(mig, null, async () => {
      await mig.query("insert into teka_v2.objective (id, grade_code) values ('LAN.VOC.PS.02', 'PS')");
      return (
        await q<{ id: string }>(
          mig,
          "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ('LAN.VOC.PS.02', 'PS', 1, 'r-2026-b', 'LAN.VOC', 'match colours, parts and categories') returning id::text",
        )
      )[0]!.id;
    });
    await inTx(mig, null, async () => {
      await mig.query("insert into teka_v2.objective_prerequisite (release_id, objective_version_id, prerequisite_version_id) values ('r-2026-b', $1, $2)", [B.objectiveVersion, second]);
      await mig.query("insert into teka_v2.objective_prerequisite (release_id, objective_version_id, prerequisite_version_id) values ('r-2026-b', $1, $2)", [second, B.objectiveVersion]);
    });
    await inTx(mig, null, () => mig.query("insert into teka_v2.media_review (media_version_id, status, decided_by) values ($1, 'approved', 'local-test-reviewer')", [B.mediaVersion]));
    expect(await failsWith(mig, null, "select teka_v2.publish_release('r-2026-b')")).toBe("23514");
    expect(await q(mig, "select status from teka_v2.curriculum_release where id = 'r-2026-b'")).toEqual([{ status: "draft" }]);
  });

  it("dynamic grade proof: a new grade is one row; objectives, lessons and assignments use it at once with NO schema change", async () => {
    const shape = () =>
      q(mig, "select (select count(*)::int from pg_class where relnamespace = 'teka_v2'::regnamespace) as rel, (select count(*)::int from pg_constraint where connamespace = 'teka_v2'::regnamespace) as con");
    const before = await shape();
    expect((await q<{ r: string }>(mig, "select teka_v2.ensure_grade('CP', 'Cours préparatoire', 40) as r"))[0]!.r).toBe("created");
    expect((await q<{ r: string }>(mig, "select teka_v2.ensure_grade('CP', 'Cours préparatoire', 40) as r"))[0]!.r).toBe("unchanged");
    const cp = await inTx(mig, null, async () => {
      await mig.query("insert into teka_v2.lesson (id, grade_code) values ('TK-L-CP-0001', 'CP')");
      await mig.query("insert into teka_v2.objective (id, grade_code) values ('LAN.LEC.CP.01', 'CP')");
      await mig.query(
        "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ('LAN.LEC.CP.01', 'CP', 1, 'r-2026-b', 'LAN.LEC', 'read familiar syllables')",
      );
      return (
        await q<{ id: string }>(
          mig,
          "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ('TK-L-CP-0001', 'CP', 1, 'r-2026-b', 'teka-lesson-template/1', 'teka-lesson/2', $1::jsonb, public.teka_jsonb_sha256($1::jsonb)) returning id::text",
          [content("cp")],
        )
      )[0]!.id;
    });
    await inTx(mig, null, () => mig.query(ASSIGN, ["r-2026-b", A.calendarVersion, "CP", "2026-09-07", cp]));
    expect(await failsWith(mig, null, ASSIGN, ["r-2026-b", A.calendarVersion, "PS", "2026-09-08", cp])).toBe("23503"); // still grade-checked
    expect(await shape()).toEqual(before);
    expect((await q<{ c: string[] }>(mig, "select array_agg(code::text order by sort_order) as c from teka_v2.grade"))[0]!.c).toEqual(["PS", "MS", "GS", "CP"]);
  });
});

describe("roles and row-level security (restricted runtime role teka_app)", () => {
  beforeAll(async () => {
    ped = await staffActor("v2.ped", ["pedagogical_admin"]);
    superadmin = await staffActor("v2.super", ["superadmin"]);
  });

  it("catalog: no SECURITY DEFINER in teka_v2, no PUBLIC / editor / authz EXECUTE, the runtime executes the predicate only; no runtime DML on content; editor and authz cannot use the schema", async () => {
    expect(
      await q(
        mig,
        "select p.proname::text as n, p.prosecdef as sd, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app from pg_proc p where p.pronamespace = 'teka_v2'::regnamespace and (p.prosecdef or has_function_privilege('teka_app', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')) order by 1",
      ),
    ).toEqual([{ n: "staff_draft_reader", sd: false, app: true }]);
    expect(
      await q(
        mig,
        `select c.relname::text as t, p.p from pg_class c cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(p)
          where c.relnamespace = 'teka_v2'::regnamespace and c.relkind = 'r' and (has_table_privilege('teka_app', c.oid, p.p) or (p.p in ('INSERT', 'UPDATE') and has_any_column_privilege('teka_app', c.oid, p.p))) order by 1, 2`,
      ),
    ).toEqual([
      { t: "child_grade_enrollment", p: "INSERT" },
      { t: "child_grade_enrollment", p: "UPDATE" },
    ]);
    expect(
      (
        await q(
          mig,
          "select has_schema_privilege('teka_editor', 'teka_v2', 'USAGE') as e, has_schema_privilege('teka_authz', 'teka_v2', 'USAGE') as a, has_schema_privilege('teka_app', 'teka_v2', 'CREATE') as c, (select count(*)::int from pg_proc where pg_get_userbyid(proowner) = 'teka_editor') as editor_definers",
        )
      )[0],
    ).toEqual({ e: false, a: false, c: false, editor_definers: 13 });
    // No SELECT at all on the stable identity tables and the audit (versions carry the stable ids).
    expect(
      sorted(
        (await q<{ t: string }>(mig, "select c.relname::text as t from pg_class c where c.relnamespace = 'teka_v2'::regnamespace and c.relkind = 'r' and not has_table_privilege('teka_app', c.oid, 'SELECT')")).map(
          (r) => r.t,
        ),
      ),
    ).toEqual(["calendar_profile", "lesson", "media_asset", "objective", "release_event"]);
  });

  it("the runtime role writes no content and runs no migrator operation, even with a valid context", async () => {
    for (const s of [
      "insert into teka_v2.lesson (id, grade_code) values ('TK-L-PS-9999', 'PS')",
      "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ('r-2026-app', '2026-2027', '2026-09-01', '2027-07-02', 'x')",
      "update teka_v2.runtime_toggle set published_read = true",
      "update teka_v2.grade set active = false",
      "delete from teka_v2.daily_assignment",
      "select * from teka_v2.release_event",
      "select * from teka_v2.lesson",
      "select teka_v2.publish_release('r-2026-b')",
      "select teka_v2.ensure_grade('CE', 'Cours élémentaire', 50)",
      "select teka_v2.create_draft_release('r-2026-q', '2026-2027', 'x')",
    ]) {
      expect([s, await failsWith(app, ownerA, s)]).toEqual([s, "42501"]);
    }
  });

  it("toggles default to deny: nothing release-bound is visible until the migrator enables published reads; then exactly the published release", async () => {
    const view = (ids: Ids | null) =>
      rows<{ r: string[] | null; l: number; a: number; p: string | null; m: number }>(
        app,
        ids,
        "select (select array_agg(id::text order by id) from teka_v2.curriculum_release) as r, (select count(*)::int from teka_v2.lesson_version) as l, (select count(*)::int from teka_v2.daily_assignment) as a, (select release_id from teka_v2.published_release) as p, (select count(*)::int from teka_v2.media_review) as m",
      );
    expect(await view(null)).toEqual([{ r: null, l: 0, a: 0, p: null, m: 0 }]);
    expect(await view(ownerA)).toEqual([{ r: null, l: 0, a: 0, p: null, m: 0 }]);
    expect((await rows<{ n: number }>(app, null, "select count(*)::int as n from teka_v2.grade"))[0]!.n).toBe(4);
    await toggle("published_read", true);
    const published = [{ r: ["r-2026-a"], l: 1, a: 1, p: "r-2026-a", m: 0 }];
    expect(await view(null)).toEqual(published);
    expect(await view(ownerA)).toEqual(published);
    // Staff without the draft toggle: the published content only.
    expect(await view(ped)).toEqual(published);
  });

  it("staff draft reads: only with the toggle AND the existing editorial MFA probe (pedagogical_admin / editorial_owner); never a parent, a Superadmin or no context", async () => {
    await toggle("staff_draft_read", true);
    const drafts = await rows<{ r: string[]; m: number }>(
      app,
      ped,
      "select (select array_agg(id::text order by id) from teka_v2.curriculum_release) as r, (select count(*)::int from teka_v2.media_review) as m",
    );
    expect(drafts).toEqual([{ r: ["r-2026-a", "r-2026-b", "r-2026-z"], m: 2 }]);
    expect((await rows<{ n: number }>(app, ped, "select count(*)::int as n from teka_v2.lesson_version where release_id <> 'r-2026-a'"))[0]!.n).toBeGreaterThan(0);
    for (const who of [ownerA, superadmin, null]) {
      expect(await rows(app, who, "select id::text from teka_v2.curriculum_release order by id")).toEqual([{ id: "r-2026-a" }]);
      expect(await rows(app, who, "select media_version_id from teka_v2.media_review")).toEqual([]);
    }
    // The toggle is read per statement: switching it off closes the drafts at once, for the same staff session.
    await toggle("staff_draft_read", false);
    expect(await rows(app, ped, "select id::text from teka_v2.curriculum_release order by id")).toEqual([{ id: "r-2026-a" }]);
  });

  it("V2 child sidecar: owner enrolment behind its toggle, against a PUBLISHED calendar and an ACTIVE grade (here MS, a grade V1 does not have)", async () => {
    expect(await failsWith(app, ownerA, ENROL, [hidA, childA, "MS", A.calendarVersion, ownerA.userId])).toBe("42501"); // family_enrollment_write off
    await toggle("family_enrollment_write", true);
    enrolA = (await rows<{ id: string }>(app, ownerA, ENROL, [hidA, childA, "MS", A.calendarVersion, ownerA.userId]))[0]!.id;
    expect(await failsWith(app, ownerA, ENROL, [hidA, childA, "MS", A.calendarVersion, ownerA.userId])).toBe("23505"); // one open V2 enrollment per child
    expect(await failsWith(app, ownerA, ENROL, [hidA, childA, "PS", B.calendarVersion, ownerA.userId])).toBe("42501"); // draft calendar version: invisible
    await mig.query("update teka_v2.grade set active = false where code = 'CP'");
    expect(await failsWith(app, ownerB, ENROL, [hidB, childB, "CP", A.calendarVersion, ownerB.userId])).toBe("42501"); // inactive grade
    await mig.query("update teka_v2.grade set active = true where code = 'CP'");
    expect(await failsWith(app, ownerB, ENROL, [hidB, childB, "GS", A.calendarVersion, ownerA.userId])).toBe("42501"); // created_by is not the context adult
    expect(await failsWith(app, care, ENROL, [hidA, childA, "GS", A.calendarVersion, care.userId])).toBe("42501"); // a caregiver is not the owner
    expect(["42501", "23503"]).toContain(await failsWith(app, ownerB, ENROL, [hidA, childA, "GS", A.calendarVersion, ownerB.userId])); // another household
    expect(["42501", "23503"]).toContain(await failsWith(app, ownerB, ENROL, [hidB, childA, "GS", A.calendarVersion, ownerB.userId])); // a child of another household
    expect(await failsWith(app, null, ENROL, [hidA, childA, "GS", A.calendarVersion, ownerA.userId])).toBe("42501"); // no context
    // Owner B enrols its own child (used by the V1 cascade check below).
    expect(await rows(app, ownerB, ENROL, [hidB, childB, "GS", A.calendarVersion, ownerB.userId])).toHaveLength(1);
  });

  it("V2 child sidecar reads: owner and granted caregiver only; never another household, no context, the migrator (FORCE RLS), a revoked grant or an archived child", async () => {
    const read = (who: Ids | null) => rows<{ id: string }>(app, who, "select id::text from teka_v2.child_grade_enrollment where child_id = $1", [childA]);
    expect(await read(ownerA)).toEqual([{ id: enrolA }]);
    expect(await read(care)).toEqual([{ id: enrolA }]);
    expect(await read(ownerB)).toEqual([]);
    expect(await read(null)).toEqual([]);
    expect(await q(mig, "select id from teka_v2.child_grade_enrollment")).toEqual([]);
    expect((await fx<{ n: number }>("select count(*)::int as n from teka_v2.child_grade_enrollment"))[0]!.n).toBe(2);
    // Closing: once, closed_at only; no other column, no delete.
    expect(await failsWith(app, ownerA, "update teka_v2.child_grade_enrollment set grade_code = 'GS' where id = $1", [enrolA])).toBe("42501");
    expect(await rowCount(app, care, "update teka_v2.child_grade_enrollment set closed_at = now() where id = $1", [enrolA])).toBe(0); // a caregiver closes nothing
    expect(await failsWith(app, ownerA, "delete from teka_v2.child_grade_enrollment where id = $1", [enrolA])).toBe("42501");
    expect(await rows(app, ownerA, "update teka_v2.child_grade_enrollment set closed_at = now() where id = $1 returning id", [enrolA])).toHaveLength(1);
    expect(await failsWith(app, ownerA, "update teka_v2.child_grade_enrollment set closed_at = now() where id = $1", [enrolA])).toBe("23514");
    // Revoked caregiver grant: nothing.
    await inTx(app, ownerA, () => app.query("update child_grant set revoked_at = now(), revoked_by_user_id = $2 where membership_id = $1 and revoked_at is null", [careMembership, ownerA.userId]));
    expect(await read(care)).toEqual([]);
    // Archived child: the V1 row stays readable by its owner, its V2 enrollment is not served.
    await inTx(app, ownerA, () => app.query("update child_profile set archived_at = now(), version = version + 1 where id = $1", [childA]));
    expect(await rows(app, ownerA, "select id::text from child_profile where id = $1", [childA])).toEqual([{ id: childA }]);
    expect(await read(ownerA)).toEqual([]);
  });

  it("V1 deletion paths are unchanged: deleting a V1 child cascades to its V2 enrollment exactly like its V1 enrollment", async () => {
    await fx("delete from child_profile where id = $1", [childB]);
    expect(await fx("select (select count(*)::int from child_enrollment where child_id = $1) as v1, (select count(*)::int from teka_v2.child_grade_enrollment where child_id = $1) as v2", [childB])).toEqual([
      { v1: 0, v2: 0 },
    ]);
  });
});
