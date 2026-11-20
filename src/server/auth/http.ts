/**
 * Restricted HTTP surface of Better Auth under /api/v1/auth.
 *
 * Only these native endpoints exist for browsers (exact list for 1.7.13):
 *   POST /sign-up/email            registration (e-mail + password only)
 *   POST /sign-in/email            sign-in (Phase 3B.3: may answer with an MFA challenge)
 *   POST /sign-out                 sign-out (current session)
 *   GET  /verify-email             e-mail verification link (consumption-gated)
 *   POST /send-verification-email  resend the verification link
 *   POST /request-password-reset   request a reset link
 *   GET  /reset-password/:token    reset link landing (redirects to /reinitialisation)
 *   POST /reset-password           set a new password with a reset token
 *   POST /change-password          (Phase 3B.3) change the password of the current session
 * Everything else answers 404, whatever the library would do (every two-factor plugin
 * endpoint included).
 *
 * For each request the wrapper: checks the same-origin JSON rules (state-changing
 * requests); validates the body with a strict schema (unknown fields -> 422); applies
 * the Teka password policy; rebuilds the request with server-chosen values (constant
 * display name, fixed callback / redirect URLs); drops caller-supplied forwarding headers
 * and sets one fixed client bucket for rate limiting; and returns a minimal JSON body
 * (never a session token, user row, hash, verification token or challenge token).
 *
 * Phase 3B.3: every forwarded request runs in ONE PostgreSQL transaction with a Better
 * Auth instance built on it (src/server/auth/transaction.ts). Handled outcomes commit;
 * anything unexpected (library 5xx, driver error, TK001) rolls the whole request back and
 * answers a generic 500 with no cookie. Cookies are returned only after COMMIT.
 *
 * Rate limiting: the app is reached directly on loopback in Phase 3A, so all clients
 * share one bucket per path ("local-direct"). In production (OVH readiness) the bucket is
 * the client established by the edge contract, and an untrusted request is refused before
 * any of this runs (handleAuthRequest `ingress`). The FIRST statement of
 * every request transaction is a transaction-scoped advisory lock on that library bucket
 * family (L0, B3-RATE-LIMIT-FIRST-INSERT-RACE): same-family requests consume their bucket
 * one at a time, before any session, per-adult or proof lock. The bucket row itself is
 * written by the Teka storage (rate-storage.ts: opaque key, one atomic statement on that
 * row only), so a wrapped request never waits on a bucket row held by another one.
 */
import { sql } from "drizzle-orm";
import { CLIENT_IP_HEADER, AUTH_BASE_PATH, claimEmailVerificationToken, MFA_HOOK_CODES, SESSION_REFUSAL_CODES, type TekaAuth } from "./auth";
import { checkSameOriginJson, newRequestId, readJson, validate } from "../http/request";
import { json, problem, PRIVATE_HEADERS } from "../http/problem";
import { changePasswordBody, emailOnlyBody, emptyBody, resetPasswordBody, signInBody, signUpBody } from "@/shared/contracts/auth";
import { checkPassword, normalizePassword, type PasswordIssue } from "@/shared/password-policy";
import type { ProblemCode } from "@/shared/contracts/problem";
import type { Tx } from "../db/client";
import type { IngressDecision } from "../config/production";
import { evaluateSession } from "../actor/actor";
import { consumeStepUp } from "../account/step-up";
import { mfaCookie } from "../mfa/challenge";
import { recordAudit } from "../services/audit";
import { lockAdult, mfaRequired } from "./adult-lock";
import { stageNotice } from "./scope";
import { CommitOutcomeUnknown, runAuthTransaction, UnexpectedAuthOutcome, type AuthBase, type AuthTx } from "./transaction";

/** Fixed rate-limit bucket for the local, proxy-less deployment (must be a valid IP). */
export const LOCAL_CLIENT_BUCKET = "127.0.0.1";
/** Constant library-required display name; parents never provide a name in Phase 3A. */
export const CONSTANT_USER_NAME = "Parent";

const RESET_TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

