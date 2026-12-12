/**
 * TEKA-V2-P03 pilot media: a FIXTURE-ONLY manifest of audio / illustration bytes and the private,
 * same-origin serving adapter behind GET /api/v2/pilot/media/{sha256}?child={uuid}
 * (docs/v2-phase03/MEDIA.md). Server-only: imported by the pilot media route handler (dynamically, after
 * canUseV2Foundations()) and by a later server-side page that resolves a lesson's media for the player.
 *
 * Isolation. This package is NOT the Phase 02 media-rights catalog (src/shared/contracts/v2/media.ts):
 * it carries no rights, no review status, no release scope and no approval claim. Every entry states
 * releaseEligibility "isolated_evaluation_only"; strict objects refuse anything else (public flags, URLs,
 * paths, rights, review fields). Nothing here makes an asset eligible for a release.
 *
 * Storage. TEKA_V2_PILOT_MEDIA_ROOT is an absolute, normalised directory holding exactly
 *   manifest.json             the "teka-v2-pilot-media/1" manifest (bounded read)
 *   <sha256>.<png|webp|mp3|ogg|wav>   the bytes, named only by their digest and the extension of their MIME
 * The root is resolved once with realpath; every file is a regular, non-symlink file DIRECTLY in it, opened
 * with O_NOFOLLOW, checked against its lstat identity (dev/inode), its manifest size and its SHA-256 before
 * one byte is served. No caller-supplied path, extension or URL ever reaches the filesystem: a request names
 * a digest (64 lower-case hex) that must be a manifest entry; the file name is rebuilt from the manifest.
 *
 * Canonical store (TEKA_V2_RELEASE_MEDIA_ROOT): one immutable directory per approved manifest,
 *   <root>/<sha256 of manifest.json>/{manifest.json, <sha256>.<ext>}
 * so that publishing never removes the media of earlier approvals. A manifest placed directly in <root> still serves an
 * approval of exactly its bytes when <root>/<sha256> does not exist. The subdirectory must be a real directory, never
 * a symlink; its name comes only from an edition_approval row.
 *
 * Fixture store (TEKA-V2-P06C, LOCAL multi-month preview only): with canUseV2Foundations and NOT canUseV2Release, the
 * optional TEKA_V2_PILOT_MEDIA_MANIFESTS lists 1..PILOT_MEDIA_STORE_MAX_MANIFESTS distinct manifest SHA-256 values
 * (comma-separated, exact lower-case hex). TEKA_V2_PILOT_MEDIA_ROOT is then read with the canonical layout
 * <root>/<sha256>/{manifest.json, files}: each listed manifest only from its own real (non-symlink) subdirectory, its
 * bytes hashing exactly to that name (no fallback to <root>). Each manifest is a complete fixture manifest (same
 * schema, eligibility, caps and per-file checks); none is merged with another for a lesson.
 * ORDER-INDEPENDENT (TEKA-V2-P07B1 TD-2): the listing order has no effect. The store is held in canonical order
 * (ascending manifest SHA-256). A lesson is resolved all-or-nothing against ONE manifest in which every one of its
 * media uses resolves (pilotMediaIssues empty); when several do, they must agree on the full entry of every used ref
 * (else the lesson is refused as an O-3 rebinding, review 07-B.1 A-1) and the lowest digest is taken. A media request is served from a manifest holding a PERMITTED
 * ref of its grant (content-addressed: holders of the digest, ascending). Unqualified reads (chooser, mascot,
 * tutorial, editorial reference) use the store's SHARED index: every ref on which all listed manifests holding it agree
 * exactly (same digest and same entry); a ref the manifests disagree on is absent (fail closed), never « the first »;
 * such refs are exposed as PilotFixtureStore.disputed, warned once per store build and reported by media-history-check.
 * Unset: the single-root fixture behaviour, unchanged. Set but malformed: closed (root_invalid). Ignored entirely by
 * the canonical store and whenever canUseV2Foundations is false (production).
 *
 * Exposure. resolvePilotMedia returns the player's PilotMediaAssets (src + French text + dimensions); the
 * root, file names and manifest internals are never returned or logged.
 *
 * Entitlement (pilotMediaGrant, inside the request-context transaction, after child:read). A digest is served
 * only when it is pinned by a media use of a lesson THIS child is entitled to: the visible edition(s) of the
 * child's own open V2 enrollment route on the fixture day, or an edition on which this child already has an
 * attempt row (resume / history). The grant is the set of mediaRefKey values, collected only from editions
 * that re-validate as pilotLesson (digest-bound, activity count), whose pinned sha256 is the requested digest.
 * After commit the manifest must hold at least one of those refs with that digest and kind; otherwise 404.
 */
import { createHash } from "node:crypto";
import { constants as FS } from "node:fs";
import { lstat, open, realpath, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { PilotAudioAsset, PilotIllustrationAsset, PilotMediaAssets } from "@/components/v2/pilot/types";
import type { ContextTx } from "@/server/db/context";
import { problem } from "@/server/http/problem";
import { calendarConfig, type CalendarConfig } from "@/shared/contracts/v2/calendar";
import { recordVersion, safeText, sha256Hex, SHA256_RE } from "@/shared/contracts/v2/common";
import { AUDIO_MAX_BYTES, ILLUSTRATION_MAX_BYTES, mediaId, mediaRefKey, type MediaKind } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotActivity, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_GRADES, PILOT_MAX_PLANS } from "@/shared/contracts/v2/pilot-transport";
import { normalizeUuid } from "../../services/ids";
import { v2CatalogReadable } from "../application/lookup";
import { canUseV2Foundations, canUseV2Release } from "../feature";
import { calendarDayOn, expandCalendar } from "../planning/calendar";
import { pilotClock, type PilotClock } from "../release/clock";
import { programmeLessonDate, routeProgramme } from "../release/programme";

/* ------------------------------------------------------------------ constants */

export const PILOT_MEDIA_SCHEMA = "teka-v2-pilot-media/1" as const;
export const PILOT_MEDIA_ELIGIBILITY = "isolated_evaluation_only" as const;
export const PILOT_MEDIA_ROOT_ENV = "TEKA_V2_PILOT_MEDIA_ROOT";
/* TEKA-V2-P05B canonical store: separate root, schema and eligibility, so a fixture package can never be served
 * to an invited household nor the reverse; the manifest bytes must match a recorded edition approval. */
export const PILOT_MEDIA_RELEASE_ROOT_ENV = "TEKA_V2_RELEASE_MEDIA_ROOT";
/** Canonical shared bundle (mascot, chooser, mouse, tutorial): exact manifest SHA-256; unset = no common assets. */
export const PILOT_MEDIA_RELEASE_COMMON_ENV = "TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256";
export const PILOT_MEDIA_RELEASE_SCHEMA = "teka-v2-release-media/1" as const;
export const PILOT_MEDIA_RELEASE_ELIGIBILITY = "invited_household_pilot" as const;
/** TEKA-V2-P06C fixture store (local multi-month preview): the listed manifest digests, see the header. */
export const PILOT_MEDIA_FIXTURE_MANIFESTS_ENV = "TEKA_V2_PILOT_MEDIA_MANIFESTS";
export const PILOT_MEDIA_MANIFEST_FILE = "manifest.json";
/**
 * Approved manifests tried for ONE media request (all hold the same digest-verified bytes; one suffices). A per-request
 * bound only: it is NOT a limit on how many manifests a store may hold (TEKA-V2-P07B1 TD-4).
 */
export const PILOT_MEDIA_MAX_MANIFEST_CANDIDATES = 16;
/**
 * Hard ceiling on the distinct manifests of ONE store: the fixture list (TEKA_V2_PILOT_MEDIA_MANIFESTS) and the
 * approved digests of the canonical store that the release tools verify (scripts/v2/release-lib.ts MAX_MANIFESTS).
 * Sized far above need (a school year is about 10 monthly packages plus corrections, about 40; several years and
 * grades fit) with measured costs: docs/v2-phase07b1/media/README.md (TEKA-V2-P07B1 TD-4).
 */
