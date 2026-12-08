/**
 * TEKA-V2-P07C Superadmin console: the ONLY database access of /admin and /api/v1/admin. Every call goes through one
 * reviewed SECURITY DEFINER function of migration 0030 (schema teka_superadmin), which re-derives the actor in SQL
 * (request context, unrevoked superadmin grant, MFA staff session, 8 h / 30 min, database class 'fictional_fixture')
 * before it reads anything. No table of the household zone is read here directly, no row-level household data leaves
 * SQL (aggregates and opaque household ids only), and no user id is returned (the media reviews carry a « by me »
 * flag only). Refusals raise SQLSTATE TKS01 with the reason in the constraint name (errors.ts).
 */
import { sql } from "drizzle-orm";
import type { ContextTx } from "../db/context";

export type AdminOverview = {
  householdsActive: number;
  householdsOther: number;
  familyAdults: number;
  staffGrants: { superadmin: number; pedagogical_admin: number; editorial_owner: number };
  staffGrantsRevoked: number;
  childrenActive: number;
  childrenArchived: number;
  v2EnrollmentsOpen: number;
  v1EnrollmentsOpen: number;
  editions: number;
  visibleEditions: number;
  canonicalLessonVersions: number;
  mediaReviewEvents: number;
  databaseClass: string;
};

export type AdminHouseholdRow = {
  householdId: string;
  status: string;
  owners: number;
  caregivers: number;
  childrenActive: number;
  childrenArchived: number;
  v2Open: number;
  v1Open: number;
};

export type EnrollmentSummaryRow = { source: "v1" | "v2" | "none"; academicYearId: string | null; grade: string | null; open: number; closed: number };
export type CalendarVersionRow = { profileId: string; versionNo: number; academicYearId: string; effectiveFrom: string; releaseId: string; releaseStatus: string; settings: unknown; settingsSha256: string };
export type LessonInventoryRow = { gradeCode: string; month: string; editions: number; visible: number; visibleDays: number; published: number; withdrawn: number; superseded: number; corrections: number };
export type EditionHistoryRow = {
  eventId: string;
  recordedAt: string;
  kind: "published" | "withdrawn" | "superseded";
  lessonKey: string;
  versionNo: number;
  gradeCode: string;
  assignmentDate: string;
  slot: number;
  correction: boolean;
  resumePolicy: string | null;
  actorRole: "pedagogical_admin" | "editorial_owner";
  reason: string | null;
};

/** The console's review vocabulary (CHECK constraints of 0030). Deliberately no « cleared » / « approved for release ». */
export const REVIEW_DECISIONS = ["in_review", "changes_requested", "rejected", "content_review_passed"] as const;
export const RIGHTS_STATUSES = ["unknown", "evidence_requested", "evidence_received_pending_owner", "problem_reported"] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];

export type MediaReviewRow = {
  mediaId: string;
  mediaVersion: number;
  sha256: string;
  decision: ReviewDecision;
  rights: RightsStatus;
  note: string | null;
  recordedAt: string;
  byMe: boolean;
  eventCount: number;
};

const n = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0));
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** The page guard's probe: true only for a valid Superadmin MFA session on a fictional fixture database. */
export async function adminSessionOk(tx: ContextTx): Promise<boolean> {
  const r = await tx.execute<{ ok: boolean }>(sql`select teka_superadmin.session_ok() as ok`);
  return r.rows[0]?.ok === true;
}

export async function adminOverview(tx: ContextTx): Promise<AdminOverview> {
  const r = await tx.execute<{ o: Record<string, unknown> }>(sql`select teka_superadmin.overview() as o`);
  const o = r.rows[0]!.o;
  const g = (o.staffGrants ?? {}) as Record<string, unknown>;
  return {
    householdsActive: n(o.householdsActive),
    householdsOther: n(o.householdsOther),
    familyAdults: n(o.familyAdults),
    staffGrants: { superadmin: n(g.superadmin), pedagogical_admin: n(g.pedagogical_admin), editorial_owner: n(g.editorial_owner) },
    staffGrantsRevoked: n(o.staffGrantsRevoked),
    childrenActive: n(o.childrenActive),
    childrenArchived: n(o.childrenArchived),
    v2EnrollmentsOpen: n(o.v2EnrollmentsOpen),
    v1EnrollmentsOpen: n(o.v1EnrollmentsOpen),
    editions: n(o.editions),
    visibleEditions: n(o.visibleEditions),
    canonicalLessonVersions: n(o.canonicalLessonVersions),
    mediaReviewEvents: n(o.mediaReviewEvents),
    databaseClass: typeof o.databaseClass === "string" ? o.databaseClass : "",
  };
}

export const HOUSEHOLD_PAGE = 25;

/** One keyset page (ascending opaque id); `next` is the cursor of the following page, or null. */
export async function adminHouseholds(tx: ContextTx, after: string | null, limit = HOUSEHOLD_PAGE): Promise<{ rows: AdminHouseholdRow[]; next: string | null }> {
  const r = await tx.execute<Record<string, unknown>>(sql`select * from teka_superadmin.households(${after}::uuid, ${limit + 1})`);
  const rows = r.rows.map((x) => ({
    householdId: String(x.household_id),
    status: String(x.status),
    owners: n(x.owners),
    caregivers: n(x.caregivers),
    childrenActive: n(x.children_active),
    childrenArchived: n(x.children_archived),
    v2Open: n(x.v2_open),
    v1Open: n(x.v1_open),
  }));
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  return { rows: page, next: more ? page[page.length - 1]!.householdId : null };
}

