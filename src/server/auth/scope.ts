/**
 * Per-request authentication scope (Phase 3B.3, note §5.4.2-§5.4.4).
 *
 * One auth request = one PostgreSQL transaction: the Better Auth instance of that request
 * is built ON the transaction (createAuth({ db: tx, scope })), so the library adapter, the
 * database hooks, the password-verify delegate, the before-middleware and every Teka
 * statement share the same connection; library transactions become savepoints.
 *
 * The scope is plain memory for ONE request, closed over by that instance only. It is
 * never logged, persisted or emitted. It records:
 * - which password-proof path the wrapper is forwarding (the hook refuses any other);
 * - the EXACT stored hash(es) the library's own verifier accepted (verified-hash binding);
 * - for change-password, what was read under the per-adult lock before the library ran;
 * - the server-only permit id this request created (rotation / MFA issuance): it is
 *   never taken from a body, a cookie or a header;
 * - the challenge token created by the sign-in hook (sent as a cookie after COMMIT);
 * - mail and other effects to run only AFTER a successful COMMIT;
 * - Phase 3D.1: the notice outbox of this request, so token-free security notices are STAGED
 *   in this very transaction (stageNotice) and dispatched after COMMIT.
 */
import type { Tx } from "../db/client";
import type { MfaChallengePurpose } from "../db/schema";
import type { NoticeIntent, NoticeOutbox } from "../mail/outbox";
import type { SignUpConsent } from "@/shared/contracts/auth";

export type LockedPasswordState = {
  userId: string;
  hashAtLock: string | null;
  credentialVersionAtLock: number;
  securityEpochAtLock: number;
  mfaRequired: boolean;
};

export type AuthScope = {
  tx: Tx;
  /** The native password-proof path being forwarded right now (null outside one). */
  passwordPath: "/sign-in/email" | "/change-password" | null;
  /** Exact stored hashes the library verifier accepted during this request. */
  verifiedHashes: string[];
  /** change-password: state read under the per-adult lock before the library ran. */
  locked: LockedPasswordState | null;
  /** change-password of an MFA-required adult: the rotation permit and rotated session. */
  rotation: { permitId: string; sessionId: string } | null;
  /** MFA completion: the one permit tekaIssueSession may consume in this request. */
  issuePermitId: string | null;
  /** Created by the sign-in hook for an MFA-required adult (cookie set after COMMIT). */
  issuedChallenge: { token: string; purpose: MfaChallengePurpose; expiresAt: Date } | null;
  /** Effects (mail) run only after COMMIT; never on rollback. */
  afterCommit: (() => Promise<void>)[];
  /** Phase 3D.1: where token-free notices of this request are staged (null: none possible). */
  notices: NoticeOutbox | null;
  /** Sign-up: the validated consent, recorded with the new account by the user.create.after hook (null otherwise). */
  signUpConsent: SignUpConsent | null;
};

export function newAuthScope(tx: Tx, notices: NoticeOutbox | null = null): AuthScope {
  return { tx, passwordPath: null, verifiedHashes: [], locked: null, rotation: null, issuePermitId: null, issuedChallenge: null, afterCommit: [], notices, signUpConsent: null };
}

/**
 * Phase 3D.1: stages a token-free notice IN this request transaction (a rollback leaves no job
 * and sends nothing) and dispatches it only after COMMIT. Replaces the former after-commit-only
 * `mailer.sendSecurityNotice` / `sendPasswordChanged` calls of the auth, account and MFA flows.
 */
export async function stageNotice(scope: AuthScope, intent: NoticeIntent): Promise<void> {
  const outbox = scope.notices;
  if (!outbox) throw new Error("notice outside an auth request transaction");
  const staged = await outbox.stage(scope.tx, intent);
  scope.afterCommit.push(async () => {
    await outbox.dispatch(staged);
  });
}

/**
 * Test-only synchronisation points (deterministic race tests on real PostgreSQL). Passed
 * explicitly by the integration harness; the web application never passes them.
 */
export type AuthTestHooks = {
  /** After the library's verifier ran (before the session hook takes the per-adult lock). */
  afterPasswordVerified?: (ok: boolean) => Promise<void>;
  /**
   * Inside the session hook, right after the per-adult lock was acquired (change-password:
   * inside the library savepoint, after its password write). `tx` lets a race test inject
   * a statement into THIS transaction (e.g. an extra epoch bump to force a refusal).
   */
  afterAdultLock?: (path: string, tx: Tx) => Promise<void>;
  /**
   * Right after a step-up proof was consumed (session row and proof locked), before the
   * operation's session deletions (account revocations, change-password rotation).
   */
  afterStepUpConsumed?: (where: string) => Promise<void>;
  /** At the end of the request transaction, just before COMMIT. */
  beforeCommit?: (tx: Tx) => Promise<void>;
  /**
   * Phase 3D.1: receives each after-commit effect's promise (notice dispatches and the outbox
   * recovery sweep started after every COMMIT; still never awaited by the response), so the
   * integration harness can let them settle before a test reads its recording mailer.
   */
  afterCommitEffect?: (effect: Promise<void>) => void;
};
