/**
 * January 2027 package validator (scripts/v2/month.ts, MONTHS.january). Mutations are made IN MEMORY on copies of
 * the committed files. The other months' own tests keep checking their configurations unchanged.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { answerPosition, answerPositionIssues, choiceOverlap, labelOrderIssue, labelRank, positionRunIssues, loadMonthInput, monthCandidate, monthDates, MONTHS, newArtManifestFor, parseMonthArgs, validateMonth, type MonthInput } from "../../scripts/v2/month";

const ROOT = path.resolve(import.meta.dirname, "../..");
const JAN = MONTHS.january;
const real = loadMonthInput(JAN, ROOT);
const FULL = { kind: "full" } as const;

type Candidate = z.infer<typeof monthCandidate>;
const read = (name: string): Candidate => monthCandidate.parse(JSON.parse(real.files.get(name)!));
function withFile(name: string, edit: (c: Candidate) => void): MonthInput {
  const c = read(name);
  edit(c);
  const files = new Map(real.files);
  files.set(name, JSON.stringify(c));
  return { ...real, files };
}
const issuesFor = (input: MonthInput, prefix: string) => validateMonth(JAN, input, FULL).issues.filter((i) => i.startsWith(prefix));

describe("January package", () => {
  it("accepts the committed month: 57 authored slots, no release", () => {
    const r = validateMonth(JAN, real, FULL);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(57);
    expect(r.counts.authored_valid).toBe(57);
    expect(r.release).toBe("none");
  });

  it("derives the 19 eligible January 2027 dates from the canonical calendar, across the year boundary", () => {
    const days = [5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29];
    expect(monthDates(JAN, real.ctx)).toEqual(days.map((d) => `2027-01-${String(d).padStart(2, "0")}`));
    // 1 and 4 January are statutory holidays; 2026 December dates never leak into January.
    expect(monthDates(JAN, real.ctx).some((d) => d === "2027-01-01" || d === "2027-01-04" || d.startsWith("2026-"))).toBe(false);
  });

  it("puts the four vacation weekdays in batch 1 and every later week in its own batch", () => {
    const r = validateMonth(JAN, real, { kind: "matrix" });
    const batchOf = new Map(r.slots.map((s) => [s.slot.slice(0, 10), s.batch]));
    expect(["2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"].map((d) => batchOf.get(d))).toEqual(["1", "1", "1", "1"]);
    expect(batchOf.get("2027-01-11")).toBe("2");
    expect(batchOf.get("2027-01-22")).toBe("3");
    expect(batchOf.get("2027-01-29")).toBe("4");
  });

  it("matrix mode checks the plan alone and refuses a gap, an approval claim and an unassigned objective", () => {
    expect(validateMonth(JAN, real, { kind: "matrix" }).issues).toEqual([]);
    const lines = real.coverage.trimEnd().split("\n");
    const gap = validateMonth(JAN, { ...real, coverage: lines.slice(0, -1).join("\n") + "\n" }, { kind: "matrix" });
    expect(gap.issues.some((i) => i.startsWith("matrix:missing_slot:2027-01-"))).toBe(true);
    const claim = validateMonth(JAN, { ...real, coverage: real.coverage.replace("\tplanned\t", "\tapproved\t") }, { kind: "matrix" });
    expect(claim.ok).toBe(false);
    const without = lines.filter((l) => !l.includes("MAT.MEAS.MS.01")).join("\n") + "\n";
    expect(validateMonth(JAN, { ...real, coverage: without }, { kind: "matrix" }).issues).toContain("matrix:january_objective_unassigned:MAT.MEAS.MS.01");
  });

  it("refuses a November lesson id and a November audio id", () => {
    const name = "2027-01-05/PS.json";
    expect(issuesFor(withFile(name, (c) => (c.lessonId = "LSN2-PS-1101")), "2027-01-05/PS:").join()).toContain("lesson_id_expected:LSN2-PS-0101");
    const bad = withFile(name, (c) => {
      for (const r of c.media.requests) if (r.kind === "audio") r.mediaId = r.mediaId.replace("MED2-JAN-V-", "MED2-NOV-V-");
    });
    expect(issuesFor(bad, "2027-01-05/PS:").join()).toContain("audio_id_not_january_grade");
  });

  it("refuses a lesson title or a scored item set already used in September to December", () => {
    const name = "2027-01-11/PS.json";
    const other = new Map(real.otherMonths ?? []);
    other.set("content/v2/december/2026-12-99/PS.json", real.files.get(name)!);
    const issues = issuesFor({ ...real, otherMonths: other }, "2027-01-11/PS:");
    expect(issues.some((i) => i.includes("title_used_in_other_month:content/v2/december/2026-12-99/PS.json"))).toBe(true);
    expect(issues.some((i) => i.includes("scored_item_set_used_in_other_month:"))).toBe(true);
    const keys = [...(real.otherMonths ?? new Map<string, string>()).keys()];
    for (const m of ["september", "october", "november", "december"]) expect(keys.some((k) => k.startsWith(`content/v2/${m}/`))).toBe(true);
  });

  it("refuses an earlier-month item that differs only by colour/layout, or by one distractor with the same question", () => {
    type Item = { key: string; promptFr: string; objectiveId: string; params: { choices?: { illustration: { mediaId: string } }[] } };
    type Doc = { fixture: { lesson: { titleFr: string; activities: Item[] } } };
    const name = "2027-01-11/GS.json";
    const fake = (edit: (item: Item) => void) => {
      const c = JSON.parse(real.files.get(name)!) as Doc;
      c.fixture.lesson.titleFr = "Autre titre";
      edit(c.fixture.lesson.activities.find((x) => x.key === "gs0111-2")!);
      const other = new Map(real.otherMonths ?? []);
      other.set("content/v2/december/2026-12-99/GS.json", JSON.stringify(c));
      return issuesFor({ ...real, otherMonths: other }, "2027-01-11/GS:");
    };
    const where = "gs0111-2:content/v2/december/2026-12-99/GS.json";
    const recoloured = fake((a) => {
      for (const ch of a.params.choices ?? []) ch.illustration.mediaId = ch.illustration.mediaId.replace("-GREEN", "-BLUE").replace("MED2-OCT-", "MED2-DEC-");
    });
    expect(recoloured).toContain(`2027-01-11/GS:scored_item_near_duplicate_of_other_month:${where}`);
    const swapped = fake((a) => {
      a.params.choices![0]!.illustration.mediaId = "MED2-OCT-ART-SHAPE-SQUARE-GREEN";
    });
    expect(swapped).toContain(`2027-01-11/GS:scored_item_one_choice_from_other_month:${where}`);
    const otherQuestion = fake((a) => {
      a.params.choices![0]!.illustration.mediaId = "MED2-OCT-ART-SHAPE-SQUARE-GREEN";
      a.promptFr = "Lequel roule sur la table ?";
      a.objectiveId = "MAT.SPACE.GS.99"; // another question AND another objective (round 2: same objective is caught)
    });
    expect(otherQuestion.some((i) => i.includes("scored_item_one_choice_from_other_month:gs0111-2"))).toBe(false);
  });

  it("catches a sort repeated with two items changed and a sense item reworded on the same objective (round 2)", () => {
    type Opt = { key: string; labelFr: string; illustration: { mediaId: string; version: number }; groupKey?: string };
    type Item = { key: string; kind: string; promptFr: string; objectiveId: string; params: { items?: Opt[]; choices?: Opt[] } };
    type Doc = { fixture: { lesson: { titleFr: string; activities: Item[] } } };
    const fakeFrom = (name: string, key: string, edit: (a: Item) => void) => {
      const c = JSON.parse(real.files.get(name)!) as Doc;
      c.fixture.lesson.titleFr = "Autre titre";
      edit(c.fixture.lesson.activities.find((x) => x.key === key)!);
      const other = new Map(real.otherMonths ?? []);
      other.set("content/v2/november/2026-11-99/X.json", JSON.stringify(c));
      return { ...real, otherMonths: other };
    };
    // a sort with the same groups and two of its four items replaced
    const sortName = "2027-01-27/GS.json";
    const sorted = fakeFrom(sortName, "gs0127-1", (a) => {
      a.params.items![1]!.illustration.mediaId = "MED2-NOV-ART-COLL-SHELL-6";
      a.params.items![2]!.illustration.mediaId = "MED2-NOV-ART-COLL-SHELL-8";
    });
    expect(issuesFor(sorted, "2027-01-27/GS:")).toContain("2027-01-27/GS:scored_sort_two_items_from_other_month:gs0127-1:content/v2/november/2026-11-99/X.json");
    // three items replaced: no longer the same sort
    const renewed = fakeFrom(sortName, "gs0127-1", (a) => {
      for (const i of [0, 1, 2]) a.params.items![i]!.illustration.mediaId = `MED2-NOV-ART-COLL-SHELL-${i + 5}`;
    });
    expect(issuesFor(renewed, "2027-01-27/GS:").some((i) => i.includes("scored_sort_two_items_from_other_month"))).toBe(false);
    // same objective, same answer, one distractor changed, prompt reworded: caught; a story objective is not
    const sense = fakeFrom("2027-01-26/MS.json", "ms0126-2", (a) => {
      a.params.choices![1]!.illustration.mediaId = "MED2-OCT-ART-PS-BODY-NOSE";
      a.promptFr = "Avec quoi caresses-tu le chat ?";
    });
    expect(issuesFor(sense, "2027-01-26/MS:").some((i) => i.includes("scored_item_one_choice_from_other_month:ms0126-2"))).toBe(true);
    const story = fakeFrom("2027-01-28/PS.json", "ps0128-1", (a) => {
      a.promptFr = "Qui chante dans une autre histoire ?";
    });
    expect(issuesFor(story, "2027-01-28/PS:").some((i) => i.includes("one_choice_from_other_month:ps0128-1"))).toBe(false);
  });

  it("refuses unbalanced answer positions and order labels that spell the answer order", () => {
    const at = (xs: number[]) => xs.map((x) => ({ n: 3, at: x }));
    expect(answerPositionIssues("PS", at([1, 2, 2, 1, 2, 2, 1, 2]))).toEqual([
      "PS:answer_position_unbalanced:3_choices:position_1:0%",
      "PS:answer_position_unbalanced:3_choices:position_3:63%",
    ]);
    expect(answerPositionIssues("PS", at([0, 1, 2, 0, 1, 2, 2, 1, 0]))).toEqual([]);
    expect(answerPositionIssues("PS", at([1, 2, 2]))).toEqual([]); // too few items to judge
    const seq = (labels: string[]) => ({ kind: "order_sequence", params: { items: labels.map((l, i) => ({ key: `k${i}`, labelFr: l })) } });
    expect(labelOrderIssue(seq(["ruban A", "ruban B", "ruban C"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["ruban C", "ruban B", "ruban A"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["ruban B", "ruban C", "ruban A"]))).toBeNull();
    expect(labelOrderIssue(seq(["première carte", "deuxième carte", "troisième carte"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["la poule", "le poussin", "l’œuf"]))).toBeNull();
    // the committed month: every grade balanced, no ordered labels
    expect(validateMonth(JAN, real, FULL).issues.filter((i) => i.includes("answer_position") || i.includes("labels_sort"))).toEqual([]);
  });

  it("closes the round-3 gaps: in-month repeats, 2-choice pairs, -ITEM variants, rank labels, all choosing kinds, runs", () => {
    type Opt = { key: string; labelFr: string; illustration: { mediaId: string; version: number }; groupKey?: string };
    type Item = { key: string; kind: string; promptFr: string; objectiveId: string; params: { items?: Opt[]; choices?: Opt[]; correctKey?: string } };
    type Doc = { fixture: { lesson: { activities: Item[] } } };
    // a January sort repeated three weeks later in the same grade: ms0128-2 gets ms0107-1's items (and their media
    // requests), with one item changed
    type Req = { mediaId: string; usedBy?: string[] };
    type Full = Doc & { media: { requests: Req[] } };
    const files = new Map(real.files);
    const early = JSON.parse(real.files.get("2027-01-07/MS.json")!) as Full;
    const late = JSON.parse(real.files.get("2027-01-28/MS.json")!) as Full;
    const src = early.fixture.lesson.activities.find((a) => a.key === "ms0107-1")!;
    const dst = late.fixture.lesson.activities.find((a) => a.key === "ms0128-2")!;
    const keep = dst.params.items!.find((i) => i.key === "oeuf")!;
    dst.params.items = [{ ...keep, groupKey: "un" }, ...src.params.items!.slice(1)];
    for (const r of late.media.requests) r.usedBy = (r.usedBy ?? []).filter((u) => !u.startsWith("MS:ms0128-2:item:") || u === "MS:ms0128-2:item:oeuf");
    late.media.requests = late.media.requests.filter((r) => !r.usedBy || r.usedBy.length > 0);
    for (const i of src.params.items!.slice(1)) {
      const r = early.media.requests.find((x) => x.mediaId === i.illustration.mediaId)!;
      late.media.requests.push({ ...r, usedBy: [`MS:ms0128-2:item:${i.key}`] });
    }
    files.set("2027-01-28/MS.json", JSON.stringify(late));
    const got = issuesFor({ ...real, files }, "2027-01-28/MS:");
    expect(got.filter((i) => i.includes("repeated_in_month"))).toEqual(["2027-01-28/MS:scored_sort_two_items_repeated_in_month:ms0128-2:2027-01-07/MS:ms0107-1"]);
    // the same two pictures with the answer swapped; a FISH-ITEM card is the FISH card
    const two = (a: string, b: string, k: string) => ({ kind: "listen_and_choose", promptFr: "x", params: { correctKey: k, choices: [a, b].map((m) => ({ key: m, labelFr: m, illustration: { mediaId: m, version: 1 } })) } });
    const before = two("MED2-P04-ART-BALL", "MED2-P04-ART-BOWL", "MED2-P04-ART-BOWL");
    const sets = [{ answer: "BOWL", refs: new Set(["BALL", "BOWL"]), words: new Set<string>(), objective: "", where: "nov" }];
    expect(choiceOverlap(two("MED2-P04-ART-BOWL", "MED2-P04-ART-BALL", "MED2-P04-ART-BALL"), sets)).toBe("nov");
    expect(choiceOverlap(two("MED2-P04-ART-BOWL", "MED2-P04-ART-CUP", "MED2-P04-ART-CUP"), sets)).toBeNull();
    expect(before.params.choices.length).toBe(2);
    const fish = { answer: "FISH", refs: new Set(["FISH", "DOG", "PINEAPPLE"]), words: new Set<string>(), objective: "LAN.PHON.MS.01", where: "dec" };
    const three = { kind: "listen_and_choose", promptFr: "Touche l’animal dont le nom fait deux claps.", objectiveId: "LAN.PHON.MS.01", params: { correctKey: "f", choices: [
      { key: "c", labelFr: "c", illustration: { mediaId: "MED2-PILOT-ART-CAT", version: 2 } },
      { key: "d", labelFr: "d", illustration: { mediaId: "MED2-P04-ART-B3-PS-DOG", version: 1 } },
      { key: "f", labelFr: "f", illustration: { mediaId: "MED2-P04-ART-B4-MS-FISH-ITEM", version: 1 } }] } };
    expect(choiceOverlap(three, [fish])).toBe("dec");
    // rank labels: size words, numbers compared as numbers, mixed prefixes, one swap (4+ items)
    const seq = (labels: string[]) => ({ kind: "order_sequence", params: { items: labels.map((l, i) => ({ key: `k${i}`, labelFr: l })) } });
    expect(labelOrderIssue(seq(["le ruban court", "le ruban moyen", "le ruban long"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["carte 8", "carte 9", "carte 10", "carte 11"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["ruban A", "bande B", "ruban C"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["ruban A", "ruban B", "ruban D", "ruban C"]))).toBe("labels_sort_into_answer_order");
    expect(labelOrderIssue(seq(["ruban C", "ruban A", "ruban D", "ruban B"]))).toBeNull();
    expect(labelRank("carte 10")! > labelRank("carte 9")!).toBe(true);
    // every choosing kind has a position; small counts and runs are judged
    const cmp = { kind: "compare_quantities", params: { target: "fewest", groups: [{ key: "a", quantity: 3 }, { key: "b", quantity: 2 }] } };
    const match = { kind: "match_equal_sets", params: { model: { quantity: 4 }, groups: [{ key: "a", quantity: 4 }, { key: "b", quantity: 3 }, { key: "c", quantity: 5 }] } };
    expect(answerPosition(cmp)).toEqual({ n: 2, at: 1 });
    expect(answerPosition(match)).toEqual({ n: 3, at: 0 });
    expect(answerPositionIssues("GS", [3, 3, 3, 3, 3].map((at) => ({ n: 4, at })))).toEqual(["GS:answer_position_unbalanced:4_choices:position_4:100%"]);
    expect(answerPositionIssues("GS", [0, 2, 3].map((at) => ({ n: 4, at })))).toEqual([]);
    expect(answerPositionIssues("PS", [0, 0, 0, 0, 0, 1, 1, 0].map((at) => ({ n: 2, at })))).toHaveLength(2);
    expect(positionRunIssues([{ key: "x1", ...cmp }, { key: "x2", ...two("A", "B", "B") }] as never)).toEqual(["answer_position_repeated_in_a_row:x1:x2"]);
    expect(positionRunIssues([{ key: "x1", ...match }, { key: "x2", ...cmp }] as never)).toEqual([]);
  });

  it("reuses earlier months' pictures and refuses a November id in the January manifest", () => {
    const m = newArtManifestFor(JAN).parse(JSON.parse(real.newArt!));
    const bad = { ...m, requests: [...m.requests, { ...m.requests[0]!, mediaId: "MED2-NOV-ART-DOTS-4" }] };
    expect(validateMonth(JAN, { ...real, newArt: JSON.stringify(bad) }, FULL).issues.some((i) => i.startsWith("new_art:requests."))).toBe(true);
    const usesNovember = [...real.files.values()].some((t) => typeof t === "string" && t.includes("MED2-NOV-ART-"));
    const noReuse = validateMonth(JAN, { ...real, reusedArt: [] }, FULL);
    expect(noReuse.issues.some((i) => i.includes("illustration_neither_library_nor_new_request:MED2-NOV-ART-"))).toBe(usesNovember);
  });

  it("is selectable from the CLI", () => {
    expect(parseMonthArgs(["january", "batch", "4"]).mode).toEqual({ kind: "batch", batch: 4 });
  });
});
