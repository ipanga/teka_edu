/**
 * Phase 3D.2: refusals of the authoritative editorial SQL functions (SQLSTATE TKE01, reason in
 * the constraint name, migration 0018) and the few unique keys that make a lost race a single
 * winner, mapped to problem answers. The request transaction has ALREADY rolled back when this
 * runs (withActor `abort`): nothing of the request (proof consumption, rows, idempotency record,
 * audit) was kept. Any other database error stays a 500 and is never presented as a refusal.
 * No SQL message, value or body is ever echoed.
 */
import { problem } from "../http/problem";
import type { ProblemCode } from "@/shared/contracts/problem";

type Mapped = [status: number, code: ProblemCode];

export const EDITORIAL_REFUSALS: Record<string, Mapped> = {
  editorial_unauthenticated: [401, "unauthenticated"],
  editorial_session_expired: [401, "session_expired"],
  editorial_mfa_required: [403, "mfa_required"],
  editorial_forbidden: [403, "forbidden"],
  editorial_step_up_required: [403, "step_up_required"],
  editorial_not_found: [404, "not_found"],
  editorial_invalid_request: [422, "validation_failed"],
  editorial_manifest_mismatch: [409, "manifest_mismatch"],
  editorial_revision_not_latest: [409, "revision_not_latest"],
  editorial_state_conflict: [409, "editorial_state_conflict"],
  editorial_presentation_invalid: [409, "presentation_invalid"],
  editorial_presentation_stale: [409, "presentation_stale"],
  editorial_gates_not_passed: [409, "gates_not_passed"],
  editorial_open_blocking_findings: [409, "open_blocking_findings"],
  editorial_no_open_finding: [409, "no_open_finding"],
  editorial_finding_resolved: [409, "finding_already_resolved"],
  editorial_resolution_revision_required: [422, "resolution_revision_required"],
  editorial_month_not_started: [409, "month_not_started"],
  editorial_month_not_in_projection: [422, "month_not_in_projection"],
  editorial_package_exists: [409, "package_exists"],
  editorial_canonical_import_refused: [403, "canonical_import_refused"],
  editorial_import_invalid: [422, "import_invalid"],
  editorial_asset_invalid: [422, "asset_invalid"],
  editorial_asset_too_large: [422, "asset_too_large"],
  editorial_fixture_label_required: [422, "fixture_label_required"],
  editorial_owner_words_required: [422, "owner_words_required"],
  editorial_visibility_not_hidden: [409, "visibility_not_hidden"],
  editorial_lesson_not_published: [409, "lesson_not_published"],
  editorial_lesson_not_withdrawn: [409, "lesson_not_withdrawn"],
  // Phase 3E (migration 0022). A closed database (no valid sealed purpose where one is needed, or a
  // copied / re-purposed one) answers like the closed staff area: nothing editorial happens there.
  editorial_scope_closed: [403, "staff_functions_unavailable"],
  editorial_rehearsal_label_required: [422, "rehearsal_label_required"],
  editorial_reserved_marker: [422, "reserved_marker"],
  editorial_attribution_required: [422, "attribution_required"],
};

/** Unique keys of a lost race (the package advisory lock normally serialises before them). */
const UNIQUE_RACES: Record<string, Mapped> = {
  editorial_workflow_event_state_key: [409, "editorial_state_conflict"],
  owner_decision_one_per_revision_key: [409, "editorial_state_conflict"],
  owner_visibility_change_once_key: [409, "visibility_not_hidden"],
  editorial_finding_resolution_pkey: [409, "finding_already_resolved"],
  package_revision_number_key: [409, "revision_not_latest"],
  monthly_package_pkey: [409, "package_exists"],
};

/** A thrown editorial refusal of the service layer (before or after SQL). */
export class EditorialRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: ProblemCode,
  ) {
    super(`editorial request refused: ${code}`);
    this.name = "EditorialRefusal";
  }
}

type PgError = { code?: string; constraint?: string };

function pgError(e: unknown): PgError | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = cur as PgError;
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) return c;
  }
  return null;
}

/** The answer for a refusal, or null (not an editorial refusal: the error stays a 500). */
export function editorialRefusal(e: unknown): Mapped | null {
  if (e instanceof EditorialRefusal) return [e.status, e.code];
  const pg = pgError(e);
  if (!pg?.constraint) return null;
  if (pg.code === "TKE01") return EDITORIAL_REFUSALS[pg.constraint] ?? null;
  if (pg.code === "23505") return UNIQUE_RACES[pg.constraint] ?? null;
  return null;
}

export function editorialAbort(e: unknown, requestId: string): Response | null {
  const m = editorialRefusal(e);
  return m ? problem(m[0], m[1], { requestId }) : null;
}
