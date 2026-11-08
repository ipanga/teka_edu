/**
 * Teka-owned MFA flows behind /api/v1/mfa/* (Phase 3B.3, note §3, §4, §5.5, §6.1). Each
 * request is ONE transaction (src/server/auth/transaction.ts) in the canonical lock order
 * (note §5.4.5): read the challenge without a lock (learn its adult) -> the adult's MFA
 * rate-limit row (L0) -> the per-adult lock (L2) -> the challenge FOR UPDATE and the
 * account-global MFA state FOR UPDATE (L4) -> factor / pending factor -> writes.
 *
 * A challenge is valid only while: unconsumed, unexpired (statement time), bound to the
 * adult's CURRENT security epoch, the account active and verified, and its purpose still
 * matching the adult's state (enrolment: a staff grant and no verified factor; sign-in: a
 * verified factor; recovery: a verified factor and, for a grant holder, a strictly valid
 * CURRENT A2 bank; replacement: a valid operator authorisation of the same epoch on the
 * fixture-only operator path). Any mismatch consumes it: 410 mfa_challenge_invalid and the
 * cookie is cleared. A flip-back (reactivation, regrant) never revives it: the epoch only
 * grows.
 *
 * Phase 4 Stage 4.0, owner-approved A2 (2026-11-08): every new recovery bank is A2 (25
 * case-insensitive [a-z0-9], hash-only, ./recovery-codes.ts). A valid A2 code ALWAYS turns
 * the sign-in challenge into a `recovery` challenge, for staff too, whatever operator
 * authorisation exists (Root D4). A staff LEGACY (or unreadable) bank is refused BEFORE any
 * code check (409, as before), except on the fixture-only operator path
 * (./operator-path.ts: database class fictional_fixture AND a .test address). With no
 * factor and no usable code there is no recovery at all (owner all-factor-loss policy).
 * A recovery or replacement challenge is NOT a session: no route here grants one except
 * /totp, and independently authenticated sessions stay until a successful replacement
 * revokes them all (the factor trigger).
 *
 * TOTP: library hotp for slots s-1..s+1, the matched slot claimed atomically on the
 * account-global counter (enrolment: the pending row's own counter, then carried over).
 * Failures (wrong, replayed or malformed code) increment the account-global failure count
 * and the challenge's attempts IN THE COMMITTED TRANSACTION: 5 attempts burn a challenge;
 * 10 consecutive failures lock MFA for the account for 15 minutes (429 mfa_locked).
 *
 * No route here reads the session cookie, and none creates a session except /totp, which
 * issues it through the server-only tekaIssueSession with a single-use permit consumed in
 * the same transaction. Secrets, keys and codes leave the server only in the intended
 * one-time responses (enrolment start, enrolment completion), always no-store.
 */
import { sql } from "drizzle-orm";
import { CLIENT_IP_HEADER } from "../auth/auth";
import { accountUsable, lockAdult, type AdultState } from "../auth/adult-lock";
import { LOCAL_CLIENT_BUCKET } from "../auth/http";
import type { Mailer } from "../auth/mailer";
import { stageNotice } from "../auth/scope";
import { UnexpectedAuthOutcome, type AuthTx } from "../auth/transaction";
import type { Tx } from "../db/client";
import type { MfaChallengePurpose } from "../db/schema";
import { json, problem } from "../http/problem";
import { recordAudit } from "../services/audit";
import { hitRateLimit, MFA_ROUTE_LIMIT, mfaRouteKey } from "../services/rate-limit";
import type { MfaCancelled, MfaEnrolled, MfaEnrollmentStarted, MfaRecoveryAccepted, MfaReplacementReady, MfaSignedIn, MfaStateView } from "@/shared/contracts/mfa";
import { challengeTokenFromRequest, challengeTokenHash, clearedMfaCookie, createChallenge, mfaCookie } from "./challenge";
import { operatorPathOpen } from "./operator-path";
import { totpQrSvg } from "./qr";
import { bankFormat, consumeA2Code, isValidA2Bank, newA2Bank, readLegacyBank, type BankFormat } from "./recovery-codes";
import {
  consumeRecoveryCode,
  decryptSecret,
  encryptRecoveryCodes,
  encryptSecret,
  matchTotpSlot,
  newTotpSecret,
  normalizeRecoveryCode,
  normalizeTotpCode,
  provisioningUri,
  TOTP_ISSUER,
  type SecretKey,
} from "./totp";

