import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { pageLimit } from "@/server/learning/cursor";
import { dayRange, learningAbort, learningResponse } from "@/server/learning/http";
import { decodeCursor, observationHistory, recordObservation } from "@/server/services/observations";
import { OBSERVATION_PAGE_MAX, recordObservationBody } from "@/shared/contracts/observation";
import { isStatDomain } from "@/shared/contracts/statistics";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

const COMPETENCY = /^TK-[A-Z0-9-]{3,60}$/;

/**
 * GET /api/v1/children/{cid}/observations?from&to&competencyId&domain&cursor&limit
 * The complete immutable history (corrections and the records they replace, with their links),
 * newest observation date first, keyset-paginated (limit 1-50, default 50; totalRecords counts
 * every page). Readers of the child (owner, caregiver with any grant); 404 otherwise.
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const url = new URL(req.url);
      const range = dayRange(url, ctx.requestId);
      if (range instanceof Response) return range;
      const { from, to } = range;
      const competencyId = url.searchParams.get("competencyId");
      const domain = url.searchParams.get("domain");
      const cursor = url.searchParams.get("cursor");
      const limit = pageLimit(url.searchParams.get("limit"), OBSERVATION_PAGE_MAX);
      const invalid = (field: string, code: string) => problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field, code }] });
      if (competencyId !== null && !COMPETENCY.test(competencyId)) return invalid("competencyId", "invalid_competency");
      if (domain !== null && !isStatDomain(domain)) return invalid("domain", "invalid_domain");
      if (cursor !== null && !decodeCursor(cursor)) return invalid("cursor", "invalid_cursor");
      if (!(limit >= 1 && limit <= OBSERVATION_PAGE_MAX)) return invalid("limit", "invalid_limit");
      return json(200, await observationHistory(ctx.tx, actor, childId, { from, to, competencyId, domain, cursor, limit }));
    },
    { abort: learningAbort },
  );
}

/**
 * POST /api/v1/children/{cid}/observations (Idempotency-Key)
 * { competencyId, observedOn, kind, sessionId?, concept, comprehension, production, help,
 *   evidenceScope, note?, supersedesObservationId? }
 * Records one observation, or a correction (a NEW record superseding an earlier one of the
 * same child and competency). Owner or caregiver with a 'record' grant. 201 { observationId,
 * recordedAt, ... }; 200 replay of the same adult's identical correction; 422
 * all_not_observed / language_objective_needs_french_answer /
 * context_limited_needs_authentic_setting / observed_on_in_future /
 * observed_on_out_of_window / competency_not_available / observation_session_invalid /
 * correction_other_child / correction_other_competency; 409
 * correction_target_already_superseded / child_archived / enrollment_closed; 403 (read-only
 * grant); 404 (anything else).
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => learningResponse(await recordObservation(ctx.tx, actor, childId, ctx.body, ctx.idempotencyKey!, ctx.requestId)), {
    mutating: true,
    idempotent: true,
    body: recordObservationBody,
    abort: learningAbort,
  });
}
