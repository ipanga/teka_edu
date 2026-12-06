/**
 * TEKA-V2-P03 pilot media (docs/v2-phase03/MEDIA.md): the fixture-only "teka-v2-pilot-media/1" manifest, the index
 * loader behind canUseV2Foundations + TEKA_V2_PILOT_MEDIA_ROOT, verified bounded reads (no symlink, no escape, size +
 * SHA-256 checked), single byte ranges, lesson resolution into the player's PilotMediaAssets, and the
 * GET /api/v2/pilot/media/{sha256}?child={uuid} route (disabled 404; enabled withActor + child:read + entitlement
 * grant + AfterCommit). The entitlement queries run against a FAKE request-context transaction: the real drizzle SQL
 * is rendered with PgDialect and answered from an in-memory world filtered by the statement's own parameters
 * (household, child, route, day, digest), so scoping is exercised without a database (RLS itself is not).
 * Fictional bytes in a temporary directory: no database, network or real media.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ACTOR = vi.hoisted(() => ({ userId: "00000000-0000-4000-8000-000000000001", email: "parent@example.test", memberships: [] }));
const TX = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock("@/server/http/route", () => {
  class AfterCommit {
    constructor(readonly run: () => Promise<Response>) {}
  }
  return {
    AfterCommit,
    withActor: vi.fn(async (_req: Request, fn: (a: unknown, c: unknown) => Promise<unknown>, opts?: { abort?: (e: unknown, id: string) => Response | null }) => {
      try {
        const out = await fn(ACTOR, { tx: TX, requestId: "req-1" });
        return out instanceof AfterCommit ? await out.run() : out;
      } catch (e) {
        return opts?.abort?.(e, "req-1") ?? new Response(null, { status: 500 });
      }
    }),
  };
});
vi.mock("@/server/services/learning", () => {
  class LearningRefusal extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
    ) {
      super(code);
    }
  }
  return {
    LearningRefusal,
    refuse: (status: number, code: string) => {
      throw new LearningRefusal(status, code);
    },
    authorizeRead: vi.fn(),
  };
});
vi.mock("@/server/learning/http", async () => {
  const { problem } = await import("@/server/http/problem");
  return {
    learningAbort: (e: unknown, requestId: string) =>
      e && typeof e === "object" && "status" in e && "code" in e ? problem(e.status as number, e.code as "not_found", { requestId }) : null,
  };
});

const media = await import("@/server/v2/pilot/media");
const { pilotLesson } = await import("@/shared/contracts/v2/pilot");
const routeModule = await import("@/server/http/route");
const learning = await import("@/server/services/learning");
const route = await import("@/app/api/v2/pilot/media/[sha256]/route");

/* ------------------------------------------------------------------ fixture */

const DISPOSABLE = "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1";
const ENABLED = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: DISPOSABLE };
const CHILD = "11111111-1111-4111-8111-111111111111";
const ELIG = "isolated_evaluation_only";

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

const TEXT = {
  INTRO: "Regarde et écoute l'exemple.",
  PROMPT: "Montre-moi le chat.",
  HELP: "Écoute encore la consigne, puis essaie.",
  BRAVO: "Bravo, c'est bien ça !",
  ENCORE: "Essayons encore ensemble.",
} as const;
type AudioId = keyof typeof TEXT;
const AUDIO_IDS = Object.keys(TEXT) as AudioId[];

/** Fictional bytes; DEMO and CHAT are the SAME bytes (two ref aliases of one digest). */
const BYTES: Record<string, Buffer> = {
  ...Object.fromEntries(AUDIO_IDS.map((id) => [id, Buffer.from(`fictional audio ${id}`)])),
  CHAT: Buffer.from("fictional picture of a cat"),
  DEMO: Buffer.from("fictional picture of a cat"),
  CHIEN: Buffer.from("fictional picture of a dog"),
  /** Pinned only by the OTHER lesson (a draft / another route / another child's history, depending on the test). */
  SECRET: Buffer.from("fictional picture of a draft-only lion"),
};
const ref = (id: string) => ({ mediaId: `MED2-T-${id}`, version: 1, sha256: sha(BYTES[id]!) });

function audioEntry(id: AudioId, over: Record<string, unknown> = {}) {
  return { mediaId: `MED2-T-${id}`, version: 1, kind: "audio", sha256: sha(BYTES[id]!), bytes: BYTES[id]!.length, mime: "audio/mpeg", releaseEligibility: ELIG, transcriptFr: TEXT[id], durationMs: 1500, ...over };
}
function illustrationEntry(id: string, altFr: string, over: Record<string, unknown> = {}) {
  return { mediaId: `MED2-T-${id}`, version: 1, kind: "illustration", sha256: sha(BYTES[id]!), bytes: BYTES[id]!.length, mime: "image/png", releaseEligibility: ELIG, altFr, widthPx: 512, heightPx: 512, ...over };
}
const MANIFEST = {
  schema: "teka-v2-pilot-media/1",
  assets: [
    ...AUDIO_IDS.map((id) => audioEntry(id)),
    illustrationEntry("DEMO", "Oka montre un chat."),
    illustrationEntry("CHAT", "Un chat assis."),
    illustrationEntry("CHIEN", "Un chien assis."),
    illustrationEntry("SECRET", "Un lion assis."),
  ],
};