export const CHALLENGE_MAX_ATTEMPTS = 5;
export const ACCOUNT_MAX_FAILURES = 10;
export const PENDING_MAX_STARTS = 3;

export type MfaCtx = { req: Request; requestId: string; secureCookies: boolean; mailer: Pick<Mailer, "sendSecurityNotice"> };

type ChallengeRow = {
  id: string;
  user_id: string;
  purpose: MfaChallengePurpose;
  security_epoch: string;
  operator_authorization_id: string | null;
  attempts: number;
  expires_at: Date;
  live: boolean;
};

type Opened = { state: AdultState; challenge: ChallengeRow; authorizationId: string | null; key: SecretKey };

function withClearedCookie(res: Response, c: MfaCtx): Response {
  res.headers.append("Set-Cookie", clearedMfaCookie(c.secureCookies));
  return res;
}

function invalid(c: MfaCtx): Response {
  return withClearedCookie(problem(410, "mfa_challenge_invalid", { requestId: c.requestId }), c);
}

async function secretKey(t: AuthTx): Promise<SecretKey> {
  return (await t.auth.$context).secretConfig;
}

/**
 * A valid, unconsumed operator authorisation of the adult's CURRENT epoch (locked), or
 * null. Root C1: ONLY on the fixture-only operator path (database class fictional_fixture
 * AND the locked adult's .test address, ./operator-path.ts); anywhere else null, before any
 * authorisation row is even locked. The candidates are locked first (no clock); expiry is
 * decided by a LATER statement on the post-wait clock (R2).
 */
async function validAuthorization(tx: Tx, state: AdultState, id?: string | null): Promise<string | null> {
  if (!(await operatorPathOpen(tx, state.email))) return null;
  const userId = state.userId;
  const epoch = state.securityEpoch;
  await tx.execute(sql`
    select a.id from auth_mfa_operator_authorization a
    where a.user_id = ${userId} and a.consumed_at is null and a.security_epoch = ${epoch}
      and (${id ?? null}::uuid is null or a.id = ${id ?? null}::uuid)
    for update`);
  const r = await tx.execute<{ id: string }>(sql`
    select a.id from auth_mfa_operator_authorization a
    where a.user_id = ${userId} and a.consumed_at is null and a.expires_at > statement_timestamp() and a.security_epoch = ${epoch}
      and (${id ?? null}::uuid is null or a.id = ${id ?? null}::uuid)
    order by a.created_at desc limit 1`);
  return r.rows[0]?.id ?? null;
}

/**
 * Opens the request's challenge in the canonical order and validates it against current
 * state. Invalid -> consumed + 410 + cookie cleared (a handled outcome: committed).
 */