export const PILOT_MEDIA_STORE_MAX_MANIFESTS = 512;
/**
 * TD-26 (Phase 07-D, preparatory only): the preview-style fixture store keeps EVERY listed manifest resident. Under the
 * production-like limits (0.75 vCPU / 512 MiB, V8 heap limit 259 MiB) 120 manifests fitted (heap 147 MiB) and 256 aborted
 * with « JavaScript heap out of memory » (docs/v2-phase07c/ops/README.md § 5). From this many listed manifests a store
 * build logs a warning (never a refusal: the list stays valid up to PILOT_MEDIA_STORE_MAX_MANIFESTS). The remedy is the
 * school-year partition (docs/v2-phase07d/release/MEDIA-PARTITION-NOTE.md), not a larger heap.
 */
export const PILOT_FIXTURE_STORE_WARN_MANIFESTS = 96;
/** The warning line for a fixture store of `count` listed manifests, or null below the threshold. Pure; counts only. */
export function pilotFixtureStoreSizeWarning(count: number): string | null {
  if (!(count >= PILOT_FIXTURE_STORE_WARN_MANIFESTS)) return null;
  return `[pilot-media] fixture store: ${count} manifests listed (warning from ${PILOT_FIXTURE_STORE_WARN_MANIFESTS}); every one stays resident and 256 exhausted a 512 MiB heap in the 07-C bench: list one school year only (TD-26)`;
}
/** Parsed manifests kept per process for per-edition (canonical) and single-root loads (LRU; memory bound). */
const INDEX_CACHE_MAX = 64;
/** Sized for five September batches of about 200 refs each (~1000), with 2x headroom (docs/v2-phase03/MEDIA.md). */
export const PILOT_MEDIA_MANIFEST_MAX_BYTES = 1536 * 1024; // 768 bytes per entry at PILOT_MEDIA_MAX_ASSETS
export const PILOT_MEDIA_MAX_ASSETS = 2048;
export const PILOT_MEDIA_ROOT_MAX_LENGTH = 1024;
/** Same-origin route prefix of served bytes (CSP img-src / media-src 'self'). */
export const PILOT_MEDIA_ROUTE = "/api/v2/pilot/media";
/** The only query parameter of a media URL: the child the media is shown to. */
export const PILOT_MEDIA_CHILD_PARAM = "child";

/** Accepted MIME types per kind and the one file extension each maps to. */
export const PILOT_ILLUSTRATION_MIME = { "image/png": "png", "image/webp": "webp" } as const;
export const PILOT_AUDIO_MIME = { "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav" } as const;
const MIME_EXT: Readonly<Record<string, string>> = { ...PILOT_ILLUSTRATION_MIME, ...PILOT_AUDIO_MIME };
/** Per-kind byte caps (the Phase 02 caps; WAV shares the audio cap). */
export const PILOT_MEDIA_MAX_BYTES: Readonly<Record<MediaKind, number>> = { illustration: ILLUSTRATION_MAX_BYTES, audio: AUDIO_MAX_BYTES };

/** The only file names ever opened besides the manifest. */
export const PILOT_MEDIA_FILE_RE = /^([0-9a-f]{64})\.(png|webp|mp3|ogg|wav)$/;

/** Activity text each audio role must transcribe EXACTLY (choice / group / item uses are illustrations). */
export const PILOT_AUDIO_TEXT_FIELD = {
  intro_audio: "introFr",
  prompt_audio: "promptFr",
  help_audio: "helpFr",
  positive_audio: "positiveFr",
  retry_audio: "retryFr",
} as const satisfies Record<string, keyof PilotActivity>;

/* ------------------------------------------------------------------ manifest contract */

const assetCommon = {
  mediaId,
  version: recordVersion,
  sha256: sha256Hex,
  bytes: z.number().int().min(1),
  releaseEligibility: z.literal(PILOT_MEDIA_ELIGIBILITY),
};

export const pilotIllustrationEntry = z.strictObject({
  ...assetCommon,
  kind: z.literal("illustration"),
  mime: z.enum(["image/png", "image/webp"]),
  altFr: safeText(250).refine((v) => Array.from(v).length >= 3, { message: "alt_too_short" }),
  widthPx: z.number().int().min(64).max(4096),
  heightPx: z.number().int().min(64).max(4096),
});

export const pilotAudioEntry = z.strictObject({
  ...assetCommon,
  kind: z.literal("audio"),
  mime: z.enum(["audio/mpeg", "audio/ogg", "audio/wav"]),
  transcriptFr: safeText(2000, { multiline: true }),
  durationMs: z.number().int().min(200).max(600_000),
});

export const pilotMediaEntry = z.discriminatedUnion("kind", [pilotIllustrationEntry, pilotAudioEntry]);
export type PilotMediaEntry = z.infer<typeof pilotMediaEntry>;

/** Everything that describes the BYTES of an entry: aliases sharing a digest must agree on all of it. */
function fileFingerprint(e: PilotMediaEntry): string {
  return e.kind === "illustration"
    ? JSON.stringify([e.kind, e.mime, e.bytes, e.widthPx, e.heightPx])
    : JSON.stringify([e.kind, e.mime, e.bytes, e.durationMs, e.transcriptFr]);
}

export const pilotMediaManifest = z
  .strictObject({
    schema: z.literal(PILOT_MEDIA_SCHEMA),
    assets: z.array(pilotMediaEntry).min(1).max(PILOT_MEDIA_MAX_ASSETS),
  })
  .superRefine((m, ctx) => {
    const issue = (p: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path: p, message });
    const refs = new Set<string>();
    const bySha = new Map<string, string>();
    m.assets.forEach((a, i) => {
      if (a.bytes > PILOT_MEDIA_MAX_BYTES[a.kind]) issue(["assets", i, "bytes"], "too_large");
      const k = mediaRefKey(a);
      if (refs.has(k)) issue(["assets", i], `duplicate_ref:${k}`);
      refs.add(k);
      const fp = fileFingerprint(a);
      const seen = bySha.get(a.sha256);
      if (seen === undefined) bySha.set(a.sha256, fp);
      else if (seen !== fp) issue(["assets", i], `alias_file_mismatch:${a.sha256}`);
    });
  });
export type PilotMediaManifest = z.infer<typeof pilotMediaManifest>;

/** Validate a parsed manifest value (for the generator as well). Issues are "path:message", bounded. */
export function parsePilotMediaManifest(raw: unknown): { ok: true; manifest: PilotMediaManifest } | { ok: false; issues: string[] } {
  const r = pilotMediaManifest.safeParse(raw);
  if (r.success) return { ok: true, manifest: r.data };
  return { ok: false, issues: r.error.issues.slice(0, 20).map((i) => `${i.path.join(".")}:${i.message}`) };
}

/* ------------------------------------------------------------------ index */

const ROOT = Symbol("pilotMediaRoot");
/** Shared fixture-store index only: the real directory holding each digest's file (content-addressed). */
const ROOTS = Symbol("pilotMediaRoots");

/** A loaded manifest. The resolved root sits under a symbol key: never enumerated, never serialised. */
export interface PilotMediaIndex {
  /** By mediaRefKey ("MED2-…@<version>"). */
  readonly byRef: ReadonlyMap<string, PilotMediaEntry>;
  /** By digest (aliases share identical file data, so any one of them describes the bytes). */
  readonly bySha: ReadonlyMap<string, PilotMediaEntry>;
  /** Canonical store only: SHA-256 of the manifest bytes, matched against the recorded edition approvals. */
  readonly manifestSha256?: string;
  readonly [ROOT]: string;
  readonly [ROOTS]?: ReadonlyMap<string, string>;
}

export type PilotMediaIndexRefusal = "disabled" | "root_unset" | "root_invalid" | "manifest_unreadable" | "manifest_too_large" | "manifest_invalid";
export type PilotMediaIndexResult = { ok: true; index: PilotMediaIndex } | { ok: false; reason: PilotMediaIndexRefusal; issues?: string[] };

/**
 * The fixture store's manifest list (header « Fixture store »): null when the store is not in use (canonical store,
 * V2 fixture off, variable unset or empty), "invalid" when the variable is set but not 1..PILOT_MEDIA_STORE_MAX_MANIFESTS
 * distinct exact digests. As listed (callers never depend on the order). Pure; never throws.
 */
