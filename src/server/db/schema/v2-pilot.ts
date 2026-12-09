/**
 * TEKA V2 Phase 03 pilot storage (migration 0025): an ADDITIVE schema `teka_v2_pilot` that isolates the
 * pilot's editorial publication and family progress from the Phase 02 foundations (`teka_v2`, not
 * revised) and from V1 (`public`, untouched; readiness marker still '0023_production_purpose').
 * docs/v2-phase03/STORAGE.md is the interface reference.
 *
 * Database invariants claimed here (behaviour in the reviewed SQL 0025, tested in
 * tests/integration/v2-pilot-storage.test.ts):
 * - a lesson edition is an immutable, fixture-only (content_origin = 'fictional_fixture') version of a
 *   lesson_key routed to ONE (calendar profile version, grade, learning day of that version (0027 trigger), slot); it is based on a
 *   Phase 02 lesson version and/or objective version of the edition's grade, from PUBLISHED releases;
 * - publication / withdrawal / supersession are append-only edition events; visible_edition is the
 *   separate pointer (at most one live edition per route), moved by the event triggers only;
 * - an attempt is private household data (FORCE RLS) linked to the child's open V2 enrollment:
 *   idempotent start key UNIQUE(enrollment, start_key), at most one in-progress attempt per (enrollment,
 *   route), any number of finished attempts per edition (a replay is a new row), monotonic revision,
 *   forward cursor, bounded JSON state, immutable once finished; attempt_event holds one history row
 *   per revision.
 * Row-level security, grants, guards and the definer triggers are in the SQL only.
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, jsonb, pgSchema, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { v2CalendarProfileVersion, v2ChildGradeEnrollment, v2CurriculumRelease, v2Grade, v2LessonVersion, v2ObjectiveVersion } from "./v2";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });

export const tekaV2Pilot = pgSchema("teka_v2_pilot");

export const V2_PILOT_CONTENT_ORIGINS = ["fictional_fixture", "canonical"] as const;
export const V2_PILOT_EDITION_EVENT_KINDS = ["published", "withdrawn", "superseded"] as const;
export const V2_PILOT_RESUME_POLICIES = ["resume_allowed", "closed"] as const;
export const V2_PILOT_STAFF_ROLES = ["pedagogical_admin", "editorial_owner"] as const;
export const V2_PILOT_ATTEMPT_STATES = ["in_progress", "completed", "ended"] as const;
export const V2_PILOT_ATTEMPT_EVENT_KINDS = ["started", "progressed", "finished"] as const;
export const V2_PILOT_PROGRESS_SCHEMA = "teka-v2-pilot-progress/1" as const;
export const V2_PILOT_SUMMARY_SCHEMA = "teka-v2-pilot-summary/1" as const;
/** Idempotency keys (start key, mutation keys): client-generated, 16-80 URL-safe characters. */
export const V2_PILOT_KEY_PATTERN = /^[A-Za-z0-9_-]{16,80}$/;

