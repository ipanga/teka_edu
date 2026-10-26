/**
 * Restricted HTTP surface of Better Auth under /api/v1/auth.
 *
 * Only these native endpoints exist for browsers (exact list for 1.7.13):
 *   POST /sign-up/email            registration (e-mail + password only)
 *   POST /sign-in/email            sign-in
 *   POST /sign-out                 sign-out (current session)
 *   GET  /verify-email             e-mail verification link (consumption-gated)
 *   POST /send-verification-email  resend the verification link
 *   POST /request-password-reset   request a reset link
 *   GET  /reset-password/:token    reset link landing (redirects to /reinitialisation)
 *   POST /reset-password           set a new password with a reset token
 * Everything else answers 404, whatever the library would do.
 *
 * For each request the wrapper: checks the same-origin JSON rules (state-changing
 * requests); validates the body with a strict schema (unknown fields -> 422);
 * applies the Teka password policy; rebuilds the request with server-chosen values
 * (constant display name, fixed callback / redirect URLs); drops caller-supplied
 * forwarding headers and sets one fixed client bucket for rate limiting; and returns a
 * minimal JSON body (never a session token, user row, hash or verification token).
 *
 * Rate limiting: the app is reached directly on loopback in Phase 3A, so all clients
 * share one bucket per path ("local-direct"). A trusted proxy configuration must
 * replace this before any deployment (docs/phase3a/SECURITY.md).
 */
import { CLIENT_IP_HEADER, AUTH_BASE_PATH, claimEmailVerificationToken, SESSION_REFUSAL_CODES, type TekaAuth } from "./auth";
import { checkSameOriginJson, newRequestId, readJson, validate } from "../http/request";
import { json, problem, PRIVATE_HEADERS } from "../http/problem";
import { emailOnlyBody, emptyBody, resetPasswordBody, signInBody, signUpBody } from "@/shared/contracts/auth";
import { checkPassword, normalizePassword, type PasswordIssue } from "@/shared/password-policy";
import type { ProblemCode } from "@/shared/contracts/problem";
import type { Db } from "../db/client";
import { recordAudit } from "../services/audit";

/** Fixed rate-limit bucket for the local, proxy-less deployment (must be a valid IP). */
export const LOCAL_CLIENT_BUCKET = "127.0.0.1";
/** Constant library-required display name; parents never provide a name in Phase 3A. */
export const CONSTANT_USER_NAME = "Parent";

const RESET_TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

type Ctx = { req: Request; auth: TekaAuth; db: Db; appOrigin: string; requestId: string };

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
  // never copied: the only client address the library sees is this fixed bucket.
  headers.set(CLIENT_IP_HEADER, LOCAL_CLIENT_BUCKET);
  if (init.body) headers.set("content-type", "application/json");
  const res = await ctx.auth.handler(
    new Request(url, { method: init.method, headers, body: init.body ? JSON.stringify(init.body) : undefined, redirect: "manual" }),
  );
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
  return { res, code, data };
}

function withCookies(response: Response, from: Response): Response {
  for (const c of from.headers.getSetCookie()) response.headers.append("Set-Cookie", c);
  return response;
}

function rateLimited(ctx: Ctx, from: Response): Response {
  const retry = Number(from.headers.get("x-retry-after") ?? "60");
  void recordAudit(ctx.db, {
    actorType: "system",
    action: "auth.rate_limit.triggered",
    outcome: "denied",
    requestId: ctx.requestId,
    metadata: { path: new URL(ctx.req.url).pathname.slice(AUTH_BASE_PATH.length) },
  }).catch(() => undefined);
  return problem(429, "rate_limited", { requestId: ctx.requestId, retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? retry : 60 });
}

