/**
 * Native rate limiting on the REAL wrapper, the pinned Better Auth 1.7.13 router and real
 * PostgreSQL 17 (teka_app), forced deterministically:
 * - B3-RATE-LIMIT-FIRST-INSERT-RACE: concurrent first uses of a missing bucket;
 * - B3-NATIVE-RATE-KEY-SECRET: the stored key is an opaque digest (never a reset bearer);
 * - B3-NATIVE-RATE-CLEANUP: a request touches its own bucket row only (no pruning of
 *   "teka:" domain rows or of other buckets, no cross-family deadlock).
 * LABELLED FIXTURES (disposable database only, privileged connection, dropped after each
 * case): BEFORE INSERT / BEFORE UPDATE triggers on auth_rate_limit wait on a "gate"
 * advisory lock held by the fixture connection, so requests stop at a chosen point while
 * the others arrive. Waiters are read from pg_locks (never an authorisation check).
 * NEGATIVE CONTROLS: the pinned library's OWN database storage (its real options, built in
 * this test only, no customStorage) still fails 23505/25P02, stores a raw path, prunes a
 * 600 s domain row and deadlocks across families under the same fixtures.
 * POSITIVE CONTROL: an existing bucket at 9 of 10 (row held FOR UPDATE by the fixture)
 * still lets exactly one of six concurrent requests through.
 * Expected families, lock labels and stored keys are written out here, independently of
 * the source they check. Only statuses, states, codes, counts and booleans are asserted.
 */
