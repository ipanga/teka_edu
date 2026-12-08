/**
 * TEKA-V2-P07B1 release inventory (pure; docs/v2-phase07b1/ops/README.md). No database, file or network access here:
 * release-replay.ts reads the rows and the release manifests and passes them in.
 *
 * One row per edition ever created: route (month, grade, date, slot), lesson key, version, content pin (digestOf of the
 * stored content, the builder's pin), the stored SQL digest, manifest digest, source commit, publication tool, status.
 * Provenance is explicit about its basis: "release-manifest" (canonical edition: the package that published it),
 * "reconciled-by-content-pin" (a fixture edition whose key and pin equal a canonical package edition built from Git),
 * or "inferred-from-key" (fixture tool named from the key pattern; no receipt read).
 */
import { canonicalJson } from "../../../src/server/v2/application/importer";
import { digestOf } from "../release-lib";
import type { LedgerEntry } from "./lib";

export const INVENTORY_SCHEMA = "teka-v2-release-inventory/1";
export const RECONCILE_SCHEMA = "teka-v2-release-reconciliation/1";

export type EditionRow = {
  lessonKey: string;
  versionNo: number;
  grade: string;
  date: string;
  slot: number;
  content: unknown;
  dbContentSha256: string;
  contentOrigin: string;
  published: boolean;
  visible: boolean;
  superseded: boolean;
  withdrawn: boolean;
  /** Canonical DB: edition_approval.media_manifest_sha256; fixture DB: the manifest the server resolves it from. */
  manifestSha256: string | null;
};

/** What a release manifest (release-manifest.json) says about the editions its package published. */
export type PackageFacts = {
  packageSha256: string;
  mediaManifestSha256: string;
  contentCommit: string;
  builderCommit: string | null;
  builderDirty: boolean | null;
  monthName: string;
  lessons: { lessonKey: string; versionNo: number; contentPin: string }[];
};

export type Status = "visible" | "superseded" | "withdrawn" | "published_not_visible" | "unpublished";
export type InventoryRow = {
  month: string;
  grade: string;
  date: string;
  slot: number;
  lessonKey: string;
  versionNo: number;
  contentPin: string;
  dbContentSha256: string;
  contentOrigin: string;
  manifestSha256: string | null;
  sourceCommit: string | null;
  builderCommit: string | null;
  packageSha256: string | null;
  tool: string;
  provenance: "release-manifest" | "reconciled-by-content-pin" | "inferred-from-key" | "unknown";
  status: Status;
};

const statusOf = (r: EditionRow): Status => (r.withdrawn ? "withdrawn" : r.superseded ? "superseded" : r.visible ? "visible" : r.published ? "published_not_visible" : "unpublished");

/** Fixture publication tool from the key pattern (inference only, labelled as such). */
export function fixtureToolOf(lessonKey: string, versionNo: number): string {
  if (/^pilot\.(ps|ms|gs)\.[a-z0-9-]+$/.test(lessonKey))
    return versionNo === 1
      ? "Phase 03 pilot seed (content/v2/pilot baseline)"
      : versionNo === 2
        ? "fixture editorial API via the Phase 03 restore scratch publish-art.mjs (2026-12-04; recovered in 07-C, source content/v2/pilot/*-edition-2.json)"
        : "fixture editorial API, later version (source file not located in Git)";
  if (lessonKey.startsWith("pilot.september.")) return "docs/v2-phase04/tools/publish-batch.mjs";
  if (/^pilot\.(october|november|december|january)\./.test(lessonKey)) return versionNo === 1 ? "docs/v2-december/tools/publish-december.mjs" : "docs/v2-december/tools/publish-december.mjs --correct";
  if (lessonKey.startsWith("synthetic.future.")) return "package-builder synthetic-future (test fixture)";
  return "unknown";
}

export const CANONICAL_TOOL = "package-builder build + release-lib publishPackage";

