/**
 * TEKA-V2-P03 pilot EDITORIAL workflow (fixture only): draft authoring, validation, preview data, digest-bound
 * owner publication, withdrawal and correction by a new immutable version, over teka_v2_pilot (migration 0025).
 * docs/v2-phase03/EDITORIAL.md is the reference. Server-only.
 *
 * Authority (nothing here is a source of truth; PostgreSQL decides):
 *   - the route is reachable only when canUseV2Foundations() (fixture flag, TEKA_ENV test/ci, disposable database,
 *     never production) AND the editorial mode is exactly "fixture" (src/server/editorial/config.ts); otherwise the
 *     generic 404, before any identity work;
 *   - then the EXISTING staff path: withActor (Better Auth session, MFA staff session, request context, exact Origin /
 *     Sec-Fetch-Site / JSON for every POST, bounded strict body), the SQL purpose class 'fictional_fixture', the
 *     EXISTING public.teka_editorial_roles() probe, the pilot toggle, and the roles of teka_v2_pilot.staff_roles();
 *   - every write is a column INSERT by teka_app under the 0025 RLS policies and guard triggers (digest bound to the
 *     content by public.teka_jsonb_sha256, sequential versions, one route per lesson key, published Phase 02 references,
 *     state machine, expected visible pointer). The app pre-checks only to give precise refusals.
 * Media. The pilot media manifest (media.ts) states "isolated_evaluation_only": it proves the bytes are AVAILABLE for a
 * private evaluation, never that a human approved them. Nothing here records or implies a media approval, and a
 * publication is never production or public: the body must name the private fixture scope and nothing else.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "../../actor/actor";
import type { ContextTx } from "../../db/context";
import { editorialPageMode } from "../../editorial/config";
import { actorBindingRefusal } from "../../editorial/routes";
import { editorialRoles, purposeClass } from "../../editorial/service";
import { json, problem } from "../../http/problem";
import { recordAudit } from "../../services/audit";
import { withActor } from "../../http/route";
import { canUseV2Foundations } from "../feature";
import { calendarDayOn, expandCalendar } from "../planning/calendar";
import { checkPilotLessonMedia, loadPilotMediaIndex, PILOT_MEDIA_ELIGIBILITY } from "./media";
import type { FieldError, ProblemCode } from "@/shared/contracts/problem";
import { calendarConfig } from "@/shared/contracts/v2/calendar";
import { isIsoCivilDate, isoCivilDate, isYearMonth, recordVersion, safeText, sha256Hex } from "@/shared/contracts/v2/common";
import { pilotLesson, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, PILOT_GRADES, type PilotGrade } from "@/shared/contracts/v2/pilot-transport";

/* ------------------------------------------------------------------ constants */

export const PILOT_EDITORIAL_BASE = "/api/v2/pilot/editorial";
export const PILOT_STAFF_ROLES = ["pedagogical_admin", "editorial_owner"] as const;
export type PilotStaffRole = (typeof PILOT_STAFF_ROLES)[number];
/** Stored refs of every edition (the 0025 CHECK format). */
export const PILOT_TEMPLATE_REF = "teka-v2-pilot-player/1";
export const PILOT_SCHEMA_REF = "teka-v2-pilot/1";
export const PILOT_CONTENT_ORIGIN = "fictional_fixture";
/** The only publication scope the route accepts: private evaluation on a disposable fixture database. */
export const PILOT_PUBLICATION_SCOPE = "fixture_private_evaluation";
/** The SQL CHECK caps a content at 64 KiB; the body adds the routing fields. */
export const PILOT_EDITORIAL_MAX_BODY_BYTES = 80 * 1024;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = z.string().regex(UUID_RE, { message: "invalid_uuid" });
const lessonKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/, { message: "invalid_lesson_key" });
const releaseId = z.string().regex(/^[a-z0-9][a-z0-9._-]{2,79}$/, { message: "invalid_release_id" });
const resumePolicy = z.enum(["resume_allowed", "closed"]);
export type PilotResumePolicy = z.infer<typeof resumePolicy>;

/* ------------------------------------------------------------------ request bodies (strict) */

export const pilotDraftBody = z.strictObject({
  lessonKey,
  /** Compare-and-set: 1 for a new lesson key, latest + 1 for a correction. */
  expectedVersionNo: z.number().int().min(1).max(1000),
  gradeCode: z.enum(PILOT_GRADES),
  calendar: z.strictObject({ profileId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/, { message: "invalid_profile_id" }), versionNo: recordVersion }),
  assignmentDate: isoCivilDate,
  slot: z.number().int().min(1).max(4),
  /** Defaults to the calendar version's (published) release. */
  sourceReleaseId: releaseId.nullable().optional(),
  baseLessonVersionId: uuid.nullable().optional(),
  content: z.unknown(),
});
export type PilotDraftBody = z.output<typeof pilotDraftBody>;

export const pilotPublicationBody = z
  .strictObject({
    decision: z.literal("publish"),
    /** The digest the owner reviewed (the page shows it); SQL re-binds it to the edition. */
    reviewedSha256: sha256Hex,
    /** The route's visible edition the owner saw (null: none). Compare-and-set against the pointer. */
    expectedVisibleEditionId: uuid.nullable(),
    /** Required exactly when the publication supersedes a visible edition. */
    resumePolicy: resumePolicy.nullable(),
    scope: z.literal(PILOT_PUBLICATION_SCOPE),
    review: z.strictObject({ contentReviewed: z.literal(true), mediaNotHumanApproved: z.literal(true), notForProduction: z.literal(true) }),
    ownerWords: safeText(360),
  })
  .superRefine((b, ctx) => {
    if ((b.expectedVisibleEditionId === null) !== (b.resumePolicy === null)) ctx.addIssue({ code: "custom", path: ["resumePolicy"], message: "resume_policy_iff_supersession" });
  });
export type PilotPublicationBody = z.output<typeof pilotPublicationBody>;

export const pilotWithdrawalBody = z.strictObject({ reviewedSha256: sha256Hex, resumePolicy, reason: safeText(500) });
export type PilotWithdrawalBody = z.output<typeof pilotWithdrawalBody>;

/* ------------------------------------------------------------------ refusals */

export class PilotEditorialRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: ProblemCode,
    readonly errors: FieldError[] = [],
    readonly currentVersion?: number,
  ) {
    super(`pilot editorial refused: ${code}`);
    this.name = "PilotEditorialRefusal";
  }
}

