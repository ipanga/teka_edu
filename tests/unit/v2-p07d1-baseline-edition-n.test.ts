/**
 * TEKA-V2-P07D1 content: the builder path for edition n >= 3 of the 2026-09-03 baselines (A1/A2 of 07-D.1).
 * - `--baseline-edition <n>` (n >= 3) with `--baseline-key` per corrected baseline: each named baseline must be at
 *   ledger edition n-1 and have content/v2/pilot/<grade>-<slug>-edition-<n>.json in the exported tree; every baseline
 *   with such a file must be named; the package is exactly those baselines at latest+1 (resume closed), and the
 *   declaration (key, versions, pin, edition, source, raw SHA-256) is recorded in inputs.baselineCorrections;
 * - an ordinary build afterwards derives each baseline's edition from the ledger AND the release history (declarations),
 *   so it keeps edition n without a new version; regressions to an older edition, unknown pins, stale or partial ledgers
 *   and unintended changes (baseline_edition_changed / baseline_invalid) stay refused.
 * Fail-before: the end-to-end scenario uses only exports of the 07-D builder (buildMonth, releaseManifestFrom), so on
 * the old code it fails (the flag n >= 3 does not exist; an ordinary build after edition 3 is baseline_edition_unknown).
 * Offline; the edition-3 sources here are FICTIONAL (edition 2 with a changed title), never real content.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  baselineCorrectionPackageIssues,
  baselineCorrectionPlan,
  baselineEditionSource,
  baselineKey,
  baselineSourcesFromLedger,
  BuildRefused,
  buildMonth,
  type BuildMonthOptions,
  type LedgerEntry,
  ledgerText,
  priorManifestFrom,
  RELEASE_MANIFEST_FILE,
  releaseManifestFrom,
  type ReleaseHistoryEntry,
} from "../../scripts/v2/package-builder/lib";
import { appendedPins, loadPackage } from "../../scripts/v2/release-lib";
import { COVERAGE_PATH, SEPTEMBER_BASELINE, SEPTEMBER_BASELINE_EDITION_2 } from "../../scripts/v2/september";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SEPTEMBER_ROOT = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root";
const GRADES = ["PS", "MS", "GS"] as const;
const KEYS = GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g));
const h = (c: string) => c.repeat(64);
/** Local copy of the edition-3 path convention, so that the end-to-end scenario also runs on the 07-D builder (fail-before). */
const e3path = (g: (typeof GRADES)[number], _n: 3) => SEPTEMBER_BASELINE[g].source.replace(/\.json$/, "-edition-3.json");
const LEDGER_V1: LedgerEntry[] = GRADES.map((g, i) => ({ lessonKey: KEYS[i]!, versionNo: 1, contentPin: SEPTEMBER_BASELINE_EDITION_2[g].v1ContentPin }));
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
const thrown = (f: () => unknown): BuildRefused => {
  try {
    f();
  } catch (e) {
    if (e instanceof BuildRefused) return e;
    throw e;
  }
  throw new Error("expected a refusal");
};

/** A release history entry declaring edition-3 corrections (as the builder writes them). */
const declaring = (lessons: LedgerEntry[], grades: readonly (typeof GRADES)[number][]): ReleaseHistoryEntry => ({
  sha256: h("d"),
  month: "2026-09",
  mediaManifestSha256: h("5"),
  lessons,
  baselineCorrections: grades.map((g) => {
    const l = lessons.find((x) => x.lessonKey === KEYS[GRADES.indexOf(g)])!;
    return { lessonKey: l.lessonKey, grade: g, edition: 3, versionNo: l.versionNo, supersedesVersionNo: l.versionNo - 1, contentPin: l.contentPin, source: baselineEditionSource(g, 3), sourceSha256: h("e") };
  }),
});

