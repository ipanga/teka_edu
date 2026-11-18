import { releaseSha } from "@/server/health";

/**
 * Liveness (OVH production readiness): process up and serving. No database, session, cookie, configuration value or
 * error detail; only the build's release commit (a public fact, baked at image build time, "unknown" otherwise).
 * Used by the external monitor and the container healthcheck. Readiness (database reachability) is /api/health/ready.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok", release: releaseSha() }, { headers: { "Cache-Control": "no-store" } });
}
