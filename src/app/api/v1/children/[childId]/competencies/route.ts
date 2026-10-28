import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { childCompetencies } from "@/server/services/statistics";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/**
 * GET /api/v1/children/{cid}/competencies: every competency a NEW observation of this child may
 * name (the open enrollment's level, sealed curriculum revision), with its approved label,
 * domain and guards; never truncated. Readers of the child; 404 otherwise.
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => json(200, await childCompetencies(ctx.tx, actor, childId)), { abort: learningAbort });
}
