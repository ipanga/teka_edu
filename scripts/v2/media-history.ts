/**
 * TEKA-V2-P07A media history (LOCAL FIXTURE / VERIFICATION ONLY; docs/v2-phase07a/MEDIA-HISTORY.md).
 *
 * Two pure building blocks, used by the offline Q1 analysis (docs/v2-phase07a/scripts/affected-editions.ts), the
 * integration regression (tests/integration/v2-media-history.test.ts) and the CLI scripts/v2/media-history-check.ts:
 *
 * 1. Month candidates at a Git revision, pinned to one manifest the way the publish tool pins them
 *    (docs/v2-december/tools/publish-december.mjs pinAll: exact mediaId@version, kind, French text, bytes verified).
 * 2. checkEditionMedia: for every edition that was ever published, does its PINNED media resolve, with the SERVER's own
 *    rule, in the manifests a server would serve? Resolution is the app's: pilotMediaIndexFor (fixture store: the
 *    manifest in which every use resolves, independent of the listing order) or the edition's approved manifest (canonical store), and every
 *    pinned digest is re-read and SHA-256-verified with readPilotMediaFile. Nothing here writes anything.
 *
 * No path, cookie or child data is ever put in a report: editions are named by date, grade, lesson key and version.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pinPilotLesson, type UnpinnedPilotLesson } from "../../src/server/v2/pilot/authoring";
import { buildPilotMediaIndex, pilotMediaClosestIssues, pilotMediaIndexFor, pilotMediaIssues, readPilotMediaFile, type PilotMediaIndex } from "../../src/server/v2/pilot/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "../../src/shared/contracts/v2/pilot";
import { monthCandidate } from "./month";
import { SEPTEMBER_CANDIDATE_SCHEMA, septemberCandidate } from "./september";

/* ------------------------------------------------------------------ candidates */

/** `lessonKey` set only when the key does not follow `<prefix>.<lessonId>` (the three September baseline pilots). */
export type PinnedCandidate = { slot: string; date: string; grade: string; lessonId: string; content: PilotLesson; lessonKey?: string };

/** A media request as both candidate schemas carry it (month and September). */
export type MediaRequest = { mediaId: string; version: number; kind: string; transcriptFr?: string; altFr?: string };

/** A month candidate (teka-v2-month-candidate/1) or a September candidate (teka-v2-september-candidate/1): same shape. */
export function parseCandidate(text: string) {
  const raw = JSON.parse(text) as { schema?: unknown };
  return raw?.schema === SEPTEMBER_CANDIDATE_SCHEMA ? septemberCandidate.parse(raw) : monthCandidate.parse(raw);
}

/**
 * Pins one unpinned lesson to `index` exactly as the publish tools do: every requested mediaId@version must be in the
 * manifest with the same kind and French text and verified bytes; the pinned lesson must resolve (pilotMediaIssues).
 * `verified` caches byte checks across calls. Throws with slot and media id only.
 */
export async function pinLesson(slot: string, lesson: unknown, requests: readonly MediaRequest[], index: PilotMediaIndex, verified: Set<string>): Promise<PilotLesson> {
  const pins: Record<string, string> = {};
  for (const r of requests) {
    const key = `${r.mediaId}@${r.version}`;
    const e = index.byRef.get(key);
    if (!e || e.kind !== r.kind) throw new Error(`${slot}:media_not_in_manifest:${key}`);
    const sameText = e.kind === "audio" && r.kind === "audio" ? e.transcriptFr === r.transcriptFr : e.kind === "illustration" && r.kind === "illustration" && e.altFr === r.altFr;
    if (!sameText) throw new Error(`${slot}:media_text_mismatch:${key}`);
    if (!verified.has(e.sha256)) {
      if (!(await readPilotMediaFile(index, e.sha256)).ok) throw new Error(`${slot}:media_bytes_unverified:${key}`);
      verified.add(e.sha256);
    }
    pins[key] = e.sha256;
  }
  // pinPilotLesson re-validates the pinned result with pilotLesson.parse (the publish tool passes the same value).
  const content = pinPilotLesson(lesson as UnpinnedPilotLesson, pins);
  const issues = pilotMediaIssues(content, index);
  if (issues.length > 0) throw new Error(`${slot}:media:${issues.slice(0, 5).join(",")}`);
  return content;
}