async function openChallenge(t: AuthTx, c: MfaCtx, allowed: readonly MfaChallengePurpose[]): Promise<{ ok: true; o: Opened } | { ok: false; response: Response }> {
  const hash = challengeTokenHash(challengeTokenFromRequest(c.req));
  if (!hash) return { ok: false, response: invalid(c) };
  const pre = await t.tx.execute<{ id: string; user_id: string }>(sql`select id, user_id from auth_mfa_challenge where token_hash = ${hash}`);
  const head = pre.rows[0];
  if (!head) return { ok: false, response: invalid(c) };
  const rl = await hitRateLimit(t.tx, mfaRouteKey(head.user_id), MFA_ROUTE_LIMIT.windowSeconds, MFA_ROUTE_LIMIT.max);
  if (!rl.allowed) return { ok: false, response: problem(429, "rate_limited", { requestId: c.requestId, retryAfterSeconds: rl.retryAfterSeconds }) };
  const state = await lockAdult(t.tx, head.user_id);
  // The challenge row is locked first (no clock); its liveness is read by a LATER statement
  // on the post-wait clock (R2).
  await t.tx.execute(sql`select id from auth_mfa_challenge where id = ${head.id} for update`);
  const r = await t.tx.execute<ChallengeRow>(sql`
    select id, user_id, purpose, security_epoch::text, operator_authorization_id, attempts, expires_at,
      (consumed_at is null and expires_at > statement_timestamp()) as live
    from auth_mfa_challenge where id = ${head.id}`);
  const challenge = r.rows[0];
  if (!state || !challenge) return { ok: false, response: invalid(c) };
  const consume = async () => {
    if (challenge.live) await t.tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${challenge.id} and consumed_at is null`);
    await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.challenge_invalid", outcome: "denied", requestId: c.requestId, metadata: { purpose: challenge.purpose } });
    return { ok: false as const, response: invalid(c) };
  };
  if (!challenge.live || Number(challenge.security_epoch) !== state.securityEpoch || !allowed.includes(challenge.purpose) || !accountUsable(state)) return consume();
  const grant = state.staffRoles.length > 0;
  let authorizationId: string | null = null;
  switch (challenge.purpose) {
    case "sign_in":
      if (!state.hasVerifiedFactor) return consume();
      break;
    case "enrollment":
      if (!grant || state.hasVerifiedFactor) return consume();
      break;
    case "recovery":
      // A grant holder's recovery challenge exists only after an A2 code consumption: the
      // CURRENT bank must still be a strictly valid A2 bank (plain read under L2, no clock).
      if (!state.hasVerifiedFactor) return consume();
      if (grant && !isValidA2Bank(await storedBank(t.tx, state.userId))) return consume();
      break;
    case "replacement":
      authorizationId = await validAuthorization(t.tx, state, challenge.operator_authorization_id);
      if (!state.hasVerifiedFactor || !challenge.operator_authorization_id || !authorizationId) return consume();
      break;
  }
  return { ok: true, o: { state, challenge, authorizationId, key: await secretKey(t) } };
}

/**
 * The stored recovery bank of the adult's verified factor, read WITHOUT a lock (every runtime
 * writer of backup_codes holds the per-adult lock this transaction already holds). Never
 * returned, logged or audited.
 */
async function storedBank(tx: Tx, userId: string): Promise<string | null> {
  const r = await tx.execute<{ backup_codes: string }>(sql`select backup_codes from auth_two_factor where user_id = ${userId} and verified`);
  return r.rows[0]?.backup_codes ?? null;
}

/** Account-global lockout check (locks the MFA state row, L4). */
async function lockedOut(tx: Tx, userId: string): Promise<boolean> {
  await tx.execute(sql`insert into auth_mfa_state (user_id) values (${userId}) on conflict (user_id) do nothing`);
  await tx.execute(sql`select user_id from auth_mfa_state where user_id = ${userId} for update`);
  // A later statement: the lock-out end is compared with the post-wait clock (R2).
  const r = await tx.execute<{ locked: boolean }>(sql`
    select (locked_until is not null and locked_until > statement_timestamp()) as locked from auth_mfa_state where user_id = ${userId}`);
  return r.rows[0]?.locked === true;
}

/**
 * Records a failed code: account-global failure count (10 -> 15 min lock) and, when a
 * challenge is given, its attempts (5 -> consumed). Committed with the handled refusal.
 */
async function recordFailure(tx: Tx, c: MfaCtx, userId: string, challenge: ChallengeRow | null, where: string): Promise<Response> {
  const f = await tx.execute<{ failed_count: number }>(sql`
    update auth_mfa_state set failed_count = failed_count + 1 where user_id = ${userId} returning failed_count`);
  let locked = false;
  if ((f.rows[0]?.failed_count ?? 0) >= ACCOUNT_MAX_FAILURES) {
    await tx.execute(sql`update auth_mfa_state set failed_count = 0, locked_until = statement_timestamp() + interval '15 minutes' where user_id = ${userId}`);
    locked = true;
  }
  let burnt = false;
  if (challenge) {
    const a = await tx.execute<{ attempts: number }>(sql`update auth_mfa_challenge set attempts = attempts + 1 where id = ${challenge.id} returning attempts`);
    if ((a.rows[0]?.attempts ?? CHALLENGE_MAX_ATTEMPTS) >= CHALLENGE_MAX_ATTEMPTS) {
      await tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${challenge.id} and consumed_at is null`);
      burnt = true;
    }
  }
  await recordAudit(tx, { actorType: "adult", actorUserId: userId, action: "auth.mfa.code_failed", outcome: "denied", requestId: c.requestId, metadata: { where, locked, challengeBurnt: burnt } });
  // The account lock is the more useful answer; a burnt challenge also loses its cookie.
  if (locked) {
    const res = problem(429, "mfa_locked", { requestId: c.requestId });
    return burnt ? withClearedCookie(res, c) : res;
  }
  if (burnt) return invalid(c);
  return problem(401, "mfa_code_invalid", { requestId: c.requestId });
}

