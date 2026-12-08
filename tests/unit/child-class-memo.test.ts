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

function changingTx(): { tx: ContextTx; setGrade: (g: string) => void; calls: () => number } {
  let n = 0;
  let grade = "MS";
  const tx = {
    execute: () => {
      n += 1;
      if (n === 1) return Promise.resolve({ rows: [{ ok: true }] });
      // childV2Class's own query returns grade_code/academic_year_id; childClassesOf's adds child_id/open.
      return Promise.resolve({ rows: [{ child_id: C, grade_code: grade, academic_year_id: "y", open: true }] });
    },
  } as unknown as ContextTx;
  return { tx, setGrade: (g) => (grade = g), calls: () => n };
}

describe("childV2Class is never memoized (07-C review M1: V1 re-reads facts after a lock wait)", () => {
  it("a class change committed during the wait is seen by the second read in the same transaction", async () => {
    const { tx, setGrade, calls } = changingTx();
    expect((await childV2Class(tx, H, C))?.grade).toBe("MS");
    setGrade("GS"); // a concurrent enrollChild committed while this transaction waited on the child lock
    expect((await childV2Class(tx, H, C))?.grade).toBe("GS");
    expect(calls()).toBe(3); // catalog once (memoized: cannot change), then one fresh query per read
  });
});

describe("canonical class memo per transaction", () => {
  it("page loaders: catalog + one household query, whatever the number of childClassesOf readers", async () => {
    const { tx, calls } = fakeTx();
    expect((await childClassesOf(tx, H)).byChild.get(C)?.grade).toBe("MS");
    await Promise.all([childClassesOf(tx, H), childClassesOf(tx, H)]);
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
