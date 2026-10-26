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
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

export default nextConfig;
