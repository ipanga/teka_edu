/**
 * TEKA-V2-P07B1 TD-4 measurement: synthetic fixture stores of N manifests (each about 1,300 entries like the real
 * monthly roots, ~60% carried from the previous package, the rest new), then the app's own code:
 *   cold load (startup), warm load (per request), heap retained, lesson resolution, media serve, editorial check,
 *   canonical per-edition load, verifyManifestStore (release tool). Usage:
 *   tsx bench-store.ts <scratch dir> <out.json> [N ...]
 * Fictional bytes only; writes only under <scratch dir>. Run with --expose-gc for heap numbers.
 */
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as media from "../../../../src/server/v2/pilot/media";
import { verifyManifestStore } from "../../../../scripts/v2/release-lib";
import { pilotLesson } from "../../../../src/shared/contracts/v2/pilot";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const [scratch, out, ...ns] = process.argv.slice(2);
if (!scratch || !out) throw new Error("usage: bench-store.ts <scratch> <out.json> [N...]");
const SIZES = ns.length ? ns.map(Number) : [6, 16, 40, 120, 240, 512];
const ENTRIES = 1300;
const CARRY = 0.6;
const ELIG = "isolated_evaluation_only";
const gc = (globalThis as { gc?: () => void }).gc;
const heap = () => (gc?.(), gc?.(), process.memoryUsage().heapUsed);
const ms = (t: bigint) => Number(process.hrtime.bigint() - t) / 1e6;

function entry(n: number, rel = false) {
  const body = Buffer.from(`synthetic ${n}`);
  return {
    body,
    e: n % 3 === 0
      ? { mediaId: `MED2-SYN-${n}`, version: 1, kind: "illustration", mime: "image/png", sha256: sha(body), bytes: body.length, widthPx: 512, heightPx: 512, altFr: `Image synthétique ${n}.`, releaseEligibility: rel ? "invited_household_pilot" : ELIG }
      : { mediaId: `MED2-SYN-${n}`, version: 1, kind: "audio", mime: "audio/mpeg", sha256: sha(body), bytes: body.length, durationMs: 1500, transcriptFr: `Phrase synthétique numéro ${n}, dite lentement.`, releaseEligibility: rel ? "invited_household_pilot" : ELIG },
  };
}

/** N packages: package k carries CARRY of package k-1's ids and adds new ones. Returns digests and one lesson per package. */
function build(dir: string, n: number, release = false) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const digests: string[] = [];
  const lessons: { lesson: ReturnType<typeof pilotLesson.parse>; digest: string }[] = [];
  let prev: number[] = [];
  let nextId = 0;
  for (let k = 0; k < n; k++) {
    const carried = prev.slice(0, Math.floor(ENTRIES * CARRY));
    const ids = [...carried];
    while (ids.length < ENTRIES) ids.push(nextId++);
    const items = ids.map((i) => entry(i, release));
    const manifest = JSON.stringify({ schema: release ? "teka-v2-release-media/1" : "teka-v2-pilot-media/1", assets: items.map((x) => x.e) });
    const d = sha(manifest);
    const sub = path.join(dir, d);
    mkdirSync(sub);
    writeFileSync(path.join(sub, "manifest.json"), manifest);
    // Only the files the measured lesson needs (bytes are read per request, not at load).
    const own = items.slice(ENTRIES - 9);
    for (const x of own) writeFileSync(path.join(sub, `${x.e.sha256}.${x.e.kind === "audio" ? "mp3" : "png"}`), x.body);
    const a = own.filter((x) => x.e.kind === "audio").slice(0, 5).map((x) => x.e);
    const im = own.filter((x) => x.e.kind === "illustration").slice(0, 2).map((x) => x.e);
    const ref = (e: { mediaId: string; sha256: string }) => ({ mediaId: e.mediaId, version: 1, sha256: e.sha256 });
    const t = (e: unknown) => (e as { transcriptFr: string }).transcriptFr;
    if (a.length === 5 && im.length === 2) {
      lessons.push({
        digest: d,
        lesson: pilotLesson.parse({
          schema: "teka-v2-pilot/1", titleFr: `Leçon ${k}`, parentSummaryFr: "Votre enfant écoute un mot et montre l'image.", objectiveIds: ["LAN.VOC.PS.01"],
          activities: [{ key: "a", kind: "listen_and_choose", objectiveId: "LAN.VOC.PS.01", introFr: t(a[0]), introAudio: ref(a[0]!), introIllustration: ref(im[0]!), promptFr: t(a[1]), promptAudio: ref(a[1]!), helpFr: t(a[2]), helpAudio: ref(a[2]!), positiveFr: t(a[3]), positiveAudio: ref(a[3]!), retryFr: t(a[4]), retryAudio: ref(a[4]!),
            params: { choices: [{ key: "x", labelFr: "x", illustration: ref(im[0]!) }, { key: "y", labelFr: "y", illustration: ref(im[1]!) }], correctKey: "x" } }],
        }),
      });
    }
    digests.push(d);
    prev = ids;
  }
  return { digests, lessons };
}