/** Guard constraint names of 0025-0027 (SQLSTATE 23514) and the unique keys of a lost race (23505). */
const SQL_REFUSALS: Record<string, [number, ProblemCode, string?]> = {
  teka_v2_pilot_edition_stale: [409, "version_conflict"],
  lesson_edition_version_key: [409, "version_conflict"],
  teka_v2_pilot_edition_route: [422, "validation_failed", "route_changed"],
  teka_v2_pilot_grade_inactive: [422, "validation_failed", "grade_inactive"],
  teka_v2_pilot_foundation_unpublished: [422, "validation_failed", "foundation_unpublished"],
  // 0026 month CHECK (dropped by 0027); kept so an application against a 0026 database still answers precisely.
  lesson_edition_pilot_window: [422, "validation_failed", "outside_pilot_window"],
  // 0027 trigger: the date is not a learning day of the route's calendar version (the pre-check below gives the reason).
  lesson_edition_learning_day: [422, "validation_failed", "not_a_learning_day"],
  lesson_edition_date_in_year: [422, "validation_failed", "date_outside_year"],
  lesson_edition_sha256_bound: [422, "validation_failed", "digest_unbound"],
  lesson_edition_activity_count_bound: [422, "validation_failed", "activity_count_unbound"],
  lesson_edition_content_check: [422, "validation_failed", "content_too_large"],
  teka_v2_pilot_event_digest: [409, "version_conflict"],
  teka_v2_pilot_route_stale: [409, "version_conflict"],
  teka_v2_pilot_event_transition: [409, "editorial_state_conflict"],
  teka_v2_pilot_foundation_overlap: [409, "editorial_state_conflict"],
  edition_event_once_key: [409, "editorial_state_conflict"],
  edition_event_seq_key: [409, "editorial_state_conflict"],
  // 0029 trigger edition_event_step_up: no fresh password_totp proof of this session to consume (nothing was kept).
  teka_v2_pilot_step_up_required: [403, "step_up_required"],
};

type PgError = { code?: string; constraint?: string };
function pgError(e: unknown): PgError | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = cur as PgError;
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) return c;
  }
  return null;
}

/** withActor `abort`: the request transaction has already rolled back. No SQL text is ever echoed. */
export function pilotEditorialAbort(e: unknown, requestId: string): Response | null {
  if (e instanceof PilotEditorialRefusal) {
    return problem(e.status, e.code, { requestId, ...(e.errors.length ? { errors: e.errors } : {}), ...(e.currentVersion !== undefined ? { currentVersion: e.currentVersion } : {}) });
  }
  const pg = pgError(e);
  if (!pg) return null;
  // RLS WITH CHECK / missing column privilege: the policy refused this actor (role, toggle, database class).
  if (pg.code === "42501") return problem(403, "forbidden", { requestId });
  if ((pg.code === "23514" || pg.code === "23505") && pg.constraint && SQL_REFUSALS[pg.constraint]) {
    const [status, code, field] = SQL_REFUSALS[pg.constraint]!;
    if (code === "step_up_required") return problem(status, code, { requestId });
    return problem(status, code, { requestId, ...(field ? { errors: [{ field: "edition", code: field }] } : {}) });
  }
  if (pg.code === "23503") return problem(422, "validation_failed", { requestId, errors: [{ field: "edition", code: "reference_unknown" }] });
  // 07-C review M5: a Superadmin revocation of this adult racing this request (deadlock / serialization): nothing was kept.
  if (pg.code === "40P01" || pg.code === "40001") return problem(409, "version_conflict", { requestId });
  return null;
}

/* ------------------------------------------------------------------ authority (pg-derived) */

/** The pilot switch (runtime_toggle has no RLS; teka_app reads it). */
export async function pilotStaffToggle(tx: ContextTx): Promise<boolean> {
  const r = await tx.execute<{ on: boolean | null }>(sql`select (select g.staff_editorial from teka_v2_pilot.runtime_toggle g where g.id = 1) as on`);
  return r.rows[0]?.on === true;
}

/** teka_v2_pilot.staff_roles(): '{}' unless toggle + fictional_fixture database + a valid MFA editorial actor. */
export async function pilotStaffRoles(tx: ContextTx): Promise<PilotStaffRole[]> {
  const r = await tx.execute<{ roles: string[] | null }>(sql`select teka_v2_pilot.staff_roles() as roles`);
  return (r.rows[0]?.roles ?? []).filter((x): x is PilotStaffRole => (PILOT_STAFF_ROLES as readonly string[]).includes(x));
}

/** Whether this process may serve the pilot editorial area at all (pure configuration; SQL still decides). */
export function pilotEditorialConfigured(): boolean {
  return canUseV2Foundations() && editorialPageMode() === "fixture";
}

/* ------------------------------------------------------------------ validation */

export type PilotBadges = {
  contract: "valid" | "invalid";
  objectives: "found" | "missing" | "unchecked";
  calendar: "eligible" | "ineligible" | "unreadable";
  route: "free" | "phase02_occupied" | "unchecked";
  /** Availability of the pinned media for a PRIVATE evaluation only (manifest receipts). Never an approval. */
  media: "available_private_evaluation" | "missing" | "index_unavailable" | "unchecked";
  mediaEligibility: typeof PILOT_MEDIA_ELIGIBILITY;
  /** No human media / content approval is ever recorded by the pilot. */
  humanMediaApproval: "none";
};

type CalendarRow = {
  id: string;
  profile_id: string;
  version_no: number;
  release_id: string;
  academic_year_id: string;
  year_start: string;
  year_end: string;
  effective_from: string;
  settings: unknown;
};

export type PilotRoute = { gradeCode: string; calendarVersionId: string; assignmentDate: string; slot: number };

export type PilotCheck = {
  ok: boolean;
  issues: FieldError[];
  badges: PilotBadges;
  lesson: PilotLesson | null;
  calendar: { id: string; profileId: string; versionNo: number; releaseId: string; academicYearId: string; yearStart: string; yearEnd: string } | null;
  sourceReleaseId: string | null;
  objectiveVersionIds: Record<string, string>;
};

const MAX_ISSUES = 40;

function contractIssues(raw: unknown): { lesson: PilotLesson | null; issues: FieldError[] } {
  const parsed = pilotLesson.safeParse(raw);
  if (parsed.success) return { lesson: parsed.data, issues: [] };
  const issues: FieldError[] = parsed.error.issues.slice(0, MAX_ISSUES).map((i) => ({
    field: ["content", ...i.path].join("."),
    code: i.code === "unrecognized_keys" ? "unknown_field" : i.message && /^[A-Za-z0-9_:.@-]{1,120}$/.test(i.message) ? i.message : i.code,
  }));
  return { lesson: null, issues };
}

async function calendarBy(tx: ContextTx, where: { id: string } | { profileId: string; versionNo: number }): Promise<CalendarRow | null> {
  const cond = "id" in where ? sql`c.id = ${where.id}::uuid` : sql`c.profile_id = ${where.profileId} and c.version_no = ${where.versionNo}`;
  const r = await tx.execute<CalendarRow>(sql`
    select c.id::text as id, c.profile_id, c.version_no, c.release_id, c.academic_year_id, c.year_start::text as year_start,
           c.year_end::text as year_end, c.effective_from::text as effective_from, c.settings
      from teka_v2.calendar_profile_version c
      join teka_v2.curriculum_release r on r.id = c.release_id and r.status = 'published'
     where ${cond}`);
  return r.rows[0] ?? null;
}

