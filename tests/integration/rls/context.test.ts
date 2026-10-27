/**
 * Mandatory negatives 8, 9 and 10 (owner request §6) on real PostgreSQL 17, restricted
 * runtime role teka_app, real policies (migration 0004):
 *   8  missing, malformed, stale or expired database context fails closed;
 *   9  a reused pooled connection does not keep a previous household context;
 *  10  a failed transaction (and a rolled-back savepoint) does not leak its context.
 * Each negative has a positive control on the same connection/statement.
 * Real clock throughout (no controlled clock): expiry is tested with real expires_at
 * values and a real pg_sleep inside one open transaction.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbHandle } from "@/server/db/client";
import { ContextError, contextUser, withRequestContext } from "@/server/db/context";
import { household } from "@/server/db/schema";
import { ctxUser, failsWith, fictional, inTx, rawAdult, rawSession, rows, setContext, type Ids } from "../helpers/rls";
import { ownerWithHousehold } from "../helpers/scenario";
import { createTestDb, type TestDb } from "../helpers/test-db";

let t: TestDb;
let app: pg.Client;
let other: pg.Client;
let migrator: pg.Client;
let a: { ids: Ids; hid: string };
let b: { ids: Ids; hid: string };

beforeAll(async () => {
  t = await createTestDb("ctx");
  app = new pg.Client({ connectionString: t.appUrl });
  other = new pg.Client({ connectionString: t.appUrl });
  migrator = new pg.Client({ connectionString: t.migratorUrl });
  await Promise.all([app.connect(), other.connect(), migrator.connect()]);
  a = await ownerWithHousehold(app, "ctx.a", "Foyer A");
  b = await ownerWithHousehold(app, "ctx.b", "Foyer B");
});
afterAll(async () => {
  await Promise.all([app?.end(), other?.end(), migrator?.end()]);
  await t?.drop();
});

const visibleHouseholds = (ids: Ids | null) => rows<{ id: string }>(app, ids, "select id from household order by id");

describe("8. missing, malformed, stale or expired context fails closed", () => {
  it("positive control: a valid context is accepted and sees exactly its own household", async () => {
    expect(await inTx(app, a.ids, () => ctxUser(app))).toBe(a.ids.userId);
    expect((await visibleHouseholds(a.ids)).map((r) => r.id)).toEqual([a.hid]);
  });

  it("no context at all: no row, every write refused", async () => {
    expect(await inTx(app, null, () => ctxUser(app))).toBeNull();
    expect(await visibleHouseholds(null)).toEqual([]);
    expect(await failsWith(app, null, "insert into household (created_by_user_id) values ($1)", [a.ids.userId])).toBe("42501");
    expect(await rows(app, null, "select * from household_membership")).toEqual([]);
    expect(await rows(app, null, "select * from idempotency_record")).toEqual([]);
  });

  it.each([
    ["non-uuid session id", (x: Ids) => ({ ...x, sessionId: "not-a-uuid" })],
    ["non-uuid user id", (x: Ids) => ({ ...x, userId: "1' or '1'='1" })],
    ["upper-case user uuid (not the canonical form)", (x: Ids) => ({ ...x, userId: x.userId.toUpperCase() })],
    ["empty strings", (x: Ids) => ({ ...x, sessionId: "", userId: "" })],
  ])("malformed (%s): NULL, no error, no row", async (_label, patch) => {
    const ids = patch(a.ids);
    const out = await inTx(app, null, async () => {
      await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [
        ids.sessionId,
        ids.userId,
      ]);
      return { u: await ctxUser(app), n: (await app.query("select id from household")).rowCount };
    });
    expect(out).toEqual({ u: null, n: 0 });
  });

  it("a user id alone, or a session id alone, is not a context", async () => {
    const out = await inTx(app, null, async () => {
      await app.query("select set_config('teka.user_id', $1, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [a.ids.userId]);
      const u1 = await ctxUser(app);
      await app.query("select set_config('teka.user_id', '', true), set_config('teka.session_id', $1, true)", [a.ids.sessionId]);
      return [u1, await ctxUser(app)];
    });
    expect(out).toEqual([null, null]);
  });

  it("someone else's session id with my user id (and the reverse) is refused", async () => {
    expect(await inTx(app, { userId: a.ids.userId, sessionId: b.ids.sessionId }, () => ctxUser(app))).toBeNull();
    expect(await inTx(app, { userId: b.ids.userId, sessionId: a.ids.sessionId }, () => ctxUser(app))).toBeNull();
    expect(await visibleHouseholds({ userId: a.ids.userId, sessionId: b.ids.sessionId })).toEqual([]);
  });

  it("stale transaction binding: a session-level SET (or a value from an earlier transaction) is refused", async () => {
    // Session-level settings with a well-formed transaction id of an EARLIER transaction.
    const prev = (await app.query<{ x: string }>("select pg_current_xact_id()::text as x")).rows[0]!.x;
    await app.query("select set_config('teka.session_id', $1, false), set_config('teka.user_id', $2, false), set_config('teka.ctx_xact', $3, false)", [
      a.ids.sessionId,
      a.ids.userId,
      prev,
    ]);
    try {
      expect(await inTx(app, null, () => ctxUser(app))).toBeNull();
      expect(await visibleHouseholds(null)).toEqual([]);
      expect(await failsWith(app, null, "insert into household (created_by_user_id) values ($1)", [a.ids.userId])).toBe("42501");
      // Positive control on the same connection: a fresh transaction-local context works.
      expect(await inTx(app, a.ids, () => ctxUser(app))).toBe(a.ids.userId);
    } finally {
      await app.query("reset teka.session_id; reset teka.user_id; reset teka.ctx_xact");
    }
  });

  it("a context copied with a wrong or missing transaction id is refused", async () => {
    const out = await inTx(app, null, async () => {
      await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true)", [a.ids.sessionId, a.ids.userId]);
      const missing = await ctxUser(app);
      await app.query("select set_config('teka.ctx_xact', (pg_current_xact_id()::text::bigint + 1)::text, true)");
      const wrong = await ctxUser(app);
      await app.query("select set_config('teka.ctx_xact', 'abc', true)");
      const garbage = await ctxUser(app);
      return [missing, wrong, garbage];
    });
    expect(out).toEqual([null, null, null]);
  });

  it("an expired session (real expires_at in the past) is refused", async () => {
    const sid = await rawSession(app, a.ids.userId, "-1 second");
    expect(await inTx(app, { userId: a.ids.userId, sessionId: sid }, () => ctxUser(app))).toBeNull();
    expect(await visibleHouseholds({ userId: a.ids.userId, sessionId: sid })).toEqual([]);
  });

  it("expiry is checked at STATEMENT time: a session expiring while the transaction is open is refused from the next statement", async () => {
    const sid = await rawSession(app, a.ids.userId, "1500 milliseconds");
    const ids = { userId: a.ids.userId, sessionId: sid };
    const out = await inTx(app, ids, async () => {
      const before = await ctxUser(app);
      const seenBefore = (await app.query("select id from household")).rowCount;
      await app.query("select pg_sleep(2)"); // real time passes inside the same transaction
      const after = await ctxUser(app);
      const seenAfter = (await app.query("select id from household")).rowCount;
      const nowFrozen = (await app.query<{ v: boolean }>("select now() < (select expires_at from auth_session where id = $1) as v", [sid])).rows[0]!.v;
      return { before, seenBefore, after, seenAfter, nowFrozen };
    });
    // now() is frozen at BEGIN (still "before expiry"); statement_timestamp() is not.
    expect(out).toEqual({ before: a.ids.userId, seenBefore: 1, after: null, seenAfter: 0, nowFrozen: true });
  });

  it("a session deleted by another connection is refused from the next statement of an open transaction", async () => {
    const sid = await rawSession(app, a.ids.userId);
    const ids = { userId: a.ids.userId, sessionId: sid };
    const out = await inTx(app, ids, async () => {
      const before = await ctxUser(app);
      await other.query("delete from auth_session where id = $1", [sid]); // committed elsewhere (sign-out)
      return { before, after: await ctxUser(app), seen: (await app.query("select id from household")).rowCount };
    });
    expect(out).toEqual({ before: a.ids.userId, after: null, seen: 0 });
  });

  // Phase 3B.3 (intentional adaptation): the same refusals, plus the flip-back rule: a
  // status, verification or grant change now also DELETES the adult's sessions, so the
  // restored adult is accepted again only with a NEW session (the old one never revives).
  // teka_ctx_user()'s own state checks are still proven on session rows created while the
  // state is bad (labelled direct inserts, as the library would create them).
  it("an adult suspended, unverified or given a staff grant meanwhile is refused; restored, only a NEW session is accepted", async () => {
    const c = await ownerWithHousehold(app, "ctx.state", "Foyer C");
    expect(await inTx(app, c.ids, () => ctxUser(app))).toBe(c.ids.userId);
    await migrator.query("update auth_user set status = 'suspended' where id = $1", [c.ids.userId]);
    expect(await inTx(app, c.ids, () => ctxUser(app))).toBeNull();
    expect(await visibleHouseholds(c.ids)).toEqual([]);
    const whileSuspended = { userId: c.ids.userId, sessionId: await rawSession(app, c.ids.userId) };
    expect(await inTx(app, whileSuspended, () => ctxUser(app))).toBeNull(); // status check itself
    await migrator.query("update auth_user set status = 'active' where id = $1", [c.ids.userId]);
    expect(await inTx(app, c.ids, () => ctxUser(app))).toBeNull(); // flip-back: never revived
    expect(await inTx(app, whileSuspended, () => ctxUser(app))).toBeNull(); // deleted by the reactivation too
    const fresh = { userId: c.ids.userId, sessionId: await rawSession(app, c.ids.userId) };
    expect((await visibleHouseholds(fresh)).map((r) => r.id)).toEqual([c.hid]);
    await app.query("update auth_user set email_verified = false where id = $1", [c.ids.userId]);
    expect(await inTx(app, fresh, () => ctxUser(app))).toBeNull();
    const whileUnverified = { userId: c.ids.userId, sessionId: await rawSession(app, c.ids.userId) };
    expect(await inTx(app, whileUnverified, () => ctxUser(app))).toBeNull(); // verification check itself
    await app.query("update auth_user set email_verified = true where id = $1", [c.ids.userId]);
    expect(await inTx(app, fresh, () => ctxUser(app))).toBeNull();
    const again = { userId: c.ids.userId, sessionId: await rawSession(app, c.ids.userId) };
    expect(await inTx(app, again, () => ctxUser(app))).toBe(c.ids.userId);
    await migrator.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'test', 'context staff rule')", [c.ids.userId]);
    expect(await inTx(app, again, () => ctxUser(app))).toBeNull();
    expect(await visibleHouseholds(again)).toEqual([]);
    const passwordOnly = { userId: c.ids.userId, sessionId: await rawSession(app, c.ids.userId) };
    expect(await inTx(app, passwordOnly, () => ctxUser(app))).toBeNull(); // assurance rule itself
  });

  it("the server setter refuses a malformed identity before any SQL", async () => {
    const handle = createDbHandle(t.appUrl, 1);
    try {
      await expect(withRequestContext(handle.db, { sessionId: "x", userId: a.ids.userId }, () => Promise.resolve(1))).rejects.toBeInstanceOf(ContextError);
      await expect(withRequestContext(handle.db, { sessionId: a.ids.sessionId, userId: a.ids.userId.toUpperCase() }, () => Promise.resolve(1))).rejects.toBeInstanceOf(
        ContextError,
      );
      // Positive control through the same server code path.
      expect(await withRequestContext(handle.db, a.ids, (tx) => contextUser(tx))).toBe(a.ids.userId);
    } finally {
      await handle.pool.end();
    }
  });
});

describe("9. a reused pooled connection does not keep a previous context (pool max = 1)", () => {
  it("context A, then no context, then context B on the very same connection", async () => {
    const handle = createDbHandle(t.appUrl, 1);
    try {
      const pids = new Set<number>();
      const pid = async (tx: { execute: typeof handle.db.execute }) => (await tx.execute<{ p: number }>(sql`select pg_backend_pid() as p`)).rows[0]!.p;
      const seenA = await withRequestContext(handle.db, a.ids, async (tx) => {
        pids.add(await pid(tx));
        return (await tx.select({ id: household.id }).from(household)).map((r) => r.id);
      });
      expect(seenA).toEqual([a.hid]);
      const none = await handle.db.transaction(async (tx) => {
        pids.add(await pid(tx));
        const settings = await tx.execute<{ s: string | null; u: string | null; x: string | null }>(
          sql`select current_setting('teka.session_id', true) as s, current_setting('teka.user_id', true) as u, current_setting('teka.ctx_xact', true) as x`,
        );
        return { settings: settings.rows[0], rows: (await tx.select({ id: household.id }).from(household)).length, u: (await tx.execute<{ u: string | null }>(sql`select public.teka_ctx_user() as u`)).rows[0]!.u };
      });
      // The transaction-local values were discarded at COMMIT (empty, not A's).
      expect(none).toEqual({ settings: { s: "", u: "", x: "" }, rows: 0, u: null });
      // Outside any explicit transaction (autocommit statement) as well.
      expect((await handle.db.select({ id: household.id }).from(household)).length).toBe(0);
      const seenB = await withRequestContext(handle.db, b.ids, async (tx) => {
        pids.add(await pid(tx));
        return (await tx.select({ id: household.id }).from(household)).map((r) => r.id);
      });
      expect(seenB).toEqual([b.hid]);
      expect(pids.size).toBe(1); // proven: one and the same backend connection
    } finally {
      await handle.pool.end();
    }
  });
});

describe("10. a failed transaction or savepoint does not leak its context", () => {
  it("context A then an error: rollback; the next transaction on the same connection sees nothing", async () => {
    const handle = createDbHandle(t.appUrl, 1);
    try {
      await expect(
        withRequestContext(handle.db, a.ids, async (tx) => {
          expect((await tx.select({ id: household.id }).from(household)).length).toBe(1); // positive control inside
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      const after = await handle.db.transaction(async (tx) => ({
        rows: (await tx.select({ id: household.id }).from(household)).length,
        u: (await tx.execute<{ u: string | null }>(sql`select public.teka_ctx_user() as u`)).rows[0]!.u,
      }));
      expect(after).toEqual({ rows: 0, u: null });
    } finally {
      await handle.pool.end();
    }
  });

  it("a statement error inside the context transaction aborts it; nothing of it remains", async () => {
    const handle = createDbHandle(t.appUrl, 1);
    try {
      await expect(
        withRequestContext(handle.db, a.ids, async (tx) => {
          await tx.execute(sql`insert into household (created_by_user_id, display_name) values (${a.ids.userId}, ${"x".repeat(41)})`);
        }),
      ).rejects.toThrow();
      expect((await handle.db.select({ id: household.id }).from(household)).length).toBe(0);
    } finally {
      await handle.pool.end();
    }
  });

  it("a context set inside a rolled-back savepoint is gone after ROLLBACK TO SAVEPOINT", async () => {
    const out = await inTx(app, null, async () => {
      await app.query("savepoint s1");
      await setContext(app, a.ids);
      const inside = { u: await ctxUser(app), n: (await app.query("select id from household")).rowCount };
      await app.query("rollback to savepoint s1");
      return { inside, after: { u: await ctxUser(app), n: (await app.query("select id from household")).rowCount } };
    });
    expect(out).toEqual({ inside: { u: a.ids.userId, n: 1 }, after: { u: null, n: 0 } });
  });

  it("a nested Drizzle transaction (savepoint) that fails does not disturb the outer context, and the outer context ends with the outer transaction", async () => {
    const handle = createDbHandle(t.appUrl, 1);
    try {
      const out = await withRequestContext(handle.db, a.ids, async (tx) => {
        await expect(
          tx.transaction(async (sp) => {
            await sp.execute(sql`select 1`);
            throw new Error("inner");
          }),
        ).rejects.toThrow("inner");
        // Savepoints keep the top-level transaction id: the context is still valid.
        return (await tx.select({ id: household.id }).from(household)).map((r) => r.id);
      });
      expect(out).toEqual([a.hid]);
      expect((await handle.db.select({ id: household.id }).from(household)).length).toBe(0);
    } finally {
      await handle.pool.end();
    }
  });

  it("a failed transaction on a raw connection: the next one is clean, and still works with a new valid context", async () => {
    await expect(
      inTx(app, a.ids, async () => {
        await app.query("select 1/0");
      }),
    ).rejects.toMatchObject({ code: "22012" });
    expect(await inTx(app, null, () => ctxUser(app))).toBeNull();
    expect((await visibleHouseholds(b.ids)).map((r) => r.id)).toEqual([b.hid]);
  });
});

describe("context is per adult, not per household", () => {
  it("one adult's valid context never shows another adult's rows (A and B in turn on one connection)", async () => {
    const c = await rawAdult(app, fictional("ctx.nohh"));
    expect(await visibleHouseholds(c)).toEqual([]);
    expect((await visibleHouseholds(a.ids)).map((r) => r.id)).toEqual([a.hid]);
    expect((await visibleHouseholds(b.ids)).map((r) => r.id)).toEqual([b.hid]);
    expect(await rows(app, c, "select id from household where id = any($1::uuid[])", [[a.hid, b.hid, randomUUID()]])).toEqual([]);
  });
});
