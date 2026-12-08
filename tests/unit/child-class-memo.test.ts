/**
 * TEKA-V2-P07B.1 (TD-14 follow-up): the canonical class (TD-1) is read once per request transaction. A V1 child page
 * asked the catalog 4 times and the class 3 times (final perf run, 2026-12-08). A fake transaction counts statements.
 */
import { describe, expect, it } from "vitest";
import type { ContextTx } from "@/server/db/context";
import { childClassesOf, childV2Class } from "@/server/services/child-class";

const H = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";

function fakeTx(readable = true): { tx: ContextTx; calls: () => number } {
  let n = 0;
  const tx = {
    execute: () => {
      n += 1;
      // 1st statement: catalog check; then the household's sidecar rows.
      return Promise.resolve({ rows: n === 1 ? [{ ok: readable }] : [{ child_id: C, grade_code: "MS", academic_year_id: "y", open: true }] });
    },
  } as unknown as ContextTx;
  return { tx, calls: () => n };
}

describe("canonical class memo per transaction", () => {
  it("catalog + one household query, whatever the number of readers in the same transaction", async () => {
    const { tx, calls } = fakeTx();
    expect(await childV2Class(tx, H, C)).toEqual({ grade: "MS", academicYearId: "y" });
    expect((await childClassesOf(tx, H)).byChild.get(C)?.grade).toBe("MS");
    expect(await childV2Class(tx, H, C)).toEqual({ grade: "MS", academicYearId: "y" });
    await Promise.all([childClassesOf(tx, H), childV2Class(tx, H, C)]);
    expect(calls()).toBe(2);
  });

  it("a new transaction reads again (no cross-request cache)", async () => {
    const a = fakeTx();
    const b = fakeTx();
    await childClassesOf(a.tx, H);
    await childClassesOf(b.tx, H);
    expect([a.calls(), b.calls()]).toEqual([2, 2]);
  });

  it("no sidecar: one catalog statement, no class (V1 behaviour)", async () => {
    const { tx, calls } = fakeTx(false);
    expect(await childV2Class(tx, H, C)).toBeNull();
    expect(await childV2Class(tx, H, C)).toBeNull();
    expect(calls()).toBe(1);
  });
});
