/**
 * Phase 3B.3 corrections on real PostgreSQL 17 as teka_app (disposable database):
 *
 * B3-SESSION-CASCADE-LOCK. Deleting a session deletes its step-up proofs (ON DELETE
 * CASCADE): session row -> proof rows. A proof consumer that locked the proof first and
 * deleted the session afterwards (revocations, MFA password rotation) formed a cycle with
 * a deletion that takes no per-adult lock (native sign-out, the library's expired-session
 * cleanup, the staff idle cleanup): 40P01 (Codex's reproduction). consumeStepUp now locks
 * the session row BEFORE its proofs, so both sides only queue on the session row.
 * Covered: a labelled SQL control reproducing the pre-fix cycle, the fixed function in
 * both arrival orders, and real handlers (revoke-all, current-session revoke, MFA password
 * rotation vs native sign-out; sign-out first; library expired cleanup; staff request
 * cleanup) with positive outcomes, no 500 and no deadlock (pg_stat_database counter, whose
 * detection is itself proven by the control).
 *
 * R2 post-wait clock. A statement that waited for a lock keeps its pre-wait
 * statement_timestamp(): every time-sensitive check now runs in a LATER statement. Proven
 * with real lock waits crossing a boundary (adult lock, staff idle touch, step-up window,
 * MFA challenge expiry, operator authorisation expiry), each with an in-window control and,
 * for the idle touch, a labelled control of the pre-fix single statement.
 *
 * Factor replacement under +/-1 skew keeps the account-global maximum (no replay window
 * reopened) and completes; the new factor signs in once past the maximum.
 *
 * Locks are held by the labelled superuser fixture connection; ageing rows that triggers
 * keep immutable uses session_replication_role = replica on this DISPOSABLE database only.
 */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeStepUp } from "@/server/account/step-up";
