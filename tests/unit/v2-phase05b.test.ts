/**
 * Phase 05-B builder. Reads the committed overlay, runtime evidence and generated media; edits are made in
 * memory. Nothing is written. These checks are not listening or visual approval.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPhase05b, loadPhase05bInput, MANIFEST_PATH } from "../../scripts/v2/phase05b";
import { pilotLesson } from "../../src/shared/contracts/v2/pilot";

const ROOT = path.resolve(import.meta.dirname, "../..");
const unsupplied = loadPhase05bInput(ROOT);
const real = loadPhase05bInput(ROOT, path.join(ROOT, MANIFEST_PATH));
const GROUPING = "MED2-PILOT-ART-DEMO-MS-GROUPING";

type Ref = { mediaId: string; version: number; sha256?: string };
type Entry = Record<string, unknown> & { kind: string };

function edited(edit: (assets: Entry[]) => void) {
  const manifest = structuredClone(real.assets!.manifest) as Entry[];
  edit(manifest);
  return buildPhase05b({ ...real, assets: { manifest, bytes: real.assets!.bytes } });
}

const intro = (result: ReturnType<typeof buildPhase05b>) =>
  result.output.editions.find((e) => e.lessonId === "LSN2-MS-9001")!.lesson.activities.find((a) => a.key === "tri-1")!.introIllustration as Ref;

describe("phase05b builder", () => {
  it("builds 22 runnable editions from the 52 supplied files, without approving them", () => {
    const result = buildPhase05b(real);
    expect(result.issues).toEqual([]);
    expect(result.output.editions).toHaveLength(22);
    expect(result.output.pendingMedia).toEqual([]);
    expect(result.output.suppliedAssets.filter((a) => a.kind === "illustration")).toHaveLength(6);
    expect(result.output.suppliedAssets.filter((a) => a.kind === "audio")).toHaveLength(46);
    for (const e of result.output.editions) {
      expect(pilotLesson.safeParse(e.fixture!.lesson).success).toBe(true);
      expect(e.humanReview.decision).toBe("pending");
    }
    expect(result.output.review.listening).toBe("not_performed");
    expect(result.output.release).toBe("none");
    expect(result.output.packNotes.every((g) => g.lessons.length > 0)).toBe(true);
    expect(intro(result)).toMatchObject({ mediaId: GROUPING, version: 3 });
  });

  it("emits no runnable fixture while media is missing", () => {
    const result = buildPhase05b(unsupplied);
    expect(result.issues).toEqual([]);
    expect(result.output.pendingMedia).toHaveLength(52);
    expect(result.output.editions.every((e) => e.pendingMedia.length === 0 || (e.fixture === null && e.contentSha256 === null))).toBe(true);
    expect(intro(result)).toEqual({ mediaId: GROUPING, version: 3 });
  });

  it("refuses a version the runtime already uses", () => {
    const art = JSON.parse(JSON.stringify(real.art).replace(`"${GROUPING}","version":3`, `"${GROUPING}","version":2`)) as unknown;
    expect(buildPhase05b({ ...real, art }).issues).toContain(`version_not_next:${GROUPING}@2:expected_3`);
  });

  it("refuses a manifest entry that does not match its request or file", () => {
    const cases: [string, "illustration" | "audio", Record<string, unknown>][] = [
      ["asset_file_missing", "illustration", { sha256: "0".repeat(64) }],
      ["asset_size_mismatch", "audio", { bytes: 1 }],
      ["asset_not_requested", "illustration", { version: 9 }],
      ["asset_alt_mismatch", "illustration", { altFr: "autre" }],
      ["asset_transcript_mismatch", "audio", { transcriptFr: "autre" }],
      ["asset_dimensions_mismatch", "illustration", { widthPx: 1 }],
      ["asset_duration_mismatch", "audio", { durationMs: 1 }],
    ];
    for (const [code, kind, patch] of cases) {
      const result = edited((assets) => Object.assign(assets.find((a) => a.kind === kind)!, patch));
      expect(result.issues.some((i) => i.startsWith(code))).toBe(true);
      expect(result.output.pendingMedia.length).toBeGreaterThan(0);
    }
    expect(() => edited((assets) => Object.assign(assets[0]!, { mime: "audio/wav" }))).toThrow();
  });

  it("keeps v1 pins and source digests and does not alter its input", () => {
    const before = [...real.bases.values()].join();
    const result = buildPhase05b(real);
    const tri1 = result.output.editions.find((e) => e.lessonId === "LSN2-MS-9001")!.lesson.activities[0]!;
    expect((tri1.promptAudio as Ref).version).toBe(1);
    expect(result.output.editions.every((e) => /^[0-9a-f]{64}$/.test(e.base.sha256))).toBe(true);
    expect([...real.bases.values()].join()).toBe(before);
  });

  it("holds the MS 22 choice positions", () => {
    const overlay = structuredClone(real.overlay) as { editions: { lessonId: string; activities: Record<string, { choices?: unknown[] }> }[] };
    overlay.editions.find((e) => e.lessonId === "LSN2-MS-9022")!.activities["ms0922-2"]!.choices!.reverse();
    expect(buildPhase05b({ ...real, overlay }).issues).toContain("LSN2-MS-9022:choice_order:ms0922-2");
  });

  it("flags a demonstration that names a scored word", () => {
    const overlay = JSON.parse(JSON.stringify(real.overlay).replaceAll("l’orange est un fruit", "la pomme est un fruit")) as unknown;
    expect(buildPhase05b({ ...real, overlay }).issues).toContain("LSN2-MS-9001:leak_term_in_intro:tri-1:pomme");
  });
});