const SLOT_FILE = /^content\/v2\/([a-z]+)\/(20[0-9]{2}-[0-9]{2}-[0-9]{2})\/(PS|MS|GS)\.json$/;
const REV = /^[0-9a-f]{7,40}$|^HEAD$/;

/** The month's lesson candidate files at a Git revision (or the working tree when `rev` is null), sorted by slot. */
export function monthCandidateFiles(repo: string, month: string, rev: string | null): { slot: string; date: string; grade: string; text: string }[] {
  if (!/^[a-z]{3,12}$/.test(month)) throw new Error("month: lower-case name expected");
  if (rev !== null && !REV.test(rev)) throw new Error("rev: a commit id or HEAD expected");
  const names =
    rev === null
      ? execFileSync("git", ["-C", repo, "ls-files", `content/v2/${month}`], { encoding: "utf8" })
      : execFileSync("git", ["-C", repo, "ls-tree", "-r", "--name-only", rev, `content/v2/${month}`], { encoding: "utf8" });
  const out: { slot: string; date: string; grade: string; text: string }[] = [];
  for (const name of names.split("\n").filter(Boolean)) {
    const m = SLOT_FILE.exec(name);
    if (!m || m[1] !== month) continue;
    const text = rev === null ? readFileSync(path.join(repo, name), "utf8") : execFileSync("git", ["-C", repo, "show", `${rev}:${name}`], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    out.push({ slot: `${m[2]}/${m[3]}`, date: m[2]!, grade: m[3]!, text });
  }
  return out.sort((a, b) => a.slot.localeCompare(b.slot));
}

/**
 * Pins every candidate to `index` exactly as the publish tool does; throws (message: slot and media id only) when a
 * requested mediaId@version is absent, of another kind or text, or its bytes do not verify, or the lesson's media do
 * not resolve afterwards (pilotMediaIssues).
 */
export async function pinCandidates(files: readonly { slot: string; date: string; grade: string; text: string }[], index: PilotMediaIndex): Promise<PinnedCandidate[]> {
  const verified = new Set<string>();
  const out: PinnedCandidate[] = [];
  for (const f of files) {
    const c = parseCandidate(f.text);
    if (c.fixture.grade !== f.grade || c.fixture.plannedDate !== f.date) throw new Error(`${f.slot}:row_mismatch`);
    const content = await pinLesson(f.slot, c.fixture.lesson, c.media.requests, index, verified);
    out.push({ slot: f.slot, date: f.date, grade: f.grade, lessonId: c.lessonId, content });
  }
  return out;
}

/** A manifest.json file loaded as the server's own index (same validation; bytes are verified per read). */
export async function indexOfManifest(manifestFile: string): Promise<PilotMediaIndex> {
  if (path.basename(manifestFile) !== "manifest.json") throw new Error("manifest: must be named manifest.json");
  return buildPilotMediaIndex(JSON.parse(readFileSync(manifestFile, "utf8")), path.dirname(manifestFile));
}

/* ------------------------------------------------------------------ edition check */

/** One edition as stored (content re-validated here; never trusted). */
export type EditionMediaRow = {
  id: string;
  lessonKey: string;
  versionNo: number;
  grade: string;
  date: string;
  content: unknown;
  /** False when the stored content no longer hashes to its recorded content_sha256 (never trusted then). */
  digestOk?: boolean;
  /** Lifecycle summary: visible now, superseded, withdrawn, ... (from edition_event / visible_edition). */
  state: string;
  /** Learner rows pinned to this edition (attempts), whatever their state. */
  attempts: number;
  /** Canonical store only: the approved manifest digest of this edition (edition_approval), or null. */
  approvedManifest?: string | null;
};

export type EditionMediaResult = {
  lessonKey: string;
  versionNo: number;
  grade: string;
  date: string;
  state: string;
  attempts: number;
  /**
   * Position of the chosen manifest in the ServedStore as passed in, or null. NOT a listing position of
   * TEKA_V2_PILOT_MEDIA_MANIFESTS: a store loaded by the app is in ascending manifest SHA-256 (order-free); a list built
   * by a caller keeps that caller's order. Use manifestSha256 to identify the manifest (review 07-B.1 A-3).
   */
  manifest: number | null;
  /** The chosen manifest's SHA-256: the order-free identifier (fixture store / canonical). */
  manifestSha256?: string | null;
  mediaUses: number;
  digestsVerified: number;
  issues: string[];
};

export type EditionMediaReport = {
  editions: number;
  resolved: number;
  unresolved: number;
  withAttempts: number;
  withAttemptsUnresolved: number;
  bytesChecked: number;
  results: EditionMediaResult[];
};

/**
 * The served manifests. Fixture store: every listed manifest (pilotMediaIndexFor picks, independently of the order,
 * the manifest that resolves a lesson entirely). Canonical store: `byDigest` gives the index of each approved digest (each
 * edition is resolved ONLY against its own approval, as family.ts / library.ts do).
 */
export type ServedStore = { mode: "fixture"; indexes: readonly PilotMediaIndex[] } | { mode: "canonical"; byDigest: ReadonlyMap<string, PilotMediaIndex> };

/**
 * For every edition: the server's own resolution (all-or-nothing) and a byte check of every pinned digest in the
 * chosen manifest. An edition that does not parse as pilotLesson is reported unresolved ("lesson_invalid").
 * Bytes of a digest are read once per manifest. Pure apart from reading the verified media files.
 */
export async function checkEditionMedia(rows: readonly EditionMediaRow[], store: ServedStore): Promise<EditionMediaReport> {
  const results: EditionMediaResult[] = [];
  const bytesOk = new Map<string, boolean>();
  const indexList = store.mode === "fixture" ? store.indexes : [...store.byDigest.values()];
  for (const row of rows) {
    const base = { lessonKey: row.lessonKey, versionNo: row.versionNo, grade: row.grade, date: row.date, state: row.state, attempts: row.attempts };
    const parsed = pilotLesson.safeParse(row.content);
    if (row.digestOk === false || !parsed.success) {
      results.push({ ...base, manifest: null, mediaUses: 0, digestsVerified: 0, issues: [row.digestOk === false ? "content_digest_mismatch" : "lesson_invalid"] });
      continue;
    }
    const lesson = parsed.data;
    const uses = pilotMediaUses(lesson);
    let idx: PilotMediaIndex | null;
    if (store.mode === "fixture") idx = pilotMediaIndexFor(lesson, store.indexes);
    else idx = row.approvedManifest ? (store.byDigest.get(row.approvedManifest) ?? null) : null;
    if (!idx) {
      const why =
        store.mode === "canonical"
          ? [row.approvedManifest ? "approved_manifest_not_served" : "no_approval"]
          : pilotMediaClosestIssues(lesson, store.indexes).slice(0, 8);
      results.push({ ...base, manifest: null, mediaUses: uses.length, digestsVerified: 0, issues: why });
      continue;
    }
    const issues: string[] = pilotMediaIssues(lesson, idx).slice(0, 8);
    let verified = 0;
    const at = indexList.indexOf(idx);
    for (const sha of new Set(uses.map((u) => u.ref.sha256))) {
      const k = `${at}:${sha}`;
      let ok = bytesOk.get(k);
      if (ok === undefined) {
        ok = (await readPilotMediaFile(idx, sha)).ok;
        bytesOk.set(k, ok);
      }
      if (ok) verified += 1;
      else issues.push(`bytes_unverified:${sha.slice(0, 12)}`);
    }
    results.push({ ...base, manifest: at, manifestSha256: idx.manifestSha256 ?? null, mediaUses: uses.length, digestsVerified: verified, issues });
  }
  const bad = results.filter((r) => r.issues.length > 0);
  return {
    editions: results.length,
    resolved: results.length - bad.length,
    unresolved: bad.length,
    withAttempts: results.filter((r) => r.attempts > 0).length,
    withAttemptsUnresolved: bad.filter((r) => r.attempts > 0).length,
    bytesChecked: bytesOk.size,
    results,
  };
}
