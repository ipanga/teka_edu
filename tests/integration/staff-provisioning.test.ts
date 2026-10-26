/**
 * Local operator provisioning of the initial Superadmin grant, and the Phase 3A rule that
 * staff functions stay disabled without MFA (also on family routes).
 */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decideStaffArea } from "@/server/authz/policy";
import { SESSION_COOKIE } from "@/server/config/cookies";
import { auditEvent, authSession, household, householdMembership, staffRoleGrant } from "@/server/db/schema";
import { createInitialHousehold } from "@/server/services/households";
import { provisionStaff, ProvisionRefused } from "../../scripts/operator/provision-lib";
import { createHarness, GOOD_PASSWORD, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { inCtx, resetRateLimits, resolutionFor, signIn, signUp, verifiedAdult } from "./helpers/flows";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("staff");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));

const base = (email: string) => ({ migratorUrl: t.migratorUrl, email, role: "superadmin", reason: "Initial local superadmin for Phase 3A review", operator: "local-operator" });

describe("operator provisioning", () => {
  it("dry-runs by default and changes nothing", async () => {
    const email = uniqueEmail("dry");
    const { actor } = await verifiedAdult(h, email);
    const r = await provisionStaff({ ...base(email), execute: false });
    expect(r).toEqual({ status: "dry_run", wouldGrant: "superadmin", userId: actor.userId });
    expect(await h.db.select().from(staffRoleGrant).where(eq(staffRoleGrant.userId, actor.userId))).toHaveLength(0);
  });

  it("requires an exact confirmation, then grants ONE pending grant, revokes sessions and audits", async () => {
    const email = uniqueEmail("grant");
    const { cookie, actor } = await verifiedAdult(h, email);
    await expect(provisionStaff({ ...base(email), execute: true, confirm: "someone.else@exemple.test" })).rejects.toMatchObject({ code: "confirmation_mismatch" });
    const r = await provisionStaff({ ...base(email), execute: true, confirm: email });
    expect(r).toMatchObject({ status: "granted", userId: actor.userId, sessionsRevoked: 1 });
    const grants = await h.db.select().from(staffRoleGrant).where(eq(staffRoleGrant.userId, actor.userId));
    expect(grants).toEqual([expect.objectContaining({ role: "superadmin", activation: "pending_mfa_enrollment", revokedAt: null })]);
    expect(await h.db.select().from(authSession).where(eq(authSession.userId, actor.userId))).toHaveLength(0);
    const owner = t.migratorHandle();
    const audit = await owner.db.select().from(auditEvent).where(sql`${auditEvent.action} = 'staff.role.provisioned' and ${auditEvent.targetId} = ${actor.userId}`);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorType: "operator", actorLabel: "local-operator", outcome: "success" });
    // The previous session is gone; the actor gate refuses it anyway.
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");

    // Replay: idempotent, nothing duplicated.
    const again = await provisionStaff({ ...base(email), execute: true, confirm: email });
    expect(again).toMatchObject({ status: "already_granted", grantId: grants[0]!.id });
    expect(await h.db.select().from(staffRoleGrant).where(eq(staffRoleGrant.userId, actor.userId))).toHaveLength(1);
  });

  it("never gives the Superadmin the editorial-owner capability", async () => {
    const email = uniqueEmail("noeditor");
    const { actor } = await verifiedAdult(h, email);
    await provisionStaff({ ...base(email), execute: true, confirm: email });
    const roles = (await h.db.select({ role: staffRoleGrant.role }).from(staffRoleGrant).where(eq(staffRoleGrant.userId, actor.userId))).map((r) => r.role);
    expect(roles).toEqual(["superadmin"]);
    await expect(provisionStaff({ ...base(email), role: "editorial_owner", execute: true, confirm: email })).rejects.toMatchObject({ code: "role_not_provisionable" });
    await expect(provisionStaff({ ...base(email), role: "pedagogical_admin", execute: true, confirm: email })).rejects.toMatchObject({ code: "role_not_provisionable" });
  });

  it.each([
    ["an unknown adult", "ghost@exemple.test", "adult_not_found"],
    ["a non-fictional address", "real.person@example.com", "not_fictional"],
  ])("refuses %s", async (_l, email, code) => {
    await expect(provisionStaff({ ...base(email), execute: true, confirm: email })).rejects.toMatchObject({ code });
  });

  it("refuses an unverified adult and an empty reason or operator", async () => {
    const email = uniqueEmail("unverified");
    await signUp(h, email);
    await expect(provisionStaff({ ...base(email), execute: true, confirm: email })).rejects.toMatchObject({ code: "adult_not_verified" });
    await expect(provisionStaff({ ...base(email), reason: "  ", execute: true, confirm: email })).rejects.toBeInstanceOf(ProvisionRefused);
    await expect(provisionStaff({ ...base(email), operator: "", execute: true, confirm: email })).rejects.toBeInstanceOf(ProvisionRefused);
  });

  it("refuses the runtime role (it is not the migrator)", async () => {
    const email = uniqueEmail("rt");
    await verifiedAdult(h, email);
    await expect(provisionStaff({ ...base(email), migratorUrl: t.appUrl, execute: true, confirm: email })).rejects.toThrow(/teka_migrator/);
  });
});

