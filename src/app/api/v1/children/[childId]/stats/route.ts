import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort, statsPeriod } from "@/server/learning/http";
import { childStats } from "@/server/services/statistics";
import { isStatDomain } from "@/shared/contracts/statistics";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/**
 * GET /api/v1/children/{cid}/stats?from&to | ?month=YYYY-MM, &domain=LNG|MTH|PHY|ART|TSP|VIV|EVR
 * Statistics C1-C14 of ONE child (INDIVIDUAL_PROGRESS_AND_STATISTICS.md §3), from authoritative
 * PostgreSQL records in one snapshot. Readers of the child (owner, caregiver with any grant);
 * 404 otherwise (same answer for an unknown, hidden or deleted child). Validation before any
 * SQL: real calendar days and months (422 invalid_date / invalid_month), from <= to
 * (invalid_range), month OR from/to (conflicting_period), approved domain (invalid_domain).
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const url = new URL(req.url);
      const period = statsPeriod(url, ctx.requestId);
      if (period instanceof Response) return period;
      const domain = url.searchParams.get("domain");
      if (domain !== null && !isStatDomain(domain)) return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "domain", code: "invalid_domain" }] });
      return json(200, await childStats(ctx.tx, actor, childId, { ...period, domain }));
    },
    { abort: learningAbort },
  );
}
