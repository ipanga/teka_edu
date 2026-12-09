/**
 * TEKA-V2-P07D (TD-7): the family mode of the onboarding page (/bienvenue). An adult without a household sees the V2
 * navigation only when the household they are about to create would be V2 (fixture mode, read gate open); V2 off and the
 * canonical release (admission needs an invitation) stay V1 without any statement. A fake transaction answers every gate
 * step with one row (same technique as v2-pilot-gate-memo.test.ts).
 */
import { afterEach, describe, expect, it } from "vitest";
import type { ContextTx } from "@/server/db/context";
import { decideOnboardingMode } from "@/server/pages/family-mode";

const KEYS = ["TEKA_V2_FOUNDATION", "TEKA_ENV", "DATABASE_URL", "TEKA_V2_RELEASE", "TEKA_V2_RELEASE_CONFIRM"] as const;
const DB = "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1";
const FIXTURE = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: DB };
const CANONICAL = { TEKA_V2_RELEASE: "canonical_pilot", TEKA_V2_RELEASE_CONFIRM: "invited_households_only", TEKA_ENV: "test", DATABASE_URL: DB };
const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function setEnv(e: Partial<Record<(typeof KEYS)[number], string>>): void {
  for (const k of KEYS) {
    if (e[k] === undefined) delete process.env[k];
    else process.env[k] = e[k];
  }
}
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function fakeTx(open = true): { tx: ContextTx; calls: () => number } {
  let n = 0;
  const row = { ok: true, readable: 8, published_read: open, family_enrollment_write: true, r: open, w: open, cls: "fictional_fixture" };
  const tx = {
    execute: () => {
      n += 1;
      return Promise.resolve({ rows: [row] });
    },
  } as unknown as ContextTx;
  return { tx, calls: () => n };
}

describe("onboarding family mode (TD-7)", () => {
  it("V2 off: an adult without a household gets V1, and nothing is asked of the database", async () => {
    setEnv({ TEKA_ENV: "test", DATABASE_URL: DB });
    const { tx, calls } = fakeTx();
    expect(await decideOnboardingMode(tx, null)).toBe("v1");
    expect(calls()).toBe(0);
  });

  it("V2 off with a household (caregiver): V1, as the family pages decide", async () => {
    setEnv({ TEKA_ENV: "test", DATABASE_URL: DB });
    const { tx, calls } = fakeTx();
    expect(await decideOnboardingMode(tx, HOUSEHOLD)).toBe("v1");
    expect(calls()).toBe(0);
  });

  it("fixture mode, read gate open: the future household is V2, so the page gets the V2 navigation", async () => {
    setEnv(FIXTURE);
    const { tx } = fakeTx(true);
    expect(await decideOnboardingMode(tx, null)).toBe("v2");
  });

  it("fixture mode, read gate closed: V1", async () => {
    setEnv(FIXTURE);
    const { tx } = fakeTx(false);
    expect(await decideOnboardingMode(tx, null)).toBe("v1");
  });

  it("canonical release: a household that does not exist yet has no invitation, so V1 without a statement", async () => {
    setEnv(CANONICAL);
    const { tx, calls } = fakeTx(true);
    expect(await decideOnboardingMode(tx, null)).toBe("v1");
    expect(calls()).toBe(0);
  });

  it("an adult who already belongs to a household gets that household's decision (fixture: V2 when open)", async () => {
    setEnv(FIXTURE);
    expect(await decideOnboardingMode(fakeTx(true).tx, HOUSEHOLD)).toBe("v2");
    expect(await decideOnboardingMode(fakeTx(false).tx, HOUSEHOLD)).toBe("v1");
  });
});
