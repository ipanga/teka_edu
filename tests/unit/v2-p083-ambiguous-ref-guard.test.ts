/**
 * TEKA-V2-P083 (TD-52): no legacy ambiguous id@version can enter a release package.
 * - the committed list (scripts/v2/release-candidate/legacy-ambiguous-refs.json) loads, has the 110 reviewed refs, and
 *   every entry names at least two byte sets;
 * - assemblePackage refuses `legacy_ambiguous_ref` when an edition pins one (explicit set AND the default list), even
 *   when the media root binds the ref to bytes that match the pin;
 * - invalid lists fail closed;
 * - none of the repository's lesson sources pins a listed ref (so the guard changes no current build).
 * Offline; fictional bytes ("FICTIF <mediaId>@<version>"), as in v2-package-builder.test.ts.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_ELIGIBILITY, PILOT_MEDIA_SCHEMA } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import {
  assemblePackage,
  type AssembleInput,
  BuildRefused,
  calendarFacts,
  HISTORICAL_REFS_FILE,
  historicalRefs,
  parseHistoricalRefs,
  LEGACY_AMBIGUOUS_REFS_FILE,
  legacyAmbiguousRefs,
  loadSourceMedia,
  parseAmbiguousRefs,
  type SourceMedia,
} from "../../scripts/v2/package-builder/lib";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const ROOT = path.resolve(import.meta.dirname, "../..");
let work: string;
let source: SourceMedia;
let calendar: ReturnType<typeof calendarFacts>;

/** The packaged PS lesson with every ref moved to `version` and pinned to fictional bytes. */
function lesson(version?: number): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(ROOT, "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) {
      if (version !== undefined) o.version = version;
      o.sha256 = sha(`FICTIF ${o.mediaId}@${String(o.version)}`);
    }
    return o;
  };
  return pilotLesson.parse(pin(raw.lesson));
}

function writeRoot(dir: string, l: PilotLesson): void {
  mkdirSync(dir, { recursive: true });
  const assets = new Map<string, Record<string, unknown>>();
  const acts = new Map(l.activities.map((a) => [a.key, a] as const));
  for (const u of pilotMediaUses(l)) {
    const key = mediaRefKey(u.ref);
    if (assets.has(key)) continue;
    const bytes = Buffer.from(`FICTIF ${u.ref.mediaId}@${u.ref.version}`);
    const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_ELIGIBILITY };
    if (u.kind === "illustration") assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "Illustration de test", widthPx: 256, heightPx: 256 });
    else {
      const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const text = field ? acts.get(u.activityKey)?.[field] : undefined;
      assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "Transcription de test", durationMs: 1200 });
    }
    writeFileSync(path.join(dir, `${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`), bytes);
  }
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_SCHEMA, assets: [...assets.values()] }));
}

const LESSON = lesson();
const input = (over: Partial<AssembleInput> = {}): AssembleInput => ({
  month: "2026-10",
  keyPrefix: "pilot.october",
  candidates: [{ slot: "2026-10-01/PS", date: "2026-10-01", grade: "PS", lessonId: "LSN2-PS-1001", content: LESSON }],
  source,
  calendar,
  ledger: [],
  prior: [],
  historicalRefs: { listed: new Set<string>(), pins: new Map<string, string>() }, // fictional bytes: tested separately below
  ...over,
});

