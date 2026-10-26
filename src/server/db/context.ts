/**
 * Server-derived database authorisation context (Phase 3B.1).
 *
 * Every household-zone query runs inside ONE Drizzle transaction opened here. Its first
 * statement sets three TRANSACTION-LOCAL settings (set_config(..., true), never a
 * session-level SET):
 *   teka.session_id  the session id validated by Better Auth for this request
 *   teka.user_id     that session's adult
 *   teka.ctx_xact    the current top-level transaction id
 * The values come only from the library-validated session (resolveIdentity), never from
 * a URL, a body, a header or the displayed household. PostgreSQL then re-validates the
 * context on every statement (public.teka_ctx_user(), migration 0004): live session of
 * that adult, not expired, active, verified, no staff grant, same transaction. Commit,
 * rollback and savepoint rollback discard the settings, so a pooled connection never
 * carries a previous request's context.
 *
 * Services that touch the household zone accept only a ContextTx (branded), never the
 * pool: forgetting the context is a type error, not a silent "0 rows".
 */
import { sql } from "drizzle-orm";
import type { Db, Tx } from "./client";

declare const contextBrand: unique symbol;
/** A transaction whose first statement installed a request context. */
export type ContextTx = Tx & { readonly [contextBrand]: true };

/** The only inputs of a context: ids of a session that the library has just validated. */
export type ContextIdentity = { sessionId: string; userId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContextError";
  }
}

export function assertContextIdentity(identity: ContextIdentity): void {
  if (!UUID.test(identity.sessionId) || !UUID.test(identity.userId)) throw new ContextError("context identity must be two lower-case uuids");
}

/** Installs the context as the first statement of `tx` (transaction-local only). */
async function installContext(tx: Tx, identity: ContextIdentity): Promise<void> {
  await tx.execute(sql`select
    set_config('teka.session_id', ${identity.sessionId}, true),
    set_config('teka.user_id', ${identity.userId}, true),
    set_config('teka.ctx_xact', pg_current_xact_id()::text, true)`);
}

/** Runs `fn` in one transaction carrying the request context of `identity`. */
export async function withRequestContext<T>(db: Db, identity: ContextIdentity, fn: (tx: ContextTx) => Promise<T>): Promise<T> {
  // Refused before any connection is taken from the pool.
  assertContextIdentity(identity);
  return db.transaction(async (tx) => {
    await installContext(tx, identity);
    return fn(tx as ContextTx);
  });
}

/**
 * Phase 3B.2: binds the SHA-256 of the invitation token held in the private handoff
 * cookie to THIS transaction (transaction-local settings, bound to the top-level
 * transaction id like the request context). The invitation helpers of migration 0006 use
 * it only together with a valid teka_ctx_user() context and the adult's verified address.
 * Only the hash is sent to the database; never the token.
 */
export async function bindInvitationToken(tx: ContextTx, tokenHash: string): Promise<void> {
  if (!/^[0-9a-f]{64}$/.test(tokenHash)) throw new ContextError("invitation token hash must be 64 lower-case hex characters");
  await tx.execute(sql`select
    set_config('teka.invitation_token_hash', ${tokenHash}, true),
    set_config('teka.invitation_xact', pg_current_xact_id()::text, true)`);
}

/**
 * The adult of the current context as PostgreSQL sees it now (null = no valid context:
 * missing, malformed, stale, expired or revoked session, suspended or unverified adult,
 * staff grant). Used as the first check of every request transaction.
 */
export async function contextUser(tx: ContextTx): Promise<string | null> {
  const r = await tx.execute<{ uid: string | null }>(sql`select public.teka_ctx_user()::text as uid`);
  return r.rows[0]?.uid ?? null;
}
