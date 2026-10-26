import { serviceResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { replaceGrants } from "@/server/services/members";
import { replaceGrantsBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string; membershipId: string }> };

/**
 * PUT /api/v1/households/{hid}/members/{mid}/grants { grants: [{ childId, permission }],
 * expectedVersion } - owner only; the COMPLETE set of the caregiver's grants (an unlisted
 * child has no access, [] revokes everything). 200 { version, grants }. Changes are
 * effective on the caregiver's next request. 409 version_conflict (currentVersion),
 * 409 not_caregiver (the owner membership), 409 member_not_active, 409 child_archived (a
 * NEW access to an archived profile), 404 unknown / other-household child or membership,
 * 403 caregiver, 422 duplicate child / unknown field.
 */
export async function PUT(req: Request, { params }: Params): Promise<Response> {
  const { householdId, membershipId } = await params;
  return withActor(req, async (actor, ctx) => serviceResponse(await replaceGrants(ctx.tx, actor, householdId, membershipId, ctx.body, ctx.requestId), ctx.requestId), {
    mutating: true,
    body: replaceGrantsBody,
  });
}
