/**
 * September package validator. Candidates are built IN MEMORY from the PS pilot: no lesson file is created.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadSeptemberInput,
  parseSeptemberArgs,
  SEPTEMBER_BASELINE,
  SEPTEMBER_CANDIDATE_SCHEMA,
  validateSeptember,
  type BaselinePin,
  type SeptemberInput,
} from "../../scripts/v2/september";
import { pilotFixture, pilotMediaRequests, type UnpinnedPilotLesson } from "../../src/server/v2/pilot/authoring";

const ROOT = path.resolve(import.meta.dirname, "../..");
const real = loadSeptemberInput(ROOT);

/** Test-only pins taken from the files as they are, so these tests do not depend on the committed constants. */
const pins: Record<string, BaselinePin> = Object.fromEntries(
  Object.entries(SEPTEMBER_BASELINE).map(([g, p]) => [g, { ...p, sourceSha256: real.pilot.files.get(p.source)!.sha256 }]),
);
const input = (over: Partial<SeptemberInput> = {}): SeptemberInput => ({ ...real, files: new Map(), baseline: pins, ...over });

function candidate() {
  const parsed = pilotFixture.parse(structuredClone(real.pilot.files.get(SEPTEMBER_BASELINE.PS.source)!.json));
  // pilotFixture leaves `lesson` unknown; the committed pilot file holds an unpinned descriptor.
  const fixture = { ...parsed, lesson: parsed.lesson as UnpinnedPilotLesson };
  fixture.plannedDate = "2026-09-01";
  fixture.lesson.titleFr = "Bonjour, les objets d’Oka";
  const doc = pilotMediaRequests.parse(structuredClone(real.pilot.files.get("content/v2/pilot/media-requests.json")!.json));
  doc.requests = doc.requests
    .map((r) => ({ ...r, grades: ["PS"], usedBy: r.usedBy.filter((t) => t.startsWith("PS:")) }))
    .filter((r) => r.usedBy.length > 0);
  return { schema: SEPTEMBER_CANDIDATE_SCHEMA, status: "authoring_only", lessonId: "LSN2-PS-9002", version: 1, fixture, media: doc };
}
const NAME = "2026-09-01/PS.json";
const run = (c: unknown, name = NAME) => validateSeptember(input({ files: new Map([[name, JSON.stringify(c)]]) }), { kind: "batch", batch: 1 });
const slotIssues = (c: unknown) => run(c).issues.filter((i) => i.startsWith("2026-09-01/PS:"));

describe("September matrix", () => {
  it("accepts the committed matrix and checks no lesson file", () => {
    const r = validateSeptember(input(), { kind: "matrix" });
    expect(r.issues).toEqual([]);
    expect(r.rows).toBe(66);
    expect(r.counts).toMatchObject({ baseline_pilot: 3, not_checked: 63 });
    expect(r.release).toBe("none");
  });

  it("refuses a gap, a non-September row, a wrong batch and a release claim", () => {
    const lines = real.coverage.trimEnd().split("\n");
    const edit = (from: string, to: string) => validateSeptember(input({ coverage: real.coverage.replace(from, to) }), { kind: "matrix" }).issues;
    const gap = validateSeptember(input({ coverage: lines.slice(0, -1).join("\n") }), { kind: "matrix" });
    expect(gap.issues).toContain("matrix:missing_slot:2026-09-30/GS");
    expect(edit("PS\t2026-09-01\t1", "PS\t2026-10-01\t1")).toContain("matrix:2026-10-01/PS:not_september");
    expect(edit("PS\t2026-09-01\t1", "PS\t2026-09-01\t2")).toContain("matrix:2026-09-01/PS:wrong_batch:2");
    expect(edit("\tplanned\t", "\tapproved\t")).toContain("matrix:2026-09-01/PS:approval_status_claim:approved");
  });

  it("keeps P objectives on guided practice", () => {
    const coverage = real.coverage.replace("C1.VIVRE.MS.01\tC1\tregistry-only:guided_practice@1", "C1.VIVRE.MS.01\tC1\tcurrent:listen_and_choose");
    expect(validateSeptember(input({ coverage }), { kind: "matrix" }).issues).toContain("matrix:2026-09-04/MS:guided_practice_evidence_mismatch:C1.VIVRE.MS.01:P");
  });
});

describe("pilot baseline", () => {
  it("fails closed when a hash is unpinned or differs", () => {
    for (const [sourceSha256, code] of [[null, "hash_unpinned"], ["0".repeat(64), "hash_changed"]] as const) {
      const r = validateSeptember(input({ baseline: { ...pins, PS: { ...pins.PS!, sourceSha256 } } }), { kind: "matrix" });
      expect(r.issues).toEqual([`baseline:2026-09-03/PS:${code}`]);
    }
  });

  it("refuses a September copy of a pilot slot", () => {
    expect(run(candidate(), "2026-09-03/PS.json").issues).toContain("orphan:2026-09-03/PS.json");
  });
});

describe("candidates and modes", () => {
  it("accepts a valid candidate and requires only the requested batch", () => {
    const r = run(candidate());
    expect(slotIssues(candidate())).toEqual([]);
    expect(r.counts).toMatchObject({ baseline_pilot: 3, authored_valid: 1, missing_required: 11, missing_not_required: 51 });
    expect(r.issues.every((i) => i.startsWith("missing:"))).toBe(true);
  });

  it("requires every non-pilot slot in full mode", () => {
    expect(validateSeptember(input(), { kind: "full" }).counts.missing_required).toBe(63);
  });

  it("matches title and objectives to the row", () => {
    const c = candidate();
    c.fixture.lesson.titleFr = "Autre titre";
    expect(slotIssues(c)).toContain("2026-09-01/PS:title_mismatch");
    const d = candidate();
    d.fixture.lesson.objectiveIds = ["LAN.VOC.PS.02"];
    for (const a of d.fixture.lesson.activities) a.objectiveId = "LAN.VOC.PS.02";
    expect(slotIssues(d)).toContain("2026-09-01/PS:objectives_mismatch");
  });

  it("requires exact media roles", () => {
    const c = candidate();
    const dropped = c.media.requests[0]!.usedBy.pop()!;
    c.media.requests = c.media.requests.filter((r) => r.usedBy.length > 0);
    expect(slotIssues(c).some((i) => i.includes(dropped))).toBe(true);
  });

  it("refuses release claims, pilot lesson ids and orphans", () => {
    expect(slotIssues({ ...candidate(), approved: true }).length).toBeGreaterThan(0);
    expect(slotIssues({ ...candidate(), status: "released" }).length).toBeGreaterThan(0);
    expect(run({ ...candidate(), lessonId: "LSN2-PS-9001" }).issues).toContain("duplicate_lesson_id:LSN2-PS-9001");
    expect(run(candidate(), "2026-09-05/PS.json").issues).toContain("orphan:2026-09-05/PS.json");
  });

  it("parses the command line strictly", () => {
    expect(parseSeptemberArgs([])).toEqual({ kind: "matrix" });
    expect(parseSeptemberArgs(["batch", "2"])).toEqual({ kind: "batch", batch: 2 });
    for (const bad of [["batch"], ["batch", "6"], ["full", "1"], ["publish"]]) expect(() => parseSeptemberArgs(bad)).toThrow();
  });
});
