/**
 * TEKA-V2-P06C fixture media store (local multi-month preview; src/server/v2/pilot/media.ts header « Fixture store »):
 * TEKA_V2_PILOT_MEDIA_MANIFESTS lists the manifests of a fixture root laid out as the canonical store
 * (<root>/<sha256 of manifest.json>/). These tests prove that
 *   - the store is OFF unless the V2 fixture capability is on and the canonical capability is off (production and the
 *     canonical store ignore the variable; their behaviour is byte-for-byte the earlier one);
 *   - unset / empty keeps the single-root fixture behaviour exactly;
 *   - a malformed list, an unlisted digest, a missing / symlinked subdirectory or manifest bytes that do not hash to
 *     their directory name are refused, with no fallback to the root;
 *   - lesson resolution picks a manifest that resolves the WHOLE lesson, and serving still needs a permitted ref of the
 *     grant, the file checks and the SHA-256 of the bytes.
 * Fictional bytes in temporary directories: no database, network or real media.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as media from "@/server/v2/pilot/media";
import { pilotLesson, type PilotLesson } from "@/shared/contracts/v2/pilot";

const DISPOSABLE = "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1";
const FIXTURE = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: DISPOSABLE };
const RELEASE = { TEKA_V2_RELEASE: "canonical_pilot", TEKA_V2_RELEASE_CONFIRM: "invited_households_only", TEKA_ENV: "test", DATABASE_URL: DISPOSABLE };
const CHILD = "11111111-1111-4111-8111-111111111111";
const ELIG = "isolated_evaluation_only";
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

const TEXT = { INTRO: "Regarde et écoute l'exemple.", PROMPT: "Montre-moi le chat.", HELP: "Écoute encore la consigne.", BRAVO: "Bravo, c'est bien ça !", ENCORE: "Essayons encore ensemble." } as const;
const AUDIO = Object.keys(TEXT) as (keyof typeof TEXT)[];
const PICTURES = ["DEMO", "CHAT", "CHIEN"] as const;

/** One "month": its own fictional bytes (distinct digests) and a lesson pinning them. */
function month(tag: string) {
  const bytes = new Map<string, Buffer>();
  for (const id of [...AUDIO, ...PICTURES]) bytes.set(id, Buffer.from(`fictional ${tag} ${id}`));
  const ref = (id: string) => ({ mediaId: `MED2-${tag}-${id}`, version: 1, sha256: sha(bytes.get(id)!) });
  const assets = [
    ...AUDIO.map((id) => ({ mediaId: `MED2-${tag}-${id}`, version: 1, kind: "audio", sha256: sha(bytes.get(id)!), bytes: bytes.get(id)!.length, mime: "audio/mpeg", releaseEligibility: ELIG, transcriptFr: TEXT[id], durationMs: 1500 })),
    ...PICTURES.map((id) => ({ mediaId: `MED2-${tag}-${id}`, version: 1, kind: "illustration", sha256: sha(bytes.get(id)!), bytes: bytes.get(id)!.length, mime: "image/png", releaseEligibility: ELIG, altFr: `Image ${id}.`, widthPx: 512, heightPx: 512 })),
  ];
  const lesson: PilotLesson = pilotLesson.parse({
    schema: "teka-v2-pilot/1",
    titleFr: `Écoute et montre ${tag}`,
    parentSummaryFr: "Votre enfant écoute un mot et montre l'image qui correspond.",
    objectiveIds: ["LAN.VOC.PS.01"],
    activities: [
      {
        key: "ecoute-chat",
        kind: "listen_and_choose",
        objectiveId: "LAN.VOC.PS.01",
        introFr: TEXT.INTRO,
        introAudio: ref("INTRO"),
        introIllustration: ref("DEMO"),
        promptFr: TEXT.PROMPT,
        promptAudio: ref("PROMPT"),
        helpFr: TEXT.HELP,
        helpAudio: ref("HELP"),
        positiveFr: TEXT.BRAVO,
        positiveAudio: ref("BRAVO"),
        retryFr: TEXT.ENCORE,
        retryAudio: ref("ENCORE"),
        params: { choices: [{ key: "chat", labelFr: "le chat", illustration: ref("CHAT") }, { key: "chien", labelFr: "le chien", illustration: ref("CHIEN") }], correctKey: "chat" },
      },
    ],
  });
  const manifest = JSON.stringify({ schema: "teka-v2-pilot-media/1", assets });
  return { tag, bytes, ref, assets, lesson, manifest, digest: sha(manifest) };
}

