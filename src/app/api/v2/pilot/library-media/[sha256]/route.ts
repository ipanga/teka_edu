import { problem } from "@/server/http/problem";
import { canUseV2Foundations } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ sha256: string }> };

/**
 * GET /api/v2/pilot/library-media/{sha256}?child={uuid}: media of the child library only (fixture only). Same gate,
 * request checks and serving as /api/v2/pilot/media (verified, bounded, one byte range, bytes read after commit);
 * only the entitlement differs: pilotLibraryMediaGrant, re-decided on every request from the editions the library
 * lists for THIS child (current child:read). A digest alone, or another child's, grants nothing: the same 404.
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function GET(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2Foundations()) return notFound();
  const [{ withActor, AfterCommit }, { learningAbort }, { refuse }, media, { pilotLibraryMediaGrant }] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/services/learning"),
    import("@/server/v2/pilot/media"),
    import("@/server/v2/pilot/library"),
  ]);
  const { sha256 } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const site = req.headers.get("sec-fetch-site");
      if (site !== null && site !== "same-origin" && site !== "none") refuse(403, "forbidden");
      const target = media.pilotMediaRequest(sha256, new URL(req.url)) ?? refuse(404, "not_found");
      const grant = (await pilotLibraryMediaGrant(ctx.tx, actor, target.childId, target.sha256)) ?? refuse(404, "not_found");
      return new AfterCommit(() => media.servePilotMedia(grant, req, ctx.requestId));
    },
    { abort: learningAbort },
  );
}

/** As /api/v2/pilot/media: absent while disabled, 405 once enabled (read-only resource). */
function otherMethod(): Response {
  if (!canUseV2Foundations()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "GET, HEAD" } });
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
