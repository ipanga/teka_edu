import { json, problem } from "@/server/http/problem";
import { canUseV2Foundations } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/**
 * TEKA-V2-P02-C4: POST /api/v2/foundation/children/{childId}/enrollment (docs/v2-phase02/ENROLLMENT.md).
 * Body (strict JSON): { gradeCode, academicYear, calendar: { profileId, versionNo }, startDate?, replaceEnrollmentId? }.
 * - Disabled: the no-store JSON 404 of an unknown path, decided before the path parameters, the identity, the
 *   session, the database or any V2 module (dynamic imports on the enabled branch only).
 * - Enabled: withActor with the existing mutating guards (exact Origin, Sec-Fetch-Site, application/json, bounded
 *   strict body BEFORE any transaction), the identity denial (401 / 403), the request-context transaction and the
 *   active verified non-staff adult; then the owner-only V2 enrollment service (src/server/v2/application/enrollment.ts).
 * 201 created / replaced, 200 unchanged (an identical retry; nothing written). Refusals: 401, 403 forbidden
 * (caregiver), 404 not_found (unknown / hidden child, or the DB gate off: field code v2_enrollment_unavailable),
 * 409 child_archived / version_conflict (+ currentEnrollmentId), 422 validation_failed / date_outside_year / same_level.
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function POST(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2Foundations()) return notFound();
  const [{ withActor }, { learningAbort }, { enrollChild, v2EnrollmentAbort, v2EnrollmentBody }] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/v2/application/enrollment"),
  ]);
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const r = await enrollChild(ctx.tx, actor, childId, ctx.body);
      const { status, ...body } = r;
      return json(status, body);
    },
    {
      mutating: true,
      body: v2EnrollmentBody,
      abort: (e, requestId) => v2EnrollmentAbort(e, requestId) ?? learningAbort(e, requestId),
    },
  );
}

/**
 * Any other method: indistinguishable from an absent route while disabled; 405 once enabled (create / replace only).
 * OPTIONS is exported explicitly: otherwise Next answers it automatically (204 + Allow) without calling any handler,
 * bypassing the disabled gate. This same-origin fixture API has no CORS preflight, so OPTIONS is simply unsupported.
 * HEAD is exported explicitly too: GET here is the 405 handler, and HEAD is just as unsupported (405 enabled, the
 * generic 404 disabled) rather than left to Next's GET delegation.
 */
function otherMethod(): Response {
  if (!canUseV2Foundations()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "POST" } });
}

export const GET = otherMethod;
export const HEAD = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
