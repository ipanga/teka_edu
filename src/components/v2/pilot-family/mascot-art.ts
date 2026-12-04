/**
 * Server seam for the Oka artwork of the family pilot (server components on an already-gated route).
 *
 * Reads ONE fixed ref (never caller input) from the isolated pilot media manifest and returns its
 * verified bytes as a data: URL (CSP img-src 'self' data:), with the gate, size cap, MIME, leading
 * byte and SHA-256 checks of chooser-art.ts. Anything else, for any reason, is null: every screen
 * keeps its fallback. Never throws, never logs. Dimensions are left to the stylesheet.
 *
 * The server modules (node:fs) are imported dynamically, inside the call only.
 */

/** The transparent waving mascot of the isolated pilot manifest. */
export const MASCOT_REF = "MED2-PILOT-ART-OKA-WAVE@1" as const;

export async function loadMascotSrc(): Promise<string | null> {
  try {
    const [{ loadPilotMediaIndex }, { readInlineArt, CHOOSER_PORTRAIT_MAX_PX }] = await Promise.all([
      import("@/server/v2/pilot/media"),
      import("./chooser-art"),
    ]);
    const loaded = await loadPilotMediaIndex();
    if (!loaded.ok) return null;
    // The helper's bounds only shape width / height, which are not used here.
    const image = await readInlineArt(loaded.index, MASCOT_REF, CHOOSER_PORTRAIT_MAX_PX, CHOOSER_PORTRAIT_MAX_PX);
    return image?.src ?? null;
  } catch {
    return null;
  }
}
