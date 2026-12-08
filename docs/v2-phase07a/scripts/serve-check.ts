// P07A, offline, the APP's own player-side and serving code (no database): for every v1 November edition that
// media-root-v5 cannot serve, what the family player gets (resolvePilotMedia: the media map family.ts mediaFor returns,
// all-or-nothing) and what the daily media route answers for each pinned digest (servePilotMedia, with the grant
// pilotMediaGrantFrom computes from the edition row, i.e. a child holding an attempt on that edition), under
//   (a) TEKA_V2_PILOT_MEDIA_ROOT = media-root-v5 (today's single root), and
//   (b) the append-only fixture store [v5, v1] (TEKA_V2_PILOT_MEDIA_MANIFESTS).
// The database half (which editions a child is entitled to, RLS) is NOT exercised here; see MEDIA-HISTORY.md.
// Usage (cwd: worktree): node_modules/.bin/tsx docs/v2-phase07a/scripts/serve-check.ts <november-evidence-dir> <store-dir> <v1-content-rev> OUT.json
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { canonicalJson } from "../../../src/server/v2/pilot/authoring";
import { PilotMediaError, pilotMediaGrantFrom, resolvePilotMedia, servePilotMedia } from "../../../src/server/v2/pilot/media";
import { mediaRefKey } from "../../../src/shared/contracts/v2/media";
import { pilotMediaUses } from "../../../src/shared/contracts/v2/pilot";
import { indexOfManifest, monthCandidateFiles, pinCandidates } from "../../../scripts/v2/media-history";

const [dir, store, rev, out] = process.argv.slice(2);
if (!dir || !store || !rev || !out) throw new Error("usage: serve-check.ts <november-evidence-dir> <store-dir> <v1-content-rev> OUT.json");
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
// A syntactically local, disposable database name: only the capability gate reads it; nothing connects.
const BASE = { TEKA_ENV: "test", TEKA_V2_FOUNDATION: "fixture", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:45530/teka_test_p07a_media_offline" };
const ENVS: Record<string, Record<string, string>> = {
  v5_alone: { ...BASE, TEKA_V2_PILOT_MEDIA_ROOT: path.join(dir, "media-root-v5") },
  store_v5_v1: { ...BASE, TEKA_V2_PILOT_MEDIA_ROOT: store, TEKA_V2_PILOT_MEDIA_MANIFESTS: readFileSync(path.join(store, "manifests.txt"), "utf8").trim().split("\n").join(",") },
};

(async () => {
  const v1 = await pinCandidates(monthCandidateFiles(process.cwd(), "november", rev), await indexOfManifest(path.join(dir, "media-root-v1", "manifest.json")));
  const head = await pinCandidates(monthCandidateFiles(process.cwd(), "november", null), await indexOfManifest(path.join(dir, "media-root-v5", "manifest.json")));
  const superseded = v1.filter((p) => canonicalJson(p.content) !== canonicalJson(head.find((h) => h.slot === p.slot)!.content));
  const childId = randomUUID();
  const report: Record<string, unknown> = { contentRevision: rev, supersededEditions: superseded.map((p) => p.slot) };
  for (const [name, env] of Object.entries(ENVS)) {
    // resolvePilotMedia reads process.env (as in the server): set exactly this env for the duration of the run.
    for (const k of ["TEKA_ENV", "TEKA_V2_FOUNDATION", "DATABASE_URL", "TEKA_V2_PILOT_MEDIA_ROOT", "TEKA_V2_PILOT_MEDIA_MANIFESTS"]) delete process.env[k];
    Object.assign(process.env, env);
    const player: Record<string, unknown> = {};
    let served = 0;
    let notFound = 0;
    let other = 0;
    let hashOk = 0;
    const digests = new Set<string>();
    for (const p of superseded) {
      const uses = pilotMediaUses(p.content);
      try {
        const m = await resolvePilotMedia(p.content, childId);
        const all: Record<string, { src: string }> = { ...m.illustrations, ...m.audio };
        const refs = new Set(uses.map((u) => mediaRefKey(u.ref)));
        player[p.slot] = { media: Object.keys(all).length, refs: refs.size, srcIsPinnedDigest: uses.every((u) => all[mediaRefKey(u.ref)]?.src.includes(`/${u.ref.sha256}?`) === true) };
      } catch (e) {
        player[p.slot] = { media: 0, error: e instanceof PilotMediaError ? e.code : "other", issues: e instanceof PilotMediaError ? e.issues.length : null };
      }
      const row = { content: p.content, activity_count: p.content.activities.length, digest_ok: true };
      for (const d of new Set(uses.map((u) => u.ref.sha256))) {
        digests.add(d);
        const grant = pilotMediaGrantFrom([row], d)!;
        const r = await servePilotMedia(grant, new Request(`http://localhost/api/v2/pilot/media/${d}?child=${childId}`), "p07a", env);
        if (r.status === 200) {
          served += 1;
          if (sha(new Uint8Array(await r.arrayBuffer())) === d) hashOk += 1;
        } else if (r.status === 404) notFound += 1;
        else other += 1;
      }
    }
    report[name] = { player, mediaRoute: { requests: served + notFound + other, distinctDigests: digests.size, status200: served, bodyHashMatchesDigest: hashOk, status404: notFound, other } };
  }
  writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  console.info(JSON.stringify(report, null, 2));
})().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
