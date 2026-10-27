/**
 * Phase 3C.3: append-only pedagogical observations and their corrections (household zone).
 * Reviewed SQL invariants, row-level security and grants: migration 0014.
 *
 * - Four INDEPENDENT dimensions (DAILY_LESSON_SPECIFICATION §6, SR-OBS): concept,
 *   comprehension, production, help; at least one is observed. The concept value is never
 *   derived from the production value.
 * - The competency is referenced with its curriculum revision, level and the two DERIVED
 *   guards (composite FK to competency_guards_key), so the row CHECKs can express them:
 *   language_guard -> a demonstrated concept needs a French answer (words / sentence);
 *   context_guard -> a demonstrated concept needs authentic evidence.
 * - observed_on (the real local day, Africa/Kinshasa) and recorded_at (database clock, UTC)
 *   are distinct and both kept.
 * - A correction is a NEW row whose supersedes_observation_id names an earlier row of the
 *   same child, household, curriculum revision and competency (composite self-FK, not
 *   deferrable); a row is superseded at most once (scoped partial UNIQUE: no fork); never
 *   itself (CHECK). The runtime role cannot name an id (no INSERT privilege on "id"), UPDATE
 *   or DELETE, so no committed row can point to a later one and no cycle can close.
 * - C3-R41: the session and correction-target references are checked by the INSERT policy
 *   (teka_rls_* reference helpers, migration 0014) BEFORE any unique key is evaluated.
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { authUser } from "./auth";
import { childProfile } from "./children";
import { competency } from "./curriculum";
import { learningSession } from "./learning";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });

export const OBSERVATION_KINDS = ["lesson", "spontaneous"] as const;
export const CONCEPT_VALUES = ["not_observed", "not_yet_seen", "developing", "demonstrated"] as const;
export const COMPREHENSION_VALUES = ["not_observed", "understood", "needed_model", "needed_english_gist"] as const;
export const PRODUCTION_VALUES = ["not_observed", "non_verbal", "english_mixed", "words", "sentence"] as const;
export const HELP_VALUES = ["not_observed", "independent", "prompted", "modelled"] as const;
export const EVIDENCE_SCOPES = ["home", "home_preparatory", "authentic"] as const;
/** Note limit in Unicode code points (PostgreSQL char_length on UTF-8 = the API count). */
export const OBSERVATION_NOTE_MAX = 280;

const inList = (col: string, values: readonly string[]) => sql.raw(`"${col}" in (${values.map((v) => `'${v}'`).join(", ")})`);

