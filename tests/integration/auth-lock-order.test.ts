/**
 * Phase 3B.3 lock order and capacity (note §5.4.2, §5.4.5; B3-LOCK-ORDER) on the REAL
 * routes and real PostgreSQL 17 (teka_app), with deadlock_timeout left at its default:
 * - CAPACITY: every route family completes on a request pool of max ONE connection (one
 *   request = one transaction = one connection); a NEGATIVE CONTROL (a deliberately nested
 *   pool use inside the request) is detected (the request fails, never hangs silently);
 * - PAIRS of concurrent requests of the SAME adult, forced deterministically: the first
 *   request is held by a labelled test-only barrier right after it took the per-adult lock;
 *   the second is observed WAITING on a lock; on release both finish with a safe outcome
 *   and no 40P01 deadlock (a deadlock would surface as a 500).
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/server/db/schema";
import type { Db } from "@/server/db/client";
import { createInitialHousehold } from "@/server/services/households";
import { provisionStaff } from "../../scripts/operator/provision-lib";
import { authorizeMfaReplacement } from "../../scripts/operator/authorize-mfa-lib";
import { cookieJar, createHarness, GOOD_PASSWORD, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { inCtx, resetRateLimits, resolutionFor, signIn, verifiedAdult } from "./helpers/flows";
import { advanceSlots, codeAt, enrol, mfaCookieOf, mfaSignIn, passwordStep, staffAdult } from "./helpers/mfa";
import { barrier, gatedHooks, waitForLockWaiters, type Gates } from "./helpers/race";
import { registerSecret } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
let hg: Harness;
const gates: Gates = { afterVerify: null, afterLock: null };

beforeAll(async () => {
  t = await createTestDb("lockorder");
  h = createHarness(t);
  hg = createHarness(t, { testHooks: gatedHooks(gates) });
  await enrol(h, await staffAdult(h, t, "lo.anchor"));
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

const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const sessions = async (userId: string) => (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`)).rows[0]!.n;
const NEW = "Une nouvelle phrase pour la paire concurrente";

/** Holds the first request at the barrier after its per-adult lock (path filter), starts the second, checks it waits, releases. */
async function pair<A, B>(path: string, first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
  const g = barrier();
  gates.afterLock = g;
  gates.afterLockPath = path;
  const p1 = first();
  await g.reached;
  const p2 = second();
  await waitForLockWaiters(t, 1);
  g.release();
  return Promise.all([p1, p2]);
}

describe("capacity: one request = one connection (pool max 1)", () => {
  function maxOne(connectionTimeoutMillis?: number): { db: Db; end: () => Promise<void> } {
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 1, connectionTimeoutMillis });
    return { db: drizzle(pool, { schema }), end: () => pool.end() };
  }

  it("native sign-up/verify/sign-in, change-password, reset, MFA enrolment and sign-in, step-up and revocation all complete with ONE connection", async () => {
    const one = maxOne();
    try {
      const h1 = createHarness(t, { db: one.db });
      await resetRateLimits(h1);
      const email = uniqueEmail("lo.max1");
      const { cookie } = await verifiedAdult(h1, email);
      const cp = await h1.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: NEW } });
      expect(cp.status).toBe(200);
      const rotated = cookieJar(cp);
      expect((await h1.call("POST", "/api/v1/account/step-up", { cookie: rotated, body: { password: NEW } })).status).toBe(200);
      expect((await h1.call("POST", "/api/v1/account/sessions/revoke-all", { cookie: rotated, body: {} })).status).toBe(200);
      await h1.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
      const landing = await h1.call("GET", new URL(h1.mailer.last("reset", email)?.url ?? "").pathname);
      const token = registerSecret(new URL(landing.headers.get("location") ?? "").searchParams.get("token") ?? "");
      expect((await h1.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword: GOOD_PASSWORD } })).status).toBe(200);
      const staff = await staffAdult(h1, t, "lo.max1.staff");
      const { secret } = await enrol(h1, staff);
      const signed = await mfaSignIn(h1, staff.email, secret, 1);
      expect(signed.res.status).toBe(200);
    } finally {
      await one.end();
    }
  });

  it("NEGATIVE CONTROL: a nested pool use inside the request transaction is detected (the request fails, no cookie)", async () => {
    const one = maxOne(1_000);
    try {
      const email = uniqueEmail("lo.nested");
      await verifiedAdult(h, email);
      await resetRateLimits(h);
      const nested = createHarness(t, {
        db: one.db,
        testHooks: {
          // Deliberately WRONG code: uses the pool (its only connection is held by the request).
          afterAdultLock: async () => {
            await one.db.execute(sql`select 1`);
          },
        },
      });
      const r = await nested.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password: GOOD_PASSWORD } });
      expect(r.status).toBe(500);
      expect(r.headers.getSetCookie().length).toBe(0);
    } finally {
      await one.end();
    }
  });
});

