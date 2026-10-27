/**
 * The per-adult lock (Phase 3B.3, note §5.4.5, level L2): the adult's auth_user row in
 * FOR NO KEY UPDATE mode, the ONLY way the runtime obtains it. Every transaction that
 * writes or locks an auth-zone row of an adult (credential, security state, MFA state,
 * factor, challenges, permits, step-ups, sessions) takes it first, after at most one
 * rate-limit row (L0). NO KEY UPDATE conflicts with itself and with FOR UPDATE (Phase 3A
 * provisioning, 3B.2 family writes), so such transactions are serialised per adult; it is
 * compatible with the FK KEY SHARE locks taken by inserts that reference the adult.
 *
 * The state returned is read UNDER the lock in the same transaction. Its `now` is the
 * statement_timestamp() of that LATER read, i.e. taken AFTER the lock was acquired: the
 * locking statement itself carries no clock (a statement that waited for a lock keeps its
 * pre-wait statement_timestamp(); R2).
 */
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import type { StaffRole } from "../db/schema";

export type AdultState = {
  userId: string;
  email: string;
  status: "active" | "suspended" | "deletion_requested";
  emailVerified: boolean;
  /** The current stored password hash (never logged or returned). */
  passwordHash: string | null;
  credentialVersion: number;
  securityEpoch: number;
  staffRoles: StaffRole[];
  hasVerifiedFactor: boolean;
  /** statement_timestamp() of the state read that FOLLOWS the lock acquisition (post-wait). */
  now: Date;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function lockAdult(tx: Tx, userId: string): Promise<AdultState | null> {
  if (!UUID.test(userId)) return null;
  // The lock only: no clock in this statement (it may wait).
  const u = await tx.execute<{ id: string }>(sql`select u.id from auth_user u where u.id = ${userId} for no key update of u`);
  if (!u.rows[0]) return null;
  return readAdultState(tx, userId);
}

/** Re-reads the state of an adult whose lock this transaction already holds. */
export async function rereadLockedAdult(tx: Tx, userId: string): Promise<AdultState | null> {
  return UUID.test(userId) ? readAdultState(tx, userId) : null;
}

/** One fresh statement after the lock: identity facts, credential/epoch, grants, factor, clock. */
async function readAdultState(tx: Tx, userId: string): Promise<AdultState | null> {
  const r = await tx.execute<{
    id: string;
    email: string;
    status: AdultState["status"];
    email_verified: boolean;
    password: string | null;
    credential_version: string;
    security_epoch: string;
    roles: StaffRole[] | null;
    factor: boolean;
    now: Date;
  }>(sql`
    select u.id, u.email, u.status, u.email_verified,
      (select a.password from auth_account a where a.user_id = u.id and a.provider_id = 'credential') as password,
      st.credential_version::text, st.security_epoch::text,
      (select array_agg(g.role order by g.role) from staff_role_grant g where g.user_id = u.id and g.revoked_at is null) as roles,
      exists (select 1 from auth_two_factor f where f.user_id = u.id and f.verified) as factor,
      statement_timestamp() as now
    from auth_user u join auth_security_state st on st.user_id = u.id
    where u.id = ${userId}`);
  const s = r.rows[0];
  if (!s) return null;
  return {
    userId: s.id,
    email: s.email,
    status: s.status,
    emailVerified: s.email_verified,
    passwordHash: s.password,
    credentialVersion: Number(s.credential_version),
    securityEpoch: Number(s.security_epoch),
    staffRoles: s.roles ?? [],
    hasVerifiedFactor: s.factor,
    now: new Date(s.now),
  };
}

/** Staff grant or verified factor: every session and proof needs the second factor. */
export function mfaRequired(s: Pick<AdultState, "staffRoles" | "hasVerifiedFactor">): boolean {
  return s.staffRoles.length > 0 || s.hasVerifiedFactor;
}

export function accountUsable(s: Pick<AdultState, "status" | "emailVerified">): boolean {
  return s.status === "active" && s.emailVerified;
}
