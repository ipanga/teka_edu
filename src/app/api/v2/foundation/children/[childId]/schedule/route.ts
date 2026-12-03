import { json, problem } from "@/server/http/problem";
import { canUseV2Foundations } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/**
 * TEKA-V2-P02-C2: GET /api/v2/foundation/children/{childId}/schedule?date=YYYY-MM-DD (docs/v2-phase02/LOOKUP.md).
 * - Disabled: the no-store JSON 404 of an unknown path, decided before the path parameters, the identity, the
 *   session, the database or any V2 module (dynamic imports on the enabled branch only).
 * - Enabled: withActor (session, request-context transaction, active verified non-staff adult), then the V1
 *   child:read decision on current facts (owner or granted caregiver; anything else the same 404; archived 409),
 *   then the published V2 schedule of that child for that civil date. No lesson content, no draft row.
 * 422 validation_failed (field "date", code "invalid_date") for an absent, repeated or invalid date, after the
 * identity checks (an anonymous caller gets 401, never a validation answer).
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function GET(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2Foundations()) return notFound();
  const [{ withActor }, { learningAbort }, { childSchedule, scheduleDateParam }] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/v2/application/lookup"),
  ]);
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const date = scheduleDateParam(new URL(req.url));
      if (date === null) return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "date", code: "invalid_date" }] });
      return json(200, await childSchedule(ctx.tx, actor, childId, date));
    },
    { abort: learningAbort },
  );
}

/**
 * Any other method: indistinguishable from an absent route while disabled; 405 once enabled (read-only resource).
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