/** Pilot switches (one row, id 1): migrator-controlled, every switch defaults to false (deny). */
export const v2PilotRuntimeToggle = tekaV2Pilot.table(
  "runtime_toggle",
  {
    id: smallint("id").primaryKey().default(1),
    staffEditorial: boolean("staff_editorial").notNull().default(false),
    familyRead: boolean("family_read").notNull().default(false),
    familyProgress: boolean("family_progress").notNull().default(false),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [check("runtime_toggle_singleton", sql`${t.id} = 1`)],
);

/** An immutable lesson editorial version (insert-only; created_at and validation by the definer guard). */
export const v2PilotLessonEdition = tekaV2Pilot.table(
  "lesson_edition",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonKey: text("lesson_key").notNull(),
    versionNo: integer("version_no").notNull(),
    gradeCode: text("grade_code").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    calendarProfileVersionId: uuid("calendar_profile_version_id").notNull(),
    assignmentDate: day("assignment_date").notNull(),
    slot: smallint("slot").notNull(),
    sourceReleaseId: text("source_release_id").notNull(),
    baseLessonVersionId: uuid("base_lesson_version_id"),
    objectiveVersionId: uuid("objective_version_id"),
    contentOrigin: text("content_origin", { enum: V2_PILOT_CONTENT_ORIGINS }).notNull(),
    templateRef: text("template_ref").notNull(),
    schemaRef: text("schema_ref").notNull(),
    content: jsonb("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    activityCount: smallint("activity_count").notNull(),
    createdByUserId: uuid("created_by_user_id").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "lesson_edition_grade_fk", columns: [t.gradeCode], foreignColumns: [v2Grade.code] }).onDelete("restrict"),
    foreignKey({
      name: "lesson_edition_calendar_fk",
      columns: [t.calendarProfileVersionId, t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [v2CalendarProfileVersion.id, v2CalendarProfileVersion.academicYearId, v2CalendarProfileVersion.yearStart, v2CalendarProfileVersion.yearEnd],
    }).onDelete("restrict"),
    foreignKey({
      name: "lesson_edition_source_release_fk",
      columns: [t.sourceReleaseId, t.academicYearId],
      foreignColumns: [v2CurriculumRelease.id, v2CurriculumRelease.academicYearId],
    }).onDelete("restrict"),
    foreignKey({
      name: "lesson_edition_base_lesson_fk",
      columns: [t.baseLessonVersionId, t.gradeCode],
      foreignColumns: [v2LessonVersion.id, v2LessonVersion.gradeCode],
    }).onDelete("restrict"),
    foreignKey({
      name: "lesson_edition_objective_fk",
      columns: [t.objectiveVersionId, t.gradeCode],
      foreignColumns: [v2ObjectiveVersion.id, v2ObjectiveVersion.gradeCode],
    }).onDelete("restrict"),
    unique("lesson_edition_version_key").on(t.lessonKey, t.versionNo),
    unique("lesson_edition_route_key").on(t.id, t.gradeCode, t.calendarProfileVersionId, t.assignmentDate, t.slot),
    check("lesson_edition_lesson_key_format", sql`${t.lessonKey} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`),
    check("lesson_edition_version_no_check", sql`${t.versionNo} between 1 and 1000`),
    check("lesson_edition_date_in_year", sql`${t.assignmentDate} between ${t.yearStart} and ${t.yearEnd}`),
    check("lesson_edition_slot_check", sql`${t.slot} between 1 and 4`),
    check("lesson_edition_basis_check", sql`${t.baseLessonVersionId} is not null or ${t.objectiveVersionId} is not null`),
    check("lesson_edition_origin_check", sql`${t.contentOrigin} in ('fictional_fixture', 'canonical')`),
    check("lesson_edition_template_ref_check", sql`${t.templateRef} ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'`),
    check("lesson_edition_schema_ref_check", sql`${t.schemaRef} ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'`),
    check("lesson_edition_content_check", sql`jsonb_typeof(${t.content}) = 'object' and octet_length(${t.content}::text) <= 65536`),
    check("lesson_edition_sha256_check", sql`${t.contentSha256} ~ '^[0-9a-f]{64}$'`),
    check("lesson_edition_activity_count_check", sql`${t.activityCount} between 1 and 32`),
    index("lesson_edition_route_idx").on(t.calendarProfileVersionId, t.gradeCode, t.assignmentDate, t.slot),
  ],
);

