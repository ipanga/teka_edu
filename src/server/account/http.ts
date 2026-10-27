/**
 * Route plumbing of /api/v1/account/* (Phase 3B.3, note §8.3-§8.4).
 *
 * Identity first (resolveIdentity: library-validated session, current assurance, staff
 * 8 h / 30 min checked before the touch), then ONE plain transaction scoped by the actor's
 * user id. Identity tables have no row-level security, and the request context of
 * withRequestContext is deliberately NOT used: deleting the current session inside it
 * would make its later checks fail and roll the revocation itself back.
 *
 * Mutating routes: same-origin JSON guard, strict body, then inside the transaction, in
 * the canonical order: the adult's Teka rate-limit row (L0) -> the per-adult lock (L2) ->
 * the session re-evaluated under the lock (it may have been revoked meanwhile) -> the
 * route. Handled outcomes commit; unexpected errors roll back (500); a failed COMMIT is
 * 500 unknown_outcome. Accounts without any household use these routes like any other.
 */
import type { z } from "zod";
import { evaluateSession, resolveIdentity, type Identity } from "../actor/actor";
import { lockAdult, type AdultState } from "../auth/adult-lock";
import type { TekaAuth } from "../auth/auth";
import { getAuth, getAuthBase } from "../auth/instance";
import { CommitOutcomeUnknown, runAuthTransaction, type AuthBase, type AuthTx } from "../auth/transaction";
import { problem } from "../http/problem";
import { checkSameOriginJson, newRequestId, readJson, validate } from "../http/request";
import { hitRateLimit } from "../services/rate-limit";
import { DENIAL_STATUS } from "../actor/actor";

export type AccountCtx<B> = { t: AuthTx; identity: Identity; state: AdultState | null; body: B; requestId: string; req: Request; base: AuthBase };

type Options<S extends z.ZodType | undefined> = {
  mutating?: boolean;
  body?: S;
  limit?: { key: (userId: string) => string; windowSeconds: number; max: number };
};

function appendCookies(res: Response, cookies: string[]): Response {
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

/** The web application's dependencies (tests pass their own, on a disposable database). */
export type AccountDeps = { base: AuthBase; auth: TekaAuth };

export async function withAccount<S extends z.ZodType | undefined = undefined>(
  req: Request,
  fn: (ctx: AccountCtx<S extends z.ZodType ? z.output<S> : undefined>) => Promise<Response>,
  opts: Options<S> = {},
  injected?: AccountDeps,
): Promise<Response> {
  const deps = injected ?? { base: getAuthBase(), auth: getAuth() };
  const { base } = deps;
  const requestId = newRequestId();
  try {
    const resolved = await resolveIdentity(deps.auth, base.db, req.headers, { refresh: !opts.mutating });
    const setCookies = resolved.setCookies;
    if (opts.mutating) {
      const guard = checkSameOriginJson(req, base.appOrigin, requestId);
      if (guard) return appendCookies(guard, setCookies);
    }
    if (resolved.resolution.kind === "denied") {
      return appendCookies(problem(DENIAL_STATUS[resolved.resolution.code], resolved.resolution.code, { requestId }), setCookies);
    }
    const identity = resolved.resolution.identity;
    let body: unknown = undefined;
    if (opts.body) {
      const raw = await readJson(req, requestId);
      if (!raw.ok) return appendCookies(raw.response, setCookies);
      const v = validate(opts.body, raw.value, requestId);
      if (!v.ok) return appendCookies(v.response, setCookies);
      body = v.data;
    }
    const res = await runAuthTransaction(base, async (t) => {
      if (opts.limit) {
        const d = await hitRateLimit(t.tx, opts.limit.key(identity.userId), opts.limit.windowSeconds, opts.limit.max);
        if (!d.allowed) return problem(429, "rate_limited", { requestId, retryAfterSeconds: d.retryAfterSeconds });
      }
      let state: AdultState | null = null;
      if (opts.mutating) {
        state = await lockAdult(t.tx, identity.userId);
        if (!state) return problem(401, "unauthenticated", { requestId });
        // The session may have been revoked (or the adult changed) since step 1.
        const again = await evaluateSession(t.tx, { id: identity.sessionId, userId: identity.userId });
        if (!again.ok) return problem(DENIAL_STATUS[again.code], again.code, { requestId });
      }
      return fn({ t, identity, state, body: body as S extends z.ZodType ? z.output<S> : undefined, requestId, req, base });
    });
    return appendCookies(res, setCookies);
  } catch (e) {
    console.error(`[account] ${new URL(req.url).pathname} failed (${requestId})`);
    return problem(500, e instanceof CommitOutcomeUnknown ? "unknown_outcome" : "internal_error", { requestId });
  }
}
