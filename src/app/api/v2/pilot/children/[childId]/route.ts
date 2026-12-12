import { json, problem } from "@/server/http/problem";
import { canUseV2 } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string }> };

/**
 * TEKA-V2-P03: the family pilot of one child (docs/v2-phase03/FAMILY_API.md; wire:
 * src/shared/contracts/v2/pilot-transport.ts; service: src/server/v2/pilot/family.ts).
 * - GET  /api/v2/pilot/children/{childId}[?lessonVersionId=…]: the child's pilot view (pure read), with the empty-day
 *   revision suggestion (TEKA-V2-P10B, ../../../../../server/v2/pilot/library.ts pilotRevisionSuggestion).
 * - POST /api/v2/pilot/children/{childId}: { type: "open", lessonVersionId[, replay: true, replayFromKey] } or
 *   { type: "transition", request } (strict JSON). A resent replay intent answers its one successor run with
 *   Idempotent-Replay: true.
 * Disabled (canUseV2 false): the no-store JSON 404 of an unknown path, decided before the path
 * parameters, the identity, the session, the database or any V2 module (dynamic imports on the enabled branch).
 * Enabled: withActor (session, request-context transaction, active verified non-staff adult; POST also the
 * exact Origin / Sec-Fetch-Site / application/json guard and the bounded strict body BEFORE any transaction),
 * then the service as teka_app under the row-level security of migration 0025. No privileged role.
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function GET(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2()) return notFound();
  const [{ withActor }, { learningAbort }, { lessonVersionParam, pilotAbort }, { pilotChildViewWithRevision }] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/v2/pilot/family"),
    import("@/server/v2/pilot/library"),
  ]);
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const lesson = lessonVersionParam(new URL(req.url));
      if (lesson === undefined) {
        return problem(422, "validation_failed", { requestId: ctx.requestId, errors: [{ field: "lessonVersionId", code: "invalid_lesson_version_id" }] });
      }
      // TEKA-V2-P10B: an empty day also names the latest earlier library lesson as a revision (read only, nothing recorded).
      return json(200, await pilotChildViewWithRevision(ctx.tx, actor, childId, lesson));
    },
    { abort: (e, requestId) => pilotAbort(e, requestId) ?? learningAbort(e, requestId) },
  );
}

export async function POST(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2()) return notFound();
  const [{ withActor }, { learningAbort }, { openPilotRun, pilotAbort, pilotProblem, pilotTransition }, { pilotAction }] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/v2/pilot/family"),
    import("@/shared/contracts/v2/pilot-transport"),
  ]);
  const { childId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const action = ctx.body;
      const r = action.type === "open" ? await openPilotRun(ctx.tx, actor, childId, action) : await pilotTransition(ctx.tx, actor, childId, action.request);
      // A committed refusal (an attempt ended as-is on a closed edition): answered, the write is kept.
      if (r.kind === "refused") return pilotProblem(r.status, r.code, r.errors, ctx.requestId);
      return json(r.status, r.body, r.replayed ? { "Idempotent-Replay": "true" } : undefined);
    },
    {
      mutating: true,
      body: pilotAction,
      abort: (e, requestId) => pilotAbort(e, requestId) ?? learningAbort(e, requestId),
    },
  );
}

/**
 * Any other method: indistinguishable from an absent route while disabled; 405 once enabled.
 * OPTIONS is exported explicitly: otherwise Next answers it automatically (204 + Allow) without calling any
 * handler, bypassing the disabled gate. This same-origin fixture API has no CORS preflight.
 * HEAD is not exported: Next delegates it to GET, which carries the gate.
 */
function otherMethod(): Response {
  if (!canUseV2()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "GET, HEAD, POST" } });
}

export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
