/**
 * Route plumbing of /api/v1/mfa/* (Phase 3B.3). Every route: POST only, same-origin JSON
 * guard, bounded strict body (unknown fields 422), no-store problem+json / JSON answers,
 * ONE request transaction (handled outcomes commit; anything unexpected rolls back and
 * answers a generic 500 that keeps the challenge cookie; a failed COMMIT answers 500
 * unknown_outcome). These routes never read the session cookie: the adult is designated
 * ONLY by the teka3b.mfa challenge cookie.
 */
import type { z } from "zod";
import { getAuthBase } from "../auth/instance";
import { CommitOutcomeUnknown, runAuthTransaction, type AuthBase, type AuthTx } from "../auth/transaction";
import { problem } from "../http/problem";
import { checkSameOriginJson, newRequestId, readJson, validate } from "../http/request";
import type { MfaCtx } from "./service";

export async function handleMfaRoute<S extends z.ZodType>(
  req: Request,
  schema: S,
  run: (t: AuthTx, c: MfaCtx, body: z.output<S>) => Promise<Response>,
  injected?: AuthBase,
): Promise<Response> {
  const base = injected ?? getAuthBase();
  const requestId = newRequestId();
  const guard = checkSameOriginJson(req, base.appOrigin, requestId);
  if (guard) return guard;
  const raw = await readJson(req, requestId);
  if (!raw.ok) return raw.response;
  const v = validate(schema, raw.value, requestId);
  if (!v.ok) return v.response;
  const c: MfaCtx = { req, requestId, secureCookies: base.secureCookies, mailer: base.mailer };
  try {
    return await runAuthTransaction(base, (t) => run(t, c, v.data));
  } catch (e) {
    console.error(`[mfa] ${new URL(req.url).pathname} failed (${requestId})`);
    return problem(500, e instanceof CommitOutcomeUnknown ? "unknown_outcome" : "internal_error", { requestId });
  }
}

/** Every other method on an MFA route. */
export function mfaMethodNotAllowed(): Response {
  return problem(405, "method_not_allowed", { headers: { Allow: "POST" } });
}
