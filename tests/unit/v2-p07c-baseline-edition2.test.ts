/**
 * TEKA-V2-P07C content, owner decision 13: edition 2 of the three 2026-09-03 baselines.
 * - the edition-2 sources differ from edition 1 ONLY by illustration versions (1 -> 2), exactly the original transform;
 * - the committed published JSON (exported from the owner-preview DB) is the pinned form of the edition-2 source and has
 *   the recorded builder pin (digestOf);
 * - the builder's guards for --baseline-edition 2 (ledger must hold edition 1; package must be exactly the 3 editions);
 * - with the real September media root present (local machine), the builder's own pinning reproduces the published
 *   bytes;
 * - review m-5 / m-4 (2026-12-08): a correction build needs a ledger holding this month's keys (September: the 3
 *   baseline keys too);
 * - review MAJOR-1 (2026-12-08): an ordinary September build (no flag) derives the baseline edition from the ledger, so
 *   once edition 2 is recorded it never emits a version 3 with edition-1 content; the flag refusals through buildMonth.
 *   Offline; fictional fixture content only.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  baselineEditionFromLedger,
  baselineEditionLedgerIssues,
  baselineEditionPackageIssues,
  baselineKey,
  baselineRegressionIssues,
  BuildRefused,
  buildMonth,
  type BuildMonthOptions,
  type LedgerEntry,
  ledgerText,
  releaseManifestFrom,
  loadSourceMedia,
  priorManifestFrom,
  RELEASE_MANIFEST_FILE,
  septemberCandidates,
} from "../../scripts/v2/package-builder/lib";
import { appendedPins, digestOf, loadPackage } from "../../scripts/v2/release-lib";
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
    // Edition 2 already recorded: a second flag build is refused up front.
    const v2 = GRADES.map((g, i) => ({ lessonKey: keys[i]!, versionNo: 2, contentPin: SEPTEMBER_BASELINE_EDITION_2[g].contentPin }));
    expect(baselineEditionLedgerIssues([...v1, ...v2])).toEqual(keys.map((k) => `${k}@2:already_corrected`));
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

/* ------------------------------------------------------------------ review MAJOR-1 (2026-12-08) */

const KEYS = GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g));
const LEDGER_V1: LedgerEntry[] = GRADES.map((g, i) => ({ lessonKey: KEYS[i]!, versionNo: 1, contentPin: SEPTEMBER_BASELINE_EDITION_2[g].v1ContentPin }));
/** Fictional pins of an authored September key and of an October key (m-4: the ledger must be this month's). */
const SEP_PIN: LedgerEntry = { lessonKey: "pilot.september.LSN2-PS-0904", versionNo: 1, contentPin: "8".repeat(64) };
const OCT_PIN: LedgerEntry = { lessonKey: "pilot.october.LSN2-PS-1001", versionNo: 1, contentPin: "9".repeat(64) };
const LEDGER_V2: LedgerEntry[] = GRADES.map((g, i) => ({ lessonKey: KEYS[i]!, versionNo: 2, contentPin: SEPTEMBER_BASELINE_EDITION_2[g].contentPin }));
async function refusal(p: Promise<unknown>): Promise<BuildRefused> {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildRefused) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("MAJOR-1: baseline source edition derived from the ledger (helpers)", () => {
  it("no baseline in the ledger or only version 1 -> edition 1; edition 2 recorded -> edition 2", () => {
    expect(baselineEditionFromLedger([])).toBe(1);
    expect(baselineEditionFromLedger(LEDGER_V1)).toBe(1);
    expect(baselineEditionFromLedger([...LEDGER_V1, ...LEDGER_V2])).toBe(2);
  });
  it("refuses a latest baseline pin it does not know, and baselines in different editions", () => {
    const odd = [...LEDGER_V1, { ...LEDGER_V2[0]!, contentPin: "3".repeat(64) }, LEDGER_V2[1]!, LEDGER_V2[2]!];
    expect(() => baselineEditionFromLedger(odd)).toThrow(expect.objectContaining({ code: "baseline_edition_unknown" }));
    // Version 3 carrying edition-1 content (what the unfixed builder emitted) is not edition 2 either.
    const regressed = [...LEDGER_V1, ...LEDGER_V2, { ...LEDGER_V1[0]!, versionNo: 3 }];
    expect(() => baselineEditionFromLedger(regressed)).toThrow(expect.objectContaining({ code: "baseline_edition_unknown" }));
    expect(() => baselineEditionFromLedger([...LEDGER_V1, LEDGER_V2[0]!])).toThrow(expect.objectContaining({ code: "baseline_edition_mixed" }));
  });
  it("regression guard: no edition superseding version >= 2 may carry the edition-1 pin", () => {
    const e = (i: number, versionNo: number, contentPin: string) => ({ lessonKey: KEYS[i]!, versionNo, grade: GRADES[i]!, date: "2026-09-03", slot: 1, contentPin, supersedes: { lessonKey: KEYS[i]!, versionNo: versionNo - 1 } });
    expect(baselineRegressionIssues([e(0, 3, LEDGER_V1[0]!.contentPin)])).toEqual([`${KEYS[0]}@3:edition_1_content`]);
    expect(baselineRegressionIssues([e(0, 2, LEDGER_V2[0]!.contentPin)])).toEqual([]);
    expect(baselineRegressionIssues([e(0, 3, "4".repeat(64))])).toEqual([]);
  });
});

