/**
 * Phase 07-C security stream, TD-19: the pure slot arithmetic behind the 2026-12-08 integration failure, with an
 * explicit clock (matchTotpSlot(secret, code, nowMs)). No database, no wall clock.
 */
import { describe, expect, it } from "vitest";
import { currentTotpSlot, matchTotpSlot, newTotpSecret, TOTP_PERIOD_SECONDS, totpCodeAt } from "@/server/mfa/totp";

const P = TOTP_PERIOD_SECONDS * 1000;

describe("TOTP slot arithmetic (explicit clock)", () => {
  it("slot boundaries: the last millisecond of a period belongs to it, the next millisecond to the next slot", () => {
    const s = 59_000_000;
    expect(currentTotpSlot(s * P)).toBe(s);
    expect(currentTotpSlot((s + 1) * P - 1)).toBe(s);
    expect(currentTotpSlot((s + 1) * P)).toBe(s + 1);
  });

  it("window 1: codes of s-1, s, s+1 match (the highest matching slot is returned); s-2 and s+2 never do", async () => {
    const secret = newTotpSecret();
    const s = 59_000_123;
    const now = s * P + 12_345;
    const codes = new Map<number, string>();
    for (let d = -2; d <= 2; d++) codes.set(d, await totpCodeAt(secret, s + d));
    // A collision between two of these five slots (probability ~1e-5) would make the case ambiguous: report it.
    if (new Set(codes.values()).size !== 5) throw new Error("HOTP collision among five slots of this random secret");
    expect(await matchTotpSlot(secret, codes.get(-1)!, now)).toBe(s - 1);
    expect(await matchTotpSlot(secret, codes.get(0)!, now)).toBe(s);
    expect(await matchTotpSlot(secret, codes.get(1)!, now)).toBe(s + 1);
    expect(await matchTotpSlot(secret, codes.get(-2)!, now)).toBeNull();
    expect(await matchTotpSlot(secret, codes.get(2)!, now)).toBeNull();
  });

  it("TD-19: a code recomputed as hotp(currentSlot + 1) AFTER a boundary is hotp(s + 2), a different code that the server matches to slot s + 2 (> the claimed s + 1), whereas the code actually used still matches only s + 1", async () => {
    const secret = newTotpSecret();
    const s = 59_000_456;
    const beforeBoundary = (s + 1) * P - 250; // sign-in instant (slot s)
    const afterBoundary = (s + 1) * P + 50; // replay line on a slow machine (slot s + 1)
    const used = await totpCodeAt(secret, currentTotpSlot(beforeBoundary) + 1); // what the sign-in sent: hotp(s + 1)
    const recomputed = await totpCodeAt(secret, currentTotpSlot(afterBoundary) + 1); // what the old replay line sent
    expect(recomputed).toBe(await totpCodeAt(secret, s + 2));
    if (recomputed === used) throw new Error("HOTP collision between s + 1 and s + 2 of this random secret");
    const claimed = await matchTotpSlot(secret, used, beforeBoundary);
    expect(claimed).toBe(s + 1);
    // The genuine replay matches s + 1 again: the claim `last_totp_counter < slot` refuses it (s + 1 < s + 1 is false).
    expect(await matchTotpSlot(secret, used, afterBoundary)).toBe(s + 1);
    // The recomputed code matches s + 2: strictly greater than the claimed counter, so it is NOT a replay.
    expect(await matchTotpSlot(secret, recomputed, afterBoundary)).toBe(s + 2);
  });
});
