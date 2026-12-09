/**
 * TEKA-V2-P07B1 TD-2 / TD-4 regression: the fixture media store (src/server/v2/pilot/media.ts header « Fixture store »)
 * resolves every edition against a manifest that resolves it ENTIRELY, whatever the listing order of
 * TEKA_V2_PILOT_MEDIA_MANIFESTS, and holds more than the former 16 manifests.
 *
 * Fictional packages in temporary directories (no database, network or real media):
 *   SEP, OCT, DEC             monthly packages with their own bytes;
 *   NOV1 / NOV5               a historical re-binding: the SAME mediaId@1 with other bytes and transcript in each (the
 *                             November v1 -> v5 situation of 07-A); each edition must resolve only in its own manifest;
 *   JAN1 / JAN2               a correction: JAN2 carries every JAN1 entry plus new corrected refs; the superseded
 *                             edition (v1) resolves in both, the corrected edition (v2) only in JAN2.
 * For many permutations of the list: the player's media map, the chosen manifest, the editorial draft check, the media
 * route and the shared (unqualified) index are identical.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { PilotMediaAssets } from "@/components/v2/pilot/types";
import * as media from "@/server/v2/pilot/media";
import { loadServedStore } from "../../scripts/v2/media-history-check";
import { pilotLesson, type PilotLesson } from "@/shared/contracts/v2/pilot";

const DISPOSABLE = "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1";
const FIXTURE = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: DISPOSABLE };
const CHILD = "11111111-1111-4111-8111-111111111111";
const ELIG = "isolated_evaluation_only";
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const EXT: Record<string, string> = { "audio/mpeg": "mp3", "image/png": "png" };

type Asset = Record<string, unknown> & { mediaId: string; sha256: string; mime: string };
type Pkg = { name: string; assets: Asset[]; files: Map<string, Buffer>; manifest: string; digest: string };

const TEXT = { INTRO: "Regarde et écoute l'exemple.", PROMPT: "Montre-moi le chat.", HELP: "Écoute encore la consigne.", BRAVO: "Bravo, c'est bien ça !", ENCORE: "Essayons encore ensemble." } as const;
type Role = keyof typeof TEXT;
const ROLES = Object.keys(TEXT) as Role[];
const PICTURES = ["DEMO", "CHAT", "CHIEN"] as const;

/** The media of one lesson: ids under `prefix`, bytes tagged `bytesTag`, transcripts suffixed by `textTag`. */
function lessonMedia(prefix: string, bytesTag: string, textTag = "") {
  const files = new Map<string, Buffer>();
  const assets: Asset[] = [];
  const text = (r: Role) => (textTag ? `${TEXT[r]} ${textTag}` : TEXT[r]);
  for (const r of ROLES) {
    const b = Buffer.from(`fictional ${bytesTag} ${r}`);
    files.set(sha(b), b);
    assets.push({ mediaId: `MED2-${prefix}-${r}`, version: 1, kind: "audio", sha256: sha(b), bytes: b.length, mime: "audio/mpeg", releaseEligibility: ELIG, transcriptFr: text(r), durationMs: 1500 });
  }
  for (const p of PICTURES) {
    const b = Buffer.from(`fictional ${bytesTag} ${p}`);
    files.set(sha(b), b);
    assets.push({ mediaId: `MED2-${prefix}-${p}`, version: 1, kind: "illustration", sha256: sha(b), bytes: b.length, mime: "image/png", releaseEligibility: ELIG, altFr: `Image ${p}.`, widthPx: 512, heightPx: 512 });
  }
  const ref = (id: string) => {
    const a = assets.find((x) => x.mediaId === `MED2-${prefix}-${id}`)!;
    return { mediaId: a.mediaId, version: 1, sha256: a.sha256 };
  };
  const lesson: PilotLesson = pilotLesson.parse({
    schema: "teka-v2-pilot/1",
    titleFr: `Écoute et montre ${prefix}`,
    parentSummaryFr: "Votre enfant écoute un mot et montre l'image qui correspond.",
    objectiveIds: ["LAN.VOC.PS.01"],
    activities: [
      {
        key: "ecoute-chat",
        kind: "listen_and_choose",
        objectiveId: "LAN.VOC.PS.01",
        introFr: text("INTRO"),
        introAudio: ref("INTRO"),
        introIllustration: ref("DEMO"),
        promptFr: text("PROMPT"),
        promptAudio: ref("PROMPT"),
        helpFr: text("HELP"),
        helpAudio: ref("HELP"),
        positiveFr: text("BRAVO"),
        positiveAudio: ref("BRAVO"),
        retryFr: text("ENCORE"),
        retryAudio: ref("ENCORE"),
        params: { choices: [{ key: "chat", labelFr: "le chat", illustration: ref("CHAT") }, { key: "chien", labelFr: "le chien", illustration: ref("CHIEN") }], correctKey: "chat" },
      },
    ],
  });
  return { files, assets, lesson, ref };
}