async function recordSuccess(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`update auth_mfa_state set failed_count = 0, locked_until = null where user_id = ${userId}`);
}

/** Atomic replay-protected claim of a matched slot on the account-global counter. */
async function claimSlot(tx: Tx, userId: string, slot: number): Promise<boolean> {
  const r = await tx.execute(sql`
    update auth_mfa_state set last_totp_counter = ${slot}
    where user_id = ${userId} and (last_totp_counter is null or last_totp_counter < ${slot}) returning user_id`);
  return r.rows.length === 1;
}

/** Verifies a TOTP code of the adult's VERIFIED factor and claims its slot. */
export async function verifyFactorTotp(tx: Tx, key: SecretKey, userId: string, rawCode: string): Promise<boolean> {
  const code = normalizeTotpCode(rawCode);
  if (!code) return false;
  const f = await tx.execute<{ secret: string }>(sql`select secret from auth_two_factor where user_id = ${userId} and verified`);
  const ciphertext = f.rows[0]?.secret;
  if (!ciphertext) return false;
  const slot = await matchTotpSlot(await decryptSecret(key, ciphertext), code);
  if (slot === null) return false;
  return claimSlot(tx, userId, slot);
}

export { lockedOut as mfaLockedOut, recordFailure as recordMfaFailure, recordSuccess as recordMfaSuccess };

/* ------------------------------------------------------------------------------ routes */

/**
 * POST /api/v1/mfa/state: purpose and step only (no secret). Read-only. `operatorPath` is a
 * DISPLAY fact derived by the same server predicate as the fixture-only operator path; it
 * grants nothing (every operator route re-checks it independently).
 */
export async function mfaState(t: AuthTx, c: MfaCtx): Promise<Response> {
  const hash = challengeTokenHash(challengeTokenFromRequest(c.req));
  if (!hash) return invalid(c);
  const r = await t.tx.execute<{ purpose: MfaChallengePurpose; expires_at: Date; valid: boolean; staff: boolean; pending: boolean; email: string }>(sql`
    select ch.purpose, ch.expires_at, u.email,
      (ch.consumed_at is null and ch.expires_at > statement_timestamp() and ch.security_epoch = st.security_epoch
        and u.status = 'active' and u.email_verified) as valid,
      exists (select 1 from staff_role_grant g where g.user_id = ch.user_id and g.revoked_at is null) as staff,
      exists (select 1 from auth_mfa_pending_factor p where p.challenge_id = ch.id) as pending
    from auth_mfa_challenge ch
    join auth_security_state st on st.user_id = ch.user_id
    join auth_user u on u.id = ch.user_id
    where ch.token_hash = ${hash}`);
  const row = r.rows[0];
  if (!row?.valid) return invalid(c);
  const body: MfaStateView = {
    purpose: row.purpose,
    step: row.purpose === "sign_in" ? "code" : row.pending ? "verify" : "start",
    expiresAt: new Date(row.expires_at).toISOString(),
    staff: row.staff,
    operatorPath: await operatorPathOpen(t.tx, row.email),
  };
  return json(200, body);
}

