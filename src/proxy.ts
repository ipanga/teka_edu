/**
 * Next.js proxy (Node.js runtime), for page requests only (API routes excluded):
 * 1. a per-request CSP nonce (no 'unsafe-inline' scripts or styles);
 * 2. on protected pages (/app, /bienvenue, /admin, /pedagogie): server-side session
 *    resolution with sliding refresh (Set-Cookie is possible here, not in RSC), a
 *    redirect to /connexion when there is no usable session, and the HTTP status of the
 *    staff-area decision (403). Pages repeat the full actor check themselves: the proxy
 *    is not the authorisation boundary.
 */
import { NextResponse, type NextRequest } from "next/server";
import { resolveActor } from "@/server/actor/actor";
import { getAuth } from "@/server/auth/instance";
import { decideStaffArea, type StaffArea } from "@/server/authz/policy";
import { getEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";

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

  const path = request.nextUrl.pathname;
  const family = FAMILY_PREFIXES.some((p) => under(path, p));
  const staffArea = STAFF_PREFIXES.find(([p]) => under(path, p))?.[1];

  let setCookies: string[] = [];
  let status: number | undefined;
  if (family || staffArea) {
    const r = await resolveActor(getAuth(), getDb(), request.headers, { refresh: true });
    setCookies = r.setCookies;
    if (r.resolution.kind === "denied" && r.resolution.code === "unauthenticated") {
      const res = NextResponse.redirect(new URL("/connexion?etat=connexion-requise", env.appOrigin), 303);
      for (const c of setCookies) res.headers.append("Set-Cookie", c);
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    if (staffArea) {
      const d = decideStaffArea(r.resolution, staffArea);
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
