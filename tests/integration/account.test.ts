/**
 * Phase 3B.3 account settings on the REAL handlers (/api/v1/account/*, the wrapped native
 * /change-password), the real pinned library and PostgreSQL 17 as teka_app (disposable
 * database): profile with version conflicts, recent authentication (actor-inferred method,
 * window), own sessions (coarse labels only), selected/others/all revocation, password
 * change with ALL old sessions invalidated (old current bearer included) and one rotated
 * session keeping assurance and the staff 8 h anchor, recovery-code regeneration, adults
 * without any household, and the R4 commit/error boundaries (TK001 forced, savepoint
 * refusal, failed COMMIT injected: no success, no cookie, no mail).
 * Fixtures that bypass row triggers to age a proof use the labelled superuser fixture
 * connection with session_replication_role = replica on the DISPOSABLE database only.
 */
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nativeRateKey } from "@/server/auth/rate-storage";
import type { Tx } from "@/server/db/client";
import { cookieJar, createHarness, GOOD_PASSWORD, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, resolutionFor, signIn, verifiedAdult } from "./helpers/flows";
import { advanceSlots, codeAt, enrol, mfaCookieOf, mfaSignIn, passwordStep, staffAdult, wrongTotpFor } from "./helpers/mfa";
import { noRegisteredSecret, registerSecret } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
/** Labelled test-only injections into the request transaction (hi harness only). */
const injected: { afterLock: ((path: string, tx: Tx) => Promise<void>) | null; beforeCommit: ((tx: Tx) => Promise<void>) | null } = {
  afterLock: null,
  beforeCommit: null,
};
let hi: Harness; // harness with injection hooks

beforeAll(async () => {
  t = await createTestDb("account");
  h = createHarness(t);
  hi = createHarness(t, {
    testHooks: {
      afterAdultLock: async (path, tx) => {
        const f = injected.afterLock;
        injected.afterLock = null;
        if (f) await f(path, tx);
      },
      beforeCommit: async (tx) => {
        const f = injected.beforeCommit;
        injected.beforeCommit = null;
        if (f) await f(tx);
      },
    },
  });
  await enrol(h, await staffAdult(h, t, "acct.anchor"));
});
afterAll(async () => t?.drop());
beforeEach(async () => {
  injected.afterLock = null;
  injected.beforeCommit = null;
  await resetRateLimits(h);
});
afterEach(() => {
  vi.useRealTimers();
});

const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;
const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const q = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await h.db.execute<T>(query)).rows;
const sessions = async (userId: string) => (await q<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`))[0]!.n;
const epochOf = async (userId: string) => Number((await q<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${userId}`))[0]!.e);
const stepUp = (cookie: string, body: Record<string, unknown> = { password: GOOD_PASSWORD }) => h.call("POST", "/api/v1/account/step-up", { cookie, body });
const UA_FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const UA_SAFARI_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

async function fixture(statements: [string, unknown[]][]): Promise<void> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    await c.query("set session_replication_role = replica"); // LABELLED FIXTURE: bypasses row triggers to age rows
    for (const [s, p] of statements) await c.query(s, p);
  } finally {
    await c.end();
  }
}

