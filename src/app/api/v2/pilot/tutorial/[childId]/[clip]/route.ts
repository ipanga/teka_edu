import { problem } from "@/server/http/problem";
import { canUseV2 } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ childId: string; clip: string }> };

/**
 * TEKA-V2-P04: GET /api/v2/pilot/tutorial/{childId}/{clip}: private narration of the mouse tutorial.
 * - Disabled (canUseV2 false, always in production): 404 before anything else is read.
 * - Enabled: withActor, then a cross-site / same-site fetch is 403; then the current child:read decision
 *   for THAT child (anything else: the same 404; archived: 409), as the pilot media route.
 * - `clip` only selects one of the fixed TUTORIAL_CLIPS: no ref, digest or path comes from the request,
 *   and no query parameter is accepted.
 * - After the transaction commits: the guarded manifest entry of that ref must be audio saying exactly
 *   the written sentence; its bytes are verified against the manifest SHA-256 and answered with the
 *   pilot media headers and range handling. Missing or different: 404; digest mismatch: 500.
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function GET(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2()) return notFound();
  const [{ withActor, AfterCommit }, { learningAbort }, { authorizeRead, refuse }, { normalizeUuid }, media, { TUTORIAL_CLIPS }] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/services/learning"),
    import("@/server/services/ids"),
    import("@/server/v2/pilot/media"),
    import("@/components/v2/pilot-tutorial/logic"),
  ]);
  const { childId, clip } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const site = req.headers.get("sec-fetch-site");
      if (site !== null && site !== "same-origin" && site !== "none") refuse(403, "forbidden");
      const wanted = Object.values(TUTORIAL_CLIPS).find((c) => c.slug === clip) ?? refuse(404, "not_found");
      if (new URL(req.url).search !== "") refuse(404, "not_found");
      const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
      const facts = await authorizeRead(ctx.tx, actor, cid);
      if (facts.archived) refuse(409, "child_archived");
      // Canonical: invited households only. Narration is served from the release store.
      const { pilotClock } = await import("@/server/v2/release/clock");
      if (!(await pilotClock(ctx.tx, facts.householdId))) refuse(404, "not_found");
      return new AfterCommit(async () => {
        const absent = () => problem(404, "not_found", { requestId: ctx.requestId });
        const broken = () => problem(500, "internal_error", { requestId: ctx.requestId });
        try {
          const loaded = await media.loadPilotMediaIndex();
          if (!loaded.ok) return absent();
          const entry = loaded.index.byRef.get(wanted.ref);
          if (entry?.kind !== "audio" || entry.transcriptFr !== wanted.textFr) return absent();
          const file = await media.readPilotMediaFile(loaded.index, entry.sha256);
          if (!file.ok) return file.error === "integrity" ? broken() : absent();
          return media.pilotMediaResponse(file.entry, file.body, req, ctx.requestId);
        } catch {
          return broken();
        }
      });
    },
    { abort: learningAbort },
  );
}

/** Any other method: 404 while disabled, 405 once enabled. HEAD is delegated by Next to GET. */
function otherMethod(): Response {
  if (!canUseV2()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "GET, HEAD" } });
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
