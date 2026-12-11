/**
 * TEKA-V2-P07B B2: production lesson-package builder (OFFLINE; docs/v2-phase07b/ops/PACKAGE-BUILDER.md).
 *
 * Turns one reviewed month (content at a Git commit + the month's verified media root) into the canonical production
 * package that release-lib's loadPackage / publishPackage accept (`teka-v2-canonical-package/1`, contentOrigin
 * "canonical", release media manifest `teka-v2-release-media/1`), plus a release manifest that names every input and
 * every output byte. Same inputs -> byte-identical output (canonical JSON, sorted editions and assets, no clock, no
 * path, no random value).
 *
 * Validation, all refusing (nothing is written to the requested output unless everything passes):
 *   - the month validator (scripts/v2/month.ts, mode full) on the exported tree of the commit; for September its own
 *     validator (scripts/v2/september.ts, mode full), which also byte-pins the three 2026-09-03 baseline pilots of
 *     content/v2/pilot; those three keep their historical keys pilot.<grade>.<slug> (Phase 07-B.1);
 *   - every candidate pinned to the media root exactly as the publish tool pins it (mediaId@version, kind, French text,
 *     bytes re-hashed), then the server's own pilotMediaIssues;
 *   - grade / calendar mapping: date inside the month and the calendar range, an ELIGIBLE school day of the foundations
 *     calendar of the same commit, one route (grade, date, slot 1) per edition, grade in the pilot grade list;
 *   - append-only pins: a lessonKey@version already in the ledger keeps its content pin; a changed lesson becomes
 *     version N+1 superseding N (resume policy closed); an unchanged one is left out;
 *   - release history (Phase 07-D, TD-31 / TD-23): unless first release, the ledger must hold every edition of the
 *     release manifests of the packages installed in the prior store (no stale ledger), every key of the month (or
 *     the keys named new), and an ordinary September build never changes a 2026-09-03 baseline;
 *   - append-only media: an id@version present in any earlier manifest (prior store or manifest files) must keep its
 *     exact SHA-256 (rule O-3 / MH-2);
 *   - self-verification of the written directory with release-lib loadPackage (schema, fiction markers, pins, normal
 *     form, media resolution, bytes) and of every file hash listed in the release manifest.
 *
 * It never connects to a database, never signs, approves or publishes anything, and never edits its inputs.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, constants as FSC, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { canonicalJson, packageDigest, readFoundationsPackage } from "../../../src/server/v2/application/importer";
import {
  buildPilotMediaIndex,
  PILOT_AUDIO_MIME,
  PILOT_ILLUSTRATION_MIME,
  PILOT_MEDIA_ELIGIBILITY,
  PILOT_MEDIA_MANIFEST_MAX_BYTES,
  PILOT_MEDIA_MAX_ASSETS,
  PILOT_MEDIA_RELEASE_ELIGIBILITY,
  PILOT_MEDIA_RELEASE_SCHEMA,
  PILOT_MEDIA_SCHEMA,
  pilotMediaIssues,
  readPilotMediaFile,
  type PilotMediaIndex,
} from "../../../src/server/v2/pilot/media";
import { calendarDayOn, expandCalendar } from "../../../src/server/v2/planning/calendar";
import { mediaRefKey } from "../../../src/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "../../../src/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_ACADEMIC_YEAR, PILOT_FIXTURE_CALENDAR_PROFILE_ID, PILOT_GRADES } from "../../../src/shared/contracts/v2/pilot-transport";
import { pinCandidates, pinLesson, type MediaRequest, type PinnedCandidate } from "../media-history";
import { COVERAGE_PATH as SEPTEMBER_COVERAGE, loadSeptemberInput, readSeptemberFiles, SEPTEMBER_BASELINE, SEPTEMBER_BASELINE_EDITION_2, SEPTEMBER_DIR, validateSeptember } from "../september";
import { loadMonthInput, MONTHS, readMonthFiles, validateMonth, type MonthConfig, type MonthName } from "../month";
import { appendedPins, digestOf, loadPackage, PACKAGE_SCHEMA, ReleaseRefused, type Pin } from "../release-lib";

export const BUILDER = "teka-v2-package-builder/1";
export const RELEASE_MANIFEST_SCHEMA = "teka-v2-production-release-manifest/1";
export const RELEASE_MANIFEST_FILE = "release-manifest.json";
export const LEDGER_SCHEMA = "teka-v2-pin-ledger/1";
const PACKAGE_MAX_BYTES = 4 * 1024 * 1024; // release-lib PACKAGE_MAX_BYTES
const MAX_EDITIONS = 200; // release-lib canonicalPackage editions max
const SLOT = 1;
const MIME_EXT: Readonly<Record<string, string>> = { ...PILOT_ILLUSTRATION_MIME, ...PILOT_AUDIO_MIME };

export class BuildRefused extends Error {
  constructor(
    readonly code: string,
    /** Codes, slots, lesson keys and media ids only: never a path or file content. */
    readonly detail: string = "",
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "BuildRefused";
  }
}
export const refuse = (code: string, detail?: string): never => {
  throw new BuildRefused(code, detail);
};
export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/* ------------------------------------------------------------------ inputs */

export type LedgerEntry = Pin;
/** `release`: the manifest has the release schema (written by this builder, installed into a release store). */
export type PriorManifest = { sha256: string; assets: ReadonlyMap<string, string>; release?: boolean };

/** A month.ts month (October onwards). September is built by its own adapter (monthSpec / septemberCandidates). */
export function monthConfig(name: string): MonthConfig {
  if (!Object.hasOwn(MONTHS, name)) refuse("month_unsupported", name.slice(0, 20));
  return MONTHS[name as MonthName];
}

/** What `build` needs to know about a month: its folder and the paths exported from the content commit. */
export type MonthSpec = { name: string; month: string; dir: string; exportPaths: string[] };
export const SEPTEMBER_MONTH = "2026-09";
export const SEPTEMBER_BASELINE_DATE = "2026-09-03";

export function monthSpec(name: string): MonthSpec {
  if (name === "september") return { name, month: SEPTEMBER_MONTH, dir: SEPTEMBER_DIR, exportPaths: ["content/v2", SEPTEMBER_COVERAGE] };
  const cfg = monthConfig(name);
  return { name: cfg.name, month: cfg.month, dir: cfg.dir, exportPaths: ["content/v2", cfg.coverage, cfg.library] };
}

/** Historical key of a September baseline pilot: content/v2/pilot/ps-les-mots-du-jardin.json -> pilot.ps.les-mots-du-jardin. */
export function baselineKey(source: string, grade: string): string {
  const g = grade.toLowerCase();
  const m = new RegExp(`^content/v2/pilot/${g}-([a-z0-9-]{3,80})\\.json$`).exec(source);
  if (!m) return refuse("baseline_invalid", grade);
  return `pilot.${g}.${m[1]}`;
}

export function refsOf(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => refsOf(x, out));
  else if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.mediaId === "string" && typeof o.version === "number") out.add(`${o.mediaId}@${o.version}`);
    else Object.values(o).forEach((x) => refsOf(x, out));
  }
  return out;
}

/**
 * September (Phase 07-B.1): the full September validator on the exported tree, the 63 authored candidates pinned like
 * every month, and the three byte-pinned 2026-09-03 baseline pilots (content/v2/pilot, media requests of
 * the reviewed media manifest, see below) pinned the same way, keyed pilot.<grade>.<slug> as the fixture published them.
 * `baselineEdition` 2 (Phase 07-C) takes the baselines from their edition-2 sources (SEPTEMBER_BASELINE_EDITION_2,
 * byte-pinned too) under the same historical keys; edition 1 is still validated by the September validator.
 * Phase 07-D.1: the source of each baseline can also be given per grade (BaselineSources): edition n >= 3 is read from
 * content/v2/pilot/<grade>-<slug>-edition-<n>.json (baselineEditionSource) and must have the declared byte hash.
 */
export type BaselineEdition = number;
/** Per grade: the edition whose source is pinned, that source (repo-relative) and its required raw SHA-256 (null: edition 1, validated by the September validator). */
export type BaselineSource = { edition: number; source: string; sourceSha256: string | null };
export type BaselineSources = Readonly<Record<(typeof PILOT_GRADES)[number], BaselineSource>>;
type PilotGrade = (typeof PILOT_GRADES)[number];

/** Source file of edition n of a 2026-09-03 baseline: edition 1 is the pilot file, n >= 2 is <pilot file>-edition-<n>.json. */
export function baselineEditionSource(grade: PilotGrade, edition: number): string {
  if (!Number.isInteger(edition) || edition < 1) return refuse("usage", `baseline edition ${String(edition)}`);
  const v1 = SEPTEMBER_BASELINE[grade].source;
  return edition === 1 ? v1 : v1.replace(/\.json$/, `-edition-${edition}.json`);
}

/** Editions 1 and 2 are recorded in september.ts; later editions come from a declaration (see baselineSourcesFromLedger). */
export function knownBaselineSource(grade: PilotGrade, edition: 1 | 2): BaselineSource {
  return edition === 1
    ? { edition: 1, source: SEPTEMBER_BASELINE[grade].source, sourceSha256: null }
    : { edition: 2, source: SEPTEMBER_BASELINE_EDITION_2[grade].source, sourceSha256: SEPTEMBER_BASELINE_EDITION_2[grade].sourceSha256 };
}
const uniformSources = (edition: 1 | 2): BaselineSources => ({ PS: knownBaselineSource("PS", edition), MS: knownBaselineSource("MS", edition), GS: knownBaselineSource("GS", edition) });

