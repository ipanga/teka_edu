/**
 * Phase 3D.3: the FICTIONAL private values the editorial spec types (children's names), kept OUT
 * of the spec's source text (C4-SOURCE-CODEFRAME-PRIVATE: Playwright copies source lines around
 * a failure into its report, after any redaction). The spec registers every value as PRIVATE
 * when it loads, before any use. No import on purpose.
 */
export const EDITORIAL_CHILD_NAMES = {
  childA: "Amani-Lys Mukendi",
  childB: "Bijou-Noé Kabongo",
} as const;

/** Every whole value and each name part of 6+ characters. */
export function editorialPrivateLiterals(): string[] {
  const out = new Set<string>();
  for (const n of Object.values(EDITORIAL_CHILD_NAMES)) {
    out.add(n);
    for (const part of n.split(" ")) if (part.length >= 6) out.add(part);
  }
  return [...out];
}
