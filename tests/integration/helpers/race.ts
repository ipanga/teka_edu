/**
 * Deterministic interleavings for the Phase 3B.3 race regressions on real PostgreSQL:
 * - Barrier: a one-shot gate armed by a test and passed through the labelled test-only
 *   hooks of the auth request (AuthTestHooks: after the library's password verification,
 *   or right after the per-adult lock inside the session hook);
 * - lock waiters: observed in pg_stat_activity through the labelled superuser fixture
 *   connection of the DISPOSABLE database (never an authorisation assertion);
 * - an external row lock held by that fixture connection (Codex's arrangement).
 */
import pg from "pg";
import type { AuthTestHooks } from "@/server/auth/scope";
import type { TestDb } from "./test-db";

export type Barrier = { reached: Promise<void>; release: () => void; wait: () => Promise<void> };

export function barrier(): Barrier {
  let onReached: () => void = () => undefined;
  let onRelease: () => void = () => undefined;
  const reached = new Promise<void>((r) => (onReached = r));
  const released = new Promise<void>((r) => (onRelease = r));
  return {
    reached,
    release: () => onRelease(),
    wait: async () => {
      onReached();
      await released;
    },
  };
}

/** Gates read by the hooks; each is consumed by the first request that reaches it. */
export type Gates = { afterVerify: Barrier | null; afterLock: Barrier | null; afterLockPath?: string };

export function gatedHooks(gates: Gates): AuthTestHooks {
  return {
    afterPasswordVerified: async (ok) => {
      const g = gates.afterVerify;
      if (ok && g) {
        gates.afterVerify = null;
        await g.wait();
      }
    },
    afterAdultLock: async (path) => {
      const g = gates.afterLock;
      if (g && (!gates.afterLockPath || gates.afterLockPath === path)) {
        gates.afterLock = null;
        await g.wait();
      }
    },
  };
}

/** Number of backends of this disposable database currently waiting on a heavyweight lock. */
export async function lockWaiters(t: TestDb): Promise<number> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    const r = await c.query<{ n: number }>("select count(*)::int as n from pg_stat_activity where datname = $1 and wait_event_type = 'Lock'", [t.name]);
    return r.rows[0]!.n;
  } finally {
    await c.end();
  }
}

export async function waitForLockWaiters(t: TestDb, n: number, timeoutMs = 15_000): Promise<void> {
  // Monotonic clock: tests may freeze Date (TOTP slots).
  const start = performance.now();
  for (;;) {
    if ((await lockWaiters(t)) >= n) return;
    if (performance.now() - start > timeoutMs) throw new Error(`expected ${n} lock waiter(s)`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Holds `statement` (a row lock) in an open transaction of the fixture connection until release. */
export async function holdLock(t: TestDb, statement: string, params: unknown[]): Promise<{ release: () => Promise<void> }> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  await c.query("begin");
  await c.query(statement, params);
  return {
    release: async () => {
      try {
        await c.query("commit");
      } finally {
        await c.end();
      }
    },
  };
}
