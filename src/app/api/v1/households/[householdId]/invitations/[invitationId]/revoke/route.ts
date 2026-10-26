import { serviceResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { revokeInvitation } from "@/server/services/invitations";
import { noFieldsBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string; invitationId: string }> };

/**
 * POST /api/v1/households/{hid}/invitations/{iid}/revoke {} - owner only. 200
 * { status: "revoked" }: the link stops working at once. 409 invitation_not_pending when it
 * was accepted, revoked or has expired meanwhile (an acceptance and a revocation racing on
 * the same invitation: exactly one wins, the row lock decides). 404 for an unknown,
 * malformed or other-household invitation id; 403 caregiver.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { householdId, invitationId } = await params;
  return withActor(req, async (actor, ctx) => serviceResponse(await revokeInvitation(ctx.tx, actor, householdId, invitationId, ctx.requestId), ctx.requestId), {
    mutating: true,
    body: noFieldsBody,
  });
}
