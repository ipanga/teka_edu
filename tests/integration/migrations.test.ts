/**
 * Migration safety (decision D9: forward-only, each run atomic) on disposable PostgreSQL
 * 17 databases:
 * - upgrade: a database at 0002 holding Phase 3A-shaped data, then every later migration
 *   (0003-0006) -> the data is intact, the household zone is under FORCE RLS, the 3A
 *   owner still reads and writes through the runtime role WITH a valid context and sees
 *   nothing without one;
 * - upgrade (Phase 3B.2): a database at 0004 holding Phase 3B.1 data (owner, children,
 *   enrollments, a pre-3B.2 fixture caregiver membership and grant), then 0005 + 0006 ->
 *   data intact, memberships at version 1 without invitation, the new tables under FORCE
 *   RLS, and the owner can invite and manage the existing caregiver;
 * - failed-migration atomicity: a deliberately broken migration appended after the
 *   reviewed ones (temporary copy outside the repository) aborts the WHOLE run: nothing
 *   of the pending migrations (or of the broken file) remains, on a clean database, on a
 *   0002 database and on a 0004 database;
 * - upgrade (Phase 3C.1): a database at 0008 holding family data, then 0009 + 0010 and the
 *   curriculum import -> data intact, the canonical revision sealed on the existing
 *   academic year; a broken migration after 0009/0010 leaves the 0008 state;
 * - upgrade (Phase 3C.2): a database at 0010 with the sealed curriculum and family data,
 *   then 0011 + 0012 -> data intact (the new enrollment candidate key accepts it), the
 *   publication tables empty, the learning tables under FORCE RLS; a broken migration after
 *   0011/0012 leaves the 0010 state;
 * - upgrade (Phase 3C.3): a database at 0012 holding learning records (session, binding,
 *   event), then 0013-0015 -> every existing learning row byte-identical, the observation
 *   table under FORCE RLS, no runtime INSERT on private ids; a broken migration after
 *   0013-0015 leaves the 0012 state;
 * - upgrade (Phase 3D.1): a database at 0015 holding identity, household, audit and curriculum
 *   rows, then 0016 -> every row of every existing table byte-identical, the mail outbox empty
 *   and without RLS; a broken migration after 0016 leaves the 0015 state;
 * - upgrade (Phase 3D.2): a database at 0016 holding published 3C fixture lessons and a pinned
 *   learning session, then 0017-0019 -> every existing row byte-identical, the availability of
 *   every existing lesson exactly as before (the narrow helper delta changes nothing without
 *   editorial events), no editorial row, no owner acceptance, the pinned session still writable;
 *   a broken migration after 0017-0019 leaves the 0016 state (helper body included);
 * - upgrade (Phase 3D.2, forward 0019 / R86): a database at the FROZEN 0018 holding a real
 *   fictional editorial history (reviewed, fixture-authorised and published September, a pinned
 *   session; no withdrawal, since every 0018 withdrawal fails) -> the old body refuses a NULL AND
 *   an explicit list with 55000, writing nothing and consuming no proof; a broken migration after
 *   0019 leaves the exact 0018 state (the old withdraw body, ACL and owner); then 0019 alone
 *   applies, is a no-op on re-run, keeps every row and the availability byte-identical, replaces
 *   ONLY the withdraw body (owner, ACL, definer, search_path and the other twelve definers
 *   unchanged), and an explicit-list then a whole-revision withdrawal, and explicit then whole
 *   restores, work on the upgraded database while the pinned session continues;
 * - upgrade (Phase 3E E1, forward 0020 / teka-lesson-rules/2; AUTHORED, prepared for Root's SQL
 *   gate): a database at 0019 holding a fictional editorial history -> a broken migration after
 *   0020 leaves the exact 0019 state; 0020 alone applies, is a no-op on re-run, keeps every row and
 *   the availability byte-identical, changes no existing function, and adds exactly the
 *   five-argument invoker helper (EXECUTE for teka_editor only). The earlier 0017-0019 blocks
 *   apply exactly their own journal prefix (folderWith(20)), so their meaning is unchanged;
 * - upgrade (Phase 3E A2, forward 0021 / effective teka-lesson-rules/2; AUTHORED, prepared for
 *   Root's SQL gate): a database at 0020 holding a fictional editorial history (an accepted
 *   September and a ready October revision, manifests WITHOUT lessonRules) -> a broken migration
 *   after 0021 leaves the exact 0020 state (functions and triggers included); 0021 alone applies,
 *   is a no-op on re-run, keeps every row and the availability byte-identical, replaces exactly
 *   the import, the presentation and the technical report (owner / ACL / definer flag / search_path
 *   unchanged), adds exactly the manifest-rules helper, its guard function and ONE trigger; the
 *   old revisions keep rules/1 (legacy_default) in a recomputed report and a new presentation,
 *   and a new import states rules/2 in its manifest, report and presentation. The 0020 block above
 *   applies exactly its own prefix (folderWith(21));
 * - clean apply and idempotent re-run are in database.test.ts.
 * The repository migrations are only read (copied to a temporary folder), never changed.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDbHandle } from "@/server/db/client";
import { withRequestContext } from "@/server/db/context";
import { createChild, listChildren } from "@/server/services/children";
import { listMyHouseholds } from "@/server/services/households";
import { importCurriculum } from "../../scripts/curriculum/import-lib";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { backdateOpenEnrollment, seedFictionalLessons, setLearningClock } from "../fixtures/learning/seed";
import {
  acceptedMonth,
  buildEditorialWorld,
  dropEditorialWorld,
  ed,
  editorialFingerprint,
  importMonth,
  json,
  makeReady,
  present as presentRevision,
  stepUp,
  type EdWorld,
  type Revision,
} from "./helpers/editorial";
import { api } from "./helpers/learning";
import { fictional, inTx, rawAdult, rows, setContext, type Ids } from "./helpers/rls";
import { createTestDb, type TestDb } from "./helpers/test-db";

type Journal = { version: string; dialect: string; entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] };
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as Journal;
const scratch: string[] = [];

/** A temporary copy of the first `count` reviewed migrations, optionally plus a broken one. */
function folderWith(count: number, broken?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "teka-mig-"));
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
/** The identity facts of an ordinary parent password session (Phase 3B.3 Identity shape). */
const parentSession = {
  email: "",
  sessionExpiresAt: new Date(),
  assurance: "password" as const,
  lifetime: "parent_sliding" as const,
  authenticatedAt: new Date(),
  staffRoles: [],
  mfaEnrolled: false,
};
/** Every reviewed migration of the repository (0000-0006 in Phase 3B.2). */
const ALL = journal.entries.length;

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

