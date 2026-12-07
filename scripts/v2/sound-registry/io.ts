/**
 * Sound-registry loaders (read-only filesystem access): the September consolidated catalog, month media roots
 * (teka-v2-pilot-media/1 manifest + bytes named by digest), lesson files under content/v2/<month>, synthesis records,
 * review-hub decision exports, needs-sound-asset.tsv rows, and audio measurement (SHA-256, bytes, WAV/MP3 duration).
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { GATE_NAMES, soundRecordingsInput, type SoundDecision, type SoundGate } from "../../../src/shared/contracts/v2/sound-registry";
import type { AudioFormat, DecisionsIn, GateName, MeasuredFile, NeedRow, PackageRef, ProvenanceIn, RecordingFileIn, UsageIn } from "./build";

export const MONTH_CODES: Record<string, string> = {
  september: "2026-09", october: "2026-10", november: "2026-11", december: "2026-12",
  january: "2027-01", february: "2027-02", march: "2027-03", april: "2027-04", may: "2027-05", june: "2027-06",
};

/** Settings of the Piper voice used by every V2 month tool (the month synth tools under docs assert these digests). */
export const PIPER_VOICE = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb";
const VOICE_MODEL_SHA = "b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef";
const VOICE_CONFIG_SHA = "df814aa3dfedd00510a07144442cc0a220ff21e43d03c3b078444fc0be68fc37";
const TOOL_NOISE = { noiseScale: 0.44, noiseWScale: 0.32 };

export type Roots = { repo: string; evidence?: string; main?: string };

export function pointer(abs: string, roots: Roots): string {
  const p = path.resolve(abs);
  for (const [alias, root] of [["repo", roots.repo], ["evidence", roots.evidence], ["main", roots.main]] as const) {
    if (root && (p === root || p.startsWith(root + path.sep))) return `${alias}:${path.relative(root, p).split(path.sep).join("/") || "."}`;
  }
  return `input:${path.basename(p)}`;
}

export function resolvePointer(p: string, roots: Roots): string {
  const m = /^(repo|evidence|main):(.*)$/.exec(p);
  if (!m) return path.resolve(p);
  const root = roots[m[1] as keyof Roots];
  if (!root) throw new Error(`root "${m[1]}" is not configured (needed for ${p})`);
  return path.join(root, m[2]!);
}

export const sha256Of = (buf: Buffer | string) => createHash("sha256").update(buf).digest("hex");

/* ------------------------------------------------------------------ audio measurement */

export function wavInfo(buf: Buffer): { durationMs: number; format: AudioFormat } {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a RIFF/WAVE file");
  let off = 12, channels = 0, sampleRate = 0, byteRate = 0, bits = 0, data = -1;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") {
      channels = buf.readUInt16LE(off + 10);
      sampleRate = buf.readUInt32LE(off + 12);
      byteRate = buf.readUInt32LE(off + 16);
      bits = buf.readUInt16LE(off + 22);
    } else if (id === "data") {
      data = Math.min(size, buf.length - off - 8);
      break;
    }
    off += 8 + size + (size & 1);
  }
  if (!byteRate || data < 0) throw new Error("WAVE without fmt/data chunk");
  return { durationMs: Math.round((data * 1000) / byteRate), format: { container: "wav", sampleRate, channels, bitsPerSample: bits } };
}

