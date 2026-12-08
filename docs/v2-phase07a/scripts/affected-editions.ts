// Q1 (offline, the APP's own resolver): which November editions pinned to media-root-v1 cannot be served by a later
// root, and which mediaId@version changed bytes or disappeared between roots. Reads manifests and media files only.
// Usage (cwd: worktree): node_modules/.bin/tsx docs/v2-phase07a/scripts/affected-editions.ts <november-evidence-dir> <v1-content-rev> OUT.json
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { canonicalJson } from "../../../src/server/v2/pilot/authoring";
import { checkEditionMedia, indexOfManifest, monthCandidateFiles, pinCandidates } from "../../../scripts/v2/media-history";

const [dir, rev, out] = process.argv.slice(2);
if (!dir || !rev || !out) throw new Error("usage: affected-editions.ts <november-evidence-dir> <v1-content-rev> OUT.json");
const repo = process.cwd();
type Asset = { mediaId: string; version: number; sha256: string; kind: string };

(async () => {
  const roots = [1, 2, 3, 4, 5].map((v) => path.join(dir, `media-root-v${v}`, "manifest.json"));
  const assets = roots.map((f) => new Map((JSON.parse(readFileSync(f, "utf8")) as { assets: Asset[] }).assets.map((a) => [`${a.mediaId}@${a.version}`, a])));
  const pairwise: Record<string, { changedBytes: string[]; dropped: string[] }> = {};
  for (let a = 0; a < 5; a++)
    for (let b = a + 1; b < 5; b++) {
      const A = assets[a]!;
      const B = assets[b]!;
      pairwise[`v${a + 1}->v${b + 1}`] = {
        changedBytes: [...A.keys()].filter((k) => B.has(k) && B.get(k)!.sha256 !== A.get(k)!.sha256).sort(),
        dropped: [...A.keys()].filter((k) => !B.has(k)).sort(),
      };
    }
  const v1 = await indexOfManifest(roots[0]!);
  const files = monthCandidateFiles(repo, "november", rev);
  const pinned = await pinCandidates(files, v1); // throws unless all 63 v1-era lessons pin and resolve in v1
  const rows = pinned.map((p) => ({ id: p.slot, lessonKey: `pilot.november.${p.lessonId}`, versionNo: 1, grade: p.grade, date: p.date, content: p.content, state: "pinned_v1", attempts: 0 }));
  const perRoot: Record<string, unknown> = {};
  for (let v = 1; v <= 5; v++) {
    const idx = await indexOfManifest(roots[v - 1]!);
    const single = await checkEditionMedia(rows, { mode: "fixture", indexes: [idx] });
    perRoot[`v${v}`] = {
      resolved: single.resolved,
      unresolved: single.unresolved,
      unresolvedEditions: single.results.filter((r) => r.issues.length > 0).map((r) => ({ slot: `${r.date}/${r.grade}`, lessonKey: r.lessonKey, issues: r.issues })),
    };
  }
  const v5 = await indexOfManifest(roots[4]!);
  const store = await checkEditionMedia(rows, { mode: "fixture", indexes: [v5, v1] });
  // The edition set a database holds after the --correct run: every v1 edition (kept, superseded or visible) plus a
  // version 2 for every slot whose current-tree content (pinned to v5) differs (what planCorrect calls to_correct).
  const head = await pinCandidates(monthCandidateFiles(repo, "november", null), v5);
  const changed = head.filter((h) => canonicalJson(h.content) !== canonicalJson(pinned.find((p) => p.slot === h.slot)!.content));
  const after = [
    ...rows.map((r) => ({ ...r, state: changed.some((c) => c.slot === r.id) ? "superseded" : "visible" })),
    ...changed.map((p) => ({ id: p.slot, lessonKey: `pilot.november.${p.lessonId}`, versionNo: 2, grade: p.grade, date: p.date, content: p.content, state: "visible", attempts: 0 })),
  ];
  const sumUp = (r: Awaited<ReturnType<typeof checkEditionMedia>>) => ({
    editions: r.editions,
    resolved: r.resolved,
    unresolved: r.unresolved,
    unresolvedEditions: r.results.filter((x) => x.issues.length > 0).map((x) => `${x.date}/${x.grade} v${x.versionNo} ${x.state}`),
    byStateAndManifest: r.results.reduce<Record<string, number>>((m, x) => ((m[`${x.state} v${x.versionNo} -> ${String(x.manifest)}`] = (m[`${x.state} v${x.versionNo} -> ${String(x.manifest)}`] ?? 0) + 1), m), {}),
    filesVerified: r.bytesChecked,
  });
  const afterCorrection = {
    corrected: changed.length,
    unchanged: head.length - changed.length,
    servedBy_v5_alone: sumUp(await checkEditionMedia(after, { mode: "fixture", indexes: [v5] })),
    servedByStore_v5_then_v1: sumUp(await checkEditionMedia(after, { mode: "fixture", indexes: [v5, v1] })),
  };
  const report = {
    contentRevision: rev,
    lessons: rows.length,
    manifestSha256: Object.fromEntries(roots.map((f, i) => [`v${i + 1}`, createHash("sha256").update(readFileSync(f)).digest("hex")])),
    pairwise,
    v1PinnedEditionsServedBy: perRoot,
    afterCorrection,
    v1PinnedEditionsServedByStore_v5_then_v1: { resolved: store.resolved, unresolved: store.unresolved, byManifest: store.results.reduce<Record<string, number>>((m, r) => ((m[String(r.manifest)] = (m[String(r.manifest)] ?? 0) + 1), m), {}), bytesChecked: store.bytesChecked },
  };
  writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ ...report, pairwise: Object.fromEntries(Object.entries(pairwise).map(([k, v]) => [k, { changedBytes: v.changedBytes.length, dropped: v.dropped.length }])) }, null, 2));
})().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
