/**
 * V2 Phase 05-B operator library: canonical calendar import, package publication, invitations and switches for a
 * LOCAL REHEARSAL only. docs/v2-phase05b/publishing.md. Writes go through teka_migrator and the guards of 0024-0026;
 * nothing here uses a web session, disables a trigger or can target a production database.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { accessSync, closeSync, constants as FS, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { z } from "zod";
import { assertDisposableDatabaseName, assertLocalDatabaseUrl, type DatabaseTarget } from "../../src/server/config/local-guards";
import { PRODUCTION_DATABASE, refusedEnvironmentIssues, type SecretReader } from "../../src/server/config/production";
import { canonicalJson, importFoundationsDraftInTransaction, packageDigest, type V2ImportPackage } from "../../src/server/v2/application/importer";
import { assertDedicatedTarget, connectMigrator, ProductionDbError, readMigratorSettings } from "../db/production/production-db";
import {
  buildPilotMediaIndex,
  PILOT_MEDIA_ELIGIBILITY,
  PILOT_MEDIA_MANIFEST_MAX_BYTES,
  PILOT_MEDIA_STORE_MAX_MANIFESTS,
  PILOT_MEDIA_RELEASE_ELIGIBILITY,
  PILOT_MEDIA_RELEASE_SCHEMA,
  PILOT_MEDIA_SCHEMA,
  pilotMediaIssues,
  readPilotMediaFile,
} from "../../src/server/v2/pilot/media";
import { calendarDayOn, expandCalendar } from "../../src/server/v2/planning/calendar";
import { calendarConfig } from "../../src/shared/contracts/v2/calendar";
import { duplicatesOf, isoCivilDate, safeText, SHA256_RE, sha256Hex } from "../../src/shared/contracts/v2/common";
import { mediaRefKey } from "../../src/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "../../src/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_ACADEMIC_YEAR, PILOT_FIXTURE_CALENDAR_PROFILE_ID, PILOT_GRADES } from "../../src/shared/contracts/v2/pilot-transport";

export const PACKAGE_SCHEMA = "teka-v2-canonical-package/1";
export const APPROVAL_SCHEMA = "teka-v2-release-approval/1";
export const EXERCISE_ENV = "TEKA_V2_RELEASE_EXERCISE";
export const EXERCISE_VALUE = "local_rehearsal_only";
export const APPROVER_KEY_ENV = "TEKA_V2_APPROVER_KEY_SHA256";
export const MAX_HOUSEHOLDS = 5;
export const TIME_ZONES = ["Africa/Kinshasa", "Africa/Lubumbashi"] as const;
const PACKAGE_MAX_BYTES = 4 * 1024 * 1024;
const TEMPLATE_REF = "teka-v2-pilot-player/1";
const SCHEMA_REF = "teka-v2-pilot/1";

export class ReleaseRefused extends Error {
  constructor(
    readonly code: string,
    /** Record keys and check names only: never a URL, a household or file content. */
    readonly detail: string = "",
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ReleaseRefused";
  }
}

function refuse(code: string, detail?: string): never {
  throw new ReleaseRefused(code, detail);
}

export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export const digestOf = (v: unknown) => sha256(canonicalJson(v));

/* ------------------------------------------------------------------ files */

/** A plain file name directly inside `dir`: regular, not a symlink, bounded. */
export function readBundleFile(dir: string, name: string, max: number): Buffer {
  if (name !== path.basename(name) || name === "" || name === "." || name === ".." || name.includes("\0")) refuse("unsafe_path");
  let fd: number | undefined;
  try {
    const full = path.join(realpathSync(dir), name);
    const before = lstatSync(full);
    if (!before.isFile() || before.size > max) refuse("unsafe_path", name);
    fd = openSync(full, FS.O_RDONLY | FS.O_NOFOLLOW);
    const st = fstatSync(fd);
    if (st.dev !== before.dev || st.ino !== before.ino || st.size > max) refuse("unsafe_path", name);
    // Review 07-B.1 A-4: never read to EOF; at most max + 1 bytes, and exactly the fstat size (a file that grows or
    // shrinks while being read is refused).
    const buf = Buffer.alloc(Math.min(st.size, max) + 1);
    let off = 0;
    for (;;) {
      const n = readSync(fd, buf, off, buf.length - off, off);
      if (n === 0) break;
      off += n;
      if (off === buf.length) break;
    }
    if (off !== st.size || off > max) refuse("unsafe_path", name);
    return buf.subarray(0, off);
  } catch (e) {
    if (e instanceof ReleaseRefused) throw e;
    return refuse("file_unreadable", name);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const readPath = (file: string, max: number) => readBundleFile(path.dirname(path.resolve(file)), path.basename(file), max);

function json(bytes: Buffer, what: string, uniqueKeys = false): unknown {
  let text: string;
  let value: unknown;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text) as unknown;
  } catch {
    return refuse("invalid_json", what);
  }
  if (uniqueKeys) rejectDuplicateKeys(text, what);
  return value;
}

/**
 * Review 07-B.1 A-5: refuse (invalid_json) a JSON text in which one object holds the same member name twice (after
 * unescaping; JSON.parse silently keeps the last). Call ONLY on text JSON.parse accepted: this scanner relies on that
 * and does not re-validate the grammar. Used for signed approval files.
 */
export function rejectDuplicateKeys(text: string, what = "json"): void {
  const stack: (Set<string> | null)[] = []; // a Set per open object, null per open array
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      stack.push(new Set());
      expectKey = true;
    } else if (c === "[") {
      stack.push(null);
      expectKey = false;
    } else if (c === "}" || c === "]") {
      stack.pop();
      expectKey = false;
    } else if (c === ",") {
      expectKey = stack.at(-1) instanceof Set;
    } else if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      if (expectKey) {
        const key = JSON.parse(text.slice(i, j + 1)) as string;
        const keys = stack.at(-1)!;
        if (keys.has(key)) refuse("invalid_json", `${what}: duplicate key`);
        keys.add(key);
        expectKey = false;
      }
      i = j;
    }
  }
}

function parsed<S extends z.ZodType>(schema: S, value: unknown, code: string): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) refuse(code, r.error.issues.slice(0, 8).map((i) => `${i.path.map(String).join(".")}:${i.code}`).join(", "));
  return (r as { data: z.output<S> }).data;
}

/* ------------------------------------------------------------------ fiction */

const FICTION_KEYS = new Set(["fixture", "fictional", "provisional", "mediaPinning"]);
const FICTION_VALUES = new Set(["test_fixture", "fictional_fixture", "authoring_only", "pending_media", "isolated_evaluation_only"]);

/** Machine markers only: this cannot judge whether prose is fictional (the approver attests that). */
export function fictionMarkers(value: unknown, at = "$"): string[] {
  if (typeof value === "string") return FICTION_VALUES.has(value) || /^teka-v2-(pilot-fixture|fixture-package|september-candidate|phase05b-)/.test(value) ? [`${at}:value`] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => fictionMarkers(v, `${at}.${i}`));
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) => (FICTION_KEYS.has(k) ? [`${at}.${k}:key`] : fictionMarkers(v, `${at}.${k}`)));
}

/**
 * The app's release-store mapping (loadPilotMediaIndex): exact release schema and eligibility, then the one
 * fixture-shaped validator checks every other rule. Refuses with manifest_invalid.
 */
async function releaseMediaIndex(rawManifest: { schema?: unknown; assets?: unknown } | null, dir: string) {
  if (!rawManifest || rawManifest.schema !== PILOT_MEDIA_RELEASE_SCHEMA || !Array.isArray(rawManifest.assets)) return refuse("manifest_invalid", "schema");
  const assets = (rawManifest.assets as Record<string, unknown>[]).map((a) => {
    if (a?.releaseEligibility !== PILOT_MEDIA_RELEASE_ELIGIBILITY) refuse("manifest_invalid", "releaseEligibility");
    return { ...a, releaseEligibility: PILOT_MEDIA_ELIGIBILITY };
  });
  return buildPilotMediaIndex({ ...rawManifest, schema: PILOT_MEDIA_SCHEMA, assets }, dir).catch(() => refuse("manifest_invalid", "entries"));
}

