/**
 * TEKA-V2-P02-A curriculum WIRE contracts: a curriculum release with versioned source citations,
 * objectives with grade applicability, evidence mode (O/P/X), four-stage month progression and
 * review state, and explicit prerequisite edges.
 *
 * Source documents are separate (src/server/v2/planning/source-documents.ts reads the preplaced
 * content/v2/foundations/cycle1-objectives.json and converts it to these shapes), as the Phase 3C
 * curriculum import separates docs/pedagogy files from its projection.
 *
 * Provenance is preserved verbatim: the review note, the applicability note and the entry note of
 * every objective are carried as exact text, and an entry note is NEVER parsed into prerequisite
 * ids. A prerequisite exists only as an explicit edge of a prerequisite set, with its basis.
 * Cross-record rules (reference integrity, duplicates, cycles, grade order) are checked by
 * src/server/v2/planning/curriculum.ts.
 */
import { z } from "zod";
import { academicYearId, duplicatesOf, isYearMonth, recordVersion, safeText, sha256Hex, slug, yearMonth } from "./common";
import { gradeCode } from "./grades";

export const CURRICULUM_RELEASE_SCHEMA = "teka-v2-curriculum-release/1" as const;
export const PREREQUISITE_SET_SCHEMA = "teka-v2-prerequisites/1" as const;

/* ------------------------------------------------------------------ codes */

/** Source key, e.g. "C1", "EVAR". */
export const sourceKey = z.string().max(16).regex(/^[A-Z][A-Z0-9]{0,15}$/, { message: "invalid_source_key" });
/** Family code: two or more dot-separated upper-case segments, e.g. "LAN.VOC", "C1.VIVRE". */
export const FAMILY_RE = /^[A-Z][A-Z0-9]*(?:\.[A-Z][A-Z0-9]*)+$/;
export const familyCode = z.string().max(32).regex(FAMILY_RE, { message: "invalid_family" });
/** Objective id "<family>.<grade>.<NN>", e.g. "LAN.VOC.PS.01" (the family/grade prefix is checked per record). */
export const OBJECTIVE_ID_RE = /^[A-Z][A-Z0-9]*(?:\.[A-Z][A-Z0-9]*){2,}\.\d{2}$/;
export const objectiveId = z.string().max(48).regex(OBJECTIVE_ID_RE, { message: "invalid_objective_id" });
export const releaseId = slug(64);
/** Free-form but bounded release version label, e.g. "fr-cycle1-2026-2027/v0.2-objectives-draft.1". */
export const releaseVersion = z.string().max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, { message: "invalid_release_version" });
/** Repository-relative content path (no traversal, no absolute path). */
export const contentPath = z
  .string()
  .max(160)
  .regex(/^content\/v2\/[a-z0-9_-]+(?:\/[a-z0-9_.-]+)*\.(?:json|csv)$/, { message: "invalid_content_path" })
  .refine((p) => !p.split("/").includes(".."), { message: "invalid_content_path" });

/* ------------------------------------------------------------------ evidence, stages, review */

/**
 * O: independent on-screen evidence of the stated construct (receptive choice, matching).
 * P: guided practice only (a model and adult guidance; practice evidence, never mastery).
 * X: off-screen, adult-observed real-world evidence; digital scoring unavailable.
 */
export const EVIDENCE_MODES = ["O", "P", "X"] as const;
export type EvidenceMode = (typeof EVIDENCE_MODES)[number];
export const evidenceMode = z.enum(EVIDENCE_MODES, { message: "invalid_evidence_mode" });
export const EVIDENCE_MODE_MEANING: Record<EvidenceMode, string> = {
  O: "independent_on_screen",
  P: "guided_practice_only",
  X: "off_screen_adult_observation",
};

export const STAGES = ["introduce", "practice", "consolidate", "revise"] as const;
export type Stage = (typeof STAGES)[number];