const MP3_BITRATES: Record<string, number[]> = {
  "1": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Layer III frame walk (ID3v2 skipped). Duration = frames × samples per frame / sample rate. */
export function mp3Info(buf: Buffer): { durationMs: number; format: AudioFormat } {
  let off = 0;
  if (buf.toString("ascii", 0, 3) === "ID3") off = 10 + ((buf[6]! << 21) | (buf[7]! << 14) | (buf[8]! << 7) | buf[9]!);
  let samples = 0, rate = 0, channels = 0, frames = 0;
  while (off + 4 <= buf.length) {
    const h = buf.readUInt32BE(off);
    if ((h & 0xffe00000) >>> 0 !== 0xffe00000) {
      off++;
      continue;
    }
    const ver = (h >>> 19) & 3, layer = (h >>> 17) & 3, bi = (h >>> 12) & 15, ri = (h >>> 10) & 3, pad = (h >>> 9) & 1, mode = (h >>> 6) & 3;
    const sr = MP3_RATES[ver]?.[ri];
    const kbps = MP3_BITRATES[ver === 3 ? "1" : "2"]![bi];
    if (ver === 1 || layer !== 1 || !sr || !kbps) {
      off++;
      continue;
    }
    const spf = ver === 3 ? 1152 : 576;
    const len = Math.floor(((spf / 8) * kbps * 1000) / sr) + pad;
    samples += spf;
    rate = sr;
    channels = mode === 3 ? 1 : 2;
    frames++;
    off += len;
  }
  if (!frames) throw new Error("no MPEG layer III frame");
  return { durationMs: Math.round((samples * 1000) / rate), format: { container: "mp3", sampleRate: rate, channels, bitsPerSample: null } };
}

export function measure(file: string, expectedSha?: string): MeasuredFile {
  const buf = readFileSync(file);
  const sha = sha256Of(buf);
  if (expectedSha && sha !== expectedSha) throw new Error(`hash mismatch for ${file}`);
  const info = file.endsWith(".mp3") ? mp3Info(buf) : wavInfo(buf);
  return { sha256: sha, bytes: buf.length, ...info };
}

/* ------------------------------------------------------------------ lessons and packages */

const AUDIO_FIELDS: [string, UsageIn["role"]][] = [["introAudio", "INTRO"], ["promptAudio", "PROMPT"], ["helpAudio", "HELP"], ["positiveAudio", "POS"], ["retryAudio", "RETRY"]];

type LessonFile = {
  lessonId: string;
  fixture: { grade: "PS" | "MS" | "GS"; plannedDate: string; lesson: { activities: (Record<string, unknown> & { key: string; objectiveId?: string })[] } };
};

export type LessonIndex = { file: string; raw: Buffer; lesson: LessonFile }[];

export function readLessons(dir: string): LessonIndex {
  if (!existsSync(dir)) return [];
  const out: LessonIndex = [];
  for (const d of readdirSync(dir).sort()) {
    const sub = path.join(dir, d);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !statSync(sub).isDirectory()) continue;
    for (const f of readdirSync(sub).sort()) {
      if (!/^(PS|MS|GS)\.json$/.test(f)) continue;
      const raw = readFileSync(path.join(sub, f));
      out.push({ file: path.join(sub, f), raw, lesson: JSON.parse(raw.toString("utf8")) as LessonFile });
    }
  }
  return out;
}

type ManifestAsset = { mediaId: string; version: number; kind: string; mime: string; sha256: string; bytes: number; transcriptFr?: string; durationMs?: number };

export type LoadedPackage = { refs: PackageRef[]; usages: UsageIn[]; files: Map<string, string>; inputs: { label: string; sha256: string }[]; warnings: string[] };