/** A shared mascot entry every package carries (same bytes and entry), written with the keys in another order in some. */
const OKA = Buffer.from("fictional OKA wave");
const okaEntry = (reordered: boolean): Asset =>
  reordered
    ? { mediaId: "MED2-PILOT-ART-OKA", version: 1, kind: "illustration", altFr: "Oka salue.", releaseEligibility: ELIG, sha256: sha(OKA), bytes: OKA.length, widthPx: 480, heightPx: 480, mime: "image/png" }
    : { mediaId: "MED2-PILOT-ART-OKA", version: 1, kind: "illustration", mime: "image/png", sha256: sha(OKA), bytes: OKA.length, widthPx: 480, heightPx: 480, altFr: "Oka salue.", releaseEligibility: ELIG };

function pkg(name: string, parts: ReturnType<typeof lessonMedia>[], reorderedOka = false): Pkg {
  const files = new Map<string, Buffer>([[sha(OKA), OKA]]);
  const assets: Asset[] = [okaEntry(reorderedOka)];
  for (const p of parts) {
    for (const [k, v] of p.files) files.set(k, v);
    assets.push(...p.assets);
  }
  const manifest = JSON.stringify({ schema: "teka-v2-pilot-media/1", assets });
  return { name, assets, files, manifest, digest: sha(manifest) };
}

const sep = lessonMedia("SEP", "SEP");
const oct = lessonMedia("OCT", "OCT");
const dec = lessonMedia("DEC", "DEC");
// November: the same ids re-bound to other bytes and transcripts between v1 and v5 (O-3 broken in a historical root).
const nov1 = lessonMedia("NOV", "NOV-v1", "(v1)");
const nov5 = lessonMedia("NOV", "NOV-v5", "(v5)");
// January: v2 corrects the lesson with NEW refs and keeps every v1 entry (append-only).
const jan1 = lessonMedia("JAN", "JAN-v1");
const jan2fix = lessonMedia("JAN-C", "JAN-v2", "(corrigé)");

const P = {
  SEP: pkg("SEP", [sep]),
  OCT: pkg("OCT", [oct], true),
  NOV1: pkg("NOV1", [nov1]),
  NOV5: pkg("NOV5", [nov5], true),
  DEC: pkg("DEC", [dec]),
  JAN1: pkg("JAN1", [jan1]),
  JAN2: pkg("JAN2", [jan1, jan2fix]),
};
type Name = keyof typeof P;
/** Each edition and the ONLY manifests it may resolve in. */
const EDITIONS: { name: string; lesson: PilotLesson; own: Name[] }[] = [
  { name: "sep", lesson: sep.lesson, own: ["SEP"] },
  { name: "oct", lesson: oct.lesson, own: ["OCT"] },
  { name: "nov-v1 (historical, superseded)", lesson: nov1.lesson, own: ["NOV1"] },
  { name: "nov-v2 (corrected, pinned to v5)", lesson: nov5.lesson, own: ["NOV5"] },
  { name: "dec", lesson: dec.lesson, own: ["DEC"] },
  { name: "jan-v1 (superseded)", lesson: jan1.lesson, own: ["JAN1", "JAN2"] },
  { name: "jan-v2 (corrected)", lesson: jan2fix.lesson, own: ["JAN2"] },
];

