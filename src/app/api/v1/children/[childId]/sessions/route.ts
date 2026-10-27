import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { dayParam, learningAbort, learningResponse } from "@/server/learning/http";
import { listSessions, startSession } from "@/server/services/learning";
import { startSessionBody } from "@/shared/contracts/learning";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/** GET /api/v1/children/{cid}/sessions?from&to: the child's sessions (closed enrollments included), newest first, at most 50. */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const url = new URL(req.url);
      const from = dayParam(url, "from");
      const to = dayParam(url, "to");
      if (from === undefined || to === undefined) {
        return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: from === undefined ? "from" : "to", code: "invalid_date" }] });
      }
      return json(200, await listSessions(ctx.tx, actor, childId, from, to));
    },
    { abort: learningAbort },
  );
}

/**
 * POST /api/v1/children/{cid}/sessions (Idempotency-Key) { plannedLesson: { level, date }, actualDate }
 * Starts today's lesson or ONE earlier available lesson (LATE_START §2 rule 4) on an actual
 * day of the window. Owner or caregiver with a 'record' grant. 201; 409 day_already_bound
 * (existingSessionId), 409 lesson_not_available, 422 actual_date_out_of_window, 409
 * child_archived, 403 (read-only grant), 404 (anything else).
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => learningResponse(await startSession(ctx.tx, actor, childId, ctx.body, ctx.idempotencyKey!, ctx.requestId)), {
    mutating: true,
    idempotent: true,
    body: startSessionBody,
    abort: learningAbort,
  });
}
