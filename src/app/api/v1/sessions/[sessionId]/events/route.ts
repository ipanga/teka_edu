import { withActor } from "@/server/http/route";
import { learningAbort, learningResponse } from "@/server/learning/http";
import { recordEvent } from "@/server/services/learning";
import { recordEventBody } from "@/shared/contracts/learning";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/sessions/{sid}/events (Idempotency-Key)
 * { kind: activity_done | activity_skipped | session_paused, activityIndex?, actualDate, catchUp? }
 * 201 { eventId, ingestedAt, sessionStatus, ... }. An activity_done for a slot that already
 * has one: same actual date and source -> 200 { replayed: true } with the existing eventId,
 * nothing written; otherwise 409 activity_slot_conflict (existingEventId), nothing written.
 */
export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }): Promise<Response> {
  const { sessionId } = await params;
  return withActor(req, async (actor, ctx) => learningResponse(await recordEvent(ctx.tx, actor, sessionId, ctx.body, ctx.idempotencyKey!, ctx.requestId)), {
    mutating: true,
    idempotent: true,
    body: recordEventBody,
    abort: learningAbort,
  });
}