const cleanup: string[] = [];
afterAll(() => {
  for (const d of cleanup) rmSync(d, { recursive: true, force: true });
});
function storeOf(pkgs: Pkg[]): string {
  const root = mkdtempSync(path.join(tmpdir(), "teka-pilot-order-"));
  cleanup.push(root);
  for (const p of pkgs) {
    const dir = path.join(root, p.digest);
    mkdirSync(dir);
    writeFileSync(path.join(dir, "manifest.json"), p.manifest);
    for (const a of p.assets) writeFileSync(path.join(dir, `${a.sha256}.${EXT[a.mime]}`), p.files.get(a.sha256)!);
  }
  return root;
}
const envOf = (root: string, names: readonly Name[]) => ({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_ROOT: root, TEKA_V2_PILOT_MEDIA_MANIFESTS: names.map((n) => P[n].digest).join(",") });

function permutations<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [xs.slice()];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
}
/** Deterministic shuffles (xorshift), so a failure is reproducible. */
function shuffles<T>(xs: readonly T[], n: number, seed = 7): T[][] {
  let s = seed;
  const rnd = () => ((s ^= s << 13), (s ^= s >>> 17), (s ^= s << 5), (s >>> 0) / 2 ** 32);
  return Array.from({ length: n }, () => {
    const a = xs.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  });
}

const ALL = Object.keys(P) as Name[];
const ROOT = storeOf(ALL.map((n) => P[n]));
const grant = (ref: { mediaId: string; sha256: string }, kind: "audio" | "illustration"): media.PilotMediaGrant => ({ sha256: ref.sha256, refs: [{ key: `${ref.mediaId}@1`, kind }] });
const req = () => new Request("http://localhost/api/v2/pilot/media/x");
/**
 * The permutation tests do hundreds of real store loads (file identity checks, reads, hashing): ~1.3 s alone, but they
 * exceeded vitest's 5 s default when the full unit suite ran on a machine at load average ~10 (07-B.1 integration
 * branch). Explicit budget; every permutation is still checked (the determinism guarantee is unchanged).
 */
const HEAVY_TEST_MS = 120_000;

/** Everything order-sensitive code could change, for one listing of the store. */
async function observe(names: readonly Name[]) {
  const e = envOf(ROOT, names);
  for (const [k, v] of Object.entries(e)) vi.stubEnv(k, v);
  const all = await media.loadPilotFixtureStore(e);
  if (!all?.ok) throw new Error(`store did not load: ${JSON.stringify(all)}`);
  const editions = [];
  for (const ed of EDITIONS) {
    const chosen = media.pilotMediaIndexFor(ed.lesson, all.store.indexes)?.manifestSha256 ?? null;
    const player = await media.resolvePilotMedia(ed.lesson, CHILD).catch((x: media.PilotMediaError) => x.code);
    const draft = await media.checkPilotLessonMedia(ed.lesson, e);
    editions.push({ name: ed.name, chosen, player, draft });
  }
  const served = [];
  for (const [ref, kind, body] of [
    [nov1.ref("PROMPT"), "audio", "fictional NOV-v1 PROMPT"],
    [nov5.ref("PROMPT"), "audio", "fictional NOV-v5 PROMPT"],
    [jan2fix.ref("CHAT"), "illustration", "fictional JAN-v2 CHAT"],
    [jan1.ref("CHAT"), "illustration", "fictional JAN-v1 CHAT"],
    [{ mediaId: "MED2-PILOT-ART-OKA", sha256: sha(OKA) }, "illustration", "fictional OKA wave"],
  ] as const) {
    const res = await media.servePilotMedia(grant(ref, kind), req(), "r", e);
    const text = res.status === 200 ? Buffer.from(await res.arrayBuffer()).toString() : null;
    served.push({ ref: ref.mediaId, status: res.status, ok: text === body });
  }
  const unqualified = await media.loadPilotMediaIndex(e);
  const shared = unqualified.ok ? [...unqualified.index.byRef.keys()].sort() : unqualified.reason;
  const oka = unqualified.ok ? await media.readPilotMediaFile(unqualified.index, sha(OKA)) : null;
  return { indexes: all.store.indexes.map((i) => i.manifestSha256), editions, served, shared, okaServed: oka?.ok === true };
}