export function buildInventory(rows: readonly EditionRow[], packages: readonly PackageFacts[]): { rows: InventoryRow[]; issues: string[] } {
  const issues: string[] = [];
  const byEdition = new Map<string, { p: PackageFacts; pin: string }>();
  for (const p of packages)
    for (const l of p.lessons) {
      const k = `${l.lessonKey}@${l.versionNo}`;
      const seen = byEdition.get(k);
      if (seen && seen.pin !== l.contentPin) issues.push(`package_pin_conflict:${k}`);
      if (!seen) byEdition.set(k, { p, pin: l.contentPin });
    }
  const out = rows.map((r): InventoryRow => {
    const contentPin = digestOf(r.content);
    const k = `${r.lessonKey}@${r.versionNo}`;
    const canonical = r.contentOrigin === "canonical";
    const pkgHit = byEdition.get(k);
    if (canonical && pkgHit && pkgHit.pin !== contentPin) issues.push(`package_pin_mismatch:${k}`);
    if (canonical && !pkgHit) issues.push(`canonical_without_package:${k}`);
    // A fixture edition is only ATTRIBUTED to a package built from Git when key, version and content pin all agree.
    const hit = pkgHit && pkgHit.pin === contentPin ? pkgHit : undefined;
    return {
      month: r.date.slice(0, 7),
      grade: r.grade,
      date: r.date,
      slot: r.slot,
      lessonKey: r.lessonKey,
      versionNo: r.versionNo,
      contentPin,
      dbContentSha256: r.dbContentSha256,
      contentOrigin: r.contentOrigin,
      manifestSha256: r.manifestSha256,
      sourceCommit: hit ? hit.p.contentCommit : null,
      builderCommit: hit ? hit.p.builderCommit : null,
      packageSha256: hit ? hit.p.packageSha256 : null,
      tool: canonical ? CANONICAL_TOOL : fixtureToolOf(r.lessonKey, r.versionNo),
      provenance: canonical ? (hit ? "release-manifest" : "unknown") : hit ? "reconciled-by-content-pin" : "inferred-from-key",
      status: statusOf(r),
    };
  });
  out.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.grade !== b.grade ? (a.grade < b.grade ? -1 : 1) : a.slot !== b.slot ? a.slot - b.slot : a.lessonKey !== b.lessonKey ? (a.lessonKey < b.lessonKey ? -1 : 1) : a.versionNo - b.versionNo));
  issues.push(...consistencyIssues(out));
  return { rows: out, issues };
}

/**
 * Structural consistency of one inventory: at most one visible edition per route; per key, versions 1..n without gap,
 * every version below the newest superseded, the newest not superseded; every published edition has a manifest.
 */
export function consistencyIssues(rows: readonly InventoryRow[]): string[] {
  const issues: string[] = [];
  const visible = new Map<string, number>();
  const byKey = new Map<string, InventoryRow[]>();
  for (const r of rows) {
    if (r.status === "visible") visible.set(`${r.grade}/${r.date}/${r.slot}`, (visible.get(`${r.grade}/${r.date}/${r.slot}`) ?? 0) + 1);
    (byKey.get(r.lessonKey) ?? byKey.set(r.lessonKey, []).get(r.lessonKey)!).push(r);
    if (r.status !== "unpublished" && r.manifestSha256 === null) issues.push(`no_manifest:${r.lessonKey}@${r.versionNo}`);
  }
  for (const [route, n] of visible) if (n > 1) issues.push(`route_visible_twice:${route}`);
  for (const [key, list] of byKey) {
    const v = list.map((r) => r.versionNo).sort((a, b) => a - b);
    if (v.some((x, i) => x !== i + 1)) issues.push(`version_gap:${key}`);
    const newest = Math.max(...v);
    for (const r of list) {
      if (r.versionNo < newest && r.status !== "superseded" && r.status !== "withdrawn") issues.push(`old_version_not_superseded:${key}@${r.versionNo}`);
      if (r.versionNo === newest && r.status === "superseded") issues.push(`newest_superseded:${key}`);
    }
  }
  return issues;
}

export type RouteComparison = {
  route: string;
  verdict: "same_visible_content" | "different_visible_content" | "only_in_a" | "only_in_b";
  a: { lessonKey: string; versionNo: number; contentPin: string } | null;
  b: { lessonKey: string; versionNo: number; contentPin: string } | null;
};

