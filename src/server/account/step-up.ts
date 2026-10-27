/**
 * Recent-authentication proofs (Phase 3B.3, note §5.6). A proof belongs to ONE session,
 * records its method and the adult's security epoch, and is valid iff
 *   0 <= statement_timestamp() - verified_at <= 10 minutes   (a future proof is invalid),
 * its epoch is still the adult's current epoch, the session is alive, and its method
 * satisfies what the CURRENT actor requires (staff grant or verified factor ->
 * password_totp; never chosen by the client). Sensitive operations consume one proof
 * atomically (single winner under concurrency).
 *
 * Lock order (B3-SESSION-CASCADE-LOCK, note §5.4.5 as built): a proof row is locked only
 * AFTER the row of its session. Deleting a session (native sign-out, the library's expired
 * cleanup, the staff idle cleanup, revocations, password writes) locks the session row and
 * THEN its proofs through ON DELETE CASCADE; consuming a proof follows the same order
 * session -> proof, so the two can only queue on the session row, never form a cycle.
 *
 * Clock (R2): the locking statements carry no clock. Validity is decided by a LATER
 * statement whose statement_timestamp() is taken after every wait.
 */
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client";

export type StepUpMethod = "password" | "password_totp";

export const STEP_UP_VALIDITY_MINUTES = 10;

export async function consumeStepUp(tx: Tx, input: { sessionId: string; userId: string; required: StepUpMethod; securityEpoch: number }): Promise<boolean> {
  // 1. The session row (may wait, e.g. for a concurrent sign-out deleting it: then 0 rows).
  const s = await tx.execute(sql`select s.id from auth_session s where s.id = ${input.sessionId} and s.user_id = ${input.userId} for update of s`);
  if (s.rows.length !== 1) return false;
  // 2. Its unconsumed proofs of this epoch (only session holders lock them: no wait expected).
  await tx.execute(sql`
    select p.id from auth_step_up p
    where p.session_id = ${input.sessionId} and p.user_id = ${input.userId} and p.consumed_at is null and p.security_epoch = ${input.securityEpoch}
    for update of p`);
  // 3. Fresh statement, every lock held: validity on the post-wait clock, then consumption.
  const r = await tx.execute<{ id: string }>(sql`
    update auth_step_up set consumed_at = statement_timestamp()
    where id = (
      select p.id from auth_step_up p
      join auth_session s on s.id = p.session_id and s.user_id = p.user_id and s.expires_at > statement_timestamp()
      where p.session_id = ${input.sessionId} and p.user_id = ${input.userId} and p.consumed_at is null
        and p.security_epoch = ${input.securityEpoch}
        and (p.method = 'password_totp' or ${input.required} = 'password')
        and p.verified_at <= statement_timestamp()
        and p.verified_at >= statement_timestamp() - interval '10 minutes'
      order by p.verified_at desc
      limit 1
    ) and consumed_at is null
    returning id`);
  return r.rows.length === 1;
}

/** The latest still-valid proof of this session (for the security page), or null. */
export async function currentStepUp(tx: Tx, input: { sessionId: string; userId: string; securityEpoch: number }): Promise<{ method: StepUpMethod; validUntil: Date } | null> {
  const r = await tx.execute<{ method: StepUpMethod; valid_until: Date }>(sql`
    select p.method, p.verified_at + interval '10 minutes' as valid_until
    from auth_step_up p
    where p.session_id = ${input.sessionId} and p.user_id = ${input.userId} and p.consumed_at is null
      and p.security_epoch = ${input.securityEpoch}
      and p.verified_at <= statement_timestamp() and p.verified_at >= statement_timestamp() - interval '10 minutes'
    order by p.verified_at desc limit 1`);
  const row = r.rows[0];
  return row ? { method: row.method, validUntil: new Date(row.valid_until) } : null;
}
