import { problem } from "@/server/http/problem";
import { serviceResponse } from "@/server/http/results";
import { withActor } from "@/server/http/route";
import { applyHandoffCookieRules } from "@/server/invitations/http";
import { invitationTokenFromCookie, invitationTokenHash } from "@/server/invitations/token";
import { acceptInvitation } from "@/server/services/invitations";
import { INVITATION_ACCESS_LIMIT, invitationAccessKey } from "@/server/services/rate-limit";
import { noFieldsBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/invitations/accept {} - token from the private handoff cookie only. Same
 * checks as the preview, re-run inside ONE transaction holding the invitation row lock:
 * 201 { householdId, membershipId, grants } (one caregiver membership + exactly the
 * proposed grants + invitation accepted + audit, all or nothing). A replay by the same
 * adult (any number, concurrent or later) answers 200 { membershipId, replay: true } with
 * the SAME membership id and creates or restores nothing. Refusals: those of the preview,
 * plus 409 already_member and 409 invitation_grants_stale. Acceptance is naturally
 * idempotent per addressee (the invitation row is the record), so no Idempotency-Key is
 * required and nothing token-related is stored outside the invitation's hash.
 */
export async function POST(req: Request): Promise<Response> {
  const token = invitationTokenFromCookie(req);
  const res = await withActor(
    req,
    async (actor, ctx) => {
      const hash = invitationTokenHash(token);
      if (!hash) return problem(404, "invitation_invalid", { requestId: ctx.requestId });
      return serviceResponse(await acceptInvitation(ctx.tx, actor, hash, ctx.requestId), ctx.requestId);
    },
    { mutating: true, body: noFieldsBody, limit: { key: invitationAccessKey, ...INVITATION_ACCESS_LIMIT } },
  );
  return applyHandoffCookieRules(res, { clearOnSuccess: true });
}
