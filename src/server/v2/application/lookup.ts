/**
 * TEKA-V2-P02-C2: authenticated V2 reads for families (server-only; docs/v2-phase02/LOOKUP.md).
 *
 * Only the V2 route handlers import this module, and only AFTER canUseV2Foundations() is true
 * (src/server/v2/feature.ts). Every function takes the request-context transaction (ContextTx) of
 * withActor: PostgreSQL row-level security applies to every statement, and the explicit predicates
 * here (household, open enrollment, published release) are a second, independent filter.
 *
 * What a family may see: catalog metadata of PUBLISHED releases only (release id, grade code,
 * calendar profile id / version number, the evaluated calendar day, assigned lesson id / version /
 * French title). Never: a draft release or any row of one, lesson content (activities, answers,
 * media), media reviews, source documents, or anything of another household.
 *
 * Authorisation is the V1 child:read decision on current facts (services/learning.ts authorizeRead:
 * active household, own active membership, unrevoked grant for a caregiver). Unknown, other-household,
 * non-granted and revoked-grant children are the same 404; an archived child is 409 child_archived
 * with no schedule field. Both are thrown as LearningRefusal and answered by learningAbort.
 */
import { and, asc, desc, eq, getTableName, isNull, sql } from "drizzle-orm";
import type { Identity } from "../../actor/actor";
import type { ContextTx } from "../../db/context";
import {
  v2CalendarProfileVersion,
  v2ChildGradeEnrollment,
  v2CurriculumRelease,
  v2DailyAssignment,
  v2Grade,
  v2LessonVersion,
  v2PublishedRelease,
  v2RuntimeToggle,
} from "../../db/schema/v2";
import { normalizeUuid } from "../../services/ids";
import { authorizeRead, refuse } from "../../services/learning";
import { calendarDayOn, expandCalendar, type ExclusionReason } from "../planning/calendar";
import { calendarConfig, type CalendarConfig, type VacationPolicy } from "@/shared/contracts/v2/calendar";
import { isIsoCivilDate, safeTextIssue, type IsoWeekday } from "@/shared/contracts/v2/common";

/** Version of the child schedule payload (GET /api/v2/foundation/children/{childId}/schedule). */
export const V2_CHILD_SCHEDULE_VERSION = 1;

/** The V1 business zone: preferred as the reference zone when the calendar lists it. */
const V1_BUSINESS_ZONE = "Africa/Kinshasa";

/** Every teka_v2 table a family read touches: all must be readable (schema USAGE + table SELECT) or V2 is "unavailable". */
const FAMILY_READ_TABLES = [v2Grade, v2RuntimeToggle, v2CurriculumRelease, v2PublishedRelease, v2CalendarProfileVersion, v2LessonVersion, v2DailyAssignment, v2ChildGradeEnrollment].map(
  (t) => getTableName(t),
);

/* ------------------------------------------------------------------ catalog availability */

/**
 * True only if the teka_v2 schema exists and the current role may use it and SELECT every table a family
 * read needs. Asked through the catalog (has_*_privilege on oids), so a missing schema or a missing grant
 * is answered "false" instead of aborting the request transaction with 3F000 / 42501.
 */
export async function v2CatalogReadable(tx: ContextTx): Promise<boolean> {
  const r = await tx.execute<{ readable: number }>(sql`
    select count(*)::int as readable
      from pg_catalog.pg_namespace n
      join pg_catalog.pg_class c on c.relnamespace = n.oid
     where n.nspname = 'teka_v2'
       and has_schema_privilege(n.oid, 'USAGE')
       and c.relkind in ('r', 'p')
       and c.relname in (${sql.join(
         FAMILY_READ_TABLES.map((name) => sql`${name}`),
         sql`, `,
       )})
       and has_table_privilege(c.oid, 'SELECT')`);
  return r.rows[0]?.readable === FAMILY_READ_TABLES.length;
}

/** The migrator-controlled published_read toggle (no visible row = off). */
async function publishedReadOn(tx: ContextTx): Promise<boolean> {
  const rows = await tx.select({ on: v2RuntimeToggle.publishedRead }).from(v2RuntimeToggle).where(eq(v2RuntimeToggle.id, 1)).limit(1);
  return rows[0]?.on === true;
}

async function familyReadsEnabled(tx: ContextTx): Promise<boolean> {
  return (await v2CatalogReadable(tx)) && (await publishedReadOn(tx));
}

export type V2CatalogReadiness = { version: string | null; ready: boolean };