/**
 * Every check a draft must pass BEFORE it is created (and again before it is published): the "teka-v2-pilot/1"
 * contract, an active pilot grade, a published calendar version on which the date is an eligible learning day (any month; migration 0027)
 * on or after its effective date, slot 1-4, a published source release of the same year holding a version of EVERY
 * objective of the content for that grade, an optional published base lesson of the grade, no live Phase 02 assignment
 * of another lesson on the route, and the media receipts (every pinned ref in the fixture manifest with its digest,
 * kind and exact transcript). Reads as the staff actor (teka_v2 needs its staff_draft_read or published_read toggle):
 * an unreadable foundation is an issue, never a pass.
 */
export async function checkPilotDraft(
  tx: ContextTx,
  input: { gradeCode: string; calendar: { id: string } | { profileId: string; versionNo: number }; assignmentDate: string; slot: number; sourceReleaseId?: string | null; baseLessonVersionId?: string | null; content: unknown },
): Promise<PilotCheck> {
  const issues: FieldError[] = [];
  const badges: PilotBadges = {
    contract: "invalid",
    objectives: "unchecked",
    calendar: "unreadable",
    route: "unchecked",
    media: "unchecked",
    mediaEligibility: PILOT_MEDIA_ELIGIBILITY,
    humanMediaApproval: "none",
  };
  const { lesson, issues: ci } = contractIssues(input.content);
  issues.push(...ci);
  if (lesson) badges.contract = "valid";

  // Grade: a pilot grade, active in teka_v2.grade (public reference rows).
  if (!(PILOT_GRADES as readonly string[]).includes(input.gradeCode)) issues.push({ field: "gradeCode", code: "not_a_pilot_grade" });
  else {
    const g = await tx.execute<{ active: boolean }>(sql`select g.active from teka_v2.grade g where g.code = ${input.gradeCode}`);
    if (g.rows[0]?.active !== true) issues.push({ field: "gradeCode", code: "grade_inactive" });
  }
  if (!Number.isInteger(input.slot) || input.slot < 1 || input.slot > 4) issues.push({ field: "slot", code: "slot_out_of_range" });

  // Calendar version (published release) and the date on it.
  const cal = await calendarBy(tx, input.calendar);
  let calendar: PilotCheck["calendar"] = null;
  if (!cal) issues.push({ field: "calendar", code: "calendar_unreadable_or_unpublished" });
  else {
    calendar = { id: cal.id, profileId: cal.profile_id, versionNo: cal.version_no, releaseId: cal.release_id, academicYearId: cal.academic_year_id, yearStart: cal.year_start, yearEnd: cal.year_end };
    const config = calendarConfig.safeParse(cal.settings);
    if (!config.success || config.data.academicYear !== cal.academic_year_id) issues.push({ field: "calendar", code: "calendar_settings_invalid" });
    else {
      const day = calendarDayOn(expandCalendar(config.data), input.assignmentDate);
      const before = issues.length;
      if (input.assignmentDate < cal.year_start || input.assignmentDate > cal.year_end) issues.push({ field: "assignmentDate", code: "date_outside_year" });
      if (input.assignmentDate < cal.effective_from) issues.push({ field: "assignmentDate", code: "before_calendar_effective_date" });
      if (!day) issues.push({ field: "assignmentDate", code: "outside_calendar" });
      else if (!day.eligible) issues.push({ field: "assignmentDate", code: `not_a_learning_day:${day.exclusionReasons.join("+") || "excluded"}` });
      badges.calendar = issues.length === before ? "eligible" : "ineligible";
    }
  }

  // Source release (published, same academic year) and the objectives of the content in it.
  const sourceReleaseId = input.sourceReleaseId ?? cal?.release_id ?? null;
  const objectiveVersionIds: Record<string, string> = {};
  if (sourceReleaseId === null) issues.push({ field: "sourceReleaseId", code: "source_release_unknown" });
  else {
    const rel = await tx.execute<{ status: string; academic_year_id: string }>(sql`select r.status, r.academic_year_id from teka_v2.curriculum_release r where r.id = ${sourceReleaseId}`);
    const r0 = rel.rows[0];
    if (!r0 || r0.status !== "published") issues.push({ field: "sourceReleaseId", code: "source_release_unreadable_or_unpublished" });
    else if (cal && r0.academic_year_id !== cal.academic_year_id) issues.push({ field: "sourceReleaseId", code: "source_release_other_year" });
    else if (lesson) {
      const ids = lesson.objectiveIds;
      const found = await tx.execute<{ objective_id: string; id: string }>(sql`
        select o.objective_id, o.id::text as id from teka_v2.objective_version o
         where o.release_id = ${sourceReleaseId} and o.grade_code = ${input.gradeCode}
           and o.objective_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
      for (const row of found.rows) objectiveVersionIds[row.objective_id] = row.id;
      const missing = ids.filter((i) => !objectiveVersionIds[i]);
      for (const m of missing) issues.push({ field: "content.objectiveIds", code: `objective_unknown_for_grade:${m}` });
      badges.objectives = missing.length === 0 ? "found" : "missing";
    }
  }

  // Optional Phase 02 base lesson (published, same grade).
  const base = input.baseLessonVersionId ?? null;
  if (base !== null) {
    const b = await tx.execute<{ grade_code: string; published: boolean }>(sql`
      select l.grade_code, exists (select 1 from teka_v2.curriculum_release r where r.id = l.release_id and r.status = 'published') as published
        from teka_v2.lesson_version l where l.id = ${base}::uuid`);
    const b0 = b.rows[0];
    if (!b0 || !b0.published) issues.push({ field: "baseLessonVersionId", code: "base_lesson_unreadable_or_unpublished" });
    else if (b0.grade_code !== input.gradeCode) issues.push({ field: "baseLessonVersionId", code: "base_lesson_other_grade" });
  }

  // Route: no LIVE Phase 02 assignment of another lesson (the publication guard re-checks under its lock).
  if (cal) {
    const occ = await tx.execute<{ n: number }>(sql`
      select count(*)::int as n from teka_v2.daily_assignment a join teka_v2.published_release p on p.release_id = a.release_id
       where a.calendar_profile_version_id = ${cal.id}::uuid and a.grade_code = ${input.gradeCode} and a.assignment_date = ${input.assignmentDate}::date
         and a.slot = ${input.slot} and a.lesson_version_id is distinct from ${base}::uuid`);
    if ((occ.rows[0]?.n ?? 0) > 0) {
      issues.push({ field: "slot", code: "phase02_assignment_occupies_route" });
      badges.route = "phase02_occupied";
    } else badges.route = "free";
  }

  // Media receipts (manifest entries), never an approval. Fixture store: the lesson must resolve in ONE served
  // manifest, whichever it is (TD-2: the listing order of the store no longer matters).
  if (lesson) {
    const idx = await checkPilotLessonMedia(lesson);
    if (!idx.ok) {
      issues.push({ field: "media", code: `media_index_unavailable:${idx.reason}` });
      badges.media = "index_unavailable";
    } else {
      const mi = idx.issues;
      for (const m of mi.slice(0, MAX_ISSUES)) issues.push({ field: "media", code: m });
      badges.media = mi.length === 0 ? "available_private_evaluation" : "missing";
    }
  }

  return { ok: issues.length === 0, issues: issues.slice(0, MAX_ISSUES * 2), badges, lesson, calendar, sourceReleaseId, objectiveVersionIds };
}

/* ------------------------------------------------------------------ reads */

export type PilotEditionStatus = "draft" | "published" | "withdrawn" | "superseded";

export type PilotEditionSummary = {
  id: string;
  lessonKey: string;
  versionNo: number;
  gradeCode: string;
  calendar: { id: string; profileId: string | null; versionNo: number | null };
  assignmentDate: string;
  slot: number;
  titleFr: string | null;
  contentSha256: string;
  activityCount: number;
  status: PilotEditionStatus;
  visible: boolean;
  createdAt: string;
  createdByMe: boolean;
};

type EditionRow = {
  id: string;
  lesson_key: string;
  version_no: number;
  grade_code: string;
  calendar_profile_version_id: string;
  profile_id: string | null;
  cal_version_no: number | null;
  assignment_date: string;
  slot: number;
  title: string | null;
  content_sha256: string;
  activity_count: number;
  last_kind: string | null;
  visible: boolean;
  created_at: string;
  created_by_user_id: string;
};

const editionSelect = sql`
  select e.id::text as id, e.lesson_key, e.version_no, e.grade_code, e.calendar_profile_version_id::text as calendar_profile_version_id,
         c.profile_id, c.version_no as cal_version_no, e.assignment_date::text as assignment_date, e.slot,
         e.content->>'titleFr' as title, e.content_sha256, e.activity_count,
         (select x.kind from teka_v2_pilot.edition_event x where x.edition_id = e.id order by x.seq desc limit 1) as last_kind,
         exists (select 1 from teka_v2_pilot.visible_edition v where v.edition_id = e.id) as visible,
         e.created_at::text as created_at, e.created_by_user_id::text as created_by_user_id
    from teka_v2_pilot.lesson_edition e
    left join teka_v2.calendar_profile_version c on c.id = e.calendar_profile_version_id`;

function summaryOf(r: EditionRow, actor: Pick<Actor, "userId">): PilotEditionSummary {
  const status: PilotEditionStatus = r.last_kind === "published" || r.last_kind === "withdrawn" || r.last_kind === "superseded" ? r.last_kind : "draft";
  return {
    id: r.id,
    lessonKey: r.lesson_key,
    versionNo: r.version_no,
    gradeCode: r.grade_code,
    calendar: { id: r.calendar_profile_version_id, profileId: r.profile_id, versionNo: r.cal_version_no },
    assignmentDate: r.assignment_date,
    slot: r.slot,
    titleFr: r.title,
    contentSha256: r.content_sha256,
    activityCount: r.activity_count,
    status,
    visible: r.visible,
    createdAt: r.created_at,
    createdByMe: r.created_by_user_id === actor.userId,
  };
}

/**
 * Bound of the editorial home list. A full academic year of three grades with a few versions per route stays far below
 * it (≈213 learning days × 3 grades); one extra row is read so a longer list is reported as truncated, never silently cut
 * (Phase 06 final regression: the former fixed 200 dropped an edition once three months were published).
 * Truncation order (review R-03/R-04): the rows are SELECTED newest first (assignment date descending), so when the
 * bound is exceeded the hidden rows are always the OLDEST ones, never the newest month; the page and the API still
 * present the kept rows in ascending date order (the exact reverse of the selection order).
 */
export const PILOT_EDITION_LIST_LIMIT = 2000;

/**
 * Optional filters of GET /api/v2/pilot/editorial/ (and of the editorial home page):
 *   ?month=YYYY-MM [&grade=PS|MS|GS]       the editions assigned in that month (optionally one grade)
 *   ?date=YYYY-MM-DD&grade=G               exact route lookup (every slot and version of that day and grade)
 *   ?lessonKey=K                           exact key lookup (every version of that key)
 * No parameter: the whole list (bounded, see PILOT_EDITION_LIST_LIMIT). Unknown, repeated, malformed or conflicting
 * parameters are refused (400 validation_failed); the response echoes the applied filters in `filters`.
 */
export type PilotEditionFilters = { month: string | null; grade: PilotGrade | null; date: string | null; lessonKey: string | null };
export const NO_PILOT_EDITION_FILTERS: PilotEditionFilters = { month: null, grade: null, date: null, lessonKey: null };
const FILTER_NAMES = ["month", "grade", "date", "lessonKey"] as const;

export function parsePilotEditionFilters(q: URLSearchParams): { ok: true; filters: PilotEditionFilters } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const out: PilotEditionFilters = { ...NO_PILOT_EDITION_FILTERS };
  const seen = new Set<string>();
  for (const [name, value] of q) {
    if (!(FILTER_NAMES as readonly string[]).includes(name)) {
      errors.push({ field: "query", code: "unknown_parameter" });
      continue;
    }
    if (seen.has(name)) {
      errors.push({ field: name, code: "repeated_parameter" });
      continue;
    }
    seen.add(name);
    if (name === "month") {
      if (isYearMonth(value)) out.month = value;
      else errors.push({ field: "month", code: "invalid_year_month" });
    } else if (name === "grade") {
      if ((PILOT_GRADES as readonly string[]).includes(value)) out.grade = value as PilotGrade;
      else errors.push({ field: "grade", code: "invalid_grade" });
    } else if (name === "date") {
      if (isIsoCivilDate(value)) out.date = value;
      else errors.push({ field: "date", code: "invalid_civil_date" });
    } else {
      if (lessonKey.safeParse(value).success) out.lessonKey = value;
      else errors.push({ field: "lessonKey", code: "invalid_lesson_key" });
    }
  }
  if (errors.length === 0) {
    if (seen.has("date") && !seen.has("grade")) errors.push({ field: "grade", code: "required_with_date" });
    if (seen.has("date") && seen.has("month")) errors.push({ field: "date", code: "conflicts_with_month" });
    if (seen.has("lessonKey") && seen.size > 1) errors.push({ field: "lessonKey", code: "exclusive_parameter" });
  }
  return errors.length ? { ok: false, errors } : { ok: true, filters: out };
}

function monthBounds(month: string): { first: string; next: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { first: `${month}-01`, next };
}

export async function listPilotEditions(
  tx: ContextTx,
  actor: Pick<Actor, "userId">,
  filters: PilotEditionFilters = NO_PILOT_EDITION_FILTERS,
  limit: number = PILOT_EDITION_LIST_LIMIT,
): Promise<{ editions: PilotEditionSummary[]; truncated: boolean }> {
  const where = [];
  if (filters.month) {
    const b = monthBounds(filters.month);
    where.push(sql`e.assignment_date >= ${b.first}::date and e.assignment_date < ${b.next}::date`);
  }
  if (filters.date) where.push(sql`e.assignment_date = ${filters.date}::date`);
  if (filters.grade) where.push(sql`e.grade_code = ${filters.grade}`);
  if (filters.lessonKey) where.push(sql`e.lesson_key = ${filters.lessonKey}`);
  const cond = where.length ? sql` where ${sql.join(where, sql` and `)}` : sql``;
  // Newest first, so a truncation hides the oldest rows (see PILOT_EDITION_LIST_LIMIT); reversed below for display.
  const r = await tx.execute<EditionRow>(
    sql`${editionSelect}${cond} order by e.assignment_date desc, e.grade_code desc, e.slot desc, e.lesson_key desc, e.version_no asc limit ${limit + 1}`,
  );
  const truncated = r.rows.length > limit;
  return { editions: r.rows.slice(0, limit).reverse().map((x) => summaryOf(x, actor)), truncated };
}

/** Months (YYYY-MM, newest first) that hold at least one edition, with their counts: the month picker of the page. */
export async function listPilotEditionMonths(tx: ContextTx): Promise<{ month: string; count: number }[]> {
  const r = await tx.execute<{ month: string; n: number }>(sql`
    select to_char(e.assignment_date, 'YYYY-MM') as month, count(*)::int as n
      from teka_v2_pilot.lesson_edition e group by 1 order by 1 desc limit 120`);
  return r.rows.map((x) => ({ month: x.month, count: Number(x.n) }));
}

export type PilotEditionEvent = { seq: number; kind: string; actorRole: string; byMe: boolean; reason: string | null; resumePolicy: string | null; supersedesEditionId: string | null; recordedAt: string };

export type PilotEditionView = {
  edition: PilotEditionSummary & { sourceReleaseId: string; baseLessonVersionId: string | null; templateRef: string; schemaRef: string; contentOrigin: string };
  content: unknown;
  events: PilotEditionEvent[];
  /** Every version of the same lesson key (newest first). */
  versions: PilotEditionSummary[];
  /** The route's visible edition now (the expected pointer of a publication), or null. */
  routeVisibleEditionId: string | null;
  /** Re-run of every draft check on the STORED content (preview badges; publication re-runs it). */
  check: Omit<PilotCheck, "lesson" | "calendar" | "objectiveVersionIds">;
  nextVersionNo: number;
};

export async function pilotEditionView(tx: ContextTx, actor: Pick<Actor, "userId">, editionId: string): Promise<PilotEditionView | null> {
  if (!UUID_RE.test(editionId)) return null;
  const r = await tx.execute<EditionRow & { source_release_id: string; base_lesson_version_id: string | null; template_ref: string; schema_ref: string; content_origin: string; content: unknown }>(sql`
    select x.*, e.source_release_id, e.base_lesson_version_id::text as base_lesson_version_id, e.template_ref, e.schema_ref, e.content_origin, e.content
      from (${editionSelect} where e.id = ${editionId}::uuid) x
      join teka_v2_pilot.lesson_edition e on e.id = x.id::uuid`);
  const row = r.rows[0];
  if (!row) return null;
  const ev = await tx.execute<{ seq: number; kind: string; actor_role: string; actor_user_id: string; reason: string | null; resume_policy: string | null; supersedes: string | null; recorded_at: string }>(sql`
    select x.seq, x.kind, x.actor_role, x.actor_user_id::text as actor_user_id, x.reason, x.resume_policy, x.supersedes_edition_id::text as supersedes, x.recorded_at::text as recorded_at
      from teka_v2_pilot.edition_event x where x.edition_id = ${editionId}::uuid order by x.seq`);
  const versions = await tx.execute<EditionRow>(sql`${editionSelect} where e.lesson_key = ${row.lesson_key} order by e.version_no desc`);
  const pointer = await tx.execute<{ edition_id: string }>(sql`
    select v.edition_id::text as edition_id from teka_v2_pilot.visible_edition v
     where v.calendar_profile_version_id = ${row.calendar_profile_version_id}::uuid and v.grade_code = ${row.grade_code}
       and v.assignment_date = ${row.assignment_date}::date and v.slot = ${row.slot}`);
  const check = await checkPilotDraft(tx, {
    gradeCode: row.grade_code,
    calendar: { id: row.calendar_profile_version_id },
    assignmentDate: row.assignment_date,
    slot: row.slot,
    sourceReleaseId: row.source_release_id,
    baseLessonVersionId: row.base_lesson_version_id,
    content: row.content,
  });
  const { lesson: _l, calendar: _c, objectiveVersionIds: _o, ...publicCheck } = check;
  void _l;
  void _c;
  void _o;
  return {
    edition: {
      ...summaryOf(row, actor),
      sourceReleaseId: row.source_release_id,
      baseLessonVersionId: row.base_lesson_version_id,
      templateRef: row.template_ref,
      schemaRef: row.schema_ref,
      contentOrigin: row.content_origin,
    },
    content: row.content,
    events: ev.rows.map((e) => ({
      seq: e.seq,
      kind: e.kind,
      actorRole: e.actor_role,
      byMe: e.actor_user_id === actor.userId,
      reason: e.reason,
      resumePolicy: e.resume_policy,
      supersedesEditionId: e.supersedes,
      recordedAt: e.recorded_at,
    })),
    versions: versions.rows.map((v) => summaryOf(v, actor)),
    routeVisibleEditionId: pointer.rows[0]?.edition_id ?? null,
    check: publicCheck,
    nextVersionNo: Math.max(0, ...versions.rows.map((v) => v.version_no)) + 1,
  };
}

/* ------------------------------------------------------------------ reference import (local fixture content) */

const REFERENCE_FILES: Readonly<Record<PilotGrade, string>> = {
  PS: "ps-les-mots-du-jardin.json",
  MS: "ms-le-panier-d-oka.json",
  GS: "gs-les-coquillages-d-oka.json",
};
const REFERENCE_MAX_BYTES = 64 * 1024;

export type PilotReference = {
  grade: PilotGrade;
  suggested: { lessonKey: string; gradeCode: PilotGrade; calendar: { profileId: string; versionNo: number }; assignmentDate: string; slot: number };
  /** The descriptor with every { mediaId, version } pinned to its manifest digest where the manifest has it. */
  content: unknown;
  pinning: { pinned: number; unpinned: string[]; index: "available" | `unavailable:${string}` };
};

function pinRefs(v: unknown, byRef: ReadonlyMap<string, { sha256: string }> | null, out: { pinned: number; unpinned: Set<string> }): unknown {
  if (Array.isArray(v)) return v.map((x) => pinRefs(x, byRef, out));
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    if (keys.length === 2 && keys[0] === "mediaId" && keys[1] === "version" && typeof o.mediaId === "string" && typeof o.version === "number") {
      const key = `${o.mediaId}@${o.version}`;
      const e = byRef?.get(key);
      if (!e) {
        out.unpinned.add(key);
        return { mediaId: o.mediaId, version: o.version };
      }
      out.pinned++;
      return { mediaId: o.mediaId, version: o.version, sha256: e.sha256 };
    }
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, pinRefs(x, byRef, out)]));
  }
  return v;
}

/**
 * The repository's fictional reference descriptor of a grade (content/v2/pilot/*.json, a fixed file per grade; no
 * caller-supplied path), pinned against the fixture media manifest, as editor input. Nothing is written.
 */
export async function pilotReference(grade: PilotGrade): Promise<PilotReference | null> {
  const file = REFERENCE_FILES[grade];
  if (!file) return null;
  const full = path.join(process.cwd(), "content", "v2", "pilot", file);
  try {
    const st = await stat(full);
    if (!st.isFile() || st.size > REFERENCE_MAX_BYTES) return null;
    const env = JSON.parse(await readFile(full, "utf8")) as { fixture?: unknown; grade?: unknown; plannedDate?: unknown; lesson?: unknown };
    if (env.fixture !== "teka-v2-pilot-fixture/1" || env.grade !== grade || typeof env.plannedDate !== "string") return null;
    const idx = await loadPilotMediaIndex();
    const acc = { pinned: 0, unpinned: new Set<string>() };
    const content = pinRefs(env.lesson, idx.ok ? idx.index.byRef : null, acc);
    return {
      grade,
      suggested: {
        lessonKey: `pilot.${grade.toLowerCase()}.${file.replace(/^[a-z]{2}-/, "").replace(/\.json$/, "")}`,
        gradeCode: grade,
        calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 },
        assignmentDate: env.plannedDate,
        slot: 1,
      },
      content,
      pinning: { pinned: acc.pinned, unpinned: [...acc.unpinned].sort(), index: idx.ok ? "available" : `unavailable:${idx.reason}` },
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ writes */

export type PilotCtx = { tx: ContextTx; actor: Actor; roles: PilotStaffRole[]; requestId: string; query?: URLSearchParams };

function draftCheckInput(b: PilotDraftBody): Parameters<typeof checkPilotDraft>[1] {
  return {
    gradeCode: b.gradeCode,
    calendar: { profileId: b.calendar.profileId, versionNo: b.calendar.versionNo },
    assignmentDate: b.assignmentDate,
    slot: b.slot,
    sourceReleaseId: b.sourceReleaseId ?? null,
    baseLessonVersionId: b.baseLessonVersionId ?? null,
    content: b.content,
  };
}

async function latestVersion(tx: ContextTx, key: string): Promise<number> {
  const r = await tx.execute<{ n: number }>(sql`select coalesce(max(e.version_no), 0)::int as n from teka_v2_pilot.lesson_edition e where e.lesson_key = ${key}`);
  return r.rows[0]?.n ?? 0;
}

/** Dry run: the same checks as a creation, nothing written. */
export async function validatePilotDraft(c: PilotCtx, b: PilotDraftBody): Promise<{ ok: boolean; issues: FieldError[]; badges: PilotBadges; nextVersionNo: number }> {
  const check = await checkPilotDraft(c.tx, draftCheckInput(b));
  const next =(await latestVersion(c.tx, b.lessonKey)) + 1;
  const issues = [...check.issues];
  if (b.expectedVersionNo !== next) issues.push({ field: "expectedVersionNo", code: `expected_version:${next}` });
  return { ok: issues.length === 0, issues, badges: check.badges, nextVersionNo: next };
}

/**
 * A new immutable draft version (first version or a correction). Refused with 422 validation_failed (+ field codes)
 * unless every check passes; 409 version_conflict when expectedVersionNo is not latest + 1. SQL computes the digest
 * (public.teka_jsonb_sha256) and re-checks everything in its guard.
 */
export async function createPilotDraft(c: PilotCtx, b: PilotDraftBody): Promise<Response> {
  const check = await checkPilotDraft(c.tx, draftCheckInput(b));
  if (!check.ok || !check.lesson || !check.calendar || !check.sourceReleaseId) throw new PilotEditorialRefusal(422, "validation_failed", check.issues);
  const latest = await latestVersion(c.tx, b.lessonKey);
  if (b.expectedVersionNo !== latest + 1) throw new PilotEditorialRefusal(409, "version_conflict", [], latest);
  const lesson = check.lesson;
  const objectiveVersionId = check.objectiveVersionIds[lesson.objectiveIds[0]!]!;
  const content = JSON.stringify(lesson);
  const cal = check.calendar;
  const r = await c.tx.execute<{ id: string; sha: string; version_no: number }>(sql`
    insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
      assignment_date, slot, source_release_id, base_lesson_version_id, objective_version_id, content_origin, template_ref, schema_ref, content,
      content_sha256, activity_count, created_by_user_id)
    values (${b.lessonKey}, ${b.expectedVersionNo}, ${b.gradeCode}, ${cal.academicYearId}, ${cal.yearStart}::date, ${cal.yearEnd}::date, ${cal.id}::uuid,
      ${b.assignmentDate}::date, ${b.slot}, ${check.sourceReleaseId}, ${b.baseLessonVersionId ?? null}::uuid, ${objectiveVersionId}::uuid,
      ${PILOT_CONTENT_ORIGIN}, ${PILOT_TEMPLATE_REF}, ${PILOT_SCHEMA_REF}, ${content}::jsonb, public.teka_jsonb_sha256(${content}::jsonb),
      ${lesson.activities.length}, ${c.actor.userId}::uuid)
    returning id::text as id, content_sha256 as sha, version_no`);
  const row = r.rows[0]!;
  return json(201, { edition: "v2_pilot_edition", editionId: row.id, lessonKey: b.lessonKey, versionNo: row.version_no, contentSha256: row.sha, status: "draft", badges: check.badges });
}

async function editionForEvent(tx: ContextTx, id: string): Promise<{ sha: string; lastKind: string | null; visible: boolean; route: PilotRoute; base: string | null; source: string; content: unknown } | null> {
  const r = await tx.execute<{ sha: string; last_kind: string | null; visible: boolean; grade_code: string; cpv: string; d: string; slot: number; base: string | null; source: string; content: unknown }>(sql`
    select e.content_sha256 as sha,
           (select x.kind from teka_v2_pilot.edition_event x where x.edition_id = e.id order by x.seq desc limit 1) as last_kind,
           exists (select 1 from teka_v2_pilot.visible_edition v where v.edition_id = e.id) as visible,
           e.grade_code, e.calendar_profile_version_id::text as cpv, e.assignment_date::text as d, e.slot,
           e.base_lesson_version_id::text as base, e.source_release_id as source, e.content
      from teka_v2_pilot.lesson_edition e where e.id = ${id}::uuid`);
  const x = r.rows[0];
  if (!x) return null;
  return { sha: x.sha, lastKind: x.last_kind, visible: x.visible, route: { gradeCode: x.grade_code, calendarVersionId: x.cpv, assignmentDate: x.d, slot: x.slot }, base: x.base, source: x.source, content: x.content };
}

/**
 * Phase 07-C (owner order D, mirror of V1): a publication, a correction publication (supersession) or a withdrawal
 * needs a FRESH recent-authentication proof (POST /api/v1/account/step-up, password + a new TOTP code, 10 minutes,
 * one action). Migration 0029's trigger edition_event_step_up consumes it inside SQL with the event insert; a missing
 * proof aborts the request (403 step_up_required, nothing kept). This locks the session row and its proofs FIRST
 * (lock order session -> proof, src/server/account/step-up.ts) before any route lock of the event insert.
 */
async function lockStepUpProofs(c: PilotCtx): Promise<void> {
  await c.tx.execute(sql`select s.id from auth_session s where s.id = ${c.actor.sessionId}::uuid and s.user_id = ${c.actor.userId}::uuid for update of s`);
  await c.tx.execute(sql`select p.id from auth_step_up p where p.session_id = ${c.actor.sessionId}::uuid and p.user_id = ${c.actor.userId}::uuid and p.consumed_at is null for update of p`);
}

/** The proof the trigger consumed for this request's event (transaction-local; for the audit row only). */
async function consumedStepUpId(c: PilotCtx): Promise<string | null> {
  const r = await c.tx.execute<{ id: string | null }>(sql`select nullif(current_setting('teka.pilot_step_up_id', true), '') as id`);
  return r.rows[0]?.id ?? null;
}

/** The guarded publication reason: the reviewed digest, the private scope and the owner's own words. */
export function publicationReason(sha: string, ownerWords: string): string {
  return `Revue explicite sha256:${sha} · portée ${PILOT_PUBLICATION_SCOPE} · ${ownerWords}`;
}

/**
 * The owner's explicit, digest-bound publication of a draft (editorial_owner only). The reviewed digest must be the
 * edition's, the route's visible edition must be the expected one (supersession compare-and-set; SQL re-checks both
 * under the route lock), and every draft check must still pass (media availability for the PRIVATE evaluation is
 * re-checked; no media approval is implied). Production / public eligibility does not exist here: the strict body only
 * accepts the private fixture scope, and SQL only accepts a fictional_fixture database.
 */
export async function publishPilotEdition(c: PilotCtx, editionId: string, b: PilotPublicationBody): Promise<Response> {
  if (!c.roles.includes("editorial_owner")) throw new PilotEditorialRefusal(403, "forbidden");
  const ed = await editionForEvent(c.tx, editionId);
  if (!ed) throw new PilotEditorialRefusal(404, "not_found");
  if (ed.sha !== b.reviewedSha256) throw new PilotEditorialRefusal(409, "version_conflict", [{ field: "reviewedSha256", code: "stale_review" }]);
  if (ed.lastKind !== null) throw new PilotEditorialRefusal(409, "editorial_state_conflict", [{ field: "edition", code: `already_${ed.lastKind}` }]);
  const check = await checkPilotDraft(c.tx, {
    gradeCode: ed.route.gradeCode,
    calendar: { id: ed.route.calendarVersionId },
    assignmentDate: ed.route.assignmentDate,
    slot: ed.route.slot,
    sourceReleaseId: ed.source,
    baseLessonVersionId: ed.base,
    content: ed.content,
  });
  if (!check.ok) throw new PilotEditorialRefusal(422, "validation_failed", check.issues);
  const pointer = await c.tx.execute<{ edition_id: string }>(sql`
    select v.edition_id::text as edition_id from teka_v2_pilot.visible_edition v
     where v.calendar_profile_version_id = ${ed.route.calendarVersionId}::uuid and v.grade_code = ${ed.route.gradeCode}
       and v.assignment_date = ${ed.route.assignmentDate}::date and v.slot = ${ed.route.slot}`);
  const current = pointer.rows[0]?.edition_id ?? null;
  if (current !== b.expectedVisibleEditionId) throw new PilotEditorialRefusal(409, "version_conflict", [{ field: "expectedVisibleEditionId", code: "route_pointer_moved" }]);
  await lockStepUpProofs(c);
  const ev = await c.tx.execute<{ id: string; seq: number; recorded_at: string }>(sql`
    insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
    values (${editionId}::uuid, 'published', ${b.reviewedSha256}, ${b.expectedVisibleEditionId}::uuid, ${b.resumePolicy}, ${publicationReason(b.reviewedSha256, b.ownerWords)},
            ${c.actor.userId}::uuid, 'editorial_owner')
    returning id::text as id, seq, recorded_at::text as recorded_at`);
  const row = ev.rows[0]!;
  const correction = b.expectedVisibleEditionId !== null;
  await recordAudit(c.tx, {
    actorType: "adult",
    actorUserId: c.actor.userId,
    action: correction ? "pilot.edition.correction_published" : "pilot.edition.published",
    outcome: "success",
    targetType: "v2_pilot_edition",
    targetId: editionId,
    requestId: c.requestId,
    metadata: { eventId: row.id, role: "editorial_owner", contentSha256: b.reviewedSha256, supersededEditionId: b.expectedVisibleEditionId, resumePolicy: b.resumePolicy, stepUpId: await consumedStepUpId(c) },
  });
  return json(201, {
    edition: "v2_pilot_edition",
    editionId,
    status: "published",
    eventId: row.id,
    supersededEditionId: b.expectedVisibleEditionId,
    resumePolicy: b.resumePolicy,
    scope: PILOT_PUBLICATION_SCOPE,
    mediaEligibility: PILOT_MEDIA_ELIGIBILITY,
    recordedAt: row.recorded_at,
  });
}

/** Withdrawal of a route's visible edition (either role), with a reason and the resume policy of open attempts. */
export async function withdrawPilotEdition(c: PilotCtx, editionId: string, b: PilotWithdrawalBody): Promise<Response> {
  const ed = await editionForEvent(c.tx, editionId);
  if (!ed) throw new PilotEditorialRefusal(404, "not_found");
  if (ed.sha !== b.reviewedSha256) throw new PilotEditorialRefusal(409, "version_conflict", [{ field: "reviewedSha256", code: "stale_review" }]);
  if (!ed.visible || ed.lastKind !== "published") throw new PilotEditorialRefusal(409, "lesson_not_published");
  const role: PilotStaffRole = c.roles.includes("editorial_owner") ? "editorial_owner" : "pedagogical_admin";
  await lockStepUpProofs(c);
  const ev = await c.tx.execute<{ id: string; recorded_at: string }>(sql`
    insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
    values (${editionId}::uuid, 'withdrawn', ${b.reviewedSha256}, null, ${b.resumePolicy}, ${b.reason}, ${c.actor.userId}::uuid, ${role})
    returning id::text as id, recorded_at::text as recorded_at`);
  const row = ev.rows[0]!;
  await recordAudit(c.tx, {
    actorType: "adult",
    actorUserId: c.actor.userId,
    action: "pilot.edition.withdrawn",
    outcome: "success",
    targetType: "v2_pilot_edition",
    targetId: editionId,
    reason: b.reason.slice(0, 300),
    requestId: c.requestId,
    metadata: { eventId: row.id, role, contentSha256: b.reviewedSha256, resumePolicy: b.resumePolicy, stepUpId: await consumedStepUpId(c) },
  });
  return json(200, { edition: "v2_pilot_edition", editionId, status: "withdrawn", eventId: row.id, resumePolicy: b.resumePolicy, actorRole: role, recordedAt: row.recorded_at });
}

/* ------------------------------------------------------------------ HTTP router */

type Params = Record<string, string>;
type Def = {
  method: "GET" | "POST";
  pattern: RegExp;
  names: string[];
  roles: readonly PilotStaffRole[];
  body?: z.ZodType;
  run: (c: PilotCtx, p: Params, body: unknown) => Promise<Response>;
};

const ANY_ROLE = PILOT_STAFF_ROLES;
const OWNER_ONLY: readonly PilotStaffRole[] = ["editorial_owner"];
const UUID_SEG = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const def = (method: Def["method"], p: string, names: string[], roles: readonly PilotStaffRole[], run: Def["run"], body?: z.ZodType): Def => ({
  method,
  pattern: new RegExp(`^${p}$`),
  names,
  roles,
  run,
  body,
});
const notFound = (c: PilotCtx) => problem(404, "not_found", { requestId: c.requestId });

const ROUTES: Def[] = [
  def("GET", "/", [], ANY_ROLE, async (c) => {
    const parsed = parsePilotEditionFilters(c.query ?? new URLSearchParams());
    if (!parsed.ok) return problem(400, "validation_failed", { requestId: c.requestId, errors: parsed.errors });
    const list = await listPilotEditions(c.tx, c.actor, parsed.filters);
    return json(200, {
      editorial: "v2_pilot_editorial",
      mode: "fixture",
      contentOrigin: PILOT_CONTENT_ORIGIN,
      publicationScope: PILOT_PUBLICATION_SCOPE,
      mediaEligibility: PILOT_MEDIA_ELIGIBILITY,
      roles: c.roles,
      // Echo of the applied filters: its presence tells a client that this server supports them.
      filters: parsed.filters,
      editionLimit: PILOT_EDITION_LIST_LIMIT,
      editions: list.editions,
      editionsTruncated: list.truncated,
    });
  }),
  def("GET", `/editions/${UUID_SEG}`, ["editionId"], ANY_ROLE, async (c, p) => {
    const v = await pilotEditionView(c.tx, c.actor, p.editionId!);
    return v ? json(200, v) : notFound(c);
  }),
  def("GET", "/reference/(PS|MS|GS)", ["grade"], ANY_ROLE, async (c, p) => {
    const r = await pilotReference(p.grade as PilotGrade);
    return r ? json(200, r) : notFound(c);
  }),
  def("POST", "/validate", [], ANY_ROLE, async (c, _p, b) => json(200, await validatePilotDraft(c, b as PilotDraftBody)), pilotDraftBody),
  def("POST", "/editions", [], ANY_ROLE, (c, _p, b) => createPilotDraft(c, b as PilotDraftBody), pilotDraftBody),
  def("POST", `/editions/${UUID_SEG}/publication`, ["editionId"], OWNER_ONLY, (c, p, b) => publishPilotEdition(c, p.editionId!, b as PilotPublicationBody), pilotPublicationBody),
  def("POST", `/editions/${UUID_SEG}/withdrawal`, ["editionId"], ANY_ROLE, (c, p, b) => withdrawPilotEdition(c, p.editionId!, b as PilotWithdrawalBody), pilotWithdrawalBody),
];

export function pilotEditorialPath(url: string): string | null {
  const p = new URL(url).pathname;
  if (p !== PILOT_EDITORIAL_BASE && !p.startsWith(`${PILOT_EDITORIAL_BASE}/`)) return null;
  const rest = p.slice(PILOT_EDITORIAL_BASE.length).replace(/\/+$/, "");
  return rest === "" ? "/" : rest;
}

export function matchPilotEditorialRoute(method: string, p: string): { def: Def; params: Params } | null {
  for (const d of ROUTES) {
    if (d.method !== method) continue;
    const m = d.pattern.exec(p);
    if (!m) continue;
    const params: Params = {};
    d.names.forEach((n, i) => (params[n] = m[i + 1]!));
    return { def: d, params };
  }
  return null;
}

/**
 * Every GET / POST of /api/v2/pilot/editorial/**. Closed (generic 404, no identity work) unless V2 fixture + editorial
 * fixture mode. Then: withActor (session, MFA staff, exact Origin + JSON for POST, strict bounded body), SQL class
 * fictional_fixture (else 404), the existing editorial roles (none: 403), the pilot toggle (off: 404), the pilot roles
 * of teka_v2_pilot.staff_roles() (none: 403), the expected-actor header binding, the route's role matrix, the service.
 */
export async function pilotEditorialHandler(req: Request): Promise<Response> {
  if (!pilotEditorialConfigured()) return problem(404, "not_found");
  const p = pilotEditorialPath(req.url);
  const matched = p === null ? null : matchPilotEditorialRoute(req.method, p);
  const d = matched?.def;
  const mutating = req.method === "POST";
  return withActor(
    req,
    async (actor, ctx) => {
      if ((await purposeClass(ctx.tx)) !== "fictional_fixture") return problem(404, "not_found", { requestId: ctx.requestId });
      if ((await editorialRoles(ctx.tx)).length === 0) return problem(403, "forbidden", { requestId: ctx.requestId });
      if (!(await pilotStaffToggle(ctx.tx))) return problem(404, "not_found", { requestId: ctx.requestId });
      const roles = await pilotStaffRoles(ctx.tx);
      if (roles.length === 0) return problem(403, "forbidden", { requestId: ctx.requestId });
      const mismatch = actorBindingRefusal(req, actor, ctx.requestId);
      if (mismatch) return mismatch;
      if (!matched || !d) return problem(404, "not_found", { requestId: ctx.requestId });
      if (!d.roles.some((r) => roles.includes(r))) return problem(403, "forbidden", { requestId: ctx.requestId });
      return d.run({ tx: ctx.tx, actor, roles, requestId: ctx.requestId, query: new URL(req.url).searchParams }, matched.params, ctx.body);
    },
    { mutating, body: d?.body, maxBodyBytes: PILOT_EDITORIAL_MAX_BODY_BYTES, abort: pilotEditorialAbort },
  );
}

/* ------------------------------------------------------------------ pages (/pedagogie/pilote) */

export type PilotPageState =
  | { state: "unavailable" }
  | { state: "off" }
  | { state: "forbidden" }
  | { state: "ok"; roles: PilotStaffRole[] };

/** The pilot gate of a /pedagogie/pilote page, inside withEditorialPage's SQL-validated transaction. */
export async function pilotPageState(tx: ContextTx, scope: string): Promise<PilotPageState> {
  if (!pilotEditorialConfigured() || scope !== "fictional_fixture") return { state: "unavailable" };
  if (!(await pilotStaffToggle(tx))) return { state: "off" };
  const roles = await pilotStaffRoles(tx);
  return roles.length === 0 ? { state: "forbidden" } : { state: "ok", roles };
}