export const REVIEW_STATUSES = ["provisional_educator_pending", "educator_reviewed"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const reviewState = z.strictObject({ status: z.enum(REVIEW_STATUSES), note: safeText(200) });
export type ReviewState = z.infer<typeof reviewState>;

export const APPLICABILITY_KINDS = ["core", "preparatory"] as const;

/* ------------------------------------------------------------------ release and citations */

const httpsCitationUrl = z
  .string()
  .max(400)
  .refine(
    (v) => {
      try {
        const u = new URL(v);
        return u.protocol === "https:" && u.username === "" && u.password === "" && u.href === v;
      } catch {
        return false;
      }
    },
    { message: "invalid_citation_url" },
  );

/**
 * One primary source, cited EXACTLY as the source document states it. `citationVersion` is the
 * version of this citation record (raised whenever any cited field changes); an objective names
 * the key and version it was written against.
 */
export const sourceCitation = z
  .strictObject({
    key: sourceKey,
    citationVersion: recordVersion,
    url: httpsCitationUrl,
    pagination: safeText(120).optional(),
    anchor: safeText(300).optional(),
    sha256: sha256Hex.optional(),
  })
  .refine((c) => c.pagination !== undefined || c.anchor !== undefined, { message: "citation_needs_pagination_or_anchor" });
export type SourceCitation = z.infer<typeof sourceCitation>;

export const curriculumRelease = z
  .strictObject({
    schema: z.literal(CURRICULUM_RELEASE_SCHEMA),
    releaseId,
    /** Must equal the `version` of the objectives source document. */
    releaseVersion,
    academicYear: academicYearId,
    /** Months the progression may use, inclusive. */
    window: z.strictObject({ start: yearMonth, end: yearMonth }),
    status: z.enum(["provisional", "educator_reviewed"]),
    reviewNote: safeText(200),
    gradeCodes: z.array(gradeCode).min(1).max(32),
    monthPolicy: safeText(1000),
    sources: z.array(sourceCitation).min(1).max(32),
    documents: z.strictObject({ objectives: contentPath, prerequisites: contentPath }),
  })
  .superRefine((r, ctx) => {
    if (r.window.start > r.window.end) ctx.addIssue({ code: "custom", path: ["window"], message: "window_end_before_start" });
    for (const k of duplicatesOf(r.sources.map((s) => s.key))) ctx.addIssue({ code: "custom", path: ["sources"], message: `duplicate_source:${k}` });
    for (const g of duplicatesOf(r.gradeCodes)) ctx.addIssue({ code: "custom", path: ["gradeCodes"], message: `duplicate_grade:${g}` });
  });
export type CurriculumRelease = z.infer<typeof curriculumRelease>;

/* ------------------------------------------------------------------ objectives */

export const stageProgression = z
  .strictObject({ introduce: yearMonth, practice: yearMonth, consolidate: yearMonth, revise: yearMonth })
  .superRefine((p, ctx) => {
    // Non-decreasing: stages may share a month (source monthPolicy), never go backwards.
    for (let i = 1; i < STAGES.length; i++) {
      const prev = p[STAGES[i - 1]!];
      const cur = p[STAGES[i]!];
      if (isYearMonth(prev) && isYearMonth(cur) && cur < prev) ctx.addIssue({ code: "custom", path: [STAGES[i]!], message: "stage_month_regresses" });
    }
  });
export type StageProgression = z.infer<typeof stageProgression>;

export const curriculumObjective = z
  .strictObject({
    id: objectiveId,
    releaseId,
    family: familyCode,
    grade: gradeCode,
    developmentalBand: slug(32),
    /** kind is derived; note is the source text verbatim. */
    applicability: z.strictObject({ kind: z.enum(APPLICABILITY_KINDS), note: safeText(200) }),
    citation: z.strictObject({ sourceKey, citationVersion: recordVersion, anchor: safeText(300) }),
    statement: safeText(400),
    /** Verbatim entry-prerequisite NOTE. Never parsed into ids. */
    entryNote: safeText(300),
    /** Explicit prerequisite objective ids, from the prerequisite set only (sorted, unique). */
    prerequisiteIds: z.array(objectiveId).max(32),
    progression: stageProgression,
    evidence: z.strictObject({ mode: evidenceMode, limit: safeText(800), coverageGap: safeText(300) }),
    review: reviewState,
  })
  .superRefine((o, ctx) => {
    const prefix = `${o.family}.${o.grade}.`;
    if (!o.id.startsWith(prefix) || !/^\d{2}$/.test(o.id.slice(prefix.length))) ctx.addIssue({ code: "custom", path: ["id"], message: "id_family_grade_mismatch" });
    for (const d of duplicatesOf(o.prerequisiteIds)) ctx.addIssue({ code: "custom", path: ["prerequisiteIds"], message: `duplicate_prerequisite:${d}` });
    if (o.prerequisiteIds.includes(o.id)) ctx.addIssue({ code: "custom", path: ["prerequisiteIds"], message: "self_prerequisite" });
  });
export type CurriculumObjective = z.infer<typeof curriculumObjective>;

/* ------------------------------------------------------------------ prerequisite edges */

/**
 * entry_note_family_reference: the dependent's verbatim entry note names the prerequisite's family
 * code, both objectives are in the same grade, and the prerequisite is introduced in a strictly
 * earlier month. educator_assertion: stated by a reviewing educator (none seeded yet).
 */
export const PREREQUISITE_BASES = ["entry_note_family_reference", "educator_assertion"] as const;
export type PrerequisiteBasis = (typeof PREREQUISITE_BASES)[number];

export const prerequisiteEdge = z.strictObject({
  prerequisiteId: objectiveId,
  dependentId: objectiveId,
  basis: z.enum(PREREQUISITE_BASES),
  /** Exact quote of the dependent objective's entry note (the substantiation, kept as a note). */
  entryNote: safeText(300),
  review: reviewState,
});
export type PrerequisiteEdge = z.infer<typeof prerequisiteEdge>;

export const edgeKey = (e: { prerequisiteId: string; dependentId: string }) => `${e.prerequisiteId}->${e.dependentId}`;

export const prerequisiteSet = z
  .strictObject({
    schema: z.literal(PREREQUISITE_SET_SCHEMA),
    releaseId,
    version: recordVersion,
    rule: safeText(1200),
    edges: z.array(prerequisiteEdge).max(5000),
    /** Family references named by entry notes but NOT made edges, with the reason (transparency). */
    deferred: z
      .array(z.strictObject({ dependentFamily: familyCode, prerequisiteFamily: familyCode, grades: z.array(gradeCode).min(1).max(32), reason: safeText(300) }))
      .max(500),
  })
  .superRefine((s, ctx) => {
    for (const k of duplicatesOf(s.edges.map(edgeKey))) ctx.addIssue({ code: "custom", path: ["edges"], message: `duplicate_edge:${k}` });
    s.edges.forEach((e, i) => {
      if (e.prerequisiteId === e.dependentId) ctx.addIssue({ code: "custom", path: ["edges", i], message: `self_edge:${e.dependentId}` });
    });
  });
export type PrerequisiteSet = z.infer<typeof prerequisiteSet>;
