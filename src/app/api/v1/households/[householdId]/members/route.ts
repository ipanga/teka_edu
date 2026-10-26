import { json } from "@/server/http/problem";
import { refusalResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { listMembers } from "@/server/services/members";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string }> };

/**
 * GET /api/v1/households/{hid}/members - any active member (else the same 404).
 * { myRole, items: MemberView[] }: the owner sees addresses, versions and every
 * caregiver's grants; a caregiver sees masked addresses of the others and only their own
 * grants (no ungranted child name, no child count).
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { householdId } = await params;
  return withActor(req, async (actor, ctx) => {
    const r = await listMembers(ctx.tx, actor, householdId);
    return r.ok ? json(200, r.list) : refusalResponse(r.refusal, ctx.requestId);
  });
}