import { resolveIdentity } from "@/server/actor/actor";
import { lockAdult } from "@/server/auth/adult-lock";
import { createAuth } from "@/server/auth/auth";
import * as schema from "@/server/db/schema";
import { authorizeMfaReplacement } from "../../scripts/operator/authorize-mfa-lib";
import { cookieJar, createHarness, GOOD_PASSWORD, ORIGIN, recordingMailer, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, verifiedAdult } from "./helpers/flows";
import { advanceSlots, codeAt, enrol, mfaCookieOf, mfaSignIn, passwordStep, pendingSecret, staffAdult } from "./helpers/mfa";
import { barrier, holdLock, waitForLockWaiters, type Barrier } from "./helpers/race";
import { registerSecret } from "./helpers/secrets";
import { createTestDb, requireEnv, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
/** Paused right after a step-up proof was consumed (session row + proof locked). */
let hA: Harness;
/** Paused just before COMMIT. */
let hB: Harness;
const gates: { consumed: Barrier | null; commit: Barrier | null } = { consumed: null, commit: null };

beforeAll(async () => {
  t = await createTestDb("cascade");
  h = createHarness(t);
  hA = createHarness(t, {
    testHooks: {
      afterStepUpConsumed: async () => {
        const g = gates.consumed;
        gates.consumed = null;
        if (g) await g.wait();
      },
    },
  });
  hB = createHarness(t, {
    testHooks: {
      beforeCommit: async () => {
        const g = gates.commit;
        gates.commit = null;
        if (g) await g.wait();
      },
    },
  });
  // A qualified Superadmin no test touches (nothing below removes a qualification anyway).
  await enrol(h, await staffAdult(h, t, "cas.anchor"));
});
afterAll(async () => t?.drop());
beforeEach(async () => {
  gates.consumed = null;
  gates.commit = null;
  await resetRateLimits(h);
});
afterEach(() => {
  vi.useRealTimers();
});

const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;
const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const q = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await h.db.execute<T>(query)).rows;
const sessions = async (userId: string) => (await q<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`))[0]!.n;
const stepUp = (cookie: string, body: Record<string, unknown> = { password: GOOD_PASSWORD }) => h.call("POST", "/api/v1/account/step-up", { cookie, body });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fixtureClient(): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  return c;
}

/** LABELLED FIXTURE: bypasses row triggers to age rows (disposable database only). */
async function age(statement: string, params: unknown[]): Promise<void> {
  const c = await fixtureClient();
  try {
    await c.query("set session_replication_role = replica");
    await c.query(statement, params);
  } finally {
    await c.end();
  }
}

/** Database-wide deadlock count (stats flushed: the measured backends have exited). */
async function deadlocks(): Promise<number> {
  const c = await fixtureClient();
  try {
    await c.query("select pg_stat_clear_snapshot()");
    const r = await c.query<{ n: string }>("select deadlocks::text as n from pg_stat_database where datname = $1", [t.name]);
    return Number(r.rows[0]?.n ?? 0);
  } finally {
    await c.end();
  }
}

/** Polls the deadlock counter until it reaches `atLeast` (or the timeout); returns it. */
async function deadlocksAfter(atLeast: number, timeoutMs = 4000): Promise<number> {
  const start = performance.now(); // monotonic: staff tests freeze Date (TOTP slots)
  for (;;) {
    const n = await deadlocks();
    if (n >= atLeast || performance.now() - start > timeoutMs) return n;
    await sleep(200);
  }
}

async function appClient(): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: t.appUrl });
  await c.connect();
  return c;
}

/** A parent with a live session and one valid password step-up proof of it. */
async function parentWithProof(label: string) {
  const { cookie, actor } = await verifiedAdult(h, uniqueEmail(label));
  expect((await stepUp(cookie)).status).toBe(200);
  return { cookie, userId: actor.userId, sessionId: actor.sessionId };
}

/** A staff member with an MFA session and a valid password_totp step-up of it (frozen JS clock). */
async function staffWithProof(label: string) {
  advanceSlots(0);
  const a = await staffAdult(h, t, label);
  const { secret } = await enrol(h, a);
  const { res, cookie } = await mfaSignIn(h, a.email, secret, 1);
  expect(res.status).toBe(200);
  advanceSlots(1);
  expect((await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) })).status).toBe(200);
  return { ...a, secret, cookie };
}

describe("B3-SESSION-CASCADE-LOCK on real PostgreSQL (teka_app connections)", () => {
  it("CONTROL (pre-fix order, labelled): per-adult lock, proof consumed WITHOUT the session lock, a concurrent session DELETE (no adult lock) waits on the cascaded proof, the revocation's DELETE closes the cycle: 40P01, counted by pg_stat_database", async () => {
    const p = await parentWithProof("cas.ctl");
    const before = await deadlocks();
    const a = await appClient();
    const b = await appClient();
    try {
      await a.query("begin");
      await a.query("select id from auth_user where id = $1 for no key update", [p.userId]);
      expect((await a.query("update auth_step_up set consumed_at = statement_timestamp() where session_id = $1 and consumed_at is null", [p.sessionId])).rowCount).toBe(1);
      await b.query("begin");
      const bDel = b.query("delete from auth_session where id = $1", [p.sessionId]).then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "error",
      );
      await waitForLockWaiters(t, 1);
      const aDel = a.query("delete from auth_session where id = $1", [p.sessionId]).then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "error",
      );
      expect((await Promise.all([aDel, bDel])).sort()).toEqual(["40P01", "ok"]);
    } finally {
      await a.query("rollback").catch(() => undefined);
      await b.query("rollback").catch(() => undefined);
      await a.end();
      await b.end();
    }
    // The detection used by the handler tests below sees this deadlock.
    expect(await deadlocksAfter(before + 1)).toBe(before + 1);
  });

  it("FIX, revocation first: consumeStepUp locks the session row, the concurrent DELETE queues on it; the revocation deletes and commits; the late DELETE finds nothing; no 40P01", async () => {
    const p = await parentWithProof("cas.fixa");
    const before = await deadlocks();
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 1 });
    const db = drizzle(pool, { schema });
    const b = await appClient();
    const g = barrier();
    try {
      const pa = db.transaction(async (tx) => {
        expect(await lockAdult(tx, p.userId)).not.toBeNull();
        const ok = await consumeStepUp(tx, { sessionId: p.sessionId, userId: p.userId, required: "password", securityEpoch: Number((await tx.execute<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${p.userId}`)).rows[0]!.e) });
        await g.wait();
        const d = await tx.execute(sql`delete from auth_session where id = ${p.sessionId} returning id`);
        return [ok, d.rows.length] as const;
      });
      await g.reached;
      await b.query("begin");
      const pb = b.query("delete from auth_session where id = $1", [p.sessionId]);
      await waitForLockWaiters(t, 1);
      g.release();
      expect(await pa).toEqual([true, 1]);
      expect((await pb).rowCount).toBe(0);
      await b.query("commit");
    } finally {
      await b.end();
      await pool.end();
    }
    expect(await sessions(p.userId)).toBe(0);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("FIX, deletion first: the session DELETE holds the row (and its cascaded proof); consumption queues on the session row, then finds it gone: refused, nothing consumed; no 40P01", async () => {
    const p = await parentWithProof("cas.fixb");
    const epoch = Number((await q<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${p.userId}`))[0]!.e);
    const before = await deadlocks();
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 1 });
    const db = drizzle(pool, { schema });
    const b = await appClient();
    try {
      await b.query("begin");
      expect((await b.query("delete from auth_session where id = $1", [p.sessionId])).rowCount).toBe(1);
      const pa = db.transaction(async (tx) => {
        await lockAdult(tx, p.userId);
        return consumeStepUp(tx, { sessionId: p.sessionId, userId: p.userId, required: "password", securityEpoch: epoch });
      });
      await waitForLockWaiters(t, 1);
      await b.query("commit");
      expect(await pa).toBe(false);
    } finally {
      await b.end();
      await pool.end();
    }
    expect(await q(sql`select id from auth_step_up where user_id = ${p.userId}`)).toEqual([]);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });
});

describe("B3-SESSION-CASCADE-LOCK through the real handlers", () => {
  /** Runs `first` until it is paused on `gate`, then `second`; releases once `second` waits on a lock. */
  async function interleave(gate: "consumed" | "commit", first: () => Promise<Response>, second: () => Promise<Response>): Promise<[Response, Response]> {
    const g = barrier();
    gates[gate] = g;
    const p1 = first();
    // Fail fast (status only) if the first request ends without reaching its pause point.
    const early = await Promise.race([g.reached.then(() => null), p1.then(async (r) => `${r.status} ${String((await r.clone().json().catch(() => ({})) as { code?: string }).code)}`)]);
    expect(early).toBeNull();
    const p2 = second();
    await waitForLockWaiters(t, 1);
    g.release();
    return Promise.all([p1, p2]);
  }

  it("revoke-all (proof consumed, paused) vs native sign-out of the SAME session: the sign-out queues on the session row; both 200; nothing left; no deadlock", async () => {
    const p = await parentWithProof("cas.h.all");
    const before = await deadlocks();
    const [ra, rb] = await interleave(
      "consumed",
      () => hA.call("POST", "/api/v1/account/sessions/revoke-all", { cookie: p.cookie, body: {} }),
      () => h.call("POST", "/api/v1/auth/sign-out", { cookie: p.cookie, body: {} }),
    );
    expect(await json(ra)).toEqual({ status: "revoked", revoked: 1, currentRevoked: true });
    expect(await json(rb)).toEqual({ status: "signed_out" });
    expect(await sessions(p.userId)).toBe(0);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("revoking the CURRENT session by id vs native sign-out of it: both 200, the session gone once; no deadlock", async () => {
    const p = await parentWithProof("cas.h.cur");
    const before = await deadlocks();
    const [ra, rb] = await interleave(
      "consumed",
      () => hA.call("DELETE", `/api/v1/account/sessions/${p.sessionId}`, { cookie: p.cookie, body: {} }),
      () => h.call("POST", "/api/v1/auth/sign-out", { cookie: p.cookie, body: {} }),
    );
    expect(await json(ra)).toEqual({ status: "revoked", revoked: 1, currentRevoked: true });
    expect(rb.status).toBe(200);
    expect(await sessions(p.userId)).toBe(0);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("MFA password change (rotation permit) vs native sign-out of the old bearer: the sign-out queues; the change commits with ONE rotated session that works; the old bearer is dead; no deadlock", async () => {
    const a = await staffWithProof("cas.h.cp");
    const before = await deadlocks();
    const newPassword = "Une nouvelle phrase pendant la course";
    const [ra, rb] = await interleave(
      "consumed",
      () => hA.call("POST", "/api/v1/auth/change-password", { cookie: a.cookie, body: { currentPassword: GOOD_PASSWORD, newPassword } }),
      () => h.call("POST", "/api/v1/auth/sign-out", { cookie: a.cookie, body: {} }),
    );
    expect(await json(ra)).toEqual({ status: "password_changed" });
    expect(rb.status).toBe(200);
    const rotated = cookieJar(ra);
    expect(await sessions(a.userId)).toBe(1);
    expect((await h.call("GET", "/api/v1/account", { cookie: rotated })).status).toBe(200);
    expect((await h.call("GET", "/api/v1/account", { cookie: a.cookie })).status).toBe(401);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("former staff (MFA, parent lifetime) password change vs native sign-out of the old bearer: same queueing; one rotated password_totp parent_sliding session; no deadlock", async () => {
    advanceSlots(0);
    const a = await staffAdult(h, t, "cas.h.former");
    const { secret } = await enrol(h, a);
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'former' where user_id = ${a.userId} and revoked_at is null`);
    const { res, cookie } = await mfaSignIn(h, a.email, secret, 1);
    expect(res.status).toBe(200);
    advanceSlots(1);
    expect((await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) })).status).toBe(200);
    const before = await deadlocks();
    const [ra, rb] = await interleave(
      "consumed",
      () => hA.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "Une phrase changee par un ancien membre" } }),
      () => h.call("POST", "/api/v1/auth/sign-out", { cookie, body: {} }),
    );
    expect(await json(ra)).toEqual({ status: "password_changed" });
    expect(rb.status).toBe(200);
    expect(await q(sql`select teka_assurance as a, teka_lifetime as l from auth_session where user_id = ${a.userId}`)).toEqual([{ a: "password_totp", l: "parent_sliding" }]);
    expect((await h.call("GET", "/api/v1/account", { cookie: cookieJar(ra) })).status).toBe(200);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("native sign-out FIRST (session deleted, paused before COMMIT) vs revoke-all: the revocation queues on the session row, then is refused 403 step_up_required (its proof went with the session); no 500; no deadlock", async () => {
    const p = await parentWithProof("cas.h.rev");
    const before = await deadlocks();
    const [rb, ra] = await interleave(
      "commit",
      () => hB.call("POST", "/api/v1/auth/sign-out", { cookie: p.cookie, body: {} }),
      () => h.call("POST", "/api/v1/account/sessions/revoke-all", { cookie: p.cookie, body: {} }),
    );
    expect(rb.status).toBe(200);
    expect(await code(ra)).toEqual([403, "step_up_required"]);
    expect(await sessions(p.userId)).toBe(0);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("the library's expired-session cleanup (getSession, no per-adult lock) vs revoke-all of that session: the cleanup DELETE queues on the session row; revoke-all 200; the reader is unauthenticated; no deadlock", async () => {
    const p = await parentWithProof("cas.h.exp");
    const before = await deadlocks();
    // The reader: its own pool and process-wide library instance (no request scope).
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 2 });
    const readerDb = drizzle(pool, { schema });
    const readerAuth = createAuth({ db: readerDb, mailer: recordingMailer(), appOrigin: ORIGIN, secret: requireEnv("BETTER_AUTH_SECRET"), secureCookies: false, scope: null });
    try {
      const g = barrier();
      gates.consumed = g;
      const pa = hA.call("POST", "/api/v1/account/sessions/revoke-all", { cookie: p.cookie, body: {} });
      await g.reached;
      // The library judges expiry on the JS clock: 15 days later the 14-day session is expired.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(Date.now() + 15 * 24 * 3600 * 1000));
      const pb = resolveIdentity(readerAuth, readerDb, new Headers({ cookie: p.cookie }), { refresh: false });
      await waitForLockWaiters(t, 1);
      vi.useRealTimers();
      g.release();
      expect(await json(await pa)).toEqual({ status: "revoked", revoked: 1, currentRevoked: true });
      expect((await pb).resolution).toEqual({ kind: "denied", code: "unauthenticated" });
    } finally {
      await pool.end();
    }
    expect(await sessions(p.userId)).toBe(0);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });

  it("staff request cleanup path (session-row lock of the idle check) vs staff revoke-all from the same session: the request queues, then finds the session gone (401 unauthenticated), never touches it back; no deadlock", async () => {
    const a = await staffWithProof("cas.h.idle");
    const before = await deadlocks();
    const [ra, rb] = await interleave(
      "consumed",
      () => hA.call("POST", "/api/v1/account/sessions/revoke-all", { cookie: a.cookie, body: {} }),
      () => h.call("GET", "/api/v1/account", { cookie: a.cookie }),
    );
    expect(await json(ra)).toEqual({ status: "revoked", revoked: 1, currentRevoked: true });
    expect(await code(rb)).toEqual([401, "unauthenticated"]);
    expect(await sessions(a.userId)).toBe(0);
    expect(await deadlocksAfter(before + 1, 1500)).toBe(before);
  });
});

