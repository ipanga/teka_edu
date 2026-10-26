/**
 * Caregiver invitations (Phase 3B.2): creation, listing and revocation by the household
 * owner; preview and acceptance by the verified addressee holding the token.
 *
 * Authorisation, in order:
 * 1. Application (primary): owner-only management through the actor's own ACTIVE owner
 *    membership of the ACTIVE household named by the path; the addressee path needs the
 *    token (private handoff cookie) AND the signed-in adult's verified address equal to
 *    the invited one. Nothing is taken from the client but the token and the path ids.
 * 2. PostgreSQL row-level security (defence in depth, migration 0006): the same rules,
 *    re-validated per statement from the live session and the transaction-bound token
 *    hash (bindInvitationToken).
 *
 * Writes follow the protected-write rules (./mutation.ts): every INSERT/UPDATE must write
 * exactly the expected rows; a refusal after the first write is diagnosed on current facts
 * and THROWN, so the whole request (membership, grants, invitation, audit, idempotency
 * record) rolls back. Nothing is reported that was not written.
 *
 * Concurrency (lock order, every path): invitation creations of a household are
 * serialised by a transaction-level advisory lock on that household (then: expired
 * pending rows retired, the pending check, the insert). Acceptance and revocation lock the
 * invitation row FOR UPDATE and re-check the locked row; acceptance then inserts the
 * membership and the grants (their foreign keys take key-share locks on the household,
 * membership and child rows). No path locks in the opposite order.
 *
 * Secrets: the plaintext token exists only in memory (returned to the route for the
 * e-mail after commit); the database stores its SHA-256; idempotency records and audit
 * events never contain it (nor the address).
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import { decideChildCreate } from "../authz/policy";
import { bindInvitationToken, contextUser, type ContextTx } from "../db/context";
import { authUser, childGrant, childProfile, householdInvitation, householdMembership, invitationChildGrant } from "../db/schema";
import { newInvitationToken } from "../invitations/token";
import type { ServiceResult } from "../http/results";
import { recordAudit } from "./audit";
import { myMembership } from "./children";
import { findRecord, fingerprint, storeRecord, type Scope } from "./idempotency";
import { normalizeUuid } from "./ids";
import { writeExactly, type Diagnose as DiagnoseOf, type HouseholdRefusal as Refusal } from "./mutation";
import type {
  CreateInvitationBody,
  GrantPermission,
  GrantView,
  InvitationAccepted,
  InvitationPreview,
  InvitationReplayed,
  InvitationView,
} from "@/shared/contracts/invitations";

type Diagnose = DiagnoseOf<Refusal>;

export const CREATE_INVITATION = "invitation.create";
/** Domain limit (AUTHENTICATION_SECURITY.md: invitations per household per day). */
export const INVITATIONS_PER_HOUSEHOLD_PER_DAY = 20;

const NOT_FOUND: Refusal = { kind: "denied", status: 404, code: "not_found" };
const FORBIDDEN: Refusal = { kind: "denied", status: 403, code: "forbidden" };
const UNAUTHENTICATED: Refusal = { kind: "denied", status: 401, code: "unauthenticated" };
const INVALID: Refusal = { kind: "denied", status: 404, code: "invitation_invalid" };

/* --------------------------------------------------------------- owner: shared */
/** The actor's ACTIVE owner membership of the ACTIVE household (else the refusal). */
async function ownerOf(tx: ContextTx, actor: Identity, householdId: string | null): Promise<{ ok: true; hid: string; membershipId: string } | { ok: false; refusal: Refusal }> {
  const hid = normalizeUuid(householdId);
  if (!hid) return { ok: false, refusal: NOT_FOUND };
  const m = await myMembership(tx, actor, hid);
  if (!m) return { ok: false, refusal: NOT_FOUND };
  if (m.role !== "owner") return { ok: false, refusal: FORBIDDEN };
  return { ok: true, hid, membershipId: m.id };
}

/** Why an owner write did not happen, on current facts: context, then the owner rule. */
function ownerDiagnosis(tx: ContextTx, actor: Identity, hid: string): Diagnose {
  return async () => {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    const d = decideChildCreate(await myMembership(tx, actor, hid));
    if (!d.allow) return d.status === 403 ? FORBIDDEN : NOT_FOUND;
    return null;
  };
}