function internal(ctx: Ctx): Response {
  return problem(500, "internal_error", { requestId: ctx.requestId });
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

const handlers: Record<string, (ctx: Ctx, sub: string) => Promise<Response>> = {
  "POST /sign-up/email": async (ctx) => {
    const v = await jsonBody(ctx, signUpBody);
    if (!v.ok) return v.response;
    const { email, password } = v.data;
    const pw = passwordProblem(ctx, checkPassword(password, { email }), "password");
    if (pw) return pw;
    const { res, code } = await forward(ctx, "/sign-up/email", {
      method: "POST",
      withCookies: false,
      body: { email, password: normalizePassword(password), name: CONSTANT_USER_NAME, callbackURL: `${ctx.appOrigin}/verification?etat=confirme` },
    });
    if (res.status === 429) return rateLimited(ctx, res);
    // Same answer whether or not the address already has an account (enumeration-safe).
    if (res.ok) return json(200, { status: "accepted" });
    if (code === "PASSWORD_TOO_SHORT") return problem(422, "password_too_short", { requestId: ctx.requestId });
    if (code === "PASSWORD_TOO_LONG") return problem(422, "password_too_long", { requestId: ctx.requestId });
    if (code === "INVALID_EMAIL") return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "email", code: "invalid_email" }] });
    return internal(ctx);
  },

  "POST /sign-in/email": async (ctx) => {
    const v = await jsonBody(ctx, signInBody);
    if (!v.ok) return v.response;
    const { res, code, data } = await forward(ctx, "/sign-in/email", {
      method: "POST",
      withCookies: true,
      body: { email: v.data.email, password: normalizePassword(v.data.password) },
    });
    if (res.status === 429) return rateLimited(ctx, res);
    if (res.ok) {
      const userId = typeof (data?.user as { id?: unknown } | undefined)?.id === "string" ? (data?.user as { id: string }).id : null;
      if (userId) await recordAudit(ctx.db, { actorType: "adult", actorUserId: userId, action: "auth.sign_in", outcome: "success", requestId: ctx.requestId });
      return withCookies(json(200, { status: "signed_in" }), res);
    }
    if (code === "EMAIL_NOT_VERIFIED") return problem(403, "email_unverified", { requestId: ctx.requestId });
    // Only reachable after a correct password: the session hook refused this account
    // with an explicit Teka code. No session row and no cookie were created.
    const refusal = res.status === 403 && code ? SESSION_REFUSAL_PROBLEM[code] : undefined;
    if (refusal) return problem(403, refusal, { requestId: ctx.requestId });
    // Any other failure to create a session (e.g. a database error) is an internal error,
    // never mistaken for an account-state answer.
    if (code === "FAILED_TO_CREATE_SESSION") return internal(ctx);
    if (res.status === 401 || res.status === 400) return problem(401, "invalid_credentials", { requestId: ctx.requestId });
    return internal(ctx);
  },

  "POST /sign-out": async (ctx) => {
    const v = await jsonBody(ctx, emptyBody);
    if (!v.ok) return v.response;
    const { res } = await forward(ctx, "/sign-out", { method: "POST", withCookies: true, body: {} });
    if (res.status === 429) return rateLimited(ctx, res);
    if (res.status >= 500) return internal(ctx);
    // Idempotent: also answers "signed_out" when there was no session; cookies are cleared.
    return withCookies(json(200, { status: "signed_out" }), res);
  },

  "GET /verify-email": async (ctx) => {
    const token = new URL(ctx.req.url).searchParams.get("token") ?? "";
    const to = (state: string) => safeRedirect(ctx, new Response(null), `/verification?etat=${state}`);
    if (!/^[A-Za-z0-9._-]{16,2048}$/.test(token)) return to("invalide");
    const success = `${ctx.appOrigin}/verification?etat=confirme`;
    const { res } = await forward(ctx, "/verify-email", { method: "GET", withCookies: false, query: { token, callbackURL: success } });
    if (res.status === 429) return to("trop-de-tentatives");
    // The library redirects to the exact callback only when it accepted the token (valid
    // signature, not expired): either it verified the address now, or the address was
    // already verified (its early return, which skips afterEmailVerification). Both
    // count as a successful use of this link, claimed atomically: exactly one request
    // per token reports "confirme"; later or concurrent uses report "utilise".
    // No cookie is ever forwarded from this endpoint (verification never signs in).
    if (res.status >= 300 && res.status < 400 && res.headers.get("location") === success) {
      return to((await claimEmailVerificationToken(ctx.db, token)) ? "confirme" : "utilise");
    }
    if (res.status >= 300 && res.status < 400) {
      // Already-used (Teka before hook) or a library error (?error=TOKEN_EXPIRED...):
      // keep the same-origin location, drop any cookie.
      const location = res.headers.get("location");
      return safeRedirect(ctx, new Response(null, { headers: location ? { location } : {} }), "/verification?etat=invalide");
    }
    return to("invalide");
  },

  "POST /send-verification-email": async (ctx) => {
    const v = await jsonBody(ctx, emailOnlyBody);
    if (!v.ok) return v.response;
    const { res } = await forward(ctx, "/send-verification-email", {
      method: "POST",
      withCookies: false,
      body: { email: v.data.email, callbackURL: `${ctx.appOrigin}/verification?etat=confirme` },
    });
    if (res.status === 429) return rateLimited(ctx, res);
    if (res.status >= 500) return internal(ctx);
    return json(200, { status: "accepted" });
  },

  "POST /request-password-reset": async (ctx) => {
    const v = await jsonBody(ctx, emailOnlyBody);
    if (!v.ok) return v.response;
    const { res } = await forward(ctx, "/request-password-reset", {
      method: "POST",
      withCookies: false,
      body: { email: v.data.email, redirectTo: `${ctx.appOrigin}/reinitialisation` },
    });
    if (res.status === 429) return rateLimited(ctx, res);
    if (res.status >= 500) return internal(ctx);
    return json(200, { status: "accepted" });
  },

  "GET /reset-password/:token": async (ctx, sub) => {
    const token = decodeURIComponent(sub.slice("/reset-password/".length));
    if (!RESET_TOKEN.test(token)) return safeRedirect(ctx, new Response(null), "/reinitialisation?error=INVALID_TOKEN");
    const { res } = await forward(ctx, `/reset-password/${token}`, {
      method: "GET",
      withCookies: false,
      query: { callbackURL: `${ctx.appOrigin}/reinitialisation` },
    });
    if (res.status === 429) return safeRedirect(ctx, new Response(null), "/reinitialisation?error=RATE_LIMITED");
    return safeRedirect(ctx, res, "/reinitialisation?error=INVALID_TOKEN");
  },

  "POST /reset-password": async (ctx) => {
    const v = await jsonBody(ctx, resetPasswordBody);
    if (!v.ok) return v.response;
    const pw = passwordProblem(ctx, checkPassword(v.data.newPassword), "newPassword");
    if (pw) return pw;
    const { res, code } = await forward(ctx, "/reset-password", {
      method: "POST",
      withCookies: false,
      body: { newPassword: normalizePassword(v.data.newPassword), token: v.data.token },
    });
    if (res.status === 429) return rateLimited(ctx, res);
    if (res.ok) return json(200, { status: "password_reset" });
    if (code === "PASSWORD_TOO_SHORT") return problem(422, "password_too_short", { requestId: ctx.requestId });
    if (code === "PASSWORD_TOO_LONG") return problem(422, "password_too_long", { requestId: ctx.requestId });
    if (res.status === 400 || res.status === 401 || res.status === 404) return problem(400, "reset_token_invalid", { requestId: ctx.requestId });
    return internal(ctx);
  },
};

