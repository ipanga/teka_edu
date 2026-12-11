/**
 * Phase 09-A.2 test fixture for the pilot-subset package builder (scripts/v2/package-builder/pilot-release.ts): a
 * SYNTHETIC frozen pilot candidate in the exact shapes of the real freeze (teka-v2-p09a1-pilot-manifest/1, source-overrides
 * lines, FREEZE.SHA256SUMS, audio gate + acceptance state from audio-gate-fixture.ts).
 *
 * Lessons: three real September documents of the repository (2026-09-01 PS, 2026-09-02 PS candidates and the 2026-09-03
 * PS baseline), every mediaId renamed into a fictional namespace (MED2-FX…, never a real or reviewed ref) and every
 * media file replaced by the text "FICTIF <ref>" (so no guard list and no real byte is involved). The 2026-09-02 PS audio
 * is NOT in the base media root: it exists only as "frozen" files listed in the manifest's files[] (as the regenerated
 * narrations of the real freeze). Nothing here is evidence of any listening, acceptance or approval.
 */
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_ELIGIBILITY, PILOT_MEDIA_SCHEMA } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses } from "@/shared/contracts/v2/pilot";
import { writeAudioGate } from "./audio-gate-fixture";

const ROOT = path.resolve(import.meta.dirname, "../..");
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

export const FX_SLOTS = [
  { slot: "2026-09-01-PS", from: "content/v2/september/2026-09-01/PS.json", lessonKey: "pilot.september.LSN2-PS-9002" },
  { slot: "2026-09-02-PS", from: "content/v2/september/2026-09-02/PS.json", lessonKey: "pilot.september.LSN2-PS-9003" },
  { slot: "2026-09-03-PS", from: "content/v2/pilot/ps-les-mots-du-jardin.json", lessonKey: "pilot.ps.les-mots-du-jardin" },
] as const;
export type FxSlot = (typeof FX_SLOTS)[number]["slot"];

/** MED2-P04-… -> MED2-FX4-…, MED2-PILOT-… -> MED2-FXLOT-…: same length, fictional namespace. */
const fxId = (id: string) => id.replace(/^MED2-(..)/, "MED2-FX");
function renamed(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(renamed);
  if (!v || typeof v !== "object") return v;
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, renamed(x)]));
  if (typeof o.mediaId === "string") o.mediaId = fxId(o.mediaId);
  return o;
}
const bytesOf = (ref: string) => Buffer.from(`FICTIF ${ref}`);

export type PilotFixture = {
  dir: string;
  exportRoot: string;
  pilotManifest: string;
  sources: string;
  mediaRoot: string;
  gate: string;
  state: string;
  freezeSums: string;
  gateSha256: string;
  /** Per slot: lessonKey, the audio (ref, sha256) the gate lists, the document path (repo-relative) and sha256. */
  slots: Map<FxSlot, { lessonKey: string; audio: { ref: string; sha256: string }[]; source: string; sha256: string }>;
};

/**
 * Writes a complete synthetic freeze under `parent`. `states` (slot -> state of ALL its audio) makes a lesson not
 * eligible; `revise` changes the parent summary of the named slots (a content-only correction: new document, new
 * manifest, new gate); `baseOverride` replaces base-root entries (ref -> other bytes) to provoke conflicts.
 */
