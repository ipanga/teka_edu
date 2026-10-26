import { serviceResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { leaveHousehold } from "@/server/services/members";
import { noFieldsBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string }> };

/**
 * POST /api/v1/households/{hid}/members/me/leave {} - a caregiver leaves: 204; their
 * membership ends ("left", kept as history), their grants are revoked. The owner cannot
 * leave (409 last_owner: exactly one active owner). Non-member: 404.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { householdId } = await params;
  return withActor(req, async (actor, ctx) => serviceResponse(await leaveHousehold(ctx.tx, actor, householdId, ctx.requestId), ctx.requestId), {
    mutating: true,
    body: noFieldsBody,
  });
}
