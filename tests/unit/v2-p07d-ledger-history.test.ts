/**
 * TEKA-V2-P07D content (debt TD-31, TD-23): an official package must not regress to an obsolete lesson edition.
 * - TD-31 stale ledger: a ledger older than the newest release installed in the store (e.g. the pre-edition-2
 *   September ledger once the edition-2 package exists) is refused (`ledger_stale`); the release manifests of every
 *   release-schema manifest of the store are required (`release_manifest_missing` / `release_manifest_unknown`);
 *   an installed but never published package is declared explicitly (`--unpublished-release`, recorded);
 * - review MINOR-6/8: releases are keyed by their own digest and read from the store (release-<sha256>.json);
 * - TD-23 partial ledger: every key of the month must be in the ledger unless named (`--new-key`, recorded), else
 *   `ledger_partial`;
 * - TD-23 lockout: an ordinary September build whose baseline re-pin differs from the ledger is refused
 *   (`baseline_edition_changed`) instead of emitting a new baseline version that later locks every build out.
 * The end-to-end part uses the real September media root (local machine only, skipped elsewhere) and only
 * `buildMonth` options, so the same scenarios run against the 07-C builder for the fail-before record.
 * Offline; no database; packages are written to a temporary directory and removed.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  baselineChangeIssues,
  baselineKey,
  BuildRefused,
  buildMonth,
  type BuildMonthOptions,
  type LedgerEntry,
  ledgerCoverageIssues,
  ledgerText,
  priorManifestFrom,
  releaseFileName,
  releasesOfStore,
  uniqueReleases,
  RELEASE_MANIFEST_FILE,
  releaseHistoryIssues,
  releaseManifestFrom,
  type ReleaseHistoryEntry,
} from "../../scripts/v2/package-builder/lib";
import { appendedPins, loadPackage } from "../../scripts/v2/release-lib";
import { SEPTEMBER_BASELINE } from "../../scripts/v2/september";

const ROOT = path.resolve(import.meta.dirname, "../..");
const GRADES = ["PS", "MS", "GS"] as const;
const KEYS = GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g));
const SEPTEMBER_ROOT = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root";
const h = (c: string) => c.repeat(64);

async function refusal(p: Promise<unknown>): Promise<BuildRefused> {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildRefused) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("release history helpers (TD-31)", () => {
  const pin = (k: string, v: number, c: string): LedgerEntry => ({ lessonKey: k, versionNo: v, contentPin: h(c) });
  const rel = (sha: string, media: string, lessons: LedgerEntry[]): ReleaseHistoryEntry => ({ sha256: h(sha), month: "2026-09", mediaManifestSha256: h(media), lessons });
  const prior = (sha: string, release = true) => ({ sha256: h(sha), assets: new Map<string, string>(), release });
  const A = rel("a", "1", [pin("k1", 1, "c"), pin("k2", 1, "d")]);
  const B = rel("b", "2", [pin("k1", 2, "e")]);
  it("accepts a ledger that holds every edition of every release of the store", () => {
    expect(releaseHistoryIssues({ ledger: [...A.lessons, ...B.lessons], prior: [prior("1"), prior("2")], releases: [A, B], unpublishedReleases: [] })).toBeNull();
    // Fixture-schema manifests (owner preview, Phase 04-06 stores) are not release anchors.
    expect(releaseHistoryIssues({ ledger: A.lessons, prior: [prior("1"), prior("9", false)], releases: [A], unpublishedReleases: [] })).toBeNull();
  });
  it("refuses: no release manifest, a stale ledger, a pin that differs, a missing or foreign release manifest", () => {
    expect(releaseHistoryIssues({ ledger: A.lessons, prior: [prior("1")], releases: [], unpublishedReleases: [] })?.code).toBe("release_history_required");
    expect(releaseHistoryIssues({ ledger: A.lessons, prior: [prior("1"), prior("2")], releases: [A, B], unpublishedReleases: [] })).toEqual({ code: "ledger_stale", detail: "k1@2:missing" });
    expect(releaseHistoryIssues({ ledger: [pin("k1", 1, "c"), pin("k2", 1, "f"), ...B.lessons], prior: [prior("1"), prior("2")], releases: [A, B], unpublishedReleases: [] })).toEqual({ code: "ledger_stale", detail: "k2@1:pin_differs" });
    expect(releaseHistoryIssues({ ledger: A.lessons, prior: [prior("1"), prior("2")], releases: [A], unpublishedReleases: [] })).toEqual({ code: "release_manifest_missing", detail: `media_${h("2").slice(0, 12)}` });
    expect(releaseHistoryIssues({ ledger: [...A.lessons, ...B.lessons], prior: [prior("1")], releases: [A, B], unpublishedReleases: [] })?.code).toBe("release_manifest_unknown");
  });
  it("an installed package never published is declared by its release-manifest digest, and only such a one", () => {
    expect(releaseHistoryIssues({ ledger: A.lessons, prior: [prior("1"), prior("2")], releases: [A, B], unpublishedReleases: [h("b")] })).toBeNull();
    for (const bad of [h("2"), h("c"), "b"]) expect(releaseHistoryIssues({ ledger: A.lessons, prior: [prior("1"), prior("2")], releases: [A, B], unpublishedReleases: [bad] })?.code).toBe("release_unpublished_invalid");
  });
  it("review MINOR-6/8: releases are keyed by their own digest, so two releases sharing one media manifest are both required", () => {
    // P1 (k1@2) and P2 (k2@2) are text-only corrections with the SAME media manifest M (digest "3").
    const P1 = rel("d", "3", [pin("k1", 2, "e")]);
    const P2 = rel("f", "3", [pin("k2", 2, "9")]);
    const stale = [...A.lessons, ...P2.lessons]; // stops before P1
    // Keyed by media digest (07-D r1), giving only P2 covered M and the stale ledger passed:
    expect(releaseHistoryIssues({ ledger: stale, prior: [prior("1"), prior("3")], releases: [A, P2], unpublishedReleases: [] })).toBeNull();
    // ... which is why the CLI now reads every release of the store (releasesOfStore): with both, it is refused.
    expect(releaseHistoryIssues({ ledger: stale, prior: [prior("1"), prior("3")], releases: [A, P1, P2], unpublishedReleases: [] })).toEqual({ code: "ledger_stale", detail: "k1@2:missing" });
  });
  it("releasesOfStore reads every release-<sha256>.json of a store, checks each name against its bytes, and dedupes", () => {
    const store = mkdtempSync(path.join(tmpdir(), "teka-p07d-releases-"));
    try {
      const doc = (lessons: LedgerEntry[]) => Buffer.from(JSON.stringify({ schema: "teka-v2-production-release-manifest/1", inputs: { month: "2026-09" }, package: { mediaManifestSha256: h("3"), lessons } }));
      const b1 = doc([pin("k1", 2, "e")]);
      const b2 = doc([pin("k2", 2, "9")]);
      const sh = (b: Buffer) => createHash("sha256").update(b).digest("hex");
      writeFileSync(path.join(store, releaseFileName(sh(b1))), b1);
      writeFileSync(path.join(store, releaseFileName(sh(b2))), b2);
      mkdirSync(path.join(store, h("3")));
      const rs = releasesOfStore(store);
      expect(rs.map((r) => r.sha256).sort()).toEqual([sh(b1), sh(b2)].sort());
      expect(uniqueReleases([...rs, ...rs])).toHaveLength(2);
      writeFileSync(path.join(store, releaseFileName(h("0"))), b1);
      expect(() => releasesOfStore(store)).toThrow(expect.objectContaining({ code: "prior_store_invalid" }));
      rmSync(path.join(store, releaseFileName(h("0"))));
      writeFileSync(path.join(store, "release-notes.json"), "{}");
      expect(() => releasesOfStore(store)).toThrow(expect.objectContaining({ code: "prior_store_invalid" }));
    } finally {
      rmSync(store, { recursive: true, force: true });
    }
  });
  it("releaseManifestFrom is strict on the fields it uses", () => {
    const ok = { schema: "teka-v2-production-release-manifest/1", inputs: { month: "2026-09" }, package: { mediaManifestSha256: h("1"), lessons: [{ lessonKey: "k", versionNo: 1, contentPin: h("c"), grade: "PS" }] } };
    const bytes = Buffer.from(JSON.stringify(ok));
    expect(releaseManifestFrom(bytes)).toEqual({ sha256: createHash("sha256").update(bytes).digest("hex"), month: "2026-09", mediaManifestSha256: h("1"), lessons: [{ lessonKey: "k", versionNo: 1, contentPin: h("c") }] });
    for (const bad of [{ ...ok, schema: "x" }, { ...ok, package: { ...ok.package, mediaManifestSha256: "z" } }, { ...ok, package: { ...ok.package, lessons: [{ lessonKey: "k", versionNo: "1", contentPin: h("c") }] } }])
      expect(() => releaseManifestFrom(Buffer.from(JSON.stringify(bad)))).toThrow(expect.objectContaining({ code: "release_manifest_invalid" }));
    expect(() => releaseManifestFrom(Buffer.from("{"))).toThrow(expect.objectContaining({ code: "release_manifest_invalid" }));
  });
});

describe("ledger coverage and baseline change helpers (TD-23)", () => {
  it("every key of the month must be in the ledger or named, and the named set must be exactly the missing set", () => {
    const ledger = [{ lessonKey: "k1", versionNo: 1, contentPin: h("c") }];
    expect(ledgerCoverageIssues(["k1"], ledger, [])).toEqual([]);
    expect(ledgerCoverageIssues(["k1", "k2"], ledger, [])).toEqual(["k2:not_in_ledger"]);
    expect(ledgerCoverageIssues(["k1", "k2"], ledger, ["k2"])).toEqual([]);
    expect(ledgerCoverageIssues(["k1", "k2"], ledger, ["k2", "k1"])).toEqual(["k1:named_but_not_missing"]);
    expect(ledgerCoverageIssues(["k1"], ledger, ["k9"])).toEqual(["k9:named_but_not_missing"]);
  });
  it("an ordinary build may add a baseline (first release) but never change one", () => {
    const e = (i: number, versionNo: number) => ({ lessonKey: KEYS[i]!, versionNo, grade: GRADES[i]!, date: "2026-09-03", slot: 1, contentPin: h("4"), supersedes: versionNo > 1 ? { lessonKey: KEYS[i]!, versionNo: versionNo - 1 } : null });
    expect(baselineChangeIssues([e(0, 1)])).toEqual([]);
    expect(baselineChangeIssues([e(0, 3), e(1, 2)])).toEqual([`${KEYS[0]}@3:supersedes_2`, `${KEYS[1]}@2:supersedes_1`]);
    expect(baselineChangeIssues([{ ...e(0, 2), lessonKey: "pilot.september.LSN2-PS-0904" }])).toEqual([]);
  });
});

describe.skipIf(!existsSync(path.join(SEPTEMBER_ROOT, "manifest.json")))("end to end through buildMonth (real September media root, local machine only)", () => {
  const work = mkdtempSync(path.join(tmpdir(), "teka-p07d-history-"));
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
  /** Built inline (not with releaseManifestFrom) so that the scenario also runs on the 07-C builder (fail-before). */
  const rmOf = (dir: string): ReleaseHistoryEntry => {
    const bytes = readFileSync(path.join(dir, RELEASE_MANIFEST_FILE));
    const rm = JSON.parse(bytes.toString("utf8")) as { inputs: { month: string }; package: { mediaManifestSha256: string; lessons: LedgerEntry[] } };
    return { sha256: createHash("sha256").update(bytes).digest("hex"), month: rm.inputs.month, mediaManifestSha256: rm.package.mediaManifestSha256, lessons: rm.package.lessons.map((l) => ({ lessonKey: l.lessonKey, versionNo: l.versionNo, contentPin: l.contentPin })) };
  };
  const editionsOf = async (dir: string) => (await loadPackage(dir)).editions;

  it("stale, partial and baseline-changing builds are refused; declared ones are built and recorded", async () => {
    // History: September first release, then the 2026-09-03 edition-2 correction package (both "installed").
    const sep = path.join(work, "sep");
    await buildMonth(opts("sep", { firstRelease: true }));
    const ledger1 = appendedPins([], await editionsOf(sep));
    const b2 = path.join(work, "b2");
    await buildMonth(opts("b2", { ledger: ledger1, prior: [priorOf(sep)], releases: [rmOf(sep)], baselineEdition: 2 }));
    const ledger2 = [...ledger1, ...appendedPins(ledger1, await editionsOf(b2))];
    const prior2 = [priorOf(sep), priorOf(b2)];
    const releases2 = [rmOf(sep), rmOf(b2)];
    const gone = (n: string) => expect(existsSync(path.join(work, n))).toBe(false);

    // TD-31: the pre-edition-2 ledger (ledger1) with the store holding the edition-2 package.
    const stale = await refusal(buildMonth(opts("stale", { ledger: ledger1, prior: prior2, releases: releases2 })));
    expect([stale.code, stale.detail]).toEqual(["ledger_stale", KEYS.map((k) => `${k}@2:missing`).sort().join(" ")]);
    gone("stale");
    // ... and with only the older release manifest: the store's edition-2 manifest is unaccounted for.
    const older = await refusal(buildMonth(opts("older", { ledger: ledger1, prior: prior2, releases: [rmOf(sep)] })));
    expect([older.code, older.detail]).toEqual(["release_manifest_missing", `media_${priorOf(b2).sha256.slice(0, 12)}`]);
    gone("older");
    // ... and with no release manifest at all.
    expect((await refusal(buildMonth(opts("none", { ledger: ledger2, prior: prior2 })))).code).toBe("release_history_required");
    gone("none");
    // A release manifest whose media is not in the prior set belongs to another history.
    expect((await refusal(buildMonth(opts("foreign", { ledger: ledger2, prior: [priorOf(sep)], releases: releases2 })))).code).toBe("release_manifest_unknown");
    gone("foreign");
    // The current ledger passes the history check (nothing changed: nothing to publish).
    expect((await refusal(buildMonth(opts("current", { ledger: ledger2, prior: prior2, releases: releases2 })))).code).toBe("nothing_to_publish");
    // Edition 2 installed but never published, declared explicitly: the older ledger is then the right one.
    expect((await refusal(buildMonth(opts("declared", { ledger: ledger1, prior: prior2, unpublishedReleases: [rmOf(b2).sha256], releases: releases2 })))).code).toBe("nothing_to_publish");

    // TD-23 partial ledger: one authored key K missing from the ledger (and from the history, as if never released).
    const K = ledger2.find((p) => !KEYS.includes(p.lessonKey))!.lessonKey;
    const partialLedger = ledger2.filter((p) => p.lessonKey !== K);
    const sepWithoutK = { ...rmOf(sep), lessons: rmOf(sep).lessons.filter((l) => l.lessonKey !== K) };
    const partial = await refusal(buildMonth(opts("partial", { ledger: partialLedger, prior: prior2, releases: [sepWithoutK, rmOf(b2)] })));
    expect([partial.code, partial.detail]).toEqual(["ledger_partial", `${K}:not_in_ledger`]);
    gone("partial");
    const wrongName = await refusal(buildMonth(opts("wrong-name", { ledger: partialLedger, prior: prior2, releases: [sepWithoutK, rmOf(b2)], newKeys: [K, KEYS[0]!] })));
    expect([wrongName.code, wrongName.detail]).toEqual(["ledger_partial", `${KEYS[0]}:named_but_not_missing`]);
    gone("wrong-name");
    // Named explicitly: K is emitted at version 1 and the declaration is recorded in the release manifest.
    const named = path.join(work, "named");
    const r = await buildMonth(opts("named", { ledger: partialLedger, prior: prior2, releases: [sepWithoutK, rmOf(b2)], newKeys: [K] }));
    expect([r.editions, r.corrections]).toEqual([1, 0]);
    expect((await editionsOf(named)).map((e) => [e.lessonKey, e.versionNo])).toEqual([[K, 1]]);
    const rm = JSON.parse(readFileSync(path.join(named, RELEASE_MANIFEST_FILE), "utf8")) as { inputs: { history?: unknown } };
    expect(rm.inputs.history).toEqual({ releaseManifests: [sepWithoutK.sha256, rmOf(b2).sha256].sort(), unpublishedReleases: [], newKeys: [K] });

    // TD-23 lockout: the ledger's edition-1 pin of one baseline differs from the builder's re-pin (as after a media
    // change). Unfixed, the build emitted that baseline at version 2 with a pin that is neither edition 1 nor the
    // recorded edition 2; once recorded, every September build was refused (baseline_edition_unknown).
    const odd = ledger1.map((p) => (p.lessonKey === KEYS[0] ? { ...p, contentPin: h("2") } : p));
    const sepOdd = { ...rmOf(sep), lessons: rmOf(sep).lessons.map((l) => (l.lessonKey === KEYS[0] ? { ...l, contentPin: h("2") } : l)) };
    const lock = await refusal(buildMonth(opts("lockout", { ledger: odd, prior: [priorOf(sep)], releases: [sepOdd] })));
    expect([lock.code, lock.detail.split(":")[0]]).toEqual(["baseline_edition_changed", `${KEYS[0]}@2`]);
    gone("lockout");
  }, 900_000);
});
