/**
 * Phase 4 Stage 4.0, owner-approved A2 recovery codes (2026-11-08): the SHAPE rules only, shared
 * by the server and the browser. No randomness, no hashing, no Node built-in and no server
 * module may be imported here (this file ships in the client bundle).
 *
 * A2 code: 25 symbols of [a-z0-9] (36 symbols, 25 * log2(36) = 129.248 bits), drawn by the
 * pinned library CSPRNG on the server; displayed as five groups of five joined by ASCII
 * hyphens (29 characters). A2 input is CASE-INSENSITIVE: NFKC, every whitespace and dash
 * character removed, ASCII A-Z folded to a-z (never a locale-dependent case fold, so a
 * non-ASCII letter stays non-ASCII and is refused), then exactly 25 [a-z0-9].
 *
 * Legacy code (before A2): 10 symbols of [A-Za-z0-9] displayed xxxxx-xxxxx, CASE-SENSITIVE,
 * unchanged. Which rule verifies a code is chosen by the server from the STORED bank, never
 * from the input; the browser only pre-checks that an input has one of the two shapes.
 */

export const A2_CODE_LENGTH = 25;
export const A2_GROUP_LENGTH = 5;
export const A2_ALPHABET_SIZE = 36;
/** 25 * log2(36), the entropy of one uniformly drawn A2 code. */
export const A2_CODE_BITS = A2_CODE_LENGTH * Math.log2(A2_ALPHABET_SIZE);
/** The displayed form: five lowercase groups of five joined by ASCII hyphens. */
export const A2_DISPLAY_FORMAT = /^[a-z0-9]{5}(?:-[a-z0-9]{5}){4}$/;
/** Input bound before any normalisation (the request body is capped at 64 as well). */
export const RECOVERY_INPUT_MAX = 64;

const A2_CANONICAL = /^[a-z0-9]{25}$/;
/** Whitespace, ASCII hyphen-minus, U+2010..U+2015 dashes and U+2212 minus. */
const SEPARATORS = /[\s\u2010-\u2015\u2212-]/g;
const LEGACY_INPUT = /^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/;

/** The canonical 25-character A2 form of an input, or null (malformed). */
export function normalizeA2RecoveryCode(input: string): string | null {
  if (typeof input !== "string" || input.length > RECOVERY_INPUT_MAX) return null;
  const v = input
    .normalize("NFKC")
    .replace(SEPARATORS, "")
    .replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
  return A2_CANONICAL.test(v) ? v : null;
}

/** The displayed form of a canonical A2 code (throws on anything else). */
export function formatA2RecoveryCode(canonical: string): string {
  if (!A2_CANONICAL.test(canonical)) throw new Error("not a canonical A2 recovery code");
  const groups: string[] = [];
  for (let i = 0; i < A2_CODE_LENGTH; i += A2_GROUP_LENGTH) groups.push(canonical.slice(i, i + A2_GROUP_LENGTH));
  return groups.join("-");
}

/**
 * Browser pre-check only: which recovery-code shape an input has ("a2", "legacy" or null).
 * It decides nothing on the server, which picks the verifier from the stored bank.
 */
export function recoveryInputShape(input: string): "a2" | "legacy" | null {
  if (typeof input !== "string" || input.length > RECOVERY_INPUT_MAX) return null;
  if (normalizeA2RecoveryCode(input) !== null) return "a2";
  return LEGACY_INPUT.test(input.normalize("NFKC").replace(/\s+/g, "")) ? "legacy" : null;
}
