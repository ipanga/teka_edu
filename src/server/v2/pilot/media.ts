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
import { canUseV2Foundations } from "../feature";
import { calendarDayOn, expandCalendar } from "../planning/calendar";
import { pilotFixtureDay } from "./fixture-day";

/* ------------------------------------------------------------------ constants */

export const PILOT_MEDIA_SCHEMA = "teka-v2-pilot-media/1" as const;
export const PILOT_MEDIA_ELIGIBILITY = "isolated_evaluation_only" as const;
export const PILOT_MEDIA_ROOT_ENV = "TEKA_V2_PILOT_MEDIA_ROOT";
export const PILOT_MEDIA_MANIFEST_FILE = "manifest.json";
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

/** A loaded manifest. The resolved root sits under a symbol key: never enumerated, never serialised. */
export interface PilotMediaIndex {
  /** By mediaRefKey ("MED2-…@<version>"). */
  readonly byRef: ReadonlyMap<string, PilotMediaEntry>;
  /** By digest (aliases share identical file data, so any one of them describes the bytes). */
  readonly bySha: ReadonlyMap<string, PilotMediaEntry>;
  readonly [ROOT]: string;
}

export type PilotMediaIndexRefusal = "disabled" | "root_unset" | "root_invalid" | "manifest_unreadable" | "manifest_too_large" | "manifest_invalid";
export type PilotMediaIndexResult = { ok: true; index: PilotMediaIndex } | { ok: false; reason: PilotMediaIndexRefusal; issues?: string[] };

/** Build an index from an already-validated manifest and a realpath'd root (tests and loadPilotMediaIndex). */
function buildIndex(manifest: PilotMediaManifest, realRoot: string): PilotMediaIndex {
  const byRef = new Map<string, PilotMediaEntry>();
  const bySha = new Map<string, PilotMediaEntry>();
  for (const a of manifest.assets) {
    byRef.set(mediaRefKey(a), a);
    if (!bySha.has(a.sha256)) bySha.set(a.sha256, a);
  }
  return Object.freeze({ byRef, bySha, [ROOT]: realRoot });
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
 * Load and validate the fixture manifest. Fails closed with a reason code (never a path) when V2 is off
 * (canUseV2Foundations: fixture flag, TEKA_ENV test/ci, disposable local database; never production), the root is
 * unset / invalid, or the manifest is unreadable, oversized, not JSON or not a valid "teka-v2-pilot-media/1".
 * Reads on every call (no cache): a fixture is bounded and must never be served stale.
 */
export async function loadPilotMediaIndex(env: Readonly<Record<string, string | undefined>> = process.env): Promise<PilotMediaIndexResult> {
  if (!canUseV2Foundations(env)) return { ok: false, reason: "disabled" };
  const root = await pilotMediaRoot(env);
  if (!root.ok) return root;
  const read = await readRegularFile(root.root, PILOT_MEDIA_MANIFEST_FILE, null, PILOT_MEDIA_MANIFEST_MAX_BYTES);
  if (read === "too_large") return { ok: false, reason: "manifest_too_large" };
  if (read === "unavailable") return { ok: false, reason: "manifest_unreadable" };
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read));
  } catch {
    return { ok: false, reason: "manifest_invalid", issues: ["json:invalid"] };
  }
  const parsed = parsePilotMediaManifest(raw);
  if (!parsed.ok) return { ok: false, reason: "manifest_invalid", issues: parsed.issues };
  return { ok: true, index: buildIndex(parsed.manifest, root.root) };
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
  const read = await readRegularFile(index[ROOT], name, entry.bytes, PILOT_MEDIA_MAX_BYTES[entry.kind]);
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
 * (pilotMediaPermittedEntry), read + verify the bytes, answer. Never throws. No permitted alias, unknown digest,
 * V2 off, root / manifest unusable, missing / unsafe file -> 404; bytes that fail their digest -> 500 (a broken
 * fixture is a server fault, not an absent resource). Bodies of refusals carry no path, digest or reason.
 */
export async function servePilotMedia(grant: PilotMediaGrant, req: Request, requestId: string, env: Readonly<Record<string, string | undefined>> = process.env): Promise<Response> {
  try {
    const loaded = await loadPilotMediaIndex(env);
    if (!loaded.ok) return problem(404, "not_found", { requestId });
    if (!pilotMediaPermittedEntry(loaded.index, grant)) return problem(404, "not_found", { requestId });
    const file = await readPilotMediaFile(loaded.index, grant.sha256);
    if (!file.ok) return file.error === "integrity" ? problem(500, "internal_error", { requestId }) : problem(404, "not_found", { requestId });
    return pilotMediaResponse(file.entry, file.body, req, requestId);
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
export type PilotMediaGrant = { readonly sha256: string; readonly refs: readonly PilotMediaGrantRef[] };

/** An edition row as the grant reads it (content re-validated here, never trusted). */
export type PilotMediaEditionRow = { content: unknown; activity_count: number; digest_ok: boolean };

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
  const f = await tx.execute<{ r: boolean }>(sql`select teka_v2_pilot.family_open(false) as r`);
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

/** The fixture day when the route's calendar makes it an eligible day on or after the start date (as family.ts). */
function routeDay(route: MediaRoute): string | null {
  const day = pilotFixtureDay();
  if (day === null) return null;
  if (route.startDate !== null && day < route.startDate) return null;
  const d = calendarDayOn(expandCalendar(route.config), day);
  return d && d.eligible ? day : null;
}

const editionCols = sql`e.content, e.activity_count, (public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok`;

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
  if (!(await pilotReadOpen(tx))) return null;
  const route = await childRoute(tx, { householdId, childId });
  if (!route) return null;

  const rows: PilotMediaEditionRow[] = [];
  const day = routeDay(route);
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
     where e.calendar_profile_version_id = ${route.calendarVersionId}::uuid and e.grade_code = ${route.gradeCode}
       and e.id in (select a.edition_id
                      from teka_v2_pilot.lesson_attempt a
                     where a.household_id = ${householdId}::uuid and a.child_id = ${childId}::uuid
                       and a.calendar_profile_version_id = ${route.calendarVersionId}::uuid and a.grade_code = ${route.gradeCode}
                     order by a.started_at desc, a.id desc
                     limit ${PILOT_MEDIA_HISTORY_EDITIONS})
       and strpos(e.content::text, ${sha256}) > 0
     order by e.id
     limit ${PILOT_MEDIA_HISTORY_EDITIONS}`);
  rows.push(...h.rows);
  return pilotMediaGrantFrom(rows, sha256);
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
    const loaded = await loadPilotMediaIndex();
    if (!loaded.ok) throw new PilotMediaError(loaded.reason, loaded.issues);
    idx = loaded.index;
  }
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
