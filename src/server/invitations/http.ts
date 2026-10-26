/**
 * Handoff-cookie rules shared by POST /api/v1/invitations/preview and /accept.
 *
 * KEPT on 401 (not signed in yet), 403 email_unverified / suspended / staff, 409, 429 and
 * 500: the adult can still sign in, sign up, verify the address or retry with the same
 * link. CLEARED on the final answers for this token: wrong account, unknown/invalid
 * token, expired, revoked or used invitation, and after an acceptance (or its replay).
 * Applies to refusals returned as values AND to refusals thrown after a write (mapped by
 * withActor), so the decision is taken on the final response.
 */
import { clearedInvitationCookie } from "./token";

const CLEAR_CODES = new Set(["invitation_wrong_account", "invitation_invalid", "invitation_expired", "invitation_revoked", "invitation_used"]);

export async function applyHandoffCookieRules(res: Response, opts: { clearOnSuccess: boolean; secure?: boolean }): Promise<Response> {
  let clear = false;
  if (res.ok) {
    clear = opts.clearOnSuccess;
  } else if ((res.headers.get("content-type") ?? "").startsWith("application/problem+json")) {
    const code = ((await res.clone().json().catch(() => null)) as { code?: unknown } | null)?.code;
    clear = typeof code === "string" && CLEAR_CODES.has(code);
  }
  if (clear) res.headers.append("Set-Cookie", opts.secure === undefined ? clearedInvitationCookie() : clearedInvitationCookie(opts.secure));
  return res;
}
