/**
 * Phase 3C.2 corrections after Root's independent review (codex-c2-independent-review.json),
 * through the REAL route handlers on real PostgreSQL 17 (teka_app; helpers/learning.ts), own
 * disposable database:
 *  - C2-AUTH-AFTER-LOCK: a request whose OWN authentication session is revoked while it waits
 *    on the idempotency advisory lock or on the session row answers 401, never a domain answer
 *    (no currentVersion, no stored or semantic result), and writes nothing. Deterministic: the
 *    labelled fixture connection holds the lock, the request is observed waiting
 *    (pg_stat_activity), the session row is deleted (as the account revocation does), then
 *    the lock is released. No sleep decides an outcome.
 *  - C2-START-REPLAY-ENROLLMENT: a stored START is not answered once its ORIGINAL enrollment
 *    is closed (409 enrollment_closed, nothing written), even though another one is open.
 *  - C2-INVALID-LESSON-DATE: an impossible calendar day is 404 lesson_not_available.
 *  - C2-CATCHUP-PINNED-REPLAY: an existing catch-up DONE is matched against the source pinned
 *    on that event, across a later draft and a later accepted revision of the source lesson.
 * This file changes the fixture publication LAST (revision suite), on its own database.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FICTIONAL_LESSONS, revisedCopy } from "../fixtures/learning/lessons";
import { seedFictionalLessons } from "../fixtures/learning/seed";
import { OP_COMPLETE, OP_EVENT, OP_START } from "@/server/services/learning";
import { adult, api, body, buildWorld, child, dropWorld, fingerprint, fx, household, lessonRef, problemCode, TODAY, unchanged, type Adult, type World } from "./helpers/learning";
import { holdLock, waitForLockWaiters } from "./helpers/race";
import { registerPrivate } from "./helpers/secrets";
import type { EventRecorded, SessionDetail, SessionStarted } from "@/shared/contracts/learning";

let w: World;
beforeAll(async () => {
  w = await buildWorld("learnfix");
});
afterAll(async () => dropWorld(w));

async function started(r: Response): Promise<SessionStarted> {
  expect(r.status).toBe(201);
  const s = await body<SessionStarted>(r);
  registerPrivate(s.sessionId);
  return s;
}

/** A separate fictional owner (own household and PS child): its authentication session may be revoked. */
async function soloOwner(label: string, kidName: string): Promise<{ o: Adult; kid: string }> {
  const o = await adult(w.h, `learn.fix.${label}`);
  const hid = await household(w.h, o, "Foyer fictif R");
  registerPrivate(hid);
  return { o, kid: await child(w, o, hid, kidName, "PS") };
}

const idemLock = (a: Adult, operation: string, resource: string, key: string): [string, unknown[]] => [
  "select pg_advisory_xact_lock(hashtextextended($1, 0))",
  [`teka.idem.v1:${a.actor.userId}:${operation}:${resource}:${key}`],
];
const rowLock = (sid: string): [string, unknown[]] => ["select 1 from learning_session where id = $1 for update", [sid]];

/**
 * Holds `lock` on the fixture connection, sends `request`, waits until it is observed waiting,
 * optionally deletes the adult's OWN authentication session, then releases. Asserts that the
 * request changed no row of the learning zone (fingerprint taken after the revocation).
 */
async function whileWaiting(a: Adult, lock: [string, unknown[]], request: () => Promise<Response>, revoke: boolean): Promise<Response> {
  const held = await holdLock(w.t, lock[0], lock[1]);
  const pending = request();
  await waitForLockWaiters(w.t, 1);
  if (revoke) await fx(w.t, "delete from auth_session where id = $1", [a.actor.sessionId]);
  const before = await fingerprint(w.t);
  await held.release();
  const r = await pending;
  if (revoke) expect(await fingerprint(w.t)).toEqual(before);
  return r;
}

const PRIVATE_ANSWER = ["currentVersion", "existingEventId", "existingSessionId", "eventId", "sessionId", "version", "replayed"];
async function expectRevoked(r: Response): Promise<void> {
  expect(await problemCode(r)).toEqual({ status: 401, code: "unauthenticated" });
  expect(r.headers.get("idempotent-replay")).toBeNull();
  expect(Object.keys(await body(r)).filter((k) => PRIVATE_ANSWER.includes(k))).toEqual([]);
}

