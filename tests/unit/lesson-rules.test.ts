/**
 * Phase 3E E1: the versioned lesson-validation rules (TK-PED-ADD-0001 v1,
 * docs/phase3e/CONSOLIDATION_OBSERVATION_ADDENDUM.md), pure parts only.
 *
 * - `teka-lesson-rules/2`: on a consolidation slot (trusted slot tags non-empty and all `review`)
 *   the 1-2 DISTINCT observation priorities are chosen among the slot's review ids; every other
 *   slot keeps observe-or-focus eligibility; every other rule is unchanged.
 * - `teka-lesson-rules/1` (the default) stays the accepted rule, kept as the historical negative
 *   control: it refuses exactly the 19 consolidation slots for canonical content.
 *
 * Every lesson below is a SYNTHETIC CONTRACT WITNESS built mechanically from the real sealed
 * projection (tests/fixtures/editorial/package.ts placeholders); none is a genuine lesson, an
 * authored monthly package, pedagogical evidence or an owner decision. "Canonical-shaped" means
 * only `contentOrigin: "canonical"` without the fixture labels, so the canonical branch of the
 * validator is exercised; nothing is imported or inserted anywhere. These pure in-memory witnesses
 * keep the non-title « [FICTIF] » placeholder texts of the fixture builder: they are pure-call
 * controls only, never imported as genuine content and never reused by a future rehearsal import
 * (which needs its own, separate synthetic builder). Migrations 0020 and 0021 are AUTHORED, NOT
 * APPLIED: this suite reads their text only; the SQL/Node agreement and the effective wiring are
 * real-PG (tests/integration/editorial-sql.test.ts and migrations.test.ts, prepared for Root's gate).
 *
 * Phase 3E A2: the editorial import selects rules/2 explicitly (service.ts + 0021); rules/1 stays
 * the default of validateLesson for the historical controls and the test-only seeder.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildProjection } from "@/server/curriculum/build";
import {
  isConsolidationSlot,
  LESSON_RULES_CONSOLIDATION,
  LESSON_RULES_LEGACY,
  lessonContent,
  validateLesson,
  type LessonContent,
  type SlotTag,
  type ValidateLessonOptions,
} from "@/shared/contracts/lesson";
import { syntheticLesson } from "../fixtures/editorial/package";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const sha = (p: string) => createHash("sha256").update(readFileSync(path.join(ROOT, p))).digest("hex");
const M = "src/server/db/migrations/";

const V1 = { rules: LESSON_RULES_LEGACY } as const;
const V2 = { rules: LESSON_RULES_CONSOLIDATION } as const;
const FIXTURE_MODE = { fixtureConsolidationFallback: true } as const;

const p = buildProjection({ competencies: read("docs/pedagogy/competencies.json"), calendar: read("docs/pedagogy/calendar_2026_2027.csv"), matrix: read("docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv") });
type Level = "PS" | "GS";
const slots: { level: Level; date: string }[] = p.lessonSlot.map((s) => ({ level: s.level, date: s.date }));
const tagsOf = (level: string, date: string): SlotTag[] =>
  p.lessonSlotTag.filter((t) => t.level === level && t.date === date).map((t) => ({ kind: t.kind, competencyId: t.competency_id, readinessCheck: t.readiness_check }));
const key = (s: { level: string; date: string }) => `${s.level}:${s.date}`;
const idsOf = (tags: readonly SlotTag[], kind: SlotTag["kind"]) => tags.filter((t) => t.kind === kind).map((t) => t.competencyId);

type Rec = { id: string; record_type: string; context_limited?: boolean; shared_rule_refs?: string[]; schedule?: { first_focus?: string | null } };
const records = new Map((JSON.parse(read("docs/pedagogy/competencies.json")) as { records: Rec[] }).records.map((r) => [r.id, r]));
const contextGuarded = (id: string) => records.get(id)!.context_limited === true || (records.get(id)!.shared_rule_refs ?? []).includes("SR-COLL");
const evar = (id: string) => (records.get(id)!.shared_rule_refs ?? []).includes("SR-EVAR");

/** Root's independently reproduced list (root-slot-source-analysis.json): 17 PS + 2 GS. */
const CONSOLIDATION_19 = [
  "GS:2026-09-01",
  "GS:2026-09-02",
  "PS:2026-09-21",
  "PS:2026-09-23",
  "PS:2026-09-28",
  "PS:2026-09-30",
  "PS:2027-05-06",
  "PS:2027-05-12",
  "PS:2027-06-02",
  "PS:2027-06-07",
  "PS:2027-06-09",
  "PS:2027-06-11",
  "PS:2027-06-14",
  "PS:2027-06-16",
  "PS:2027-06-17",
  "PS:2027-06-18",
  "PS:2027-06-23",
  "PS:2027-06-24",
  "PS:2027-07-02",
];

/**
 * A canonical-SHAPED synthetic contract witness (never a genuine lesson): the fictional
 * placeholder lesson with `contentOrigin: "canonical"`, no fixture notice and a neutral title.
 * `observe` overrides the observation priorities; a context-guarded id is watched as
 * home-preparatory evidence only (the addendum's safeguard; recording-time guard unchanged), the
 * builder's DEFAULT priority included (Root gate 02 item 7: test data only, no new rule).
 */
const scopeOf = (id: string) => (contextGuarded(id) ? ("home_preparatory" as const) : ("home" as const));
function witness(level: Level, date: string, observe?: readonly string[]): LessonContent {
  const { fixtureNotice: _notice, ...rest } = syntheticLesson(level, date, tagsOf(level, date));
  void _notice;
  const l: LessonContent = { ...rest, contentOrigin: "canonical", title: `Témoin de contrat synthétique ${level} ${date}` };
  l.observation = observe
    ? observe.map((id) => ({ competencyId: id, watchFor: "Témoin synthétique : indice d’observation.", evidenceScope: scopeOf(id) }))
    : l.observation.map((o) => ({ ...o, evidenceScope: scopeOf(o.competencyId) }));
  return l;
}
const fictional = (level: Level, date: string) => syntheticLesson(level, date, tagsOf(level, date));
const run = (l: LessonContent, opts?: ValidateLessonOptions) => validateLesson(l, tagsOf(l.level, l.date), opts);
const consolidation = slots.filter((s) => isConsolidationSlot(tagsOf(s.level, s.date)));
const others = slots.filter((s) => !isConsolidationSlot(tagsOf(s.level, s.date)));

