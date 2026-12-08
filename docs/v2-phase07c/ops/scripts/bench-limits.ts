/**
 * Phase 07-C ops: memory of the media manifest paths with a 512-manifest store, run INSIDE a container limited like
 * production (0.75 vCPU / 512 MiB, swap off, 256 pids). Synthetic, fictional bytes (same generator shape as
 * docs/v2-phase07b1/media/scripts/bench-store.ts: 1,300 entries per manifest, 60 % carried from the previous package).
 *   tsx bench-limits.ts build <scratch> <N>            write a release store and a fixture store of N manifests
 *   tsx bench-limits.ts canonical <scratch> <N> <out>  production path: per-edition loads over ALL N digests, 3 rounds
 *                                                      (worst case for the LRU 64 cache: every load a different manifest)
 *   tsx bench-limits.ts fixture <scratch> <N> <out>    preview-style store: every listed manifest resident
 *   tsx bench-limits.ts verify <scratch> <N> <out>     release tool verifyManifestStore over all N (operator container)
 * Reads cgroup v2 memory.current / memory.peak of the container itself.
 */
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as media from "../../../../src/server/v2/pilot/media";
import { verifyManifestStore } from "../../../../scripts/v2/release-lib";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const [mode, scratch, nArg, out] = process.argv.slice(2);
const N = Number(nArg);
const ENTRIES = 1300, CARRY = 0.6;
const cg = (f: string) => { try { return Number(readFileSync(`/sys/fs/cgroup/${f}`, "utf8").trim()); } catch { return null; } };
const mib = (x: number | null) => (x == null ? null : +(x / 2 ** 20).toFixed(1));
const stat = () => { try { const m = Object.fromEntries(readFileSync("/sys/fs/cgroup/memory.stat", "utf8").trim().split("\n").map((l) => l.split(" "))); return { anonMiB: mib(Number(m.anon)), fileCacheMiB: mib(Number(m.file)) }; } catch { return {}; } };
const snap = (label: string) => ({ label, ...stat(), rssMiB: mib(process.memoryUsage().rss), heapUsedMiB: mib(process.memoryUsage().heapUsed), cgroupCurrentMiB: mib(cg("memory.current")), cgroupPeakMiB: mib(cg("memory.peak")) });

function build(dir: string, release: boolean): string[] {
  mkdirSync(dir, { recursive: true });
  const digests: string[] = [];
  let prev: number[] = [], next = 0;
  for (let k = 0; k < N; k++) {
    const ids = prev.slice(0, Math.floor(ENTRIES * CARRY));
    while (ids.length < ENTRIES) ids.push(next++);
    const assets = ids.map((n) => {
      const body = Buffer.from(`synthetic ${n}`);
      return n % 3 === 0
        ? { mediaId: `MED2-SYN-${n}`, version: 1, kind: "illustration", mime: "image/png", sha256: sha(body), bytes: body.length, widthPx: 512, heightPx: 512, altFr: `Image synthétique ${n}.`, releaseEligibility: release ? "invited_household_pilot" : "isolated_evaluation_only" }
        : { mediaId: `MED2-SYN-${n}`, version: 1, kind: "audio", mime: "audio/mpeg", sha256: sha(body), bytes: body.length, durationMs: 1500, transcriptFr: `Phrase synthétique numéro ${n}, dite lentement.`, releaseEligibility: release ? "invited_household_pilot" : "isolated_evaluation_only" };
    });
    const manifest = JSON.stringify({ schema: release ? "teka-v2-release-media/1" : "teka-v2-pilot-media/1", assets });
    const d = sha(manifest);
    mkdirSync(path.join(dir, d));
    writeFileSync(path.join(dir, d, "manifest.json"), manifest);
    digests.push(d);
    prev = ids;
  }
  writeFileSync(path.join(dir, "digests.txt"), digests.join("\n"));
  if (release) { for (const d of digests) chmodSync(path.join(dir, d), 0o555); chmodSync(dir, 0o555); }
  return digests;
}
const digestsOf = (dir: string) => readFileSync(path.join(dir, "digests.txt"), "utf8").split("\n").filter(Boolean);

async function main() {
  const rel = path.join(scratch, `release-${N}`), fix = path.join(scratch, `fixture-${N}`);
  if (mode === "build") {
    if (!existsSync(rel)) build(rel, true);
    if (!existsSync(fix)) build(fix, false);
    console.log(JSON.stringify({ built: N, rel, fix }));
    return;
  }
  const rows: unknown[] = [snap("start (node + app modules loaded)")];
  const t0 = Date.now();
  if (mode === "canonical") {
    const digests = digestsOf(rel);
    const env = { TEKA_V2_RELEASE: "canonical_pilot", TEKA_V2_RELEASE_CONFIRM: "invited_households_only", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1", TEKA_V2_RELEASE_MEDIA_ROOT: rel };
    for (let round = 0; round < 3; round++) {
      const lat: number[] = [];
      for (const d of digests) { const t = process.hrtime.bigint(); const r = await media.loadPilotMediaIndex(env, d); lat.push(Number(process.hrtime.bigint() - t) / 1e6); if (!r.ok) throw new Error("load " + d + " " + JSON.stringify(r)); }
      lat.sort((a, b) => a - b);
      rows.push({ ...snap(`after round ${round + 1}: ${N} distinct per-edition loads`), loadMsMedian: +lat[lat.length >> 1]!.toFixed(2), loadMsP95: +lat[Math.floor(lat.length * 0.95)]!.toFixed(2) });
    }
  } else if (mode === "fixture") {
    const digests = digestsOf(fix);
    const env = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1", TEKA_V2_PILOT_MEDIA_ROOT: fix, TEKA_V2_PILOT_MEDIA_MANIFESTS: digests.join(",") };
    const r = await media.loadPilotFixtureStore(env);
    if (!r?.ok) throw new Error("fixture load " + JSON.stringify(r));
    rows.push({ ...snap(`after fixture store load (${N} resident)`), coldLoadMs: Date.now() - t0 });
    const t = process.hrtime.bigint(); await media.loadPilotFixtureStore(env);
    rows.push({ ...snap("after one warm request"), warmMs: +(Number(process.hrtime.bigint() - t) / 1e6).toFixed(2) });
  } else if (mode === "verify") {
    await verifyManifestStore(rel, digestsOf(rel));
    rows.push({ ...snap(`after verifyManifestStore of ${N}`), ms: Date.now() - t0 });
  } else throw new Error("mode");
  const res = { mode, manifests: N, node: process.version, platform: `${process.platform}/${process.arch}`, cgroupMax: cg("memory.max"), cpuMax: (() => { try { return readFileSync("/sys/fs/cgroup/cpu.max", "utf8").trim(); } catch { return null; } })(), heapLimitMiB: mib((await import("node:v8")).getHeapStatistics().heap_size_limit), rows };
  writeFileSync(out!, JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res));
}
main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