export async function septemberCandidates(root: string, index: SourceMedia["index"], baselineEdition: 1 | 2 | BaselineSources = 1): Promise<{ candidates: PinnedCandidate[]; rows: number; authoredValid: number }> {
  const sources = typeof baselineEdition === "number" ? uniformSources(baselineEdition) : baselineEdition;
  const report = validateSeptember(loadSeptemberInput(root), { kind: "full" });
  if (!report.ok) refuse("month_invalid", report.issues.slice(0, 8).join(" "));
  const files = [...readSeptemberFiles(root).entries()]
    .flatMap(([name, text]) => {
      const m = /^(\d{4}-\d{2}-\d{2})\/(PS|MS|GS)\.json$/.exec(name);
      return m && typeof text === "string" ? [{ slot: `${m[1]}/${m[2]}`, date: m[1]!, grade: m[2]!, text }] : [];
    })
    .sort((a, b) => (a.slot < b.slot ? -1 : 1));
  const verified = new Set<string>();
  let candidates: PinnedCandidate[];
  try {
    candidates = await pinCandidates(files, index);
    for (const grade of PILOT_GRADES) {
      const v1 = SEPTEMBER_BASELINE[grade];
      const src = sources[grade];
      const slot = `${SEPTEMBER_BASELINE_DATE}/${grade}`;
      if (src.source !== baselineEditionSource(grade, src.edition)) refuse("baseline_invalid", `${slot}: edition ${src.edition} source path`);
      if (src.edition > 1 && src.sourceSha256 === null) refuse("baseline_invalid", `${slot}: edition ${src.edition} source hash missing`);
      const file = path.join(root, src.source);
      if (!existsSync(file)) refuse("baseline_invalid", `${slot}: edition ${src.edition} source missing`);
      const bytes = readFileSync(file);
      if (src.sourceSha256 !== null && sha256(bytes) !== src.sourceSha256) refuse("baseline_invalid", `${slot}: edition ${src.edition} source hash changed`);
      const raw = JSON.parse(bytes.toString("utf8")) as { grade?: unknown; plannedDate?: unknown; lesson?: unknown };
      if (raw.grade !== grade || raw.plannedDate !== SEPTEMBER_BASELINE_DATE) refuse("baseline_invalid", slot);
      // The baselines predate per-lesson media requests: content/v2/pilot/media-requests.json holds Phase 03 texts that
      // the reviewed September manifest later re-described (e.g. MED2-PILOT-GARDEN@1). The manifest is authoritative
      // for these byte-pinned lessons: each ref must exist there with its kind; bytes are verified by pinLesson.
      const req: MediaRequest[] = [...refsOf(raw.lesson)].sort().map((k) => {
        const e = index.byRef.get(k);
        if (!e) return refuse("pinning_failed", `${slot}:media_not_in_manifest:${k}`);
        return e.kind === "audio" ? { mediaId: e.mediaId, version: e.version, kind: e.kind, transcriptFr: e.transcriptFr } : { mediaId: e.mediaId, version: e.version, kind: e.kind, altFr: e.altFr };
      });
      const content = await pinLesson(slot, raw.lesson, req, index, verified);
      candidates.push({ slot, date: SEPTEMBER_BASELINE_DATE, grade, lessonId: v1.lessonId, lessonKey: baselineKey(v1.source, grade), content });
    }
  } catch (e) {
    if (e instanceof BuildRefused) throw e;
    return refuse("pinning_failed", e instanceof Error ? e.message.slice(0, 200) : "unknown");
  }
  return { candidates: candidates.sort((a, b) => (a.slot < b.slot ? -1 : 1)), rows: report.rows, authoredValid: report.counts.authored_valid + report.counts.baseline_pilot };
}

/** Lesson key of a candidate in a month's package (fixture convention <prefix>.<lessonId>, or the candidate's own key). */
export const candidateKey = (c: Pick<PinnedCandidate, "lessonId" | "lessonKey">, keyPrefix: string) => c.lessonKey ?? `${keyPrefix}.${c.lessonId}`;

/**
 * A declared first release must not meet a ledger that already pins one of its keys (second review, known limit b):
 * either the month was released before or the ledger belongs to another history. Returns the conflicting keys.
 */
export function firstReleaseConflicts(keys: readonly string[], ledger: readonly LedgerEntry[]): string[] {
  const pinned = new Set(ledger.map((p) => p.lessonKey));
  return [...new Set(keys.filter((k) => pinned.has(k)))].sort();
}

/** Ledger file: `{schema, pins:[{lessonKey, versionNo, contentPin}]}`; strict. */
export function parseLedger(text: string): LedgerEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return refuse("ledger_invalid", "json");
  }
  const doc = raw as { schema?: unknown; pins?: unknown };
  if (!doc || doc.schema !== LEDGER_SCHEMA || !Array.isArray(doc.pins) || Object.keys(doc).length !== 2) refuse("ledger_invalid", "shape");
  const pins = (doc.pins as unknown[]).map((p) => {
    const e = p as Record<string, unknown>;
    if (!e || Object.keys(e).length !== 3 || typeof e.lessonKey !== "string" || !Number.isInteger(e.versionNo) || typeof e.contentPin !== "string" || !/^[0-9a-f]{64}$/.test(e.contentPin))
      refuse("ledger_invalid", "entry");
    return { lessonKey: e.lessonKey as string, versionNo: e.versionNo as number, contentPin: e.contentPin as string };
  });
  // A ledger itself is append-only: no key@version twice with different pins.
  const seen = new Map<string, string>();
  for (const p of pins) {
    const k = `${p.lessonKey}@${p.versionNo}`;
    if (seen.has(k) && seen.get(k) !== p.contentPin) refuse("ledger_invalid", `pin conflict ${k}`);
    seen.set(k, p.contentPin);
  }
  return pins;
}

export const ledgerText = (pins: readonly LedgerEntry[]) =>
  canonicalJson({
    schema: LEDGER_SCHEMA,
    pins: [...pins].sort((a, b) => (a.lessonKey === b.lessonKey ? a.versionNo - b.versionNo : a.lessonKey < b.lessonKey ? -1 : 1)),
  }) + "\n";

/** Media ids of one manifest file (fixture or release schema), keyed mediaId@version -> sha256. */
export function priorManifestFrom(bytes: Buffer): PriorManifest {
  let raw: { schema?: unknown; assets?: unknown };
  try {
    raw = JSON.parse(bytes.toString("utf8")) as typeof raw;
  } catch {
    return refuse("prior_manifest_invalid", "json");
  }
  if ((raw?.schema !== PILOT_MEDIA_SCHEMA && raw?.schema !== PILOT_MEDIA_RELEASE_SCHEMA) || !Array.isArray(raw.assets)) refuse("prior_manifest_invalid", "schema");
  const assets = new Map<string, string>();
  for (const a of raw.assets as { mediaId?: unknown; version?: unknown; sha256?: unknown }[]) {
    if (typeof a?.mediaId !== "string" || typeof a.version !== "number" || typeof a.sha256 !== "string") refuse("prior_manifest_invalid", "asset");
    assets.set(`${a.mediaId as string}@${a.version as number}`, a.sha256 as string);
  }
  return { sha256: sha256(bytes), assets, release: raw.schema === PILOT_MEDIA_RELEASE_SCHEMA };
}

/** Every `<sha>/manifest.json` of a release (or fixture) store; the directory name must be the manifest's digest. */
export function priorManifestsOfStore(store: string): PriorManifest[] {
  const out: PriorManifest[] = [];
  for (const name of readdirSync(store).sort()) {
    if (!/^[0-9a-f]{64}$/.test(name)) continue;
    const dir = path.join(store, name);
    if (!lstatSync(dir).isDirectory()) refuse("prior_store_invalid", name.slice(0, 12));
    const m = priorManifestFrom(readFileSync(path.join(dir, "manifest.json")));
    if (m.sha256 !== name) refuse("prior_store_invalid", `${name.slice(0, 12)}: manifest digest differs from its directory`);
    out.push(m);
  }
  return out;
}

/** Rule O-3 / MH-2: an id@version already published or stored keeps its exact bytes. Returns the conflicts. */
export function mediaRebinds(assets: readonly { mediaId: string; version: number; sha256: string }[], prior: readonly PriorManifest[]): string[] {
  const out: string[] = [];
  for (const a of assets) {
    const k = `${a.mediaId}@${a.version}`;
    for (const p of prior) {
      const old = p.assets.get(k);
      if (old !== undefined && old !== a.sha256) out.push(`${k}:${p.sha256.slice(0, 12)}`);
    }
  }
  return [...new Set(out)].sort();
}

/* ------------------------------------------------------------------ assembly (pure except reading verified media) */

export type SourceMedia = {
  /** The month root's manifest.json bytes (fixture schema, isolated_evaluation_only). */
  manifestBytes: Buffer;
  dir: string;
  index: PilotMediaIndex;
};

export async function loadSourceMedia(dir: string): Promise<SourceMedia> {
  const real = realpathSync(dir);
  const manifestBytes = readFileSync(path.join(real, "manifest.json"));
  let raw: { schema?: unknown };
  try {
    raw = JSON.parse(manifestBytes.toString("utf8")) as typeof raw;
  } catch {
    return refuse("media_root_invalid", "json");
  }
  if (raw?.schema !== PILOT_MEDIA_SCHEMA) refuse("media_root_invalid", "a month root has the evaluation schema; a release manifest is not an input");
  let index: PilotMediaIndex;
  try {
    index = await buildPilotMediaIndex(raw, real);
  } catch {
    return refuse("media_root_invalid", "manifest");
  }
  return { manifestBytes, dir: real, index };
}