describe("edition n >= 3: helpers", () => {
  const V3 = [{ lessonKey: KEYS[0]!, versionNo: 3, contentPin: h("3") }, { lessonKey: KEYS[1]!, versionNo: 3, contentPin: h("4") }];
  it("source path convention", () => {
    expect(baselineEditionSource("PS", 1)).toBe(SEPTEMBER_BASELINE.PS.source);
    expect(baselineEditionSource("PS", 2)).toBe(SEPTEMBER_BASELINE_EDITION_2.PS.source);
    expect(baselineEditionSource("MS", 3)).toBe("content/v2/pilot/ms-le-panier-d-oka-edition-3.json");
  });
  it("derivation: edition 3 only when declared by the release history with the same key, version and pin", () => {
    const ledger = [...LEDGER_V1, ...LEDGER_V2, ...V3];
    expect(thrown(() => baselineSourcesFromLedger(ledger)).code).toBe("baseline_edition_unknown");
    const s = baselineSourcesFromLedger(ledger, [declaring(V3, ["PS", "MS"])]);
    expect([s.PS.edition, s.MS.edition, s.GS.edition]).toEqual([3, 3, 2]);
    expect(s.PS).toEqual({ edition: 3, source: baselineEditionSource("PS", 3), sourceSha256: h("e") });
    // A declaration of another pin does not count.
    const other = declaring([{ ...V3[0]!, contentPin: h("9") }, V3[1]!], ["PS", "MS"]);
    expect(thrown(() => baselineSourcesFromLedger(ledger, [other])).detail).toContain(`${KEYS[0]}@3:unknown_baseline_edition`);
  });
  it("derivation refuses regressions to an older edition (edition-1 or edition-2 pin, or an earlier edition-3 pin, above)", () => {
    const decl = declaring(V3, ["PS", "MS"]);
    const back2 = [...LEDGER_V1, ...LEDGER_V2, ...V3, { ...LEDGER_V2[0]!, versionNo: 4 }];
    expect(thrown(() => baselineSourcesFromLedger(back2, [decl])).detail).toContain(`${KEYS[0]}@4:edition_2_content`);
    const back1 = [...LEDGER_V1, ...LEDGER_V2, ...V3, { ...LEDGER_V1[0]!, versionNo: 4 }];
    expect(thrown(() => baselineSourcesFromLedger(back1, [decl])).detail).toContain(`${KEYS[0]}@4:edition_1_content`);
    const back3 = [...LEDGER_V1, ...LEDGER_V2, ...V3, { ...V3[0]!, versionNo: 4 }];
    const decl4 = { ...decl, sha256: h("f"), baselineCorrections: [{ ...decl.baselineCorrections![0]!, edition: 4, versionNo: 4, supersedesVersionNo: 3, source: baselineEditionSource("PS", 4) }] };
    expect(thrown(() => baselineSourcesFromLedger(back3, [decl, decl4])).detail).toContain(`${KEYS[0]}@4:earlier_edition_content`);
    // Edition 1 still never mixes with a later edition.
    expect(thrown(() => baselineSourcesFromLedger([...LEDGER_V1, LEDGER_V2[0]!])).code).toBe("baseline_edition_mixed");
  });
  it("a declaration whose source does not follow the convention is refused", () => {
    const bad = declaring(V3, ["PS", "MS"]);
    bad.baselineCorrections![0] = { ...bad.baselineCorrections![0]!, source: "content/v2/pilot/elsewhere.json" };
    expect(thrown(() => baselineSourcesFromLedger([...LEDGER_V1, ...LEDGER_V2, ...V3], [bad])).detail).toContain(`${KEYS[0]}@3:declaration_invalid`);
  });
  it("plan: named keys at edition n-1 with their edition-n source; nothing else", () => {
    const current = baselineSourcesFromLedger([...LEDGER_V1, ...LEDGER_V2]);
    const files = new Set([baselineEditionSource("PS", 3), baselineEditionSource("MS", 3)]);
    const hashOf = (rel: string) => (files.has(rel) ? h("e") : null);
    const ok = baselineCorrectionPlan({ edition: 3, keys: [KEYS[0]!, KEYS[1]!], current, hashOf });
    expect([ok.sources.PS, ok.sources.MS.edition, ok.sources.GS]).toEqual([{ edition: 3, source: baselineEditionSource("PS", 3), sourceSha256: h("e") }, 3, current.GS]);
    const d = (o: Partial<Parameters<typeof baselineCorrectionPlan>[0]>) => thrown(() => baselineCorrectionPlan({ edition: 3, keys: [KEYS[0]!, KEYS[1]!], current, hashOf, ...o }));
    expect(d({ keys: [] }).detail).toContain("no --baseline-key");
    expect(d({ keys: [KEYS[0]!] }).detail).toBe(`${KEYS[1]}:edition_3_source_present_but_not_declared`);
    expect(d({ keys: [KEYS[0]!, KEYS[1]!, KEYS[2]!] }).detail).toBe(`${KEYS[2]}:edition_3_source_missing`);
    expect(d({ keys: [KEYS[0]!, KEYS[1]!, "pilot.september.LSN2-PS-0904"] }).detail).toContain("not_a_baseline");
    // Wrong n: edition 4 over edition 2 (ledger edition + 1 is 3), edition 3 over edition 3 or edition 1.
    expect(d({ edition: 4, hashOf: (rel) => (rel.endsWith("-edition-4.json") && !rel.startsWith("content/v2/pilot/gs") ? h("e") : null) }).detail).toBe(`${KEYS[0]}:ledger_edition_2_not_3 ${KEYS[1]}:ledger_edition_2_not_3`);
    expect(d({ current: ok.sources }).detail).toBe(`${KEYS[0]}:ledger_edition_3_not_2 ${KEYS[1]}:ledger_edition_3_not_2`);
    expect(d({ current: baselineSourcesFromLedger(LEDGER_V1) }).code).toBe("baseline_edition_declaration");
    expect(d({ edition: 2 }).code).toBe("usage");
    // Review 2026-12-09 finding 1: PS and MS already at edition 3 (their files present), GS corrected later on its own.
    const later = baselineCorrectionPlan({ edition: 3, keys: [KEYS[2]!], current: ok.sources, hashOf: (rel) => (rel.endsWith("-edition-3.json") ? h("e") : null) });
    expect([later.sources.PS, later.sources.MS, later.sources.GS.edition]).toEqual([ok.sources.PS, ok.sources.MS, 3]);
  });
  it("package: exactly the named keys, each after its latest version, never with an earlier pin", () => {
    const ledger = [...LEDGER_V1, ...LEDGER_V2];
    const e = (i: number, versionNo: number, contentPin: string) => ({ lessonKey: KEYS[i]!, versionNo, grade: GRADES[i]!, date: "2026-09-03", slot: 1, contentPin, supersedes: { lessonKey: KEYS[i]!, versionNo: versionNo - 1 } });
    const keys = new Set([KEYS[0]!, KEYS[1]!]);
    expect(baselineCorrectionPackageIssues([e(0, 3, h("3")), e(1, 3, h("4"))], keys, ledger)).toEqual([]);
    expect(baselineCorrectionPackageIssues([e(0, 3, h("3"))], keys, ledger)).toEqual([`${KEYS[1]}:unchanged`]);
    expect(baselineCorrectionPackageIssues([e(0, 3, h("3")), e(1, 3, h("4")), e(2, 3, h("5"))], keys, ledger)).toEqual([`${KEYS[2]}@3:not_declared`]);
    expect(baselineCorrectionPackageIssues([e(0, 3, LEDGER_V1[0]!.contentPin), e(1, 3, h("4"))], keys, ledger)).toEqual([`${KEYS[0]}@3:earlier_content`]);
  });
  it("release manifests: a declaration must name an edition of the same package, and be well formed", () => {
    const lessons = [{ lessonKey: KEYS[0]!, versionNo: 3, contentPin: h("3") }];
    const c = { lessonKey: KEYS[0]!, grade: "PS", edition: 3, versionNo: 3, supersedesVersionNo: 2, contentPin: h("3"), source: baselineEditionSource("PS", 3), sourceSha256: h("e") };
    const doc = (bc: unknown) => Buffer.from(JSON.stringify({ schema: "teka-v2-production-release-manifest/1", inputs: { month: "2026-09", baselineEdition: 3, baselineCorrections: bc }, package: { mediaManifestSha256: h("5"), lessons } }));
    expect(releaseManifestFrom(doc([c])).baselineCorrections).toEqual([c]);
    // Review 2026-12-09 finding 2: edition other than the build's, another grade's key, an unknown grade, a version
    // below the edition, a source off the convention.
    const ms = { ...c, grade: "MS" };
    const off = { ...c, source: "content/v2/pilot/elsewhere.json" };
    for (const bad of [[], [{ ...c, contentPin: h("4") }], [{ ...c, edition: 2 }], [{ ...c, supersedesVersionNo: 1 }], [{ ...c, extra: 1 }], "x", [{ ...c, edition: 4, source: baselineEditionSource("PS", 4) }], [ms], [{ ...c, grade: "CP" }], [off]])
      expect(() => releaseManifestFrom(doc(bad))).toThrow(expect.objectContaining({ code: "release_manifest_invalid" }));
  });
});

