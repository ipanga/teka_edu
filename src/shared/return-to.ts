/**
 * Return to the interrupted EDITORIAL page after a sign-in (owner directive 2026-11-17 §4.3: « revenir à la page
 * autorisée après la connexion, avec des destinations validées de même origine »).
 *
 * The value travels as ?retour= on /connexion and /connexion/deux-etapes. It is DATA from the request, so it is
 * honoured only when it is a plain, same-origin PATH inside the editorial area, from a strict character set:
 * - starts with "/pedagogie" (the only area that sets it: src/proxy.ts and the editorial page guard); no scheme, no
 *   host, no "//", no backslash, no "%" or "." / ".." segment, no fragment;
 * - NO query string at all (integration review: no editorial page reads one, and arbitrary query keys / values are
 *   never carried through /connexion or the MFA step). A value with "?" is refused, never truncated;
 * - at most RETURN_MAX_LENGTH characters.
 * Anything else is ignored (the usual default destination is used). It is never an authorisation: the page it names
 * repeats the full server-side session, MFA and SQL role checks like any other request. Pure: used on the server
 * (pages, proxy) and again in the browser before navigating (defence in depth).
 */
export const RETURN_PARAM = "retour";
export const RETURN_MAX_LENGTH = 300;
/** Request header set ONLY by the proxy (a client-sent one is removed) for the editorial page guard. */
export const RETURN_HEADER = "x-teka-return-path";

const PATH = /^\/pedagogie(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*\/?$/;

export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > RETURN_MAX_LENGTH) return null;
  return PATH.test(value) ? value : null;
}

export type SignInState = "connexion-requise" | "session-expiree";

/** /connexion with a fixed state and, when it is safe, the return path. */
export function signInPath(etat: SignInState, retour: string | null | undefined): string {
  const r = safeReturnPath(retour);
  return `/connexion?etat=${etat}${r ? `&${RETURN_PARAM}=${encodeURIComponent(r)}` : ""}`;
}

/** The MFA step URL of a sign-in that carries a return path. */
export function mfaStepPath(retour: string | null | undefined): string {
  const r = safeReturnPath(retour);
  return r ? `/connexion/deux-etapes?${RETURN_PARAM}=${encodeURIComponent(r)}` : "/connexion/deux-etapes";
}
