import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { getHouseholdForActor } from "@/server/services/households";

export const dynamic = "force-dynamic";

/** GET /api/v1/households/{id} - members only; unknown and unrelated ids are the same 404. */
export async function GET(req: Request, { params }: { params: Promise<{ householdId: string }> }): Promise<Response> {
  const { householdId } = await params;
  return withActor(req, async (actor, ctx) => {
    const view = await getHouseholdForActor(ctx.tx, actor, householdId);
    return view ? json(200, view) : problem(404, "not_found", { requestId: ctx.requestId });
  });
}