export type CalendarFacts = {
  profileId: string;
  versionNo: number;
  academicYear: string;
  range: { start: string; end: string };
  sourceReleaseId: string;
  foundationsSha256: string;
  eligible: (date: string) => boolean;
};

/** Calendar and source release from the foundations of the SAME exported tree (never the builder's working tree). */
export function calendarFacts(root: string): CalendarFacts {
  const f = readFoundationsPackage(root);
  const config = f.calendar?.config;
  if (!config) return refuse("calendar_missing");
  if (config.id !== PILOT_FIXTURE_CALENDAR_PROFILE_ID || config.academicYear !== PILOT_FIXTURE_ACADEMIC_YEAR) refuse("calendar_unsupported", `${config.id} ${config.academicYear}`);
  const days = expandCalendar(config);
  return {
    profileId: config.id,
    versionNo: config.version,
    academicYear: config.academicYear,
    range: { start: config.range.start, end: config.range.end },
    sourceReleaseId: f.release.releaseId,
    foundationsSha256: packageDigest(f),
    eligible: (date) => calendarDayOn(days, date)?.eligible === true,
  };
}

export type AssembleInput = {
  /** "YYYY-MM": every edition's date must be inside it. */
  month: string;
  /** Lesson key = `${keyPrefix}.${lessonId}` (the fixture publish tool's convention, e.g. pilot.january). */
  keyPrefix: string;
  candidates: readonly PinnedCandidate[];
  source: SourceMedia;
  calendar: CalendarFacts;
  ledger: readonly LedgerEntry[];
  prior: readonly PriorManifest[];
  /**
   * Keys whose correction keeps resume policy "resume_allowed" instead of "closed" (only the 2026-09-03 baseline
   * edition 2: an illustration-only change, published that way in the preview). Default: none.
   */
  resumeAllowed?: ReadonlySet<string>;
  /**
   * Phase 08.3 (TD-52): id@version refs that name two byte sets. Default: the committed list
   * scripts/v2/release-candidate/legacy-ambiguous-refs.json (legacyAmbiguousRefs). An edition pinning one is refused.
   */
  ambiguousRefs?: ReadonlySet<string>;
  /**
   * Phase 08.3 (review M1): refs that name two or more sha256 across historical manifests, each with the ONE sha256 it
   * may be pinned to (absent = refused). Default: scripts/v2/release-candidate/historical-ambiguous-refs.json.
   */
  historicalRefs?: HistoricalRefs;
};

export type HistoricalRefs = { listed: ReadonlySet<string>; pins: ReadonlyMap<string, string> };

/**
 * Phase 08.3 (TD-52): the legacy Phase 08.1 correction loops gave two byte sets the same id@version (110 refs;
 * tools/audio-prep teka_audio/versions.py raises AmbiguousRef on them). The reviewed list is committed next to the
 * reconciliation tool (export_ambiguous_refs.py --check proves it current); the builder refuses to put any of them in a
 * package, whatever bytes the media root binds to it (`legacy_ambiguous_ref`). Fails closed on an invalid list.
 */
export const AMBIGUOUS_REFS_SCHEMA = "teka-v2-ambiguous-refs/1";
export const LEGACY_AMBIGUOUS_REFS_FILE = path.resolve(import.meta.dirname, "../release-candidate/legacy-ambiguous-refs.json");
let legacyAmbiguousCache: ReadonlySet<string> | null = null;
export function parseAmbiguousRefs(text: string): ReadonlySet<string> {
  let doc: { schema?: unknown; refs?: unknown };
  try {
    doc = JSON.parse(text) as { schema?: unknown; refs?: unknown };
  } catch {
    return refuse("ambiguous_list_invalid", "json");
  }
  if (doc?.schema !== AMBIGUOUS_REFS_SCHEMA || doc.refs === null || typeof doc.refs !== "object" || Array.isArray(doc.refs)) refuse("ambiguous_list_invalid", "schema");
  const out = new Set<string>();
  for (const [ref, shas] of Object.entries(doc.refs as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9._:-]{1,160}@[1-9][0-9]{0,5}$/.test(ref) || !Array.isArray(shas) || shas.length < 2 || !shas.every((x) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x))) {
      refuse("ambiguous_list_invalid", "entry");
    }
    out.add(ref);
  }
  return out;
}
/**
 * Review M1: the builder pins every ref by sha256 from ONE media root (pinLesson / assemblePackage: the root entry must
 * carry the pinned digest and the bytes must hash to it; media_rebind refuses a prior manifest of the store with other
 * bytes). A root that is not in the store's history could still bind a historically re-used id@version to the other
 * bytes: for a listed ref the pinned sha256 must be the reviewed pin (historical_ambiguous_ref otherwise).
 */
export const HISTORICAL_REFS_FILE = path.resolve(import.meta.dirname, "../release-candidate/historical-ambiguous-refs.json");
let historicalCache: HistoricalRefs | null = null;
export function parseHistoricalRefs(text: string): HistoricalRefs {
  const listed = parseAmbiguousRefs(text);
  const doc = JSON.parse(text) as { pins?: unknown };
  if (doc.pins === null || typeof doc.pins !== "object" || Array.isArray(doc.pins)) return refuse("ambiguous_list_invalid", "pins");
  const pins = new Map<string, string>();
  for (const [ref, sha] of Object.entries(doc.pins as Record<string, unknown>)) {
    if (!listed.has(ref) || typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) refuse("ambiguous_list_invalid", "pin");
    pins.set(ref, sha as string);
  }
  return { listed, pins };
}
export function historicalRefs(): HistoricalRefs {
  if (!historicalCache) {
    let text: string;
    try {
      text = readFileSync(HISTORICAL_REFS_FILE, "utf8");
    } catch {
      return refuse("ambiguous_list_invalid", "missing");
    }
    historicalCache = parseHistoricalRefs(text);
  }
  return historicalCache;
}

export function legacyAmbiguousRefs(): ReadonlySet<string> {
  if (!legacyAmbiguousCache) {
    let text: string;
    try {
      text = readFileSync(LEGACY_AMBIGUOUS_REFS_FILE, "utf8");
    } catch {
      return refuse("ambiguous_list_invalid", "missing");
    }
    legacyAmbiguousCache = parseAmbiguousRefs(text);
  }
  return legacyAmbiguousCache;
}

export type Assembled = {
  packageBytes: Buffer;
  manifestBytes: Buffer;
  /** name -> source file (absolute) for each media file to copy, sorted by name. */
  media: { name: string; from: string; sha256: string; bytes: number }[];
  editions: { lessonKey: string; versionNo: number; grade: string; date: string; slot: number; contentPin: string; supersedes: { lessonKey: string; versionNo: number } | null }[];
  unchanged: string[];
};