function routeKey(method: string, sub: string): string | null {
  if (method === "GET" && /^\/reset-password\/[^/]+$/.test(sub)) return "GET /reset-password/:token";
  const key = `${method} ${sub}`;
  return key in handlers ? key : null;
}

/** Entry point used by src/app/api/v1/auth/[...all]/route.ts. */
export async function handleAuthRequest(
  req: Request,
  deps: { auth: TekaAuth; db: Db; appOrigin: string; onError?: (error: unknown) => void },
): Promise<Response> {
  const requestId = newRequestId();
  const path = new URL(req.url).pathname;
  if (!path.startsWith(AUTH_BASE_PATH + "/")) return problem(404, "not_found", { requestId });
  const sub = path.slice(AUTH_BASE_PATH.length).replace(/\/+$/, "") || "/";
  const key = routeKey(req.method, sub);
  if (!key) return problem(404, "not_found", { requestId });
  const handler = handlers[key];
  if (!handler) return problem(404, "not_found", { requestId });
  try {
    return await handler({ req, auth: deps.auth, db: deps.db, appOrigin: deps.appOrigin, requestId }, sub);
  } catch (error) {
    // Only the route and request id are logged: driver errors can carry parameters.
    console.error(`[auth-http] ${key} failed (${requestId})`);
    deps.onError?.(error);
    return problem(500, "internal_error", { requestId });
  }
}

/** For tests and documentation: the exact allowlist. */
export const ALLOWED_AUTH_ROUTES = Object.keys(handlers);
