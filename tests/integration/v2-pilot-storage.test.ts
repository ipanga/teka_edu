/**
 * TEKA V2 Phase 03 task B (migration 0025, schema teka_v2_pilot) on a disposable PostgreSQL database
 * (purpose class fictional_fixture), real roles, the real reviewed migrations. NARROW by design (the
 * independent full audits come later). ONE database for the whole file, in this order:
 * - migration: a broken migration after 0025 leaves the exact 0024 state; 0025 applies once, then is a
 *   no-op; the readiness marker stays 0023; DROP SCHEMA teka_v2_pilot CASCADE (rolled back) restores
 *   the exact public + teka_v2 catalog;
 * - registry: every table, column, key, check, foreign key and index of the SQL is the one declared in
 *   src/server/db/schema/v2-pilot.ts (V2_PILOT_TABLES);
 * - ACL: definers (trigger functions only), runtime EXECUTE, column-level runtime writes, ENABLE / FORCE
 *   row security, nothing for teka_editor / teka_authz / PUBLIC, teka_v2 and V1 inventories unchanged;
 * - FORCE row security and the pilot lifecycle as the restricted runtime role teka_app: default-deny
 *   toggles, MFA staff drafts / publication / withdrawal, immutability (runtime and migrator), the
 *   visible pointer, supersession with resume policy, unique keyed start, replay, compare-and-set,
 *   finished attempts immutable, append-only history.
 * The labelled superuser fixture (t.fixtureHandle) only ARRANGES V1 states and READS ground truth;
 * no authorisation assertion runs as it.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { V2_PILOT_TABLES } from "@/server/db/schema/v2-pilot";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { fictional, inTx, rawAdult, rawSession, rowCount, rows as plainRows, type Ids } from "./helpers/rls";
import { createTestDb, type TestDb } from "./helpers/test-db";

type Journal = { version: string; dialect: string; entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] };
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as Journal;
const PILOT_IDX = journal.entries.findIndex((e) => e.tag === "0025_v2_pilot");
const ALL = journal.entries.length;
const scratch: string[] = [];

/** A temporary copy of the first `count` reviewed migrations, optionally plus a broken one (the migrations.test.ts pattern). */
function folderWith(count: number, broken?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "teka-v2pilot-mig-"));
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
let ped: Ids;
let own: Ids;
let hidA: string;
let hidB: string;
let childA: string;
let childB: string;

const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(c: pg.Client | pg.Pool, statement: string, params: unknown[] = []) => (await c.query<T>(statement, params)).rows;
const fx = <T extends pg.QueryResultRow = Record<string, unknown>>(statement: string, params: unknown[] = []) => q<T>(t.fixtureHandle().pool, statement, params);
const sorted = (xs: string[]) => [...xs].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));

/**
 * 07-C (migration 0029): a runtime publication / withdrawal consumes a fresh password_totp step-up proof of the context
 * session inside SQL. The SQL-level cases below are about the 0025 policies and guards, so each such statement first
 * records a proof for its actor IN THE SAME transaction (a runtime INSERT, exactly what POST /api/v1/account/step-up
 * writes). The step-up rule itself is covered by its own case.
 */
const STEP_UP_PROOF =
  "insert into auth_step_up (session_id, user_id, method, security_epoch) select $1::uuid, $2::uuid, 'password_totp', st.security_epoch from auth_security_state st where st.user_id = $2::uuid";
const needsProof = (statement: string) => statement === PUBLISH || statement === WITHDRAW;
async function rows<T extends pg.QueryResultRow>(c: pg.Client, ids: Ids | null, statement: string, params: unknown[] = []): Promise<T[]> {
  if (!ids || !needsProof(statement)) return plainRows<T>(c, ids, statement, params);
  return inTx(c, ids, async () => {
    await c.query(STEP_UP_PROOF, [ids.sessionId, ids.userId]);
    return (await c.query<T>(statement, params)).rows;
  });
}

/** SQLSTATE and constraint name of a statement that must fail (its own transaction, rolled back). */
async function refusal(c: pg.Client, ids: Ids | null, statement: string, params: unknown[] = [], proof = true): Promise<{ code: string; constraint: string | null }> {
  try {
    await inTx(c, ids, async () => {
      if (ids && proof && needsProof(statement)) await c.query(STEP_UP_PROOF, [ids.sessionId, ids.userId]);
      return c.query(statement, params);
    });
  } catch (e) {
    const x = e as { code?: string; constraint?: string };
    return { code: x.code ?? "error", constraint: x.constraint ?? null };
  }
  throw new Error(`statement unexpectedly succeeded: ${statement}`);
}
const refused = (constraint: string) => ({ code: "23514", constraint });
const RLS = { code: "42501", constraint: null };

/** The public + teka_v2 catalog (everything 0025 must leave as it was, internal RI triggers included). */
async function baseCatalog(c: pg.Client): Promise<Record<string, string>> {
  const one = async (s: string) => JSON.stringify(await q(c, s));
  const ns = "c.relnamespace in ('public'::regnamespace, 'teka_v2'::regnamespace)";
  return {
    relations: await one(`select c.oid::regclass::text as n, c.relkind::text as k, c.relacl::text as acl, c.relrowsecurity as r, c.relforcerowsecurity as f, pg_get_userbyid(c.relowner) as o from pg_class c where ${ns} order by 1, 2`),
    constraints: await one("select conrelid::regclass::text as t, conname as n, pg_get_constraintdef(oid) as d from pg_constraint where connamespace in ('public'::regnamespace, 'teka_v2'::regnamespace) order by 1, 2"),
    functions: await one(
      "select p.oid::regprocedure::text as sig, md5(pg_get_functiondef(p.oid)) as d, p.proacl::text as acl, pg_get_userbyid(p.proowner) as o, p.prosecdef as sd from pg_proc p where p.pronamespace in ('public'::regnamespace, 'teka_v2'::regnamespace) and p.prokind = 'f' order by 1",
    ),
    triggers: await one(`select tg.tgrelid::regclass::text as t, tg.tgname as g, tg.tgisinternal as i, pg_get_triggerdef(tg.oid) as d from pg_trigger tg join pg_class c on c.oid = tg.tgrelid where ${ns} order by 1, 2`),
    policies: await one("select schemaname, tablename, policyname, permissive, roles::text as roles, cmd, qual, with_check from pg_policies where schemaname in ('public', 'teka_v2') order by 1, 2, 3"),
    schemas: await one("select nspname as n, nspacl::text as acl, pg_get_userbyid(nspowner) as o from pg_namespace where nspname in ('public', 'teka_v2') order by 1"),
  };
}

