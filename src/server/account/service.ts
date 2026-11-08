/**
 * Account settings services (Phase 3B.3, plan §4.1, note §5.6, §8.3-§8.4). Every write
 * runs in the account transaction of src/server/account/http.ts, AFTER the per-adult lock
 * (canonical order, note §5.4.5); every statement is scoped by the actor's own user id.
 *
 * Recent authentication: the required step-up method is inferred from the CURRENT actor
 * (staff grant or verified factor -> password_totp), never from the request. Revocations
 * and recovery-code regeneration consume one valid proof of THIS session (single winner).
 *
 * Revoke-others / revoke-all also bump the adult's security epoch, so every pending MFA
 * proof created elsewhere (challenges, permits, step-ups) becomes permanently invalid. The
 * current session of revoke-others keeps its row untouched (its original authentication
 * time and, for staff, its 8 h anchor). Notifications are sent only after COMMIT.
 */
import { verifyPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { clearedSessionCookies, type Identity } from "../actor/actor";
import { mfaRequired, type AdultState } from "../auth/adult-lock";
import { stageNotice } from "../auth/scope";
import type { AuthTx } from "../auth/transaction";
import { json, problem } from "../http/problem";
import { mfaLockedOut, recordMfaFailure, recordMfaSuccess, verifyFactorTotp } from "../mfa/service";
import { newA2Bank, remainingRecoveryCodes } from "../mfa/recovery-codes";
import { recordAudit } from "../services/audit";
import { normalizePassword } from "@/shared/password-policy";
import type {
  AccountSecurityView,
  AccountView,
  RecoveryCodesResult,
  RevokeResult,
  SessionListView,
  StepUpResult,
} from "@/shared/contracts/account";
import { deviceLabel } from "./device";
import { consumeStepUp, currentStepUp, type StepUpMethod } from "./step-up";
import type { AccountCtx } from "./http";

const DEFERRED = { emailChange: "deferred", export: "deferred", deletion: "deferred", ownershipTransfer: "deferred", parentMfa: "deferred" } as const;

function requiredMethod(state: Pick<AdultState, "staffRoles" | "hasVerifiedFactor">): StepUpMethod {
  return mfaRequired(state) ? "password_totp" : "password";
}

async function securityEpoch(t: AuthTx, userId: string): Promise<number> {
  const r = await t.tx.execute<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${userId}`);
  return Number(r.rows[0]?.e ?? 0);
}

/** GET /api/v1/account */
export async function getAccount(c: AccountCtx<undefined>): Promise<Response> {
  // Identity facts only. Household membership is household-zone data (RLS), read through
  // the actor's request context by /api/v1/me; an adult without any household is served
  // here exactly like any other.
  const r = await c.t.tx.execute<{ email: string; display_name: string | null; profile_version: number }>(sql`
    select u.email, u.display_name, u.profile_version from auth_user u where u.id = ${c.identity.userId}`);
  const row = r.rows[0];
  if (!row) return problem(401, "unauthenticated", { requestId: c.requestId });
  const body: AccountView = {
    email: row.email,
    emailVerified: true,
    displayName: row.display_name,
    profileVersion: row.profile_version,
    deferred: DEFERRED,
  };
  return json(200, body);
}

/** PATCH /api/v1/account { displayName, expectedVersion } */
export async function patchAccount(c: AccountCtx<{ displayName: string | null; expectedVersion: number }>): Promise<Response> {
  const u = await c.t.tx.execute<{ profile_version: number; display_name: string | null }>(sql`
    update auth_user set display_name = ${c.body.displayName}, profile_version = profile_version + 1
    where id = ${c.identity.userId} and profile_version = ${c.body.expectedVersion}
    returning profile_version, display_name`);
  const row = u.rows[0];
  if (!row) {
    const cur = await c.t.tx.execute<{ profile_version: number }>(sql`select profile_version from auth_user where id = ${c.identity.userId}`);
    return problem(409, "version_conflict", { requestId: c.requestId, currentVersion: cur.rows[0]?.profile_version ?? 1 });
  }
  await recordAudit(c.t.tx, { actorType: "adult", actorUserId: c.identity.userId, action: "account.profile_updated", outcome: "success", requestId: c.requestId });
  return json(200, { displayName: row.display_name, profileVersion: row.profile_version });
}

/** GET /api/v1/account/security */
export async function getAccountSecurity(c: AccountCtx<undefined>): Promise<Response> {
  const r = await c.t.tx.execute<{ backup_codes: string | null; epoch: string }>(sql`
    select (select f.backup_codes from auth_two_factor f where f.user_id = ${c.identity.userId} and f.verified) as backup_codes,
      (select st.security_epoch::text from auth_security_state st where st.user_id = ${c.identity.userId}) as epoch`);
  const row = r.rows[0];
  // A2 (hash-only) or legacy (encrypted) bank: the count only; an unreadable bank is null.
  let remaining: number | null = null;
  if (row?.backup_codes) {
    const key = (await c.t.auth.$context).secretConfig;
    remaining = await remainingRecoveryCodes(key, row.backup_codes);
  }
  const required = requiredMethod({ staffRoles: c.identity.staffRoles, hasVerifiedFactor: c.identity.mfaEnrolled });
  const stepUp = await currentStepUp(c.t.tx, { sessionId: c.identity.sessionId, userId: c.identity.userId, securityEpoch: Number(row?.epoch ?? 0) });
  const body: AccountSecurityView = {
    mfa: {
      enrolled: c.identity.mfaEnrolled,
      required: required === "password_totp",
      staffRoles: c.identity.staffRoles,
      recoveryCodesRemaining: remaining,
    },
    session: {
      assurance: c.identity.assurance,
      lifetime: c.identity.lifetime,
      expiresAt: c.identity.sessionExpiresAt.toISOString(),
      authenticatedAt: c.identity.authenticatedAt.toISOString(),
    },
    stepUp: { required, validUntil: stepUp && (stepUp.method === "password_totp" || required === "password") ? stepUp.validUntil.toISOString() : null },
    staffFunctionsAvailable: false,
  };
  return json(200, body);
}

/**
 * GET /api/v1/account/sessions: the adult's own sessions that a request would ACCEPT now
 * (B3-LIVE-SESSION-LIST), coarse labels only. Same criteria as evaluateSession: unexpired,
 * of the current credential version, password_totp when the adult needs MFA, staff_absolute
 * for a staff grant, and for staff_absolute rows the 30 min idle and 8 h absolute limits
 * (a dead row of another device stays in the table until its next request deletes it).
 */
export async function listSessions(c: AccountCtx<undefined>): Promise<Response> {
  const staff = c.identity.staffRoles.length > 0;
  const mfa = staff || c.identity.mfaEnrolled;
  const r = await c.t.tx.execute<{ id: string; user_agent: string | null; last_day: string }>(sql`
    select s.id, s.user_agent, to_char(greatest(s.updated_at, s.teka_last_activity_at, s.created_at) at time zone 'UTC', 'YYYY-MM-DD') as last_day
    from auth_session s
    join auth_security_state st on st.user_id = s.user_id
    where s.user_id = ${c.identity.userId} and s.expires_at > statement_timestamp()
      and s.teka_credential_version = st.credential_version
      and (not ${mfa} or s.teka_assurance = 'password_totp')
      and (not ${staff} or s.teka_lifetime = 'staff_absolute')
      and (s.teka_lifetime <> 'staff_absolute'
        or (s.teka_last_activity_at > statement_timestamp() - interval '30 minutes' and statement_timestamp() < s.teka_authenticated_at + interval '8 hours'))
    order by greatest(s.updated_at, s.teka_last_activity_at, s.created_at) desc, s.id`);
  const body: SessionListView = {
    sessions: r.rows.map((s) => ({ id: s.id, ...deviceLabel(s.user_agent), lastActiveDay: s.last_day, current: s.id === c.identity.sessionId })),
  };
  return json(200, body);
}

/** POST /api/v1/account/step-up { password, totpCode? } */
export async function stepUp(c: AccountCtx<{ password: string; totpCode?: string }>): Promise<Response> {
  const state = c.state!;
  const required = requiredMethod(state);
  if (required === "password" && c.body.totpCode !== undefined) {
    return problem(422, "validation_failed", { requestId: c.requestId, errors: [{ field: "totpCode", code: "not_expected" }] });
  }
  if (required === "password_totp" && c.body.totpCode === undefined) {
    return problem(422, "validation_failed", { requestId: c.requestId, errors: [{ field: "totpCode", code: "required" }] });
  }
  // The library's own primitive against the hash read under the per-adult lock.
  const passwordOk = state.passwordHash !== null && (await verifyPassword({ hash: state.passwordHash, password: normalizePassword(c.body.password) }));
  if (!passwordOk) {
    await recordAudit(c.t.tx, { actorType: "adult", actorUserId: state.userId, action: "account.step_up", outcome: "denied", requestId: c.requestId, metadata: { reason: "password" } });
    return problem(401, "step_up_failed", { requestId: c.requestId });
  }
  if (required === "password_totp") {
    if (await mfaLockedOut(c.t.tx, state.userId)) return problem(429, "mfa_locked", { requestId: c.requestId });
    const key = (await c.t.auth.$context).secretConfig;
    if (!(await verifyFactorTotp(c.t.tx, key, state.userId, c.body.totpCode ?? ""))) {
      const refused = await recordMfaFailure(c.t.tx, { req: c.req, requestId: c.requestId, secureCookies: c.base.secureCookies, mailer: c.base.mailer }, state.userId, null, "step_up");
      return refused.status === 429 ? refused : problem(401, "step_up_failed", { requestId: c.requestId });
    }
    await recordMfaSuccess(c.t.tx, state.userId);
  }
  const r = await c.t.tx.execute<{ valid_until: Date }>(sql`
    insert into auth_step_up (session_id, user_id, method, security_epoch)
    values (${c.identity.sessionId}, ${state.userId}, ${required}, ${state.securityEpoch})
    returning verified_at + interval '10 minutes' as valid_until`);
  await recordAudit(c.t.tx, { actorType: "adult", actorUserId: state.userId, action: "account.step_up", outcome: "success", requestId: c.requestId, metadata: { method: required } });
  return json(200, { status: "verified", method: required, validUntil: new Date(r.rows[0]!.valid_until).toISOString() } satisfies StepUpResult);
}

async function requireStepUp(c: AccountCtx<unknown>): Promise<Response | null> {
  const state = c.state!;
  const ok = await consumeStepUp(c.t.tx, { sessionId: c.identity.sessionId, userId: state.userId, required: requiredMethod(state), securityEpoch: state.securityEpoch });
  if (!ok) return problem(403, "step_up_required", { requestId: c.requestId });
  await c.base.testHooks?.afterStepUpConsumed?.(new URL(c.req.url).pathname);
  return null;
}

async function bumpEpoch(t: AuthTx, userId: string): Promise<void> {
  const r = await t.tx.execute(sql`update auth_security_state set security_epoch = security_epoch + 1 where user_id = ${userId} returning user_id`);
  if (r.rows.length !== 1) throw new Error("security state missing");
}

async function afterRevocation(c: AccountCtx<unknown>, action: string, revoked: number, currentRevoked: boolean): Promise<Response> {
  const state = c.state!;
  await recordAudit(c.t.tx, { actorType: "adult", actorUserId: state.userId, action, outcome: "success", requestId: c.requestId, metadata: { revoked, currentRevoked } });
  if (revoked > 0) {
    // Phase 3D.1: staged in this transaction, dispatched after COMMIT.
    await stageNotice(c.t.scope, { userId: state.userId, email: state.email, kind: "security_notice", notice: "sessions_revoked" });
  }
  const res = json(200, { status: "revoked", revoked, currentRevoked } satisfies RevokeResult);
  if (currentRevoked) for (const k of await clearedSessionCookies(c.t.auth)) res.headers.append("Set-Cookie", k);
  return res;
}

/** DELETE /api/v1/account/sessions/{id}: own ids only (others and unknown: the same 404). */
export async function revokeSession(c: AccountCtx<unknown>, sessionId: string): Promise<Response> {
  const state = c.state!;
  const own = await c.t.tx.execute(sql`select id from auth_session where id = ${sessionId} and user_id = ${state.userId} and expires_at > statement_timestamp()`);
  if (own.rows.length !== 1) return problem(404, "not_found", { requestId: c.requestId });
  const refused = await requireStepUp(c);
  if (refused) return refused;
  const d = await c.t.tx.execute(sql`delete from auth_session where id = ${sessionId} and user_id = ${state.userId} returning id`);
  return afterRevocation(c, "account.session_revoked", d.rows.length, sessionId === c.identity.sessionId);
}

/** POST /api/v1/account/sessions/revoke-others: keeps the current session row untouched. */
export async function revokeOtherSessions(c: AccountCtx<unknown>): Promise<Response> {
  const state = c.state!;
  const refused = await requireStepUp(c);
  if (refused) return refused;
  await bumpEpoch(c.t, state.userId);
  await c.t.tx.execute(sql`delete from auth_mfa_challenge where user_id = ${state.userId}`);
  await c.t.tx.execute(sql`delete from auth_session_permit where user_id = ${state.userId}`);
  const d = await c.t.tx.execute(sql`delete from auth_session where user_id = ${state.userId} and id <> ${c.identity.sessionId} returning id`);
  return afterRevocation(c, "account.sessions_revoked_others", d.rows.length, false);
}

/** POST /api/v1/account/sessions/revoke-all: every session including the current one. */
export async function revokeAllSessions(c: AccountCtx<unknown>): Promise<Response> {
  const state = c.state!;
  const refused = await requireStepUp(c);
  if (refused) return refused;
  await bumpEpoch(c.t, state.userId);
  await c.t.tx.execute(sql`delete from auth_mfa_challenge where user_id = ${state.userId}`);
  await c.t.tx.execute(sql`delete from auth_session_permit where user_id = ${state.userId}`);
  const d = await c.t.tx.execute(sql`delete from auth_session where user_id = ${state.userId} returning id`);
  return afterRevocation(c, "account.sessions_revoked_all", d.rows.length, true);
}

/**
 * POST /api/v1/account/mfa/recovery-codes { totpCode }: a password_totp SESSION, a valid
 * unconsumed password_totp step-up of it, and a FRESH TOTP (counter claim) -> a new code
 * set in one locked UPDATE (every old code invalid at once), an EXPLICIT epoch bump (other
 * pending proofs invalid; no trigger on backup_codes), shown once, audited, e-mailed.
 */
export async function regenerateRecoveryCodes(c: AccountCtx<{ totpCode: string }>, identity: Identity = c.identity): Promise<Response> {
  const state = c.state!;
  if (!state.hasVerifiedFactor) return problem(409, "mfa_not_enrolled", { requestId: c.requestId });
  if (identity.assurance !== "password_totp") return problem(403, "mfa_required", { requestId: c.requestId });
  const epoch = await securityEpoch(c.t, state.userId);
  const stepUpNow = await currentStepUp(c.t.tx, { sessionId: identity.sessionId, userId: state.userId, securityEpoch: epoch });
  if (!stepUpNow || stepUpNow.method !== "password_totp") return problem(403, "step_up_required", { requestId: c.requestId });
  if (await mfaLockedOut(c.t.tx, state.userId)) return problem(429, "mfa_locked", { requestId: c.requestId });
  const key = (await c.t.auth.$context).secretConfig;
  if (!(await verifyFactorTotp(c.t.tx, key, state.userId, c.body.totpCode))) {
    return recordMfaFailure(c.t.tx, { req: c.req, requestId: c.requestId, secureCookies: c.base.secureCookies, mailer: c.base.mailer }, state.userId, null, "regenerate");
  }
  await recordMfaSuccess(c.t.tx, state.userId);
  if (!(await consumeStepUp(c.t.tx, { sessionId: identity.sessionId, userId: state.userId, required: "password_totp", securityEpoch: epoch }))) {
    return problem(403, "step_up_required", { requestId: c.requestId });
  }
  // Phase 4 Stage 4.0: always a new A2 bank (hash-only); a legacy bank is replaced whole.
  const bank = newA2Bank(state.userId);
  const u = await c.t.tx.execute(sql`
    update auth_two_factor set backup_codes = ${bank.stored} where user_id = ${state.userId} and verified returning user_id`);
  if (u.rows.length !== 1) throw new Error("factor missing");
  await bumpEpoch(c.t, state.userId);
  await c.t.tx.execute(sql`delete from auth_mfa_challenge where user_id = ${state.userId}`);
  await c.t.tx.execute(sql`delete from auth_session_permit where user_id = ${state.userId}`);
  await recordAudit(c.t.tx, { actorType: "adult", actorUserId: state.userId, action: "auth.mfa.recovery_codes_regenerated", outcome: "success", requestId: c.requestId });
  await stageNotice(c.t.scope, { userId: state.userId, email: state.email, kind: "security_notice", notice: "recovery_codes_regenerated" });
  return json(200, { status: "regenerated", recoveryCodes: bank.codes } satisfies RecoveryCodesResult);
}