/**
 * Probe readiness: ready = the catalog is readable, published reads are switched on AND a published release
 * is the current pointer of some academic year; version = that release id (the most recently published
 * pointer). Metadata only.
 */
export async function v2CatalogReadiness(tx: ContextTx): Promise<V2CatalogReadiness> {
  if (!(await familyReadsEnabled(tx))) return { version: null, ready: false };
  const rows = await tx
    .select({ id: v2CurriculumRelease.id })
    .from(v2PublishedRelease)
    .innerJoin(
      v2CurriculumRelease,
      and(eq(v2CurriculumRelease.id, v2PublishedRelease.releaseId), eq(v2CurriculumRelease.academicYearId, v2PublishedRelease.academicYearId), eq(v2CurriculumRelease.status, "published")),
    )
    .orderBy(desc(v2PublishedRelease.publishedAt), asc(v2PublishedRelease.academicYearId))
    .limit(1);
  const id = rows[0]?.id ?? null;
  return { version: id, ready: id !== null };
}

/* ------------------------------------------------------------------ child schedule */

export const V2_SCHEDULE_STATUSES = [
  /** V2 is not readable here (schema / grants / published_read off), or the child's V2 calendar is not a usable published one. */
  "catalog_unavailable",
  /** The child has neither an open V2 enrollment nor an open V1 enrollment. */
  "no_enrollment",
  /** No V2 enrollment; the open V1 level could not be mapped (grade inactive / absent, zero or several published calendars). */
  "mapping_unavailable",
  /** The date is outside the calendar's range. */
  "outside_calendar",
  /** The date is before the V2 enrollment's start date. */
  "before_start",
  /** Weekend, non-eligible weekday, holiday or excluded vacation day. */
  "not_a_learning_day",
  /** A learning day without a published assignment for this grade / calendar. */
  "no_assignment",
  /** A learning day with at least one published assignment. */
  "scheduled",
] as const;
export type V2ScheduleStatus = (typeof V2_SCHEDULE_STATUSES)[number];

export type V2ScheduleEnrollment = {
  /** v2_enrollment: the child's open teka_v2.child_grade_enrollment; v1_level_mapping: derived from the open V1 PS/GS enrollment. */
  source: "v2_enrollment" | "v1_level_mapping";
  gradeCode: string;
  academicYearId: string;
  calendar: { profileId: string; versionNo: number; releaseId: string };
  startDate: string | null;
};

export type V2ScheduleDay = {
  isoWeekday: IsoWeekday;
  eligible: boolean;
  exclusionReasons: ExclusionReason[];
  statutoryHolidays: string[];
  observedHolidays: { key: string; observes: string }[];
  vacation: string | null;
  duringVacation: boolean;
  vacationPolicy: VacationPolicy;
};

export type V2ScheduleAssignment = { slot: number; lessonId: string; lessonVersion: number; titleFr: string | null };

export type V2ChildSchedule = {
  schedule: "v2_child_schedule";
  scheduleVersion: typeof V2_CHILD_SCHEDULE_VERSION;
  childId: string;
  date: string;
  status: V2ScheduleStatus;
  /** Reference IANA zone of the calendar (the client decides "today" with it); null without a calendar. */
  timeZone: string | null;
  enrollment: V2ScheduleEnrollment | null;
  day: V2ScheduleDay | null;
  assignments: V2ScheduleAssignment[];
};

/** "YYYY-MM-DD" from exactly one `date` query parameter (a real civil day, year 1970-2999); null = invalid / absent / repeated. */
export function scheduleDateParam(url: URL): string | null {
  const all = url.searchParams.getAll("date");
  if (all.length !== 1) return null;
  const v = all[0]!;
  return isIsoCivilDate(v) ? v : null;
}

type CalendarRow = { id: string; profileId: string; versionNo: number; releaseId: string; academicYearId: string; settings: unknown };

const calendarCols = {
  id: v2CalendarProfileVersion.id,
  profileId: v2CalendarProfileVersion.profileId,
  versionNo: v2CalendarProfileVersion.versionNo,
  releaseId: v2CalendarProfileVersion.releaseId,
  academicYearId: v2CalendarProfileVersion.academicYearId,
  settings: v2CalendarProfileVersion.settings,
};

/** A calendar profile version of a PUBLISHED release (a draft one is never read for a family). */
async function publishedCalendar(tx: ContextTx, calendarProfileVersionId: string): Promise<CalendarRow | null> {
  const rows = await tx
    .select(calendarCols)
    .from(v2CalendarProfileVersion)
    .innerJoin(v2CurriculumRelease, and(eq(v2CurriculumRelease.id, v2CalendarProfileVersion.releaseId), eq(v2CurriculumRelease.status, "published")))
    .where(eq(v2CalendarProfileVersion.id, calendarProfileVersionId))
    .limit(1);
  return rows[0] ?? null;
}