/** An MFA staff actor (password_totp, staff_absolute, verified factor) holding `roles`, at SQL level. */
async function staffActor(label: string, roles: ("pedagogical_admin" | "editorial_owner")[]): Promise<Ids> {
  const a = await rawAdult(app, fictional(label));
  await inTx(app, null, async () => {
    await app.query("insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('s', 'c', $1, true)", [a.userId]);
    await app.query("update auth_user set two_factor_enabled = true where id = $1", [a.userId]);
  });
  for (const r of roles) {
    await mig.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, $2, 'local-test-operator', 'V2 Phase 03 pilot SQL test (fixture)')", [a.userId, r]);
  }
  // A grant bumps the security epoch and deletes older sessions (0008): the staff session is issued last.
  const sessionId = await rawSession(app, a.userId, "1 hour", { assurance: "password_totp", lifetime: "staff_absolute" });
  return { userId: a.userId, sessionId };
}

const pilotToggle = (col: "staff_editorial" | "family_read" | "family_progress", on: boolean) => mig.query(`update teka_v2_pilot.runtime_toggle set ${col} = $1 where id = 1`, [on]);
const sha = (hex: string) => hex.repeat(64).slice(0, 64);
const key = (label: string) => `${label}-${"0".repeat(16)}`.slice(0, 32);
const lessonContent = (title: string, activities = 2) =>
  JSON.stringify({ schema: "teka-lesson/2", title: `[FICTIF] ${title}`, activities: Array.from({ length: activities }, (_, i) => ({ kind: "observe", prompt: `[FICTIF] Activité ${i + 1}` })) });
const SUMMARY = JSON.stringify({ schema: "teka-v2-pilot-summary/1", activitiesDone: 2 });
/** A calendar version passing the V2 calendar contract: since 0027 an edition date must be a learning day of it. */
const CALENDAR = JSON.stringify({
  schema: "teka-v2-calendar/1",
  id: "drc-pilot",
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

/** Staff draft (params: lesson_key, version_no, calendar version, date, base lesson version | null, objective version | null, content, created_by). */
const EDITION =
  "insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id, assignment_date, slot, source_release_id, base_lesson_version_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id) values ($1, $2, 'PS', '2026-2027', '2026-09-01', '2027-07-02', $3, $4::date, 1, 'pilot-r1', $5::uuid, $6::uuid, 'fictional_fixture', 'teka-lesson-template/1', 'teka-lesson/2', $7::jsonb, public.teka_jsonb_sha256($7::jsonb), 2, $8) returning id::text as id, content_sha256 as sha";
/** Publication (params: edition, digest, supersedes | null, resume policy | null, actor, actor role). */
const PUBLISH =
  "insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role) values ($1, 'published', $2, $3::uuid, $4, null, $5, $6) returning id::text as id, seq";
/** Withdrawal (params: edition, digest, resume policy, actor, actor role). */
const WITHDRAW =
  "insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role) values ($1, 'withdrawn', $2, null, $3, '[FICTIF] retrait du pilote', $4, $5) returning id::text as id, seq";
/** Keyed start (params: household, child, enrollment, edition, calendar version, date, start key, payload digest, adult). */
const START_VALUES =
  "insert into teka_v2_pilot.lesson_attempt (household_id, child_id, enrollment_id, edition_id, grade_code, calendar_profile_version_id, assignment_date, slot, start_key, progress, last_mutation_key, last_mutation_sha256, created_by_user_id, last_updated_by_user_id) values ($1, $2, $3, $4, 'PS', $5, $6::date, 1, $7, '{\"schema\":\"teka-v2-pilot-progress/1\"}'::jsonb, $7, $8, $9, $9)";
const START = `${START_VALUES} on conflict do nothing returning id::text as id, revision`;
/** Compare-and-set step (params: attempt, expected revision, cursor, state, summary | null, mutation key, payload digest, adult). */
const STEP =
  "update teka_v2_pilot.lesson_attempt set revision = revision + 1, cursor = $3::smallint, state = $4, summary = $5::jsonb, progress = jsonb_build_object('schema', 'teka-v2-pilot-progress/1', 'cursor', $3::smallint), last_mutation_key = $6, last_mutation_sha256 = $7, last_updated_by_user_id = $8 where id = $1 and revision = $2 returning revision";
/** End as-is (params: attempt, expected revision, summary, mutation key, payload digest, adult). */
const END =
  "update teka_v2_pilot.lesson_attempt set revision = revision + 1, state = 'ended', summary = $3::jsonb, last_mutation_key = $4, last_mutation_sha256 = $5, last_updated_by_user_id = $6 where id = $1 and revision = $2 returning revision";
const ENROL =
  "insert into teka_v2.child_grade_enrollment (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, created_by_user_id) values ($1, $2, 'PS', $3, '2026-2027', '2026-09-01', '2027-07-02', $4) returning id::text";

let objectiveVersion: string;
let calendarVersion: string;
let lessonVersion: string;
let enrolA: string;

/** A small published Phase 02 release (as the migrator, the only content writer): objective, calendar, lesson, one live assignment on 2026-09-10. */
async function foundation(): Promise<void> {
  await inTx(mig, null, async () => {
    await mig.query("select teka_v2.create_draft_release('pilot-r1', '2026-2027', 'Pilote 2026')");
    await mig.query("insert into teka_v2.source_edition (id, release_id, title, publisher) values ('SRC.pilot', 'pilot-r1', 'Programme du cycle 1', 'MEN')");
    await mig.query("insert into teka_v2.source_reference (id, release_id, source_edition_id, locator) values ('REF.pilot', 'pilot-r1', 'SRC.pilot', 'p. 7')");
    await mig.query("insert into teka_v2.objective (id, grade_code) values ('LAN.VOC.PS.91', 'PS')");
    objectiveVersion = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, source_reference_id, family, statement) values ('LAN.VOC.PS.91', 'PS', 1, 'pilot-r1', 'REF.pilot', 'LAN.VOC', '[FICTIF] nommer des objets familiers') returning id::text",
      )
    )[0]!.id;
    await mig.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ('drc-pilot', '2026-2027', 'Calendrier pilote')");
    calendarVersion = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256) select 'drc-pilot', 1, r.id, r.academic_year_id, r.year_start, r.year_end, r.year_start, $1::jsonb, public.teka_jsonb_sha256($1::jsonb) from teka_v2.curriculum_release r where r.id = 'pilot-r1' returning id::text",
        [CALENDAR],
      )
    )[0]!.id;
    await mig.query("insert into teka_v2.lesson (id, grade_code) values ('TK-L-PS-PILOT', 'PS')");
    lessonVersion = (
      await q<{ id: string }>(
        mig,
        "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ('TK-L-PS-PILOT', 'PS', 1, 'pilot-r1', 'teka-lesson-template/1', 'teka-lesson/2', $1::jsonb, public.teka_jsonb_sha256($1::jsonb)) returning id::text",
        [lessonContent("Fondation")],
      )
    )[0]!.id;
    await mig.query(
      "insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, lesson_version_id) select 'pilot-r1', c.id, c.academic_year_id, c.year_start, c.year_end, 'PS', '2026-09-10', $2::uuid from teka_v2.calendar_profile_version c where c.id = $1::uuid",
      [calendarVersion, lessonVersion],
    );
    await mig.query("select teka_v2.publish_release('pilot-r1')");
  });
}

