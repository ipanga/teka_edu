/**
 * October 2026 package validator (scripts/v2/month.ts, MONTHS.october). Mutations are made IN MEMORY on copies of the
 * committed files. December's own tests (v2-december.test.ts) keep checking the December configuration unchanged.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  loadMonthInput,
  monthCandidate,
  monthDates,
  MONTHS,
  newArtManifestFor,
  otherMonthsFrom,
  parseMonthArgs,
  scoredItemSignature,
  validateMonth,
  type MonthInput,
} from "../../scripts/v2/month";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OCT = MONTHS.october;
const real = loadMonthInput(OCT, ROOT);
const FULL = { kind: "full" } as const;

type Candidate = z.infer<typeof monthCandidate>;
const read = (name: string): Candidate => monthCandidate.parse(JSON.parse(real.files.get(name)!));
function withFile(name: string, edit: (c: Candidate) => void, extra: Partial<MonthInput> = {}): MonthInput {
  const c = read(name);
  edit(c);
  const files = new Map(real.files);
  files.set(name, JSON.stringify(c));
  return { ...real, files, ...extra };
}
const issuesFor = (input: MonthInput, prefix: string) => validateMonth(OCT, input, FULL).issues.filter((i) => i.startsWith(prefix));

describe("October package", () => {
  it("accepts the committed month: 66 authored slots, no release", () => {
    const r = validateMonth(OCT, real, FULL);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(66);
    expect(r.counts.authored_valid).toBe(66);
    expect(r.release).toBe("none");
  });

  it("derives the 22 eligible October dates from the canonical calendar", () => {
    const days = [1, 2, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30];
    expect(monthDates(OCT, real.ctx)).toEqual(days.map((d) => `2026-10-${String(d).padStart(2, "0")}`));
  });

  it("matrix mode checks the plan alone and refuses a gap and an approval claim", () => {
    expect(validateMonth(OCT, real, { kind: "matrix" }).issues).toEqual([]);
    const lines = real.coverage.trimEnd().split("\n");
    const gap = validateMonth(OCT, { ...real, coverage: lines.slice(0, -1).join("\n") + "\n" }, { kind: "matrix" });
    expect(gap.issues.some((i) => i.startsWith("matrix:missing_slot:2026-10-"))).toBe(true);
    const claim = validateMonth(OCT, { ...real, coverage: real.coverage.replace("\tplanned\t", "\tapproved\t") }, { kind: "matrix" });
    expect(claim.ok).toBe(false);
  });

  it("refuses an unassigned October objective", () => {
    const lines = real.coverage.trimEnd().split("\n");
    const without = lines.filter((l) => !l.includes("VIV.BODY.PS.01")).join("\n") + "\n";
    const r = validateMonth(OCT, { ...real, coverage: without }, { kind: "matrix" });
    expect(r.issues).toContain("matrix:october_objective_unassigned:VIV.BODY.PS.01");
  });

  it("refuses a December lesson id and a December audio id", () => {
    const name = "2026-10-01/PS.json";
    expect(issuesFor(withFile(name, (c) => (c.lessonId = "LSN2-PS-1201")), "2026-10-01/PS:").join()).toContain("lesson_id_expected:LSN2-PS-1001");
    const bad = withFile(name, (c) => {
      for (const r of c.media.requests) if (r.kind === "audio") r.mediaId = r.mediaId.replace("MED2-OCT-V-", "MED2-DEC-V-");
    });
    expect(issuesFor(bad, "2026-10-01/PS:").join()).toContain("audio_id_not_october_grade");
  });

  it("refuses a lesson title or a scored item set already used in another month", () => {
    const name = "2026-10-01/PS.json";
    const other = new Map(real.otherMonths ?? []);
    other.set("content/v2/september/2026-09-99/PS.json", real.files.get(name)!);
    const issues = issuesFor({ ...real, otherMonths: other }, "2026-10-01/PS:");
    expect(issues.some((i) => i.includes("title_used_in_other_month:content/v2/september/2026-09-99/PS.json"))).toBe(true);
    expect(issues.some((i) => i.includes("scored_item_set_used_in_other_month:ps1001-"))).toBe(true);
  });

  it("refuses the same scored item set twice in October", () => {
    const files = new Map(real.files);
    const copy = read("2026-10-01/PS.json");
    // Same activities under another slot: the duplicate is reported on the later slot.
    const target = read("2026-10-28/PS.json");
    type Lesson = { activities: { key: string; objectiveId: string }[] };
    const from = copy.fixture.lesson as Lesson;
    (target.fixture.lesson as Lesson).activities = from.activities.map((a, i) => ({ ...a, key: `ps1028-${i + 1}`, objectiveId: "LAN.VOC.PS.01" }));
    files.set("2026-10-28/PS.json", JSON.stringify(target));
    const issues = validateMonth(OCT, { ...real, files }, FULL).issues.filter((i) => i.startsWith("2026-10-28/PS:"));
    expect(issues.length).toBeGreaterThan(0);
  });

  it("the item signature ignores order and labels but not the right answer", () => {
    const ref = (m: string) => ({ mediaId: m, version: 1 });
    const a = { kind: "listen_and_choose", params: { correctKey: "x", choices: [{ key: "x", illustration: ref("MED2-A") }, { key: "y", illustration: ref("MED2-B") }] } };
    const b = { kind: "listen_and_choose", params: { correctKey: "x", choices: [{ key: "y", illustration: ref("MED2-B") }, { key: "x", illustration: ref("MED2-A") }] } };
    const c = { kind: "listen_and_choose", params: { correctKey: "y", choices: [{ key: "x", illustration: ref("MED2-A") }, { key: "y", illustration: ref("MED2-B") }] } };
    expect(scoredItemSignature(a)).toBe(scoredItemSignature(b));
    expect(scoredItemSignature(a)).not.toBe(scoredItemSignature(c));
    expect(scoredItemSignature({ kind: "guided_practice", params: {} })).toBeNull();
    expect(otherMonthsFrom(new Map([["x.json", JSON.stringify({ fixture: { lesson: { titleFr: "T", activities: [a] } } })]])).titles.get("T")).toBe("x.json");
  });

  it("accepts reused December pictures and refuses a December id in the October manifest", () => {
    const m = newArtManifestFor(OCT).parse(JSON.parse(real.newArt!));
    const bad = { ...m, requests: [...m.requests, { ...m.requests[0]!, mediaId: "MED2-DEC-ART-SHAPE-CIRCLE-BLUE" }] };
    expect(validateMonth(OCT, { ...real, newArt: JSON.stringify(bad) }, FULL).issues.some((i) => i.startsWith("new_art:requests."))).toBe(true);
    const noDecember = validateMonth(OCT, { ...real, reusedArt: [] }, FULL);
    const usesDecember = [...real.files.values()].some((t) => typeof t === "string" && t.includes("MED2-DEC-ART-"));
    expect(noDecember.issues.some((i) => i.includes("illustration_neither_library_nor_new_request:MED2-DEC-ART-"))).toBe(usesDecember);
  });
});

describe("month CLI arguments", () => {
  it("parses a month and a mode", () => {
    expect(parseMonthArgs(["october", "batch", "2", "--json"])).toEqual({ month: "october", mode: { kind: "batch", batch: 2 }, json: true });
    expect(parseMonthArgs(["december", "full"]).mode).toEqual({ kind: "full" });
    expect(() => parseMonthArgs(["february", "full"])).toThrow();
  });
});
