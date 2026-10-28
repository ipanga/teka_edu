/**
 * Phase 3D.2 raster asset validation (Root Q11, decoder review): server-only, BEFORE any SQL.
 *
 * 1. Strict base64 (canonical round trip), <= 512 KiB of raw bytes.
 * 2. SHA-256 of the ACTUAL bytes equals the declared media hash.
 * 3. Magic-byte sniff: PNG, JPEG or WebP only, equal to the declared type. Anything else (SVG,
 *    GIF, HEIF, TIFF, PDF, scripts...) is refused here, before the decoder ever sees the bytes
 *    (the bundled libvips can read more formats than Teka accepts).
 * 4. sharp 0.35.5 (exact, direct dependency) with failOn "warning" (invalid data aborts),
 *    an explicit pixel limit, animated: false; the metadata must agree (format, ONE page,
 *    bounded dimensions) - metadata alone is NOT accepted:
 * 5. a FULL pixel decode to raw RGB(A) must succeed with the same dimensions.
 * The dimensions returned are the decoder's, never the client's. SQL re-checks size, hash and
 * the single-frame header (migration 0018) on the stored bytes. No remote fetch, no path, no
 * filesystem access: the bytes come from the request body only.
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { ASSET_MAX_BYTES, type AssetInput } from "@/shared/contracts/editorial";

export const MEDIA_MAX_SIDE = 2048;
export const MEDIA_MAX_PIXELS = 4_194_304;

export type AssetCheck = { ok: true; bytes: Buffer; width: number; height: number } | { ok: false; code: "asset_invalid" | "asset_too_large"; reason: string };

type Sniffed = "image/png" | "image/jpeg" | "image/webp" | null;

export function sniffRaster(b: Uint8Array): Sniffed {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

const FORMAT: Record<NonNullable<Sniffed>, string> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" };

/** Strict base64 decode: only the canonical encoding of the decoded bytes is accepted. */
export function decodeBase64Strict(s: string): Buffer | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4 !== 0) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s ? b : null;
}

export async function checkAsset(a: AssetInput): Promise<AssetCheck> {
  const bytes = decodeBase64Strict(a.bytesBase64);
  if (!bytes || bytes.length === 0) return { ok: false, code: "asset_invalid", reason: "base64" };
  if (bytes.length > ASSET_MAX_BYTES) return { ok: false, code: "asset_too_large", reason: "bytes" };
  if (createHash("sha256").update(bytes).digest("hex") !== a.mediaSha256) return { ok: false, code: "asset_invalid", reason: "sha256" };
  const sniffed = sniffRaster(bytes);
  if (!sniffed || sniffed !== a.mediaType) return { ok: false, code: "asset_invalid", reason: "type" };
  const options = { failOn: "warning" as const, limitInputPixels: MEDIA_MAX_PIXELS, animated: false, sequentialRead: true };
  try {
    const meta = await sharp(bytes, options).metadata();
    if (meta.format !== FORMAT[sniffed]) return { ok: false, code: "asset_invalid", reason: "format" };
    if ((meta.pages ?? 1) !== 1) return { ok: false, code: "asset_invalid", reason: "frames" };
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (w < 1 || h < 1 || w > MEDIA_MAX_SIDE || h > MEDIA_MAX_SIDE || w * h > MEDIA_MAX_PIXELS) return { ok: false, code: "asset_invalid", reason: "dimensions" };
    // The full decode: every pixel, with the same limits; metadata alone is never enough.
    const decoded = await sharp(bytes, options).raw().toBuffer({ resolveWithObject: true });
    if (decoded.info.width !== w || decoded.info.height !== h || decoded.data.length < w * h) return { ok: false, code: "asset_invalid", reason: "decode" };
    return { ok: true, bytes, width: w, height: h };
  } catch {
    return { ok: false, code: "asset_invalid", reason: "decode" };
  }
}
