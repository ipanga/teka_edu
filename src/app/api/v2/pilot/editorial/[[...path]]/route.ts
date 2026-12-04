import { problem } from "@/server/http/problem";
import { canUseV2Foundations } from "@/server/v2/feature";

export const dynamic = "force-dynamic";

/**
 * TEKA-V2-P03 /api/v2/pilot/editorial/** (docs/v2-phase03/EDITORIAL.md): the fixture-only pilot editorial API.
 * Disabled (V2 gate off, production, or editorial mode not "fixture"): the no-store JSON 404 of an unknown path, decided
 * before the identity, the session, the database or the pilot module (dynamic import on the enabled branch only).
 * Enabled: src/server/v2/pilot/editorial.ts pilotEditorialHandler (existing staff session + MFA, exact Origin for POST,
 * SQL-derived roles of teka_v2_pilot.staff_roles(), guarded column INSERTs under the 0025 policies).
 */
function notFound(): Response {
  return problem(404, "not_found");
}

async function handle(req: Request): Promise<Response> {
  if (!canUseV2Foundations()) return notFound();
  const { pilotEditorialHandler } = await import("@/server/v2/pilot/editorial");
  return pilotEditorialHandler(req);
}

export const GET = handle;
export const POST = handle;

/** Other methods: indistinguishable from an absent route while disabled; 405 once enabled. OPTIONS / HEAD explicit. */
function otherMethod(): Response {
  if (!canUseV2Foundations()) return notFound();
  return problem(405, "method_not_allowed", { headers: { Allow: "GET, POST" } });
}

export const HEAD = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