export async function assemblePackage(input: AssembleInput): Promise<Assembled> {
  const { calendar, source } = input;
  if (!/^\d{4}-\d{2}$/.test(input.month)) refuse("usage", "month");
  if (!/^[a-z][a-z0-9.]{1,40}$/.test(input.keyPrefix)) refuse("usage", "keyPrefix");
  const latest = new Map<string, LedgerEntry>();
  for (const p of input.ledger) {
    const cur = latest.get(p.lessonKey);
    if (!cur || cur.versionNo < p.versionNo) latest.set(p.lessonKey, p);
  }
  const routes = new Set<string>();
  const keys = new Set<string>();
  const editions: (Assembled["editions"][number] & { content: PilotLesson; resumePolicy: "closed" | "resume_allowed" | null })[] = [];
  const unchanged: string[] = [];
  const issues: string[] = [];
  for (const c of [...input.candidates].sort((a, b) => (a.date === b.date ? (a.grade < b.grade ? -1 : 1) : a.date < b.date ? -1 : 1))) {
    const at = `${c.date}/${c.grade}`;
    if (!(PILOT_GRADES as readonly string[]).includes(c.grade)) issues.push(`${at}:grade_unknown`);
    if (!c.date.startsWith(`${input.month}-`)) issues.push(`${at}:date_outside_month`);
    if (c.date < calendar.range.start || c.date > calendar.range.end) issues.push(`${at}:date_outside_calendar`);
    else if (!calendar.eligible(c.date)) issues.push(`${at}:not_an_eligible_school_day`);
    const route = `${c.grade}/${c.date}/${SLOT}`;
    if (routes.has(route)) issues.push(`${at}:duplicate_route`);
    routes.add(route);
    const lessonKey = candidateKey(c, input.keyPrefix);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/.test(lessonKey)) issues.push(`${at}:lesson_key_invalid`);
    if (keys.has(lessonKey)) issues.push(`${at}:duplicate_lesson_key`);
    keys.add(lessonKey);
    // Normal form: what is stored is exactly what is pinned (loadPackage re-checks).
    const content = pilotLesson.parse(c.content);
    const contentPin = digestOf(content);
    if (digestOf(pilotLesson.parse(JSON.parse(JSON.stringify(content)))) !== contentPin) issues.push(`${at}:not_in_normal_form`);
    const mi = pilotMediaIssues(content, source.index);
    if (mi.length > 0) issues.push(`${at}:media:${mi.slice(0, 3).join(",")}`);
    const old = latest.get(lessonKey);
    if (old && old.contentPin === contentPin) {
      unchanged.push(`${lessonKey}@${old.versionNo}`);
      continue;
    }
    editions.push({
      lessonKey,
      versionNo: old ? old.versionNo + 1 : 1,
      grade: c.grade,
      date: c.date,
      slot: SLOT,
      contentPin,
      supersedes: old ? { lessonKey, versionNo: old.versionNo } : null,
      resumePolicy: old ? (input.resumeAllowed?.has(lessonKey) ? "resume_allowed" : "closed") : null,
      content,
    });
  }
  if (issues.length > 0) refuse("validation_failed", issues.slice(0, 12).join(" "));
  if (editions.length === 0) refuse("nothing_to_publish", `${unchanged.length} unchanged`);
  if (editions.length > MAX_EDITIONS) refuse("too_many_editions", String(editions.length));

  // Release media manifest: exactly the assets the package uses, same entries and bytes, release eligibility.
  const rawSource = JSON.parse(source.manifestBytes.toString("utf8")) as { assets: Record<string, unknown>[] };
  const byKey = new Map<string, Record<string, unknown>>(rawSource.assets.map((a) => [`${a.mediaId as string}@${a.version as number}`, a] as const));
  const used = new Map<string, Record<string, unknown>>();
  const ambiguous = input.ambiguousRefs ?? legacyAmbiguousRefs();
  const ambiguousUses = editions.flatMap((e) => pilotMediaUses(e.content).map((u) => mediaRefKey(u.ref)).filter((k) => ambiguous.has(k)).map((k) => `${e.lessonKey}:${k}`));
  if (ambiguousUses.length > 0) refuse("legacy_ambiguous_ref", [...new Set(ambiguousUses)].slice(0, 12).join(" "));
  const hist = input.historicalRefs ?? historicalRefs();
  const histBad = editions.flatMap((e) =>
    pilotMediaUses(e.content)
      .filter((u) => hist.listed.has(mediaRefKey(u.ref)) && hist.pins.get(mediaRefKey(u.ref)) !== u.ref.sha256)
      .map((u) => `${e.lessonKey}:${mediaRefKey(u.ref)}`),
  );
  if (histBad.length > 0) refuse("historical_ambiguous_ref", [...new Set(histBad)].slice(0, 12).join(" "));
  for (const e of editions) {
    for (const u of pilotMediaUses(e.content)) {
      const k = mediaRefKey(u.ref);
      const a = byKey.get(k);
      if (!a || a.sha256 !== u.ref.sha256) return refuse("media_unresolved", `${e.lessonKey}:${k}`);
      if (a.releaseEligibility !== PILOT_MEDIA_ELIGIBILITY) refuse("media_root_invalid", `${k}: eligibility`);
      used.set(k, { ...a, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY });
    }
  }
  const assets = [...used.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, a]) => a);
  if (assets.length > PILOT_MEDIA_MAX_ASSETS) refuse("manifest_too_large", `${assets.length} assets`);
  const rebinds = mediaRebinds(assets as { mediaId: string; version: number; sha256: string }[], input.prior);
  if (rebinds.length > 0) refuse("media_rebind", rebinds.slice(0, 12).join(" "));
  const manifestBytes = Buffer.from(canonicalJson({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets }));
  if (manifestBytes.length > PILOT_MEDIA_MANIFEST_MAX_BYTES) refuse("manifest_too_large", `${manifestBytes.length} bytes`);

  const media = new Map<string, { name: string; from: string; sha256: string; bytes: number }>();
  for (const a of assets) {
    const digest = a.sha256 as string;
    const ext = MIME_EXT[a.mime as string];
    if (!ext) return refuse("media_root_invalid", `${a.mediaId as string}: mime`);
    const name = `${digest}.${ext}`;
    if (media.has(name)) continue;
    const file = await readPilotMediaFile(source.index, digest);
    if (!file.ok) return refuse("media_bytes_unverified", `${a.mediaId as string}@${a.version as number}`);
    media.set(name, { name, from: path.join(source.dir, name), sha256: digest, bytes: file.body.length });
  }

  const pkg = {
    schema: PACKAGE_SCHEMA,
    contentOrigin: "canonical",
    sourceReleaseId: calendar.sourceReleaseId,
    calendar: { profileId: calendar.profileId, versionNo: calendar.versionNo },
    editions: editions.map((e) => ({
      lessonKey: e.lessonKey,
      versionNo: e.versionNo,
      grade: e.grade,
      date: e.date,
      slot: e.slot,
      supersedes: e.supersedes,
      resumePolicy: e.resumePolicy,
      contentPin: e.contentPin,
      content: e.content,
    })),
  };
  const packageBytes = Buffer.from(canonicalJson(pkg));
  if (packageBytes.length > PACKAGE_MAX_BYTES) refuse("package_too_large", `${packageBytes.length} bytes`);
  return {
    packageBytes,
    manifestBytes,
    media: [...media.values()].sort((a, b) => (a.name < b.name ? -1 : 1)),
    editions: editions.map(({ content: _c, resumePolicy: _r, ...rest }) => rest),
    unchanged,
  };
}

/* ------------------------------------------------------------------ output */

export type ReleaseInputs = {
  month: string;
  monthName: string;
  contentCommit: string;
  contentTree: string | null;
  mediaRootManifestSha256: string;
  foundationsSha256: string;
  ledgerSha256: string | null;
  priorManifests: string[];
  /** True only when the operator declared a month with no earlier release manifest (--first-release). */
  firstRelease: boolean;
  /** The code that built the package (review M4): commit of the builder checkout and whether it had local changes. */
  builder: BuilderProvenance;
  /** A month build records the validator result; a pilot subset records that the month validator did not run. */
  monthValidator: { ok: boolean; rows: number; authoredValid: number } | { ran: false; reason: string; rows: number };
  /**
   * Present only for a September build of a 2026-09-03 baseline edition declared with --baseline-edition: 2 (Phase 07-C)
   * or n >= 3 (Phase 07-D.1); absent otherwise.
   */
  baselineEdition?: number;
  /**
   * Phase 07-D.1, only with --baseline-edition n >= 3: the explicit declaration of each baseline correction (key, the
   * version it supersedes, the new version and its pin, the edition and its source with raw SHA-256). Later builds read
   * it back from the release history to know which source an edition >= 3 in the ledger came from.
   */
  baselineCorrections?: BaselineCorrection[];
  /**
   * Phase 07-D, every build that is not a first release: the release manifests (sha256) it was checked against, the
   * installed-but-unpublished releases (release-manifest digests) and the new lesson keys the operator declared.
   * Absent on first releases.
   */
  history?: { releaseManifests: string[]; unpublishedReleases: string[]; newKeys: string[] };
};

export type BuilderProvenance = { commit: string; dirty: boolean };
export type BaselineCorrection = { lessonKey: string; grade: string; edition: number; versionNo: number; supersedesVersionNo: number; contentPin: string; source: string; sourceSha256: string };

/**
 * `git` for provenance and exports: no line-ending conversion (core.autocrlf=false) and no user/system attributes file
 * (core.attributesFile=/dev/null), whatever the local configuration. In-tree .gitattributes of the content commit are
 * versioned and reviewed with it and still apply (known limit, ops README).
 */
export function gitArgs(repo: string, args: readonly string[]): string[] {
  return ["-c", "core.autocrlf=false", "-c", "core.attributesFile=/dev/null", "-C", repo, ...args];
}

/** Refuses an export that repository-local, unversioned attributes ($GIT_COMMON_DIR/info/attributes) could alter. */
export function gitExportGuard(repo: string): void {
  let common: string;
  try {
    common = execFileSync("git", gitArgs(repo, ["rev-parse", "--git-common-dir"]), { encoding: "utf8" }).trim();
  } catch {
    return refuse("builder_unknown", "the builder checkout is not a git work tree");
  }
  const info = path.join(path.resolve(repo, common), "info", "attributes");
  let size: number;
  try {
    size = lstatSync(info).size;
  } catch {
    return;
  }
  if (size > 0) refuse("git_attributes_override", "info/attributes exists: unversioned attributes could change exported bytes");
}

/**
 * Builder provenance (review M4). The content comes from --rev, but the builder code runs from the checkout: record its
 * HEAD and refuse a checkout with local changes (tracked or untracked) unless allowDirty, which is then recorded.
 */