describe("edition n >= 3: refusals through buildMonth before any media is read", () => {
  const work = mkdtempSync(path.join(tmpdir(), "teka-p07d1-bn-refuse-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  const base: BuildMonthOptions = {
    releases: [{ sha256: h("a"), month: "2026-09", mediaManifestSha256: h("5"), lessons: [] }],
    monthName: "september",
    exportRoot: ROOT,
    contentCommit: "0".repeat(40),
    contentTree: null,
    mediaRoot: path.join(work, "no-media-root"),
    ledger: [{ lessonKey: "pilot.september.LSN2-PS-0904", versionNo: 1, contentPin: h("8") }, ...LEDGER_V1, ...LEDGER_V2],
    ledgerSha256: h("7"),
    prior: [{ sha256: h("5"), assets: new Map<string, string>(), release: true }],
    firstRelease: false,
    builder: { commit: "0".repeat(40), dirty: false },
    out: path.join(work, "never"),
  };
  it("usage, first release, another month, keys without n >= 3", async () => {
    for (const n of [0, 1, 2.5]) expect((await refusal(buildMonth({ ...base, baselineEdition: n }))).code).toBe("usage");
    expect((await refusal(buildMonth({ ...base, baselineKeys: [KEYS[0]!] }))).code).toBe("usage");
    expect((await refusal(buildMonth({ ...base, baselineEdition: 2, baselineKeys: [KEYS[0]!] }))).code).toBe("usage");
    expect((await refusal(buildMonth({ ...base, monthName: "october", baselineEdition: 3, baselineKeys: [KEYS[0]!] }))).code).toBe("usage");
    expect((await refusal(buildMonth({ ...base, prior: [], releases: [], firstRelease: true, baselineEdition: 3, baselineKeys: [KEYS[0]!] }))).code).toBe("baseline_edition_not_first_release");
    // The committed tree has no edition-3 source: the declaration is refused (nothing is built from edition 2).
    const r = await refusal(buildMonth({ ...base, baselineEdition: 3, baselineKeys: [KEYS[0]!] }));
    expect([r.code, r.detail]).toEqual(["baseline_edition_declaration", `${KEYS[0]}:edition_3_source_missing`]);
    expect(existsSync(base.out)).toBe(false);
  });
});

describe.skipIf(!existsSync(path.join(SEPTEMBER_ROOT, "manifest.json")))("edition n >= 3 end to end through buildMonth (real September media root, local machine only)", () => {
  const work = mkdtempSync(path.join(tmpdir(), "teka-p07d1-bn-e2e-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  // Export trees: the committed content (edition 2 only) and the same plus FICTIONAL edition-3 sources for PS and MS.
  const exportOf = (name: string, edits: Partial<Record<(typeof GRADES)[number], string>>) => {
    const root = path.join(work, `export-${name}`);
    cpSync(path.join(ROOT, "content/v2"), path.join(root, "content/v2"), { recursive: true });
    mkdirSync(path.dirname(path.join(root, COVERAGE_PATH)), { recursive: true });
    cpSync(path.join(ROOT, COVERAGE_PATH), path.join(root, COVERAGE_PATH));
    for (const [g, title] of Object.entries(edits) as [(typeof GRADES)[number], string][]) {
      const e2 = JSON.parse(readFileSync(path.join(ROOT, SEPTEMBER_BASELINE_EDITION_2[g].source), "utf8")) as { lesson: { titleFr: string } };
      e2.lesson.titleFr = title;
      writeFileSync(path.join(root, e3path(g, 3)), `${JSON.stringify(e2, null, 2)}\n`);
    }
    return root;
  };
  const plain = exportOf("plain", {});
  const e3 = exportOf("e3", { PS: "Les mots du jardin (fictif 3)", MS: "Le panier d'Oka (fictif 3)" });
  const e3changed = exportOf("e3changed", { PS: "Les mots du jardin (fictif 3, modifié)", MS: "Le panier d'Oka (fictif 3)" });
  const opts = (name: string, o: Partial<BuildMonthOptions>): BuildMonthOptions => ({
    monthName: "september",
    exportRoot: e3,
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
  const gone = (n: string) => expect(existsSync(path.join(work, n))).toBe(false);

  it("edition 2 -> explicit edition 3 of PS and MS -> ordinary builds keep it; wrong n, stale ledger, undeclared or changed sources refused", async () => {
    const sep = path.join(work, "sep");
    await buildMonth(opts("sep", { exportRoot: plain, firstRelease: true }));
    const ledger1 = appendedPins([], await editionsOf(sep));
    const b2 = path.join(work, "b2");
    await buildMonth(opts("b2", { exportRoot: plain, ledger: ledger1, prior: [priorOf(sep)], releases: [rmOf(sep)], baselineEdition: 2 }));
    const ledger2 = [...ledger1, ...appendedPins(ledger1, await editionsOf(b2))];
    const prior2 = [priorOf(sep), priorOf(b2)];
    const releases2 = [rmOf(sep), rmOf(b2)];

    // Without the flag the edition-3 files change nothing (edition 2 is derived from the ledger).
    expect((await refusal(buildMonth(opts("noflag", { ledger: ledger2, prior: prior2, releases: releases2 })))).code).toBe("nothing_to_publish");
    // Wrong n (ledger edition 2 + 1 is 3), undeclared file, stale ledger: refused, nothing written.
    expect((await refusal(buildMonth(opts("n4", { ledger: ledger2, prior: prior2, releases: releases2, baselineEdition: 4, baselineKeys: [KEYS[0]!, KEYS[1]!] })))).code).toBe("baseline_edition_declaration");
    expect((await refusal(buildMonth(opts("onlyps", { ledger: ledger2, prior: prior2, releases: releases2, baselineEdition: 3, baselineKeys: [KEYS[0]!] })))).detail).toBe(`${KEYS[1]}:edition_3_source_present_but_not_declared`);
    expect((await refusal(buildMonth(opts("stale", { ledger: ledger1, prior: prior2, releases: releases2, baselineEdition: 3, baselineKeys: [KEYS[0]!, KEYS[1]!] })))).code).toBe("ledger_stale");
    // The edition-2 flag after edition 2 stays refused.
    expect((await refusal(buildMonth(opts("again2", { ledger: ledger2, prior: prior2, releases: releases2, baselineEdition: 2 })))).code).toBe("baseline_edition_ledger");
    for (const n of ["n4", "onlyps", "stale", "again2"]) gone(n);

    // The explicit edition-3 build: exactly PS and MS at version 3, superseding 2, resume closed, declaration recorded.
    const b3 = path.join(work, "b3");
    const r3 = await buildMonth(opts("b3", { ledger: ledger2, prior: prior2, releases: releases2, baselineEdition: 3, baselineKeys: [KEYS[1]!, KEYS[0]!] }));
    expect([r3.editions, r3.corrections]).toEqual([2, 2]);
    const pkg3 = await loadPackage(b3);
    expect(pkg3.editions.map((e) => [e.lessonKey, e.versionNo, e.supersedes?.versionNo]).sort()).toEqual([
      [KEYS[1], 3, 2],
      [KEYS[0], 3, 2],
    ].sort());
    const rm3 = JSON.parse(readFileSync(path.join(b3, RELEASE_MANIFEST_FILE), "utf8")) as { inputs: { baselineEdition?: number; baselineCorrections?: { lessonKey: string; source: string; sourceSha256: string; edition: number }[] }; package: { lessons: { lessonKey: string; resumePolicy?: string }[] } };
    expect(rm3.inputs.baselineEdition).toBe(3);
    const sha = (g: "PS" | "MS") => createHash("sha256").update(readFileSync(path.join(e3, e3path(g, 3)))).digest("hex");
    expect([...rm3.inputs.baselineCorrections!].sort((a, b) => (a.lessonKey < b.lessonKey ? -1 : 1)).map((c) => [c.lessonKey, c.edition, c.source, c.sourceSha256])).toEqual([
      [KEYS[1], 3, e3path("MS", 3), sha("MS")],
      [KEYS[0], 3, e3path("PS", 3), sha("PS")],
    ]);
    const ledger3 = [...ledger2, ...appendedPins(ledger2, pkg3.editions)];
    const prior3 = [...prior2, priorOf(b3)];
    const releases3 = [...releases2, rmOf(b3)];
    expect(rmOf(b3).baselineCorrections).toHaveLength(2);

    // Ordinary build after edition 3: PS/MS derived at edition 3 (declaration), GS at edition 2; nothing to publish.
    const after = await refusal(buildMonth(opts("after", { ledger: ledger3, prior: prior3, releases: releases3 })));
    expect([after.code, after.detail]).toEqual(["nothing_to_publish", `${ledger1.length} unchanged`]);
    // Unintended change of a declared edition-3 source: refused (its recorded hash), never a version 4.
    const changed = await refusal(buildMonth(opts("changed", { exportRoot: e3changed, ledger: ledger3, prior: prior3, releases: releases3 })));
    expect([changed.code, changed.detail]).toEqual(["baseline_invalid", "2026-09-03/PS: edition 3 source hash changed"]);
    // Edition 3 again (ledger edition is already 3), or the edition-3 ledger with the edition-3 package unaccounted for.
    expect((await refusal(buildMonth(opts("again3", { ledger: ledger3, prior: prior3, releases: releases3, baselineEdition: 3, baselineKeys: [KEYS[0]!, KEYS[1]!] })))).code).toBe("baseline_edition_declaration");
    expect((await refusal(buildMonth(opts("stale3", { ledger: ledger2, prior: prior3, releases: releases3 })))).code).toBe("ledger_stale");
    expect((await refusal(buildMonth(opts("nohistory", { ledger: ledger3, prior: prior2, releases: releases2 })))).code).toBe("baseline_edition_unknown");
    for (const n of ["after", "changed", "again3", "stale3", "nohistory"]) gone(n);
    // Review 2026-12-09 finding 1: GS corrected later, on its own, while PS and MS are already at edition 3.
    const e3gs = exportOf("e3gs", { PS: "Les mots du jardin (fictif 3)", MS: "Le panier d'Oka (fictif 3)", GS: "Les coquillages d'Oka (fictif 3)" });
    const gs = path.join(work, "gs3");
    const rgs = await buildMonth(opts("gs3", { exportRoot: e3gs, ledger: ledger3, prior: prior3, releases: releases3, baselineEdition: 3, baselineKeys: [KEYS[2]!] }));
    expect([rgs.editions, (await editionsOf(gs)).map((e) => [e.lessonKey, e.versionNo])]).toEqual([1, [[KEYS[2], 3]]]);
    // Finding 4: an edition-n file that is a symbolic link is refused, never treated as absent.
    const linked = exportOf("linked", { PS: "Les mots du jardin (fictif 3)", MS: "Le panier d'Oka (fictif 3)" });
    symlinkSync(path.join(linked, e3path("PS", 3)), path.join(linked, e3path("GS", 3)));
    const ln = await refusal(buildMonth(opts("linked3", { exportRoot: linked, ledger: ledger3, prior: prior3, releases: releases3, baselineEdition: 3, baselineKeys: [KEYS[2]!] })));
    expect([ln.code, ln.detail]).toEqual(["baseline_invalid", `${e3path("GS", 3)}: not a regular file`]);
    gone("linked3");
    // The playable edition-2 sources were not touched.
    for (const g of GRADES) expect(createHash("sha256").update(readFileSync(path.join(ROOT, SEPTEMBER_BASELINE_EDITION_2[g].source))).digest("hex")).toBe(SEPTEMBER_BASELINE_EDITION_2[g].sourceSha256);
  }, 900_000);
});