export function pilotFixtureManifests(env: Readonly<Record<string, string | undefined>> = process.env): readonly string[] | null | "invalid" {
  if (canUseV2Release(env) || !canUseV2Foundations(env)) return null;
  const value = env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV];
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > PILOT_MEDIA_STORE_MAX_MANIFESTS * 65) return "invalid";
  const list = value.split(",");
  if (list.length > PILOT_MEDIA_STORE_MAX_MANIFESTS || !list.every((d) => SHA256_RE.test(d)) || new Set(list).size !== list.length) return "invalid";
  return Object.freeze(list);
}

/** Build an index from an already-validated manifest and a realpath'd root (tests and loadPilotMediaIndex). */
function buildIndex(manifest: PilotMediaManifest, realRoot: string, manifestSha256?: string): PilotMediaIndex {
  const byRef = new Map<string, PilotMediaEntry>();
  const bySha = new Map<string, PilotMediaEntry>();
  for (const a of manifest.assets) {
    Object.freeze(a); // an index may be shared by requests
    byRef.set(mediaRefKey(a), a);
    if (!bySha.has(a.sha256)) bySha.set(a.sha256, a);
  }
  return Object.freeze({ byRef, bySha, ...(manifestSha256 ? { manifestSha256 } : {}), [ROOT]: realRoot });
}

/** True when `value` holds a C0 control character (U+0000–U+001F) or DEL (U+007F). */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return true;
  }
  return false;
}

function isInside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}

/**
 * The configured root, resolved: absolute, already normalised (no "..", "//", trailing separator), not the
 * filesystem root, no control character, a directory after realpath, and not inside the app's public/ or .next/
 * directories (bytes must never become statically served). Symlinked ANCESTORS are resolved once here (e.g. macOS
 * /var -> /private/var); files inside the root may never be symlinks.
 */
export async function pilotMediaRoot(env: Readonly<Record<string, string | undefined>>): Promise<{ ok: true; root: string } | { ok: false; reason: "root_unset" | "root_invalid" }> {
  const value = env[PILOT_MEDIA_ROOT_ENV];
  if (typeof value !== "string" || value === "") return { ok: false, reason: "root_unset" };
  if (value.length > PILOT_MEDIA_ROOT_MAX_LENGTH || hasControlChar(value)) return { ok: false, reason: "root_invalid" };
  if (!path.isAbsolute(value) || path.normalize(value) !== value || path.parse(value).root === value || value.endsWith(path.sep)) return { ok: false, reason: "root_invalid" };
  try {
    const real = await realpath(value);
    const st = await stat(real);
    if (!st.isDirectory()) return { ok: false, reason: "root_invalid" };
    const app = await realpath(process.cwd()).catch(() => null);
    if (app !== null) for (const d of ["public", ".next"]) if (isInside(real, path.join(/* turbopackIgnore: true */ app, d))) return { ok: false, reason: "root_invalid" };
    return { ok: true, root: real };
  } catch {
    return { ok: false, reason: "root_invalid" };
  }
}

/**
 * Load and validate a manifest. Fails closed with a reason code (never a path) when V2 is off (neither
 * canUseV2Foundations nor canUseV2Release), the root is unset / invalid, or the manifest is unreadable, oversized, not
 * JSON or not valid for the store. `approved` (canonical store only) selects the manifest whose bytes have exactly that
 * SHA-256: <root>/<approved>/, or <root> itself when that subdirectory does not exist. Without it, <root> is read.
 * The manifest file is read (all file checks) and hashed on every call, so it is never served stale; only the parse
 * and validation of identical bytes under the same real directory and store are reused (indexCache).
 */
export async function loadPilotMediaIndex(env: Readonly<Record<string, string | undefined>> = process.env, approved?: string): Promise<PilotMediaIndexResult> {
  const release = canUseV2Release(env);
  if (!release && !canUseV2Foundations(env)) return { ok: false, reason: "disabled" };
  // Same root policy for both stores; only the variable differs.
  // Fixture store: only listed manifests, each from its own subdirectory (unqualified = the shared index).
  const store = release ? null : pilotFixtureManifests(env);
  if (store === "invalid") return { ok: false, reason: "root_invalid" };
  if (store !== null) {
    // Unqualified: the store's shared index (header « Fixture store »), never a listing position.
    if (approved === undefined) {
      const all = await loadPilotFixtureStore(env);
      return all === null ? { ok: false, reason: "root_invalid" } : all.ok ? { ok: true, index: all.store.shared } : all;
    }
    if (!store.includes(approved)) return { ok: false, reason: "root_invalid" };
  } else if (!release) approved = undefined; // the single-root fixture never selects a subdirectory
  const root = await pilotMediaRoot(release ? { [PILOT_MEDIA_ROOT_ENV]: env[PILOT_MEDIA_RELEASE_ROOT_ENV] } : env);
  if (!root.ok) return root;
  let dir = root.root;
  if (store !== null) {
    const own = await approvedDirectory(root.root, approved!, false);
    if (own === null) return { ok: false, reason: "root_invalid" };
    dir = own;
  }
  if (release && approved === undefined) {
    // Shared (unqualified) canonical bundle: only the exact reviewed digest; unset = no common assets.
    const common = env[PILOT_MEDIA_RELEASE_COMMON_ENV];
    if (typeof common !== "string" || !SHA256_RE.test(common)) return { ok: false, reason: "root_unset" };
    approved = common;
  }
  if (release && approved !== undefined) {
    const own = await approvedDirectory(root.root, approved, true);
    if (own === null) return { ok: false, reason: "root_invalid" };
    dir = own;
  }
  return readIndexIn(dir, approved, release, store !== null);
}

/**
 * The validated index of the manifest in `dir` (already resolved by the caller's root policy). `approved`: the exact
 * SHA-256 the bytes must have. Fixture store only (review 06-C S-2): an unchanged manifest file (same dev, inode, size,
 * mtime, ctime as when its bytes were last read, hashed to the listed digest and validated) is not re-read. Asset
 * bytes are still read and SHA-256-verified on every request. The canonical store and the single-root fixture always
 * re-read.
 */
async function readIndexIn(dir: string, approved: string | undefined, release: boolean, storeMode: boolean): Promise<PilotMediaIndexResult> {
  const stamp = storeMode ? await fileStamp(dir, PILOT_MEDIA_MANIFEST_FILE) : null;
  if (stamp !== null) {
    const hit = storeStampCache.get(dir);
    if (hit && hit.stamp === stamp && hit.index.manifestSha256 === approved) return { ok: true, index: hit.index };
  }
  const read = await readRegularFile(dir, PILOT_MEDIA_MANIFEST_FILE, null, PILOT_MEDIA_MANIFEST_MAX_BYTES);
  if (read === "too_large") return { ok: false, reason: "manifest_too_large" };
  if (read === "unavailable") return { ok: false, reason: "manifest_unreadable" };
  const digest = createHash("sha256").update(read).digest("hex");
  if (approved !== undefined && digest !== approved) return { ok: false, reason: "manifest_invalid", issues: ["sha256:not_approved"] };
  // The store is part of the key: the same bytes are validated differently as fixture and as release.
  const key = JSON.stringify([release, dir]);
  const cached = indexCache.get(key);
  indexCache.delete(key);
  if (cached && cached.digest === digest) {
    indexCache.set(key, cached);
    if (stamp !== null) rememberStamp(dir, stamp, cached.index);
    return { ok: true, index: cached.index };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read));
  } catch {
    return { ok: false, reason: "manifest_invalid", issues: ["json:invalid"] };
  }
  const parsed = parsePilotMediaManifest(release ? releaseAsEvaluationShape(raw) : raw);
  if (!parsed.ok) return { ok: false, reason: "manifest_invalid", issues: parsed.issues };
  const index = buildIndex(parsed.manifest, dir, release || storeMode ? digest : undefined);
  // Store manifests live in storeStampCache (bounded by the store ceiling); keeping them out of the LRU below stops a
  // large store from evicting the per-edition (canonical) and single-root indexes, and vice versa.
  if (stamp !== null) rememberStamp(dir, stamp, index);
  else {
    indexCache.set(key, { digest, index });
    if (indexCache.size > INDEX_CACHE_MAX) indexCache.delete(indexCache.keys().next().value!);
  }
  return { ok: true, index };
}

/**
 * The directory holding an approved manifest: the real (non-symlink) subdirectory <root>/<sha>, `root` itself when
 * nothing is there and `fallback` (canonical store only), and null (refused) for anything else.
 */
