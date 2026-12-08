/**
 * TEKA-V2-P07B1 ops: September in the package builder, release inventory / reconciliation, database-derived ledger
 * (review item 9), the synthetic « future » fixture. Offline; fictional data only.
 */
import { describe, expect, it } from "vitest";
import { parseCandidate } from "../../scripts/v2/media-history";
import { baselineKey, BuildRefused, candidateKey, firstReleaseConflicts, monthSpec, SEPTEMBER_MONTH } from "../../scripts/v2/package-builder/lib";
import { buildInventory, consistencyIssues, fixtureToolOf, ledgerDiff, ledgerFromRows, reconcile, type EditionRow, type InventoryRow, type PackageFacts } from "../../scripts/v2/package-builder/inventory-lib";
import { placeholderLesson, SYNTHETIC_KEY_PREFIX } from "../../scripts/v2/package-builder/synthetic";
import { readSeptemberFiles, SEPTEMBER_BASELINE } from "../../scripts/v2/september";
import { digestOf } from "../../scripts/v2/release-lib";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("September in the builder", () => {
  it("monthSpec covers september (its own coverage, no illustration library) and keeps october unchanged", () => {
    const s = monthSpec("september");
    expect(s.month).toBe(SEPTEMBER_MONTH);
    expect(s.exportPaths[0]).toBe("content/v2");
    expect(s.exportPaths).toHaveLength(2);
    const o = monthSpec("october");
    expect(o.month).toBe("2026-10");
    expect(o.exportPaths).toHaveLength(3);
    expect(() => monthSpec("february")).toThrow(BuildRefused);
  });

  it("baselineKey gives the historical fixture keys of the three 2026-09-03 baselines and refuses anything else", () => {
    expect(baselineKey(SEPTEMBER_BASELINE.PS.source, "PS")).toBe("pilot.ps.les-mots-du-jardin");
    expect(baselineKey(SEPTEMBER_BASELINE.MS.source, "MS")).toBe("pilot.ms.le-panier-d-oka");
    expect(baselineKey(SEPTEMBER_BASELINE.GS.source, "GS")).toBe("pilot.gs.les-coquillages-d-oka");
    for (const [src, g] of [
      ["content/v2/pilot/ps-les-mots-du-jardin.json", "MS"],
      ["content/v2/pilot/ps-x.json", "PS"],
      ["content/v2/pilot/ps-a.jsonX", "PS"],
      ["../content/v2/pilot/ps-les-mots.json", "PS"],
      ["content/v2/pilot/ps-Les-mots.json", "PS"],
    ] as const)
      expect(() => baselineKey(src, g)).toThrow(BuildRefused);
  });

  it("parseCandidate reads the September candidate schema (and still the month schema)", () => {
    const files = [...readSeptemberFiles(ROOT).entries()].filter(([n, t]) => /^\d{4}-\d{2}-\d{2}\/(PS|MS|GS)\.json$/.test(n) && typeof t === "string");
    expect(files.length).toBe(63);
    const c = parseCandidate(files[0]![1]!);
    expect(c.schema).toBe("teka-v2-september-candidate/1");
    expect(() => parseCandidate(JSON.stringify({ schema: "other/1" }))).toThrow();
  });

  it("candidateKey keeps the fixture convention unless the candidate carries its own key", () => {
    expect(candidateKey({ lessonId: "LSN2-PS-0901" }, "pilot.september")).toBe("pilot.september.LSN2-PS-0901");
    expect(candidateKey({ lessonId: "LSN2-PS-0001", lessonKey: "pilot.ps.les-mots-du-jardin" }, "pilot.september")).toBe("pilot.ps.les-mots-du-jardin");
  });

  it("firstReleaseConflicts names the keys a declared first release shares with the ledger", () => {
    const ledger = [{ lessonKey: "pilot.september.A", versionNo: 1, contentPin: "a".repeat(64) }];
    expect(firstReleaseConflicts(["pilot.september.B"], ledger)).toEqual([]);
    expect(firstReleaseConflicts(["pilot.september.B", "pilot.september.A", "pilot.september.A"], ledger)).toEqual(["pilot.september.A"]);
  });
});

