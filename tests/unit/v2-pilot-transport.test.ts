/**
 * TEKA-V2-P03 pilot transport: media src acceptance on the client.
 *
 * The server (src/server/v2/pilot/media.ts, pilotMediaSrc) emits exactly
 *   /api/v2/pilot/media/<64 lower-case hex>?child=<lower-case uuid>
 * and the client (pilotMediaPath, pilotMediaWire, createPilotTransport) must accept that URL, and only that URL,
 * for the transport's own child. Every unsafe alternate is dropped (the player falls back to the French text).
 * Also: the replay intent (replay: true + replayFromKey, the plan run key). Fictional ids and digests; no
 * database, network or real media.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pilotMediaRequest, pilotMediaSrc } from "@/server/v2/pilot/media";
import { pilotLesson } from "@/shared/contracts/v2/pilot";
import {
  createPilotTransport,
  PILOT_MEDIA_PATH_PREFIX,
  pilotMediaForChild,
  pilotMediaPath,
  pilotMediaWire,
  pilotAction,
  pilotChildViewWire,
  pilotPlanWire,
  type FetchLike,
} from "@/shared/contracts/v2/pilot-transport";

const CHILD = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const OTHER_CHILD = "6f9619ff-8b86-4011-b42d-00c04fc964ff";
const SHA = createHash("sha256").update("transport-test-bytes").digest("hex");
const SHA2 = createHash("sha256").update("transport-test-bytes-2").digest("hex");

/** The real server output, not a hand-written copy of it. */
const VALID = pilotMediaSrc(SHA, CHILD);
const VALID_OTHER_CHILD = pilotMediaSrc(SHA2, OTHER_CHILD);

describe("pilotMediaPath: the real pilot media route", () => {
  it("is the exact shape the server emits", () => {
    expect(VALID).toBe(`/api/v2/pilot/media/${SHA}?child=${CHILD}`);
    expect(VALID.startsWith(PILOT_MEDIA_PATH_PREFIX)).toBe(true);
  });

  it("accepts the server's src, with and without the expected child", () => {
    expect(pilotMediaPath(VALID)).toBe(VALID);
    expect(pilotMediaPath(VALID, CHILD)).toBe(VALID);
    expect(pilotMediaPath(VALID, CHILD.toUpperCase())).toBe(VALID);
  });

  it("round-trips through the server's own request parser", () => {
    const url = new URL(VALID, "https://teka.example");
    const segment = url.pathname.slice(PILOT_MEDIA_PATH_PREFIX.length);
    expect(pilotMediaRequest(segment, url)).toEqual({ sha256: SHA, childId: CHILD });
  });

  it("accepts an upper-case child id from the server's normaliser only in its canonical lower-case form", () => {
    const src = pilotMediaSrc(SHA, CHILD.toUpperCase());
    expect(src).toBe(VALID);
    expect(pilotMediaPath(src)).toBe(VALID);
  });

  it("refuses a valid src that names another child when the child is given", () => {
    expect(pilotMediaPath(VALID, OTHER_CHILD)).toBeNull();
    expect(pilotMediaPath(VALID, "not-a-uuid")).toBeNull();
    expect(pilotMediaPath(VALID_OTHER_CHILD, CHILD)).toBeNull();
  });
});

