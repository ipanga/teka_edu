import { mutationResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { setArchived } from "@/server/services/children";
import { versionOnlyBody } from "@/shared/contracts/children";

export const dynamic = "force-dynamic";

/** POST /api/v1/children/{cid}/archive { expectedVersion }: reversible, nothing deleted. Owner only. */
export async function POST(req: Request, { params }: { params: Promise<{ childId: string }> }): Promise<Response> {
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => mutationResponse(await setArchived(ctx.tx, actor, childId, true, ctx.body.expectedVersion, ctx.requestId), ctx.requestId),
    { mutating: true, body: versionOnlyBody },
  );
}
