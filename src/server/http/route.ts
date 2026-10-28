/**
 * Shared plumbing for /api/v1 domain route handlers: per-request identity and actor
 * resolution, Set-Cookie forwarding for sliding sessions, no-store responses, the
 * same-origin JSON guard for state-changing methods, and the request-context
 * transaction. Business rules stay in src/server/services.
 *
 * Order for every protected handler:
 * 1. Better Auth validates the session (identity tables; may slide the cookie);
 * 2. state-changing methods: exact Origin, Sec-Fetch-Site, JSON content type;
 * 3. the identity denial (401/403), if any;
 * 4. Idempotency-Key and bounded, strictly validated JSON body (BEFORE any transaction
 *    is opened: a slow client never holds a database connection);
 * 5. ONE transaction with the request context (src/server/db/context.ts): PostgreSQL
 *    re-validates the context, the memberships are read, then the handler runs with
 *    the same transaction handle. A thrown error rolls everything back (500), except
 *    MutationAborted (src/server/services/mutation.ts): a protected write refused on
 *    current facts, also rolled back entirely, answered with that refusal (401/403/404/
 *    409). No other error is ever turned into an authorisation answer.
 */
import type { z } from "zod";
import { DENIAL_STATUS, loadActor, resolveIdentity, type Actor, type IdentityResolution } from "../actor/actor";
import { getAuth } from "../auth/instance";
import { getEnv } from "../config/env";
import { getDb, type Db } from "../db/client";
import { withRequestContext, type ContextTx } from "../db/context";
import { parseIdempotencyKey } from "../services/idempotency";
import { MutationAborted } from "../services/mutation";
import { hitRateLimit } from "../services/rate-limit";
import type { ProblemCode } from "@/shared/contracts/problem";
import { problem } from "./problem";
import { checkSameOriginJson, newRequestId, readJson, validate } from "./request";
import { refusalResponse } from "./results";

export type RouteCtx = { req: Request; db: Db; requestId: string; appOrigin: string };
export type ActorCtx<B> = RouteCtx & { tx: ContextTx; body: B; idempotencyKey: string | null };

/**
 * A response computed only AFTER the request transaction has committed (Phase 3B.2: the
 * invitation e-mail is sent once the invitation exists for good, and the answer says
 * honestly whether the delivery to the local inbox worked). `run` must not throw: it
 * handles its own failures (an error there could not roll anything back any more).
 */
export class AfterCommit {
  constructor(readonly run: () => Promise<Response>) {}
}

function appendCookies(res: Response, cookies: string[]): Response {
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

async function resolve(req: Request): Promise<{ resolution: IdentityResolution; setCookies: string[]; ctx: RouteCtx }> {
  const env = getEnv();
  const db = getDb();
  const requestId = newRequestId();
  const { resolution, setCookies } = await resolveIdentity(getAuth(), db, req.headers, { refresh: true });
  return { resolution, setCookies, ctx: { req, db, requestId, appOrigin: env.appOrigin } };
}

type Options<S extends z.ZodType | undefined> = {
  mutating?: boolean;
  /** Require an Idempotency-Key header (uuid): 400 idempotency_key_required otherwise. */
  idempotent?: boolean;
  /** Strict request body schema (mutating routes). */
  body?: S;
  /** Phase 3D.2: body cap in bytes (default MAX_JSON_BYTES, 16 KiB). */
  maxBodyBytes?: number;
  /** Field error codes promoted to the problem code (see validate()). */
  promote?: readonly ProblemCode[];
  /**
   * Per-adult domain rate limit (Phase 3B.2), counted on the pool BEFORE the request
   * transaction opens (an attempt counts even if the request is refused later).
   */
  limit?: { key: (userId: string) => string; windowSeconds: number; max: number };
  /**
   * Phase 3C.2: maps a typed refusal THROWN by the handler (the request transaction has
   * already rolled back, so nothing of the request was kept) to its response; null = not
   * a refusal of this domain (the error stays a 500). Learning routes only.
   */
  abort?: (e: unknown, requestId: string) => Response | null;
};

/** Runs `fn` for an authenticated, active, verified, non-staff adult; otherwise a problem. */
export async function withActor<S extends z.ZodType | undefined = undefined>(
  req: Request,
  fn: (actor: Actor, ctx: ActorCtx<S extends z.ZodType ? z.output<S> : undefined>) => Promise<Response | AfterCommit>,
  opts: Options<S> = {},
): Promise<Response> {
  let setCookies: string[] = [];
  let requestId: string | undefined;
  try {
    const resolved = await resolve(req);
    const { resolution, ctx } = resolved;
    setCookies = resolved.setCookies;
    requestId = ctx.requestId;
    if (opts.mutating) {
      const guard = checkSameOriginJson(req, ctx.appOrigin, ctx.requestId);
      if (guard) return appendCookies(guard, setCookies);
    }
    if (resolution.kind === "denied") {
      return appendCookies(problem(DENIAL_STATUS[resolution.code], resolution.code, { requestId: ctx.requestId }), setCookies);
    }
    let idempotencyKey: string | null = null;
    if (opts.idempotent) {
      idempotencyKey = parseIdempotencyKey(req.headers.get("idempotency-key"));
      if (!idempotencyKey) return appendCookies(problem(400, "idempotency_key_required", { requestId: ctx.requestId }), setCookies);
    }
    let body: unknown = undefined;
    if (opts.body) {
      const raw = await readJson(req, ctx.requestId, opts.maxBodyBytes);
      if (!raw.ok) return appendCookies(raw.response, setCookies);
      const v = validate(opts.body, raw.value, ctx.requestId, opts.promote);
      if (!v.ok) return appendCookies(v.response, setCookies);
      body = v.data;
    }
    const identity = resolution.identity;
    if (opts.limit) {
      const d = await hitRateLimit(ctx.db, opts.limit.key(identity.userId), opts.limit.windowSeconds, opts.limit.max);
      if (!d.allowed) return appendCookies(problem(429, "rate_limited", { requestId: ctx.requestId, retryAfterSeconds: d.retryAfterSeconds }), setCookies);
    }
    const out = await withRequestContext(ctx.db, identity, async (tx): Promise<Response | AfterCommit> => {
      const a = await loadActor(tx, identity);
      if (a.kind === "denied") return problem(DENIAL_STATUS[a.code], a.code, { requestId: ctx.requestId });
      return fn(a.actor, { ...ctx, tx, body: body as S extends z.ZodType ? z.output<S> : undefined, idempotencyKey });
    });
    // The transaction has committed here; post-commit work never changes what was written.
    const res = out instanceof AfterCommit ? await out.run() : out;
    return appendCookies(res, setCookies);
  } catch (e) {
    // The transaction has already rolled back when the error reaches this point.
    if (e instanceof MutationAborted) return appendCookies(refusalResponse(e.refusal, requestId ?? newRequestId()), setCookies);
    const mapped = opts.abort?.(e, requestId ?? newRequestId());
    if (mapped) return appendCookies(mapped, setCookies);
    return problem(500, "internal_error");
  }
}

/** Runs `fn` with the raw identity resolution (used by the reserved staff API roots). */
export async function withResolution(req: Request, fn: (resolution: IdentityResolution, ctx: RouteCtx) => Promise<Response>): Promise<Response> {
  try {
    const { resolution, setCookies, ctx } = await resolve(req);
    return appendCookies(await fn(resolution, ctx), setCookies);
  } catch {
    return problem(500, "internal_error");
  }
}