const invitationCols = {
  id: householdInvitation.id,
  email: householdInvitation.invitedEmail,
  status: householdInvitation.status,
  createdAt: householdInvitation.createdAt,
  expiresAt: householdInvitation.expiresAt,
  acceptedAt: householdInvitation.acceptedAt,
  revokedAt: householdInvitation.revokedAt,
  // Derived on the database clock at this statement.
  expired: sql<boolean>`(${householdInvitation.expiresAt} <= statement_timestamp())`,
};

/* ------------------------------------------------------------------ owner: list */
/** Every invitation of the household (owner only), newest first, with the proposed grants. */
export async function listInvitations(tx: ContextTx, actor: Identity, householdId: string): Promise<{ ok: true; items: InvitationView[] } | { ok: false; refusal: Refusal }> {
  const o = await ownerOf(tx, actor, householdId);
  if (!o.ok) return o;
  const rows = await tx
    .select(invitationCols)
    .from(householdInvitation)
    .where(eq(householdInvitation.householdId, o.hid))
    .orderBy(desc(householdInvitation.createdAt), asc(householdInvitation.id));
  const grants =
    rows.length === 0
      ? []
      : await tx
          .select({ invitationId: invitationChildGrant.invitationId, childId: invitationChildGrant.childId, permission: invitationChildGrant.permission, preferredName: childProfile.preferredName })
          .from(invitationChildGrant)
          .innerJoin(childProfile, and(eq(childProfile.id, invitationChildGrant.childId), eq(childProfile.householdId, invitationChildGrant.householdId)))
          .where(
            and(
              eq(invitationChildGrant.householdId, o.hid),
              inArray(
                invitationChildGrant.invitationId,
                rows.map((r) => r.id),
              ),
            ),
          )
          .orderBy(asc(childProfile.createdAt), asc(childProfile.id));
  return {
    ok: true,
    items: rows.map((r) => ({
      id: r.id,
      email: r.email,
      status: r.status === "pending" && r.expired ? "expired" : r.status,
      grants: grants.filter((g) => g.invitationId === r.id).map((g): GrantView => ({ childId: g.childId, preferredName: g.preferredName, permission: g.permission })),
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      acceptedAt: r.acceptedAt ? r.acceptedAt.toISOString() : null,
      revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
    })),
  };
}

/* ---------------------------------------------------------------- owner: create */
export type CreatedInvitation = { invitation: { id: string; status: "pending"; expiresAt: string }; grants: { childId: string; permission: GrantPermission }[] };

/**
 * Creates a pending invitation for one address with exactly the proposed grants
 * (Idempotency-Key). Returns, besides the result, the plaintext token for the e-mail the
 * route sends AFTER the commit (never stored, never in the idempotency record).
 */
