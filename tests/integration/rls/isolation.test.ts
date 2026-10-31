/**
 * Mandatory negatives 1-7 (owner request §6) as DIRECT SQL on real PostgreSQL 17 with the
 * restricted runtime role teka_app and real contexts; plus the composite tenant foreign
 * keys, the invariant triggers and RETURNING/MVCC behaviour of the policies.
 * The API-level counterparts (real route handlers) are in tests/integration/children.test.ts
 * and over real HTTP in tests/e2e/children.spec.ts (negative 12 = both layers).
 * Scenario: helpers/scenario.ts (caregiver memberships/grants = labelled privileged fixture).
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { failsWith, inTx, rawAdult, rowCount, rows, setContext, type Ids } from "../helpers/rls";
import { buildScenario, childOf, fixtureExec, fixtureGrant, type Scenario } from "../helpers/scenario";
import { createTestDb, type TestDb } from "../helpers/test-db";

let t: TestDb;
let app: pg.Client;
let other: pg.Client;
let s: Scenario;

beforeAll(async () => {
  t = await createTestDb("iso");
  app = new pg.Client({ connectionString: t.appUrl });
  other = new pg.Client({ connectionString: t.appUrl });
  await Promise.all([app.connect(), other.connect()]);
  s = await buildScenario(t, app);
});
afterAll(async () => {
  await Promise.all([app?.end(), other?.end()]);
  await t?.drop();
});

const childIds = async (ids: Ids | null) => (await rows<{ id: string }>(app, ids, "select id from child_profile order by created_at, id")).map((r) => r.id);
const enrollmentChildIds = async (ids: Ids | null) => (await rows<{ child_id: string }>(app, ids, "select child_id from child_enrollment order by child_id")).map((r) => r.child_id);
const YEAR = ["2026-2027", "2026-09-01", "2027-07-02"];

describe("1. household A cannot read or modify household B's children", () => {
  it("positive controls: each owner sees exactly its own children and enrollments", async () => {
    expect(await childIds(s.ownerA)).toEqual([s.mila, s.noe, s.imani]);
    expect(await childIds(s.ownerB)).toEqual([s.sami]);
    expect((await enrollmentChildIds(s.ownerA)).sort()).toEqual([s.mila, s.noe, s.imani].sort());
  });

  it("A's context: B's child, enrollment and household are invisible; updates touch 0 rows; inserts are refused", async () => {
    expect(await rows(app, s.ownerA, "select * from child_profile where id = $1", [s.sami])).toEqual([]);
    expect(await rows(app, s.ownerA, "select * from child_enrollment where child_id = $1", [s.sami])).toEqual([]);
    expect(await rows(app, s.ownerA, "select * from household where id = $1", [s.hidB])).toEqual([]);
    expect(await rowCount(app, s.ownerA, "update child_profile set preferred_name = 'Pirate', version = version + 1 where id = $1", [s.sami])).toBe(0);
    expect(await rowCount(app, s.ownerA, "update child_enrollment set start_date = '2026-10-01' where child_id = $1", [s.sami])).toBe(0);
    expect(await failsWith(app, s.ownerA, "insert into child_profile (household_id, preferred_name, created_by_user_id) values ($1, 'Intrus', $2)", [s.hidB, s.ownerA.userId])).toBe("42501");
    expect(await rowCount(app, s.ownerA, "delete from child_profile where id = $1", [s.sami]).catch((e: { code?: string }) => e.code)).toBe("42501");
    // B's data is unchanged (B's own context).
    expect(await rows(app, s.ownerB, "select preferred_name, version from child_profile where id = $1", [s.sami])).toEqual([{ preferred_name: "Sami", version: 1 }]);
  });
});

describe("2. manipulated child ids cannot bypass authorisation", () => {
  it("random, other-household and SQL-shaped ids give nothing; a positive control on the same statement succeeds", async () => {
    for (const id of [randomUUID(), s.sami]) {
      expect(await rows(app, s.ownerA, "select id from child_profile where id = $1", [id])).toEqual([]);
      expect(await rowCount(app, s.ownerA, "update child_profile set english_support_step = 'S2', version = version + 1 where id = $1", [id])).toBe(0);
    }
    expect(await rows(app, s.ownerA, "select id from child_profile where id::text = $1", [`${s.sami}' or '1'='1`])).toEqual([]);
    expect(await rows(app, s.ownerA, "select id from child_profile where id = any($1::uuid[]) order by id", [[s.sami, s.mila]])).toEqual([{ id: s.mila }]);
    // Positive control: the same UPDATE on A's own child.
    expect(await rowCount(app, s.ownerA, "update child_profile set english_support_step = 'S2', version = version + 1 where id = $1", [s.imani])).toBe(1);
  });
});

describe("3. manipulated household ids cannot bypass authorisation", () => {
  it("a child or enrollment cannot be placed in, or moved to, another household", async () => {
    // Create in B with A's context: refused by the insert policy.
    expect(await failsWith(app, s.ownerA, "insert into child_profile (household_id, preferred_name, created_by_user_id) values ($1, 'Intrus', $2)", [s.hidB, s.ownerA.userId])).toBe("42501");
    // A's own child declared in household B: refused by the enrollment insert policy
    // (before any trigger or foreign key could answer differently).
    expect(
      await failsWith(app, s.ownerA, "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, $3, $4, $5, 'GS', $6)", [
        s.hidB,
        s.mila,
        ...YEAR,
        s.ownerA.userId,
      ]),
    ).toBe("42501");
    // B's child declared in A's household: the policy (owner of A) would allow the row, the
    // composite foreign key (child_id, household_id) refuses it.
    expect(
      await failsWith(app, s.ownerA, "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, $3, $4, $5, 'GS', $6)", [
        s.hidA,
        s.sami,
        ...YEAR,
        s.ownerA.userId,
      ]),
    ).toBe("23503");
    // No oracle on another household's child: the answer for B's child does not depend on
    // its archive state (the archive trigger runs only AFTER the policy accepted the row).
    const ins = "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, $3, $4, $5, 'GS', $6)";
    const probe = async () => [await failsWith(app, s.ownerA, ins, [s.hidB, s.sami, ...YEAR, s.ownerA.userId]), await failsWith(app, s.ownerA, ins, [s.hidA, s.sami, ...YEAR, s.ownerA.userId])];
    const notArchived = await probe();
    await inTx(app, s.ownerB, () => app.query("update child_profile set archived_at = now(), version = version + 1 where id = $1", [s.sami]));
    const archived = await probe();
    await inTx(app, s.ownerB, () => app.query("update child_profile set archived_at = null, version = version + 1 where id = $1", [s.sami]));
    expect(notArchived).toEqual(["42501", "23503"]);
    expect(archived).toEqual(notArchived);
    // Moving A's child to B: household_id is not updatable by the runtime role at all.
    expect(await failsWith(app, s.ownerA, "update child_profile set household_id = $1 where id = $2", [s.hidB, s.mila])).toBe("42501");
    // Forged creator id with A's context into A's household: refused (created_by must be the context adult).
    expect(await failsWith(app, s.ownerA, "insert into child_profile (household_id, preferred_name, created_by_user_id) values ($1, 'X', $2)", [s.hidA, s.ownerB.userId])).toBe("42501");
  });
});

describe("4. a caregiver without a grant cannot access a child", () => {
  it("the household is visible (membership), its children and enrollments are not", async () => {
    expect((await rows<{ id: string }>(app, s.careNone, "select id from household")).map((r) => r.id)).toEqual([s.hidA]);
    expect(await childIds(s.careNone)).toEqual([]);
    expect(await enrollmentChildIds(s.careNone)).toEqual([]);
    expect(await rows(app, s.careNone, "select * from child_grant")).toEqual([]);
    expect(await rows(app, s.careNone, "select * from child_profile where id = $1", [s.mila])).toEqual([]);
  });
});

describe("5. a read-only caregiver cannot modify a child or record restricted data", () => {
  it("reads exactly the granted child; every write is refused or touches nothing", async () => {
    expect(await childIds(s.careRead)).toEqual([s.mila]);
    expect(await enrollmentChildIds(s.careRead)).toEqual([s.mila]);
    expect(await rowCount(app, s.careRead, "update child_profile set preferred_name = 'Changé', version = version + 1 where id = $1", [s.mila])).toBe(0);
    expect(await rowCount(app, s.careRead, "update child_profile set archived_at = now(), version = version + 1 where id = $1", [s.mila])).toBe(0);
    expect(await rowCount(app, s.careRead, "update child_enrollment set start_date = '2026-11-02' where child_id = $1", [s.mila])).toBe(0);
    expect(
      await failsWith(app, s.careRead, "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, $3, $4, $5, 'GS', $6)", [
        s.hidA,
        s.mila,
        ...YEAR,
        s.careRead.userId,
      ]),
    ).toBe("42501");
    expect(await failsWith(app, s.careRead, "insert into child_profile (household_id, preferred_name, created_by_user_id) values ($1, 'Nouveau', $2)", [s.hidA, s.careRead.userId])).toBe("42501");
    // No runtime grant writes at all in 3B.1 (privilege), whoever asks.
    expect(
      await failsWith(app, s.careRead, "insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, 'record', $4)", [
        s.hidA,
        s.membership.careRead,
        s.noe,
        s.careRead.userId,
      ]),
    ).toBe("42501");
    expect(await failsWith(app, s.careRead, "update child_grant set permission = 'record' where id = $1", [s.grants.milaRead])).toBe("42501");
    expect(await rows(app, s.ownerA, "select preferred_name, version, archived_at from child_profile where id = $1", [s.mila])).toEqual([
      { preferred_name: "Mila", version: 1, archived_at: null },
    ]);
  });

  it("the record permission predicate (for the Phase 3C learning tables) is false for read-only, true for record and owner", async () => {
    const q = "select teka_rls_can_record_child($1, $2) as r";
    expect(await rows(app, s.careRead, q, [s.hidA, s.mila])).toEqual([{ r: false }]);
    expect(await rows(app, s.careRecord, q, [s.hidA, s.noe])).toEqual([{ r: true }]);
    expect(await rows(app, s.careRecord, q, [s.hidA, s.mila])).toEqual([{ r: false }]);
    expect(await rows(app, s.ownerA, q, [s.hidA, s.mila])).toEqual([{ r: true }]);
    expect(await rows(app, s.ownerB, q, [s.hidA, s.mila])).toEqual([{ r: false }]);
    expect(await rows(app, null, q, [s.hidA, s.mila])).toEqual([{ r: false }]);
    // Phase 3B had no learning-record table. Phase 3C.1 added the eight GLOBAL curriculum
    // projection tables, and Phase 3C.2 the seven GLOBAL publication-contract tables (both
    // reference data, no child data, runtime SELECT only), the strictly-disposable test clock
    // (no runtime access at all) and exactly THREE private learning tables, which the record
    // predicate above now guards (their own read/record refusals as teka_app are proven in
    // tests/integration/learning-concurrency.test.ts and learning-sessions.test.ts). Every
    // table is named explicitly: nothing is excluded by pattern.
    const curriculum = ["calendar_day", "competency", "competency_prerequisite", "competency_shared_rule", "curriculum_revision", "lesson_slot", "lesson_slot_tag", "shared_rule"];
    const publication = ["lesson_activity", "lesson_activity_competency", "lesson_revision", "monthly_package", "owner_decision", "package_revision", "published_lesson"];
    // Phase 3C.3 adds observation (same zone rules).
    const privateLearning = ["activity_event", "learning_session", "observation", "session_day_binding"];
    // Phase 3D.1 adds the mail outbox / ledger: no child, household, address or content column
    // (privileges, guards and behaviour in tests/integration/mail-outbox.test.ts).
    const mail = ["mail_outbox"];
    // Phase 3D.2 (migration 0017) adds eleven GLOBAL editorial record tables: no child or
    // household column, runtime SELECT only (0018 §8b); every write goes through the reviewed
    // teka_editor SECURITY DEFINER functions (tests/integration/editorial-sql.test.ts).
    const editorial = [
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
    ];
    // Phase 3E (migration 0022) adds the GLOBAL database-purpose seal singleton: no child or
    // household column, four purpose columns readable by the runtime roles, never writable by them
    // (tests/integration/editorial-canonical.test.ts).
    const purpose = ["database_purpose"];
    const learning = await rows<{ t: string }>(
      app,
      null,
      "select tablename as t from pg_tables where schemaname = 'public' and tablename !~ '^(auth_|audit_event$|household|academic_year$|child_(profile|enrollment|grant)$|idempotency_record$|staff_|invitation_child_grant$)' order by 1",
    );
    expect(learning.map((r) => r.t).sort()).toEqual([...curriculum, ...publication, ...privateLearning, ...mail, ...editorial, ...purpose, "learning_test_clock"].sort());
    const writable = await rows<{ t: string }>(
      app,
      null,
      "select t from unnest($1::text[]) as t where has_table_privilege('teka_app', 'public.' || t, 'INSERT') or has_table_privilege('teka_app', 'public.' || t, 'UPDATE') or has_table_privilege('teka_app', 'public.' || t, 'DELETE') or has_any_column_privilege('teka_app', 'public.' || t, 'UPDATE')",
      [[...curriculum, ...publication, ...editorial, ...purpose, "learning_test_clock"]],
    );
    expect(writable).toEqual([]);
    // The private learning tables: FORCE row-level security, and the read-only caregiver's
    // context sees its child's records but can write none (no row exists yet here: the
    // INSERT is refused by the record policy, 42501).
    const flags = await rows<{ t: string; rls: boolean; force: boolean }>(
      app,
      null,
      "select relname as t, relrowsecurity as rls, relforcerowsecurity as force from pg_class where relname = any($1::text[]) order by 1",
      [privateLearning],
    );
    expect(flags).toEqual(privateLearning.map((t) => ({ t, rls: true, force: true })));
    expect(
      await failsWith(app, s.careRead, "insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, '2026-10-21', gen_random_uuid(), $2)", [s.mila, s.hidA]),
    ).toBe("42501");
  });

  it("a record caregiver is still not an owner: no profile, enrollment or archive change", async () => {
    expect(await childIds(s.careRecord)).toEqual([s.noe]);
    expect(await rowCount(app, s.careRecord, "update child_profile set preferred_name = 'Changé', version = version + 1 where id = $1", [s.noe])).toBe(0);
  });
});

describe("6. two siblings at the same school level remain independent", () => {
  it("Mila and Noé: distinct ids and enrollments; changing one never changes the other", async () => {
    const both = await rows<{ id: string; level: string; start_date: string; eid: string }>(
      app,
      s.ownerA,
      "select c.id, e.level, e.start_date::text, e.id as eid from child_profile c join child_enrollment e on e.child_id = c.id and e.closed_at is null where c.id = any($1::uuid[]) order by c.created_at",
      [[s.mila, s.noe]],
    );
    expect(both.map((r) => [r.id, r.level, r.start_date])).toEqual([
      [s.mila, "PS", "2026-10-19"],
      [s.noe, "PS", "2026-10-21"],
    ]);
    expect(both[0]!.eid).not.toBe(both[1]!.eid);
    const noeBefore = await rows(app, s.ownerA, "select * from child_profile where id = $1", [s.noe]);
    await inTx(app, s.ownerA, async () => {
      await app.query("update child_profile set preferred_name = 'Mila-Rose', version = version + 1 where id = $1", [s.mila]);
      await app.query("update child_enrollment set start_date = '2026-11-03' where child_id = $1 and closed_at is null", [s.mila]);
    });
    expect(await rows(app, s.ownerA, "select * from child_profile where id = $1", [s.noe])).toEqual(noeBefore);
    expect(await rows(app, s.ownerA, "select start_date::text as d from child_enrollment where child_id = $1", [s.noe])).toEqual([{ d: "2026-10-21" }]);
    // Each caregiver sees only the sibling granted to them.
    expect(await childIds(s.careRead)).toEqual([s.mila]);
    expect(await childIds(s.careRecord)).toEqual([s.noe]);
  });

  it("two siblings may even share a preferred name: still two ids", async () => {
    const twin = await childOf(app, s.ownerA, s.hidA, "Noé", "PS");
    expect(twin).not.toBe(s.noe);
    expect((await rows<{ n: number }>(app, s.ownerA, "select count(*)::int as n from child_profile where preferred_name = 'Noé'"))[0]!.n).toBe(2);
    // The caregiver granted the first Noé does not see the second one.
    expect(await childIds(s.careRecord)).toEqual([s.noe]);
  });
});

describe("7. changing or revoking membership/grants changes effective authorisation immediately", () => {
  it("grant revoked while the caregiver's session stays valid: the next statement sees nothing; re-granted: visible again", async () => {
    const g = await fixtureGrant(t, s.hidA, s.membership.careRead, s.imani, "read", s.ownerA.userId); // PRIVILEGED FIXTURE
    expect(await childIds(s.careRead)).toEqual([s.mila, s.imani]);
    await fixtureExec(t, "update child_grant set revoked_at = now(), revoked_by_user_id = $2 where id = $1", [g, s.ownerA.userId]); // PRIVILEGED FIXTURE
    expect(await childIds(s.careRead)).toEqual([s.mila]);
    await fixtureGrant(t, s.hidA, s.membership.careRead, s.imani, "read", s.ownerA.userId);
    expect(await childIds(s.careRead)).toEqual([s.mila, s.imani]);
  });

  it("revocation committed by another connection while the caregiver's transaction is open applies to its next statement", async () => {
    const g = await fixtureGrant(t, s.hidA, s.membership.careNone, s.imani, "read", s.ownerA.userId);
    const out = await inTx(app, s.careNone, async () => {
      const before = (await app.query("select id from child_profile")).rowCount;
      await fixtureExec(t, "update child_grant set revoked_at = now(), revoked_by_user_id = $2 where id = $1", [g, s.ownerA.userId]);
      return { before, after: (await app.query("select id from child_profile")).rowCount };
    });
    expect(out).toEqual({ before: 1, after: 0 });
  });

  it("an ended membership hides everything, even with an unrevoked grant; a deletion-scheduled household is hidden from everyone", async () => {
    const c = await childOf(app, s.ownerA, s.hidA, "Kito", "GS");
    await fixtureGrant(t, s.hidA, s.membership.careRecord, c, "record", s.ownerA.userId);
    expect(await childIds(s.careRecord)).toContain(c);
    await fixtureExec(t, "update household_membership set status = 'removed', ended_at = now() where id = $1", [s.membership.careRecord]); // PRIVILEGED FIXTURE
    expect(await childIds(s.careRecord)).toEqual([]);
    expect(await rows(app, s.careRecord, "select id from household")).toEqual([]);
    // A different household scheduled for deletion: neither its owner nor anyone sees it.
    expect(await childIds(s.ownerB)).toEqual([s.sami]);
    await fixtureExec(t, "update household set status = 'deletion_scheduled', deletion_scheduled_at = now(), deletion_effective_after = now() + interval '7 days' where id = $1", [s.hidB]);
    expect(await childIds(s.ownerB)).toEqual([]);
    await fixtureExec(t, "update household set status = 'active', deletion_scheduled_at = null, deletion_effective_after = null where id = $1", [s.hidB]);
    expect(await childIds(s.ownerB)).toEqual([s.sami]);
  });
});

describe("composite tenant foreign keys, NOT NULL keys and invariant triggers (PRIVILEGED FIXTURE reaches the constraints)", () => {
  const fx = (stmt: string, params: unknown[] = []) => fixtureExec(t, stmt, params).then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );

  it("a grant can only target a CAREGIVER membership and a child of the SAME household", async () => {
    const ownerMembership = ((await fixtureExec(t, "select id from household_membership where household_id = $1 and role = 'owner'", [s.hidA])).rows[0] as { id: string }).id;
    const insert = "insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, 'read', $4)";
    expect(await fx(insert, [s.hidA, ownerMembership, s.mila, s.ownerA.userId])).toBe("23503"); // owner membership
    expect(await fx(insert, [s.hidB, s.membership.careNone, s.sami, s.ownerA.userId])).toBe("23503"); // membership of A, household B
    expect(await fx(insert, [s.hidA, s.membership.careNone, s.sami, s.ownerA.userId])).toBe("23503"); // child of B
    expect(await fx("insert into child_grant (household_id, membership_id, membership_role, child_id, permission, granted_by_user_id) values ($1, $2, 'owner', $3, 'read', $4)", [s.hidA, ownerMembership, s.mila, s.ownerA.userId])).toBe(
      "23514",
    );
    expect(await fx(insert, [null, s.membership.careNone, s.mila, s.ownerA.userId])).toBe("23502"); // NOT NULL: no MATCH SIMPLE escape
    // One unrevoked grant per (membership, child).
    expect(await fx(insert, [s.hidA, s.membership.careRead, s.mila, s.ownerA.userId])).toBe("23505");
    // A grant's role cannot be changed to escape, and a revoked grant is final.
    expect(await fx("update child_grant set permission = 'record' where id = $1", [s.grants.milaRead])).toBe("23514");
    // A membership with grants cannot change role (the composite FK holds), even where no
    // other rule (one active owner) would stop it.
    expect(await fx("update household_membership set role = 'owner' where id = $1", [s.membership.careRead])).toBe("23505");
    expect(await fx("update household_membership set role = 'owner', status = 'removed', ended_at = now() where id = $1", [s.membership.careRead])).toBe("23503");
  });

  it("enrollments: same household, existing year with the same bounds, start date within the year, one open per child, closed history immutable", async () => {
    const ins = "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, start_date, created_by_user_id) values ($1, $2, $3, $4, $5, $6, $7, $8)";
    expect(await fx(ins, [s.hidB, s.mila, ...YEAR, "PS", null, s.ownerA.userId])).toBe("23503");
    // Year foreign key, on a child without an open enrollment (so no unique conflict answers first).
    const closed = await childOf(app, s.ownerA, s.hidA, "Tom", "PS");
    await inTx(app, s.ownerA, () => app.query("update child_enrollment set closed_at = now(), close_reason = 'level_change' where child_id = $1", [closed]));
    expect(await fx(ins, [s.hidA, closed, "2026-2027", "2026-09-01", "2027-08-31", "GS", null, s.ownerA.userId])).toBe("23503");
    expect(await fx(ins, [s.hidA, closed, "2027-2028", "2027-09-01", "2028-07-02", "GS", null, s.ownerA.userId])).toBe("23503");
    expect(await fx(ins, [s.hidA, s.imani, ...YEAR, "GS", "2027-07-03", s.ownerA.userId])).toBe("23514");
    expect(await fx(ins, [s.hidA, s.imani, ...YEAR, "MS", null, s.ownerA.userId])).toBe("23514");
    expect(await fx(ins, [s.hidA, s.imani, ...YEAR, "GS", null, s.ownerA.userId])).toBe("23505"); // already one open
    expect(await fx(ins, [null, s.imani, ...YEAR, "GS", null, s.ownerA.userId])).toBe("23502");
    // The year's bounds cannot change while referenced.
    expect(await fx("update academic_year set end_date = '2027-07-31' where id = '2026-2027'")).toBe("23503");
    // Close (as the owner, real policies), then the closed row is immutable.
    const kid = await childOf(app, s.ownerA, s.hidA, "Ama", "PS");
    await inTx(app, s.ownerA, async () => {
      await app.query("update child_enrollment set closed_at = now(), close_reason = 'level_change' where child_id = $1 and closed_at is null", [kid]);
      await app.query(ins, [s.hidA, kid, ...YEAR, "GS", null, s.ownerA.userId]);
    });
    expect(await failsWith(app, s.ownerA, "update child_enrollment set start_date = '2026-12-01' where child_id = $1 and closed_at is not null", [kid])).toBe("23514");
    expect(await fx("update child_enrollment set closed_at = null, close_reason = null where child_id = $1 and closed_at is not null", [kid])).toBe("23514");
    expect(await failsWith(app, s.ownerA, "update child_enrollment set level = 'PS' where child_id = $1 and closed_at is null", [kid])).toBe("42501"); // level: no column privilege
    expect(await fx("update child_enrollment set level = 'PS' where child_id = $1 and closed_at is null", [kid])).toBe("23514"); // ... and immutable anyway
  });

  it("child profile: version advances by exactly one, keys are immutable, an archived profile is read-only and its enrollments frozen", async () => {
    const kid = await childOf(app, s.ownerA, s.hidA, "Zoé", "GS");
    expect(await failsWith(app, s.ownerA, "update child_profile set preferred_name = 'Zoë' where id = $1", [kid])).toBe("23514"); // version not bumped
    expect(await failsWith(app, s.ownerA, "update child_profile set preferred_name = 'Zoë', version = version + 2 where id = $1", [kid])).toBe("23514");
    expect(await failsWith(app, s.ownerA, "update child_profile set preferred_name = 'Zoé 2026', version = version + 1 where id = $1", [kid])).toBe("23514"); // name CHECK
    expect(await failsWith(app, s.ownerA, "update child_profile set preferred_name = 'z@x.test', version = version + 1 where id = $1", [kid])).toBe("23514");
    expect(await failsWith(app, s.ownerA, "insert into child_profile (household_id, preferred_name, created_by_user_id, version) values ($1, 'V', $2, 7)", [s.hidA, s.ownerA.userId])).toBe("23514");
    expect(await fx("update child_profile set created_by_user_id = $2, version = version + 1 where id = $1", [kid, s.ownerB.userId])).toBe("23514");
    expect(await rowCount(app, s.ownerA, "update child_profile set archived_at = now(), version = version + 1 where id = $1", [kid])).toBe(1);
    expect(await failsWith(app, s.ownerA, "update child_profile set preferred_name = 'Zoë', version = version + 1 where id = $1", [kid])).toBe("23514");
    // Archived: no enrollment change even for the owner (SECURITY DEFINER trigger sees the child row).
    expect(await failsWith(app, s.ownerA, "update child_enrollment set start_date = '2026-12-01' where child_id = $1", [kid])).toBe("23514");
    expect(await failsWith(app, s.ownerA, "update child_enrollment set closed_at = now(), close_reason = 'level_change' where child_id = $1", [kid])).toBe("23514");
    // Restore: editable again.
    expect(await rowCount(app, s.ownerA, "update child_profile set archived_at = null, version = version + 1 where id = $1", [kid])).toBe(1);
    expect(await rowCount(app, s.ownerA, "update child_enrollment set start_date = '2026-12-01' where child_id = $1 and closed_at is null", [kid])).toBe(1);
    // A child whose enrollment was closed before archiving: no new enrollment while archived
    // (the AFTER trigger is reached: no open row, so the unique index does not answer first).
    const kid2 = await childOf(app, s.ownerA, s.hidA, "Eli", "PS");
    await inTx(app, s.ownerA, async () => {
      await app.query("update child_enrollment set closed_at = now(), close_reason = 'level_change' where child_id = $1 and closed_at is null", [kid2]);
      await app.query("update child_profile set archived_at = now(), version = version + 1 where id = $1", [kid2]);
    });
    const insert = "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, created_by_user_id) values ($1, $2, $3, $4, $5, 'GS', $6)";
    expect(await failsWith(app, s.ownerA, insert, [s.hidA, kid2, ...YEAR, s.ownerA.userId])).toBe("23514");
    // MVCC: restoring and inserting in ONE transaction works (the trigger sees the restore).
    await inTx(app, s.ownerA, async () => {
      await app.query("update child_profile set archived_at = null, version = version + 1 where id = $1", [kid2]);
      await app.query(insert, [s.hidA, kid2, ...YEAR, s.ownerA.userId]);
    });
    expect(await rows(app, s.ownerA, "select level from child_enrollment where child_id = $1 and closed_at is null", [kid2])).toEqual([{ level: "GS" }]);
  });
});

describe("policies, RETURNING and MVCC", () => {
  it("INSERT ... RETURNING on a household is refused before its owner membership exists (why ids are server-generated)", async () => {
    const ids = await rawAdult(app, `ret.${randomUUID().slice(0, 6)}@exemple.test`);
    expect(await failsWith(app, ids, "insert into household (created_by_user_id) values ($1) returning id", [ids.userId])).toBe("42501");
    // Same statement without RETURNING, followed by the owner row, in one transaction: fine.
    const hid = randomUUID();
    await inTx(app, ids, async () => {
      await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, ids.userId]);
      // Visible only after the membership row (same transaction, next statement).
      expect((await app.query("select id from household where id = $1", [hid])).rowCount).toBe(0);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, ids.userId]);
      expect((await app.query("select id from household where id = $1", [hid])).rowCount).toBe(1);
    });
    // The bootstrap path is closed once a membership exists: no second owner row.
    expect(await failsWith(app, ids, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, ids.userId])).toBe("42501");
  });

  it("the owner's INSERT/UPDATE ... RETURNING on child rows works; a caregiver's UPDATE ... RETURNING returns nothing", async () => {
    const out = await inTx(app, s.ownerA, async () => {
      const ins = await app.query<{ id: string }>("insert into child_profile (household_id, preferred_name, created_by_user_id) values ($1, 'Nia', $2) returning id", [s.hidA, s.ownerA.userId]);
      const upd = await app.query<{ version: number }>("update child_profile set english_support_step = 'S1', version = version + 1 where id = $1 returning version", [ins.rows[0]!.id]);
      return { id: ins.rows[0]!.id, v: upd.rows[0]!.version };
    });
    expect(out.v).toBe(2);
    expect((await rows(app, s.careRead, "update child_profile set english_support_step = 'S3', version = version + 1 where id = $1 returning id", [s.mila])).length).toBe(0);
  });

  it("concurrent conflicting updates: the second waits for the lock, re-checks its WHERE on the new row version and touches nothing", async () => {
    const kid = await childOf(app, s.ownerA, s.hidA, "Lou", "PS");
    await app.query("begin");
    await other.query("begin");
    try {
      await setContext(app, s.ownerA);
      await setContext(other, s.ownerA);
      expect((await app.query("update child_profile set preferred_name = 'Lou-Ann', version = 2 where id = $1 and version = 1", [kid])).rowCount).toBe(1);
      const late = other.query("update child_profile set preferred_name = 'Louis', version = 2 where id = $1 and version = 1", [kid]);
      await app.query("commit");
      expect((await late).rowCount).toBe(0);
      await other.query("commit");
    } catch (e) {
      await app.query("rollback").catch(() => undefined);
      await other.query("rollback").catch(() => undefined);
      throw e;
    }
    expect(await rows(app, s.ownerA, "select preferred_name, version from child_profile where id = $1", [kid])).toEqual([{ preferred_name: "Lou-Ann", version: 2 }]);
  });
});
