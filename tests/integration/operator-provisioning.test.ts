/**
 * Phase 3E C (Root gate 05 items 5-6) on REAL PostgreSQL 17: PREPARED for Root's SQL review and
 * runtime gate; NOT run before it (it needs migration 0022).
 *
 * - The editorial provisioner (scripts/operator/provision-editorial-lib.ts) on an EXISTING, active,
 *   verified, fictional account of a database SEALED canonical_rehearsal: refused on an unsealed
 *   (fixture-class) database, for a non-.test address, an unknown / unverified account and every
 *   non-editorial role; dry run changes nothing; execute creates ONE pending grant, revokes the
 *   sessions, bumps the epoch, audits by id only (never the address); a replay is idempotent;
 *   multi-role grants stay allowed; the next sign-in requires MFA enrolment. Native05b: the rehearsal
 *   audit records a SYNTHETIC participation; a role added to an adult who already enrolled ends every
 *   session and proof (epoch bump) and the next sign-in reuses the EXISTING factor.
 * - Ordinary registration never escalates (no editorial role, no grant write by the runtime role).
 * - The deterministic lock-order regressions: the CORRECTED legacy provisioner (adult row, then
 *   staff_guard) against a concurrent Superadmin qualification change of the same adult (adult row,
 *   then the 0008 trigger's staff_guard) completes without any 40P01 (the old guard-first order was
 *   a lock cycle); the editorial provisioner takes the adult row BEFORE the guard.
 * Every account is fictional (.test); no genuine owner, address, grant or approval is involved.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EditorialProvisionRefused, PARTICIPATION_STATEMENT, provisionEditorialRole, type EditorialProvisionInput } from "../../scripts/operator/provision-editorial-lib";
import { provisionStaff, ProvisionRefused } from "../../scripts/operator/provision-lib";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import { createHarness, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, signUp, verifiedAdult } from "./helpers/flows";
import { advanceSlots, enrol, mfaSignIn, passwordStep } from "./helpers/mfa";
import { setContext } from "./helpers/rls";
import { holdLock, waitForLockWaiters } from "./helpers/race";
import { createTestDb, type TestDb } from "./helpers/test-db";

async function q<T extends pg.QueryResultRow = Record<string, unknown>>(url: string, text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query<T>(text, params)).rows;
  } finally {
    await c.end();
  }
}
const refusal = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof EditorialProvisionRefused || e instanceof ProvisionRefused ? e.code : ((e as { code?: string }).code ?? "error")),
  );

describe("the editorial provisioner on an unsealed (fixture-class) database", () => {
  let t: TestDb;
  let h: Harness;
  beforeAll(async () => {
    t = await createTestDb("provfixture");
    h = createHarness(t);
  }, 300_000);
  afterAll(async () => t?.drop());

  it("refuses (purpose_not_canonical) and writes nothing", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("prov.fixture");
    await verifiedAdult(h, email);
    const input: EditorialProvisionInput = { migratorUrl: t.migratorUrl, email, role: "editorial_owner", reason: "test", operator: "op", execute: true, confirm: email, participation: PARTICIPATION_STATEMENT };
    expect(await refusal(provisionEditorialRole(input))).toBe("purpose_not_canonical");
    expect(await q(t.fixtureUrl, "select count(*)::int as n from staff_role_grant")).toEqual([{ n: 0 }]);
  });
});

describe("the editorial provisioner on a database sealed canonical_rehearsal", () => {
  let t: TestDb;
  let h: Harness;
  beforeAll(async () => {
    t = await createTestDb("provrehearsal");
    expect((await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
    h = createHarness(t);
  }, 300_000);
  afterAll(async () => t?.drop());
  const input = (email: string, over: Partial<EditorialProvisionInput> = {}): EditorialProvisionInput => ({
    migratorUrl: t.migratorUrl,
    email,
    role: "editorial_owner",
    reason: "Phase 3E rehearsal provisioning test",
    operator: "local-test-operator",
    execute: true,
    confirm: email,
    participation: PARTICIPATION_STATEMENT,
    ...over,
  });

  it("refusals: a non-.test address, an unknown or unverified account, a non-editorial role; nothing written", async () => {
    expect(await refusal(provisionEditorialRole(input("personne@exemple.org")))).toBe("rehearsal_fictional_only");
    expect(await refusal(provisionEditorialRole(input(uniqueEmail("prov.unknown"))))).toBe("adult_not_found");
    await resetRateLimits(h);
    const unverified = uniqueEmail("prov.unverified");
    expect((await signUp(h, unverified)).status).toBe(200);
    expect(await refusal(provisionEditorialRole(input(unverified)))).toBe("adult_not_verified");
    expect(await refusal(provisionEditorialRole(input(unverified, { role: "superadmin" })))).toBe("role_not_provisionable");
    expect(await q(t.fixtureUrl, "select count(*)::int as n from staff_role_grant")).toEqual([{ n: 0 }]);
  });

  it("dry run changes nothing; execute creates ONE pending grant, revokes the sessions, bumps the epoch, audits by id only; a replay is idempotent; the next sign-in requires MFA enrolment", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("prov.owner");
    const { actor } = await verifiedAdult(h, email);
    const before = (await q<{ e: string }>(t.fixtureUrl, "select security_epoch::text as e from auth_security_state where user_id = $1", [actor.userId]))[0]!.e;
    const dry = await provisionEditorialRole(input(email, { execute: false, confirm: undefined, participation: undefined }));
    expect(dry).toMatchObject({ status: "dry_run", userId: actor.userId, role: "editorial_owner", purpose: "canonical_rehearsal", wouldRevokeSessions: 1, heldRoles: [] });
    expect(await q(t.fixtureUrl, "select count(*)::int as n from staff_role_grant where user_id = $1", [actor.userId])).toEqual([{ n: 0 }]);
    const g = await provisionEditorialRole(input(email));
    expect(g).toMatchObject({ status: "granted", userId: actor.userId, sessionsRevoked: 1, heldRoles: ["editorial_owner"] });
    expect(await q(t.fixtureUrl, "select role, activation from staff_role_grant where user_id = $1 and revoked_at is null", [actor.userId])).toEqual([{ role: "editorial_owner", activation: "pending_mfa_enrollment" }]);
    const after = (await q<{ e: string }>(t.fixtureUrl, "select security_epoch::text as e from auth_security_state where user_id = $1", [actor.userId]))[0]!.e;
    expect(Number(after)).toBeGreaterThan(Number(before));
    expect(await q(t.fixtureUrl, "select count(*)::int as n from auth_session where user_id = $1", [actor.userId])).toEqual([{ n: 0 }]);
    const audit = await q<{ row: string; meta: Record<string, unknown> }>(t.fixtureUrl, "select a::text as row, metadata as meta from audit_event a where action = 'staff.editorial_role.provisioned' and target_id = $1", [actor.userId]);
    expect(audit).toHaveLength(1);
    // Native05b (gate item 7): a rehearsal grant records a SYNTHETIC participation (the typed statement
    // is simulated by this test); only a genuine canonical_local grant records the operator's
    // self-attestation. (Earlier draft expected "attested_by_operator" here: corrected.)
    expect(audit[0]!.meta).toEqual({ role: "editorial_owner", purpose: "canonical_rehearsal", activation: "pending_mfa_enrollment", sessionsRevoked: 1, participation: "synthetic_simulation" });
    expect(audit[0]!.row.includes(email)).toBe(false);
    // Idempotent replay: nothing duplicated, no new audit.
    expect(await provisionEditorialRole(input(email))).toMatchObject({ status: "already_granted", userId: actor.userId });
    expect(await q(t.fixtureUrl, "select count(*)::int as n from audit_event where action = 'staff.editorial_role.provisioned' and target_id = $1", [actor.userId])).toEqual([{ n: 1 }]);
    // Multi-role grants follow the accepted RBAC.
    expect(await provisionEditorialRole(input(email, { role: "pedagogical_admin" }))).toMatchObject({ status: "granted", heldRoles: ["editorial_owner", "pedagogical_admin"] });
    // The person's next sign-in: enrolment of THEIR factor is required (no factor was created here).
    expect((await passwordStep(h, email)).status).toBe("mfa_enrollment_required");
    expect(await q(t.fixtureUrl, "select count(*)::int as n from auth_two_factor where user_id = $1", [actor.userId])).toEqual([{ n: 0 }]);
  });

  it("a role ADDED to an adult who already enrolled their factor: the epoch bump ends every session and proof; the next sign-in uses the EXISTING factor (no new factor, no enrolment); both roles then hold", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("prov.addrole");
    const { actor } = await verifiedAdult(h, email);
    expect(await provisionEditorialRole(input(email))).toMatchObject({ status: "granted", heldRoles: ["editorial_owner"] });
    const { secret } = await enrol(h, { email, userId: actor.userId });
    const first = await mfaSignIn(h, email, secret, 1);
    expect(first.res.status).toBe(200);
    const epoch = async () => Number((await q<{ e: string }>(t.fixtureUrl, "select security_epoch::text as e from auth_security_state where user_id = $1", [actor.userId]))[0]!.e);
    const before = await epoch();
    expect(await provisionEditorialRole(input(email, { role: "pedagogical_admin" }))).toMatchObject({ status: "granted", sessionsRevoked: 1, heldRoles: ["editorial_owner", "pedagogical_admin"] });
    expect(await epoch()).toBeGreaterThan(before);
    expect(await q(t.fixtureUrl, "select count(*)::int as n from auth_session where user_id = $1", [actor.userId])).toEqual([{ n: 0 }]);
    expect((await passwordStep(h, email)).status).toBe("mfa_required"); // the existing verified factor, not a new enrolment
    expect(await q(t.fixtureUrl, "select count(*)::int as n from auth_two_factor where user_id = $1", [actor.userId])).toEqual([{ n: 1 }]);
    advanceSlots(1); // a code of a later TOTP slot (the earlier one was used: replay-protected)
    const again = await mfaSignIn(h, email, secret, 1).finally(() => vi.useRealTimers());
    expect(again.res.status).toBe(200);
    const c = new pg.Client({ connectionString: t.appUrl });
    await c.connect();
    try {
      await c.query("begin");
      const s = (await q<{ id: string }>(t.fixtureUrl, "select id::text from auth_session where user_id = $1 order by created_at desc limit 1", [actor.userId]))[0]!;
      await setContext(c, { userId: actor.userId, sessionId: s.id });
      expect(((await c.query<{ r: string[] }>("select public.teka_editorial_roles() as r")).rows[0]!.r ?? []).sort()).toEqual(["editorial_owner", "pedagogical_admin"]);
    } finally {
      await c.query("rollback").catch(() => undefined);
      await c.end();
    }
  });

  it("ordinary registration never escalates: no editorial role for a verified parent; the runtime role cannot write a grant", async () => {
    await resetRateLimits(h);
    const { actor } = await verifiedAdult(h, uniqueEmail("prov.parent"));
    const c = new pg.Client({ connectionString: t.appUrl });
    await c.connect();
    try {
      await c.query("begin");
      await setContext(c, actor);
      expect((await c.query<{ r: string[] }>("select public.teka_editorial_roles() as r")).rows[0]!.r).toEqual([]);
      let e = "";
      try {
        await c.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'editorial_owner', 'self', 'escalation')", [actor.userId]);
      } catch (x) {
        e = (x as { code?: string }).code ?? "";
      }
      expect(e).toBe("42501");
    } finally {
      await c.query("rollback").catch(() => undefined);
      await c.end();
    }
  });

  it("adult FIRST: with staff_guard held elsewhere, the provisioner already holds the adult row (a later adult locker queues behind it); released, everything completes", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("prov.order");
    const { actor } = await verifiedAdult(h, email);
    const guard = await holdLock(t, "select id from staff_guard where id = 1 for update", []);
    const p = provisionEditorialRole(input(email));
    await waitForLockWaiters(t, 1); // the provisioner, waiting for staff_guard while holding the adult row
    const adultLocker = holdLock(t, "select id from auth_user where id = $1 for update", [actor.userId]);
    await waitForLockWaiters(t, 2); // the second locker waits for the provisioner's adult row
    await guard.release();
    expect(await p).toMatchObject({ status: "granted", userId: actor.userId });
    await (await adultLocker).release();
  });
});

describe("Phase 3E correction of the legacy provisioner: adult row first, no lock cycle with the 0008 qualification trigger", () => {
  let t: TestDb;
  let h: Harness;
  beforeAll(async () => {
    t = await createTestDb("provlegacyorder");
    h = createHarness(t);
  }, 300_000);
  afterAll(async () => t?.drop());

  /** A QUALIFIED Superadmin: the reviewed command, then a verified factor (real enrolment). */
  async function qualifiedSuperadmin(label: string): Promise<{ email: string; userId: string }> {
    await resetRateLimits(h);
    const email = uniqueEmail(label);
    const { actor } = await verifiedAdult(h, email);
    await provisionStaff({ migratorUrl: t.migratorUrl, email, role: "superadmin", reason: "Phase 3E lock-order test", operator: "local-test-operator", execute: true, confirm: email });
    await enrol(h, { email, userId: actor.userId });
    return { email, userId: actor.userId };
  }

  it("the adult's row held by a qualification change (then the trigger's staff_guard) vs the provisioner of the SAME adult: serialised, no 40P01; the provisioner sees the committed suspension", async () => {
    const x = await qualifiedSuperadmin("order.x");
    await qualifiedSuperadmin("order.y"); // another qualified Superadmin, so the suspension is allowed
    const c1 = new pg.Client({ connectionString: t.migratorUrl });
    await c1.connect();
    try {
      await c1.query("begin");
      await c1.query("select id from auth_user where id = $1 for update", [x.userId]);
      // Under the old guard-first order the provisioner would now HOLD staff_guard while waiting for the adult row.
      const p = refusal(provisionStaff({ migratorUrl: t.migratorUrl, email: x.email, role: "superadmin", reason: "race", operator: "op", execute: true, confirm: x.email }));
      await waitForLockWaiters(t, 1);
      // The 0008 qualification trigger takes staff_guard: free under the corrected order (no cycle).
      await c1.query("update auth_user set status = 'suspended' where id = $1", [x.userId]);
      await c1.query("commit");
      expect(await p).toBe("adult_not_active");
    } catch (e) {
      await c1.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      await c1.end();
    }
    expect(await q(t.fixtureUrl, "select status from auth_user where id = $1", [x.userId])).toEqual([{ status: "suspended" }]);
  });
});
