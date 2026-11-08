/**
 * Phase 4 Stage 4.0: owner-approved A2 recovery codes (owner decision 2026-11-08; Root D1/D2).
 * PURE: no SQL, no I/O, no logging. Only the callers in src/server/mfa/service.ts and
 * src/server/account/service.ts read or write the stored bank, under the per-adult lock.
 *
 * Generation: 10 codes, each generateRandomString(25, "a-z", "0-9") from the PINNED library
 * (better-auth/crypto -> @better-auth/utils random: crypto.getRandomValues with rejection
 * sampling, maxValid = 252 for 36 symbols, i.e. uniform). 25 * log2(36) = 129.248 bits per
 * code. A bank never holds two equal codes: a duplicate is redrawn (bounded, 32 draws per
 * code), and an impossible exhaustion fails without printing anything.
 *
 * Storage (hash only, versioned, bound): per code
 *   SHA-256( "teka-edu/recovery-code/v2" "\n" <user id> "\n" <canonical 25-character code> )
 * as lowercase hex; the bank is "teka-rc2$" followed by 0..10 such digests joined by ",".
 * Unkeyed on purpose (Root D2): the secrets are uniform 129-bit values, so an offline search
 * of a stored digest is infeasible without a key; no new server secret or key-rotation
 * coupling is introduced. The binding to the domain label, the format version and the
 * account id makes a digest or bank copied to another account (or reused for another
 * purpose) never verify. The database is a trusted boundary: an operator who can write the
 * table can always write a bank of their choice (R94); this module does not claim otherwise.
 * "teka-rc2$" alone is a valid, exhausted bank (no code can match). There is no conversion
 * of a legacy bank: its 59-bit codes are never hashed into an A2 bank.
 *
 * Format dispatch is by the STORED value only: "teka-rc2$..." = A2 (strict parse; any
 * deviation = corrupt, fail closed); lowercase hex = the legacy encrypted bank (verified by
 * the legacy primitives of ./totp.ts, unchanged); anything else = unknown (fail closed).
 */
import { createHash } from "node:crypto";
import { constantTimeEqual, generateRandomString } from "better-auth/crypto";
import { A2_CODE_LENGTH, formatA2RecoveryCode, normalizeA2RecoveryCode } from "@/shared/recovery-code-format";
import { decryptRecoveryCodes, RECOVERY_CODE_COUNT, type SecretKey } from "./totp";

export const A2_BANK_PREFIX = "teka-rc2$";
export const A2_DIGEST_DOMAIN = "teka-edu/recovery-code/v2";
export const A2_BANK_MAX_CODES = RECOVERY_CODE_COUNT;
const DRAWS_PER_CODE = 32;

const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CANONICAL = /^[a-z0-9]{25}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const A2_BANK = /^teka-rc2\$(?:[0-9a-f]{64}(?:,[0-9a-f]{64}){0,9})?$/;
const A2_BANK_MAX_LENGTH = A2_BANK_PREFIX.length + A2_BANK_MAX_CODES * 64 + (A2_BANK_MAX_CODES - 1);
const LEGACY_BANK = /^[0-9a-f]+$/;

export type BankFormat = "a2" | "legacy" | "unknown";

/** The stored format. "a2" means the A2 PREFIX only: the bank may still be corrupt (parseA2Bank). */
export function bankFormat(stored: string | null | undefined): BankFormat {
  if (typeof stored !== "string") return "unknown";
  if (stored.startsWith(A2_BANK_PREFIX)) return "a2";
  return LEGACY_BANK.test(stored) ? "legacy" : "unknown";
}

/** The digests of a strictly valid A2 bank (0..10 distinct lowercase hex SHA-256), or null. */
export function parseA2Bank(stored: string | null | undefined): string[] | null {
  if (typeof stored !== "string" || stored.length > A2_BANK_MAX_LENGTH || !A2_BANK.test(stored)) return null;
  const body = stored.slice(A2_BANK_PREFIX.length);
  const digests = body === "" ? [] : body.split(",");
  if (digests.length > A2_BANK_MAX_CODES || new Set(digests).size !== digests.length) return null;
  return digests;
}