const pin = (c: unknown) => digestOf(c);
const row = (over: Partial<EditionRow> & Pick<EditionRow, "lessonKey">): EditionRow => ({
  versionNo: 1,
  grade: "PS",
  date: "2026-10-01",
  slot: 1,
  content: { t: over.lessonKey, v: over.versionNo ?? 1 },
  dbContentSha256: "d".repeat(64),
  contentOrigin: "canonical",
  published: true,
  visible: true,
  superseded: false,
  withdrawn: false,
  manifestSha256: "m".repeat(64),
  ...over,
});
const pkgOf = (rows: EditionRow[], commit = "c".repeat(40)): PackageFacts => ({
  packageSha256: "p".repeat(64),
  mediaManifestSha256: "m".repeat(64),
  contentCommit: commit,
  builderCommit: "b".repeat(40),
  builderDirty: false,
  monthName: "october",
  lessons: rows.map((r) => ({ lessonKey: r.lessonKey, versionNo: r.versionNo, contentPin: pin(r.content) })),
});

describe("inventory", () => {
  const v1 = row({ lessonKey: "pilot.october.X", visible: false, superseded: true });
  const v2 = row({ lessonKey: "pilot.october.X", versionNo: 2, content: { t: "x", v: 2 } });
  const other = row({ lessonKey: "pilot.october.Y", date: "2026-10-02" });

  it("one row per edition with pin, manifest, source commit (from the release manifest) and status", () => {
    const inv = buildInventory([v2, other, v1], [pkgOf([v1, other]), pkgOf([v2], "e".repeat(40))]);
    expect(inv.issues).toEqual([]);
    expect(inv.rows.map((r) => [r.lessonKey, r.versionNo, r.status, r.sourceCommit?.[0], r.provenance])).toEqual([
      ["pilot.october.X", 1, "superseded", "c", "release-manifest"],
      ["pilot.october.X", 2, "visible", "e", "release-manifest"],
      ["pilot.october.Y", 1, "visible", "c", "release-manifest"],
    ]);
    expect(inv.rows[0]!.contentPin).toBe(pin(v1.content));
  });

  it("flags a canonical edition without its package, a package pin that differs, two visible editions on a route, gaps", () => {
    expect(buildInventory([other], []).issues).toEqual(["canonical_without_package:pilot.october.Y@1"]);
    const tampered = { ...pkgOf([other]), lessons: [{ lessonKey: other.lessonKey, versionNo: 1, contentPin: "0".repeat(64) }] };
    expect(buildInventory([other], [tampered]).issues).toContain("package_pin_mismatch:pilot.october.Y@1");
    const twice = row({ lessonKey: "pilot.october.Z" });
    expect(buildInventory([other, { ...twice, date: other.date }], [pkgOf([other, twice])]).issues).toContain("route_visible_twice:PS/2026-10-02/1");
    expect(buildInventory([v2], [pkgOf([v2])]).issues).toContain("version_gap:pilot.october.X");
    expect(buildInventory([{ ...v1, superseded: false, visible: false }, v2], [pkgOf([v1, v2])]).issues).toContain("old_version_not_superseded:pilot.october.X@1");
    expect(buildInventory([{ ...other, manifestSha256: null }], [pkgOf([other])]).issues).toContain("no_manifest:pilot.october.Y@1");
  });

  it("fixture editions: tool inferred from the key, attributed to a Git-built package only when the pin agrees", () => {
    const fx = row({ lessonKey: "pilot.september.LSN2-PS-0901", contentOrigin: "fictional_fixture", date: "2026-09-04" });
    const base2 = row({ lessonKey: "pilot.ps.les-mots-du-jardin", versionNo: 2, contentOrigin: "fictional_fixture", date: "2026-09-03" });
    const base1 = { ...base2, versionNo: 1, content: { other: 1 }, visible: false, superseded: true };
    const inv = buildInventory([fx, base1, base2], [pkgOf([fx]), { ...pkgOf([]), lessons: [{ lessonKey: base1.lessonKey, versionNo: 1, contentPin: "0".repeat(64) }] }]);
    expect(inv.issues).toEqual([]);
    const by = new Map(inv.rows.map((r) => [`${r.lessonKey}@${r.versionNo}`, r]));
    expect(by.get("pilot.september.LSN2-PS-0901@1")).toMatchObject({ provenance: "reconciled-by-content-pin", tool: "docs/v2-phase04/tools/publish-batch.mjs" });
    expect(by.get("pilot.ps.les-mots-du-jardin@1")).toMatchObject({ provenance: "inferred-from-key", sourceCommit: null });
    expect(by.get("pilot.ps.les-mots-du-jardin@2")!.tool).toMatch(/publish-art\.mjs.*edition-2\.json/);
    expect(fixtureToolOf("pilot.ps.les-mots-du-jardin", 3)).toMatch(/not located in Git/);
    expect(fixtureToolOf("pilot.january.LSN2-MS-0107", 2)).toMatch(/--correct$/);
    expect(fixtureToolOf("pilot.october.LSN2-PS-1001", 1)).toBe("docs/v2-december/tools/publish-december.mjs");
    expect(fixtureToolOf("something.else", 1)).toBe("unknown");
  });

  it("consistencyIssues is empty for a clean history", () => {
    expect(consistencyIssues(buildInventory([v1, v2, other], [pkgOf([v1, v2, other])]).rows)).toEqual([]);
  });
});