describe("R2: time checks after a lock wait use the post-wait clock", () => {
  it("a sign-in that waited for the per-adult lock stamps its session with the clock read AFTER the lock (not the waiting statement's)", async () => {
    const email = uniqueEmail("clock.lock");
    const { actor } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const lock = await holdLock(t, "select id from auth_user where id = $1 for update", [actor.userId]);
    const pending = h.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password: GOOD_PASSWORD } });
    await waitForLockWaiters(t, 1);
    await sleep(1500);
    const c = await fixtureClient();
    const released = (await c.query<{ at: Date }>("select clock_timestamp() as at")).rows[0]!.at;
    await c.end();
    await lock.release();
    expect((await pending).status).toBe(200);
    const r = await q<{ ok: boolean }>(sql`select max(teka_authenticated_at) >= ${released.toISOString()}::timestamptz as ok from auth_session where user_id = ${actor.userId}`);
    expect(r[0]!.ok).toBe(true);
  });

  describe("staff idle touch (30 min) across a wait on the session row", () => {
    async function arranged(label: string, idle: string) {
      advanceSlots(0);
      const a = await staffAdult(h, t, label);
      const { secret } = await enrol(h, a);
      const { cookie } = await mfaSignIn(h, a.email, secret, 1);
      vi.useRealTimers();
      await age(
        "update auth_session set teka_authenticated_at = statement_timestamp() - interval '1 hour', teka_last_activity_at = statement_timestamp() - $2::interval, expires_at = statement_timestamp() + interval '1 hour' where user_id = $1",
        [a.userId, idle],
      );
      return { ...a, cookie };
    }
    const resolve = (cookie: string) => resolveIdentity(h.auth, h.db, new Headers({ cookie }), { refresh: false });

    it("idle 29 min 58 s, then a 3 s wait for the row: expired and deleted (not touched back to life)", async () => {
      const a = await arranged("clock.idle", "29 minutes 58 seconds");
      const lock = await holdLock(t, "select id from auth_session where user_id = $1 for update", [a.userId]);
      const pending = resolve(a.cookie);
      await waitForLockWaiters(t, 1);
      await sleep(3000);
      await lock.release();
      expect((await pending).resolution).toEqual({ kind: "denied", code: "session_expired" });
      expect(await sessions(a.userId)).toBe(0);
    });

    it("control: idle 29 min, the same 3 s wait: accepted and touched", async () => {
      const a = await arranged("clock.idlectl", "29 minutes");
      const lock = await holdLock(t, "select id from auth_session where user_id = $1 for update", [a.userId]);
      const pending = resolve(a.cookie);
      await waitForLockWaiters(t, 1);
      await sleep(3000);
      await lock.release();
      expect((await pending).resolution.kind).toBe("identity");
      const idle = await q<{ s: number }>(sql`select extract(epoch from statement_timestamp() - teka_last_activity_at)::float8 as s from auth_session where user_id = ${a.userId}`);
      expect(idle[0]!.s).toBeLessThan(60);
    });

    it("CONTROL (pre-fix statement, labelled): the former single check-and-touch UPDATE that waited keeps its pre-wait clock and DOES touch the expired row (rolled back)", async () => {
      const a = await arranged("clock.idleold", "29 minutes 58 seconds");
      const lock = await holdLock(t, "select id from auth_session where user_id = $1 for update", [a.userId]);
      const c = await appClient();
      try {
        await c.query("begin");
        const pending = c.query(
          `update auth_session set teka_last_activity_at = statement_timestamp()
           where user_id = $1 and teka_last_activity_at > statement_timestamp() - interval '30 minutes'
             and statement_timestamp() < teka_authenticated_at + interval '8 hours' and expires_at > statement_timestamp()`,
          [a.userId],
        );
        await waitForLockWaiters(t, 1);
        await sleep(3000);
        await lock.release();
        expect((await pending).rowCount).toBe(1);
      } finally {
        await c.query("rollback");
        await c.end();
      }
    });
  });

  describe("step-up window (10 min) across a wait on the session row", () => {
    async function run(label: string, proofAge: string) {
      const p = await parentWithProof(label);
      await age("update auth_step_up set verified_at = statement_timestamp() - $2::interval where session_id = $1", [p.sessionId, proofAge]);
      const lock = await holdLock(t, "select id from auth_session where id = $1 for update", [p.sessionId]);
      const pending = h.call("POST", "/api/v1/account/sessions/revoke-others", { cookie: p.cookie, body: {} });
      await waitForLockWaiters(t, 1);
      await sleep(3000);
      await lock.release();
      return pending;
    }
    it("proof aged 9 min 58 s + 3 s wait: refused 403 step_up_required", async () => {
      expect(await code(await run("clock.su", "9 minutes 58 seconds"))).toEqual([403, "step_up_required"]);
    });
    it("control: proof aged 9 min + the same wait: accepted", async () => {
      expect((await run("clock.suctl", "9 minutes")).status).toBe(200);
    });
  });

  describe("MFA challenge expiry across a wait on the challenge row", () => {
    async function run(label: string, remaining: string) {
      advanceSlots(0);
      const a = await staffAdult(h, t, label);
      const { secret } = await enrol(h, a);
      const { mfa } = await passwordStep(h, a.email);
      const ch = (await q<{ id: string }>(sql`select id from auth_mfa_challenge where user_id = ${a.userId} and purpose = 'sign_in' and consumed_at is null`))[0]!;
      await age("update auth_mfa_challenge set expires_at = statement_timestamp() + $2::interval where id = $1", [ch.id, remaining]);
      const totp = await codeAt(secret, 1);
      const lock = await holdLock(t, "select id from auth_mfa_challenge where id = $1 for update", [ch.id]);
      const pending = h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: totp } });
      await waitForLockWaiters(t, 1);
      await sleep(3500);
      await lock.release();
      return { res: await pending, userId: a.userId };
    }
    it("expiring 2 s into a 3.5 s wait: 410 mfa_challenge_invalid, no session", async () => {
      const { res, userId } = await run("clock.ch", "2 seconds");
      expect(await code(res)).toEqual([410, "mfa_challenge_invalid"]);
      expect(await sessions(userId)).toBe(0);
    });
    it("control: still live after the same wait: signed in", async () => {
      const { res, userId } = await run("clock.chctl", "60 seconds");
      expect(await json(res)).toEqual({ status: "signed_in" });
      expect(await sessions(userId)).toBe(1);
    });
  });

  describe("operator authorisation expiry across a wait on the authorisation row", () => {
    async function run(label: string, remaining: string) {
      const a = await staffAdult(h, t, label);
      await enrol(h, a);
      await authorizeMfaReplacement({ migratorUrl: t.migratorUrl, email: a.email, reason: "Identity verified by the project owner (test)", operator: "local-test-operator", execute: true, confirm: a.email });
      const { mfa } = await passwordStep(h, a.email);
      await age("update auth_mfa_operator_authorization set expires_at = statement_timestamp() + $2::interval where user_id = $1 and consumed_at is null", [a.userId, remaining]);
      const lock = await holdLock(t, "select id from auth_mfa_operator_authorization where user_id = $1 for update", [a.userId]);
      const pending = h.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} });
      await waitForLockWaiters(t, 1);
      await sleep(3500);
      await lock.release();
      return pending;
    }
    it("expiring 2 s into a 3.5 s wait: 409 mfa_replacement_requires_authorization", async () => {
      expect(await code(await run("clock.auth", "2 seconds"))).toEqual([409, "mfa_replacement_requires_authorization"]);
    });
    it("control: still valid after the same wait: replacement_ready", async () => {
      expect(await json(await run("clock.authctl", "60 seconds"))).toEqual({ status: "replacement_ready" });
    });
  });
});