describe("TD-2: resolution does not depend on the order of the manifests", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("every edition resolves in (one of) its OWN manifests only, with the full player map", async () => {
    const o = await observe(ALL);
    for (const [i, ed] of EDITIONS.entries()) {
      const got = o.editions[i]!;
      expect(got.chosen, ed.name).not.toBeNull();
      expect(ed.own.map((n) => P[n].digest), ed.name).toContain(got.chosen);
      expect(typeof got.player, ed.name).toBe("object");
      expect(got.draft, ed.name).toMatchObject({ ok: true, issues: [] });
    }
    // Historical re-binding: the superseded November edition gets ITS v1 transcript, the corrected one the v5 one.
    const nov1Map = o.editions[2]!.player as PilotMediaAssets;
    const nov5Map = o.editions[3]!.player as PilotMediaAssets;
    expect(nov1Map.audio["MED2-NOV-PROMPT@1"]?.transcriptFr).toBe(`${TEXT.PROMPT} (v1)`);
    expect(nov5Map.audio["MED2-NOV-PROMPT@1"]?.transcriptFr).toBe(`${TEXT.PROMPT} (v5)`);
    expect(nov1Map.audio["MED2-NOV-PROMPT@1"]?.src).toContain(nov1.ref("PROMPT").sha256);
    expect(nov5Map.audio["MED2-NOV-PROMPT@1"]?.src).toContain(nov5.ref("PROMPT").sha256);
    // The media route serves each edition's own bytes; the shared index leaves the disputed November refs out.
    expect(o.served.every((s) => s.status === 200 && s.ok)).toBe(true);
    expect(Array.isArray(o.shared) && o.shared.includes("MED2-NOV-PROMPT@1")).toBe(false);
    expect(Array.isArray(o.shared) && o.shared.includes("MED2-PILOT-ART-OKA@1") && o.shared.includes("MED2-JAN-C-CHAT@1")).toBe(true);
    expect(o.okaServed).toBe(true);
  });

  it("all 120 orders of five packages (historical, corrected, superseded) give identical results", async () => {
    const five: Name[] = ["OCT", "NOV1", "NOV5", "JAN1", "JAN2"];
    const baseline = await observe(five);
    for (const order of permutations(five)) expect(await observe(order), order.join(",")).toEqual(baseline);
  }, HEAVY_TEST_MS);

  it("40 shuffled orders of all seven packages give identical results (the corrected January listed anywhere)", async () => {
    const baseline = await observe(ALL);
    const orders = shuffles(ALL, 40);
    // Explicitly: January v2 last and first, January v1 before v2, November v1 before / after v5.
    orders.push(["JAN1", "SEP", "OCT", "NOV1", "NOV5", "DEC", "JAN2"], ["JAN2", "JAN1", "DEC", "NOV5", "NOV1", "OCT", "SEP"]);
    for (const order of orders) expect(await observe(order), order.join(",")).toEqual(baseline);
  }, HEAVY_TEST_MS);

  it("the editorial draft check reports the same closest-manifest issues for a lesson no manifest resolves", async () => {
    // A corrected draft mixing a January v2 picture into a December lesson: resolves nowhere (never merged).
    const mixed = pilotLesson.parse({ ...dec.lesson, activities: dec.lesson.activities.map((a) => ({ ...a, introIllustration: jan2fix.ref("DEMO") })) });
    const results = [];
    for (const order of [ALL, [...ALL].reverse(), ...shuffles(ALL, 5, 11)]) results.push(await media.checkPilotLessonMedia(mixed, envOf(ROOT, order)));
    expect(results[0]).toEqual({ ok: true, issues: ["missing:ecoute-chat:intro_illustration:MED2-JAN-C-DEMO@1"] });
    for (const r of results) expect(r).toEqual(results[0]);
    // The corrected January lesson passes the check whether January v2 is listed first or last (the 07-B workaround).
    for (const order of [["JAN2", "JAN1"], ["JAN1", "JAN2"], [...ALL].reverse(), ALL] as Name[][]) {
      expect(await media.checkPilotLessonMedia(jan2fix.lesson, envOf(ROOT, order))).toEqual({ ok: true, issues: [], manifestSha256: P.JAN2.digest });
    }
    // Without January v2 listed at all, the corrected lesson is refused (fail closed), as before.
    expect((await media.checkPilotLessonMedia(jan2fix.lesson, envOf(ROOT, ["JAN1", "DEC"]))) as { issues: string[] }).toMatchObject({ ok: true });
    expect(((await media.checkPilotLessonMedia(jan2fix.lesson, envOf(ROOT, ["JAN1", "DEC"]))) as { issues: string[] }).issues.length).toBeGreaterThan(0);
  });

  it("pilotMediaIndexFor and pilotMediaClosestIssues are pure functions of the SET of indexes", async () => {
    const all = await media.loadPilotFixtureIndexes(envOf(ROOT, ALL));
    if (!all?.ok) throw new Error("store");
    const idx = all.indexes;
    for (const order of [idx, [...idx].reverse(), ...shuffles(idx, 10, 3)]) {
      for (const ed of EDITIONS) expect(media.pilotMediaIndexFor(ed.lesson, order)).toBe(media.pilotMediaIndexFor(ed.lesson, idx));
      expect(media.pilotMediaClosestIssues(nov1.lesson, order.filter((i) => i.manifestSha256 !== P.NOV1.digest))).toEqual(
        media.pilotMediaClosestIssues(nov1.lesson, idx.filter((i) => i.manifestSha256 !== P.NOV1.digest)),
      );
    }
    // Without its own manifest the historical edition does not silently resolve against the re-bound v5 entries.
    expect(media.pilotMediaIndexFor(nov1.lesson, idx.filter((i) => i.manifestSha256 !== P.NOV1.digest))).toBeNull();
    expect(media.pilotMediaClosestIssues(nov1.lesson, [])).toEqual(["no_manifest_served"]);
  });
});