beforeAll(async () => {
  expect(PILOT_IDX).toBe(25);
  t = await createTestDb("v2pilot", { migrate: false });
  expect(await runMigrations(t.migratorUrl, folderWith(PILOT_IDX))).toEqual({ applied: PILOT_IDX, total: PILOT_IDX });
  app = new pg.Client({ connectionString: t.appUrl });
  await app.connect();
  mig = new pg.Client({ connectionString: t.migratorUrl });
  await mig.connect();
  ownerA = await rawAdult(app, fictional("pilot.owner-a"));
  ownerB = await rawAdult(app, fictional("pilot.owner-b"));
  care = await rawAdult(app, fictional("pilot.care"));
  hidA = crypto.randomUUID();
  hidB = crypto.randomUUID();
  childA = crypto.randomUUID();
  childB = crypto.randomUUID();
  for (const [o, hid, child, name] of [
    [ownerA, hidA, childA, "Ama"],
    [ownerB, hidB, childB, "Lina"],
  ] as const) {
    await inTx(app, o, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer pilote', $2)", [hid, o.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, $3, $4)", [child, hid, name, o.userId]);
    });
  }
  // A READ-only caregiver of household A (arranged by the labelled fixture, as tests/integration/helpers/scenario.ts).
  const careMembership = (await fx<{ id: string }>("insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver') returning id::text as id", [hidA, care.userId]))[0]!.id;
  await fx("insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, 'read', $4)", [hidA, careMembership, childA, ownerA.userId]);
}, 600_000);