async function approvedDirectory(root: string, sha: string, fallback: boolean): Promise<string | null> {
  if (!SHA256_RE.test(sha)) return null;
  const dir = path.join(root, sha);
  try {
    const l = await lstat(dir);
    if (!l.isDirectory() || l.isSymbolicLink()) return null;
    return (await realpath(dir)) === dir ? dir : null;
  } catch (e) {
    return fallback && (e as NodeJS.ErrnoException).code === "ENOENT" ? root : null;
  }
}

/**
 * Successfully validated manifests of this server process: bounded (INDEX_CACHE_MAX, least recently used evicted),
 * module-private, holding manifest data only. No household, child, grant or authorisation result is ever cached, and
 * asset bytes are still read and verified on every request. Refusals are not cached.
 */
const indexCache = new Map<string, { digest: string; index: PilotMediaIndex }>();

/** Fixture store: the lstat identity of a store manifest when it was last read and accepted (bounded like indexCache). */
const storeStampCache = new Map<string, { stamp: string; index: PilotMediaIndex }>();
function rememberStamp(dir: string, stamp: string, index: PilotMediaIndex): void {
  storeStampCache.delete(dir);
  storeStampCache.set(dir, { stamp, index });
  // Bounded by the store ceiling (a whole listed store stays resident; the indexes are held by the store anyway).
  if (storeStampCache.size > PILOT_MEDIA_STORE_MAX_MANIFESTS) storeStampCache.delete(storeStampCache.keys().next().value!);
}

/** "dev:ino:size:mtimeNs:ctimeNs" of a regular, non-symlink file directly in `dir`, or null. Never throws. */
async function fileStamp(dir: string, name: string): Promise<string | null> {
  try {
    const l = await lstat(path.join(dir, name), { bigint: true });
    if (!l.isFile() || l.isSymbolicLink()) return null;
    return `${l.dev}:${l.ino}:${l.size}:${l.mtimeNs}:${l.ctimeNs}`;
  } catch {
    return null;
  }
}

/**
 * A release manifest has the fixture entry shape with its own schema and eligibility. Both are required exactly
 * (anything else becomes null and fails validation), then mapped so that one validator checks every other rule.
 */
function releaseAsEvaluationShape(raw: unknown): unknown {
  const m = raw as { schema?: unknown; assets?: unknown } | null;
  if (!m || m.schema !== PILOT_MEDIA_RELEASE_SCHEMA || !Array.isArray(m.assets)) return null;
  const assets = m.assets as unknown[];
  if (!assets.every((a) => (a as { releaseEligibility?: unknown } | null)?.releaseEligibility === PILOT_MEDIA_RELEASE_ELIGIBILITY)) return null;
  return { ...m, schema: PILOT_MEDIA_SCHEMA, assets: assets.map((a) => ({ ...(a as object), releaseEligibility: PILOT_MEDIA_ELIGIBILITY })) };
}

/**
 * An index over an in-memory manifest value and an existing directory (same manifest validation; NO env gate and
 * no root policy). For unit tests and offline generator checks only; the route always uses loadPilotMediaIndex.
 */
export async function buildPilotMediaIndex(manifest: unknown, dir: string): Promise<PilotMediaIndex> {
  const parsed = parsePilotMediaManifest(manifest);
  if (!parsed.ok) throw new PilotMediaError("manifest_invalid", parsed.issues);
  return buildIndex(parsed.manifest, await realpath(dir));
}

/* ------------------------------------------------------------------ bounded, verified reads */

/**
 * Read `name` (a plain file name, never a path) from `dir` (a realpath): regular file, not a symlink, directly in
 * `dir`, opened with O_NOFOLLOW, same dev/inode as its lstat, size <= max (and === expected when given), read
 * exactly, nothing beyond. Never throws.
 */
