/**
 * Phase 09-A.2 (RELEASE TASK 2): the production package builder, PILOT-SUBSET mode (cli.ts `build-pilot`). OFFLINE.
 *
 * Builds the canonical production package (same format, same assemble / write / self-verify path as a month build:
 * lib.ts assemblePackage + writePackage) for a SUBSET of the September pilot lessons: exactly the lessons the frozen
 * release audio gate marks audioEligible, optionally narrowed by an explicit --only list (a non-eligible or unknown slot
 * in --only is refused, never dropped silently). Everything is bound to the freeze:
 *
 *   - the frozen pilot manifest (teka-v2-p09a1-pilot-manifest/1): its sha256 must be the gate's lessonSourceSha256;
 *     each slot's lessonKey and the sha256 of its approved document (`intended.contentSha256`);
 *   - the approved documents: each selected slot's document is the path named by the freeze's source-overrides
 *     (`--source <slot>=<repo path>` lines; several files allowed, a slot named twice with two paths is refused), READ
 *     FROM THE EXPORTED COMMIT (--rev, git archive), never from the working tree, and its raw bytes must hash to the
 *     manifest's `intended.contentSha256` (document_mismatch);
 *   - the audio gate + acceptance state (release-lib readAudioGate, the operator's own check): every pinned lesson's
 *     audio (ref + sha256) must equal its gate list exactly, each file in HUMAN_ACCEPTED / AUTO_ACCEPTED /
 *     OWNER_POLICY_ACCEPTED in the CURRENT state; after writing, the package is re-loaded and verifyAudioBinding runs on it;
 *   - optionally the freeze's FREEZE.SHA256SUMS (--freeze-sums): every input inside the freeze folder (gate, state,
 *     manifest, overrides) must be listed there with the same sha256.
 *
 * Media: a private derived media root (temporary directory, APFS clones, removed afterwards) holding exactly the assets
 * the selected documents use: entries of the reviewed base root (--media-root) and, for gate audio the base root does
 * not hold, the frozen bytes the pilot manifest lists (files[]: path, text, duration), re-hashed. A gate ref the base
 * root binds to OTHER bytes is refused (audio_ref_conflict). Pinning, legacy / historical ambiguous refs, append-only
 * media (media_rebind against the prior store) and loadPackage self-verification are the month build's own.
 *
 * Release metadata (release-manifest.json inputs.pilotRelease): pilot manifest, overrides, gate, acceptance state,
 * policy, freeze sums, base root and derived root digests, every document (slot, key, path, sha256), the selection
 * (eligible, --only, excluded by the gate, left out unchanged). The package's media manifest digest is in `package`.
 * Excluded lessons are simply absent: no placeholder, no route, nothing written for them.
 *
 * First release: --first-release (no prior store). Later (corrections, rollbacks, more lessons): --prior-store + --ledger,
 * same history rules as a month build (releaseHistoryIssues, ledgerCoverageIssues for the selected keys, --new-key).
 * A changed approved document becomes version N+1 superseding N (resume closed); an unchanged one is left out; a
 * rollback is the earlier document built again (new version, earlier content). Never connects to a database, never signs.
 */
import { constants as FSC, copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { canonicalJson } from "../../../src/server/v2/application/importer";
import { PILOT_AUDIO_MIME, PILOT_ILLUSTRATION_MIME, PILOT_MEDIA_ELIGIBILITY, PILOT_MEDIA_SCHEMA } from "../../../src/server/v2/pilot/media";
import type { PILOT_GRADES } from "../../../src/shared/contracts/v2/pilot-transport";
import { parseCandidate, pinLesson, type MediaRequest, type PinnedCandidate } from "../media-history";
import { loadPackage, readAudioGate, verifyAudioBinding, type AudioGateFiles } from "../release-lib";
import { SEPTEMBER_BASELINE } from "../september";
import {
  assemblePackage,
  BuildRefused,
  baselineKey,
  calendarFacts,
  firstReleaseConflicts,
  ledgerCoverageIssues,
  loadSourceMedia,
  refsOf,
  refuse,
  releaseHistoryIssues,
  sha256,
  SEPTEMBER_BASELINE_DATE,
  SEPTEMBER_MONTH,
  uniqueReleases,
  writePackage,
  type BuilderProvenance,
  type LedgerEntry,
  type PriorManifest,
  type ReleaseHistoryEntry,
  type ReleaseInputs,
} from "./lib";

export const PILOT_MANIFEST_SCHEMA = "teka-v2-p09a1-pilot-manifest/1";
const KEY_PREFIX = "pilot.september";
const SLOT_RE = /^(2026-09-\d{2})-(PS|MS|GS)$/;
const REPO_PATH_RE = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._/-]{3,200}\.json$/;
const EXT_MIME: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(PILOT_AUDIO_MIME).map(([m, e]) => [e, m]));
const MIME_EXT: Readonly<Record<string, string>> = { ...PILOT_ILLUSTRATION_MIME, ...PILOT_AUDIO_MIME };
/** File name of a root entry: <sha256>.<ext of its mime>. */
const fileOf = (a: Record<string, unknown>): string => {
  const ext = MIME_EXT[a.mime as string];
  if (!ext) return refuse("media_root_invalid", `${a.mediaId as string}: mime`);
  return `${a.sha256 as string}.${ext}`;
};

