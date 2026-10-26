/**
 * Shared plumbing for /api/v1 domain route handlers: per-request actor resolution,
 * Set-Cookie forwarding for sliding sessions, no-store responses, and the same-origin
 * JSON guard for state-changing methods. Business rules stay in src/server/services.
 */
import { DENIAL_STATUS, resolveActor, type Actor, type ActorResolution } from "../actor/actor";
import { getAuth } from "../auth/instance";
import { getEnv } from "../config/env";
import { getDb, type Db } from "../db/client";
import { problem } from "./problem";
import { checkSameOriginJson, newRequestId } from "./request";

export type RouteCtx = { req: Request; db: Db; requestId: string; appOrigin: string };

function appendCookies(res: Response, cookies: string[]): Response {
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

async function resolve(req: Request): Promise<{ resolution: ActorResolution; setCookies: string[]; ctx: RouteCtx }> {
  const env = getEnv();
  const db = getDb();
  const requestId = newRequestId();
  const { resolution, setCookies } = await resolveActor(getAuth(), db, req.headers, { refresh: true });
  return { resolution, setCookies, ctx: { req, db, requestId, appOrigin: env.appOrigin } };
}

/** Runs `fn` for an authenticated, active, verified, non-staff adult; otherwise a problem. */
export async function withActor(req: Request, fn: (actor: Actor, ctx: RouteCtx) => Promise<Response>, opts: { mutating?: boolean } = {}): Promise<Response> {
  try {
    const { resolution, setCookies, ctx } = await resolve(req);
    if (opts.mutating) {
      const guard = checkSameOriginJson(req, ctx.appOrigin, ctx.requestId);
      if (guard) return appendCookies(guard, setCookies);
    }
    if (resolution.kind === "denied") {
      return appendCookies(problem(DENIAL_STATUS[resolution.code], resolution.code, { requestId: ctx.requestId }), setCookies);
    }
    return appendCookies(await fn(resolution.actor, ctx), setCookies);
  } catch {
    return problem(500, "internal_error");
  }
}

/** Runs `fn` with the raw resolution (used by the reserved staff API roots). */
export async function withResolution(req: Request, fn: (resolution: ActorResolution, ctx: RouteCtx) => Promise<Response>): Promise<Response> {
  try {
    const { resolution, setCookies, ctx } = await resolve(req);
    return appendCookies(await fn(resolution, ctx), setCookies);
  } catch {
    return problem(500, "internal_error");
  }
}
