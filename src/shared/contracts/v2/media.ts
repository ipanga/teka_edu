/**
 * TEKA-V2-P02-A media METADATA contracts (no file storage here: these describe bytes stored later).
 *
 * Every media record is immutable per (mediaId, version) and content-addressed: its controlled
 * path is "media/v2/<illustrations|audio>/<sha256>.<ext>" and the digest in the path must equal
 * the stated SHA-256. No absolute path, no traversal, no URL. Each record states its rights, its
 * release/grade scope and an append-only review lineage that ends at the current version.
 * Illustrations require French alt text and pixel dimensions; audio is French with a transcript.
 */
import { z } from "zod";
import { duplicatesOf, isoCivilDate, recordVersion, safeText, sha256Hex } from "./common";
import { releaseId } from "./curriculum";
import { gradeCode } from "./grades";

export const MEDIA_SCHEMA = "teka-v2-media/1" as const;

export const mediaId = z.string().max(48).regex(/^MED2-[A-Z0-9]+(?:-[A-Z0-9]+)*$/, { message: "invalid_media_id" });

export const ILLUSTRATION_MIME = { "image/webp": "webp", "image/png": "png" } as const;
export const AUDIO_MIME = { "audio/ogg": "ogg", "audio/mpeg": "mp3" } as const;
export const MEDIA_DIR = { illustration: "illustrations", audio: "audio" } as const;
export const ILLUSTRATION_MAX_BYTES = 2 * 1024 * 1024;
export const AUDIO_MAX_BYTES = 8 * 1024 * 1024;

const CONTROLLED_PATH_RE = /^media\/v2\/(illustrations|audio)\/([0-9a-f]{64})\.(webp|png|ogg|mp3)$/;

/** Parse a controlled media path; null when it is not one (absolute, traversal, URL, other root). */
export function parseControlledMediaPath(path: string): { dir: string; sha256: string; ext: string } | null {
  const m = CONTROLLED_PATH_RE.exec(path);
  return m ? { dir: m[1]!, sha256: m[2]!, ext: m[3]! } : null;
}
export const controlledMediaPath = z.string().max(120).refine((p) => parseControlledMediaPath(p) !== null, { message: "uncontrolled_media_path" });

export const MEDIA_REVIEW_STATUSES = ["draft", "in_review", "approved", "rejected", "withdrawn"] as const;
export type MediaReviewStatus = (typeof MEDIA_REVIEW_STATUSES)[number];
export const REVIEW_ROLES = ["author", "editor", "educator", "owner"] as const;

export const mediaLineageEntry = z.strictObject({
  version: recordVersion,
  sha256: sha256Hex,
  status: z.enum(MEDIA_REVIEW_STATUSES),
  role: z.enum(REVIEW_ROLES),
  decidedOn: isoCivilDate,
  note: safeText(300).nullable(),
});

export const mediaRights = z.strictObject({
  basis: z.enum(["owner_created", "commissioned", "licensed", "public_domain"]),
  holder: safeText(120),
  licence: safeText(200),
  attributionFr: safeText(200).nullable(),
});

const mediaCommon = {
  schema: z.literal(MEDIA_SCHEMA),
  mediaId,
  version: recordVersion,
  sha256: sha256Hex,
  path: controlledMediaPath,
  bytes: z.number().int().min(1),
  /** Release and grades this media may be referenced from. */
  scope: z.strictObject({ releaseId, grades: z.array(gradeCode).min(1).max(32) }),
  rights: mediaRights,
  /** Previous immutable version this one replaces; null exactly for version 1. */
  supersedes: z.strictObject({ version: recordVersion, sha256: sha256Hex }).nullable(),
  review: z.strictObject({ status: z.enum(MEDIA_REVIEW_STATUSES), lineage: z.array(mediaLineageEntry).min(1).max(64) }),
};

export const illustrationMedia = z.strictObject({
  ...mediaCommon,
  kind: z.literal("illustration"),
  mime: z.enum(["image/webp", "image/png"]),
  widthPx: z.number().int().min(64).max(4096),
  heightPx: z.number().int().min(64).max(4096),
  /** French alternative text; an illustration is never decorative-only in a lesson. */
  altFr: safeText(250).refine((v) => Array.from(v).length >= 3, { message: "alt_too_short" }),
});

export const audioMedia = z.strictObject({
  ...mediaCommon,
  kind: z.literal("audio"),
  mime: z.enum(["audio/ogg", "audio/mpeg"]),
  language: z.literal("fr"),
  durationMs: z.number().int().min(200).max(600_000),
  /** Exact French transcript of the recording. */
  transcriptFr: safeText(2000, { multiline: true }),
});

export const mediaMetadata = z.discriminatedUnion("kind", [illustrationMedia, audioMedia]).superRefine((m, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const p = parseControlledMediaPath(m.path);
  if (p) {
    if (p.sha256 !== m.sha256) issue(["path"], "path_digest_mismatch");
    if (p.dir !== MEDIA_DIR[m.kind]) issue(["path"], "path_kind_mismatch");
    const ext = m.kind === "illustration" ? ILLUSTRATION_MIME[m.mime] : AUDIO_MIME[m.mime];
    if (p.ext !== ext) issue(["path"], "path_mime_mismatch");
  }
  if (m.bytes > (m.kind === "illustration" ? ILLUSTRATION_MAX_BYTES : AUDIO_MAX_BYTES)) issue(["bytes"], "too_large");
  for (const g of duplicatesOf(m.scope.grades)) issue(["scope", "grades"], `duplicate_grade:${g}`);

  // Version lineage.
  if (m.version === 1 && m.supersedes !== null) issue(["supersedes"], "first_version_supersedes");
  if (m.version > 1) {
    if (m.supersedes === null) issue(["supersedes"], "missing_supersedes");
    else {
      if (m.supersedes.version !== m.version - 1) issue(["supersedes", "version"], "supersedes_not_previous");
      if (m.supersedes.sha256 === m.sha256) issue(["supersedes", "sha256"], "supersedes_same_bytes");
    }
  }

  // Review lineage: ordered, ends at the current version, every digest consistent with its version.
  const lineage = m.review.lineage;
  for (let i = 1; i < lineage.length; i++) {
    const a = lineage[i - 1]!;
    const b = lineage[i]!;
    if (b.version < a.version || b.decidedOn < a.decidedOn) issue(["review", "lineage", i], "lineage_out_of_order");
  }
  lineage.forEach((e, i) => {
    if (e.version > m.version) issue(["review", "lineage", i], "lineage_future_version");
    if (e.version === m.version && e.sha256 !== m.sha256) issue(["review", "lineage", i], "lineage_digest_mismatch");
    if (m.supersedes && e.version === m.supersedes.version && e.sha256 !== m.supersedes.sha256) issue(["review", "lineage", i], "lineage_digest_mismatch");
  });
  const last = lineage[lineage.length - 1];
  if (!last) return; // empty lineage is already refused by .min(1)
  if (last.version !== m.version || last.status !== m.review.status) issue(["review"], "lineage_does_not_end_at_current");
  if (m.review.status === "approved" && last.role !== "owner" && last.role !== "educator") issue(["review"], "approval_requires_owner_or_educator");
});
export type MediaMetadata = z.infer<typeof mediaMetadata>;
export type MediaKind = MediaMetadata["kind"];

/** A pinned reference to one immutable media version. */
export const mediaRef = z.strictObject({ mediaId, version: recordVersion, sha256: sha256Hex });
export type MediaRef = z.infer<typeof mediaRef>;
export const mediaRefKey = (r: MediaRef) => `${r.mediaId}@${r.version}`;
