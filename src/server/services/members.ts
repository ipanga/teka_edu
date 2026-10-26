/**
 * Household members and per-child caregiver grants (Phase 3B.2).
 *
 * - List: any active member. The owner sees every member's address and every caregiver's
 *   grants; a caregiver sees the other members' addresses MASKED and only their own grants
 *   (never another caregiver's grants, never an ungranted child's name or a child count).
 * - Replace a caregiver's grants (owner): the complete desired set, with the membership's
 *   expectedVersion. Read and record are distinct permissions; "record" is a foundation
 *   only (no learning-record endpoint exists before Phase 3C).
 * - Remove a caregiver (owner) / leave (the caregiver themself): the membership ends
 *   (removed / left) and stays as history; its grants are revoked. The owner membership can
 *   be neither removed nor left (exactly one active owner), and no path changes a role.
 *
 * Lock order (every path): the target membership row FOR UPDATE, then its grant rows, then
 * (through foreign keys) key-share locks on child rows. Writes follow ./mutation.ts:
 * exact row counts, refusals after the first write diagnosed and thrown (full rollback).
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import { contextUser, type ContextTx } from "../db/context";
import { authUser, childGrant, childProfile, householdMembership } from "../db/schema";
import type { ServiceResult } from "../http/results";
import { recordAudit } from "./audit";
import { myMembership } from "./children";
import { normalizeUuid } from "./ids";
import { writeExactly, type Diagnose as DiagnoseOf, type HouseholdRefusal as Refusal } from "./mutation";
import type { GrantPermission, GrantView, MembersList, MemberView, ReplaceGrantsBody } from "@/shared/contracts/invitations";
import { maskEmail } from "@/shared/i18n/fr";

type Diagnose = DiagnoseOf<Refusal>;

const NOT_FOUND: Refusal = { kind: "denied", status: 404, code: "not_found" };
const FORBIDDEN: Refusal = { kind: "denied", status: 403, code: "forbidden" };
const UNAUTHENTICATED: Refusal = { kind: "denied", status: 401, code: "unauthenticated" };

/* ------------------------------------------------------------------------- list */
export async function listMembers(tx: ContextTx, actor: Identity, householdId: string): Promise<{ ok: true; list: MembersList } | { ok: false; refusal: Refusal }> {
  const hid = normalizeUuid(householdId);
  if (!hid) return { ok: false, refusal: NOT_FOUND };
  const me = await myMembership(tx, actor, hid);
  if (!me) return { ok: false, refusal: NOT_FOUND };
  const owner = me.role === "owner";
  const rows = await tx
    .select({ id: householdMembership.id, role: householdMembership.role, userId: householdMembership.userId, createdAt: householdMembership.createdAt, version: householdMembership.version, email: authUser.email })
    .from(householdMembership)
    .innerJoin(authUser, eq(authUser.id, householdMembership.userId))
    .where(and(eq(householdMembership.householdId, hid), eq(householdMembership.status, "active")))
    .orderBy(sql`case when ${householdMembership.role} = 'owner' then 0 else 1 end`, asc(householdMembership.createdAt), asc(householdMembership.id));
  // Owner: every active grant of the household. Caregiver: only their own (the query
  // names their membership; row-level security would hide the others anyway).
  const grants = await tx
    .select({ membershipId: childGrant.membershipId, childId: childGrant.childId, permission: childGrant.permission, preferredName: childProfile.preferredName })
    .from(childGrant)
    .innerJoin(childProfile, and(eq(childProfile.id, childGrant.childId), eq(childProfile.householdId, childGrant.householdId)))
    .where(and(eq(childGrant.householdId, hid), isNull(childGrant.revokedAt), owner ? sql`true` : eq(childGrant.membershipId, me.id)))
    .orderBy(asc(childProfile.createdAt), asc(childProfile.id));
  const items: MemberView[] = rows.map((r) => {
    const isMe = r.userId === actor.userId;
    const showGrants = r.role === "caregiver" && (owner || isMe);
    return {
      membershipId: r.id,
      role: r.role,
      email: owner || isMe ? r.email : maskEmail(r.email),
      isMe,
      since: r.createdAt.toISOString(),
      version: owner ? r.version : null,
      grants: showGrants ? grants.filter((g) => g.membershipId === r.id).map((g): GrantView => ({ childId: g.childId, preferredName: g.preferredName, permission: g.permission })) : null,
    };
  });
  return { ok: true, list: { myRole: me.role, items } };
}

