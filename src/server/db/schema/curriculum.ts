/**
 * Global zone, Phase 3C.1: the sealed, versioned projection of the accepted Phase 1
 * pedagogical baseline (docs/pedagogy/competencies.json, calendar_2026_2027.csv,
 * COVERAGE_MATRIX_2026_2027.csv). Reference data only: no tenant, no child data, no RLS.
 *
 * - Written ONLY by the curriculum importer (scripts/curriculum/import.ts) as the migrator
 *   role, inside one transaction that inserts an UNSEALED revision, all its rows, then
 *   seals it. The runtime role has SELECT only. Every row is immutable (migration 0010:
 *   UPDATE/DELETE/TRUNCATE rejected for every role; rows can only be added to an unsealed
 *   revision; an unsealed revision cannot commit; sealing re-validates the whole
 *   projection in SQL and checks its digest).
 * - A lesson_slot is a PLANNING record of the annual matrix, never a lesson: it makes no
 *   lesson available (Phase 3C publication contracts are separate).
 * - Typed columns are CHECKed against the verbatim source record (competency.record), so a
 *   typed value can never drift from the source it was read from.
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, integer, jsonb, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";
import { academicYear } from "./children";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });

export const CURRICULUM_RECORD_TYPES = ["target", "bridge"] as const;
export const CURRICULUM_TAG_KINDS = ["focus", "review", "observe"] as const;
export type CurriculumTagKind = (typeof CURRICULUM_TAG_KINDS)[number];

/** Zero-padded month/day/ISO-week text of a date, computed with immutable date_part only (no DateStyle or locale). */
const two = (expr: string) => `lpad(${expr}::int::text, 2, '0')`;
const yearMonth = (col: string) => `(date_part('year', ${col})::int::text || '-' || ${two(`date_part('month', ${col})`)})`;
const monthDay = (col: string) => `(${two(`date_part('month', ${col})`)} || '-' || ${two(`date_part('day', ${col})`)})`;

/** typed column = the verbatim source field (JSON null <-> SQL NULL; an absent key <-> SQL NULL). */
const sameAsRecord = (field: string, col: string) =>
  sql.raw(`"record" -> '${field}' is not distinct from (case when "${col}" is null and "record" ? '${field}' then 'null'::jsonb else to_jsonb("${col}") end)`);

export const curriculumRevision = pgTable(
  "curriculum_revision",
  {
    id: text("id").primaryKey(),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYear.id, { onDelete: "restrict", onUpdate: "restrict" }),
    /** SHA-256 of the lines "<sha256>  <path>\n" of the accepted source files, ordered by path. */
    sourceManifestSha256: text("source_manifest_sha256").notNull(),
    /** Pinned Git commit witnessing the accepted bytes (a constant of the importer, never the current HEAD). */
    sourceGitWitness: text("source_git_witness").notNull(),
    /** [{ path, role, bytes, sha256 }] of every file read or witnessed. */
    sourceFiles: jsonb("source_files").notNull(),
    /** competencies.json root WITHOUT "records" (the records are the competency rows, in source order). */
    competenciesRoot: jsonb("competencies_root").notNull(),
    importerVersion: text("importer_version").notNull(),
    expectedCounts: jsonb("expected_counts").notNull(),
    projectionSha256: text("projection_sha256"),
    sealed: boolean("sealed").notNull().default(false),
    sealedAt: ts("sealed_at"),
    importedAt: ts("imported_at").notNull().defaultNow(),
  },
  (t) => [
    unique("curriculum_revision_manifest_key").on(t.sourceManifestSha256),
    // Phase 3C: exactly one curriculum revision per academic year (a new revision needs a
    // reviewed decision and a reviewed migration).
    unique("curriculum_revision_one_per_year_key").on(t.academicYearId),
    check("curriculum_revision_id_format", sql`${t.id} = 'curriculum-' || ${t.academicYearId} || '-' || left(${t.sourceManifestSha256}, 12)`),
    check("curriculum_revision_manifest_format", sql`${t.sourceManifestSha256} ~ '^[0-9a-f]{64}$'`),
    check("curriculum_revision_witness_format", sql`${t.sourceGitWitness} ~ '^[0-9a-f]{40}$'`),
    check("curriculum_revision_projection_format", sql`${t.projectionSha256} is null or ${t.projectionSha256} ~ '^[0-9a-f]{64}$'`),
    check("curriculum_revision_seal_consistency", sql`${t.sealed} = (${t.projectionSha256} is not null) and ${t.sealed} = (${t.sealedAt} is not null)`),
    check("curriculum_revision_json_shapes", sql`jsonb_typeof(${t.sourceFiles}) = 'array' and jsonb_typeof(${t.competenciesRoot}) = 'object' and jsonb_typeof(${t.expectedCounts}) = 'object' and not (${t.competenciesRoot} ? 'records')`),
    check("curriculum_revision_importer_version", sql`char_length(${t.importerVersion}) between 1 and 80`),
  ],
);