const SEP = month("SEP");
const DEC = month("DEC");
type Month = ReturnType<typeof month>;

const cleanup: string[] = [];
afterAll(() => {
  for (const d of cleanup) rmSync(d, { recursive: true, force: true });
});
function fresh(): string {
  const d = mkdtempSync(path.join(tmpdir(), "teka-pilot-store-"));
  cleanup.push(d);
  return d;
}
const EXT: Record<string, string> = { "audio/mpeg": "mp3", "image/png": "png" };
function writeMonth(dir: string, m: Month, manifest = m.manifest): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "manifest.json"), manifest);
  for (const a of m.assets) writeFileSync(path.join(dir, `${a.sha256}.${EXT[a.mime]}`), m.bytes.get(a.mediaId.split("-").at(-1)!)!);
}
/** <root>/<digest>/ for each month: the canonical store layout. */
function store(...months: Month[]): string {
  const root = fresh();
  for (const m of months) writeMonth(path.join(root, m.digest), m);
  return root;
}
const env = (root: string, list: string | undefined, base: Record<string, string> = FIXTURE) => ({ ...base, TEKA_V2_PILOT_MEDIA_ROOT: root, TEKA_V2_PILOT_MEDIA_MANIFESTS: list });
const grantOf = (m: Month, id: string, kind: "audio" | "illustration"): media.PilotMediaGrant => ({ sha256: m.ref(id).sha256, refs: [{ key: `MED2-${m.tag}-${id}@1`, kind }] });
const req = () => new Request("http://localhost/api/v2/pilot/media/x");

