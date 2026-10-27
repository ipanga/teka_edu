import { withActor } from "@/server/http/route";
import { learningAbort, learningResponse } from "@/server/learning/http";
import { completeSession } from "@/server/services/learning";
import { completeSessionBody } from "@/shared/contracts/learning";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/sessions/{sid}/complete (Idempotency-Key) { actualDate, selfReportedMinutes, expectedVersion }
 * -> 200 { status: completed | ended_partial, observationsCreated: 0 }; 409 version_conflict
 * (currentVersion), 409 day_already_bound, 409 session_closed, 422 minutes_range.
 */
export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }): Promise<Response> {
  const { sessionId } = await params;
  return withActor(req, async (actor, ctx) => learningResponse(await completeSession(ctx.tx, actor, sessionId, ctx.body, ctx.idempotencyKey!, ctx.requestId)), {
    mutating: true,
    idempotent: true,
    body: completeSessionBody,
    promote: ["minutes_range"],
    abort: learningAbort,
  });
}
