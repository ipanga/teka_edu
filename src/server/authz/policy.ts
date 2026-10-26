/**
 * Teka authorisation decisions (deny by default). Pure functions over facts that were
 * read from the database for this request (never from the client). This application
 * layer is the PRIMARY authorisation; PostgreSQL row-level security (migration 0004)
 * enforces the same household/child scope as defence in depth.
 */
import type { Actor, ActorResolution, IdentityResolution } from "../actor/actor";

/**
 * Staff (Superadmin, pedagogical administration, editorial owner) functions require a
 * second factor in the session, which does not exist in Phase 3A. This is a constant,
 * not configuration: no environment variable can enable staff areas without MFA.
 */
export const STAFF_FUNCTIONS_AVAILABLE = false as const;

export type Decision =
  | { allow: true }
  | {
      allow: false;
      status: 401 | 403 | 404 | 409;
      code:
        | "unauthenticated"
        | "forbidden"
        | "mfa_required"
        | "not_found"
        | "staff_access_disabled"
        | "email_unverified"
        | "account_suspended"
        | "account_deletion_requested"
        | "initial_household_exists"
        | "child_archived"
        | "child_not_archived";
    };

const ALLOW: Decision = { allow: true };

/** Areas reserved for staff: /admin (Superadmin) and /pedagogie (editorial). */
export type StaffArea = "admin" | "pedagogie";

/**
 * Guard for /admin, /pedagogie and their reserved API roots. Anonymous: 401. Parents: 403
 * forbidden. Staff-role holders: 403 mfa_required (no MFA yet). Nobody is allowed in 3A,
 * and the Superadmin role would never imply the editorial-owner capability.
 */
export function decideStaffArea(resolution: ActorResolution | IdentityResolution, _area: StaffArea): Decision {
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

/* ------------------------------------------------------------------ child profiles */
/**
 * Child actions of Phase 3B.1, ported from the accepted reference rules
 * (prototypes/phase2b/shared/model.js, HOUSEHOLD_ACTIONS and M.can): the rules are
 * re-implemented here and their cases re-stated as unit tests; no prototype code runs.
 */
export type ChildAction = "child:read" | "child:update" | "child:enrollment_change" | "child:archive" | "child:restore" | "child:record";

/**
 * Facts read from the database for THIS adult (never from the request):
 * - child: the child row, or null if it does not exist;
 * - membership: the adult's ACTIVE membership of the child's ACTIVE household, or null;
 * - grant: the adult's unrevoked grant on that child (caregivers only), or null;
 * - pathHouseholdId: the household named by the request path, when the path names one.
 */
export type ChildFacts = {
  child: { householdId: string; archived: boolean } | null;
  membership: { role: "owner" | "caregiver" } | null;
  grant: { permission: "read" | "record" } | null;
  pathHouseholdId?: string;
};

const NOT_FOUND: Decision = { allow: false, status: 404, code: "not_found" };
const FORBIDDEN: Decision = { allow: false, status: 403, code: "forbidden" };

/**
 * Unknown, other-household, non-granted children and household/child path mismatches are
 * indistinguishable (404). A child the adult may READ but not change answers 403. An
 * archived child is read-only (409) until restored.
 */
export function decideChildAction(action: ChildAction, f: ChildFacts): Decision {
  if (!f.child) return NOT_FOUND;
  if (f.pathHouseholdId !== undefined && f.pathHouseholdId !== f.child.householdId) return NOT_FOUND;
  if (!f.membership) return NOT_FOUND;
  if (f.membership.role === "caregiver") {
    // Membership alone grants nothing: no grant, not visible.
    if (!f.grant) return NOT_FOUND;
    if (action === "child:read") return ALLOW;
    if (action === "child:record") {
      if (f.grant.permission !== "record") return FORBIDDEN;
      return f.child.archived ? { allow: false, status: 409, code: "child_archived" } : ALLOW;
    }
    return FORBIDDEN; // profile management is owner-only
  }
  if (f.membership.role !== "owner") return FORBIDDEN;
  if (action === "child:read") return ALLOW;
  if (action === "child:restore") return f.child.archived ? ALLOW : { allow: false, status: 409, code: "child_not_archived" };
  return f.child.archived ? { allow: false, status: 409, code: "child_archived" } : ALLOW;
}

/** Creating a child in a household: owner only; caregiver 403; non-member 404. */
export function decideChildCreate(membership: { role: "owner" | "caregiver" } | null): Decision {
  if (!membership) return NOT_FOUND;
  return membership.role === "owner" ? ALLOW : FORBIDDEN;
}

/** What the adult may do with a readable child (drives the read-only caregiver UI). */
export function childAccess(f: ChildFacts): "owner" | "read" | "record" | null {
  if (decideChildAction("child:read", f).allow !== true) return null;
  if (f.membership?.role === "owner") return "owner";
  return f.grant?.permission ?? null;
}