describe("reconcile", () => {
  const inv = (rows: EditionRow[], pk: PackageFacts[]): InventoryRow[] => buildInventory(rows, pk).rows;
  it("compares visible content route by route and attributes fixture editions by key + content pin", () => {
    const fa = row({ lessonKey: "pilot.september.A", contentOrigin: "fictional_fixture", date: "2026-09-04" });
    const fb = row({ lessonKey: "pilot.ps.b", contentOrigin: "fictional_fixture", date: "2026-09-03", content: { fixture: "v2" } });
    const ca = { ...fa, contentOrigin: "canonical" };
    const cb = { ...fb, contentOrigin: "canonical", content: { git: "v1" } };
    const cc = row({ lessonKey: "synthetic.future.C", date: "2027-02-01" });
    const r = reconcile(inv([fa, fb], []), inv([ca, cb, cc], [pkgOf([ca, cb, cc])]));
    expect(r.summary).toMatchObject({ routes: 3, sameVisibleContent: 1, differentVisibleContent: 1, onlyInA: 0, onlyInB: 1, aEditions: 2, aReconciled: 1 });
    expect(r.routes.find((x) => x.verdict === "different_visible_content")!.route).toBe("PS/2026-09-03/1");
    expect(r.reconciledA.find((x) => x.lessonKey === "pilot.september.A")!.provenance).toBe("reconciled-by-content-pin");
  });
});

describe("review item 9: ledger derived from the database", () => {
  const a = row({ lessonKey: "pilot.october.A" });
  const b = row({ lessonKey: "pilot.october.B", published: false });
  const f = row({ lessonKey: "pilot.september.F", contentOrigin: "fictional_fixture" });
  it("holds every published canonical edition (never fixtures, never unpublished)", () => {
    expect(ledgerFromRows([b, f, a])).toEqual([{ lessonKey: "pilot.october.A", versionNo: 1, contentPin: pin(a.content) }]);
  });
  it("ledgerDiff names entries not published, pins that differ and published editions missing from the file", () => {
    const db = ledgerFromRows([a, row({ lessonKey: "pilot.october.C" })]);
    expect(ledgerDiff(db, db)).toEqual([]);
    const file = [
      { ...db[0]!, contentPin: "0".repeat(64) },
      { lessonKey: "pilot.october.Q", versionNo: 1, contentPin: "1".repeat(64) },
    ];
    expect(ledgerDiff(file, db)).toEqual(["missing_from_ledger:pilot.october.C@1", "not_published:pilot.october.Q@1", "pin_differs:pilot.october.A@1"]);
  });
});

describe("synthetic future fixture", () => {
  it("carries only placeholder texts and MED2-SYNTH media, distinct per lesson", () => {
    const l = placeholderLesson(3);
    const texts: string[] = [];
    const ids: string[] = [];
    const walk = (v: unknown, k = ""): void => {
      if (Array.isArray(v)) v.forEach((x) => walk(x));
      else if (v && typeof v === "object") for (const [kk, x] of Object.entries(v)) walk(x, kk);
      else if (typeof v === "string" && k.endsWith("Fr")) texts.push(v);
      else if (typeof v === "string" && k === "mediaId") ids.push(v);
    };
    walk(l);
    expect(texts.length).toBeGreaterThan(10);
    expect(texts.every((t) => t.startsWith("FICTIF "))).toBe(true);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((i) => i.startsWith("MED2-SYNTH-F3-"))).toBe(true);
    expect(digestOf(placeholderLesson(1))).not.toBe(digestOf(placeholderLesson(2)));
    expect(SYNTHETIC_KEY_PREFIX).toBe("synthetic.future");
  });
});