type Target = { enrollment: V2ScheduleEnrollment; calendar: CalendarRow } | { status: "catalog_unavailable" | "no_enrollment" | "mapping_unavailable" };

/** The child's open V2 enrollment (explicit household + child predicate; RLS filters as well). */
async function v2Enrollment(tx: ContextTx, householdId: string, childId: string): Promise<Target | null> {
  const rows = await tx
    .select({
      gradeCode: v2ChildGradeEnrollment.gradeCode,
      academicYearId: v2ChildGradeEnrollment.academicYearId,
      startDate: v2ChildGradeEnrollment.startDate,
      calendarProfileVersionId: v2ChildGradeEnrollment.calendarProfileVersionId,
    })
    .from(v2ChildGradeEnrollment)
    .where(and(eq(v2ChildGradeEnrollment.householdId, householdId), eq(v2ChildGradeEnrollment.childId, childId), isNull(v2ChildGradeEnrollment.closedAt)))
    .limit(1);
  const e = rows[0];
  if (!e) return null;
  // An enrollment whose calendar is not (or no longer visibly) published is NOT silently replaced by the V1 mapping.
  const calendar = await publishedCalendar(tx, e.calendarProfileVersionId);
  if (!calendar || calendar.academicYearId !== e.academicYearId) return { status: "catalog_unavailable" };
  return {
    enrollment: {
      source: "v2_enrollment",
      gradeCode: e.gradeCode,
      academicYearId: e.academicYearId,
      calendar: { profileId: calendar.profileId, versionNo: calendar.versionNo, releaseId: calendar.releaseId },
      startDate: e.startDate,
    },
    calendar,
  };
}

/**
 * Dynamic, read-only mapping of an open V1 enrollment (level PS / GS, academic year Y) when the child has no
 * V2 enrollment: grade = the active V2 grade with the same code; calendar = the latest published version of the
 * ONLY calendar profile that has a published version for Y. Zero or several profiles: no guess
 * (mapping_unavailable). Nothing is written.
 */
async function v1Mapping(tx: ContextTx, level: string, academicYearId: string): Promise<Target> {
  const grade = await tx
    .select({ code: v2Grade.code })
    .from(v2Grade)
    .where(and(eq(v2Grade.code, level), eq(v2Grade.active, true)))
    .limit(1);
  if (!grade[0]) return { status: "mapping_unavailable" };
  const candidates = await tx
    .select(calendarCols)
    .from(v2CalendarProfileVersion)
    .innerJoin(v2CurriculumRelease, and(eq(v2CurriculumRelease.id, v2CalendarProfileVersion.releaseId), eq(v2CurriculumRelease.status, "published")))
    .where(eq(v2CalendarProfileVersion.academicYearId, academicYearId))
    .orderBy(asc(v2CalendarProfileVersion.profileId), desc(v2CalendarProfileVersion.versionNo));
  const profiles = new Set(candidates.map((c) => c.profileId));
  const calendar = candidates[0];
  if (profiles.size !== 1 || !calendar) return { status: "mapping_unavailable" };
  return {
    enrollment: {
      source: "v1_level_mapping",
      gradeCode: grade[0].code,
      academicYearId,
      calendar: { profileId: calendar.profileId, versionNo: calendar.versionNo, releaseId: calendar.releaseId },
      startDate: null,
    },
    calendar,
  };
}

/** The validated calendar config of a stored version (contract + same academic year), or null. */
function configOf(row: CalendarRow): CalendarConfig | null {
  const parsed = calendarConfig.safeParse(row.settings);
  if (!parsed.success || parsed.data.academicYear !== row.academicYearId) return null;
  return parsed.data;
}

function referenceZone(config: CalendarConfig): string {
  return config.jurisdictionTimeZones.includes(V1_BUSINESS_ZONE) ? V1_BUSINESS_ZONE : config.jurisdictionTimeZones[0]!;
}

/** A French title only if it still passes the V2 plain-text rule (else null; never the raw content). */
function safeTitle(v: string | null): string | null {
  if (typeof v !== "string" || v.length > 120 || safeTextIssue(v) !== null) return null;
  return v;
}

/**
 * Published lessons assigned to (calendar version, grade, date) in the CURRENT published release of the
 * academic year; the lesson version's own release must be published as well. Ids, version and title only.
 */