describe("profile (display name, version conflicts) and adults without any household", () => {
  it("a parent without any household reads and edits its profile; e-mail read-only; deferred controls are labelled deferred", async () => {
    const email = uniqueEmail("acct.profile");
    const { cookie } = await verifiedAdult(h, email);
    const g = await h.call("GET", "/api/v1/account", { cookie });
    expect(g.headers.get("cache-control")).toContain("no-store");
    expect(await json(g)).toEqual({
      email,
      emailVerified: true,
      displayName: null,
      profileVersion: 1,
      deferred: { emailChange: "deferred", export: "deferred", deletion: "deferred", ownershipTransfer: "deferred", parentMfa: "deferred" },
    });
    const p = await h.call("PATCH", "/api/v1/account", { cookie, body: { displayName: "  Amani  ", expectedVersion: 1 } });
    expect(await json(p)).toEqual({ displayName: "Amani", profileVersion: 2 });
    const stale = await h.call("PATCH", "/api/v1/account", { cookie, body: { displayName: "Autre", expectedVersion: 1 } });
    expect(await json(stale)).toMatchObject({ code: "version_conflict", currentVersion: 2 });
    expect(stale.status).toBe(409);
    for (const bad of ["", "a".repeat(41), "Ama\u0007ni", "Ama\u2028ni", "Ama\u200Bni"]) {
      expect([bad.length, (await h.call("PATCH", "/api/v1/account", { cookie, body: { displayName: bad, expectedVersion: 2 } })).status]).toEqual([bad.length, 422]);
    }
    expect(await code(await h.call("PATCH", "/api/v1/account", { cookie, body: { displayName: "X", expectedVersion: 2, email: "x@exemple.test" } }))).toEqual([422, "unknown_field"]);
    expect(await code(await h.call("PATCH", "/api/v1/account", { cookie, body: { displayName: "X", expectedVersion: 2 }, headers: { origin: "https://evil.example" } }))).toEqual([403, "origin_mismatch"]);
    expect(await json(await h.call("PATCH", "/api/v1/account", { cookie, body: { displayName: null, expectedVersion: 2 } }))).toEqual({ displayName: null, profileVersion: 3 });
    expect(await code(await h.call("GET", "/api/v1/account"))).toEqual([401, "unauthenticated"]);
  });

  it("a staff member without family membership secures the account (security view: enrolment vs this session's assurance)", async () => {
    const a = await staffAdult(h, t, "acct.staff");
    const { secret } = await enrol(h, a);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    const s = await json<Record<string, unknown>>(await h.call("GET", "/api/v1/account/security", { cookie }));
    expect(s).toMatchObject({
      mfa: { enrolled: true, required: true, staffRoles: ["superadmin"], recoveryCodesRemaining: 10 },
      session: { assurance: "password_totp", lifetime: "staff_absolute" },
      stepUp: { required: "password_totp", validUntil: null },
      staffFunctionsAvailable: false,
    });
    expect(noRegisteredSecret(JSON.stringify(s))).toBe(true);
    expect((await h.call("GET", "/api/v1/account", { cookie })).status).toBe(200);
  });
});

