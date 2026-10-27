import { withActor } from "@/server/http/route";
import { learningAbort, learningResponse } from "@/server/learning/http";
import { resumeSession } from "@/server/services/learning";
import { resumeSessionBody } from "@/shared/contracts/learning";

export const dynamic = "force-dynamic";

/** POST /api/v1/sessions/{sid}/resume (Idempotency-Key) { actualDate } -> 200 { boundDates }; 409 day_already_bound / session_closed. */
export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }): Promise<Response> {
  const { sessionId } = await params;
  return withActor(req, async (actor, ctx) => learningResponse(await resumeSession(ctx.tx, actor, sessionId, ctx.body, ctx.idempotencyKey!, ctx.requestId)), {
    mutating: true,
    idempotent: true,
    body: resumeSessionBody,
    abort: learningAbort,
  });
}