type ManifestSlot = { slot: string; date: string; grade: string; lessonKey: string; intended: { contentSha256: string } };
type ManifestFile = { sha256: string; file: string; text: string; durationS: number };

/** `--source <slot>=<repo path>` lines (the freeze's source-overrides.txt format); blank lines and # comments ignored. */
export function parseSourceOverrides(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^--source\s+(\S+)=(\S+)$/.exec(line);
    if (!m || !SLOT_RE.test(m[1]!) || !REPO_PATH_RE.test(m[2]!)) return refuse("sources_invalid", `line ${i + 1}`);
    if (out.has(m[1]!) && out.get(m[1]!) !== m[2]) return refuse("source_conflict", m[1]);
    out.set(m[1]!, m[2]!);
  }
  return out;
}

/** Merges several source files; a slot named with two different paths is refused. */
export function mergeSources(maps: readonly Map<string, string>[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of maps)
    for (const [k, v] of m) {
      if (out.has(k) && out.get(k) !== v) refuse("source_conflict", k);
      out.set(k, v);
    }
  return out;
}

/** `<sha256>  <path>` lines; paths relative to the sums file's folder ("./x" or "x"). */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line);
    if (!m) return refuse("freeze_sums_invalid", "line");
    out.set(path.normalize(m[2]!.replace(/^\.\//, "")), m[1]!);
  }
  return out;
}

function parsePilotManifest(bytes: Buffer): { slots: ManifestSlot[]; files: Map<string, ManifestFile> } {
  let raw: { schema?: unknown; slots?: unknown; files?: unknown };
  try {
    raw = JSON.parse(bytes.toString("utf8")) as typeof raw;
  } catch {
    return refuse("pilot_manifest_invalid", "json");
  }
  if (raw?.schema !== PILOT_MANIFEST_SCHEMA || !Array.isArray(raw.slots) || !Array.isArray(raw.files)) return refuse("pilot_manifest_invalid", "schema");
  const hex = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  const slots = (raw.slots as Record<string, unknown>[]).map((s) => {
    const m = typeof s?.slot === "string" ? SLOT_RE.exec(s.slot) : null;
    const i = s?.intended as { contentSha256?: unknown } | undefined;
    if (!m || s.date !== m[1] || s.grade !== m[2] || typeof s.lessonKey !== "string" || !hex(i?.contentSha256)) return refuse("pilot_manifest_invalid", "slot");
    return { slot: s.slot as string, date: m[1]!, grade: m[2]!, lessonKey: s.lessonKey, intended: { contentSha256: i!.contentSha256 as string } };
  });
  if (new Set(slots.map((s) => s.slot)).size !== slots.length) refuse("pilot_manifest_invalid", "duplicate slot");
  const files = new Map<string, ManifestFile>();
  for (const f of raw.files as Record<string, unknown>[]) {
    if (!hex(f?.sha256) || typeof f.file !== "string" || typeof f.text !== "string" || typeof f.durationS !== "number") return refuse("pilot_manifest_invalid", "file");
    files.set(f.sha256 as string, { sha256: f.sha256 as string, file: f.file, text: f.text, durationS: f.durationS });
  }
  return { slots, files };
}

export type PilotBuildOptions = {
  /** Root of the exported tree of `contentCommit` (content/v2 + every source path). */
  exportRoot: string;
  contentCommit: string;
  /** Absolute path of the frozen pilot manifest. */
  pilotManifest: string;
  /** Absolute paths of source-override files (the freeze's, plus any committed base sources). */
  sourceFiles: readonly string[];
  audio: AudioGateFiles;
  freezeSums?: string;
  /** 2.6 (TD-86, Phase 10-A): MAJOR.MINOR floor of the audio acceptance policy; a gate of a lower policy is refused. */
  minAudioPolicy?: string;
  only?: readonly string[];
  /** Reviewed base media root (teka-v2-pilot-media/1). */
  mediaRoot: string;
  ledger: readonly LedgerEntry[];
  ledgerSha256: string | null;
  prior: readonly PriorManifest[];
  releases?: readonly ReleaseHistoryEntry[];
  unpublishedReleases?: readonly string[];
  newKeys?: readonly string[];
  firstRelease: boolean;
  builder: BuilderProvenance;
  out: string;
};

/**
 * The freeze binding: `required` (gate, state, pilot manifest) must be inside the sums file's folder and listed there with
 * the same digest; `optional` files (source overrides) are checked when they are inside that folder (the committed base
 * sources live in the repository and are bound by the commit instead).
 */
function checkFreezeSums(sumsFile: string, required: readonly string[], optional: readonly string[]): { sha256: string; checked: string[] } {
  const bytes = readFileSync(sumsFile);
  const sums = parseSums(bytes.toString("utf8"));
  const dir = realpathSync(path.dirname(sumsFile));
  const checked: string[] = [];
  for (const f of [...required, ...optional]) {
    const real = realpathSync(f);
    const rel = path.relative(dir, real);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      if (required.includes(f)) refuse("freeze_mismatch", `${path.basename(f)}: not inside the folder of the freeze sums`);
      continue;
    }
    const want = sums.get(path.normalize(rel));
    if (want === undefined) refuse("freeze_mismatch", `${rel}: not listed in the freeze sums`);
    if (sha256(readFileSync(real)) !== want) refuse("freeze_mismatch", `${rel}: sha256 differs from the freeze sums`);
    checked.push(rel);
  }
  return { sha256: sha256(bytes), checked: checked.sort() };
}

