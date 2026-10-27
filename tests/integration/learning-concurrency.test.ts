/**
 * Phase 3C.2 learning concurrency and row-level security on real PostgreSQL 17 (teka_app).
 * Interleavings are DETERMINISTIC: one side runs the real service inside a real request
 * context transaction and stops on a barrier BEFORE committing (holding its locks); the
 * other side is a real route request that must then be observed WAITING on a heavyweight
 * lock (pg_stat_activity through the labelled fixture connection) before the barrier is
 * released. No sleep decides an outcome.
 *
 * Covered: two adults starting the same child and day (owner item 10), the same activity in
 * parallel (12), a conflicting date while waiting (13), a grant revoked while a write waits
 * and a stored replay after the revocation (7, 14, R1), archive-first and learning-first
 * with a caregiver AND with the owner, enrollment transition both ways (R65 closed, Q9),
 * missing / stale / forged context on every new table (21), a pool of one connection (22),
 * raw SQL refusals of a read-only caregiver and composite keys across children (5, 9),
 * two adults one day counted once (23) and tags that are not exposure (19, groundwork).
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withRequestContext, type ContextTx } from "@/server/db/context";
import { createDbHandle } from "@/server/db/client";
import { changeEnrollment, setArchived } from "@/server/services/children";
import { recordEvent, startSession } from "@/server/services/learning";
import { replaceGrants } from "@/server/services/members";
import { inCtx } from "./helpers/flows";
import { api, body, buildWorld, child, dropWorld, fingerprint, fx, lessonRef, problemCode, TODAY, type Adult, type World } from "./helpers/learning";
import { barrier, waitForLockWaiters } from "./helpers/race";
import { failsWith, rows, setContext } from "./helpers/rls";
import { fixtureGrant } from "./helpers/scenario";
import { registerPrivate } from "./helpers/secrets";
import type { EventRecorded, SessionStarted } from "@/shared/contracts/learning";

let w: World;
beforeAll(async () => {
  w = await buildWorld("learnconc");
});
afterAll(async () => dropWorld(w));

/** Runs `work` in a real request context of `a`, holds the transaction open until released. */
function held<T>(a: Adult, work: (tx: ContextTx) => Promise<T>) {
  const gate = barrier();
  const done = inCtx(w.h, a.actor, async (tx) => {
    const out = await work(tx);
    await gate.wait();
    return out;
  });
  return { reached: gate.reached, release: gate.release, done };
}

async function kidWithRecorder(name: string, level: "PS" | "GS" = "PS"): Promise<string> {
  const kid = await child(w, w.ownerA, w.hidA, name, level);
  await fixtureGrant(w.t, w.hidA, w.membership.careRecord, kid, "record", w.ownerA.actor.userId);
  return kid;
}

async function startedBy(a: Adult, kid: string, date = TODAY, actual = date): Promise<string> {
  const r = await api.start(a, kid, { plannedLesson: lessonRef(kid === w.gsA ? "GS" : "PS", date), actualDate: actual });
  expect(r.status).toBe(201);
  return (await body<SessionStarted>(r)).sessionId;
}

const childVersion = async (kid: string) => (await fx<{ v: number }>(w.t, "select version as v from child_profile where id = $1", [kid]))[0]!.v;