/** POST /api/v1/mfa/totp {code}: completes an MFA sign-in (the only session-issuing route). */
export async function mfaTotp(t: AuthTx, c: MfaCtx, body: { code: string }): Promise<Response> {
  const opened = await openChallenge(t, c, ["sign_in"]);
  if (!opened.ok) return opened.response;
  const { state, challenge, key } = opened.o;
  if (await lockedOut(t.tx, state.userId)) return problem(429, "mfa_locked", { requestId: c.requestId });
  if (!(await verifyFactorTotp(t.tx, key, state.userId, body.code))) return recordFailure(t.tx, c, state.userId, challenge, "sign_in");
  await recordSuccess(t.tx, state.userId);
  await t.tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${challenge.id}`);
  const lifetime = state.staffRoles.length > 0 ? "staff_absolute" : "parent_sliding";
  const p = await t.tx.execute<{ id: string }>(sql`
    insert into auth_session_permit (user_id, purpose, source_challenge_id, assurance, lifetime, authenticated_at, security_epoch, expires_at)
    values (${state.userId}, 'mfa_sign_in', ${challenge.id}, 'password_totp', ${lifetime}, statement_timestamp(), ${state.securityEpoch}, statement_timestamp() + interval '1 minute')
    returning id`);
  const permitId = p.rows[0]?.id;
  if (!permitId) throw new UnexpectedAuthOutcome("mfa permit");
  t.scope.issuePermitId = permitId;
  const headers = new Headers({ [CLIENT_IP_HEADER]: LOCAL_CLIENT_BUCKET });
  const ua = c.req.headers.get("user-agent");
  if (ua) headers.set("user-agent", ua.slice(0, 160));
  // Server-only, on THIS transaction's instance, WITHOUT the request's Cookie header. Any
  // refusal or error here is unexpected under the held lock: it propagates and rolls the
  // whole request back (challenge unconsumed, counter unclaimed, no session, no cookie).
  const issued = await t.auth.api.tekaIssueSession({ body: { permitId }, headers, returnHeaders: true });
  const cookies = issued.headers.getSetCookie();
  if (cookies.length === 0 || issued.response?.status !== "signed_in") throw new UnexpectedAuthOutcome("mfa issuance");
  await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.sign_in", outcome: "success", requestId: c.requestId, metadata: { assurance: "password_totp", lifetime } });
  const res = json(200, { status: "signed_in" } satisfies MfaSignedIn);
  for (const k of cookies) res.headers.append("Set-Cookie", k);
  return withClearedCookie(res, c);
}

/**
 * POST /api/v1/mfa/recovery {code}: a recovery code turns the sign-in challenge into a
 * `recovery` challenge (any A2 code, staff included; any legacy code of a non-staff adult)
 * or, ONLY on the fixture-only operator path with a LEGACY staff bank, a `replacement`
 * challenge bound to the operator authorisation. It never creates a session and never bumps
 * the epoch. The verifier is chosen by the STORED bank, never by the input. A staff LEGACY
 * (or unreadable) bank without the fixture operator path: 409 BEFORE the code is checked
 * (no code burnt, no attempt counted), audited, e-mailed. Every A2 attempt that fails
 * (malformed, wrong, replayed, corrupt bank) counts against the challenge and account budgets.
 */
export async function mfaRecovery(t: AuthTx, c: MfaCtx, body: { code: string }): Promise<Response> {
  const opened = await openChallenge(t, c, ["sign_in"]);
  if (!opened.ok) return opened.response;
  const { state, challenge, key } = opened.o;
  const staff = state.staffRoles.length > 0;
  let authorizationId: string | null = null;
  // Plain read under L2 (no lock, no clock): which verifier applies. An A2 bank never
  // consults an operator authorisation (Root D4).
  const announced = bankFormat(await storedBank(t.tx, state.userId));
  if (staff && announced !== "a2") {
    authorizationId = await validAuthorization(t.tx, state);
    if (!authorizationId) return replacementNeedsAuthorization(t, c, state, announced);
  }
  if (await lockedOut(t.tx, state.userId)) return problem(429, "mfa_locked", { requestId: c.requestId });
  const f = await t.tx.execute<{ backup_codes: string }>(sql`select backup_codes from auth_two_factor where user_id = ${state.userId} and verified for update`);
  const stored = f.rows[0]?.backup_codes;
  if (!stored) return recordFailure(t.tx, c, state.userId, challenge, "recovery");
  const format = bankFormat(stored);
  // Defensive re-dispatch on the locked row (every writer holds L2, so it cannot differ).
  if (staff && format !== "a2" && !authorizationId) return replacementNeedsAuthorization(t, c, state, format);
  let remainingStored: string;
  let remaining: number;
  if (format === "a2") {
    const out = consumeA2Code(stored, state.userId, body.code);
    if (out.status === "corrupt") return unreadableBank(t, c, state, challenge, format);
    if (out.status !== "matched") return recordFailure(t.tx, c, state.userId, challenge, "recovery");
    remainingStored = out.stored;
    remaining = out.remaining;
  } else if (format === "legacy") {
    const code = normalizeRecoveryCode(body.code);
    if (!code) return recordFailure(t.tx, c, state.userId, challenge, "recovery");
    const codes = await readLegacyBank(key, stored);
    if (codes === null) return unreadableBank(t, c, state, challenge, format);
    const used = consumeRecoveryCode(codes, code);
    if (!used.matched) return recordFailure(t.tx, c, state.userId, challenge, "recovery");
    // A legacy remainder stays legacy (never converted into an A2 bank).
    remainingStored = await encryptRecoveryCodes(key, used.remaining);
    remaining = used.remaining.length;
  } else {
    return unreadableBank(t, c, state, challenge, format);
  }
  // A2 always -> recovery; a legacy staff bank reaches this point only on the fixture
  // operator path (authorisation locked and valid) -> replacement.
  const next: "recovery" | "replacement" = format !== "a2" && staff ? "replacement" : "recovery";
  if (next === "replacement" && !authorizationId) throw new UnexpectedAuthOutcome("recovery path");
  // Consume exactly this code (compare-and-swap on the previous stored value). NO epoch bump:
  // the converted challenge (and, on the operator path, the authorisation) stay valid.
  const cas = await t.tx.execute(sql`
    update auth_two_factor set backup_codes = ${remainingStored}
    where user_id = ${state.userId} and backup_codes = ${stored} returning user_id`);
  if (cas.rows.length !== 1) throw new UnexpectedAuthOutcome("recovery code consumption");
  await recordSuccess(t.tx, state.userId);
  await t.tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${challenge.id}`);
  const created = await createChallenge(t.tx, { userId: state.userId, purpose: next, securityEpoch: state.securityEpoch, operatorAuthorizationId: next === "replacement" ? authorizationId : null });
  const path = next === "replacement" ? "operator" : "self";
  await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.recovery_code_used", outcome: "success", requestId: c.requestId, metadata: { remaining, staff, format, path } });
  // Phase 3D.1: token-free notices are staged in this transaction, dispatched after COMMIT.
  await stageNotice(t.scope, { userId: state.userId, email: state.email, kind: "security_notice", notice: "recovery_code_used" });
  const res = json(200, { status: "recovery_accepted", next, remainingRecoveryCodes: remaining } satisfies MfaRecoveryAccepted);
  res.headers.append("Set-Cookie", mfaCookie(created.token, created.expiresAt, created.now, c.secureCookies));
  return res;
}

