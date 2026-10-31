/**
 * Phase 3C.2 lesson document contract (docs/pedagogy/DAILY_LESSON_SPECIFICATION.md §2, §3,
 * §4, §11): the shape of `lesson_revision.content`, used by the test-only fictional fixture
 * seeder (tests/fixtures/learning/) and by the Phase 3D.2 editorial import (src/server/editorial,
 * which also re-checks the same rules in SQL: migration 0018 teka_editorial_lesson_issues). The
 * editorial import accepts FICTIONAL fixtures only in Phase 3D (canonical imports are refused).
 *
 * `validateLesson` adds the cross-field rules a schema cannot express: exact matrix tags,
 * PS adult-guided time 10-15 min (rituals and story guidance included, inside the nominal
 * 45 min), GS 3-4 blocks with an optional Block 4 that REPLACES time, 1-2 observation
 * priorities, one embedded revisit per review id, and the fixture labelling (R9).
 *
 * Phase 3E E1: the rules are VERSIONED (`ValidateLessonOptions.rules`). The default stays the
 * accepted, legacy `teka-lesson-rules/1` (historical controls and the test-only seeder);
 * `teka-lesson-rules/2` (TK-PED-ADD-0001 v1, docs/phase3e/CONSOLIDATION_OBSERVATION_ADDENDUM.md)
 * changes the observation-priority rule and is selected explicitly. Mirrored in SQL by the
 * five-argument helper of migration 0020. Phase 3E A2: the editorial import selects rules/2
 * explicitly (src/server/editorial/service.ts; SQL migration 0021). Both migrations authored,
 * not applied. Root gate 03 (finding E-A-MULTIPLICITY, R92): rules/2 also ENFORCES the exact
 * one-per-id multiplicity the accepted rules already require (no new requirement; rules/1 keeps
 * its historical set comparison). The cross-field rules expect a document already parsed by
 * `lessonContent` (shape and cardinality limits are the schema's job).
 */
import { z } from "zod";
import { hasReservedMarker } from "./provenance";

export const LESSON_SCHEMA = "teka-lesson/1" as const;
export const FIXTURE_TITLE_PREFIX = "[FICTIF] ";
export const FIXTURE_NOTICE = "Leçon fictive de test — environnement local isolé, non approuvée par la propriétaire du contenu.";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const competencyId = z.string().regex(/^TK-(PS|GS|GSB)-[A-Z]{3}-[A-Z]{3}-[0-9]{2}$/);
const tagKind = z.enum(["focus", "review", "observe"]);

const dialogue = z.strictObject({ parentFr: text(300), expectedChild: text(300), recastFr: text(300) });

export const lessonActivity = z.strictObject({
  index: z.number().int().min(1).max(4),
  /** PS: micro_block (x2), play, story. GS: block (1-3, optional 4). */
  kind: z.enum(["micro_block", "play", "story", "block"]),
  title: text(120),
  minutes: z.number().int().min(1).max(45),
  optional: z.boolean(),
  adultGuided: z.boolean(),
  steps: z.array(text(400)).min(1).max(8),
  expectedChildAction: text(300),
  dialogue: z.array(dialogue).min(1).max(6),
  /** The planned tags this activity serves (one activity usually serves several). */
  competencies: z.array(z.strictObject({ tagKind, competencyId })).min(1).max(8),
});

/** Rituals, free play, movement breaks, rest and transitions: part of the 45 min, never a recordable activity. */
export const lessonSegment = z.strictObject({
  name: text(80),
  kind: z.enum(["ritual", "free_play", "movement", "rest", "transition"]),
  minutes: z.number().int().min(1).max(15),
  adultGuided: z.boolean(),
});