describe("versioned lesson rules (TK-PED-ADD-0001 v1)", () => {
  it("the default is the accepted teka-lesson-rules/1; rules/2 is selected explicitly", () => {
    expect([LESSON_RULES_LEGACY, LESSON_RULES_CONSOLIDATION]).toEqual(["teka-lesson-rules/1", "teka-lesson-rules/2"]);
    for (const s of slots.slice(0, 40)) {
      const l = witness(s.level, s.date);
      expect(run(l)).toEqual(run(l, V1));
    }
  });
  it("an unknown version, or the fixture fallback combined with rules/2, is a programming error (never a silent loophole)", () => {
    const l = witness("PS", "2026-09-21");
    expect(() => run(l, { rules: "teka-lesson-rules/3" } as unknown as ValidateLessonOptions)).toThrow(/unknown lesson rules version/);
    expect(() => run(l, { rules: LESSON_RULES_CONSOLIDATION, fixtureConsolidationFallback: true } as unknown as ValidateLessonOptions)).toThrow(/rules\/1 only/);
    expect(() => run(l, { rules: LESSON_RULES_CONSOLIDATION, fixtureConsolidationFallback: false } as unknown as ValidateLessonOptions)).toThrow(/rules\/1 only/);
  });
  it("Phase 3E A2 explicit wiring: the editorial import (the ONLY validateLesson caller of the service) selects rules/2; no mode, caller or body chooses a version; the seeder keeps the legacy default", () => {
    // E1 (transitional) asserted the opposite: no caller used rules/2 and the service passed the rules/1 fixture flag.
    const service = read("src/server/editorial/service.ts");
    expect([...service.matchAll(/validateLesson\(/g)]).toHaveLength(1);
    expect(service).toContain("{ rules: LESSON_RULES_CONSOLIDATION }");
    expect(service).not.toMatch(/fixtureConsolidationFallback|editorialMode|LESSON_RULES_LEGACY|teka-lesson-rules\/1|body\.rules|lessonRules/);
    expect(read("src/shared/contracts/editorial.ts")).not.toMatch(/lessonRules|teka-lesson-rules/);
    expect(read("tests/fixtures/learning/seed.ts")).not.toMatch(/teka-lesson-rules|LESSON_RULES|lessonRules/);
  });
});

describe("all 426 accepted level / date slots (sealed projection)", () => {
  it("426 slots, 213 per level, every one with planned tags; exactly the 19 consolidation slots (17 PS, 2 GS) reproduced by Root", () => {
    expect(slots).toHaveLength(426);
    expect(slots.filter((s) => s.level === "PS")).toHaveLength(213);
    expect(slots.filter((s) => s.level === "GS")).toHaveLength(213);
    expect(new Set(slots.map(key)).size).toBe(426);
    expect(slots.every((s) => tagsOf(s.level, s.date).length > 0)).toBe(true);
    expect(consolidation.map(key).sort()).toEqual(CONSOLIDATION_19);
    expect(consolidation.filter((s) => s.level === "PS")).toHaveLength(17);
    // A consolidation slot has review tags only: no focus and no observe id at all.
    for (const s of consolidation) expect([key(s), idsOf(tagsOf(s.level, s.date), "focus").length + idsOf(tagsOf(s.level, s.date), "observe").length]).toEqual([key(s), 0]);
  });

  it("rules/2: every slot carries a valid canonical-shaped synthetic witness AND a valid fictional synthetic lesson (426 / 426, structurally authorable)", () => {
    let n = 0;
    for (const s of slots) {
      const w = witness(s.level, s.date);
      expect([key(s), lessonContent.safeParse(w).success, run(w, V2)]).toEqual([key(s), true, []]);
      expect([key(s), run(fictional(s.level, s.date), V2)]).toEqual([key(s), []]);
      n++;
    }
    expect(n).toBe(426);
  });

  it("rules/1 historical negative control: exactly the 19 canonical witnesses are refused, only for observation_not_planned; the fixture option never helps canonical content; the 407 others pass", () => {
    const refused = slots.filter((s) => run(witness(s.level, s.date)).length > 0);
    expect(refused.map(key).sort()).toEqual(CONSOLIDATION_19);
    for (const s of refused) {
      expect([key(s), run(witness(s.level, s.date))]).toEqual([key(s), ["observation_not_planned"]]);
      expect([key(s), run(witness(s.level, s.date), FIXTURE_MODE)]).toEqual([key(s), ["observation_not_planned"]]);
      // The Phase 3D fixture accommodation is unchanged: fictional content in fixture mode only.
      expect([key(s), run(fictional(s.level, s.date), FIXTURE_MODE), run(fictional(s.level, s.date))]).toEqual([key(s), [], ["observation_not_planned"]]);
    }
    expect(slots.length - refused.length).toBe(407);
  });

  it("rules/2 changes nothing on the 407 other slots: each eligible observe / focus id alone passes in both versions; a review id is refused in both", () => {
    let eligibleChecks = 0;
    let reviewChecks = 0;
    for (const s of others) {
      const tags = tagsOf(s.level, s.date);
      for (const id of [...idsOf(tags, "observe"), ...idsOf(tags, "focus")]) {
        const w = witness(s.level, s.date, [id]);
        expect([key(s), id, run(w, V1), run(w, V2)]).toEqual([key(s), id, [], []]);
        eligibleChecks++;
      }
      for (const id of idsOf(tags, "review")) {
        const w = witness(s.level, s.date, [id]);
        expect([key(s), id, run(w, V1), run(w, V2)]).toEqual([key(s), id, ["observation_not_planned"], ["observation_not_planned"]]);
        reviewChecks++;
      }
    }
    expect(eligibleChecks).toBeGreaterThanOrEqual(407);
    expect(reviewChecks).toBeGreaterThan(0);
  });

  it("rules/2 refuses 0, 3 and duplicate priorities on every kind of slot (cardinality is checked by the validator itself, not only by the Zod schema)", () => {
    for (const s of slots) {
      const tags = tagsOf(s.level, s.date);
      const pool = isConsolidationSlot(tags) ? idsOf(tags, "review") : [...idsOf(tags, "observe"), ...idsOf(tags, "focus")];
      const first = pool[0]!;
      expect([key(s), run(witness(s.level, s.date, []), V2)]).toEqual([key(s), ["observation_count"]]);
      expect([key(s), run(witness(s.level, s.date, [first, first]), V2)]).toEqual([key(s), ["observation_duplicate"]]);
      const three = [first, ...pool.slice(1, 3)];
      while (three.length < 3) three.push(first);
      expect(run(witness(s.level, s.date, three), V2)).toContain("observation_count");
    }
  });
});

describe("the 19 consolidation slots under teka-lesson-rules/2", () => {
  it("each review id alone and every DISTINCT pair of review ids is a valid priority set (canonical-shaped witnesses; GS readiness bridges included)", () => {
    let singles = 0;
    let pairs = 0;
    for (const s of consolidation) {
      const review = idsOf(tagsOf(s.level, s.date), "review");
      for (const id of review) {
        expect([key(s), id, run(witness(s.level, s.date, [id]), V2)]).toEqual([key(s), id, []]);
        singles++;
      }
      for (let i = 0; i < review.length; i++)
        for (let j = i + 1; j < review.length; j++) {
          expect([key(s), run(witness(s.level, s.date, [review[i]!, review[j]!]), V2)]).toEqual([key(s), []]);
          pairs++;
        }
    }
    expect(singles).toBe(consolidation.reduce((n, s) => n + idsOf(tagsOf(s.level, s.date), "review").length, 0));
    // 15 PS slots with 3 review ids, 2 PS slots with 2, GS 2026-09-01 with 2 and GS 2026-09-02 with 3.
    expect(singles).toBe(54);
    expect(pairs).toBe(51);
    // The GS slots observe readiness bridges (record type `bridge`), never a GS target.
    for (const s of consolidation.filter((x) => x.level === "GS")) {
      for (const t of tagsOf(s.level, s.date)) expect([t.competencyId, t.kind, t.readinessCheck, records.get(t.competencyId)!.record_type]).toEqual([t.competencyId, "review", true, "bridge"]);
    }
  });

  it("a priority outside the slot's own review ids is refused: another date's review id, another slot's focus or observe id", () => {
    for (const s of consolidation) {
      const own = new Set(idsOf(tagsOf(s.level, s.date), "review"));
      const sameLevel = slots.filter((x) => x.level === s.level && x.date !== s.date);
      const foreignReview = sameLevel.flatMap((x) => idsOf(tagsOf(x.level, x.date), "review")).find((id) => !own.has(id))!;
      const foreignFocus = sameLevel.flatMap((x) => [...idsOf(tagsOf(x.level, x.date), "focus"), ...idsOf(tagsOf(x.level, x.date), "observe")]).find((id) => !own.has(id))!;
      expect([key(s), run(witness(s.level, s.date, [foreignReview]), V2)]).toEqual([key(s), ["observation_not_planned"]]);
      expect([key(s), run(witness(s.level, s.date, [foreignFocus]), V2)]).toEqual([key(s), ["observation_not_planned"]]);
      expect([key(s), run(witness(s.level, s.date, [[...own][0]!, foreignFocus]), V2)]).toEqual([key(s), ["observation_not_planned"]]);
    }
  });

  it("eligibility comes from the TRUSTED slot tags, never from the document's own links (contrast with the rules/1 fixture fallback, which reads the links)", () => {
    const [level, date] = ["PS", "2026-09-21"] as const;
    const extra = idsOf(tagsOf("PS", "2026-09-23"), "review").find((id) => !idsOf(tagsOf(level, date), "review").includes(id))!;
    const tamper = (l: LessonContent): LessonContent => ({
      ...l,
      competencyLinks: { ...l.competencyLinks, review: [...l.competencyLinks.review, extra] },
      embeddedRevision: [...l.embeddedRevision, { competencyId: extra, minutes: 2, how: "Témoin synthétique." }],
      observation: [{ competencyId: extra, watchFor: "Témoin synthétique.", evidenceScope: "home" }],
    });
    const v2 = run(tamper(witness(level, date)), V2);
    expect(v2).toContain("matrix_links_not_exact");
    expect(v2).toContain("observation_not_planned");
    const legacyFixture = run(tamper(fictional(level, date)), FIXTURE_MODE);
    expect(legacyFixture).toContain("matrix_links_not_exact");
    expect(legacyFixture).not.toContain("observation_not_planned");
  });

  it("every other rule is unchanged on a consolidation slot: embedded revisits, readiness checks, matrix fidelity, PS guided time, canonical / fixture labels", () => {
    const ps = witness("PS", "2026-09-21");
    expect(run({ ...ps, embeddedRevision: ps.embeddedRevision.slice(1) }, V2)).toEqual(["embedded_revision_not_one_per_review"]);
    // Phase 3E Native05b (gate item 3): under rules/2 the canonical label rule is the reserved
    // BRACKETED marker (any case) or a fixture notice; an ordinary « FICTIF » in a title is allowed.
    // The rules/1 historical control keeps refusing any uppercase FICTIF (below, unchanged meaning).
    expect(run({ ...ps, title: "Leçon FICTIF" }, V2)).toEqual([]);
    expect(run({ ...ps, title: "[FICTIF] Leçon" }, V2)).toEqual(["canonical_fixture_label"]);
    expect(run({ ...ps, title: "Leçon [ fictif ]" }, V2)).toEqual(["canonical_fixture_label"]);
    expect(run({ ...ps, title: "Leçon FICTIF" }, { rules: "teka-lesson-rules/1" })).toContain("canonical_fixture_label");
    expect(run({ ...ps, fixtureNotice: "x" }, V2)).toEqual(["canonical_fixture_label"]);
    const longRitual = { ...ps, segments: ps.segments.map((x, i) => (i === 0 ? { ...x, minutes: 6 } : x)) };
    expect(run(longRitual, V2)).toContain("ps_guided_time_10_15");
    expect(run({ ...ps, competencyLinks: { ...ps.competencyLinks, review: ps.competencyLinks.review.slice(1) } }, V2)).toContain("matrix_links_not_exact");
    const gs = witness("GS", "2026-09-02");
    expect(run({ ...gs, competencyLinks: { ...gs.competencyLinks, readinessChecks: gs.competencyLinks.readinessChecks.slice(1) } }, V2)).toEqual(["readiness_checks_not_exact"]);
    // Fictional content keeps its labels under rules/2 too (same rule for every origin, labels unchanged).
    const f = fictional("PS", "2026-09-21");
    expect(run(f, V2)).toEqual([]);
    expect(run({ ...f, title: "Sans étiquette" }, V2)).toEqual(["fixture_title_label"]);
  });
});

/**
 * Root gate 03 (finding E-A-MULTIPLICITY, R92): the accepted rules already require EXACTLY one
 * record per id (matrix links per kind, readiness checks, embedded revisits, success-indicator
 * groups); the legacy set comparison let a duplicate through. Rules/2 enforces the multiplicity
 * (no new requirement); rules/1 keeps its historical set answer as the explicit control. Every
 * mutant is built WITHOUT mutating its witness (spread copies; checked), is accepted by the FULL
 * Zod contract first (so the refusal is the cross-field rule's own), and is a pure call.
 */
describe("exact one-per-id multiplicity under teka-lesson-rules/2 (Root gate 03, finding E-A-MULTIPLICITY)", () => {
  type Code = "matrix_links_not_exact" | "readiness_checks_not_exact" | "embedded_revision_not_one_per_review" | "success_indicators_not_one_per_focus";
  const zod = (l: LessonContent) => lessonContent.safeParse(l).success;
  /** Full Zod accepts the mutant; rules/2 answers exactly `v2`; rules/1 answers `v1` (default: as for the unmutated witness); the witness is unchanged and still valid. */
  const check = (label: string, base: LessonContent, change: (l: LessonContent) => LessonContent, v2: string[], v1: string[] = run(base, V1)) => {
    const before = JSON.stringify(base);
    const m = change(base);
    expect(m).not.toBe(base);
    expect([label, zod(m)]).toEqual([label, true]);
    expect([label, run(m, V2)]).toEqual([label, v2]);
    expect([label, run(m, V1)]).toEqual([label, v1]);
    expect([label, JSON.stringify(base) === before, run(base, V2)]).toEqual([label, true, []]);
  };
  const links = (l: LessonContent, k: "focus" | "review" | "observe", ids: string[]): LessonContent => ({ ...l, competencyLinks: { ...l.competencyLinks, [k]: ids } });
  const readiness = (l: LessonContent, ids: string[]): LessonContent => ({
    ...l,
    competencyLinks: { ...l.competencyLinks, readinessChecks: ids.map((id) => ({ competencyId: id, ifNotYetSeen: "Témoin synthétique : si pas encore vu." })) },
  });
  const revisits = (l: LessonContent, ids: string[]): LessonContent => ({ ...l, embeddedRevision: ids.map((id) => ({ competencyId: id, minutes: 2, how: "Témoin synthétique : révision intégrée." })) });
  const indicators = (l: LessonContent, ids: string[]): LessonContent => ({
    ...l,
    successIndicators: ids.map((id) => ({ competencyId: id, indicators: ["Témoin synthétique : indicateur 1.", "Témoin synthétique : indicateur 2."] })),
  });
  const dup = (xs: readonly string[]) => [...xs, xs[0]!];
  /** A same-level competency id that is NOT planned on this slot (any kind). */
  const foreignOf = (level: Level, date: string) => {
    const own = new Set(tagsOf(level, date).map((t) => t.competencyId));
    return p.lessonSlotTag.find((t) => t.level === level && !own.has(t.competency_id))!.competency_id;
  };
  const slotWith = (pred: (tags: SlotTag[]) => boolean) => slots.find((s) => pred(tagsOf(s.level, s.date)))!;

  it("Root's four probes, reproduced: each duplicate is accepted by the full Zod contract and by rules/1 (unchanged historical answer), and refused by rules/2 with exactly one existing code", () => {
    const ps1 = witness("PS", "2026-09-01");
    const ps21 = witness("PS", "2026-09-21");
    const gs2 = witness("GS", "2026-09-02");
    expect([ps1.competencyLinks.focus.length, ps21.competencyLinks.review.length, gs2.competencyLinks.readinessChecks.length].every((n) => n > 0)).toBe(true);
    // Unmutated legacy answers (Root probe receipt): [] for PS 09-01; observation_not_planned for the two consolidation slots.
    expect([run(ps1, V1), run(ps21, V1), run(gs2, V1)]).toEqual([[], ["observation_not_planned"], ["observation_not_planned"]]);
    check("duplicate success-indicator group", ps1, (l) => ({ ...l, successIndicators: [...l.successIndicators, l.successIndicators[0]!] }), ["success_indicators_not_one_per_focus"]);
    check("duplicate focus link", ps1, (l) => links(l, "focus", dup(l.competencyLinks.focus)), ["matrix_links_not_exact"]);
    check("duplicate embedded revisit", ps21, (l) => ({ ...l, embeddedRevision: [...l.embeddedRevision, l.embeddedRevision[0]!] }), ["embedded_revision_not_one_per_review"]);
    check("duplicate readiness check", gs2, (l) => ({ ...l, competencyLinks: { ...l.competencyLinks, readinessChecks: [...l.competencyLinks.readinessChecks, l.competencyLinks.readinessChecks[0]!] } }), [
      "readiness_checks_not_exact",
    ]);
  });

  it("all 426 slots: a duplicate in EVERY constrained structure the slot carries (links per kind, readiness checks, revisits, indicator groups) is refused by rules/2 alone, with exactly its code", () => {
    const n: Record<Code, number> = { matrix_links_not_exact: 0, readiness_checks_not_exact: 0, embedded_revision_not_one_per_review: 0, success_indicators_not_one_per_focus: 0 };
    for (const s of slots) {
      const w = witness(s.level, s.date);
      const cases: [string, Code, (l: LessonContent) => LessonContent][] = [];
      for (const k of ["focus", "review", "observe"] as const) if (w.competencyLinks[k].length > 0) cases.push([`${k} link`, "matrix_links_not_exact", (l) => links(l, k, dup(l.competencyLinks[k]))]);
      if (w.competencyLinks.readinessChecks.length > 0) cases.push(["readiness", "readiness_checks_not_exact", (l) => readiness(l, dup(l.competencyLinks.readinessChecks.map((r) => r.competencyId)))]);
      if (w.embeddedRevision.length > 0) cases.push(["revisit", "embedded_revision_not_one_per_review", (l) => revisits(l, dup(l.embeddedRevision.map((r) => r.competencyId)))]);
      if (w.successIndicators.length > 0) cases.push(["indicator group", "success_indicators_not_one_per_focus", (l) => indicators(l, dup(l.successIndicators.map((r) => r.competencyId)))]);
      expect([key(s), cases.length > 0]).toEqual([key(s), true]);
      for (const [label, code, change] of cases) {
        check(`${key(s)} duplicate ${label}`, w, change, [code]);
        n[code]++;
      }
    }
    // Every structure is exercised many times, on both levels and both kinds of slot.
    expect(Object.values(n).every((x) => x > 19)).toBe(true);
  });

  it("missing and wrong ids keep being refused by BOTH versions (the legacy set answer is preserved), ordinary / focus and consolidation / bridge slots", () => {
    const focusSlot = witness("PS", "2026-09-01");
    const f = foreignOf("PS", "2026-09-01");
    check("success group missing", focusSlot, (l) => indicators(l, l.successIndicators.slice(1).map((x) => x.competencyId)), ["success_indicators_not_one_per_focus"], ["success_indicators_not_one_per_focus"]);
    check("success group wrong id", focusSlot, (l) => indicators(l, [f, ...l.successIndicators.slice(1).map((x) => x.competencyId)]), ["success_indicators_not_one_per_focus"], ["success_indicators_not_one_per_focus"]);
    // A focus link removed / replaced: the matrix code, plus the legacy indicator-vs-links answer (unchanged).
    // Rules/1 also reads the observation membership from the document's links (its only focus id is
    // the observed one here); rules/2 reads the trusted tags (TK-PED-ADD-0001, unchanged by gate 03).
    const legacyFocus = ["matrix_links_not_exact", "success_indicators_not_one_per_focus", "observation_not_planned"];
    expect(focusSlot.competencyLinks.focus).toEqual([focusSlot.observation[0]!.competencyId]);
    check("focus link missing", focusSlot, (l) => links(l, "focus", l.competencyLinks.focus.slice(1)), ["matrix_links_not_exact", "success_indicators_not_one_per_focus"], legacyFocus);
    check("focus link wrong id", focusSlot, (l) => links(l, "focus", [f, ...l.competencyLinks.focus.slice(1)]), ["matrix_links_not_exact", "success_indicators_not_one_per_focus"], legacyFocus);
    const ps21 = witness("PS", "2026-09-21");
    const f21 = foreignOf("PS", "2026-09-21");
    const obs = ["observation_not_planned"];
    check("revisit missing", ps21, (l) => revisits(l, l.embeddedRevision.slice(1).map((x) => x.competencyId)), ["embedded_revision_not_one_per_review"], ["embedded_revision_not_one_per_review", ...obs]);
    check("revisit wrong id", ps21, (l) => revisits(l, [f21, ...l.embeddedRevision.slice(1).map((x) => x.competencyId)]), ["embedded_revision_not_one_per_review"], ["embedded_revision_not_one_per_review", ...obs]);
    const gs2 = witness("GS", "2026-09-02");
    const bridges = gs2.competencyLinks.readinessChecks.map((r) => r.competencyId);
    const otherBridge = p.lessonSlotTag.find((t) => t.level === "GS" && t.readiness_check && !bridges.includes(t.competency_id))!.competency_id;
    check("readiness missing", gs2, (l) => readiness(l, bridges.slice(1)), ["readiness_checks_not_exact"], ["readiness_checks_not_exact", ...obs]);
    check("readiness wrong id", gs2, (l) => readiness(l, [otherBridge, ...bridges.slice(1)]), ["readiness_checks_not_exact"], ["readiness_checks_not_exact", ...obs]);
    // An observe-id slot: an observe link removed / replaced (the observed priority stays a trusted observe id).
    const os = slotWith((tags) => idsOf(tags, "observe").length > 1);
    const [observed, unobserved] = idsOf(tagsOf(os.level, os.date), "observe");
    const ow = witness(os.level, os.date, [observed!]);
    expect(run(ow, V2)).toEqual([]);
    check("observe link missing", ow, (l) => links(l, "observe", l.competencyLinks.observe.filter((id) => id !== unobserved)), ["matrix_links_not_exact"], ["matrix_links_not_exact"]);
    check("observe link wrong id", ow, (l) => links(l, "observe", l.competencyLinks.observe.map((id) => (id === unobserved ? foreignOf(os.level, os.date) : id))), ["matrix_links_not_exact"], ["matrix_links_not_exact"]);
    check("observe link duplicate", ow, (l) => links(l, "observe", dup(l.competencyLinks.observe)), ["matrix_links_not_exact"]);
  });

  it("a duplicate that also makes the set wrong is reported ONCE per code (legacy set mismatch and multiplicity coincide)", () => {
    const fs = slotWith((tags) => idsOf(tags, "focus").length > 1 && !isConsolidationSlot(tags));
    const fw = witness(fs.level, fs.date);
    const [a] = fw.competencyLinks.focus;
    const n = fw.competencyLinks.focus.length;
    // [a, a, ...] in place of [a, b, ...]: same length, one id missing, one duplicated.
    const twice = [a!, a!, ...fw.competencyLinks.focus.slice(2)];
    expect(twice).toHaveLength(n);
    check("indicator groups [a, a]", fw, (l) => indicators(l, twice), ["success_indicators_not_one_per_focus"], ["success_indicators_not_one_per_focus"]);
    check("focus links [a, a]", fw, (l) => links(l, "focus", twice), ["matrix_links_not_exact", "success_indicators_not_one_per_focus"], ["matrix_links_not_exact", "success_indicators_not_one_per_focus"]);
    const ps21 = witness("PS", "2026-09-21");
    const r = ps21.embeddedRevision.map((x) => x.competencyId);
    check("revisits [a, a]", ps21, (l) => revisits(l, [r[0]!, r[0]!, ...r.slice(2)]), ["embedded_revision_not_one_per_review"], ["embedded_revision_not_one_per_review", "observation_not_planned"]);
    const gs2 = witness("GS", "2026-09-02");
    const b = gs2.competencyLinks.readinessChecks.map((x) => x.competencyId);
    check("readiness [a, a]", gs2, (l) => readiness(l, [b[0]!, b[0]!, ...b.slice(2)]), ["readiness_checks_not_exact"], ["readiness_checks_not_exact", "observation_not_planned"]);
    // Every code occurs at most once in every answer above (the check compares exact lists).
  });

  it("stays accepted: any ORDER of the one-per-id records, repeated service of a competency by DIFFERENT activities, and repeated prose inside one indicator group (unchanged policies)", () => {
    for (const [level, date] of [["PS", "2026-09-01"], ["PS", "2026-09-02"], ["PS", "2026-09-21"], ["GS", "2026-09-02"]] as const) {
      const w = witness(level, date);
      const before = JSON.stringify(w);
      const reversed: LessonContent = {
        ...w,
        competencyLinks: {
          focus: [...w.competencyLinks.focus].reverse(),
          review: [...w.competencyLinks.review].reverse(),
          observe: [...w.competencyLinks.observe].reverse(),
          readinessChecks: [...w.competencyLinks.readinessChecks].reverse(),
        },
        embeddedRevision: [...w.embeddedRevision].reverse(),
        successIndicators: [...w.successIndicators].reverse(),
      };
      expect([level, date, zod(reversed), run(reversed, V2), run(reversed, V1)]).toEqual([level, date, true, [], run(w, V1)]);
      // Every activity serves the first planned tag (repeated service across activities; set semantics, legacy).
      const t0 = tagsOf(level, date)[0]!;
      const everywhere: LessonContent = {
        ...w,
        activities: w.activities.map((a) =>
          a.competencies.some((c) => c.tagKind === t0.kind && c.competencyId === t0.competencyId) ? a : { ...a, competencies: [...a.competencies, { tagKind: t0.kind, competencyId: t0.competencyId }] },
        ),
      };
      expect(everywhere.activities.every((a) => a.competencies.some((c) => c.competencyId === t0.competencyId))).toBe(true);
      expect([level, date, zod(everywhere), run(everywhere, V2), run(everywhere, V1)]).toEqual([level, date, true, [], run(w, V1)]);
      expect(JSON.stringify(w)).toBe(before);
    }
    // The synthetic builder itself already serves a tag twice on GS 2026-09-01 (2 tags, 3 blocks): still valid.
    const gs1 = witness("GS", "2026-09-01");
    const served = gs1.activities.flatMap((a) => a.competencies.map((c) => `${c.tagKind}:${c.competencyId}`));
    expect(new Set(served).size).toBeLessThan(served.length);
    expect(run(gs1, V2)).toEqual([]);
    const ps1 = witness("PS", "2026-09-01");
    const prose: LessonContent = { ...ps1, successIndicators: ps1.successIndicators.map((g) => ({ ...g, indicators: ["Témoin synthétique : même indice.", "Témoin synthétique : même indice."] })) };
    expect([zod(prose), run(prose, V2)]).toEqual([true, []]);
  });
});

describe("policy safeguards bound to the accepted data (addendum §4)", () => {
  it("PS: every revisited target was introduced by a focus at least 10 days earlier; GS: readiness bridges with NO first focus (never 'already learned')", () => {
    for (const s of consolidation) {
      for (const id of idsOf(tagsOf(s.level, s.date), "review")) {
        const first = records.get(id)!.schedule?.first_focus ?? null;
        if (s.level === "PS") {
          expect([key(s), id, first !== null]).toEqual([key(s), id, true]);
          const days = (Date.parse(s.date) - Date.parse(first!)) / 86_400_000;
          expect([key(s), id, days >= 10]).toEqual([key(s), id, true]);
        } else {
          expect([key(s), id, first]).toEqual([key(s), id, null]);
        }
      }
    }
  });

  it("no consolidation slot consists only of context-guarded ids; exactly 7 PS dates carry one (home-preparatory only)", () => {
    const withGuard: string[] = [];
    for (const s of consolidation) {
      const review = idsOf(tagsOf(s.level, s.date), "review");
      expect([key(s), review.some((id) => !contextGuarded(id))]).toEqual([key(s), true]);
      if (review.some(contextGuarded)) withGuard.push(key(s));
    }
    expect(withGuard.sort()).toEqual(["PS:2026-09-28", "PS:2027-05-12", "PS:2027-06-07", "PS:2027-06-09", "PS:2027-06-11", "PS:2027-06-17", "PS:2027-06-24"]);
  });

  it("SR-EVAR references among the 19: exactly PS 2026-09-21 (TK-PS-VIV-COR-01) and PS 2027-06-09 (TK-PS-EVR-SOC-01)", () => {
    const refs = consolidation.flatMap((s) => idsOf(tagsOf(s.level, s.date), "review").filter(evar).map((id) => `${key(s)}:${id}`));
    expect(refs.sort()).toEqual(["PS:2026-09-21:TK-PS-VIV-COR-01", "PS:2027-06-09:TK-PS-EVR-SOC-01"]);
  });

  it("the recording-time context guard stays in force: a context-guarded observation is never 'demonstrated' without authentic evidence (frozen 0013 CHECK)", () => {
    expect(read(`${M}0013_observations.sql`)).toContain(
      `CONSTRAINT "observation_context_guard" CHECK (not ("observation"."context_guard" and "observation"."concept" = 'demonstrated') or "observation"."evidence_scope" = 'authentic')`,
    );
    expect(read(`${M}0020_editorial_lesson_rules_v2.sql`)).not.toMatch(/observation_context_guard|evidence_scope|evidenceScope/);
    expect(read(`${M}0021_editorial_lesson_rules_effective.sql`)).not.toMatch(/observation_context_guard|evidence_scope|evidenceScope/);
  });
});

describe("SQL mirror: forward migration 0020 (AUTHORED, NOT applied by this suite)", () => {
  const sql0020 = read(`${M}0020_editorial_lesson_rules_v2.sql`);
  const code = sql0020
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  const body = /CREATE FUNCTION public\.teka_editorial_lesson_issues\(c jsonb, crev text, lvl text, d date, rules text\) RETURNS text\[\]\s+LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS \$\$([\s\S]*?)\$\$;/.exec(code)?.[1] ?? "";

  it("the frozen history is untouched: 0018 / 0019 SQL and snapshots exact; the Root-reviewed 0020 SQL and snapshot exact; the 20 accepted journal entries exact; 0020 then 0021 appended", () => {
    expect([sha(`${M}0018_editorial_roles_and_functions.sql`), sha(`${M}0019_editorial_withdraw_record_variable.sql`), sha(`${M}meta/0019_snapshot.json`)]).toEqual([
      "abf1bfee1fa4726afc775ea0e3677aea36143599569aca558e3ddcaf86d8117c",
      "ad3fd91507fe60b8b2870649136e90195cab1cb5f540c1b8e42c712ffbfa35ec",
      "0e26bfdb6ba33ceba1028ba9d868b33bc7677713807f3c495e804a855b8e29e9",
    ]);
    // 0020 was NEVER applied (not even a rolled-back compile). Root gate 03 authorised correcting
    // its rules/2 helper in place (finding E-A-MULTIPLICITY); the gate-02-reviewed f934dd9e… text is
    // superseded and kept in the private audit only. This pin is the corrected text, which needs
    // Root's new exact review before any execution; any further edit needs another review.
    expect([sha(`${M}0020_editorial_lesson_rules_v2.sql`), sha(`${M}meta/0020_snapshot.json`)]).toEqual([
      "0e3deab4b76673e9026018953f16554fbfe205d2e8f147849c9f9556a2227445",
      "859c2fbc50ac1207f6b5471149eaf86d871e94d78f76bb305afaaa3130f5d84c",
    ]);
    const j = (JSON.parse(read(`${M}meta/_journal.json`)) as { version: string; dialect: string; entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] }).entries;
    // Phase 3E B/C/D appends the forward 0022 (canonical readiness, authored; pinned in
    // tests/unit/phase3e-canonical.test.ts), OVH S3 the forward 0023 (production purpose; pinned in
    // tests/unit/production-purpose.test.ts), V2 Phase 02 exactly one additive 0024 (separate V2 schema; pinned in
    // tests/unit/production-purpose.test.ts), V2 Phase 03 exactly one additive 0025_v2_pilot (separate schema
    // teka_v2_pilot). The 22-entry prefix below stays exact.
    expect(j).toHaveLength(34);
    expect(j[26]).toMatchObject({ idx: 26, tag: "0026_v2_release" });
    expect(j[27]).toMatchObject({ idx: 27, tag: "0027_v2_calendar_learning_days" });
    expect(j[28]).toMatchObject({ idx: 28, tag: "0028_v2_resume_and_history" });
    expect(j[29]).toMatchObject({ idx: 29, tag: "0029_v2_security_admin" });
    expect(j[30]).toMatchObject({ idx: 30, tag: "0030_v2_superadmin_console" });
    expect(j[31]).toMatchObject({ idx: 31, tag: "0031_v2_not_assessed" });
    expect(j[32]).toMatchObject({ idx: 32, tag: "0032_v2_pilot_programme" });
    expect(j[33]).toMatchObject({ idx: 33, tag: "0033_v2_programme_school_year" });
    expect(j[22]!.tag).toBe("0022_editorial_canonical_readiness");
    expect(j[23]!.tag).toBe("0023_production_purpose");
    expect(j[24]!.tag).toMatch(/^0024_[a-z0-9_]*v2[a-z0-9_]*$/);
    expect(j[24]!.tag).toBe("0024_v2_foundations");
    expect(j[25]).toMatchObject({ idx: 25, tag: "0025_v2_pilot" });
    expect(j.slice(0, 20).map((e) => [e.idx, e.version, e.when, e.tag, e.breakpoints])).toEqual([
      [0, "7", 1792970591053, "0000_foundation_schema", true],
      [1, "7", 1792970635058, "0001_security_invariants_and_grants", true],
      [2, "7", 1792972863522, "0002_auth_id_defaults_and_insert_guard", true],
      [3, "7", 1792991970390, "0003_children_enrollments_grants", true],
      [4, "7", 1792992008009, "0004_rls_context_and_policies", true],
      [5, "7", 1793011066410, "0005_invitations_and_membership_links", true],
      [6, "7", 1793011089296, "0006_invitation_rls_context_and_grants", true],
      [7, "7", 1793040650787, "0007_account_and_staff_mfa", true],
      [8, "7", 1793040651476, "0008_mfa_invariants_and_grants", true],
      [9, "7", 1793100667778, "0009_curriculum_projection", true],
      [10, "7", 1793100669227, "0010_curriculum_invariants_and_grants", true],
      [11, "7", 1793104426978, "0011_publication_and_sessions", true],
      [12, "7", 1793104470462, "0012_learning_rls_and_invariants", true],
      [13, "7", 1793118963047, "0013_observations", true],
      [14, "7", 1793118991827, "0014_observation_rls_and_invariants", true],
      [15, "7", 1793119628433, "0015_learning_reference_guards", true],
      [16, "7", 1793163213793, "0016_mail_outbox", true],
      [17, "7", 1793187941412, "0017_editorial_workflow", true],
      [18, "7", 1793187942766, "0018_editorial_roles_and_functions", true],
      [19, "7", 1793204840000, "0019_editorial_withdraw_record_variable", true],
    ]);
    // Gate 02 item 9: the unapplied 0020 entry states its actual authoring time, 2026-10-29T21:20Z (E1 wrote 23:20Z).
    expect(j[20]).toEqual({ idx: 20, version: "7", when: 1793308800000, tag: "0020_editorial_lesson_rules_v2", breakpoints: true });
    expect(new Date(j[20]!.when).toISOString()).toBe("2026-10-29T21:20:00.000Z");
    expect(j[21]).toEqual({ idx: 21, version: "7", when: j[21]!.when, tag: "0021_editorial_lesson_rules_effective", breakpoints: true });
    expect(j[20]!.when).toBeGreaterThan(j[19]!.when);
    expect(j[21]!.when).toBeGreaterThan(j[20]!.when);
  });

  it("its snapshot equals 0019's schema with a new id chained to 0019 (no schema change)", () => {
    const s19 = JSON.parse(read(`${M}meta/0019_snapshot.json`)) as Record<string, unknown>;
    const s20 = JSON.parse(read(`${M}meta/0020_snapshot.json`)) as Record<string, unknown>;
    expect({ ...s20, id: null, prevId: null }).toEqual({ ...s19, id: null, prevId: null });
    expect(s20.prevId).toBe(s19.id);
    expect(s20.id).not.toBe(s19.id);
  });

  it("creates ONLY the five-argument invoker overload (required rules argument, STABLE, pinned search_path) and replaces, alters or drops nothing", () => {
    expect(body.length).toBeGreaterThan(200);
    expect([...code.matchAll(/CREATE (OR REPLACE )?FUNCTION/g)]).toHaveLength(1);
    expect(code).toContain(
      "CREATE FUNCTION public.teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date, rules text) RETURNS text[]\nLANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$",
    );
    // Executable statements only (the self-check's RAISE messages name what they check).
    const statements = code
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("RAISE EXCEPTION"))
      .join("\n");
    expect(statements).not.toMatch(/OR REPLACE|SECURITY DEFINER|ALTER FUNCTION|ALTER TABLE|CREATE TABLE|DROP |SET (LOCAL )?ROLE|ON SCHEMA|CREATE ROLE|ALTER ROLE|DEFAULT/);
    // rules has no default: every existing four-argument call keeps binding to the frozen 0018 helper.
    expect(code).toMatch(/d date, rules text\) RETURNS text\[\]/);
    expect(code).toContain("REVOKE ALL ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) FROM PUBLIC;");
    expect(code).toContain("GRANT EXECUTE ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) TO teka_editor;");
    expect([...code.matchAll(/^GRANT /gm)]).toHaveLength(1);
    expect(code).not.toMatch(/TO teka_app|TO PUBLIC/);
    // The self-check: exact ACLs of both overloads, the 13-definer inventory, no runtime helper, no schema CREATE.
    for (const k of ["has_function_privilege('teka_app', v2, 'EXECUTE')", "has_function_privilege('teka_app', v1, 'EXECUTE')", "IF bad <> 2 THEN", "IF bad <> 13", "has_schema_privilege('teka_editor', 'public', 'CREATE')"]) {
      expect([k, code.includes(k)]).toEqual([k, true]);
    }
  });

  it("its body accepts only rules/2, keeps every legacy issue except the membership result, derives eligibility from the trusted lesson_slot_tag, and checks count and duplicates", () => {
    const flat = body.replace(/\s+/g, " ");
    for (const k of [
      "IF rules IS DISTINCT FROM 'teka-lesson-rules/2' THEN RETURN ARRAY['lesson_rules_version'];",
      "legacy := public.teka_editorial_lesson_issues(c, crev, lvl, d);",
      "IF 'schema_types' = ANY (legacy) THEN RETURN legacy;",
      "issues := pg_catalog.array_remove(legacy, 'observation_not_planned');",
      "FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d",
      "IF kinds = ARRAY['review']::text[] THEN",
      "AND t.kind = 'review'",
      "AND t.kind IN ('focus', 'observe')",
      "IF pg_catalog.cardinality(ids) NOT BETWEEN 1 AND 2 THEN issues := issues || 'observation_count'::text;",
      "issues := issues || 'observation_duplicate'::text;",
      "IF EXISTS (SELECT 1 FROM pg_catalog.unnest(ids) x WHERE NOT x = ANY (eligible)) THEN issues := issues || 'observation_not_planned'::text;",
    ]) {
      expect([k.slice(0, 60), flat.includes(k)]).toEqual([k.slice(0, 60), true]);
    }
    // No origin or database-name dependence: no fixture-only production exception. The observation
    // rule (from `kinds :=` on) never reads the document's links; since Root gate 03 the body reads
    // them ONLY in the multiplicity section, to compare them with the trusted tags.
    expect(body).not.toMatch(/contentOrigin|fictional_fixture|teka_is_disposable_database/);
    const kindsAt = body.indexOf("kinds :=");
    expect(kindsAt).toBeGreaterThan(0);
    expect(body.slice(kindsAt)).not.toMatch(/competencyLinks|links/);
    expect([...body.matchAll(/competencyLinks/g)]).toHaveLength(1);
    expect(body.indexOf("links := c->'competencyLinks';")).toBeGreaterThan(body.indexOf("issues := pg_catalog.array_remove(legacy, 'observation_not_planned');"));
    expect(body.indexOf("links := c->'competencyLinks';")).toBeLessThan(kindsAt);
    // No bare CASE inside a PL/pgSQL IF condition (finding R85, 0018 line 1361).
    expect(body).not.toMatch(/\bIF\s+CASE\b/);
  });

  it("Root gate 03: the body enforces exact one-per-id multiplicity against the TRUSTED tags (sorted multisets, the same four codes, each at most once); the served tags and the frozen helper keep set semantics", () => {
    const flat = body.replace(/\s+/g, " ");
    const slot = "FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d";
    for (const [code, trusted, doc] of [
      [
        "matrix_links_not_exact",
        `ARRAY(SELECT s.x FROM (SELECT t.kind || ':' || t.competency_id AS x ${slot}) s ORDER BY s.x COLLATE "C") IS DISTINCT FROM`,
        `ARRAY(SELECT s.x FROM (SELECT 'focus:' || e.v AS x FROM pg_catalog.jsonb_array_elements_text(links->'focus') AS e(v) UNION ALL SELECT 'review:' || e.v FROM pg_catalog.jsonb_array_elements_text(links->'review') AS e(v) UNION ALL SELECT 'observe:' || e.v FROM pg_catalog.jsonb_array_elements_text(links->'observe') AS e(v)) s ORDER BY s.x COLLATE "C") THEN`,
      ],
      [
        "readiness_checks_not_exact",
        `ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x ${slot} AND t.readiness_check) s ORDER BY s.x COLLATE "C") IS DISTINCT FROM`,
        `ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(links->'readinessChecks') r) s ORDER BY s.x COLLATE "C") THEN`,
      ],
      [
        "embedded_revision_not_one_per_review",
        `ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x ${slot} AND t.kind = 'review') s ORDER BY s.x COLLATE "C") IS DISTINCT FROM`,
        `ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(c->'embeddedRevision') r) s ORDER BY s.x COLLATE "C") THEN`,
      ],
      [
        "success_indicators_not_one_per_focus",
        `ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x ${slot} AND t.kind = 'focus') s ORDER BY s.x COLLATE "C") IS DISTINCT FROM`,
        `ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(c->'successIndicators') r) s ORDER BY s.x COLLATE "C") THEN`,
      ],
    ]) {
      const block = `IF NOT '${code}' = ANY (issues) AND ${trusted} ${doc} issues := issues || '${code}'::text; END IF;`;
      expect([code, flat.split(block).length - 1]).toEqual([code, 1]);
      // The code is appended ONLY by its guarded block: never twice (the legacy answer is kept as is).
      expect([code, flat.split(`issues := issues || '${code}'::text;`).length - 1]).toEqual([code, 1]);
    }
    // After the legacy answer and before the observation rule; the served tags are untouched.
    expect(flat.indexOf("IF NOT 'matrix_links_not_exact' = ANY (issues)")).toBeGreaterThan(flat.indexOf("issues := pg_catalog.array_remove(legacy, 'observation_not_planned');"));
    expect(flat.indexOf("IF NOT 'success_indicators_not_one_per_focus' = ANY (issues)")).toBeLessThan(flat.indexOf("kinds :="));
    expect(body).not.toMatch(/matrix_tags_not_served_exactly|'activities'|teka_editorial_same_set/);
    // The frozen four-argument helper keeps its set comparison (0018 hash pinned above).
    const sql0018 = read(`${M}0018_editorial_roles_and_functions.sql`);
    expect(sql0018).toContain("IF NOT public.teka_editorial_same_set(focus, ARRAY(SELECT r->>'competencyId' FROM pg_catalog.jsonb_array_elements(c->'successIndicators') r)) THEN");
  });

  it("the version literal and the issue codes agree between Node, SQL and the addendum", () => {
    expect(code).toContain(`'${LESSON_RULES_CONSOLIDATION}'`);
    const addendum = read("docs/phase3e/CONSOLIDATION_OBSERVATION_ADDENDUM.md");
    for (const k of ["TK-PED-ADD-0001", LESSON_RULES_CONSOLIDATION, LESSON_RULES_LEGACY, "observation_count", "observation_duplicate", "observation_not_planned", "lesson_rules_version"]) {
      expect([k, addendum.includes(k)]).toEqual([k, true]);
    }
    expect(read("src/shared/contracts/lesson.ts")).toMatch(/"observation_count"[\s\S]*"observation_duplicate"[\s\S]*"observation_not_planned"/);
  });
});

