/**
 * Teka authorisation decisions (deny by default). Pure functions over the actor that
 * was resolved from the database for this request. Phase 3A subset of the RBAC matrix.
 */
import type { Actor, ActorResolution } from "../actor/actor";

/**
 * Staff (Superadmin, pedagogical administration, editorial owner) functions require a
 * second factor in the session, which does not exist in Phase 3A. This is a constant,
 * not configuration: no environment variable can enable staff areas without MFA.
 */
export const STAFF_FUNCTIONS_AVAILABLE = false as const;

export type Decision =
  | { allow: true }
  | { allow: false; status: 401 | 403 | 404 | 409; code: "unauthenticated" | "forbidden" | "mfa_required" | "not_found" | "staff_access_disabled" | "email_unverified" | "account_suspended" | "account_deletion_requested" | "initial_household_exists" };

const ALLOW: Decision = { allow: true };

/** Areas reserved for staff: /admin (Superadmin) and /pedagogie (editorial). */
export type StaffArea = "admin" | "pedagogie";

/**
 * Guard for /admin, /pedagogie and their reserved API roots. Anonymous: 401. Parents: 403
 * forbidden. Staff-role holders: 403 mfa_required (no MFA yet). Nobody is allowed in 3A,
 * and the Superadmin role would never imply the editorial-owner capability.
 */
export function decideStaffArea(resolution: ActorResolution, _area: StaffArea): Decision {
  if (resolution.kind === "denied") {
    if (resolution.code === "unauthenticated") return { allow: false, status: 401, code: "unauthenticated" };
    if (resolution.code === "staff_access_disabled") return { allow: false, status: 403, code: "mfa_required" };
    return { allow: false, status: 403, code: resolution.code };
  }
  // An ordinary adult (no staff grant at all).
  return { allow: false, status: 403, code: "forbidden" };
}

/**
 * Would a role be sufficient for an area once staff MFA exists? Used by tests to pin the
 * separation of capabilities (Superadmin does NOT get editorial-owner powers).
 */
export function roleCoversArea(role: "superadmin" | "pedagogical_admin" | "editorial_owner", area: StaffArea | "editorial_decision"): boolean {
  if (area === "admin") return role === "superadmin";
  if (area === "pedagogie") return role === "pedagogical_admin" || role === "editorial_owner";
  return role === "editorial_owner";
}

/** Household read: only through an active membership of an active household. */
export function decideHouseholdRead(actor: Actor, householdId: string): Decision {
  return actor.memberships.some((m) => m.householdId === householdId) ? ALLOW : { allow: false, status: 404, code: "not_found" };
}

/**
 * Initial onboarding (Phase 3A policy, not a permanent domain rule): a verified adult
 * without an owned household may create one; a second initial household is refused.
 * The service re-checks this inside the transaction after locking the actor row.
 */
export function decideInitialHousehold(actor: Actor): Decision {
  return actor.memberships.some((m) => m.role === "owner")
    ? { allow: false, status: 409, code: "initial_household_exists" }
    : ALLOW;
}