/* ------------------------------------------------------------------ manifest store */

/**
 * Most distinct approved manifest digests one canonical store may hold (TEKA-V2-P07B1 TD-4; was 16, the per-request
 * candidate bound, which it is not: the app resolves each edition against its OWN approval only, and a media request
 * tries only the approvals of the editions granting that digest). Every recorded digest is still verified at each
 * publish and activation (verifyManifestStore). Costs and ceiling: docs/v2-phase07b1/media/README.md.
 */
export const MAX_MANIFESTS = PILOT_MEDIA_STORE_MAX_MANIFESTS;
/** Signed production approvals carry the full sorted digest list: 67 bytes per digest at MAX_MANIFESTS, plus the rest. */
export const PRODUCTION_APPROVAL_MAX_BYTES = 64 * 1024;

const notWritable = (p: string): boolean => {
  try {
    accessSync(p, FS.W_OK);
    return false;
  } catch {
    return true;
  }
};

/**
 * A second manifest digest may only join the approvals when EVERY digest (earlier approvals and the new one) is
 * served from the exact store the operator supplied, resolved the way the app resolves it (approvedDirectory):
 * <store>/<sha>/manifest.json when that directory exists, else <store>/manifest.json. Each manifest must be a regular
 * file, hash to exactly its digest, carry no fiction marker and parse with the release validator. The store must be a
 * real directory (path equal to its realpath) that this process cannot write to. Reads only. It does not read media
 * bytes (loadPackage does that for the new package) and cannot prove this is the store the app serves from: the
 * operator states that by choosing the path.
 */
export async function verifyManifestStore(store: string, digests: readonly string[]): Promise<void> {
  const unique = [...new Set(digests)];
  if (unique.length > MAX_MANIFESTS) refuse("manifest_candidates_exceeded", `${unique.length} > ${MAX_MANIFESTS}`);
  const root = path.resolve(store);
  try {
    const l = lstatSync(root);
    if (!l.isDirectory() || l.isSymbolicLink() || realpathSync(root) !== root) refuse("manifest_store_unsafe");
  } catch (e) {
    if (e instanceof ReleaseRefused) throw e;
    return refuse("manifest_store_unsafe");
  }
  if (!notWritable(root)) refuse("manifest_store_writable");
  for (const digest of unique) {
    const at = digest.slice(0, 12);
    if (!SHA256_RE.test(digest)) refuse("manifest_store_entry", `${at}: digest`);
    let dir = path.join(root, digest);
    try {
      const l = lstatSync(dir);
      if (!l.isDirectory() || l.isSymbolicLink() || realpathSync(dir) !== dir) refuse("manifest_store_unsafe", at);
    } catch (e) {
      if (e instanceof ReleaseRefused) throw e;
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") refuse("manifest_store_unsafe", at);
      dir = root; // the app's legacy fallback: a manifest placed directly in the root
    }
    if (dir !== root && !notWritable(dir)) refuse("manifest_store_writable", at);
    let bytes: Buffer;
    try {
      bytes = readBundleFile(dir, "manifest.json", PILOT_MEDIA_MANIFEST_MAX_BYTES);
    } catch (e) {
      if (e instanceof ReleaseRefused) return refuse("manifest_store_entry", `${at}: ${e.code}`);
      throw e;
    }
    if (sha256(bytes) !== digest) refuse("manifest_store_entry", `${at}: sha256`);
    const raw = json(bytes, "store manifest") as { schema?: unknown; assets?: unknown } | null;
    if (fictionMarkers(raw).length > 0) refuse("fiction_refused", `${at}: store manifest`);
    await releaseMediaIndex(raw, dir);
  }
}

/* ------------------------------------------------------------------ package */

const lessonKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/);
const versionNo = z.number().int().min(1).max(1000);

const edition = z.strictObject({
  lessonKey,
  versionNo,
  grade: z.enum(PILOT_GRADES),
  date: isoCivilDate,
  slot: z.number().int().min(1).max(4),
  /** The visible edition this one replaces on its route (null: the route is empty). */
  supersedes: z.strictObject({ lessonKey, versionNo }).nullable(),
  resumePolicy: z.enum(["resume_allowed", "closed"]).nullable(),
  /** SHA-256 of the canonical JSON of `content`: the append-only pin of (lessonKey, versionNo). */
  contentPin: sha256Hex,
  content: z.unknown(),
});

export const canonicalPackage = z.strictObject({
  schema: z.literal(PACKAGE_SCHEMA),
  contentOrigin: z.literal("canonical"),
  sourceReleaseId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,79}$/),
  calendar: z.strictObject({ profileId: z.literal(PILOT_FIXTURE_CALENDAR_PROFILE_ID), versionNo }),
  editions: z.array(edition).min(1).max(200),
});

export type Pin = { lessonKey: string; versionNo: number; contentPin: string };
const pinLedger = z.array(z.strictObject({ lessonKey, versionNo, contentPin: sha256Hex }));
const pinKey = (p: { lessonKey: string; versionNo: number }) => `${p.lessonKey}@${p.versionNo}`;

/** A ledger entry is never rewritten. Returns the entries this package appends. */
export function appendedPins(ledger: readonly Pin[], editions: readonly Pin[]): Pin[] {
  const known = new Map(ledger.map((p) => [pinKey(p), p.contentPin]));
  return editions.flatMap((e) => {
    const old = known.get(pinKey(e));
    if (old !== undefined && old !== e.contentPin) refuse("pin_rewrite", pinKey(e));
    return old === undefined ? [{ lessonKey: e.lessonKey, versionNo: e.versionNo, contentPin: e.contentPin }] : [];
  });
}

export type LoadedPackage = Awaited<ReturnType<typeof loadPackage>>;

/** package.json + manifest.json + media bytes of one directory, fully verified offline. */
export async function loadPackage(dir: string, pinsFile?: string) {
  const packageBytes = readBundleFile(dir, "package.json", PACKAGE_MAX_BYTES);
  const manifestBytes = readBundleFile(dir, "manifest.json", PILOT_MEDIA_MANIFEST_MAX_BYTES);
  const rawPackage = json(packageBytes, "package.json");
  const rawManifest = json(manifestBytes, "manifest.json") as { schema?: unknown; assets?: unknown } | null;
  const fiction = [...fictionMarkers(rawPackage), ...fictionMarkers(rawManifest)];
  if (fiction.length > 0) refuse("fiction_refused", fiction.slice(0, 8).join(", "));
  const pkg = parsed(canonicalPackage, rawPackage, "package_invalid");

  const index = await releaseMediaIndex(rawManifest, dir);

  const keys = pkg.editions.map(pinKey);
  const routes = pkg.editions.map((e) => `${e.grade}/${e.date}/${e.slot}`);
  if (duplicatesOf(keys).length > 0 || duplicatesOf(routes).length > 0) refuse("package_invalid", "duplicate edition or route");

  const editions = [];
  const checked = new Set<string>();
  for (const e of pkg.editions) {
    const key = pinKey(e);
    if ((e.supersedes === null) !== (e.resumePolicy === null)) refuse("package_invalid", `${key}: resumePolicy goes with supersedes`);
    if (digestOf(e.content) !== e.contentPin) refuse("pin_mismatch", key);
    const content = parsed(pilotLesson, e.content, "lesson_invalid");
    // The stored JSON must be exactly the approved JSON: no silent normalisation by the parser.
    if (digestOf(content) !== e.contentPin) refuse("pin_mismatch", `${key}: not in normal form`);
    const issues = pilotMediaIssues(content, index);
    if (issues.length > 0) refuse("media_unresolved", `${key}: ${issues.slice(0, 4).join(", ")}`);
    for (const u of pilotMediaUses(content)) {
      if (checked.has(u.ref.sha256)) continue;
      if (!(await readPilotMediaFile(index, u.ref.sha256)).ok) refuse("media_unresolved", `${key}: bytes ${u.ref.sha256.slice(0, 12)}`);
      checked.add(u.ref.sha256);
    }
    editions.push({ ...e, content });
  }
  const ledger = pinsFile ? parsed(pinLedger, json(readPath(pinsFile, PACKAGE_MAX_BYTES), "pins"), "pins_invalid") : [];
  return {
    ...pkg,
    editions,
    packageSha256: sha256(packageBytes),
    mediaManifestSha256: sha256(manifestBytes),
    appended: appendedPins(ledger, editions),
  };
}