const results: unknown[] = [];
const baseEnv = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1" };
for (const n of SIZES) {
  const dir = path.join(scratch, `store-${n}`);
  const { digests, lessons } = build(dir, n);
  const env = { ...baseEnv, TEKA_V2_PILOT_MEDIA_ROOT: dir, TEKA_V2_PILOT_MEDIA_MANIFESTS: [...digests].reverse().join(",") };
  const h0 = heap();
  let t = process.hrtime.bigint();
  const cold = await media.loadPilotFixtureStore(env);
  const coldMs = ms(t);
  if (!cold?.ok) throw new Error(`load ${n}: ${JSON.stringify(cold)}`);
  const h1 = heap();
  const warm: number[] = [];
  for (let i = 0; i < 20; i++) {
    t = process.hrtime.bigint();
    const w = await media.loadPilotFixtureStore(env);
    warm.push(ms(t));
    if (!w?.ok || w.store !== cold.store) throw new Error("warm store rebuilt");
  }
  warm.sort((a, b) => a - b);
  // Resolution of the LAST package's lesson (worst case: canonical order scan) and of every package's lesson.
  t = process.hrtime.bigint();
  let resolved = 0;
  for (const l of lessons) if (media.pilotMediaIndexFor(l.lesson, cold.store.indexes)) resolved++;
  const resolveAllMs = ms(t);
  const last = lessons.at(-1)!;
  t = process.hrtime.bigint();
  const check = await media.checkPilotLessonMedia(last.lesson, env);
  const checkMs = ms(t);
  const use = last.lesson.activities[0]!.params as { choices: { illustration: { mediaId: string; sha256: string } }[] };
  const g = { sha256: use.choices[1]!.illustration.sha256, refs: [{ key: `${use.choices[1]!.illustration.mediaId}@1`, kind: "illustration" as const }] };
  const serve: number[] = [];
  for (let i = 0; i < 20; i++) {
    t = process.hrtime.bigint();
    const res = await media.servePilotMedia(g, new Request("http://l/x"), "r", env);
    serve.push(ms(t));
    if (res.status !== 200) throw new Error(`serve ${res.status}`);
  }
  serve.sort((a, b) => a - b);
  // Canonical (release tool) store verification of all N digests, store made read-only as the tool requires.
  const rel = path.join(scratch, `release-${n}`);
  const r = build(rel, n, true);
  for (const d of r.digests) chmodSync(path.join(rel, d), 0o555);
  chmodSync(rel, 0o555);
  t = process.hrtime.bigint();
  await verifyManifestStore(rel, r.digests);
  const verifyMs = ms(t);
  // Canonical app path: one per-edition load (re-read + re-hash each request; parse cached per directory).
  const relEnv = { TEKA_V2_RELEASE: "canonical_pilot", TEKA_V2_RELEASE_CONFIRM: "invited_households_only", TEKA_ENV: "test", DATABASE_URL: baseEnv.DATABASE_URL, TEKA_V2_RELEASE_MEDIA_ROOT: rel };
  await media.loadPilotMediaIndex(relEnv, r.digests.at(-1));
  const canon: number[] = [];
  for (let i = 0; i < 20; i++) {
    t = process.hrtime.bigint();
    const x = await media.loadPilotMediaIndex(relEnv, r.digests.at(-1));
    canon.push(ms(t));
    if (!x.ok) throw new Error("canonical load");
  }
  canon.sort((a, b) => a - b);
  for (const d of r.digests) chmodSync(path.join(rel, d), 0o755);
  chmodSync(rel, 0o755);
  const row = {
    manifests: n,
    entriesPerManifest: ENTRIES,
    distinctDigests: cold.store.holders.size,
    sharedRefs: cold.store.shared.byRef.size,
    coldLoadMs: +coldMs.toFixed(1),
    warmLoadMsMedian: +warm[10]!.toFixed(2),
    warmLoadMsP95: +warm[18]!.toFixed(2),
    heapRetainedMiB: gc ? +((h1 - h0) / 2 ** 20).toFixed(1) : null,
    lessonsResolved: `${resolved}/${lessons.length}`,
    resolveAllLessonsMs: +resolveAllMs.toFixed(1),
    editorialCheckMs: +checkMs.toFixed(2),
    editorialCheckOk: check.ok && check.issues.length === 0,
    serveMsMedian: +serve[10]!.toFixed(2),
    releaseVerifyManifestStoreMs: +verifyMs.toFixed(0),
    canonicalPerEditionLoadMsMedian: +canon[10]!.toFixed(2),
    rssMiB: +(process.memoryUsage().rss / 2 ** 20).toFixed(0),
  };
  console.log(JSON.stringify(row));
  results.push(row);
  rmSync(dir, { recursive: true, force: true });
  rmSync(rel, { recursive: true, force: true });
}
writeFileSync(out, JSON.stringify({ node: process.version, platform: `${process.platform}/${process.arch}`, at: new Date().toISOString(), results }, null, 2));