/**
 * Library rate-limit path family of each wrapped route. Better Auth 1.7.13 keys its
 * bucket "<client ip>|<path>" (method ignored; stored only as a digest, rate-storage.ts)
 * and the wrapper always sends LOCAL_CLIENT_BUCKET, so two requests share a bucket only
 * if they share a family here. GET /reset-password/:token has one bucket per token: the
 * "/reset-password/*" family covers all of them (coarser, and it keeps the token out of
 * the lock label).
 */
export const RATE_BUCKET_FAMILY = {
  "POST /sign-up/email": "/sign-up/email",
  "POST /sign-in/email": "/sign-in/email",
  "POST /sign-out": "/sign-out",
  "GET /verify-email": "/verify-email",
  "POST /send-verification-email": "/send-verification-email",
  "POST /request-password-reset": "/request-password-reset",
  "GET /reset-password/:token": "/reset-password/*",
  "POST /reset-password": "/reset-password",
  "POST /change-password": "/change-password",
} as const;

type RouteKey = keyof typeof RATE_BUCKET_FAMILY;

/**
 * Constant advisory-lock label of a bucket (no token, e-mail or password ever enters it). Local / test / ci always use
 * LOCAL_CLIENT_BUCKET (unchanged). In production the bucket is the client bucket established by the edge contract
 * (src/server/config/production.ts productionClientBucket): a client address, an IPv6 /64, or the shared untrusted
 * sentinel. That address is used ONLY for rate limiting: sessions keep the fixed LOCAL_CLIENT_BUCKET (auth.ts).
 */
export const rateBucketLockLabel = (family: string, bucket: string = LOCAL_CLIENT_BUCKET) => `teka.auth-rate:${bucket}|${family}`;

type Ctx = { req: Request; base: AuthBase; appOrigin: string; requestId: string; rateFamily: string; clientBucket: string };

const SESSION_REFUSAL_PROBLEM: Record<string, ProblemCode> = {
  [SESSION_REFUSAL_CODES.suspended]: "account_suspended",
  [SESSION_REFUSAL_CODES.deletion_requested]: "account_deletion_requested",
  [SESSION_REFUSAL_CODES.unverified]: "email_unverified",
  [SESSION_REFUSAL_CODES.staff]: "staff_access_disabled",
};

const PASSWORD_PROBLEM: Record<PasswordIssue, ProblemCode> = {
  too_short: "password_too_short",
  too_long: "password_too_long",
  blank: "password_blank",
  blocklisted: "password_blocklisted",
};

async function forward(
  ctx: Ctx,
  auth: TekaAuth,
  sub: string,
  init: { method: "GET" | "POST"; body?: Record<string, unknown>; query?: Record<string, string>; withCookies: boolean },
): Promise<{ res: Response; code: string | null; data: Record<string, unknown> | null }> {
  const url = new URL(ctx.appOrigin + AUTH_BASE_PATH + sub);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  const headers = new Headers();
  const pass = init.withCookies ? ["cookie", "origin", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"] : ["origin", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"];
  for (const name of pass) {
    const v = ctx.req.headers.get(name);
    if (v) headers.set(name, v);
  }
  const ua = ctx.req.headers.get("user-agent");
  if (ua) headers.set("user-agent", ua.slice(0, 160));
  // Caller-supplied X-Forwarded-For / X-Real-IP / CF-Connecting-IP / x-teka-client-ip are
  // never copied: the only client address the library sees is the bucket chosen by this wrapper (the fixed local
  // bucket, or in production the edge-contract bucket).
  headers.set(CLIENT_IP_HEADER, ctx.clientBucket);
  if (init.body) headers.set("content-type", "application/json");
  const res = await auth.handler(new Request(url, { method: init.method, headers, body: init.body ? JSON.stringify(init.body) : undefined, redirect: "manual" }));
  let code: string | null = null;
  let data: Record<string, unknown> | null = null;
  if ((res.headers.get("content-type") ?? "").includes("application/json")) {
    try {
      data = (await res.clone().json()) as Record<string, unknown>;
      code = typeof data?.code === "string" ? data.code : null;
    } catch {
      data = null;
    }
  }
  // A library 5xx is never a handled outcome: roll the request transaction back.
  if (res.status >= 500) throw new UnexpectedAuthOutcome(sub);
  return { res, code, data };
}

