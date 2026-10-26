import { decideStaffArea, type StaffArea } from "../authz/policy";
import { problem } from "./problem";
import { withResolution } from "./route";

/**
 * Reserved API roots of the staff areas (/api/v1/admin/*, /api/v1/editorial/*).
 * Every method answers from the server-side decision: 401 anonymous, 403 forbidden for
 * parents, 403 mfa_required for staff-role holders. No data exists behind them in 3A.
 */
export function staffApiHandler(area: StaffArea) {
  return (req: Request) =>
    withResolution(req, (resolution, ctx) => {
      const d = decideStaffArea(resolution, area);
      if (d.allow) return Promise.resolve(problem(404, "not_found", { requestId: ctx.requestId }));
      return Promise.resolve(problem(d.status, d.code, { requestId: ctx.requestId }));
    });
}
