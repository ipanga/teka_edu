/**
 * Phase 3C.2: publication data contracts (global zone) and learning sessions (household
 * zone). Reviewed SQL invariants, row-level security and grants: migration 0012.
 *
 * Global zone (no tenant, no RLS; runtime role SELECT only, no runtime write path):
 * - monthly_package / package_revision / lesson_revision / lesson_activity /
 *   lesson_activity_competency: IMMUTABLE versioned content. A package revision carries a
 *   manifest whose SHA-256 the database checks; every lesson revision is bound to an
 *   eligible annual slot of the SAME curriculum revision (composite FK to lesson_slot), its
 *   content SHA-256 is database-checked, and every activity -> competency link must be a
 *   planned tag of that slot (composite FK to lesson_slot_tag): matrix fidelity, and the
 *   only definition of exposure for statistics.
 * - owner_decision: the decision bound to the exact manifest SHA-256 presented. Provenance
 *   is data, not an environment switch (R9): content_origin canonical | fictional_fixture
 *   is immutable and paired with decision_kind owner_acceptance | fixture_authorization by
 *   a CHECK, so a fixture can never pass as an owner acceptance. Fixture rows are refused
 *   by SQL outside a strictly disposable database (teka_test_* / teka_e2e_*).
 * - published_lesson: the CURRENT startable pointer per (academic year, level, date). An
 *   annual slot alone never makes a lesson available.
 *
 * Household zone (FORCE RLS, composite tenant keys, append-only events):
 * - learning_session pins its planned lesson revision forever (a newer revision never
 *   rewrites it); planned date, actual start date and ingestion time are distinct columns.
 * - session_day_binding: PRIMARY KEY (child_id, actual_local_date) = one session per child
 *   per actual day; siblings never share a binding (the key includes the child).
 * - activity_event: every dated event references the binding of ITS day and session
 *   (composite FK), so no event of any kind can exist for a day owned by another session;
 *   exactly one authoritative activity_done per (session, slot) (partial UNIQUE).
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { authUser } from "./auth";
import { academicYear, childEnrollment, childProfile } from "./children";
import { curriculumRevision, lessonSlot, lessonSlotTag } from "./curriculum";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });

export const CONTENT_ORIGINS = ["canonical", "fictional_fixture"] as const;
export type ContentOrigin = (typeof CONTENT_ORIGINS)[number];
/**
 * Phase 3E (migration 0022): 'rehearsal_authorization' is the SIMULATED decision on canonical-shaped
 * synthetic content of a database sealed canonical_rehearsal; never an owner acceptance.
 */
