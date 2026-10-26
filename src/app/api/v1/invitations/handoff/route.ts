import { getEnv } from "@/server/config/env";
import { problem, PRIVATE_HEADERS } from "@/server/http/problem";
import { checkSameOriginJson, newRequestId, readJson, validate } from "@/server/http/request";
import { clearedInvitationCookie, invitationCookie, isWellFormedInvitationToken } from "@/server/invitations/token";
import { handoffBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/invitations/handoff { token } - called once by /invitation/ouvrir with the
 * token it read from the link's FRAGMENT (which never reaches a server, a log or a
 * Referer). Signed in or not. Same-origin JSON only. Checks the FORMAT only (no database
 * read: answering whether a token exists before sign-in would be an oracle for anonymous
 * visitors) and stores the token in the private HttpOnly cookie scoped to
 * /api/v1/invitations (src/server/config/cookies.ts). 204, no body. A malformed token:
 * 404 invitation_invalid and the cookie cleared. The token is never echoed or logged.
 */
export async function POST(req: Request): Promise<Response> {
  const requestId = newRequestId();
  try {
    const guard = checkSameOriginJson(req, getEnv().appOrigin, requestId);
    if (guard) return guard;
    const raw = await readJson(req, requestId);
    if (!raw.ok) return raw.response;
    const v = validate(handoffBody, raw.value, requestId);
    if (!v.ok) return v.response;
    if (!isWellFormedInvitationToken(v.data.token)) return problem(404, "invitation_invalid", { requestId, headers: { "Set-Cookie": clearedInvitationCookie() } });
    const headers = new Headers(PRIVATE_HEADERS);
    headers.set("X-Request-Id", requestId);
    headers.append("Set-Cookie", invitationCookie(v.data.token));
    return new Response(null, { status: 204, headers });
  } catch {
    return problem(500, "internal_error", { requestId });
  }
}
