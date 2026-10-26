import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { createInitialHousehold, listMyHouseholds } from "@/server/services/households";
import { createHouseholdBody } from "@/shared/contracts/households";

export const dynamic = "force-dynamic";

/** GET /api/v1/households - the actor's own households. */
export function GET(req: Request): Promise<Response> {
  return withActor(req, async (actor, ctx) => json(200, { items: await listMyHouseholds(ctx.tx, actor) }));
}

/** POST /api/v1/households (Idempotency-Key required) - initial household for a verified adult. */
export function POST(req: Request): Promise<Response> {
  return withActor(
    req,
    async (actor, ctx) => {
      const result = await createInitialHousehold(ctx.tx, actor, ctx.body, ctx.idempotencyKey ?? "", ctx.requestId);
      switch (result.kind) {
        case "created":
          return json(201, result.body, { Location: `/api/v1/households/${result.body.id}` });
        case "replayed":
          return json(result.status, result.body, { "Idempotent-Replay": "true" });
        case "conflict":
          return problem(409, result.code, { requestId: ctx.requestId });
        case "denied":
          return problem(result.code === "unauthenticated" ? 401 : 403, result.code, { requestId: ctx.requestId });
      }
    },
    { mutating: true, idempotent: true, body: createHouseholdBody },
  );
}