export function builderProvenance(repo: string, allowDirty: boolean): BuilderProvenance {
  let commit: string;
  let status: string;
  try {
    commit = execFileSync("git", gitArgs(repo, ["rev-parse", "--verify", "HEAD^{commit}"]), { encoding: "utf8" }).trim();
    status = execFileSync("git", gitArgs(repo, ["status", "--porcelain=v1", "--untracked-files=all"]), { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return refuse("builder_unknown", "the builder checkout is not a git work tree");
  }
  if (!/^[0-9a-f]{40,64}$/.test(commit)) refuse("builder_unknown");
  const dirty = status.trim().length > 0;
  if (dirty && !allowDirty) refuse("builder_dirty", `${status.trim().split("\n").length} local change(s); commit them or pass --allow-dirty-builder (recorded)`);
  return { commit, dirty };
}

/** Process exit code of a builder CLI error: 2 usage or unexpected, 1 refusal (documented in PACKAGE-BUILDER.md). */
export function exitCodeFor(e: unknown): 1 | 2 {
  if (e instanceof BuildRefused) return e.code === "usage" ? 2 : 1;
  if (e && typeof e === "object" && "code" in e && (e as { name?: string }).name === "ReleaseRefused") return 1;
  return 2;
}

function fileList(dir: string): { name: string; bytes: number; sha256: string }[] {
  return readdirSync(dir)
    .filter((n) => n !== RELEASE_MANIFEST_FILE)
    .sort()
    .map((name) => {
      const full = path.join(dir, name);
      const st = lstatSync(full);
      if (!st.isFile()) refuse("output_invalid", name);
      return { name, bytes: st.size, sha256: sha256(readFileSync(full)) };
    });
}

export function releaseManifestOf(a: Pick<Assembled, "editions" | "unchanged">, dir: string, inputs: ReleaseInputs, ledger: readonly LedgerEntry[]) {
  const files = fileList(dir);
  const pkg = files.find((f) => f.name === "package.json");
  const man = files.find((f) => f.name === "manifest.json");
  if (!pkg || !man) return refuse("output_invalid", "package.json / manifest.json");
  return {
    schema: RELEASE_MANIFEST_SCHEMA,
    builder: BUILDER,
    status: "built_unapproved",
    note: "Built and self-verified offline. Not reviewed, approved, signed or published by this tool: production needs the owner's signed approval (release-lib productionApproval) and the owner-authorised operator run.",
    inputs,
    package: {
      packageSha256: pkg.sha256,
      mediaManifestSha256: man.sha256,
      editions: a.editions.length,
      corrections: a.editions.filter((e) => e.supersedes !== null).length,
      unchangedLeftOut: a.unchanged,
      lessons: a.editions,
      pinsAppended: appendedPins(ledger, a.editions).length,
    },
    files,
  };
}

function fsyncPath(p: string): void {
  const fd = openSync(p, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** A new file with exactly `mode` (whatever the umask), flushed to disk. */
function writeDurable(file: string, bytes: Buffer): void {
  writeFileSync(file, bytes, { flag: "wx", mode: 0o644 });
  chmodSync(file, 0o644);
  fsyncPath(file);
}

function absent(p: string): boolean {
  try {
    lstatSync(p);
    return false;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
    return refuse("output_unusable");
  }
}

/**
 * Writes into `<out>.partial-<pid>-<random>` (a stale partial of an earlier run with the same pid cannot collide), every
 * file 0644 and the directory 0755 whatever the umask (modes are part of "byte-identical" now), fsyncs every file and
 * the directory, self-verifies, re-checks that `out` is still absent, renames, and fsyncs the parent (review item 12).
 * Residual: the re-check and the rename are two calls; an EMPTY directory created at `out` in between would be replaced
 * (Node has no rename-no-replace). Documented in docs/v2-phase07b1/ops/README.md.
 */
export async function writePackage(out: string, a: Assembled, inputs: ReleaseInputs, ledger: readonly LedgerEntry[]): Promise<{ releaseManifestSha256: string; packageSha256: string; mediaManifestSha256: string }> {
  const target = path.resolve(out);
  try {
    lstatSync(target);
    refuse("output_exists");
  } catch (e) {
    if (e instanceof BuildRefused) throw e;
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") refuse("output_unusable");
  }
  const partial = `${target}.partial-${process.pid}-${randomBytes(4).toString("hex")}`;
  mkdirSync(partial, { mode: 0o755 });
  chmodSync(partial, 0o755);
  try {
    writeDurable(path.join(partial, "package.json"), a.packageBytes);
    writeDurable(path.join(partial, "manifest.json"), a.manifestBytes);
    for (const m of a.media) {
      const dst = path.join(partial, m.name);
      copyFileSync(m.from, dst, FSC.COPYFILE_EXCL | FSC.COPYFILE_FICLONE);
      chmodSync(dst, 0o644);
      if (sha256(readFileSync(dst)) !== m.sha256) refuse("media_copy_mismatch", m.name.slice(0, 12));
      fsyncPath(dst);
    }
    const rm = releaseManifestOf(a, partial, inputs, ledger);
    const rmBytes = Buffer.from(JSON.stringify(rm, null, 2) + "\n");
    writeDurable(path.join(partial, RELEASE_MANIFEST_FILE), rmBytes);
    const v = await verifyPackage(partial, ledger);
    fsyncPath(partial);
    if (!absent(target)) refuse("output_exists");
    renameSync(partial, target);
    fsyncPath(path.dirname(target));
    return { releaseManifestSha256: sha256(rmBytes), packageSha256: v.packageSha256, mediaManifestSha256: v.mediaManifestSha256 };
  } catch (e) {
    rmSync(partial, { recursive: true, force: true });
    throw e;
  }
}

/**
 * Offline verification of a built directory: release-lib loadPackage (the publisher's own loader) + every file listed in
 * the release manifest with its exact size and SHA-256, and no unlisted file. Throws BuildRefused.
 */
export async function verifyPackage(dir: string, ledger: readonly LedgerEntry[] = []) {
  let loaded;
  try {
    loaded = await loadPackage(dir);
  } catch (e) {
    if (e instanceof ReleaseRefused) return refuse(`package_refused:${e.code}`, e.detail);
    throw e;
  }
  let appended: Pin[];
  try {
    appended = appendedPins(ledger, loaded.editions);
  } catch (e) {
    if (e instanceof ReleaseRefused) return refuse(`package_refused:${e.code}`, e.detail);
    throw e;
  }
  let rm: { schema?: unknown; files?: { name: string; bytes: number; sha256: string }[]; package?: { packageSha256?: string; mediaManifestSha256?: string } };
  try {
    rm = JSON.parse(readFileSync(path.join(dir, RELEASE_MANIFEST_FILE), "utf8")) as typeof rm;
  } catch {
    return refuse("release_manifest_invalid");
  }
  if (rm.schema !== RELEASE_MANIFEST_SCHEMA || !Array.isArray(rm.files)) refuse("release_manifest_invalid", "schema");
  const actual = fileList(dir);
  if (canonicalJson(actual) !== canonicalJson(rm.files)) {
    const want = new Map(rm.files!.map((f) => [f.name, f.sha256]));
    const got = new Map(actual.map((f) => [f.name, f.sha256]));
    const diff = [
      ...[...want.keys()].filter((n) => !got.has(n)).map((n) => `missing:${n.slice(0, 16)}`),
      ...[...got.keys()].filter((n) => !want.has(n)).map((n) => `unlisted:${n.slice(0, 16)}`),
      ...[...got.keys()].filter((n) => want.has(n) && want.get(n) !== got.get(n)).map((n) => `altered:${n.slice(0, 16)}`),
    ];
    refuse("release_manifest_mismatch", diff.slice(0, 8).join(" "));
  }
  if (rm.package?.packageSha256 !== loaded.packageSha256 || rm.package?.mediaManifestSha256 !== loaded.mediaManifestSha256) refuse("release_manifest_mismatch", "package digests");
  return { packageSha256: loaded.packageSha256, mediaManifestSha256: loaded.mediaManifestSha256, editions: loaded.editions.length, appended: appended.length };
}

/* ------------------------------------------------------------------ month driver */

export type BuildMonthOptions = {
  monthName: string;
  /** Root of the exported tree of `contentCommit` (content/v2 + the month's docs inputs). */
  exportRoot: string;
  contentCommit: string;
  contentTree: string | null;
  mediaRoot: string;
  ledger: readonly LedgerEntry[];
  ledgerSha256: string | null;
  prior: readonly PriorManifest[];
  /** Explicit statement that no earlier release manifest exists for this month (minor 10). */
  firstRelease: boolean;
  builder: BuilderProvenance;
  out: string;
  /**
   * September only: 2 builds the 2026-09-03 baseline edition 2 as corrections of edition 1 (see
   * baselineEditionLedgerIssues). n >= 3 (Phase 07-D.1) builds edition n of the baselines named in `baselineKeys` as
   * corrections of their edition n-1 (see baselineCorrectionPlan). Absent: the baseline source edition of each grade is
   * derived from the ledger and the release history (baselineSourcesFromLedger), so an ordinary build keeps it.
   */
  baselineEdition?: number;
  /** Phase 07-D.1, required with baselineEdition >= 3 (refused otherwise): the baseline lesson keys corrected. */
  baselineKeys?: readonly string[];
  /** Phase 07-D: release manifests of every package installed in the prior store (required unless first release). */
  releases?: readonly ReleaseHistoryEntry[];
  /** Phase 07-D: release-manifest digests of installed packages that were never published (explicit, recorded). */
  unpublishedReleases?: readonly string[];
  /** Phase 07-D: lesson keys of the month that are new (absent from the ledger) on purpose (explicit, recorded). */
  newKeys?: readonly string[];
};

/**
 * Phase 07-C: edition 2 of the three 2026-09-03 baselines is a correction of edition 1, never a first release. The
 * ledger must hold each baseline key at version 1 with the exact edition-1 pin; the package must then contain exactly
 * the three baseline keys at version 2, with the recorded edition-2 pins, superseding version 1 (resume allowed).
 */
export function baselineEditionLedgerIssues(ledger: readonly LedgerEntry[]): string[] {
  const issues: string[] = [];
  for (const grade of PILOT_GRADES) {
    const key = baselineKey(SEPTEMBER_BASELINE[grade].source, grade);
    const v1 = ledger.find((p) => p.lessonKey === key && p.versionNo === 1);
    if (!v1) issues.push(`${key}@1:missing`);
    else if (v1.contentPin !== SEPTEMBER_BASELINE_EDITION_2[grade].v1ContentPin) issues.push(`${key}@1:pin_differs`);
    const top = latestVersion(ledger, key);
    if (top > 1) issues.push(`${key}@${top}:already_corrected`);
  }
  return issues;
}

/** Review m-4: the 2026-09-03 baseline keys absent from the ledger (a September correction build needs all three). */
export function baselineLedgerMissing(ledger: readonly LedgerEntry[]): string[] {
  return PILOT_GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g)).filter((k) => !ledger.some((p) => p.lessonKey === k));
}

function latestVersion(ledger: readonly LedgerEntry[], key: string): number {
  return ledger.reduce((n, p) => (p.lessonKey === key && p.versionNo > n ? p.versionNo : n), 0);
}

/**
 * Review MAJOR-1 (2026-12-08): the baseline source edition of an ordinary September build (no --baseline-edition) is
 * derived from the ledger, never assumed. Per baseline key: absent or latest version 1 -> edition 1; latest version >= 2
 * whose pin is the recorded edition-2 pin -> edition 2 (so the baseline is "unchanged" and no version 3 with edition-1
 * content can be emitted). Any other latest pin at version >= 2 is unknown to this builder and refused, and the three
 * baselines must agree (edition 2 is only ever published as the three together).
 */
export function baselineEditionFromLedger(ledger: readonly LedgerEntry[], releases: readonly ReleaseHistoryEntry[] = []): BaselineEdition {
  return Math.max(...Object.values(baselineSourcesFromLedger(ledger, releases)).map((s) => s.edition));
}

/**
 * Phase 07-D.1: the per-grade form of baselineEditionFromLedger. A latest baseline pin at version >= 2 is edition 2 when
 * it is the recorded edition-2 pin; otherwise it must be declared, with the same key, version and pin, by a
 * baselineCorrections entry of a release manifest of the history (an edition >= 3 built with --baseline-edition), whose
 * source path follows baselineEditionSource. Anything else stays baseline_edition_unknown (an edition-1 pin above
 * version 1 included), and edition 1 never mixes with a later edition (edition 2 was published as the three together).
 * Editions >= 2 may differ between grades (edition 3 corrects only the baselines that needed it).
 */
export function baselineSourcesFromLedger(ledger: readonly LedgerEntry[], releases: readonly ReleaseHistoryEntry[] = []): BaselineSources {
  const declared = releases.flatMap((r) => r.baselineCorrections ?? []);
  const out = {} as Record<PilotGrade, BaselineSource>;
  const seen = new Map<string, string[]>();
  const unknown: string[] = [];
  for (const grade of PILOT_GRADES) {
    const key = baselineKey(SEPTEMBER_BASELINE[grade].source, grade);
    const top = latestVersion(ledger, key);
    let src = knownBaselineSource(grade, 1);
    if (top >= 2) {
      const pin = ledger.find((p) => p.lessonKey === key && p.versionNo === top)!.contentPin;
      const decl = declared.filter((c) => c.lessonKey === key && c.versionNo === top && c.contentPin === pin);
      const sources = new Set(decl.map((c) => `${c.edition}:${c.source}:${c.sourceSha256}`));
      // Edition 2 was only ever version 2: its pin above version 2 is a regression to an older edition (refused).
      if (pin === SEPTEMBER_BASELINE_EDITION_2[grade].contentPin && top === 2) src = knownBaselineSource(grade, 2);
      else if (pin === SEPTEMBER_BASELINE_EDITION_2[grade].contentPin) unknown.push(`${key}@${top}:edition_2_content`);
      else if (declared.some((c) => c.lessonKey === key && c.versionNo < top && c.contentPin === pin)) unknown.push(`${key}@${top}:earlier_edition_content`);
      else if (pin === SEPTEMBER_BASELINE_EDITION_2[grade].v1ContentPin) unknown.push(`${key}@${top}:edition_1_content`);
      else if (decl.length === 0) unknown.push(`${key}@${top}:unknown_baseline_edition`);
      else if (sources.size > 1 || decl[0]!.grade !== grade || decl[0]!.source !== baselineEditionSource(grade, decl[0]!.edition)) unknown.push(`${key}@${top}:declaration_invalid`);
      else src = { edition: decl[0]!.edition, source: decl[0]!.source, sourceSha256: decl[0]!.sourceSha256 };
    }
    out[grade] = src;
    const bucket = src.edition === 1 ? "edition1" : "edition2+";
    seen.set(bucket, [...(seen.get(bucket) ?? []), `${key}@${top}`]);
  }
  if (unknown.length > 0) refuse("baseline_edition_unknown", unknown.join(" "));
  if (seen.size > 1) refuse("baseline_edition_mixed", [...seen.entries()].map(([e, ks]) => `${e}:${ks.join(",")}`).join(" "));
  return out;
}

/**
 * Phase 07-D.1: --baseline-edition n >= 3, the explicit correction of baselines already at edition n-1. Every key named
 * (baselineKeys) must be a 2026-09-03 baseline whose ledger edition (baselineSourcesFromLedger) is exactly n-1, and its
 * edition-n source must exist in the exported tree; every baseline below edition n whose edition-n source exists must
 * be named (no silent extra correction; a baseline already at edition n keeps it, review 2026-12-09 finding 1). Returns the sources to pin (named grades at edition n, the others unchanged) or refuses.
 */
export function baselineCorrectionPlan(o: { edition: number; keys: readonly string[]; current: BaselineSources; hashOf: (rel: string) => string | null }): { sources: BaselineSources; keys: Set<string> } {
  if (!Number.isInteger(o.edition) || o.edition < 3) return refuse("usage", "--baseline-edition");
  const byKey = new Map(PILOT_GRADES.map((g) => [baselineKey(SEPTEMBER_BASELINE[g].source, g), g] as const));
  const named = new Set(o.keys);
  const issues: string[] = [];
  if (named.size === 0) issues.push("no --baseline-key");
  if (named.size !== o.keys.length) issues.push("duplicate --baseline-key");
  for (const k of named) if (!byKey.has(k)) issues.push(`${k}:not_a_baseline`);
  const sources = { ...o.current } as Record<PilotGrade, BaselineSource>;
  for (const [key, grade] of byKey) {
    const rel = baselineEditionSource(grade, o.edition);
    const hash = o.hashOf(rel);
    const present = hash !== null;
    const cur = o.current[grade].edition;
    if (named.has(key)) {
      if (cur !== o.edition - 1) issues.push(`${key}:ledger_edition_${cur}_not_${o.edition - 1}`);
      if (!present) issues.push(`${key}:edition_${o.edition}_source_missing`);
      // The hash of the exported bytes is recorded in the declaration; septemberCandidates re-checks it when pinning.
      if (hash !== null) sources[grade] = { edition: o.edition, source: rel, sourceSha256: hash };
    } else if (present && cur < o.edition) issues.push(`${key}:edition_${o.edition}_source_present_but_not_declared`);
    // A baseline already at edition n (declared earlier) keeps its declared source; its hash is re-checked when pinning.
  }
  if (issues.length > 0) refuse("baseline_edition_declaration", issues.join(" "));
  return { sources, keys: named };
}

/** Phase 07-D.1: the package of --baseline-edition n >= 3 is exactly the named baselines, each superseding its latest version with a new pin. */
export function baselineCorrectionPackageIssues(editions: Assembled["editions"], keys: ReadonlySet<string>, ledger: readonly LedgerEntry[]): string[] {
  const issues: string[] = [];
  for (const e of editions) {
    if (!keys.has(e.lessonKey)) {
      issues.push(`${e.lessonKey}@${e.versionNo}:not_declared`);
      continue;
    }
    const top = latestVersion(ledger, e.lessonKey);
    if (e.versionNo !== top + 1 || e.supersedes?.versionNo !== top) issues.push(`${e.lessonKey}@${e.versionNo}:not_after_${top}`);
    if (ledger.some((p) => p.lessonKey === e.lessonKey && p.contentPin === e.contentPin)) issues.push(`${e.lessonKey}@${e.versionNo}:earlier_content`);
  }
  for (const k of keys) if (!editions.some((e) => e.lessonKey === k)) issues.push(`${k}:unchanged`);
  return issues.sort();
}

/**
 * Defense in depth for MAJOR-1: an edition of a baseline key that supersedes version >= 2 (edition 2 or later) must
 * never carry the edition-1 content pin.
 */
export function baselineRegressionIssues(editions: Assembled["editions"]): string[] {
  const v1 = new Map(PILOT_GRADES.map((g) => [baselineKey(SEPTEMBER_BASELINE[g].source, g), SEPTEMBER_BASELINE_EDITION_2[g].v1ContentPin] as const));
  return editions.filter((e) => e.supersedes !== null && e.supersedes.versionNo >= 2 && v1.get(e.lessonKey) === e.contentPin).map((e) => `${e.lessonKey}@${e.versionNo}:edition_1_content`);
}
export function baselineEditionPackageIssues(editions: Assembled["editions"]): string[] {
  const want = new Map(PILOT_GRADES.map((g) => [baselineKey(SEPTEMBER_BASELINE[g].source, g), SEPTEMBER_BASELINE_EDITION_2[g].contentPin] as const));
  const issues: string[] = [];
  for (const e of editions) {
    const pin = want.get(e.lessonKey);
    if (pin === undefined) issues.push(`${e.lessonKey}@${e.versionNo}:not_a_baseline`);
    else if (e.versionNo !== 2 || e.supersedes?.versionNo !== 1 || e.contentPin !== pin) issues.push(`${e.lessonKey}@${e.versionNo}:not_edition_2`);
  }
  if (editions.length !== want.size) issues.push(`editions:${editions.length}`);
  return issues;
}

/* ------------------------------------------------------------------ release history (Phase 07-D, TD-31 / TD-23) */

/** What a build needs from an earlier release manifest: its identity, its media manifest and the pins it appended. */
export type ReleaseHistoryEntry = { sha256: string; month: string | null; mediaManifestSha256: string; lessons: LedgerEntry[]; baselineCorrections?: BaselineCorrection[] };

/** A `release-manifest.json` written by this builder (strict on the fields used; never trusted for bytes). */
export function releaseManifestFrom(bytes: Buffer): ReleaseHistoryEntry {
  let raw: { schema?: unknown; inputs?: { month?: unknown; baselineCorrections?: unknown }; package?: { mediaManifestSha256?: unknown; lessons?: unknown } };
  try {
    raw = JSON.parse(bytes.toString("utf8")) as typeof raw;
  } catch {
    return refuse("release_manifest_invalid", "json");
  }
  const pkg = raw?.package;
  if (raw?.schema !== RELEASE_MANIFEST_SCHEMA || !pkg || typeof pkg.mediaManifestSha256 !== "string" || !/^[0-9a-f]{64}$/.test(pkg.mediaManifestSha256) || !Array.isArray(pkg.lessons))
    return refuse("release_manifest_invalid", "schema");
  const lessons = (pkg.lessons as unknown[]).map((l) => {
    const e = l as Record<string, unknown>;
    if (!e || typeof e.lessonKey !== "string" || !Number.isInteger(e.versionNo) || typeof e.contentPin !== "string" || !/^[0-9a-f]{64}$/.test(e.contentPin))
      return refuse("release_manifest_invalid", "lesson");
    return { lessonKey: e.lessonKey, versionNo: e.versionNo as number, contentPin: e.contentPin };
  });
  const bc = raw.inputs?.baselineCorrections;
  if (bc === undefined) return { sha256: sha256(bytes), month: typeof raw.inputs?.month === "string" ? raw.inputs.month : null, mediaManifestSha256: pkg.mediaManifestSha256, lessons };
  if (!Array.isArray(bc) || bc.length === 0) return refuse("release_manifest_invalid", "baselineCorrections");
  const hex = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  const int = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min;
  const corrections = (bc as unknown[]).map((x) => {
    const c = x as Record<string, unknown>;
    if (!c || Object.keys(c).length !== 8 || typeof c.lessonKey !== "string" || !(PILOT_GRADES as readonly unknown[]).includes(c.grade) || !int(c.edition, 3) || !int(c.versionNo, 2) || !int(c.supersedesVersionNo, 1) || c.supersedesVersionNo !== (c.versionNo as number) - 1 || !hex(c.contentPin) || typeof c.source !== "string" || !hex(c.sourceSha256))
      return refuse("release_manifest_invalid", "baselineCorrection");
    // Review 2026-12-09 finding 2: a declaration belongs to a September --baseline-edition build of that same edition,
    // for the baseline key of its grade, at a version that can hold that edition.
    const g = c.grade as PilotGrade;
    if (raw.inputs?.month !== SEPTEMBER_MONTH || (raw.inputs as { baselineEdition?: unknown }).baselineEdition !== c.edition || c.lessonKey !== baselineKey(SEPTEMBER_BASELINE[g].source, g) || (c.versionNo as number) < (c.edition as number) || c.source !== baselineEditionSource(g, c.edition as number))
      return refuse("release_manifest_invalid", "baselineCorrection:inconsistent");
    // A declaration names exactly one edition the package appended (same key, version and pin).
    if (!lessons.some((l) => l.lessonKey === c.lessonKey && l.versionNo === c.versionNo && l.contentPin === c.contentPin)) return refuse("release_manifest_invalid", "baselineCorrection:not_in_package");
    return { lessonKey: c.lessonKey, grade: g, edition: c.edition as number, versionNo: c.versionNo as number, supersedesVersionNo: c.supersedesVersionNo, contentPin: c.contentPin as string, source: c.source, sourceSha256: c.sourceSha256 as string };
  });
  return { sha256: sha256(bytes), month: typeof raw.inputs?.month === "string" ? raw.inputs.month : null, mediaManifestSha256: pkg.mediaManifestSha256, lessons, baselineCorrections: corrections };
}

/**
 * Phase 07-D (TD-31, stale ledger; review MINOR-6/8): a build that is not a first release is anchored on the release
 * manifests of the packages installed in the release store. `install` copies each package's release-manifest.json into
 * the store as `release-<sha256>.json` (immutable); `--prior-store` reads them all (releasesOfStore), and
 * `--release-manifest` adds manifests of packages installed before that (legacy stores). Releases are keyed by their
 * OWN digest, never by the media-manifest digest: two text-only corrections that share one media manifest are two
 * releases, both required. The ledger must contain every edition of every release that is not declared unpublished
 * (by its release-manifest digest), with the same pin; every release-schema media manifest of the prior set must belong
 * to at least one release. Returns null when consistent, else the refusal code and detail (keys, versions and digest
 * prefixes only).
 */
export function releaseHistoryIssues(o: {
  ledger: readonly LedgerEntry[];
  prior: readonly PriorManifest[];
  releases: readonly ReleaseHistoryEntry[];
  unpublishedReleases: readonly string[];
}): { code: string; detail: string } | null {
  if (o.releases.length === 0) return { code: "release_history_required", detail: "no release manifest in the prior store (release-<sha256>.json) nor --release-manifest" };
  const priorSha = new Set(o.prior.map((p) => p.sha256));
  const foreign = o.releases.filter((r) => !priorSha.has(r.mediaManifestSha256)).map((r) => `${r.sha256.slice(0, 12)}:media_${r.mediaManifestSha256.slice(0, 12)}_not_in_prior`);
  if (foreign.length > 0) return { code: "release_manifest_unknown", detail: foreign.slice(0, 8).join(" ") };
  const known = new Set(o.releases.map((r) => r.sha256));
  const badDecl = o.unpublishedReleases.filter((d) => !known.has(d)).map((d) => d.slice(0, 12));
  if (badDecl.length > 0) return { code: "release_unpublished_invalid", detail: `${badDecl.slice(0, 8).join(" ")}: not the digest of a release manifest of this history` };
  const covered = new Set(o.releases.map((r) => r.mediaManifestSha256));
  const missing = o.prior.filter((p) => p.release && !covered.has(p.sha256)).map((p) => p.sha256).sort();
  if (missing.length > 0) return { code: "release_manifest_missing", detail: [...new Set(missing)].slice(0, 8).map((d) => `media_${d.slice(0, 12)}`).join(" ") };
  const declared = new Set(o.unpublishedReleases);
  const pins = new Map<string, string>(o.ledger.map((p) => [`${p.lessonKey}@${p.versionNo}`, p.contentPin]));
  const stale: string[] = [];
  for (const r of o.releases) {
    if (declared.has(r.sha256)) continue;
    for (const l of r.lessons) {
      const k = `${l.lessonKey}@${l.versionNo}`;
      const have = pins.get(k);
      if (have === undefined) stale.push(`${k}:missing`);
      else if (have !== l.contentPin) stale.push(`${k}:pin_differs`);
    }
  }
  if (stale.length > 0) return { code: "ledger_stale", detail: [...new Set(stale)].sort().slice(0, 12).join(" ") };
  return null;
}

/** Store file name of an installed release manifest (a plain root file: the media backup keeps it as a root file). */
export const releaseFileName = (sha: string) => `release-${sha}.json`;
const RELEASE_FILE = /^release-([0-9a-f]{64})\.json$/;

/** Every installed release manifest of a store; each file name must be the digest of its bytes. */
export function releasesOfStore(store: string): ReleaseHistoryEntry[] {
  const out: ReleaseHistoryEntry[] = [];
  for (const name of readdirSync(store).sort()) {
    if (!name.startsWith("release-")) continue;
    const m = RELEASE_FILE.exec(name);
    if (!m || !lstatSync(path.join(store, name)).isFile()) refuse("prior_store_invalid", name.slice(0, 24));
    const r = releaseManifestFrom(readFileSync(path.join(store, name)));
    if (r.sha256 !== m![1]) refuse("prior_store_invalid", `${name.slice(0, 20)}: digest differs from its name`);
    out.push(r);
  }
  return out;
}

/** Distinct releases by release-manifest digest (a store entry and a --release-manifest may name the same one). */
export function uniqueReleases(rs: readonly ReleaseHistoryEntry[]): ReleaseHistoryEntry[] {
  const m = new Map<string, ReleaseHistoryEntry>();
  for (const r of rs) if (!m.has(r.sha256)) m.set(r.sha256, r);
  return [...m.values()].sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
}

/**
 * Phase 07-D (TD-23, partial ledger): every lesson key of the month must already be in the ledger, except the keys the
 * operator names explicitly (--new-key, recorded in the release manifest). The named set must equal the missing set.
 */
export function ledgerCoverageIssues(keys: readonly string[], ledger: readonly LedgerEntry[], newKeys: readonly string[]): string[] {
  const inLedger = new Set(ledger.map((p) => p.lessonKey));
  const all = new Set(keys);
  const named = new Set(newKeys);
  return [
    ...[...all].filter((k) => !inLedger.has(k) && !named.has(k)).map((k) => `${k}:not_in_ledger`),
    ...[...named].filter((k) => !all.has(k) || inLedger.has(k)).map((k) => `${k}:named_but_not_missing`),
  ].sort();
}

/**
 * Phase 07-D (TD-23 lockout): an ordinary September build (no --baseline-edition) never changes a 2026-09-03 baseline.
 * Before, a re-pin that differed from the recorded edition (e.g. a media entry changed in the root) was emitted as a new
 * version; once recorded, every later September build was refused (baseline_edition_unknown) until a code change.
 * Now such a build is refused before anything is written.
 */
export function baselineChangeIssues(editions: Assembled["editions"]): string[] {
  const keys = new Set(PILOT_GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g)));
  return editions.filter((e) => keys.has(e.lessonKey) && e.supersedes !== null).map((e) => `${e.lessonKey}@${e.versionNo}:supersedes_${e.supersedes!.versionNo}`);
}