describe("recent authentication (step-up)", () => {
  it("parent: password only (a TOTP is 422), wrong password 401, method/admin flags refused; proof valid 10 minutes", async () => {
    const { cookie } = await verifiedAdult(h, uniqueEmail("acct.su.parent"));
    expect(await code(await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: "123456" }))).toEqual([422, "validation_failed"]);
    expect(await code(await stepUp(cookie, { password: GOOD_PASSWORD, method: "password" }))).toEqual([422, "unknown_field"]);
    expect(await code(await stepUp(cookie, { password: GOOD_PASSWORD, admin: false }))).toEqual([422, "unknown_field"]);
    expect(await code(await stepUp(cookie, { password: "ce nest pas le bon mot de passe" }))).toEqual([401, "step_up_failed"]);
    const ok = await stepUp(cookie);
    expect(await json(ok)).toMatchObject({ status: "verified", method: "password" });
    const sec = await json<{ stepUp: { validUntil: string | null } }>(await h.call("GET", "/api/v1/account/security", { cookie }));
    expect(sec.stepUp.validUntil).not.toBeNull();
  });

  it("staff (actor-inferred): a password-only proof is impossible (422), a wrong TOTP is counted, a replayed TOTP fails, the right one gives password_totp", async () => {
    // TD-19 (07-C): the clock is FROZEN and the replay sends the EXACT sign-in code string. Before, the replay was
    // recomputed as codeAt(secret, 1) on the live clock: across a 30 s boundary that is the NEXT, never-used code,
    // which the server rightly accepts (reproduced in security-totp-clock.test.ts).
    advanceSlots(0);
    const a = await staffAdult(h, t, "acct.su.staff");
    const { secret } = await enrol(h, a);
    const signInCode = await codeAt(secret, 1);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    expect(await code(await stepUp(cookie))).toEqual([422, "validation_failed"]);
    expect(await code(await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: await wrongTotpFor(secret) }))).toEqual([401, "step_up_failed"]);
    expect((await q<{ n: number }>(sql`select failed_count as n from auth_mfa_state where user_id = ${a.userId}`))[0]!.n).toBe(1);
    expect(await code(await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: signInCode }))).toEqual([401, "step_up_failed"]); // replay of the sign-in code
    advanceSlots(1);
    expect(await json(await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) }))).toMatchObject({ method: "password_totp" });
  });

  it("window boundaries (database clock): 9 min 59 s valid, 10 min 1 s invalid, a future proof invalid; one-shot under concurrency", async () => {
    const { cookie, actor } = await verifiedAdult(h, uniqueEmail("acct.window"));
    const second = await signIn(h, actor.email);
    const target = (await q<{ id: string }>(sql`select id from auth_session where user_id = ${actor.userId} and id <> ${actor.sessionId}`))[0]!.id;
    const revoke = () => h.call("DELETE", `/api/v1/account/sessions/${target}`, { cookie, body: {} });
    for (const [label, age, expected] of [
      ["future", "-1 second", 403],
      ["10:01", "10 minutes 1 second", 403],
      ["9:59", "9 minutes 59 seconds", 200],
    ] as const) {
      await h.db.execute(sql`delete from auth_step_up where session_id = ${actor.sessionId}`);
      expect((await stepUp(cookie)).status).toBe(200);
      await fixture([["update auth_step_up set verified_at = statement_timestamp() - $1::interval where session_id = $2", [age, actor.sessionId]]]);
      const r = await revoke();
      expect([label, r.status]).toEqual([label, expected]);
      await resetRateLimits(h);
    }
    expect((await resolutionFor(h, second.cookie)).kind).toBe("denied");
    // One-shot: two concurrent revocations with ONE proof -> exactly one consumes it.
    const third = await signIn(h, actor.email);
    const fourth = await signIn(h, actor.email);
    const ids = (await q<{ id: string }>(sql`select id from auth_session where user_id = ${actor.userId} and id <> ${actor.sessionId}`)).map((r) => r.id);
    expect(ids).toHaveLength(2);
    expect((await stepUp(cookie)).status).toBe(200);
    const both = await Promise.all(ids.map((id) => h.call("DELETE", `/api/v1/account/sessions/${id}`, { cookie, body: {} })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 403]);
    expect([third.res.status, fourth.res.status]).toEqual([200, 200]);
  });
});