export async function createInvitation(
  tx: ContextTx,
  actor: Identity,
  householdId: string,
  input: CreateInvitationBody,
  idempotencyKey: string,
  requestId: string,
): Promise<{ result: ServiceResult<CreatedInvitation>; mail?: { to: string; token: string } }> {
  const o = await ownerOf(tx, actor, householdId);
  if (!o.ok) {
    if (o.refusal.code === "forbidden") {
      await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action: "invitation.created", outcome: "denied", targetType: "household", targetId: normalizeUuid(householdId), reason: "forbidden", requestId });
    }
    return { result: o.refusal };
  }
  const hid = o.hid;
  // Serialise every invitation creation of this household (same or different key, any
  // device): the retirement, the pending check and the insert below see each other.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`teka.invitations:${hid}`}, 0))`);

  const scope: Scope = { actorUserId: actor.userId, householdId: hid, operation: CREATE_INVITATION, resourceKey: "", key: idempotencyKey };
  const fp = fingerprint(CREATE_INVITATION, input);
  const existing = await findRecord(tx, scope);
  if (existing) {
    if (existing.fingerprint !== fp) return { result: { kind: "conflict", code: "idempotency_key_reused" } };
    return { result: { kind: "replayed", status: existing.response.status, body: existing.response.body } };
  }

  // Reads first (after the lock wait), then the context is confirmed on a LATER statement,
  // then every decision: a context revoked while waiting makes row-level security return
  // empty reads, which must never become a wrong answer (e.g. a 404 for a real child).
  const recent = await tx
    .select({ n: sql<number>`count(*)::int`, oldest: sql<string | null>`min(${householdInvitation.createdAt})::text`, now: sql<string>`statement_timestamp()::text` })
    .from(householdInvitation)
    .where(and(eq(householdInvitation.householdId, hid), sql`${householdInvitation.createdAt} > statement_timestamp() - interval '24 hours'`));
  const member = await tx
    .select({ id: householdMembership.id })
    .from(householdMembership)
    .innerJoin(authUser, eq(authUser.id, householdMembership.userId))
    .where(and(eq(householdMembership.householdId, hid), eq(householdMembership.status, "active"), eq(authUser.email, input.email)))
    .limit(1);
  const pending = await tx
    .select({ id: householdInvitation.id, expired: invitationCols.expired })
    .from(householdInvitation)
    .where(and(eq(householdInvitation.householdId, hid), eq(householdInvitation.invitedEmail, input.email), eq(householdInvitation.status, "pending")));
  const childIds = input.grants.map((g) => g.childId);
  const kids =
    childIds.length === 0
      ? []
      : await tx
          .select({ id: childProfile.id, archivedAt: childProfile.archivedAt })
          .from(childProfile)
          .where(and(eq(childProfile.householdId, hid), inArray(childProfile.id, childIds)));
  if (!(await contextUser(tx))) return { result: UNAUTHENTICATED };

  // Every refusal returned as a value is decided BEFORE the first write.
  if (input.email === actor.email.toLowerCase()) return { result: { kind: "invalid", code: "self_invitation", errors: [{ field: "email", code: "self_invitation" }] } };
  const r0 = recent[0];
  if (r0 && r0.n >= INVITATIONS_PER_HOUSEHOLD_PER_DAY) {
    const retry = r0.oldest ? Math.ceil((new Date(r0.oldest).getTime() + 24 * 3600 * 1000 - new Date(r0.now).getTime()) / 1000) : 3600;
    return { result: { kind: "rate_limited", retryAfterSeconds: Math.max(1, retry) } };
  }
  if (member.length > 0) return { result: { kind: "conflict", code: "already_member" } };
  if (pending.some((p) => !p.expired)) return { result: { kind: "conflict", code: "invitation_pending" } };
  // A child of another household (or unknown) is the same 404 as everywhere else.
  if (kids.length !== childIds.length) return { result: NOT_FOUND };
  if (kids.some((k) => k.archivedAt !== null)) return { result: { kind: "conflict", code: "child_archived" } };

  const diagnose = ownerDiagnosis(tx, actor, hid);
  // Retire expired pending rows of this address (status 'expired', history kept), so the
  // one-pending-per-address rule never blocks a resend.
  const expiredIds = pending.filter((p) => p.expired).map((p) => p.id);
  if (expiredIds.length > 0) {
    await writeExactly(tx, expiredIds.length, diagnose, (sp) =>
      sp
        .update(householdInvitation)
        .set({ status: "expired" })
        .where(and(eq(householdInvitation.householdId, hid), inArray(householdInvitation.id, expiredIds), eq(householdInvitation.status, "pending")))
        .returning({ id: householdInvitation.id }),
    );
  }

  const { token, hash } = newInvitationToken();
  const id = randomUUID();
  const [created] = await writeExactly(tx, 1, diagnose, (sp) =>
    sp
      .insert(householdInvitation)
      .values({ id, householdId: hid, invitedEmail: input.email, tokenHash: hash, inviterMembershipId: o.membershipId, createdByUserId: actor.userId })
      .returning({ id: householdInvitation.id, expiresAt: householdInvitation.expiresAt }),
  );
  if (input.grants.length > 0) {
    await writeExactly(tx, input.grants.length, diagnose, (sp) =>
      sp.insert(invitationChildGrant).values(input.grants.map((g) => ({ invitationId: id, householdId: hid, childId: g.childId, permission: g.permission }))),
    );
  }
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "invitation.created",
    outcome: "success",
    targetType: "invitation",
    targetId: id,
    requestId,
    // Ids and counts only: never the address, a child name or the token.
    metadata: { householdId: hid, grants: input.grants.length, retiredExpired: expiredIds.length },
  });
  const body: CreatedInvitation = { invitation: { id, status: "pending", expiresAt: created!.expiresAt.toISOString() }, grants: input.grants };
  // Last write of the request: a context revoked meanwhile refuses it (and so everything).
  await writeExactly(tx, 1, diagnose, (sp) => storeRecord(sp, scope, fp, { status: 201, body }));
  return { result: { kind: "ok", status: 201, body }, mail: { to: input.email, token } };
}

