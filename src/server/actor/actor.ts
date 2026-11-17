/**
 * Resolves the current adult on EVERY protected request from current database state.
 * Nothing is taken from the client (no user id, household id, role or assurance hint).
 *
 * Two steps (Phase 3B.1, row-level security):
 * 1. resolveIdentity: Better Auth validates the session cookie against the session table
 *    (cookie cache disabled, refresh disabled); then the session's assurance and the
 *    adult's status, verification, credential version, staff grants and factor are
 *    re-read (evaluateSession). Identity tables only (no RLS), so the edge proxy can use it.
 * 2. loadActor, INSIDE the request-context transaction (src/server/db/context.ts): the
 *    database re-validates the context (teka_ctx_user()) and the adult's active
 *    memberships are read through the household-zone policies.
 *
 * Phase 3B.3 (note BETTER_AUTH_2FA_REVIEW.md §5.2, §5.6):
 * - assurance is a property of the SESSION row (set atomically at issuance), never of the
 *   adult's factor presence; an adult with a staff grant or a verified factor needs a
 *   password_totp session (else 403 mfa_required);
 * - staff sessions (any unrevoked grant): staff_absolute lifetime, 8 h ABSOLUTE from the
 *   original authentication and 30 min idle, both checked BEFORE the activity touch in ONE
 *   statement taken after the session-row lock (post-wait database clock); an expired one
 *   is deleted (401 session_expired). Requests
 *   never move the 8 h anchor; the library refresh is never called for them;
 * - parents keep the 14-day sliding session: only a parent_sliding row is refreshed (a
 *   second, refreshing library call), where Set-Cookie can be returned.
 */
