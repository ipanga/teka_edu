import { mutationResponse, readResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { getChild, updateChild } from "@/server/services/children";
import { updateChildBody } from "@/shared/contracts/children";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/** GET /api/v1/children/{cid}: owner or granted caregiver; anything else the same 404. */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => readResponse(await getChild(ctx.tx, actor, childId), ctx.requestId));
}

/**
 * PATCH /api/v1/children/{cid} { preferredName?, englishSupportStep?, startDate?, expectedVersion }
 * Owner only (readable caregiver: 403; unreadable: 404). 409 version_conflict with the
 * current version, 409 child_archived; nothing is overwritten.
 */
export async function PATCH(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => mutationResponse(await updateChild(ctx.tx, actor, childId, ctx.body, ctx.requestId), ctx.requestId), {
    mutating: true,
    body: updateChildBody,
    promote: ["invalid_name"],
  });
}