async function refusal(p: Promise<unknown>): Promise<BuildRefused> {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildRefused) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), "teka-p083-ambiguous-"));
  writeRoot(path.join(work, "root"), LESSON);
  source = await loadSourceMedia(path.join(work, "root"));
  calendar = calendarFacts(ROOT);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("TD-52 legacy ambiguous id@version guard", () => {
  it("the committed list holds the 110 reviewed refs, each with at least two byte sets", () => {
    const doc = JSON.parse(readFileSync(LEGACY_AMBIGUOUS_REFS_FILE, "utf8")) as { count: number; refs: Record<string, string[]> };
    expect(doc.count).toBe(110);
    expect(Object.keys(doc.refs)).toHaveLength(110);
    expect(Object.values(doc.refs).every((s) => s.length >= 2 && new Set(s).size === s.length)).toBe(true);
    expect(legacyAmbiguousRefs().size).toBe(110);
    expect(legacyAmbiguousRefs().has("MED2-P04-VOICE-PS-0915-A1-INTRO@2")).toBe(true); // a ref the owner export touches
  });

  it("an edition pinning an ambiguous ref is refused, even when the root binds it consistently", async () => {
    const ok = await assemblePackage(input({ ambiguousRefs: new Set() }));
    expect(ok.editions).toHaveLength(1);
    const first = mediaRefKey(pilotMediaUses(LESSON)[0]!.ref);
    const e = await refusal(assemblePackage(input({ ambiguousRefs: new Set([first]) })));
    expect(e.code).toBe("legacy_ambiguous_ref");
    expect(e.detail).toContain(first);
  });

  it("the default (committed) list applies without any option", async () => {
    const list = [...legacyAmbiguousRefs()];
    const target = list.find((r) => r.startsWith("MED2-")) as string;
    // a lesson whose every ref is at version 2 of its own ids, plus a root binding them: refused only if listed
    const v2 = lesson(2);
    writeRoot(path.join(work, "root-v2"), v2);
    const src2 = await loadSourceMedia(path.join(work, "root-v2"));
    const refs = pilotMediaUses(v2).map((u) => mediaRefKey(u.ref));
    const expectRefused = refs.some((r) => legacyAmbiguousRefs().has(r));
    const run = assemblePackage(input({ source: src2, candidates: [{ slot: "2026-10-01/PS", date: "2026-10-01", grade: "PS", lessonId: "LSN2-PS-1001", content: v2 }] }));
    if (expectRefused) expect((await refusal(run)).code).toBe("legacy_ambiguous_ref");
    else expect((await run).editions).toHaveLength(1);
    expect(target).toMatch(/@\d+$/);
  });

  it("an invalid list fails closed", () => {
    for (const bad of ["{", JSON.stringify({ schema: "x", refs: {} }), JSON.stringify({ schema: "teka-v2-ambiguous-refs/1", refs: { "A@1": ["a".repeat(64)] } }), JSON.stringify({ schema: "teka-v2-ambiguous-refs/1", refs: { "no-version": ["a".repeat(64), "b".repeat(64)] } })]) {
      expect(() => parseAmbiguousRefs(bad)).toThrow(BuildRefused);
    }
    expect(parseAmbiguousRefs(JSON.stringify({ schema: "teka-v2-ambiguous-refs/1", refs: { "A@1": ["a".repeat(64), "b".repeat(64)] } })).has("A@1")).toBe(true);
  });

  it("no lesson source of the repository pins a listed ref (the guard changes no current build)", () => {
    const listed = legacyAmbiguousRefs();
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const n of readdirSync(dir)) {
        const f = path.join(dir, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (n.endsWith(".json")) {
          const t = readFileSync(f, "utf8");
          for (const m of t.matchAll(/"mediaId":\s*"([^"]+)"[^{}]*?"version":\s*(\d+)/g)) if (listed.has(`${m[1]}@${m[2]}`)) hits.push(`${path.relative(ROOT, f)}:${m[1]}@${m[2]}`);
        }
      }
    };
    walk(path.join(ROOT, "content/v2"));
    expect(hits).toEqual([]);
  });

  it("review M1: a historically re-used ref is accepted only at its reviewed sha256 pin", async () => {
    const first = mediaRefKey(pilotMediaUses(LESSON)[0]!.ref);
    const pinned = pilotMediaUses(LESSON)[0]!.ref.sha256;
    const none = { listed: new Set<string>(), pins: new Map<string, string>() };
    // listed and pinned to the same bytes: accepted
    expect((await assemblePackage(input({ ambiguousRefs: new Set(), historicalRefs: { listed: new Set([first]), pins: new Map([[first, pinned]]) } }))).editions).toHaveLength(1);
    // listed, pinned to OTHER bytes: refused, though the root binds the ref consistently
    const other = await refusal(assemblePackage(input({ ambiguousRefs: new Set(), historicalRefs: { listed: new Set([first]), pins: new Map([[first, "f".repeat(64)]]) } })));
    expect(other.code).toBe("historical_ambiguous_ref");
    // listed without any pin: refused
    expect((await refusal(assemblePackage(input({ ambiguousRefs: new Set(), historicalRefs: { listed: new Set([first]), pins: new Map() } })))).code).toBe("historical_ambiguous_ref");
    expect((await assemblePackage(input({ ambiguousRefs: new Set(), historicalRefs: none }))).editions).toHaveLength(1);
  });

  it("review M1: the committed historical list is valid, pins every listed content ref it can, and pins MED2-DEC-V-GS-1221-3-INTRO@1", () => {
    const doc = JSON.parse(readFileSync(HISTORICAL_REFS_FILE, "utf8")) as { refs: Record<string, string[]>; pins: Record<string, string>; usedByContent: string[] };
    const h = historicalRefs();
    expect(h.listed.size).toBe(Object.keys(doc.refs).length);
    for (const [ref, sha] of Object.entries(doc.pins)) expect(doc.refs[ref]).toContain(sha);
    expect(doc.refs["MED2-DEC-V-GS-1221-3-INTRO@1"]!.length).toBeGreaterThan(1);
    expect(h.pins.get("MED2-DEC-V-GS-1221-3-INTRO@1")).toMatch(/^[0-9a-f]{64}$/);
    expect(() => parseHistoricalRefs(JSON.stringify({ schema: "teka-v2-ambiguous-refs/1", refs: { "A@1": ["a".repeat(64), "b".repeat(64)] }, pins: { "B@1": "a".repeat(64) } }))).toThrow(BuildRefused);
    expect(() => parseHistoricalRefs(JSON.stringify({ schema: "teka-v2-ambiguous-refs/1", refs: {} }))).toThrow(BuildRefused);
  });
});
