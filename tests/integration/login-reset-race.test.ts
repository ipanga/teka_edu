/**
 * B3-LOGIN-RESET-RACE (Codex, confirmed P2 on 4fa3755) and the related credential races,
 * on the REAL routes (native wrapper, MFA and account handlers), the real pinned library
 * and real PostgreSQL 17 as teka_app (disposable database). Each arrangement is stated:
 * - BARRIER (labelled test-only hook): the sign-in waits right AFTER the library verified
 *   the password (before the per-adult lock), or right AFTER the per-adult lock;
 * - EXTERNAL LOCK (Codex's arrangement): a labelled superuser fixture connection holds the
 *   adult's auth_user row FOR UPDATE while the requests start, then releases it.
 * Safe outcomes required for EVERY adult (parents and staff): the stale sign-in is refused
 * (no Set-Cookie at all, no session, no challenge), OR it linearises before the reset and
 * the reset deletes its session. Never a usable obsolete session or challenge afterwards.
 * Positive controls: the same arrangement without a reset succeeds; a fresh old-password
 * sign-in is 401 and the new password 200.
 */
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "@/server/config/cookies";
import { cookieJar, createHarness, GOOD_PASSWORD, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, resolutionFor, signIn, verifiedAdult } from "./helpers/flows";
import { codeAt, enrol, mfaCookieOf, passwordStep, staffAdult } from "./helpers/mfa";
import { barrier, gatedHooks, holdLock, waitForLockWaiters, type Gates } from "./helpers/race";
import { registerSecret } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness; // plain
let hg: Harness; // gated (barrier hooks)
const gates: Gates = { afterVerify: null, afterLock: null };
const NEW_PASSWORD = "Une nouvelle phrase choisie pendant la course";

beforeAll(async () => {
  t = await createTestDb("loginreset");
  h = createHarness(t);
  hg = createHarness(t, { testHooks: gatedHooks(gates) });
});
afterAll(async () => t?.drop());
beforeEach(async () => {
  gates.afterVerify = null;
  gates.afterLock = null;
  gates.afterLockPath = undefined;
  await resetRateLimits(h);
});
afterEach(() => {
  vi.useRealTimers();
});

