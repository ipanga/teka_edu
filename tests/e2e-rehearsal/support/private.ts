/**
 * Phase 3E: the FICTIONAL private value the rehearsal spec types (a child's name), kept OUT of the
 * spec's source text (C4-SOURCE-CODEFRAME-PRIVATE: Playwright copies source lines around a failure
 * into its report, after any redaction). The spec registers every value as PRIVATE when it loads,
 * before any use. No import on purpose.
 */
export const REHEARSAL_CHILD_NAME = "Kito-Aurèle Mbuyi";

/** The whole value and each name part of 6+ characters. */
export function rehearsalPrivateLiterals(): string[] {
  const out = new Set<string>([REHEARSAL_CHILD_NAME]);
  for (const part of REHEARSAL_CHILD_NAME.split(" ")) if (part.length >= 6) out.add(part);
  return [...out];
}