/* ---------------------------------------------------------------- owner: revoke */
export async function revokeInvitation(tx: ContextTx, actor: Identity, householdId: string, invitationId: string, requestId: string): Promise<ServiceResult<{ status: "revoked" }>> {
  const o = await ownerOf(tx, actor, householdId);
  if (!o.ok) return o.refusal;
  const iid = normalizeUuid(invitationId);
  if (!iid) return NOT_FOUND;
  const where = and(eq(householdInvitation.id, iid), eq(householdInvitation.householdId, o.hid));
  const before = await tx.select({ status: householdInvitation.status, expired: invitationCols.expired }).from(householdInvitation).where(where).limit(1);
  if (!before[0]) return (await contextUser(tx)) ? NOT_FOUND : UNAUTHENTICATED;
  if (before[0].status !== "pending" || before[0].expired) return { kind: "conflict", code: "invitation_not_pending" };
  // Row lock (the owner UPDATE policy requires status = 'pending', re-checked on the
  // latest row version after a wait: an acceptance that won the race hides the row).
  const locked = await tx.select({ status: householdInvitation.status, expired: invitationCols.expired }).from(householdInvitation).where(where).for("update");
  const diagnose: Diagnose = async () => {
    const own = await ownerDiagnosis(tx, actor, o.hid)();
    if (own) return own;
    const now = await tx.select({ status: householdInvitation.status, expired: invitationCols.expired }).from(householdInvitation).where(where).limit(1);
    if (!now[0]) return NOT_FOUND;
    return now[0].status !== "pending" || now[0].expired ? { kind: "conflict", code: "invitation_not_pending" } : null;
  };
  if (!locked[0] || locked[0].status !== "pending" || locked[0].expired) return (await diagnose()) ?? { kind: "conflict", code: "invitation_not_pending" };
  await writeExactly(tx, 1, diagnose, (sp) =>
    sp
      .update(householdInvitation)
      .set({ status: "revoked", revokedByUserId: actor.userId })
      .where(and(where, eq(householdInvitation.status, "pending")))
      .returning({ id: householdInvitation.id }),
  );
  await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action: "invitation.revoked", outcome: "success", targetType: "invitation", targetId: iid, requestId, metadata: { householdId: o.hid } });
  return { kind: "ok", status: 200, body: { status: "revoked" } };
}

/* ----------------------------------------------------- addressee: preview/accept */
type InviteeState =
  | { kind: "pending"; id: string; householdId: string; expiresAt: Date; createdByUserId: string }
  | { kind: "accepted_by_me"; membershipId: string }
  | { kind: "refused"; refusal: Refusal };

/**
 * The invitation designated by the bound token, as seen by THIS adult: unknown token ->
 * 404 invitation_invalid; another adult's invitation -> 403 invitation_wrong_account (no
 * detail); otherwise its state. Statuses are read on the database clock.
 */
