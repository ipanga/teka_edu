/**
 * Cookie namespace of this application build. Cookies are scoped by host and path, NOT by
 * port: the accepted Phase 3A stack on localhost:3000 uses the "teka" prefix, the
 * accepted Phase 3B stack on localhost:3001 uses "teka3b" and the accepted Phase 3C stack
 * (localhost:3002, fixture app 127.0.0.1:3003) uses "teka3c", so this Phase 3D build
 * (localhost:3004, fixture app 127.0.0.1:3005) uses "teka3d". This Phase 3E build uses the fixed
 * "teka3e" for EVERY cookie it sets, including the display cookie below, so it never overwrites or
 * reads an EARLIER stack's cookies on the same host (the prefix value only; no authentication logic
 * changed). WITHIN Phase 3E the canonical app (localhost:3006) and the labelled rehearsal app
 * (127.0.0.1:3007) share these names: they are kept apart only because the cookies are host-only and
 * the two HOST NAMES differ (cookies ignore the port). Each app must therefore always be opened
 * under its own host name (docs/phase3e/OPERATOR_COMMANDS.md; pinned by tests/unit/phase3e-stack).
 * Attributes are unchanged (HttpOnly, SameSite=Lax, host-only, Secure on HTTPS origins).
 */
export const COOKIE_PREFIX = "teka3e";
export const SESSION_COOKIE = `${COOKIE_PREFIX}.session_token`;

/**
 * Which of the adult's households the family pages DISPLAY when the page itself does not
 * name a resource. Non-authoritative: it is re-validated against the adult's current
 * memberships on every request, never used to authorise anything, and child pages always
 * display the household of the child row instead. Written only by the same-origin
 * POST /api/v1/display-household route after a membership check (never by an RSC render).
 */
export const DISPLAY_HOUSEHOLD_COOKIE = `${COOKIE_PREFIX}.display_household`;
export const DISPLAY_HOUSEHOLD_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Invitation handoff (Phase 3B.2). The e-mailed link carries the token in the URL
 * FRAGMENT only; the page /invitation/ouvrir reads it once, removes it from the address
 * bar and posts it to POST /api/v1/invitations/handoff, which stores it in this cookie:
 * HttpOnly, SameSite=Lax, host-only, Secure on HTTPS origins, and scoped to EXACTLY ONE
 * path, the invitation API (a cookie cannot carry two paths). The browser therefore sends
 * it only to /api/v1/invitations/* (preview, accept, clear): never to pages, never to
 * any other API. It survives sign-in, sign-up and e-mail verification (those flows never
 * touch it) and is cleared on acceptance, on a wrong account, on an expired, revoked,
 * used or unknown invitation, and on cancel. Short-lived: the anonymous, format-only
 * handoff (no database lookup) sets 30 minutes; an authenticated preview then shortens it
 * to the invitation's remaining validity when that comes first. The server's expiry check
 * stays authoritative on every preview and accept. Apart from that fragment and the
 * handoff POST body, the token is never put in a URL, a log, web storage or evidence.
 */
export const INVITATION_COOKIE = `${COOKIE_PREFIX}.invitation`;
export const INVITATION_COOKIE_PATH = "/api/v1/invitations";
export const INVITATION_COOKIE_MAX_AGE_SECONDS = 30 * 60;

/**
 * Limited MFA challenge (Phase 3B.3, note §3): an opaque 32-byte token whose SHA-256 is
 * stored in auth_mfa_challenge. HttpOnly, SameSite=Strict, Secure on HTTPS, ONE path:
 * the browser sends it only to /api/v1/mfa/*, which never reads the session cookie, and
 * no other route reads it. It is not a session: no family, account, admin or native route
 * accepts it, and teka_ctx_user() cannot see it. Max-Age = the challenge's remaining TTL.
 */
export const MFA_COOKIE = `${COOKIE_PREFIX}.mfa`;
export const MFA_COOKIE_PATH = "/api/v1/mfa";
