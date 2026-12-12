/**
 * Real PostgreSQL 17: clean-database migrations, re-run, role model and the database
 * invariants claimed in docs/phase3a/DATABASE.md. Each statement that must fail is run
 * as the role whose privilege is being tested.
 *
 * Phase 3B.1 provenance (FORCE ROW LEVEL SECURITY on the household zone, migration 0004):
 * - the runtime role now needs a valid request context to touch household rows: the
 *   invariant tests that used to insert households without one now set a real context
 *   (helpers/rls.ts), and additionally assert that WITHOUT a context the same statement
 *   is refused;
 * - the table owner (teka_migrator) sees no household row any more, so the two owner-only
 *   trigger checks run through the labelled privileged fixture (superuser, disposable
 *   database only), and the owner's blindness is asserted explicitly;
 * - the expected migration count and table list include 0003/0004 and the new tables.
 * Phase 3C.1: the count and table list also include 0009/0010 and the eight global
 * curriculum projection tables (no RLS: reference data, runtime SELECT only; their
 * invariants are in curriculum.test.ts).
 * Phase 3C.2: 0011/0012, the seven global publication-contract tables (runtime SELECT
 * only), the disposable-only test clock and the three private learning tables (FORCE RLS;
 * invariants in learning-*.test.ts).
 * Phase 3D.1: 0016 and the mail_outbox table (token-free outbox + metadata ledger; its
 * invariants, privileges and behaviour are in mail-outbox.test.ts).
 * Every Phase 3A assertion is kept.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { failsWith, inTx, rawAdult } from "./helpers/rls";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let app: pg.Client;
let owner: pg.Client;
let fixture: pg.Client;

beforeAll(async () => {
  t = await createTestDb("db");
  app = new pg.Client({ connectionString: t.appUrl });
  owner = new pg.Client({ connectionString: t.migratorUrl });
  fixture = new pg.Client({ connectionString: t.fixtureUrl }); // PRIVILEGED FIXTURE (see test-db.ts)
  await app.connect();
  await owner.connect();
  await fixture.connect();
});
afterAll(async () => {
  await app?.end();
  await owner?.end();
  await fixture?.end();
  await t?.drop();
});

async function fails(client: pg.Client, statement: string, params: unknown[] = []): Promise<string> {
  await client.query("begin");
  try {
    await client.query(statement, params);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    return (e as { code?: string }).code ?? "error";
  }
  throw new Error(`statement unexpectedly succeeded: ${statement}`);
}

async function newUser(client: pg.Client, email: string): Promise<string> {
  const r = await client.query<{ id: string }>("insert into auth_user (name, email) values ('Parent', $1) returning id", [email]);
  return r.rows[0]!.id;
}

describe("migrations", () => {
  it("apply on a clean database and are a no-op when re-run", async () => {
    const applied = await owner.query<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations");
    // 0000-0002 (Phase 3A), 0003-0004 (3B.1), 0005-0006 (3B.2), 0007-0008 (3B.3), 0009-0010 (3C.1 curriculum
    // projection), 0011-0012 (3C.2 publication contracts, learning sessions, day bindings, events),
    // 0013-0015 (3C.3 observations; C3-R41 reference guards), 0016 (3D.1 mail outbox / ledger),
    // 0017-0018 (3D.2 editorial workflow records; teka_editor functions and grants), 0019 (3D.2 forward
    // correction of the safety withdrawal, R86), 0020 (3E E1 forward: the teka-lesson-rules/2 helper), 0021 (3E A2
    // forward: the effective lesson rules of every new revision, stamped in its manifest), 0022 (3E B/C/D forward:
    // the once-sealed database purpose, execution scopes, rehearsal decisions, attribution), 0023 (OVH S3 forward: the
    // canonical_production purpose, the attestation scope guard, the readiness schema constant), 0024 (V2 Phase 02
    // additive: the separate V2 schema; the legacy readiness marker stays 0023), 0025 (V2 Phase 03 additive: the
    // separate pilot schema teka_v2_pilot; the legacy readiness marker still stays 0023).
    // 0026 (V2 Phase 05-B release track), 0027 (V2 Phase 06 calendar learning days) and 0028 (V2 Phase 07-B.1 resumable
    // flag and fixture history policy) 0029 (V2 Phase 07-C security functions) and 0030 (local Superadmin console) and 0031 (V2 Phase 07-D.1 not-assessed side table) and 0032 (V2 Phase 09-A pilot programme) and 0033 (V2 Phase 10-A school-year programme window) follow; the marker stays 0023.
    expect(applied.rows[0]!.n).toBe(34);
    const again = await runMigrations(t.migratorUrl);
    expect(again).toEqual({ applied: 0, total: 34 });
    // ALL includes the reviewed latest: the last recorded migration is the journal's 0025 entry (drizzle stores `when`),
    // directly after the accepted Phase 02 0024.
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
    const last = journal.entries[journal.entries.length - 1]!;
    expect(journal.entries[24]!.tag).toMatch(/^0024_[a-z0-9_]*v2[a-z0-9_]*$/);
    expect(journal.entries[24]!.tag).toBe("0024_v2_foundations");
    expect(last.tag).toBe("0033_v2_programme_school_year");
    expect((await owner.query<{ w: string }>("select max(created_at)::text as w from drizzle.__drizzle_migrations")).rows[0]!.w).toBe(String(last.when));
    // The legacy readiness marker is unchanged by the V2 migration.
    expect((await owner.query<{ r: string }>("select public.teka_schema_release() as r")).rows[0]!.r).toBe("0023_production_purpose");
    const tables = await owner.query<{ tablename: string; tableowner: string }>("select tablename, tableowner from pg_tables where schemaname = 'public' order by 1");
    expect(tables.rows.map((r) => r.tablename).sort()).toEqual([
      "academic_year",
      "activity_event",
      "audit_event",
      "auth_account",
      "auth_email_verification_use",
      "auth_mfa_challenge",
      "auth_mfa_operator_authorization",
      "auth_mfa_pending_factor",
      "auth_mfa_state",
      "auth_rate_limit",
      "auth_security_state",
      "auth_session",
      "auth_session_permit",
      "auth_step_up",
      "auth_two_factor",
      "auth_user",
      "auth_verification",
      "calendar_day",
      "child_enrollment",
      "child_grant",
      "child_profile",
      "competency",
      "competency_prerequisite",
      "competency_shared_rule",
      "curriculum_revision",
      // Phase 3E (0022): the once-sealed, immutable database purpose (operator infrastructure).
      "database_purpose",
      // Phase 3D.2 (0017): global editorial records, immutable / append-only.
      "editorial_asset_descriptor",
      "editorial_finding",
      "editorial_finding_resolution",
      "editorial_media",
      "editorial_presentation",
      "editorial_publication_event",
      "editorial_qa_gate",
      "editorial_revision_asset",
      "editorial_workflow_event",
      "owner_decision_attestation",
      "owner_visibility_change",
      "household",
      "household_invitation",
      "household_membership",
      "idempotency_record",
      "invitation_child_grant",
      "learning_session",
      "learning_test_clock",
      "lesson_activity",
      "lesson_activity_competency",
      "lesson_revision",
      "lesson_slot",
      "lesson_slot_tag",
      "mail_outbox",
      "monthly_package",
      "observation",
      "owner_decision",
      "package_revision",
      "published_lesson",
      "session_day_binding",
      "shared_rule",
      "staff_guard",
      "staff_role_grant",
    ].sort());
    expect(new Set(tables.rows.map((r) => r.tableowner))).toEqual(new Set(["teka_migrator"]));
  });
});

describe("role model", () => {
  it("runtime role: no superuser, CREATEROLE, CREATEDB, BYPASSRLS, replication; owns nothing", async () => {
    const r = await app.query("select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication from pg_roles where rolname = current_user");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false, rolreplication: false });
    const owned = await app.query("select count(*)::int as n from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = 'teka_app'");
    expect(owned.rows[0]).toEqual({ n: 0 });
    const m = await owner.query("select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = current_user");
    expect(m.rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false });
  });

  it("runtime role cannot create objects, read migration history or touch the staff guard", async () => {
    expect(await fails(app, "create table x (id int)")).toBe("42501");
    expect(await fails(app, "select * from drizzle.__drizzle_migrations")).toBe("42501");
    expect(await fails(app, "select * from staff_guard")).toBe("42501");
    expect(await fails(app, "update staff_guard set updated_at = now()")).toBe("42501");
  });

  it("runtime role cannot grant staff roles", async () => {
    const uid = await newUser(app, "grant.target@exemple.test");
    expect(await fails(app, "insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'x', 'y')", [uid])).toBe("42501");
    expect(await fails(app, "update staff_role_grant set revoked_at = now()")).toBe("42501");
    expect(await fails(app, "delete from staff_role_grant")).toBe("42501");
  });

  it("audit log: runtime may only insert; nobody can update, delete or truncate", async () => {
    await app.query("insert into audit_event (actor_type, action, outcome) values ('system', 'test.audit.insert', 'success')");
    expect(await fails(app, "select * from audit_event")).toBe("42501");
    expect(await fails(app, "update audit_event set outcome = 'failure'")).toBe("42501");
    expect(await fails(app, "delete from audit_event")).toBe("42501");
    // Even the owner is refused by the append-only triggers.
    expect(await fails(owner, "update audit_event set outcome = 'failure'")).toBe("42501");
    expect(await fails(owner, "delete from audit_event")).toBe("42501");
    expect(await fails(owner, "truncate audit_event")).toBe("42501");
  });

  it("runtime role cannot set or change protected account columns", async () => {
    expect(await fails(app, "insert into auth_user (name, email, registration_origin) values ('Parent', 'o1@exemple.test', 'staff_provisioning')")).toBe("42501");
    expect(await fails(app, "insert into auth_user (name, email, status) values ('Parent', 'o2@exemple.test', 'suspended')")).toBe("42501");
    expect(await fails(app, "insert into auth_user (name, email, email_verified) values ('Parent', 'o3@exemple.test', true)")).toBe("42501");
    const uid = await newUser(app, "protected.cols@exemple.test");
    expect(await fails(app, "update auth_user set status = 'active' where id = $1", [uid])).toBe("42501");
    expect(await fails(app, "update auth_user set registration_origin = 'staff_provisioning' where id = $1", [uid])).toBe("42501");
    expect(await fails(app, "update auth_user set version = 9 where id = $1", [uid])).toBe("42501");
    // Allowed: what the authentication library needs.
    await app.query("update auth_user set email_verified = true, updated_at = now() where id = $1", [uid]);
    // registration_origin is immutable even for the owner.
    expect(await fails(owner, "update auth_user set registration_origin = 'invitation_signup' where id = $1", [uid])).toBe("23514");
  });

  it("enforces lowercase unique e-mail addresses and the credential-only account provider", async () => {
    expect(await fails(app, "insert into auth_user (name, email) values ('Parent', 'Upper@Exemple.test')")).toBe("23514");
    await newUser(app, "dup@exemple.test");
    expect(await fails(app, "insert into auth_user (name, email) values ('Parent', 'dup@exemple.test')")).toBe("23505");
    const uid = await newUser(app, "provider@exemple.test");
    expect(await fails(app, "insert into auth_account (account_id, provider_id, user_id) values ($1::text, 'google', $2::uuid)", [uid, uid])).toBe("23514");
  });
});

describe("household invariants", () => {
  /** A household with its owner, created by the runtime role through the bootstrap policy. */
  async function ownedHousehold(label: string) {
    const ids = await rawAdult(app, `${label}@exemple.test`);
    const hid = crypto.randomUUID();
    await inTx(app, ids, async () => {
      await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, ids.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, ids.userId]);
    });
    return { ids, hid };
  }

  it("at most one active owner per household (partial unique index)", async () => {
    const { ids: a, hid } = await ownedHousehold("own.a");
    const b = await rawAdult(app, "own.b@exemple.test");
    // The indexes themselves (PRIVILEGED FIXTURE: bypasses RLS to reach the constraint).
    expect(await failsWith(fixture, null, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, b.userId])).toBe("23505");
    expect(await failsWith(fixture, null, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver')", [hid, a.userId])).toBe("23505");
    // And the runtime role cannot even attempt it: no policy lets it add a member to a
    // household that already has one (RLS refusal before the index).
    expect(await failsWith(app, a, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, b.userId])).toBe("42501");
    expect(await failsWith(app, b, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, b.userId])).toBe("42501");
    expect(await failsWith(app, a, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver')", [hid, a.userId])).toBe("42501");
  });

  it("at least one active owner at commit (deferred constraint trigger), even though the inserting runtime role cannot see the new row", async () => {
    const a = await rawAdult(app, "noowner@exemple.test");
    // With a valid context the insert passes the policy; the 0004 SECURITY DEFINER trigger
    // (teka_authz) still sees the ownerless household at commit and refuses it. With the
    // 0001 SECURITY INVOKER version this would pass vacuously under RLS.
    expect(await failsWith(app, a, "insert into household (created_by_user_id) values ($1)", [a.userId])).toBe("23514");
    expect(await failsWith(app, null, "insert into household (created_by_user_id) values ($1)", [a.userId])).toBe("42501");
    const none = await fixture.query("select count(*)::int as n from household where created_by_user_id = $1", [a.userId]);
    expect(none.rows[0]).toEqual({ n: 0 });
  });

  it("refuses ending the only owner membership (trigger checks; the owner role no longer sees household rows)", async () => {
    const { hid } = await ownedHousehold("endowner");
    // FORCE RLS: the table owner has no policy, so its statements touch 0 rows.
    expect((await owner.query("update household_membership set status = 'left', ended_at = now() where household_id = $1", [hid])).rowCount).toBe(0);
    expect((await owner.query("select count(*)::int as n from household where id = $1", [hid])).rows[0]).toEqual({ n: 0 });
    // The invariant triggers themselves (PRIVILEGED FIXTURE reaches the rows).
    expect(await failsWith(fixture, null, "update household_membership set status = 'left', ended_at = now() where household_id = $1", [hid])).toBe("23514");
    expect(await failsWith(fixture, null, "delete from household_membership where household_id = $1", [hid])).toBe("23514");
    expect(await failsWith(fixture, null, "update household_membership set household_id = gen_random_uuid() where household_id = $1", [hid])).toBe("23514");
    // A purge that deletes the household row itself is consistent.
    await fixture.query("delete from household where id = $1", [hid]);
  });

  it("runtime role cannot update or delete households and memberships (Phase 3A, still true in 3B.1)", async () => {
    expect(await fails(app, "update household set display_name = 'x'")).toBe("42501");
    expect(await fails(app, "delete from household_membership")).toBe("42501");
  });

  it("checks household names and status consistency", async () => {
    const a = await rawAdult(app, "names@exemple.test");
    expect(await failsWith(app, a, "insert into household (created_by_user_id, display_name) values ($1, $2)", [a.userId, "x".repeat(41)])).toBe("23514");
    expect(await failsWith(app, a, "insert into household (created_by_user_id, display_name) values ($1, ' padded ')", [a.userId])).toBe("23514");
    // The CHECK itself (PRIVILEGED FIXTURE), and the runtime role is refused earlier by the
    // creator policy (a new household is always active).
    expect(await failsWith(fixture, null, "insert into household (created_by_user_id, status) values ($1, 'deletion_scheduled')", [a.userId])).toBe("23514");
    expect(await failsWith(app, a, "insert into household (created_by_user_id, status) values ($1, 'deletion_scheduled')", [a.userId])).toBe("42501");
  });
});