const LESSON = pilotLesson.parse({
  schema: "teka-v2-pilot/1",
  titleFr: "Écoute et montre",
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
      params: {
        choices: [
          { key: "chat", labelFr: "le chat", illustration: ref("CHAT") },
          { key: "chien", labelFr: "le chien", illustration: ref("CHIEN") },
        ],
        correctKey: "chat",
      },
    },
  ],
});

/** The same lesson with the "chien" choice replaced by SECRET: the only lesson that pins SECRET. */
const OTHER = pilotLesson.parse({
  ...LESSON,
  activities: LESSON.activities.map((a) => ({
    ...a,
    params: { ...a.params, choices: (a.params as { choices: { key: string }[] }).choices.map((c) => (c.key === "chien" ? { ...c, illustration: ref("SECRET") } : c)) },
  })),
});

/* ------------------------------------------------------------------ fake request-context world */

const HOUSEHOLD = "22222222-2222-4222-8222-222222222222";
const SIBLING = "44444444-4444-4444-8444-444444444444";
const CAL = "33333333-3333-4333-8333-333333333333";
const CAL_OTHER = "55555555-5555-4555-8555-555555555555";
const DAY = "2026-09-03";
const CALENDAR = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8")) as unknown;

type Edition = { cal: string; grade: string; date: string; slot: number; content: unknown; activity_count: number; digest_ok: boolean };
type Enrollment = { householdId: string; childId: string; grade: string; cal: string; start_date: string | null; published: boolean; settings: unknown };
type World = { gate: boolean; purpose: string;enrollments: Enrollment[]; visible: Edition[]; attempts: { householdId: string; childId: string; edition: Edition }[] };

const edition = (content: unknown, over: Partial<Edition> = {}): Edition => ({ cal: CAL, grade: "MS", date: DAY, slot: 1, content, activity_count: 1, digest_ok: true, ...over });
const enrollment = (childId: string, over: Partial<Enrollment> = {}): Enrollment => ({
  householdId: HOUSEHOLD,
  childId,
  grade: "MS",
  cal: CAL,
  start_date: null,
  published: true,
  settings: CALENDAR,
  ...over,
});
/** Default: CHILD and SIBLING enrolled on the same route; LESSON is the route's visible edition; nothing else. */
const baseWorld = (): World => ({ gate: true, purpose: "fictional_fixture", enrollments: [enrollment(CHILD), enrollment(SIBLING)], visible: [edition(LESSON)], attempts: [] });

let world: World = baseWorld();
let queries: { text: string; params: unknown[] }[] = [];
const dialect = new PgDialect();

/** Answers each statement from `world`, filtered by the statement's OWN parameters (a missing scope matches nothing). */
/** Same contract as before: runs synchronously on call, an unexpected statement becomes a rejection. */
const fakeExecute = (q: SQL): Promise<{ rows: unknown[] }> => new Promise((resolve) => resolve(answer(q)));

function answer(q: SQL): { rows: unknown[] } {
  const { sql: text, params } = dialect.sqlToQuery(q);
  queries.push({ text, params });
  const has = (v: unknown) => params.includes(v);
  const digest = params.find((p): p is string => typeof p === "string" && /^[0-9a-f]{64}$/.test(p)) ?? "\u0000";
  const pins = (e: Edition) => JSON.stringify(e.content).includes(digest);
  const row = (e: Edition) => ({ content: e.content, activity_count: e.activity_count, digest_ok: e.digest_ok });
  if (text.includes("n.nspname = 'teka_v2_pilot'")) return { rows: [{ ok: world.gate }] };
  if (text.includes("n.nspname = 'teka_v2'")) return { rows: [{ readable: params.length }] };
  if (text.includes("teka_v2.runtime_toggle")) return { rows: [{ published_read: world.gate }] };
  if (text.includes("teka_v2_pilot.family_open(false)")) return { rows: [{ r: world.gate, cls: world.purpose }] };
  if (text.includes("teka_v2.child_grade_enrollment")) {
    return {
      rows: world.enrollments
        .filter((e) => has(e.householdId) && has(e.childId))
        .map((e) => ({
          grade_code: e.grade,
          calendar_profile_version_id: e.cal,
          academic_year_id: "2026-2027",
          start_date: e.start_date,
          settings: e.settings,
          calendar_year: "2026-2027",
          published: e.published,
        })),
    };
  }
  if (text.includes("from teka_v2_pilot.visible_edition v")) {
    return { rows: world.visible.filter((e) => has(e.cal) && has(e.grade) && has(e.date) && e.slot <= 3 && pins(e)).map(row) };
  }
  if (text.includes("from teka_v2_pilot.lesson_edition e") && text.includes("teka_v2_pilot.lesson_attempt a")) {
    return { rows: world.attempts.filter((a) => has(a.householdId) && has(a.childId) && has(a.edition.cal) && has(a.edition.grade) && pins(a.edition)).map((a) => row(a.edition)) };
  }
  throw new Error(`unexpected statement: ${text.slice(0, 80)}`);
}

const EXT: Record<string, string> = { "audio/mpeg": "mp3", "image/png": "png" };
let dir = "";
const cleanup: string[] = [];