const done = (activityIndex: number, actualDate = TODAY) => ({ kind: "activity_done", activityIndex, actualDate });

describe("C2-AUTH-AFTER-LOCK: revoked while waiting on the session row (R1)", () => {
  it("control (not revoked): a stale complete that waited on the row is 409 version_conflict with currentVersion", async () => {
    const { o, kid } = await soloOwner("row.control", "Témoine-Ligne");
    const s = await started(await api.start(o, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    expect((await api.event(o, s.sessionId, done(1))).status).toBe(201);
    const r = await whileWaiting(o, rowLock(s.sessionId), () => api.complete(o, s.sessionId, { actualDate: TODAY, selfReportedMinutes: null, expectedVersion: 1 }), false);
    expect(await problemCode(r)).toEqual({ status: 409, code: "version_conflict", currentVersion: 2 });
  });

  it("a stale complete revoked during the row wait is 401 without the current version; nothing written", async () => {
    const { o, kid } = await soloOwner("row.complete", "Révoquée-Ligne");
    const s = await started(await api.start(o, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    expect((await api.event(o, s.sessionId, done(1))).status).toBe(201);
    await expectRevoked(await whileWaiting(o, rowLock(s.sessionId), () => api.complete(o, s.sessionId, { actualDate: TODAY, selfReportedMinutes: null, expectedVersion: 1 }), true));
  });

  it("a semantic DONE replay revoked during the row wait is 401 without the existing event; nothing written", async () => {
    const { o, kid } = await soloOwner("row.semantic", "Révoquée-Écho");
    const s = await started(await api.start(o, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    expect((await api.event(o, s.sessionId, done(1))).status).toBe(201);
    await expectRevoked(await whileWaiting(o, rowLock(s.sessionId), () => api.event(o, s.sessionId, done(1)), true));
  });
});

describe("C2-AUTH-AFTER-LOCK: revoked while waiting on the idempotency advisory lock (R1)", () => {
  it("control (not revoked): the stored key waited on, then replayed (Idempotent-Replay)", async () => {
    const { o, kid } = await soloOwner("adv.control", "Témoine-Clé");
    const s = await started(await api.start(o, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    const key = randomUUID();
    expect((await api.event(o, s.sessionId, done(1), key)).status).toBe(201);
    const r = await whileWaiting(o, idemLock(o, OP_EVENT, s.sessionId, key), () => api.event(o, s.sessionId, done(1), key), false);
    expect(r.status).toBe(201);
    expect(r.headers.get("idempotent-replay")).toBe("true");
  });

  it("a new event, a stored replay, a complete and a start revoked during the advisory wait are all 401 (not 404); nothing written", async () => {
    // New event with a new key.
    const a = await soloOwner("adv.event", "Révoquée-Clé");
    const sa = await started(await api.start(a.o, a.kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    const k1 = randomUUID();
    await expectRevoked(await whileWaiting(a.o, idemLock(a.o, OP_EVENT, sa.sessionId, k1), () => api.event(a.o, sa.sessionId, done(1), k1), true));
    // The stored success of the same key is not replayed.
    const b = await soloOwner("adv.stored", "Révoquée-Mémoire");
    const sb = await started(await api.start(b.o, b.kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    const k2 = randomUUID();
    expect((await api.event(b.o, sb.sessionId, done(1), k2)).status).toBe(201);
    await expectRevoked(await whileWaiting(b.o, idemLock(b.o, OP_EVENT, sb.sessionId, k2), () => api.event(b.o, sb.sessionId, done(1), k2), true));
    // Complete.
    const c = await soloOwner("adv.complete", "Révoquée-Clôture");
    const sc = await started(await api.start(c.o, c.kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    const k3 = randomUUID();
    await expectRevoked(await whileWaiting(c.o, idemLock(c.o, OP_COMPLETE, sc.sessionId, k3), () => api.complete(c.o, sc.sessionId, { actualDate: TODAY, selfReportedMinutes: null, expectedVersion: 1 }, k3), true));
    // Start: the stored start of the same key is not replayed either.
    const d = await soloOwner("adv.start", "Révoquée-Début");
    const k4 = randomUUID();
    const startBody = { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY };
    await started(await api.start(d.o, d.kid, startBody, k4));
    await expectRevoked(await whileWaiting(d.o, idemLock(d.o, OP_START, d.kid, k4), () => api.start(d.o, d.kid, startBody, k4), true));
    // A fresh request of a revoked adult is 401 too (the state the waiters now agree with).
    expect(await problemCode(await api.today(d.o, d.kid))).toEqual({ status: 401, code: "unauthenticated" });
  });
});

describe("C2-START-REPLAY-ENROLLMENT: a stored START needs its ORIGINAL enrollment open", () => {
  it("replayed while the enrollment is open (201); after PS -> GS, 409 enrollment_closed with nothing written; the history stays readable", async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Enrôlée-Psyché", "PS");
    const key = randomUUID();
    const startBody = { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY };
    const s = await started(await api.start(w.ownerA, kid, startBody, key));
    const again = await unchanged(w.t, () => api.start(w.ownerA, kid, startBody, key));
    expect([again.status, again.headers.get("idempotent-replay")]).toEqual([201, "true"]);
    const v = (await fx<{ v: number }>(w.t, "select version as v from child_profile where id = $1", [kid]))[0]!.v;
    expect((await api.enroll(w.ownerA, kid, { level: "GS", academicYear: "2026-2027", startDate: null, expectedVersion: v })).status).toBe(201);
    const r = await unchanged(w.t, () => api.start(w.ownerA, kid, startBody, key));
    expect(await problemCode(r)).toEqual({ status: 409, code: "enrollment_closed" });
    expect(Object.keys(await body(r))).not.toContain("sessionId");
    const detail = await api.session(w.ownerA, s.sessionId);
    expect(detail.status).toBe(200);
    expect(await body(detail)).toMatchObject({ sessionId: s.sessionId, level: "PS", status: "in_progress" });
  });
});

describe("C2-INVALID-LESSON-DATE: GET /lessons/{level}/{date}", () => {
  it("impossible days, a bad level, a weekend and an unpublished day are 404 lesson_not_available; the published fixture is 200", async () => {
    await unchanged(w.t, async () => {
      for (const [lv, d] of [
        ["PS", "2026-02-30"],
        ["PS", "2026-02-29"],
        ["GS", "2026-04-31"],
        ["PS", "2026-13-01"],
        ["PS", "2026-10-00"],
        ["MS", "2026-10-21"],
        ["PS", "2026-10-24"],
        ["PS", "2026-10-22"],
      ] as const) {
        expect(await problemCode(await api.lesson(w.ownerA, lv, d)), `${lv} ${d}`).toEqual({ status: 404, code: "lesson_not_available" });
      }
    });
    const ok = await api.lesson(w.ownerA, "PS", "2026-10-21");
    expect(ok.status).toBe(200);
    expect(await body(ok)).toMatchObject({ level: "PS", date: "2026-10-21", contentOrigin: "fictional_fixture" });
  });
});

describe("C2-CATCHUP-PINNED-REPLAY: an existing catch-up DONE keeps its pinned source across publication changes (runs last)", () => {
  it("same request 200 with the original event before and after a draft and an accepted replacement; another source or date 409; NEW catch-ups use the current publication only", async () => {
    const rev1 = w.seed.lessonRevisionIds["PS:2026-10-13"]!;
    // Session of the 10-21 lesson started on 10-21, one catch-up block from 10-13 (3 min in a 4-min slot).
    const kid = await child(w, w.ownerA, w.hidA, "Rattrapée-Iris", "PS");
    const startKey = randomUUID();
    const startBody = { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" };
    const s = await started(await api.start(w.ownerA, kid, startBody, startKey));
    const cuBody = { ...done(1, "2026-10-21"), catchUp: { plannedLesson: lessonRef("PS", "2026-10-13"), activityIndex: 2 } };
    const first = await api.event(w.ownerA, s.sessionId, cuBody);
    expect(first.status).toBe(201);
    const e = await body<EventRecorded>(first);
    registerPrivate(e.eventId);
    expect((await api.complete(w.ownerA, s.sessionId, { actualDate: "2026-10-21", selfReportedMinutes: null, expectedVersion: 2 })).status).toBe(200);
    // A second child's session of today, started before the publication changes (pinned).
    const kid2 = await child(w, w.ownerA, w.hidA, "Rattrapée-Jade", "PS");
    const s2 = await started(await api.start(w.ownerA, kid2, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));

    const pinnedSource = async () => fx<{ src: string; idx: number }>(w.t, "select source_lesson_revision_id::text as src, source_activity_index as idx from activity_event where id = $1", [e.eventId]);
    const sameRequest = async () => {
      const r = await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, cuBody));
      expect(r.status).toBe(200);
      expect(await body(r)).toMatchObject({ eventId: e.eventId, ingestedAt: e.ingestedAt, actualDate: "2026-10-21", sessionStatus: "ended_partial", replayed: true });
      expect(await pinnedSource()).toEqual([{ src: rev1, idx: 2 }]);
    };
    const conflicts = async () => {
      for (const other of [
        { ...cuBody, catchUp: { plannedLesson: lessonRef("PS", "2026-10-13"), activityIndex: 1 } },
        { ...cuBody, actualDate: "2026-10-22" },
        done(1, "2026-10-21"),
      ]) {
        expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, other)))).toEqual({ status: 409, code: "activity_slot_conflict", existingEventId: e.eventId });
      }
    };

    // Revision 1 current.
    await sameRequest();
    await conflicts();
    // Revision 2: a draft (no decision) of the source lesson: nothing of the package is current.
    const ps13 = FICTIONAL_LESSONS.find((l) => l.level === "PS" && l.date === "2026-10-13")!;
    const ps23 = FICTIONAL_LESSONS.find((l) => l.level === "PS" && l.date === TODAY)!;
    await seedFictionalLessons(w.t.fixtureUrl, { lessons: [revisedCopy(ps13, "révision 2")], decision: null });
    expect(await problemCode(await api.lesson(w.ownerA, "PS", "2026-10-13"))).toEqual({ status: 404, code: "lesson_not_available" });
    await sameRequest();
    await conflicts();
    // The stored start of the same, still open, enrollment is answered without the current publication.
    const replayedStart = await unchanged(w.t, () => api.start(w.ownerA, kid, startBody, startKey));
    expect([replayedStart.status, (await body<SessionStarted>(replayedStart)).sessionId]).toEqual([201, s.sessionId]);
    // A NEW catch-up from the unavailable source is refused, nothing written.
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s2.sessionId, { ...done(1), catchUp: { plannedLesson: lessonRef("PS", "2026-10-13"), activityIndex: 2 } })))).toEqual({
      status: 422,
      code: "catch_up_invalid",
    });
    // Revision 3, accepted: a replacement source revision is current.
    const r3 = await seedFictionalLessons(w.t.fixtureUrl, { lessons: [revisedCopy(ps13, "révision 3"), revisedCopy(ps23, "révision 3")] });
    const rev3 = r3.lessonRevisionIds["PS:2026-10-13"]!;
    expect((await body<{ lessonRevisionId: string }>(await api.lesson(w.ownerA, "PS", "2026-10-13"))).lessonRevisionId).toBe(rev3);
    await sameRequest();
    await conflicts();
    // The NEW catch-up binds the CURRENT source (revision 3); the old event keeps revision 1.
    const fresh = await api.event(w.ownerA, s2.sessionId, { ...done(1), catchUp: { plannedLesson: lessonRef("PS", "2026-10-13"), activityIndex: 2 } });
    expect(fresh.status).toBe(201);
    const fe = await body<EventRecorded>(fresh);
    registerPrivate(fe.eventId);
    expect(await fx(w.t, "select source_lesson_revision_id::text as src from activity_event where id = $1", [fe.eventId])).toEqual([{ src: rev3 }]);
    expect(await pinnedSource()).toEqual([{ src: rev1, idx: 2 }]);
    const d = await body<SessionDetail>(await api.session(w.ownerA, s.sessionId));
    expect(d.events.find((x) => x.eventId === e.eventId)!.catchUp).toEqual({ lessonRevisionId: rev1, plannedLesson: { level: "PS", date: "2026-10-13" }, activityIndex: 2 });
  });
});