describe("lock-ordered races (owner items 10, 12, 13)", () => {
  it("10: two adults start the same child the same day: the second waits on the day key, then 409 day_already_bound; exactly one session", async () => {
    const kid = await kidWithRecorder("Anastasie");
    const first = held(w.ownerA, (tx) => startSession(tx, w.ownerA.actor, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }, randomUUID(), "req_first"));
    await first.reached;
    const second = api.start(w.careRecord, kid, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: TODAY });
    await waitForLockWaiters(w.t, 1);
    first.release();
    const winner = await first.done;
    const loser = await second;
    expect(await problemCode(loser)).toEqual({ status: 409, code: "day_already_bound", existingSessionId: (winner.body as SessionStarted).sessionId });
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from learning_session where child_id = $1", [kid]))[0]!.n).toBe(1);
  });

  it("12: the same slot from two adults: the second waits on the session row, then replays the first event (200), one DONE only", async () => {
    const kid = await kidWithRecorder("Barnabé-Luc");
    const sid = await startedBy(w.ownerA, kid);
    const first = held(w.ownerA, (tx) => recordEvent(tx, w.ownerA.actor, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }, randomUUID(), "req_done"));
    await first.reached;
    const second = api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY });
    await waitForLockWaiters(w.t, 1);
    first.release();
    const e = (await first.done).body as EventRecorded;
    const r = await second;
    expect(r.status).toBe(200);
    expect(await body(r)).toMatchObject({ eventId: e.eventId, replayed: true });
    // And N unsynchronised requests with different keys: one DONE, the rest replays.
    const many = await Promise.all([1, 2, 3, 4].map((i) => api.event(i % 2 ? w.ownerA : w.careRecord, sid, { kind: "activity_done", activityIndex: 2, actualDate: TODAY })));
    expect(many.map((x) => x.status).sort()).toEqual([200, 200, 200, 201]);
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from activity_event where session_id = $1 and kind = 'activity_done'", [sid]))[0]!.n).toBe(2);
  });

  it("13: a conflicting date that waited on the session row is 409 with ZERO extra binding (fingerprint equal to the winner's commit)", async () => {
    const kid = await kidWithRecorder("Capucine-Ève");
    const sid = await startedBy(w.ownerA, kid, "2026-10-21");
    const first = held(w.ownerA, (tx) => recordEvent(tx, w.ownerA.actor, sid, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" }, randomUUID(), "req_c"));
    await first.reached;
    const second = api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-22" });
    await waitForLockWaiters(w.t, 1);
    first.release();
    await first.done;
    const afterWinner = await fingerprint(w.t);
    expect(await problemCode(await second)).toMatchObject({ status: 409, code: "activity_slot_conflict" });
    expect(await fingerprint(w.t)).toEqual(afterWinner);
    expect(await fx(w.t, "select actual_local_date::text as d from session_day_binding where session_id = $1", [sid])).toEqual([{ d: "2026-10-21" }]);
  });
});

describe("revocation while waiting, replay after revocation (owner items 7, 14, R1)", () => {
  it("the grant revoked while a caregiver write waits: refused 404 after the wait, nothing written; the stored key then replays NOTHING", async () => {
    const kid = await kidWithRecorder("Désirée-Ange");
    const sid = await startedBy(w.careRecord, kid);
    const key = randomUUID();
    const stored = await api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }, key);
    expect(stored.status).toBe(201);
    // The owner replaces the caregiver's grants WITHOUT this child (revocation), held open.
    const m = (await fx<{ v: number }>(w.t, "select version as v from household_membership where id = $1", [w.membership.careRecord]))[0]!.v;
    const keep = (await fx<{ child_id: string; permission: "read" | "record" }>(w.t, "select child_id::text, permission from child_grant where membership_id = $1 and revoked_at is null and child_id <> $2", [w.membership.careRecord, kid])).map((g) => ({ childId: g.child_id, permission: g.permission }));
    const revoke = held(w.ownerA, (tx) => replaceGrants(tx, w.ownerA.actor, w.hidA, w.membership.careRecord, { grants: keep, expectedVersion: m }, "req_revoke"));
    await revoke.reached;
    const waiting = api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 2, actualDate: TODAY });
    await waitForLockWaiters(w.t, 1);
    revoke.release();
    expect((await revoke.done).kind).toBe("ok");
    const afterRevoke = await fingerprint(w.t);
    expect(await problemCode(await waiting)).toEqual({ status: 404, code: "not_found" });
    // R1: the stored response of the earlier SUCCESS is not replayed to the revoked caregiver,
    // and neither is the semantic replay.
    expect(await problemCode(await api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }, key))).toEqual({ status: 404, code: "not_found" });
    expect(await problemCode(await api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }))).toEqual({ status: 404, code: "not_found" });
    expect(await fingerprint(w.t)).toEqual(afterRevoke);
    // Positive control: the owner still records.
    expect((await api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 2, actualDate: TODAY })).status).toBe(201);
  });
});

