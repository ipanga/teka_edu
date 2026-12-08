/**
 * Next.js proxy (Node.js runtime), for page requests only (API routes excluded):
 * 1. a per-request CSP nonce (no 'unsafe-inline' scripts or styles);
 * 2. on protected pages (/app, /bienvenue, /admin, /pedagogie): server-side session (identity)
 *    resolution with sliding refresh (Set-Cookie is possible here, not in RSC), a
 *    redirect to /connexion when there is no usable session, and the HTTP status of the
 *    staff-area decision (403; for /pedagogie decideEditorialPage, closed unless the explicit
 *    editorial fixture mode is on). Pages repeat the full actor check themselves: the proxy
 *    is not the authorisation boundary.
 * Workstream A (owner directive 2026-11-17, repeated sign-in during normal navigation):
 * 3. a protected page opened under the OTHER loopback host name of this app (127.0.0.1 versus localhost, same port)
 *    is sent to the SAME path on APP_ORIGIN before any session lookup: cookies are host-only, so on the alias the
 *    valid session is invisible and every page used to end on the sign-in form. Loopback origins only (a non-loopback
 *    APP_ORIGIN, e.g. behind a reverse proxy, is never redirected), GET / HEAD only, fixed target origin and a
 *    shape-checked pathname (no open redirect); the page's own query is re-serialised onto that fixed target (same
 *    page, same app: family pages read ?au= / ?foyer=), never logged and never carried into /connexion;
 * 4. on /pedagogie only, the sign-in redirect says WHY (« session-expiree » after the 30 min idle / 8 h absolute end)
 *    and carries the validated return PATH (src/shared/return-to.ts; never a query); the policy itself is unchanged.
 *    Other areas keep their accepted URLs exactly. The proxy performs no session lookup for the public /connexion
 *    pages, and those pages perform none themselves; the public shell's header status (mode "public_status") never
 *    touches the idle clock nor deletes an idle-only expired session;
 * 5. one line of safe instrumentation per refused protected navigation or alias redirect: the denial code, the area
 *    and the host kind only (no path, identifier, cookie or address).
 */
import { NextResponse, type NextRequest } from "next/server";
import { resolveIdentity } from "@/server/actor/actor";
import { getAuth } from "@/server/auth/instance";
import { adminConsoleModeOrClosed } from "@/server/admin/config";
import { decideAdminArea, decideEditorialPage, type StaffArea } from "@/server/authz/policy";
import { getEnv } from "@/server/config/env";
import { PRODUCTION_EDGE, PRODUCTION_HSTS } from "@/server/config/production";
import { aliasQuery, loopbackAliasTarget } from "@/server/config/loopback-alias";
import { getDb } from "@/server/db/client";
import { ingressRefusal } from "@/server/http/ingress";
import { editorialPageMode } from "@/server/editorial/config";
import { DISPLAY_HINT_HEADER } from "@/server/pages/display";
import { DISPLAY_PARAM } from "@/shared/links";
import { RETURN_HEADER, safeReturnPath, signInPath } from "@/shared/return-to";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAMILY_PREFIXES = ["/app", "/bienvenue"];
const STAFF_PREFIXES: [string, StaffArea][] = [
  ["/admin", "admin"],
  ["/pedagogie", "pedagogie"],
];

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function navLog(event: string, area: string, host: "app" | "alias"): void {
  console.info(`[auth-nav] ${event} area=${area} host=${host}`);
}