/* ------------------------------------------------------------------ audio acceptance binding (TD-72) */

/**
 * Phase 09-A.2 (TD-72): publication REQUIRES the release audio gate (scripts/v2/release-candidate/audio_acceptance_gate.py,
 * schema teka-v2-audio-gate/1) and the frozen acceptance state it was computed from. Offline, before any approval or
 * connection: the state's sha256 must be the gate's acceptanceStateSha256; every gate verdict must agree with the state;
 * every edition of the package must be a gate lesson (by lessonKey) that is audioEligible, whose audio (ref + sha256, the
 * exact refs the package manifest resolves, loadPackage) equals the gate's list exactly, each in an eligible state of the
 * CURRENT state. Corrections and rollbacks are ordinary editions here: earlier bytes must still be eligible now. The gate
 * file's sha256 must then be named by the signed envelope (`audioGateSha256`), and publishPackage refuses without a
 * binding produced by this function for that exact package. Refusals: audio_gate_invalid (malformed, old gate without
 * per-lesson audio list, inconsistent verdict), audio_gate_mismatch (state bytes or verdicts differ from the gate),
 * audio_not_eligible (lesson absent, not eligible, a file not in an eligible state, audio differing from the gate).
 */
export const AUDIO_GATE_SCHEMA = "teka-v2-audio-gate/1";
export const AUDIO_STATE_SCHEMA = "teka-v2-audio-acceptance/1";
export const AUDIO_ELIGIBLE_STATES: ReadonlySet<string> = new Set(["HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED"]);
/**
 * Release floor (REVIEW-FINAL-09A2 MAJOR-1): policy 2.3 or later within major 2. 1.x and 2.0-2.2 had reviewed defects; their
 * evidence stays readable elsewhere but never releases. Same floor as audio_acceptance_gate.py.
 */
const AUDIO_POLICY_RE = /^teka-audio-acceptance\/2\.([3-9]|[1-9][0-9]+)\.[0-9]+/;
/** The owner's general audio approval (docs/v2-phase09a2/OWNER-GENERAL-APPROVAL-2026-12-11.json), pinned by sha256. */
export const OWNER_AUDIO_APPROVAL = { id: "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11", sha256: "ee9395f9d89851c81836d374c5657e8592f976fe17679608211cdb14fa7c181b" } as const;
const AUDIO_GATE_MAX_BYTES = 8 * 1024 * 1024;
const AUDIO_STATE_MAX_BYTES = 64 * 1024 * 1024;

const audioGateEntry = z.object({ ref: z.string().min(3).max(140), sha256: sha256Hex, state: z.string().regex(/^[A-Z_]{2,40}$/) });
const audioGate = z.object({
  schema: z.literal(AUDIO_GATE_SCHEMA),
  policy: z.string().regex(AUDIO_POLICY_RE),
  acceptanceStateSha256: sha256Hex,
  lessonSourceSha256: sha256Hex,
  results: z
    .array(
      z.object({
        lesson: z.string().min(1).max(80),
        /** null in --lessons mode for a lesson without key: such a row can never match an edition. */
        lessonKey: lessonKey.nullable(),
        audioEligible: z.boolean(),
        blocking: z.array(z.unknown()),
        /** The exact audio bytes the verdict covers (gate 7e896c16 and later; an older gate output has none: refused). */
        audio: z.array(audioGateEntry),
      }),
    )
    .min(1),
});
const audioState = z.object({
  schema: z.literal(AUDIO_STATE_SCHEMA),
  policy: z.string().regex(AUDIO_POLICY_RE),
  inputs: z
    .object({ corrections: z.object({ buildInputs: z.object({ ownerPolicy: z.object({ id: z.string(), sha256: z.string() }).nullish() }).nullish() }).nullish() })
    .nullish(),
  files: z.array(z.object({ sha256: sha256Hex, state: z.string().regex(/^[A-Z_]{2,40}$/) })),
});

export type AudioGateFiles = { gate: string; state: string };
export type AudioBinding = {
  readonly gateSha256: string;
  readonly acceptanceStateSha256: string;
  readonly policy: string;
  readonly packageSha256: string;
  readonly mediaManifestSha256: string;
  /** Per edition (lessonKey@versionNo): the gate lesson and the number of audio files bound. */
  readonly editions: readonly { edition: string; lesson: string; audioFiles: number }[];
};
/** Only verifyAudioBinding creates bindings, each for one loaded package object. */
const AUDIO_BINDINGS = new WeakMap<object, AudioBinding>();

/** A verified audio gate + acceptance state (readAudioGate): the per-lesson check shared by the operator and the builder. */
export type AudioGate = {
  readonly gateSha256: string;
  readonly acceptanceStateSha256: string;
  readonly policy: string;
  /** sha256 of the lesson source the gate was computed from (the frozen pilot manifest). */
  readonly lessonSourceSha256: string;
  /** Gate rows by lessonKey. */
  readonly lessons: ReadonlyMap<string, { lesson: string; audioEligible: boolean; audio: readonly { ref: string; sha256: string; state: string }[] }>;
  /**
   * Refuses (audio_not_eligible) unless `lessonKey` is a gate lesson that is audioEligible and the audio of `content`
   * (ref + sha256) equals its list exactly, each file in an eligible state of the CURRENT acceptance state.
   */
  check(at: string, lessonKey: string, content: PilotLesson, isCorrection: boolean): { lesson: string; audioFiles: number };
};

