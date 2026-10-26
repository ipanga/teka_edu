import { mutationResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { changeEnrollment } from "@/server/services/children";
import { changeEnrollmentBody } from "@/shared/contracts/children";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/children/{cid}/enrollments { level, academicYear, startDate?, expectedVersion }
 * Closes the open enrollment (history kept) and opens the new one in one transaction.
 * Owner only. 422 same_level, 409 version_conflict / child_archived.
 */
export async function POST(req: Request, { params }: { params: Promise<{ childId: string }> }): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => mutationResponse(await changeEnrollment(ctx.tx, actor, childId, ctx.body, ctx.requestId), ctx.requestId), {
    mutating: true,
    body: changeEnrollmentBody,
    promote: ["date_outside_year"],
  });
}