describe("archive and enrollment change serialise with learning writes (R65, Q9)", () => {
  for (const who of ["caregiver", "owner"] as const) {
    it(`archive FIRST, then a ${who} write that waited on the child row: 409 child_archived, nothing written`, async () => {
      const kid = await kidWithRecorder(who === "owner" ? "Edmond-Paul" : "Fabienne-Rose");
      const writer = who === "owner" ? w.ownerA : w.careRecord;
      const sid = await startedBy(writer, kid);
      const archive = held(w.ownerA, async (tx) => setArchived(tx, w.ownerA.actor, kid, true, await childVersion(kid), "req_archive"));
      await archive.reached;
      const waiting = api.event(writer, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY });
      await waitForLockWaiters(w.t, 1);
      archive.release();
      expect((await archive.done).kind).toBe("ok");
      const afterArchive = await fingerprint(w.t);
      expect(await problemCode(await waiting)).toEqual({ status: 409, code: "child_archived" });
      expect(await fingerprint(w.t)).toEqual(afterArchive);
    });

    it(`a ${who} write FIRST, then the archive waits for it: the event commits, then the child is archived`, async () => {
      const kid = await kidWithRecorder(who === "owner" ? "Gonzague-Yves" : "Héloïse-Anne");
      const writer = who === "owner" ? w.ownerA : w.careRecord;
      const sid = await startedBy(writer, kid);
      const v = await childVersion(kid);
      const write = held(writer, (tx) => recordEvent(tx, writer.actor, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }, randomUUID(), "req_w"));
      await write.reached;
      const archiving = api.archive(w.ownerA, kid, v);
      await waitForLockWaiters(w.t, 1);
      write.release();
      expect((await write.done).status).toBe(201);
      expect((await archiving).status).toBe(200);
      expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from activity_event where session_id = $1 and kind = 'activity_done'", [sid]))[0]!.n).toBe(1);
      expect(await problemCode(await api.event(writer, sid, { kind: "activity_done", activityIndex: 2, actualDate: TODAY }))).toEqual({ status: 409, code: "child_archived" });
    });
  }

  it("enrollment change FIRST: the waiting write on the old enrollment's session is 409 enrollment_closed; the history stays readable and unassigned", async () => {
    const kid = await kidWithRecorder("Irénée-Max");
    const sid = await startedBy(w.careRecord, kid);
    const change = held(w.ownerA, async (tx) => changeEnrollment(tx, w.ownerA.actor, kid, { level: "GS", academicYear: "2026-2027", startDate: null, expectedVersion: await childVersion(kid) }, "req_enr"));
    await change.reached;
    const waiting = api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY });
    await waitForLockWaiters(w.t, 1);
    change.release();
    expect((await change.done).kind).toBe("ok");
    const after = await fingerprint(w.t);
    expect(await problemCode(await waiting)).toEqual({ status: 409, code: "enrollment_closed" });
    expect(await fingerprint(w.t)).toEqual(after);
    const list = await body<{ sessions: { sessionId: string; enrollmentId: string; level: string }[] }>(await api.sessions(w.ownerA, kid));
    expect(list.sessions.map((s) => [s.sessionId, s.level])).toEqual([[sid, "PS"]]);
    const old = (await fx<{ e: string }>(w.t, "select enrollment_id::text as e from learning_session where id = $1", [sid]))[0]!.e;
    expect((await fx<{ closed: boolean }>(w.t, "select closed_at is not null as closed from child_enrollment where id = $1", [old]))[0]!.closed).toBe(true);
  });

  it("a write FIRST, then the enrollment change waits for it and commits afterwards", async () => {
    const kid = await kidWithRecorder("Joachim-Théo");
    const sid = await startedBy(w.careRecord, kid);
    const v = await childVersion(kid);
    const write = held(w.careRecord, (tx) => recordEvent(tx, w.careRecord.actor, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }, randomUUID(), "req_w2"));
    await write.reached;
    const changing = api.enroll(w.ownerA, kid, { level: "GS", academicYear: "2026-2027", startDate: null, expectedVersion: v });
    await waitForLockWaiters(w.t, 1);
    write.release();
    expect((await write.done).status).toBe(201);
    expect((await changing).status).toBe(201);
  });
});

