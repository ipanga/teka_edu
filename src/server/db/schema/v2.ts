/**
 * TEKA V2 Phase 02 foundations (migration 0024): an ADDITIVE, normalized layer in the dedicated
 * PostgreSQL schema `teka_v2`. Nothing in `public` is altered; the V1 tables, guards, policies,
 * grants and the readiness marker public.teka_schema_release() ('0023_production_purpose') stay
 * exactly as they are. docs/v2-phase02/STORAGE.md is the interface reference.
 *
 * Database invariants claimed here (behaviour in the reviewed SQL 0024, tested in
 * tests/integration/v2-foundation-sql.test.ts):
 * - grades are DATA (stable text code, display name, sort, active): PS / MS / GS are seeded rows,
 *   a new grade is one INSERT, never a schema change; codes are immutable and never deleted;
 * - every versioned row (objective, calendar profile, media asset, lesson) has a STABLE id row and
 *   immutable version rows (UPDATE refused for every role) introduced by ONE curriculum release;
 * - a release is a draft (writable by the migrator only) until teka_v2.publish_release() flips it,
 *   once, to published: from then on its rows can be neither inserted, updated nor deleted;
 * - cross-row integrity by composite foreign keys: a lesson version has its lesson's grade, a daily
 *   assignment has its lesson version's grade and lies inside the academic year of its calendar
 *   profile version, a progression step lies inside its release's academic year and has its
 *   objective's grade, a V2 child enrollment names a V1 child of the SAME household;
 * - JSON is bounded (object, byte size) and the lesson / calendar digests are bound to their JSON.
 * Row-level security, grants, guards and the publication function are in the SQL only.
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, jsonb, pgSchema, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { childProfile } from "./children";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });

export const tekaV2 = pgSchema("teka_v2");

export const V2_SEEDED_GRADES = [
  { code: "PS", displayName: "Petite section", sortOrder: 10 },
  { code: "MS", displayName: "Moyenne section", sortOrder: 20 },
  { code: "GS", displayName: "Grande section", sortOrder: 30 },
] as const;
export const V2_RELEASE_STATUSES = ["draft", "published"] as const;
export const V2_PROGRESSION_ROLES = ["introduce", "practice", "consolidate", "revise"] as const;
export const V2_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "audio/mpeg", "audio/ogg", "audio/wav"] as const;
export const V2_MEDIA_REVIEW_STATUSES = ["approved", "rejected"] as const;
export const V2_RELEASE_EVENT_KINDS = ["created", "published"] as const;

/* ------------------------------------------------------------------ reference data */

export const v2Grade = tekaV2.table(
  "grade",
  {
    code: text("code").primaryKey(),
    displayName: text("display_name").notNull(),
    sortOrder: integer("sort_order").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("grade_code_format", sql`${t.code} ~ '^[A-Z][A-Z0-9]{1,7}$'`),
    check("grade_display_name_check", sql`char_length(${t.displayName}) between 1 and 60 and ${t.displayName} = btrim(${t.displayName})`),
    check("grade_sort_order_check", sql`${t.sortOrder} between 0 and 10000`),
  ],
);

export const v2AcademicYear = tekaV2.table(
  "academic_year",
  {
    id: text("id").primaryKey(),
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("academic_year_bounds_key").on(t.id, t.startDate, t.endDate),
    check("academic_year_id_format", sql`${t.id} ~ '^[0-9]{4}-[0-9]{4}$'`),
    check("academic_year_bounds_check", sql`${t.startDate} < ${t.endDate} and ${t.endDate} - ${t.startDate} <= 400`),
  ],
);