export function loadMonth(name: string, root: string, repo: string, roots: Roots): LoadedPackage {
  const month = MONTH_CODES[name];
  if (!month) throw new Error(`unknown month name ${name}`);
  const manPath = path.join(root, "manifest.json");
  const manRaw = readFileSync(manPath);
  const man = JSON.parse(manRaw.toString("utf8")) as { schema: string; assets: ManifestAsset[] };
  if (man.schema !== "teka-v2-pilot-media/1") throw new Error(`${manPath}: unexpected schema ${man.schema}`);
  const audio = man.assets.filter((a) => a.kind === "audio");
  const byRef = new Map(audio.map((a) => [`${a.mediaId}@${a.version}`, a]));
  const files = new Map<string, string>();
  const refs: PackageRef[] = audio.map((a) => {
    files.set(a.sha256, path.join(root, `${a.sha256}.${a.mime === "audio/mpeg" ? "mp3" : "wav"}`));
    return { sha256: a.sha256, mediaRef: `${a.mediaId}@${a.version}`, month, transcriptFr: a.transcriptFr ?? null, manifestDurationMs: a.durationMs ?? null };
  });
  const lessonsDir = path.join(repo, "content/v2", name);
  const lessons = readLessons(lessonsDir);
  const usages: UsageIn[] = [];
  const warnings: string[] = [];
  const contentHash = createHash("sha256");
  for (const { file, raw, lesson } of lessons) {
    contentHash.update(path.relative(repo, file) + "\n").update(raw);
    const { grade, plannedDate } = lesson.fixture;
    for (const act of lesson.fixture.lesson.activities) {
      for (const [field, role] of AUDIO_FIELDS) {
        const r = act[field] as { mediaId: string; version: number } | undefined;
        if (!r) continue;
        const ref = `${r.mediaId}@${r.version}`;
        const a = byRef.get(ref);
        if (!a) {
          warnings.push(`${name}: ${lesson.lessonId} ${act.key} ${role} names ${ref}, absent from ${pointer(manPath, roots)}`);
          continue;
        }
        usages.push({
          sha256: a.sha256, month, date: plannedDate, grade, lessonId: lesson.lessonId, activityKey: act.key, role,
          objectiveId: act.objectiveId ?? null, mediaRef: ref, lessonKey: `lesson:${lesson.lessonId}:${sha256Of(raw).slice(0, 16)}`,
        });
      }
    }
  }
  if (!lessons.length) warnings.push(`${name}: no lesson files under ${pointer(lessonsDir, roots)}; usages unknown`);
  return {
    refs, usages, files, warnings,
    inputs: [{ label: pointer(manPath, roots), sha256: sha256Of(manRaw) }, { label: `${pointer(lessonsDir, roots)} (${lessons.length} lesson files)`, sha256: contentHash.digest("hex") }],
  };
}

type CatalogItem = {
  kind: string; sha256: string; ids: string[]; scope: string[]; src: string; hasBytes: boolean; transcripts?: string[];
  uses?: { date?: string; file?: string; grade?: string; lessonId?: string; role?: string }[];
  history?: { status?: string; date?: string; notes?: string; source?: string }[];
};

const SEPT_FIELD_ROLE: Record<string, UsageIn["role"]> = {
  introAudio: "INTRO", promptAudio: "PROMPT", helpAudio: "HELP", positiveAudio: "POS", retryAudio: "RETRY",
  intro_audio: "INTRO", prompt_audio: "PROMPT", help_audio: "HELP", positive_audio: "POS", retry_audio: "RETRY",
};