/** Append-only publication audit (seq and recorded_at stamped by the guard; `superseded` written by the publication trigger). */
export const v2PilotEditionEvent = tekaV2Pilot.table(
  "edition_event",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    editionId: uuid("edition_id").notNull(),
    seq: integer("seq").notNull().default(0),
    kind: text("kind", { enum: V2_PILOT_EDITION_EVENT_KINDS }).notNull(),
    contentSha256: text("content_sha256").notNull(),
    supersedesEditionId: uuid("supersedes_edition_id"),
    resumePolicy: text("resume_policy", { enum: V2_PILOT_RESUME_POLICIES }),
    reason: text("reason"),
    actorUserId: uuid("actor_user_id").notNull(),
    actorRole: text("actor_role", { enum: V2_PILOT_STAFF_ROLES }).notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "edition_event_edition_fk", columns: [t.editionId], foreignColumns: [v2PilotLessonEdition.id] }).onDelete("restrict"),
    foreignKey({ name: "edition_event_supersedes_fk", columns: [t.supersedesEditionId], foreignColumns: [v2PilotLessonEdition.id] }).onDelete("restrict"),
    unique("edition_event_seq_key").on(t.editionId, t.seq),
    unique("edition_event_once_key").on(t.editionId, t.kind),
    check("edition_event_seq_check", sql`${t.seq} >= 1`),
    check("edition_event_kind_check", sql`${t.kind} in ('published', 'withdrawn', 'superseded')`),
    check("edition_event_sha256_check", sql`${t.contentSha256} ~ '^[0-9a-f]{64}$'`),
    check("edition_event_resume_policy_check", sql`${t.resumePolicy} is null or ${t.resumePolicy} in ('resume_allowed', 'closed')`),
    check("edition_event_reason_check", sql`${t.reason} is null or (char_length(${t.reason}) between 1 and 500 and ${t.reason} = btrim(${t.reason}))`),
    check("edition_event_actor_role_check", sql`${t.actorRole} in ('pedagogical_admin', 'editorial_owner')`),
    check(
      "edition_event_shape",
      sql`case ${t.kind} when 'published' then (${t.supersedesEditionId} is null) = (${t.resumePolicy} is null) and ${t.supersedesEditionId} is distinct from ${t.editionId} when 'withdrawn' then ${t.supersedesEditionId} is null and ${t.resumePolicy} is not null and ${t.reason} is not null when 'superseded' then ${t.supersedesEditionId} is null and ${t.resumePolicy} is not null else false end`,
    ),
  ],
);