export const lessonContent = z.strictObject({
  schema: z.literal(LESSON_SCHEMA),
  lessonId: z.string().regex(/^TK-LSN-(PS|GS)-\d{4}-\d{2}-\d{2}$/),
  academicYear: z.literal("2026-2027"),
  level: z.enum(["PS", "GS"]),
  date: day,
  contentOrigin: z.enum(["canonical", "fictional_fixture"]),
  /** Required for (and only for) fictional fixtures: drives the future UI banner. */
  fixtureNotice: text(300).optional(),
  title: text(120),
  goals: z.array(z.strictObject({ fr: text(200), enParentNote: text(200).optional() })).min(1).max(3),
  childSentence: text(200),
  competencyLinks: z.strictObject({
    focus: z.array(competencyId),
    review: z.array(competencyId),
    observe: z.array(competencyId),
    readinessChecks: z.array(z.strictObject({ competencyId, ifNotYetSeen: text(300) })),
  }),
  entryCheck: text(300),
  successIndicators: z.array(z.strictObject({ competencyId, indicators: z.array(text(200)).min(2).max(3) })),
  materials: z.array(z.strictObject({ item: text(120), qty: text(40), safety: text(200) })).min(1).max(12),
  preparation: z.strictObject({ minutes: z.number().int().min(0).max(10), steps: z.array(text(300)).min(1).max(6) }),
  segments: z.array(lessonSegment).min(2).max(8),
  activities: z.array(lessonActivity).min(3).max(4),
  /** Optional, flagged parent-only English help (LANGUAGE_TRANSITION). */
  englishParentBridge: z.strictObject({ flagged: z.literal(true), text: text(400) }).nullable(),
  practice: text(300),
  embeddedRevision: z.array(z.strictObject({ competencyId, minutes: z.number().int().min(1).max(3), how: text(300) })),
  observation: z.array(z.strictObject({ competencyId, watchFor: text(300), evidenceScope: z.enum(["home", "home_preparatory", "authentic"]) })).min(1).max(2),
  difficultyVariants: z.strictObject({ easier: text(300), harder: text(300) }),
  printerFreeVariant: text(300),
  safety: z.array(text(300)).min(1).max(8),
  fatigueAndStop: text(400),
  screenUse: text(200),
  /** The screen guides the parent; the child is away from it. */
  screenAway: text(200),
  limitations: text(300),
  /**
   * Phase 3D.2 (optional): illustrations named by the SHA-256 of their raster bytes. Each one is
   * an asset of the same package revision (its immutable descriptor carries the French alt text
   * and the provenance; the manifest binds it); activityIndex null = the lesson as a whole.
   */
  illustrations: z
    .array(z.strictObject({ mediaSha256: z.string().regex(/^[0-9a-f]{64}$/), activityIndex: z.number().int().min(1).max(4).nullable() }))
    .max(4)
    .optional(),
});
export type LessonContent = z.infer<typeof lessonContent>;

export type SlotTag = { kind: "focus" | "review" | "observe"; competencyId: string; readinessCheck: boolean };

const key = (k: string, id: string) => `${k}:${id}`;

/** The accepted rules (DAILY_LESSON_SPECIFICATION §3 as accepted): the historical default. */
export const LESSON_RULES_LEGACY = "teka-lesson-rules/1" as const;
/** TK-PED-ADD-0001 v1: consolidation-session observation priorities (Phase 3E E1). */
export const LESSON_RULES_CONSOLIDATION = "teka-lesson-rules/2" as const;
export type LessonRules = typeof LESSON_RULES_LEGACY | typeof LESSON_RULES_CONSOLIDATION;

export type ValidateLessonOptions =
  | {
      /** Absent = `teka-lesson-rules/1` (the accepted rule; historical controls and the test-only seeder). */
      rules?: typeof LESSON_RULES_LEGACY;
      /**
       * Phase 3D.2, Root decision on finding D2-F1 (D2-CONSOLIDATION-CANONICAL-SCOPE): FICTIONAL
       * fixture content in the strictly disposable editorial fixture mode ONLY. A review-only
       * consolidation slot (19 of the 426 accepted matrix rows, 6 in 2026-09) may then observe one of
       * its review ids. It never applies to canonical content, and it is off by default: the
       * accepted §3 rule stays strict for real content. The actual policy of those slots is a
       * pre-authoring gate of the separately authorised real monthly lessons; this is no owner
       * decision and no pedagogical change. Mirrored in SQL (0018 teka_editorial_lesson_issues).
       * Legacy rules only: kept as the historical fixture control, never part of rules/2.
       */
      fixtureConsolidationFallback?: boolean;
    }
  | {
      /**
       * TK-PED-ADD-0001 v1. Only when the TRUSTED slot tags are non-empty and all `review`
       * (a consolidation session: no focus and no observe id), the 1-2 DISTINCT observation
       * priorities are chosen among that slot's review ids; every other slot keeps observe-or-focus
       * eligibility. Same rule for every content origin (no fixture-only exception). Root gate 03:
       * the one-per-id records (matrix links, readiness checks, embedded revisits, success-indicator
       * groups) are also checked with their multiplicity, under the same issue codes. Phase 3E
       * Native05b: canonical_fixture_label means the reserved BRACKETED [FICTIF] marker in the title
       * (or a fixture notice), not any uppercase FICTIF. Every other rule unchanged. Mirrored in SQL
       * (0020 teka_editorial_lesson_issues(..., rules), replaced by migration 0022 section 4k).
       */
      rules: typeof LESSON_RULES_CONSOLIDATION;
      fixtureConsolidationFallback?: never;
    };