async function inviteeState(tx: ContextTx, actor: Identity): Promise<InviteeState> {
  const look = await tx.execute<{ iid: string | null; mine: boolean }>(sql`select iid::text as iid, mine from public.teka_invitation_lookup()`);
  const l = look.rows[0];
  // No row is also what an invalid context gives: tell the two apart (401 keeps the cookie).
  if (!l) return { kind: "refused", refusal: (await contextUser(tx)) ? INVALID : UNAUTHENTICATED };
  if (!l.mine || !l.iid) return { kind: "refused", refusal: { kind: "denied", status: 403, code: "invitation_wrong_account" } };
  const rows = await tx
    .select({
      id: householdInvitation.id,
      householdId: householdInvitation.householdId,
      status: householdInvitation.status,
      expiresAt: householdInvitation.expiresAt,
      expired: invitationCols.expired,
      createdByUserId: householdInvitation.createdByUserId,
      acceptedByUserId: householdInvitation.acceptedByUserId,
      acceptedMembershipId: householdInvitation.acceptedMembershipId,
      acceptable: sql<boolean>`public.teka_rls_invitation_acceptable(${householdInvitation.id}, ${householdInvitation.householdId})`,
    })
    .from(householdInvitation)
    .where(eq(householdInvitation.id, l.iid))
    .limit(1);
  const r = rows[0];
  if (!r) return { kind: "refused", refusal: INVALID };
  if (r.status === "accepted") {
    if (r.acceptedByUserId === actor.userId && r.acceptedMembershipId) return { kind: "accepted_by_me", membershipId: r.acceptedMembershipId };
    return { kind: "refused", refusal: { kind: "denied", status: 410, code: "invitation_used" } };
  }
  if (r.status === "revoked") return { kind: "refused", refusal: { kind: "denied", status: 410, code: "invitation_revoked" } };
  if (r.status === "expired" || r.expired) return { kind: "refused", refusal: { kind: "denied", status: 410, code: "invitation_expired" } };
  // Pending and unexpired but not acceptable (its household is no longer active): the
  // generic invalid-link answer, nothing about the household.
  if (!r.acceptable) return { kind: "refused", refusal: INVALID };
  return { kind: "pending", id: r.id, householdId: r.householdId, expiresAt: r.expiresAt, createdByUserId: r.createdByUserId };
}

async function previewRows(tx: ContextTx): Promise<{ preferredName: string; permission: GrantPermission; archived: boolean }[]> {
  const r = await tx.execute<{ preferred_name: string; permission: GrantPermission; child_archived: boolean }>(
    sql`select preferred_name, permission, child_archived from public.teka_invitation_preview()`,
  );
  return r.rows.map((x) => ({ preferredName: x.preferred_name, permission: x.permission, archived: x.child_archived }));
}

/**
 * Minimal preview for the verified addressee: preferred names and permissions of the
 * proposed children, and the expiry. No household id or label, no child id. Read-only.
 */
export async function previewInvitation(tx: ContextTx, actor: Identity, tokenHash: string, requestId: string): Promise<{ result: ServiceResult<InvitationPreview>; expiresAt?: Date }> {
  await bindInvitationToken(tx, tokenHash);
  const s = await inviteeState(tx, actor);
  if (s.kind === "refused") {
    if (s.refusal.code === "invitation_wrong_account") await auditWrongAccount(tx, actor, requestId, "invitation.previewed");
    return { result: s.refusal };
  }
  if (s.kind === "accepted_by_me") return { result: { kind: "ok", status: 200, body: { status: "accepted" } } };
  const rows = await previewRows(tx);
  if (rows.some((r) => r.archived)) return { result: { kind: "conflict", code: "invitation_grants_stale" } };
  return {
    result: { kind: "ok", status: 200, body: { status: "pending", grants: rows.map((r) => ({ preferredName: r.preferredName, permission: r.permission })), expiresAt: s.expiresAt.toISOString() } },
    expiresAt: s.expiresAt,
  };
}

async function auditWrongAccount(tx: ContextTx, actor: Identity, requestId: string, action: string): Promise<void> {
  await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action, outcome: "denied", reason: "wrong_account", requestId });
}

/**
 * Atomic acceptance: one caregiver membership linked to the invitation, exactly the
 * proposed grants, the invitation marked accepted, audit - all or nothing. A replay by the
 * same adult returns the SAME membership id only: nothing is created, restored or
 * re-granted (even if that membership or its grants were removed since).
 */