/** September: the Phase 05-C consolidated catalog (pilot editions, shared tutorial/Oka, Phase 05-B corrections). */
export function loadSeptember(dir: string, repo: string, roots: Roots): LoadedPackage & { history: Map<string, SoundDecision[]> } {
  const catPath = path.join(dir, "catalog.js");
  const raw = readFileSync(catPath);
  const prefix = "window.TEKA_CONSOLIDATED = ";
  const src = raw.toString("utf8");
  if (!src.startsWith(prefix)) throw new Error("unexpected catalog.js");
  const cat = JSON.parse(src.slice(prefix.length).trimEnd().replace(/;$/, "")) as {
    schema: string; items: CatalogItem[]; editionIndex: { date: string; grade: string; lessonId: string }[];
  };
  if (cat.schema !== "teka-consolidated-catalog/1") throw new Error("unexpected catalog schema");
  const month = MONTH_CODES.september!;
  const edition = new Map(cat.editionIndex.map((e) => [`${e.date}/${e.grade}`, e.lessonId]));
  const objective = new Map<string, string>();
  const lessonOf = new Map<string, string>();
  for (const { lesson } of readLessons(path.join(repo, "content/v2/september"))) {
    lessonOf.set(`${lesson.fixture.plannedDate}/${lesson.fixture.grade}`, lesson.lessonId);
    for (const a of lesson.fixture.lesson.activities) if (a.objectiveId) objective.set(`${lesson.fixture.plannedDate}/${lesson.fixture.grade}/${a.key}`, a.objectiveId);
  }
  const refs: PackageRef[] = [], usages: UsageIn[] = [], files = new Map<string, string>(), history = new Map<string, SoundDecision[]>();
  const srcPointer = pointer(catPath, roots);
  for (const it of cat.items) {
    if (it.kind !== "audio") continue;
    if (it.hasBytes) files.set(it.sha256, path.join(dir, it.src));
    const text = it.transcripts?.[0] ?? null;
    for (const id of it.ids) refs.push({ sha256: it.sha256, mediaRef: id, month, transcriptFr: text, manifestDurationMs: null });
    for (const u of it.uses ?? []) {
      const parts = (u.role ?? "").split(" · ").map((s) => s.trim());
      const date = u.date || null, grade = (u.grade || null) as UsageIn["grade"];
      let activityKey: string | null = null, role: UsageIn["role"] = "OTHER";
      if (u.file === "edition-use" && parts[0] === "activities") {
        activityKey = parts[1] ?? null;
        role = SEPT_FIELD_ROLE[parts[2] ?? ""] ?? "OTHER";
      } else if (u.file === "phase05b/editions.json") {
        activityKey = parts[0] ?? null;
        role = SEPT_FIELD_ROLE[parts[1] ?? ""] ?? "OTHER";
      } else if (/tutori/i.test(u.role ?? "") || /tutorial/.test(u.file ?? "")) {
        role = "TUTORIAL";
      }
      const slot = `${date}/${grade}`;
      const mediaRef = it.ids.find((i) => role !== "OTHER" && i.includes(`-${role}@`)) ?? it.ids[0]!;
      usages.push({
        sha256: it.sha256, month, date, grade, lessonId: u.lessonId ?? edition.get(slot) ?? lessonOf.get(slot) ?? null, activityKey, role,
        objectiveId: activityKey ? objective.get(`${slot}/${activityKey}`) ?? null : null, mediaRef, lessonKey: null,
      });
    }
    for (const h of it.history ?? []) {
      if (!h.status || !["accepted", "regenerate", "rejected"].includes(h.status)) continue;
      const list = history.get(it.sha256) ?? [];
      list.push({ status: h.status as SoundDecision["status"], at: h.date ?? "", note: (h.notes ?? "").slice(0, 4000), source: `${srcPointer}` });
      history.set(it.sha256, list);
    }
  }
  return { refs, usages, files, history, warnings: [], inputs: [{ label: srcPointer, sha256: sha256Of(raw) }] };
}

/* ------------------------------------------------------------------ provenance */

export type ProvenanceSource = { path: string; tool: string | null };

export function loadProvenance(sources: ProvenanceSource[], roots: Roots): { map: Map<string, ProvenanceIn>; inputs: { label: string; sha256: string }[] } {
  const map = new Map<string, ProvenanceIn>();
  const inputs: { label: string; sha256: string }[] = [];
  for (const s of sources) {
    const abs = resolvePointer(s.path, roots);
    const raw = readFileSync(abs);
    inputs.push({ label: pointer(abs, roots), sha256: sha256Of(raw) });
    const d = JSON.parse(raw.toString("utf8")) as unknown;
    const list = (Array.isArray(d) ? d : ((d as { assets?: unknown[] }).assets ?? [])) as { sha256?: string; provenance?: Record<string, unknown> }[];
    for (const r of list) {
      const p = r.provenance;
      if (!r.sha256 || !p || typeof p.voice !== "string" || map.has(r.sha256)) continue;
      const fromTool = !!s.tool && p.voice === PIPER_VOICE;
      map.set(r.sha256, {
        record: pointer(abs, roots),
        tool: s.tool,
        note: null,
        synthesis: {
          engine: "piper",
          engineVersion: typeof p.engine === "string" ? p.engine : null,
          voice: p.voice,
          voiceModelSha256: p.voice === PIPER_VOICE ? VOICE_MODEL_SHA : null,
          voiceConfigSha256: p.voice === PIPER_VOICE ? VOICE_CONFIG_SHA : null,
          lengthScale: typeof p.lengthScale === "number" ? p.lengthScale : null,
          noiseScale: fromTool ? TOOL_NOISE.noiseScale : null,
          noiseWScale: fromTool ? TOOL_NOISE.noiseWScale : null,
          settingsFromTool: fromTool,
        },
      });
    }
  }
  return { map, inputs };
}

