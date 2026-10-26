/**
 * Invitation tokens (Phase 3B.2): 32 random bytes from the operating system's CSPRNG,
 * encoded base64url (43 characters, no padding) for the e-mailed link. Only the SHA-256
 * of the RAW 32 bytes is ever stored (household_invitation.token_hash). The plaintext
 * exists in server memory between creation and the e-mail, then only in the e-mail and,
 * after the handoff, in the private HttpOnly cookie. It is never logged, audited, stored in
 * an idempotency record or returned by any API.
 */
import { createHash, randomBytes } from "node:crypto";
import { getEnv } from "../config/env";
import { INVITATION_COOKIE, INVITATION_COOKIE_MAX_AGE_SECONDS, INVITATION_COOKIE_PATH } from "../config/cookies";

export const TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function newInvitationToken(): { token: string; hash: string } {
  const raw = randomBytes(TOKEN_BYTES);
  return { token: raw.toString("base64url"), hash: createHash("sha256").update(raw).digest("hex") };
}

/** The hash of a well-formed token (exactly 32 bytes once decoded), otherwise null. */
export function invitationTokenHash(token: string | null | undefined): string | null {
  if (typeof token !== "string" || !TOKEN_FORMAT.test(token)) return null;
  const raw = Buffer.from(token, "base64url");
  if (raw.length !== TOKEN_BYTES || raw.toString("base64url") !== token) return null;
  return createHash("sha256").update(raw).digest("hex");
}

export function isWellFormedInvitationToken(token: unknown): token is string {
  return typeof token === "string" && invitationTokenHash(token) !== null;
}

/** The invitation link: the token travels in the fragment (never sent to a server). */
export function invitationLink(appOrigin: string, token: string): string {
  return `${appOrigin}/invitation/ouvrir#jeton=${token}`;
}

/** Reads the handoff cookie from a request (null when absent). */
export function invitationTokenFromCookie(req: Request): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === INVITATION_COOKIE) return part.slice(eq + 1);
  }
  return null;
}

function attributes(maxAge: number, secure: boolean): string {
  return `Path=${INVITATION_COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Set-Cookie value storing the token (validated by the caller); never longer than 30 minutes. */
export function invitationCookie(token: string, maxAgeSeconds = INVITATION_COOKIE_MAX_AGE_SECONDS, secure = getEnv().secureCookies): string {
  return `${INVITATION_COOKIE}=${token}; ${attributes(Math.max(1, Math.min(INVITATION_COOKIE_MAX_AGE_SECONDS, Math.floor(maxAgeSeconds))), secure)}`;
}

/** Set-Cookie value clearing the handoff cookie (same name, same single path). */
export function clearedInvitationCookie(secure = getEnv().secureCookies): string {
  return `${INVITATION_COOKIE}=; ${attributes(0, secure)}`;
}
