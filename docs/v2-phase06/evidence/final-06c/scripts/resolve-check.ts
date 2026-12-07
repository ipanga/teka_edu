// Offline, with the APP's own code: every visible edition's media against the multi-month fixture store.
// Usage (cwd: worktree): npx tsx /private/tmp/teka-p06c-final/resolve-check.ts STORE VISIBLE.tsv OUT.json
import { readFileSync, writeFileSync } from "node:fs";
import { loadPilotFixtureIndexes, pilotMediaIndexFor, pilotMediaIssues } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses } from "@/shared/contracts/v2/pilot";

const [store, visible, out] = process.argv.slice(2);
const manifests = readFileSync(`${store}/manifests.txt`, "utf8").trim().split("\n");
const env = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:45530/teka_test_p06c_final", TEKA_V2_PILOT_MEDIA_ROOT: store, TEKA_V2_PILOT_MEDIA_MANIFESTS: manifests.join(",") };
(async () => {
  const loaded = await loadPilotFixtureIndexes(env);
  if (!loaded?.ok) throw new Error(`store did not load: ${JSON.stringify(loaded)}`);
  const byMonth: Record<string, { editions: number; resolved: number; unresolved: number; uses: number; refs: Set<string>; digests: Set<string>; manifest: Record<string, number> }> = {};
  const unresolved: string[] = [];
  for (const line of readFileSync(visible, "utf8").trim().split("\n")) {
    const [date, grade, id, content] = line.split("\t");
    const m = (byMonth[date!.slice(0, 7)] ??= { editions: 0, resolved: 0, unresolved: 0, uses: 0, refs: new Set(), digests: new Set(), manifest: {} });
    m.editions += 1;
    const lesson = pilotLesson.parse(JSON.parse(content!));
    const idx = pilotMediaIndexFor(lesson, loaded.indexes);
    if (!idx) {
      m.unresolved += 1;
      unresolved.push(`${date} ${grade} ${id}: ${pilotMediaIssues(lesson, loaded.indexes[0]!).slice(0, 3).join(" ")}`);
      continue;
    }
    m.resolved += 1;
    const which = String(manifests.indexOf(idx.manifestSha256!));
    m.manifest[which] = (m.manifest[which] ?? 0) + 1;
    for (const u of pilotMediaUses(lesson)) {
      m.uses += 1;
      m.refs.add(mediaRefKey(u.ref));
      m.digests.add(u.ref.sha256);
    }
  }
  const report = {
    store: "media-store (" + manifests.length + " manifests, manifests.txt order: " + manifests.map((d) => d.slice(0, 12)).join(", ") + ")",
    months: Object.fromEntries(Object.entries(byMonth).map(([k, v]) => [k, { editions: v.editions, resolved: v.resolved, unresolved: v.unresolved, mediaUses: v.uses, distinctRefs: v.refs.size, distinctFiles: v.digests.size, resolvedByManifestIndex: v.manifest }])),
    unresolved,
  };
  writeFileSync(out!, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
})();