/** Month clips synthesized by a run whose per-clip records were not archived: settings from the tool, grade rule for pace. */
export function fallbackProvenance(ref: PackageRef, tool: string, runLog: string): ProvenanceIn | null {
  const m = /^MED2-[A-Z]{3}-V-(PS|MS|GS)-/.exec(ref.mediaRef);
  if (!m) return null;
  return {
    record: null,
    tool,
    note: `per-clip synthesis record not archived; run log ${runLog}; pace from the tool's grade rule`,
    synthesis: {
      engine: "piper", engineVersion: null, voice: PIPER_VOICE, voiceModelSha256: VOICE_MODEL_SHA, voiceConfigSha256: VOICE_CONFIG_SHA,
      lengthScale: m[1] === "PS" ? 1.15 : 1.1, ...TOOL_NOISE, settingsFromTool: true,
    },
  };
}

/* ------------------------------------------------------------------ decisions */

const GATE_ALIAS: Record<string, GateName> = { listening: "listening", educator: "educator", PS: "childPS", MS: "childMS", GS: "childGS" };
const V2S: Record<string, SoundDecision["status"]> = { accept: "accepted", redo: "regenerate", reject: "rejected" };
const STATES = new Set(["todo", "ok", "revise", "refuse"]);
const STATUSES = new Set(["pending", "accepted", "regenerate", "rejected"]);
const SHA_RE = /^[0-9a-f]{64}$/;

export function emptyDecisions(): DecisionsIn {
  return { decisions: new Map(), gates: new Map(), lessons: new Map() };
}

/**
 * Merges one export into `into`. Formats: teka-media-validation/1 (consolidated page), teka-v2-december-review-decisions/1
 * (December page), teka-v2-review-hub-export/1 (review hub) and the owner listening receipt (candidates/regenerate).
 * Everything stays bound to the exact SHA-256 it was given for; nothing is remapped to other bytes.
 */