async function readRegularFile(dir: string, name: string, expected: number | null, max: number): Promise<Uint8Array | "unavailable" | "too_large"> {
  if (name !== path.basename(name) || name === "." || name === ".." || name.includes("\u0000")) return "unavailable";
  if (typeof FS.O_NOFOLLOW !== "number") return "unavailable"; // no symlink-safe open on this platform: fail closed
  const full = path.join(dir, name);
  if (path.dirname(full) !== dir) return "unavailable";
  let fh: FileHandle | undefined;
  try {
    const l = await lstat(full);
    if (!l.isFile() || l.isSymbolicLink()) return "unavailable";
    if (l.size > max) return "too_large";
    if (expected !== null && l.size !== expected) return "unavailable";
    fh = await open(full, FS.O_RDONLY | FS.O_NOFOLLOW);
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== l.dev || st.ino !== l.ino || st.size !== l.size) return "unavailable";
    const size = st.size;
    const buf = new Uint8Array(size);
    let off = 0;
    while (off < size) {
      const { bytesRead } = await fh.read(buf, off, size - off, off);
      if (bytesRead === 0) return "unavailable"; // truncated while reading
      off += bytesRead;
    }
    const probe = new Uint8Array(1);
    if ((await fh.read(probe, 0, 1, size)).bytesRead !== 0) return "unavailable"; // grew while reading
    return buf;
  } catch {
    return "unavailable";
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

export type PilotMediaFile = { ok: true; entry: PilotMediaEntry; body: Uint8Array } | { ok: false; error: "unknown" | "unavailable" | "integrity" };

/**
 * The verified bytes of a manifest digest: unknown digest -> "unknown"; missing / unsafe / wrong-size file ->
 * "unavailable"; bytes whose SHA-256 is not the requested digest -> "integrity". Never throws.
 */
export async function readPilotMediaFile(index: PilotMediaIndex, sha256: string): Promise<PilotMediaFile> {
  if (!SHA256_RE.test(sha256)) return { ok: false, error: "unknown" };
  const entry = index.bySha.get(sha256);
  if (!entry) return { ok: false, error: "unknown" };
  const name = `${entry.sha256}.${MIME_EXT[entry.mime]}`;
  if (!PILOT_MEDIA_FILE_RE.test(name)) return { ok: false, error: "unavailable" };
  const roots = index[ROOTS];
  const dir = roots ? roots.get(entry.sha256) : index[ROOT];
  if (dir === undefined) return { ok: false, error: "unavailable" };
  const read = await readRegularFile(dir, name, entry.bytes, PILOT_MEDIA_MAX_BYTES[entry.kind]);
  if (typeof read === "string") return { ok: false, error: "unavailable" };
  const digest = createHash("sha256").update(read).digest("hex");
  if (digest !== entry.sha256) return { ok: false, error: "integrity" };
  return { ok: true, entry, body: read };
}

/* ------------------------------------------------------------------ HTTP: request, range, response */

/** The validated target of a media request, or null (-> 404): a 64-hex digest segment and exactly one `child` uuid. */
export function pilotMediaRequest(segment: string, url: URL): { sha256: string; childId: string } | null {
  if (typeof segment !== "string" || !SHA256_RE.test(segment)) return null;
  const keys = [...url.searchParams.keys()];
  if (keys.length !== 1 || keys[0] !== PILOT_MEDIA_CHILD_PARAM) return null;
  const childId = normalizeUuid(url.searchParams.get(PILOT_MEDIA_CHILD_PARAM));
  return childId ? { sha256: segment, childId } : null;
}

/** Same-origin src of a digest for a child (the shape the route accepts). */
export function pilotMediaSrc(sha256: string, childId: string): string {
  const cid = normalizeUuid(childId);
  if (!SHA256_RE.test(sha256) || !cid) throw new PilotMediaError("src_invalid");
  return `${PILOT_MEDIA_ROUTE}/${sha256}?${PILOT_MEDIA_CHILD_PARAM}=${cid}`;
}

/**
 * One simple byte range (RFC 9110 §14.1.2): "bytes=a-b", "bytes=a-" or "bytes=-n". Anything else (absent, other
 * unit, multiple ranges, malformed, a > b) is "none" (the whole file, 200), as the RFC allows a server to ignore it.
 */
export function parseByteRange(header: string | null, size: number): { start: number; end: number } | "none" | "unsatisfiable" {
  if (header === null) return "none";
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header.trim());
  if (!m) return "none";
  const [a, b] = [m[1]!, m[2]!];
  if (a === "" && b === "") return "none";
  if (a === "") {
    const n = Number(b);
    if (n === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(a);
  if (b !== "" && Number(b) < start) return "none";
  if (start >= size) return "unsatisfiable";
  return { start, end: b === "" ? size - 1 : Math.min(Number(b), size - 1) };
}

function mediaHeaders(entry: PilotMediaEntry, requestId: string): Headers {
  return new Headers({
    "Cache-Control": "private, no-store, max-age=0",
    Pragma: "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Content-Type": entry.mime,
    ETag: `"sha256-${entry.sha256}"`,
    "X-Request-Id": requestId,
  });
}

/** 200 (whole file), 206 (one satisfiable range) or 416, for already-verified bytes. */
export function pilotMediaResponse(entry: PilotMediaEntry, body: Uint8Array, req: Request, requestId: string): Response {
  const headers = mediaHeaders(entry, requestId);
  const size = body.byteLength;
  const ifRange = req.headers.get("if-range");
  const range = ifRange !== null && ifRange !== headers.get("ETag") ? "none" : parseByteRange(req.headers.get("range"), size);
  if (range === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${size}`);
    headers.set("Content-Length", "0");
    headers.delete("Content-Type");
    return new Response(null, { status: 416, headers });
  }
  if (range === "none") {
    headers.set("Content-Length", String(size));
    return new Response(new Uint8Array(body), { status: 200, headers });
  }
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  headers.set("Content-Length", String(range.end - range.start + 1));
  return new Response(body.slice(range.start, range.end + 1), { status: 206, headers });
}

/**
 * After authorisation AND entitlement (pilotMediaGrant), and after the request transaction has committed (no
 * database connection is held during disk I/O): load the index, require a permitted alias of the granted digest
 * (pilotMediaPermittedEntry), read + verify the bytes, answer. Never throws. Canonical store: only the manifests
 * recorded in an approval of a granting edition, each permitted only for the refs of the editions it approves. No
 * permitted alias, unknown digest, V2 off, root / manifest unusable, missing / unsafe file -> 404; bytes that fail
 * their digest -> 500 (a broken store is a server fault, not an absent resource). Bodies of refusals carry no path,
 * digest or reason.
 */
export async function servePilotMedia(grant: PilotMediaGrant, req: Request, requestId: string, env: Readonly<Record<string, string | undefined>> = process.env): Promise<Response> {
  try {
    const store = pilotFixtureManifests(env);
    if (store === "invalid") return problem(404, "not_found", { requestId });
    if (store !== null) {
      // Fixture store: closed as a whole, like the pages (review 06-C S-6): any listed manifest that does not load -> 404.
      // Content-addressed and order-independent: only the manifests holding this digest, in canonical order.
      const all = await loadPilotFixtureStore(env);
      if (!all?.ok) return problem(404, "not_found", { requestId });
      for (const index of all.store.holders.get(grant.sha256) ?? []) {
        if (!pilotMediaPermittedEntry(index, grant)) continue;
        const file = await readPilotMediaFile(index, grant.sha256);
        if (file.ok) return pilotMediaResponse(file.entry, file.body, req, requestId);
        if (file.error === "integrity") return problem(500, "internal_error", { requestId });
      }
      return problem(404, "not_found", { requestId });
    }
    const candidates: readonly { manifest: string | undefined; grant: PilotMediaGrant }[] = canUseV2Release(env)
      ? (grant.approvals ?? []).slice(0, PILOT_MEDIA_MAX_MANIFEST_CANDIDATES).map((a) => ({ manifest: a.manifestSha256, grant: { sha256: grant.sha256, refs: a.refs } }))
      : [{ manifest: undefined, grant }];
    for (const c of candidates) {
      const loaded = await loadPilotMediaIndex(env, c.manifest);
      if (!loaded.ok || !pilotMediaPermittedEntry(loaded.index, c.grant)) continue;
      const file = await readPilotMediaFile(loaded.index, grant.sha256);
      if (file.ok) return pilotMediaResponse(file.entry, file.body, req, requestId);
      if (file.error === "integrity") return problem(500, "internal_error", { requestId });
    }
    return problem(404, "not_found", { requestId });
  } catch {
    return problem(500, "internal_error", { requestId });
  }
}

/* ------------------------------------------------------------------ entitlement */

/** Most recent attempt-bearing editions of one child considered for history media (bounded; older history: 404). */
export const PILOT_MEDIA_HISTORY_EDITIONS = 32;

/** One permitted media use: the exact pinned ref and the kind it must resolve to. */
export type PilotMediaGrantRef = { readonly key: string; readonly kind: MediaKind };

/**
 * What a request may be served: the requested digest and the refs (mediaRefKey + kind) that pin it in lessons this
 * child is entitled to. Built only by pilotMediaGrant / pilotMediaGrantFrom; never from request input alone.
 */
export type PilotMediaGrant = { readonly sha256: string; readonly refs: readonly PilotMediaGrantRef[]; readonly approvals?: readonly PilotMediaApproval[] };

/** Canonical store: one approved manifest and the refs of the granting editions approved with it. */
export type PilotMediaApproval = { readonly manifestSha256: string; readonly refs: readonly PilotMediaGrantRef[] };

/** The approved manifest digest of each edition whose approval matches its content (RLS decides the editions seen). */
export async function releaseManifestsByEdition(tx: ContextTx, editionIds: readonly string[]): Promise<Map<string, string>> {
  if (editionIds.length === 0) return new Map();
  const r = await tx.execute<{ id: string; sha: string }>(sql`
    select a.edition_id::text as id, a.media_manifest_sha256 as sha from teka_v2_release.edition_approval a
      join teka_v2_pilot.lesson_edition e on e.id = a.edition_id and e.content_sha256 = a.content_sha256
     where a.edition_id in (${sql.join(
       editionIds.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})`);
  return new Map(r.rows.map((row) => [row.id, row.sha]));
}

/** Canonical requests: attach the approved manifests of the granting editions (none: no grant). Bounded. */
export async function withReleaseApprovals(tx: ContextTx, grant: PilotMediaGrant | null, rows: readonly PilotMediaEditionRow[]): Promise<PilotMediaGrant | null> {
  if (!grant || !canUseV2Release()) return grant;
  const granting = rows.filter((row) => row.id !== undefined && pilotMediaGrantFrom([row], grant.sha256) !== null);
  const manifests = await releaseManifestsByEdition(tx, [...new Set(granting.map((row) => row.id!))]);
  const byManifest = new Map<string, PilotMediaEditionRow[]>();
  for (const row of granting) {
    const manifest = manifests.get(row.id!);
    if (manifest !== undefined) byManifest.set(manifest, [...(byManifest.get(manifest) ?? []), row]);
  }
  const approvals = [...byManifest]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, PILOT_MEDIA_MAX_MANIFEST_CANDIDATES)
    .map(([manifestSha256, approved]) => ({ manifestSha256, refs: pilotMediaGrantFrom(approved, grant.sha256)!.refs }));
  return approvals.length === 0 ? null : { ...grant, approvals };
}

/** An edition row as the grant reads it (content re-validated here, never trusted). */
export type PilotMediaEditionRow = { id?: string; content: unknown; activity_count: number; digest_ok: boolean };

/**
 * The grant of `sha256` over already entitlement-filtered edition rows (pure). Rows whose digest does not bind
 * their content, that do not parse as pilotLesson or whose activity count differs contribute nothing; from the
 * rest, every pilotMediaUses ref whose PINNED sha256 is the requested digest. null when nothing pins it.
 */
export function pilotMediaGrantFrom(rows: readonly PilotMediaEditionRow[], sha256: string): PilotMediaGrant | null {
  if (!SHA256_RE.test(sha256)) return null;
  const refs = new Map<string, PilotMediaGrantRef>();
  for (const row of rows) {
    if (row.digest_ok !== true) continue;
    const parsed = pilotLesson.safeParse(row.content);
    if (!parsed.success || parsed.data.activities.length !== row.activity_count) continue;
    for (const u of pilotMediaUses(parsed.data)) {
      if (u.ref.sha256 !== sha256) continue;
      const key = mediaRefKey(u.ref);
      refs.set(`${key}#${u.kind}`, Object.freeze({ key, kind: u.kind }));
    }
  }
  return refs.size === 0 ? null : Object.freeze({ sha256, refs: Object.freeze([...refs.values()]) });
}

/**
 * The manifest entry of a granted ref (exact mediaRefKey, same kind, same digest), or null. Unrelated aliases of the
 * same bytes do not count: at least one PERMITTED ref must be a manifest entry with exactly this digest.
 */
export function pilotMediaPermittedEntry(index: PilotMediaIndex, grant: PilotMediaGrant): PilotMediaEntry | null {
  if (!SHA256_RE.test(grant.sha256)) return null;
  for (const r of grant.refs) {
    const e = index.byRef.get(r.key);
    if (e && e.kind === r.kind && e.sha256 === grant.sha256) return e;
  }
  return null;
}

/**
 * The family read gate of the pilot (the read half of family.ts pilotGate, restated: that module is not shared):
 * 0025 present and usable by this role (asked through the catalog, never a 3F000 abort), the Phase 02 catalog
 * readable with published_read on, then teka_v2_pilot.family_open(false).
 */
async function pilotReadOpen(tx: ContextTx): Promise<boolean> {
  const s = await tx.execute<{ ok: boolean }>(sql`
    select coalesce((
      select case when has_schema_privilege(n.oid, 'USAGE')
                  then to_regprocedure('teka_v2_pilot.family_open(boolean)') is not null
                       and has_function_privilege(to_regprocedure('teka_v2_pilot.family_open(boolean)'), 'EXECUTE')
                  else false end
        from pg_catalog.pg_namespace n where n.nspname = 'teka_v2_pilot'), false) as ok`);
  if (s.rows[0]?.ok !== true) return false;
  if (!(await v2CatalogReadable(tx))) return false;
  const t = await tx.execute<{ published_read: boolean }>(sql`select published_read from teka_v2.runtime_toggle where id = 1`);
  if (t.rows[0]?.published_read !== true) return false;
  const f = await tx.execute<{ r: boolean; cls: string | null }>(sql`select teka_v2_pilot.family_open(false) as r, public.teka_database_purpose_class() as cls`);
  // As family.ts: the fixture capability never serves a canonical database.
  if (canUseV2Foundations() && f.rows[0]?.cls !== "fictional_fixture") return false;
  return f.rows[0]?.r === true;
}

type MediaRoute = { calendarVersionId: string; gradeCode: string; startDate: string | null; config: CalendarConfig };

/**
 * THIS child's open V2 enrollment route (explicit household + child; the sidecar's RLS filters as well): a pilot
 * grade, a calendar version of a published release whose config passes the contract for the enrollment's year.
 * None, more than one, or anything invalid: null (no media).
 */
async function childRoute(tx: ContextTx, scope: { householdId: string; childId: string }): Promise<MediaRoute | null> {
  const r = await tx.execute<{
    grade_code: string;
    calendar_profile_version_id: string;
    academic_year_id: string;
    start_date: string | null;
    settings: unknown;
    calendar_year: string | null;
    published: boolean | null;
  }>(sql`
    select e.grade_code, e.calendar_profile_version_id::text as calendar_profile_version_id, e.academic_year_id,
           e.start_date::text as start_date, v.settings, v.academic_year_id as calendar_year, (r.status = 'published') as published
      from teka_v2.child_grade_enrollment e
      left join teka_v2.calendar_profile_version v on v.id = e.calendar_profile_version_id
      left join teka_v2.curriculum_release r on r.id = v.release_id
     where e.household_id = ${scope.householdId}::uuid and e.child_id = ${scope.childId}::uuid and e.closed_at is null
     limit 2`);
  if (r.rows.length !== 1) return null;
  const e = r.rows[0]!;
  if (e.published !== true || e.calendar_year !== e.academic_year_id || !(PILOT_GRADES as readonly string[]).includes(e.grade_code)) return null;
  const parsed = calendarConfig.safeParse(e.settings);
  if (!parsed.success || parsed.data.academicYear !== e.academic_year_id) return null;
  return { calendarVersionId: e.calendar_profile_version_id, gradeCode: e.grade_code, startDate: e.start_date, config: parsed.data };
}

/**
 * The request's day when the route's calendar makes it an eligible day on or after the start date (as family.ts);
 * programme (TEKA-V2-P09A): the lesson date of the household's pilot day, exactly as family.ts pilotDayFor.
 */
async function routeDay(tx: ContextTx, route: MediaRoute, clock: PilotClock): Promise<string | null> {
  // TEKA-V2-P10A: the programme narrowed to this route's last published date (routeProgramme), exactly as family.ts.
  if (clock.mode === "canonical" && clock.programme) return programmeLessonDate(expandCalendar(route.config), await routeProgramme(tx, route, clock.programme));
  const day = clock.day;
  if (day === null) return null;
  if (route.startDate !== null && day < route.startDate) return null;
  const d = calendarDayOn(expandCalendar(route.config), day);
  return d && d.eligible ? day : null;
}

const editionCols = sql`e.id::text as id, e.content, e.activity_count, (public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok`;

/**
 * Entitlement of one already child:read-authorised, non-archived child to one digest, inside the request-context
 * transaction (teka_app, RLS on every statement; the explicit predicates below are a second, child-scoped filter
 * because the 0025 editorial family-read policies are scoped to ANY open enrollment the adult can see):
 *   1. the pilot read gate is open (else null);
 *   2. the child's own open V2 enrollment route (grade + calendar profile version) is valid (else null);
 *   3. editions pinned to that route only:
 *      a. the visible edition(s) of the route on the fixture day (slots 1..PILOT_MAX_PLANS), when the day is an
 *         eligible day of the route's calendar on or after the start date;
 *      b. editions on which THIS child (household + child) already has an attempt row on this route (resume and
 *         history; the PILOT_MEDIA_HISTORY_EDITIONS most recent). Whether a withdrawn / superseded edition stays
 *         readable is decided by RLS (lesson_edition_family_read); edition_event (resume policy) is staff-only.
 *   SQL only pre-filters on the digest text; pilotMediaGrantFrom re-validates every row and collects the refs.
 * Returns null (the caller answers the generic 404) when nothing pins the digest for this child. No file I/O.
 */
export async function pilotMediaGrant(tx: ContextTx, scope: { householdId: string; childId: string }, sha256: string): Promise<PilotMediaGrant | null> {
  const householdId = normalizeUuid(scope.householdId);
  const childId = normalizeUuid(scope.childId);
  if (!householdId || !childId || !SHA256_RE.test(sha256)) return null;
  const clock = await pilotClock(tx, householdId);
  if (!clock || !(await pilotReadOpen(tx))) return null;
  // History: fixture grants stay on the current route; canonical ones keep earlier grades' attempts readable.
  const sameRoute = (alias: "a" | "e", r: MediaRoute) =>
    clock.mode === "canonical" ? sql`true` : sql`${sql.raw(alias)}.calendar_profile_version_id = ${r.calendarVersionId}::uuid and ${sql.raw(alias)}.grade_code = ${r.gradeCode}`;
  const route = await childRoute(tx, { householdId, childId });
  if (!route) return null;

  const rows: PilotMediaEditionRow[] = [];
  const day = await routeDay(tx, route, clock);
  // TEKA-V2-P09A (review 13): a programme with no servable day (not started, empty or future window) is CLOSED, as the
  // child view: no media at all, history included.
  if (!day && clock.mode === "canonical" && clock.programme) return null;
  if (day) {
    const v = await tx.execute<PilotMediaEditionRow>(sql`
      select ${editionCols}
        from teka_v2_pilot.visible_edition v
        join teka_v2_pilot.lesson_edition e
          on e.id = v.edition_id and e.calendar_profile_version_id = v.calendar_profile_version_id and e.grade_code = v.grade_code
         and e.assignment_date = v.assignment_date and e.slot = v.slot
       where v.calendar_profile_version_id = ${route.calendarVersionId}::uuid and v.grade_code = ${route.gradeCode}
         and v.assignment_date = ${day}::date and v.slot between 1 and ${PILOT_MAX_PLANS}
         and strpos(e.content::text, ${sha256}) > 0
       order by v.slot
       limit ${PILOT_MAX_PLANS}`);
    rows.push(...v.rows);
  }
  const h = await tx.execute<PilotMediaEditionRow>(sql`
    select ${editionCols}
      from teka_v2_pilot.lesson_edition e
     where ${sameRoute("e", route)}
       and e.id in (select a.edition_id
                      from teka_v2_pilot.lesson_attempt a
                     where a.household_id = ${householdId}::uuid and a.child_id = ${childId}::uuid
                       and ${sameRoute("a", route)}
                     order by a.started_at desc, a.id desc
                     limit ${PILOT_MEDIA_HISTORY_EDITIONS})
       and strpos(e.content::text, ${sha256}) > 0
     order by e.id
     limit ${PILOT_MEDIA_HISTORY_EDITIONS}`);
  rows.push(...h.rows);
  return withReleaseApprovals(tx, pilotMediaGrantFrom(rows, sha256), rows);
}

/* ------------------------------------------------------------------ lesson resolution */

export class PilotMediaError extends Error {
  constructor(
    readonly code: PilotMediaIndexRefusal | "lesson_invalid" | "child_invalid" | "src_invalid" | "unresolved",
    readonly issues: readonly string[] = [],
  ) {
    super(`pilot media refused: ${code}`);
    this.name = "PilotMediaError";
  }
}

/**
 * Every reason a validated lesson's media does not resolve against the index (empty = all resolve). Per use of
 * pilotMediaUses (repeats included): the exact pinned ref (mediaId@version) is a manifest entry, of the kind the
 * use requires, with the pinned sha256; an audio use with an activity text (intro / prompt / help / positive /
 * retry) has a transcript EXACTLY equal to that text. Issue codes name the activity, role and ref, never a path.
 */
export function pilotMediaIssues(content: PilotLesson, index: PilotMediaIndex): string[] {
  const issues: string[] = [];
  const activities = new Map(content.activities.map((a) => [a.key, a] as const));
  for (const u of pilotMediaUses(content)) {
    const key = mediaRefKey(u.ref);
    const at = `${u.activityKey}:${u.role}:${key}`;
    const e = index.byRef.get(key);
    if (!e) {
      issues.push(`missing:${at}`);
      continue;
    }
    if (e.kind !== u.kind) issues.push(`kind_mismatch:${at}`);
    if (e.sha256 !== u.ref.sha256) issues.push(`digest_mismatch:${at}`);
    if (e.kind === "audio" && Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role)) {
      const field = PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD];
      const text: string | undefined = activities.get(u.activityKey)?.[field];
      if (text !== e.transcriptFr) issues.push(`transcript_mismatch:${at}`);
    }
  }
  return issues;
}

