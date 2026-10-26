/**
 * Resolves the current adult on EVERY protected request from current database state.
 * The session cookie is validated by Better Auth against the session table (cookie
 * cache disabled); then status, e-mail verification, staff grants and memberships are
 * re-read. Nothing is taken from the client (no user id, household id or role hint).
 */
import { and, eq, isNull } from "drizzle-orm";
import type { TekaAuth } from "../auth/auth";
import type { Db } from "../db/client";
import { authUser, household, householdMembership, staffRoleGrant, type StaffRole } from "../db/schema";

export type Membership = { householdId: string; role: "owner" | "caregiver" };

export type Actor = {
  userId: string;
  email: string;
  emailVerified: true;
  status: "active";
  sessionId: string;
  sessionExpiresAt: Date;
  memberships: Membership[];
};

export type ActorDenialCode =
  | "unauthenticated"
  | "account_suspended"
  | "account_deletion_requested"
  | "email_unverified"
  | "staff_access_disabled";

export type ActorResolution =
  | { kind: "actor"; actor: Actor }
  | { kind: "denied"; code: ActorDenialCode; staffRoles?: StaffRole[] };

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

export async function resolveActor(
  auth: TekaAuth,
  db: Db,
  headers: Headers,
  opts: ResolveOptions,
): Promise<{ resolution: ActorResolution; setCookies: string[] }> {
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

  const memberships = await db
    .select({ householdId: householdMembership.householdId, role: householdMembership.role })
    .from(householdMembership)
    .innerJoin(household, eq(household.id, householdMembership.householdId))
    .where(and(eq(householdMembership.userId, user.id), eq(householdMembership.status, "active"), eq(household.status, "active")));

  return {
    resolution: {
      kind: "actor",
      actor: {
        userId: user.id,
        email: user.email,
        emailVerified: true,
        status: "active",
        sessionId: session.id,
        sessionExpiresAt: session.expiresAt,
        memberships,
      },
    },
    setCookies,
  };
}