/** Reads and cross-checks the gate and the acceptance state (no package involved). */
export function readAudioGate(files: AudioGateFiles): AudioGate {
  const gateBytes = readPath(files.gate, AUDIO_GATE_MAX_BYTES);
  const gate = parsed(audioGate, json(gateBytes, "audio gate", true), "audio_gate_invalid");
  const stateBytes = readPath(files.state, AUDIO_STATE_MAX_BYTES);
  const stateSha256 = sha256(stateBytes);
  if (stateSha256 !== gate.acceptanceStateSha256) refuse("audio_gate_mismatch", "acceptance state sha256 differs from the gate's acceptanceStateSha256");
  const state = parsed(audioState, json(stateBytes, "acceptance state"), "audio_gate_invalid");
  if (state.policy !== gate.policy) refuse("audio_gate_mismatch", "policy");
  // OWNER_POLICY_ACCEPTED exists only in a state built with the pinned owner decision record (same rule as the Python gate).
  if (state.files.some((f) => f.state === "OWNER_POLICY_ACCEPTED")) {
    const op = state.inputs?.corrections?.buildInputs?.ownerPolicy;
    if (op?.id !== OWNER_AUDIO_APPROVAL.id || op?.sha256 !== OWNER_AUDIO_APPROVAL.sha256)
      refuse("audio_gate_invalid", "OWNER_POLICY_ACCEPTED without the pinned owner decision record in inputs.corrections.buildInputs.ownerPolicy");
  }
  const stateOf = new Map<string, string>();
  for (const f of state.files) {
    const old = stateOf.get(f.sha256);
    if (old !== undefined && old !== f.state) refuse("audio_gate_invalid", `state: ${f.sha256.slice(0, 12)} has two states`);
    stateOf.set(f.sha256, f.state);
  }
  const current = (digest: string) => stateOf.get(digest) ?? "UNKNOWN";

  const byKey = new Map<string, z.output<typeof audioGate>["results"][number]>();
  for (const r of gate.results) {
    if (r.lessonKey !== null) {
      if (byKey.has(r.lessonKey)) refuse("audio_gate_invalid", `${r.lessonKey}: listed twice`);
      byKey.set(r.lessonKey, r);
    }
    // The gate's verdicts must be the ones this state gives (no hand-edited or stale verdict passes).
    for (const a of r.audio) if (a.state !== current(a.sha256)) refuse("audio_gate_mismatch", `${r.lessonKey ?? r.lesson}: ${a.ref} state ${a.state} in the gate, ${current(a.sha256)} in the acceptance state`);
    const eligible = r.audio.length > 0 && r.blocking.length === 0 && r.audio.every((a) => AUDIO_ELIGIBLE_STATES.has(a.state));
    if (r.audioEligible !== eligible) refuse("audio_gate_invalid", `${r.lessonKey ?? r.lesson}: audioEligible inconsistent with its audio list`);
  }
  const check: AudioGate["check"] = (at, key, content, isCorrection) => {
    const kind = isCorrection ? " (a correction or rollback edition: its bytes must be eligible in the CURRENT gate)" : "";
    const r = byKey.get(key);
    if (!r) return refuse("audio_not_eligible", `${at}: lesson absent from the audio gate${kind}`);
    const uses = pilotMediaUses(content).filter((u) => u.kind === "audio");
    const pkgAudio = new Set(uses.map((u) => `${mediaRefKey(u.ref)}|${u.ref.sha256}`));
    const gateAudio = new Set(r.audio.map((a) => `${a.ref}|${a.sha256}`));
    const unknown = [...pkgAudio].filter((x) => !gateAudio.has(x));
    const missing = [...gateAudio].filter((x) => !pkgAudio.has(x));
    if (unknown.length > 0 || missing.length > 0) {
      const show = (xs: string[]) => xs.slice(0, 3).map((x) => x.split("|")[0]).join(" ");
      refuse("audio_not_eligible", `${at}: audio differs from the gate (${unknown.length} not covered by the gate: ${show(unknown)}; ${missing.length} gate files not in the package: ${show(missing)})${kind}`);
    }
    const bad = uses.filter((u) => !AUDIO_ELIGIBLE_STATES.has(current(u.ref.sha256)));
    if (bad.length > 0) refuse("audio_not_eligible", `${at}: ${bad.slice(0, 3).map((u) => `${mediaRefKey(u.ref)} ${current(u.ref.sha256)}`).join(", ")}${kind}`);
    if (!r.audioEligible) refuse("audio_not_eligible", `${at}: lesson ${r.lesson} is not audio-eligible in the gate${kind}`);
    return { lesson: r.lesson, audioFiles: gateAudio.size };
  };
  return Object.freeze({
    gateSha256: sha256(gateBytes),
    acceptanceStateSha256: stateSha256,
    policy: gate.policy,
    lessonSourceSha256: gate.lessonSourceSha256,
    lessons: new Map([...byKey].map(([k, r]) => [k, { lesson: r.lesson, audioEligible: r.audioEligible, audio: r.audio }] as const)),
    check,
  });
}

export function verifyAudioBinding(pkg: LoadedPackage, files: AudioGateFiles): AudioBinding {
  const g = readAudioGate(files);
  const editions = pkg.editions.map((e) => {
    const at = pinKey(e);
    return { edition: at, ...g.check(at, e.lessonKey, e.content, e.supersedes !== null) };
  });
  const binding: AudioBinding = Object.freeze({
    gateSha256: g.gateSha256,
    acceptanceStateSha256: g.acceptanceStateSha256,
    policy: g.policy,
    packageSha256: pkg.packageSha256,
    mediaManifestSha256: pkg.mediaManifestSha256,
    editions: Object.freeze(editions),
  });
  AUDIO_BINDINGS.set(pkg, binding);
  return binding;
}

/** Inside publication: the binding was produced for THIS package object and the signed envelope names THIS gate. */
export function assertAudioBinding(pkg: LoadedPackage, a: { audioGateSha256?: string | null }, audio: AudioBinding | undefined): AudioBinding {
  const known = AUDIO_BINDINGS.get(pkg);
  if (!audio || known !== audio || audio.packageSha256 !== pkg.packageSha256 || audio.mediaManifestSha256 !== pkg.mediaManifestSha256) {
    return refuse("audio_gate_invalid", "no verified audio binding for this package");
  }
  if (a.audioGateSha256 !== audio.gateSha256) refuse("approval_mismatch", "audioGateSha256");
  return audio;
}

/* ------------------------------------------------------------------ approval */

export type Action = "calendar" | "publish" | "invite" | "activate";

export const approval = z.strictObject({
  schema: z.literal(APPROVAL_SCHEMA),
  action: z.enum(["calendar", "publish", "invite", "activate"]),
  subjectSha256: sha256Hex,
  mediaManifestSha256: sha256Hex.nullable(),
  purpose: z.literal("canonical_rehearsal"),
  databaseName: z.string().max(63),
  operator: safeText(80),
  approvedBy: safeText(120),
  approvalReference: safeText(80),
  approvedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** Attribution of the edition rows (publish only). Not a login and not checked against any account. */
  actorUserId: z.uuid().nullable(),
  attestsNoFictionalContent: z.boolean(),
  acknowledgesProvisionalCurriculum: z.boolean(),
  /**
   * TD-72 (09-A.2): publish only, REQUIRED there: sha256 of the exact audio gate file (verifyAudioBinding). Absent or null
   * for the other actions. A publish envelope written before 09-A.2 has no such member and is refused.
   */
  audioGateSha256: sha256Hex.nullable().optional(),
});

export type ApprovalFiles = { approval: string; signature: string; key: string };
export type VerifiedApproval = z.output<typeof approval> & { approvalSha256: string; keySha256: string };

export type ApprovalExpect = {
  action: Action;
  subjectSha256: string;
  mediaManifestSha256: string | null;
  operator: string;
  databaseName: string;
  /** publish: the verified binding's gateSha256 (verifyAudioBinding), which the envelope must name; otherwise absent. */
  audioGateSha256?: string | null;
};

/** TD-72: a publish envelope names exactly the verified gate; any other action names none. */
function assertEnvelopeAudio(action: string, signed: string | null | undefined, expected: string | null | undefined): void {
  if (action === "publish") {
    if (typeof signed !== "string") refuse("approval_mismatch", "audioGateSha256 missing: a publish envelope must name the audio gate (re-sign)");
    if (typeof expected !== "string" || signed !== expected) refuse("approval_mismatch", "audioGateSha256");
  } else if (signed != null || expected != null) refuse("approval_mismatch", "audioGateSha256 is for publish only");
}

