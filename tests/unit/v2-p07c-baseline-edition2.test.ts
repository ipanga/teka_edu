/**
 * TEKA-V2-P07C content, owner decision 13: edition 2 of the three 2026-09-03 baselines.
 * - the edition-2 sources differ from edition 1 ONLY by illustration versions (1 -> 2), exactly the original transform;
 * - the committed published JSON (exported from the owner-preview DB) is the pinned form of the edition-2 source and has
 *   the recorded builder pin (digestOf);
 * - the builder's guards for --baseline-edition 2 (ledger must hold edition 1; package must be exactly the 3 editions);
 * - with the real September media root present (local machine), the builder's own pinning reproduces the published
 *   bytes. Offline; fictional fixture content only.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { baselineEditionLedgerIssues, baselineEditionPackageIssues, baselineKey, loadSourceMedia, septemberCandidates } from "../../scripts/v2/package-builder/lib";
import { digestOf } from "../../scripts/v2/release-lib";
import { SEPTEMBER_BASELINE, SEPTEMBER_BASELINE_EDITION_2 } from "../../scripts/v2/september";
import { pilotLesson } from "../../src/shared/contracts/v2/pilot";

const ROOT = path.resolve(import.meta.dirname, "../..");
const GRADES = ["PS", "MS", "GS"] as const;
const SEPTEMBER_ROOT = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root";
const read = (rel: string) => readFileSync(path.join(ROOT, rel));
const json = (rel: string) => JSON.parse(read(rel).toString("utf8")) as Record<string, unknown>;
const published = (grade: (typeof GRADES)[number], edition: 1 | 2) =>
  json(`docs/v2-phase07c/content/baseline-edition-2/${path.basename(SEPTEMBER_BASELINE[grade].source, ".json")}.edition-${edition}.published.json`);

type Ref = { path: string; mediaId: string; version: number; sha256?: string };
function refs(v: unknown, at = "", out: Ref[] = []): Ref[] {
  if (Array.isArray(v)) v.forEach((x, i) => refs(x, `${at}[${i}]`, out));
  else if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.mediaId === "string" && typeof o.version === "number") out.push({ path: at, mediaId: o.mediaId, version: o.version, sha256: o.sha256 as string | undefined });
    else for (const [k, x] of Object.entries(o)) refs(x, `${at}.${k}`, out);
  }
  return out;
}
/** Removes media versions and pins: what must be identical between editions. */
function neutral(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(neutral);
  if (!v || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  if (typeof o.mediaId === "string") return { mediaId: o.mediaId };
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, neutral(x)]));
}
function unpin(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unpin);
  if (!v || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  if (typeof o.mediaId === "string") return { mediaId: o.mediaId, version: o.version };
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, unpin(x)]));
}
const isIllustration = (p: string) => /(?:^|\.)(?:introIllustration|illustration)$/.test(p);

describe("2026-09-03 baseline edition 2: sources", () => {
  for (const grade of GRADES) {
    const e1 = SEPTEMBER_BASELINE[grade];
    const e2 = SEPTEMBER_BASELINE_EDITION_2[grade];
    it(`${grade}: byte pin, same header, only illustration versions 1 -> 2`, () => {
      expect(createHash("sha256").update(read(e2.source)).digest("hex")).toBe(e2.sourceSha256);
      expect(e2.lessonId).toBe(e1.lessonId);
      const a = json(e1.source);
      const b = json(e2.source);
      expect({ ...b, lesson: null }).toEqual({ ...a, lesson: null });
      expect(neutral(b.lesson)).toEqual(neutral(a.lesson));
      const ra = refs(a.lesson);
      const rb = refs(b.lesson);
      expect(rb.map((r) => r.path)).toEqual(ra.map((r) => r.path));
      let moved = 0;
      ra.forEach((r, i) => {
        const s = rb[i]!;
        if (isIllustration(r.path)) {
          expect([r.path, r.version, s.version]).toEqual([r.path, 1, 2]);
          moved++;
        } else expect([r.path, s.version]).toEqual([r.path, r.version]);
      });
      // The counts the original run reported (publish-art.mjs stdout, 2026-12-04): PS 12, MS 20, GS 11.
      expect(moved).toBe({ PS: 12, MS: 20, GS: 11 }[grade]);
    });
  }
});

