/**
 * Resolves the current adult on EVERY protected request from current database state.
 * Nothing is taken from the client (no user id, household id or role hint).
 *
 * Two steps (Phase 3B.1, row-level security):
 * 1. resolveIdentity: Better Auth validates the session cookie against the session table
 *    (cookie cache disabled); then status, e-mail verification and staff grants are
 *    re-read. Identity tables only (no RLS), so the edge proxy can use it as well.
 * 2. loadActor, INSIDE the request-context transaction (src/server/db/context.ts): the
 *    database re-validates the context (teka_ctx_user()) and the adult's active
 *    memberships are read through the household-zone policies.
 * resolveActor runs both for callers that only need the actor (e.g. /api/v1/me).
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { TekaAuth } from "../auth/auth";
import type { Db } from "../db/client";
import { contextUser, withRequestContext, type ContextTx } from "../db/context";
import { authUser, household, householdMembership, staffRoleGrant, type StaffRole } from "../db/schema";

export type Membership = { householdId: string; role: "owner" | "caregiver" };

/** A library-validated session of an active, verified adult without staff grant. */
export type Identity = {
  userId: string;
  email: string;
  sessionId: string;
  sessionExpiresAt: Date;
};

export type Actor = Identity & {
  emailVerified: true;
  status: "active";
  memberships: Membership[];
};

export type ActorDenialCode =
  | "unauthenticated"
  | "account_suspended"
  | "account_deletion_requested"
  | "email_unverified"
  | "staff_access_disabled";

export type Denied = { kind: "denied"; code: ActorDenialCode; staffRoles?: StaffRole[] };
export type IdentityResolution = { kind: "identity"; identity: Identity } | Denied;
export type ActorResolution = { kind: "actor"; actor: Actor } | Denied;

export const DENIAL_STATUS: Record<ActorDenialCode, number> = {
  unauthenticated: 401,
  account_suspended: 403,
  account_deletion_requested: 403,
  email_unverified: 403,
  staff_access_disabled: 403,
};

export type ResolveOptions = {
  /** Allow Better Auth to extend the session (only where Set-Cookie can be returned). */
  refresh: boolean;
};

export async function resolveIdentity(
  auth: TekaAuth,
  db: Db,
  headers: Headers,
  opts: ResolveOptions,
): Promise<{ resolution: IdentityResolution; setCookies: string[] }> {
  let setCookies: string[] = [];
  let session: { id: string; userId: string; expiresAt: Date } | null = null;
  try {
    const result = await auth.api.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: !opts.refresh },
      returnHeaders: true,
    });
    setCookies = result.headers.getSetCookie();
    const s = result.response?.session;
    if (s) session = { id: s.id, userId: s.userId, expiresAt: new Date(s.expiresAt) };
  } catch {
    session = null;
  }
  if (!session) return { resolution: { kind: "denied", code: "unauthenticated" }, setCookies };

  const users = await db
    .select({ id: authUser.id, email: authUser.email, emailVerified: authUser.emailVerified, status: authUser.status })
    .from(authUser)
    .where(eq(authUser.id, session.userId))
    .limit(1);
  const user = users[0];
  if (!user) return { resolution: { kind: "denied", code: "unauthenticated" }, setCookies };

  // Decision order (RBAC matrix §2): status, verification, then staff assurance.
  if (user.status === "suspended") return { resolution: { kind: "denied", code: "account_suspended" }, setCookies };
  if (user.status === "deletion_requested") return { resolution: { kind: "denied", code: "account_deletion_requested" }, setCookies };
  if (user.status !== "active") return { resolution: { kind: "denied", code: "account_suspended" }, setCookies };
  if (!user.emailVerified) return { resolution: { kind: "denied", code: "email_unverified" }, setCookies };

  const grants = await db
    .select({ role: staffRoleGrant.role })
    .from(staffRoleGrant)
    .where(and(eq(staffRoleGrant.userId, user.id), isNull(staffRoleGrant.revokedAt)));
  if (grants.length > 0) {
    // Staff MFA does not exist yet: a staff-role holder has no usable password-only
    // session on ANY route (family routes included). Never inferred from a boolean.
    return { resolution: { kind: "denied", code: "staff_access_disabled", staffRoles: grants.map((g) => g.role) }, setCookies };
  }

  return {
    resolution: { kind: "identity", identity: { userId: user.id, email: user.email, sessionId: session.id, sessionExpiresAt: session.expiresAt } },
    setCookies,
  };
}

/**
 * Completes the actor inside the request-context transaction. If PostgreSQL does not
 * accept the context (the session was revoked or expired, the adult suspended or given a
 * staff grant since step 1), the request is treated as unauthenticated: fail closed.
 */
export async function loadActor(tx: ContextTx, identity: Identity): Promise<ActorResolution> {
  const uid = await contextUser(tx);
  if (uid !== identity.userId) return { kind: "denied", code: "unauthenticated" };
  const memberships = await tx
    .select({ householdId: householdMembership.householdId, role: householdMembership.role })
    .from(householdMembership)
    .innerJoin(household, eq(household.id, householdMembership.householdId))
    .where(and(eq(householdMembership.userId, identity.userId), eq(householdMembership.status, "active"), eq(household.status, "active")))
    .orderBy(asc(household.createdAt));
  return { kind: "actor", actor: { ...identity, emailVerified: true, status: "active", memberships } };
}

/** Identity + actor in one call (its own short context transaction). */
export async function resolveActor(
  auth: TekaAuth,
  db: Db,
  headers: Headers,
  opts: ResolveOptions,
): Promise<{ resolution: ActorResolution; setCookies: string[] }> {
  const { resolution, setCookies } = await resolveIdentity(auth, db, headers, opts);
  if (resolution.kind === "denied") return { resolution, setCookies };
  const actor = await withRequestContext(db, resolution.identity, (tx) => loadActor(tx, resolution.identity));
  return { resolution: actor, setCookies };
}
