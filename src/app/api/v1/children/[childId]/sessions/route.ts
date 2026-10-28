import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { decodeCursor, pageLimit } from "@/server/learning/cursor";
import { dayRange, learningAbort, learningResponse } from "@/server/learning/http";
import { listSessions, startSession } from "@/server/services/learning";
import { SESSION_PAGE_MAX, startSessionBody } from "@/shared/contracts/learning";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/**
 * GET /api/v1/children/{cid}/sessions?from&to&cursor&limit: the child's COMPLETE session
 * history (closed enrollments included), newest start first, keyset-paginated (R68: limit
 * 1-50, default 50; nextCursor null on the last page; totalRecords counts every page). Every
 * bound and cursor is validated before SQL (422 invalid_date / invalid_range /
 * invalid_cursor / invalid_limit). Readers of the child; 404 otherwise.
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const url = new URL(req.url);
      const range = dayRange(url, ctx.requestId);
      if (range instanceof Response) return range;
      const invalid = (field: string, code: string) => problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field, code }] });
      const rawCursor = url.searchParams.get("cursor");
      const cursor = rawCursor === null ? null : decodeCursor(rawCursor);
      if (rawCursor !== null && !cursor) return invalid("cursor", "invalid_cursor");
      const limit = pageLimit(url.searchParams.get("limit"), SESSION_PAGE_MAX);
      if (!(limit >= 1 && limit <= SESSION_PAGE_MAX)) return invalid("limit", "invalid_limit");
      return json(200, await listSessions(ctx.tx, actor, childId, { ...range, cursor, limit }));
    },
    { abort: learningAbort },
  );
}

/**
 * POST /api/v1/children/{cid}/sessions (Idempotency-Key) { plannedLesson: { level, date }, actualDate }
 * Starts today's lesson or ONE earlier available lesson (LATE_START §2 rule 4) on an actual
 * day of the window. Owner or caregiver with a 'record' grant. 201; 409 day_already_bound
 * (existingSessionId), 409 lesson_not_available, 422 actual_date_out_of_window, 409
 * child_archived, 403 (read-only grant), 404 (anything else).
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { childId } = await params;
  return withActor(req, async (actor, ctx) => learningResponse(await startSession(ctx.tx, actor, childId, ctx.body, ctx.idempotencyKey!, ctx.requestId)), {
    mutating: true,
    idempotent: true,
    body: startSessionBody,
    abort: learningAbort,
  });
}