describe("own sessions: list and revocation", () => {
  it("lists own live sessions with coarse browser/OS labels only (no token, IP or raw user agent); another adult's id is the same 404 as a random id", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("acct.list");
    const first = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const other = await h.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password: GOOD_PASSWORD }, headers: { "user-agent": UA_SAFARI_IOS } });
    expect(other.status).toBe(200);
    const list = await h.call("GET", "/api/v1/account/sessions", { cookie: first.cookie, headers: { "user-agent": UA_FIREFOX_LINUX } });
    const body = await json<{ sessions: { id: string; browser: string; os: string; lastActiveDay: string; current: boolean }[] }>(list);
    expect(body.sessions).toHaveLength(2);
    expect(body.sessions.filter((s) => s.current).map((s) => s.id)).toEqual([first.actor.sessionId]);
    expect(body.sessions.find((s) => !s.current)).toMatchObject({ browser: "Safari", os: "iOS" });
    for (const s of body.sessions) expect(Object.keys(s).sort()).toEqual(["browser", "current", "id", "lastActiveDay", "os"]);
    const raw = JSON.stringify(body);
    expect(raw.includes("127.0.0.1") || raw.includes("Mozilla") || raw.includes("token")).toBe(false);
    // Another adult's session id and an unknown id: the same 404 (checked before any step-up).
    const stranger = await verifiedAdult(h, uniqueEmail("acct.stranger"));
    const a404 = await h.call("DELETE", `/api/v1/account/sessions/${stranger.actor.sessionId}`, { cookie: first.cookie, body: {} });
    const b404 = await h.call("DELETE", `/api/v1/account/sessions/${crypto.randomUUID()}`, { cookie: first.cookie, body: {} });
    expect([await code(a404), await code(b404)]).toEqual([
      [404, "not_found"],
      [404, "not_found"],
    ]);
    expect((await resolutionFor(h, stranger.cookie)).kind).toBe("actor");
  });

  it("lists only sessions a request would accept now (B3-LIVE-SESSION-LIST): another staff session idle 31 min or past its 8 h anchor is not listed although its expires_at is in the future; 29 min idle is listed; the current one always", async () => {
    advanceSlots(0);
    const a = await staffAdult(h, t, "acct.live");
    const { secret } = await enrol(h, a);
    const s1 = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    const s2 = await mfaSignIn(h, a.email, secret, 1);
    expect([s1.res.status, s2.res.status]).toEqual([200, 200]);
    const ids = await q<{ id: string }>(sql`select id from auth_session where user_id = ${a.userId} order by created_at`);
    const [id1, id2] = [ids[0]!.id, ids[1]!.id];
    const listed = async () =>
      (await json<{ sessions: { id: string; current: boolean }[] }>(await h.call("GET", "/api/v1/account/sessions", { cookie: s1.cookie }))).sessions
        .map((s) => `${s.id === id1 ? "s1" : s.id === id2 ? "s2" : "other"}:${s.current}`)
        .sort();
    const ageSecond = (idle: string, authAgo: string) =>
      fixture([
        [
          "update auth_session set teka_last_activity_at = statement_timestamp() - $2::interval, teka_authenticated_at = statement_timestamp() - $3::interval, expires_at = statement_timestamp() + interval '1 hour' where id = $1",
          [id2, idle, authAgo],
        ],
      ]);
    expect(await listed()).toEqual(["s1:true", "s2:false"]);
    await ageSecond("29 minutes", "1 hour");
    expect(await listed()).toEqual(["s1:true", "s2:false"]);
    await ageSecond("31 minutes", "1 hour");
    expect(await listed()).toEqual(["s1:true"]);
    await ageSecond("1 minute", "8 hours 1 minute");
    expect(await listed()).toEqual(["s1:true"]);
    // The row is still there (expires_at in the future) until its own next request deletes it.
    expect(await sessions(a.userId)).toBe(2);
  });

  it("selected revocation needs a valid step-up; revoking the current session clears its cookies; a notification is sent after commit", async () => {
    const email = uniqueEmail("acct.revoke1");
    const { cookie, actor } = await verifiedAdult(h, email);
    expect(await code(await h.call("DELETE", `/api/v1/account/sessions/${actor.sessionId}`, { cookie, body: {} }))).toEqual([403, "step_up_required"]);
    expect((await stepUp(cookie)).status).toBe(200);
    const r = await h.call("DELETE", `/api/v1/account/sessions/${actor.sessionId}`, { cookie, body: {} });
    expect(await json(r)).toEqual({ status: "revoked", revoked: 1, currentRevoked: true });
    expect(r.headers.getSetCookie().some((c) => c.startsWith("teka3e.session_token=;") && /Max-Age=0/.test(c))).toBe(true);
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
    expect(h.mailer.last("notice", email)?.notice).toBe("sessions_revoked");
  });

  it("revoke-others keeps the current session untouched (same row, same authentication time, staff 8 h anchor unchanged) and permanently invalidates pending MFA proofs elsewhere", async () => {
    const a = await staffAdult(h, t, "acct.others");
    const { secret } = await enrol(h, a);
    const s1 = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    const s2 = await mfaSignIn(h, a.email, secret, 1);
    const pending = await passwordStep(h, a.email); // a pending challenge in a third browser
    const before = (await q<{ id: string; auth: Date; exp: Date }>(sql`select id, teka_authenticated_at as auth, expires_at as exp from auth_session where user_id = ${a.userId} order by created_at limit 1`))[0]!;
    const epoch = await epochOf(a.userId);
    advanceSlots(1);
    expect((await stepUp(s1.cookie, { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) })).status).toBe(200);
    const r = await h.call("POST", "/api/v1/account/sessions/revoke-others", { cookie: s1.cookie, body: {} });
    expect(await json(r)).toEqual({ status: "revoked", revoked: 1, currentRevoked: false });
    expect(await epochOf(a.userId)).toBe(epoch + 1);
    const after = (await q<{ id: string; auth: Date; exp: Date }>(sql`select id, teka_authenticated_at as auth, expires_at as exp from auth_session where user_id = ${a.userId}`));
    expect(after).toEqual([before]);
    expect((await resolutionFor(h, s1.cookie)).kind).toBe("actor");
    expect((await resolutionFor(h, s2.cookie)).kind).toBe("denied");
    advanceSlots(1);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: pending.mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([410, "mfa_challenge_invalid"]);
  });

  it("revoke-all includes the current session (committed despite the context, cookies cleared)", async () => {
    const email = uniqueEmail("acct.all");
    const { cookie, actor } = await verifiedAdult(h, email);
    await signIn(h, email);
    expect((await stepUp(cookie)).status).toBe(200);
    const r = await h.call("POST", "/api/v1/account/sessions/revoke-all", { cookie, body: {} });
    expect(await json(r)).toEqual({ status: "revoked", revoked: 2, currentRevoked: true });
    expect(await sessions(actor.userId)).toBe(0);
    expect(r.headers.getSetCookie().some((c) => c.startsWith("teka3e.session_token=;"))).toBe(true);
  });
});

