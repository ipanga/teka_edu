import { problem } from "@/server/http/problem";
import { canUseV2Foundations } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ sha256: string }> };

/**
 * TEKA-V2-P03: GET /api/v2/pilot/media/{sha256}?child={uuid} (docs/v2-phase03/MEDIA.md). Fixture-only pilot media.
 * - Disabled (canUseV2Foundations false: the default, and always in production): the no-store JSON 404 of an unknown
 *   path, decided before the path parameters, the identity, the session, the database, the filesystem or any V2
 *   module (dynamic imports on the enabled branch only).
 * - Enabled: withActor (session, request-context transaction, active verified non-staff adult); then a cross-site /
 *   same-site fetch (Sec-Fetch-Site) is 403; then the digest segment (64 lower-case hex) and exactly one `child` uuid
 *   query parameter (anything else: 404); then the V1 child:read decision on current facts for THAT child (owner or
 *   granted caregiver of its active household; the household is derived from the child row, never supplied; anything
 *   else the same 404); an archived child is 409 child_archived. Then, in the same transaction, the entitlement of
 *   THAT child to the digest (media.pilotMediaGrant: the pilot read gate, the child's own open V2 enrollment route,
 *   its visible edition(s) on the fixture day or editions the child already has attempts on; refs collected from
 *   re-validated lessons only); no grant: the same 404. Only once the transaction has committed are the manifest
 *   loaded, a permitted alias of the digest required, and the bytes read and verified (AfterCommit: no database
 *   connection is held during disk I/O).
 * - Answers: 200 whole file, 206 one byte range, 416 unsatisfiable range; private, no-store, same-origin
 *   (Cross-Origin-Resource-Policy), nosniff. Not granted / no permitted alias / unusable fixture: 404; digest
 *   mismatch on disk: 500.
 */
function notFound(): Response {
  return problem(404, "not_found");
}

export async function GET(req: Request, { params }: Params): Promise<Response> {
  if (!canUseV2Foundations()) return notFound();
  const [{ withActor, AfterCommit }, { learningAbort }, { authorizeRead, refuse }, media] = await Promise.all([
    import("@/server/http/route"),
    import("@/server/learning/http"),
    import("@/server/services/learning"),
    import("@/server/v2/pilot/media"),
  ]);
  const { sha256 } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const site = req.headers.get("sec-fetch-site");
      if (site !== null && site !== "same-origin" && site !== "none") refuse(403, "forbidden");
      const target = media.pilotMediaRequest(sha256, new URL(req.url)) ?? refuse(404, "not_found");
      const facts = await authorizeRead(ctx.tx, actor, target.childId);
      if (facts.archived) refuse(409, "child_archived");
      const grant = (await media.pilotMediaGrant(ctx.tx, { householdId: facts.householdId, childId: target.childId }, target.sha256)) ?? refuse(404, "not_found");
      return new AfterCommit(() => media.servePilotMedia(grant, req, ctx.requestId));
    },
    { abort: learningAbort },
  );
}

/**
 * Any other method: indistinguishable from an absent route while disabled; 405 once enabled (read-only resource).
 * OPTIONS is exported explicitly so Next never answers it automatically past the gate; HEAD is delegated by Next to
 * GET (same gate, same authorisation, no body).
 */
function otherMethod(): Response {
  if (!canUseV2Foundations()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "GET, HEAD" } });
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