import { createHash } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/server/db/schema";
import { betterAuthSchema } from "@/server/db/schema";
import type { Db, Tx } from "@/server/db/client";
import { AUTH_BASE_PATH, CLIENT_IP_HEADER } from "@/server/auth/auth";
import * as http from "@/server/auth/http";
import { nativeRateStorage } from "@/server/auth/rate-storage";
import { hitRateLimit, stepUpKey } from "@/server/services/rate-limit";
import { createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { linkPath, resetRateLimits, signUp, verifiedAdult } from "./helpers/flows";
import { lockWaiters } from "./helpers/race";
import { registerResponseSecrets } from "./helpers/secrets";
import { createTestDb, requireEnv, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
let fixture: pg.Pool;
const GATE = 91027101;
const UPDATE_GATE = 91027102;
const CLIENT = "127.0.0.1";
/** Library path family of every wrapped route (library key "<client>|<path>"). */
const EXPECTED_FAMILY: Record<string, string> = {
  "POST /sign-up/email": "/sign-up/email",
  "POST /sign-in/email": "/sign-in/email",
  "POST /sign-out": "/sign-out",
  "GET /verify-email": "/verify-email",
  "POST /send-verification-email": "/send-verification-email",
  "POST /request-password-reset": "/request-password-reset",
  "GET /reset-password/:token": "/reset-password/*",
  "POST /reset-password": "/reset-password",
  "POST /change-password": "/change-password",
};
const label = (family: string) => `teka.auth-rate:${CLIENT}|${family}`;
/** Stored key of a library key: "native:v1:" + hex SHA-256 of the tag and the whole key. */
const storedKey = (libraryKey: string) => `native:v1:${createHash("sha256").update(`teka.auth-rate.native.v1\n${libraryKey}`, "utf8").digest("hex")}`;
const OPAQUE = /^native:v1:[0-9a-f]{64}$/;

beforeAll(async () => {
  t = await createTestDb("ratelimit");
  h = createHarness(t);
  fixture = t.fixtureHandle().pool;
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(async () => {
  vi.useRealTimers();
  await fixture.query("drop trigger if exists teka_test_rate_insert_gate on auth_rate_limit");
  await fixture.query("drop function if exists public.teka_test_rate_insert_gate()");
  await fixture.query("drop trigger if exists teka_test_rate_update_gate on auth_rate_limit");
  await fixture.query("drop function if exists public.teka_test_rate_update_gate()");
});

/** Ungranted advisory locks of this database: on `gate`, on a bucket family lock. */
async function advisoryWaiters(family: string, gate = GATE): Promise<{ gate: number; bucket: number }> {
  const r = await fixture.query<{ gate: number; bucket: number }>(
    `select count(*) filter (where l.classid::bigint = 0 and l.objid::bigint = $2)::int as gate,
            count(*) filter (where l.classid::bigint = (b.k >> 32) & 4294967295 and l.objid::bigint = b.k & 4294967295)::int as bucket
     from pg_locks l, (select hashtextextended($1, 0) as k) b
     where l.locktype = 'advisory' and not l.granted and l.database = (select oid from pg_database where datname = current_database())`,
    [label(family), gate],
  );
  return r.rows[0]!;
}

async function until(check: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const start = performance.now();
  for (;;) {
    if (await check()) return;
    if (performance.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/**
 * LABELLED FIXTURE: arms the INSERT gate, starts the requests, waits until SIX of them wait
 * on an advisory lock (gate or bucket), records the split, releases, and always settles
 * every request before returning or throwing (no request outlives its test).
 */
async function gatedBatch<T>(family: string, start: () => Promise<T>[]): Promise<{ results: T[]; split: { gate: number; bucket: number } }> {
  await fixture.query(`create function public.teka_test_rate_insert_gate() returns trigger language plpgsql as $$ begin perform pg_advisory_xact_lock(${GATE}::bigint); return new; end $$`);
  await fixture.query("create trigger teka_test_rate_insert_gate before insert on auth_rate_limit for each row execute function public.teka_test_rate_insert_gate()");
  const holder = await fixture.connect();
  const calls: Promise<T>[] = [];
  let split = { gate: -1, bucket: -1 };
  let waitError: Error | null = null;
  try {
    await holder.query("select pg_advisory_lock($1::bigint)", [GATE]);
    calls.push(...start());
    try {
      await until(async () => {
        const w = await advisoryWaiters(family);
        return w.gate + w.bucket >= 6;
      }, "six waiting requests");
      split = await advisoryWaiters(family);
    } catch (e) {
      waitError = e instanceof Error ? e : new Error("waiting for the requests failed");
    }
  } finally {
    try {
      await holder.query("select pg_advisory_unlock_all()");
    } finally {
      holder.release();
    }
  }
  const settled = await Promise.allSettled(calls);
  if (waitError) throw waitError;
  const failed = settled.filter((s) => s.status === "rejected").length;
  if (failed > 0) throw new Error(`${failed} request(s) rejected`);
  return { results: settled.map((s) => (s as PromiseFulfilledResult<T>).value), split };
}

/**
 * LABELLED FIXTURE: a BEFORE UPDATE trigger waits on UPDATE_GATE, i.e. AFTER the updating
 * transaction locked its own row and BEFORE the new version is written. Starts the calls,
 * waits until `n` of them wait there, releases, settles every call.
 */
async function updateGatedPair<T>(start: () => Promise<T>[], n = 2): Promise<{ results: T[]; waiters: number }> {
  await fixture.query(
    `create function public.teka_test_rate_update_gate() returns trigger language plpgsql as $$ begin perform pg_advisory_lock_shared(${UPDATE_GATE}::bigint); perform pg_advisory_unlock_shared(${UPDATE_GATE}::bigint); return new; end $$`,
  );
  await fixture.query("create trigger teka_test_rate_update_gate before update on auth_rate_limit for each row execute function public.teka_test_rate_update_gate()");
  const holder = await fixture.connect();
  const calls: Promise<T>[] = [];
  let waiters = -1;
  let waitError: Error | null = null;
  try {
    await holder.query("select pg_advisory_lock($1::bigint)", [UPDATE_GATE]);
    calls.push(...start());
    try {
      await until(async () => (await advisoryWaiters("/none", UPDATE_GATE)).gate >= n, `${n} requests at the update gate`);
      waiters = (await advisoryWaiters("/none", UPDATE_GATE)).gate;
    } catch (e) {
      waitError = e instanceof Error ? e : new Error("waiting for the requests failed");
    }
  } finally {
    try {
      await holder.query("select pg_advisory_unlock_all()");
    } finally {
      holder.release();
    }
  }
  const settled = await Promise.allSettled(calls);
  if (waitError) throw waitError;
  if (settled.some((s) => s.status === "rejected")) throw new Error("a call rejected");
  return { results: settled.map((s) => (s as PromiseFulfilledResult<T>).value), waiters };
}

/** Holds the bucket lock of `family` (session level, fixture connection) while a request starts. */
async function heldBucket<T>(family: string, run: () => Promise<T>, whileHeld?: () => Promise<void>): Promise<T> {
  const c = await fixture.connect();
  let p: Promise<T> | null = null;
  try {
    await c.query("select pg_advisory_lock(hashtextextended($1, 0))", [label(family)]);
    p = run();
    await until(async () => (await advisoryWaiters(family)).bucket === 1, `a request waiting on ${family}`, 5_000);
    // The library has not read or written its bucket yet.
    expect(await bucketCounts()).toEqual([]);
    await whileHeld?.();
  } finally {
    try {
      await c.query("select pg_advisory_unlock_all()");
    } finally {
      c.release();
    }
    if (p) await p.catch(() => undefined);
  }
  return p;
}

const tally = (values: unknown[]) => values.reduce<Record<string, number>>((m, v) => ({ ...m, [String(v)]: (m[String(v)] ?? 0) + 1 }), {});
const stateOf = (r: Response) => {
  const loc = r.headers.get("location");
  return loc ? new URL(loc).searchParams.get("etat") : null;
};
const bucketCounts = async () => (await fixture.query<{ count: number }>("select count from auth_rate_limit order by key")).rows.map((x) => Number(x.count));
const heldAdvisoryLocks = async () =>
  (await fixture.query<{ n: number }>("select count(*)::int as n from pg_locks where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())")).rows[0]!.n;
const rowOf = async (key: string) => (await fixture.query<{ count: number; last: string }>("select count, last_request::text as last from auth_rate_limit where key = $1", [key])).rows[0] ?? null;
const seed = (key: string, count: number, last: number) => fixture.query("insert into auth_rate_limit (key, count, last_request) values ($1, $2, $3)", [key, count, last]);
const deadlocks = async () => (await fixture.query<{ n: number }>("select deadlocks::int as n from pg_stat_database where datname = current_database()")).rows[0]!.n;

function pgCode(e: unknown): string {
  let x = e as { code?: unknown; cause?: unknown } | undefined;
  for (let i = 0; i < 6 && x; i++, x = x.cause as typeof x) if (typeof x.code === "string" && /^[0-9A-Z]{5}$/.test(x.code)) return x.code;
  return "unclassified";
}

/** The real wrapper, collecting only the SQLSTATE of any rolled-back request. */
async function wrapped(errors: string[], method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = method === "POST" ? { origin: ORIGIN, "content-type": "application/json" } : {};
  const req = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return registerResponseSecrets(await http.handleAuthRequest(req, { base: h.base, onError: (e) => errors.push(pgCode(e)) }));
}

/**
 * NEGATIVE CONTROL ONLY: the pinned library with its OWN database rate-limit storage (no
 * customStorage), on a request-like transaction, with the same client header, base path
 * and the native windows that matter here (longest 300 s). Logger disabled and errors
 * thrown: their arguments can carry SQL parameters. Never used outside this file.
 */
function vendorStorageAuth(tx: Tx) {
  return betterAuth({
    baseURL: ORIGIN,
    basePath: AUTH_BASE_PATH,
    secret: requireEnv("BETTER_AUTH_SECRET"),
    trustedOrigins: [ORIGIN],
    database: drizzleAdapter(tx as Db, { provider: "pg", schema: betterAuthSchema, transaction: true }),
    telemetry: { enabled: false },
    logger: { disabled: true },
    // As in production: unexpected errors are thrown to the caller, never printed (driver
    // errors carry SQL parameters).
    onAPIError: { throw: true },
    emailAndPassword: { enabled: true },
    // Declared like src/server/auth/auth.ts so the library's schema check accepts the tables.
    session: {
      additionalFields: {
        tekaAssurance: { type: "string", required: true, input: false, returned: false },
        tekaLifetime: { type: "string", required: true, input: false, returned: false },
        tekaAuthenticatedAt: { type: "date", required: true, input: false, returned: false },
        tekaLastActivityAt: { type: "date", required: true, input: false, returned: false },
        tekaCredentialVersion: { type: "number", required: true, input: false, returned: false },
        tekaProofSecurityEpoch: { type: "number", required: true, input: false, returned: false },
      },
    },
    user: {
      additionalFields: {
        status: { type: "string", required: false, input: false, returned: false },
        registrationOrigin: { type: "string", required: false, input: false, returned: false },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: { "/verify-email": { window: 60, max: 10 }, "/reset-password/*": { window: 60, max: 10 }, "/request-password-reset": { window: 300, max: 3 } },
    },
    advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] }, database: { generateId: "uuid" } },
  });
}

/**
 * One vendor request in its own transaction (a 5xx or a driver error rolls it back). The
 * library logs and swallows a failed prune, and COMMIT of an aborted transaction is a
 * silent ROLLBACK: one more statement, like any later statement of a wrapped request,
 * surfaces the abort (25P02).
 */
async function vendorCall(errors: string[], path: string): Promise<number> {
  return h.db
    .transaction(async (tx) => {
      const res = await vendorStorageAuth(tx).handler(new Request(`${ORIGIN}${AUTH_BASE_PATH}${path}`, { headers: { [CLIENT_IP_HEADER]: CLIENT }, redirect: "manual" }));
      await tx.execute(sql`select 1`);
      if (res.status >= 500) throw new Error("library 5xx");
      return res.status;
    })
    .catch((e: unknown) => {
      errors.push(pgCode(e));
      return 500;
    });
}

async function freshVerificationLink(): Promise<string> {
  const email = uniqueEmail("rl.verify");
  expect((await signUp(h, email)).status).toBe(200);
  const link = linkPath(h.mailer.last("verification", email)?.url);
  await resetRateLimits(h);
  return link;
}

describe("first bucket creation (B3-RATE-LIMIT-FIRST-INSERT-RACE)", () => {
  it("NEGATIVE CONTROL: the library's own database storage fails 23505/25P02 when six requests all reach the INSERT of a missing bucket", async () => {
    const errors: string[] = [];
    // A syntactically valid but unknown token: the rate limiter runs before the endpoint.
    const path = `/verify-email?token=${"a".repeat(24)}&callbackURL=${encodeURIComponent(`${ORIGIN}/verification?etat=confirme`)}`;
    const { results, split } = await gatedBatch("/verify-email", () => Array.from({ length: 6 }, () => vendorCall(errors, path)));
    expect(split).toEqual({ gate: 6, bucket: 0 });
    expect(tally(results)).toEqual({ "302": 1, "500": 5 });
    expect(errors).toHaveLength(5);
    expect(errors.every((c) => c === "23505" || c === "25P02")).toBe(true);
    expect(await bucketCounts()).toEqual([1]);
  });

  it("six concurrent first uses of one verification link: one bucket INSERT, 302 x6, confirme once, utilise x5, no cookie, no 500", async () => {
    const link = await freshVerificationLink();
    const { results, split } = await gatedBatch("/verify-email", () => Array.from({ length: 6 }, () => h.call("GET", link)));
    // Statuses and locations first (a 500 has no Location: never parse it).
    expect(tally(results.map((r) => r.status))).toEqual({ "302": 6 });
    expect(results.every((r) => r.headers.get("location") !== null)).toBe(true);
    expect(tally(results.map(stateOf))).toEqual({ confirme: 1, utilise: 5 });
    expect(results.reduce((n, r) => n + r.headers.getSetCookie().length, 0)).toBe(0);
    // Exactly ONE request reached the INSERT first; the five others waited on the bucket lock.
    expect(split).toEqual({ gate: 1, bucket: 5 });
    expect(await bucketCounts()).toEqual([6]);
    expect(await heldAdvisoryLocks()).toBe(0);
  });

  it("POSITIVE CONTROL: an existing bucket at 9 of 10 lets exactly one of six concurrent requests through (count 10, five rate-limited, no 500)", async () => {
    const link = await freshVerificationLink();
    const first = await h.call("GET", link);
    expect(first.status).toBe(302);
    expect(stateOf(first)).toBe("confirme");
    await fixture.query("update auth_rate_limit set count = 9");
    const c = await fixture.connect();
    const calls: Promise<Response>[] = [];
    try {
      await c.query("begin");
      await c.query("select key from auth_rate_limit for update");
      calls.push(...Array.from({ length: 6 }, () => h.call("GET", link)));
      await until(async () => (await lockWaiters(t)) >= 6, "six waiting requests");
    } finally {
      try {
        await c.query("commit");
      } finally {
        c.release();
      }
    }
    const results = await Promise.all(calls);
    expect(tally(results.map((r) => r.status))).toEqual({ "302": 6 });
    expect(tally(results.map(stateOf))).toEqual({ utilise: 1, "trop-de-tentatives": 5 });
    expect(await bucketCounts()).toEqual([10]);
  });

  it("six concurrent FIRST sign-ups against max 5: five accepted (five accounts, five mails), one 429, never a 500", async () => {
    const emails = Array.from({ length: 6 }, () => uniqueEmail("rl.signup"));
    const { results, split } = await gatedBatch("/sign-up/email", () => emails.map((email) => signUp(h, email)));
    expect(tally(results.map((r) => r.status))).toEqual({ "200": 5, "429": 1 });
    const codes = await Promise.all(
      results.map(async (r) => {
        const body = (await r.clone().json()) as { code?: string; status?: string };
        return body.code ?? body.status;
      }),
    );
    expect(tally(codes)).toEqual({ accepted: 5, rate_limited: 1 });
    expect(split).toEqual({ gate: 1, bucket: 5 });
    const users = await fixture.query<{ n: number }>("select count(*)::int as n from auth_user where email = any($1::text[])", [emails]);
    expect(users.rows[0]!.n).toBe(5);
    expect(h.mailer.sent.filter((m) => m.kind === "verification" && emails.includes(m.to))).toHaveLength(5);
    expect(await bucketCounts()).toEqual([5]);
    // Limits unchanged: the bucket is full, the next sign-up is refused too.
    expect((await signUp(h, uniqueEmail("rl.signup.after"))).status).toBe(429);
  });

  it("the storage alone is atomic across connections: six concurrent first consumes of one key (max 5) on six pooled connections, no wrapper lock: 5 allowed, 1 refused, no 23505", async () => {
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 6 });
    try {
      const storage = nativeRateStorage(drizzle(pool, { schema }));
      const { results, split } = await gatedBatch("/not-a-family", () => Array.from({ length: 6 }, () => storage.consume(`${CLIENT}|/teka-test/direct`, { window: 60, max: 5 })));
      expect(split).toEqual({ gate: 6, bucket: 0 });
      expect(tally(results.map((r) => r.allowed))).toEqual({ true: 5, false: 1 });
      const refused = results.find((r) => !r.allowed)!;
      expect(refused.retryAfter !== null && refused.retryAfter >= 1 && refused.retryAfter <= 60).toBe(true);
      expect(await rowOf(storedKey(`${CLIENT}|/teka-test/direct`))).toMatchObject({ count: 5 });
      expect(await bucketCounts()).toEqual([5]);
    } finally {
      await pool.end();
    }
  });
});

describe("opaque native keys (B3-NATIVE-RATE-KEY-SECRET)", () => {
  it("NEGATIVE CONTROL: the library's own storage writes the raw reset path (a non-secret marker here) into auth_rate_limit.key", async () => {
    const marker = "TEKA_NONSECRET_RATE_MARKER_0001";
    const errors: string[] = [];
    expect(await vendorCall(errors, `/reset-password/${marker}?callbackURL=${encodeURIComponent(`${ORIGIN}/reinitialisation`)}`)).toBe(302);
    expect(errors).toEqual([]);
    const keys = (await fixture.query<{ key: string }>("select key from auth_rate_limit")).rows.map((r) => r.key);
    expect(keys.some((k) => k.includes(marker))).toBe(true);
  });

  it("a REAL issued reset link: the landing 302 stores only opaque keys; the bearer (raw, encoded, in its path) is in no column, no log line; the link still resets the password", async () => {
    const email = uniqueEmail("rl.reset");
    await verifiedAdult(h, email);
    await resetRateLimits(h);
    expect((await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } })).status).toBe(200);
    // The recording mailer registered the link (and its token segment) before this read.
    const link = linkPath(h.mailer.last("reset", email)?.url);
    const token = new URL(ORIGIN + link).pathname.split("/").pop() ?? "";
    expect(/^[A-Za-z0-9]{24}$/.test(token)).toBe(true);
    const logged: string[] = [];
    const spies = (["error", "warn", "log", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(" "))));
    const landing = await h.call("GET", link).finally(() => {
      for (const s of spies) s.mockRestore();
    });
    expect(landing.status).toBe(302);
    const forms = [token, encodeURIComponent(token), `/reset-password/${token}`, `${CLIENT}|/reset-password/${token}`];
    const rows = (await fixture.query<Record<string, string>>("select id::text, key, count::text, last_request::text from auth_rate_limit")).rows;
    expect(rows.length).toBe(2); // request-password-reset + this token's landing bucket
    expect(rows.every((r) => OPAQUE.test(r.key!))).toBe(true);
    expect(rows.some((r) => Object.values(r).some((v) => forms.some((f) => v.includes(f))))).toBe(false);
    expect(logged.some((line) => forms.some((f) => line.includes(f)))).toBe(false);
    // The landing bucket is the digest of the library's per-token key (one row per token).
    expect(rows.some((r) => r.key === storedKey(`${CLIENT}|/reset-password/${token}`))).toBe(true);
    expect(rows.some((r) => r.key === storedKey(`${CLIENT}|/request-password-reset`))).toBe(true);
    // Not consumed by the landing: the bearer still resets the password once.
    const done = await h.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword: "Une nouvelle phrase pour le seau opaque" } });
    expect(done.status).toBe(200);
    const after = (await fixture.query<Record<string, string>>("select id::text, key, count::text, last_request::text from auth_rate_limit")).rows;
    expect(after.every((r) => OPAQUE.test(r.key!))).toBe(true);
    expect(after.some((r) => Object.values(r).some((v) => forms.some((f) => v.includes(f))))).toBe(false);
  });

  it("same key -> same row from two independent pools (process-stable); distinct keys -> distinct rows; nothing else is written", async () => {
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 1 });
    try {
      const a = nativeRateStorage(h.db);
      const b = nativeRateStorage(drizzle(pool, { schema }));
      const rule = { window: 60, max: 10 };
      expect((await a.consume(`${CLIENT}|/reset-password/AAAAAAAAAAAAAAAAAAAAAAAA`, rule)).allowed).toBe(true);
      expect((await b.consume(`${CLIENT}|/reset-password/AAAAAAAAAAAAAAAAAAAAAAAA`, rule)).allowed).toBe(true);
      expect((await b.consume(`${CLIENT}|/reset-password/AAAAAAAAAAAAAAAAAAAAAAAB`, rule)).allowed).toBe(true);
      expect((await a.consume(`${CLIENT}|/verify-email`, rule)).allowed).toBe(true);
      const rows = (await fixture.query<{ key: string; count: number }>("select key, count from auth_rate_limit")).rows;
      expect(rows.length).toBe(3);
      expect(rows.every((r) => OPAQUE.test(r.key))).toBe(true);
      expect(await rowOf(storedKey(`${CLIENT}|/reset-password/AAAAAAAAAAAAAAAAAAAAAAAA`))).toMatchObject({ count: 2 });
      expect(await rowOf(storedKey(`${CLIENT}|/reset-password/AAAAAAAAAAAAAAAAAAAAAAAB`))).toMatchObject({ count: 1 });
      expect(await rowOf(storedKey(`${CLIENT}|/verify-email`))).toMatchObject({ count: 1 });
    } finally {
      await pool.end();
    }
  });

  it("rolling window, quota, refusal and retryAfter are the library's (controlled test clock): accepted hits count and move last_request, refused hits change nothing", async () => {
    const s = nativeRateStorage(h.db);
    const k = `${CLIENT}|/teka-test/rolling`;
    const rule = { window: 60, max: 3 };
    const t0 = Math.floor(Date.now() / 1000) * 1000;
    vi.useFakeTimers({ toFake: ["Date"] });
    const at = async (offsetMs: number) => {
      vi.setSystemTime(new Date(t0 + offsetMs));
      return s.consume(k, rule);
    };
    const row = async () => {
      const r = await rowOf(storedKey(k));
      return r ? { count: r.count, last: Number(r.last) - t0 } : null;
    };
    for (let i = 0; i < 3; i++) expect(await at(0)).toEqual({ allowed: true, retryAfter: null });
    expect(await row()).toEqual({ count: 3, last: 0 });
    expect(await at(0)).toEqual({ allowed: false, retryAfter: 60 });
    expect(await at(10_000)).toEqual({ allowed: false, retryAfter: 50 });
    expect(await at(59_999)).toEqual({ allowed: false, retryAfter: 1 });
    expect(await row()).toEqual({ count: 3, last: 0 });
    // now - last >= window: a fresh window starting at 1.
    expect(await at(60_000)).toEqual({ allowed: true, retryAfter: null });
    expect(await row()).toEqual({ count: 1, last: 60_000 });
    // Rolling: each accepted hit restarts the window from itself.
    expect(await at(110_000)).toEqual({ allowed: true, retryAfter: null });
    expect(await at(169_999)).toEqual({ allowed: true, retryAfter: null });
    expect(await row()).toEqual({ count: 3, last: 169_999 });
    expect(await at(170_000)).toEqual({ allowed: false, retryAfter: 60 });
    expect(await row()).toEqual({ count: 3, last: 169_999 });
  });
});