/** Detached Ed25519 signature over the exact approval bytes, by the key whose fingerprint the environment pins. */
export function verifyApproval(files: ApprovalFiles, expect: ApprovalExpect, pinnedKeySha256: string | undefined, now: number = Date.now()): VerifiedApproval {
  const bytes = readPath(files.approval, 16 * 1024);
  const signature = Buffer.from(readPath(files.signature, 1024).toString("utf8").trim(), "base64");
  let keySha256: string;
  let ok: boolean;
  try {
    const key = createPublicKey(readPath(files.key, 4096));
    if (key.asymmetricKeyType !== "ed25519") refuse("signature_invalid");
    keySha256 = sha256(key.export({ type: "spki", format: "der" }));
    ok = verify(null, bytes, key, signature);
  } catch {
    return refuse("signature_invalid");
  }
  if (!pinnedKeySha256 || keySha256 !== pinnedKeySha256) refuse("approver_key_unpinned");
  if (!ok) refuse("signature_invalid");
  const a = parsed(approval, json(bytes, "approval", true), "approval_invalid");
  for (const k of ["action", "subjectSha256", "mediaManifestSha256", "operator", "databaseName"] as const) {
    if (a[k] !== expect[k]) refuse("approval_mismatch", k);
  }
  if (Date.parse(a.approvedAt) > now || Date.parse(a.expiresAt) <= now) refuse("approval_expired");
  if (a.action === "publish" && (!a.actorUserId || !a.attestsNoFictionalContent)) refuse("approval_mismatch", "actorUserId / attestsNoFictionalContent");
  if (a.action === "calendar" && !a.acknowledgesProvisionalCurriculum) refuse("approval_mismatch", "acknowledgesProvisionalCurriculum");
  assertEnvelopeAudio(a.action, a.audioGateSha256, expect.audioGateSha256);
  return { ...a, approvalSha256: sha256(bytes), keySha256 };
}

/* ------------------------------------------------------------------ database boundary */

type Env = Readonly<Record<string, string | undefined>>;

/** Before any connection. A production URL cannot pass: its database name is not disposable. */
export function assertExercise(env: Env): DatabaseTarget {
  if (env[EXERCISE_ENV] !== EXERCISE_VALUE || (env.TEKA_ENV !== "test" && env.TEKA_ENV !== "ci") || env.NODE_ENV === "production") refuse("exercise_guard");
  try {
    const target = assertLocalDatabaseUrl(env.DATABASE_MIGRATOR_URL ?? "", "DATABASE_MIGRATOR_URL");
    assertDisposableDatabaseName(target.database);
    if (target.user !== "teka_migrator") refuse("exercise_guard", "role");
    return target;
  } catch (e) {
    if (e instanceof ReleaseRefused) throw e;
    return refuse("exercise_guard", "database url");
  }
}

export function assertPurpose(cls: unknown): void {
  if (cls === "canonical_production") refuse("production_refused");
  if (cls !== "canonical_rehearsal") refuse("purpose_refused");
}

async function assertConnection(c: pg.Client, target: { database: string }, purpose: "canonical_rehearsal" | "canonical_production" = "canonical_rehearsal"): Promise<void> {
  const r = await c.query<Record<string, unknown>>(`
    select current_user::text as cu, session_user::text as su, current_database()::text as db, public.teka_database_purpose_class() as cls,
           (select rolsuper or rolbypassrls from pg_catalog.pg_roles where rolname = current_user) as elevated,
           to_regclass('teka_v2_release.edition_approval') is not null as present`);
  const x = r.rows[0]!;
  if (x.cu !== "teka_migrator" || x.su !== "teka_migrator" || x.elevated !== false || x.db !== target.database) refuse("connection_refused");
  if (purpose === "canonical_production") assertProductionPurpose(x.cls);
  else assertPurpose(x.cls);
  if (x.present !== true) refuse("connection_refused", "migration 0026 absent");
  const p = await c.query<{ bad: number }>(`
    select (pg_catalog.pg_has_role('teka_app', 'teka_migrator', 'MEMBER'))::int
         + (select count(*) from pg_catalog.pg_class k join pg_catalog.pg_namespace n on n.oid = k.relnamespace
             where n.nspname = 'teka_v2_release' and k.relkind = 'r'
               and (pg_catalog.has_any_column_privilege('teka_app', k.oid, 'INSERT') or pg_catalog.has_any_column_privilege('teka_app', k.oid, 'UPDATE')
                    or pg_catalog.has_table_privilege('teka_app', k.oid, 'DELETE') or pg_catalog.has_table_privilege('teka_app', k.oid, 'TRUNCATE')))::int as bad`);
  if (p.rows[0]?.bad !== 0) refuse("permissions_unexpected");
}