/* --------------------------------------------------------------- owner: shared */
type Target = { hid: string; mid: string; ownerMembershipId: string };

/** Owner check, then the target: an ACTIVE caregiver membership of this household. */
async function ownerTarget(tx: ContextTx, actor: Identity, householdId: string, membershipId: string, action: string, requestId: string): Promise<{ ok: true; t: Target } | { ok: false; refusal: Refusal }> {
  const hid = normalizeUuid(householdId);
  if (!hid) return { ok: false, refusal: NOT_FOUND };
  const me = await myMembership(tx, actor, hid);
  if (!me) return { ok: false, refusal: NOT_FOUND };
  if (me.role !== "owner") {
    await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action, outcome: "denied", targetType: "household", targetId: hid, reason: "forbidden", requestId });
    return { ok: false, refusal: FORBIDDEN };
  }
  const mid = normalizeUuid(membershipId);
  if (!mid) return { ok: false, refusal: NOT_FOUND };
  const rows = await tx
    .select({ role: householdMembership.role, status: householdMembership.status })
    .from(householdMembership)
    .where(and(eq(householdMembership.id, mid), eq(householdMembership.householdId, hid)))
    .limit(1);
  const target = rows[0];
  if (!target) return { ok: false, refusal: NOT_FOUND };
  // The owner membership (oneself) is never removable and has no grant list.
  if (target.role === "owner") return { ok: false, refusal: { kind: "conflict", code: action === "member.removed" ? "last_owner" : "not_caregiver" } };
  if (target.status !== "active") return { ok: false, refusal: { kind: "conflict", code: "member_not_active" } };
  return { ok: true, t: { hid, mid, ownerMembershipId: me.id } };
}

/** Current facts after a refused write: context, owner rule, then the target's state. */
function ownerTargetDiagnosis(tx: ContextTx, actor: Identity, t: Target, expectedVersion: number): Diagnose {
  return async () => {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    const me = await myMembership(tx, actor, t.hid);
    if (!me) return NOT_FOUND;
    if (me.role !== "owner") return FORBIDDEN;
    const rows = await tx
      .select({ status: householdMembership.status, version: householdMembership.version })
      .from(householdMembership)
      .where(and(eq(householdMembership.id, t.mid), eq(householdMembership.householdId, t.hid)))
      .limit(1);
    const r = rows[0];
    if (!r) return NOT_FOUND;
    if (r.status !== "active") return { kind: "conflict", code: "member_not_active" };
    if (r.version !== expectedVersion) return { kind: "conflict", code: "version_conflict", currentVersion: r.version };
    return null;
  };
}

/** The target membership under a row lock (owner UPDATE policy: active caregiver rows). */
async function lockTarget(tx: ContextTx, t: Target): Promise<{ status: string; version: number } | null> {
  const rows = await tx
    .select({ status: householdMembership.status, version: householdMembership.version })
    .from(householdMembership)
    .where(and(eq(householdMembership.id, t.mid), eq(householdMembership.householdId, t.hid)))
    .for("update");
  return rows[0] ?? null;
}

async function activeGrants(tx: ContextTx, hid: string, mid: string): Promise<{ id: string; childId: string; permission: GrantPermission }[]> {
  return tx
    .select({ id: childGrant.id, childId: childGrant.childId, permission: childGrant.permission })
    .from(childGrant)
    .where(and(eq(childGrant.householdId, hid), eq(childGrant.membershipId, mid), isNull(childGrant.revokedAt)));
}