export function writePilotFixture(parent: string, o: { states?: Partial<Record<FxSlot, string>>; revise?: FxSlot[]; baseOverride?: Record<string, string> } = {}): PilotFixture {
  const dir = mkdtempSync(path.join(parent, "pilot-fx-"));
  const exportRoot = path.join(dir, "export");
  cpSync(path.join(ROOT, "content/v2/foundations"), path.join(exportRoot, "content/v2/foundations"), { recursive: true });
  const rootDir = path.join(dir, "media-root");
  const frozenDir = path.join(dir, "frozen-audio");
  mkdirSync(rootDir, { recursive: true });
  mkdirSync(frozenDir, { recursive: true });
  const assets = new Map<string, Record<string, unknown>>();
  const files: Record<string, unknown>[] = [];
  const slots: PilotFixture["slots"] = new Map();
  const manifestSlots: Record<string, unknown>[] = [];
  const sourceLines: string[] = [];
  for (const s of FX_SLOTS) {
    const raw = renamed(JSON.parse(readFileSync(path.join(ROOT, s.from), "utf8"))) as Record<string, unknown>;
    const candidate = typeof raw.schema === "string";
    const fixture = (candidate ? (raw.fixture as Record<string, unknown>) : raw) as { lesson: Record<string, unknown> };
    if (o.revise?.includes(s.slot)) fixture.lesson.parentSummaryFr = `${String(fixture.lesson.parentSummaryFr).slice(0, 360)} Révision FICTIVE.`;
    const rel = `docs/fx-pilot/${o.revise?.includes(s.slot) ? "r2/" : ""}${s.slot}.json`;
    const text = JSON.stringify(raw, null, 1) + "\n";
    mkdirSync(path.dirname(path.join(exportRoot, rel)), { recursive: true });
    writeFileSync(path.join(exportRoot, rel), text);
    sourceLines.push(`--source ${s.slot}=${rel}`);
    // Media: every ref of the lesson (pinned with fictional digests to read roles and texts) and of the requests.
    const pinRefs = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(pinRefs);
      if (!v || typeof v !== "object") return v;
      const x: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, y]) => [k, pinRefs(y)]));
      if (typeof x.mediaId === "string" && typeof x.version === "number") x.sha256 = sha(bytesOf(`${x.mediaId}@${x.version}`));
      return x;
    };
    const lesson = pilotLesson.parse(pinRefs(fixture.lesson));
    const acts = new Map(lesson.activities.map((a) => [a.key, a] as const));
    const requests = candidate ? ((raw.media as { requests: { mediaId: string; version: number; kind: string; transcriptFr?: string; altFr?: string }[] }).requests ?? []) : [];
    const audio: { ref: string; sha256: string }[] = [];
    const add = (ref: string, kind: string, text: string | undefined, inLesson: boolean) => {
      const bytes = bytesOf(ref);
      const digest = sha(bytes);
      const [mediaId, version] = ref.split("@") as [string, string];
      const common = { mediaId, version: Number(version), sha256: digest, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_ELIGIBILITY };
      if (kind === "illustration") {
        if (!assets.has(ref)) assets.set(ref, { ...common, kind, mime: "image/png", altFr: text ?? "Illustration de test", widthPx: 256, heightPx: 256 });
        writeFileSync(path.join(rootDir, `${digest}.png`), bytes);
        return;
      }
      if (inLesson && !audio.some((a) => a.ref === ref)) audio.push({ ref, sha256: digest });
      if (s.slot === "2026-09-02-PS" && inLesson) {
        const f = path.join(frozenDir, `${digest}.mp3`);
        writeFileSync(f, bytes);
        if (!files.some((x) => x.sha256 === digest)) files.push({ sha256: digest, refs: [ref], slots: [s.slot], text: text ?? "Transcription de test", durationS: 1.2, file: f, fileExists: true });
      } else {
        if (!assets.has(ref)) assets.set(ref, { ...common, kind, mime: "audio/mpeg", transcriptFr: text ?? "Transcription de test", durationMs: 1200 });
        writeFileSync(path.join(rootDir, `${digest}.mp3`), bytes);
      }
    };
    for (const u of pilotMediaUses(lesson)) {
      const field = u.kind === "audio" && Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const req = requests.find((r) => `${r.mediaId}@${r.version}` === mediaRefKey(u.ref));
      const t = field ? acts.get(u.activityKey)?.[field] : undefined;
      add(mediaRefKey(u.ref), u.kind, u.kind === "audio" ? (req?.transcriptFr ?? (typeof t === "string" ? t : undefined)) : req?.altFr, true);
    }
    const used = new Set(pilotMediaUses(lesson).map((u) => mediaRefKey(u.ref)));
    for (const r of requests) if (!used.has(`${r.mediaId}@${r.version}`)) add(`${r.mediaId}@${r.version}`, r.kind, r.kind === "audio" ? r.transcriptFr : r.altFr, false);
    const digest = sha(text);
    slots.set(s.slot, { lessonKey: s.lessonKey, audio, source: rel, sha256: digest });
    manifestSlots.push({ slot: s.slot, date: s.slot.slice(0, 10), grade: s.slot.slice(11), lessonKey: s.lessonKey, intended: { source: "override", contentSha256: digest } });
  }
  for (const [ref, bytesText] of Object.entries(o.baseOverride ?? {})) {
    const a = assets.get(ref) ?? { mediaId: ref.split("@")[0], version: Number(ref.split("@")[1]), kind: "audio", mime: "audio/mpeg", transcriptFr: "Transcription de test", durationMs: 1200, releaseEligibility: PILOT_MEDIA_ELIGIBILITY };
    const b = Buffer.from(bytesText);
    assets.set(ref, { ...a, sha256: sha(b), bytes: b.length });
    writeFileSync(path.join(rootDir, `${sha(b)}.${a.kind === "illustration" ? "png" : "mp3"}`), b);
  }
  writeFileSync(path.join(rootDir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_SCHEMA, assets: [...assets.values()] }));
  const manifestBytes = Buffer.from(JSON.stringify({ schema: "teka-v2-p09a1-pilot-manifest/1", notice: "FICTIF test freeze", slots: manifestSlots, files }, null, 1));
  const pilotManifest = path.join(dir, "pilot-manifest-09a1.json");
  writeFileSync(pilotManifest, manifestBytes);
  const sources = path.join(dir, "source-overrides.txt");
  writeFileSync(sources, sourceLines.join("\n") + "\n");
  const states: Record<string, string> = {};
  for (const [slot, st] of Object.entries(o.states ?? {})) for (const a of slots.get(slot as FxSlot)!.audio) states[a.sha256] = st;
  const g = writeAudioGate(
    dir,
    [...slots.entries()].map(([slot, v]) => ({ lesson: slot, lessonKey: v.lessonKey, audio: v.audio })),
    { states, lessonSourceSha256: sha(manifestBytes) },
  );
  const freezeSums = path.join(dir, "FREEZE.SHA256SUMS");
  writeFileSync(freezeSums, [g.gate, g.state, pilotManifest, sources].map((f) => `${sha(readFileSync(f))}  ./${path.relative(dir, f)}`).join("\n") + "\n");
  return { dir, exportRoot, pilotManifest, sources, mediaRoot: rootDir, gate: g.gate, state: g.state, freezeSums, gateSha256: g.gateSha256, slots };
}