describe("MAJOR-1: refusals through buildMonth (before any media is read)", () => {
  const work = mkdtempSync(path.join(tmpdir(), "teka-p07c-b2-refuse-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  // Phase 07-D: one release-schema prior manifest, accounted for by one (empty) release manifest.
  const prior = [{ sha256: "5".repeat(64), assets: new Map<string, string>(), release: true }];
  const base: BuildMonthOptions = {
    releases: [{ sha256: "a".repeat(64), month: "2026-09", mediaManifestSha256: "5".repeat(64), lessons: [] }],
    monthName: "september",
    exportRoot: ROOT,
    contentCommit: "0".repeat(40),
    contentTree: null,
    mediaRoot: path.join(work, "no-media-root"),
    ledger: LEDGER_V1,
    ledgerSha256: "7".repeat(64),
    prior,
    firstRelease: false,
    builder: { commit: "0".repeat(40), dirty: false },
    out: path.join(work, "never"),
  };
  it("--baseline-edition 2: another month, --first-release, a ledger without the exact edition 1, an already corrected ledger", async () => {
    expect((await refusal(buildMonth({ ...base, monthName: "october", baselineEdition: 2 }))).code).toBe("usage");
    expect((await refusal(buildMonth({ ...base, prior: [], firstRelease: true, baselineEdition: 2 }))).code).toBe("baseline_edition_not_first_release");
    expect((await refusal(buildMonth({ ...base, ledger: [], baselineEdition: 2 }))).code).toBe("baseline_edition_ledger");
    const bad = await refusal(buildMonth({ ...base, ledger: [{ ...LEDGER_V1[0]!, contentPin: "0".repeat(64) }, LEDGER_V1[1]!, LEDGER_V1[2]!], baselineEdition: 2 }));
    expect([bad.code, bad.detail]).toEqual(["baseline_edition_ledger", `${KEYS[0]}@1:pin_differs`]);
    expect((await refusal(buildMonth({ ...base, ledger: [...LEDGER_V1, ...LEDGER_V2], baselineEdition: 2 }))).code).toBe("baseline_edition_ledger");
    expect(existsSync(base.out)).toBe(false);
  });
  it("m-5: a build that is not a first release needs a ledger (default and flag)", async () => {
    for (const o of [{ ledger: [], ledgerSha256: null }, { ledger: LEDGER_V1, ledgerSha256: null }, { ledger: [], ledgerSha256: "7".repeat(64) }]) {
      expect((await refusal(buildMonth({ ...base, ...o }))).code).toBe("ledger_required");
      expect((await refusal(buildMonth({ ...base, ...o, monthName: "october" }))).code).toBe("ledger_required");
    }
    // The flag keeps its own, more specific refusal for a missing edition 1.
    expect((await refusal(buildMonth({ ...base, ledger: [], ledgerSha256: null, baselineEdition: 2 }))).code).toBe("baseline_edition_ledger");
    expect(existsSync(base.out)).toBe(false);
  });
  it("default build: an unknown latest baseline pin or mixed baseline editions are refused", async () => {
    const regressed = [SEP_PIN, ...LEDGER_V1, ...LEDGER_V2, ...LEDGER_V1.map((p) => ({ ...p, versionNo: 3 }))];
    expect((await refusal(buildMonth({ ...base, ledger: regressed }))).code).toBe("baseline_edition_unknown");
    expect((await refusal(buildMonth({ ...base, ledger: [SEP_PIN, ...LEDGER_V1, LEDGER_V2[1]!] }))).code).toBe("baseline_edition_mixed");
    expect(existsSync(base.out)).toBe(false);
  });
  it("m-4: the ledger must hold this month's keys, and for September all three baseline keys", async () => {
    // Another month's ledger (non-empty) is not September's: refused before any key could be re-emitted at version 1.
    const oct = await refusal(buildMonth({ ...base, ledger: [OCT_PIN] }));
    expect([oct.code, oct.detail]).toEqual(["ledger_month_missing", "no pilot.september.* key in the ledger"]);
    // The baselines alone (historical keys pilot.<grade>.*) are not the September ledger either.
    expect((await refusal(buildMonth({ ...base, ledger: [...LEDGER_V1, OCT_PIN] }))).code).toBe("ledger_month_missing");
    // And the September ledger is not October's.
    expect((await refusal(buildMonth({ ...base, monthName: "october", ledger: [SEP_PIN, ...LEDGER_V1] }))).code).toBe("ledger_month_missing");
    // September keys without the baselines: every missing baseline key is named.
    const none = await refusal(buildMonth({ ...base, ledger: [SEP_PIN, OCT_PIN] }));
    expect([none.code, none.detail]).toEqual(["baseline_ledger_missing", KEYS.join(" ")]);
    const two = await refusal(buildMonth({ ...base, ledger: [SEP_PIN, LEDGER_V1[0]!] }));
    expect([two.code, two.detail]).toEqual(["baseline_ledger_missing", `${KEYS[1]} ${KEYS[2]}`]);
    expect(existsSync(base.out)).toBe(false);
  });
});

describe.skipIf(!existsSync(path.join(SEPTEMBER_ROOT, "manifest.json")))("MAJOR-1 end to end through buildMonth (real September media root, local machine only)", () => {
  const work = mkdtempSync(path.join(tmpdir(), "teka-p07c-b2-e2e-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  const opts = (name: string, o: Partial<BuildMonthOptions>): BuildMonthOptions => ({
    monthName: "september",
    exportRoot: ROOT,
    contentCommit: "0".repeat(40),
    contentTree: null,
    mediaRoot: SEPTEMBER_ROOT,
    ledger: [],
    prior: [],
    firstRelease: false,
    builder: { commit: "0".repeat(40), dirty: false },
    out: path.join(work, name),
    ...o,
    ledgerSha256: (o.ledger ?? []).length > 0 ? createHash("sha256").update(ledgerText(o.ledger!)).digest("hex") : null,
  });
  const priorOf = (dir: string) => priorManifestFrom(readFileSync(path.join(dir, "manifest.json")));
  const rmOf = (dir: string) => releaseManifestFrom(readFileSync(path.join(dir, RELEASE_MANIFEST_FILE)));
  const editionsOf = async (dir: string) => (await loadPackage(dir)).editions;

  it("first release -> edition 2 correction -> an ordinary correction build keeps edition 2 (no version 3 with edition-1 content)", async () => {
    // 1. September first release: baselines at version 1 with the edition-1 pins.
    const sep = path.join(work, "sep");
    await buildMonth(opts("sep", { firstRelease: true }));
    const sepEditions = await editionsOf(sep);
    for (const [i, k] of KEYS.entries()) expect(sepEditions.find((e) => e.lessonKey === k)).toMatchObject({ versionNo: 1, contentPin: LEDGER_V1[i]!.contentPin });
    const ledger1 = appendedPins([], sepEditions);

    // 2. The edition-2 correction package (flag): exactly the three baselines at version 2.
    const b2 = path.join(work, "b2");
    const r2 = await buildMonth(opts("b2", { ledger: ledger1, prior: [priorOf(sep)], releases: [rmOf(sep)], baselineEdition: 2 }));
    expect([r2.editions, r2.corrections]).toEqual([3, 3]);
    const ledger2 = [...ledger1, ...appendedPins(ledger1, await editionsOf(b2))];
    for (const want of LEDGER_V2) expect(ledger2.filter((p) => p.lessonKey === want.lessonKey && p.versionNo === 2)).toEqual([want]);
    const rm2 = JSON.parse(readFileSync(path.join(b2, RELEASE_MANIFEST_FILE), "utf8")) as { inputs: { baselineEdition?: number } };
    expect(rm2.inputs.baselineEdition).toBe(2);

    // 3. The regression scenario: an ordinary September build (no flag) with edition 2 in the ledger. Unfixed, it
    //    pinned the edition-1 sources and emitted @3 for each baseline. Now the baselines are unchanged.
    const prior2 = [priorOf(sep), priorOf(b2)];
    const releases2 = [rmOf(sep), rmOf(b2)];
    const none = await refusal(buildMonth(opts("again", { ledger: ledger2, prior: prior2, releases: releases2 })));
    expect([none.code, none.detail]).toEqual(["nothing_to_publish", `${sepEditions.length} unchanged`]);
    expect(existsSync(path.join(work, "again"))).toBe(false);

    // 4. A real ordinary correction (one authored lesson's recorded pin differs): only that lesson is emitted; the
    //    baselines stay unchanged at version 2, nothing at version 3, resume policy unchanged (default, closed).
    const other = ledger2.find((p) => !KEYS.includes(p.lessonKey))!;
    const ledger3 = ledger2.map((p) => (p === other ? { ...p, contentPin: "6".repeat(64) } : p));
    // Phase 07-D: the ledger must agree with the release manifests, so the simulated earlier history says the same.
    const sepRm3 = { ...rmOf(sep), lessons: rmOf(sep).lessons.map((l) => (l.lessonKey === other.lessonKey ? { ...l, contentPin: "6".repeat(64) } : l)) };
    const fix = path.join(work, "fix");
    const r3 = await buildMonth(opts("fix", { ledger: ledger3, prior: prior2, releases: [sepRm3, rmOf(b2)] }));
    expect([r3.editions, r3.corrections, r3.unchanged]).toEqual([1, 1, sepEditions.length - 1]);
    const fixEditions = await editionsOf(fix);
    expect(fixEditions.map((e) => [e.lessonKey, e.versionNo])).toEqual([[other.lessonKey, 2]]);
    const rm3 = JSON.parse(readFileSync(path.join(fix, RELEASE_MANIFEST_FILE), "utf8")) as { inputs: { baselineEdition?: number } };
    expect(rm3.inputs.baselineEdition).toBeUndefined();

    // m-5: the same ordinary build without the ledger is refused instead of re-emitting every key at version 1.
    expect((await refusal(buildMonth({ ...opts("noledger", { prior: prior2 }), ledger: [], ledgerSha256: null }))).code).toBe("ledger_required");
    expect(existsSync(path.join(work, "noledger"))).toBe(false);

    // m-4: the same build with a non-empty ledger of another month, or of September without its baselines, is refused.
    expect((await refusal(buildMonth(opts("octledger", { ledger: [OCT_PIN], prior: prior2 })))).code).toBe("ledger_month_missing");
    expect((await refusal(buildMonth(opts("nobaselines", { ledger: ledger2.filter((p) => !KEYS.includes(p.lessonKey)), prior: prior2 })))).code).toBe("baseline_ledger_missing");
    expect(existsSync(path.join(work, "octledger")) || existsSync(path.join(work, "nobaselines"))).toBe(false);

    // 5. Without edition 2 in the ledger, an ordinary build still pins edition 1 (unchanged at version 1).
    const again1 = await refusal(buildMonth(opts("again1", { ledger: ledger1, prior: [priorOf(sep)], releases: [rmOf(sep)] })));
    expect([again1.code, again1.detail]).toEqual(["nothing_to_publish", `${sepEditions.length} unchanged`]);
  }, 600_000);
});
