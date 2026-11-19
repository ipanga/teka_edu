/**
 * Production ingress gate (OVH production readiness, QA #7). In TEKA_ENV=production every page and /api/v1 request
 * must have come through the Teka-only Traefik route: a valid edge proof AND a trusted X-Forwarded-For chain ending at
 * cloudflared with a public client hop (src/server/config/production.ts productionIngress). Anything else (a direct
 * request from another container on the shared networks, a spoofed or missing proof, an internal or malformed chain)
 * is refused with ONE shared, fixed 403 BEFORE any session lookup, database transaction, rate-limit row, audit row or
 * mail: nothing about the request is used, stored or echoed. One log line carries the area and reason word only.
 *
 * Local / test / ci (no `production` configuration) are unchanged: the gate is a no-op there.
 * Not gated (by design): liveness /api/health (no database; public monitor and container healthcheck) and the
 * readiness probe /api/health/ready, which has its own private-only rule (privateProbeOnly below).
 */
import type { ProductionConfig } from "../config/production";
import { productionIngress, PRODUCTION_EDGE } from "../config/production";
import { problem } from "./problem";

export type IngressArea = "auth" | "api" | "page";

/** null = proceed; a Response = the fixed refusal (403 forbidden, no-store, no cookie). */
export function ingressRefusal(headers: Headers, production: Pick<ProductionConfig, "edgeProofDigest"> | undefined, area: IngressArea): Response | null {
  if (!production) return null;
  const d = productionIngress(headers, production.edgeProofDigest);
  if (d.trusted) return null;
  console.warn(`[ingress] refused area=${area} reason=${d.reason}`);
  return problem(403, "forbidden");
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Readiness is a PRIVATE probe (`docker exec <container> node -e "fetch('http://127.0.0.1:3000/api/health/ready')"`).
 * In production a request that carries the edge-proof header (it came through Traefik) or any non-loopback forwarding
 * chain is answered 404 before the database is touched, in addition to the Teka-only Traefik deny rule
 * (deploy/ovh/network/traefik-teka-readiness-private.yaml). Defence in depth only: a sibling container that forges a
 * loopback X-Forwarded-For still reaches the coalesced, read-only, fixed-body probe; the network rule is the boundary.
 */
export function privateProbeOnly(headers: Headers, production: unknown): boolean {
  if (!production) return true;
  if (headers.get(PRODUCTION_EDGE.proofHeader) !== null) return false;
  const xff = headers.get("x-forwarded-for");
  if (xff === null) return true;
  const hops = xff.split(",").map((h) => h.trim());
  return hops.length === 1 && LOOPBACK.has(hops[0] ?? "");
}
