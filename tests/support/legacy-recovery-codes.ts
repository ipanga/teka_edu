/**
 * LABELLED LEGACY FIXTURE support (Phase 4 Stage 4.0). Before the owner-approved A2 format,
 * banks held 10 codes of generateRandomString(10, "a-z", "0-9", "A-Z") formatted xxxxx-xxxxx
 * (the pinned plugin's own generator, about 59.5 bits each), stored encrypted. No runtime
 * path generates such a bank any more (pinned by tests/unit/lock-inventory.test.ts); the
 * generator lives here so that the suites can keep covering the legacy behaviour that
 * remains: non-staff consumption, the staff 409 before any code check, and the fixture-only
 * operator path. Values are throwaway, in memory; tests compare them as booleans only.
 */
import { generateRandomString } from "better-auth/crypto";
import { encryptRecoveryCodes, RECOVERY_CODE_COUNT, type SecretKey } from "@/server/mfa/totp";

/** Ten LEGACY-format codes (fixture only). */
export function newLegacyRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => generateRandomString(10, "a-z", "0-9", "A-Z")).map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

/**
 * LABELLED DETERMINISTIC SYNTHETIC legacy bank (Root T2): ten fixed NONSECRET, test-only,
 * legacy-shaped (xxxxx-xxxxx, [A-Za-z0-9]) MIXED-CASE values, so a case-sensitivity assertion
 * always has a letter to swap and never depends on what a random draw produced. They have no
 * entropy and protect nothing: used only on disposable fixture databases, for legacy-behaviour
 * cases. (The entropy claims of this project apply to A2 runtime codes only.)
 */
export const SYNTHETIC_LEGACY_RECOVERY_CODES: readonly string[] = Object.freeze(
  Array.from({ length: RECOVERY_CODE_COUNT }, (_, i) => `NoSec-Lg${String(i).padStart(3, "0")}`),
);

/** Every letter's case swapped (a different legacy code whenever the value holds a letter). */
export function swapLegacyCase(code: string): string {
  return code.replace(/[A-Za-z]/g, (ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()));
}

/** A LEGACY encrypted bank of `codes` (fixture only; the legacy storage format, unchanged). */
export async function legacyBank(key: SecretKey, codes: string[]): Promise<string> {
  return encryptRecoveryCodes(key, codes);
}