export const DECISION_KINDS = ["owner_acceptance", "fixture_authorization", "rehearsal_authorization"] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];
export const DECISIONS = ["accepted", "rejected", "accepted_subset"] as const;
export const VISIBILITY_SCOPES = ["family_app", "hidden"] as const;
/** Main activity kinds (DAILY_LESSON_SPECIFICATION §2): PS micro-blocks, play/creation, story; GS blocks. */
export const ACTIVITY_KINDS = ["micro_block", "play", "story", "block"] as const;
export const SESSION_STATUSES = ["in_progress", "paused", "completed", "ended_partial"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];
export const EVENT_KINDS = ["session_started", "activity_done", "activity_skipped", "session_paused", "session_resumed", "session_closed"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

const SHA = (col: string) => sql.raw(`"${col}" ~ '^[0-9a-f]{64}$'`);

/* ------------------------------------------------------------- global: content */
export const monthlyPackage = pgTable(
  "monthly_package",
  {
    /** TK-PKG-YYYY-MM[-SCOPE] (MONTHLY_APPROVAL_PROTOCOL §7). */
    id: text("id").primaryKey(),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYear.id, { onDelete: "restrict", onUpdate: "restrict" }),
    curriculumRevisionId: text("curriculum_revision_id")
      .notNull()
      .references(() => curriculumRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    month: text("month").notNull(),
    levels: text("levels").array().notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("monthly_package_ref_key").on(t.id, t.contentOrigin, t.curriculumRevisionId, t.academicYearId),
    check("monthly_package_month_format", sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("monthly_package_id_format", sql`${t.id} ~ '^TK-PKG-[0-9]{4}-(0[1-9]|1[0-2])(-[A-Z0-9]+)*$' and substr(${t.id}, 8, 7) = ${t.month}`),
    check("monthly_package_levels", sql`${t.levels} = array['PS']::text[] or ${t.levels} = array['GS']::text[] or ${t.levels} = array['PS','GS']::text[]`),
    check("monthly_package_origin_check", sql`${t.contentOrigin} in ('canonical', 'fictional_fixture')`),
  ],
);

export const packageRevision = pgTable(
  "package_revision",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    packageId: text("package_id").notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    revisionNo: integer("revision_no").notNull(),
    /** { packageId, revisionNo, contentOrigin, curriculumRevisionId, month, levels, lessons: [{ level, date, contentSha256 }] } */
    manifest: jsonb("manifest").notNull(),
    /** SHA-256 of the stored manifest's canonical jsonb text (database-checked, migration 0012). */
    manifestSha256: text("manifest_sha256").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "package_revision_package_fk",
      columns: [t.packageId, t.contentOrigin, t.curriculumRevisionId, t.academicYearId],
      foreignColumns: [monthlyPackage.id, monthlyPackage.contentOrigin, monthlyPackage.curriculumRevisionId, monthlyPackage.academicYearId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("package_revision_number_key").on(t.packageId, t.revisionNo),
    unique("package_revision_ref_key").on(t.id, t.packageId, t.contentOrigin, t.curriculumRevisionId, t.academicYearId),
    check("package_revision_number_positive", sql`${t.revisionNo} >= 1`),
    check("package_revision_manifest_sha", SHA("manifest_sha256")),
    check("package_revision_manifest_object", sql`jsonb_typeof(${t.manifest}) = 'object'`),
  ],
);

export const lessonRevision = pgTable(
  "lesson_revision",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    packageRevisionId: uuid("package_revision_id").notNull(),
    packageId: text("package_id").notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    lessonDate: day("lesson_date").notNull(),
    /** The lesson contract document (src/shared/contracts/lesson.ts). */
    content: jsonb("content").notNull(),
    /** SHA-256 of the stored content's canonical jsonb text (database-checked). */
    contentSha256: text("content_sha256").notNull(),
    activityCount: smallint("activity_count").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "lesson_revision_package_revision_fk",
      columns: [t.packageRevisionId, t.packageId, t.contentOrigin, t.curriculumRevisionId, t.academicYearId],
      foreignColumns: [packageRevision.id, packageRevision.packageId, packageRevision.contentOrigin, packageRevision.curriculumRevisionId, packageRevision.academicYearId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // The date is an eligible slot of the SAME curriculum revision (planning, never content).
    foreignKey({ name: "lesson_revision_slot_fk", columns: [t.curriculumRevisionId, t.level, t.lessonDate], foreignColumns: [lessonSlot.curriculumRevisionId, lessonSlot.level, lessonSlot.date] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("lesson_revision_one_per_slot_key").on(t.packageRevisionId, t.level, t.lessonDate),
    unique("lesson_revision_ref_key").on(t.id, t.level, t.lessonDate, t.academicYearId, t.contentOrigin),
    unique("lesson_revision_slot_key").on(t.id, t.curriculumRevisionId, t.level, t.lessonDate),
    unique("lesson_revision_package_key").on(t.id, t.packageRevisionId),
    check("lesson_revision_level_check", sql`${t.level} in ('PS', 'GS')`),
    check("lesson_revision_activity_count", sql`${t.activityCount} between 3 and 4`),
    check("lesson_revision_content_sha", SHA("content_sha256")),
    check("lesson_revision_content_object", sql`jsonb_typeof(${t.content}) = 'object'`),
  ],
);

/** The recordable activity slots of a lesson revision (one per main activity). */
export const lessonActivity = pgTable(
  "lesson_activity",
  {
    lessonRevisionId: uuid("lesson_revision_id")
      .notNull()
      .references(() => lessonRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    activityIndex: smallint("activity_index").notNull(),
    kind: text("kind", { enum: ACTIVITY_KINDS }).notNull(),
    optional: boolean("optional").notNull(),
    minutes: smallint("minutes").notNull(),
  },
  (t) => [
    primaryKey({ name: "lesson_activity_pkey", columns: [t.lessonRevisionId, t.activityIndex] }),
    check("lesson_activity_index", sql`${t.activityIndex} between 1 and 4`),
    check("lesson_activity_kind_check", sql`${t.kind} in ('micro_block', 'play', 'story', 'block')`),
    check("lesson_activity_minutes", sql`${t.minutes} between 1 and 45`),
  ],
);

/** Activity -> competency: MUST be a planned tag of the lesson's slot; defines exposure. */
export const lessonActivityCompetency = pgTable(
  "lesson_activity_competency",
  {
    lessonRevisionId: uuid("lesson_revision_id").notNull(),
    activityIndex: smallint("activity_index").notNull(),
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    lessonDate: day("lesson_date").notNull(),
    /** The matrix tag kind served (focus / review / observe). */
    tagKind: text("tag_kind", { enum: ["focus", "review", "observe"] }).notNull(),
    competencyId: text("competency_id").notNull(),
  },
  (t) => [
    primaryKey({ name: "lesson_activity_competency_pkey", columns: [t.lessonRevisionId, t.activityIndex, t.tagKind, t.competencyId] }),
    foreignKey({ name: "lesson_activity_competency_activity_fk", columns: [t.lessonRevisionId, t.activityIndex], foreignColumns: [lessonActivity.lessonRevisionId, lessonActivity.activityIndex] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({
      name: "lesson_activity_competency_lesson_fk",
      columns: [t.lessonRevisionId, t.curriculumRevisionId, t.level, t.lessonDate],
      foreignColumns: [lessonRevision.id, lessonRevision.curriculumRevisionId, lessonRevision.level, lessonRevision.lessonDate],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // Matrix fidelity (DAILY §1 rule 2): only a planned tag of THIS slot.
    foreignKey({
      name: "lesson_activity_competency_tag_fk",
      columns: [t.curriculumRevisionId, t.level, t.lessonDate, t.tagKind, t.competencyId],
      foreignColumns: [lessonSlotTag.curriculumRevisionId, lessonSlotTag.level, lessonSlotTag.date, lessonSlotTag.kind, lessonSlotTag.competencyId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    index("lesson_activity_competency_competency_idx").on(t.competencyId),
  ],
);

export const ownerDecision = pgTable(
  "owner_decision",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    packageRevisionId: uuid("package_revision_id").notNull(),
    packageId: text("package_id").notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    decisionKind: text("decision_kind", { enum: DECISION_KINDS }).notNull(),
    decision: text("decision", { enum: DECISIONS }).notNull(),
    /** accepted_subset only: [{ level, date }] (each one a lesson of the manifest). */
    acceptedScope: jsonb("accepted_scope"),
    /** Verbatim words (owner acceptance) or the labelled fixture authorisation text. */
    ownerWords: text("owner_words").notNull(),
    boundManifestSha256: text("bound_manifest_sha256").notNull(),
    visibilityScope: text("visibility_scope", { enum: VISIBILITY_SCOPES }).notNull(),
    recordedByLabel: text("recorded_by_label").notNull(),
    decidedOn: day("decided_on").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "owner_decision_package_revision_fk",
      columns: [t.packageRevisionId, t.packageId, t.contentOrigin, t.curriculumRevisionId, t.academicYearId],
      foreignColumns: [packageRevision.id, packageRevision.packageId, packageRevision.contentOrigin, packageRevision.curriculumRevisionId, packageRevision.academicYearId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("owner_decision_one_per_revision_key").on(t.packageRevisionId),
    unique("owner_decision_ref_key").on(t.id, t.packageRevisionId),
    // R9: a fixture can never imitate an owner acceptance, and an owner acceptance only binds canonical content.
    // Phase 3E (0022): the fixture kind <=> fictional origin; canonical content is decided by an owner
    // acceptance or (canonical_rehearsal only) a rehearsal authorisation; the 0022 guard binds the kind
    // to the manifest's execution scope and the database purpose.
    check("owner_decision_origin_pairing", sql`(${t.decisionKind} = 'fixture_authorization') = (${t.contentOrigin} = 'fictional_fixture')`),
    check("owner_decision_kind_check", sql`${t.decisionKind} in ('owner_acceptance', 'fixture_authorization', 'rehearsal_authorization')`),
    check("owner_decision_decision_check", sql`${t.decision} in ('accepted', 'rejected', 'accepted_subset')`),
    check("owner_decision_scope", sql`(${t.decision} = 'accepted_subset') = (${t.acceptedScope} is not null) and (${t.acceptedScope} is null or (jsonb_typeof(${t.acceptedScope}) = 'array' and jsonb_array_length(${t.acceptedScope}) > 0))`),
    check("owner_decision_visibility_check", sql`${t.visibilityScope} in ('family_app', 'hidden')`),
    check("owner_decision_words", sql`char_length(btrim(${t.ownerWords})) between 1 and 2000`),
    check("owner_decision_label", sql`char_length(btrim(${t.recordedByLabel})) between 1 and 120`),
    check("owner_decision_bound_sha", SHA("bound_manifest_sha256")),
  ],
);

/** The current startable lesson per (year, level, date): one at most (no duplicate publication). */
export const publishedLesson = pgTable(
  "published_lesson",
  {
    academicYearId: text("academic_year_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    lessonDate: day("lesson_date").notNull(),
    lessonRevisionId: uuid("lesson_revision_id").notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    packageRevisionId: uuid("package_revision_id").notNull(),
    ownerDecisionId: uuid("owner_decision_id").notNull(),
    publishedAt: ts("published_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "published_lesson_pkey", columns: [t.academicYearId, t.level, t.lessonDate] }),
    foreignKey({
      name: "published_lesson_lesson_fk",
      columns: [t.lessonRevisionId, t.level, t.lessonDate, t.academicYearId, t.contentOrigin],
      foreignColumns: [lessonRevision.id, lessonRevision.level, lessonRevision.lessonDate, lessonRevision.academicYearId, lessonRevision.contentOrigin],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "published_lesson_package_fk", columns: [t.lessonRevisionId, t.packageRevisionId], foreignColumns: [lessonRevision.id, lessonRevision.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "published_lesson_decision_fk", columns: [t.ownerDecisionId, t.packageRevisionId], foreignColumns: [ownerDecision.id, ownerDecision.packageRevisionId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
  ],
);

/* ------------------------------------------------------- household: sessions */
export const learningSession = pgTable(
  "learning_session",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    enrollmentId: uuid("enrollment_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    academicYearId: text("academic_year_id").notNull(),
    /** Pinned forever: a newer lesson revision never rewrites a started session. */
    plannedLessonRevisionId: uuid("planned_lesson_revision_id").notNull(),
    /** The lesson's scheduled date (its identity), never merged with the actual dates. */
    plannedDate: day("planned_date").notNull(),
    contentOrigin: text("content_origin", { enum: CONTENT_ORIGINS }).notNull(),
    /** The actual local date of the start (Africa/Kinshasa), >= planned_date. */
    startedOn: day("started_on").notNull(),
    /** Database-derived: started_on when it is an eligible slot date later than planned_date (an earlier lesson instead of that day's). */
    usedInsteadOfDate: day("used_instead_of_date"),
    status: text("status", { enum: SESSION_STATUSES }).notNull().default("in_progress"),
    version: integer("version").notNull().default(1),
    activityCount: smallint("activity_count").notNull(),
    closedLocalDate: day("closed_local_date"),
    selfReportedMinutes: smallint("self_reported_minutes"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "learning_session_child_household_fk", columns: [t.childId, t.householdId], foreignColumns: [childProfile.id, childProfile.householdId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // Same child, household, LEVEL and year as the enrollment it belongs to.
    foreignKey({
      name: "learning_session_enrollment_fk",
      columns: [t.enrollmentId, t.childId, t.householdId, t.level, t.academicYearId],
      foreignColumns: [childEnrollment.id, childEnrollment.childId, childEnrollment.householdId, childEnrollment.level, childEnrollment.academicYearId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // The pinned revision has the session's level, date, year and provenance.
    foreignKey({
      name: "learning_session_lesson_fk",
      columns: [t.plannedLessonRevisionId, t.level, t.plannedDate, t.academicYearId, t.contentOrigin],
      foreignColumns: [lessonRevision.id, lessonRevision.level, lessonRevision.lessonDate, lessonRevision.academicYearId, lessonRevision.contentOrigin],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("learning_session_id_child_household_key").on(t.id, t.childId, t.householdId),
    unique("learning_session_event_key").on(t.id, t.childId, t.householdId, t.plannedLessonRevisionId),
    // Phase 3C.3: target of the observation session FK (same child, household and level).
    unique("learning_session_level_key").on(t.id, t.childId, t.householdId, t.level),
    check("learning_session_status_check", sql`${t.status} in ('in_progress', 'paused', 'completed', 'ended_partial')`),
    check("learning_session_version_positive", sql`${t.version} >= 1`),
    check("learning_session_activity_count", sql`${t.activityCount} between 3 and 4`),
    check("learning_session_planned_not_after_start", sql`${t.plannedDate} <= ${t.startedOn}`),
    check("learning_session_used_instead_of", sql`${t.usedInsteadOfDate} is null or (${t.usedInsteadOfDate} = ${t.startedOn} and ${t.usedInsteadOfDate} > ${t.plannedDate})`),
    check("learning_session_closed_consistency", sql`(${t.closedLocalDate} is not null) = (${t.status} in ('completed', 'ended_partial')) and (${t.closedLocalDate} is null or ${t.closedLocalDate} >= ${t.startedOn})`),
    check("learning_session_minutes", sql`${t.selfReportedMinutes} is null or (${t.selfReportedMinutes} between 1 and 180 and ${t.closedLocalDate} is not null)`),
    index("learning_session_household_child_idx").on(t.householdId, t.childId, t.closedLocalDate),
    index("learning_session_open_idx")
      .on(t.childId)
      .where(sql`${t.status} in ('in_progress', 'paused')`),
  ],
);

/** One session per child per actual day (PRIMARY KEY), the database guard of every dated write. */
export const sessionDayBinding = pgTable(
  "session_day_binding",
  {
    childId: uuid("child_id").notNull(),
    actualLocalDate: day("actual_local_date").notNull(),
    sessionId: uuid("session_id").notNull(),
    householdId: uuid("household_id").notNull(),
    boundAt: ts("bound_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "session_day_binding_pkey", columns: [t.childId, t.actualLocalDate] }),
    unique("session_day_binding_session_key").on(t.childId, t.actualLocalDate, t.sessionId),
    foreignKey({ name: "session_day_binding_session_fk", columns: [t.sessionId, t.childId, t.householdId], foreignColumns: [learningSession.id, learningSession.childId, learningSession.householdId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    index("session_day_binding_session_idx").on(t.sessionId),
  ],
);

/** Append-only learning events (no runtime UPDATE or DELETE). */
export const activityEvent = pgTable(
  "activity_event",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    sessionId: uuid("session_id").notNull(),
    plannedLessonRevisionId: uuid("planned_lesson_revision_id").notNull(),
    kind: text("kind", { enum: EVENT_KINDS }).notNull(),
    /** The slot of the session's pinned revision (activity_done / activity_skipped only). */
    activityIndex: smallint("activity_index"),
    /** Catch-up replacement block (activity_done only): the earlier lesson's activity actually done. */
    sourceLessonRevisionId: uuid("source_lesson_revision_id"),
    sourceActivityIndex: smallint("source_activity_index"),
    /** The real local day the event happened (Africa/Kinshasa). */
    actualLocalDate: day("actual_local_date").notNull(),
    /** Database clock (UTC), forced by the insert trigger. */
    ingestedAt: ts("ingested_at").notNull().defaultNow(),
    recordedByUserId: uuid("recorded_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    idempotencyKey: uuid("idempotency_key"),
  },
  (t) => [
    foreignKey({
      name: "activity_event_session_fk",
      columns: [t.sessionId, t.childId, t.householdId, t.plannedLessonRevisionId],
      foreignColumns: [learningSession.id, learningSession.childId, learningSession.householdId, learningSession.plannedLessonRevisionId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // Every dated event belongs to the binding of ITS day and session (all kinds).
    foreignKey({
      name: "activity_event_binding_fk",
      columns: [t.childId, t.actualLocalDate, t.sessionId],
      foreignColumns: [sessionDayBinding.childId, sessionDayBinding.actualLocalDate, sessionDayBinding.sessionId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "activity_event_slot_fk", columns: [t.plannedLessonRevisionId, t.activityIndex], foreignColumns: [lessonActivity.lessonRevisionId, lessonActivity.activityIndex] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "activity_event_source_fk", columns: [t.sourceLessonRevisionId, t.sourceActivityIndex], foreignColumns: [lessonActivity.lessonRevisionId, lessonActivity.activityIndex] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    check("activity_event_kind_check", sql`${t.kind} in ('session_started', 'activity_done', 'activity_skipped', 'session_paused', 'session_resumed', 'session_closed')`),
    check("activity_event_slot_presence", sql`(${t.activityIndex} is not null) = (${t.kind} in ('activity_done', 'activity_skipped'))`),
    check("activity_event_source_pair", sql`(${t.sourceLessonRevisionId} is null) = (${t.sourceActivityIndex} is null)`),
    check("activity_event_source_done_only", sql`${t.sourceLessonRevisionId} is null or ${t.kind} = 'activity_done'`),
    // Exactly one authoritative DONE per (session, slot), whichever adult, device or key (R3).
    uniqueIndex("activity_event_one_done_uq")
      .on(t.sessionId, t.activityIndex)
      .where(sql`${t.kind} = 'activity_done'`),
    uniqueIndex("activity_event_one_start_uq")
      .on(t.sessionId)
      .where(sql`${t.kind} = 'session_started'`),
    uniqueIndex("activity_event_one_close_uq")
      .on(t.sessionId)
      .where(sql`${t.kind} = 'session_closed'`),
    // At most one catch-up replacement block per child and actual day (LATE_START §2/§5).
    uniqueIndex("activity_event_one_catch_up_per_day_uq")
      .on(t.childId, t.actualLocalDate)
      .where(sql`${t.sourceLessonRevisionId} is not null`),
    index("activity_event_household_child_date_idx").on(t.householdId, t.childId, t.actualLocalDate),
    index("activity_event_session_slot_idx").on(t.sessionId, t.activityIndex),
  ],
);
