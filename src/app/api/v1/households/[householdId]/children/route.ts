import { json, problem } from "@/server/http/problem";
import { mutationResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { createChild, listChildren } from "@/server/services/children";
import { createChildBody } from "@/shared/contracts/children";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string }> };

/**
 * GET /api/v1/households/{hid}/children?archived=false|true
 * Members only (other, unknown and malformed household ids: the same 404). The owner sees
 * every child; a caregiver only the children granted to them (none: empty list).
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { householdId } = await params;
  return withActor(req, async (actor, ctx) => {
    const archived = new URL(req.url).searchParams.get("archived") ?? "false";
    if (archived !== "true" && archived !== "false") {
      return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "archived", code: "invalid_value" }] });
    }
    const list = await listChildren(ctx.tx, actor, householdId);
    if (!list) return problem(404, "not_found", { requestId: ctx.requestId });
    const items = list.children.filter((c) => (c.archivedAt !== null) === (archived === "true"));
    return json(200, { items, myRole: list.role });
  });
}

/**
 * POST /api/v1/households/{hid}/children (Idempotency-Key required). Owner only.
 * Body { preferredName, level, academicYear, startDate? }: the household is the path's,
 * re-checked against the actor's own owner membership; any client id field is 422.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { householdId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const r = await createChild(ctx.tx, actor, householdId, ctx.body, ctx.idempotencyKey ?? "", ctx.requestId);
      return mutationResponse(r, ctx.requestId, r.kind === "ok" ? { Location: `/api/v1/children/${r.body.child.id}` } : undefined);
    },
    { mutating: true, idempotent: true, body: createChildBody, promote: ["invalid_name", "date_outside_year"] },
  );
}
