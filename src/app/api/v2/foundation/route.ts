import { json, problem } from "@/server/http/problem";
import { canUseV2Foundations, v2FoundationProbe } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

/**
 * TEKA-V2-P02-C1: V2 foundations capability probe (docs/v2-phase02/FEATURE.md).
 * - Disabled (the default, and always in production): the same no-store JSON 404 as an unknown /api/v1 path, decided
 *   BEFORE any identity, session, database or V2 module work. The request plumbing is not even loaded.
 * - Enabled (TEKA_V2_FOUNDATION=fixture, TEKA_ENV test/ci, disposable local database): the existing adult actor
 *   boundary (withActor: Better Auth session, request-context transaction, active verified non-staff adult), then
 *   readiness metadata only: v2CatalogReadiness (TEKA-V2-P02-C2) read inside withActor's request-context transaction
 *   (RLS as teka_app), i.e. the latest published release pointer id and whether published reads are on. Nothing
 *   about the actor, a child, a grade, a date or a lesson is returned.
 * Not matched by src/proxy.ts (its matcher covers /api/v1 only) and not under /api/v1/auth.
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function GET(req: Request): Promise<Response> {
  if (!canUseV2Foundations()) return notFound();
  const [{ withActor }, { v2CatalogReadiness }] = await Promise.all([import("@/server/http/route"), import("@/server/v2/application/lookup")]);
  return withActor(req, async (_actor, ctx) => json(200, v2FoundationProbe(await v2CatalogReadiness(ctx.tx))));
}

/**
 * Any other method: indistinguishable from an absent route while disabled; 405 once enabled.
 * OPTIONS is exported explicitly: otherwise Next answers it automatically (204 + Allow) without calling any handler,
 * bypassing the disabled gate. This same-origin fixture API has no CORS preflight, so OPTIONS is simply unsupported.
 * HEAD is not exported: Next delegates it to GET, which carries the gate.
 */
function otherMethod(): Response {
  if (!canUseV2Foundations()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "GET, HEAD" } });
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