export async function adminEnrollmentSummary(tx: ContextTx): Promise<EnrollmentSummaryRow[]> {
  const r = await tx.execute<Record<string, unknown>>(sql`select * from teka_superadmin.enrollment_summary()`);
  return r.rows.map((x) => ({
    source: x.source as EnrollmentSummaryRow["source"],
    academicYearId: (x.academic_year_id as string | null) ?? null,
    grade: (x.grade as string | null) ?? null,
    open: n(x.open_count),
    closed: n(x.closed_count),
  }));
}

export async function adminCalendarVersions(tx: ContextTx): Promise<CalendarVersionRow[]> {
  const r = await tx.execute<Record<string, unknown>>(sql`select * from teka_superadmin.calendar_versions()`);
  return r.rows.map((x) => ({
    profileId: String(x.profile_id),
    versionNo: n(x.version_no),
    academicYearId: String(x.academic_year_id),
    effectiveFrom: day(x.effective_from),
    releaseId: String(x.release_id),
    releaseStatus: String(x.release_status),
    settings: x.settings,
    settingsSha256: String(x.settings_sha256),
  }));
}

export async function adminLessonInventory(tx: ContextTx): Promise<LessonInventoryRow[]> {
  const r = await tx.execute<Record<string, unknown>>(sql`select * from teka_superadmin.lesson_inventory()`);
  return r.rows.map((x) => ({
    gradeCode: String(x.grade_code),
    month: String(x.month),
    editions: n(x.editions),
    visible: n(x.visible),
    visibleDays: n(x.visible_days),
    published: n(x.published),
    withdrawn: n(x.withdrawn),
    superseded: n(x.superseded),
    corrections: n(x.corrections),
  }));
}

export const HISTORY_PAGE = 50;

/** `at` is PostgreSQL's own text of the timestamp (microseconds kept): a keyset cursor never skips or repeats a row. */
export type HistoryCursor = { at: string; id: string };
export const HISTORY_AT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;

/** A cursor instant PostgreSQL will accept: shape, real calendar date (no 02-30), offset within ±15:59 (07-C review MINOR-3). */
export function validHistoryAt(at: string): boolean {
  if (!HISTORY_AT_RE.test(at)) return false;
  const [, y, mo, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(at)!;
  const day = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (day.getUTCFullYear() !== Number(y) || day.getUTCMonth() !== Number(mo) - 1 || day.getUTCDate() !== Number(d)) return false;
  const off = /([+-])(\d{2})(?::(\d{2}))?$/.exec(at)!;
  const [hh, mm, ss] = /(\d{2}):(\d{2}):(\d{2})/.exec(at.slice(11))!.slice(1).map(Number) as [number, number, number];
  return Number(off[2]) <= 15 && Number(off[3] ?? "0") <= 59 && hh <= 23 && mm <= 59 && ss <= 59;
}

export async function adminEditionHistory(tx: ContextTx, before: HistoryCursor | null, limit = HISTORY_PAGE): Promise<{ rows: EditionHistoryRow[]; next: HistoryCursor | null }> {
  const r = await tx.execute<Record<string, unknown>>(
    sql`select h.*, h.recorded_at::text as at_text from teka_superadmin.edition_history(${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${limit + 1}) h`,
  );
  const rows = r.rows.map((x) => ({
    atText: String(x.at_text),
    eventId: String(x.event_id),
    recordedAt: iso(x.recorded_at),
    kind: x.kind as EditionHistoryRow["kind"],
    lessonKey: String(x.lesson_key),
    versionNo: n(x.version_no),
    gradeCode: String(x.grade_code),
    assignmentDate: day(x.assignment_date),
    slot: n(x.slot),
    correction: x.correction === true,
    resumePolicy: (x.resume_policy as string | null) ?? null,
    actorRole: x.actor_role as EditionHistoryRow["actorRole"],
    reason: (x.reason as string | null) ?? null,
  }));
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  return { rows: page.map(({ atText: _a, ...row }) => row), next: more && last ? { at: last.atText, id: last.eventId } : null };
}

export async function adminMediaReviews(tx: ContextTx): Promise<MediaReviewRow[]> {
  const r = await tx.execute<Record<string, unknown>>(sql`select * from teka_superadmin.media_reviews()`);
  return r.rows.map((x) => ({
    mediaId: String(x.media_id),
    mediaVersion: n(x.media_version),
    sha256: String(x.sha256),
    decision: x.review_decision as ReviewDecision,
    rights: x.rights_status as RightsStatus,
    note: (x.note as string | null) ?? null,
    recordedAt: iso(x.recorded_at),
    byMe: x.by_me === true,
    eventCount: n(x.event_count),
  }));
}

export type RecordMediaReviewInput = { mediaId: string; version: number; sha256: string; decision: ReviewDecision; rights: RightsStatus; note: string | null };

/**
 * The console's only write: SQL consumes a fresh password_totp step-up proof of THIS session, then appends the review
 * event and its audit_event row in this transaction. A refusal (no proof, expired session, wrong role) aborts all of it.
 */
export async function recordMediaReview(tx: ContextTx, input: RecordMediaReviewInput, requestId: string): Promise<number> {
  const r = await tx.execute<{ id: string | number }>(
    sql`select teka_superadmin.record_media_review(${input.mediaId}, ${input.version}, ${input.sha256}, ${input.decision}, ${input.rights}, ${input.note}, ${requestId}) as id`,
  );
  return n(r.rows[0]?.id);
}