describe("staff grants", () => {
  it("can only exist in the unusable pending state and are never deleted", async () => {
    const uid = await newUser(owner, "staff.state@exemple.test");
    expect(await fails(owner, "insert into staff_role_grant (user_id, role, activation, granted_by_operator, reason) values ($1, 'superadmin', 'active', 'op', 'r')", [uid])).toBe("23514");
    await owner.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'op', 'r')", [uid]);
    expect(await fails(owner, "insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'op', 'r')", [uid])).toBe("23505");
    expect(await fails(owner, "delete from staff_role_grant where user_id = $1", [uid])).toBe("42501");
    expect(await fails(owner, "update staff_role_grant set role = 'editorial_owner' where user_id = $1", [uid])).toBe("23514");
    const guard = await owner.query("select count(*)::int as n from staff_guard");
    expect(guard.rows[0]).toEqual({ n: 1 });
  });
});

describe("pooled connections", () => {
  it("a rolled-back transaction leaves no partial row and the pool stays usable", async () => {
    const before = await t.handle.db.execute(sql`select count(*)::int as n from household`);
    await expect(
      t.handle.db.transaction(async (tx) => {
        await tx.execute(sql`insert into audit_event (actor_type, action, outcome) values ('system', 'test.rollback', 'success')`);
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    const after = await t.handle.db.execute(sql`select count(*)::int as n from household`);
    expect(after.rows[0]).toEqual(before.rows[0]);
    const audit = await owner.query("select count(*)::int as n from audit_event where action = 'test.rollback'");
    expect(audit.rows[0]).toEqual({ n: 0 });
  });
});
