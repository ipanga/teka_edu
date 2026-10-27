import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { calendarMonth } from "@/server/services/learning";
import { MONTH } from "@/shared/contracts/learning";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/children/{cid}/calendar?month=YYYY-MM: every calendar day of the month with
 * its facets (eligible / excluded weekend / excluded legal holiday; available / not
 * authored for the child's level) and the child's day bindings. Owner or granted caregiver.
 */
export async function GET(req: Request, { params }: { params: Promise<{ childId: string }> }): Promise<Response> {
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const month = new URL(req.url).searchParams.get("month") ?? "";
      if (!MONTH.test(month)) return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "month", code: "invalid_month" }] });
      return json(200, await calendarMonth(ctx.tx, actor, childId, month));
    },
    { abort: learningAbort },
  );
}