describe("target row only (B3-NATIVE-RATE-CLEANUP)", () => {
  it("NEGATIVE CONTROL: a window reset by the library's own storage deletes a 600 s domain counter still inside its window (the quota is lost)", async () => {
    const domainKey = stepUpKey(crypto.randomUUID());
    await seed(domainKey, 5, Date.now() - 500_000);
    await seed(`${CLIENT}|/verify-email`, 1, Date.now() - 301_000);
    expect((await hitRateLimit(h.db, domainKey, 600, 5)).allowed).toBe(false);
    const errors: string[] = [];
    expect(await vendorCall(errors, `/verify-email?token=${"a".repeat(24)}&callbackURL=${encodeURIComponent(`${ORIGIN}/verification?etat=confirme`)}`)).toBe(302);
    expect(errors).toEqual([]);
    expect(await rowOf(domainKey)).toBeNull();
    expect((await hitRateLimit(h.db, domainKey, 600, 5)).allowed).toBe(true);
  });

  it("a native window reset leaves every other row as it was: the full 600 s domain counter (still refused), another family's expired bucket and a legacy raw-key row", async () => {
    const errors: string[] = [];
    const verify = () => wrapped(errors, "GET", `/api/v1/auth/verify-email?token=${"a".repeat(24)}`);
    // The request's own bucket is created by the wrapper (whatever its stored key), then aged.
    expect((await verify()).status).toBe(302);
    const now = Date.now();
    await fixture.query("update auth_rate_limit set last_request = $1", [now - 301_000]);
    const domainKey = stepUpKey(crypto.randomUUID());
    await seed(domainKey, 5, now - 500_000);
    await seed(storedKey(`${CLIENT}|/request-password-reset`), 2, now - 400_000);
    await seed(`${CLIENT}|/sign-in/email`, 4, now - 400_000); // legacy raw key (previous storage)
    // Full: refused (a refused domain hit still counts, so the snapshot is taken after it).
    expect((await hitRateLimit(h.db, domainKey, 600, 5)).allowed).toBe(false);
    const before = {
      domain: await rowOf(domainKey),
      other: await rowOf(storedKey(`${CLIENT}|/request-password-reset`)),
      legacy: await rowOf(`${CLIENT}|/sign-in/email`),
    };
    expect((await verify()).status).toBe(302);
    expect(errors).toEqual([]);
    expect(await rowOf(domainKey)).toEqual(before.domain);
    expect(await rowOf(storedKey(`${CLIENT}|/request-password-reset`))).toEqual(before.other);
    expect(await rowOf(`${CLIENT}|/sign-in/email`)).toEqual(before.legacy);
    expect((await hitRateLimit(h.db, domainKey, 600, 5)).allowed).toBe(false);
    // The window of the request's own bucket was reset (a fresh window at 1).
    expect(await rowOf(storedKey(`${CLIENT}|/verify-email`))).toMatchObject({ count: 1 });
  });

  it("NEGATIVE CONTROL: two expired buckets of different families, each paused after locking its own row, deadlock under the library's own storage (40P01 -> one rolled back)", async () => {
    const now = Date.now();
    await seed(`${CLIENT}|/verify-email`, 1, now - 301_000);
    await seed(`${CLIENT}|/reset-password/${"r".repeat(24)}`, 1, now - 301_000);
    const errors: string[] = [];
    const d0 = await deadlocks();
    const { results, waiters } = await updateGatedPair(() => [
      vendorCall(errors, `/verify-email?token=${"a".repeat(24)}&callbackURL=${encodeURIComponent(`${ORIGIN}/verification?etat=confirme`)}`),
      vendorCall(errors, `/reset-password/${"r".repeat(24)}?callbackURL=${encodeURIComponent(`${ORIGIN}/reinitialisation`)}`),
    ]);
    expect(waiters).toBe(2);
    expect(results.filter((s) => s >= 500).length).toBe(1);
    expect(errors.length).toBe(1);
    expect(["40P01", "25P02"].includes(errors[0]!)).toBe(true);
    await until(async () => (await deadlocks()) > d0, "the deadlock to be counted", 10_000);
    // The survivor's prune then deleted the victim's (rolled-back, still old) bucket row.
    expect((await bucketCounts()).length).toBe(1);
  });

  it("two expired buckets of different families, each paused after locking its own row: both complete through the wrapper, no deadlock, no 500, no cookie", async () => {
    const errors: string[] = [];
    const verify = () => wrapped(errors, "GET", `/api/v1/auth/verify-email?token=${"a".repeat(24)}`);
    const reset = () => wrapped(errors, "POST", "/api/v1/auth/request-password-reset", { email: uniqueEmail("rl.cross") });
    // Both buckets are created by the wrapper (whatever their stored keys), then aged.
    expect([(await verify()).status, (await reset()).status]).toEqual([302, 200]);
    await fixture.query("update auth_rate_limit set last_request = $1", [Date.now() - 301_000]);
    const d0 = await deadlocks();
    const { results, waiters } = await updateGatedPair(() => [verify(), reset()]);
    expect(waiters).toBe(2);
    expect(results.map((r) => r.status)).toEqual([302, 200]);
    expect(errors).toEqual([]);
    expect(results.reduce((n, r) => n + r.headers.getSetCookie().length, 0)).toBe(0);
    expect(await rowOf(storedKey(`${CLIENT}|/verify-email`))).toMatchObject({ count: 1 });
    expect(await rowOf(storedKey(`${CLIENT}|/request-password-reset`))).toMatchObject({ count: 1 });
    // Longer than deadlock_timeout (1 s): a cycle would have been detected and counted.
    await new Promise((r) => setTimeout(r, 1_500));
    expect(await deadlocks()).toBe(d0);
    expect(await heldAdvisoryLocks()).toBe(0);
  });
});

