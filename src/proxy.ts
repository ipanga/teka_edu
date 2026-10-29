/**
 * Next.js proxy (Node.js runtime), for page requests only (API routes excluded):
 * 1. a per-request CSP nonce (no 'unsafe-inline' scripts or styles);
 * 2. on protected pages (/app, /bienvenue, /admin, /pedagogie): server-side session (identity)
 *    resolution with sliding refresh (Set-Cookie is possible here, not in RSC), a
 *    redirect to /connexion when there is no usable session, and the HTTP status of the
 *    staff-area decision (403; for /pedagogie decideEditorialPage, closed unless the explicit
 *    editorial fixture mode is on). Pages repeat the full actor check themselves: the proxy
 *    is not the authorisation boundary.
 */
import { NextResponse, type NextRequest } from "next/server";
import { resolveIdentity } from "@/server/actor/actor";
import { getAuth } from "@/server/auth/instance";
import { decideEditorialPage, decideStaffArea, type StaffArea } from "@/server/authz/policy";
import { getEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { editorialPageMode } from "@/server/editorial/config";
import { DISPLAY_HINT_HEADER } from "@/server/pages/display";
import { DISPLAY_PARAM } from "@/shared/links";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAMILY_PREFIXES = ["/app", "/bienvenue"];
const STAFF_PREFIXES: [string, StaffArea][] = [
  ["/admin", "admin"],
  ["/pedagogie", "pedagogie"],
];

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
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

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const env = getEnv();
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, env.secureCookies);
  const forwarded = new Headers(request.headers);
  forwarded.set("x-nonce", nonce);
  forwarded.set("Content-Security-Policy", csp);
  // Display hint of family links (?foyer=, correction R44): forwarded to the page and its
  // not-found boundary as a header only the proxy sets (a client-sent one is replaced or
  // removed). A hint, never an authorisation: pages re-validate it against memberships.
  const hint = request.nextUrl.searchParams.get(DISPLAY_PARAM);
  if (hint === null) forwarded.delete(DISPLAY_HINT_HEADER);
  else forwarded.set(DISPLAY_HINT_HEADER, UUID.test(hint) ? hint.toLowerCase() : "invalid");

  const path = request.nextUrl.pathname;
  const family = FAMILY_PREFIXES.some((p) => under(path, p));
  const staffArea = STAFF_PREFIXES.find(([p]) => under(path, p))?.[1];

  let setCookies: string[] = [];
  let status: number | undefined;
  if (family || staffArea) {
    // Identity only (identity tables): household data is read by the page itself, inside
    // its own request-context transaction.
    const r = await resolveIdentity(getAuth(), getDb(), request.headers, { refresh: true });
    setCookies = r.setCookies;
    if (r.resolution.kind === "denied" && (r.resolution.code === "unauthenticated" || r.resolution.code === "session_expired")) {
      const res = NextResponse.redirect(new URL("/connexion?etat=connexion-requise", env.appOrigin), 303);
      for (const c of setCookies) res.headers.append("Set-Cookie", c);
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    if (staffArea) {
      // Phase 3D.3: /pedagogie opens only in the explicit editorial fixture mode, for an MFA
      // editorial staff identity; the page repeats the full check (SQL roles, disposable database).
      const d = staffArea === "pedagogie" ? decideEditorialPage(r.resolution, editorialPageMode()) : decideStaffArea(r.resolution, staffArea);
      if (!d.allow) status = d.status;
    }
  }

  const res = status
    ? NextResponse.rewrite(request.nextUrl, { status, request: { headers: forwarded } })
    : NextResponse.next({ request: { headers: forwarded } });
  res.headers.set("Content-Security-Policy", csp);
  for (const c of setCookies) res.headers.append("Set-Cookie", c);
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