const isLink = (f: string) => {
  try {
    return lstatSync(f).isSymbolicLink();
  } catch {
    return false;
  }
};

export async function buildMonth(o: BuildMonthOptions) {
  // Minor 10: never build "against nothing" by omission. Earlier manifests feed the O-3 re-bind check.
  if (o.prior.length === 0 && !o.firstRelease) refuse("prior_required", "--prior-store/--prior-manifest, or --first-release for a month never released");
  if (o.prior.length > 0 && o.firstRelease) refuse("first_release_conflict", "--first-release with earlier manifests");
  const spec = monthSpec(o.monthName);
  const be = o.baselineEdition;
  if (be !== undefined && (!Number.isInteger(be) || be < 2)) refuse("usage", "--baseline-edition <n>, n >= 2");
  const baselineFlag = be === 2;
  // Phase 07-D.1: edition n >= 3 of named baselines, as the explicit correction of their edition n-1.
  const correctionEdition = be !== undefined && be >= 3 ? be : null;
  if ((o.baselineKeys ?? []).length > 0 && correctionEdition === null) refuse("usage", "--baseline-key needs --baseline-edition <n>, n >= 3");
  if (be !== undefined) {
    if (spec.name !== "september") refuse("usage", "--baseline-edition is a September option");
    if (o.firstRelease) refuse("baseline_edition_not_first_release", `edition ${be} corrects a published edition ${be - 1}: give the ledger and the earlier manifests`);
  }
  if (baselineFlag) {
    const li = baselineEditionLedgerIssues(o.ledger);
    if (li.length > 0) refuse("baseline_edition_ledger", li.join(" "));
  }
  // Review m-5 (2026-12-08): a build that is not a first release corrects published lessons, so it needs the ledger
  // of their pins. Without it every key (the September baselines included) would be re-emitted at version 1.
  if (!o.firstRelease && (o.ledgerSha256 === null || o.ledger.length === 0)) refuse("ledger_required", "--ledger <pins.json> of the published editions, or --first-release for a month never released");
  // Review m-4 (2026-12-08): a non-empty ledger is not enough, it must be the ledger of THIS month's publication.
  // Otherwise (e.g. October's ledger for a September build) every key of the month, the baselines included, would be
  // re-emitted at version 1 (and the baselines with edition-1 content).
  if (!o.firstRelease) {
    const keyPrefix = `pilot.${spec.name}.`;
    if (!o.ledger.some((p) => p.lessonKey.startsWith(keyPrefix))) refuse("ledger_month_missing", `no ${keyPrefix}* key in the ledger`);
    if (spec.name === "september") {
      const missing = baselineLedgerMissing(o.ledger);
      if (missing.length > 0) refuse("baseline_ledger_missing", missing.join(" "));
    }
  }
  const releases = uniqueReleases(o.releases ?? []);
  const unpublished = o.unpublishedReleases ?? [];
  const newKeys = o.newKeys ?? [];
  if (o.firstRelease && (releases.length > 0 || unpublished.length > 0 || newKeys.length > 0)) refuse("first_release_conflict", "--release-manifest / --unpublished-release / --new-key with --first-release");
  // Phase 07-D (TD-31): the ledger must be at least as new as every release installed in the store.
  if (!o.firstRelease) {
    const hi = releaseHistoryIssues({ ledger: o.ledger, prior: o.prior, releases, unpublishedReleases: unpublished });
    if (hi) refuse(hi.code, hi.detail);
  }
  // Flag 2: edition 2 as the correction of edition 1. Flag n >= 3: edition n of the named baselines, the others as the
  // ledger holds them. Default: the edition each baseline already has in the ledger and release history (MAJOR-1).
  let baselineSources: BaselineSources = uniformSources(1);
  let correctionKeys = new Set<string>();
  if (spec.name === "september") {
    if (baselineFlag) baselineSources = uniformSources(2);
    else {
      const current = baselineSourcesFromLedger(o.ledger, releases);
      if (correctionEdition === null) baselineSources = current;
      else {
        const hashOf = (rel: string) => {
          const f = path.join(o.exportRoot, rel);
          if (!existsSync(f) && !isLink(f)) return null;
          if (!lstatSync(f).isFile()) return refuse("baseline_invalid", `${rel}: not a regular file`);
          return sha256(readFileSync(f));
        };
        const plan = baselineCorrectionPlan({ edition: correctionEdition, keys: o.baselineKeys ?? [], current, hashOf });
        baselineSources = plan.sources;
        correctionKeys = plan.keys;
      }
    }
  }
  let validator: { ok: boolean; rows: number; authoredValid: number };
  let candidates: PinnedCandidate[];
  let calendar: CalendarFacts;
  let source: SourceMedia;
  if (spec.name === "september") {
    calendar = calendarFacts(o.exportRoot);
    source = await loadSourceMedia(o.mediaRoot);
    const sep = await septemberCandidates(o.exportRoot, source.index, baselineSources);
    candidates = sep.candidates;
    validator = { ok: true, rows: sep.rows, authoredValid: sep.authoredValid };
  } else {
    const cfg = monthConfig(o.monthName);
    const report = validateMonth(cfg, loadMonthInput(cfg, o.exportRoot), { kind: "full" });
    if (!report.ok) refuse("month_invalid", report.issues.slice(0, 8).join(" "));
    calendar = calendarFacts(o.exportRoot);
    source = await loadSourceMedia(o.mediaRoot);
    const files = [...readMonthFiles(cfg, o.exportRoot).entries()]
      .flatMap(([name, text]) => {
        const m = /^(\d{4}-\d{2}-\d{2})\/(PS|MS|GS)\.json$/.exec(name);
        return m && typeof text === "string" ? [{ slot: `${m[1]}/${m[2]}`, date: m[1]!, grade: m[2]!, text }] : [];
      })
      .sort((a, b) => (a.slot < b.slot ? -1 : 1));
    try {
      candidates = await pinCandidates(files, source.index);
    } catch (e) {
      return refuse("pinning_failed", e instanceof Error ? e.message.slice(0, 200) : "unknown");
    }
    validator = { ok: report.ok, rows: report.rows, authoredValid: report.counts.authored_valid };
  }
  if (candidates.length !== validator.rows) refuse("month_incomplete", `${candidates.length} of ${validator.rows}`);
  const keyPrefix = `pilot.${spec.name}`;
  if (o.firstRelease) {
    const hit = firstReleaseConflicts(candidates.map((c) => candidateKey(c, keyPrefix)), o.ledger);
    if (hit.length > 0) refuse("first_release_conflict", `ledger already pins ${hit[0]} (+${hit.length - 1})`);
  }
  // Phase 07-D (TD-23): a ledger holding only part of the month's keys would re-emit the others at version 1.
  if (!o.firstRelease) {
    const ci = ledgerCoverageIssues(candidates.map((c) => candidateKey(c, keyPrefix)), o.ledger, newKeys);
    if (ci.length > 0) refuse("ledger_partial", ci.slice(0, 12).join(" "));
  }
  const resumeAllowed = baselineFlag ? new Set(PILOT_GRADES.map((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g))) : undefined;
  const assembled = await assemblePackage({ month: spec.month, keyPrefix, candidates, source, calendar, ledger: o.ledger, prior: o.prior, resumeAllowed });
  if (baselineFlag) {
    const pi = baselineEditionPackageIssues(assembled.editions);
    if (pi.length > 0) refuse("baseline_edition_mismatch", pi.slice(0, 8).join(" "));
  } else if (correctionEdition !== null) {
    const pi = baselineCorrectionPackageIssues(assembled.editions, correctionKeys, o.ledger);
    if (pi.length > 0) refuse("baseline_edition_mismatch", pi.slice(0, 8).join(" "));
  } else if (spec.name === "september") {
    const ri = baselineRegressionIssues(assembled.editions);
    if (ri.length > 0) refuse("baseline_edition_regression", ri.join(" "));
    const ci = baselineChangeIssues(assembled.editions);
    if (ci.length > 0) refuse("baseline_edition_changed", `${ci.join(" ")}: an ordinary build never changes a 2026-09-03 baseline (re-pin differs from the ledger; stop and review)`);
  }
  const inputs: ReleaseInputs = {
    month: spec.month,
    monthName: spec.name,
    contentCommit: o.contentCommit,
    contentTree: o.contentTree,
    mediaRootManifestSha256: sha256(source.manifestBytes),
    foundationsSha256: calendar.foundationsSha256,
    ledgerSha256: o.ledgerSha256,
    priorManifests: [...new Set(o.prior.map((p) => p.sha256))].sort(),
    firstRelease: o.firstRelease,
    builder: o.builder,
    monthValidator: validator,
    ...(baselineFlag ? { baselineEdition: 2 } : {}),
    ...(correctionEdition !== null
      ? {
          baselineEdition: correctionEdition,
          baselineCorrections: assembled.editions.map((e) => {
            const grade = PILOT_GRADES.find((g) => baselineKey(SEPTEMBER_BASELINE[g].source, g) === e.lessonKey)!;
            const src = baselineSources[grade];
            return { lessonKey: e.lessonKey, grade, edition: correctionEdition, versionNo: e.versionNo, supersedesVersionNo: e.supersedes!.versionNo, contentPin: e.contentPin, source: src.source, sourceSha256: src.sourceSha256! };
          }),
        }
      : {}),
    ...(o.firstRelease
      ? {}
      : { history: { releaseManifests: [...new Set(releases.map((r) => r.sha256))].sort(), unpublishedReleases: [...new Set(unpublished)].sort(), newKeys: [...new Set(newKeys)].sort() } }),
  };
  const written = await writePackage(o.out, assembled, inputs, o.ledger);
  return { ...written, editions: assembled.editions.length, corrections: assembled.editions.filter((e) => e.supersedes).length, unchanged: assembled.unchanged.length, assets: assembled.media.length };
}
