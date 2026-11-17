/**
 * Phase 3B.3 staff session lifetime (note §5.6) through the REAL identity resolver
 * (resolveIdentity: library getSession without refresh, then evaluateSession) on real
 * PostgreSQL 17 (teka_app): 8 h ABSOLUTE from the original authentication and 30 min IDLE,
 * both checked BEFORE the activity touch in one statement (database clock); an expired
 * session is deleted and its cookies cleared (401 session_expired); requests, refresh and
 * step-ups never move the 8 h anchor; a parent keeps the sliding refresh.
 * Ageing a row uses the labelled superuser fixture with session_replication_role = replica
 * (bypasses the immutability guard) on the DISPOSABLE database only.
 */
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveIdentity } from "@/server/actor/actor";
import { createHarness, GOOD_PASSWORD, type Harness } from "./helpers/auth-harness";
import { resetRateLimits } from "./helpers/flows";
import { advanceSlots, codeAt, enrol, mfaSignIn, staffAdult } from "./helpers/mfa";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("staffsess");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(() => {
  vi.useRealTimers();
});

/**
 * Ages the staff session row. expires_at is deliberately left one hour in the FUTURE (past
 * the clamp, which the replica mode bypasses) so that the library's own expiry check does
 * not fire first: what is exercised is Teka's 8 h / 30 min check.
 */
async function age(userId: string, authAgo: string, idleAgo: string): Promise<void> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    await c.query("set session_replication_role = replica"); // LABELLED FIXTURE
    await c.query(
      "update auth_session set teka_authenticated_at = statement_timestamp() - $2::interval, teka_last_activity_at = statement_timestamp() - $3::interval, expires_at = statement_timestamp() + interval '1 hour' where user_id = $1",
      [userId, authAgo, idleAgo],
    );
  } finally {
    await c.end();
  }
}
const row = async (userId: string) =>
  (await h.db.execute<{ auth: string; exp: string; idle_s: number }>(sql`
    select teka_authenticated_at::text as auth, expires_at::text as exp, extract(epoch from statement_timestamp() - teka_last_activity_at)::float8 as idle_s
    from auth_session where user_id = ${userId}`)).rows[0];
const resolve = (cookie: string, refresh = true) => resolveIdentity(h.auth, h.db, new Headers({ cookie }), { refresh });

describe("staff: 8 h absolute and 30 min idle, checked before the touch", () => {
  it("29 min 59 s idle: accepted AND touched (activity now), anchor unchanged; 30 min 1 s idle: expired, deleted, cookies cleared", async () => {
    const a = await staffAdult(h, t, "ss.idle");
    const { secret } = await enrol(h, a);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    await age(a.userId, "1 hour", "29 minutes 59 seconds");
    const before = (await row(a.userId))!;
    const ok = await resolve(cookie);
    expect(ok.resolution.kind).toBe("identity");
    const after = (await row(a.userId))!;
    expect(after.idle_s).toBeLessThan(5);
    expect([after.auth, after.exp]).toEqual([before.auth, before.exp]);
    expect(ok.setCookies).toEqual([]); // no library refresh for a staff session
    await age(a.userId, "1 hour", "30 minutes 1 second");
    const expired = await resolve(cookie);
    expect(expired.resolution).toEqual({ kind: "denied", code: "session_expired" });
    expect(expired.setCookies.some((c) => c.startsWith("teka3e.session_token=;") && /Max-Age=0/.test(c))).toBe(true);
    expect(await row(a.userId)).toBeUndefined();
    // Not resurrected: the same cookie stays unusable.
    expect((await resolve(cookie)).resolution.kind).toBe("denied");
  });

  it("7 h 59 min after authentication: accepted; 8 h: expired and deleted, whatever the activity", async () => {
    const a = await staffAdult(h, t, "ss.abs");
    const { secret } = await enrol(h, a);
    const s1 = await mfaSignIn(h, a.email, secret, 1);
    await age(a.userId, "7 hours 59 minutes", "1 minute");
    expect((await resolve(s1.cookie)).resolution.kind).toBe("identity");
    await age(a.userId, "8 hours", "1 second");
    expect((await resolve(s1.cookie)).resolution).toEqual({ kind: "denied", code: "session_expired" });
    expect(await row(a.userId)).toBeUndefined();
  });

  // Scope: age() keeps the library expires_at one hour in the future, so this exercises Teka's own 30 min idle / 8 h
  // rule only. A session already past its library expires_at may still be removed by the pinned library getSession
  // that public_status starts with (accepted cleanup of a dead credential; not asserted as retained here).
  it("admin remediation: the PUBLIC public_status read never touches the idle clock, never deletes an idle/8 h-expired row, never revives; the authorising check still does", async () => {
    const a = await staffAdult(h, t, "ss.publicstatus");
    const { secret } = await enrol(h, a);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    const peek = () => resolveIdentity(h.auth, h.db, new Headers({ cookie }), { refresh: false, mode: "public_status" });
    // Valid (20 min idle): signed in for the public header, but the idle clock does NOT move.
    await age(a.userId, "1 hour", "20 minutes");
    const v = await peek();
    expect(v.resolution.kind).toBe("identity");
    expect(v.setCookies).toEqual([]);
    expect((await row(a.userId))!.idle_s).toBeGreaterThan(20 * 60 - 5);
    // Expired (31 min idle): reported expired, the row is NOT deleted and NOT revived, no cookie written.
    await age(a.userId, "1 hour", "31 minutes");
    const e1 = await peek();
    expect([e1.resolution, e1.setCookies]).toEqual([{ kind: "denied", code: "session_expired" }, []]);
    const kept = (await row(a.userId))!;
    expect(kept.idle_s).toBeGreaterThan(31 * 60 - 5);
    // Absolute end (8 h) is also seen as expired by the read.
    await age(a.userId, "8 hours 1 minute", "1 minute");
    expect((await peek()).resolution).toEqual({ kind: "denied", code: "session_expired" });
    expect(await row(a.userId)).toBeDefined();
    // The authorising path (protected pages, actions, APIs) keeps its exact semantics: expired, deleted, cookies cleared.
    await age(a.userId, "1 hour", "31 minutes");
    const auth = await resolve(cookie);
    expect(auth.resolution).toEqual({ kind: "denied", code: "session_expired" });
    expect(auth.setCookies.some((c) => c.startsWith("teka3e.session_token=;") && /Max-Age=0/.test(c))).toBe(true);
    expect(await row(a.userId)).toBeUndefined();
    expect((await peek()).resolution.kind).toBe("denied");
  });

  it("a step-up and a refresh attempt never move the anchor or the absolute expiry", async () => {
    const a = await staffAdult(h, t, "ss.stepup");
    const { secret } = await enrol(h, a);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    const before = (await row(a.userId))!;
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    // Controlled clock far past the parent refresh threshold: still no library refresh.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 2 * 3600_000));
    const r = await resolve(cookie);
    expect(r.resolution.kind).toBe("identity");
    expect(r.setCookies).toEqual([]);
    const after = (await row(a.userId))!;
    expect([after.auth, after.exp]).toEqual([before.auth, before.exp]);
  });
});