export async function buildPilotRelease(o: PilotBuildOptions) {
  // History rules: the month build's own (lib.ts buildMonth).
  if (o.prior.length === 0 && !o.firstRelease) refuse("prior_required", "--prior-store + --ledger, or --first-release");
  if (o.prior.length > 0 && o.firstRelease) refuse("first_release_conflict", "--first-release with earlier manifests");
  if (!o.firstRelease && (o.ledgerSha256 === null || o.ledger.length === 0)) refuse("ledger_required", "--ledger <pins.json> of the published editions");
  const releases = uniqueReleases(o.releases ?? []);
  const unpublished = o.unpublishedReleases ?? [];
  const newKeys = o.newKeys ?? [];
  if (o.firstRelease && (releases.length > 0 || unpublished.length > 0 || newKeys.length > 0)) refuse("first_release_conflict", "--release-manifest / --unpublished-release / --new-key with --first-release");
  if (!o.firstRelease) {
    const hi = releaseHistoryIssues({ ledger: o.ledger, prior: o.prior, releases, unpublishedReleases: unpublished });
    if (hi) refuse(hi.code, hi.detail);
  }

  // Freeze binding: manifest <- gate (lessonSourceSha256) <- state; optional FREEZE.SHA256SUMS.
  const manifestBytes = readFileSync(o.pilotManifest);
  const manifestSha256 = sha256(manifestBytes);
  const manifest = parsePilotManifest(manifestBytes);
  const gate = readAudioGate(o.audio);
  if (gate.lessonSourceSha256 !== manifestSha256) refuse("audio_gate_mismatch", "the gate was computed from another pilot manifest (lessonSourceSha256)");
  if (o.minAudioPolicy !== undefined) {
    const mm = /^(\d+)\.(\d+)$/.exec(o.minAudioPolicy);
    const mp = /^teka-audio-acceptance\/(\d+)\.(\d+)\./.exec(String(gate.policy ?? ""));
    if (!mm) refuse("usage", "--min-audio-policy must be MAJOR.MINOR");
    if (!mp || Number(mp[1]) < Number(mm![1]) || (Number(mp[1]) === Number(mm![1]) && Number(mp[2]) < Number(mm![2])))
      refuse("audio_policy_below_floor", `gate policy ${String(gate.policy)} below --min-audio-policy ${o.minAudioPolicy}`);
  }
  const freeze = o.freezeSums ? checkFreezeSums(o.freezeSums, [o.audio.gate, o.audio.state, o.pilotManifest], o.sourceFiles) : null;
  const sourceDigests = o.sourceFiles.map((f) => ({ file: path.basename(f), sha256: sha256(readFileSync(f)) }));
  const sources = mergeSources(o.sourceFiles.map((f) => parseSourceOverrides(readFileSync(f, "utf8"))));

  // Selection: audio-eligible slots, narrowed by --only (refused when it names an unknown or non-eligible slot).
  const bySlot = new Map(manifest.slots.map((s) => [s.slot, s] as const));
  const eligible = manifest.slots.filter((s) => gate.lessons.get(s.lessonKey)?.audioEligible === true).map((s) => s.slot);
  const excluded = manifest.slots.map((s) => s.slot).filter((s) => !eligible.includes(s));
  const only = o.only && o.only.length > 0 ? [...new Set(o.only)].sort() : null;
  if (only) {
    const unknown = only.filter((s) => !bySlot.has(s));
    if (unknown.length > 0) refuse("only_unknown", unknown.join(" "));
    const bad = only.filter((s) => !eligible.includes(s));
    if (bad.length > 0) refuse("only_not_eligible", `${bad.join(" ")}: not audio-eligible in the gate`);
  }
  const selected = (only ?? eligible).slice().sort();
  if (selected.length === 0) refuse("nothing_eligible", "the gate marks no lesson audio-eligible");

  // Approved documents, from the exported commit, byte-bound to the manifest.
  type Doc = { slot: ManifestSlot; source: string; sourceSha256: string; lesson: unknown; requests: MediaRequest[] | null; lessonId: string };
  const docs: Doc[] = [];
  for (const id of selected) {
    const s = bySlot.get(id)!;
    const rel = sources.get(id);
    if (!rel) return refuse("source_missing", `${id}: no --source line names its approved document`);
    const file = path.join(o.exportRoot, rel);
    let st;
    try {
      st = lstatSync(file);
    } catch {
      return refuse("document_missing", `${id}: ${rel} not in the exported commit`);
    }
    if (!st.isFile()) refuse("document_missing", `${id}: not a regular file`);
    const bytes = readFileSync(file);
    const digest = sha256(bytes);
    if (digest !== s.intended.contentSha256) refuse("document_mismatch", `${id}: ${rel} sha256 differs from the frozen pilot manifest`);
    const raw = JSON.parse(bytes.toString("utf8")) as { schema?: unknown; grade?: unknown; plannedDate?: unknown; lesson?: unknown };
    let key: string;
    let doc: Doc;
    if (raw.schema !== undefined) {
      const c = parseCandidate(bytes.toString("utf8"));
      if (c.fixture.grade !== s.grade || c.fixture.plannedDate !== s.date) refuse("document_mismatch", `${id}: grade or date`);
      key = `${KEY_PREFIX}.${c.lessonId}`;
      doc = { slot: s, source: rel, sourceSha256: digest, lesson: c.fixture.lesson, requests: c.media.requests, lessonId: c.lessonId };
    } else {
      // A 2026-09-03 baseline document (fixture format): historical key pilot.<grade>.<slug>.
      if (raw.grade !== s.grade || raw.plannedDate !== s.date || s.date !== SEPTEMBER_BASELINE_DATE) refuse("document_mismatch", `${id}: grade or date`);
      const g = s.grade as (typeof PILOT_GRADES)[number];
      key = baselineKey(SEPTEMBER_BASELINE[g].source, g);
      doc = { slot: s, source: rel, sourceSha256: digest, lesson: raw.lesson, requests: null, lessonId: SEPTEMBER_BASELINE[g].lessonId };
    }
    if (key !== s.lessonKey) refuse("lesson_key_mismatch", `${id}: document key ${key}, manifest ${s.lessonKey}`);
    docs.push(doc);
  }

  // Private derived media root: exactly the assets the selected documents use.
  const base = await loadSourceMedia(o.mediaRoot);
  const baseRaw = JSON.parse(base.manifestBytes.toString("utf8")) as { assets: Record<string, unknown>[] };
  const baseByRef = new Map<string, Record<string, unknown>>(baseRaw.assets.map((a) => [`${a.mediaId as string}@${a.version as number}`, a] as const));
  const baseBySha = new Map(baseRaw.assets.map((a) => [a.sha256 as string, a] as const));
  const work = mkdtempSync(path.join(tmpdir(), "teka-p09a2-pilot-root-"));
  try {
    const assets = new Map<string, Record<string, unknown>>();
    const copies = new Map<string, string>(); // file name -> source path
    for (const d of docs) {
      const gateAudio = new Map((gate.lessons.get(d.slot.lessonKey)?.audio ?? []).map((a) => [a.ref, a.sha256] as const));
      for (const ref of new Set([...refsOf(d.lesson), ...(d.requests ?? []).map((r) => `${r.mediaId}@${r.version}`)])) {
        if (assets.has(ref)) continue;
        const want = gateAudio.get(ref);
        const b = baseByRef.get(ref);
        if (want !== undefined) {
          if (b && b.sha256 !== want) refuse("audio_ref_conflict", `${d.slot.slot}: ${ref} names other bytes in the base media root`);
          if (b) {
            assets.set(ref, b);
            copies.set(fileOf(b), path.join(base.dir, fileOf(b)));
            continue;
          }
          const f = manifest.files.get(want);
          if (!f || !existsSync(f.file)) return refuse("audio_bytes_missing", `${d.slot.slot}: ${ref}`);
          const bytes = readFileSync(f.file);
          if (sha256(bytes) !== want) refuse("audio_bytes_mismatch", `${d.slot.slot}: ${ref}`);
          const ext = path.extname(f.file).slice(1);
          const mime = EXT_MIME[ext];
          if (!mime) return refuse("audio_bytes_mismatch", `${d.slot.slot}: ${ref} extension`);
          const alias = baseBySha.get(want);
          const [mediaId, version] = ref.split("@") as [string, string];
          assets.set(ref, {
            mediaId,
            version: Number(version),
            kind: "audio",
            mime,
            sha256: want,
            bytes: bytes.length,
            releaseEligibility: PILOT_MEDIA_ELIGIBILITY,
            transcriptFr: alias?.transcriptFr ?? f.text,
            durationMs: alias?.durationMs ?? Math.round(f.durationS * 1000),
          });
          copies.set(`${want}.${ext}`, f.file);
          continue;
        }
        if (!b) return refuse("media_unresolved", `${d.slot.slot}: ${ref} not in the base media root`);
        assets.set(ref, b);
        copies.set(fileOf(b), path.join(base.dir, fileOf(b)));
      }
    }
    for (const [name, from] of copies) copyFileSync(from, path.join(work, name), FSC.COPYFILE_EXCL | FSC.COPYFILE_FICLONE);
    const derived = { schema: PILOT_MEDIA_SCHEMA, assets: [...assets.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, a]) => a) };
    writeFileSync(path.join(work, "manifest.json"), canonicalJson(derived));
    const source = await loadSourceMedia(work);

    // Pin (the publish tools' own pinning), then the gate check on every pinned lesson.
    const latest = new Set(o.ledger.map((p) => p.lessonKey));
    const verified = new Set<string>();
    const candidates: PinnedCandidate[] = [];
    for (const d of docs) {
      const requests =
        d.requests ??
        [...refsOf(d.lesson)].sort().map((k): MediaRequest => {
          const e = source.index.byRef.get(k);
          if (!e) return refuse("pinning_failed", `${d.slot.slot}:media_not_in_manifest:${k}`);
          return e.kind === "audio" ? { mediaId: e.mediaId, version: e.version, kind: e.kind, transcriptFr: e.transcriptFr } : { mediaId: e.mediaId, version: e.version, kind: e.kind, altFr: e.altFr };
        });
      let content;
      try {
        content = await pinLesson(d.slot.slot, d.lesson, requests, source.index, verified);
      } catch (e) {
        if (e instanceof BuildRefused) throw e;
        return refuse("pinning_failed", e instanceof Error ? e.message.slice(0, 200) : "unknown");
      }
      gate.check(d.slot.slot, d.slot.lessonKey, content, latest.has(d.slot.lessonKey));
      candidates.push({ slot: `${d.slot.date}/${d.slot.grade}`, date: d.slot.date, grade: d.slot.grade, lessonId: d.lessonId, lessonKey: d.slot.lessonKey, content });
    }
    const keys = candidates.map((c) => c.lessonKey!);
    if (o.firstRelease) {
      const hit = firstReleaseConflicts(keys, o.ledger);
      if (hit.length > 0) refuse("first_release_conflict", `ledger already pins ${hit[0]} (+${hit.length - 1})`);
    } else {
      const ci = ledgerCoverageIssues(keys, o.ledger, newKeys);
      if (ci.length > 0) refuse("ledger_partial", ci.slice(0, 12).join(" "));
    }
    const calendar = calendarFacts(o.exportRoot);
    const assembled = await assemblePackage({ month: SEPTEMBER_MONTH, keyPrefix: KEY_PREFIX, candidates, source, calendar, ledger: o.ledger, prior: o.prior });
    const inputs: ReleaseInputs & { pilotRelease: unknown } = {
      month: SEPTEMBER_MONTH,
      monthName: "september",
      contentCommit: o.contentCommit,
      contentTree: null,
      mediaRootManifestSha256: sha256(source.manifestBytes),
      foundationsSha256: calendar.foundationsSha256,
      ledgerSha256: o.ledgerSha256,
      priorManifests: [...new Set(o.prior.map((p) => p.sha256))].sort(),
      firstRelease: o.firstRelease,
      builder: o.builder,
      // A subset is not a month: the month validator does not apply. Each document is validated by assemblePackage
      // (pilotLesson, normal form, calendar, media) and loadPackage; recorded as such in pilotRelease.validation.
      // REVIEW-FINAL-09A2 MINOR 5: the month validator does not run on a subset; each document is validated by
      // assemblePackage and the written package by loadPackage + verifyAudioBinding.
      monthValidator: { ran: false, reason: "pilot-subset: month validator not applicable; documents validated by assemblePackage/loadPackage", rows: candidates.length },
      ...(o.firstRelease ? {} : { history: { releaseManifests: [...new Set(releases.map((r) => r.sha256))].sort(), unpublishedReleases: [...new Set(unpublished)].sort(), newKeys: [...new Set(newKeys)].sort() } }),
      pilotRelease: {
        mode: "pilot-subset",
        validation: "per document: approved-document sha256 = frozen manifest; pilotLesson + normal form + calendar + media (assemblePackage); audio gate (readAudioGate.check, then verifyAudioBinding on the written package); loadPackage. The month validator does not apply to a subset.",
        pilotManifestSha256: manifestSha256,
        sourceOverrides: sourceDigests,
        audioGateSha256: gate.gateSha256,
        acceptanceStateSha256: gate.acceptanceStateSha256,
        audioPolicy: gate.policy,
        freezeSumsSha256: freeze?.sha256 ?? null,
        freezeSumsChecked: freeze?.checked ?? [],
        baseMediaRootManifestSha256: sha256(base.manifestBytes),
        derivedMediaRootManifestSha256: sha256(source.manifestBytes),
        selection: { eligible, only, selected, excludedByGate: excluded, leftOutUnchanged: assembled.unchanged },
        documents: docs.map((d) => ({ slot: d.slot.slot, lessonKey: d.slot.lessonKey, source: d.source, sha256: d.sourceSha256 })),
      },
    };
    const written = await writePackage(o.out, assembled, inputs, o.ledger);
    // Self-check with the operator's own binding on the written package (a mismatch removes the output).
    try {
      const pkg = await loadPackage(o.out);
      verifyAudioBinding(pkg, o.audio);
    } catch (e) {
      rmSync(o.out, { recursive: true, force: true });
      throw e;
    }
    return {
      ...written,
      audioGateSha256: gate.gateSha256,
      acceptanceStateSha256: gate.acceptanceStateSha256,
      pilotManifestSha256: manifestSha256,
      editions: assembled.editions.length,
      corrections: assembled.editions.filter((e) => e.supersedes).length,
      unchanged: assembled.unchanged.length,
      assets: assembled.media.length,
      selected: selected.length,
      excludedByGate: excluded,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