describe("pilotMediaPath: unsafe alternates", () => {
  const base = `/api/v2/pilot/media/${SHA}`;
  const cases: [string, unknown][] = [
    // not strings / empty
    ["non-string", 42],
    ["null", null],
    ["object", { toString: () => VALID }],
    ["empty", ""],
    // the old static policy no longer applies: no other same-origin path
    ["static asset", "/media/illustration.png"],
    ["static under the route without query", base],
    ["other api route with the same query", `/api/v2/pilot/children/${SHA}?child=${CHILD}`],
    ["route prefix lookalike", `/api/v2/pilot/mediaX/${SHA}?child=${CHILD}`],
    ["nested segment", `/api/v2/pilot/media/x/${SHA}?child=${CHILD}`],
    ["dot segment", `/api/v2/pilot/media/../media/${SHA}?child=${CHILD}`],
    ["trailing slash", `${base}/?child=${CHILD}`],
    ["double leading slash", `/${base}?child=${CHILD}`],
    ["backslash", `\\api\\v2\\pilot\\media\\${SHA}?child=${CHILD}`],
    // origins and schemes
    ["absolute http", `https://evil.example${base}?child=${CHILD}`],
    ["protocol-relative", `//evil.example${base}?child=${CHILD}`],
    ["javascript scheme", `javascript:alert(1)//${base}?child=${CHILD}`],
    ["data scheme", "data:image/png;base64,AAAA"],
    // digest
    ["short digest", `/api/v2/pilot/media/${SHA.slice(1)}?child=${CHILD}`],
    ["long digest", `/api/v2/pilot/media/${SHA}0?child=${CHILD}`],
    ["upper-case digest", `/api/v2/pilot/media/${SHA.toUpperCase()}?child=${CHILD}`],
    ["non-hex digest", `/api/v2/pilot/media/${"g".repeat(64)}?child=${CHILD}`],
    ["digest with extension", `/api/v2/pilot/media/${SHA}.png?child=${CHILD}`],
    // query
    ["empty query", `${base}?`],
    ["missing child value", `${base}?child=`],
    ["wrong parameter name", `${base}?kid=${CHILD}`],
    ["upper-case parameter name", `${base}?CHILD=${CHILD}`],
    ["repeated child", `${base}?child=${CHILD}&child=${CHILD}`],
    ["repeated child, other value", `${base}?child=${CHILD}&child=${OTHER_CHILD}`],
    ["extra parameter after", `${base}?child=${CHILD}&x=1`],
    ["extra parameter before", `${base}?x=1&child=${CHILD}`],
    ["trailing ampersand", `${base}?child=${CHILD}&`],
    ["semicolon separator", `${base}?child=${CHILD};x=1`],
    ["double question mark", `${base}??child=${CHILD}`],
    ["upper-case child", `${base}?child=${CHILD.toUpperCase()}`],
    ["braced child", `${base}?child={${CHILD}}`],
    ["child without hyphens", `${base}?child=${CHILD.replace(/-/g, "")}`],
    ["child not a uuid", `${base}?child=me`],
    // fragments, encodings, controls, whitespace
    ["fragment", `${VALID}#x`],
    ["empty fragment", `${VALID}#`],
    ["fragment before query", `${base}#?child=${CHILD}`],
    ["percent-encoded child", `${base}?child=${encodeURIComponent(CHILD).replace(/-/g, "%2D")}`],
    ["percent-encoded slash", `/api/v2/pilot/media%2F${SHA}?child=${CHILD}`],
    ["percent-encoded ampersand", `${base}?child=${CHILD}%26x=1`],
    ["encoded newline", `${VALID}%0A`],
    ["encoded NUL", `${VALID}%00`],
    ["encoded CR in path", `/api/v2/pilot/media/%0D${SHA}?child=${CHILD}`],
    ["raw newline at end", `${VALID}\n`],
    ["raw CRLF at end", `${VALID}\r\n`],
    ["raw NUL", `${VALID}\u0000`],
    ["raw tab in query", `${base}?\tchild=${CHILD}`],
    ["leading space", ` ${VALID}`],
    ["trailing space", `${VALID} `],
    ["unicode line separator", `${VALID} `],
    ["full-width slash", `／api/v2/pilot/media/${SHA}?child=${CHILD}`],
  ];

  it.each(cases)("refuses %s", (_label, value) => {
    expect(pilotMediaPath(value)).toBeNull();
    expect(pilotMediaPath(value, CHILD)).toBeNull();
  });
});

describe("pilotMediaWire keeps only real pilot media entries", () => {
  const ILL = "MED2-ILL-POMME@1";
  const AUD = "MED2-AUD-POMME@1";
  const illustration = (src: unknown) => ({ src, altFr: "Une pomme rouge", widthPx: 512, heightPx: 512 });
  const audio = (src: unknown) => ({ src, transcriptFr: "Touche la pomme." });

  it("keeps entries whose src is the server's URL", () => {
    const out = pilotMediaWire.parse({ illustrations: { [ILL]: illustration(VALID) }, audio: { [AUD]: audio(VALID) } });
    expect(out.illustrations[ILL]?.src).toBe(VALID);
    expect(out.audio[AUD]?.src).toBe(VALID);
  });

  it("drops entries with static, cross-origin, fragment, repeated or encoded srcs without failing the response", () => {
    const bad = ["/media/pomme.png", "https://evil.example/x.png", `${VALID}#x`, `${VALID}&child=${CHILD}`, `${VALID}%0A`];
    const raw = {
      illustrations: Object.fromEntries(bad.map((s, i) => [`MED2-ILL-X${i}@1`, illustration(s)])),
      audio: Object.fromEntries(bad.map((s, i) => [`MED2-AUD-X${i}@1`, audio(s)])),
    };
    const out = pilotMediaWire.parse(raw);
    expect(out).toEqual({ illustrations: {}, audio: {} });
  });

  it("drops entries under a malformed key even when the src is valid", () => {
    const out = pilotMediaWire.parse({ illustrations: { "pomme.png": illustration(VALID) }, audio: { "MED2-AUD@0": audio(VALID) } });
    expect(out).toEqual({ illustrations: {}, audio: {} });
  });

  it("pilotMediaForChild drops entries for another child", () => {
    const parsed = pilotMediaWire.parse({
      illustrations: { [ILL]: illustration(VALID), "MED2-ILL-AUTRE@1": illustration(VALID_OTHER_CHILD) },
      audio: { [AUD]: audio(VALID_OTHER_CHILD) },
    });
    expect(Object.keys(parsed.illustrations).sort()).toEqual(["MED2-ILL-AUTRE@1", ILL].sort());
    const mine = pilotMediaForChild(parsed, CHILD);
    expect(Object.keys(mine.illustrations)).toEqual([ILL]);
    expect(mine.audio).toEqual({});
  });
});