async function revokeGrants(tx: ContextTx, actor: Identity, hid: string, ids: string[], diagnose: Diagnose): Promise<void> {
  if (ids.length === 0) return;
  await writeExactly(tx, ids.length, diagnose, (sp) =>
    sp
      .update(childGrant)
      .set({ revokedAt: sql`now()`, revokedByUserId: actor.userId })
      .where(and(eq(childGrant.householdId, hid), inArray(childGrant.id, ids), isNull(childGrant.revokedAt)))
      .returning({ id: childGrant.id }),
  );
}

/* ------------------------------------------------------- owner: replace grants */
export async function replaceGrants(
  tx: ContextTx,
  actor: Identity,
  householdId: string,
  membershipId: string,
  input: ReplaceGrantsBody,
  requestId: string,
): Promise<ServiceResult<{ version: number; grants: { childId: string; permission: GrantPermission }[] }>> {
  const o = await ownerTarget(tx, actor, householdId, membershipId, "grant.replaced", requestId);
  if (!o.ok) return o.refusal;
  const t = o.t;
  const diagnose = ownerTargetDiagnosis(tx, actor, t, input.expectedVersion);
  const locked = await lockTarget(tx, t);
  if (!locked || locked.status !== "active") return (await diagnose()) ?? { kind: "conflict", code: "member_not_active" };
  if (locked.version !== input.expectedVersion) return { kind: "conflict", code: "version_conflict", currentVersion: locked.version };

  const childIds = input.grants.map((g) => g.childId);
  const kids =
    childIds.length === 0
      ? []
      : await tx
          .select({ id: childProfile.id, archivedAt: childProfile.archivedAt })
          .from(childProfile)
          .where(and(eq(childProfile.householdId, t.hid), inArray(childProfile.id, childIds)));
  const current = await activeGrants(tx, t.hid, t.mid);
  // The reads above may have come back EMPTY because the context became invalid after the
  // lock (row-level security then hides the rows): confirm the context on a LATER
  // statement before any decision derived from them - a wrong 404 below, or the "nothing
  // to change" success, which writes nothing that could be refused (found by the
  // revocation-while-waiting regression in tests/integration/invitations.test.ts).
  if (!(await contextUser(tx))) return UNAUTHENTICATED;
  // A child of another household (or unknown) is the same 404 as everywhere else.
  if (kids.length !== childIds.length) return NOT_FOUND;
  const desired = new Map(input.grants.map((g) => [g.childId, g.permission]));
  const toRevoke = current.filter((c) => desired.get(c.childId) !== c.permission);
  const toAdd = input.grants.filter((g) => !current.some((c) => c.childId === g.childId && c.permission === g.permission));
  // A NEW access to an archived (read-only) profile is refused; existing ones may be kept or revoked.
  if (toAdd.some((g) => kids.find((k) => k.id === g.childId)?.archivedAt)) return { kind: "conflict", code: "child_archived" };
  if (toRevoke.length === 0 && toAdd.length === 0) {
    return { kind: "ok", status: 200, body: { version: locked.version, grants: current.map((c) => ({ childId: c.childId, permission: c.permission })) } };
  }

  // Every refusal returned as a value is decided above, before the first write.
  await revokeGrants(
    tx,
    actor,
    t.hid,
    toRevoke.map((g) => g.id),
    diagnose,
  );
  if (toAdd.length > 0) {
    await writeExactly(tx, toAdd.length, diagnose, (sp) =>
      sp.insert(childGrant).values(toAdd.map((g) => ({ householdId: t.hid, membershipId: t.mid, membershipRole: "caregiver", childId: g.childId, permission: g.permission, grantedByUserId: actor.userId }))),
    );
  }
  const [written] = await writeExactly(tx, 1, diagnose, (sp) =>
    sp
      .update(householdMembership)
      .set({ version: sql`${householdMembership.version} + 1` })
      .where(and(eq(householdMembership.id, t.mid), eq(householdMembership.householdId, t.hid), eq(householdMembership.version, input.expectedVersion), eq(householdMembership.status, "active")))
      .returning({ version: householdMembership.version }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "grant.replaced",
    outcome: "success",
    targetType: "membership",
    targetId: t.mid,
    requestId,
    metadata: { householdId: t.hid, added: toAdd.length, revoked: toRevoke.length },
  });
  return { kind: "ok", status: 200, body: { version: written!.version, grants: input.grants } };
}

