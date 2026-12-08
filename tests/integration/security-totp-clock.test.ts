/**
 * Phase 07-C security stream: TD-19 (a "replayed" TOTP accepted once at step-up, integration run of 2026-12-08 on
 * 2fa3163) and DETERMINISTIC-CLOCK coverage of the TOTP replay protection, on the REAL handlers
 * (/api/v1/auth/*, /api/v1/mfa/*, /api/v1/account/*) and PostgreSQL 17 as teka_app (disposable database).
 *
 * Every case freezes the JS clock (the only clock of the TOTP slots: server and test run in the same process)
 * at an instant it chooses, so no case depends on where the wall clock happens to be inside a 30 s period.
 *
 * TD-19 root cause (docs/v2-phase07c/security/README.md): the original assertion recomputed the "replayed" code
 * with codeAt(secret, 1) = hotp(currentSlot() + 1) on the LIVE wall clock. When the wall clock crossed a 30 s
 * boundary between the sign-in and that line, the test sent hotp(s + 2), a code that was never used and lies
 * inside the server's window (s .. s + 2 around the server slot s + 1). The server accepted it correctly. The
 * first case below reproduces exactly that condition and shows both halves: the genuine replay (the same code
 * string) is refused; the recomputed code after the boundary is a different, legitimately fresh code.
 *
 * Fixtures that age a session use the labelled superuser fixture connection with session_replication_role =
 * replica on the DISPOSABLE database only (as tests/integration/account.test.ts).
 */
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { currentTotpSlot, TOTP_PERIOD_SECONDS } from "@/server/mfa/totp";
import { cookieJar, createHarness, GOOD_PASSWORD, type Harness } from "./helpers/auth-harness";
import { resetRateLimits } from "./helpers/flows";
import { codeAt, codeAtSlot, enrol, mfaSignIn, passwordStep, staffAdult } from "./helpers/mfa";
import { same } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;

beforeAll(async () => {
  t = await createTestDb("totpclock");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(() => {
  vi.useRealTimers();
});

const PERIOD_MS = TOTP_PERIOD_SECONDS * 1000;
/** Freezes the JS clock (TOTP slots) at `ms` exactly; only Date is faked. */
function freezeAt(ms: number): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(ms));
}
/** A slot boundary (ms) at least one full period ahead of the real clock: the frozen clock only moves forward. */
const nextBoundary = () => (currentTotpSlot(Date.now()) + 2) * PERIOD_MS;

const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const stepUp = (cookie: string, totpCode: string) => h.call("POST", "/api/v1/account/step-up", { cookie, body: { password: GOOD_PASSWORD, totpCode } });
const counterOf = async (userId: string) =>
  Number((await h.db.execute<{ c: string }>(sql`select last_totp_counter::text as c from auth_mfa_state where user_id = ${userId}`)).rows[0]!.c);