/** True when every media use of `lesson` resolves in `index` (pilotMediaIssues would be empty). Pure, no allocation of issues. */
function resolvesAll(lesson: PilotLesson, index: PilotMediaIndex, activities: ReadonlyMap<string, PilotActivity>): boolean {
  for (const u of pilotMediaUses(lesson)) {
    const e = index.byRef.get(mediaRefKey(u.ref));
    if (!e || e.kind !== u.kind || e.sha256 !== u.ref.sha256) return false;
    if (e.kind === "audio" && Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role)) {
      const field = PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD];
      if (activities.get(u.activityKey)?.[field] !== e.transcriptFr) return false;
    }
  }
  return true;
}

/** Canonical (order-independent) order of indexes: ascending manifest SHA-256; indexes without one keep their place after. */
function canonicalOrder(indexes: readonly PilotMediaIndex[]): readonly PilotMediaIndex[] {
  const key = (i: PilotMediaIndex) => i.manifestSha256 ?? "~";
  for (let i = 1; i < indexes.length; i++) if (key(indexes[i - 1]!) > key(indexes[i]!)) return [...indexes].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return indexes;
}

/**
 * Every manifest of `indexes` that resolves `lesson`, and the uses on which they do not agree on the FULL entry
 * (review 07-B.1 A-1: alt text, dimensions, bytes, mime, ... ; canonical JSON, key order aside). Pure.
 */