function withCookies(response: Response, from: Response): Response {
  for (const c of from.headers.getSetCookie()) response.headers.append("Set-Cookie", c);
  return response;
}

async function rateLimited(ctx: Ctx, tx: Tx, from: Response): Promise<Response> {
  const retry = Number(from.headers.get("x-retry-after") ?? "60");
  await recordAudit(tx, {
    actorType: "system",
    action: "auth.rate_limit.triggered",
    outcome: "denied",
    requestId: ctx.requestId,
    metadata: { path: new URL(ctx.req.url).pathname.slice(AUTH_BASE_PATH.length) },
  });
  return problem(429, "rate_limited", { requestId: ctx.requestId, retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? retry : 60 });
}

/** Redirect only inside the application origin; anything else lands on a safe page. */
function safeRedirect(ctx: Ctx, from: Response, fallbackPath: string): Response {
  const loc = from.headers.get("location");
  let target = `${ctx.appOrigin}${fallbackPath}`;
  if (loc) {
    try {
      const u = new URL(loc, ctx.appOrigin);
      if (u.origin === ctx.appOrigin) target = u.toString();
    } catch {
      /* keep fallback */
    }
  }
  const headers = new Headers(PRIVATE_HEADERS);
  headers.set("Location", target);
  return withCookies(new Response(null, { status: 302, headers }), from);
}

async function jsonBody<S extends Parameters<typeof validate>[0]>(ctx: Ctx, schema: S) {
  const guard = checkSameOriginJson(ctx.req, ctx.appOrigin, ctx.requestId);
  if (guard) return { ok: false as const, response: guard };
  const raw = await readJson(ctx.req, ctx.requestId);
  if (!raw.ok) return raw;
  return validate(schema, raw.value, ctx.requestId);
}

function passwordProblem(ctx: Ctx, issues: PasswordIssue[], field: string): Response | null {
  const first = issues[0];
  if (!first) return null;
  return problem(422, PASSWORD_PROBLEM[first], { requestId: ctx.requestId, errors: issues.map((i) => ({ field, code: PASSWORD_PROBLEM[i] })) });
}

/**
 * One request transaction (handled outcomes commit; thrown errors roll back). Its first
 * statement takes the L0 bucket lock, held until COMMIT or ROLLBACK (released with the
 * transaction, never left on the pooled connection), before any session, per-adult or
 * proof lock and before the library's own rate-limit read.
 */
