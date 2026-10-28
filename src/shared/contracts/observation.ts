/**
 * Phase 3C.3 observation API contracts (ADMIN_API_CONTRACTS.md §6; deltas in
 * docs/phase3c/BATCH_3C3.md): strict request body and response shapes.
 *
 * Privacy (R10): every private record id is carried by a NAMED field (`observationId`,
 * `supersedesObservationId`, `supersededByObservationId`, `sessionId`, `childId`), never by a
 * bare `id`; the free-text `note` and the opaque history `nextCursor` are private too
 * (scripts/e2e/redaction.ts privateJsonValues). Competency ids and curriculum revision ids are
 * public curriculum identifiers.
 */
import { z } from "zod";
import { isLearningDay } from "./learning-dates";

export const OBSERVATION_KINDS = ["lesson", "spontaneous"] as const;
export const CONCEPT_VALUES = ["not_observed", "not_yet_seen", "developing", "demonstrated"] as const;
export const COMPREHENSION_VALUES = ["not_observed", "understood", "needed_model", "needed_english_gist"] as const;
export const PRODUCTION_VALUES = ["not_observed", "non_verbal", "english_mixed", "words", "sentence"] as const;
export const HELP_VALUES = ["not_observed", "independent", "prompted", "modelled"] as const;
export const EVIDENCE_SCOPES = ["home", "home_preparatory", "authentic"] as const;

/** Unicode code points, the same unit as PostgreSQL char_length on UTF-8 (CHECK observation_note_check). */
export const NOTE_MAX_CODE_POINTS = 280;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Control characters other than TAB and LF (CR is normalised to LF first; NUL cannot be stored): the SQL CHECK's class. */
function hasControl(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x08 || (c >= 0x0b && c <= 0x1f) || c === 0x7f) return true;
  }
  return false;
}
const EDGE_SPACE = /^[ \t\n]|[ \t\n]$/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function codePoints(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/**
 * Optional private note: CRLF / CR normalised to LF, trimmed; blank means no note (null).
 * At most 280 code points (an emoji outside the BMP counts ONE, as in SQL), well-formed
 * UTF-16 (no lone surrogate), no control character other than TAB and LF.
 */
export function normaliseNote(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const t = raw.replace(/\r\n?/g, "\n").trim();
  return t === "" ? null : t;
}

const note = z
  .string()
  .nullable()
  .optional()
  .transform((v) => normaliseNote(v))
  .refine((v) => v === null || !LONE_SURROGATE.test(v), { message: "note_invalid" })
  .refine((v) => v === null || (!hasControl(v) && !EDGE_SPACE.test(v)), { message: "note_invalid" })
  .refine((v) => v === null || codePoints(v) <= NOTE_MAX_CODE_POINTS, { message: "note_too_long" });

const businessDay = z.string().refine(isLearningDay, { message: "invalid_date" });
const id = z.string().regex(UUID, { message: "invalid_id" });

export const recordObservationBody = z.strictObject({
  competencyId: z.string().regex(/^TK-[A-Z0-9-]{3,60}$/, { message: "invalid_competency" }),
  observedOn: businessDay,
  kind: z.enum(OBSERVATION_KINDS),
  sessionId: id.nullable().optional(),
  concept: z.enum(CONCEPT_VALUES),
  comprehension: z.enum(COMPREHENSION_VALUES),
  production: z.enum(PRODUCTION_VALUES),
  help: z.enum(HELP_VALUES),
  evidenceScope: z.enum(EVIDENCE_SCOPES),
  note,
  supersedesObservationId: id.nullable().optional(),
});
export type RecordObservationBody = z.output<typeof recordObservationBody>;

export type ObservationRecorded = {
  observationId: string;
  childId: string;
  competencyId: string;
  curriculumRevisionId: string;
  observedOn: string;
  recordedAt: string;
  supersedesObservationId: string | null;
  /** Present (true) only on a semantic replay of the same adult's identical correction. */
  replayed?: true;
};

export type ObservationView = {
  observationId: string;
  competencyId: string;
  curriculumRevisionId: string;
  competencyLevel: "PS" | "GS";
  /** Phase 3C.4: the approved objective label (competency.objective_fr) and domain of that exact competency version. */
  objectiveFr: string;
  domain: string;
  guards: { language: boolean; context: boolean };
  kind: (typeof OBSERVATION_KINDS)[number];
  sessionId: string | null;
  observedOn: string;
  recordedAt: string;
  concept: (typeof CONCEPT_VALUES)[number];
  comprehension: (typeof COMPREHENSION_VALUES)[number];
  production: (typeof PRODUCTION_VALUES)[number];
  help: (typeof HELP_VALUES)[number];
  evidenceScope: (typeof EVIDENCE_SCOPES)[number];
  note: string | null;
  /** « Correction de l'observation du … »: the record this one corrects (any page). */
  supersedes: { supersedesObservationId: string; observedOn: string; recordedAt: string } | null;
  /** « Remplacée par la correction du … · conservée dans l'historique »: the record that corrects this one. */
  supersededBy: { supersededByObservationId: string; observedOn: string; recordedAt: string } | null;
  /** Currently the effective head of its chain (not superseded at all, whatever the date). */
  current: boolean;
};

/** Complete immutable history, newest observation date first, cursor-paginated (no silent truncation). */
export type ObservationHistory = {
  childId: string;
  observations: ObservationView[];
  /** Opaque, private; null on the last page. */
  nextCursor: string | null;
  /** Records in the requested period across ALL pages (so a partial page is never mistaken for the whole). */
  totalRecords: number;
};

export const OBSERVATION_PAGE_MAX = 50;

/**
 * Effective AS OF a day (STATS §Corrections, the rule of effectiveObservationsAsOf and of the
 * statistics SQL): observed on or before `asOf`, and not superseded by a correction DATED on or
 * before `asOf` (a record is superseded at most once, so its one link decides). `current` is
 * the global state; this is the state of the selected period's end, which may differ.
 */
export function isEffectiveAsOf(o: Pick<ObservationView, "observedOn" | "supersededBy">, asOf: string): boolean {
  return o.observedOn <= asOf && !(o.supersededBy !== null && o.supersededBy.observedOn <= asOf);
}
