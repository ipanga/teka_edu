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
  "rate_limited",
  "payload_too_large",
  "internal_error",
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
};

export const PROBLEM_TYPE_BASE = "https://teka.invalid/problems/";
