/**
 * One auth request = one PostgreSQL transaction (Phase 3B.3, note §5.4.2).
 *
 * runAuthTransaction opens a transaction on the runtime pool (one connection, held for
 * the whole request including the library's scrypt), builds the Better Auth instance ON
 * that transaction with a fresh request scope, and runs `fn`.
 *
 * Commit policy (R4):
 * - `fn` RETURNS for every handled outcome (2xx, 3xx, 4xx, hook refusals, library
 *   APIErrors): the transaction commits, keeping rate-limit increments, MFA failure
 *   counters, consumed proofs and created challenges. Callers only return after any
 *   partial security mutation was rolled back (library savepoint) or is an intended
 *   consumption, and they delete their own unconsumed server-only permits.
 * - `fn` THROWS for anything unexpected (a 5xx from the library, a non-API error such as a
 *   driver error or TK001 from the session trigger): the whole transaction rolls back.
 * - The Response built inside `fn` (with its Set-Cookie headers) is handed back ONLY after
 *   COMMIT succeeded; a failed COMMIT rejects, so no cookie, success or mail is emitted.
 * - After-commit effects (mail) run only after COMMIT, never awaited by the response (the
 *   answer's timing does not depend on them) and never able to change it.
 * - Phase 3D.1: the scope carries this request's notice outbox; token-free notices are staged
 *   in the transaction (a row that commits or rolls back with it) and their after-commit
 *   effect only dispatches the committed job. After every COMMIT (with or without a notice)
 *   the outbox's throttled, bounded recovery sweep is started the same way (never on rollback).
 * No code inside the transaction may use the pool (closures receive the transaction only);
 * tests run every route family with a pool of max 1 connection.
 */
import type { Db, Tx } from "../db/client";
import { createNoticeOutbox } from "../mail/outbox";
import { createAuth, type TekaAuth } from "./auth";
import type { Mailer } from "./mailer";
import { newAuthScope, type AuthScope, type AuthTestHooks } from "./scope";

export type AuthBase = { db: Db; mailer: Mailer; appOrigin: string; secret: string; secureCookies: boolean; testHooks?: AuthTestHooks };

export type AuthTx = { tx: Tx; auth: TekaAuth; scope: AuthScope };

/** Thrown inside `fn` to roll the whole request back (an unexpected outcome). */
export class UnexpectedAuthOutcome extends Error {
  constructor(readonly where: string) {
    super(`unexpected authentication outcome (${where})`);
    this.name = "UnexpectedAuthOutcome";
  }
}

/**
 * The request's work completed but COMMIT itself failed: the outcome is UNKNOWN to the
 * server (answered as 500 unknown_outcome, never as a success, no cookie, no mail).
 */
export class CommitOutcomeUnknown extends Error {
  constructor() {
    super("commit outcome unknown");
    this.name = "CommitOutcomeUnknown";
  }
}

export async function runAuthTransaction<T>(base: AuthBase, fn: (t: AuthTx) => Promise<T>): Promise<T> {
  let scope: AuthScope | null = null;
  let completed = false;
  let out: T;
  const notices = createNoticeOutbox({ db: base.db, mailer: base.mailer, secret: base.secret, appOrigin: base.appOrigin });
  try {
    out = await base.db.transaction(async (tx) => {
      scope = newAuthScope(tx, notices);
      const auth = createAuth({ db: tx, mailer: base.mailer, appOrigin: base.appOrigin, secret: base.secret, secureCookies: base.secureCookies, scope, testHooks: base.testHooks });
      const value = await fn({ tx, auth, scope });
      // Test-only: lets a real-PG test make COMMIT itself fail (a deferred constraint).
      await base.testHooks?.beforeCommit?.(tx);
      completed = true;
      return value;
    });
  } catch (e) {
    if (completed) throw new CommitOutcomeUnknown();
    throw e;
  }
  // COMMITTED.
  const jobs = (scope as AuthScope | null)?.afterCommit ?? [];
  for (const job of jobs) {
    const effect = job().catch(() => console.error("[auth] after-commit effect failed"));
    base.testHooks?.afterCommitEffect?.(effect);
  }
  // Phase 3D.1 recovery: EVERY committed auth request, with or without a notice of its own, offers
  // the outbox's bounded, throttled sweep (at most once a minute per process) a chance to recover
  // orphaned or capacity-deferred notices. Never awaited by the response, no connection held.
  const recovery = notices.sweep().then(
    () => undefined,
    () => console.error("[auth] after-commit effect failed"),
  );
  base.testHooks?.afterCommitEffect?.(recovery);
  return out;
}