describe("TD-4: more than 16 manifests, bounded by PILOT_MEDIA_STORE_MAX_MANIFESTS", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("a store of 40 monthly / correction packages loads, resolves each edition in its own manifest and serves it", async () => {
    const parts = Array.from({ length: 40 }, (_, i) => lessonMedia(`Y${i}`, `Y${i}`));
    const pkgs = parts.map((p, i) => pkg(`Y${i}`, [p], i % 2 === 1));
    const root = storeOf(pkgs);
    const list = pkgs.map((p) => p.digest);
    for (const order of [list, [...list].reverse(), ...shuffles(list, 3, 5)]) {
      const e = { ...FIXTURE, TEKA_V2_PILOT_MEDIA_ROOT: root, TEKA_V2_PILOT_MEDIA_MANIFESTS: order.join(",") };
      const all = await media.loadPilotFixtureStore(e);
      if (!all?.ok) throw new Error("store");
      expect(all.store.indexes).toHaveLength(40);
      for (const [i, p] of parts.entries()) {
        expect(media.pilotMediaIndexFor(p.lesson, all.store.indexes)?.manifestSha256).toBe(pkgs[i]!.digest);
        expect(await media.checkPilotLessonMedia(p.lesson, e)).toMatchObject({ ok: true, issues: [] });
      }
      const res = await media.servePilotMedia(grant(parts[39]!.ref("CHIEN"), "illustration"), req(), "r", e);
      expect(res.status).toBe(200);
      // One store object per process while nothing changes (no rebuild per request).
      const again = await media.loadPilotFixtureStore(e);
      expect(again?.ok && again.store).toBe(all.store);
    }
  }, HEAVY_TEST_MS);

  it("still fails closed as a whole when one of many listed manifests is missing", async () => {
    const e = { ...envOf(ROOT, ALL), TEKA_V2_PILOT_MEDIA_MANIFESTS: [...ALL.map((n) => P[n].digest), sha("absent")].join(",") };
    expect(await media.loadPilotFixtureStore(e)).toEqual({ ok: false, reason: "root_invalid" });
    expect(await media.checkPilotLessonMedia(sep.lesson, e)).toEqual({ ok: false, reason: "root_invalid" });
    expect((await media.servePilotMedia(grant(sep.ref("CHAT"), "illustration"), req(), "r", e)).status).toBe(404);
  });

  it("the store ceiling and the per-request candidate bound are separate constants", () => {
    expect(media.PILOT_MEDIA_STORE_MAX_MANIFESTS).toBe(512);
    expect(media.PILOT_MEDIA_MAX_MANIFEST_CANDIDATES).toBe(16);
  });
});