describe("password change (wrapped native /change-password)", () => {
  it("parent: ALL old sessions including the old current bearer are invalid; one new library-rotated session (password assurance, new epoch); alert after commit", async () => {
    const email = uniqueEmail("acct.cp.parent");
    const { cookie, actor } = await verifiedAdult(h, email);
    const other = await signIn(h, email);
    const newPassword = "Une phrase nouvelle pour le compte parent";
    expect(await code(await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: "pas le bon mot de passe du tout", newPassword } }))).toEqual([422, "current_password_invalid"]);
    expect(await code(await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "trop court" } }))).toEqual([422, "password_too_short"]);
    expect(await code(await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword, revokeOtherSessions: false } }))).toEqual([422, "unknown_field"]);
    expect(await sessions(actor.userId)).toBe(2);
    const epoch = await epochOf(actor.userId);
    const r = await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword } });
    expect(await json(r)).toEqual({ status: "password_changed" });
    const rotated = cookieJar(r);
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
    expect((await resolutionFor(h, other.cookie)).kind).toBe("denied");
    expect((await resolutionFor(h, rotated)).kind).toBe("actor");
    const rows = await q<{ assurance: string; lifetime: string; proof: string }>(sql`select teka_assurance as assurance, teka_lifetime as lifetime, teka_proof_security_epoch::text as proof from auth_session where user_id = ${actor.userId}`);
    expect(rows).toEqual([{ assurance: "password", lifetime: "parent_sliding", proof: String(epoch + 1) }]);
    expect(h.mailer.last("changed", email)).toBeDefined();
    await resetRateLimits(h);
    expect((await signIn(h, email)).res.status).toBe(401);
    expect((await signIn(h, email, newPassword)).res.status).toBe(200);
  });

  it("staff: without a password_totp step-up -> 403 and NOTHING changes; with it -> the rotated session keeps password_totp and the ORIGINAL authentication time (8 h never extended)", async () => {
    const a = await staffAdult(h, t, "acct.cp.staff");
    const { secret } = await enrol(h, a);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    const newPassword = "Une phrase nouvelle pour le compte du personnel";
    const before = (await q<{ id: string; auth: Date; exp: Date }>(sql`select id, teka_authenticated_at as auth, expires_at as exp from auth_session where user_id = ${a.userId}`))[0]!;
    expect(await code(await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword } }))).toEqual([403, "step_up_required"]);
    expect((await resolutionFor(h, cookie)).kind).toBe("actor");
    advanceSlots(1);
    expect((await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) })).status).toBe(200);
    const pending = await passwordStep(h, a.email);
    const r = await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword } });
    expect(r.status).toBe(200);
    const rotated = cookieJar(r);
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
    const res = await resolutionFor(h, rotated);
    expect(res.kind === "actor" ? [res.actor.assurance, res.actor.lifetime, res.actor.staffRoles] : null).toEqual(["password_totp", "staff_absolute", ["superadmin"]]);
    const after = (await q<{ id: string; auth: Date; exp: Date }>(sql`select id, teka_authenticated_at as auth, expires_at as exp from auth_session where user_id = ${a.userId}`))[0]!;
    expect(after.id === before.id).toBe(false);
    expect(new Date(after.auth).getTime()).toBe(new Date(before.auth).getTime());
    expect(new Date(after.exp).getTime()).toBeLessThanOrEqual(new Date(before.auth).getTime() + 8 * 3600_000);
    // Pending challenges, permits and step-ups of the old epoch are dead.
    advanceSlots(1);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: pending.mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await q(sql`select id from auth_session_permit where user_id = ${a.userId}`)).toEqual([]);
  });

  it("a forced second security transition inside the library savepoint is refused: the savepoint rolls back (password and sessions unchanged), the refusal commits", async () => {
    const email = uniqueEmail("acct.cp.twobumps");
    const { cookie, actor } = await verifiedAdult(h, email);
    const hash = (await t.migratorHandle().db.execute<{ p: string }>(sql`select password as p from auth_account where user_id = ${actor.userId}`)).rows[0]!.p;
    injected.afterLock = async (path, tx) => {
      if (path === "/change-password") await tx.execute(sql`update auth_security_state set security_epoch = security_epoch + 1 where user_id = ${actor.userId}`);
    };
    const r = await hi.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "Une phrase qui ne sera jamais enregistree" } });
    expect(await code(r)).toEqual([409, "password_change_conflict"]);
    expect(r.headers.getSetCookie().length).toBe(0);
    expect((await t.migratorHandle().db.execute<{ p: string }>(sql`select password as p from auth_account where user_id = ${actor.userId}`)).rows[0]!.p === hash).toBe(true);
    expect((await resolutionFor(h, cookie)).kind).toBe("actor");
    const rl = await q<{ n: number }>(sql`select count(*)::int as n from auth_rate_limit where key = ${nativeRateKey("127.0.0.1|/change-password")}`);
    expect(rl[0]!.n).toBeGreaterThan(0); // the handled refusal committed its rate-limit increment
  });
});

