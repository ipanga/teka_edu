/**
 * Teka authorisation decisions (deny by default). Pure functions over facts that were
 * read from the database for this request (never from the client). This application
 * layer is the PRIMARY authorisation; PostgreSQL row-level security (migration 0004)
 * enforces the same household/child scope as defence in depth.
 */
import type { Actor, ActorResolution, IdentityResolution } from "../actor/actor";

/**
 * Staff (Superadmin, pedagogical administration, editorial owner) functions. Phase 3B.3
 * delivers the staff MFA FOUNDATION only: a staff member can now hold a second-factor
 * session (8 h absolute / 30 min idle), but no administrative or editorial function exists
 * yet. This is a constant, not configuration: no environment variable can enable them.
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
        | "staff_functions_unavailable"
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
 * Guard for /admin, /pedagogie and their reserved API roots. Anonymous or expired: 401.
 * A staff-role holder without a second-factor session: 403 mfa_required. A staff member
 * WITH a verified second-factor session whose role covers the area: 403
 * staff_functions_unavailable (the MFA-verified safe state: STAFF_FUNCTIONS_AVAILABLE is
 * false in Phase 3B). Any other adult (parents, a role that does not cover the area):
 * 403 forbidden. Nobody is allowed, and the Superadmin role never implies the
 * editorial-owner capability (roleCoversArea).
 */
export function decideStaffArea(resolution: ActorResolution | IdentityResolution, area: StaffArea): Decision {
  if (resolution.kind === "denied") {
    if (resolution.code === "unauthenticated" || resolution.code === "session_expired") return { allow: false, status: 401, code: "unauthenticated" };
    if (resolution.code === "staff_access_disabled" || resolution.code === "mfa_required") return { allow: false, status: 403, code: "mfa_required" };
    return { allow: false, status: 403, code: resolution.code };
  }
  const roles = resolution.kind === "identity" ? resolution.identity.staffRoles : resolution.actor.staffRoles;
  if (roles.some((r) => roleCoversArea(r, area))) {
    // MFA-verified staff session; the functions themselves do not exist yet.
    if (!STAFF_FUNCTIONS_AVAILABLE) return { allow: false, status: 403, code: "staff_functions_unavailable" };
  }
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

/* ---------------------------------------------------------------- editorial (3D.2) */
/**
 * Phase 3D.2 editorial capabilities, used ONLY when the separate editorial feature gate is in
 * fixture mode (src/server/editorial/config.ts); STAFF_FUNCTIONS_AVAILABLE and decideStaffArea
 * above are unchanged and keep /admin closed. `roles` are the editorial roles validated by SQL
 * for THIS request (public.teka_editorial_roles(): MFA staff session, fresh clock), never the
 * client's. This is a fast pre-check: the authoritative SQL function of each operation re-derives
 * the actor and refuses on its own, and SQL's capability map (0018 teka_editorial_operation_roles,
 * also used to re-authorise a replay after the idempotency wait) is the authority; a unit test
 * pins that both agree. Superadmin, household owner, caregiver and parent hold no
 * editorial role; the pedagogical administrator never decides for the owner.
 */
export type EditorialRoleName = "pedagogical_admin" | "editorial_owner";
export type EditorialAction =
  | "editorial:read"
  | "editorial:create_package"
  | "editorial:import"
  | "editorial:transition"
  | "editorial:request_changes"
  | "editorial:finding"
  | "editorial:declare_gate"
  | "editorial:present"
  | "editorial:decide"
  | "editorial:make_visible"
  | "editorial:withdraw"
  | "editorial:restore";

export const EDITORIAL_ACTION_ROLES: Record<EditorialAction, readonly EditorialRoleName[]> = {
  "editorial:read": ["pedagogical_admin", "editorial_owner"],
  "editorial:create_package": ["pedagogical_admin"],
  "editorial:import": ["pedagogical_admin"],
  "editorial:transition": ["pedagogical_admin"],
  "editorial:request_changes": ["pedagogical_admin", "editorial_owner"],
  "editorial:finding": ["pedagogical_admin", "editorial_owner"],
  "editorial:declare_gate": ["pedagogical_admin"],
  "editorial:present": ["editorial_owner"],
  "editorial:decide": ["editorial_owner"],
  "editorial:make_visible": ["editorial_owner"],
  "editorial:withdraw": ["pedagogical_admin", "editorial_owner"],
  "editorial:restore": ["editorial_owner"],
};

export function decideEditorialAction(roles: readonly string[], action: EditorialAction): Decision {
  return EDITORIAL_ACTION_ROLES[action].some((r) => roles.includes(r)) ? ALLOW : { allow: false, status: 403, code: "forbidden" };
}

/**
 * Phase 3D.3: the /pedagogie PAGE decision (src/proxy.ts and every editorial page). Mode
 * "disabled" (the default, the canonical app): exactly decideStaffArea("pedagogie"), so the area
 * stays closed for everyone and /admin is untouched. Mode "fixture" (config.ts: TEKA_ENV test / ci
 * and a strictly disposable database): an identity whose MFA staff session (password_totp,
 * staff_absolute, checked by evaluateSession) holds pedagogical_admin or editorial_owner passes
 * this FAST check; the page then re-validates in its own request transaction (the disposable
 * database and the editorial roles, both in SQL) and renders nothing editorial otherwise.
 * Superadmin, household owners, caregivers and parents keep decideStaffArea's refusal.
 * Phase 3E: the canonical_rehearsal and canonical_local modes take the same FAST check; the page
 * then requires the SQL database class of the mode (src/server/pages/editorial.ts).
 */
export function decideEditorialPage(resolution: ActorResolution | IdentityResolution, mode: "disabled" | "fixture" | "canonical_rehearsal" | "canonical_local" | "canonical_production"): Decision {
  if (mode === "disabled" || resolution.kind === "denied") return decideStaffArea(resolution, "pedagogie");
  const roles = resolution.kind === "identity" ? resolution.identity.staffRoles : resolution.actor.staffRoles;
  return roles.some((r) => r === "pedagogical_admin" || r === "editorial_owner") ? ALLOW : decideStaffArea(resolution, "pedagogie");
}

/**
 * TEKA-V2-P07C: the /admin PAGE and /api/v1/admin decision (src/proxy.ts, the admin pages and the admin API). Mode
 * "disabled" (default; every release build): exactly decideStaffArea("admin"), so /admin stays closed. Mode "fixture"
 * (src/server/admin/config.ts: TEKA_ENV test / ci, strictly disposable database): an identity whose MFA staff session
 * (password_totp, staff_absolute, checked by evaluateSession) holds an unrevoked SUPERADMIN grant passes this FAST
 * check; the page / API then re-validates in its own request transaction, in SQL (teka_superadmin.session_ok / actor:
 * context, superadmin grant, MFA, 8 h / 30 min, database class 'fictional_fixture'). Editorial roles never open /admin
 * (separation of capabilities); parents, caregivers and household owners keep decideStaffArea's refusal.
 */
export function decideAdminArea(resolution: ActorResolution | IdentityResolution, mode: "disabled" | "fixture"): Decision {
  if (mode === "disabled" || resolution.kind === "denied") return decideStaffArea(resolution, "admin");
  const roles = resolution.kind === "identity" ? resolution.identity.staffRoles : resolution.actor.staffRoles;
  return roles.some((r) => roleCoversArea(r, "admin")) ? ALLOW : decideStaffArea(resolution, "admin");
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
