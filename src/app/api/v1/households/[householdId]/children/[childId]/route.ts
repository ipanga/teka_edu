import { readResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { getChild } from "@/server/services/children";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/households/{hid}/children/{cid}: a path that names BOTH a household and a
 * child must match the child's real household; a mismatch is the same 404 as an unknown
 * child (the household always comes from the child row).
 */
export async function GET(req: Request, { params }: { params: Promise<{ householdId: string; childId: string }> }): Promise<Response> {
  const { householdId, childId } = await params;
  return withActor(req, async (actor, ctx) => readResponse(await getChild(ctx.tx, actor, childId, householdId.toLowerCase()), ctx.requestId));
}