function writeFixture(target: string, manifest: unknown = MANIFEST): void {
  writeFileSync(path.join(target, "manifest.json"), JSON.stringify(manifest));
  for (const a of MANIFEST.assets) writeFileSync(path.join(target, `${a.sha256}.${EXT[a.mime]}`), BYTES[a.mediaId.slice("MED2-T-".length)]!);
}
function freshDir(): string {
  const d = mkdtempSync(path.join(tmpdir(), "teka-pilot-media-"));
  cleanup.push(d);
  return d;
}

beforeAll(() => {
  dir = freshDir();
  writeFixture(dir);
});
afterAll(() => {
  for (const d of cleanup) rmSync(d, { recursive: true, force: true });
});

const logs = ["log", "info", "warn", "error", "debug"] as const;
const spyConsole = () => logs.map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
let consoleSpies: ReturnType<typeof spyConsole> = [];
beforeEach(() => {
  consoleSpies = spyConsole();
  vi.mocked(learning.authorizeRead).mockResolvedValue({ archived: false, householdId: HOUSEHOLD } as never);
  world = baseWorld();
  queries = [];
  TX.execute.mockReset();
  TX.execute.mockImplementation(fakeExecute);
});
afterEach(() => {
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.mocked(routeModule.withActor).mockClear();
  vi.mocked(learning.authorizeRead).mockReset();
});

/* ------------------------------------------------------------------ manifest */

