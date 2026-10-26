import { INVITATION_COOKIE_MAX_AGE_SECONDS } from "@/server/config/cookies";
import { problem } from "@/server/http/problem";
import { serviceResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { applyHandoffCookieRules } from "@/server/invitations/http";
import { clearedInvitationCookie, invitationCookie, invitationTokenFromCookie, invitationTokenHash } from "@/server/invitations/token";
import { previewInvitation } from "@/server/services/invitations";
import { INVITATION_ACCESS_LIMIT, invitationAccessKey } from "@/server/services/rate-limit";
import { noFieldsBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/invitations/preview {} - the token comes ONLY from the private handoff
 * cookie (never from this request's URL or body; it travelled once in the e-mailed link's
 * fragment and the handoff POST body). Signed-in, active adult whose VERIFIED address is the
 * invited one: 200 { status: "pending", grants: [{ preferredName, permission }], expiresAt }
 * (no household id or label, no child id), or { status: "accepted" } for their own
 * accepted invitation. Everyone else gets the generic answers: 401 unauthenticated,
 * 403 email_unverified, 403 invitation_wrong_account (no detail), 410 invitation_expired /
 * invitation_revoked / invitation_used, 404 invitation_invalid (missing, malformed or
 * unknown token), 409 invitation_grants_stale, 429 rate_limited. POST (not GET): it is
 * bound to a private cookie and may clear it; it changes no household data.
 */
export async function POST(req: Request): Promise<Response> {
  const token = invitationTokenFromCookie(req);
  const res = await withActor(
    req,
    async (actor, ctx) => {
      const hash = invitationTokenHash(token);
      if (!hash) return problem(404, "invitation_invalid", { requestId: ctx.requestId });
      const { result, expiresAt } = await previewInvitation(ctx.tx, actor, hash, ctx.requestId);
      const res = serviceResponse(result, ctx.requestId);
      if (result.kind === "ok" && result.body.status === "accepted") {
        // Their own invitation was already accepted: nothing left to hand off.
        res.headers.append("Set-Cookie", clearedInvitationCookie());
        return res;
      }
      // Short-lived handoff: never outlives the invitation itself.
      const left = expiresAt ? (expiresAt.getTime() - Date.now()) / 1000 : Infinity;
      if (token && left < INVITATION_COOKIE_MAX_AGE_SECONDS) res.headers.append("Set-Cookie", invitationCookie(token, left));
      return res;
    },
    { mutating: true, body: noFieldsBody, limit: { key: invitationAccessKey, ...INVITATION_ACCESS_LIMIT } },
  );
  return applyHandoffCookieRules(res, { clearOnSuccess: false });
}
