/**
 * TOTP and recovery codes with the PINNED library primitives only (Phase 3B.3, note
 * §1.3-§1.5, §5.5): no custom HMAC, TOTP, random or encryption code.
 * - secrets: better-auth/crypto generateRandomString(32) (the plugin's own enrolment
 *   secret), stored with symmetricEncrypt({ key: auth.$context.secretConfig }) exactly as
 *   the plugin stores them (plugin-compatible ciphertext);
 * - verification: @better-auth/utils/otp createOTP(secret).hotp(counter) for the three
 *   slots s-1, s, s+1 (explicit window 1, 30 s period, 6 digits), each compared with
 *   better-auth/crypto constantTimeEqual; ALL three are always computed; the matched slot
 *   is returned so that the caller can claim it atomically (replay protection);
 * - recovery codes: 10 x generateRandomString(10, a-z, 0-9, A-Z) formatted xxxxx-xxxxx
 *   (the plugin's own generator), stored as symmetricEncrypt(JSON.stringify(codes)).
 * Nothing here logs or returns a secret except to its caller.
 */
import { createOTP } from "@better-auth/utils/otp";
import { constantTimeEqual, generateRandomString, symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";

export type SecretKey = Parameters<typeof symmetricEncrypt>[0]["key"];

export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
/** Accepted slots around the current one (-1, 0, +1). */
export const TOTP_WINDOW = 1;
export const RECOVERY_CODE_COUNT = 10;
export const TOTP_ISSUER = "Teka Edu";

const TOTP_CODE = /^[0-9]{6}$/;
const RECOVERY_CODE = /^([A-Za-z0-9]{5})-?([A-Za-z0-9]{5})$/;

/** NFKC, spaces removed; null unless exactly six ASCII digits. */
export function normalizeTotpCode(input: string): string | null {
  const v = input.normalize("NFKC").replace(/\s+/g, "");
  return TOTP_CODE.test(v) ? v : null;
}

/** NFKC, spaces removed, hyphen re-inserted; case-sensitive; null when malformed. */
export function normalizeRecoveryCode(input: string): string | null {
  const v = input.normalize("NFKC").replace(/\s+/g, "");
  const m = RECOVERY_CODE.exec(v);
  return m ? `${m[1]}-${m[2]}` : null;
}

export function currentTotpSlot(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / (TOTP_PERIOD_SECONDS * 1000));
}

/**
 * The highest slot among s-1, s, s+1 whose code equals `code`, or null. Every slot is
 * computed and compared (constant-time per comparison).
 */
export async function matchTotpSlot(secret: string, code: string, nowMs: number = Date.now()): Promise<number | null> {
  const otp = createOTP(secret, { digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS });
  const s = currentTotpSlot(nowMs);
  let matched: number | null = null;
  for (let c = s - TOTP_WINDOW; c <= s + TOTP_WINDOW; c++) {
    const expected = await otp.hotp(c);
    if (constantTimeEqual(expected, code)) matched = c;
  }
  return matched;
}

/** For tests and the enrolment check: the library's code of a given slot. */
export async function totpCodeAt(secret: string, slot: number): Promise<string> {
  return createOTP(secret, { digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS }).hotp(slot);
}

export function newTotpSecret(): string {
  return generateRandomString(32);
}

/** otpauth:// URI (library format) and the manual key (base32 of the secret bytes). */
export function provisioningUri(secret: string, account: string): { uri: string; manualKey: string } {
  const uri = createOTP(secret, { digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS }).url(TOTP_ISSUER, account);
  const manualKey = new URL(uri).searchParams.get("secret") ?? "";
  return { uri, manualKey };
}

export function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => generateRandomString(10, "a-z", "0-9", "A-Z")).map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

export async function encryptSecret(key: SecretKey, secret: string): Promise<string> {
  return symmetricEncrypt({ key, data: secret });
}

export async function decryptSecret(key: SecretKey, ciphertext: string): Promise<string> {
  return symmetricDecrypt({ key, data: ciphertext });
}

export async function encryptRecoveryCodes(key: SecretKey, codes: string[]): Promise<string> {
  return symmetricEncrypt({ key, data: JSON.stringify(codes) });
}

export async function decryptRecoveryCodes(key: SecretKey, ciphertext: string): Promise<string[]> {
  const parsed = JSON.parse(await symmetricDecrypt({ key, data: ciphertext })) as unknown;
  if (!Array.isArray(parsed) || !parsed.every((c) => typeof c === "string")) throw new Error("unexpected recovery code format");
  return parsed;
}

/** Compares `code` with EVERY stored code (constant time each); returns the remaining set. */
export function consumeRecoveryCode(stored: string[], code: string): { matched: boolean; remaining: string[] } {
  let matchedIndex = -1;
  stored.forEach((c, i) => {
    if (constantTimeEqual(c, code) && matchedIndex === -1) matchedIndex = i;
  });
  if (matchedIndex === -1) return { matched: false, remaining: stored };
  return { matched: true, remaining: stored.filter((_, i) => i !== matchedIndex) };
}