const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;
const sessions = async (userId: string) => (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`)).rows[0]!.n;
const hashOf = async (userId: string) => (await t.migratorHandle().db.execute<{ p: string }>(sql`select password as p from auth_account where user_id = ${userId}`)).rows[0]!.p;
const noSessionCookie = (r: Response) => !r.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0/i.test(c));

/** A real reset link of the plain harness (Mailpit-equivalent recording mailer) -> token. */
async function resetToken(email: string): Promise<string> {
  await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
  const landing = await h.call("GET", new URL(h.mailer.last("reset", email)?.url ?? "").pathname);
  return registerSecret(new URL(landing.headers.get("location") ?? "").searchParams.get("token") ?? "");
}
const reset = (token: string) => h.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword: NEW_PASSWORD } });

async function controls(email: string): Promise<void> {
  await resetRateLimits(h);
  expect((await signIn(h, email, GOOD_PASSWORD)).res.status).toBe(401);
  expect((await signIn(h, email, NEW_PASSWORD)).res.status).toBe(200);
}

describe("parent sign-in vs password reset (B3-LOGIN-RESET-RACE)", () => {
  it("POSITIVE CONTROL: the barrier arrangement alone does not refuse a sign-in", async () => {
    const email = uniqueEmail("race.ctrl");
    await verifiedAdult(h, email);
    await resetRateLimits(h);
    const g = barrier();
    gates.afterVerify = g;
    const pending = signIn(hg, email, GOOD_PASSWORD);
    await g.reached;
    g.release();
    const { res, cookie } = await pending;
    expect(res.status).toBe(200);
    expect((await resolutionFor(h, cookie)).kind).toBe("actor");
  });

  it("Codex's shape: the reset COMPLETES while the sign-in waits after verifying the OLD password -> 401, no Set-Cookie, 0 sessions", async () => {
    const email = uniqueEmail("race.d1");
    const { actor } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const token = await resetToken(email);
    const before = await hashOf(actor.userId);
    const g = barrier();
    gates.afterVerify = g;
    const pending = signIn(hg, email, GOOD_PASSWORD);
    await g.reached; // the old password was verified against the OLD hash
    const r = await reset(token);
    expect(r.status).toBe(200);
    expect((await hashOf(actor.userId)) === before).toBe(false); // the interleaving really happened
    g.release();
    const { res } = await pending;
    expect(res.status).toBe(401);
    expect((await json(res)).code).toBe("invalid_credentials");
    expect(res.headers.getSetCookie().length).toBe(0);
    expect(await sessions(actor.userId)).toBe(0);
    await controls(email);
  });

  it("the sign-in holds the per-adult lock first: the reset waits on it, then deletes the new session (cookie unusable, 0 sessions)", async () => {
    const email = uniqueEmail("race.d2");
    const { actor } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const token = await resetToken(email);
    const g = barrier();
    gates.afterLock = g;
    const pending = signIn(hg, email, GOOD_PASSWORD);
    await g.reached;
    const resetting = reset(token);
    await waitForLockWaiters(t, 1); // the reset is blocked on the per-adult row
    g.release();
    const { res, cookie } = await pending;
    expect(res.status).toBe(200);
    expect((await resetting).status).toBe(200);
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
    expect(await sessions(actor.userId)).toBe(0);
    await controls(email);
  });

  it("Codex's arrangement: an EXTERNAL auth_user FOR UPDATE held while both start; after release: refused or linearised-then-deleted, never a usable session", async () => {
    const email = uniqueEmail("race.d3");
    const { actor } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const token = await resetToken(email);
    const lock = await holdLock(t, "select id from auth_user where id = $1 for update", [actor.userId]);
    const pendingSignIn = signIn(h, email, GOOD_PASSWORD);
    const pendingReset = reset(token);
    await waitForLockWaiters(t, 2);
    await lock.release();
    const [{ res, cookie }, r] = await Promise.all([pendingSignIn, pendingReset]);
    expect(r.status).toBe(200);
    expect([200, 401]).toContain(res.status);
    if (res.status === 401) expect(res.headers.getSetCookie().length).toBe(0);
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
    expect(await sessions(actor.userId)).toBe(0);
    await controls(email);
  });
});

describe("change-password and revoke-all vs reset / sign-in", () => {
  it("change-password (holding the per-adult lock inside its savepoint) vs reset: serialised; the reset deletes the rotated session; the reset password wins", async () => {
    const email = uniqueEmail("race.cp");
    const { cookie, actor } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const token = await resetToken(email);
    const g = barrier();
    gates.afterLock = g;
    gates.afterLockPath = "/change-password";
    const changing = hg.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "Une phrase intermediaire pour le changement" } });
    await g.reached;
    const resetting = reset(token);
    await waitForLockWaiters(t, 1);
    g.release();
    const changed = await changing;
    expect(changed.status).toBe(200);
    const rotated = cookieJar(changed);
    expect((await resetting).status).toBe(200);
    expect((await resolutionFor(h, rotated)).kind).toBe("denied");
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
    expect(await sessions(actor.userId)).toBe(0);
    await controls(email);
  });

  it("revoke-all waits for a sign-in holding the per-adult lock, then deletes its session", async () => {
    const email = uniqueEmail("race.ra");
    const { cookie, actor } = await verifiedAdult(h, email);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie, body: { password: GOOD_PASSWORD } })).status).toBe(200);
    await resetRateLimits(h);
    const g = barrier();
    gates.afterLock = g;
    gates.afterLockPath = "/sign-in/email";
    const pending = signIn(hg, email, GOOD_PASSWORD);
    await g.reached;
    const revoking = h.call("POST", "/api/v1/account/sessions/revoke-all", { cookie, body: {} });
    await waitForLockWaiters(t, 1);
    g.release();
    const { res, cookie: late } = await pending;
    expect(res.status).toBe(200);
    expect((await revoking).status).toBe(200);
    expect((await resolutionFor(h, late)).kind).toBe("denied");
    expect(await sessions(actor.userId)).toBe(0);
  });
});

describe("staff and MFA challenges vs reset", () => {
  it("a staff sign-in that verified the OLD password while a reset completed creates NO challenge (401, no cookie at all)", async () => {
    const a = await staffAdult(h, t, "race.staff");
    await enrol(h, a);
    await resetRateLimits(h);
    const token = await resetToken(a.email);
    const g = barrier();
    gates.afterVerify = g;
    const pending = passwordStep(hg, a.email);
    await g.reached;
    expect((await reset(token)).status).toBe(200);
    g.release();
    const { res, mfa } = await pending;
    expect(res.status).toBe(401);
    expect(mfa).toBe("");
    expect(res.headers.getSetCookie().length).toBe(0);
    const live = await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_mfa_challenge where user_id = ${a.userId} and consumed_at is null`);
    expect(live.rows[0]!.n).toBe(0);
    const fresh = await passwordStep(h, a.email, NEW_PASSWORD);
    expect(fresh.status).toBe("mfa_required");
  });

  it("a pending MFA challenge issued with the OLD password is permanently invalid after a reset (epoch), even with a correct code", async () => {
    const a = await staffAdult(h, t, "race.pending");
    const { secret } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    expect((await reset(await resetToken(a.email))).status).toBe(200);
    const r = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } });
    expect(r.status).toBe(410);
    expect(noSessionCookie(r)).toBe(true);
    expect(await sessions(a.userId)).toBe(0);
  });

  it("MFA completion vs reset under an external per-adult lock: either the completion commits first and the reset deletes its session, or the reset commits first and the completion is refused", async () => {
    const a = await staffAdult(h, t, "race.mfacomp");
    const { secret } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const token = await resetToken(a.email);
    const c = await codeAt(secret, 1);
    const lock = await holdLock(t, "select id from auth_user where id = $1 for update", [a.userId]);
    const completing = h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c } });
    const resetting = reset(token);
    await waitForLockWaiters(t, 2);
    await lock.release();
    const [done, r] = await Promise.all([completing, resetting]);
    expect(r.status).toBe(200);
    expect([200, 410]).toContain(done.status);
    expect((await resolutionFor(h, cookieJar(done))).kind).toBe("denied");
    expect(await sessions(a.userId)).toBe(0);
    expect(mfaCookieOf(done)).toBe("");
  });
});
