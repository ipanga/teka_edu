/**
 * Phase 4 Stage 4.0 (Root D1): a bank never holds two equal codes. A duplicate draw is
 * redrawn at most 32 times per code; an (in practice impossible) exhaustion FAILS and the
 * error carries no drawn value. The library generator is replaced by a constant fake here
 * (this file only), so the value below is a fixed NONSECRET sentinel.
 */
import type * as BetterAuthCrypto from "better-auth/crypto";
import { describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ calls: 0, value: "zzzzzqqqqqzzzzzqqqqqzzzzz" }));
vi.mock("better-auth/crypto", async (importOriginal) => {
  const real = await importOriginal<typeof BetterAuthCrypto>();
  return {
    ...real,
    generateRandomString: () => {
      fake.calls += 1;
      return fake.value;
    },
  };
});

describe("bounded redraw of a duplicate code", () => {
  it("the first code is kept, the second exhausts its 32 draws, and the error names no value", async () => {
    const { newA2CanonicalCodes, newA2Bank } = await import("@/server/mfa/recovery-codes");
    fake.calls = 0;
    let message = "";
    try {
      newA2CanonicalCodes();
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toBe("recovery code generation failed");
    expect(fake.calls).toBe(1 + 32);
    expect(message.includes("zzzzz") || message.includes("qqqqq")).toBe(false);
    expect(() => newA2Bank("11111111-1111-4111-8111-111111111111")).toThrow("recovery code generation failed");
  });
});
