import { getEnv } from "@/server/config/env";
import { problem, PRIVATE_HEADERS } from "@/server/http/problem";
import { checkSameOriginJson, newRequestId, readJson, validate } from "@/server/http/request";
import { clearedInvitationCookie } from "@/server/invitations/token";
import { noFieldsBody } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/invitations/handoff/clear {} - "Pas maintenant" / cancel: forgets the
 * invitation token held in the private cookie (same name, same single path). Signed in or
 * not; same-origin JSON only; 204. Nothing is changed in the database.
 */
export async function POST(req: Request): Promise<Response> {
  const requestId = newRequestId();
  try {
    const guard = checkSameOriginJson(req, getEnv().appOrigin, requestId);
    if (guard) return guard;
    const raw = await readJson(req, requestId);
    if (!raw.ok) return raw.response;
    const v = validate(noFieldsBody, raw.value, requestId);
    if (!v.ok) return v.response;
    const headers = new Headers(PRIVATE_HEADERS);
    headers.set("X-Request-Id", requestId);
    headers.append("Set-Cookie", clearedInvitationCookie());
    return new Response(null, { status: 204, headers });
  } catch {
    return problem(500, "internal_error", { requestId });
  }
}