/* ------------------------------------------------------------------ client binding */

const ROOT = path.resolve(import.meta.dirname, "../..");
const validationDigest = (id: string, version: number) => createHash("sha256").update(`validation-only:${id}@${version}`).digest("hex");
function pinForValidation(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(pinForValidation);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    if (keys.length === 2 && keys[0] === "mediaId" && keys[1] === "version") {
      return { mediaId: o.mediaId, version: o.version, sha256: validationDigest(String(o.mediaId), Number(o.version)) };
    }
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, pinForValidation(x)]));
  }
  return v;
}
const fixture = JSON.parse(readFileSync(path.join(ROOT, "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
const content = pilotLesson.parse(pinForValidation(fixture.lesson));

const LESSON_VERSION = "lv-transport-1";
const MEDIA = {
  illustrations: {
    "MED2-ILL-MINE@1": { src: VALID, altFr: "Une pomme rouge", widthPx: 512, heightPx: 512 },
    "MED2-ILL-THEIRS@1": { src: VALID_OTHER_CHILD, altFr: "Une mangue", widthPx: 512, heightPx: 512 },
    "MED2-ILL-STATIC@1": { src: "/media/pomme.png", altFr: "Une pomme", widthPx: 512, heightPx: 512 },
  },
  audio: {
    "MED2-AUD-MINE@1": { src: VALID, transcriptFr: "Touche la pomme." },
    "MED2-AUD-FRAG@1": { src: `${VALID}#t=1`, transcriptFr: "Touche la pomme." },
  },
};
const snapshot = {
  key: "00000000-0000-4000-8000-0000000000aa",
  lessonId: "PILOT-PS-MOTS",
  lessonVersion: 1,
  revision: 1,
  sequence: 0,
  activityIndex: 0,
  stage: "intro",
  lastResult: null,
  transition: null,
};
const session = (snap: typeof snapshot | null) => ({
  lessonVersionId: LESSON_VERSION,
  lesson: { lessonId: "PILOT-PS-MOTS", version: 1, content },
  media: MEDIA,
  snapshot: snap,
  history: [],
});
const view = {
  pilot: "v2_pilot_child",
  pilotVersion: 1,
  childId: CHILD,
  enabled: true,
  date: { day: "2026-09-03", source: "fixture" },
  access: { canWrite: true, canEnroll: false },
  placement: { source: "none", gradeCode: null, academicYearId: null, calendar: null, enrollmentId: null },
  enrollmentOffer: null,
  plans: [],
  session: session(null),
};

function fetchReturning(body: unknown): FetchLike {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
}

describe("createPilotTransport binds media to its own child", () => {
  it("load keeps only this child's exact pilot media URLs", async () => {
    const t = createPilotTransport({ childId: CHILD, fetch: fetchReturning(view) });
    const r = await t.load(LESSON_VERSION);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.session?.media).toEqual({
      illustrations: { "MED2-ILL-MINE@1": MEDIA.illustrations["MED2-ILL-MINE@1"] },
      audio: { "MED2-AUD-MINE@1": MEDIA.audio["MED2-AUD-MINE@1"] },
    });
  });

  it("open keeps only this child's exact pilot media URLs", async () => {
    const t = createPilotTransport({ childId: CHILD, fetch: fetchReturning({ session: session(snapshot) }) });
    const r = await t.open(LESSON_VERSION);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.data.media.illustrations)).toEqual(["MED2-ILL-MINE@1"]);
    expect(Object.keys(r.data.media.audio)).toEqual(["MED2-AUD-MINE@1"]);
  });

  it("a transport for the other child keeps none of this child's media", async () => {
    const t = createPilotTransport({ childId: OTHER_CHILD, fetch: fetchReturning({ session: session(snapshot) }) });
    const r = await t.open(LESSON_VERSION);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.data.media.illustrations)).toEqual(["MED2-ILL-THEIRS@1"]);
    expect(r.data.media.audio).toEqual({});
  });
});

/* ------------------------------------------------------------------ replay intent */