describe("the reviewed journal", () => {
  it("keeps the Phase 3A and 3B entries unchanged and appends 0009 and 0010 (Phase 3C.1), 0011 and 0012 (Phase 3C.2), 0013-0015 (Phase 3C.3), 0016 (Phase 3D.1), then 0017, 0018 and the forward 0019 (Phase 3D.2), then the forwards 0020 (Phase 3E E1), 0021 (Phase 3E A2), 0022 (Phase 3E B/C/D), 0023 (OVH S3), the additive 0024 (V2 Phase 02) and the additive 0025 (V2 Phase 03 pilot)", () => {
    expect(journal.entries.map((e) => [e.idx, e.tag, e.when])).toEqual([
      [0, "0000_foundation_schema", 1792970591053],
      [1, "0001_security_invariants_and_grants", 1792970635058],
      [2, "0002_auth_id_defaults_and_insert_guard", 1792972863522],
      [3, "0003_children_enrollments_grants", 1792991970390],
      [4, "0004_rls_context_and_policies", 1792992008009],
      [5, "0005_invitations_and_membership_links", 1793011066410],
      [6, "0006_invitation_rls_context_and_grants", 1793011089296],
      [7, "0007_account_and_staff_mfa", 1793040650787],
      [8, "0008_mfa_invariants_and_grants", 1793040651476],
      [9, "0009_curriculum_projection", journal.entries[9]!.when],
      [10, "0010_curriculum_invariants_and_grants", journal.entries[10]!.when],
      [11, "0011_publication_and_sessions", journal.entries[11]!.when],
      [12, "0012_learning_rls_and_invariants", journal.entries[12]!.when],
      [13, "0013_observations", journal.entries[13]!.when],
      [14, "0014_observation_rls_and_invariants", journal.entries[14]!.when],
      [15, "0015_learning_reference_guards", journal.entries[15]!.when],
      [16, "0016_mail_outbox", journal.entries[16]!.when],
      [17, "0017_editorial_workflow", journal.entries[17]!.when],
      [18, "0018_editorial_roles_and_functions", 1793187942766],
      [19, "0019_editorial_withdraw_record_variable", journal.entries[19]!.when],
      [20, "0020_editorial_lesson_rules_v2", journal.entries[20]!.when],
      [21, "0021_editorial_lesson_rules_effective", journal.entries[21]!.when],
      // Phase 3E B/C/D: the forward 0022 (canonical readiness); the 22 entries above are the frozen prefix.
      [22, "0022_editorial_canonical_readiness", journal.entries[22]!.when],
      // OVH S3: the forward 0023 (production purpose, Codex-reviewed).
      [23, "0023_production_purpose", journal.entries[23]!.when],
      // V2 Phase 02: exactly ONE additive 0024 (the separate V2 schema; also pinned in tests/unit/production-purpose.test.ts).
      [24, "0024_v2_foundations", 1796336400000],
      // V2 Phase 03: exactly ONE additive 0025 (the separate pilot schema teka_v2_pilot).
      [25, "0025_v2_pilot", journal.entries[25]?.when],
      // V2 Phase 05-B: the forward 0026 (canonical release track, closed by default).
      [26, "0026_v2_release", journal.entries[26]?.when],
      // V2 Phase 06: the forward 0027 (calendar-driven learning days replace the September window).
      [27, "0027_v2_calendar_learning_days", journal.entries[27]?.when],
      // V2 Phase 07-B.1: the forward 0028 (resumable flag, fixture history policy; prepared, not applied to production).
      [28, "0028_v2_resume_and_history", journal.entries[28]?.when],
      // V2 Phase 07-C: the forward 0029 (Superadmin security functions, pilot step-up trigger; prepared, not applied to production).
      [29, "0029_v2_security_admin", 1797300000000],
      // V2 Phase 07-C: the forward 0030 (local Superadmin console; prepared, not applied to production).
      [30, "0030_v2_superadmin_console", 1797400000000],
      // V2 Phase 07-D.1: the forward 0031 (not-assessed side table, rollback preflight counter; prepared, not applied to production).
      [31, "0031_v2_not_assessed", 1797500000000],
      // V2 Phase 09-A: the forward 0032 (pilot programme table; prepared, not applied to production).
      [32, "0032_v2_pilot_programme", 1797600000000],
      // V2 Phase 10-A: the forward 0033 (pilot programme window up to one school year; prepared, not applied to production).
      [33, "0033_v2_programme_school_year", 1797700000000],
    ]);
    expect(journal.entries[24]!.tag).toMatch(/^0024_[a-z0-9_]*v2[a-z0-9_]*$/);
    // Every general upgrade / atomicity block below uses ALL, so it now applies the reviewed 0024 and 0025 too.
    expect(ALL).toBe(34);
    for (let i = 1; i < ALL; i++) expect(journal.entries[i]!.when).toBeGreaterThan(journal.entries[i - 1]!.when);
  });
});

describe("upgrade from a Phase 3A database (0002) holding data", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let hid: string;

  beforeAll(async () => {
    t = await createTestDb("upgrade", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(3))).toEqual({ applied: 3, total: 3 });
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    // Phase 3A-shaped data written exactly as the 3A runtime role could (no RLS yet).
    owner = await rawAdult(app, fictional("p3a.owner"));
    hid = crypto.randomUUID();
    await inTx(app, null, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3A', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
      await app.query(
        "insert into idempotency_record (actor_user_id, operation, idempotency_key, request_fingerprint, response_status, response_body, expires_at) values ($1, 'household.create_initial', gen_random_uuid(), repeat('a', 64), 201, '{}'::jsonb, now() + interval '1 day')",
        [owner.userId],
      );
    });
    expect((await app.query("select count(*)::int as n from household")).rows[0]).toEqual({ n: 1 }); // 3A: no RLS
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies every later migration (0003-0010) on top, atomically, and is then a no-op", async () => {
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 3, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
  });

  it("keeps the 3A data (ground truth through the PRIVILEGED FIXTURE) and puts it under FORCE RLS", async () => {
    const fx = new pg.Client({ connectionString: t.fixtureUrl });
    await fx.connect();
    try {
      expect((await fx.query("select display_name from household where id = $1", [hid])).rows).toEqual([{ display_name: "Foyer 3A" }]);
      expect((await fx.query("select count(*)::int as n from idempotency_record where actor_user_id = $1", [owner.userId])).rows[0]).toEqual({ n: 1 });
      expect((await fx.query("select relforcerowsecurity as f from pg_class where relname = 'household'")).rows[0]).toEqual({ f: true });
    } finally {
      await fx.end();
    }
  });

  it("the 3A owner reads through the runtime role only with a valid context, and can now add a child", async () => {
    expect(await rows(app, null, "select id from household")).toEqual([]);
    expect(await rows(app, null, "select id from idempotency_record")).toEqual([]);
    expect((await rows<{ id: string }>(app, owner, "select id from household")).map((r) => r.id)).toEqual([hid]);
    expect((await rows<{ n: number }>(app, owner, "select count(*)::int as n from idempotency_record"))[0]!.n).toBe(1);
    const handle = createDbHandle(t.appUrl, 2);
    try {
      const out = await withRequestContext(handle.db, owner, async (tx) => {
        const hh = await listMyHouseholds(tx, { ...owner, ...parentSession });
        const created = await createChild(tx, { ...owner, ...parentSession }, hid, { preferredName: "Ama", level: "PS", academicYear: "2026-2027", startDate: null }, crypto.randomUUID(), "req_upgrade");
        const list = await listChildren(tx, { ...owner, ...parentSession }, hid);
        return { hh: hh.map((h) => h.id), created: created.kind, names: list?.children.map((c) => c.preferredName) };
      });
      expect(out).toEqual({ hh: [hid], created: "ok", names: ["Ama"] });
    } finally {
      await handle.pool.end();
    }
  });
});

describe("upgrade from a Phase 3B.1 database (0004) holding data", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let care: Ids;
  let hid: string;
  let child: string;
  let careMembership: string;

  beforeAll(async () => {
    t = await createTestDb("upgrade3b1", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(5))).toEqual({ applied: 5, total: 5 });
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    // Phase 3B.1-shaped data, written as the 3B.1 runtime role could (valid context).
    owner = await rawAdult(app, fictional("p3b1.owner"));
    care = await rawAdult(app, fictional("p3b1.care"));
    hid = crypto.randomUUID();
    child = crypto.randomUUID();
    await inTx(app, owner, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3B1', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, 'Mila', $3)", [child, hid, owner.userId]);
      await app.query(
        "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, '2026-2027', '2026-09-01', '2027-07-02', 'PS', $3)",
        [hid, child, owner.userId],
      );
    });
    // The 3B.1 caregiver state existed only as a labelled PRIVILEGED FIXTURE (superuser).
    const fx = new pg.Client({ connectionString: t.fixtureUrl });
    await fx.connect();
    try {
      careMembership = (await fx.query<{ id: string }>("insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver') returning id", [hid, care.userId])).rows[0]!.id;
      await fx.query("insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, 'read', $4)", [hid, careMembership, child, owner.userId]);
    } finally {
      await fx.end();
    }
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies 0005-0010 on top, atomically, and is then a no-op", async () => {
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 5, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
  });

  it("keeps the 3B.1 data; existing memberships are version 1 without invitation; the new tables are under FORCE RLS", async () => {
    const fx = new pg.Client({ connectionString: t.fixtureUrl });
    await fx.connect();
    try {
      expect((await fx.query("select role, version, invitation_id from household_membership where household_id = $1 order by role desc", [hid])).rows).toEqual([
        { role: "owner", version: 1, invitation_id: null },
        { role: "caregiver", version: 1, invitation_id: null },
      ]);
      expect((await fx.query("select count(*)::int as n from child_grant where membership_id = $1 and revoked_at is null", [careMembership])).rows[0]).toEqual({ n: 1 });
      expect(
        (await fx.query("select relname, relrowsecurity as r, relforcerowsecurity as f from pg_class where relname in ('household_invitation', 'invitation_child_grant') order by 1")).rows,
      ).toEqual([
        { relname: "household_invitation", r: true, f: true },
        { relname: "invitation_child_grant", r: true, f: true },
      ]);
    } finally {
      await fx.end();
    }
  });

  it("the 3B.1 caregiver still reads only the granted child; the owner can now invite and end the legacy caregiver membership through the runtime role", async () => {
    expect((await rows<{ id: string }>(app, care, "select id from child_profile")).map((r) => r.id)).toEqual([child]);
    const ownerMembership = (await rows<{ id: string }>(app, owner, "select id from household_membership where user_id = $1", [owner.userId]))[0]!.id;
    await inTx(app, owner, async () => {
      await app.query(
        "insert into household_invitation (household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) values ($1, $2, repeat('b', 64), $3, $4)",
        [hid, fictional("p3b1.invitee"), ownerMembership, owner.userId],
      );
      await app.query("update child_grant set revoked_at = now(), revoked_by_user_id = $2 where membership_id = $1 and revoked_at is null", [careMembership, owner.userId]);
      const ended = await app.query("update household_membership set status = 'removed' where id = $1 returning version, ended_at is not null as ended", [careMembership]);
      expect(ended.rows).toEqual([{ version: 2, ended: true }]);
    });
    expect(await rows(app, care, "select id from child_profile")).toEqual([]);
    expect((await rows<{ n: number }>(app, owner, "select count(*)::int as n from household_invitation"))[0]!.n).toBe(1);
  });
});