describe("TD-26 (Phase 07-D): fixture store size warning well below the measured 256-manifest heap exhaustion", () => {
  afterEach(() => vi.restoreAllMocks());

  it("the threshold is well below 256 and the line carries counts only", () => {
    expect(media.PILOT_FIXTURE_STORE_WARN_MANIFESTS).toBe(96);
    expect(media.PILOT_FIXTURE_STORE_WARN_MANIFESTS).toBeLessThan(256 / 2);
    expect(media.pilotFixtureStoreSizeWarning(0)).toBeNull();
    expect(media.pilotFixtureStoreSizeWarning(95)).toBeNull();
    expect(media.pilotFixtureStoreSizeWarning(Number.NaN)).toBeNull();
    const w = media.pilotFixtureStoreSizeWarning(96);
    expect(w).toMatch(/^\[pilot-media\] fixture store: 96 manifests listed .*TD-26\)$/);
    expect(w).not.toMatch(/[0-9a-f]{64}|\//);
  });

  it("a store build at the threshold warns once (not per request) and still loads (a warning, never a refusal)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const n = media.PILOT_FIXTURE_STORE_WARN_MANIFESTS;
    const pkgs = Array.from({ length: n }, (_, i) => pkg(`W${i}`, [lessonMedia(`W${i}`, `W${i}`)]));
    const e = { ...FIXTURE, TEKA_V2_PILOT_MEDIA_ROOT: storeOf(pkgs), TEKA_V2_PILOT_MEDIA_MANIFESTS: pkgs.map((p) => p.digest).join(",") };
    const all = await media.loadPilotFixtureStore(e);
    expect(all?.ok && all.store.indexes.length).toBe(n);
    await media.loadPilotFixtureStore(e);
    const size = warn.mock.calls.filter((c) => String(c[0]).includes("manifests listed"));
    expect(size).toHaveLength(1);
    expect(String(size[0]![0])).toContain(`${n} manifests listed`);
    // Below the threshold: no size warning.
    warn.mockClear();
    const few = pkgs.slice(0, 3);
    await media.loadPilotFixtureStore({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_ROOT: storeOf(few), TEKA_V2_PILOT_MEDIA_MANIFESTS: few.map((p) => p.digest).join(",") });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("manifests listed"))).toHaveLength(0);
  }, HEAVY_TEST_MS);
});