describe("factor replacement under the supported +/-1 slot skew", () => {
  it("former staff: the old factor claimed the NEXT slot, the new factor is verified with a code of the PREVIOUS slot: replacement completes, the account maximum is kept (no replay window reopened), and the new factor signs in once past it", async () => {
    advanceSlots(0);
    const a = await staffAdult(h, t, "skew.repl");
    const { secret: oldSecret, recoveryCodes } = await enrol(h, a);
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'former' where user_id = ${a.userId} and revoked_at is null`);
    const counter = async () => Number((await q<{ c: string }>(sql`select last_totp_counter::text as c from auth_mfa_state where user_id = ${a.userId}`))[0]!.c);
    const signedIn = await mfaSignIn(h, a.email, oldSecret, 1); // slot s+1 claimed (+1 skew)
    expect(signedIn.res.status).toBe(200);
    const max = await counter();
    const { mfa } = await passwordStep(h, a.email);
    const rec = await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: recoveryCodes[0]! } });
    expect(rec.status).toBe(200);
    const recovery = mfaCookieOf(rec);
    const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: recovery, body: {} });
    registerSecret((await json<{ manualKey: string }>(start)).manualKey);
    const newSecret = await pendingSecret(h, a.userId);
    const verify = await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: recovery, body: { code: await codeAt(newSecret, -1) } }); // slot s-1 (-1 skew)
    expect(verify.status).toBe(200);
    expect((await json<{ status: string }>(verify)).status).toBe("replaced");
    expect(await counter()).toBe(max); // greatest(old maximum, new slot): never lowered
    // Slots up to the maximum stay used, whichever factor produced them.
    const again = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAt(newSecret, 0) } }))).toEqual([401, "mfa_code_invalid"]);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAt(newSecret, 1) } }))).toEqual([401, "mfa_code_invalid"]);
    advanceSlots(1);
    const ok = await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAt(newSecret, 1) } });
    expect(await json(ok)).toEqual({ status: "signed_in" });
    expect(await counter()).toBe(max + 1);
  });
});