describe("upgrade from a Phase 3B.2 database (0006) holding data and LIVE parent sessions", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let hid: string;

  beforeAll(async () => {
    t = await createTestDb("upgrade3b2", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(7))).toEqual({ applied: 7, total: 7 });
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    owner = await rawAdult(app, fictional("p3b2.owner")); // a live 3B.2 session (no assurance columns yet)
    hid = crypto.randomUUID();
    await inTx(app, owner, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3B2', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
    });
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies 0007-0010 on top, atomically, and is then a no-op", async () => {
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 7, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
  });

  it("back-fills a security state per adult and every live session as a parent password session (defaults then dropped); the session stays valid", async () => {
    const fx = new pg.Client({ connectionString: t.fixtureUrl });
    await fx.connect();
    try {
      expect((await fx.query("select credential_version::int as cv, security_epoch::int as ep from auth_security_state where user_id = $1", [owner.userId])).rows).toEqual([{ cv: 1, ep: 1 }]);
      expect(
        (await fx.query("select teka_assurance as a, teka_lifetime as l, teka_credential_version::int as cv, teka_proof_security_epoch::int as ep, teka_authenticated_at = created_at as at from auth_session where id = $1", [owner.sessionId])).rows,
      ).toEqual([{ a: "password", l: "parent_sliding", cv: 1, ep: 1, at: true }]);
      const defaults = await fx.query<{ c: string }>(
        "select column_name as c from information_schema.columns where table_name = 'auth_session' and column_name like 'teka\\_%' and column_default is not null",
      );
      expect(defaults.rows).toEqual([]);
    } finally {
      await fx.end();
    }
    // The 3B.2 owner keeps working through the runtime role with the SAME session.
    expect((await rows<{ id: string }>(app, owner, "select id from household")).map((r) => r.id)).toEqual([hid]);
  });
});

describe("upgrade from a Phase 3B.3 database (0008) holding family data, then the curriculum import (Phase 3C.1)", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let hid: string;
  let child: string;

  beforeAll(async () => {
    t = await createTestDb("upgrade3b3", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(9))).toEqual({ applied: 9, total: 9 });
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    owner = await rawAdult(app, fictional("p3b3.owner"));
    hid = crypto.randomUUID();
    child = crypto.randomUUID();
    await inTx(app, owner, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3B3', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, 'Lina', $3)", [child, hid, owner.userId]);
      await app.query(
        "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, '2026-2027', '2026-09-01', '2027-07-02', 'GS', $3)",
        [hid, child, owner.userId],
      );
    });
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies 0009 + 0010 on top, atomically, and is then a no-op; the import then seals the canonical revision on the existing academic year", async () => {
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 9, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    expect(await importCurriculum(t.migratorUrl)).toMatchObject({ status: "imported", revisionId: "curriculum-2026-2027-6137ecf47a6c" });
    expect(await importCurriculum(t.migratorUrl)).toMatchObject({ status: "unchanged" });
  });

  it("keeps the 3B family data and its enrollment on the same academic year row; the owner still reads it only with a valid context", async () => {
    expect((await rows<{ id: string; level: string }>(app, owner, "select child_id as id, level from child_enrollment")).map((r) => [r.id, r.level])).toEqual([[child, "GS"]]);
    expect(await rows(app, null, "select id from child_profile")).toEqual([]);
    expect((await app.query("select count(*)::int as n from academic_year")).rows[0]).toEqual({ n: 1 });
    expect((await app.query("select count(*)::int as n from lesson_slot where level = 'GS'")).rows[0]).toEqual({ n: 213 });
  });
});

describe("upgrade from a Phase 3C.1 database (0010, sealed curriculum) holding family data (Phase 3C.2)", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let child: string;

  beforeAll(async () => {
    t = await createTestDb("upgrade3c1", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(11))).toEqual({ applied: 11, total: 11 });
    expect(await importCurriculum(t.migratorUrl)).toMatchObject({ status: "imported" });
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    owner = await rawAdult(app, fictional("p3c1.owner"));
    const hid = crypto.randomUUID();
    child = crypto.randomUUID();
    await inTx(app, owner, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3C1', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, 'Lina', $3)", [child, hid, owner.userId]);
      await app.query(
        "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, '2026-2027', '2026-09-01', '2027-07-02', 'PS', $3)",
        [hid, child, owner.userId],
      );
    });
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies 0011 + 0012 (and the later 0013-0015) on top, then is a no-op; family data intact, publication tables empty, learning tables FORCE RLS; the curriculum re-verifies unchanged", async () => {
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 11, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    expect(await importCurriculum(t.migratorUrl)).toMatchObject({ status: "unchanged" });
    expect((await rows<{ id: string; level: string }>(app, owner, "select child_id as id, level from child_enrollment")).map((r) => [r.id, r.level])).toEqual([[child, "PS"]]);
    expect((await app.query("select (select count(*) from lesson_revision)::int as l, (select count(*) from owner_decision)::int as d, (select count(*) from published_lesson)::int as p")).rows[0]).toEqual({ l: 0, d: 0, p: 0 });
    expect((await app.query("select relname, relforcerowsecurity as f from pg_class where relname in ('learning_session', 'session_day_binding', 'activity_event') order by 1")).rows).toEqual([
      { relname: "activity_event", f: true },
      { relname: "learning_session", f: true },
      { relname: "session_day_binding", f: true },
    ]);
  });
});

describe("upgrade from a Phase 3C.2 database (0012) holding learning records (Phase 3C.3)", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let hid: string;
  let child: string;
  let session: string;
  const zone = async () =>
    (
      await t.fixtureHandle().pool.query<{ s: string; b: string; e: string }>(
        "select (select md5(string_agg(x::text, '|' order by x::text)) from learning_session x) as s, (select md5(string_agg(x::text, '|' order by x::text)) from session_day_binding x) as b, (select md5(string_agg(x::text, '|' order by x::text)) from activity_event x) as e",
      )
    ).rows[0];

  beforeAll(async () => {
    t = await createTestDb("upgrade3c2", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(13))).toEqual({ applied: 13, total: 13 });
    await importCurriculum(t.migratorUrl);
    const seeded = await seedFictionalLessons(t.fixtureUrl);
    await setLearningClock(t.fixtureUrl, "2026-10-21");
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    owner = await rawAdult(app, fictional("p3c2.owner"));
    hid = crypto.randomUUID();
    child = crypto.randomUUID();
    const rev = seeded.lessonRevisionIds["PS:2026-10-21"]!;
    const enrollment = await inTx(app, owner, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3C2', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, 'Maëlys', $3)", [child, hid, owner.userId]);
      const e = await app.query<{ id: string }>(
        "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, '2026-2027', '2026-09-01', '2027-07-02', 'PS', $3) returning id",
        [hid, child, owner.userId],
      );
      return e.rows[0]!.id;
    });
    await backdateOpenEnrollment(t.fixtureUrl, child, "2026-10-12T08:00:00+01:00");
    session = await inTx(app, owner, async () => {
      // A 0012-era runtime writer could still name the session id (revoked by 0015).
      const sid = crypto.randomUUID();
      await app.query(
        "insert into learning_session (id, household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, content_origin, started_on, activity_count, created_by_user_id) select $1, $2, $3, $4, 'PS', '2026-2027', $5, '2026-10-21', 'fictional_fixture', '2026-10-21', l.activity_count, $6 from lesson_revision l where l.id = $5",
        [sid, hid, child, enrollment, rev, owner.userId],
      );
      await app.query("insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, '2026-10-21', $2, $3)", [child, sid, hid]);
      await app.query(
        "insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, actual_local_date, recorded_by_user_id) values ($1, $2, $3, $4, 'session_started', '2026-10-21', $5)",
        [hid, child, sid, rev, owner.userId],
      );
      return sid;
    });
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies 0013-0015 on top, then is a no-op; every existing learning row is byte-identical; the reference guards and the id privilege apply to NEW writes only", async () => {
    const before = await zone();
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 13, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    expect(await zone()).toEqual(before);
    expect((await rows<{ n: number }>(app, owner, "select count(*)::int as n from activity_event where session_id = $1", [session]))[0]!.n).toBe(1);
    expect((await app.query("select relforcerowsecurity as f from pg_class where relname = 'observation'")).rows).toEqual([{ f: true }]);
    expect(
      (
        await app.query(
          "select has_column_privilege('teka_app', 'public.learning_session', 'id', 'INSERT') as s, has_column_privilege('teka_app', 'public.activity_event', 'id', 'INSERT') as e, has_column_privilege('teka_app', 'public.observation', 'id', 'INSERT') as o",
        )
      ).rows[0],
    ).toEqual({ s: false, e: false, o: false });
  });
});