afterAll(async () => {
  await app?.end();
  await mig?.end();
  await t?.drop();
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

describe("migration: 0024 -> 0025 (additive, isolated), rollback evidence", () => {
  let before: Record<string, string>;

  it("a broken migration after 0025 leaves the exact 0024 state (no teka_v2_pilot, same catalog, same journal)", async () => {
    before = await baseCatalog(mig);
    expect((await q<{ x: string | null }>(mig, "select to_regnamespace('teka_v2_pilot')::text as x"))[0]!.x).toBeNull();
    await expect(runMigrations(t.migratorUrl, folderWith(PILOT_IDX + 1, BROKEN))).rejects.toThrow();
    expect((await q<{ x: string | null }>(mig, "select to_regnamespace('teka_v2_pilot')::text as x"))[0]!.x).toBeNull();
    expect((await fx<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n).toBe(PILOT_IDX);
    expect(await baseCatalog(mig)).toEqual(before);
  });

  it("0025 applies once, then is a no-op; the readiness marker stays 0023; seeded toggles all deny", async () => {
    expect(await runMigrations(t.migratorUrl, folderWith(PILOT_IDX + 1))).toEqual({ applied: 1, total: PILOT_IDX + 1 });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - (PILOT_IDX + 1), total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    expect((await q<{ r: string }>(app, "select public.teka_schema_release() as r"))[0]!.r).toBe("0023_production_purpose");
    expect(await q(mig, "select id, staff_editorial, family_read, family_progress from teka_v2_pilot.runtime_toggle")).toEqual([
      { id: 1, staff_editorial: false, family_read: false, family_progress: false },
    ]);
  });

  it("DROP SCHEMA teka_v2_pilot CASCADE (rolled back) restores the exact public + teka_v2 catalog: nothing outside depends on the pilot", async () => {
    await mig.query("begin");
    try {
      // 0030 adds its own schema (one policy on teka_v2.child_grade_enrollment keyed on one of its functions): dropped first.
      await mig.query("drop schema teka_superadmin cascade");
      // 0026 adds its own schema (with policies on teka_v2 and a foreign key to public.household): dropped first.
      await mig.query("drop schema teka_v2_release cascade");
      await mig.query("drop schema teka_v2_pilot cascade");
      // 0027 adds the calendar rule to teka_v2 (one function and the daily_assignment trigger of another): dropped too.
      await mig.query("drop function teka_v2.assignment_learning_day() cascade");
      await mig.query("drop function teka_v2.calendar_day_refusal(jsonb, date)");
      // 0029 (07-C security) adds four public Superadmin functions and the migrator's EXECUTE on teka_ctx_user():
      // independent of the pilot, removed exactly as docs/v2-phase07c/security/rollback-0029.sql does.
      await mig.query("drop function public.teka_admin_audit_page(bigint, integer, text, text, timestamptz, timestamptz, text), public.teka_admin_revoke_staff_grant(uuid, text, text), public.teka_admin_staff_grants(boolean), public.teka_admin_actor()");
      await mig.query("set local role teka_authz");
      await mig.query("revoke execute on function public.teka_ctx_user() from teka_migrator");
      await mig.query("reset role");
      expect(await baseCatalog(mig)).toEqual(before);
    } finally {
      await mig.query("rollback");
    }
    expect((await q<{ x: string }>(mig, "select to_regnamespace('teka_v2_pilot')::text as x"))[0]!.x).toBe("teka_v2_pilot");
  });
});

describe("registry: src/server/db/schema/v2-pilot.ts is the SQL of 0025", () => {
  const fkAction: Record<string, string> = { r: "restrict", c: "cascade", a: "no action", n: "set null", d: "set default" };

  // 0031 (TEKA-V2-P07D.1, TD-32): attempt_not_assessed, the side record of activities passed without a result.
  it("the same 7 tables, in schema teka_v2_pilot", async () => {
    const declared = V2_PILOT_TABLES.map((x) => getTableConfig(x)).map((c) => `${c.schema}.${c.name}`);
    const actual = (await q<{ n: string }>(mig, "select 'teka_v2_pilot.' || c.relname as n from pg_class c where c.relnamespace = 'teka_v2_pilot'::regnamespace and c.relkind = 'r'")).map((r) => r.n);
    expect(sorted(declared)).toEqual(sorted(actual));
    expect(actual).toHaveLength(7);
  });

  it("columns (order, type, NOT NULL, default presence), keys, foreign keys (columns, target, delete action), checks and indexes", async () => {
    for (const table of V2_PILOT_TABLES) {
      const cfg = getTableConfig(table);
      const rel = `teka_v2_pilot.${cfg.name}`;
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
          return { name: f.getName(), cols: r.columns.map((c) => c.name), ref: `${target.schema ?? "public"}.${target.name}`, refcols: r.foreignColumns.map((c) => c.name), del: f.onDelete ?? "no action" };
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

describe("ACL and row-security catalog", () => {
  it("definers are the five trigger functions (four of 0025, one of 0027, no EXECUTE for anyone) and the 0028 boolean edition_resumable (EXECUTE for the runtime), the 0031 preflight counter (migrator only); the runtime executes the three predicates and that flag only; nothing for PUBLIC / editor / authz", async () => {
    expect(
      await q(
        mig,
        "select p.proname::text as n, p.prosecdef as sd, p.prorettype = 'trigger'::regtype as trg, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app from pg_proc p where p.pronamespace = 'teka_v2_pilot'::regnamespace and (p.prosecdef or has_function_privilege('teka_app', p.oid, 'EXECUTE')) order by 1",
      ),
    ).toEqual([
      { n: "attempt_guard", sd: true, trg: true, app: false },
      { n: "edition_event_after", sd: true, trg: true, app: false },
      { n: "edition_event_guard", sd: true, trg: true, app: false },
      { n: "edition_guard", sd: true, trg: true, app: false },
      // 0027: the calendar learning-day rule (reads the calendar version the staff caller may not see).
      { n: "edition_learning_day", sd: true, trg: true, app: false },
      // 0028 (TEKA-V2-P07B1, TD-3): one boolean per edition, the attempt guard's resume rule; edition_event stays staff-only.
      { n: "edition_resumable", sd: true, trg: false, app: true },
      { n: "family_open", sd: false, trg: false, app: true },
      // 0031 (TEKA-V2-P07D.1): counts only, for the rollback preflight; EXECUTE for its owner (the migrator) only.
      { n: "rollback_compat_counts", sd: true, trg: false, app: false },
      { n: "staff_actor", sd: false, trg: false, app: true },
      { n: "staff_roles", sd: false, trg: false, app: true },
    ]);
    expect(
      await q(
        mig,
        "select count(*)::int as n from pg_proc p where p.pronamespace = 'teka_v2_pilot'::regnamespace and (has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('teka_editor', p.oid, 'EXECUTE') or has_function_privilege('teka_authz', p.oid, 'EXECUTE') or pg_get_userbyid(p.proowner) <> 'teka_migrator' or not ('search_path=pg_catalog, pg_temp' = any (p.proconfig)))",
      ),
    ).toEqual([{ n: 0 }]);
  });

  it("runtime writes are column INSERTs on four tables and one column UPDATE set; ENABLE everywhere but the toggle, FORCE on the household zone", async () => {
    expect(
      await q(
        mig,
        `select c.relname::text as t, p.p from pg_class c cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(p)
          where c.relnamespace = 'teka_v2_pilot'::regnamespace and c.relkind = 'r' and (has_table_privilege('teka_app', c.oid, p.p) or (p.p in ('INSERT', 'UPDATE') and has_any_column_privilege('teka_app', c.oid, p.p))) order by 1, 2`,
      ),
    ).toEqual([
      { t: "attempt_event", p: "INSERT" },
      { t: "attempt_not_assessed", p: "INSERT" },
      { t: "edition_event", p: "INSERT" },
      { t: "lesson_attempt", p: "INSERT" },
      { t: "lesson_attempt", p: "UPDATE" },
      { t: "lesson_edition", p: "INSERT" },
    ]);
    expect(
      (await q<{ t: string; p: string }>(mig, "select c.relname::text as t, string_agg(a.attname::text, ',' order by a.attnum) as p from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 where c.relnamespace = 'teka_v2_pilot'::regnamespace and c.relname = 'lesson_attempt' and has_column_privilege('teka_app', c.oid, a.attnum, 'UPDATE') group by 1"))[0],
    ).toEqual({ t: "lesson_attempt", p: "revision,state,cursor,progress,summary,last_mutation_key,last_mutation_sha256,last_updated_by_user_id" });
    expect(
      await q(mig, "select c.relname::text as t, c.relrowsecurity as r, c.relforcerowsecurity as f, has_table_privilege('teka_app', c.oid, 'SELECT') as s from pg_class c where c.relnamespace = 'teka_v2_pilot'::regnamespace and c.relkind = 'r' order by 1"),
    ).toEqual([
      { t: "attempt_event", r: true, f: true, s: true },
      { t: "attempt_not_assessed", r: true, f: true, s: true },
      { t: "edition_event", r: true, f: false, s: true },
      { t: "lesson_attempt", r: true, f: true, s: true },
      { t: "lesson_edition", r: true, f: false, s: true },
      { t: "runtime_toggle", r: false, f: false, s: true },
      { t: "visible_edition", r: true, f: false, s: true },
    ]);
    expect(
      (
        await q(
          mig,
          "select has_schema_privilege('teka_editor', 'teka_v2_pilot', 'USAGE') as e, has_schema_privilege('teka_authz', 'teka_v2_pilot', 'USAGE') as a, has_schema_privilege('public', 'teka_v2_pilot', 'USAGE') as p, has_schema_privilege('teka_app', 'teka_v2_pilot', 'CREATE') as c, (select count(*)::int from pg_proc where pg_get_userbyid(proowner) = 'teka_editor') as editor_definers, (select count(*)::int from pg_proc where pronamespace = 'teka_v2'::regnamespace and prosecdef) as v2_definers",
        )
      )[0],
    ).toEqual({ e: false, a: false, p: false, c: false, editor_definers: 13, v2_definers: 0 });
  });
});

describe("FORCE row security, immutability and the pilot lifecycle (restricted runtime role teka_app)", () => {
  let e1: { id: string; sha: string };
  let attempt1: string;

  beforeAll(async () => {
    await foundation();
    ped = await staffActor("pilot.ped", ["pedagogical_admin"]);
    own = await staffActor("pilot.own", ["editorial_owner"]);
    await mig.query("update teka_v2.runtime_toggle set published_read = true, family_enrollment_write = true where id = 1");
    enrolA = (await rows<{ id: string }>(app, ownerA, ENROL, [hidA, childA, calendarVersion, ownerA.userId]))[0]!.id;
  }, 120_000);

  it("default deny: with every pilot toggle off, staff writes nothing and nobody reads anything", async () => {
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0907", 1, calendarVersion, "2026-09-07", lessonVersion, null, lessonContent("E1"), ped.userId])).toEqual(RLS);
    for (const who of [ped, own, ownerA, null]) {
      expect(await rows(app, who, "select 1 from teka_v2_pilot.lesson_edition union all select 1 from teka_v2_pilot.visible_edition union all select 1 from teka_v2_pilot.edition_event")).toEqual([]);
    }
  });

  it("staff drafts: verified MFA editorial staff only, as themselves; sequential versions, learning days of the calendar version (0027), bound activity count", async () => {
    await pilotToggle("staff_editorial", true);
    e1 = (await rows<{ id: string; sha: string }>(app, ped, EDITION, ["PILOT.PS.0907", 1, calendarVersion, "2026-09-07", lessonVersion, null, lessonContent("E1"), ped.userId]))[0]!;
    expect(await refusal(app, ownerA, EDITION, ["PILOT.PS.0911", 1, calendarVersion, "2026-09-11", lessonVersion, null, lessonContent("parent"), ownerA.userId])).toEqual(RLS);
    expect(await refusal(app, null, EDITION, ["PILOT.PS.0911", 1, calendarVersion, "2026-09-11", lessonVersion, null, lessonContent("none"), ped.userId])).toEqual(RLS);
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0911", 1, calendarVersion, "2026-09-11", lessonVersion, null, lessonContent("other actor"), own.userId])).toEqual(RLS);
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0907", 1, calendarVersion, "2026-09-07", lessonVersion, null, lessonContent("dup"), ped.userId])).toEqual(refused("teka_v2_pilot_edition_stale"));
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0907", 3, calendarVersion, "2026-09-07", lessonVersion, null, lessonContent("skip"), ped.userId])).toEqual(refused("teka_v2_pilot_edition_stale"));
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0907", 2, calendarVersion, "2026-09-14", lessonVersion, null, lessonContent("moved"), ped.userId])).toEqual(refused("teka_v2_pilot_edition_route"));
    // 0027: no month window; a weekend, a statutory holiday or a date past the calendar range is refused by the calendar rule.
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0912", 1, calendarVersion, "2026-09-12", lessonVersion, null, lessonContent("samedi"), ped.userId])).toEqual(refused("lesson_edition_learning_day"));
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.1225", 1, calendarVersion, "2026-12-25", lessonVersion, null, lessonContent("noel"), ped.userId])).toEqual(refused("lesson_edition_learning_day"));
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0911", 1, calendarVersion, "2026-09-11", lessonVersion, null, lessonContent("one", 1), ped.userId])).toEqual(refused("lesson_edition_activity_count_bound"));
    expect(await refusal(app, ped, EDITION, ["PILOT.PS.0911", 1, calendarVersion, "2026-09-11", null, null, lessonContent("no basis"), ped.userId])).toEqual(refused("lesson_edition_basis_check"));
    // The toggle is read per statement: off closes staff reads at once.
    await pilotToggle("staff_editorial", false);
    expect(await rows(app, ped, "select id from teka_v2_pilot.lesson_edition")).toEqual([]);
    await pilotToggle("staff_editorial", true);
    expect(await rows(app, ped, "select id::text from teka_v2_pilot.lesson_edition")).toEqual([{ id: e1.id }]);
  });

  it("publication: editorial_owner only, digest-bound, once; the pointer moves; a live Phase 02 assignment on the route refuses another lesson", async () => {
    expect(await refusal(app, ped, PUBLISH, [e1.id, e1.sha, null, null, ped.userId, "pedagogical_admin"])).toEqual(RLS);
    expect(await refusal(app, ped, PUBLISH, [e1.id, e1.sha, null, null, ped.userId, "editorial_owner"])).toEqual(RLS);
    expect(await refusal(app, own, PUBLISH, [e1.id, sha("ab"), null, null, own.userId, "editorial_owner"])).toEqual(refused("teka_v2_pilot_event_digest"));
    const published = await rows<{ id: string; seq: number }>(app, own, PUBLISH, [e1.id, e1.sha, null, null, own.userId, "editorial_owner"]);
    expect(published.map((r) => [typeof r.id, r.seq])).toEqual([["string", 1]]);
    expect(await refusal(app, own, PUBLISH, [e1.id, e1.sha, null, null, own.userId, "editorial_owner"])).toEqual(refused("teka_v2_pilot_event_transition"));
    expect(await rows(app, own, "select edition_id::text as e, assignment_date::text as d from teka_v2_pilot.visible_edition")).toEqual([{ e: e1.id, d: "2026-09-07" }]);
    const e4 = (await rows<{ id: string; sha: string }>(app, ped, EDITION, ["PILOT.PS.0910", 1, calendarVersion, "2026-09-10", null, objectiveVersion, lessonContent("E4"), ped.userId]))[0]!;
    expect(await refusal(app, own, PUBLISH, [e4.id, e4.sha, null, null, own.userId, "editorial_owner"])).toEqual(refused("teka_v2_pilot_foundation_overlap"));
  });

  it("07-C step-up (0029): a runtime publication consumes exactly one fresh password_totp proof of the context session; none, a password-only, an expired, another session's or an already used proof is refused", async () => {
    const e5 = (await rows<{ id: string; sha: string }>(app, ped, EDITION, ["PILOT.PS.0911", 1, calendarVersion, "2026-09-11", null, objectiveVersion, lessonContent("E5"), ped.userId]))[0]!;
    const args = [e5.id, e5.sha, null, null, own.userId, "editorial_owner"];
    const STEP = refused("teka_v2_pilot_step_up_required");
    const unused = async () => (await fx<{ n: number }>("select count(*)::int as n from auth_step_up where user_id = $1 and consumed_at is null", [own.userId]))[0]!.n;
    const addProof = (sessionId: string, method = "password_totp") =>
      inTx(app, null, () => app.query("insert into auth_step_up (session_id, user_id, method, security_epoch) select $1::uuid, $2::uuid, $3, st.security_epoch from auth_security_state st where st.user_id = $2::uuid", [sessionId, own.userId, method]));
    expect(await refusal(app, own, PUBLISH, args, false)).toEqual(STEP);
    await addProof(own.sessionId, "password");
    expect(await refusal(app, own, PUBLISH, args, false)).toEqual(STEP);
    await addProof(own.sessionId);
    await fx("begin; set local session_replication_role = replica; update auth_step_up set verified_at = statement_timestamp() - interval '601 seconds' where user_id = '" + own.userId + "' and consumed_at is null and method = 'password_totp'; commit");
    expect(await refusal(app, own, PUBLISH, args, false)).toEqual(STEP);
    const other = await rawSession(app, own.userId, "1 hour", { assurance: "password_totp", lifetime: "staff_absolute" });
    await addProof(other);
    expect(await refusal(app, own, PUBLISH, args, false)).toEqual(STEP);
    const before = await unused();
    await addProof(own.sessionId);
    expect(await unused()).toBe(before + 1);
    expect(await rows(app, own, "insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role) values ($1, 'published', $2, $3::uuid, $4, null, $5, $6) returning seq", args)).toEqual([{ seq: 1 }]);
    expect(await unused()).toBe(before);
    // Used: the next sensitive write of this session needs a new proof (withdrawal).
    expect(await refusal(app, own, WITHDRAW, [e5.id, e5.sha, "closed", own.userId, "editorial_owner"], false)).toEqual(STEP);
    expect(await rows(app, own, WITHDRAW, [e5.id, e5.sha, "closed", own.userId, "editorial_owner"])).toHaveLength(1);
  });

  it("immutability: no runtime UPDATE / DELETE; the migrator (owner) is refused by the guards too; the pointer moves through events only", async () => {
    for (const s of [
      "update teka_v2_pilot.lesson_edition set slot = 2",
      "delete from teka_v2_pilot.lesson_edition",
      "update teka_v2_pilot.edition_event set reason = 'x'",
      "delete from teka_v2_pilot.edition_event",
      "delete from teka_v2_pilot.visible_edition",
      "update teka_v2_pilot.runtime_toggle set family_read = true",
    ]) {
      expect([s, await refusal(app, own, s)]).toEqual([s, RLS]);
    }
    expect(await refusal(mig, null, "update teka_v2_pilot.lesson_edition set slot = 2")).toEqual(refused("teka_v2_pilot_immutable_row"));
    expect(await refusal(mig, null, "delete from teka_v2_pilot.lesson_edition")).toEqual(refused("teka_v2_pilot_immutable_row"));
    expect(await refusal(mig, null, "delete from teka_v2_pilot.edition_event")).toEqual(refused("teka_v2_pilot_immutable_row"));
    expect(await refusal(mig, null, "update teka_v2_pilot.visible_edition set published_at = now()")).toEqual(refused("teka_v2_pilot_pointer"));
    expect(await refusal(mig, null, "truncate teka_v2_pilot.lesson_edition cascade")).toEqual(refused("teka_v2_pilot_immutable_row"));
    expect(
      await refusal(mig, null, "insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, resume_policy, actor_user_id, actor_role) values ($1, 'superseded', $2, 'closed', $3, 'editorial_owner')", [
        e1.id,
        e1.sha,
        own.userId,
      ]),
    ).toEqual(refused("teka_v2_pilot_event_transition"));
  });

  it("FORCE row security: a recorder of the child starts the visible edition once (keyed, replayable); readers read; nobody else, not even the migrator", async () => {
    expect(await refusal(app, ownerA, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1"), sha("01"), ownerA.userId])).toEqual(RLS); // family toggles off
    await pilotToggle("family_read", true);
    expect(await refusal(app, ownerA, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1"), sha("01"), ownerA.userId])).toEqual(RLS); // progress off
    await pilotToggle("family_progress", true);
    const started = await rows<{ id: string; revision: number }>(app, ownerA, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1"), sha("01"), ownerA.userId]);
    expect(started.map((r) => [typeof r.id, r.revision])).toEqual([["string", 1]]);
    attempt1 = started[0]!.id;
    // Resend of the same keyed start: no second row (the API then reads the existing one by (enrollment, start key)).
    expect(await rows(app, ownerA, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1"), sha("01"), ownerA.userId])).toEqual([]);
    // Another key while this attempt is in progress: refused by the ROUTE's partial unique index (at most one open
    // attempt per enrollment and route), not by any per-edition key (several finished attempts per edition are allowed).
    expect(await refusal(app, ownerA, START_VALUES, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1b"), sha("01"), ownerA.userId])).toEqual({
      code: "23505",
      constraint: "lesson_attempt_one_open_uq",
    });
    // Read-only caregiver: reads, never records; other household, no context, the migrator: nothing.
    expect(await refusal(app, care, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s-care"), sha("01"), care.userId])).toEqual(RLS);
    const read = (who: Ids | null) => rows<{ id: string }>(app, who, "select id::text from teka_v2_pilot.lesson_attempt");
    expect(await read(ownerA)).toEqual([{ id: attempt1 }]);
    expect(await read(care)).toEqual([{ id: attempt1 }]);
    expect(await read(ownerB)).toEqual([]);
    expect(await read(null)).toEqual([]);
    expect(await read(ped)).toEqual([]);
    expect(await q(mig, "select id from teka_v2_pilot.lesson_attempt union all select attempt_id from teka_v2_pilot.attempt_event")).toEqual([]);
    expect((await fx<{ n: number }>("select count(*)::int as n from teka_v2_pilot.lesson_attempt"))[0]!.n).toBe(1);
    expect(await refusal(mig, null, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s-mig"), sha("01"), ownerA.userId])).toEqual(RLS);
    // Cross-household: another household's child or enrollment.
    expect(await refusal(app, ownerB, START, [hidB, childB, enrolA, e1.id, calendarVersion, "2026-09-07", key("s-b"), sha("01"), ownerB.userId])).toEqual(RLS);
    // Family edition reads: the visible edition of an enrolled route only.
    expect(await rows(app, ownerA, "select id::text from teka_v2_pilot.lesson_edition order by 1")).toEqual([{ id: e1.id }]);
    expect(await rows(app, ownerB, "select id::text from teka_v2_pilot.lesson_edition")).toEqual([]);
    expect(await rows(app, ownerA, "select id from teka_v2_pilot.edition_event")).toEqual([]);
    // family_read off closes the household zone at once.
    await pilotToggle("family_read", false);
    expect(await read(ownerA)).toEqual([]);
    await pilotToggle("family_read", true);
  });

  it("compare-and-set progress, replay refusal, forward cursor, finish with summary; a finished attempt is immutable; history is one row per revision", async () => {
    expect(await rows(app, ownerA, STEP, [attempt1, 1, 1, "in_progress", null, key("m2"), sha("02"), ownerA.userId])).toEqual([{ revision: 2 }]);
    expect(await rows(app, ownerA, STEP, [attempt1, 1, 1, "in_progress", null, key("m2x"), sha("02"), ownerA.userId])).toEqual([]); // stale expected revision
    expect(await refusal(app, ownerA, STEP, [attempt1, 2, 1, "in_progress", null, key("m2"), sha("02"), ownerA.userId])).toEqual(refused("teka_v2_pilot_attempt_replay"));
    expect(await refusal(app, ownerA, STEP, [attempt1, 2, 0, "in_progress", null, key("m3"), sha("03"), ownerA.userId])).toEqual(refused("teka_v2_pilot_attempt_cursor"));
    expect(await refusal(app, ownerA, STEP, [attempt1, 2, 3, "in_progress", null, key("m3"), sha("03"), ownerA.userId])).toEqual(refused("teka_v2_pilot_attempt_cursor"));
    expect(await refusal(app, ownerA, STEP, [attempt1, 2, 1, "completed", SUMMARY, key("m3"), sha("03"), ownerA.userId])).toEqual(refused("teka_v2_pilot_attempt_cursor"));
    expect(await refusal(app, ownerA, STEP, [attempt1, 2, 2, "completed", null, key("m3"), sha("03"), ownerA.userId])).toEqual(refused("lesson_attempt_summary_check"));
    expect(await rowCount(app, care, STEP, [attempt1, 2, 2, "completed", SUMMARY, key("m3"), sha("03"), care.userId])).toBe(0); // read grant only
    expect(await rows(app, ownerA, STEP, [attempt1, 2, 2, "completed", SUMMARY, key("m3"), sha("03"), ownerA.userId])).toEqual([{ revision: 3 }]);
    expect(await refusal(app, ownerA, STEP, [attempt1, 3, 2, "completed", SUMMARY, key("m4"), sha("04"), ownerA.userId])).toEqual(refused("teka_v2_pilot_attempt_finished"));
    expect(await refusal(app, ownerA, "update teka_v2_pilot.lesson_attempt set finished_at = null where id = $1", [attempt1])).toEqual(RLS);
    expect(await refusal(app, ownerA, "delete from teka_v2_pilot.lesson_attempt where id = $1", [attempt1])).toEqual(RLS);
    expect(await rows(app, ownerA, "select state, summary->>'activitiesDone' as done, finished_at is not null as f from teka_v2_pilot.lesson_attempt where id = $1", [attempt1])).toEqual([
      { state: "completed", done: "2", f: true },
    ]);
    expect(await rows(app, care, "select revision, kind, state, cursor, mutation_key as k from teka_v2_pilot.attempt_event where attempt_id = $1 order by revision", [attempt1])).toEqual([
      { revision: 1, kind: "started", state: "in_progress", cursor: 0, k: key("s1") },
      { revision: 2, kind: "progressed", state: "in_progress", cursor: 1, k: key("m2") },
      { revision: 3, kind: "finished", state: "completed", cursor: 2, k: key("m3") },
    ]);
    // History cannot be forged ahead or rewritten.
    expect(
      await refusal(
        app,
        ownerA,
        "insert into teka_v2_pilot.attempt_event (attempt_id, household_id, child_id, revision, kind, state, cursor, mutation_key, payload_sha256, recorded_by_user_id) values ($1, $2, $3, 4, 'progressed', 'in_progress', 2, $4, $5, $6)",
        [attempt1, hidA, childA, key("forged"), sha("05"), ownerA.userId],
      ),
    ).toEqual(refused("teka_v2_pilot_history_mismatch"));
    expect(await refusal(app, ownerA, "update teka_v2_pilot.attempt_event set cursor = 0 where attempt_id = $1", [attempt1])).toEqual(RLS);
  });

  it("replay storage: the start key stays unique per enrollment, a NEW key on the same edition is a separate attempt, the completed one is untouched; one open attempt per route", async () => {
    const before = await rows(app, ownerA, "select revision, state, cursor, summary, finished_at, last_mutation_key from teka_v2_pilot.lesson_attempt where id = $1", [attempt1]);
    // The completed attempt's start key is never reused (only the idempotency key is involved: the route is free).
    expect(await refusal(app, ownerA, START_VALUES, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1"), sha("01"), ownerA.userId])).toEqual({
      code: "23505",
      constraint: "lesson_attempt_idempotency_key",
    });
    // A new key on the same (enrollment, edition): a second attempt (replay), started fresh.
    const replay = await rows<{ id: string; revision: number }>(app, ownerA, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1r"), sha("06"), ownerA.userId]);
    expect(replay.map((r) => [typeof r.id, r.revision])).toEqual([["string", 1]]);
    const attempt1r = replay[0]!.id;
    expect(attempt1r).not.toBe(attempt1);
    // Its resend (same key) creates nothing; the conflict is on (enrollment, start key).
    expect(await rows(app, ownerA, START, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1r"), sha("06"), ownerA.userId])).toEqual([]);
    // While it is open, any other key on the route is refused by the partial route index.
    expect(await refusal(app, ownerA, START_VALUES, [hidA, childA, enrolA, e1.id, calendarVersion, "2026-09-07", key("s1s"), sha("07"), ownerA.userId])).toEqual({
      code: "23505",
      constraint: "lesson_attempt_one_open_uq",
    });
    // The completed predecessor and its history are exactly as they were.
    expect(await rows(app, ownerA, "select revision, state, cursor, summary, finished_at, last_mutation_key from teka_v2_pilot.lesson_attempt where id = $1", [attempt1])).toEqual(before);
    expect(await rows(app, ownerA, "select count(*)::int as n from teka_v2_pilot.attempt_event where attempt_id = $1", [attempt1])).toEqual([{ n: 3 }]);
    expect(
      await rows(app, ownerA, "select id::text as id, state from teka_v2_pilot.lesson_attempt where enrollment_id = $1 and edition_id = $2 order by started_at", [enrolA, e1.id]),
    ).toEqual([
      { id: attempt1, state: "completed" },
      { id: attempt1r, state: "in_progress" },
    ]);
    // Finishing the replay leaves two finished attempts on the edition (no per-edition key), and frees the route.
    expect(await rows(app, ownerA, STEP, [attempt1r, 1, 2, "completed", SUMMARY, key("m1r"), sha("08"), ownerA.userId])).toEqual([{ revision: 2 }]);
    expect(await refusal(app, ownerA, STEP, [attempt1r, 2, 2, "completed", SUMMARY, key("m2r"), sha("09"), ownerA.userId])).toEqual(refused("teka_v2_pilot_attempt_finished"));
    expect(await rows(app, ownerA, "select count(*)::int as n from teka_v2_pilot.lesson_attempt where edition_id = $1 and state = 'completed'", [e1.id])).toEqual([{ n: 2 }]);
  });

  it("supersession (compare-and-set on the route, audited): a 'closed' predecessor is never started again and may only be ended as-is; the successor then starts", async () => {
    const e2 = (await rows<{ id: string; sha: string }>(app, ped, EDITION, ["PILOT.PS.0908", 1, calendarVersion, "2026-09-08", null, objectiveVersion, lessonContent("E2"), ped.userId]))[0]!;
    await rows(app, own, PUBLISH, [e2.id, e2.sha, null, null, own.userId, "editorial_owner"]);
    const a2 = (await rows<{ id: string }>(app, ownerA, START, [hidA, childA, enrolA, e2.id, calendarVersion, "2026-09-08", key("s2"), sha("11"), ownerA.userId]))[0]!.id;
    const e2b = (await rows<{ id: string; sha: string }>(app, ped, EDITION, ["PILOT.PS.0908", 2, calendarVersion, "2026-09-08", null, objectiveVersion, lessonContent("E2 v2"), ped.userId]))[0]!;
    expect(await refusal(app, own, PUBLISH, [e2b.id, e2b.sha, null, null, own.userId, "editorial_owner"])).toEqual(refused("teka_v2_pilot_route_stale"));
    expect(await refusal(app, own, PUBLISH, [e2b.id, e2b.sha, e2.id, null, own.userId, "editorial_owner"])).toEqual(refused("edition_event_shape"));
    await rows(app, own, PUBLISH, [e2b.id, e2b.sha, e2.id, "closed", own.userId, "editorial_owner"]);
    expect(await rows(app, own, "select kind, resume_policy as p, actor_user_id::text as a from teka_v2_pilot.edition_event where edition_id = $1 order by seq", [e2.id])).toEqual([
      { kind: "published", p: null, a: own.userId },
      { kind: "superseded", p: "closed", a: own.userId },
    ]);
    expect(await rows(app, own, "select edition_id::text as e from teka_v2_pilot.visible_edition where assignment_date = '2026-09-08'")).toEqual([{ e: e2b.id }]);
    expect(await refusal(app, ownerA, STEP, [a2, 1, 1, "in_progress", null, key("m21"), sha("12"), ownerA.userId])).toEqual(refused("teka_v2_pilot_edition_closed"));
    expect(await refusal(app, ownerA, START_VALUES, [hidA, childA, enrolA, e2.id, calendarVersion, "2026-09-08", key("s2b"), sha("11"), ownerA.userId])).toEqual(
      refused("teka_v2_pilot_edition_not_startable"),
    );
    // The open predecessor attempt holds the route (its progress is preserved) until it is ended as-is.
    expect(await refusal(app, ownerA, START_VALUES, [hidA, childA, enrolA, e2b.id, calendarVersion, "2026-09-08", key("s2c"), sha("13"), ownerA.userId])).toEqual({
      code: "23505",
      constraint: "lesson_attempt_one_open_uq",
    });
    expect(await rows(app, ownerA, END, [a2, 1, SUMMARY, key("m22"), sha("14"), ownerA.userId])).toEqual([{ revision: 2 }]);
    const successor = await rows<{ id: string; revision: number }>(app, ownerA, START, [hidA, childA, enrolA, e2b.id, calendarVersion, "2026-09-08", key("s2c"), sha("13"), ownerA.userId]);
    expect(successor.map((r) => [typeof r.id, r.revision])).toEqual([["string", 1]]);
    // The family still reads the historical edition it has an attempt on.
    expect(await rows(app, ownerA, "select id::text from teka_v2_pilot.lesson_edition where id = $1", [e2.id])).toEqual([{ id: e2.id }]);
  });

  it("withdrawal (either staff role, reason and resume policy required): new starts refused, committed progress resumes under 'resume_allowed'", async () => {
    const e3 = (await rows<{ id: string; sha: string }>(app, ped, EDITION, ["PILOT.PS.0909", 1, calendarVersion, "2026-09-09", lessonVersion, null, lessonContent("E3"), ped.userId]))[0]!;
    await rows(app, own, PUBLISH, [e3.id, e3.sha, null, null, own.userId, "editorial_owner"]);
    const a3 = (await rows<{ id: string }>(app, ownerA, START, [hidA, childA, enrolA, e3.id, calendarVersion, "2026-09-09", key("s3"), sha("21"), ownerA.userId]))[0]!.id;
    expect(await refusal(app, ownerA, WITHDRAW, [e3.id, e3.sha, "resume_allowed", ownerA.userId, "pedagogical_admin"])).toEqual(RLS);
    const withdrawn = await rows<{ id: string; seq: number }>(app, ped, WITHDRAW, [e3.id, e3.sha, "resume_allowed", ped.userId, "pedagogical_admin"]);
    expect(withdrawn.map((r) => [typeof r.id, r.seq])).toEqual([["string", 2]]);
    expect(await refusal(app, own, WITHDRAW, [e3.id, e3.sha, "closed", own.userId, "editorial_owner"])).toEqual(refused("teka_v2_pilot_event_transition"));
    expect(await rows(app, own, "select 1 from teka_v2_pilot.visible_edition where edition_id = $1", [e3.id])).toEqual([]);
    expect(await refusal(app, ownerA, START_VALUES, [hidA, childA, enrolA, e3.id, calendarVersion, "2026-09-09", key("s3b"), sha("21"), ownerA.userId])).toEqual(
      refused("teka_v2_pilot_edition_not_startable"),
    );
    expect(await rows(app, ownerA, STEP, [a3, 1, 1, "in_progress", null, key("m31"), sha("22"), ownerA.userId])).toEqual([{ revision: 2 }]);
    expect(await rows(app, ownerA, STEP, [a3, 2, 2, "completed", SUMMARY, key("m32"), sha("23"), ownerA.userId])).toEqual([{ revision: 3 }]);
  });
});