describe("review 07-B.1 A-1: resolving manifests must agree on every entry the lesson uses", () => {
  afterEach(() => vi.unstubAllEnvs());
  /** Same ids, same digests, same transcripts as `base`, but one entry's displayed text / dimensions changed. */
  function variant(base: ReturnType<typeof lessonMedia>, name: string, change: (a: Asset) => Asset | null) {
    const p = pkg(name, [{ ...base, assets: base.assets.map((a) => change(a) ?? a) }]);
    return p;
  }
  const honest = pkg("A1-HONEST", [sep]);
  const altered = variant(sep, "A1-ALT", (a) => (a.mediaId === "MED2-SEP-CHAT" ? { ...a, altFr: "Texte trompeur 15." } : null));
  const resized = variant(sep, "A1-DIM", (a) => (a.mediaId === "MED2-SEP-DEMO" ? { ...a, widthPx: 640 } : null));
  const reordered = pkg("A1-KEYS", [{ ...sep, assets: sep.assets.map((a) => Object.fromEntries(Object.entries(a).reverse()) as Asset) }]);
  const root = storeOf([honest, altered, resized, reordered]);
  const envFor = (ps: Pkg[]) => ({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_ROOT: root, TEKA_V2_PILOT_MEDIA_MANIFESTS: ps.map((p) => p.digest).join(",") });

  it("a lower-digest manifest with another alt text or size for a used ref never wins: the lesson is refused in every order", async () => {
    for (const conflicting of [altered, resized]) {
      for (const order of [[honest, conflicting], [conflicting, honest]]) {
        const e = envFor(order);
        const all = await media.loadPilotFixtureStore(e);
        if (!all?.ok) throw new Error("store");
        expect(media.pilotMediaIndexFor(sep.lesson, all.store.indexes), conflicting.name).toBeNull();
        const issues = media.pilotMediaClosestIssues(sep.lesson, all.store.indexes);
        expect(issues.some((i) => i.startsWith("entry_conflict:")), JSON.stringify(issues)).toBe(true);
        expect(await media.checkPilotLessonMedia(sep.lesson, e)).toMatchObject({ ok: true });
        expect(((await media.checkPilotLessonMedia(sep.lesson, e)) as { issues: string[] }).issues.length).toBeGreaterThan(0);
        for (const [k, v] of Object.entries(e)) vi.stubEnv(k, v);
        await expect(media.resolvePilotMedia(sep.lesson, CHILD)).rejects.toMatchObject({ code: "unresolved" });
      }
    }
  });

  it("manifests that agree (key order aside) still resolve the lesson, deterministically", async () => {
    for (const order of [[honest, reordered], [reordered, honest]]) {
      const all = await media.loadPilotFixtureStore(envFor(order));
      if (!all?.ok) throw new Error("store");
      const idx = media.pilotMediaIndexFor(sep.lesson, all.store.indexes);
      expect(idx?.manifestSha256).toBe([honest.digest, reordered.digest].sort()[0]);
    }
  });
});

describe("review 07-B.1 A-2: refs left out of the shared index are reported", () => {
  it("the store load exposes the disputed refs (sorted) and warns once, without paths", async () => {
    const okaOther: Pkg = (() => {
      const p = pkg("A2-OKA", [oct]);
      const assets = p.assets.map((a) => (a.mediaId === "MED2-PILOT-ART-OKA" ? { ...a, altFr: "Oka dit au revoir." } : a));
      const manifest = JSON.stringify({ schema: "teka-v2-pilot-media/1", assets });
      return { ...p, assets, manifest, digest: sha(manifest) };
    })();
    const root = storeOf([P.SEP, okaOther]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const e = { ...FIXTURE, TEKA_V2_PILOT_MEDIA_ROOT: root, TEKA_V2_PILOT_MEDIA_MANIFESTS: `${P.SEP.digest},${okaOther.digest}` };
      const all = await media.loadPilotFixtureStore(e);
      if (!all?.ok) throw new Error("store");
      expect(all.store.disputed).toEqual(["MED2-PILOT-ART-OKA@1"]);
      expect(all.store.shared.byRef.has("MED2-PILOT-ART-OKA@1")).toBe(false);
      await media.loadPilotFixtureStore(e); // same store object: no second warning
      const lines = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("disputed"));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("MED2-PILOT-ART-OKA@1");
      expect(lines[0]).not.toContain(root);
      // media-history-check reports them (review A-2).
      const served = await loadServedStore({ fixtureRoot: root, manifests: [okaOther.digest, P.SEP.digest] }, DISPOSABLE);
      expect(served.disputedSharedRefs).toEqual(["MED2-PILOT-ART-OKA@1"]);
      // The seven-package store disputes exactly the re-bound November refs.
      const clean = await media.loadPilotFixtureStore(envOf(ROOT, ALL));
      expect(clean?.ok && clean.store.disputed).toEqual(["MED2-NOV-BRAVO@1", "MED2-NOV-CHAT@1", "MED2-NOV-CHIEN@1", "MED2-NOV-DEMO@1", "MED2-NOV-ENCORE@1", "MED2-NOV-HELP@1", "MED2-NOV-INTRO@1", "MED2-NOV-PROMPT@1"]);
    } finally {
      warn.mockRestore();
    }
  });
});