describe("upgrade from a Phase 3C database (0015) holding identity, audit and curriculum rows (Phase 3D.1)", () => {
  let t: TestDb;
  /** md5 of every row of every pre-existing public table (labelled superuser fixture: sees through RLS). */
  const fingerprint = async (tables: string[]) => {
    const out: Record<string, string> = {};
    for (const name of tables) {
      if (!/^[a-z_]+$/.test(name)) throw new Error("unexpected table name");
      out[name] = (await t.fixtureHandle().pool.query<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${name} x`)).rows[0]!.h;
    }
    return out;
  };

  beforeAll(async () => {
    t = await createTestDb("upgrade3d1", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(16))).toEqual({ applied: 16, total: 16 });
    await importCurriculum(t.migratorUrl);
    const app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    try {
      const o = await rawAdult(app, fictional("p3d1.owner"));
      const hid = crypto.randomUUID();
      await inTx(app, o, async () => {
        await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, o.userId]);
        await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      });
      await app.query("insert into audit_event (actor_type, action, outcome) values ('system', 'test.before_mail_outbox', 'success')");
    } finally {
      await app.end();
    }
  });
  afterAll(async () => {
    await t?.drop();
  });

  it("applies 0016 (and the later 3D.2 migrations), then is a no-op; every row of every existing table is byte-identical; the outbox starts empty", async () => {
    const tables = (await t.fixtureHandle().pool.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.t);
    expect(tables).not.toContain("mail_outbox");
    const before = await fingerprint(tables);
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL - 16, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    expect(await fingerprint(tables)).toEqual(before);
    expect((await t.fixtureHandle().pool.query("select count(*)::int as n from mail_outbox")).rows[0]).toEqual({ n: 0 });
    expect((await t.fixtureHandle().pool.query("select relrowsecurity as r, relforcerowsecurity as f from pg_class where relname = 'mail_outbox'")).rows[0]).toEqual({ r: false, f: false });
  });
});

describe("upgrade from a Phase 3D.1 database (0016) holding published 3C fixture lessons and a pinned learning session (Phase 3D.2)", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: Ids;
  let seeded: Awaited<ReturnType<typeof seedFictionalLessons>>;
  const fingerprint = async (tables: string[]) => {
    const out: Record<string, string> = {};
    for (const name of tables) {
      if (!/^[a-z_]+$/.test(name)) throw new Error("unexpected table name");
      out[name] = (await t.fixtureHandle().pool.query<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${name} x`)).rows[0]!.h;
    }
    return out;
  };
  const availability = async () =>
    (
      await t.fixtureHandle().pool.query<{ k: string; p: boolean; c: string | null }>(
        "select l.level || ':' || l.lesson_date::text as k, public.teka_lesson_revision_is_publishable(l.id) as p, public.teka_current_lesson(l.academic_year_id, l.level, l.lesson_date)::text as c from lesson_revision l order by 1",
      )
    ).rows;

  beforeAll(async () => {
    t = await createTestDb("upgrade3d2", { migrate: false });
    expect(await runMigrations(t.migratorUrl, folderWith(17))).toEqual({ applied: 17, total: 17 });
    await importCurriculum(t.migratorUrl);
    seeded = await seedFictionalLessons(t.fixtureUrl);
    await setLearningClock(t.fixtureUrl, "2026-10-21");
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    owner = await rawAdult(app, fictional("p3d2.owner"));
    const hid = crypto.randomUUID();
    const child = crypto.randomUUID();
    const rev = seeded.lessonRevisionIds["PS:2026-10-21"]!;
    await inTx(app, owner, async () => {
      await app.query("insert into household (id, display_name, created_by_user_id) values ($1, 'Foyer 3D2', $2)", [hid, owner.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, owner.userId]);
      await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, 'Maëlys', $3)", [child, hid, owner.userId]);
      await app.query(
        "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, '2026-2027', '2026-09-01', '2027-07-02', 'PS', $3)",
        [hid, child, owner.userId],
      );
    });
    await backdateOpenEnrollment(t.fixtureUrl, child, "2026-10-12T08:00:00+01:00");
    await inTx(app, owner, async () => {
      const s = await app.query<{ id: string }>(
        "insert into learning_session (household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, content_origin, started_on, activity_count, created_by_user_id) select $1, $2, e.id, 'PS', '2026-2027', $3, '2026-10-21', 'fictional_fixture', '2026-10-21', l.activity_count, $4 from lesson_revision l, child_enrollment e where l.id = $3 and e.child_id = $2 and e.closed_at is null returning id",
        [hid, child, rev, owner.userId],
      );
      await app.query("insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, '2026-10-21', $2, $3)", [child, s.rows[0]!.id, hid]);
    });
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });

  it("applies 0017, 0018 and the forward 0019 only, then is a no-op; every existing row is byte-identical; availability of the existing publications is unchanged; no editorial row exists", async () => {
    const tables = (await t.fixtureHandle().pool.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.t);
    expect(tables).not.toContain("editorial_workflow_event");
    const before = await fingerprint(tables);
    const availBefore = await availability();
    expect(availBefore.filter((x) => x.p).length).toBeGreaterThan(0);
    // Exactly the Phase 3D.2 journal (0000-0019); the Phase 3E forward 0020 has its own upgrade block below.
    expect(await runMigrations(t.migratorUrl, folderWith(20))).toEqual({ applied: 3, total: 20 });
    expect(await runMigrations(t.migratorUrl, folderWith(20))).toEqual({ applied: 0, total: 20 });
    expect(await fingerprint(tables)).toEqual(before);
    // The narrow helper delta: with no visibility change and no withdrawal, exactly the 0012 answers.
    expect(await availability()).toEqual(availBefore);
    for (const e of ["editorial_media", "editorial_workflow_event", "editorial_publication_event", "owner_decision_attestation", "owner_visibility_change"]) {
      expect([e, (await t.fixtureHandle().pool.query(`select count(*)::int as n from public.${e}`)).rows[0]]).toEqual([e, { n: 0 }]);
    }
    expect((await t.fixtureHandle().pool.query("select count(*)::int as n from owner_decision where decision_kind = 'owner_acceptance'")).rows[0]).toEqual({ n: 0 });
    expect((await t.fixtureHandle().pool.query("select count(*)::int as n from pg_proc where pg_get_userbyid(proowner) = 'teka_editor'")).rows[0]).toEqual({ n: 13 });
    // The pinned session keeps working after the upgrade (an event on its own day).
    expect(
      await inTx(app, owner, async () =>
        (
          await app.query(
            "insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, activity_index, actual_local_date, recorded_by_user_id) select s.household_id, s.child_id, s.id, s.planned_lesson_revision_id, 'activity_done', 1, '2026-10-21', $1 from learning_session s returning id",
            [owner.userId],
          )
        ).rowCount,
      ),
    ).toBe(1);
  });
});

