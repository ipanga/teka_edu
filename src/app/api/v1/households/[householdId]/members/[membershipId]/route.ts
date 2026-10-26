import { serviceResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { removeMember } from "@/server/services/members";
import { removeMemberBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string; membershipId: string }> };

/**
 * DELETE /api/v1/households/{hid}/members/{mid} { expectedVersion } - owner removes a
 * caregiver: 204; the membership ends ("removed", kept as history) and all its grants are
 * revoked, effective on that adult's next request. 409 last_owner (the owner membership),
 * 409 member_not_active, 409 version_conflict (currentVersion), 404 unknown / malformed /
 * other-household membership, 403 caregiver. A JSON body is required (same-origin guard).
 */
export async function DELETE(req: Request, { params }: Params): Promise<Response> {
  const { householdId, membershipId } = await params;
  return withActor(
    req,
    async (actor, ctx) => serviceResponse(await removeMember(ctx.tx, actor, householdId, membershipId, ctx.body.expectedVersion, ctx.requestId), ctx.requestId),
    { mutating: true, body: removeMemberBody },
  );
}