/**
 * Route-by-route comparison of the VISIBLE editions of two inventories (e.g. the fixture preview and the canonical
 * replay), and reconciliation of A's provenance: an A edition without a release manifest whose key and content pin
 * equal a B edition backed by a release manifest gets B's source commit (basis "reconciled-by-content-pin").
 */
export function reconcile(a: readonly InventoryRow[], b: readonly InventoryRow[]) {
  const vis = (rows: readonly InventoryRow[]) => new Map(rows.filter((r) => r.status === "visible").map((r) => [`${r.grade}/${r.date}/${r.slot}`, r] as const));
  const va = vis(a);
  const vb = vis(b);
  const routes: RouteComparison[] = [];
  for (const route of [...new Set([...va.keys(), ...vb.keys()])].sort()) {
    const x = va.get(route) ?? null;
    const y = vb.get(route) ?? null;
    const pick = (r: InventoryRow | null) => (r ? { lessonKey: r.lessonKey, versionNo: r.versionNo, contentPin: r.contentPin } : null);
    routes.push({ route, verdict: !x ? "only_in_b" : !y ? "only_in_a" : x.contentPin === y.contentPin ? "same_visible_content" : "different_visible_content", a: pick(x), b: pick(y) });
  }
  const sourceOf = new Map(b.filter((r) => r.provenance === "release-manifest").map((r) => [`${r.lessonKey}|${r.contentPin}`, r] as const));
  const reconciled = a.map((r) => {
    if (r.provenance === "release-manifest") return r;
    const hit = sourceOf.get(`${r.lessonKey}|${r.contentPin}`);
    return hit ? { ...r, sourceCommit: hit.sourceCommit, builderCommit: hit.builderCommit, provenance: "reconciled-by-content-pin" as const } : r;
  });
  const count = (v: RouteComparison["verdict"]) => routes.filter((r) => r.verdict === v).length;
  return {
    routes,
    reconciledA: reconciled,
    summary: {
      routes: routes.length,
      sameVisibleContent: count("same_visible_content"),
      differentVisibleContent: count("different_visible_content"),
      onlyInA: count("only_in_a"),
      onlyInB: count("only_in_b"),
      aEditions: a.length,
      aReconciled: reconciled.filter((r) => r.provenance === "reconciled-by-content-pin" || r.provenance === "release-manifest").length,
    },
  };
}

/** Review item 9: the ledger derived from the database (every PUBLISHED canonical edition), not from an operator file. */
export function ledgerFromRows(rows: readonly EditionRow[]): LedgerEntry[] {
  return rows
    .filter((r) => r.published && r.contentOrigin === "canonical")
    .map((r) => ({ lessonKey: r.lessonKey, versionNo: r.versionNo, contentPin: digestOf(r.content) }))
    .sort((x, y) => (x.lessonKey === y.lessonKey ? x.versionNo - y.versionNo : x.lessonKey < y.lessonKey ? -1 : 1));
}

/** Differences between an operator ledger file and the database-derived ledger (empty = identical). */
export function ledgerDiff(file: readonly LedgerEntry[], db: readonly LedgerEntry[]): string[] {
  const k = (p: LedgerEntry) => `${p.lessonKey}@${p.versionNo}`;
  const fm = new Map(file.map((p) => [k(p), p.contentPin]));
  const dm = new Map(db.map((p) => [k(p), p.contentPin]));
  const out: string[] = [];
  for (const [key, pin] of fm) if (!dm.has(key)) out.push(`not_published:${key}`);
  else if (dm.get(key) !== pin) out.push(`pin_differs:${key}`);
  for (const key of dm.keys()) if (!fm.has(key)) out.push(`missing_from_ledger:${key}`);
  return out.sort();
}

export const inventoryText = (doc: unknown) => canonicalJson(doc) + "\n";

/** TSV view (one line per edition) for reading and diffing. */
export function inventoryTsv(rows: readonly InventoryRow[]): string {
  const cols = ["month", "grade", "date", "slot", "lessonKey", "versionNo", "status", "contentPin", "dbContentSha256", "manifestSha256", "sourceCommit", "builderCommit", "packageSha256", "tool", "provenance"] as const;
  return [cols.join("\t"), ...rows.map((r) => cols.map((c) => String(r[c] ?? "")).join("\t"))].join("\n") + "\n";
}
