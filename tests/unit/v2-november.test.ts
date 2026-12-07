/**
 * November 2026 package validator (scripts/v2/month.ts, MONTHS.november). Mutations are made IN MEMORY on copies of
 * the committed files. October's and December's own tests keep checking their configurations unchanged.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { loadMonthInput, monthCandidate, monthDates, MONTHS, newArtManifestFor, parseMonthArgs, validateMonth, type MonthInput } from "../../scripts/v2/month";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NOV = MONTHS.november;
const real = loadMonthInput(NOV, ROOT);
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
const issuesFor = (input: MonthInput, prefix: string) => validateMonth(NOV, input, FULL).issues.filter((i) => i.startsWith(prefix));

describe("November package", () => {
  it("accepts the committed month: 63 authored slots, no release", () => {
    const r = validateMonth(NOV, real, FULL);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(63);
    expect(r.counts.authored_valid).toBe(63);
    expect(r.release).toBe("none");
  });

  it("derives the 21 eligible November dates from the canonical calendar", () => {
    const days = [2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 30];
    expect(monthDates(NOV, real.ctx)).toEqual(days.map((d) => `2026-11-${String(d).padStart(2, "0")}`));
  });

  it("matrix mode checks the plan alone and refuses a gap, an approval claim and an unassigned objective", () => {
    expect(validateMonth(NOV, real, { kind: "matrix" }).issues).toEqual([]);
    const lines = real.coverage.trimEnd().split("\n");
    const gap = validateMonth(NOV, { ...real, coverage: lines.slice(0, -1).join("\n") + "\n" }, { kind: "matrix" });
    expect(gap.issues.some((i) => i.startsWith("matrix:missing_slot:2026-11-"))).toBe(true);
    const claim = validateMonth(NOV, { ...real, coverage: real.coverage.replace("\tplanned\t", "\tapproved\t") }, { kind: "matrix" });
    expect(claim.ok).toBe(false);
    const without = lines.filter((l) => !l.includes("TEM.SPACE.PS.01")).join("\n") + "\n";
    expect(validateMonth(NOV, { ...real, coverage: without }, { kind: "matrix" }).issues).toContain("matrix:november_objective_unassigned:TEM.SPACE.PS.01");
  });

  it("refuses an October lesson id and an October audio id", () => {
    const name = "2026-11-02/PS.json";
    expect(issuesFor(withFile(name, (c) => (c.lessonId = "LSN2-PS-1001")), "2026-11-02/PS:").join()).toContain("lesson_id_expected:LSN2-PS-1101");
    const bad = withFile(name, (c) => {
      for (const r of c.media.requests) if (r.kind === "audio") r.mediaId = r.mediaId.replace("MED2-NOV-V-", "MED2-OCT-V-");
    });
    expect(issuesFor(bad, "2026-11-02/PS:").join()).toContain("audio_id_not_november_grade");
  });

  it("refuses a lesson title or a scored item set already used in September, October or December", () => {
    const name = "2026-11-02/PS.json";
    const other = new Map(real.otherMonths ?? []);
    other.set("content/v2/october/2026-10-99/PS.json", real.files.get(name)!);
    const issues = issuesFor({ ...real, otherMonths: other }, "2026-11-02/PS:");
    expect(issues.some((i) => i.includes("title_used_in_other_month:content/v2/october/2026-10-99/PS.json"))).toBe(true);
    expect(issues.some((i) => i.includes("scored_item_set_used_in_other_month:"))).toBe(true);
    expect([...(real.otherMonths ?? new Map<string, string>()).keys()].some((k) => k.startsWith("content/v2/october/"))).toBe(true);
  });

  it("reuses October and December pictures and refuses an October id in the November manifest", () => {
    const m = newArtManifestFor(NOV).parse(JSON.parse(real.newArt!));
    const bad = { ...m, requests: [...m.requests, { ...m.requests[0]!, mediaId: "MED2-OCT-ART-SHAPE-CIRCLE-GREEN" }] };
    expect(validateMonth(NOV, { ...real, newArt: JSON.stringify(bad) }, FULL).issues.some((i) => i.startsWith("new_art:requests."))).toBe(true);
    const usesOctober = [...real.files.values()].some((t) => typeof t === "string" && t.includes("MED2-OCT-ART-"));
    const noReuse = validateMonth(NOV, { ...real, reusedArt: [] }, FULL);
    expect(noReuse.issues.some((i) => i.includes("illustration_neither_library_nor_new_request:MED2-OCT-ART-"))).toBe(usesOctober);
  });

  it("is selectable from the CLI", () => {
    expect(parseMonthArgs(["november", "batch", "5"]).mode).toEqual({ kind: "batch", batch: 5 });
  });
});
