/**
 * Recovery-code SHAPES for the E2E guard (tests/e2e/support/live.ts), kept free of any
 * Playwright import so that the unit suite can prove them with NONSECRET sentinels
 * (tests/unit/recovery-privacy-shapes.test.ts). Phase 4 Stage 4.0 adds the A2 shape (five
 * groups of five, 29 characters) next to the unchanged legacy 5-5 shape (Root C3: narrow
 * extension, no rewrite of the generic redactor).
 *
 * Registries match EXACT strings: every form a page, a request or a test can carry of a
 * live A2 code is therefore registered explicitly (a2Variants): displayed, hyphenless
 * (the server's canonical form), upper-case and upper-case hyphenless. A bare run of 25
 * letters and digits is NOT treated as a code by shape (ordinary public text could match);
 * it is covered only as the variant of a code registered from its key or grouped shape.
 */

/** Legacy code anywhere in a text (unchanged rule of Phase 3B.3). */
export const RECOVERY_LEGACY = /\b[A-Za-z0-9]{5}-[A-Za-z0-9]{5}\b/g;
/** A value that is ENTIRELY a legacy code. */
export const RECOVERY_LEGACY_VALUE = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
/** A2 code anywhere in a text (any case: typed variants may be upper-case). */
export const RECOVERY_A2 = /\b[A-Za-z0-9]{5}(?:-[A-Za-z0-9]{5}){4}\b/g;
/** A value that is ENTIRELY an A2 code. */
export const RECOVERY_A2_VALUE = /^[A-Za-z0-9]{5}(?:-[A-Za-z0-9]{5}){4}$/;

/** The exact forms of one A2 code that must be registered (deduplicated, input first). */
export function a2Variants(code: string): string[] {
  const bare = code.replace(/-/g, "");
  return [...new Set([code, bare, code.toLowerCase(), bare.toLowerCase(), code.toUpperCase(), bare.toUpperCase()])];
}

/**
 * Values to register from ONE string of a well-formed JSON body, whatever its key: a value
 * entirely shaped like a code (legacy or A2), and code-shaped pieces of a longer string
 * that contain a digit (ordinary hyphenated words have none, e.g. « entre-temps »).
 */
export function recoveryShapedValues(value: string): string[] {
  const out: string[] = [];
  const v = value.trim();
  if (RECOVERY_LEGACY_VALUE.test(v)) out.push(v);
  if (RECOVERY_A2_VALUE.test(v)) out.push(...a2Variants(v));
  for (const m of value.match(RECOVERY_LEGACY) ?? []) if (/\d/.test(m)) out.push(m);
  for (const m of value.match(RECOVERY_A2) ?? []) if (/\d/.test(m)) out.push(...a2Variants(m));
  return [...new Set(out)];
}

/** Values to register from a body whose structure cannot be trusted (not JSON): every match. */
export function recoveryShapedText(text: string): string[] {
  const out: string[] = [...(text.match(RECOVERY_LEGACY) ?? [])];
  for (const m of text.match(RECOVERY_A2) ?? []) out.push(...a2Variants(m));
  return [...new Set(out)];
}