/** A consolidation session: the trusted slot tags are non-empty and every one is a revisit. */
export function isConsolidationSlot(slotTags: readonly SlotTag[]): boolean {
  return slotTags.length > 0 && slotTags.every((t) => t.kind === "review");
}

/**
 * `teka-lesson-rules/2` observation priorities: 1-2, distinct, each eligible from the TRUSTED slot
 * tags (review ids on a consolidation slot; observe or focus ids on every other slot). Never
 * derived from the content's own links (those must equal the tags anyway: matrix_links_not_exact).
 */
function consolidationRulesObservationIssues(content: LessonContent, slotTags: readonly SlotTag[]): string[] {
  const out: string[] = [];
  const ids = content.observation.map((o) => o.competencyId);
  if (ids.length < 1 || ids.length > 2) out.push("observation_count");
  if (new Set(ids).size !== ids.length) out.push("observation_duplicate");
  const consolidation = isConsolidationSlot(slotTags);
  const eligible = new Set(slotTags.filter((t) => (consolidation ? t.kind === "review" : t.kind !== "review")).map((t) => t.competencyId));
  if (!ids.every((id) => eligible.has(id))) out.push("observation_not_planned");
  return out;
}

/** Cross-field rules of DAILY_LESSON_SPECIFICATION (returns stable issue codes; [] = valid). */
export function validateLesson(content: LessonContent, slotTags: readonly SlotTag[], opts: ValidateLessonOptions = {}): string[] {
  const rules: string = opts.rules ?? LESSON_RULES_LEGACY;
  if (rules !== LESSON_RULES_LEGACY && rules !== LESSON_RULES_CONSOLIDATION) throw new Error("validateLesson: unknown lesson rules version");
  if (rules === LESSON_RULES_CONSOLIDATION && opts.fixtureConsolidationFallback !== undefined) {
    throw new Error("validateLesson: the fixture consolidation fallback belongs to teka-lesson-rules/1 only");
  }
  const issues: string[] = [];
  const acts = content.activities;
  const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));
  // rules/2 (Root finding E-A-MULTIPLICITY, R92): the records the accepted rules already require
  // EXACTLY one per id (matrix links, readiness checks, embedded revisits, success-indicator
  // groups) are compared with their multiplicity, as sorted lists (order stays free). rules/1
  // keeps the historical set comparison (a duplicate passes it). The served tags stay a set in
  // both versions: one competency may be served by several activities.
  const exact = rules === LESSON_RULES_CONSOLIDATION;
  const sameMultiset = (a: readonly string[], b: readonly string[]) => {
    const x = [...a].sort();
    const y = [...b].sort();
    return x.length === y.length && x.every((v, i) => v === y[i]);
  };
  const trusted = (kind: SlotTag["kind"]) => slotTags.filter((t) => t.kind === kind).map((t) => t.competencyId);
  // Matrix fidelity (§1 rule 2): the links are EXACTLY the slot's tags.
  const tagKeys = slotTags.map((t) => key(t.kind, t.competencyId));
  const linkedKeys = [
    ...content.competencyLinks.focus.map((id) => key("focus", id)),
    ...content.competencyLinks.review.map((id) => key("review", id)),
    ...content.competencyLinks.observe.map((id) => key("observe", id)),
  ];
  const served = new Set(acts.flatMap((a) => a.competencies.map((c) => key(c.tagKind, c.competencyId))));
  if (!same(new Set(tagKeys), new Set(linkedKeys)) || (exact && !sameMultiset(tagKeys, linkedKeys))) issues.push("matrix_links_not_exact");
  if (!same(new Set(tagKeys), served)) issues.push("matrix_tags_not_served_exactly");
  const readiness = slotTags.filter((t) => t.readinessCheck).map((t) => t.competencyId);
  const readinessIds = content.competencyLinks.readinessChecks.map((r) => r.competencyId);
  if (!same(new Set(readiness), new Set(readinessIds)) || (exact && !sameMultiset(readiness, readinessIds))) issues.push("readiness_checks_not_exact");
  // The legacy set comparison reads the document's own review / focus links; the rules/2
  // multiplicity check reads the TRUSTED review / focus tags (one record per trusted id).
  const revisits = content.embeddedRevision.map((r) => r.competencyId);
  if (!same(new Set(content.competencyLinks.review), new Set(revisits)) || (exact && !sameMultiset(trusted("review"), revisits))) issues.push("embedded_revision_not_one_per_review");
  const indicatorGroups = content.successIndicators.map((s) => s.competencyId);
  if (!same(new Set(content.competencyLinks.focus), new Set(indicatorGroups)) || (exact && !sameMultiset(trusted("focus"), indicatorGroups))) issues.push("success_indicators_not_one_per_focus");
  if (rules === LESSON_RULES_CONSOLIDATION) {
    // TK-PED-ADD-0001 v1 (rules/2): see ValidateLessonOptions.
    issues.push(...consolidationRulesObservationIssues(content, slotTags));
  } else {
    // §3 (accepted, strict): 1-2 observation priorities among the observe ids or a focus id. The
    // fixture-only consolidation fallback: see ValidateLessonOptions.
    const fallback =
      opts.fixtureConsolidationFallback === true && content.contentOrigin === "fictional_fixture" && slotTags.length > 0 && slotTags.every((t) => t.kind === "review");
    const observable = new Set(fallback ? content.competencyLinks.review : [...content.competencyLinks.observe, ...content.competencyLinks.focus]);
    if (!content.observation.every((o) => observable.has(o.competencyId))) issues.push("observation_not_planned");
  }
  // Activities: 1..n in order, level shape.
  if (!acts.every((a, i) => a.index === i + 1)) issues.push("activity_order");
  const total = content.segments.reduce((s, x) => s + x.minutes, 0) + acts.reduce((s, a) => s + a.minutes, 0);
  if (total > 45 || total < 40) issues.push("nominal_budget_not_about_45");
  if (content.level === "PS") {
    const kinds = acts.map((a) => a.kind).join(",");
    if (kinds !== "micro_block,micro_block,play,story") issues.push("ps_activity_shape");
    if (acts.some((a) => a.optional)) issues.push("ps_no_optional_activity");
    // §2: ALL adult guidance (rituals + micro-blocks + story) totals 10-15 min.
    const guided = content.segments.filter((s) => s.adultGuided).reduce((s, x) => s + x.minutes, 0) + acts.filter((a) => a.adultGuided).reduce((s, a) => s + a.minutes, 0);
    if (guided < 10 || guided > 15) issues.push("ps_guided_time_10_15");
    if (acts.some((a) => (a.kind === "micro_block" || a.kind === "story") && (a.minutes < 3 || a.minutes > 4))) issues.push("ps_guided_block_3_4");
    if (acts.some((a) => a.kind === "play" && (a.minutes < 8 || a.minutes > 14))) issues.push("ps_play_8_14");
  } else {
    if (acts.some((a) => a.kind !== "block")) issues.push("gs_activity_shape");
    if (acts.slice(0, 3).some((a) => a.optional)) issues.push("gs_blocks_1_3_required");
    const b4 = acts[3];
    if (b4 && (!b4.optional || b4.minutes < 5 || b4.minutes > 6)) issues.push("gs_block4_optional_5_6");
    // Block 4 replaces time: the four blocks together stay within ~28 min.
    if (acts.reduce((s, a) => s + a.minutes, 0) > 28) issues.push("gs_blocks_budget_28");
    if (acts.slice(0, 3).some((a) => a.minutes < 5 || a.minutes > 10)) issues.push("gs_block_5_10");
  }
  // Provenance (R9): data-level fixture label. Canonical content: rules/1 keeps its historical
  // refusal of ANY uppercase FICTIF in the title; rules/2 (Phase 3E, migration 0022 four-k) refuses
  // only the reserved BRACKETED marker (any case, inner spaces) or a fixture notice, so an
  // ordinary French word such as « FICTIF » in a capitalised title stays allowed.
  if (content.contentOrigin === "fictional_fixture") {
    if (!content.title.startsWith(FIXTURE_TITLE_PREFIX)) issues.push("fixture_title_label");
    if (!content.fixtureNotice) issues.push("fixture_notice_missing");
  } else if ((exact ? hasReservedMarker(content.title, true) : content.title.includes("FICTIF")) || content.fixtureNotice !== undefined) {
    issues.push("canonical_fixture_label");
  }
  if (content.lessonId !== `TK-LSN-${content.level}-${content.date}`) issues.push("lesson_id");
  // Phase 3D.2: an illustration targets an existing activity at most once per (media, place).
  const ill = content.illustrations ?? [];
  if (ill.some((x) => x.activityIndex !== null && x.activityIndex > acts.length) || new Set(ill.map((x) => `${x.mediaSha256}:${x.activityIndex ?? 0}`)).size !== ill.length) issues.push("illustrations");
  return issues;
}
