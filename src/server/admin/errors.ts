/**
 * TEKA-V2-P07C: refusals of the Superadmin console's SQL functions (SQLSTATE TKS01, reason in the constraint name,
 * migration 0030) mapped to problem answers. The request transaction has ALREADY rolled back when this runs (withActor
 * `abort`): no proof consumption, review row or audit row of a refused request is kept. Any other database error stays
 * a 500. No SQL message or value is ever echoed.
 */
import { problem } from "../http/problem";
import type { ProblemCode } from "@/shared/contracts/problem";

type Mapped = [status: number, code: ProblemCode];

export const ADMIN_REFUSALS: Record<string, Mapped> = {
  superadmin_closed: [404, "not_found"],
  superadmin_unauthenticated: [401, "unauthenticated"],
  superadmin_session_expired: [401, "session_expired"],
  superadmin_mfa_required: [403, "mfa_required"],
  superadmin_forbidden: [403, "forbidden"],
  superadmin_step_up_required: [403, "step_up_required"],
  superadmin_invalid: [422, "validation_failed"],
};

function pgError(e: unknown): { code?: string; constraint?: string } | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = cur as { code?: string; constraint?: string };
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) return c;
  }
  return null;
}

export function adminRefusal(e: unknown): Mapped | null {
  const pg = pgError(e);
  if (pg?.code !== "TKS01" || !pg.constraint) return null;
  return ADMIN_REFUSALS[pg.constraint] ?? null;
}

export function adminAbort(e: unknown, requestId: string): Response | null {
  const m = adminRefusal(e);
  return m ? problem(m[0], m[1], { requestId }) : null;
}