describe("effective policy: forward migration 0021 (Phase 3E A2; AUTHORED, NOT applied by this suite)", () => {
  const sql0018 = read(`${M}0018_editorial_roles_and_functions.sql`);
  const sql0021 = read(`${M}0021_editorial_lesson_rules_effective.sql`);
  const code = sql0021
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  /** One function's whole definition (header to closing `$$;`), as written in a migration file. */
  const definition = (text: string, head: string) => {
    const start = text.indexOf(head);
    if (start < 0 || text.indexOf(head, start + 1) >= 0) throw new Error(`expected exactly one ${head}`);
    const end = text.indexOf("\n$$;", start);
    return text.slice(start, end + 4);
  };
  /** Applies exact, single-occurrence replacements (each must match exactly once). */
  const apply = (text: string, deltas: [string, string][]) =>
    deltas.reduce((t, [from, to]) => {
      expect([from.slice(0, 50), t.split(from).length - 1]).toEqual([from.slice(0, 50), 1]);
      return t.replace(from, to);
    }, text);
  const frozenAndNew = (name: string, args: string) => {
    const old = definition(sql0018, `CREATE FUNCTION public.${name}(${args})`);
    const now = definition(sql0021, `CREATE OR REPLACE FUNCTION public.${name}(${args})`).replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION");
    return { old, now };
  };

  it("its snapshot equals 0020's schema with a new id chained to 0020 (no table, column, index or constraint change)", () => {
    const s20 = JSON.parse(read(`${M}meta/0020_snapshot.json`)) as Record<string, unknown>;
    const s21 = JSON.parse(read(`${M}meta/0021_snapshot.json`)) as Record<string, unknown>;
    expect({ ...s21, id: null, prevId: null }).toEqual({ ...s20, id: null, prevId: null });
    expect(s21.prevId).toBe(s20.id);
    expect(s21.id).not.toBe(s20.id);
  });

  it("statement inventory: 2 new invoker functions, 3 replaced functions, 1 trigger, the temporary schema privilege and SET ROLE of 0019, no other grant, role, table or definer", () => {
    const statements = code
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("RAISE EXCEPTION"))
      .join("\n");
    expect([...code.matchAll(/^CREATE FUNCTION public\.(\w+)\(/gm)].map((m) => m[1])).toEqual(["teka_editorial_manifest_rules", "teka_editorial_manifest_rules_guard"]);
    expect([...code.matchAll(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/gm)].map((m) => m[1])).toEqual([
      "teka_editorial_technical_report",
      "teka_editorial_import_revision",
      "teka_editorial_present",
    ]);
    expect([...code.matchAll(/^CREATE TRIGGER (\w+) BEFORE INSERT ON public\.package_revision FOR EACH ROW EXECUTE FUNCTION public\.teka_editorial_manifest_rules_guard\(\);$/gm)].map((m) => m[1])).toEqual([
      "package_revision_lesson_rules_guard",
    ]);
    expect([...code.matchAll(/^GRANT .*;$/gm)].map((m) => m[0])).toEqual([
      "GRANT EXECUTE ON FUNCTION public.teka_editorial_manifest_rules(jsonb) TO teka_editor;",
      "GRANT CREATE ON SCHEMA public TO teka_editor;",
    ]);
    expect([...code.matchAll(/^REVOKE .*;$/gm)].map((m) => m[0])).toEqual([
      "REVOKE ALL ON FUNCTION public.teka_editorial_manifest_rules(jsonb) FROM PUBLIC;",
      "REVOKE ALL ON FUNCTION public.teka_editorial_manifest_rules_guard() FROM PUBLIC;",
      "REVOKE CREATE ON SCHEMA public FROM teka_editor;",
    ]);
    // The 0019 mechanism: SET ROLE to the definers' owner for exactly the two definer statements, then back.
    const setRole = code.indexOf("SET LOCAL ROLE teka_editor;");
    const reset = code.indexOf("RESET ROLE;");
    expect([...code.matchAll(/SET LOCAL ROLE|RESET ROLE/g)]).toHaveLength(2);
    expect(code.indexOf("GRANT CREATE ON SCHEMA public TO teka_editor;")).toBeLessThan(setRole);
    expect(code.slice(setRole, reset).match(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)).toEqual([
      "CREATE OR REPLACE FUNCTION public.teka_editorial_import_revision",
      "CREATE OR REPLACE FUNCTION public.teka_editorial_present",
    ]);
    expect(code.indexOf("REVOKE CREATE ON SCHEMA public FROM teka_editor;")).toBeGreaterThan(reset);
    expect(code.indexOf("DO $$")).toBeGreaterThan(code.indexOf("REVOKE CREATE ON SCHEMA public FROM teka_editor;"));
    // Exactly the two replaced definers carry SECURITY DEFINER; nothing else is created, altered or dropped.
    expect([...statements.matchAll(/SECURITY DEFINER/g)]).toHaveLength(2);
    expect(statements).not.toMatch(/ALTER FUNCTION|ALTER TABLE|CREATE TABLE|DROP |CREATE ROLE|ALTER ROLE|ALTER DEFAULT|TO teka_app|TO PUBLIC|BYPASSRLS|SUPERUSER|teka_authz;/);
  });

  it("the technical report: the 0018 body plus EXACTLY the manifest policy (validator selection by the revision's own manifest, two stamped keys)", () => {
    const { old, now } = frozenAndNew("teka_editorial_technical_report", "rev uuid");
    expect(now).toBe(
      apply(old, [
        ["  asset_issues jsonb;\nBEGIN", "  asset_issues jsonb;\n  rules text;\nBEGIN"],
        ["WHERE r.id = rev;\n  SELECT coalesce", "WHERE r.id = rev;\n  rules := public.teka_editorial_manifest_rules(pr.manifest);\n  SELECT coalesce"],
        [
          "    FROM (SELECT l.level || ':' || l.lesson_date::text AS k, public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date) AS issues\n",
          "    FROM (SELECT l.level || ':' || l.lesson_date::text AS k,\n" +
            "                 CASE WHEN rules = 'teka-lesson-rules/2' THEN public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date, rules)\n" +
            "                      ELSE public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date) END AS issues\n",
        ],
        [
          "    'levels', pg_catalog.to_jsonb(pr.levels),\n",
          "    'levels', pg_catalog.to_jsonb(pr.levels),\n    'lessonRules', rules,\n    'lessonRulesSource', CASE WHEN pr.manifest ? 'lessonRules' THEN 'manifest' ELSE 'legacy_default' END,\n",
        ],
      ]),
    );
    expect(now).not.toMatch(/SECURITY DEFINER/);
  });

  it("the import: the 0018 body plus EXACTLY the constant teka-lesson-rules/2 (five-argument helper) and its manifest key; the canonical refusal and every other check unchanged", () => {
    const { old, now } = frozenAndNew("teka_editorial_import_revision", "p_package_id text, p_expected_latest integer, p_lessons jsonb, p_assets jsonb");
    expect(now).toBe(
      apply(old, [
        ["  declaration text;\nBEGIN", "  declaration text;\n  rules constant text := 'teka-lesson-rules/2';\nBEGIN"],
        ["(l->>'date')::date)) > 0", "(l->>'date')::date, rules)) > 0"],
        ["'levels', pg_catalog.to_jsonb(pkg.levels),\n", "'levels', pg_catalog.to_jsonb(pkg.levels), 'lessonRules', rules,\n"],
      ]),
    );
    expect(now).toContain("PERFORM public.teka_editorial_refuse('editorial_canonical_import_refused');");
    expect([...now.matchAll(/teka_editorial_lesson_issues\(/g)]).toHaveLength(1);
  });

  it("the presentation: the 0018 body plus EXACTLY the stamped policy of the exact stored manifest (explicit legacy fallback)", () => {
    const { old, now } = frozenAndNew("teka_editorial_present", "p_rev uuid, p_sha text");
    expect(now).toBe(
      apply(old, [
        ["  pid uuid;\nBEGIN", "  pid uuid;\n  rules text;\nBEGIN"],
        ["  evidence := public.teka_editorial_review_evidence(p_rev);\n", "  evidence := public.teka_editorial_review_evidence(p_rev);\n  rules := public.teka_editorial_manifest_rules(t.t_manifest);\n"],
        [
          "'manifestSha256', t.t_sha,\n",
          "'manifestSha256', t.t_sha,\n    'lessonRules', rules, 'lessonRulesSource', CASE WHEN t.t_manifest ? 'lessonRules' THEN 'manifest' ELSE 'legacy_default' END,\n",
        ],
      ]),
    );
  });

  it("the manifest policy fails closed: rules/2 only by the exact string, the legacy default only for a fictional manifest without the key, anything else 23514; the guard requires rules/2 for canonical content", () => {
    const helper = definition(sql0021, "CREATE FUNCTION public.teka_editorial_manifest_rules(m jsonb)").replace(/\s+/g, " ");
    for (const k of [
      "LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$",
      "IF m IS NULL OR pg_catalog.jsonb_typeof(m) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION",
      "IF NOT (m ? 'lessonRules') THEN",
      "IF m->>'contentOrigin' = 'fictional_fixture' THEN RETURN 'teka-lesson-rules/1'; END IF; RAISE EXCEPTION",
      "IF pg_catalog.jsonb_typeof(m->'lessonRules') = 'string' AND m->>'lessonRules' = 'teka-lesson-rules/2' THEN RETURN 'teka-lesson-rules/2'; END IF; RAISE EXCEPTION",
    ]) {
      expect([k.slice(0, 60), helper.includes(k)]).toEqual([k.slice(0, 60), true]);
    }
    expect([...helper.matchAll(/RETURN '/g)]).toHaveLength(2);
    expect([...helper.matchAll(/USING ERRCODE = '23514', CONSTRAINT = 'package_revision_lesson_rules'/g)]).toHaveLength(3);
    expect(helper).not.toMatch(/SECURITY DEFINER|teka_is_disposable_database|current_database/);
    const guard = definition(sql0021, "CREATE FUNCTION public.teka_editorial_manifest_rules_guard()").replace(/\s+/g, " ");
    expect(guard).toContain(
      "IF public.teka_editorial_manifest_rules(NEW.manifest) IS DISTINCT FROM 'teka-lesson-rules/2' AND NEW.content_origin IS DISTINCT FROM 'fictional_fixture' THEN RAISE EXCEPTION",
    );
    expect(guard).toContain("RETURN NEW;");
    expect(guard).not.toMatch(/SECURITY DEFINER/);
  });

  it("the self-check pins the replaced definers' owner / ACL, the import's single rules/2 call, the helpers' ACL, the trigger (BEFORE INSERT ROW = tgtype 7) and the unchanged 13-definer inventory", () => {
    const check = code.slice(code.indexOf("DO $$"));
    for (const k of [
      "IF current_user <> session_user THEN",
      "has_schema_privilege('teka_editor', 'public', 'CREATE')",
      "p.oid IN (imp, pre) AND pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor' AND p.prosecdef",
      "pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE');\n  IF bad <> 2 THEN",
      "rules constant text := ''teka-lesson-rules/2'';",
      "p.oid IN (rep, mr, v1, v2)",
      "IF bad <> 4 THEN",
      "g.tgtype = 7",
      "IF bad <> 5 THEN",
      "p.proname = 'teka_editorial_lesson_issues';\n  IF bad <> 2 THEN",
      "IF bad <> 13 OR",
    ]) {
      expect([k.slice(0, 60), check.includes(k)]).toEqual([k.slice(0, 60), true]);
    }
  });

  it("no lesson-schema, projection, evidence-scope or owner-entered change: the lesson schema stays teka-lesson/1 and nothing reads a client-chosen version", () => {
    expect(code).not.toMatch(/teka-lesson\/2|lesson_slot_tag t SET|UPDATE public\.|DELETE FROM|INSERT INTO public\.lesson_slot|p_rules|p_lesson_rules/);
    expect(read("src/shared/contracts/lesson.ts")).toContain('export const LESSON_SCHEMA = "teka-lesson/1" as const;');
  });
});