describe("R4 commit / error boundaries", () => {
  it("TK001 forced (stale proof epoch at session INSERT): the whole sign-in rolls back; 500, no Set-Cookie, no session, the injected bump rolled back too", async () => {
    const email = uniqueEmail("acct.tk001");
    const { actor } = await verifiedAdult(h, email);
    const epoch = await epochOf(actor.userId);
    const before = await sessions(actor.userId);
    injected.afterLock = async (path, tx) => {
      // After the hook read the epoch under the lock: the INSERT now carries a stale proof.
      if (path === "/sign-in/email") await tx.execute(sql`update auth_security_state set security_epoch = security_epoch + 1 where user_id = ${actor.userId}`);
    };
    await resetRateLimits(h);
    const r = await hi.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password: GOOD_PASSWORD } });
    expect(await code(r)).toEqual([500, "internal_error"]);
    expect(r.headers.getSetCookie().length).toBe(0);
    expect(await sessions(actor.userId)).toBe(before);
    expect(await epochOf(actor.userId)).toBe(epoch);
  });

  it("MFA issuance under a failed COMMIT (deferred constraint injected): 500 unknown_outcome, no cookie, nothing persisted (challenge still usable)", async () => {
    const a = await staffAdult(h, t, "acct.commitfail");
    const { secret } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const mails = h.mailer.sent.length;
    injected.beforeCommit = async (tx) => {
      // Deferred check fails at COMMIT: the adult's flag no longer matches its factor.
      await tx.execute(sql`update auth_user set two_factor_enabled = false where id = ${a.userId}`);
    };
    const r = await hi.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } });
    expect(await code(r)).toEqual([500, "unknown_outcome"]);
    expect(r.headers.getSetCookie().length).toBe(0);
    expect(await sessions(a.userId)).toBe(0);
    expect(h.mailer.sent.length).toBe(mails);
    // Nothing committed: the same challenge and code still complete the sign-in.
    const ok = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } });
    expect(ok.status).toBe(200);
  });

  it("password change under a failed COMMIT: unknown outcome, no cookie, no mail; the old password and session remain", async () => {
    const email = uniqueEmail("acct.cp.commitfail");
    const { cookie, actor } = await verifiedAdult(h, email);
    const mails = hi.mailer.sent.length;
    injected.beforeCommit = async (tx) => {
      await tx.execute(sql`update auth_user set two_factor_enabled = true where id = ${actor.userId}`);
    };
    const r = await hi.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "Une phrase qui ne sera jamais validee" } });
    expect(await code(r)).toEqual([500, "unknown_outcome"]);
    expect(r.headers.getSetCookie().length).toBe(0);
    expect(hi.mailer.sent.length).toBe(mails);
    expect((await resolutionFor(h, cookie)).kind).toBe("actor");
    await resetRateLimits(h);
    expect((await signIn(h, email)).res.status).toBe(200);
  });
});