describe("upgrade from a Phase 3D.2 database at the FROZEN 0018 holding a fictional editorial history (forward 0019, R86)", () => {
  let ew: EdWorld;
  let sept: Revision;
  const START = { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" };
  const q = async <T extends pg.QueryResultRow>(statement: string, params: unknown[] = []) => (await ew.t.fixtureHandle().pool.query<T>(statement, params)).rows;
  /** Every row of every public table (md5 per table) and the journal length. */
  const state = async () => {
    const out: Record<string, string> = {};
    for (const { t: name } of await q<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")) {
      if (!/^[a-z_]+$/.test(name)) throw new Error("unexpected table name");
      out[name] = (await q<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${name} x`))[0]!.h;
    }
    out["journal"] = String((await q<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n);
    out["availability"] = JSON.stringify(
      await q("select l.level || ':' || l.lesson_date::text as k, public.teka_lesson_revision_is_publishable(l.id) as p, public.teka_current_lesson(l.academic_year_id, l.level, l.lesson_date)::text as c from lesson_revision l order by 1"),
    );
    return out;
  };
  type Def = { name: string; d: string; acl: string; owner: string; sd: boolean; cfg: string };
  const definers = () =>
    q<Def>(
      "select p.proname as name, pg_get_functiondef(p.oid) as d, p.proacl::text as acl, pg_get_userbyid(p.proowner) as owner, p.prosecdef as sd, p.proconfig::text as cfg from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'teka\\_editorial\\_%' order by p.proname, p.oid",
    );
  const withdrawOf = (defs: Def[]) => defs.find((x) => x.name === "teka_editorial_withdraw")!;
  const GS_0903 = [{ level: "GS", date: "2026-09-03" }];
  /**
   * A withdrawal called directly as teka_app with the pedagogical admin's context (`lessons` null =
   * the whole revision). Answers "ok" after a commit, or the SQLSTATE after an always-run rollback.
   */
  const withdrawAs = async (lessons: { level: string; date: string }[] | null, reason: string): Promise<string> => {
    const c = new pg.Client({ connectionString: ew.t.appUrl });
    await c.connect();
    try {
      await c.query("begin");
      await setContext(c, ew.ped);
      await c.query("select public.teka_editorial_withdraw($1::uuid, $2, $3::jsonb, $4)", [sept.revisionId, sept.sha, lessons === null ? null : JSON.stringify(lessons), reason]);
      await c.query("commit");
      return "ok";
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      return (e as { code?: string }).code ?? "error";
    } finally {
      await c.end();
    }
  };
  const unconsumed = async () => (await q<{ n: number }>("select count(*)::int as n from auth_step_up where session_id = $1 and consumed_at is null and method = 'password_totp'", [ew.ped.sessionId]))[0]!.n;
  const history = () =>
    q("select kind, count(*)::int as n from editorial_publication_event where package_revision_id = $1 and kind in ('withdrawn', 'restored') group by 1 order by 1", [sept.revisionId]);
  const current = async (level: string, date: string) => (await q<{ c: string | null }>("select public.teka_current_lesson('2026-2027', $1, $2::date)::text as c", [level, date]))[0]!.c;
  const lessonId = async (level: string, date: string) =>
    (await q<{ id: string }>("select id::text from lesson_revision where package_revision_id = $1 and level = $2 and lesson_date = $3::date", [sept.revisionId, level, date]))[0]!.id;

  beforeAll(async () => {
    ew = await buildEditorialWorld("upgrade3d2f", { migrationsFolder: folderWith(19) });
    expect((await q<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n).toBe(19);
    // The real 0018 history: September imported, reviewed, fixture-authorised (never an owner acceptance) and published; a pinned session.
    sept = await acceptedMonth(ew, "2026-09", { illustrate: true });
    expect((await api.start(ew.parentA, ew.psA, START)).status).toBe(201);
    expect(await q("select decision_kind from owner_decision where package_revision_id = $1", [sept.revisionId])).toEqual([{ decision_kind: "fixture_authorization" }]);
    expect((await q("select count(*)::int as n from published_lesson where package_revision_id = $1", [sept.revisionId]))[0]).toEqual({ n: 44 });
    // No withdrawal exists before the upgrade: every 0018 withdrawal fails (R86; negative control below).
    expect(await history()).toEqual([]);
  }, 600_000);
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    vi.useRealTimers();
    await dropEditorialWorld(ew);
  });

  it("negative controls on the FROZEN 0018 body: a whole-revision (NULL) AND an explicit-list withdrawal both fail with 55000 (record l not assigned), write nothing and consume no proof", async () => {
    expect(withdrawOf(await definers()).d).toContain("\n  l record;\n");
    await stepUp(ew, ew.ped);
    expect(await unconsumed()).toBe(1);
    const before = await editorialFingerprint(ew.t);
    const avail = (await state()).availability;
    expect(await withdrawAs(null, "[FICTIF] Retrait complet (corps 0018)")).toBe("55000");
    expect(await editorialFingerprint(ew.t)).toEqual(before);
    expect(await unconsumed()).toBe(1);
    expect(await withdrawAs(GS_0903, "[FICTIF] Retrait ciblé (corps 0018)")).toBe("55000");
    expect(await editorialFingerprint(ew.t)).toEqual(before);
    expect(await unconsumed()).toBe(1);
    expect((await state()).availability).toBe(avail);
    expect(await history()).toEqual([]);
  });

  it("a broken migration after 0019 leaves the exact 0018 state: rows, availability, journal, the old withdraw body, its owner and ACL; no schema CREATE kept", async () => {
    const before = await state();
    const defs = await definers();
    expect(before.journal).toBe("19");
    // Exactly 0019 then the broken statement (the Phase 3E forward 0020 has its own block below).
    await expect(runMigrations(ew.t.migratorUrl, folderWith(20, BROKEN))).rejects.toThrow();
    expect(await state()).toEqual(before);
    expect(await definers()).toEqual(defs);
    expect((await q("select to_regclass('public.teka_should_not_exist') as x, has_schema_privilege('teka_editor', 'public', 'CREATE') as c"))[0]).toEqual({ x: null, c: false });
  });

  it("0019 alone applies, then is a no-op; every row and the availability are byte-identical; ONLY the withdraw body changes (l -> wl); owner, ACL, definer, search_path and the twelve other definers unchanged; explicit-list and whole-revision withdrawals and restores then work", async () => {
    const before = await state();
    const defs = await definers();
    // Exactly 0019 (the Phase 3E forward 0020 has its own upgrade block below).
    expect(await runMigrations(ew.t.migratorUrl, folderWith(20))).toEqual({ applied: 1, total: 20 });
    expect(await runMigrations(ew.t.migratorUrl, folderWith(20))).toEqual({ applied: 0, total: 20 });
    expect(await state()).toEqual({ ...before, journal: "20" });
    const after = await definers();
    expect(after.map((x) => x.name)).toEqual(defs.map((x) => x.name));
    for (const x of after.filter((y) => y.name !== "teka_editorial_withdraw")) expect(x).toEqual(defs.find((y) => y.name === x.name));
    const [old, now] = [withdrawOf(defs), withdrawOf(after)];
    expect({ ...now, d: null }).toEqual({ ...old, d: null });
    expect(now.d).toBe(
      old.d
        .replace("\n  l record;\n", "\n  wl record;\n")
        .replace("\n  FOR l IN\n", "\n  FOR wl IN\n")
        .replace("dec_id, l.id, l.academic_year_id, l.level, l.lesson_date,", "dec_id, wl.id, wl.academic_year_id, wl.level, wl.lesson_date,"),
    );
    expect(now.d).not.toBe(old.d);
    expect((await q("select (select count(*)::int from pg_proc where pg_get_userbyid(proowner) = 'teka_editor') as n, has_schema_privilege('teka_editor', 'public', 'CREATE') as c, has_function_privilege('public', 'public.teka_editorial_withdraw(uuid, text, jsonb, text)', 'EXECUTE') as pub"))[0]).toEqual({
      n: 13,
      c: false,
      pub: false,
    });
    // The pinned session keeps working on the upgraded database.
    const open = (await q<{ id: string }>("select id::text from learning_session where child_id = $1 and status = 'in_progress'", [ew.psA]))[0]!;
    expect((await api.event(ew.parentA, open.id, { kind: "activity_done", activityIndex: 1, actualDate: "2026-09-03" })).status).toBeLessThan(300);
    // The explicit list (the R86 path) now withdraws exactly the listed lesson, once.
    await stepUp(ew, ew.ped);
    expect(await withdrawAs(GS_0903, "[FICTIF] Retrait ciblé (mise à niveau)")).toBe("ok");
    expect(await q("select level || ':' || lesson_date::text as k from editorial_publication_event where package_revision_id = $1 and kind = 'withdrawn'", [sept.revisionId])).toEqual([{ k: "GS:2026-09-03" }]);
    expect([await current("GS", "2026-09-03"), await current("PS", "2026-09-03")]).toEqual([null, await lessonId("PS", "2026-09-03")]);
    // The whole revision (NULL list, real route) withdraws the 43 lessons still published, the pinned session's own lesson included.
    await stepUp(ew, ew.ped);
    const whole = await ed.post(ew.ped, `/revisions/${sept.revisionId}/withdrawals`, { manifestSha256: sept.sha, lessons: null, reason: "[FICTIF] Retrait complet après mise à niveau" });
    expect([whole.status, (await json<{ withdrawnLessons: number }>(whole)).withdrawnLessons]).toEqual([200, 43]);
    expect(await current("PS", "2026-09-03")).toBeNull();
    expect((await api.event(ew.parentA, open.id, { kind: "activity_done", activityIndex: 2, actualDate: "2026-09-03" })).status).toBeLessThan(300);
    // The owner restores one lesson explicitly, then the rest of the revision.
    await stepUp(ew, ew.owner);
    const one = await ed.post(ew.owner, `/revisions/${sept.revisionId}/restorations`, { manifestSha256: sept.sha, lessons: GS_0903 });
    expect([one.status, (await json<{ restoredLessons: number }>(one)).restoredLessons]).toEqual([200, 1]);
    expect(await current("GS", "2026-09-03")).toBe(await lessonId("GS", "2026-09-03"));
    await stepUp(ew, ew.owner);
    const rest = await ed.post(ew.owner, `/revisions/${sept.revisionId}/restorations`, { manifestSha256: sept.sha, lessons: null });
    expect([rest.status, (await json<{ restoredLessons: number }>(rest)).restoredLessons]).toEqual([200, 43]);
    // Append-only history: every withdrawal and restoration is kept; the availability is back to the pre-upgrade answers.
    expect(await history()).toEqual([
      { kind: "restored", n: 44 },
      { kind: "withdrawn", n: 44 },
    ]);
    expect((await state()).availability).toBe(before.availability);
    expect((await api.event(ew.parentA, open.id, { kind: "activity_done", activityIndex: 3, actualDate: "2026-09-03" })).status).toBeLessThan(300);
  });
});

describe("upgrade from a Phase 3D.2 database at 0019 holding a fictional editorial history (Phase 3E E1 forward 0020, teka-lesson-rules/2)", () => {
  let ew: EdWorld;
  const q = async <T extends pg.QueryResultRow>(statement: string, params: unknown[] = []) => (await ew.t.fixtureHandle().pool.query<T>(statement, params)).rows;
  /** Every row of every public table (md5 per table), the journal length and the availability. */
  const state = async () => {
    const out: Record<string, string> = {};
    for (const { t: name } of await q<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")) {
      if (!/^[a-z_]+$/.test(name)) throw new Error("unexpected table name");
      out[name] = (await q<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${name} x`))[0]!.h;
    }
    out["journal"] = String((await q<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n);
    out["availability"] = JSON.stringify(
      await q("select l.level || ':' || l.lesson_date::text as k, public.teka_lesson_revision_is_publishable(l.id) as p, public.teka_current_lesson(l.academic_year_id, l.level, l.lesson_date)::text as c from lesson_revision l order by 1"),
    );
    return out;
  };
  type Fn = { sig: string; d: string; acl: string | null; owner: string; sd: boolean; cfg: string | null; app: boolean; editor: boolean; pub: boolean };
  /** Every public function (definition, ACL, owner, definer flag, config, effective EXECUTE). */
  const functions = () =>
    q<Fn>(
      `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, pg_get_functiondef(p.oid) as d, p.proacl::text as acl, pg_get_userbyid(p.proowner) as owner,
              p.prosecdef as sd, p.proconfig::text as cfg, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app,
              has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor, has_function_privilege('public', p.oid, 'EXECUTE') as pub
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' order by 1`,
    );
  const V2_SIG = "teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date, rules text)";

  beforeAll(async () => {
    ew = await buildEditorialWorld("upgrade3e1", { migrationsFolder: folderWith(20) });
    expect((await q<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n).toBe(20);
    // A real fictional history on 0019: September imported, reviewed, fixture-authorised and published.
    await acceptedMonth(ew, "2026-09", { illustrate: true });
    expect((await functions()).some((f) => f.sig === V2_SIG)).toBe(false);
  }, 600_000);
  afterAll(async () => {
    await dropEditorialWorld(ew);
  });

  it("a broken migration after 0020 leaves the exact 0019 state: rows, availability, journal, every function definition / owner / ACL; no five-argument helper", async () => {
    const before = await state();
    const fns = await functions();
    expect(before.journal).toBe("20");
    await expect(runMigrations(ew.t.migratorUrl, folderWith(21, BROKEN))).rejects.toThrow();
    expect(await state()).toEqual(before);
    expect(await functions()).toEqual(fns);
  });

  it("0020 alone applies, then is a no-op; every row and the availability are byte-identical; every existing function is unchanged; exactly ONE new function: the five-argument invoker helper, EXECUTE for teka_editor only", async () => {
    const before = await state();
    const fns = await functions();
    expect(await runMigrations(ew.t.migratorUrl, folderWith(21))).toEqual({ applied: 1, total: 21 });
    expect(await runMigrations(ew.t.migratorUrl, folderWith(21))).toEqual({ applied: 0, total: 21 });
    expect(await state()).toEqual({ ...before, journal: "21" });
    const after = await functions();
    expect(after.filter((f) => f.sig !== V2_SIG)).toEqual(fns);
    const v2 = after.filter((f) => f.sig === V2_SIG);
    expect(v2).toHaveLength(1);
    const v1 = after.find((f) => f.sig === "teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date)")!;
    expect({ sd: v2[0]!.sd, owner: v2[0]!.owner, cfg: v2[0]!.cfg, app: v2[0]!.app, editor: v2[0]!.editor, pub: v2[0]!.pub }).toEqual({ sd: false, owner: v1.owner, cfg: v1.cfg, app: false, editor: true, pub: false });
    expect((await q<{ n: number }>("select count(*)::int as n from pg_proc where pg_get_userbyid(proowner) = 'teka_editor'"))[0]!.n).toBe(13);
    expect((await q("select has_schema_privilege('teka_editor', 'public', 'CREATE') as c"))[0]).toEqual({ c: false });
  });
});

describe("upgrade from a Phase 3E database at 0020 holding a fictional editorial history (Phase 3E A2 forward 0021, effective teka-lesson-rules/2)", () => {
  let ew: EdWorld;
  let sept: Revision;
  let octLegacy: Revision;
  const q = async <T extends pg.QueryResultRow>(statement: string, params: unknown[] = []) => (await ew.t.fixtureHandle().pool.query<T>(statement, params)).rows;
  /** Every row of every public table (md5 per table), the journal length and the availability. */
  const state = async () => {
    const out: Record<string, string> = {};
    for (const { t: name } of await q<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")) {
      if (!/^[a-z_]+$/.test(name)) throw new Error("unexpected table name");
      out[name] = (await q<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${name} x`))[0]!.h;
    }
    out["journal"] = String((await q<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n);
    out["availability"] = JSON.stringify(
      await q("select l.level || ':' || l.lesson_date::text as k, public.teka_lesson_revision_is_publishable(l.id) as p, public.teka_current_lesson(l.academic_year_id, l.level, l.lesson_date)::text as c from lesson_revision l order by 1"),
    );
    return out;
  };
  type Fn = { sig: string; d: string; acl: string | null; owner: string; sd: boolean; cfg: string | null; app: boolean; editor: boolean; pub: boolean };
  /** Every public function (definition, ACL, owner, definer flag, config, effective EXECUTE). */
  const functions = () =>
    q<Fn>(
      `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, pg_get_functiondef(p.oid) as d, p.proacl::text as acl, pg_get_userbyid(p.proowner) as owner,
              p.prosecdef as sd, p.proconfig::text as cfg, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app,
              has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor, has_function_privilege('public', p.oid, 'EXECUTE') as pub
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' order by 1`,
    );
  /** Every user trigger of the public schema. */
  const triggers = () =>
    q<{ t: string; g: string; def: string }>(
      "select c.relname as t, tg.tgname as g, pg_get_triggerdef(tg.oid) as def from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not tg.tgisinternal order by 1, 2",
    );
  const REPLACED = [
    "teka_editorial_import_revision(p_package_id text, p_expected_latest integer, p_lessons jsonb, p_assets jsonb)",
    "teka_editorial_present(p_rev uuid, p_sha text)",
    "teka_editorial_technical_report(rev uuid)",
  ];
  const NEW_HELPER = "teka_editorial_manifest_rules(m jsonb)";
  const NEW_GUARD = "teka_editorial_manifest_rules_guard()";
  const technical = async (rev: string) =>
    (await q<{ report: Record<string, unknown> }>("select report from editorial_qa_gate where package_revision_id = $1 and gate = 'technical' order by id", [rev])).map((x) => x.report);
  const manifestHasRules = async (rev: string) => (await q<{ k: boolean }>("select manifest ? 'lessonRules' as k from package_revision where id = $1", [rev]))[0]!.k;

  beforeAll(async () => {
    ew = await buildEditorialWorld("upgrade3e2", { migrationsFolder: folderWith(21) });
    expect((await q<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n).toBe(21);
    // A real fictional history on 0020 (the 0018 import body, no policy in the manifest): September
    // accepted and published, October imported and ready for the owner (not yet presented).
    sept = await acceptedMonth(ew, "2026-09", { illustrate: true });
    octLegacy = await importMonth(ew, "2026-10");
    await makeReady(ew, octLegacy);
    expect([await manifestHasRules(sept.revisionId), await manifestHasRules(octLegacy.revisionId)]).toEqual([false, false]);
    expect((await functions()).some((f) => f.sig === NEW_HELPER || f.sig === NEW_GUARD)).toBe(false);
  }, 600_000);
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    vi.useRealTimers();
    await dropEditorialWorld(ew);
  });

  it("a broken migration after 0021 leaves the exact 0020 state: rows, availability, journal, every function definition / owner / ACL and every trigger; no schema CREATE kept", async () => {
    const before = await state();
    const fns = await functions();
    const trg = await triggers();
    expect(before.journal).toBe("21");
    await expect(runMigrations(ew.t.migratorUrl, folderWith(22, BROKEN))).rejects.toThrow();
    expect(await state()).toEqual(before);
    expect(await functions()).toEqual(fns);
    expect(await triggers()).toEqual(trg);
    expect((await q("select to_regclass('public.teka_should_not_exist') as x, has_schema_privilege('teka_editor', 'public', 'CREATE') as c"))[0]).toEqual({ x: null, c: false });
  });

  it("0021 alone applies, then is a no-op; every row and the availability are byte-identical; exactly three bodies replaced (owner, ACL, definer flag, search_path unchanged), two invoker functions and one trigger added; 13 definers", async () => {
    const before = await state();
    const fns = await functions();
    const trg = await triggers();
    expect(await runMigrations(ew.t.migratorUrl, folderWith(22))).toEqual({ applied: 1, total: 22 });
    expect(await runMigrations(ew.t.migratorUrl, folderWith(22))).toEqual({ applied: 0, total: 22 });
    expect(await state()).toEqual({ ...before, journal: "22" });
    const after = await functions();
    expect(after.map((f) => f.sig).sort()).toEqual([...fns.map((f) => f.sig), NEW_HELPER, NEW_GUARD].sort());
    for (const f of after.filter((x) => !REPLACED.includes(x.sig) && x.sig !== NEW_HELPER && x.sig !== NEW_GUARD)) expect(f).toEqual(fns.find((x) => x.sig === f.sig));
    for (const sig of REPLACED) {
      const [old, now] = [fns.find((x) => x.sig === sig)!, after.find((x) => x.sig === sig)!];
      expect({ ...now, d: null }).toEqual({ ...old, d: null });
      expect([sig, now.d === old.d, now.d.includes("public.teka_editorial_manifest_rules(") || now.d.includes("'teka-lesson-rules/2'")]).toEqual([sig, false, true]);
    }
    const v1 = after.find((f) => f.sig === "teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date)")!;
    const helper = after.find((f) => f.sig === NEW_HELPER)!;
    const guard = after.find((f) => f.sig === NEW_GUARD)!;
    expect({ sd: helper.sd, owner: helper.owner, cfg: helper.cfg, app: helper.app, editor: helper.editor, pub: helper.pub }).toEqual({ sd: false, owner: v1.owner, cfg: v1.cfg, app: false, editor: true, pub: false });
    expect({ sd: guard.sd, owner: guard.owner, app: guard.app, editor: guard.editor, pub: guard.pub }).toEqual({ sd: false, owner: v1.owner, app: false, editor: false, pub: false });
    const trgAfter = await triggers();
    const added = trgAfter.filter((x) => !trg.some((y) => y.t === x.t && y.g === x.g));
    expect(trgAfter.filter((x) => added.indexOf(x) < 0)).toEqual(trg);
    expect(added.map((x) => [x.t, x.g])).toEqual([["package_revision", "package_revision_lesson_rules_guard"]]);
    expect(added[0]!.def).toMatch(/BEFORE INSERT ON public\.package_revision FOR EACH ROW EXECUTE FUNCTION (public\.)?teka_editorial_manifest_rules_guard\(\)$/);
    expect((await q("select (select count(*)::int from pg_proc where pg_get_userbyid(proowner) = 'teka_editor') as n, has_schema_privilege('teka_editor', 'public', 'CREATE') as c"))[0]).toEqual({ n: 13, c: false });
  });

  it("history keeps its historical rule: stored manifests and reports untouched; a recomputation states rules/1 (legacy_default) and otherwise equals the stored report; a NEW presentation of the pre-0021 October revision states rules/1 (legacy_default)", async () => {
    const [stored] = await technical(sept.revisionId);
    expect(Object.keys(stored!)).not.toContain("lessonRules");
    const recomputed = (await q<{ r: Record<string, unknown> }>("select public.teka_editorial_technical_report($1::uuid) as r", [sept.revisionId]))[0]!.r;
    expect(recomputed).toEqual({ ...stored, lessonRules: "teka-lesson-rules/1", lessonRulesSource: "legacy_default" });
    expect(await manifestHasRules(sept.revisionId)).toBe(false);
    const pid = await presentRevision(ew, octLegacy);
    const [p] = await q<{ s: Record<string, unknown> }>("select summary as s from editorial_presentation where id = $1", [pid]);
    expect([p!.s.lessonRules, p!.s.lessonRulesSource, p!.s.manifestSha256]).toEqual(["teka-lesson-rules/1", "legacy_default", octLegacy.sha]);
  });

  it("after the upgrade a NEW import (real route) states teka-lesson-rules/2 in its manifest, its computed report and its presentation; September's availability is unchanged", async () => {
    const before = JSON.parse((await state()).availability!) as { k: string }[];
    const rev = await importMonth(ew, "2026-10", { variant: "a2", expected: octLegacy.revisionNo, create: false });
    expect(await manifestHasRules(rev.revisionId)).toBe(true);
    expect((await q<{ v: string }>("select manifest->>'lessonRules' as v from package_revision where id = $1", [rev.revisionId]))[0]!.v).toBe("teka-lesson-rules/2");
    expect((await technical(rev.revisionId)).map((r) => [r.lessonRules, r.lessonRulesSource, r.pass])).toEqual([["teka-lesson-rules/2", "manifest", true]]);
    await makeReady(ew, rev);
    const pid = await presentRevision(ew, rev);
    const [p] = await q<{ s: Record<string, unknown> }>("select summary as s from editorial_presentation where id = $1", [pid]);
    expect([p!.s.lessonRules, p!.s.lessonRulesSource]).toEqual(["teka-lesson-rules/2", "manifest"]);
    const after = JSON.parse((await state()).availability!) as { k: string }[];
    const septOnly = (xs: { k: string }[]) => xs.filter((x) => x.k.includes(":2026-09-"));
    expect(septOnly(after)).toEqual(septOnly(before));
  });
});

describe("failed-migration atomicity", () => {
  it("Phase 3D.1 database: a failure after 0017-0019 leaves the 0016 state (no editorial table, function, trigger or grant; the 0012 availability helper body unchanged)", async () => {
    const t = await createTestDb("atomic3d2", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(17));
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    try {
      const helper = async () => (await c.query<{ d: string }>("select pg_get_functiondef('public.teka_lesson_revision_is_publishable(uuid)'::regprocedure) as d")).rows[0]!.d;
      const before = await helper();
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 17 });
      expect(
        (
          await c.query(
            "select to_regclass('public.editorial_workflow_event') as e, to_regclass('public.teka_should_not_exist') as x, (select count(*)::int from pg_proc where proname like 'teka\\_editorial\\_%') as f, (select count(*)::int from pg_trigger where tgname in ('owner_decision_attested_at_commit', 'package_revision_assets_at_commit')) as g, has_schema_privilege('teka_editor', 'public', 'USAGE') as u",
          )
        ).rows[0],
      ).toEqual({ e: null, x: null, f: 0, g: 0, u: false });
      expect(await helper()).toBe(before);
    } finally {
      await c.end();
      await t.drop();
    }
  });

  it("Phase 3C.3 database: a failure after 0016 leaves the 0015 state (no mail_outbox table or mail function)", async () => {
    const t = await createTestDb("atomic3d1", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(16));
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    try {
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 16 });
      expect(
        (
          await c.query(
            "select to_regclass('public.mail_outbox') as o, to_regclass('public.teka_should_not_exist') as x, (select count(*)::int from pg_proc where proname like 'teka\\_mail\\_%') as f, to_regclass('public.editorial_workflow_event') as e, (select count(*)::int from pg_proc where proname like 'teka\\_editorial\\_%') as ef",
          )
        ).rows[0],
      ).toEqual({ o: null, x: null, f: 0, e: null, ef: 0 });
    } finally {
      await c.end();
      await t.drop();
    }
  });

  it("Phase 3C.2 database: a failure after 0013-0015 leaves the 0012 state (no observation table, reference policy or id revocation)", async () => {
    const t = await createTestDb("atomic3c2", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(13));
    await importCurriculum(t.migratorUrl);
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    try {
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 13 });
      expect(
        (
          await c.query(
            "select to_regclass('public.observation') as o, to_regclass('public.teka_should_not_exist') as x, (select count(*)::int from pg_policies where policyname like '%\\_ref') as p, has_column_privilege('teka_app', 'public.learning_session', 'id', 'INSERT') as sid, (select count(*)::int from pg_constraint where conname = 'learning_session_level_key') as k",
          )
        ).rows[0],
      ).toEqual({ o: null, x: null, p: 0, sid: true, k: 0 });
    } finally {
      await c.end();
      await t.drop();
    }
  });

  it("Phase 3C.1 database: a failure after 0011/0012 leaves the 0010 state (no learning table, function or policy) and the data exactly as before", async () => {
    const t = await createTestDb("atomic3c1", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(11));
    await importCurriculum(t.migratorUrl);
    const app = new pg.Client({ connectionString: t.appUrl });
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([app.connect(), c.connect()]);
    try {
      const o = await rawAdult(app, fictional("atomic3c1.owner"));
      const hid = crypto.randomUUID();
      await inTx(app, o, async () => {
        await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, o.userId]);
        await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      });
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 11 });
      expect(
        (
          await c.query(
            "select to_regclass('public.learning_session') as a, to_regclass('public.published_lesson') as b, to_regclass('public.learning_test_clock') as k, to_regprocedure('public.teka_learning_lock_child(uuid, uuid)') as f, to_regclass('public.teka_should_not_exist') as x, (select count(*)::int from pg_constraint where conname = 'child_enrollment_level_key') as u",
          )
        ).rows[0],
      ).toEqual({ a: null, b: null, k: null, f: null, x: null, u: 0 });
      expect((await rows<{ id: string }>(app, o, "select id from household")).map((r) => r.id)).toEqual([hid]);
    } finally {
      await Promise.all([app.end(), c.end()]);
      await t.drop();
    }
  });

  it("Phase 3B.3 database: a failure after 0009/0010 leaves the 0008 state (no curriculum table or function) and the data exactly as before", async () => {
    const t = await createTestDb("atomic3b3", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(9));
    const app = new pg.Client({ connectionString: t.appUrl });
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([app.connect(), c.connect()]);
    try {
      const o = await rawAdult(app, fictional("atomic3b3.owner"));
      const hid = crypto.randomUUID();
      await inTx(app, o, async () => {
        await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, o.userId]);
        await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      });
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 9 });
      expect(
        (await c.query("select to_regclass('public.curriculum_revision') as a, to_regclass('public.lesson_slot_tag') as b, to_regprocedure('public.teka_curriculum_validate(text)') as f, to_regclass('public.teka_should_not_exist') as x")).rows[0],
      ).toEqual({ a: null, b: null, f: null, x: null });
      expect((await rows<{ id: string }>(app, o, "select id from household")).map((r) => r.id)).toEqual([hid]);
    } finally {
      await Promise.all([app.end(), c.end()]);
      await t.drop();
    }
  });

  it("Phase 3B.2 database: a failure after 0007/0008 leaves the 0006 state, data and live sessions exactly as before", async () => {
    const t = await createTestDb("atomic3b2", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(7));
    const app = new pg.Client({ connectionString: t.appUrl });
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([app.connect(), c.connect()]);
    try {
      const o = await rawAdult(app, fictional("atomic3b2.owner"));
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 7 });
      expect((await c.query("select to_regclass('public.auth_two_factor') as a, to_regclass('public.auth_security_state') as b, to_regclass('public.teka_should_not_exist') as x")).rows[0]).toEqual({ a: null, b: null, x: null });
      expect((await c.query("select count(*)::int as n from information_schema.columns where table_name = 'auth_session' and column_name like 'teka\\_%'")).rows[0]).toEqual({ n: 0 });
      // 3B.2 behaviour intact: the 0004 teka_ctx_user() still accepts the live session.
      expect(await inTx(app, o, async () => (await app.query<{ u: string | null }>("select teka_ctx_user()::text as u")).rows[0]!.u)).toBe(o.userId);
    } finally {
      await Promise.all([app.end(), c.end()]);
      await t.drop();
    }
  });

  it("clean database: a failure after 0000-0006 leaves NOTHING (no table, no migration record)", async () => {
    const t = await createTestDb("atomic", { migrate: false });
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    try {
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from pg_tables where schemaname = 'public'")).rows[0]).toEqual({ n: 0 });
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 0 });
      expect((await c.query("select to_regprocedure('public.teka_ctx_user()') as f")).rows[0]).toEqual({ f: null });
      // The reviewed migrations then apply normally.
      expect(await runMigrations(t.migratorUrl)).toEqual({ applied: ALL, total: ALL });
    } finally {
      await c.end();
      await t.drop();
    }
  });

  it("Phase 3B.1 database: a failure after 0005/0006 leaves the 0004 state and data exactly as before", async () => {
    const t = await createTestDb("atomic3b1", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(5));
    const app = new pg.Client({ connectionString: t.appUrl });
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([app.connect(), c.connect()]);
    try {
      const o = await rawAdult(app, fictional("atomic3b1.owner"));
      const hid = crypto.randomUUID();
      await inTx(app, o, async () => {
        await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, o.userId]);
        await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      });
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 5 });
      expect((await c.query("select to_regclass('public.household_invitation') as a, to_regclass('public.teka_should_not_exist') as b")).rows[0]).toEqual({ a: null, b: null });
      expect((await c.query("select count(*)::int as n from information_schema.columns where table_name = 'household_membership' and column_name in ('version', 'invitation_id')")).rows[0]).toEqual({ n: 0 });
      expect((await c.query("select to_regprocedure('public.teka_invitation_preview()') as f")).rows[0]).toEqual({ f: null });
      // 3B.1 behaviour intact: the owner still reads the household with a valid context only.
      expect((await rows<{ id: string }>(app, o, "select id from household")).map((r) => r.id)).toEqual([hid]);
      expect(await rows(app, null, "select id from household")).toEqual([]);
    } finally {
      await Promise.all([app.end(), c.end()]);
      await t.drop();
    }
  });

  it("upgraded database: a failure after 0003-0006 leaves the Phase 3A state and data exactly as before", async () => {
    const t = await createTestDb("atomicup", { migrate: false });
    await runMigrations(t.migratorUrl, folderWith(3));
    const app = new pg.Client({ connectionString: t.appUrl });
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([app.connect(), c.connect()]);
    try {
      const o = await rawAdult(app, fictional("atomic.owner"));
      const hid = crypto.randomUUID();
      await inTx(app, null, async () => {
        await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, o.userId]);
        await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, o.userId]);
      });
      await expect(runMigrations(t.migratorUrl, folderWith(ALL, BROKEN))).rejects.toThrow();
      expect((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]).toEqual({ n: 3 });
      expect((await c.query("select to_regclass('public.child_profile') as a, to_regclass('public.teka_should_not_exist') as b")).rows[0]).toEqual({ a: null, b: null });
      expect((await c.query("select relrowsecurity as r from pg_class where relname = 'household'")).rows[0]).toEqual({ r: false });
      // 3A behaviour intact: the runtime role still reads its rows without a context.
      expect((await app.query("select id from household")).rows).toEqual([{ id: hid }]);
      expect((await c.query("select count(*)::int as n from pg_roles r join pg_proc p on p.proowner = r.oid where r.rolname = 'teka_authz'")).rows[0]).toEqual({ n: 0 });
    } finally {
      await Promise.all([app.end(), c.end()]);
      await t.drop();
    }
  });
});