describe("bucket lock coverage, lock order and release", () => {
  it("the source map and lock label are exactly the reviewed families (fixed client bucket, no token)", () => {
    expect(http.LOCAL_CLIENT_BUCKET).toBe(CLIENT);
    expect(http.RATE_BUCKET_FAMILY).toEqual(EXPECTED_FAMILY);
    for (const family of Object.values(EXPECTED_FAMILY)) expect(http.rateBucketLockLabel(family)).toBe(label(family));
  });

  it("every allowed native route takes the lock of the family covering its library key BEFORE the library reads its bucket, then stores exactly that key's digest", async () => {
    const email = uniqueEmail("rl.cover");
    const { cookie } = await verifiedAdult(h, email);
    const requests: Record<string, () => Promise<Response>> = {
      "POST /sign-up/email": () => signUp(h, uniqueEmail("rl.cover.su")),
      "POST /sign-in/email": () => h.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password: "un mauvais mot de passe assez long" } }),
      "POST /sign-out": () => h.call("POST", "/api/v1/auth/sign-out", { body: {} }),
      "GET /verify-email": () => h.call("GET", `/api/v1/auth/verify-email?token=${"b".repeat(24)}`),
      "POST /send-verification-email": () => h.call("POST", "/api/v1/auth/send-verification-email", { body: { email: uniqueEmail("rl.cover.sv") } }),
      "POST /request-password-reset": () => h.call("POST", "/api/v1/auth/request-password-reset", { body: { email: uniqueEmail("rl.cover.rr") } }),
      "GET /reset-password/:token": () => h.call("GET", `/api/v1/auth/reset-password/${"c".repeat(24)}`),
      "POST /reset-password": () => h.call("POST", "/api/v1/auth/reset-password", { body: { token: "d".repeat(24), newPassword: GOOD_PASSWORD } }),
      "POST /change-password": () => h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: "un mauvais mot de passe assez long", newPassword: GOOD_PASSWORD } }),
    };
    expect(Object.keys(requests).sort()).toEqual([...http.ALLOWED_AUTH_ROUTES].sort());
    for (const [route, family] of Object.entries(EXPECTED_FAMILY)) {
      await resetRateLimits(h);
      const r = await heldBucket(family, requests[route]!);
      expect([route, r.status < 500]).toEqual([route, true]);
      const keys = (await fixture.query<{ key: string }>("select key from auth_rate_limit")).rows.map((x) => x.key);
      const libraryKey = family.endsWith("/*") ? `${CLIENT}|/reset-password/${"c".repeat(24)}` : `${CLIENT}|${family}`;
      expect([route, keys]).toEqual([route, [storedKey(libraryKey)]]);
    }
  });

  it("change-password takes its bucket lock (L0) BEFORE the per-adult lock: a step-up of the same adult completes while it waits", async () => {
    const email = uniqueEmail("rl.order");
    const { cookie } = await verifiedAdult(h, email);
    await resetRateLimits(h);
    const cp = await heldBucket(
      "/change-password",
      () => h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "Une autre phrase assez longue pour l'ordre" } }),
      async () => {
        const s = await h.call("POST", "/api/v1/account/step-up", { cookie, body: { password: GOOD_PASSWORD } });
        expect(s.status).toBe(200);
      },
    );
    expect(cp.status).toBe(200);
  });

  it("the lock is released with the transaction: after a rolled-back request and after commits, no advisory lock remains and a pool of ONE connection keeps serving the bucket", async () => {
    const pool = new pg.Pool({ connectionString: t.appUrl, max: 1 });
    try {
      const db = drizzle(pool, { schema });
      let failNext = true;
      const one = createHarness(t, {
        db,
        testHooks: {
          beforeCommit: () => {
            if (!failNext) return Promise.resolve();
            failNext = false;
            return Promise.reject(new Error("labelled test failure before COMMIT"));
          },
        },
      });
      const failed = await one.call("GET", `/api/v1/auth/verify-email?token=${"e".repeat(24)}`);
      expect(failed.status).toBe(500);
      expect(failed.headers.getSetCookie()).toHaveLength(0);
      expect(await heldAdvisoryLocks()).toBe(0);
      expect(await bucketCounts()).toEqual([]); // rolled back with the request
      for (let i = 0; i < 3; i++) expect((await one.call("GET", `/api/v1/auth/verify-email?token=${"e".repeat(24)}`)).status).toBe(302);
      expect(await heldAdvisoryLocks()).toBe(0);
      expect(await bucketCounts()).toEqual([3]);
      const r = await pool.query<{ n: number }>("select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()");
      expect(r.rows[0]!.n).toBe(0);
    } finally {
      await pool.end();
    }
  });
});