describe("pilot media manifest", () => {
  it("accepts the canonical shape, WAV audio, and digest aliases with identical file data", () => {
    expect(media.parsePilotMediaManifest(MANIFEST).ok).toBe(true);
    const wav = { ...MANIFEST, assets: [audioEntry("INTRO", { mime: "audio/wav" })] };
    expect(media.parsePilotMediaManifest(wav).ok).toBe(true);
  });

  it.each([
    ["public flag", { public: true }],
    ["rights", { rights: { basis: "owner_created" } }],
    ["review", { review: { status: "approved" } }],
    ["a path", { path: "media/v2/audio/x.mp3" }],
    ["a url", { url: "https://example.test/a.mp3" }],
    ["another eligibility", { releaseEligibility: "release" }],
    ["an svg", { mime: "image/svg+xml" }],
  ])("refuses an entry with %s", (_l, over) => {
    const m = { ...MANIFEST, assets: [illustrationEntry("CHAT", "Un chat assis.", over)] };
    expect(media.parsePilotMediaManifest(m).ok).toBe(false);
  });

  it("refuses a wrong schema, a duplicate ref, oversized bytes, an alias with different file data and unsafe text", () => {
    expect(media.parsePilotMediaManifest({ ...MANIFEST, schema: "teka-v2-media/1" }).ok).toBe(false);
    expect(media.parsePilotMediaManifest({ ...MANIFEST, assets: [...MANIFEST.assets, MANIFEST.assets[0]] }).ok).toBe(false);
    const big = media.parsePilotMediaManifest({ ...MANIFEST, assets: [illustrationEntry("CHAT", "Un chat assis.", { bytes: 2 * 1024 * 1024 + 1 })] });
    expect(big.ok ? [] : big.issues).toContain("assets.0.bytes:too_large");
    const alias = media.parsePilotMediaManifest({
      ...MANIFEST,
      assets: [illustrationEntry("CHAT", "Un chat assis."), illustrationEntry("DEMO", "Oka montre un chat.", { widthPx: 256 })],
    });
    expect(alias.ok).toBe(false);
    expect(media.parsePilotMediaManifest({ ...MANIFEST, assets: [audioEntry("PROMPT", { transcriptFr: "<b>chat</b>" })] }).ok).toBe(false);
    expect(media.parsePilotMediaManifest({ ...MANIFEST, extra: 1 }).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ index loading */

describe("loadPilotMediaIndex", () => {
  it("is disabled by default and in production, whatever the root", async () => {
    expect(await media.loadPilotMediaIndex({ TEKA_V2_PILOT_MEDIA_ROOT: dir })).toEqual({ ok: false, reason: "disabled" });
    expect(await media.loadPilotMediaIndex({ ...ENABLED, TEKA_ENV: "production", TEKA_V2_PILOT_MEDIA_ROOT: dir })).toEqual({ ok: false, reason: "disabled" });
  });

  it("loads a valid fixture root; the root never appears in the enumerable / serialised index", async () => {
    const r = await media.loadPilotMediaIndex({ ...ENABLED, TEKA_V2_PILOT_MEDIA_ROOT: dir });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.index.byRef.size).toBe(MANIFEST.assets.length);
    expect(r.index.bySha.size).toBe(MANIFEST.assets.length - 1);
    expect(Object.keys(r.index).sort()).toEqual(["byRef", "bySha"]);
    expect(JSON.stringify(r.index)).not.toContain(path.basename(dir));
  });

  it.each([
    ["unset", undefined, "root_unset"],
    ["empty", "", "root_unset"],
    ["relative", "fixtures/media", "root_invalid"],
    ["with ..", "/tmp/../tmp", "root_invalid"],
    ["trailing slash", "/tmp/", "root_invalid"],
    ["the filesystem root", "/", "root_invalid"],
    ["absent", "/nonexistent-teka-pilot-media-root", "root_invalid"],
    ["inside public/", path.join(process.cwd(), "public"), "root_invalid"],
  ])("refuses a root that is %s", async (_l, root, reason) => {
    const r = await media.loadPilotMediaIndex({ ...ENABLED, TEKA_V2_PILOT_MEDIA_ROOT: root });
    expect(r).toMatchObject({ ok: false, reason });
  });

  it("refuses a missing, symlinked, oversized, non-JSON or invalid manifest", async () => {
    const env = (d: string) => ({ ...ENABLED, TEKA_V2_PILOT_MEDIA_ROOT: d });
    const empty = freshDir();
    expect(await media.loadPilotMediaIndex(env(empty))).toMatchObject({ reason: "manifest_unreadable" });

    const linked = freshDir();
    symlinkSync(path.join(dir, "manifest.json"), path.join(linked, "manifest.json"));
    expect(await media.loadPilotMediaIndex(env(linked))).toMatchObject({ reason: "manifest_unreadable" });

    const big = freshDir();
    writeFileSync(path.join(big, "manifest.json"), " ".repeat(media.PILOT_MEDIA_MANIFEST_MAX_BYTES + 1));
    expect(await media.loadPilotMediaIndex(env(big))).toMatchObject({ reason: "manifest_too_large" });

    const junk = freshDir();
    writeFileSync(path.join(junk, "manifest.json"), "{not json");
    expect(await media.loadPilotMediaIndex(env(junk))).toMatchObject({ reason: "manifest_invalid" });

    const bad = freshDir();
    writeFileSync(path.join(bad, "manifest.json"), JSON.stringify({ ...MANIFEST, schema: "x" }));
    expect(await media.loadPilotMediaIndex(env(bad))).toMatchObject({ reason: "manifest_invalid" });
  });
});

/* ------------------------------------------------------------------ verified reads */

describe("readPilotMediaFile", () => {
  it("returns the verified bytes of a manifest digest, and nothing for an unknown or malformed digest", async () => {
    const index = await media.buildPilotMediaIndex(MANIFEST, dir);
    const f = await media.readPilotMediaFile(index, ref("CHAT").sha256);
    expect(f.ok && Buffer.from(f.body).equals(BYTES.CHAT!)).toBe(true);
    expect(await media.readPilotMediaFile(index, "0".repeat(64))).toEqual({ ok: false, error: "unknown" });
    expect(await media.readPilotMediaFile(index, `../${ref("CHAT").sha256}`)).toEqual({ ok: false, error: "unknown" });
    expect(await media.readPilotMediaFile(index, "manifest.json")).toEqual({ ok: false, error: "unknown" });
  });

  it("refuses a missing file, a symlink, a wrong size and tampered bytes (integrity)", async () => {
    const d = freshDir();
    const index = await media.buildPilotMediaIndex(MANIFEST, d);
    const s = ref("PROMPT").sha256;
    expect(await media.readPilotMediaFile(index, s)).toEqual({ ok: false, error: "unavailable" });

    symlinkSync(path.join(dir, `${s}.mp3`), path.join(d, `${s}.mp3`));
    expect(await media.readPilotMediaFile(index, s)).toEqual({ ok: false, error: "unavailable" });

    const h = ref("HELP").sha256;
    writeFileSync(path.join(d, `${h}.mp3`), Buffer.concat([BYTES.HELP!, Buffer.from("x")]));
    expect(await media.readPilotMediaFile(index, h)).toEqual({ ok: false, error: "unavailable" });

    const b = ref("BRAVO").sha256;
    const tampered = Buffer.from(BYTES.BRAVO!);
    tampered[0] = tampered[0]! ^ 1;
    writeFileSync(path.join(d, `${b}.mp3`), tampered);
    expect(await media.readPilotMediaFile(index, b)).toEqual({ ok: false, error: "integrity" });

    // The file name is rebuilt from the manifest MIME: a same-digest file with another extension is never opened.
    const e = ref("ENCORE").sha256;
    writeFileSync(path.join(d, `${e}.ogg`), BYTES.ENCORE!);
    expect(await media.readPilotMediaFile(index, e)).toEqual({ ok: false, error: "unavailable" });
  });
});

/* ------------------------------------------------------------------ HTTP helpers */

describe("request parsing and byte ranges", () => {
  const S = "a".repeat(64);
  const u = (q: string) => new URL(`http://localhost:3000/api/v2/pilot/media/${S}${q}`);

  it("accepts exactly a 64-hex digest and one child uuid", () => {
    expect(media.pilotMediaRequest(S, u(`?child=${CHILD.toUpperCase()}`))).toEqual({ sha256: S, childId: CHILD });
    for (const seg of ["A".repeat(64), "a".repeat(63), `${S}.png`, "..", `../${S}`, `${S}%2f`]) expect(media.pilotMediaRequest(seg, u(`?child=${CHILD}`))).toBeNull();
    for (const q of ["", "?child=nope", `?child=${CHILD}&child=${CHILD}`, `?child=${CHILD}&x=1`, `?household=${CHILD}&child=${CHILD}`]) expect(media.pilotMediaRequest(S, u(q)), q).toBeNull();
  });

  it("builds the same-origin src and refuses anything else", () => {
    expect(media.pilotMediaSrc(S, CHILD)).toBe(`/api/v2/pilot/media/${S}?child=${CHILD}`);
    expect(() => media.pilotMediaSrc("../x", CHILD)).toThrow(media.PilotMediaError);
    expect(() => media.pilotMediaSrc(S, "1")).toThrow(media.PilotMediaError);
  });

  it.each([
    [null, "none"],
    ["bytes=0-1", { start: 0, end: 1 }],
    ["bytes=5-", { start: 5, end: 9 }],
    ["bytes=-3", { start: 7, end: 9 }],
    ["bytes=-30", { start: 0, end: 9 }],
    ["bytes=2-99", { start: 2, end: 9 }],
    ["bytes=10-", "unsatisfiable"],
    ["bytes=-0", "unsatisfiable"],
    ["bytes=3-1", "none"],
    ["bytes=0-1,4-5", "none"],
    ["items=0-1", "none"],
    ["bytes=-", "none"],
  ])("parses Range %s on 10 bytes", (h, want) => {
    expect(media.parseByteRange(h, 10)).toEqual(want);
  });

  it("answers 200 / 206 / 416 with private, same-origin headers", async () => {
    const entry = media.pilotMediaEntry.parse(illustrationEntry("CHAT", "Un chat assis."));
    const body = new Uint8Array(BYTES.CHAT!);
    const req = (h: Record<string, string> = {}) => new Request("http://localhost:3000/x", { headers: h });

    const full = media.pilotMediaResponse(entry, body, req(), "r");
    expect(full.status).toBe(200);
    expect(Buffer.from(await full.arrayBuffer()).equals(BYTES.CHAT!)).toBe(true);
    expect(Object.fromEntries(full.headers)).toMatchObject({
      "cache-control": "private, no-store, max-age=0",
      "content-type": "image/png",
      "content-length": String(body.length),
      "accept-ranges": "bytes",
      "cross-origin-resource-policy": "same-origin",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });

    const part = media.pilotMediaResponse(entry, body, req({ range: "bytes=0-3" }), "r");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 0-3/${body.length}`);
    expect(Buffer.from(await part.arrayBuffer()).toString()).toBe("fict");

    const none = media.pilotMediaResponse(entry, body, req({ range: `bytes=${body.length}-` }), "r");
    expect(none.status).toBe(416);
    expect(none.headers.get("content-range")).toBe(`bytes */${body.length}`);

    expect(media.pilotMediaResponse(entry, body, req({ range: "bytes=0-3", "if-range": '"other"' }), "r").status).toBe(200);
  });
});

/* ------------------------------------------------------------------ lesson resolution */

describe("resolvePilotMedia", () => {
  it("returns the player map: same-origin src per ref, transcripts, alt text and dimensions; no filesystem location", async () => {
    const index = await media.buildPilotMediaIndex(MANIFEST, dir);
    const assets = await media.resolvePilotMedia(LESSON, CHILD.toUpperCase(), index);
    expect(Object.keys(assets.audio).sort()).toEqual(AUDIO_IDS.map((id) => `MED2-T-${id}@1`).sort());
    expect(Object.keys(assets.illustrations).sort()).toEqual(["MED2-T-CHAT@1", "MED2-T-CHIEN@1", "MED2-T-DEMO@1"]);
    expect(assets.audio["MED2-T-PROMPT@1"]).toEqual({ src: `/api/v2/pilot/media/${ref("PROMPT").sha256}?child=${CHILD}`, transcriptFr: TEXT.PROMPT });
    expect(assets.illustrations["MED2-T-DEMO@1"]).toEqual({ src: `/api/v2/pilot/media/${ref("CHAT").sha256}?child=${CHILD}`, altFr: "Oka montre un chat.", widthPx: 512, heightPx: 512 });
    const text = JSON.stringify(assets);
    expect(text).not.toContain(path.basename(dir));
    expect(text).not.toMatch(/manifest|\.png|\.mp3|isolated_evaluation_only/);
  });

  const unresolved = async (manifest: unknown) => {
    const index = await media.buildPilotMediaIndex(manifest, dir);
    try {
      await media.resolvePilotMedia(LESSON, CHILD, index);
    } catch (e) {
      expect(e).toBeInstanceOf(media.PilotMediaError);
      return (e as InstanceType<typeof media.PilotMediaError>).issues;
    }
    throw new Error("resolved unexpectedly");
  };
  const replace = (i: number, entry: unknown) => ({ ...MANIFEST, assets: MANIFEST.assets.map((a, j) => (j === i ? entry : a)) });
  const at = (id: string) => MANIFEST.assets.findIndex((a) => a.mediaId === `MED2-T-${id}`);

  it("refuses a missing ref, another version, a kind mismatch, a digest mismatch and an inexact transcript", async () => {
    expect(await unresolved({ ...MANIFEST, assets: MANIFEST.assets.filter((a) => a.mediaId !== "MED2-T-CHIEN") })).toEqual(["missing:ecoute-chat:choice:chien:MED2-T-CHIEN@1"]);
    expect(await unresolved(replace(at("HELP"), audioEntry("HELP", { version: 2 })))).toEqual(["missing:ecoute-chat:help_audio:MED2-T-HELP@1"]);
    const audioAsPicture = { ...illustrationEntry("CHIEN", "Un chien assis."), mediaId: "MED2-T-HELP", sha256: ref("HELP").sha256, bytes: BYTES.HELP!.length };
    expect(await unresolved(replace(at("HELP"), audioAsPicture))).toEqual(["kind_mismatch:ecoute-chat:help_audio:MED2-T-HELP@1"]);
    expect(await unresolved(replace(at("CHIEN"), illustrationEntry("CHIEN", "Un chien assis.", { sha256: "f".repeat(64) })))).toEqual([
      "digest_mismatch:ecoute-chat:choice:chien:MED2-T-CHIEN@1",
    ]);
    expect(await unresolved(replace(at("PROMPT"), audioEntry("PROMPT", { transcriptFr: "Montre-moi le chat !" })))).toEqual([
      "transcript_mismatch:ecoute-chat:prompt_audio:MED2-T-PROMPT@1",
    ]);
  });

  it("refuses an invalid lesson, an invalid child id, and an unusable index", async () => {
    const index = await media.buildPilotMediaIndex(MANIFEST, dir);
    await expect(media.resolvePilotMedia({ ...LESSON, score: 1 }, CHILD, index)).rejects.toMatchObject({ code: "lesson_invalid" });
    await expect(media.resolvePilotMedia(LESSON, "not-a-uuid", index)).rejects.toMatchObject({ code: "child_invalid" });
    vi.stubEnv("TEKA_V2_FOUNDATION", undefined);
    await expect(media.resolvePilotMedia(LESSON, CHILD)).rejects.toMatchObject({ code: "disabled" });
  });
});

/* ------------------------------------------------------------------ entitlement */

describe("media entitlement (grant + permitted alias)", () => {
  // The grant reads the pilot clock, which honours the fixture day only when the V2 fixture capability is on. Set the
  // disposable test configuration explicitly (restored by vi.unstubAllEnvs in the global afterEach) so the suite does
  // not depend on the caller's shell environment.
  beforeEach(() => {
    for (const [k, v] of Object.entries(ENABLED)) vi.stubEnv(k, v);
  });
  const scope = (childId = CHILD) => ({ householdId: HOUSEHOLD, childId });
  const grantKeys = (g: { refs: readonly { key: string; kind: string }[] } | null) => (g ? g.refs.map((r) => `${r.key}#${r.kind}`).sort() : null);
  const row = (content: unknown, over: Partial<{ activity_count: number; digest_ok: boolean }> = {}) => ({ content, activity_count: 1, digest_ok: true, ...over });

  it("collects only the refs whose PINNED digest is the requested one, from valid lessons only", () => {
    expect(grantKeys(media.pilotMediaGrantFrom([row(LESSON)], ref("CHAT").sha256))).toEqual(["MED2-T-CHAT@1#illustration", "MED2-T-DEMO@1#illustration"]);
    expect(grantKeys(media.pilotMediaGrantFrom([row(LESSON)], ref("PROMPT").sha256))).toEqual(["MED2-T-PROMPT@1#audio"]);
    expect(media.pilotMediaGrantFrom([row(LESSON)], ref("SECRET").sha256)).toBeNull();
    expect(media.pilotMediaGrantFrom([row(LESSON)], "0".repeat(64))).toBeNull();
    expect(media.pilotMediaGrantFrom([row(LESSON)], ref("CHAT").sha256.toUpperCase())).toBeNull();
    // Unbound digest, wrong activity count, invalid descriptor: nothing collected from them.
    expect(media.pilotMediaGrantFrom([row(OTHER, { digest_ok: false })], ref("SECRET").sha256)).toBeNull();
    expect(media.pilotMediaGrantFrom([row(OTHER, { activity_count: 2 })], ref("SECRET").sha256)).toBeNull();
    expect(media.pilotMediaGrantFrom([row({ ...OTHER, score: 1 })], ref("SECRET").sha256)).toBeNull();
    expect(media.pilotMediaGrantFrom([row({ secret: ref("SECRET") })], ref("SECRET").sha256)).toBeNull();
  });

  it("requires a manifest entry for a PERMITTED ref with the same digest and kind (an unrelated alias does not count)", async () => {
    const grant = media.pilotMediaGrantFrom([row(LESSON)], ref("CHAT").sha256)!;
    const index = await media.buildPilotMediaIndex(MANIFEST, dir);
    expect(media.pilotMediaPermittedEntry(index, grant)?.sha256).toBe(ref("CHAT").sha256);

    const only = (ids: string[]) => ({ ...MANIFEST, assets: MANIFEST.assets.filter((a) => ids.includes(a.mediaId.slice("MED2-T-".length))) });
    // The digest is only in the manifest under a ref no granted lesson pins.
    const aliasOnly = { ...MANIFEST, assets: [{ ...illustrationEntry("CHAT", "Un chat assis."), mediaId: "MED2-T-UNRELATED" }] };
    expect(media.pilotMediaPermittedEntry(await media.buildPilotMediaIndex(aliasOnly, dir), grant)).toBeNull();
    // The granted ref exists in the manifest but with another digest, or another kind.
    const moved = { ...MANIFEST, assets: [illustrationEntry("CHAT", "Un chat assis.", { sha256: ref("CHIEN").sha256, bytes: BYTES.CHIEN!.length })] };
    expect(media.pilotMediaPermittedEntry(await media.buildPilotMediaIndex(moved, dir), grant)).toBeNull();
    const asAudio = { ...MANIFEST, assets: [{ ...audioEntry("INTRO"), mediaId: "MED2-T-CHAT", sha256: ref("CHAT").sha256, bytes: BYTES.CHAT!.length }] };
    expect(media.pilotMediaPermittedEntry(await media.buildPilotMediaIndex(asAudio, dir), grant)).toBeNull();
    // One permitted alias is enough.
    expect(media.pilotMediaPermittedEntry(await media.buildPilotMediaIndex(only(["DEMO"]), dir), grant)?.mediaId).toBe("MED2-T-DEMO");
  });

  it("grants the visible edition of the child's own route on the fixture day, scoped by household and child", async () => {
    const g = await media.pilotMediaGrant(TX as never, scope(), ref("CHAT").sha256);
    expect(grantKeys(g)).toEqual(["MED2-T-CHAT@1#illustration", "MED2-T-DEMO@1#illustration"]);
    const enr = queries.find((q) => q.text.includes("teka_v2.child_grade_enrollment"))!;
    expect(enr.params).toEqual(expect.arrayContaining([HOUSEHOLD, CHILD]));
    expect(enr.text).toContain("e.closed_at is null");
    const vis = queries.find((q) => q.text.includes("from teka_v2_pilot.visible_edition v"))!;
    expect(vis.params).toEqual(expect.arrayContaining([CAL, "MS", DAY, ref("CHAT").sha256]));
    const hist = queries.find((q) => q.text.includes("teka_v2_pilot.lesson_attempt a"))!;
    expect(hist.params).toEqual(expect.arrayContaining([HOUSEHOLD, CHILD, CAL, "MS", media.PILOT_MEDIA_HISTORY_EDITIONS]));
  });

  it("refuses a digest pinned only by a draft, another route or another slot range", async () => {
    // Draft: an edition nobody can see as visible and nobody has attempted.
    expect(await media.pilotMediaGrant(TX as never, scope(), ref("SECRET").sha256)).toBeNull();
    // Visible on another calendar version / grade / day / beyond the plan slots: not this child's route.
    world.visible.push(edition(OTHER, { cal: CAL_OTHER }), edition(OTHER, { grade: "GS" }), edition(OTHER, { date: "2026-09-04" }), edition(OTHER, { slot: 4 }));
    expect(await media.pilotMediaGrant(TX as never, scope(), ref("SECRET").sha256)).toBeNull();
    // Unknown digest.
    expect(await media.pilotMediaGrant(TX as never, scope(), "0".repeat(64))).toBeNull();
  });

  it("grants editions this child already has attempts on (resume / history), never another child's", async () => {
    world.attempts.push({ householdId: HOUSEHOLD, childId: SIBLING, edition: edition(OTHER) });
    expect(await media.pilotMediaGrant(TX as never, scope(CHILD), ref("SECRET").sha256)).toBeNull();
    expect(grantKeys(await media.pilotMediaGrant(TX as never, scope(SIBLING), ref("SECRET").sha256))).toEqual(["MED2-T-SECRET@1#illustration"]);
    // Same child id under another household: nothing.
    expect(await media.pilotMediaGrant(TX as never, { householdId: "66666666-6666-4666-8666-666666666666", childId: SIBLING }, ref("SECRET").sha256)).toBeNull();
    // An attempt on another route than the child's current open enrollment: nothing.
    world.attempts = [{ householdId: HOUSEHOLD, childId: CHILD, edition: edition(OTHER, { cal: CAL_OTHER }) }];
    expect(await media.pilotMediaGrant(TX as never, scope(CHILD), ref("SECRET").sha256)).toBeNull();
  });

  it("keeps history when the fixture day is not offered, but drops the visible edition", async () => {
    world.enrollments = [enrollment(CHILD, { start_date: "2026-09-10" })];
    world.attempts.push({ householdId: HOUSEHOLD, childId: CHILD, edition: edition(OTHER) });
    expect(await media.pilotMediaGrant(TX as never, scope(), ref("CHIEN").sha256)).toBeNull(); // only in the visible LESSON
    expect(queries.some((q) => q.text.includes("from teka_v2_pilot.visible_edition v"))).toBe(false);
    expect(grantKeys(await media.pilotMediaGrant(TX as never, scope(), ref("SECRET").sha256))).toEqual(["MED2-T-SECRET@1#illustration"]);
  });

  it.each([
    ["the pilot gate is closed", (w: World) => void (w.gate = false)],
    ["the fixture capability meets a canonical database", (w: World) => void (w.purpose = "canonical_production")],
    ["the child has no open V2 enrollment", (w: World) => void (w.enrollments = [enrollment(SIBLING)])],
    ["two open V2 enrollments are visible", (w: World) => void w.enrollments.push(enrollment(CHILD, { grade: "GS" }))],
    ["the calendar release is not published", (w: World) => void (w.enrollments = [enrollment(CHILD, { published: false })])],
    ["the grade is not a pilot grade", (w: World) => void (w.enrollments = [enrollment(CHILD, { grade: "CP" })])],
    ["the calendar config is invalid", (w: World) => void (w.enrollments = [enrollment(CHILD, { settings: { schema: "x" } })])],
  ])("grants nothing when %s", async (_l, mutate) => {
    mutate(world);
    world.attempts.push({ householdId: HOUSEHOLD, childId: CHILD, edition: edition(LESSON) });
    expect(await media.pilotMediaGrant(TX as never, scope(), ref("CHAT").sha256)).toBeNull();
  });

  it("refuses malformed scope or digest before any statement", async () => {
    expect(await media.pilotMediaGrant(TX as never, { householdId: "h", childId: CHILD }, ref("CHAT").sha256)).toBeNull();
    expect(await media.pilotMediaGrant(TX as never, scope("nope"), ref("CHAT").sha256)).toBeNull();
    expect(await media.pilotMediaGrant(TX as never, scope(), ref("CHAT").sha256.toUpperCase())).toBeNull();
    expect(TX.execute).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ route */

describe("GET /api/v2/pilot/media/{sha256}", () => {
  const S = () => ref("CHAT").sha256;
  const call = (opts: { sha?: string; q?: string; headers?: Record<string, string>; method?: "GET" } = {}) => {
    const sha256 = opts.sha ?? S();
    const req = new Request(`http://localhost:3000/api/v2/pilot/media/${sha256}${opts.q ?? `?child=${CHILD}`}`, { headers: opts.headers });
    return route.GET(req, { params: Promise.resolve({ sha256 }) });
  };
  const enable = (root: string = dir) => {
    for (const [k, v] of Object.entries({ ...ENABLED, TEKA_V2_PILOT_MEDIA_ROOT: root })) vi.stubEnv(k, v);
  };

  it("is the no-store 404 of an unknown path while disabled, before identity, database or filesystem", async () => {
    vi.stubEnv("TEKA_V2_FOUNDATION", undefined);
    vi.stubEnv("TEKA_V2_PILOT_MEDIA_ROOT", dir);
    for (const res of [await call(), route.POST(), route.OPTIONS(), route.DELETE()]) {
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store, max-age=0");
    }
    expect(routeModule.withActor).not.toHaveBeenCalled();
    expect(learning.authorizeRead).not.toHaveBeenCalled();
  });

  it("serves verified bytes to an authorised reader of the requested child (household derived, never supplied)", async () => {
    enable();
    const res = await call({ headers: { "sec-fetch-site": "same-origin" } });
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(BYTES.CHAT!)).toBe(true);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(vi.mocked(learning.authorizeRead).mock.calls).toEqual([[TX, ACTOR, CHILD]]);
    const ranged = await call({ headers: { range: "bytes=0-3" } });
    expect(ranged.status).toBe(206);
  });

  it("refuses cross-site fetches, malformed targets, unauthorised and archived children, and unknown digests", async () => {
    enable();
    expect((await call({ headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect((await call({ headers: { "sec-fetch-site": "same-site" } })).status).toBe(403);
    expect((await call({ q: "" })).status).toBe(404);
    expect((await call({ q: `?child=${CHILD}&household=${CHILD}` })).status).toBe(404);
    expect((await call({ sha: "../manifest.json" })).status).toBe(404);
    expect(learning.authorizeRead).not.toHaveBeenCalled();

    vi.mocked(learning.authorizeRead).mockRejectedValueOnce(Object.assign(new Error("x"), { status: 404, code: "not_found" }));
    expect((await call()).status).toBe(404);
    vi.mocked(learning.authorizeRead).mockResolvedValueOnce({ archived: true, householdId: "h" } as never);
    expect((await call()).status).toBe(409);
    expect((await call({ sha: "0".repeat(64) })).status).toBe(404);
  });

  it("is 404 when the fixture root is unusable and 500 when bytes fail their digest", async () => {
    enable(freshDir());
    expect((await call()).status).toBe(404);
    const d = freshDir();
    writeFixture(d);
    writeFileSync(path.join(d, `${S()}.png`), Buffer.from(BYTES.CHAT!).fill(0x41));
    enable(d);
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain(S());
  });

  it("is the generic 404 for a manifest digest the child is not entitled to, decided before any file I/O", async () => {
    // SECRET's bytes are tampered on disk: a read would be a 500, so a 404 proves the refusal came first.
    const d = freshDir();
    writeFixture(d);
    writeFileSync(path.join(d, `${ref("SECRET").sha256}.png`), Buffer.from(BYTES.SECRET!).fill(0x41));
    enable(d);
    const res = await call({ sha: ref("SECRET").sha256 });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain(ref("SECRET").sha256);
    expect((await call({ sha: ref("CHAT").sha256 })).status).toBe(200);
  });

  it("serves history media to the child that has the attempt, and refuses it through a sibling's id", async () => {
    enable();
    world.attempts.push({ householdId: HOUSEHOLD, childId: CHILD, edition: edition(OTHER) });
    const own = await call({ sha: ref("SECRET").sha256, headers: { range: "bytes=0-3" } });
    expect(own.status).toBe(206);
    expect(Buffer.from(await own.arrayBuffer()).toString()).toBe("fict");
    // The adult may read SIBLING too, but SIBLING has no run on that edition: the same 404.
    const sibling = await call({ sha: ref("SECRET").sha256, q: `?child=${SIBLING}` });
    expect(sibling.status).toBe(404);
    expect(vi.mocked(learning.authorizeRead).mock.calls.at(-1)).toEqual([TX, ACTOR, SIBLING]);
  });

  it("is 404 when the pilot gate is closed, even for a visible lesson's digest", async () => {
    enable();
    world.gate = false;
    expect((await call()).status).toBe(404);
  });

  it("answers other methods 405 once enabled", () => {
    enable();
    const res = route.OPTIONS();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});