describe("fixture store switch (pilotFixtureManifests)", () => {
  const list = `${SEP.digest},${DEC.digest}`;

  it("is off unless the V2 fixture capability is on and the canonical one is off", () => {
    for (const e of [
      { TEKA_V2_PILOT_MEDIA_MANIFESTS: list },
      { ...FIXTURE, TEKA_ENV: "production", TEKA_V2_PILOT_MEDIA_MANIFESTS: list },
      { ...FIXTURE, TEKA_ENV: "local", TEKA_V2_PILOT_MEDIA_MANIFESTS: list },
      { ...FIXTURE, DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5433/teka_dev", TEKA_V2_PILOT_MEDIA_MANIFESTS: list },
      { ...RELEASE, TEKA_V2_PILOT_MEDIA_MANIFESTS: list },
      { ...RELEASE, TEKA_ENV: "production", TEKA_V2_PILOT_MEDIA_MANIFESTS: list },
    ]) {
      expect(media.pilotFixtureManifests(e)).toBeNull();
    }
  });

  it("is off when unset or empty, on with 1..PILOT_MEDIA_STORE_MAX_MANIFESTS distinct exact digests, closed for anything else", () => {
    expect(media.pilotFixtureManifests(FIXTURE)).toBeNull();
    expect(media.pilotFixtureManifests({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_MANIFESTS: "" })).toBeNull();
    expect(media.pilotFixtureManifests({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_MANIFESTS: list })).toEqual([SEP.digest, DEC.digest]);
    // TD-4: the former cap of 16 is no longer the store limit; the hard ceiling is PILOT_MEDIA_STORE_MAX_MANIFESTS.
    const max = Array.from({ length: media.PILOT_MEDIA_STORE_MAX_MANIFESTS }, (_, i) => sha(String(i)));
    expect(media.pilotFixtureManifests({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_MANIFESTS: max.slice(0, 17).join(",") })).toHaveLength(17);
    expect(media.pilotFixtureManifests({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_MANIFESTS: max.join(",") })).toHaveLength(media.PILOT_MEDIA_STORE_MAX_MANIFESTS);
    for (const bad of [
      [...max, sha("over")].join(","),
      `${SEP.digest},${SEP.digest}`,
      SEP.digest.toUpperCase(),
      `${SEP.digest},`,
      `${SEP.digest}, ${DEC.digest}`,
      `${SEP.digest};${DEC.digest}`,
      "../x",
      SEP.digest.slice(1),
    ]) {
      expect(media.pilotFixtureManifests({ ...FIXTURE, TEKA_V2_PILOT_MEDIA_MANIFESTS: bad })).toBe("invalid");
    }
  });
});

describe("production and canonical behaviour unchanged", () => {
  it("production: still disabled, whatever the store variable and layout", async () => {
    const root = store(SEP, DEC);
    const e = env(root, `${SEP.digest},${DEC.digest}`, { ...FIXTURE, TEKA_ENV: "production" });
    expect(await media.loadPilotMediaIndex(e)).toEqual({ ok: false, reason: "disabled" });
    expect(await media.loadPilotMediaIndex(e, SEP.digest)).toEqual({ ok: false, reason: "disabled" });
    expect(await media.loadPilotFixtureIndexes(e)).toBeNull();
    expect((await media.servePilotMedia(grantOf(SEP, "CHAT", "illustration"), req(), "r", e)).status).toBe(404);
  });

  it("canonical store: the fixture variable is ignored (same common-bundle and approval rules as before)", async () => {
    const root = fresh();
    const asset = { mediaId: "MED2-COMMON-0001", version: 1, sha256: "a".repeat(64), bytes: 100, releaseEligibility: "invited_household_pilot", kind: "illustration", mime: "image/png", altFr: "Une mascotte", widthPx: 128, heightPx: 128 };
    const manifest = JSON.stringify({ schema: "teka-v2-release-media/1", assets: [asset] });
    writeFileSync(path.join(root, "manifest.json"), manifest);
    const digest = sha(manifest);
    const REL = { ...RELEASE, TEKA_V2_RELEASE_MEDIA_ROOT: root, TEKA_V2_PILOT_MEDIA_MANIFESTS: "zz" };
    expect(media.pilotFixtureManifests(REL)).toBeNull();
    expect(await media.loadPilotFixtureIndexes(REL)).toBeNull();
    expect(await media.loadPilotMediaIndex(REL)).toMatchObject({ ok: false, reason: "root_unset" });
    // As before: the manifest in <root> serves an approval of exactly its bytes when <root>/<sha> does not exist.
    const ok = await media.loadPilotMediaIndex({ ...REL, TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256: digest });
    expect(ok.ok && ok.index.manifestSha256).toBe(digest);
    expect(await media.loadPilotMediaIndex(REL, "0".repeat(64))).toMatchObject({ ok: false, reason: "manifest_invalid", issues: ["sha256:not_approved"] });
    // No fixture grant without approvals is ever served by the canonical store.
    expect((await media.servePilotMedia({ sha256: "a".repeat(64), refs: [{ key: "MED2-COMMON-0001@1", kind: "illustration" }] }, req(), "r", REL)).status).toBe(404);
  });

  it("single-root fixture (variable unset): unchanged, an `approved` argument still selects nothing", async () => {
    const root = fresh();
    writeMonth(root, SEP);
    for (const e of [env(root, undefined), env(root, "")]) {
      const r = await media.loadPilotMediaIndex(e);
      expect(r.ok && r.index.byRef.size).toBe(SEP.assets.length);
      expect(r.ok && r.index.manifestSha256).toBeUndefined();
      const other = await media.loadPilotMediaIndex(e, DEC.digest);
      expect(other.ok && other.index.byRef.has("MED2-SEP-CHAT@1")).toBe(true);
      expect(await media.loadPilotFixtureIndexes(e)).toBeNull();
      expect((await media.servePilotMedia(grantOf(SEP, "CHAT", "illustration"), req(), "r", e)).status).toBe(200);
    }
    // A store-shaped root without the variable is NOT read as a store (no manifest.json at its top).
    expect(await media.loadPilotMediaIndex(env(store(SEP), undefined))).toMatchObject({ ok: false, reason: "manifest_unreadable" });
  });
});

describe("fixture store loading", () => {
  it("loads each listed manifest from its own subdirectory; unqualified reads use the shared (agreed) index", async () => {
    const root = store(SEP, DEC);
    const e = env(root, `${SEP.digest},${DEC.digest}`);
    const shared = await media.loadPilotMediaIndex(e);
    // TD-2: no « first listed » any more; the shared index holds every ref the listed manifests agree on.
    expect(shared.ok && shared.index.byRef.has("MED2-SEP-CHAT@1") && shared.index.byRef.has("MED2-DEC-CHAT@1")).toBe(true);
    expect(shared.ok && shared.index.manifestSha256).toBeUndefined();
    const dec = await media.loadPilotMediaIndex(e, DEC.digest);
    expect(dec.ok && dec.index.byRef.has("MED2-DEC-CHAT@1")).toBe(true);
    expect(dec.ok && dec.index.byRef.has("MED2-SEP-CHAT@1")).toBe(false); // never merged
    const all = await media.loadPilotFixtureIndexes(e);
    expect(all?.ok && all.indexes.map((i) => i.manifestSha256)).toEqual([SEP.digest, DEC.digest].sort());
    expect(JSON.stringify(dec.ok && dec.index)).not.toContain(path.basename(root));
  });

  it("refuses an unlisted digest even when its directory exists, and a malformed list", async () => {
    const root = store(SEP, DEC);
    expect(await media.loadPilotMediaIndex(env(root, SEP.digest), DEC.digest)).toEqual({ ok: false, reason: "root_invalid" });
    expect(await media.loadPilotMediaIndex(env(root, `${SEP.digest},`))).toEqual({ ok: false, reason: "root_invalid" });
    expect(await media.loadPilotFixtureIndexes(env(root, "x"))).toEqual({ ok: false, reason: "root_invalid" });
  });

  it("never falls back to the root: a missing subdirectory is refused even with a manifest at the top", async () => {
    const root = fresh();
    writeMonth(root, SEP); // <root>/manifest.json is SEP's exact bytes
    expect(await media.loadPilotMediaIndex(env(root, SEP.digest))).toEqual({ ok: false, reason: "root_invalid" });
  });

  it("refuses a symlinked subdirectory, a symlinked manifest and manifest bytes that do not hash to the directory name", async () => {
    const real = store(SEP);
    const linked = fresh();
    symlinkSync(path.join(real, SEP.digest), path.join(linked, SEP.digest));
    expect(await media.loadPilotMediaIndex(env(linked, SEP.digest))).toEqual({ ok: false, reason: "root_invalid" });

    const linkedManifest = fresh();
    mkdirSync(path.join(linkedManifest, SEP.digest));
    symlinkSync(path.join(real, SEP.digest, "manifest.json"), path.join(linkedManifest, SEP.digest, "manifest.json"));
    expect(await media.loadPilotMediaIndex(env(linkedManifest, SEP.digest))).toMatchObject({ ok: false, reason: "manifest_unreadable" });

    const swapped = fresh();
    writeMonth(path.join(swapped, SEP.digest), DEC); // DEC's (valid) manifest under SEP's name
    expect(await media.loadPilotMediaIndex(env(swapped, SEP.digest))).toMatchObject({ ok: false, reason: "manifest_invalid", issues: ["sha256:not_approved"] });
  });

  it("validates every manifest as a fixture manifest (eligibility, caps) and fails closed as a whole", async () => {
    const root = store(SEP);
    const releaseShaped = SEP.manifest.replace("teka-v2-pilot-media/1", "teka-v2-release-media/1").replaceAll(ELIG, "invited_household_pilot");
    writeMonth(path.join(root, sha(releaseShaped)), SEP, releaseShaped);
    const e = env(root, `${SEP.digest},${sha(releaseShaped)}`);
    expect(await media.loadPilotMediaIndex(e, sha(releaseShaped))).toMatchObject({ ok: false, reason: "manifest_invalid" });
    expect(await media.loadPilotFixtureIndexes(e)).toMatchObject({ ok: false, reason: "manifest_invalid" });
  });
});

describe("fixture store: lesson resolution and serving", () => {
  afterEach(() => vi.unstubAllEnvs());
  const root = store(SEP, DEC);
  const e = env(root, `${SEP.digest},${DEC.digest}`);

  it("resolves each lesson against the manifest that holds ALL of its media", async () => {
    const all = await media.loadPilotFixtureIndexes(e);
    if (!all?.ok) throw new Error("store did not load");
    expect(media.pilotMediaIndexFor(SEP.lesson, all.indexes)?.manifestSha256).toBe(SEP.digest);
    expect(media.pilotMediaIndexFor(DEC.lesson, all.indexes)?.manifestSha256).toBe(DEC.digest);
    // A lesson mixing both months' refs resolves in neither (manifests are never merged).
    const mixed = pilotLesson.parse({ ...DEC.lesson, activities: DEC.lesson.activities.map((a) => ({ ...a, introIllustration: SEP.ref("DEMO") })) });
    expect(media.pilotMediaIndexFor(mixed, all.indexes)).toBeNull();
    const dec = await media.resolvePilotMedia(DEC.lesson, CHILD, media.pilotMediaIndexFor(DEC.lesson, all.indexes)!);
    expect(dec.illustrations["MED2-DEC-CHAT@1"]?.src).toBe(`/api/v2/pilot/media/${DEC.ref("CHAT").sha256}?child=${CHILD}`);
  });

  it("resolvePilotMedia without an index (the daily player path) uses the store; unresolvable everywhere: unresolved", async () => {
    for (const [k, v] of Object.entries(e)) vi.stubEnv(k, v);
    const sep = await media.resolvePilotMedia(SEP.lesson, CHILD);
    expect(Object.keys(sep.illustrations).sort()).toEqual(["MED2-SEP-CHAT@1", "MED2-SEP-CHIEN@1", "MED2-SEP-DEMO@1"]);
    const dec = await media.resolvePilotMedia(DEC.lesson, CHILD);
    expect(dec.audio["MED2-DEC-INTRO@1"]?.transcriptFr).toBe(TEXT.INTRO);
    const mixed = pilotLesson.parse({ ...DEC.lesson, activities: DEC.lesson.activities.map((a) => ({ ...a, introIllustration: SEP.ref("DEMO") })) });
    await expect(media.resolvePilotMedia(mixed, CHILD)).rejects.toMatchObject({ code: "unresolved" });
    vi.stubEnv("TEKA_V2_PILOT_MEDIA_MANIFESTS", "nope");
    await expect(media.resolvePilotMedia(SEP.lesson, CHILD)).rejects.toMatchObject({ code: "root_invalid" });
  });

  it("serves a granted ref from whichever listed manifest permits it, with the file and digest checks", async () => {
    const res = await media.servePilotMedia(grantOf(DEC, "CHIEN", "illustration"), req(), "r", e);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("fictional DEC CHIEN");
    const sep = await media.servePilotMedia(grantOf(SEP, "INTRO", "audio"), req(), "r", e);
    expect(sep.status).toBe(200);
  });

  it("refuses a grant whose ref no listed manifest permits (wrong kind, unknown ref, digest of another ref)", async () => {
    expect((await media.servePilotMedia(grantOf(DEC, "CHIEN", "audio"), req(), "r", e)).status).toBe(404);
    expect((await media.servePilotMedia({ sha256: DEC.ref("CHIEN").sha256, refs: [{ key: "MED2-DEC-NOPE@1", kind: "illustration" }] }, req(), "r", e)).status).toBe(404);
    expect((await media.servePilotMedia({ sha256: DEC.ref("CHIEN").sha256, refs: [{ key: "MED2-DEC-CHAT@1", kind: "illustration" }] }, req(), "r", e)).status).toBe(404);
    expect((await media.servePilotMedia({ sha256: "0".repeat(64), refs: [{ key: "MED2-DEC-CHAT@1", kind: "illustration" }] }, req(), "r", e)).status).toBe(404);
    // A listed manifest that is not in the list of THIS server is never consulted.
    expect((await media.servePilotMedia(grantOf(DEC, "CHIEN", "illustration"), req(), "r", env(root, SEP.digest))).status).toBe(404);
    expect((await media.servePilotMedia(grantOf(DEC, "CHIEN", "illustration"), req(), "r", env(root, "bad"))).status).toBe(404);
  });

  it("answers 500 when a store file does not match its digest (a replaced file is never served)", async () => {
    const tampered = store(SEP, DEC);
    const a = DEC.assets.find((x) => x.mediaId === "MED2-DEC-CHAT")!;
    writeFileSync(path.join(tampered, DEC.digest, `${a.sha256}.png`), Buffer.from("fictional DEC CHAX")); // same size
    const res = await media.servePilotMedia(grantOf(DEC, "CHAT", "illustration"), req(), "r", env(tampered, `${SEP.digest},${DEC.digest}`));
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).not.toContain(a.sha256);
    expect(body).not.toContain(path.basename(tampered));
  });
});