/** The visible pointer: the one live edition of each route (written by teka_v2_pilot.edition_event_after() only). */
export const v2PilotVisibleEdition = tekaV2Pilot.table(
  "visible_edition",
  {
    calendarProfileVersionId: uuid("calendar_profile_version_id").notNull(),
    gradeCode: text("grade_code").notNull(),
    assignmentDate: day("assignment_date").notNull(),
    slot: smallint("slot").notNull(),
    editionId: uuid("edition_id").notNull(),
    publishedEventId: uuid("published_event_id").notNull(),
    publishedAt: ts("published_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "visible_edition_pkey", columns: [t.calendarProfileVersionId, t.gradeCode, t.assignmentDate, t.slot] }),
    foreignKey({
      name: "visible_edition_route_fk",
      columns: [t.editionId, t.gradeCode, t.calendarProfileVersionId, t.assignmentDate, t.slot],
      foreignColumns: [v2PilotLessonEdition.id, v2PilotLessonEdition.gradeCode, v2PilotLessonEdition.calendarProfileVersionId, v2PilotLessonEdition.assignmentDate, v2PilotLessonEdition.slot],
    }).onDelete("restrict"),
    foreignKey({ name: "visible_edition_event_fk", columns: [t.publishedEventId], foreignColumns: [v2PilotEditionEvent.id] }).onDelete("restrict"),
    unique("visible_edition_edition_key").on(t.editionId),
  ],
);

/**
 * A child's attempt at one edition (household zone, FORCE RLS). revision / state / cursor take their
 * defaults at the start (the runtime cannot insert them); started_at / updated_at / finished_at are
 * stamped by the guard. Writes are compare-and-set on revision (docs/v2-phase03/STORAGE.md).
 */
export const v2PilotLessonAttempt = tekaV2Pilot.table(
  "lesson_attempt",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    enrollmentId: uuid("enrollment_id").notNull(),
    editionId: uuid("edition_id").notNull(),
    gradeCode: text("grade_code").notNull(),
    calendarProfileVersionId: uuid("calendar_profile_version_id").notNull(),
    assignmentDate: day("assignment_date").notNull(),
    slot: smallint("slot").notNull(),
    startKey: text("start_key").notNull(),
    revision: integer("revision").notNull().default(1),
    state: text("state", { enum: V2_PILOT_ATTEMPT_STATES }).notNull().default("in_progress"),
    cursor: smallint("cursor").notNull().default(0),
    progress: jsonb("progress").notNull(),
    summary: jsonb("summary"),
    lastMutationKey: text("last_mutation_key").notNull(),
    lastMutationSha256: text("last_mutation_sha256").notNull(),
    createdByUserId: uuid("created_by_user_id").notNull(),
    lastUpdatedByUserId: uuid("last_updated_by_user_id").notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    foreignKey({ name: "lesson_attempt_enrollment_fk", columns: [t.enrollmentId], foreignColumns: [v2ChildGradeEnrollment.id] }).onDelete("cascade"),
    foreignKey({
      name: "lesson_attempt_edition_fk",
      columns: [t.editionId, t.gradeCode, t.calendarProfileVersionId, t.assignmentDate, t.slot],
      foreignColumns: [v2PilotLessonEdition.id, v2PilotLessonEdition.gradeCode, v2PilotLessonEdition.calendarProfileVersionId, v2PilotLessonEdition.assignmentDate, v2PilotLessonEdition.slot],
    }).onDelete("restrict"),
    // No (enrollment, edition) uniqueness: a replay is a new row next to the immutable completed one.
    unique("lesson_attempt_idempotency_key").on(t.enrollmentId, t.startKey),
    unique("lesson_attempt_scope_key").on(t.id, t.householdId, t.childId),
    check("lesson_attempt_start_key_format", sql`${t.startKey} ~ '^[A-Za-z0-9_-]{16,80}$'`),
    check("lesson_attempt_mutation_key_format", sql`${t.lastMutationKey} ~ '^[A-Za-z0-9_-]{16,80}$'`),
    check("lesson_attempt_mutation_sha256_check", sql`${t.lastMutationSha256} ~ '^[0-9a-f]{64}$'`),
    check("lesson_attempt_revision_check", sql`${t.revision} between 1 and 100000`),
    check("lesson_attempt_state_check", sql`${t.state} in ('in_progress', 'completed', 'ended')`),
    check("lesson_attempt_cursor_check", sql`${t.cursor} between 0 and 32`),
    check("lesson_attempt_slot_check", sql`${t.slot} between 1 and 4`),
    check(
      "lesson_attempt_progress_check",
      sql`jsonb_typeof(${t.progress}) = 'object' and octet_length(${t.progress}::text) <= 16384 and (${t.progress}->>'schema') IS NOT DISTINCT FROM 'teka-v2-pilot-progress/1'`,
    ),
    check(
      "lesson_attempt_summary_check",
      sql`(${t.state} = 'in_progress') = (${t.summary} is null) and (${t.summary} is null or (jsonb_typeof(${t.summary}) = 'object' and octet_length(${t.summary}::text) <= 4096 and (${t.summary}->>'schema') IS NOT DISTINCT FROM 'teka-v2-pilot-summary/1'))`,
    ),
    check("lesson_attempt_finish_consistency", sql`(${t.state} = 'in_progress') = (${t.finishedAt} is null)`),
    uniqueIndex("lesson_attempt_one_open_uq")
      .on(t.enrollmentId, t.calendarProfileVersionId, t.gradeCode, t.assignmentDate, t.slot)
      .where(sql`${t.state} = 'in_progress'`),
    index("lesson_attempt_household_child_idx").on(t.householdId, t.childId),
    index("lesson_attempt_edition_idx").on(t.editionId),
  ],
);

