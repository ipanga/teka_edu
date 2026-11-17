/**
 * Workstream A (owner directive 2026-11-17): the local app is reachable under TWO loopback host names on the same port
 * (e.g. http://localhost:3006 and http://127.0.0.1:3006: the container port is published on 127.0.0.1, and documents
 * name both). Cookies are host-only and keyed by host NAME, so a session opened on the APP_ORIGIN host is invisible on
 * the other one: every protected page opened there ends on the sign-in form although the session is valid.
 *
 * loopbackAliasTarget returns the SAME path on APP_ORIGIN for such a request, or null. Narrow by construction:
 * - only when APP_ORIGIN itself is a loopback origin (a public origin, e.g. behind a reverse proxy, never redirects:
 *   no loop on a rewritten Host header);
 * - only when the request's Host is ANOTHER loopback name with the SAME port;
 * - GET / HEAD only;
 * - the target is built from APP_ORIGIN and only its PATHNAME is assigned (never `new URL(input, base)`), after a shape
 *   check; it carries no query. The Host header and the path can never choose the origin (no open redirect).
 * The caller applies it to the protected page areas only (the container healthcheck's /connexion is untouched).
 *
 * aliasQuery (integration review 11:14): the alias redirect is the SAME page of the SAME app on its canonical host name,
 * not a sign-in or MFA return, so the page's own query is kept (family pages read it, e.g. ?au= and ?foyer=). It is
 * re-serialised by URLSearchParams (never copied raw), Next's internal `_rsc` is dropped, and an oversized query is
 * dropped whole (never truncated). The caller assigns it to `URL.search` of the fixed target: the origin and the path
 * cannot change. It is never logged and never reaches /connexion (src/shared/return-to.ts stays path-only).
 */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SAFE_PATH = /^\/(?:[A-Za-z0-9._~%!$&'()*+,;=:@-]+\/?)*$/;

export function loopbackAliasTarget(method: string, host: string | null, pathname: string, app: { appUrl: URL; appOrigin: string }): URL | null {
  if ((method !== "GET" && method !== "HEAD") || !host) return null;
  if (!LOOPBACK.has(app.appUrl.hostname)) return null;
  let seen: URL;
  try {
    seen = new URL(`${app.appUrl.protocol}//${host}`);
  } catch {
    return null;
  }
  if (seen.host === app.appUrl.host || !LOOPBACK.has(seen.hostname) || seen.port !== app.appUrl.port) return null;
  if (pathname.length > 2048 || !SAFE_PATH.test(pathname)) return null;
  const target = new URL(app.appOrigin);
  target.pathname = pathname;
  return target.origin === app.appOrigin && target.pathname === pathname && target.search === "" ? target : null;
}

export const ALIAS_QUERY_MAX_LENGTH = 2048;

/** The page's own query for the fixed-origin alias target ("" when absent, internal only or oversized). */
export function aliasQuery(params: URLSearchParams): string {
  const sp = new URLSearchParams(params);
  sp.delete("_rsc");
  const q = sp.toString();
  return q.length > 0 && q.length <= ALIAS_QUERY_MAX_LENGTH ? `?${q}` : "";
}
