/**
 * Phase 3B.3 unit tests of the MFA primitives as used by Teka (pinned library functions,
 * controlled test clock for the TOTP slots). Secrets here are throwaway values generated in
 * memory by the library; assertions compare booleans or formats, never print a secret.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { MFA_COOKIE } from "@/server/config/cookies";
import { challengeTokenFromRequest, challengeTokenHash, clearedMfaCookie, mfaCookie, newChallengeToken } from "@/server/mfa/challenge";
import { totpQrSvg } from "@/server/mfa/qr";
import {
  consumeRecoveryCode,
  currentTotpSlot,
  decryptRecoveryCodes,
  decryptSecret,
  encryptRecoveryCodes,
  encryptSecret,
  matchTotpSlot,
  newTotpSecret,
  normalizeRecoveryCode,
  normalizeTotpCode,
  provisioningUri,
  totpCodeAt,
} from "@/server/mfa/totp";
// Phase 4 Stage 4.0: the legacy generator left src/ (every new bank is A2); the LEGACY
// verification primitives below stay covered with a labelled fixture generator.
import { newLegacyRecoveryCodes as newRecoveryCodes, swapLegacyCase, SYNTHETIC_LEGACY_RECOVERY_CODES } from "../support/legacy-recovery-codes";

afterEach(() => {
  vi.useRealTimers();
});

describe("TOTP slot selection (library hotp, explicit window +-1, controlled clock)", () => {
  it("accepts T-1, T and T+1, refuses T-2 and T+2, and reports the matched slot", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-26T12:00:15Z"));
    const secret = newTotpSecret();
    const s = currentTotpSlot();
    for (const [offset, accepted] of [
      [-2, false],
      [-1, true],
      [0, true],
      [1, true],
      [2, false],
    ] as const) {
      const code = await totpCodeAt(secret, s + offset);
      const slot = await matchTotpSlot(secret, code);
      expect([offset, slot === null ? null : slot - s]).toEqual([offset, accepted ? offset : null]);
    }
  });

  it("a slot boundary is decided by the clock (period 30 s)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-26T12:00:29.999Z"));
    const a = currentTotpSlot();
    vi.setSystemTime(new Date("2026-10-26T12:00:30.000Z"));
    expect(currentTotpSlot()).toBe(a + 1);
  });

  it("never matches a malformed or wrong code; the highest matching slot wins", async () => {
    const secret = newTotpSecret();
    expect(await matchTotpSlot(secret, "")).toBeNull();
    expect(await matchTotpSlot(secret, "12345")).toBeNull();
    // The highest-match rule: if two slots produced the same code, the later one is claimed.
    const s = currentTotpSlot();
    const c0 = await totpCodeAt(secret, s);
    const slot = await matchTotpSlot(secret, c0);
    expect(slot === null ? null : slot >= s).toBe(true);
  });
});

describe("input normalisation", () => {
  it("TOTP: NFKC, spaces removed, exactly six ASCII digits", () => {
    expect(normalizeTotpCode(" 123 456 ")).toBe("123456");
    expect(normalizeTotpCode("１２３４５６")).toBe("123456"); // full-width digits (NFKC)
    for (const bad of ["12345", "1234567", "12a456", "", "١٢٣٤٥٦"]) expect([bad, normalizeTotpCode(bad)]).toEqual([bad, null]);
  });

  it("LEGACY recovery codes: 5+5 alphanumeric, the hyphen optional on input and re-inserted, case kept", () => {
    expect(normalizeRecoveryCode("abCDe-12345")).toBe("abCDe-12345");
    expect(normalizeRecoveryCode("abCDe12345")).toBe("abCDe-12345");
    expect(normalizeRecoveryCode(" abCDe 12345 ")).toBe("abCDe-12345");
    for (const bad of ["abcd-12345", "abcde--12345", "abcde_12345", "abcde-1234!", ""]) expect([bad, normalizeRecoveryCode(bad)]).toEqual([bad, null]);
  });
});

describe("LEGACY recovery codes and storage format (labelled fixture generator; verification kept)", () => {
  it("10 distinct codes in the library format; single use with constant-time comparison; case-sensitive", () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes.every((c) => /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(c))).toBe(true);
    const used = consumeRecoveryCode(codes, codes[3]!);
    expect([used.matched, used.remaining.length, used.remaining.includes(codes[3]!)]).toEqual([true, 9, false]);
    const again = consumeRecoveryCode(used.remaining, codes[3]!);
    expect(again.matched).toBe(false);
    // Case-sensitive, deterministically (Root T2): the LABELLED synthetic mixed-case NONSECRET bank
    // always has letters to swap, so this assertion never depends on a random draw.
    const fixed = [...SYNTHETIC_LEGACY_RECOVERY_CODES];
    expect(fixed.every((c) => normalizeRecoveryCode(c) === c && /[a-z]/.test(c) && /[A-Z]/.test(c))).toBe(true);
    const swapped = swapLegacyCase(fixed[0]!);
    expect([swapped !== fixed[0], fixed.includes(swapped), normalizeRecoveryCode(swapped) === swapped]).toEqual([true, false, true]);
    expect(consumeRecoveryCode(fixed, swapped).matched).toBe(false);
    expect(consumeRecoveryCode(fixed, fixed[0]!).matched).toBe(true);
  });

  it("secrets and codes round-trip through the library's symmetricEncrypt (plugin format), never as plaintext", async () => {
    const key = "k".repeat(48);
    const secret = newTotpSecret();
    const ct = await encryptSecret(key, secret);
    expect(ct.includes(secret)).toBe(false);
    expect(/^[0-9a-f]+$/.test(ct)).toBe(true);
    expect((await decryptSecret(key, ct)) === secret).toBe(true);
    const codes = newRecoveryCodes();
    const cc = await encryptRecoveryCodes(key, codes);
    expect(codes.some((c) => cc.includes(c))).toBe(false);
    expect((await decryptRecoveryCodes(key, cc)).join() === codes.join()).toBe(true);
    await expect(decryptSecret("x".repeat(48), ct)).rejects.toThrow();
  });
});

describe("provisioning URI and the local QR rendering (uqr, fixed options)", () => {
  it("the manual key is the base32 of the secret; the QR is a self-contained SVG; a foreign URI is refused", () => {
    const { uri, manualKey } = provisioningUri(newTotpSecret(), "staff@exemple.test");
    expect(uri.startsWith("otpauth://totp/Teka%20Edu:staff%40exemple.test?")).toBe(true);
    expect(/^[A-Z2-7]+$/.test(manualKey)).toBe(true);
    expect(new URL(uri).searchParams.get("digits")).toBe("6");
    expect(new URL(uri).searchParams.get("period")).toBe("30");
    const svg = totpQrSvg(uri);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.includes(manualKey) || svg.includes("otpauth")).toBe(false); // the payload is never written as text
    expect(svg).toContain('fill="#ffffff"');
    expect(() => totpQrSvg("https://example.com/")).toThrow();
    expect(() => totpQrSvg(`otpauth://totp/${"a".repeat(600)}`)).toThrow();
  });
});

describe("challenge token and cookie", () => {
  it("32 random bytes, SHA-256 stored; malformed tokens are rejected; one cookie name only, one path, Strict", () => {
    const { token, hash } = newChallengeToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challengeTokenHash(token)).toBe(hash);
    for (const bad of ["", "x".repeat(42), `${token}=`, token.slice(0, 42) + "!"]) expect(challengeTokenHash(bad)).toBeNull();
    const req = (cookie: string) => new Request("http://localhost:3000/api/v1/mfa/totp", { headers: { cookie } });
    expect(challengeTokenFromRequest(req(`a=b; ${MFA_COOKIE}=${token}`))).toBe(token);
    expect(challengeTokenFromRequest(req(`${MFA_COOKIE}=${token}; ${MFA_COOKIE}=${token}`))).toBeNull();
    expect(challengeTokenFromRequest(req("teka3e.session_token=abc"))).toBeNull();
    const now = new Date();
    const c = mfaCookie(token, new Date(now.getTime() + 600_000), now, true);
    expect(c).toBe(`${MFA_COOKIE}=${token}; Path=/api/v1/mfa; Max-Age=600; HttpOnly; SameSite=Strict; Secure`);
    expect(mfaCookie(token, new Date(now.getTime() + 3600_000), now, false)).toContain("Max-Age=900"); // never above 15 min
    expect(clearedMfaCookie(false)).toBe(`${MFA_COOKIE}=; Path=/api/v1/mfa; Max-Age=0; HttpOnly; SameSite=Strict`);
  });
});
