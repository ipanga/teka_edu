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
 * - clean apply and idempotent re-run are in database.test.ts.
 * The repository migrations are only read (copied to a temporary folder), never changed.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbHandle } from "@/server/db/client";
import { withRequestContext } from "@/server/db/context";
import { createChild, listChildren } from "@/server/services/children";
import { listMyHouseholds } from "@/server/services/households";
import { importCurriculum } from "../../scripts/curriculum/import-lib";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { backdateOpenEnrollment, seedFictionalLessons, setLearningClock } from "../fixtures/learning/seed";
import { fictional, inTx, rawAdult, rows, type Ids } from "./helpers/rls";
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
  it("keeps the Phase 3A and 3B entries unchanged and appends 0009 and 0010 (Phase 3C.1), 0011 and 0012 (Phase 3C.2), 0013-0015 (Phase 3C.3), then 0016 (Phase 3D.1)", () => {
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
    ]);
    expect(ALL).toBe(17);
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

  it("applies 0016 only, then is a no-op; every row of every existing table is byte-identical; the outbox starts empty", async () => {
    const tables = (await t.fixtureHandle().pool.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.t);
    expect(tables).not.toContain("mail_outbox");
    const before = await fingerprint(tables);
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 1, total: ALL });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 0, total: ALL });
    expect(await fingerprint(tables)).toEqual(before);
    expect((await t.fixtureHandle().pool.query("select count(*)::int as n from mail_outbox")).rows[0]).toEqual({ n: 0 });
    expect((await t.fixtureHandle().pool.query("select relrowsecurity as r, relforcerowsecurity as f from pg_class where relname = 'mail_outbox'")).rows[0]).toEqual({ r: false, f: false });
  });
});

describe("failed-migration atomicity", () => {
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
            "select to_regclass('public.mail_outbox') as o, to_regclass('public.teka_should_not_exist') as x, (select count(*)::int from pg_proc where proname like 'teka\\_mail\\_%') as f",
          )
        ).rows[0],
      ).toEqual({ o: null, x: null, f: 0 });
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