function inTx(ctx: Ctx, fn: (t: AuthTx) => Promise<Response>): Promise<Response> {
  return runAuthTransaction(ctx.base, async (t) => {
    await t.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${rateBucketLockLabel(ctx.rateFamily, ctx.clientBucket)}, 0))`);
    return fn(t);
  });
}

const handlers: Record<RouteKey, (ctx: Ctx, sub: string) => Promise<Response>> = {
  "POST /sign-up/email": async (ctx) => {
    const v = await jsonBody(ctx, signUpBody);
    if (!v.ok) return v.response;
    const { email, password, consent } = v.data;
    const pw = passwordProblem(ctx, checkPassword(password, { email }), "password");
    if (pw) return pw;
    return inTx(ctx, async ({ auth, tx, scope }) => {
      scope.signUpConsent = consent; // recorded with the new account, in this transaction (auth.ts user.create.after)
      const { res, code } = await forward(ctx, auth, "/sign-up/email", {
        method: "POST",
        withCookies: false,
        body: { email, password: normalizePassword(password), name: CONSTANT_USER_NAME, callbackURL: `${ctx.appOrigin}/verification?etat=confirme` },
      });
      if (res.status === 429) return rateLimited(ctx, tx, res);
      // Same answer whether or not the address already has an account (enumeration-safe).
      if (res.ok) return json(200, { status: "accepted" });
      if (code === "PASSWORD_TOO_SHORT") return problem(422, "password_too_short", { requestId: ctx.requestId });
      if (code === "PASSWORD_TOO_LONG") return problem(422, "password_too_long", { requestId: ctx.requestId });
      if (code === "INVALID_EMAIL") return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "email", code: "invalid_email" }] });
      throw new UnexpectedAuthOutcome("/sign-up/email");
    });
  },

  "POST /sign-in/email": async (ctx) => {
    const v = await jsonBody(ctx, signInBody);
    if (!v.ok) return v.response;
    return inTx(ctx, async ({ auth, tx, scope }) => {
      scope.passwordPath = "/sign-in/email";
      const { res, code, data } = await forward(ctx, auth, "/sign-in/email", {
        method: "POST",
        withCookies: true,
        body: { email: v.data.email, password: normalizePassword(v.data.password) },
      });
      scope.passwordPath = null;
      if (res.status === 429) return rateLimited(ctx, tx, res);
      if (res.ok) {
        const userId = typeof (data?.user as { id?: unknown } | undefined)?.id === "string" ? (data?.user as { id: string }).id : null;
        if (!userId) throw new UnexpectedAuthOutcome("/sign-in/email");
        await recordAudit(tx, { actorType: "adult", actorUserId: userId, action: "auth.sign_in", outcome: "success", requestId: ctx.requestId, metadata: { assurance: "password" } });
        return withCookies(json(200, { status: "signed_in" }), res);
      }
      if (code === "EMAIL_NOT_VERIFIED") return problem(403, "email_unverified", { requestId: ctx.requestId });
      // Reachable only after a correct, STILL-CURRENT password: the session hook inserted a
      // limited challenge (no session row, no session cookie). Only its cookie is set,
      // after COMMIT, on the MFA path.
      if (res.status === 403 && (code === MFA_HOOK_CODES.mfaRequired || code === MFA_HOOK_CODES.enrollmentRequired) && scope.issuedChallenge) {
        const status = code === MFA_HOOK_CODES.mfaRequired ? "mfa_required" : "mfa_enrollment_required";
        const challenge = scope.issuedChallenge;
        return json(200, { status }, { "Set-Cookie": mfaCookie(challenge.token, challenge.expiresAt, new Date(), ctx.base.secureCookies) });
      }
      // Only reachable after a correct password: the session hook refused this account
      // with an explicit Teka code. No session row and no cookie were created.
      const refusal = res.status === 403 && code ? SESSION_REFUSAL_PROBLEM[code] : undefined;
      if (refusal) return problem(403, refusal, { requestId: ctx.requestId });
      // A stale password proof (a reset or change committed since the library verified the
      // password) is the same generic answer as a wrong password.
      if (code === MFA_HOOK_CODES.credentialChanged) return problem(401, "invalid_credentials", { requestId: ctx.requestId });
      if (code === "FAILED_TO_CREATE_SESSION" || code === MFA_HOOK_CODES.noProof || code === MFA_HOOK_CODES.issueRefused) throw new UnexpectedAuthOutcome("/sign-in/email");
      if (res.status === 401 || res.status === 400) return problem(401, "invalid_credentials", { requestId: ctx.requestId });
      throw new UnexpectedAuthOutcome("/sign-in/email");
    });
  },

  "POST /sign-out": async (ctx) => {
    const v = await jsonBody(ctx, emptyBody);
    if (!v.ok) return v.response;
    // No per-adult lock: the library deletes ONE session row by its token, then (ON DELETE
    // CASCADE) that session's step-up proofs. Every proof consumer locks the session row
    // before its proofs (account/step-up.ts), so the orders agree (B3-SESSION-CASCADE-LOCK).
    return inTx(ctx, async ({ auth, tx }) => {
      const { res } = await forward(ctx, auth, "/sign-out", { method: "POST", withCookies: true, body: {} });
      if (res.status === 429) return rateLimited(ctx, tx, res);
      // Idempotent: also answers "signed_out" when there was no session; cookies are cleared.
      return withCookies(json(200, { status: "signed_out" }), res);
    });
  },

  "GET /verify-email": async (ctx) => {
    const token = new URL(ctx.req.url).searchParams.get("token") ?? "";
    const to = (state: string) => safeRedirect(ctx, new Response(null), `/verification?etat=${state}`);
    if (!/^[A-Za-z0-9._-]{16,2048}$/.test(token)) return to("invalide");
    const success = `${ctx.appOrigin}/verification?etat=confirme`;
    return inTx(ctx, async ({ auth, tx }) => {
      const { res } = await forward(ctx, auth, "/verify-email", { method: "GET", withCookies: false, query: { token, callbackURL: success } });
      if (res.status === 429) return to("trop-de-tentatives");
      // The library redirects to the exact callback only when it accepted the token (valid
      // signature, not expired): either it verified the address now, or the address was
      // already verified (its early return, which skips afterEmailVerification). Both
      // count as a successful use of this link, claimed atomically: exactly one request
      // per token reports "confirme"; later or concurrent uses report "utilise".
      // No cookie is ever forwarded from this endpoint (verification never signs in).
      if (res.status >= 300 && res.status < 400 && res.headers.get("location") === success) {
        return to((await claimEmailVerificationToken(tx, token)) ? "confirme" : "utilise");
      }
      if (res.status >= 300 && res.status < 400) {
        // Already-used (Teka before hook) or a library error (?error=TOKEN_EXPIRED...):
        // keep the same-origin location, drop any cookie.
        const location = res.headers.get("location");
        return safeRedirect(ctx, new Response(null, { headers: location ? { location } : {} }), "/verification?etat=invalide");
      }
      return to("invalide");
    });
  },

  "POST /send-verification-email": async (ctx) => {
    const v = await jsonBody(ctx, emailOnlyBody);
    if (!v.ok) return v.response;
    return inTx(ctx, async ({ auth, tx }) => {
      const { res } = await forward(ctx, auth, "/send-verification-email", {
        method: "POST",
        withCookies: false,
        body: { email: v.data.email, callbackURL: `${ctx.appOrigin}/verification?etat=confirme` },
      });
      if (res.status === 429) return rateLimited(ctx, tx, res);
      return json(200, { status: "accepted" });
    });
  },

  "POST /request-password-reset": async (ctx) => {
    const v = await jsonBody(ctx, emailOnlyBody);
    if (!v.ok) return v.response;
    return inTx(ctx, async ({ auth, tx }) => {
      const { res } = await forward(ctx, auth, "/request-password-reset", {
        method: "POST",
        withCookies: false,
        body: { email: v.data.email, redirectTo: `${ctx.appOrigin}/reinitialisation` },
      });
      if (res.status === 429) return rateLimited(ctx, tx, res);
      return json(200, { status: "accepted" });
    });
  },

  "GET /reset-password/:token": async (ctx, sub) => {
    const token = decodeURIComponent(sub.slice("/reset-password/".length));
    if (!RESET_TOKEN.test(token)) return safeRedirect(ctx, new Response(null), "/reinitialisation?error=INVALID_TOKEN");
    return inTx(ctx, async ({ auth }) => {
      const { res } = await forward(ctx, auth, `/reset-password/${token}`, {
        method: "GET",
        withCookies: false,
        query: { callbackURL: `${ctx.appOrigin}/reinitialisation` },
      });
      if (res.status === 429) return safeRedirect(ctx, new Response(null), "/reinitialisation?error=RATE_LIMITED");
      return safeRedirect(ctx, res, "/reinitialisation?error=INVALID_TOKEN");
    });
  },

  "POST /reset-password": async (ctx) => {
    const v = await jsonBody(ctx, resetPasswordBody);
    if (!v.ok) return v.response;
    const pw = passwordProblem(ctx, checkPassword(v.data.newPassword), "newPassword");
    if (pw) return pw;
    return inTx(ctx, async ({ auth, tx }) => {
      // The library's before-middleware takes the per-adult lock (token lookup) before the
      // library consumes the token, deletes every session and writes the password; the
      // security-state trigger bumps the credential version and epoch (all pending proofs
      // of the adult become permanently invalid).
      const { res, code } = await forward(ctx, auth, "/reset-password", {
        method: "POST",
        withCookies: false,
        body: { newPassword: normalizePassword(v.data.newPassword), token: v.data.token },
      });
      if (res.status === 429) return rateLimited(ctx, tx, res);
      if (res.ok) return json(200, { status: "password_reset" });
      if (code === "PASSWORD_TOO_SHORT") return problem(422, "password_too_short", { requestId: ctx.requestId });
      if (code === "PASSWORD_TOO_LONG") return problem(422, "password_too_long", { requestId: ctx.requestId });
      if (res.status === 400 || res.status === 401 || res.status === 404) return problem(400, "reset_token_invalid", { requestId: ctx.requestId });
      throw new UnexpectedAuthOutcome("/reset-password");
    });
  },

  /**
   * Phase 3B.3 password change (note §5.4.3-§5.4.4, §8.1). One request transaction:
   * session resolution -> per-adult lock -> hash read under the lock -> [MFA-required
   * adult: a valid password_totp step-up consumed and a rotation permit inserted, its id
   * kept in memory only] -> library change-password (verifies the current password
   * against that hash, then in ONE savepoint deletes EVERY session of the adult including
   * the old current one, writes the password, creates one new session through the hook)
   * -> COMMIT -> new cookie, audit, e-mail after commit.
   */
  "POST /change-password": async (ctx) => {
    const v = await jsonBody(ctx, changePasswordBody);
    if (!v.ok) return v.response;
    return inTx(ctx, async ({ auth, tx, scope }) => {
      const headers = new Headers();
      const cookie = ctx.req.headers.get("cookie");
      if (cookie) headers.set("cookie", cookie);
      let current: { id: string; userId: string } | null = null;
      try {
        const s = await auth.api.getSession({ headers, query: { disableCookieCache: true, disableRefresh: true } });
        if (s?.session) current = { id: s.session.id, userId: s.session.userId };
      } catch {
        current = null;
      }
      if (!current) return problem(401, "unauthenticated", { requestId: ctx.requestId });
      // Canonical order: the bucket lock (L0, taken by inTx) BEFORE the per-adult lock (L2),
      // itself BEFORE any session-row write (the staff idle touch of evaluateSession, L5).
      const state = await lockAdult(tx, current.userId);
      if (!state) return problem(401, "unauthenticated", { requestId: ctx.requestId });
      const evaluation = await evaluateSession(tx, current);
      if (!evaluation.ok) return problem(evaluation.code === "session_expired" || evaluation.code === "unauthenticated" ? 401 : 403, evaluation.code, { requestId: ctx.requestId });
      const identity = evaluation.identity;
      const pw = passwordProblem(ctx, checkPassword(v.data.newPassword, { email: state.email }), "newPassword");
      if (pw) return pw;
      const needsMfa = mfaRequired(state);
      scope.locked = {
        userId: state.userId,
        hashAtLock: state.passwordHash,
        credentialVersionAtLock: state.credentialVersion,
        securityEpochAtLock: state.securityEpoch,
        mfaRequired: needsMfa,
      };
      if (needsMfa) {
        const consumed = await consumeStepUp(tx, { sessionId: identity.sessionId, userId: state.userId, required: "password_totp", securityEpoch: state.securityEpoch });
        if (!consumed) return problem(403, "step_up_required", { requestId: ctx.requestId });
        await ctx.base.testHooks?.afterStepUpConsumed?.("/change-password");
        const lifetime = state.staffRoles.length > 0 ? "staff_absolute" : "parent_sliding";
        const p = await tx.execute<{ id: string }>(sql`
          insert into auth_session_permit (user_id, purpose, source_session_id, assurance, lifetime, authenticated_at, security_epoch, expires_at)
          values (${state.userId}, 'password_change_rotation', ${identity.sessionId}, 'password_totp', ${lifetime}, ${identity.authenticatedAt}, ${state.securityEpoch}, statement_timestamp() + interval '1 minute')
          returning id`);
        const permitId = p.rows[0]?.id;
        if (!permitId) throw new UnexpectedAuthOutcome("/change-password permit");
        scope.rotation = { permitId, sessionId: identity.sessionId };
      }
      scope.passwordPath = "/change-password";
      const { res, code } = await forward(ctx, auth, "/change-password", {
        method: "POST",
        withCookies: true,
        body: { currentPassword: normalizePassword(v.data.currentPassword), newPassword: normalizePassword(v.data.newPassword), revokeOtherSessions: true },
      });
      scope.passwordPath = null;
      // A refused change rolled its library savepoint back (password, sessions and the
      // permit consumption unchanged): delete this request's own unconsumed permit.
      if (!res.ok && scope.rotation) await tx.execute(sql`delete from auth_session_permit where id = ${scope.rotation.permitId}`);
      if (res.status === 429) return rateLimited(ctx, tx, res);
      if (res.ok) {
        await recordAudit(tx, { actorType: "adult", actorUserId: state.userId, action: "account.password_changed", outcome: "success", requestId: ctx.requestId, metadata: { assurance: needsMfa ? "password_totp" : "password" } });
        // Phase 3D.1: staged in this transaction, dispatched after COMMIT.
        await stageNotice(scope, { userId: state.userId, email: state.email, kind: "password_changed" });
        return withCookies(json(200, { status: "password_changed" }), res);
      }
      if (code === "INVALID_PASSWORD") return problem(422, "current_password_invalid", { requestId: ctx.requestId, errors: [{ field: "currentPassword", code: "current_password_invalid" }] });
      if (code === "PASSWORD_TOO_SHORT") return problem(422, "password_too_short", { requestId: ctx.requestId });
      if (code === "PASSWORD_TOO_LONG") return problem(422, "password_too_long", { requestId: ctx.requestId });
      if (code === "UNAUTHORIZED") return problem(401, "unauthenticated", { requestId: ctx.requestId });
      if (code === MFA_HOOK_CODES.credentialChanged || code === MFA_HOOK_CODES.issueRefused) {
        return problem(409, "password_change_conflict", { requestId: ctx.requestId });
      }
      throw new UnexpectedAuthOutcome("/change-password");
    });
  },
};

function routeKey(method: string, sub: string): RouteKey | null {
  if (method === "GET" && /^\/reset-password\/[^/]+$/.test(sub)) return "GET /reset-password/:token";
  const key = `${method} ${sub}`;
  return key in handlers ? (key as RouteKey) : null;
}

/**
 * Entry point used by src/app/api/v1/auth/[...all]/route.ts.
 *
 * `ingress` (production only, src/server/config/production.ts productionIngress): an UNTRUSTED request (missing or
 * malformed edge proof or forwarding chain) is refused with the shared fixed 403 right here, BEFORE the body is read
 * and before any transaction, bucket lock, rate-limit row, audit row, user / session write or mail. A trusted request
 * is rate-limited on its established client bucket. Without `ingress` (local / test / ci) the fixed local bucket is
 * used exactly as before.
 */
export async function handleAuthRequest(
  req: Request,
  deps: { base: AuthBase; onError?: (error: unknown) => void; ingress?: (headers: Headers) => IngressDecision },
): Promise<Response> {
  const requestId = newRequestId();
  const path = new URL(req.url).pathname;
  if (!path.startsWith(AUTH_BASE_PATH + "/")) return problem(404, "not_found", { requestId });
  const sub = path.slice(AUTH_BASE_PATH.length).replace(/\/+$/, "") || "/";
  const key = routeKey(req.method, sub);
  if (!key) return problem(404, "not_found", { requestId });
  const handler = handlers[key];
  if (!handler) return problem(404, "not_found", { requestId });
  let clientBucket = LOCAL_CLIENT_BUCKET;
  if (deps.ingress) {
    const decision = deps.ingress(req.headers);
    if (!decision.trusted) {
      console.warn(`[ingress] refused area=auth reason=${decision.reason}`);
      return problem(403, "forbidden", { requestId });
    }
    clientBucket = decision.bucket;
  }
  try {
    return await handler({ req, base: deps.base, appOrigin: deps.base.appOrigin, requestId, rateFamily: RATE_BUCKET_FAMILY[key], clientBucket }, sub);
  } catch (error) {
    // The request transaction has rolled back (or its COMMIT failed: outcome unknown): no
    // cookie, no mail, no success. Only the route and request id are logged (driver
    // errors carry parameters).
    console.error(`[auth-http] ${key} failed (${requestId})`);
    deps.onError?.(error);
    return problem(500, error instanceof CommitOutcomeUnknown ? "unknown_outcome" : "internal_error", { requestId });
  }
}

/** For tests and documentation: the exact allowlist. */
export const ALLOWED_AUTH_ROUTES = Object.keys(handlers);