describe("fixture store: manifest re-read cache and fail-closed serving (review 06-C S-2, S-6)", () => {
  it("reuses an unchanged manifest; any in-place change, swap or removal is re-read and checked again", async () => {
    const root = store(SEP, DEC);
    const e = env(root, `${SEP.digest},${DEC.digest}`);
    const first = await media.loadPilotMediaIndex(e, DEC.digest);
    const again = await media.loadPilotMediaIndex(e, DEC.digest);
    expect(first.ok && again.ok && first.index === again.index).toBe(true);

    const file = path.join(root, DEC.digest, "manifest.json");
    // Same size, different bytes: no longer hashes to its directory name.
    writeFileSync(file, DEC.manifest.replace("Image CHAT.", "Image CHAX."));
    expect(await media.loadPilotMediaIndex(e, DEC.digest)).toMatchObject({ ok: false, reason: "manifest_invalid", issues: ["sha256:not_approved"] });
    // Restored bytes are accepted again; a symlinked manifest is refused even right after a cached success.
    writeFileSync(file, DEC.manifest);
    expect((await media.loadPilotMediaIndex(e, DEC.digest)).ok).toBe(true);
    rmSync(file);
    symlinkSync(path.join(fresh(), "x"), file);
    expect(await media.loadPilotMediaIndex(e, DEC.digest)).toMatchObject({ ok: false, reason: "manifest_unreadable" });
  });

  it("serving refuses everything when one listed manifest does not load, as the pages do", async () => {
    const root = store(SEP, DEC);
    const ok = env(root, `${SEP.digest},${DEC.digest}`);
    expect((await media.servePilotMedia(grantOf(SEP, "CHAT", "illustration"), req(), "r", ok)).status).toBe(200);
    const broken = env(root, `${SEP.digest},${DEC.digest},${"0".repeat(64)}`);
    expect((await media.servePilotMedia(grantOf(SEP, "CHAT", "illustration"), req(), "r", broken)).status).toBe(404);
    expect(await media.loadPilotFixtureIndexes(broken)).toEqual({ ok: false, reason: "root_invalid" });
  });

  it("asset bytes are still verified on every request after a cached manifest", async () => {
    const root = store(SEP, DEC);
    const e = env(root, `${SEP.digest},${DEC.digest}`);
    expect((await media.servePilotMedia(grantOf(DEC, "CHIEN", "illustration"), req(), "r", e)).status).toBe(200);
    const a = DEC.assets.find((x) => x.mediaId === "MED2-DEC-CHIEN")!;
    writeFileSync(path.join(root, DEC.digest, `${a.sha256}.png`), Buffer.from("fictional DEC CHIEX"));
    expect((await media.servePilotMedia(grantOf(DEC, "CHIEN", "illustration"), req(), "r", e)).status).toBe(500);
  });
});