/** Server operation toggles (one row, id 1): migrator-controlled, every toggle defaults to false (deny). */
export const v2RuntimeToggle = tekaV2.table(
  "runtime_toggle",
  {
    id: smallint("id").primaryKey().default(1),
    publishedRead: boolean("published_read").notNull().default(false),
    staffDraftRead: boolean("staff_draft_read").notNull().default(false),
    familyEnrollmentWrite: boolean("family_enrollment_write").notNull().default(false),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [check("runtime_toggle_singleton", sql`${t.id} = 1`)],
);

/* ------------------------------------------------------------- release / publication */

export const v2CurriculumRelease = tekaV2.table(
  "curriculum_release",
  {
    id: text("id").primaryKey(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    label: text("label").notNull(),
    status: text("status", { enum: V2_RELEASE_STATUSES }).notNull().default("draft"),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
  },
  (t) => [
    foreignKey({
      name: "curriculum_release_academic_year_fk",
      columns: [t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [v2AcademicYear.id, v2AcademicYear.startDate, v2AcademicYear.endDate],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("curriculum_release_year_key").on(t.id, t.academicYearId),
    unique("curriculum_release_bounds_key").on(t.id, t.academicYearId, t.yearStart, t.yearEnd),
    check("curriculum_release_id_format", sql`${t.id} ~ '^[a-z0-9][a-z0-9._-]{2,79}$'`),
    check("curriculum_release_label_check", sql`char_length(${t.label}) between 1 and 120 and ${t.label} = btrim(${t.label})`),
    check("curriculum_release_status_check", sql`${t.status} in ('draft', 'published')`),
    check("curriculum_release_publication_consistency", sql`(${t.status} = 'published') = (${t.publishedAt} is not null)`),
  ],
);

/** Append-only publication audit (one 'created' and at most one 'published' per release). */
export const v2ReleaseEvent = tekaV2.table(
  "release_event",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    releaseId: text("release_id").notNull(),
    kind: text("kind", { enum: V2_RELEASE_EVENT_KINDS }).notNull(),
    digest: text("digest"),
    actor: text("actor").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "release_event_release_fk", columns: [t.releaseId], foreignColumns: [v2CurriculumRelease.id] }).onDelete("restrict"),
    unique("release_event_once_key").on(t.releaseId, t.kind),
    check("release_event_kind_check", sql`${t.kind} in ('created', 'published')`),
    check("release_event_digest_check", sql`(${t.kind} = 'published') = (${t.digest} is not null) and (${t.digest} is null or ${t.digest} ~ '^[0-9a-f]{64}$')`),
    check("release_event_actor_check", sql`char_length(${t.actor}) between 1 and 63`),
  ],
);

/** The published pointer: the current published release of each academic year (written by publish_release only). */
export const v2PublishedRelease = tekaV2.table(
  "published_release",
  {
    academicYearId: text("academic_year_id").primaryKey(),
    releaseId: text("release_id").notNull(),
    publishedAt: ts("published_at").notNull(),
  },
  (t) => [
    foreignKey({ name: "published_release_year_fk", columns: [t.academicYearId], foreignColumns: [v2AcademicYear.id] }).onDelete("restrict"),
    foreignKey({ name: "published_release_release_fk", columns: [t.releaseId, t.academicYearId], foreignColumns: [v2CurriculumRelease.id, v2CurriculumRelease.academicYearId] }).onDelete(
      "restrict",
    ),
  ],
);

/* ------------------------------------------------------------------ sources */

export const v2SourceEdition = tekaV2.table(
  "source_edition",
  {
    id: text("id").primaryKey(),
    releaseId: text("release_id").notNull(),
    title: text("title").notNull(),
    publisher: text("publisher").notNull(),
    editionLabel: text("edition_label"),
    publishedOn: day("published_on"),
    uri: text("uri"),
    sha256: text("sha256"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "source_edition_release_fk", columns: [t.releaseId], foreignColumns: [v2CurriculumRelease.id] }).onDelete("restrict"),
    unique("source_edition_release_key").on(t.id, t.releaseId),
    check("source_edition_id_format", sql`${t.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`),
    check("source_edition_title_check", sql`char_length(${t.title}) between 1 and 300`),
    check("source_edition_publisher_check", sql`char_length(${t.publisher}) between 1 and 200`),
    check("source_edition_label_check", sql`${t.editionLabel} is null or char_length(${t.editionLabel}) between 1 and 120`),
    check("source_edition_uri_check", sql`${t.uri} is null or (${t.uri} ~ '^https://' and char_length(${t.uri}) <= 2000)`),
    check("source_edition_sha256_check", sql`${t.sha256} is null or ${t.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const v2SourceReference = tekaV2.table(
  "source_reference",
  {
    id: text("id").primaryKey(),
    releaseId: text("release_id").notNull(),
    sourceEditionId: text("source_edition_id").notNull(),
    locator: text("locator").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "source_reference_edition_fk", columns: [t.sourceEditionId, t.releaseId], foreignColumns: [v2SourceEdition.id, v2SourceEdition.releaseId] }).onDelete(
      "restrict",
    ),
    check("source_reference_id_format", sql`${t.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`),
    check("source_reference_locator_check", sql`char_length(${t.locator}) between 1 and 300`),
  ],
);

/* ------------------------------------------------------------- objectives / progression */

export const v2Objective = tekaV2.table(
  "objective",
  {
    id: text("id").primaryKey(),
    gradeCode: text("grade_code").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "objective_grade_fk", columns: [t.gradeCode], foreignColumns: [v2Grade.code] }).onDelete("restrict"),
    unique("objective_grade_key").on(t.id, t.gradeCode),
    check("objective_id_format", sql`${t.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`),
  ],
);

export const v2ObjectiveVersion = tekaV2.table(
  "objective_version",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    objectiveId: text("objective_id").notNull(),
    gradeCode: text("grade_code").notNull(),
    versionNo: integer("version_no").notNull(),
    releaseId: text("release_id").notNull(),
    sourceReferenceId: text("source_reference_id"),
    family: text("family").notNull(),
    statement: text("statement").notNull(),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "objective_version_objective_fk", columns: [t.objectiveId, t.gradeCode], foreignColumns: [v2Objective.id, v2Objective.gradeCode] }).onDelete("restrict"),
    foreignKey({ name: "objective_version_release_fk", columns: [t.releaseId], foreignColumns: [v2CurriculumRelease.id] }).onDelete("restrict"),
    foreignKey({ name: "objective_version_source_fk", columns: [t.sourceReferenceId], foreignColumns: [v2SourceReference.id] }).onDelete("restrict"),
    unique("objective_version_no_key").on(t.objectiveId, t.versionNo),
    unique("objective_version_release_key").on(t.objectiveId, t.releaseId),
    unique("objective_version_grade_key").on(t.id, t.gradeCode),
    check("objective_version_no_check", sql`${t.versionNo} >= 1`),
    check("objective_version_family_check", sql`char_length(${t.family}) between 1 and 64`),
    check("objective_version_statement_check", sql`char_length(${t.statement}) between 1 and 1000 and ${t.statement} = btrim(${t.statement})`),
    check("objective_version_metadata_check", sql`jsonb_typeof(${t.metadata}) = 'object' and octet_length(${t.metadata}::text) <= 16384`),
    index("objective_version_release_idx").on(t.releaseId),
  ],
);

export const v2ObjectivePrerequisite = tekaV2.table(
  "objective_prerequisite",
  {
    releaseId: text("release_id").notNull(),
    objectiveVersionId: uuid("objective_version_id").notNull(),
    prerequisiteVersionId: uuid("prerequisite_version_id").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "objective_prerequisite_pkey", columns: [t.releaseId, t.objectiveVersionId, t.prerequisiteVersionId] }),
    foreignKey({ name: "objective_prerequisite_release_fk", columns: [t.releaseId], foreignColumns: [v2CurriculumRelease.id] }).onDelete("restrict"),
    foreignKey({ name: "objective_prerequisite_objective_fk", columns: [t.objectiveVersionId], foreignColumns: [v2ObjectiveVersion.id] }).onDelete("restrict"),
    foreignKey({ name: "objective_prerequisite_prerequisite_fk", columns: [t.prerequisiteVersionId], foreignColumns: [v2ObjectiveVersion.id] }).onDelete("restrict"),
    check("objective_prerequisite_distinct", sql`${t.objectiveVersionId} <> ${t.prerequisiteVersionId}`),
  ],
);

export const v2ProgressionStep = tekaV2.table(
  "progression_step",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    releaseId: text("release_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    gradeCode: text("grade_code").notNull(),
    month: text("month").notNull(),
    role: text("role", { enum: V2_PROGRESSION_ROLES }).notNull(),
    objectiveVersionId: uuid("objective_version_id").notNull(),
    position: integer("position").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "progression_step_release_fk",
      columns: [t.releaseId, t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [v2CurriculumRelease.id, v2CurriculumRelease.academicYearId, v2CurriculumRelease.yearStart, v2CurriculumRelease.yearEnd],
    }).onDelete("restrict"),
    foreignKey({
      name: "progression_step_objective_fk",
      columns: [t.objectiveVersionId, t.gradeCode],
      foreignColumns: [v2ObjectiveVersion.id, v2ObjectiveVersion.gradeCode],
    }).onDelete("restrict"),
    unique("progression_step_position_key").on(t.releaseId, t.gradeCode, t.month, t.position),
    unique("progression_step_role_key").on(t.releaseId, t.objectiveVersionId, t.role),
    check("progression_step_role_check", sql`${t.role} in ('introduce', 'practice', 'consolidate', 'revise')`),
    check("progression_step_position_check", sql`${t.position} between 1 and 1000`),
    check(
      "progression_step_month_check",
      sql`case when ${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then make_date(substr(${t.month}, 1, 4)::integer, substr(${t.month}, 6, 2)::integer, 1) between ${t.yearStart} - (extract(day from ${t.yearStart})::integer - 1) and ${t.yearEnd} else false end`,
    ),
    index("progression_step_objective_idx").on(t.objectiveVersionId),
  ],
);

/* ------------------------------------------------------------------ calendar */

export const v2CalendarProfile = tekaV2.table(
  "calendar_profile",
  {
    id: text("id").primaryKey(),
    academicYearId: text("academic_year_id").notNull(),
    label: text("label").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "calendar_profile_year_fk", columns: [t.academicYearId], foreignColumns: [v2AcademicYear.id] }).onDelete("restrict"),
    unique("calendar_profile_year_key").on(t.id, t.academicYearId),
    check("calendar_profile_id_format", sql`${t.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`),
    check("calendar_profile_label_check", sql`char_length(${t.label}) between 1 and 120 and ${t.label} = btrim(${t.label})`),
  ],
);

/**
 * An immutable calendar profile version: its effective date and holiday / vacation / date settings
 * as BOUNDED JSON (object, <= 64 KiB, a string `schema` member); the content is validated by the
 * V2 contracts before import; settings_sha256 is bound to the JSON at insert.
 */
export const v2CalendarProfileVersion = tekaV2.table(
  "calendar_profile_version",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    profileId: text("profile_id").notNull(),
    versionNo: integer("version_no").notNull(),
    releaseId: text("release_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    effectiveFrom: day("effective_from").notNull(),
    settings: jsonb("settings").notNull(),
    settingsSha256: text("settings_sha256").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "calendar_profile_version_profile_fk",
      columns: [t.profileId, t.academicYearId],
      foreignColumns: [v2CalendarProfile.id, v2CalendarProfile.academicYearId],
    }).onDelete("restrict"),
    foreignKey({
      name: "calendar_profile_version_release_fk",
      columns: [t.releaseId, t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [v2CurriculumRelease.id, v2CurriculumRelease.academicYearId, v2CurriculumRelease.yearStart, v2CurriculumRelease.yearEnd],
    }).onDelete("restrict"),
    unique("calendar_profile_version_no_key").on(t.profileId, t.versionNo),
    unique("calendar_profile_version_release_key").on(t.profileId, t.releaseId),
    unique("calendar_profile_version_bounds_key").on(t.id, t.academicYearId, t.yearStart, t.yearEnd),
    check("calendar_profile_version_no_check", sql`${t.versionNo} >= 1`),
    check("calendar_profile_version_effective_check", sql`${t.effectiveFrom} between ${t.yearStart} and ${t.yearEnd}`),
    check(
      "calendar_profile_version_settings_check",
      sql`jsonb_typeof(${t.settings}) = 'object' and octet_length(${t.settings}::text) <= 65536 and jsonb_typeof(${t.settings}->'schema') IS NOT DISTINCT FROM 'string'`,
    ),
    check("calendar_profile_version_sha256_check", sql`${t.settingsSha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/* ------------------------------------------------------------------ media */

export const v2MediaAsset = tekaV2.table(
  "media_asset",
  {
    id: text("id").primaryKey(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [check("media_asset_id_format", sql`${t.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`)],
);

/** An immutable media manifest entry (digest + metadata); the bytes live in object storage. */
export const v2MediaAssetVersion = tekaV2.table(
  "media_asset_version",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assetId: text("asset_id").notNull(),
    versionNo: integer("version_no").notNull(),
    releaseId: text("release_id").notNull(),
    sha256: text("sha256").notNull(),
    mediaType: text("media_type", { enum: V2_MEDIA_TYPES }).notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width"),
    height: integer("height"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "media_asset_version_asset_fk", columns: [t.assetId], foreignColumns: [v2MediaAsset.id] }).onDelete("restrict"),
    foreignKey({ name: "media_asset_version_release_fk", columns: [t.releaseId], foreignColumns: [v2CurriculumRelease.id] }).onDelete("restrict"),
    unique("media_asset_version_no_key").on(t.assetId, t.versionNo),
    unique("media_asset_version_digest_key").on(t.assetId, t.sha256),
    check("media_asset_version_no_check", sql`${t.versionNo} >= 1`),
    check("media_asset_version_sha256_check", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("media_asset_version_type_check", sql`${t.mediaType} in ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'audio/mpeg', 'audio/ogg', 'audio/wav')`),
    check("media_asset_version_size_check", sql`${t.byteSize} between 1 and 52428800`),
    check(
      "media_asset_version_dimensions_check",
      sql`(${t.width} is null and ${t.height} is null) or (${t.width} between 1 and 20000 and ${t.height} between 1 and 20000)`,
    ),
    check("media_asset_version_metadata_check", sql`jsonb_typeof(${t.metadata}) = 'object' and octet_length(${t.metadata}::text) <= 16384`),
    index("media_asset_version_release_idx").on(t.releaseId),
  ],
);

/** The approval decision of one media version (append-only, at most one; no row = pending). */
export const v2MediaReview = tekaV2.table(
  "media_review",
  {
    mediaVersionId: uuid("media_version_id").primaryKey(),
    status: text("status", { enum: V2_MEDIA_REVIEW_STATUSES }).notNull(),
    decidedBy: text("decided_by").notNull(),
    note: text("note"),
    decidedAt: ts("decided_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "media_review_version_fk", columns: [t.mediaVersionId], foreignColumns: [v2MediaAssetVersion.id] }).onDelete("restrict"),
    check("media_review_status_check", sql`${t.status} in ('approved', 'rejected')`),
    check("media_review_decided_by_check", sql`char_length(${t.decidedBy}) between 1 and 120`),
    check("media_review_note_check", sql`${t.note} is null or char_length(${t.note}) <= 1000`),
  ],
);

/* ------------------------------------------------------------------ lessons */

export const v2Lesson = tekaV2.table(
  "lesson",
  {
    id: text("id").primaryKey(),
    gradeCode: text("grade_code").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "lesson_grade_fk", columns: [t.gradeCode], foreignColumns: [v2Grade.code] }).onDelete("restrict"),
    unique("lesson_grade_key").on(t.id, t.gradeCode),
    check("lesson_id_format", sql`${t.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'`),
  ],
);

export const v2LessonVersion = tekaV2.table(
  "lesson_version",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: text("lesson_id").notNull(),
    gradeCode: text("grade_code").notNull(),
    versionNo: integer("version_no").notNull(),
    releaseId: text("release_id").notNull(),
    templateRef: text("template_ref").notNull(),
    schemaRef: text("schema_ref").notNull(),
    content: jsonb("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "lesson_version_lesson_fk", columns: [t.lessonId, t.gradeCode], foreignColumns: [v2Lesson.id, v2Lesson.gradeCode] }).onDelete("restrict"),
    foreignKey({ name: "lesson_version_release_fk", columns: [t.releaseId], foreignColumns: [v2CurriculumRelease.id] }).onDelete("restrict"),
    unique("lesson_version_no_key").on(t.lessonId, t.versionNo),
    unique("lesson_version_release_key").on(t.lessonId, t.releaseId),
    unique("lesson_version_grade_key").on(t.id, t.gradeCode),
    unique("lesson_version_owner_key").on(t.id, t.releaseId),
    check("lesson_version_no_check", sql`${t.versionNo} >= 1`),
    check("lesson_version_template_ref_check", sql`${t.templateRef} ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'`),
    check("lesson_version_schema_ref_check", sql`${t.schemaRef} ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'`),
    check("lesson_version_content_check", sql`jsonb_typeof(${t.content}) = 'object' and octet_length(${t.content}::text) <= 262144`),
    check("lesson_version_sha256_check", sql`${t.contentSha256} ~ '^[0-9a-f]{64}$'`),
    index("lesson_version_release_idx").on(t.releaseId),
  ],
);

/** The media a lesson version uses (part of the version: same release; the media version may be published earlier). */
export const v2LessonMedia = tekaV2.table(
  "lesson_media",
  {
    lessonVersionId: uuid("lesson_version_id").notNull(),
    releaseId: text("release_id").notNull(),
    slot: text("slot").notNull(),
    mediaVersionId: uuid("media_version_id").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "lesson_media_pkey", columns: [t.lessonVersionId, t.slot] }),
    foreignKey({ name: "lesson_media_lesson_fk", columns: [t.lessonVersionId, t.releaseId], foreignColumns: [v2LessonVersion.id, v2LessonVersion.releaseId] }).onDelete(
      "restrict",
    ),
    foreignKey({ name: "lesson_media_version_fk", columns: [t.mediaVersionId], foreignColumns: [v2MediaAssetVersion.id] }).onDelete("restrict"),
    check("lesson_media_slot_check", sql`${t.slot} ~ '^[a-z][a-z0-9_.-]{0,47}$'`),
    index("lesson_media_media_idx").on(t.mediaVersionId),
  ],
);

/* ------------------------------------------------------------------ daily assignment */

/**
 * Lesson of a (calendar profile version, grade, date, slot) in one release. The lesson version is
 * referenced independently (the same version may serve several dates or releases); its grade is
 * the assignment's grade and the date lies inside the calendar profile version's academic year.
 */
export const v2DailyAssignment = tekaV2.table(
  "daily_assignment",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    releaseId: text("release_id").notNull(),
    calendarProfileVersionId: uuid("calendar_profile_version_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    gradeCode: text("grade_code").notNull(),
    assignmentDate: day("assignment_date").notNull(),
    slot: smallint("slot").notNull().default(1),
    lessonVersionId: uuid("lesson_version_id").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "daily_assignment_release_fk", columns: [t.releaseId, t.academicYearId], foreignColumns: [v2CurriculumRelease.id, v2CurriculumRelease.academicYearId] }).onDelete(
      "restrict",
    ),
    foreignKey({
      name: "daily_assignment_calendar_fk",
      columns: [t.calendarProfileVersionId, t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [v2CalendarProfileVersion.id, v2CalendarProfileVersion.academicYearId, v2CalendarProfileVersion.yearStart, v2CalendarProfileVersion.yearEnd],
    }).onDelete("restrict"),
    foreignKey({ name: "daily_assignment_lesson_fk", columns: [t.lessonVersionId, t.gradeCode], foreignColumns: [v2LessonVersion.id, v2LessonVersion.gradeCode] }).onDelete(
      "restrict",
    ),
    unique("daily_assignment_slot_key").on(t.releaseId, t.calendarProfileVersionId, t.gradeCode, t.assignmentDate, t.slot),
    check("daily_assignment_date_in_year", sql`${t.assignmentDate} between ${t.yearStart} and ${t.yearEnd}`),
    check("daily_assignment_slot_check", sql`${t.slot} between 1 and 4`),
    index("daily_assignment_lookup_idx").on(t.calendarProfileVersionId, t.gradeCode, t.assignmentDate),
    index("daily_assignment_lesson_idx").on(t.lessonVersionId),
  ],
);

/* ------------------------------------------------------------------ child sidecar */

/**
 * Optional V2 grade / calendar enrollment of an EXISTING V1 child (household zone, FORCE RLS).
 * It names the child together with its own household (composite FK to public.child_profile,
 * ON DELETE CASCADE exactly like the V1 enrollment), never replaces public.child_enrollment and
 * adds no foreign key on public.auth_user (no new restriction on any V1 deletion path).
 */
export const v2ChildGradeEnrollment = tekaV2.table(
  "child_grade_enrollment",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    gradeCode: text("grade_code").notNull(),
    calendarProfileVersionId: uuid("calendar_profile_version_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    startDate: day("start_date"),
    openedAt: ts("opened_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    createdByUserId: uuid("created_by_user_id").notNull(),
  },
  (t) => [
    foreignKey({ name: "child_grade_enrollment_child_household_fk", columns: [t.childId, t.householdId], foreignColumns: [childProfile.id, childProfile.householdId] }).onDelete(
      "cascade",
    ),
    foreignKey({ name: "child_grade_enrollment_grade_fk", columns: [t.gradeCode], foreignColumns: [v2Grade.code] }).onDelete("restrict"),
    foreignKey({
      name: "child_grade_enrollment_calendar_fk",
      columns: [t.calendarProfileVersionId, t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [v2CalendarProfileVersion.id, v2CalendarProfileVersion.academicYearId, v2CalendarProfileVersion.yearStart, v2CalendarProfileVersion.yearEnd],
    }).onDelete("restrict"),
    check("child_grade_enrollment_start_within_year", sql`${t.startDate} is null or ${t.startDate} between ${t.yearStart} and ${t.yearEnd}`),
    check("child_grade_enrollment_close_after_open", sql`${t.closedAt} is null or ${t.closedAt} >= ${t.openedAt}`),
    uniqueIndex("child_grade_enrollment_one_open_uq")
      .on(t.childId, t.householdId)
      .where(sql`${t.closedAt} is null`),
    index("child_grade_enrollment_household_child_idx").on(t.householdId, t.childId),
  ],
);

/** Every teka_v2 table, in creation order (the SQL / Drizzle parity test walks this list). */
export const V2_TABLES = [
  v2Grade,
  v2AcademicYear,
  v2RuntimeToggle,
  v2CurriculumRelease,
  v2ReleaseEvent,
  v2PublishedRelease,
  v2SourceEdition,
  v2SourceReference,
  v2Objective,
  v2ObjectiveVersion,
  v2ObjectivePrerequisite,
  v2ProgressionStep,
  v2CalendarProfile,
  v2CalendarProfileVersion,
  v2MediaAsset,
  v2MediaAssetVersion,
  v2MediaReview,
  v2Lesson,
  v2LessonVersion,
  v2LessonMedia,
  v2DailyAssignment,
  v2ChildGradeEnrollment,
] as const;