describe("2026-09-03 baseline edition 2: published form (exported from the owner-preview database)", () => {
  for (const grade of GRADES) {
    const e2 = SEPTEMBER_BASELINE_EDITION_2[grade];
    it(`${grade}: the published JSON is the pinned edition-2 source, with the recorded pins`, () => {
      const p2 = pilotLesson.parse(published(grade, 2));
      const p1 = pilotLesson.parse(published(grade, 1));
      expect(digestOf(p2)).toBe(e2.contentPin);
      expect(digestOf(p1)).toBe(e2.v1ContentPin);
      expect(unpin(published(grade, 2))).toEqual(unpin(json(e2.source).lesson));
      expect(unpin(published(grade, 1))).toEqual(unpin(json(SEPTEMBER_BASELINE[grade].source).lesson));
      // Audio pins are untouched between editions; every illustration pin changed.
      const r1 = refs(published(grade, 1));
      const r2 = refs(published(grade, 2));
      r1.forEach((r, i) => (isIllustration(r.path) ? expect(r2[i]!.sha256).not.toBe(r.sha256) : expect(r2[i]!.sha256).toBe(r.sha256)));
    });
  }
});

describe("builder guards for --baseline-edition 2", () => {
  const keys = GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g));
  const v1 = GRADES.map((g, i) => ({ lessonKey: keys[i]!, versionNo: 1, contentPin: SEPTEMBER_BASELINE_EDITION_2[g].v1ContentPin }));
  it("the ledger must hold each baseline at version 1 with the exact edition-1 pin", () => {
    expect(baselineEditionLedgerIssues(v1)).toEqual([]);
    expect(baselineEditionLedgerIssues([])).toHaveLength(3);
    expect(baselineEditionLedgerIssues([{ ...v1[0]!, contentPin: "0".repeat(64) }, v1[1]!, v1[2]!])).toEqual([`${keys[0]}@1:pin_differs`]);
  });
  it("the package must be exactly the three edition-2 corrections with the recorded pins", () => {
    const ok = GRADES.map((g, i) => ({ lessonKey: keys[i]!, versionNo: 2, grade: g, date: "2026-09-03", slot: 1, contentPin: SEPTEMBER_BASELINE_EDITION_2[g].contentPin, supersedes: { lessonKey: keys[i]!, versionNo: 1 } }));
    expect(baselineEditionPackageIssues(ok)).toEqual([]);
    expect(baselineEditionPackageIssues(ok.slice(1))).toEqual(["editions:2"]);
    expect(baselineEditionPackageIssues([{ ...ok[0]!, contentPin: "1".repeat(64) }, ok[1]!, ok[2]!])).toEqual([`${keys[0]}@2:not_edition_2`]);
    expect(baselineEditionPackageIssues([...ok, { ...ok[0]!, lessonKey: "pilot.september.LSN2-PS-0904", versionNo: 1, supersedes: null }])).toContain("pilot.september.LSN2-PS-0904@1:not_a_baseline");
  });
});

describe.skipIf(!existsSync(path.join(SEPTEMBER_ROOT, "manifest.json")))("with the real September media root (local machine only)", () => {
  it("the builder's own pinning reproduces editions 1 and 2 byte for byte", async () => {
    const src = await loadSourceMedia(SEPTEMBER_ROOT);
    for (const edition of [1, 2] as const) {
      const { candidates } = await septemberCandidates(ROOT, src.index, edition);
      for (const grade of GRADES) {
        const c = candidates.find((x) => x.slot === `2026-09-03/${grade}`)!;
        expect(c.lessonKey).toBe(baselineKey(SEPTEMBER_BASELINE[grade].source, grade));
        const pin = edition === 2 ? SEPTEMBER_BASELINE_EDITION_2[grade].contentPin : SEPTEMBER_BASELINE_EDITION_2[grade].v1ContentPin;
        expect(digestOf(c.content)).toBe(pin);
        expect(JSON.parse(JSON.stringify(c.content))).toEqual(published(grade, edition));
      }
    }
  }, 120_000);
});