const proofsOf = async (userId: string) =>
  (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_step_up where user_id = ${userId} and method = 'password_totp'`)).rows[0]!.n;

async function fixture(statement: string, params: unknown[]): Promise<void> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    await c.query("set session_replication_role = replica"); // LABELLED FIXTURE: bypasses row triggers to age rows
    await c.query(statement, params);
  } finally {
    await c.end();
  }
}

/** A distinct-code guard: two slots' codes collide with probability 1e-6; a collision is reported, never passed. */
function distinct(a: string, b: string): void {
  if (same(a, b)) throw new Error("HOTP collision between two slots of this fictional secret: the case cannot discriminate");
}

describe("TD-19: the 2026-12-08 step-up 'replay' acceptance, reproduced deterministically", () => {
  it("a slot boundary crossed between the sign-in and the replay line turns codeAt(secret, 1) into the NEXT, never-used code: the server rightly accepts it, while the genuine replay (same string) is refused", async () => {
    const b = nextBoundary();
    freezeAt(b - 250); // 250 ms before a boundary: slot s
    const s = currentTotpSlot();
    const a = await staffAdult(h, t, "td19.repro");
    const { secret } = await enrol(h, a); // claims s
    const signedIn = await mfaSignIn(h, a.email, secret, 1); // claims s + 1 (what account.test.ts did)
    expect(signedIn.res.status).toBe(200);
    expect(await counterOf(a.userId)).toBe(s + 1);
    const signInCode = await codeAtSlot(secret, s + 1);

    // The machine is slow: the wall clock crosses the boundary before the replay line runs.
    freezeAt(b + 50);
    expect(currentTotpSlot()).toBe(s + 1);
    const recomputed = await codeAt(secret, 1); // the original line's value on the moved clock
    expect(same(recomputed, await codeAtSlot(secret, s + 2))).toBe(true);
    distinct(recomputed, signInCode);

    // The GENUINE replay (the exact sign-in code string) is refused across the boundary: slot s + 1 is not > s + 1.
    expect(await code(await stepUp(signedIn.cookie, signInCode))).toEqual([401, "step_up_failed"]);
    expect(await counterOf(a.userId)).toBe(s + 1);
    // What the original assertion sent is hotp(s + 2): fresh, inside the server window s .. s + 2 -> accepted.
    // This is exactly the logged outcome `[ 200, undefined ]`, and it is CORRECT server behaviour.
    const accepted = await stepUp(signedIn.cookie, recomputed);
    expect(await code(accepted)).toEqual([200, undefined]);
    expect(await counterOf(a.userId)).toBe(s + 2);
    // And once used, that code is itself a replay.
    expect(await code(await stepUp(signedIn.cookie, recomputed))).toEqual([401, "step_up_failed"]);
  });

  it("without a boundary crossing (same frozen instant) the original sequence refuses the replay, as in every passing run", async () => {
    freezeAt(nextBoundary() - 20_000);
    const a = await staffAdult(h, t, "td19.nocross");
    const { secret } = await enrol(h, a);
    const signedIn = await mfaSignIn(h, a.email, secret, 1);
    expect(await code(await stepUp(signedIn.cookie, await codeAt(secret, 1)))).toEqual([401, "step_up_failed"]);
  });
});

describe("TOTP replay protection under a controlled clock", () => {
  it("same-slot replay: the code that opened a session cannot open a second one, on a new challenge, at the same instant or 29 s later in the same slot", async () => {
    const b = nextBoundary();
    freezeAt(b);
    const a = await staffAdult(h, t, "clk.sameslot");
    const { secret } = await enrol(h, a);
    const c1 = await codeAt(secret, 1);
    const first = await mfaSignIn(h, a.email, secret, 1);
    expect(first.res.status).toBe(200);
    const { mfa } = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c1 } }))).toEqual([401, "mfa_code_invalid"]);
    freezeAt(b + PERIOD_MS - 1);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c1 } }))).toEqual([401, "mfa_code_invalid"]);
  });

  it("replay between sign-in and step-up, both directions: the sign-in code fails at step-up; a step-up code fails at a later sign-in; a new slot's code succeeds", async () => {
    const b = nextBoundary();
    freezeAt(b + 1000);
    const s = currentTotpSlot();
    const a = await staffAdult(h, t, "clk.cross");
    const { secret } = await enrol(h, a); // s
    const signInCode = await codeAtSlot(secret, s + 1);
    const signedIn = await mfaSignIn(h, a.email, secret, 1); // s + 1
    expect(signedIn.res.status).toBe(200);
    expect(await code(await stepUp(signedIn.cookie, signInCode))).toEqual([401, "step_up_failed"]);
    expect(await proofsOf(a.userId)).toBe(0);
    freezeAt(b + 1000 + PERIOD_MS); // server slot s + 1: window s .. s + 2
    const stepCode = await codeAtSlot(secret, s + 2);
    distinct(stepCode, signInCode);
    expect(await code(await stepUp(signedIn.cookie, stepCode))).toEqual([200, undefined]);
    expect(await proofsOf(a.userId)).toBe(1);
    // That step-up code is now used for EVERY path (account-global counter): a sign-in with it fails.
    const { mfa } = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: stepCode } }))).toEqual([401, "mfa_code_invalid"]);
    freezeAt(b + 1000 + 2 * PERIOD_MS);
    expect((await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAtSlot(secret, s + 3) } })).status).toBe(200);
  });

  it("concurrent use of ONE code: five parallel step-ups on one session, then parallel step-ups on two sessions of the same adult: exactly one succeeds each time", async () => {
    const b = nextBoundary();
    freezeAt(b + 2000);
    const s = currentTotpSlot();
    const a = await staffAdult(h, t, "clk.race");
    const { secret } = await enrol(h, a); // s
    const s1 = await mfaSignIn(h, a.email, secret, 1); // s + 1
    freezeAt(b + 2000 + PERIOD_MS);
    const s2 = await mfaSignIn(h, a.email, secret, 1); // s + 2
    expect([s1.res.status, s2.res.status]).toEqual([200, 200]);
    freezeAt(b + 2000 + 2 * PERIOD_MS); // server slot s + 2: window s + 1 .. s + 3
    const c3 = await codeAtSlot(secret, s + 3);
    const five = await Promise.all(Array.from({ length: 5 }, () => stepUp(s1.cookie, c3)));
    expect(five.map((r) => r.status).sort()).toEqual([200, 401, 401, 401, 401]);
    expect(await proofsOf(a.userId)).toBe(1);
    expect(await counterOf(a.userId)).toBe(s + 3);
    freezeAt(b + 2000 + 3 * PERIOD_MS);
    await resetRateLimits(h);
    const c4 = await codeAtSlot(secret, s + 4);
    const two = await Promise.all([stepUp(s1.cookie, c4), stepUp(s2.cookie, c4)]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(await proofsOf(a.userId)).toBe(2);
    expect(await counterOf(a.userId)).toBe(s + 4);
  });

  it("concurrent claims of one slot at the SQL level (two teka_app transactions, no application lock): the conditional UPDATE lets exactly one win; the counter never moves back (trigger)", async () => {
    freezeAt(nextBoundary());
    const a = await staffAdult(h, t, "clk.sqlrace");
    await enrol(h, a);
    const base = await counterOf(a.userId);
    const [c1, c2] = [new pg.Client({ connectionString: t.appUrl }), new pg.Client({ connectionString: t.appUrl })];
    await Promise.all([c1.connect(), c2.connect()]);
    try {
      const claim = "update auth_mfa_state set last_totp_counter = $2 where user_id = $1 and (last_totp_counter is null or last_totp_counter < $2) returning user_id";
      await c1.query("begin");
      await c2.query("begin");
      const r1 = await c1.query(claim, [a.userId, base + 1]);
      const pending = c2.query(claim, [a.userId, base + 1]); // waits on c1's row lock
      await c1.query("commit");
      const r2 = await pending; // re-evaluated on the committed row (READ COMMITTED): no longer < base + 1
      await c2.query("commit");
      expect([r1.rowCount, r2.rowCount]).toEqual([1, 0]);
      await expect(c1.query("update auth_mfa_state set last_totp_counter = $2 where user_id = $1", [a.userId, base])).rejects.toMatchObject({ code: "23514" });
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
    expect(await counterOf(a.userId)).toBe(base + 1);
  });

  it("window boundaries (explicit window 1): at the last millisecond of a slot and at the first of the next, codes two slots away are refused; one slot behind or ahead is accepted, once", async () => {
    const b = nextBoundary();
    freezeAt(b + 3 * PERIOD_MS); // enrol at slot e
    const e = currentTotpSlot();
    const a = await staffAdult(h, t, "clk.window");
    const { secret } = await enrol(h, a); // claims e
    // Server slot s = e + 3, at the LAST millisecond of s: window s - 1 .. s + 1.
    freezeAt((e + 4) * PERIOD_MS - 1);
    const s = currentTotpSlot();
    expect(s).toBe(e + 3);
    const { mfa } = await passwordStep(h, a.email);
    for (const far of [s - 2, s + 2]) {
      expect([far - s, ...(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAtSlot(secret, far) } })))]).toEqual([far - s, 401, "mfa_code_invalid"]);
    }
    // One slot behind is accepted (clock skew tolerance) and claimed.
    const behind = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAtSlot(secret, s - 1) } });
    expect(behind.status).toBe(200);
    const cookie = cookieJar(behind);
    expect(await counterOf(a.userId)).toBe(s - 1);
    // First millisecond of the next slot (s + 1): window s .. s + 2. s + 3 refused; s + 2 (one ahead) accepted.
    freezeAt((e + 4) * PERIOD_MS);
    expect(currentTotpSlot()).toBe(s + 1);
    expect(await code(await stepUp(cookie, await codeAtSlot(secret, s + 3)))).toEqual([401, "step_up_failed"]);
    expect(await code(await stepUp(cookie, await codeAtSlot(secret, s + 2)))).toEqual([200, undefined]);
    // The current slot s + 1 is now BEHIND the claimed maximum: refused (the counter only grows).
    expect(await code(await stepUp(cookie, await codeAtSlot(secret, s + 1)))).toEqual([401, "step_up_failed"]);
    expect(await counterOf(a.userId)).toBe(s + 2);
  });
});

describe("staff session expiry (8 h absolute, 30 min idle) under the database clock", () => {
  it("a staff session idle 29 min still works; idle 31 min or past its 8 h anchor it is refused (401) and cannot step up", async () => {
    freezeAt(nextBoundary());
    const a = await staffAdult(h, t, "clk.expiry");
    const { secret } = await enrol(h, a);
    const signedIn = await mfaSignIn(h, a.email, secret, 1);
    expect(signedIn.res.status).toBe(200);
    const sid = (await h.db.execute<{ id: string }>(sql`select id from auth_session where user_id = ${a.userId}`)).rows[0]!.id;
    const age = (idle: string, authAgo: string) =>
      fixture(
        "update auth_session set teka_last_activity_at = statement_timestamp() - $2::interval, teka_authenticated_at = statement_timestamp() - $3::interval, expires_at = statement_timestamp() + interval '1 hour' where id = $1",
        [sid, idle, authAgo],
      );
    await age("29 minutes", "1 hour");
    expect((await h.call("GET", "/api/v1/account", { cookie: signedIn.cookie })).status).toBe(200);
    await age("31 minutes", "1 hour");
    const idle = await h.call("GET", "/api/v1/account", { cookie: signedIn.cookie });
    expect(idle.status).toBe(401);
    // A fresh sign-in, aged past the 8 h absolute anchor (activity recent).
    freezeAt(nextBoundary() + PERIOD_MS);
    const again = await mfaSignIn(h, a.email, secret, 1);
    expect(again.res.status).toBe(200);
    const sid2 = (await h.db.execute<{ id: string }>(sql`select id from auth_session where user_id = ${a.userId} order by created_at desc limit 1`)).rows[0]!.id;
    await fixture(
      "update auth_session set teka_last_activity_at = statement_timestamp() - interval '1 minute', teka_authenticated_at = statement_timestamp() - interval '8 hours 1 second', expires_at = statement_timestamp() + interval '1 hour' where id = $1",
      [sid2],
    );
    expect((await h.call("GET", "/api/v1/account", { cookie: again.cookie })).status).toBe(401);
    freezeAt(nextBoundary() + 2 * PERIOD_MS);
    expect((await stepUp(again.cookie, await codeAt(secret, 1))).status).toBe(401);
    expect(await proofsOf(a.userId)).toBe(0);
  });
});