export const observation = pgTable(
  "observation",
  {
    /** Always database-generated: the runtime role has no INSERT privilege on this column. */
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    curriculumRevisionId: text("curriculum_revision_id").notNull(),
    competencyId: text("competency_id").notNull(),
    competencyLevel: text("competency_level", { enum: ["PS", "GS"] }).notNull(),
    /** Copied from the competency by the composite FK (derived in 3C.1). */
    languageGuard: boolean("language_guard").notNull(),
    contextGuard: boolean("context_guard").notNull(),
    kind: text("kind", { enum: OBSERVATION_KINDS }).notNull(),
    /** Optional link to a session of the same child (lesson observations only). */
    sessionId: uuid("session_id"),
    /** The real local day of the observation (Africa/Kinshasa). */
    observedOn: day("observed_on").notNull(),
    concept: text("concept", { enum: CONCEPT_VALUES }).notNull(),
    comprehension: text("comprehension", { enum: COMPREHENSION_VALUES }).notNull(),
    production: text("production", { enum: PRODUCTION_VALUES }).notNull(),
    help: text("help", { enum: HELP_VALUES }).notNull(),
    evidenceScope: text("evidence_scope", { enum: EVIDENCE_SCOPES }).notNull(),
    /** Private free text (never in audit, logs or problem bodies). */
    note: text("note"),
    supersedesObservationId: uuid("supersedes_observation_id"),
    recordedByUserId: uuid("recorded_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    /** Database clock (UTC), forced by the insert trigger. */
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "observation_child_household_fk", columns: [t.childId, t.householdId], foreignColumns: [childProfile.id, childProfile.householdId] })
      .onDelete("restrict")
      .onUpdate("restrict"),
    foreignKey({
      name: "observation_competency_fk",
      columns: [t.curriculumRevisionId, t.competencyId, t.competencyLevel, t.languageGuard, t.contextGuard],
      foreignColumns: [competency.curriculumRevisionId, competency.id, competency.level, competency.languageGuard, competency.contextGuard],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // A linked session is the same child's, in the same household, at the competency's level.
    foreignKey({
      name: "observation_session_fk",
      columns: [t.sessionId, t.childId, t.householdId, t.competencyLevel],
      foreignColumns: [learningSession.id, learningSession.childId, learningSession.householdId, learningSession.level],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("observation_scope_key").on(t.id, t.childId, t.householdId, t.curriculumRevisionId, t.competencyId),
    // A correction targets the same child, household, curriculum revision and competency.
    foreignKey({
      name: "observation_supersedes_fk",
      columns: [t.supersedesObservationId, t.childId, t.householdId, t.curriculumRevisionId, t.competencyId],
      foreignColumns: [t.id, t.childId, t.householdId, t.curriculumRevisionId, t.competencyId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    // No fork: a record is superseded at most once (one effective head per chain). Scoped to
    // the target's household, child, revision and competency (C3-R41): a valid correction has
    // exactly that scope (self-FK), so it is as strict as a global key, but a forged
    // reference can never collide with another child's chain (no uniqueness oracle).
    uniqueIndex("observation_one_correction_uq")
      .on(t.householdId, t.childId, t.curriculumRevisionId, t.competencyId, t.supersedesObservationId)
      .where(sql`${t.supersedesObservationId} is not null`),
    check("observation_not_self", sql`${t.supersedesObservationId} is null or ${t.supersedesObservationId} <> ${t.id}`),
    check("observation_level_check", sql`${t.competencyLevel} in ('PS', 'GS')`),
    check("observation_kind_check", inList("kind", OBSERVATION_KINDS)),
    check("observation_concept_check", inList("concept", CONCEPT_VALUES)),
    check("observation_comprehension_check", inList("comprehension", COMPREHENSION_VALUES)),
    check("observation_production_check", inList("production", PRODUCTION_VALUES)),
    check("observation_help_check", inList("help", HELP_VALUES)),
    check("observation_evidence_scope_check", inList("evidence_scope", EVIDENCE_SCOPES)),
    check("observation_session_lesson_only", sql`${t.sessionId} is null or ${t.kind} = 'lesson'`),
    check(
      "observation_some_dimension_observed",
      sql`${t.concept} <> 'not_observed' or ${t.comprehension} <> 'not_observed' or ${t.production} <> 'not_observed' or ${t.help} <> 'not_observed'`,
    ),
    // Language guard: a demonstrated French-language objective needs a French answer.
    check("observation_language_guard", sql`not (${t.languageGuard} and ${t.concept} = 'demonstrated') or ${t.production} in ('words', 'sentence')`),
    // Context guard: home or home-preparatory evidence never shows a context-limited objective demonstrated.
    check("observation_context_guard", sql`not (${t.contextGuard} and ${t.concept} = 'demonstrated') or ${t.evidenceScope} = 'authentic'`),
    check(
      "observation_note_check",
      sql`${t.note} is null or (char_length(${t.note}) between 1 and ${sql.raw(String(OBSERVATION_NOTE_MAX))} and ${t.note} = btrim(${t.note}, E' \\t\\n') and ${t.note} !~ '[\\x01-\\x08\\x0b-\\x1f\\x7f]')`,
    ),
    index("observation_child_competency_idx").on(t.householdId, t.childId, t.competencyId, t.observedOn),
    index("observation_child_history_idx").on(t.householdId, t.childId, t.observedOn, t.recordedAt, t.id),
    index("observation_session_idx").on(t.sessionId),
  ],
);