describe("same-adult pairs: serialised on the per-adult lock, no deadlock, safe outcomes", () => {
  it("change-password (holding the lock inside its savepoint) vs MFA TOTP completion: the completion waits, then its challenge is stale (410)", async () => {
    const a = await staffAdult(h, t, "lo.cp.totp");
    const { secret } = await enrol(h, a);
    const s = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    const { mfa } = await passwordStep(h, a.email);
    advanceSlots(1);
    const c = await codeAt(secret, 1);
    const [cp, totp] = await pair(
      "/change-password",
      () => hg.call("POST", "/api/v1/auth/change-password", { cookie: s.cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: NEW } }),
      () => h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c } }),
    );
    expect(cp.status).toBe(200);
    expect(await code(totp)).toEqual([410, "mfa_challenge_invalid"]);
    expect(await sessions(a.userId)).toBe(1);
  });

  it("MFA TOTP completion (holding the lock in the issuance hook) vs change-password and vs revoke-all of another session: serialised; the change/revocation removes the new session", async () => {
    const a = await staffAdult(h, t, "lo.totp.cp");
    const { secret } = await enrol(h, a);
    const s = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    const { mfa } = await passwordStep(h, a.email);
    advanceSlots(1);
    const c = await codeAt(secret, 1);
    const [totp, cp] = await pair(
      "virtual:",
      () => hg.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c } }),
      () => h.call("POST", "/api/v1/auth/change-password", { cookie: s.cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: NEW } }),
    );
    expect(totp.status).toBe(200);
    expect(cp.status).toBe(200);
    expect((await resolutionFor(h, cookieJar(totp))).kind).toBe("denied"); // deleted by the password change
    expect(await sessions(a.userId)).toBe(1);
  });

  it("change-password vs step-up, revoke-others and revoke-all of the same adult: each waits, then finds its session gone (401), never a deadlock", async () => {
    for (const second of ["step-up", "revoke-others", "revoke-all"] as const) {
      const email = uniqueEmail(`lo.cp.${second}`);
      const { cookie } = await verifiedAdult(h, email);
      const other = await signIn(h, email);
      expect((await h.call("POST", "/api/v1/account/step-up", { cookie: other.cookie, body: { password: GOOD_PASSWORD } })).status).toBe(200);
      await resetRateLimits(h);
      const [cp, r] = await pair(
        "/change-password",
        () => hg.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: NEW } }),
        () =>
          second === "step-up"
            ? h.call("POST", "/api/v1/account/step-up", { cookie: other.cookie, body: { password: GOOD_PASSWORD } })
            : h.call("POST", `/api/v1/account/sessions/${second}`, { cookie: other.cookie, body: {} }),
      );
      expect([second, cp.status]).toEqual([second, 200]);
      expect([second, r.status]).toEqual([second, 401]);
    }
  });

  // Phase 3E: provision-lib now takes the adult row FIRST, then staff_guard (title only; the assertions are unchanged).
  it("operator provisioning (auth_user FOR UPDATE, then staff_guard) vs a parent sign-in holding the lock: serialised; the grant's trigger removes the new password session", async () => {
    const email = uniqueEmail("lo.prov");
    const { actor } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const [si, prov] = await pair(
      "/sign-in/email",
      () => signIn(hg, email, GOOD_PASSWORD),
      () => provisionStaff({ migratorUrl: t.migratorUrl, email, role: "superadmin", reason: "pair test", operator: "op", execute: true, confirm: email }),
    );
    expect(si.res.status).toBe(200);
    expect(prov).toMatchObject({ status: "granted", sessionsRevoked: 2 }); // the earlier session + the one the sign-in committed first
    expect((await resolutionFor(h, si.cookie)).kind).toBe("denied");
    expect(await sessions(actor.userId)).toBe(0);
    const next = await passwordStep(h, email);
    expect(next.status).toBe("mfa_enrollment_required");
  });

  it("operator authorisation vs an MFA completion holding the lock: serialised; the authorisation revokes the new session (no surviving session from the old epoch)", async () => {
    const a = await staffAdult(h, t, "lo.auth.totp");
    const { secret } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const c = await codeAt(secret, 1);
    const [totp, auth] = await pair(
      "virtual:",
      () => hg.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c } }),
      () => authorizeMfaReplacement({ migratorUrl: t.migratorUrl, email: a.email, reason: "pair", operator: "op", execute: true, confirm: a.email }),
    );
    expect(totp.status).toBe(200);
    expect(auth).toMatchObject({ status: "authorized", sessionsRevoked: 1 });
    expect(await sessions(a.userId)).toBe(0);
    // The authorisation still allows the replacement afterwards (its epoch is current).
    const after = await passwordStep(h, a.email);
    const start = await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: after.mfa, body: {} });
    expect(start.status).toBe(200);
    expect(mfaCookieOf(start)).not.toBe("");
  });

  it("3B.2 household creation (auth_user FOR UPDATE) vs change-password holding the lock: serialised; the stale context is refused, nothing written", async () => {
    const email = uniqueEmail("lo.household");
    const { cookie, actor } = await verifiedAdult(h, email);
    const [cp, hh] = await pair(
      "/change-password",
      () => hg.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: NEW } }),
      () => inCtx(h, actor, (tx) => createInitialHousehold(tx, actor, { displayName: "Foyer concurrent" }, crypto.randomUUID(), "lo")),
    );
    expect(cp.status).toBe(200);
    expect(hh).toMatchObject({ kind: "denied" });
  });
});
