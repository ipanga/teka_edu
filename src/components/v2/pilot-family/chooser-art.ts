/**
 * TEKA-V2-P03 decorative artwork of the family pilot chooser (server-only).
 *
 * Reads a FIXED allowlist of refs (never caller input) from the isolated pilot media manifest
 * (loadPilotMediaIndex: V2 gate, root policy, manifest validation) and their verified bytes
 * (readPilotMediaFile: O_NOFOLLOW, size and SHA-256 checked). Only PNG / WebP illustrations whose
 * manifest size AND verified bytes are <= CHOOSER_ART_MAX_BYTES, and whose leading bytes match the
 * declared type, become a data: URL (CSP img-src 'self' data:). Anything else, for any reason, is
 * null: the caller keeps its fallback. Never throws, never logs.
 *
 * Exposure: only { src: data URL, widthPx, heightPx }. No ref, digest, file name, path, alt text or
 * account data is returned. The images are decorative (the cards already carry the child's name).
 *
 * Import ONLY from server components on an already-gated route, and dynamically (it pulls node:fs
 * through src/server/v2/pilot/media.ts); never from a "use client" module. This adds no media, no
 * eligibility and no route: it reuses bytes the pilot manifest already holds.
 */
import { loadPilotMediaIndex, readPilotMediaFile, type PilotMediaIndex } from "@/server/v2/pilot/media";

/** Per-file cap of an inlined artwork (bytes, before base64). */
export const CHOOSER_ART_MAX_BYTES = 35 * 1024;

/**
 * The portrait artworks, in card order (cycled). Fixed refs of the isolated pilot manifest, in
 * order of preference per card: @2, else the original @1 (manifests staged before @2).
 */
export const CHOOSER_PORTRAIT_REFS = [
  ["MED2-PILOT-ART-CAT@2", "MED2-PILOT-ART-CAT@1"],
  ["MED2-PILOT-ART-BIRD@2", "MED2-PILOT-ART-BIRD@1"],
  ["MED2-PILOT-ART-TURTLE@2", "MED2-PILOT-ART-TURTLE@1"],
] as const;
/** The optional heading artwork. */
export const CHOOSER_GARDEN_REF = "MED2-PILOT-GARDEN@1" as const;

/** Intrinsic bounds of the rendered <img> (width/height attributes; no inline style under the CSP). */
export const CHOOSER_PORTRAIT_MAX_PX = 64;
export const CHOOSER_GARDEN_MAX_W_PX = 160;
export const CHOOSER_GARDEN_MAX_H_PX = 72;

export type ChooserArtImage = { readonly src: string; readonly widthPx: number; readonly heightPx: number };
export type ChooserArt = {
  /** Same length and order as CHOOSER_PORTRAIT_REFS; null where the local asset is unusable. */
  readonly portraits: readonly (ChooserArtImage | null)[];
  readonly garden: ChooserArtImage | null;
};

const NONE: ChooserArt = Object.freeze({ portraits: Object.freeze(CHOOSER_PORTRAIT_REFS.map(() => null)), garden: null });

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function looksLike(mime: string, b: Uint8Array): boolean {
  if (mime === "image/png") return b.length > PNG_SIG.length && PNG_SIG.every((v, i) => b[i] === v);
  if (mime === "image/webp")
    return b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50; // "RIFF" .... "WEBP"
  return false;
}

/** Scale (w, h) down (never up) to fit maxW x maxH; integers >= 1. */
function fit(w: number, h: number, maxW: number, maxH: number): { widthPx: number; heightPx: number } {
  const s = Math.min(1, maxW / w, maxH / h);
  return { widthPx: Math.max(1, Math.round(w * s)), heightPx: Math.max(1, Math.round(h * s)) };
}

/** One allowlisted ref as a verified, capped data: URL, or null. Shared with mascot-art.ts; `ref` is never caller input. */
export async function readInlineArt(index: PilotMediaIndex, ref: string, maxW: number, maxH: number): Promise<ChooserArtImage | null> {
  const entry = index.byRef.get(ref);
  if (!entry || entry.kind !== "illustration") return null;
  if (entry.mime !== "image/png" && entry.mime !== "image/webp") return null;
  if (entry.bytes > CHOOSER_ART_MAX_BYTES) return null;
  const file = await readPilotMediaFile(index, entry.sha256);
  if (!file.ok) return null;
  const body = file.body;
  if (file.entry.mime !== entry.mime || body.byteLength !== entry.bytes || body.byteLength > CHOOSER_ART_MAX_BYTES) return null;
  if (!looksLike(entry.mime, body)) return null;
  const src = `data:${entry.mime};base64,${Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString("base64")}`;
  return Object.freeze({ src, ...fit(entry.widthPx, entry.heightPx, maxW, maxH) });
}

/** The first usable ref, in order of preference; null when none is. */
async function firstUsable(index: PilotMediaIndex, refs: readonly string[], maxW: number, maxH: number): Promise<ChooserArtImage | null> {
  for (const ref of refs) {
    const image = await readInlineArt(index, ref, maxW, maxH).catch(() => null);
    if (image) return image;
  }
  return null;
}

/** The chooser artwork, or all-null when V2 is off / the manifest or any file is unusable. Never throws. */
export async function loadChooserArt(): Promise<ChooserArt> {
  try {
    const loaded = await loadPilotMediaIndex();
    if (!loaded.ok) return NONE;
    const idx = loaded.index;
    const [garden, ...portraits] = await Promise.all([
      firstUsable(idx, [CHOOSER_GARDEN_REF], CHOOSER_GARDEN_MAX_W_PX, CHOOSER_GARDEN_MAX_H_PX),
      ...CHOOSER_PORTRAIT_REFS.map((refs) => firstUsable(idx, refs, CHOOSER_PORTRAIT_MAX_PX, CHOOSER_PORTRAIT_MAX_PX)),
    ]);
    return Object.freeze({ portraits: Object.freeze(portraits), garden: garden ?? null });
  } catch {
    return NONE;
  }
}