async function assignmentsOn(tx: ContextTx, t: { enrollment: V2ScheduleEnrollment; calendar: CalendarRow }, date: string): Promise<V2ScheduleAssignment[]> {
  const lessonRelease = sql`exists (select 1 from ${v2CurriculumRelease} lr where lr.id = ${v2LessonVersion.releaseId} and lr.status = 'published')`;
  const rows = await tx
    .select({
      slot: v2DailyAssignment.slot,
      lessonId: v2LessonVersion.lessonId,
      lessonVersion: v2LessonVersion.versionNo,
      titleFr: sql<string | null>`${v2LessonVersion.content}->>'titleFr'`,
    })
    .from(v2DailyAssignment)
    .innerJoin(
      v2PublishedRelease,
      and(eq(v2PublishedRelease.releaseId, v2DailyAssignment.releaseId), eq(v2PublishedRelease.academicYearId, v2DailyAssignment.academicYearId)),
    )
    .innerJoin(v2CurriculumRelease, and(eq(v2CurriculumRelease.id, v2DailyAssignment.releaseId), eq(v2CurriculumRelease.status, "published")))
    .innerJoin(v2LessonVersion, and(eq(v2LessonVersion.id, v2DailyAssignment.lessonVersionId), eq(v2LessonVersion.gradeCode, v2DailyAssignment.gradeCode)))
    .where(
      and(
        eq(v2DailyAssignment.academicYearId, t.enrollment.academicYearId),
        eq(v2DailyAssignment.calendarProfileVersionId, t.calendar.id),
        eq(v2DailyAssignment.gradeCode, t.enrollment.gradeCode),
        eq(v2DailyAssignment.assignmentDate, date),
        lessonRelease,
      ),
    )
    .orderBy(asc(v2DailyAssignment.slot));
  return rows.map((r) => ({ slot: r.slot, lessonId: r.lessonId, lessonVersion: r.lessonVersion, titleFr: safeTitle(r.titleFr) }));
}

/**
 * GET /api/v2/foundation/children/{childId}/schedule?date=YYYY-MM-DD for the actor of the request context.
 * Throws LearningRefusal 404 not_found (unknown / unreadable / malformed id) or 409 child_archived.
 */
export async function childSchedule(tx: ContextTx, actor: Identity, childId: string, date: string): Promise<V2ChildSchedule> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  if (!isIsoCivilDate(date)) throw new RangeError("childSchedule requires a validated civil date");
  const f = await authorizeRead(tx, actor, cid);
  if (f.archived) refuse(409, "child_archived");

  const out = (status: V2ScheduleStatus, rest: Partial<Pick<V2ChildSchedule, "timeZone" | "enrollment" | "day" | "assignments">> = {}): V2ChildSchedule => ({
    schedule: "v2_child_schedule",
    scheduleVersion: V2_CHILD_SCHEDULE_VERSION,
    childId: cid,
    date,
    status,
    timeZone: rest.timeZone ?? null,
    enrollment: rest.enrollment ?? null,
    day: rest.day ?? null,
    assignments: rest.assignments ?? [],
  });

  if (!(await familyReadsEnabled(tx))) return out("catalog_unavailable");

  let target = await v2Enrollment(tx, f.householdId, cid);
  if (!target) target = f.enrollment ? await v1Mapping(tx, f.enrollment.level, f.enrollment.academicYearId) : { status: "no_enrollment" };
  if ("status" in target) return out(target.status);

  const config = configOf(target.calendar);
  if (!config) return out("catalog_unavailable");
  const timeZone = referenceZone(config);
  const enrollment = target.enrollment;
  const cal = expandCalendar(config);
  const d = calendarDayOn(cal, date);
  if (!d) return out("outside_calendar", { timeZone, enrollment });
  const day: V2ScheduleDay = {
    isoWeekday: d.isoWeekday,
    eligible: d.eligible,
    exclusionReasons: d.exclusionReasons,
    statutoryHolidays: d.statutoryHolidays,
    observedHolidays: d.observedHolidays,
    vacation: d.vacation,
    duringVacation: d.duringVacation,
    vacationPolicy: cal.vacationPolicy,
  };
  if (enrollment.startDate !== null && date < enrollment.startDate) return out("before_start", { timeZone, enrollment, day });
  if (!d.eligible) return out("not_a_learning_day", { timeZone, enrollment, day });
  const assignments = await assignmentsOn(tx, target, date);
  return out(assignments.length > 0 ? "scheduled" : "no_assignment", { timeZone, enrollment, day, assignments });
}