/** One guarded transaction; any throw rolls everything back. */
export async function withRehearsal<T>(env: Env, run: (c: pg.Client) => Promise<T>): Promise<T> {
  const target = assertExercise(env);
  const c = new pg.Client({ connectionString: env.DATABASE_MIGRATOR_URL, application_name: "teka-v2-release" });
  await c.connect();
  try {
    await c.query("begin");
    await assertConnection(c, target);
    await c.query("select pg_advisory_xact_lock(hashtextextended('teka.v2release.operator', 0))");
    const out = await run(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

/* ------------------------------------------------------------------ production path (offline-testable; never invoked by tests) */

export const PRODUCTION_OPT_IN_ENV = "TEKA_V2_RELEASE_PRODUCTION";
export const PRODUCTION_OPT_IN_VALUE = "canonical_production_owner_signed";
export const PRODUCTION_APPROVER_KEY_ENV = "TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256";
export const PRODUCTION_APPROVAL_SCHEMA = "teka-v2-release-approval-production/1";
export const PRODUCTION_APPROVAL_MAX_MS = 24 * 3600 * 1000;
/** Every action needs its own owner-signed envelope; switches --state off alone needs none (the stop must always work). */
export const PRODUCTION_ACTIONS = ["publish", "invite", "calendar", "activate"] as const;

export function assertProductionPurpose(cls: unknown): void {
  if (cls !== "canonical_production") refuse("purpose_refused", "production needs canonical_production");
}

/** True as soon as the production opt-in variable exists at all, whatever its value (then only assertProductionEnv may pass). */
export const productionRequested = (env: Env): boolean => env[PRODUCTION_OPT_IN_ENV] !== undefined;

/**
 * Pure; runs before any secret is read or connection opened. Production needs the exact opt-in value, TEKA_ENV=production,
 * the rehearsal gate unset (modes never mix), the native production environment checks (no URL, proxy, TLS override, PG*,
 * mail or editorial variables), no public-URL / integration variable, the owner-recorded cluster identifier and a distinct
 * pinned production approver key.
 */
export function assertProductionEnv(env: Env): void {
  if (env[PRODUCTION_OPT_IN_ENV] !== PRODUCTION_OPT_IN_VALUE) refuse("production_not_enabled");
  if (env[EXERCISE_ENV] !== undefined) refuse("mode_conflict", "rehearsal gate set");
  if (env.TEKA_ENV !== "production") refuse("production_env", "TEKA_ENV");
  if (env.TEKA_CONFIRM_DATABASE !== PRODUCTION_DATABASE.database) refuse("production_env", "TEKA_CONFIRM_DATABASE");
  // The hardened image bakes in exactly BETTER_AUTH_TELEMETRY=0 (telemetry disabled); only that case-sensitive name AND value passes.
  const integrations = Object.keys(env).some(
    (k) =>
      env[k] !== undefined &&
      !(k === "BETTER_AUTH_TELEMETRY" && env[k] === "0") &&
      /^(NEXT_PUBLIC_|BETTER_AUTH|TEKA_PUBLIC|APP_URL|SITE_URL|VERCEL|RESEND|SMTP)/i.test(k),
  );
  if (integrations || refusedEnvironmentIssues(env).length > 0) refuse("production_env", "refused variables present");
  const sys = env.TEKA_EXPECTED_SYSTEM_IDENTIFIER;
  if (sys === undefined || !/^[0-9]{1,20}$/.test(sys)) refuse("production_env", "TEKA_EXPECTED_SYSTEM_IDENTIFIER is required");
  const pin = env[PRODUCTION_APPROVER_KEY_ENV];
  if (!pin || !/^[0-9a-f]{64}$/.test(pin)) refuse("approver_key_unpinned", "production key pin");
  if (pin === env[APPROVER_KEY_ENV]) refuse("approver_key_unpinned", "production key equals the rehearsal key");
}

export const productionApproval = z.strictObject({
  schema: z.literal(PRODUCTION_APPROVAL_SCHEMA),
  action: z.enum(PRODUCTION_ACTIONS),
  subjectSha256: sha256Hex,
  /** publish: the exact sorted, unique list of manifest digests served after the run (every recorded one plus the new one). */
  manifestDigests: z.array(sha256Hex).min(1).max(MAX_MANIFESTS).nullable(),
  purpose: z.literal("canonical_production"),
  databaseName: z.literal(PRODUCTION_DATABASE.database),
  clusterSystemIdentifier: z.string().regex(/^[0-9]{1,20}$/),
  operator: safeText(80),
  approvedBy: safeText(120),
  approvalReference: safeText(80),
  approvedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  actorUserId: z.uuid().nullable(),
  attestsNoFictionalContent: z.boolean(),
  attestsBackupReceipt: z.boolean(),
  /** TD-72 (09-A.2): publish only, REQUIRED there (see the rehearsal schema). */
  audioGateSha256: sha256Hex.nullable().optional(),
});
export type VerifiedProductionApproval = z.output<typeof productionApproval> & { approvalSha256: string; keySha256: string };
export type ProductionExpect = {
  action: (typeof PRODUCTION_ACTIONS)[number];
  subjectSha256: string;
  /** publish: the new package's manifest digest; otherwise null. */
  newManifestSha256: string | null;
  operator: string;
  clusterSystemIdentifier: string;
  /** publish: the verified binding's gateSha256; otherwise absent. */
  audioGateSha256?: string | null;
};

/** Same detached Ed25519 scheme with a distinct schema, a distinct pinned key and the exact production identity. */
export function verifyProductionApproval(files: ApprovalFiles, expect: ProductionExpect, pinnedKeySha256: string | undefined, now: number = Date.now()): VerifiedProductionApproval {
  const bytes = readPath(files.approval, PRODUCTION_APPROVAL_MAX_BYTES);
  const signature = Buffer.from(readPath(files.signature, 1024).toString("utf8").trim(), "base64");
  let keySha256: string;
  let ok: boolean;
  try {
    const key = createPublicKey(readPath(files.key, 4096));
    if (key.asymmetricKeyType !== "ed25519") refuse("signature_invalid");
    keySha256 = sha256(key.export({ type: "spki", format: "der" }));
    ok = verify(null, bytes, key, signature);
  } catch {
    return refuse("signature_invalid");
  }
  if (!pinnedKeySha256 || keySha256 !== pinnedKeySha256) refuse("approver_key_unpinned");
  if (!ok) refuse("signature_invalid");
  const a = parsed(productionApproval, json(bytes, "approval", true), "approval_invalid");
  for (const k of ["action", "subjectSha256", "operator", "clusterSystemIdentifier"] as const) if (a[k] !== expect[k]) refuse("approval_mismatch", k);
  // The full list depends on the database; here it must be well formed and name the new package's manifest. The exact
  // equality with what the database records is checked inside the transaction (assertApprovedManifestSet).
  if (expect.action === "activate") {
    // Activation names the exact manifest set served (every recorded digest, no new one); equality with the database is
    // checked inside the transaction (activateProduction).
    const list = a.manifestDigests;
    if (expect.newManifestSha256 !== null || !list || JSON.stringify(list) !== JSON.stringify([...new Set(list)].sort())) refuse("approval_mismatch", "manifestDigests");
  } else if (expect.newManifestSha256 === null) {
    if (a.manifestDigests !== null) refuse("approval_mismatch", "manifestDigests");
  } else {
    const list = a.manifestDigests;
    if (!list || !list.includes(expect.newManifestSha256) || JSON.stringify(list) !== JSON.stringify([...new Set(list)].sort())) refuse("approval_mismatch", "manifestDigests");
  }
  const from = Date.parse(a.approvedAt);
  const to = Date.parse(a.expiresAt);
  if (from > now || to <= now) refuse("approval_expired");
  if (to - from > PRODUCTION_APPROVAL_MAX_MS) refuse("approval_invalid", "validity longer than 24 hours");
  if (!a.attestsBackupReceipt) refuse("approval_mismatch", "attestsBackupReceipt");
  if (a.action === "publish" && (!a.actorUserId || !a.attestsNoFictionalContent)) refuse("approval_mismatch", "actorUserId / attestsNoFictionalContent");
  assertEnvelopeAudio(a.action, a.audioGateSha256, expect.audioGateSha256);
  return { ...a, approvalSha256: sha256(bytes), keySha256 };
}

/** The manifest digests a production publish needs served: every recorded one plus the new one. Pure. */
export function publishManifestSet(recorded: readonly string[], newDigest: string): string[] {
  const all = [...new Set([...recorded, newDigest])].sort();
  if (all.length > MAX_MANIFESTS) refuse("manifest_candidates_exceeded", `${all.length} > ${MAX_MANIFESTS}`);
  return all;
}

/** In the transaction: the approved list must equal, exactly, the recorded digests plus the new one (no more, no fewer). */
export function assertApprovedManifestSet(a: Pick<VerifiedProductionApproval, "manifestDigests">, needed: readonly string[]): void {
  if (JSON.stringify(a.manifestDigests) !== JSON.stringify([...needed])) refuse("approval_mismatch", "manifestDigests differ from the recorded manifests");
}

/** Production publication: exact approved manifest set, every digest verified in the read-only store, then the shared publisher. */
export async function publishProduction(c: pg.Client, pkg: LoadedPackage, a: VerifiedProductionApproval, store: string, audio: AudioBinding) {
  assertAudioBinding(pkg, a, audio);
  const needed = publishManifestSet(await recordedManifests(c), pkg.mediaManifestSha256);
  assertApprovedManifestSet(a, needed);
  await verifyManifestStore(store, needed);
  return publishPackage(c, pkg, a, store, audio);
}

export type ProductionDeps = { readSecret?: SecretReader; connect?: typeof connectMigrator; assertTarget?: typeof assertDedicatedTarget };

/** Read-only: the manifest digests already recorded, inside the guarded production transaction. */
export async function recordedManifests(c: pg.Client): Promise<string[]> {
  return (await c.query<{ sha: string }>("select distinct media_manifest_sha256 as sha from teka_v2_release.edition_approval")).rows.map((r) => r.sha);
}

/**
 * One guarded production transaction. Order is the contract: environment (no secret read) -> settings and TLS pins (native
 * readMigratorSettings / connectMigrator: pinned private endpoint, Teka CA, TLS 1.3, teka_migrator) -> dedicated target
 * proof incl. cluster system identifier -> begin -> role / purpose / 0026 / teka_app checks -> lock -> run. Driver errors
 * are never surfaced. Tests inject `deps`; nothing here is ever run against a real service by tests.
 */
export async function withProduction<T>(env: Env, run: (c: pg.Client) => Promise<T>, deps: ProductionDeps = {}): Promise<T> {
  assertProductionEnv(env);
  let c: pg.Client | undefined;
  try {
    const settings = readMigratorSettings(env, deps.readSecret);
    if (settings.expectedSystemIdentifier === null || settings.expectedSystemIdentifier !== env.TEKA_EXPECTED_SYSTEM_IDENTIFIER) refuse("production_env", "system identifier");
    c = await (deps.connect ?? connectMigrator)(settings);
    await (deps.assertTarget ?? assertDedicatedTarget)(c, settings.expectedSystemIdentifier, "v2-final");
    await c.query("begin");
    await assertConnection(c, PRODUCTION_DATABASE, "canonical_production");
    await c.query("select pg_advisory_xact_lock(hashtextextended('teka.v2release.operator', 0))");
    const out = await run(c);
    await c.query("commit");
    return out;
  } catch (e) {
    if (c) await c.query("rollback").catch(() => undefined);
    if (e instanceof ProductionDbError) return refuse("production_target", e.code);
    throw e;
  } finally {
    if (c) await c.end().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ operations */

/**
 * Production calendar: the foundations draft import (existing guarded transaction, V2_IMPORT_LOCK, no new connection) and
 * then the reviewed publishCalendarRelease in the SAME transaction: all or nothing. `subject` is the signed
 * foundations package digest and must equal the package's own digest.
 */
export async function calendarProduction(c: pg.Client, pkg: V2ImportPackage, subject: string) {
  if (packageDigest(pkg) !== subject) refuse("approval_mismatch", "subjectSha256");
  const imported = await importFoundationsDraftInTransaction(c, pkg, { database: PRODUCTION_DATABASE.database, purpose: "canonical_production" });
  const publication = await publishCalendarRelease(c, imported.releaseId, subject);
  return { releaseId: imported.releaseId, imported: imported.status, publication };
}

export type SwitchState = "on" | "read-only" | "off";

/** The state a set of toggle values encodes exactly, or null when it is none of the three (ambiguous). */
export function switchStateOf(s: Switches): SwitchState | null {
  for (const state of ["on", "read-only", "off"] as const) if (digestOf(switchesFor(state)) === digestOf(s)) return state;
  return null;
}

/** Pure ordering rule: no implicit enablement; `on` needs read-only (or on) first. Ambiguous state refuses. */
export function assertSwitchTransition(from: SwitchState | null, to: "on" | "read-only"): void {
  if (from === null) refuse("switch_state", "ambiguous current state");
  if (to === "on" && from === "off") refuse("switch_state", "off to on skips read-only");
}

/**
 * Production activation (switches on | read-only). All reads first, then the single write; ambiguous state refuses. The
 * signed subject is digestOf({action: "activate", ...switches}); the approval also names the exact recorded manifest
 * set, which must equal the database's and verify in the read-only store.
 */
export async function activateProduction(c: pg.Client, state: "on" | "read-only", a: Pick<VerifiedProductionApproval, "manifestDigests">, store: string) {
  const t1 = (await c.query<{ n: number; pr: boolean | null; ew: boolean | null }>("select count(*)::int as n, bool_or(published_read) as pr, bool_or(family_enrollment_write) as ew from teka_v2.runtime_toggle where id = 1")).rows[0]!;
  const t2 = (await c.query<{ n: number; fr: boolean | null; fp: boolean | null }>("select count(*)::int as n, bool_or(family_read) as fr, bool_or(family_progress) as fp from teka_v2_release.runtime_toggle where id = 1")).rows[0]!;
  if (t1.n !== 1 || t2.n !== 1 || t1.pr === null || t1.ew === null || t2.fr === null || t2.fp === null) refuse("switch_state", "toggle rows");
  const current = switchStateOf({ publishedRead: t1.pr, familyEnrollmentWrite: t1.ew, familyRead: t2.fr, familyProgress: t2.fp });
  assertSwitchTransition(current, state);

  const households = (await c.query<{ n: number }>("select count(*)::int as n from teka_v2_release.pilot_household where revoked_at is null")).rows[0]!.n;
  if (households < 1 || households > MAX_HOUSEHOLDS) refuse("household_limit", `${households} admitted, need 1 to ${MAX_HOUSEHOLDS}`);

  const calendars = (
    await c.query<{ n: number }>(
      `select count(*)::int as n from teka_v2.calendar_profile_version v join teka_v2.curriculum_release r on r.id = v.release_id and r.status = 'published'
        where v.profile_id = $1`,
      [PILOT_FIXTURE_CALENDAR_PROFILE_ID],
    )
  ).rows[0]!.n;
  if (calendars < 1) refuse("calendar_state", "no published calendar");

  // Every live edition must be canonical and approved for its exact content; at least one must exist.
  const vis = (
    await c.query<{ total: number; good: number }>(
      `select count(*)::int as total,
              count(*) filter (where e.content_origin = 'canonical' and exists (
                select 1 from teka_v2_release.edition_approval p where p.edition_id = e.id and p.content_sha256 = e.content_sha256))::int as good
         from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id`,
    )
  ).rows[0]!;
  if (vis.total < 1) refuse("route_refused", "no visible edition");
  if (vis.good !== vis.total) refuse("route_refused", "a visible edition is not canonical and approved");

  const recorded = [...new Set(await recordedManifests(c))].sort();
  if (recorded.length < 1 || recorded.length > MAX_MANIFESTS) refuse("manifest_candidates_exceeded", `${recorded.length} recorded`);
  assertApprovedManifestSet(a, recorded);
  await verifyManifestStore(store, recorded);

  // Read phase over. Already in the requested state: nothing is written.
  const summary = { state, households, visibleEditions: vis.total, manifests: recorded.length };
  if (current === state) return { ...summary, changed: false };
  await setSwitches(c, switchesFor(state));
  return { ...summary, changed: true };
}

/** Publishes the already imported draft foundations release through the 0024 boundary. Repeat: unchanged. */
export async function publishCalendarRelease(c: pg.Client, releaseId: string, packageSha256: string): Promise<"published" | "unchanged"> {
  const r = await c.query<{ status: string; sha256: string | null }>(
    `select r.status, s.sha256 from teka_v2.curriculum_release r
       left join teka_v2.source_edition s on s.release_id = r.id and s.id = r.id || ':package' where r.id = $1`,
    [releaseId],
  );
  const row = r.rows[0];
  if (!row || row.sha256 !== packageSha256) refuse("calendar_state", "imported release differs from the approved package");
  if (row.status === "published") return "unchanged";
  await c.query("select teka_v2.publish_release($1)", [releaseId]);
  return "published";
}

type Stored = { id: string; content: unknown; content_sha256: string; grade: string; date: string; slot: number; cal: string; source: string; published: boolean; manifest: string | null };

/**
 * `manifestStore`: the exact read-only local store (see verifyManifestStore). Without it, any earlier approval with a
 * different manifest digest still refuses (manifest_would_orphan). Approvals are only ever inserted, never rewritten.
 */
export async function publishPackage(
  c: pg.Client,
  pkg: LoadedPackage,
  a: Pick<VerifiedApproval, "approvalReference" | "operator" | "approvalSha256" | "keySha256" | "approvedBy" | "actorUserId" | "audioGateSha256">,
  manifestStore: string | undefined,
  audio: AudioBinding,
) {
  // TD-72: fail closed before any read: a binding verified for this package and named by the signed envelope.
  const bound = assertAudioBinding(pkg, a, audio);
  const cal = (
    await c.query<{ id: string; year: string; start: string; end: string; from: string; settings: unknown }>(
      `select v.id::text as id, v.academic_year_id as year, v.year_start::text as start, v.year_end::text as end, v.effective_from::text as from, v.settings
         from teka_v2.calendar_profile_version v join teka_v2.curriculum_release r on r.id = v.release_id and r.status = 'published'
        where v.profile_id = $1 and v.version_no = $2`,
      [pkg.calendar.profileId, pkg.calendar.versionNo],
    )
  ).rows[0];
  if (!cal || cal.year !== PILOT_FIXTURE_ACADEMIC_YEAR) refuse("calendar_state", "published calendar version not found");
  const source = await c.query("select 1 from teka_v2.curriculum_release where id = $1 and status = 'published' and academic_year_id = $2", [pkg.sourceReleaseId, cal.year]);
  if (source.rowCount !== 1) refuse("calendar_state", "source release not published");
  const days = expandCalendar(parsed(calendarConfig, cal.settings, "calendar_state"));

  // 0026 keeps ONE approval per edition and the app serves each edition's media from the manifest recorded for it
  // (each edition only from its own approval; MAX_MANIFESTS distinct digests per store). A new digest is safe only if every earlier digest is still served unchanged:
  // refuse unless each one is present and verified in the supplied store (publishing.md).
  const recorded = (await c.query<{ sha: string }>("select distinct media_manifest_sha256 as sha from teka_v2_release.edition_approval")).rows.map((r) => r.sha);
  const earlier = recorded.filter((sha) => sha !== pkg.mediaManifestSha256);
  if (earlier.length > 0) {
    if (!manifestStore) refuse("manifest_would_orphan");
    await verifyManifestStore(manifestStore, [...earlier, pkg.mediaManifestSha256]);
  }
  const known = new Set([...earlier, pkg.mediaManifestSha256]);

  const results: { lessonKey: string; versionNo: number; editionId: string; contentSha256: string; status: "published" | "unchanged" }[] = [];
  const reference = `ref:${a.approvalReference} operator:${a.operator} approval:${a.approvalSha256} key:${a.keySha256.slice(0, 16)}`.slice(0, 300);
  for (const e of pkg.editions) {
    const key = pinKey(e);
    if (e.date < cal.from || calendarDayOn(days, e.date)?.eligible !== true) refuse("route_refused", `${key}: not an eligible day`);
    const old = (
      await c.query<Stored>(
        `select e.id::text as id, e.content, e.content_sha256, e.grade_code as grade, e.assignment_date::text as date, e.slot,
                e.calendar_profile_version_id::text as cal, e.source_release_id as source,
                exists (select 1 from teka_v2_pilot.edition_event x where x.edition_id = e.id and x.kind = 'published') as published,
                (select p.media_manifest_sha256 from teka_v2_release.edition_approval p where p.edition_id = e.id and p.content_sha256 = e.content_sha256) as manifest
           from teka_v2_pilot.lesson_edition e where e.lesson_key = $1 and e.version_no = $2`,
        [e.lessonKey, e.versionNo],
      )
    ).rows[0];
    if (old) {
      const same =
        digestOf(old.content) === e.contentPin && old.grade === e.grade && old.date === e.date && old.slot === e.slot && old.cal === cal.id && old.source === pkg.sourceReleaseId;
      if (!same || !old.published || old.manifest === null || !known.has(old.manifest)) refuse("pin_rewrite", key);
      results.push({ lessonKey: e.lessonKey, versionNo: e.versionNo, editionId: old.id, contentSha256: old.content_sha256, status: "unchanged" });
      continue;
    }
    const visible = (
      await c.query<{ id: string; key: string; version: number }>(
        `select e.id::text as id, e.lesson_key as key, e.version_no as version from teka_v2_pilot.visible_edition v
           join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
          where v.calendar_profile_version_id = $1::uuid and v.grade_code = $2 and v.assignment_date = $3::date and v.slot = $4`,
        [cal.id, e.grade, e.date, e.slot],
      )
    ).rows[0];
    if ((visible ? `${visible.key}@${visible.version}` : null) !== (e.supersedes ? pinKey(e.supersedes) : null)) refuse("route_refused", `${key}: visible edition differs from supersedes`);
    const objectives = await c.query<{ objective_id: string; id: string }>(
      "select objective_id, id::text as id from teka_v2.objective_version where release_id = $1 and grade_code = $2 and objective_id = any($3::text[])",
      [pkg.sourceReleaseId, e.grade, e.content.objectiveIds],
    );
    const byObjective = new Map(objectives.rows.map((o) => [o.objective_id, o.id]));
    if (e.content.objectiveIds.some((id) => !byObjective.has(id))) refuse("route_refused", `${key}: unknown objective`);
    const content = JSON.stringify(e.content);
    const row = (
      await c.query<{ id: string; sha: string }>(
        `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
           assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
         values ($1, $2, $3, $4, $5::date, $6::date, $7::uuid, $8::date, $9, $10, $11::uuid, 'canonical', $12, $13, $14::jsonb, public.teka_jsonb_sha256($14::jsonb), $15, $16::uuid)
         returning id::text as id, content_sha256 as sha`,
        [e.lessonKey, e.versionNo, e.grade, cal.year, cal.start, cal.end, cal.id, e.date, e.slot, pkg.sourceReleaseId, byObjective.get(e.content.objectiveIds[0]!), TEMPLATE_REF, SCHEMA_REF, content, e.content.activities.length, a.actorUserId],
      )
    ).rows[0]!;
    await c.query(
      "insert into teka_v2_release.edition_approval (edition_id, content_sha256, media_manifest_sha256, approved_by, approval_reference) values ($1::uuid, $2, $3, $4, $5)",
      [row.id, row.sha, pkg.mediaManifestSha256, a.approvedBy, reference],
    );
    await c.query(
      `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
       values ($1::uuid, 'published', $2, $3::uuid, $4, $5, $6::uuid, 'editorial_owner')`,
      [row.id, row.sha, visible?.id ?? null, e.resumePolicy, `operator publication approval:${a.approvalSha256} audio-gate:${bound.gateSha256}`, a.actorUserId],
    );
    results.push({ lessonKey: e.lessonKey, versionNo: e.versionNo, editionId: row.id, contentSha256: row.sha, status: "published" });
  }
  return results;
}

export type Invitation = { householdId: string; timeZone: (typeof TIME_ZONES)[number] };

export function parseInvitation(householdId: string, timeZone: string): Invitation {
  return parsed(z.strictObject({ householdId: z.uuid(), timeZone: z.enum(TIME_ZONES) }), { householdId: householdId.toLowerCase(), timeZone }, "invitation_invalid");
}

export async function inviteHousehold(c: pg.Client, i: Invitation): Promise<"invited" | "unchanged"> {
  const t = "teka_v2_release.pilot_household";
  const old = (await c.query<{ zone: string; revoked: boolean }>(`select time_zone as zone, revoked_at is not null as revoked from ${t} where household_id = $1::uuid`, [i.householdId])).rows[0];
  if (old && !old.revoked) return old.zone === i.timeZone ? "unchanged" : refuse("invitation_conflict", "revoke before changing the time zone");
  const n = (await c.query<{ n: number }>(`select count(*)::int as n from ${t} where revoked_at is null`)).rows[0]!.n;
  if (n >= MAX_HOUSEHOLDS) refuse("household_limit");
  await c.query(
    `insert into ${t} (household_id, time_zone) values ($1::uuid, $2)
     on conflict (household_id) do update set time_zone = excluded.time_zone, invited_at = now(), revoked_at = null`,
    [i.householdId, i.timeZone],
  );
  return "invited";
}

export async function revokeHousehold(c: pg.Client, householdId: string): Promise<"revoked" | "unchanged"> {
  const r = await c.query("update teka_v2_release.pilot_household set revoked_at = now() where household_id = $1::uuid and revoked_at is null", [householdId]);
  return r.rowCount === 1 ? "revoked" : "unchanged";
}

export type Switches = { publishedRead: boolean; familyEnrollmentWrite: boolean; familyRead: boolean; familyProgress: boolean };

export const switchesFor = (state: "on" | "read-only" | "off"): Switches => ({
  publishedRead: state !== "off",
  familyEnrollmentWrite: state === "on",
  familyRead: state !== "off",
  familyProgress: state === "on",
});

export async function setSwitches(c: pg.Client, s: Switches): Promise<void> {
  const a = await c.query("update teka_v2.runtime_toggle set published_read = $1, family_enrollment_write = $2 where id = 1", [s.publishedRead, s.familyEnrollmentWrite]);
  const b = await c.query("update teka_v2_release.runtime_toggle set family_read = $1, family_progress = $2 where id = 1", [s.familyRead, s.familyProgress]);
  if (a.rowCount !== 1 || b.rowCount !== 1) refuse("switch_state");
}
