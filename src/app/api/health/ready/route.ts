import { checkReadiness, releaseSha } from "@/server/health";

/**
 * Readiness (OVH production readiness): the runtime configuration validates and one bounded probe succeeds on the
 * runtime pool; in production it proves the pinned database, the runtime role, the production purpose seal and the
 * expected schema level (src/server/health.ts productionReady), elsewhere `select 1`. Probes are coalesced (one pool
 * checkout at most). Answers 200 or 503 with a fixed body; never the configuration issue, driver error, host or role.
 * Used by the owner's cutover script before and after a release, not by the container healthcheck (a database blip
 * must not restart the web container).
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const ok = await checkReadiness();
  return Response.json({ status: ok ? "ready" : "unavailable", release: releaseSha() }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