/** A strictly valid A2 bank (an exhausted "teka-rc2$" included). */
export function isValidA2Bank(stored: string | null | undefined): boolean {
  return parseA2Bank(stored) !== null;
}

/** The stored A2 bank of 0..10 distinct digests (throws on anything else; never prints a value). */
export function serializeA2Bank(digests: readonly string[]): string {
  if (digests.length > A2_BANK_MAX_CODES || !digests.every((d) => DIGEST.test(d)) || new Set(digests).size !== digests.length) {
    throw new Error("invalid A2 recovery bank");
  }
  return A2_BANK_PREFIX + digests.join(",");
}

/** The account- and version-bound digest of one canonical A2 code. */
export function a2Digest(userId: string, canonical: string): string {
  if (!USER_ID.test(userId) || !CANONICAL.test(canonical)) throw new Error("invalid A2 digest input");
  return createHash("sha256").update(`${A2_DIGEST_DOMAIN}\n${userId}\n${canonical}`, "utf8").digest("hex");
}

/** Ten distinct canonical A2 codes from the pinned CSPRNG (bounded redraw of a duplicate). */
export function newA2CanonicalCodes(): string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < A2_BANK_MAX_CODES; i++) {
    let drawn: string | null = null;
    for (let d = 0; d < DRAWS_PER_CODE && drawn === null; d++) {
      const candidate = generateRandomString(A2_CODE_LENGTH, "a-z", "0-9");
      if (CANONICAL.test(candidate) && !seen.has(candidate)) drawn = candidate;
    }
    if (drawn === null) throw new Error("recovery code generation failed");
    seen.add(drawn);
    codes.push(drawn);
  }
  return codes;
}

/**
 * A new A2 bank for `userId`: the codes in their displayed form (shown ONCE by the caller)
 * and the stored hash-only bank. Nothing else keeps the codes.
 */
export function newA2Bank(userId: string): { codes: string[]; stored: string } {
  const canonical = newA2CanonicalCodes();
  const stored = serializeA2Bank(canonical.map((c) => a2Digest(userId, c)));
  return { codes: canonical.map(formatA2RecoveryCode), stored };
}

export type A2Consumption =
  | { status: "corrupt" }
  | { status: "malformed" }
  | { status: "no_match" }
  | { status: "matched"; stored: string; remaining: number };

/**
 * Verifies one input against a stored A2 bank: normalise (A2 rules) -> ONE digest -> compared
 * with EVERY stored digest in constant time (no early exit) -> the bank without the matched
 * digest. The caller writes it with a compare-and-swap on the previous value.
 */
export function consumeA2Code(stored: string, userId: string, input: string): A2Consumption {
  const digests = parseA2Bank(stored);
  if (digests === null || !USER_ID.test(userId)) return { status: "corrupt" };
  const canonical = normalizeA2RecoveryCode(input);
  if (canonical === null) return { status: "malformed" };
  const candidate = a2Digest(userId, canonical);
  let matchedIndex = -1;
  digests.forEach((d, i) => {
    if (constantTimeEqual(d, candidate) && matchedIndex === -1) matchedIndex = i;
  });
  if (matchedIndex === -1) return { status: "no_match" };
  const remaining = digests.filter((_, i) => i !== matchedIndex);
  return { status: "matched", stored: serializeA2Bank(remaining), remaining: remaining.length };
}

/** The legacy encrypted bank's codes, or null when it cannot be read (fail closed, no detail). */
export async function readLegacyBank(key: SecretKey, stored: string): Promise<string[] | null> {
  if (bankFormat(stored) !== "legacy") return null;
  try {
    return await decryptRecoveryCodes(key, stored);
  } catch {
    return null;
  }
}

/** Remaining codes of a stored bank of either format; null when unreadable (no 500, no detail). */
export async function remainingRecoveryCodes(key: SecretKey, stored: string | null | undefined): Promise<number | null> {
  if (typeof stored !== "string") return null;
  const format = bankFormat(stored);
  if (format === "a2") return parseA2Bank(stored)?.length ?? null;
  if (format === "legacy") return (await readLegacyBank(key, stored))?.length ?? null;
  return null;
}