describe("recovery-code regeneration", () => {
  it("needs an MFA-assured session, a password_totp step-up and a FRESH TOTP; a wrong TOTP keeps the step-up; success invalidates every old code at once and other pending proofs (explicit epoch bump)", async () => {
    const parent = await verifiedAdult(h, uniqueEmail("acct.rc.parent"));
    expect(await code(await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie: parent.cookie, body: { totpCode: "123456" } }))).toEqual([409, "mfa_not_enrolled"]);
    const a = await staffAdult(h, t, "acct.rc");
    const { secret, recoveryCodes } = await enrol(h, a);
    const { cookie } = await mfaSignIn(h, a.email, secret, 1);
    expect(await code(await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie, body: { totpCode: await codeAt(secret, 2) } }))).toEqual([403, "step_up_required"]);
    advanceSlots(1);
    expect((await stepUp(cookie, { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) })).status).toBe(200);
    expect(await code(await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie, body: { totpCode: "000000" } }))).toEqual([401, "mfa_code_invalid"]);
    const epoch = await epochOf(a.userId);
    advanceSlots(1);
    const r = await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie, body: { totpCode: await codeAt(secret, 1) } });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const fresh = (await json<{ recoveryCodes: string[] }>(r)).recoveryCodes.map((c) => registerSecret(c));
    expect(fresh).toHaveLength(10);
    expect(fresh.some((c) => recoveryCodes.includes(c))).toBe(false);
    expect(await epochOf(a.userId)).toBe(epoch + 1);
    expect((await resolutionFor(h, cookie)).kind).toBe("actor"); // the regenerating session continues
    expect(h.mailer.last("notice", a.email)?.notice).toBe("recovery_codes_regenerated");
    // Old codes are dead: a former-staff conversion is the observable path (grant revoked).
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'rc test' where user_id = ${a.userId} and revoked_at is null`);
    const ch = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/recovery", { cookie: ch.mfa, body: { code: recoveryCodes[0]! } }))).toEqual([401, "mfa_code_invalid"]);
    const ok = await h.call("POST", "/api/v1/mfa/recovery", { cookie: ch.mfa, body: { code: fresh[0]! } });
    expect(ok.status).toBe(200);
    expect(mfaCookieOf(ok)).not.toBe("");
  });
});
