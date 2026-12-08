/**
 * TEKA-V2-P07B.1 (TD-14): the pilot gate and the entry decision are read once per request transaction. A fake
 * transaction counts the statements; the database answers are a single row that opens every gate step.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ContextTx } from "@/server/db/context";
import { pilotEntry, pilotGradesOf } from "@/server/v2/pilot/family";

const ENABLED = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1" };
const saved: Record<string, string | undefined> = {};
const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";

function fakeTx(opts: { open?: boolean; fail?: boolean } = {}): { tx: ContextTx; calls: () => number } {
  let n = 0;
  const row = { ok: true, readable: 8, published_read: opts.open !== false, family_enrollment_write: true, r: true, w: true, cls: "fictional_fixture" };
  const tx = {
    execute: () => {
      n += 1;
      return opts.fail ? Promise.reject(new Error("boom")) : Promise.resolve({ rows: [row] });
    },
  } as unknown as ContextTx;
  return { tx, calls: () => n };
}

beforeEach(() => {
  for (const [k, v] of Object.entries(ENABLED)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
});
afterEach(() => {
  for (const k of Object.keys(ENABLED)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("pilot gate / entry memo per transaction (TD-14)", () => {
  it("a second and third entry decision in the same transaction issue no statement", async () => {
    const { tx, calls } = fakeTx();
    const first = await pilotEntry(tx, HOUSEHOLD);
    expect(first?.mode).toBe("fixture");
    const once = calls();
    expect(once).toBe(4); // catalog, v2 catalog readable, toggles, family_open: the fixture clock asks nothing
    expect(await pilotEntry(tx, HOUSEHOLD)).toEqual(first);
    expect(await pilotEntry(tx, HOUSEHOLD)).toEqual(first);
    expect(calls()).toBe(once);
  });

  it("pilotGradesOf reuses the entry decision (only its own enrollment query is added)", async () => {
    const { tx, calls } = fakeTx();
    await pilotEntry(tx, HOUSEHOLD);
    const before = calls();
    await pilotGradesOf(tx, HOUSEHOLD);
    expect(calls()).toBe(before + 1);
  });

  it("another transaction reads the gate again (no cross-request memory)", async () => {
    const a = fakeTx();
    const b = fakeTx();
    await pilotEntry(a.tx, HOUSEHOLD);
    await pilotEntry(b.tx, HOUSEHOLD);
    expect(a.calls()).toBe(4);
    expect(b.calls()).toBe(4);
  });

  it("a closed gate stays closed for the transaction; a failed read is not remembered", async () => {
    const closed = fakeTx({ open: false });
    expect(await pilotEntry(closed.tx, HOUSEHOLD)).toBeNull();
    expect(await pilotEntry(closed.tx, HOUSEHOLD)).toBeNull();
    expect(closed.calls()).toBe(3); // stops at published_read
    const failing = fakeTx({ fail: true });
    await expect(pilotEntry(failing.tx, HOUSEHOLD)).rejects.toThrow("boom");
    await expect(pilotEntry(failing.tx, HOUSEHOLD)).rejects.toThrow("boom");
    expect(failing.calls()).toBe(2);
  });
});