export async function acceptInvitation(
  tx: ContextTx,
  actor: Identity,
  tokenHash: string,
  requestId: string,
): Promise<ServiceResult<InvitationAccepted | InvitationReplayed>> {
  await bindInvitationToken(tx, tokenHash);
  const replayOrRefusal = (s: Exclude<InviteeState, { kind: "pending" }>): ServiceResult<InvitationAccepted | InvitationReplayed> =>
    s.kind === "accepted_by_me" ? { kind: "replayed", status: 200, body: { membershipId: s.membershipId, replay: true } } : s.refusal;

  const first = await inviteeState(tx, actor);
  if (first.kind !== "pending") {
    if (first.kind === "refused" && first.refusal.code === "invitation_wrong_account") await auditWrongAccount(tx, actor, requestId, "invitation.accepted");
    return replayOrRefusal(first);
  }
  // Row lock. The addressee UPDATE policy requires status = 'pending' (re-checked on the
  // latest row version after a wait) and an acceptable invitation; the locked row is
  // re-checked here too. A concurrent acceptance or revocation that committed first makes
  // this read return nothing: the state is then read again (replay or 410).
  const locked = await tx
    .select({ status: householdInvitation.status, expired: invitationCols.expired, householdId: householdInvitation.householdId, createdByUserId: householdInvitation.createdByUserId })
    .from(householdInvitation)
    .where(and(eq(householdInvitation.id, first.id), eq(householdInvitation.householdId, first.householdId)))
    .for("update");
  const l = locked[0];
  if (!l || l.status !== "pending" || l.expired) {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    const again = await inviteeState(tx, actor);
    // Still "pending" but not acceptable (e.g. its household is no longer active): the
    // generic invalid-link answer, nothing about the household.
    return again.kind === "pending" ? INVALID : replayOrRefusal(again);
  }
  const hid = l.householdId;
  const mine = await tx
    .select({ id: householdMembership.id })
    .from(householdMembership)
    .where(and(eq(householdMembership.householdId, hid), eq(householdMembership.userId, actor.userId), eq(householdMembership.status, "active")))
    .limit(1);
  if (mine.length > 0) return { kind: "conflict", code: "already_member" };
  const proposals = await tx
    .select({ childId: invitationChildGrant.childId, permission: invitationChildGrant.permission })
    .from(invitationChildGrant)
    .where(and(eq(invitationChildGrant.invitationId, first.id), eq(invitationChildGrant.householdId, hid)))
    .orderBy(asc(invitationChildGrant.childId));
  if ((await previewRows(tx)).some((r) => r.archived)) return { kind: "conflict", code: "invitation_grants_stale" };

  // After the first write, any refusal is diagnosed on current facts and thrown.
  const diagnose: Diagnose = async () => {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    const s = await inviteeState(tx, actor);
    if (s.kind === "refused") return s.refusal;
    if (s.kind === "accepted_by_me") return { kind: "conflict", code: "invitation_not_pending" };
    if ((await previewRows(tx)).some((r) => r.archived)) return { kind: "conflict", code: "invitation_grants_stale" };
    return null;
  };
  const membershipId = randomUUID();
  await writeExactly(tx, 1, diagnose, (sp) =>
    sp.insert(householdMembership).values({ id: membershipId, householdId: hid, userId: actor.userId, role: "caregiver", status: "active", invitationId: first.id }),
  );
  if (proposals.length > 0) {
    await writeExactly(tx, proposals.length, diagnose, (sp) =>
      sp.insert(childGrant).values(
        proposals.map((p) => ({ householdId: hid, membershipId, membershipRole: "caregiver", childId: p.childId, permission: p.permission, grantedByUserId: l.createdByUserId })),
      ),
    );
  }
  await writeExactly(tx, 1, diagnose, (sp) =>
    sp
      .update(householdInvitation)
      .set({ status: "accepted", acceptedByUserId: actor.userId, acceptedMembershipId: membershipId })
      .where(and(eq(householdInvitation.id, first.id), eq(householdInvitation.householdId, hid), eq(householdInvitation.status, "pending")))
      .returning({ id: householdInvitation.id }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "invitation.accepted",
    outcome: "success",
    targetType: "invitation",
    targetId: first.id,
    requestId,
    metadata: { householdId: hid, membershipId, grants: proposals.length },
  });
  // Deferred constraints (owner invariant) checked inside the request transaction.
  await tx.execute(sql`set constraints all immediate`);
  return { kind: "ok", status: 201, body: { householdId: hid, membershipId, grants: proposals } };
}

/** Grants of an accepted membership still in force (for tests and the members page). */
export async function activeGrantsOf(tx: ContextTx, householdId: string, membershipId: string): Promise<{ childId: string; permission: GrantPermission }[]> {
  return tx
    .select({ childId: childGrant.childId, permission: childGrant.permission })
    .from(childGrant)
    .where(and(eq(childGrant.householdId, householdId), eq(childGrant.membershipId, membershipId), isNull(childGrant.revokedAt)));
}