/** A corrupt or unknown stored bank: fail closed, counted like a wrong code, no detail. */
async function unreadableBank(t: AuthTx, c: MfaCtx, state: AdultState, challenge: ChallengeRow, format: BankFormat): Promise<Response> {
  await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.recovery_bank_unreadable", outcome: "denied", requestId: c.requestId, metadata: { format, staff: state.staffRoles.length > 0 } });
  return recordFailure(t.tx, c, state.userId, challenge, "recovery");
}

async function replacementNeedsAuthorization(t: AuthTx, c: MfaCtx, state: AdultState, format?: BankFormat): Promise<Response> {
  const metadata: Record<string, string | boolean> = { staff: state.staffRoles.length > 0 };
  if (format) metadata.format = format;
  await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.recovery_requested", outcome: "denied", requestId: c.requestId, metadata });
  await stageNotice(t.scope, { userId: state.userId, email: state.email, kind: "security_notice", notice: "mfa_recovery_requested" });
  return problem(409, "mfa_replacement_requires_authorization", { requestId: c.requestId });
}

/**
 * POST /api/v1/mfa/replacement/start {}: lost factor, no code. ONLY on the fixture-only
 * operator path (Root C1): anywhere else there is no authorisation to find (409), so an
 * adult without any factor or usable code stays locked out (owner all-factor-loss policy).
 */