function contentSecurityPolicy(nonce: string, secure: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'none'",
    ...(secure ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** Requests the proxy did not handle before the production ingress gate (API routes, router prefetches). */
function passThrough(request: NextRequest): boolean {
  const path = request.nextUrl.pathname;
  return path.startsWith("/api/") || request.headers.has("next-router-prefetch") || request.headers.get("purpose") === "prefetch";
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const env = getEnv();
  // 0. OVH production readiness (QA #7): in production, every page, prefetch and /api/v1 request must come through the
  //    Teka edge (valid proof + trusted chain) BEFORE any session lookup or database work; otherwise the shared fixed
  //    403. Local / test / ci: no-op. Liveness / readiness (/api/health*) are not matched.
  const refused = ingressRefusal(request.headers, env.production, request.nextUrl.pathname.startsWith("/api/") ? "api" : "page");
  if (refused) return new NextResponse(refused.body, { status: refused.status, headers: refused.headers });
  // Exactly the previous behaviour for what the earlier matcher excluded: untouched, no header added or removed.
  if (passThrough(request)) return NextResponse.next();
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, env.secureCookies);
  const forwarded = new Headers(request.headers);
  forwarded.set("x-nonce", nonce);
  forwarded.set("Content-Security-Policy", csp);
  // OVH production readiness: the edge-proof secret never reaches a page or component.
  forwarded.delete(PRODUCTION_EDGE.proofHeader);
  // Display hint of family links (?foyer=, correction R44): forwarded to the page and its
  // not-found boundary as a header only the proxy sets (a client-sent one is replaced or
  // removed). A hint, never an authorisation: pages re-validate it against memberships.
  const hint = request.nextUrl.searchParams.get(DISPLAY_PARAM);
  if (hint === null) forwarded.delete(DISPLAY_HINT_HEADER);
  else forwarded.set(DISPLAY_HINT_HEADER, UUID.test(hint) ? hint.toLowerCase() : "invalid");

  const path = request.nextUrl.pathname;
  const family = FAMILY_PREFIXES.some((p) => under(path, p));
  const staffArea = STAFF_PREFIXES.find(([p]) => under(path, p))?.[1];
  // The return path is set here only (never taken from the client) for the editorial page guard.
  forwarded.delete(RETURN_HEADER);

  let setCookies: string[] = [];
  let status: number | undefined;
  if (family || staffArea) {
    const area = staffArea ?? "family";
    // The target is APP_ORIGIN + a shape-checked pathname; the SAME page's own query is then re-serialised onto it
    // (integration review 11:14: /app pages rely on it). The query never reaches /connexion (retour is path-only).
    const alias = loopbackAliasTarget(request.method, request.headers.get("host"), path, env);
    if (alias) {
      alias.search = aliasQuery(request.nextUrl.searchParams);
      navLog("loopback-alias-redirect", area, "alias");
      const res = NextResponse.redirect(alias, 307);
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    const retour = staffArea === "pedagogie" ? safeReturnPath(path) : null;
    if (retour) forwarded.set(RETURN_HEADER, retour);
    // Identity only (identity tables): household data is read by the page itself, inside
    // its own request-context transaction.
    const r = await resolveIdentity(getAuth(), getDb(), request.headers, { refresh: true });
    setCookies = r.setCookies;
    if (r.resolution.kind === "denied" && (r.resolution.code === "unauthenticated" || r.resolution.code === "session_expired")) {
      navLog(`denied code=${r.resolution.code}`, area, "app");
      // /pedagogie: the reason and the return path; every other area keeps its accepted URL exactly.
      const to = staffArea === "pedagogie" ? signInPath(r.resolution.code === "session_expired" ? "session-expiree" : "connexion-requise", retour) : "/connexion?etat=connexion-requise";
      const res = NextResponse.redirect(new URL(to, env.appOrigin), 303);
      for (const c of setCookies) res.headers.append("Set-Cookie", c);
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    if (staffArea) {
      // Phase 3D.3: /pedagogie opens only in the explicit editorial fixture mode, for an MFA
      // editorial staff identity; the page repeats the full check (SQL roles, disposable database).
      // TEKA-V2-P07C: /admin opens only in the explicit local Superadmin console mode (decideAdminArea), for an MFA
      // Superadmin identity; the page repeats the full check in SQL. Disabled (every release build): unchanged refusal.
      const d = staffArea === "pedagogie" ? decideEditorialPage(r.resolution, editorialPageMode()) : decideAdminArea(r.resolution, adminConsoleModeOrClosed());
      if (!d.allow) status = d.status;
    }
  }

  const res = status
    ? NextResponse.rewrite(request.nextUrl, { status, request: { headers: forwarded } })
    : NextResponse.next({ request: { headers: forwarded } });
  res.headers.set("Content-Security-Policy", csp);
  // Production only (exact HTTPS origin): HSTS for this host, without includeSubDomains or preload (owner decision).
  if (env.production) res.headers.set("Strict-Transport-Security", PRODUCTION_HSTS);
  for (const c of setCookies) res.headers.append("Set-Cookie", c);
  return res;
}

// The first entry is the unchanged page matcher (non-prefetch pages: full proxy). The next three exist ONLY so the
// production ingress gate also sees /api/v1 requests and page prefetches; in every other case the proxy passes them
// through untouched (passThrough), exactly as when they were not matched. Next.js parses this object statically: every
// value must be a literal (no shared constant).
export const config = {
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    { source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)", has: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)", has: [{ type: "header", key: "purpose", value: "prefetch" }] },
    { source: "/api/v1/:path*" },
  ],
};