export function mergeDecisions(into: DecisionsIn, data: unknown, source: string): { assets: number; gates: number; lessons: number } {
  const n = { assets: 0, gates: 0, lessons: 0 };
  const d = data as Record<string, unknown>;
  const putAsset = (sha: string, status: string | undefined, at: string | undefined, note: string | undefined) => {
    if (!SHA_RE.test(sha) || !status || !STATUSES.has(status)) return;
    const list = into.decisions.get(sha) ?? [];
    list.push({ status: status as SoundDecision["status"], at: at ?? "", note: (note ?? "").slice(0, 4000), source });
    into.decisions.set(sha, list);
    n.assets++;
  };
  const putGate = (sha: string, name: string, g: { state?: string; by?: string; on?: string; note?: string } | undefined) => {
    const gate = GATE_ALIAS[name];
    if (!SHA_RE.test(sha) || !gate || !g?.state || !STATES.has(g.state)) return;
    const entry = into.gates.get(sha) ?? {};
    (entry[gate] ??= []).push({ state: g.state as SoundGate["state"], by: String(g.by ?? ""), on: String(g.on ?? ""), note: String(g.note ?? ""), source });
    into.gates.set(sha, entry);
    n.gates++;
  };
  const putLesson = (k: string, v: string | undefined, at: string | undefined) => {
    const status = v && (V2S[v] ?? (STATUSES.has(v) ? (v as SoundDecision["status"]) : undefined));
    if (!status) return;
    const cur = into.lessons.get(k);
    if (!cur || (at ?? "") >= cur.at) into.lessons.set(k, { status, at: at ?? "" });
    n.lessons++;
  };
  if (d.schema === "teka-media-validation/1") {
    for (const r of (d.records as { sha256: string; status?: string; updatedAt?: string | null; note?: string }[]) ?? []) putAsset(r.sha256, r.status, r.updatedAt ?? "", r.note);
    for (const e of (d.gates as { sha256: string; gates: Record<string, never> }[]) ?? []) for (const [k, g] of Object.entries(e.gates ?? {})) putGate(e.sha256, k, g);
  } else if (d.schema === "teka-v2-december-review-decisions/1") {
    for (const [k, r] of Object.entries((d.decisions as Record<string, { v?: string; at?: string; note?: string }>) ?? {})) {
      if (k.startsWith("lesson:")) putLesson(k, r.v, r.at);
      else if (k.startsWith("audio:") && r.v && V2S[r.v]) putAsset(k.slice(6), V2S[r.v], r.at, r.note);
    }
  } else if (d.schema === "teka-v2-review-hub-export/1") {
    for (const [sha, r] of Object.entries((d.assetDecisions as Record<string, { status?: string; updatedAt?: string; note?: string; kind?: string }>) ?? {}))
      if (!r.kind || r.kind === "audio") putAsset(sha, r.status, r.updatedAt, r.note);
    for (const [sha, gs] of Object.entries((d.gates as Record<string, Record<string, never>>) ?? {})) for (const [k, g] of Object.entries(gs)) putGate(sha, k, g);
    for (const [k, r] of Object.entries((d.lessonDecisions as Record<string, { v?: string; at?: string }>) ?? {})) putLesson(k, r.v, r.at);
  } else if (Array.isArray(d.candidates) && typeof d.exportRole === "string") {
    for (const key of ["candidates", "regenerate"] as const)
      for (const r of (d[key] as { sha256?: string; status?: string; date?: string; notes?: string }[]) ?? []) if (r.sha256) putAsset(r.sha256, r.status, r.date, r.notes);
  } else {
    throw new Error(`unknown decision export format in ${source}`);
  }
  return n;
}

/* ------------------------------------------------------------------ needs and recordings */

export function parseNeeds(text: string, source: string, month: string): NeedRow[] {
  const lines = text.split("\n").filter((l) => l.trim());
  const head = (lines[0] ?? "").split("\t");
  const col = (name: string) => head.indexOf(name);
  for (const c of ["slot", "activityKey", "role", "kind", "spec"]) if (col(c) < 0) throw new Error(`${source}: missing column ${c}`);
  return lines.slice(1).map((l) => {
    const f = l.split("\t");
    return { source, month, slot: f[col("slot")]!, activityKey: f[col("activityKey")]!, role: f[col("role")]!, kind: f[col("kind")]!, spec: f[col("spec")]! };
  });
}

export function loadNeeds(name: string, repo: string, roots: Roots): { rows: NeedRow[]; input: { label: string; sha256: string } | null } {
  const p = path.join(repo, `docs/v2-${name}/media/needs-sound-asset.tsv`);
  if (!existsSync(p)) return { rows: [], input: null };
  const raw = readFileSync(p);
  const label = pointer(p, roots);
  return { rows: parseNeeds(raw.toString("utf8"), label, MONTH_CODES[name]!), input: { label, sha256: sha256Of(raw) } };
}

export function loadRecordings(file: string, roots: Roots): { files: RecordingFileIn[]; paths: Map<string, string>; input: { label: string; sha256: string } } {
  const raw = readFileSync(file);
  const d = soundRecordingsInput.parse(JSON.parse(raw.toString("utf8")));
  const paths = new Map<string, string>();
  const files = d.files.map((f) => {
    paths.set(f.sha256, path.resolve(path.dirname(file), f.path));
    return { sha256: f.sha256, fulfils: f.fulfils, sourceKind: f.sourceKind, descriptionFr: f.descriptionFr, licenceLabel: f.licence.label, licenceEvidence: pointer(path.resolve(path.dirname(file), f.licence.evidence), roots), producedBy: f.producedBy };
  });
  return { files, paths, input: { label: pointer(file, roots), sha256: sha256Of(raw) } };
}

export { GATE_NAMES };