function lessonResolution(lesson: PilotLesson, indexes: readonly PilotMediaIndex[]): { resolving: readonly PilotMediaIndex[]; conflicts: string[] } {
  const activities = new Map(lesson.activities.map((a) => [a.key, a] as const));
  const resolving = canonicalOrder(indexes).filter((idx) => resolvesAll(lesson, idx, activities));
  const conflicts: string[] = [];
  if (resolving.length > 1) {
    const seen = new Set<string>();
    for (const u of pilotMediaUses(lesson)) {
      const key = mediaRefKey(u.ref);
      if (seen.has(key)) continue;
      seen.add(key);
      const first = entryKey(resolving[0]!.byRef.get(key)!);
      if (resolving.some((idx) => entryKey(idx.byRef.get(key)!) !== first)) conflicts.push(`entry_conflict:${u.activityKey}:${u.role}:${key}`);
    }
  }
  return { resolving, conflicts };
}

/**
 * The index in which every media use of `lesson` resolves (pilotMediaIssues empty), or null. Pure and independent of
 * the order of `indexes` (TD-2). When several manifests resolve it they must agree on the full entry of every ref the
 * lesson uses (review 07-B.1 A-1): a disagreement is an O-3 rebinding (same id@version and digest, other text or
 * dimensions) and the lesson is REFUSED (null; pilotMediaClosestIssues names the refs as entry_conflict), never decided
 * by whichever digest sorts first. When they agree, the lowest manifest SHA-256 is returned (identical display).
 */
export function pilotMediaIndexFor(lesson: PilotLesson, indexes: readonly PilotMediaIndex[]): PilotMediaIndex | null {
  const r = lessonResolution(lesson, indexes);
  return r.conflicts.length === 0 ? (r.resolving[0] ?? null) : null;
}

/**
 * Why `lesson` resolves in none of `indexes`: the issues of the CLOSEST manifest (fewest issues; ties: lowest manifest
 * SHA-256), [] when one resolves it. Order-independent (TD-2); for editor / operator reports, never sent to families.
 */
export function pilotMediaClosestIssues(lesson: PilotLesson, indexes: readonly PilotMediaIndex[]): string[] {
  const r = lessonResolution(lesson, indexes);
  if (r.conflicts.length > 0) return r.conflicts;
  let best: string[] | null = null;
  for (const idx of canonicalOrder(indexes)) {
    const issues = pilotMediaIssues(lesson, idx);
    if (issues.length === 0) return [];
    if (best === null || issues.length < best.length) best = issues;
  }
  return best ?? ["no_manifest_served"];
}

/**
 * A loaded fixture store (header « Fixture store »), independent of the listing order:
 *   indexes  every listed manifest, ascending manifest SHA-256;
 *   holders  content-addressed: digest -> the indexes holding an entry with that digest (ascending);
 *   shared   refs on which every listed manifest holding them agrees exactly (same entry); each digest's file is read
 *            from a manifest directory that lists it. A ref the manifests disagree on is left out (fail closed).
 */
export type PilotFixtureStore = {
  readonly indexes: readonly PilotMediaIndex[];
  readonly holders: ReadonlyMap<string, readonly PilotMediaIndex[]>;
  readonly shared: PilotMediaIndex;
  /** Refs left out of `shared` because the manifests holding them disagree (sorted; review 07-B.1 A-2). */
  readonly disputed: readonly string[];
};
export type PilotFixtureStoreResult = { ok: true; store: PilotFixtureStore } | { ok: false; reason: PilotMediaIndexRefusal; issues?: string[] };

/** Listed manifests checked in parallel per store load (bounded: file descriptors and cold-start read buffers). */
const STORE_LOAD_CONCURRENCY = 8;

/** One store object per process for the current set of loaded indexes (rebuilt only when a manifest index changes). */
let storeCache: { root: string; indexes: readonly PilotMediaIndex[]; store: PilotFixtureStore } | null = null;