export async function mfaReplacementStart(t: AuthTx, c: MfaCtx): Promise<Response> {
  const opened = await openChallenge(t, c, ["sign_in"]);
  if (!opened.ok) return opened.response;
  const { state, challenge } = opened.o;
  const authorizationId = await validAuthorization(t.tx, state);
  if (!authorizationId) return replacementNeedsAuthorization(t, c, state);
  await t.tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${challenge.id}`);
  const next = await createChallenge(t.tx, { userId: state.userId, purpose: "replacement", securityEpoch: state.securityEpoch, operatorAuthorizationId: authorizationId });
  await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.replacement_started", outcome: "success", requestId: c.requestId });
  const res = json(200, { status: "replacement_ready" } satisfies MfaReplacementReady);
  res.headers.append("Set-Cookie", mfaCookie(next.token, next.expiresAt, next.now, c.secureCookies));
  return res;
}

/** POST /api/v1/mfa/enrollment/start {}: a new pending secret (at most 3 per challenge), shown once. */
export async function mfaEnrollmentStart(t: AuthTx, c: MfaCtx): Promise<Response> {
  const opened = await openChallenge(t, c, ["enrollment", "recovery", "replacement"]);
  if (!opened.ok) return opened.response;
  const { state, challenge, key } = opened.o;
  const pending = await t.tx.execute<{ starts: number }>(sql`select starts from auth_mfa_pending_factor where challenge_id = ${challenge.id} for update`);
  const current = pending.rows[0];
  if (current && current.starts >= PENDING_MAX_STARTS) return problem(409, "mfa_enrollment_restart_limit", { requestId: c.requestId });
  const secret = newTotpSecret();
  const ciphertext = await encryptSecret(key, secret);
  if (!current) {
    await t.tx.execute(sql`insert into auth_mfa_pending_factor (challenge_id, user_id, secret_ciphertext) values (${challenge.id}, ${state.userId}, ${ciphertext})`);
  } else {
    await t.tx.execute(sql`
      update auth_mfa_pending_factor set secret_ciphertext = ${ciphertext}, starts = starts + 1, last_totp_counter = null
      where challenge_id = ${challenge.id}`);
  }
  const { uri, manualKey } = provisioningUri(secret, state.email);
  const body: MfaEnrollmentStarted = {
    status: "enrollment_started",
    qrSvg: totpQrSvg(uri),
    manualKey,
    issuer: TOTP_ISSUER,
    digits: 6,
    period: 30,
    restartsLeft: PENDING_MAX_STARTS - (current ? current.starts + 1 : 1),
  };
  await recordAudit(t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.enrollment_started", outcome: "success", requestId: c.requestId, metadata: { purpose: challenge.purpose } });
  return json(200, body);
}

/**
 * POST /api/v1/mfa/enrollment/verify {code}: the FIRST code of the pending secret is
 * verified before activation; then, in this transaction, the own proofs are consumed
 * BEFORE the factor write (challenge, authorisation), the verified factor is inserted
 * (enrolment) or re-keyed with verified kept true (recovery/replacement: qualification
 * never drops), a new A2 recovery bank replaces the old one, the slot is carried to the
 * account-global counter, and the factor trigger bumps the epoch and deletes every
 * session. No session is created: the adult signs in again with the NEXT code.
 */
export async function mfaEnrollmentVerify(t: AuthTx, c: MfaCtx, body: { code: string }): Promise<Response> {
  const opened = await openChallenge(t, c, ["enrollment", "recovery", "replacement"]);
  if (!opened.ok) return opened.response;
  const { state, challenge, key, authorizationId } = opened.o;
  if (await lockedOut(t.tx, state.userId)) return problem(429, "mfa_locked", { requestId: c.requestId });
  const pending = await t.tx.execute<{ secret_ciphertext: string }>(sql`select secret_ciphertext from auth_mfa_pending_factor where challenge_id = ${challenge.id} for update`);
  const row = pending.rows[0];
  if (!row) return problem(409, "mfa_not_enrolled", { requestId: c.requestId });
  const code = normalizeTotpCode(body.code);
  const slot = code ? await matchTotpSlot(await decryptSecret(key, row.secret_ciphertext), code) : null;
  const claimed =
    slot !== null &&
    (
      await t.tx.execute(sql`
        update auth_mfa_pending_factor set last_totp_counter = ${slot}
        where challenge_id = ${challenge.id} and (last_totp_counter is null or last_totp_counter < ${slot}) returning challenge_id`)
    ).rows.length === 1;
  if (!claimed || slot === null) return recordFailure(t.tx, c, state.userId, challenge, challenge.purpose);
  // Own proofs consumed BEFORE the epoch-bumping factor write (B3-OWN-TRANSITION-EPOCH).
  await t.tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${challenge.id}`);
  if (challenge.purpose === "replacement") {
    const a = await t.tx.execute(sql`update auth_mfa_operator_authorization set consumed_at = statement_timestamp() where id = ${authorizationId} and consumed_at is null returning id`);
    if (a.rows.length !== 1) throw new UnexpectedAuthOutcome("authorization consumption");
  }
  // Every new bank is A2 and hash-only; the old codes, of either format, die with this write.
  const bank = newA2Bank(state.userId);
  if (challenge.purpose === "enrollment") {
    await t.tx.execute(sql`
      insert into auth_two_factor (secret, backup_codes, user_id, verified) values (${row.secret_ciphertext}, ${bank.stored}, ${state.userId}, true)`);
    await t.tx.execute(sql`update auth_user set two_factor_enabled = true where id = ${state.userId}`);
  } else {
    const u = await t.tx.execute(sql`
      update auth_two_factor set secret = ${row.secret_ciphertext}, backup_codes = ${bank.stored}, failed_verification_count = 0, locked_until = null
      where user_id = ${state.userId} and verified returning user_id`);
    if (u.rows.length !== 1) throw new UnexpectedAuthOutcome("factor replacement");
  }
  // The enrolment code's slot is used: an immediate sign-in needs the NEXT code.
  await t.tx.execute(sql`
    update auth_mfa_state set last_totp_counter = greatest(coalesce(last_totp_counter, ${slot}), ${slot}), failed_count = 0, locked_until = null
    where user_id = ${state.userId}`);
  await t.tx.execute(sql`delete from auth_mfa_pending_factor where user_id = ${state.userId}`);
  await t.tx.execute(sql`delete from auth_session_permit where user_id = ${state.userId}`);
  await t.tx.execute(sql`delete from auth_mfa_challenge where user_id = ${state.userId}`);
  const enrolled = challenge.purpose === "enrollment";
  await recordAudit(t.tx, {
    actorType: "adult",
    actorUserId: state.userId,
    action: enrolled ? "auth.mfa.enrolled" : "auth.mfa.factor_replaced",
    outcome: "success",
    requestId: c.requestId,
    metadata: { purpose: challenge.purpose, staff: state.staffRoles.length > 0, format: "a2" },
  });
  await stageNotice(t.scope, { userId: state.userId, email: state.email, kind: "security_notice", notice: enrolled ? "mfa_enrolled" : "mfa_replaced" });
  return withClearedCookie(json(200, { status: enrolled ? "enrolled" : "replaced", recoveryCodes: bank.codes } satisfies MfaEnrolled), c);
}

/** POST /api/v1/mfa/cancel {}: consumes the challenge (if any) and clears the cookie. */
export async function mfaCancel(t: AuthTx, c: MfaCtx): Promise<Response> {
  const hash = challengeTokenHash(challengeTokenFromRequest(c.req));
  if (hash) {
    const pre = await t.tx.execute<{ id: string; user_id: string }>(sql`select id, user_id from auth_mfa_challenge where token_hash = ${hash}`);
    const head = pre.rows[0];
    if (head) {
      await lockAdult(t.tx, head.user_id);
      await t.tx.execute(sql`update auth_mfa_challenge set consumed_at = statement_timestamp() where id = ${head.id} and consumed_at is null`);
      await t.tx.execute(sql`delete from auth_mfa_pending_factor where challenge_id = ${head.id}`);
    }
  }
  return withClearedCookie(json(200, { status: "cancelled" } satisfies MfaCancelled), c);
}
