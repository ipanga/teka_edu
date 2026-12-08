/**
 * RFC 9457 problem details used by every /api/v1 endpoint. `code` is the stable,
 * machine-readable contract; French UI copy is chosen by the client from `code`.
 */
export const PROBLEM_CODES = [
  "invalid_json",
  "unsupported_media_type",
  "origin_required",
  "origin_mismatch",
  "unknown_field",
  "validation_failed",
  "password_too_short",
  "password_too_long",
  "password_blank",
  "password_blocklisted",
  "unauthenticated",
  "invalid_credentials",
  "email_unverified",
  "account_suspended",
  "account_deletion_requested",
  "staff_access_disabled",
  "mfa_required",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "reset_token_invalid",
  "idempotency_key_required",
  "idempotency_key_reused",
  "initial_household_exists",
  // Phase 3B.1: child profiles and enrollments.
  "invalid_name",
  "date_outside_year",
  "version_conflict",
  "child_archived",
  "child_not_archived",
  "same_level",
  // Phase 3B.2: invitations, members and caregiver grants.
  "self_invitation",
  "already_member",
  "invitation_pending",
  "invitation_not_pending",
  "invitation_invalid",
  "invitation_wrong_account",
  "invitation_expired",
  "invitation_revoked",
  "invitation_used",
  "invitation_grants_stale",
  "last_owner",
  "not_caregiver",
  "member_not_active",
  "rate_limited",
  "payload_too_large",
  "internal_error",
  // Phase 3B.3: account settings, recent authentication and staff MFA.
  "session_expired",
  "staff_functions_unavailable",
  "step_up_required",
  "step_up_failed",
  "current_password_invalid",
  "password_change_conflict",
  "mfa_challenge_invalid",
  "mfa_code_invalid",
  "mfa_locked",
  "mfa_replacement_requires_authorization",
  "mfa_enrollment_restart_limit",
  "mfa_not_enrolled",
  "unknown_outcome",
  // Phase 3C.2: learning sessions, day bindings and activity events.
  "lesson_not_available",
  "day_already_bound",
  "actual_date_out_of_window",
  "activity_slot_conflict",
  "session_closed",
  "activity_index",
  "activity_not_optional",
  "minutes_range",
  "catch_up_invalid",
  "catch_up_already_used",
  "enrollment_closed",
  // Phase 3C.3: observations and corrections.
  "all_not_observed",
  "language_objective_needs_french_answer",
  "context_limited_needs_authentic_setting",
  "observed_on_in_future",
  "observed_on_out_of_window",
  "competency_not_available",
  "observation_session_invalid",
  "correction_other_child",
  "correction_other_competency",
  "correction_target_already_superseded",
  // Phase 3D.2: editorial workflow (authoritative SQL refusals, src/server/editorial/errors.ts).
  "manifest_mismatch",
  "revision_not_latest",
  "editorial_state_conflict",
  "presentation_invalid",
  "presentation_stale",
  "gates_not_passed",
  "open_blocking_findings",
  "no_open_finding",
  "finding_already_resolved",
  "resolution_revision_required",
  "month_not_started",
  "month_not_in_projection",
  "package_exists",
  "canonical_import_refused",
  "import_invalid",
  "asset_invalid",
  "asset_too_large",
  "fixture_label_required",
  "owner_words_required",
  "visibility_not_hidden",
  "lesson_not_published",
  "lesson_not_withdrawn",
  // Phase 3D.3: a /pedagogie request prepared for another adult than the signed-in one.
  "editorial_actor_mismatch",
  // Phase 3E (migration 0022): scope labels and the attribution of declared work.
  "rehearsal_label_required",
  "reserved_marker",
  "attribution_required",
  "last_superadmin",
  "staff_grant_already_revoked",
] as const;

export type ProblemCode = (typeof PROBLEM_CODES)[number];

export type FieldError = { field: string; code: string };

export type Problem = {
  type: string;
  title: string;
  status: number;
  code: ProblemCode;
  detail?: string;
  errors?: FieldError[];
  requestId?: string;
  retryAfterSeconds?: number;
  /** 409 version_conflict: the version currently stored (nothing was overwritten). */
  currentVersion?: number;
  /** Phase 3C.2 409 day_already_bound: the session that owns that actual day. */
  existingSessionId?: string;
  /** Phase 3C.2 409 activity_slot_conflict: the authoritative activity_done of that slot. */
  existingEventId?: string;
};

export const PROBLEM_TYPE_BASE = "https://teka.invalid/problems/";