function sameIndexes(a: readonly PilotMediaIndex[], b: readonly PilotMediaIndex[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Canonical JSON of an entry (sorted keys), so key order in a manifest file never makes two identical entries differ. */
function entryKey(e: PilotMediaEntry): string {
  return JSON.stringify(Object.keys(e).sort().map((k) => [k, (e as Record<string, unknown>)[k]]));
}

function buildStore(root: string, indexes: readonly PilotMediaIndex[]): PilotFixtureStore {
  const holders = new Map<string, PilotMediaIndex[]>();
  const refs = new Map<string, { entry: PilotMediaEntry; key: string } | null>(); // null: the manifests disagree
  const roots = new Map<string, string>();
  for (const index of indexes) {
    for (const sha of index.bySha.keys()) {
      const list = holders.get(sha);
      if (list) list.push(index);
      else holders.set(sha, [index]);
      if (!roots.has(sha)) roots.set(sha, index[ROOT]);
    }
    for (const [ref, entry] of index.byRef) {
      const seen = refs.get(ref);
      if (seen === null) continue;
      const key = entryKey(entry);
      if (seen === undefined) refs.set(ref, { entry, key });
      else if (seen.key !== key) refs.set(ref, null);
    }
  }
  const byRef = new Map<string, PilotMediaEntry>();
  const bySha = new Map<string, PilotMediaEntry>();
  for (const [ref, v] of refs) {
    if (v === null) continue;
    byRef.set(ref, v.entry);
    // The shared index describes a digest by an agreed entry; a digest whose only refs are disputed is absent.
    if (!bySha.has(v.entry.sha256)) bySha.set(v.entry.sha256, v.entry);
  }
  for (const list of holders.values()) Object.freeze(list);
  const shared: PilotMediaIndex = Object.freeze({ byRef, bySha, [ROOT]: root, [ROOTS]: roots });
  const disputed = Object.freeze([...refs].filter(([, v]) => v === null).map(([ref]) => ref).sort());
  return Object.freeze({ indexes, holders, shared, disputed });
}

/**
 * Fixture store only: every listed manifest loaded and checked (each call: file identity re-checked, a changed manifest
 * re-read and re-hashed; see loadPilotMediaIndex), assembled as PilotFixtureStore. null when the store is not in use.
 * Fails closed as a whole: a malformed list or ANY listed manifest that does not load is a refusal (reason of the first
 * failure in canonical order), never a silently smaller store.
 */
export async function loadPilotFixtureStore(env: Readonly<Record<string, string | undefined>> = process.env): Promise<PilotFixtureStoreResult | null> {
  const list = pilotFixtureManifests(env);
  if (list === null) return null;
  if (list === "invalid") return { ok: false, reason: "root_invalid" };
  // The root policy once per call (not once per manifest), then each listed manifest from its own subdirectory with
  // exactly loadPilotMediaIndex(env, digest)'s checks, STORE_LOAD_CONCURRENCY at a time.
  const root = await pilotMediaRoot(env);
  if (!root.ok) return root;
  const sorted = [...list].sort();
  const results = new Array<PilotMediaIndexResult>(sorted.length);
  let next = 0;
  const worker = async () => {
    while (next < sorted.length) {
      const i = next++;
      const digest = sorted[i]!;
      const own = await approvedDirectory(root.root, digest, false);
      results[i] = own === null ? { ok: false, reason: "root_invalid" } : await readIndexIn(own, digest, false, true);
    }
  };
  await Promise.all(Array.from({ length: Math.min(STORE_LOAD_CONCURRENCY, sorted.length) }, worker));
  const indexes: PilotMediaIndex[] = [];
  for (const r of results) {
    if (!r.ok) return r;
    indexes.push(r.index);
  }
  const cached = storeCache;
  if (cached && cached.root === root.root && sameIndexes(cached.indexes, indexes)) return { ok: true, store: cached.store };
  const store = buildStore(root.root, Object.freeze(indexes));
  storeCache = { root: root.root, indexes: store.indexes, store };
  // TD-26: once per store build (not per request), a count only.
  const size = pilotFixtureStoreSizeWarning(indexes.length);
  if (size) console.warn(size);
  // Once per store build (not per request): unqualified reads (mascot, chooser, tutorial) of these refs answer 404.
  // Ref keys only, never a path or digest of the store.
  if (store.disputed.length > 0) {
    console.warn(`[pilot-media] fixture store: ${store.disputed.length} disputed ref(s) left out of the shared index: ${store.disputed.slice(0, 20).join(", ")}${store.disputed.length > 20 ? ", ..." : ""}`);
  }
  return { ok: true, store };
}

/**
 * Fixture store only (header « Fixture store »): every listed manifest's index, in canonical order (ascending manifest
 * SHA-256; the listing order has no effect). null when the store is not in use (the caller keeps its single-index
 * path). Fails closed as a whole, as loadPilotFixtureStore.
 */
export async function loadPilotFixtureIndexes(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<{ ok: true; indexes: readonly PilotMediaIndex[] } | { ok: false; reason: PilotMediaIndexRefusal; issues?: string[] } | null> {
  const all = await loadPilotFixtureStore(env);
  if (all === null || !all.ok) return all;
  return { ok: true, indexes: all.store.indexes };
}

/**
 * The media check of an editorial draft (TD-2): fixture store -> resolved when ANY listed manifest resolves the whole
 * lesson (exactly the player's rule), else the closest manifest's issues; otherwise the single index of this server.
 * Order-independent. { ok: false } when no index can be loaded (reason code only).
 */
export async function checkPilotLessonMedia(
  lesson: PilotLesson,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<{ ok: true; issues: string[]; manifestSha256?: string } | { ok: false; reason: PilotMediaIndexRefusal }> {
  const all = await loadPilotFixtureStore(env);
  if (all !== null) {
    if (!all.ok) return { ok: false, reason: all.reason };
    const idx = pilotMediaIndexFor(lesson, all.store.indexes);
    return idx ? { ok: true, issues: [], manifestSha256: idx.manifestSha256! } : { ok: true, issues: pilotMediaClosestIssues(lesson, all.store.indexes) };
  }
  const one = await loadPilotMediaIndex(env);
  if (!one.ok) return { ok: false, reason: one.reason };
  return { ok: true, issues: pilotMediaIssues(lesson, one.index), ...(one.index.manifestSha256 ? { manifestSha256: one.index.manifestSha256 } : {}) };
}

/**
 * The player's media map for one lesson shown to one child: { illustrations, audio } keyed by mediaRefKey, each
 * with its same-origin src (/api/v2/pilot/media/<sha256>?child=<uuid>) and its French text (+ dimensions).
 * All-or-nothing: any unresolved use throws PilotMediaError("unresolved", issues); an unusable index throws with
 * its refusal code. It does NOT authorise the child (the calling page must, with withActor + authorizeRead) and does
 * NOT read the media bytes (the route verifies them on every fetch, under its own authorisation).
 */
export async function resolvePilotMedia(content: unknown, childId: string, index?: PilotMediaIndex): Promise<PilotMediaAssets> {
  const lesson = pilotLesson.safeParse(content);
  if (!lesson.success) throw new PilotMediaError("lesson_invalid");
  const cid = normalizeUuid(childId);
  if (!cid) throw new PilotMediaError("child_invalid");
  let idx = index;
  if (!idx) {
    const store = await loadPilotFixtureIndexes();
    if (store !== null) {
      // Fixture store: the manifest that resolves the whole lesson (order-independent; all-or-nothing as below).
      if (!store.ok) throw new PilotMediaError(store.reason, store.issues);
      const found = pilotMediaIndexFor(lesson.data, store.indexes);
      if (!found) throw new PilotMediaError("unresolved", pilotMediaClosestIssues(lesson.data, store.indexes));
      idx = found;
    } else {
      const loaded = await loadPilotMediaIndex();
      if (!loaded.ok) throw new PilotMediaError(loaded.reason, loaded.issues);
      idx = loaded.index;
    }
  }
  if (!idx) throw new PilotMediaError("root_invalid");
  const issues = pilotMediaIssues(lesson.data, idx);
  if (issues.length > 0) throw new PilotMediaError("unresolved", issues);

  const illustrations: Record<string, PilotIllustrationAsset> = {};
  const audio: Record<string, PilotAudioAsset> = {};
  for (const u of pilotMediaUses(lesson.data)) {
    const key = mediaRefKey(u.ref);
    const e = idx.byRef.get(key)!;
    const src = pilotMediaSrc(e.sha256, cid);
    if (e.kind === "illustration") illustrations[key] = { src, altFr: e.altFr, widthPx: e.widthPx, heightPx: e.heightPx };
    else audio[key] = { src, transcriptFr: e.transcriptFr };
  }
  return { illustrations: Object.freeze(illustrations), audio: Object.freeze(audio) };
}