describe("row-level security of the new tables (owner items 5, 9, 21, 22)", () => {
  let app: pg.Client;
  let sid: string;
  let psBSession: string;
  beforeAll(async () => {
    app = new pg.Client({ connectionString: w.t.appUrl });
    await app.connect();
    const kid = await kidWithRecorder("Kassandre-Lou");
    sid = await startedBy(w.ownerA, kid, "2026-10-21");
    expect((await api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" })).status).toBe(201);
    psBSession = await startedBy(w.ownerA, w.psB, "2026-10-21");
    await startedBy(w.ownerA, w.psA, "2026-10-21");
    registerPrivate(sid);
  });
  afterAll(async () => app.end());

  const ids = (a: Adult) => ({ userId: a.actor.userId, sessionId: a.actor.sessionId });
  const TABLES = ["learning_session", "session_day_binding", "activity_event"];

  it("21: no context, a stale context, or a context forged with another adult's id: 0 rows on every new table and every write refused", async () => {
    for (const t of TABLES) expect(await rows(app, null, `select count(*)::int as n from ${t}`)).toEqual([{ n: 0 }]);
    expect(await failsWith(app, null, "insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, '2026-10-22', $2, $3)", [w.psA, sid, w.hidA])).toBe("42501");
    // Stale: the context of an earlier transaction.
    await app.query("begin");
    await setContext(app, ids(w.ownerA));
    const stale = (await app.query<{ x: string }>("select current_setting('teka.ctx_xact') as x")).rows[0]!.x;
    await app.query("commit");
    await app.query("begin");
    try {
      await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', $3, true)", [w.ownerA.actor.sessionId, w.ownerA.actor.userId, stale]);
      for (const t of TABLES) expect((await app.query(`select count(*)::int as n from ${t}`)).rows).toEqual([{ n: 0 }]);
    } finally {
      await app.query("rollback");
    }
    // Forged: the owner's user id with the read-only caregiver's session.
    await app.query("begin");
    try {
      await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [w.careRead.actor.sessionId, w.ownerA.actor.userId]);
      for (const t of TABLES) expect((await app.query(`select count(*)::int as n from ${t}`)).rows).toEqual([{ n: 0 }]);
    } finally {
      await app.query("rollback");
    }
    // Positive control: the owner's real context sees its rows.
    expect((await rows<{ n: number }>(app, ids(w.ownerA), "select count(*)::int as n from learning_session where id = $1", [sid]))[0]!.n).toBe(1);
  });

  it("5: the read-only caregiver reads its child's records but every raw write is refused; no runtime UPDATE/DELETE on bindings and events", async () => {
    const before = await fingerprint(w.t);
    expect((await rows<{ n: number }>(app, ids(w.careRead), "select count(*)::int as n from learning_session where child_id = $1", [w.psA]))[0]!.n).toBeGreaterThan(0);
    const s = (await fx<{ id: string; rev: string; enr: string }>(w.t, "select id::text, planned_lesson_revision_id::text as rev, enrollment_id::text as enr from learning_session where child_id = $1 limit 1", [w.psA]))[0]!;
    expect(
      await failsWith(app, ids(w.careRead), "insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, '2026-10-22', $2, $3)", [w.psA, s.id, w.hidA]),
    ).toBe("42501");
    expect(
      await failsWith(
        app,
        ids(w.careRead),
        "insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, actual_local_date, recorded_by_user_id) values ($1, $2, $3, $4, 'session_paused', '2026-10-23', $5)",
        [w.hidA, w.psA, s.id, s.rev, w.careRead.actor.userId],
      ),
    ).toBe("42501");
    expect((await rows(app, ids(w.careRead), "update learning_session set version = version + 1 where child_id = $1 returning id", [w.psA])).length).toBe(0);
    for (const stmt of ["update activity_event set actual_local_date = actual_local_date", "delete from activity_event", "update session_day_binding set actual_local_date = actual_local_date", "delete from session_day_binding", "delete from learning_session"]) {
      expect(await failsWith(app, ids(w.ownerA), stmt), stmt).toBe("42501");
    }
    // A recorder cannot stamp another adult as the author, nor move the ingestion clock.
    expect(
      await failsWith(
        app,
        ids(w.careRecord),
        "insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, actual_local_date, recorded_by_user_id) values ($1, $2, $3, $4, 'session_paused', '2026-10-23', $5)",
        [w.hidA, w.psA, s.id, s.rev, w.ownerA.actor.userId],
      ),
    ).toBe("42501");
    expect(await fingerprint(w.t)).toEqual(before);
  });

  it("9: composite keys: an event of one child cannot reference a sibling's session; a session cannot use another household's enrollment", async () => {
    const s = (await fx<{ rev: string; enr: string }>(w.t, "select planned_lesson_revision_id::text as rev, enrollment_id::text as enr from learning_session where id = $1", [psBSession]))[0]!;
    const event = "insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, actual_local_date, recorded_by_user_id) values ($1, $2, $3, $4, 'session_paused', '2026-10-21', $5)";
    const session =
      "insert into learning_session (household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, content_origin, started_on, activity_count, created_by_user_id) values ($1, $2, $3, 'PS', '2026-2027', $4, '2026-10-21', 'fictional_fixture', '2026-10-22', 4, $5)";
    const otherEnr = (await fx<{ id: string }>(w.t, "select id::text from child_enrollment where child_id = $1 and closed_at is null", [w.psOther]))[0]!.id;
    // Runtime role: C3-R41 (migration 0015) refuses the mismatched private reference with the
    // restrictive INSERT policy (42501) BEFORE any key; until 0015 the composite FK answered 23503.
    expect(await failsWith(app, ids(w.ownerA), event, [w.hidA, w.psA, psBSession, s.rev, w.ownerA.actor.userId])).toBe("42501");
    expect(await failsWith(app, ids(w.ownerA), session, [w.hidA, w.psB, otherEnr, s.rev, w.ownerA.actor.userId])).toBe("42501");
    // The composite foreign keys remain the backstop: the same rows through the labelled
    // privileged fixture connection (no policy at all) are still refused by the keys.
    const fixtureFails = async (statement: string, params: unknown[]) => {
      const c = new pg.Client({ connectionString: w.t.fixtureUrl });
      await c.connect();
      try {
        await c.query("begin");
        await c.query(statement, params);
        return "inserted";
      } catch (e) {
        return `${(e as { code?: string }).code}:${(e as { constraint?: string }).constraint}`;
      } finally {
        await c.query("rollback").catch(() => undefined);
        await c.end();
      }
    };
    expect(await fixtureFails(event, [w.hidA, w.psA, psBSession, s.rev, w.ownerA.actor.userId])).toBe("23503:activity_event_session_fk");
    expect(await fixtureFails(session, [w.hidA, w.psB, otherEnr, s.rev, w.ownerA.actor.userId])).toBe("23503:learning_session_enrollment_fk");
  });

  it("22: a pool of ONE connection: after a commit and after a rollback, the same backend sees no learning row without a context", async () => {
    const pool = createDbHandle(w.t.appUrl, 1);
    try {
      const identity = { sessionId: w.ownerA.actor.sessionId, userId: w.ownerA.actor.userId };
      const pidIn = await withRequestContext(pool.db, identity, async (tx) => {
        const r = await tx.execute<{ n: number; pid: number }>(sql`select (select count(*)::int from learning_session) as n, pg_backend_pid() as pid`);
        expect(r.rows[0]!.n).toBeGreaterThan(0);
        return r.rows[0]!.pid;
      });
      const after = await pool.pool.query<{ n: number; e: number; b: number; pid: number }>(
        "select (select count(*)::int from learning_session) as n, (select count(*)::int from activity_event) as e, (select count(*)::int from session_day_binding) as b, pg_backend_pid() as pid",
      );
      expect(after.rows[0]).toEqual({ n: 0, e: 0, b: 0, pid: pidIn });
      await expect(
        withRequestContext(pool.db, identity, async (tx) => {
          await tx.execute(sql`select 1`);
          throw new Error("rolled back on purpose");
        }),
      ).rejects.toThrow("rolled back on purpose");
      const again = await pool.pool.query<{ n: number; pid: number }>("select (select count(*)::int from activity_event) as n, pg_backend_pid() as pid");
      expect(again.rows[0]).toEqual({ n: 0, pid: pidIn });
    } finally {
      await pool.pool.end();
    }
  });

  it("23 + 19 (groundwork): two adults on one session and day bind ONE day; planned tags without a DONE are no exposure", async () => {
    const kid = await kidWithRecorder("Lucrèce-Ida");
    const s = await startedBy(w.ownerA, kid);
    expect((await api.event(w.ownerA, s, { kind: "activity_done", activityIndex: 1, actualDate: TODAY })).status).toBe(201);
    expect((await api.event(w.careRecord, s, { kind: "activity_done", activityIndex: 2, actualDate: TODAY })).status).toBe(201);
    const c1 = await fx<{ days: number }>(w.t, "select count(distinct actual_local_date)::int as days from activity_event where child_id = $1 and kind = 'activity_done'", [kid]);
    expect(c1).toEqual([{ days: 1 }]);
    // Exposure is defined by DONE slots through the versioned links (C7 groundwork), never by planned tags.
    const exposure = await fx<{ id: string }>(
      w.t,
      `select distinct c.competency_id as id from activity_event e
         join lesson_activity_competency c on c.lesson_revision_id = coalesce(e.source_lesson_revision_id, e.planned_lesson_revision_id)
                                          and c.activity_index = coalesce(e.source_activity_index, e.activity_index)
        where e.child_id = $1 and e.kind = 'activity_done' order by 1`,
      [kid],
    );
    const planned = await fx<{ id: string }>(w.t, "select distinct competency_id as id from lesson_slot_tag where level = 'PS' and date = $1 order by 1", [TODAY]);
    expect(exposure.length).toBeGreaterThan(0);
    expect(exposure.length).toBeLessThan(planned.length + 1);
    expect(exposure.every((e) => planned.some((p) => p.id === e.id))).toBe(true);
    const none = await fx(w.t, "select 1 from activity_event e where e.child_id = $1 and e.kind = 'activity_done' and e.activity_index = 3", [kid]);
    expect(none).toEqual([]);
  });
});
