import { json, problem } from "@/server/http/problem";
import { readJson, validate } from "@/server/http/request";
import { withActor } from "@/server/http/route";
import { parseIdempotencyKey } from "@/server/services/idempotency";
import { createInitialHousehold, listMyHouseholds } from "@/server/services/households";
import { createHouseholdBody } from "@/shared/contracts/households";

export const dynamic = "force-dynamic";

/** GET /api/v1/households - the actor's own households. */
export function GET(req: Request): Promise<Response> {
  return withActor(req, async (actor, ctx) => json(200, { items: await listMyHouseholds(ctx.db, actor) }));
}

/** POST /api/v1/households (Idempotency-Key required) - initial household for a verified adult. */
export function POST(req: Request): Promise<Response> {
  return withActor(
    req,
    async (actor, ctx) => {
      const key = parseIdempotencyKey(req.headers.get("idempotency-key"));
      if (!key) return problem(400, "idempotency_key_required", { requestId: ctx.requestId });
      const raw = await readJson(req, ctx.requestId);
      if (!raw.ok) return raw.response;
      const v = validate(createHouseholdBody, raw.value, ctx.requestId);
      if (!v.ok) return v.response;

      const result = await createInitialHousehold(ctx.db, actor, v.data, key, ctx.requestId);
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
    { mutating: true },
  );
}