import { and, asc, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import type { TekaAuth } from "../auth/auth";
import type { Db, Tx } from "../db/client";
import { contextUser, withRequestContext, type ContextTx } from "../db/context";
import { household, householdMembership, type StaffRole } from "../db/schema";

export type Membership = { householdId: string; role: "owner" | "caregiver" };

export type SessionAssurance = "password" | "password_totp";
export type SessionLifetime = "parent_sliding" | "staff_absolute";

/** A library-validated session of an active, verified adult whose assurance is sufficient. */
export type Identity = {
  userId: string;
  email: string;
  sessionId: string;
  sessionExpiresAt: Date;
  assurance: SessionAssurance;
  lifetime: SessionLifetime;
  authenticatedAt: Date;
  /** Unrevoked global roles (staff functions stay unavailable in Phase 3B). */
  staffRoles: StaffRole[];
  /** The adult has a verified factor (enrolment), distinct from this session's assurance. */
  mfaEnrolled: boolean;
};

export type Actor = Identity & {
  emailVerified: true;
  status: "active";
  memberships: Membership[];
};

export type ActorDenialCode =
  | "unauthenticated"
  | "session_expired"
  | "account_suspended"
  | "account_deletion_requested"
  | "email_unverified"
  | "mfa_required"
  | "staff_access_disabled";

export type Denied = { kind: "denied"; code: ActorDenialCode; staffRoles?: StaffRole[] };
export type IdentityResolution = { kind: "identity"; identity: Identity } | Denied;
export type ActorResolution = { kind: "actor"; actor: Actor } | Denied;

export const DENIAL_STATUS: Record<ActorDenialCode, number> = {
  unauthenticated: 401,
  session_expired: 401,
  account_suspended: 403,
  account_deletion_requested: 403,
  email_unverified: 403,
  mfa_required: 403,
  staff_access_disabled: 403,
};

export type ResolveOptions = {
  /** Allow Better Auth to extend a PARENT session (only where Set-Cookie can be returned). */
  refresh: boolean;
  /**
   * Admin remediation (integration review): `"public_status"` = the signed-in STATUS of the public pages only (the
   * public shell's « Mon espace » link). Never an authorisation: every protected page, action and API keeps the
   * default `"authorize"` check-and-touch. What it does and does not write:
   * - Teka's own staff rule (30 min idle / 8 h from authentication) is evaluated by a plain SELECT: it never moves
   *   teka_last_activity_at (a public view is never staff activity) and never deletes an idle-only or 8 h-expired row;
   * - no cookie is returned (any Set-Cookie from the library is discarded) and no library refresh is requested;
   * - it still starts with the pinned library's getSession (disableRefresh), which itself deletes a session that is
   *   already past its library `expires_at` (absolute end). That established cleanup of an already-dead credential is
   *   accepted; this mode does NOT claim "no database write".
   */
  mode?: "authorize" | "public_status";
};

type SessionRow = {
  expires_at: Date;
  teka_assurance: SessionAssurance;
  teka_lifetime: SessionLifetime;
  teka_authenticated_at: Date;
  teka_credential_version: string;
  email: string;
  status: "active" | "suspended" | "deletion_requested";
  email_verified: boolean;
  credential_version: string;
  roles: StaffRole[] | null;
  factor: boolean;
};

export type SessionEvaluation = { ok: true; identity: Identity } | { ok: false; code: ActorDenialCode; staffRoles?: StaffRole[] };

/**
 * Evaluates a library-validated session against CURRENT database state. Works on the pool
 * (its own short transaction) or inside a transaction (a savepoint). For a staff session
 * it locks the session row, then performs the idle/absolute check and the activity touch
 * in ONE later statement (zero rows = expired: the session is deleted).
 */
export async function evaluateSession(db: Db | Tx, session: { id: string; userId: string }, mode: "authorize" | "public_status" = "authorize"): Promise<SessionEvaluation> {
  const r = await db.execute<SessionRow>(sql`
    select s.expires_at, s.teka_assurance, s.teka_lifetime, s.teka_authenticated_at, s.teka_credential_version::text,
      u.email, u.status, u.email_verified, st.credential_version::text,
      (select array_agg(g.role order by g.role) from staff_role_grant g where g.user_id = u.id and g.revoked_at is null) as roles,
      exists (select 1 from auth_two_factor f where f.user_id = u.id and f.verified) as factor
    from auth_session s
    join auth_user u on u.id = s.user_id
    join auth_security_state st on st.user_id = u.id
    where s.id = ${session.id} and s.user_id = ${session.userId} and s.expires_at > statement_timestamp()`);
  const row = r.rows[0];
  if (!row) return { ok: false, code: "unauthenticated" };
  // Decision order (RBAC matrix §2): status, verification, then assurance.
  if (row.status === "suspended") return { ok: false, code: "account_suspended" };
  if (row.status === "deletion_requested") return { ok: false, code: "account_deletion_requested" };
  if (row.status !== "active") return { ok: false, code: "account_suspended" };
  if (!row.email_verified) return { ok: false, code: "email_unverified" };
  // A session of an older credential version is dead even before a trigger deleted it.
  if (row.teka_credential_version !== row.credential_version) return { ok: false, code: "unauthenticated" };
  const staffRoles = row.roles ?? [];
  const mfaRequired = staffRoles.length > 0 || row.factor;
  if (mfaRequired && row.teka_assurance !== "password_totp") return { ok: false, code: "mfa_required", staffRoles };
  let expiresAt = new Date(row.expires_at);
  if (staffRoles.length > 0) {
    if (row.teka_lifetime !== "staff_absolute" || !row.factor) return { ok: false, code: "mfa_required", staffRoles };
    if (mode === "public_status") {
      // Public status: the SAME rule as the touch below, as a plain SELECT (no lock, no update, no delete here).
      const live = await db.execute<{ live: boolean }>(sql`
        select (teka_last_activity_at > statement_timestamp() - interval '30 minutes'
                and statement_timestamp() < teka_authenticated_at + interval '8 hours'
                and expires_at > statement_timestamp()) as live
        from auth_session where id = ${session.id} and user_id = ${session.userId}`);
      if (!live.rows[0]) return { ok: false, code: "unauthenticated" };
      if (!live.rows[0].live) return { ok: false, code: "session_expired" };
      return {
        ok: true,
        identity: {
          userId: session.userId,
          email: row.email,
          sessionId: session.id,
          sessionExpiresAt: expiresAt,
          assurance: row.teka_assurance,
          lifetime: row.teka_lifetime,
          authenticatedAt: new Date(row.teka_authenticated_at),
          staffRoles,
          mfaEnrolled: row.factor,
        },
      };
    }
    // Idle (30 min) and absolute (8 h) checked BEFORE the touch. The session row is locked
    // first by a statement without clock (it may wait); the check-and-touch is a LATER
    // statement, so its statement_timestamp() is post-wait (R2): a wait can never touch,
    // and so resurrect, a session that expired meanwhile. Only this session row (and, if
    // it is deleted, its proofs through the cascade) is locked: session -> proof order.
    const touched = await (db as Db).transaction(async (q): Promise<{ expires_at: Date } | "gone" | "expired"> => {
      const locked = await q.execute(sql`select id from auth_session where id = ${session.id} and user_id = ${session.userId} for no key update`);
      // Deleted meanwhile (sign-out, revocation): no session at all.
      if (locked.rows.length !== 1) return "gone";
      const u = await q.execute<{ expires_at: Date }>(sql`
        update auth_session set teka_last_activity_at = statement_timestamp()
        where id = ${session.id} and user_id = ${session.userId}
          and teka_last_activity_at > statement_timestamp() - interval '30 minutes'
          and statement_timestamp() < teka_authenticated_at + interval '8 hours'
          and expires_at > statement_timestamp()
        returning expires_at`);
      if (u.rows[0]) return u.rows[0];
      await q.execute(sql`delete from auth_session where id = ${session.id} and user_id = ${session.userId}`);
      return "expired";
    });
    if (touched === "gone") return { ok: false, code: "unauthenticated" };
    if (touched === "expired") return { ok: false, code: "session_expired" };
    expiresAt = new Date(touched.expires_at);
  }
  return {
    ok: true,
    identity: {
      userId: session.userId,
      email: row.email,
      sessionId: session.id,
      sessionExpiresAt: expiresAt,
      assurance: row.teka_assurance,
      lifetime: row.teka_lifetime,
      authenticatedAt: new Date(row.teka_authenticated_at),
      staffRoles,
      mfaEnrolled: row.factor,
    },
  };
}

/** Cookies that clear the library session cookies (names from the library context). */
export async function clearedSessionCookies(auth: TekaAuth): Promise<string[]> {
  const c = (await auth.$context).authCookies;
  return [c.sessionToken, c.sessionData, c.dontRememberToken].map((k) => {
    const a = k.attributes;
    return `${k.name}=; Path=${a.path ?? "/"}; Max-Age=0; HttpOnly; SameSite=${a.sameSite === "strict" ? "Strict" : a.sameSite === "none" ? "None" : "Lax"}${a.secure ? "; Secure" : ""}`;
  });
}

export async function resolveIdentity(
  auth: TekaAuth,
  db: Db,
  headers: Headers,
  opts: ResolveOptions,
): Promise<{ resolution: IdentityResolution; setCookies: string[] }> {
  let setCookies: string[] = [];
  let session: { id: string; userId: string } | null = null;
  try {
    // Phase 1: validate the cookie WITHOUT refreshing (a staff session must never be
    // extended by the library's sliding refresh).
    const result = await auth.api.getSession({ headers, query: { disableCookieCache: true, disableRefresh: true }, returnHeaders: true });
    setCookies = result.headers.getSetCookie();
    const s = result.response?.session;
    if (s) session = { id: s.id, userId: s.userId };
  } catch {
    session = null;
  }
  if (!session) return { resolution: { kind: "denied", code: "unauthenticated" }, setCookies };

  const publicStatus = opts.mode === "public_status";
  const evaluation = await evaluateSession(db, session, publicStatus ? "public_status" : "authorize");
  // Public status (a public RSC render): no activity touch, no idle-only deletion, no cookie, no refresh. The library
  // getSession above may already have removed an absolutely expired session (see ResolveOptions.mode).
  if (publicStatus) return { resolution: evaluation.ok ? { kind: "identity", identity: evaluation.identity } : { kind: "denied", code: evaluation.code }, setCookies: [] };
  if (!evaluation.ok) {
    if (evaluation.code === "session_expired") setCookies = [...setCookies, ...(await clearedSessionCookies(auth))];
    return { resolution: { kind: "denied", code: evaluation.code, ...(evaluation.staffRoles ? { staffRoles: evaluation.staffRoles } : {}) }, setCookies };
  }
  const identity = evaluation.identity;
  // Phase 2 (parents only): the library's own sliding refresh, where cookies can be set.
  if (opts.refresh && identity.lifetime === "parent_sliding") {
    try {
      const refreshed = await auth.api.getSession({ headers, query: { disableCookieCache: true }, returnHeaders: true });
      setCookies = refreshed.headers.getSetCookie();
      const s = refreshed.response?.session;
      if (!s || s.id !== identity.sessionId) return { resolution: { kind: "denied", code: "unauthenticated" }, setCookies };
      identity.sessionExpiresAt = new Date(s.expiresAt);
    } catch {
      return { resolution: { kind: "denied", code: "unauthenticated" }, setCookies };
    }
  }
  return { resolution: { kind: "identity", identity }, setCookies };
}

/**
 * Completes the actor inside the request-context transaction. If PostgreSQL does not
 * accept the context (the session was revoked or expired, the adult suspended, the
 * assurance insufficient since step 1), the request is treated as unauthenticated.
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
