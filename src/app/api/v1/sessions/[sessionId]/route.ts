import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { sessionDetail } from "@/server/services/learning";

export const dynamic = "force-dynamic";

/** GET /api/v1/sessions/{sid}: the session with its PINNED lesson revision and its events. Readers of the child; else 404. */
export async function GET(req: Request, { params }: { params: Promise<{ sessionId: string }> }): Promise<Response> {
  const { sessionId } = await params;
  return withActor(req, async (actor, ctx) => json(200, await sessionDetail(ctx.tx, actor, sessionId)), { abort: learningAbort });
}
