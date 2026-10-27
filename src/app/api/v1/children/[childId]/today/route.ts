import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { today } from "@/server/services/learning";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/children/{cid}/today: the child's business day (Africa/Kinshasa), its lesson
 * facets (eligible / excluded; available / not authored), the day's binding, whether a start
 * is offered (and why not), earlier available lessons and open sessions. Owner or granted
 * caregiver; anything else the same 404.
 */
export async function GET(req: Request, { params }: { params: Promise<{ childId: string }> }): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => json(200, await today(ctx.tx, actor, childId)), { abort: learningAbort });
}