/** Append-only attempt history: exactly one row per attempt revision (written by the attempt's AFTER trigger). */
export const v2PilotAttemptEvent = tekaV2Pilot.table(
  "attempt_event",
  {
    attemptId: uuid("attempt_id").notNull(),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    revision: integer("revision").notNull(),
    kind: text("kind", { enum: V2_PILOT_ATTEMPT_EVENT_KINDS }).notNull(),
    state: text("state", { enum: V2_PILOT_ATTEMPT_STATES }).notNull(),
    cursor: smallint("cursor").notNull(),
    mutationKey: text("mutation_key").notNull(),
    payloadSha256: text("payload_sha256").notNull(),
    recordedByUserId: uuid("recorded_by_user_id").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "attempt_event_pkey", columns: [t.attemptId, t.revision] }),
    foreignKey({
      name: "attempt_event_attempt_fk",
      columns: [t.attemptId, t.householdId, t.childId],
      foreignColumns: [v2PilotLessonAttempt.id, v2PilotLessonAttempt.householdId, v2PilotLessonAttempt.childId],
    }).onDelete("cascade"),
    unique("attempt_event_mutation_key").on(t.attemptId, t.mutationKey),
    check("attempt_event_kind_check", sql`${t.kind} in ('started', 'progressed', 'finished')`),
    check("attempt_event_state_check", sql`${t.state} in ('in_progress', 'completed', 'ended')`),
    check("attempt_event_shape", sql`(${t.kind} = 'started') = (${t.revision} = 1) and (${t.kind} = 'finished') = (${t.state} <> 'in_progress')`),
    check("attempt_event_revision_check", sql`${t.revision} between 1 and 100000`),
    check("attempt_event_cursor_check", sql`${t.cursor} between 0 and 32`),
    check("attempt_event_mutation_key_format", sql`${t.mutationKey} ~ '^[A-Za-z0-9_-]{16,80}$'`),
    check("attempt_event_payload_sha256_check", sql`${t.payloadSha256} ~ '^[0-9a-f]{64}$'`),
    index("attempt_event_household_child_idx").on(t.householdId, t.childId),
  ],
);

/** TEKA-V2-P07D.1 (migration 0031): the only reason an activity is passed without a result. */
export const V2_PILOT_NOT_ASSESSED_REASONS = ["audio_unavailable"] as const;

/**
 * TEKA-V2-P07D.1 (migration 0031, TD-32): an activity of a run passed WITHOUT a result (« Passer sans évaluer »), one row
 * per skipped activity, written in the same transaction as the attempt update it belongs to (revision, sequence). A side
 * record so that lesson_attempt.progress keeps the exact 07-C shape (the 07-C reader parses it strictly). Insert-only,
 * household zone (FORCE RLS), deleted only with its attempt (child deletion cascade).
 */
export const v2PilotAttemptNotAssessed = tekaV2Pilot.table(
  "attempt_not_assessed",
  {
    attemptId: uuid("attempt_id").notNull(),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    activityIndex: smallint("activity_index").notNull(),
    activityKey: text("activity_key").notNull(),
    sequence: integer("sequence").notNull(),
    revision: integer("revision").notNull(),
    reason: text("reason", { enum: V2_PILOT_NOT_ASSESSED_REASONS }).notNull(),
    recordedByUserId: uuid("recorded_by_user_id").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "attempt_not_assessed_pkey", columns: [t.attemptId, t.activityIndex] }),
    foreignKey({
      name: "attempt_not_assessed_attempt_fk",
      columns: [t.attemptId, t.householdId, t.childId],
      foreignColumns: [v2PilotLessonAttempt.id, v2PilotLessonAttempt.householdId, v2PilotLessonAttempt.childId],
    }).onDelete("cascade"),
    unique("attempt_not_assessed_revision_key").on(t.attemptId, t.revision),
    check("attempt_not_assessed_index_check", sql`${t.activityIndex} between 0 and 31`),
    check("attempt_not_assessed_key_format", sql`${t.activityKey} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.activityKey}) <= 32`),
    check("attempt_not_assessed_sequence_check", sql`${t.sequence} between 1 and 100000`),
    check("attempt_not_assessed_revision_check", sql`${t.revision} between 2 and 100000`),
    check("attempt_not_assessed_reason_check", sql`${t.reason} in ('audio_unavailable')`),
    index("attempt_not_assessed_household_child_idx").on(t.householdId, t.childId),
  ],
);

/** Every teka_v2_pilot table, in creation order (the SQL / Drizzle parity test walks this list). */
export const V2_PILOT_TABLES = [
  v2PilotRuntimeToggle,
  v2PilotLessonEdition,
  v2PilotEditionEvent,
  v2PilotVisibleEdition,
  v2PilotLessonAttempt,
  v2PilotAttemptEvent,
  v2PilotAttemptNotAssessed,
] as const;