/* -------------------------------------------------------------- owner: remove */
export async function removeMember(tx: ContextTx, actor: Identity, householdId: string, membershipId: string, expectedVersion: number, requestId: string): Promise<ServiceResult<null>> {
  const o = await ownerTarget(tx, actor, householdId, membershipId, "member.removed", requestId);
  if (!o.ok) return o.refusal;
  const t = o.t;
  const diagnose = ownerTargetDiagnosis(tx, actor, t, expectedVersion);
  const locked = await lockTarget(tx, t);
  if (!locked || locked.status !== "active") return (await diagnose()) ?? { kind: "conflict", code: "member_not_active" };
  if (locked.version !== expectedVersion) return { kind: "conflict", code: "version_conflict", currentVersion: locked.version };
  const grants = await activeGrants(tx, t.hid, t.mid);
  await revokeGrants(
    tx,
    actor,
    t.hid,
    grants.map((g) => g.id),
    diagnose,
  );
  await writeExactly(tx, 1, diagnose, (sp) =>
    sp
      .update(householdMembership)
      .set({ status: "removed", endedAt: sql`now()` })
      .where(and(eq(householdMembership.id, t.mid), eq(householdMembership.householdId, t.hid), eq(householdMembership.version, expectedVersion), eq(householdMembership.status, "active")))
      .returning({ id: householdMembership.id }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "member.removed",
    outcome: "success",
    targetType: "membership",
    targetId: t.mid,
    requestId,
    metadata: { householdId: t.hid, revokedGrants: grants.length },
  });
  await tx.execute(sql`set constraints all immediate`);
  return { kind: "ok", status: 204, body: null };
}

/* ----------------------------------------------------------- caregiver: leave */
export async function leaveHousehold(tx: ContextTx, actor: Identity, householdId: string, requestId: string): Promise<ServiceResult<null>> {
  const hid = normalizeUuid(householdId);
  if (!hid) return NOT_FOUND;
  const me = await myMembership(tx, actor, hid);
  if (!me) return NOT_FOUND;
  if (me.role === "owner") return { kind: "conflict", code: "last_owner" };
  const diagnose: Diagnose = async () => {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    return (await myMembership(tx, actor, hid)) ? null : NOT_FOUND;
  };
  // Own membership under a row lock (self-leave UPDATE policy: own active caregiver row).
  const locked = await tx
    .select({ status: householdMembership.status })
    .from(householdMembership)
    .where(and(eq(householdMembership.id, me.id), eq(householdMembership.householdId, hid), eq(householdMembership.userId, actor.userId)))
    .for("update");
  if (!locked[0] || locked[0].status !== "active") return (await diagnose()) ?? NOT_FOUND;
  const grants = await activeGrants(tx, hid, me.id);
  // Grants first: the self-revocation policy needs the membership still active.
  await revokeGrants(
    tx,
    actor,
    hid,
    grants.map((g) => g.id),
    diagnose,
  );
  await writeExactly(tx, 1, diagnose, (sp) =>
    sp
      .update(householdMembership)
      .set({ status: "left", endedAt: sql`now()` })
      .where(and(eq(householdMembership.id, me.id), eq(householdMembership.householdId, hid), eq(householdMembership.status, "active")))
      .returning({ id: householdMembership.id }),
  );
  await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action: "member.left", outcome: "success", targetType: "membership", targetId: me.id, requestId, metadata: { householdId: hid, revokedGrants: grants.length } });
  await tx.execute(sql`set constraints all immediate`);
  return { kind: "ok", status: 204, body: null };
}