describe("staff access is disabled in Phase 3A (no MFA yet)", () => {
  it("a staff-role holder cannot open a password-only session, on any route", async () => {
    const email = uniqueEmail("staff.login");
    await verifiedAdult(h, email);
    await provisionStaff({ ...base(email), execute: true, confirm: email });
    await resetRateLimits(h);
    const { res } = await signIn(h, email, GOOD_PASSWORD);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("staff_access_disabled");
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0/i.test(c))).toBe(false);
  });

  it("a stale actor cannot create a family workspace after its staff grant and session revocation committed", async () => {
    const email = uniqueEmail("staff.hh");
    const { actor } = await verifiedAdult(h, email); // resolved BEFORE the grant
    await provisionStaff({ ...base(email), execute: true, confirm: email });
    const r = await inCtx(h, actor, (tx) => createInitialHousehold(tx, actor, { displayName: "Trop tard" }, randomUUID(), "stale"));
    expect(r).toEqual({ kind: "denied", code: "unauthenticated" }); // its session row was deleted with the grant
    // PRIVILEGED FIXTURE READ (ground truth): FORCE RLS hides household rows from the owner role.
    const fx = t.fixtureHandle();
    expect(await fx.db.select().from(household).where(eq(household.createdByUserId, actor.userId))).toHaveLength(0);
  });

  it("a stale actor whose session survived a directly inserted grant is refused inside the transaction too", async () => {
    const email = uniqueEmail("staff.hh2");
    const { actor } = await verifiedAdult(h, email);
    const owner = t.migratorHandle();
    await owner.db.insert(staffRoleGrant).values({ userId: actor.userId, role: "superadmin", grantedByOperator: "test", reason: "stale actor test" });
    const r = await inCtx(h, actor, (tx) => createInitialHousehold(tx, actor, { displayName: "Trop tard" }, randomUUID(), "stale2"));
    expect(r).toEqual({ kind: "denied", code: "staff_access_disabled" });
    // PRIVILEGED FIXTURE READS (ground truth): FORCE RLS hides household rows from the owner role.
    const fx = t.fixtureHandle();
    expect(await fx.db.select().from(household).where(eq(household.createdByUserId, actor.userId))).toHaveLength(0);
    expect(await fx.db.select().from(householdMembership).where(eq(householdMembership.userId, actor.userId))).toHaveLength(0);
  });

  it("a session that existed before a grant is refused by the actor gate (family routes too) and the admin area says mfa_required", async () => {
    const email = uniqueEmail("staff.gate");
    const { cookie, actor } = await verifiedAdult(h, email);
    // Simulate a grant created outside the operator command (which would revoke sessions).
    const owner = t.migratorHandle();
    await owner.db.insert(staffRoleGrant).values({ userId: actor.userId, role: "superadmin", grantedByOperator: "test", reason: "gate test" });
    const r = await resolutionFor(h, cookie);
    expect(r).toMatchObject({ kind: "denied", code: "staff_access_disabled", staffRoles: ["superadmin"] });
    expect(decideStaffArea(r, "admin")).toMatchObject({ allow: false, status: 403, code: "mfa_required" });
    expect(decideStaffArea(r, "pedagogie")).toMatchObject({ allow: false, status: 403, code: "mfa_required" });
  });
});