describe("replay is bound to the completed run it starts from (replayFromKey)", () => {
  const FROM = "00000000-0000-4000-8000-0000000000bb";

  it("pilotAction pairs replay: true with replayFromKey, and nothing else changes for start / resume", () => {
    expect(pilotAction.safeParse({ type: "open", lessonVersionId: LESSON_VERSION }).success).toBe(true);
    expect(pilotAction.parse({ type: "open", lessonVersionId: LESSON_VERSION, replay: true, replayFromKey: FROM })).toEqual({
      type: "open",
      lessonVersionId: LESSON_VERSION,
      replay: true,
      replayFromKey: FROM,
    });
    const noKey = pilotAction.safeParse({ type: "open", lessonVersionId: LESSON_VERSION, replay: true });
    expect(noKey.success).toBe(false);
    expect(noKey.error?.issues.map((i) => [i.path.join("."), i.message])).toEqual([["replayFromKey", "replay_from_key_required"]]);
    expect(pilotAction.safeParse({ type: "open", lessonVersionId: LESSON_VERSION, replayFromKey: FROM }).success).toBe(false);
    expect(pilotAction.safeParse({ type: "open", lessonVersionId: LESSON_VERSION, replay: false, replayFromKey: FROM }).success).toBe(false);
    expect(pilotAction.safeParse({ type: "open", lessonVersionId: LESSON_VERSION, replay: true, replayFromKey: "" }).success).toBe(false);
  });

  it("a plan's run carries its key (the replayFromKey of « Recommencer » from the plans)", () => {
    const plan = { lessonVersionId: LESSON_VERSION, slot: 1, gradeCode: "PS", date: "2026-09-03", titleFr: "Titre", summaryFr: "Résumé", activityCount: 3 };
    expect(pilotPlanWire.parse({ ...plan, run: { key: FROM, stage: "complete", activityIndex: 3 } }).run).toEqual({ key: FROM, stage: "complete", activityIndex: 3 });
    expect(pilotPlanWire.safeParse({ ...plan, run: { stage: "complete", activityIndex: 3 } }).success).toBe(false);
    expect(pilotPlanWire.parse({ ...plan, run: null }).run).toBeNull();
  });

  it("open(lesson, replayFromKey) sends the bound intent; open(lesson) sends no replay field", async () => {
    const sent: unknown[] = [];
    const fetchImpl: FetchLike = (_input, init) => {
      const raw = init.body;
      if (typeof raw !== "string") throw new Error(`expected a string request body, got ${typeof raw}`);
      sent.push(JSON.parse(raw));
      return Promise.resolve(new Response(JSON.stringify({ session: session(snapshot) }), { status: 201, headers: { "Content-Type": "application/json" } }));
    };
    const t = createPilotTransport({ childId: CHILD, fetch: fetchImpl });
    expect((await t.open(LESSON_VERSION, FROM)).ok).toBe(true);
    expect((await t.open(LESSON_VERSION)).ok).toBe(true);
    expect(sent).toEqual([
      { type: "open", lessonVersionId: LESSON_VERSION, replay: true, replayFromKey: FROM },
      { type: "open", lessonVersionId: LESSON_VERSION },
    ]);
  });

  it("refuses an invalid replayFromKey without a request, and an answer naming the predecessor itself", async () => {
    let calls = 0;
    const t = createPilotTransport({
      childId: CHILD,
      fetch: () => {
        calls++;
        return Promise.resolve(new Response(JSON.stringify({ session: session({ ...snapshot, key: FROM, stage: "complete", activityIndex: 3 }) }), { status: 200 }));
      },
    });
    const bad = await t.open(LESSON_VERSION, "");
    expect(bad.ok ? null : bad.refusal).toEqual({ kind: "invalid", status: 0, code: null, fields: ["invalid_replay_from_key"] });
    expect(calls).toBe(0);
    const same = await t.open(LESSON_VERSION, FROM);
    expect(same.ok ? null : same.refusal.kind).toBe("unavailable");
    expect(calls).toBe(1);
  });
});

describe("TEKA-V2-P10B: the empty-day revision suggestion on the child view", () => {
  const revision = { lessonVersionId: LESSON_VERSION, date: "2026-09-02", titleFr: "Une leçon déjà publiée" };
  it("is accepted only on an enabled view with no plan and an earlier date; absent and null stay valid", () => {
    expect(pilotChildViewWire.safeParse(view).success).toBe(true);
    expect(pilotChildViewWire.safeParse({ ...view, revision: null }).success).toBe(true);
    expect(pilotChildViewWire.parse({ ...view, revision }).revision).toEqual(revision);
    expect(pilotChildViewWire.safeParse({ ...view, revision: { ...revision, date: "2026-09-03" } }).success).toBe(false);
    expect(pilotChildViewWire.safeParse({ ...view, enabled: false, revision }).success).toBe(false);
    expect(pilotChildViewWire.safeParse({ ...view, revision: { ...revision, titleFr: "" } }).success).toBe(false);
    expect(pilotChildViewWire.safeParse({ ...view, revision: { ...revision, lessonVersionId: "../x" } }).success).toBe(false);
  });
});
