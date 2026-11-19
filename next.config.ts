import type { NextConfig } from "next";

/**
 * Security headers shared by every response. The Content-Security-Policy is set per
 * request (with a nonce) in src/proxy.ts; Cache-Control for private responses is set
 * by the route handlers and by Next's dynamic rendering (no-store).
 */
const securityHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  // No image optimisation endpoint: illustrations are pre-generated WebP files.
  images: { unoptimized: true },
  // OVH production readiness: the Resend SDK (reached only by the production mailer, src/server/mail/resend-client.ts)
  // is loaded from node_modules at runtime instead of being bundled into .next/server. The standalone output traces it
  // (.next/standalone/node_modules/resend); the mail-bundle gate keeps refusing any SDK code in .next/static AND in
  // .next/server, and additionally requires that trace (scripts/test/mail-bundle-scan.ts).
  serverExternalPackages: ["resend"],
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

export default nextConfig;
