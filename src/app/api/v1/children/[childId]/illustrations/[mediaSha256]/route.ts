import { problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { householdMedia, mediaResponse } from "@/server/editorial/service";
import { learningAbort } from "@/server/learning/http";
import { normalizeUuid } from "@/server/services/ids";
import { authorizeRead } from "@/server/services/learning";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/children/{cid}/illustrations/{mediaSha256} (Phase 3D.2): the raster bytes of an
 * illustration of a lesson the child may see - currently available for its open enrollment, or
 * pinned by one of its own sessions. child:read on current facts (owner or granted caregiver;
 * anything else the same 404); a known hash alone is never enough. no-store, nosniff, sandboxed.
 */
export async function GET(req: Request, { params }: { params: Promise<{ childId: string; mediaSha256: string }> }): Promise<Response> {
  const { childId, mediaSha256 } = await params;
  const cid = normalizeUuid(childId);
  return withActor(
    req,
    async (actor, ctx) => {
      if (!cid || !/^[0-9a-f]{64}$/.test(mediaSha256)) return problem(404, "not_found", { requestId: ctx.requestId });
      await authorizeRead(ctx.tx, actor, cid);
      const m = await householdMedia(ctx.tx, cid, mediaSha256);
      return m ? mediaResponse(m) : problem(404, "not_found", { requestId: ctx.requestId });
    },
    { abort: learningAbort },
  );
}