export const calendarDay = pgTable(
  "calendar_day",
  {
    curriculumRevisionId: text("curriculum_revision_id")
      .notNull()
      .references(() => curriculumRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    date: day("date").notNull(),
    /** 1-based data row of calendar_2026_2027.csv. */
    sourceRow: integer("source_row").notNull(),
    weekday: text("weekday").notNull(),
    month: text("month").notNull(),
    isoWeek: text("iso_week").notNull(),
    /** CSV eligible_teaching_date: yes = true, no = false. */
    eligible: boolean("eligible").notNull(),
    eligibleIndex: integer("eligible_index"),
    /** CSV empty cell = NULL (never an empty string), for every optional text column. */
    exclusionReason: text("exclusion_reason"),
    legalHolidayRule: text("legal_holiday_rule"),
    schoolBreak: text("school_break"),
    tekaContinuesDuringBreak: text("teka_continues_during_break"),
    period: text("period").notNull(),
    timezone: text("timezone").notNull(),
  },
  (t) => [
    primaryKey({ name: "calendar_day_pkey", columns: [t.curriculumRevisionId, t.date] }),
    unique("calendar_day_source_row_key").on(t.curriculumRevisionId, t.sourceRow),
    unique("calendar_day_eligible_index_key").on(t.curriculumRevisionId, t.eligibleIndex),
    unique("calendar_day_eligibility_key").on(t.curriculumRevisionId, t.date, t.eligible),
    check("calendar_day_source_row_positive", sql`${t.sourceRow} >= 1`),
    check("calendar_day_eligible_index", sql`${t.eligible} = (${t.eligibleIndex} is not null) and (${t.eligibleIndex} is null or ${t.eligibleIndex} >= 1)`),
    check(
      "calendar_day_weekday",
      sql.raw(
        `"weekday" = (array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'])[date_part('isodow', "date")::int]`,
      ),
    ),
    check("calendar_day_month", sql.raw(`"month" = ${yearMonth('"date"')}`)),
    check("calendar_day_iso_week", sql.raw(`"iso_week" = date_part('isoyear', "date")::int::text || '-W' || ${two(`date_part('week', "date")`)}`)),
    // Eligible = a weekday that is not a legal public holiday (accepted DRC calendar).
    check("calendar_day_eligibility_rule", sql.raw(`"eligible" = (date_part('isodow', "date") <= 5 and "legal_holiday_rule" is null)`)),
    check("calendar_day_holiday_rule", sql.raw(`"legal_holiday_rule" is null or "legal_holiday_rule" = ${monthDay('"date"')}`)),
    check("calendar_day_exclusion_reason", sql`(${t.exclusionReason} is null) = ${t.eligible}`),
    check("calendar_day_break_continuation", sql`(${t.schoolBreak} is null and ${t.tekaContinuesDuringBreak} is null) or (${t.schoolBreak} is not null and ${t.tekaContinuesDuringBreak} = case when ${t.eligible} then 'yes' else 'n/a (not eligible)' end)`),
    check("calendar_day_period", sql`${t.period} ~ '^P[1-5]$'`),
    check("calendar_day_timezone", sql`${t.timezone} = 'Africa/Kinshasa'`),
    check(
      "calendar_day_no_empty_text",
      sql`coalesce(${t.exclusionReason} <> '', true) and coalesce(${t.legalHolidayRule} <> '', true) and coalesce(${t.schoolBreak} <> '', true) and coalesce(${t.tekaContinuesDuringBreak} <> '', true)`,
    ),
  ],
);

export const competency = pgTable(
  "competency",
  {
    curriculumRevisionId: text("curriculum_revision_id")
      .notNull()
      .references(() => curriculumRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    id: text("id").notNull(),
    /** 0-based index in competencies.json "records" (source order). */
    sourcePosition: integer("source_position").notNull(),
    recordType: text("record_type", { enum: CURRICULUM_RECORD_TYPES }).notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    domain: text("domain").notNull(),
    domainRef: text("domain_ref").notNull(),
    subdomainCode: text("subdomain_code").notNull(),
    sourceId: text("source_id").notNull(),
    ageBand: text("age_band").notNull(),
    sourcePdfPage: integer("source_pdf_page").notNull(),
    /** NULL for SRC-EVAR-2025 (its page convention cites PDF pages only). */
    sourcePrintedPage: integer("source_printed_page"),
    sourcePdfPageEnd: integer("source_pdf_page_end").notNull(),
    sourcePrintedPageEnd: integer("source_printed_page_end"),
    rowIndex: integer("row_index").notNull(),
    rowsInBandTable: integer("rows_in_band_table").notNull(),
    objectiveFr: text("objective_fr").notNull(),
    evarObjectiveFr: text("evar_objective_fr"),
    shortLabelEn: text("short_label_en").notNull(),
    /** Targets only (annual stage of first introduction). */
    introductionStage: integer("introduction_stage"),
    /** Raw source flag (absent = NULL); see context_guard for the derived guard. */
    contextLimited: boolean("context_limited"),
    /** Derived: French-language claims need French production evidence (domain LNG). */
    languageGuard: boolean("language_guard").notNull(),
    /** Derived (Root Q1): context_limited OR the record cites SR-COLL; never demonstrated from home-only evidence. */
    contextGuard: boolean("context_guard").notNull(),
    /** Source trace of context_guard: 'context_limited' and/or 'SR-COLL', in that order. */
    contextGuardBasis: text("context_guard_basis").array().notNull(),
    /** The complete source record (semantically verbatim; jsonb does not keep key order or whitespace). */
    record: jsonb("record").notNull(),
  },
  (t) => [
    primaryKey({ name: "competency_pkey", columns: [t.curriculumRevisionId, t.id] }),
    unique("competency_source_position_key").on(t.curriculumRevisionId, t.sourcePosition),
    unique("competency_level_key").on(t.curriculumRevisionId, t.id, t.level),
    unique("competency_level_type_key").on(t.curriculumRevisionId, t.id, t.level, t.recordType),
    // Target of the future observation composite FK (guards copied, so row CHECKs can use them).
    unique("competency_guards_key").on(t.curriculumRevisionId, t.id, t.level, t.languageGuard, t.contextGuard),
    check("competency_source_position", sql`${t.sourcePosition} >= 0`),
    check("competency_printed_pages", sql`(${t.sourcePrintedPage} is null) = (${t.sourcePrintedPageEnd} is null)`),
    check("competency_record_type_check", sql`${t.recordType} in ('target', 'bridge')`),
    check("competency_level_check", sql`${t.level} in ('PS', 'GS') and (${t.recordType} = 'target' or ${t.level} = 'GS')`),
    check("competency_record_object", sql`jsonb_typeof(${t.record}) = 'object'`),
    check(
      "competency_record_variant",
      sql`case when ${t.recordType} = 'target' then ${t.introductionStage} is not null and ${t.record} ? 'schedule' and not (${t.record} ? 'readiness_check_dates')
               else ${t.introductionStage} is null and ${t.record} ? 'readiness_check_dates' and not (${t.record} ? 'schedule') end`,
    ),
    check(
      "competency_matches_record",
      sql.join(
        [
          sameAsRecord("id", "id"),
          sameAsRecord("record_type", "record_type"),
          sameAsRecord("level", "level"),
          sameAsRecord("domain", "domain"),
          sameAsRecord("domain_ref", "domain_ref"),
          sameAsRecord("subdomain_code", "subdomain_code"),
          sameAsRecord("source_id", "source_id"),
          sameAsRecord("age_band", "age_band"),
          sameAsRecord("source_pdf_page", "source_pdf_page"),
          sameAsRecord("source_printed_page", "source_printed_page"),
          sameAsRecord("source_pdf_page_end", "source_pdf_page_end"),
          sameAsRecord("source_printed_page_end", "source_printed_page_end"),
          sameAsRecord("row_index", "row_index"),
          sameAsRecord("rows_in_band_table", "rows_in_band_table"),
          sameAsRecord("objective_fr", "objective_fr"),
          sameAsRecord("evar_objective_fr", "evar_objective_fr"),
          sameAsRecord("short_label_en", "short_label_en"),
          sameAsRecord("introduction_stage", "introduction_stage"),
          sameAsRecord("context_limited", "context_limited"),
        ],
        sql.raw(" and "),
      ),
    ),
    check("competency_language_guard", sql`${t.languageGuard} = (${t.domain} = 'LNG')`),
    check(
      "competency_context_guard",
      sql`${t.contextGuardBasis} = array_remove(array[case when coalesce(${t.contextLimited}, false) then 'context_limited' end, case when ${t.record} -> 'shared_rule_refs' ? 'SR-COLL' then 'SR-COLL' end], null)
          and ${t.contextGuard} = (cardinality(${t.contextGuardBasis}) > 0)`,
    ),
  ],
);

export const competencyPrerequisite = pgTable(
  "competency_prerequisite",
  {
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    competencyId: text("competency_id").notNull(),
    /** 1-based position in the record's "prerequisites" array. */
    position: integer("position").notNull(),
    /** Exactly one of: a record id of the same revision (an edge), or a verbatim "ENTRY: ..." text. */
    prerequisiteId: text("prerequisite_id"),
    entryText: text("entry_text"),
  },
  (t) => [
    primaryKey({ name: "competency_prerequisite_pkey", columns: [t.curriculumRevisionId, t.competencyId, t.position] }),
    foreignKey({ name: "competency_prerequisite_competency_fk", columns: [t.curriculumRevisionId, t.competencyId], foreignColumns: [competency.curriculumRevisionId, competency.id] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "competency_prerequisite_target_fk", columns: [t.curriculumRevisionId, t.prerequisiteId], foreignColumns: [competency.curriculumRevisionId, competency.id] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    check("competency_prerequisite_position", sql`${t.position} >= 1`),
    check("competency_prerequisite_one_kind", sql`num_nonnulls(${t.prerequisiteId}, ${t.entryText}) = 1`),
    check("competency_prerequisite_entry_text", sql`${t.entryText} is null or (${t.entryText} like 'ENTRY: %' and char_length(${t.entryText}) > 7)`),
    check("competency_prerequisite_not_self", sql`${t.prerequisiteId} is distinct from ${t.competencyId}`),
  ],
);

export const sharedRule = pgTable(
  "shared_rule",
  {
    curriculumRevisionId: text("curriculum_revision_id")
      .notNull()
      .references(() => curriculumRevision.id, { onDelete: "restrict", onUpdate: "restrict" }),
    code: text("code").notNull(),
    /** 1-based position in competencies.json "shared_rules" (source order). */
    position: integer("position").notNull(),
    text: text("text").notNull(),
  },
  (t) => [
    primaryKey({ name: "shared_rule_pkey", columns: [t.curriculumRevisionId, t.code] }),
    unique("shared_rule_position_key").on(t.curriculumRevisionId, t.position),
    check("shared_rule_code_format", sql`${t.code} ~ '^SR-[A-Z]+$'`),
    check("shared_rule_position", sql`${t.position} >= 1`),
    check("shared_rule_text", sql`char_length(${t.text}) > 0`),
  ],
);

export const competencySharedRule = pgTable(
  "competency_shared_rule",
  {
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    competencyId: text("competency_id").notNull(),
    /** 1-based position in the record's "shared_rule_refs" array. */
    position: integer("position").notNull(),
    ruleCode: text("rule_code").notNull(),
  },
  (t) => [
    primaryKey({ name: "competency_shared_rule_pkey", columns: [t.curriculumRevisionId, t.competencyId, t.position] }),
    unique("competency_shared_rule_once_key").on(t.curriculumRevisionId, t.competencyId, t.ruleCode),
    foreignKey({ name: "competency_shared_rule_competency_fk", columns: [t.curriculumRevisionId, t.competencyId], foreignColumns: [competency.curriculumRevisionId, competency.id] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({ name: "competency_shared_rule_rule_fk", columns: [t.curriculumRevisionId, t.ruleCode], foreignColumns: [sharedRule.curriculumRevisionId, sharedRule.code] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    check("competency_shared_rule_position", sql`${t.position} >= 1`),
  ],
);

/** One row of the annual coverage matrix: a PLANNING slot (level, eligible date), never a lesson. */
export const lessonSlot = pgTable(
  "lesson_slot",
  {
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    date: day("date").notNull(),
    /** 1-based data row of COVERAGE_MATRIX_2026_2027.csv. */
    sourceRow: integer("source_row").notNull(),
    month: text("month").notNull(),
    annualStage: text("annual_stage").notNull(),
    planningNote: text("planning_note").notNull(),
    /** Always true: the FK below makes a slot on an excluded calendar date impossible. */
    eligible: boolean("eligible").notNull().default(true),
  },
  (t) => [
    primaryKey({ name: "lesson_slot_pkey", columns: [t.curriculumRevisionId, t.level, t.date] }),
    unique("lesson_slot_source_row_key").on(t.curriculumRevisionId, t.sourceRow),
    foreignKey({
      name: "lesson_slot_eligible_day_fk",
      columns: [t.curriculumRevisionId, t.date, t.eligible],
      foreignColumns: [calendarDay.curriculumRevisionId, calendarDay.date, calendarDay.eligible],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    check("lesson_slot_level_check", sql`${t.level} in ('PS', 'GS')`),
    check("lesson_slot_eligible", sql`${t.eligible}`),
    check("lesson_slot_source_row_positive", sql`${t.sourceRow} >= 1`),
    check("lesson_slot_month", sql.raw(`"month" = ${yearMonth('"date"')}`)),
    check("lesson_slot_texts", sql`char_length(${t.annualStage}) > 0 and char_length(${t.planningNote}) > 0`),
  ],
);

/** A planned competency tag of a slot (focus / review / observe). A tag is NOT evidence of practice. */
export const lessonSlotTag = pgTable(
  "lesson_slot_tag",
  {
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    level: text("level", { enum: ["PS", "GS"] }).notNull(),
    date: day("date").notNull(),
    kind: text("kind", { enum: CURRICULUM_TAG_KINDS }).notNull(),
    /** 1-based position in the CSV cell (ids separated by "|"). */
    position: integer("position").notNull(),
    competencyId: text("competency_id").notNull(),
    competencyRecordType: text("competency_record_type", { enum: CURRICULUM_RECORD_TYPES }).notNull(),
    /** Derived: a GS readiness bridge checked in a review warm-up. */
    readinessCheck: boolean("readiness_check").notNull(),
  },
  (t) => [
    primaryKey({ name: "lesson_slot_tag_pkey", columns: [t.curriculumRevisionId, t.level, t.date, t.kind, t.position] }),
    unique("lesson_slot_tag_once_key").on(t.curriculumRevisionId, t.level, t.date, t.kind, t.competencyId),
    foreignKey({ name: "lesson_slot_tag_slot_fk", columns: [t.curriculumRevisionId, t.level, t.date], foreignColumns: [lessonSlot.curriculumRevisionId, lessonSlot.level, lessonSlot.date] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // Same revision, same level (a GS slot tags GS targets and GS bridges only), same record type.
    foreignKey({
      name: "lesson_slot_tag_competency_fk",
      columns: [t.curriculumRevisionId, t.competencyId, t.level, t.competencyRecordType],
      foreignColumns: [competency.curriculumRevisionId, competency.id, competency.level, competency.recordType],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    check("lesson_slot_tag_kind_check", sql`${t.kind} in ('focus', 'review', 'observe')`),
    check("lesson_slot_tag_position", sql`${t.position} >= 1`),
    check("lesson_slot_tag_readiness", sql`${t.readinessCheck} = (${t.competencyRecordType} = 'bridge')`),
    check("lesson_slot_tag_bridge_review_only", sql`${t.competencyRecordType} = 'target' or ${t.kind} = 'review'`),
  ],
);
