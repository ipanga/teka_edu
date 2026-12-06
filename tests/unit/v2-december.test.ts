/**
 * December 2026 package validator. Mutations are made IN MEMORY on copies of the committed files.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  loadDecemberInput,
  monthCandidate,
  newArtManifest,
  parseDecemberArgs,
  rubricIssues,
  validateDecember,
  type DecemberInput,
} from "../../scripts/v2/december";

const ROOT = path.resolve(import.meta.dirname, "../..");
const real = loadDecemberInput(ROOT);
const FULL = { kind: "full" } as const;

type Candidate = z.infer<typeof monthCandidate>;
type Activities = Parameters<typeof rubricIssues>[0];
type Activity = Activities[number];
type Request = Candidate["media"]["requests"][number];
const read = (name: string): Candidate => monthCandidate.parse(JSON.parse(real.files.get(name)!));
const activitiesOf = (c: Candidate) => (c.fixture.lesson as { activities: Activity[] }).activities;
const firstIllustration = (c: Candidate): Request => c.media.requests.find((x) => x.kind === "illustration")!;
function choicesOf(a: Activity) {
  if (a.kind !== "listen_and_choose") throw new Error("expected listen_and_choose");
  return a.params;
}
function withFile(name: string, edit: (c: Candidate) => void, extra: Partial<DecemberInput> = {}): DecemberInput {
  const c = read(name);
  edit(c);
  const files = new Map(real.files);
  files.set(name, JSON.stringify(c));
  return { ...real, files, ...extra };
}
const issuesFor = (input: DecemberInput, prefix: string) => validateDecember(input, FULL).issues.filter((i) => i.startsWith(prefix));

describe("December package", () => {
  it("accepts the committed month: 66 authored slots, no release", () => {
    const r = validateDecember(real, FULL);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(66);
    expect(r.counts.authored_valid).toBe(66);
    expect(r.release).toBe("none");
  });

  it("matrix mode checks the plan alone and refuses a gap and an approval claim", () => {
    expect(validateDecember(real, { kind: "matrix" }).issues).toEqual([]);
    const lines = real.coverage.trimEnd().split("\n");
    const gap = validateDecember({ ...real, coverage: lines.slice(0, -1).join("\n") + "\n" }, { kind: "matrix" });
    expect(gap.issues.some((i) => i.startsWith("matrix:missing_slot:2026-12-"))).toBe(true);
    const claim = validateDecember({ ...real, coverage: real.coverage.replace("\tplanned\t", "\tapproved\t") }, { kind: "matrix" });
    expect(claim.ok).toBe(false);
  });

  it("refuses a missing lesson and an orphan file", () => {
    const files = new Map(real.files);
    files.delete("2026-12-01/PS.json");
    expect(validateDecember({ ...real, files }, FULL).issues).toContain("missing:2026-12-01/PS");
    const orphan = new Map(real.files);
    orphan.set("2026-12-25/PS.json", real.files.get("2026-12-24/PS.json")!);
    expect(validateDecember({ ...real, files: orphan }, FULL).issues.some((i) => i.startsWith("orphan:"))).toBe(true);
  });

  it("refuses a wrong lesson id, an unknown picture and changed alt text", () => {
    const name = "2026-12-01/PS.json";
    expect(issuesFor(withFile(name, (c) => (c.lessonId = "LSN2-PS-1299")), "2026-12-01/PS:").join()).toContain("lesson_id_expected:LSN2-PS-1201");
    const unknown = withFile(name, (c) => {
      firstIllustration(c).mediaId = "MED2-DEC-ART-DOES-NOT-EXIST";
    });
    expect(validateDecember(unknown, FULL).ok).toBe(false);
    const alt = withFile(name, (c) => {
      Object.assign(firstIllustration(c), { altFr: "Une autre description." });
    });
    expect(issuesFor(alt, "2026-12-01/PS:").join()).toContain("illustration_alt_differs_from_source");
  });

  it("refuses an audio id of another grade", () => {
    const bad = withFile("2026-12-01/PS.json", (c) => {
      const a = activitiesOf(c)[0]!;
      a.promptAudio.mediaId = a.promptAudio.mediaId.replace("-PS-", "-MS-");
      for (const r of c.media.requests) if (r.kind === "audio") r.mediaId = r.mediaId.replace("-PS-", "-MS-");
    });
    expect(issuesFor(bad, "2026-12-01/PS:").join()).toContain("audio_id_not_december_grade");
  });

  it("refuses a picture shown to the child that is declared a style master", () => {
    const bad = withFile("2026-12-01/MS.json", (c) => {
      Object.assign(firstIllustration(c), { role: "style-master" });
    });
    expect(validateDecember(bad, FULL).issues).toContain("2026-12-01/MS:candidate:media.requests.0.usedBy:style_master_used_by_lesson");
  });

  it("refuses a duplicate new-art request", () => {
    const m = newArtManifest.parse(JSON.parse(real.newArt!));
    const first = m.requests[0]!;
    m.requests.push(first);
    expect(validateDecember({ ...real, newArt: JSON.stringify(m) }, FULL).issues).toContain(`new_art:duplicate:${first.mediaId}`);
  });
});

describe("December rubric", () => {
  const acts = (): Activity[] => structuredClone(activitiesOf(read("2026-12-01/PS.json")));

  it("the committed PS 1 December lesson passes the rubric", () => {
    expect(rubricIssues(acts())).toEqual([]);
  });

  it("flags a demonstration showing a scored answer", () => {
    const a = acts();
    const p = choicesOf(a[1]!);
    a[0]!.introIllustration = p.choices.find((c) => c.key === p.correctKey)!.illustration;
    expect(rubricIssues(a).some((i) => i.startsWith("demo_shows_scored_answer:"))).toBe(true);
  });

  it("flags an answer that is always first", () => {
    const a = acts();
    for (const x of a) {
      const p = choicesOf(x);
      const i = p.choices.findIndex((c) => c.key === p.correctKey);
      p.choices.unshift(...p.choices.splice(i, 1));
    }
    expect(rubricIssues(a)).toContain("answer_always_first");
  });
});

describe("December CLI arguments", () => {
  it("parses the three modes", () => {
    expect(parseDecemberArgs(["matrix"]).mode).toEqual({ kind: "matrix" });
    expect(parseDecemberArgs(["batch", "3", "--json"])).toEqual({ mode: { kind: "batch", batch: 3 }, json: true });
    expect(parseDecemberArgs(["full"]).mode).toEqual({ kind: "full" });
  });
});
