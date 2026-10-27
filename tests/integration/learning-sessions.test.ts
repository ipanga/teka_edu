/**
 * Phase 3C.2 learning sessions through the REAL route handlers on real PostgreSQL 17
 * (teka_app, real policies, real Better Auth sessions; helpers/learning.ts). Fictional
 * fixture lessons on a strictly disposable database, fixed learning date 2026-10-23
 * (Friday) unless a test moves it. Owner items (docs/phase3c/IMPLEMENTATION_PLAN.md §4) are
 * named in each title. Every refusal asserts the learning-zone fingerprint unchanged
 * (helpers/learning.ts fingerprint: every row of sessions, bindings, events, idempotency
 * records, audit, child/enrollment/grant/membership).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { revisedCopy, FICTIONAL_LESSONS } from "../fixtures/learning/lessons";
import { seedFictionalLessons, setLearningClock } from "../fixtures/learning/seed";
import { enrol, mfaSignIn, staffAdult } from "./helpers/mfa";
import { api, body, buildWorld, child, dropWorld, fx, lessonRef, problemCode, TODAY, unchanged, type World } from "./helpers/learning";
import { registerPrivate } from "./helpers/secrets";
import type { EventRecorded, SessionDetail, SessionList, SessionStarted, TodayView, CalendarView } from "@/shared/contracts/learning";

let w: World;
beforeAll(async () => {
  w = await buildWorld("learnapi");
});
afterAll(async () => dropWorld(w));

async function started(r: Response): Promise<SessionStarted> {
  expect(r.status).toBe(201);
  return body<SessionStarted>(r);
}

describe("reads: today, calendar, published lesson (owner items 20, Q2)", () => {
  it("today: an available fictional lesson, its provenance, earlier lessons as a suggestion, nothing bound", async () => {
    const r = await api.today(w.ownerA, w.psA);
    expect(r.status).toBe(200);
    const t = await body<TodayView>(r);
    expect(t).toMatchObject({ date: TODAY, timeZone: "Africa/Kinshasa", calendar: "eligible", canRecord: true, startable: true, reason: null, binding: null });
    expect(t.plannedLesson).toMatchObject({ level: "PS", date: TODAY, availability: "available", contentOrigin: "fictional_fixture" });
    expect(t.plannedLesson!.title!.startsWith("[FICTIF] ")).toBe(true);
    expect(t.catchUp.map((c) => c.date)).toEqual(["2026-10-13", "2026-10-21"]);
  });

  it("calendar: weekend excluded (no lesson facet), eligible days not authored unless a fixture is published", async () => {
    const c = await body<CalendarView>(await api.calendar(w.ownerA, w.psA, "2026-10"));
    const day = (d: string) => c.days.find((x) => x.date === d)!;
    expect(c.days).toHaveLength(31);
    expect(day("2026-10-24")).toMatchObject({ calendar: "excluded_weekend", availability: null });
    expect(day("2026-10-22")).toMatchObject({ calendar: "eligible", availability: "not_authored", contentOrigin: null });
    expect(day("2026-10-21")).toMatchObject({ calendar: "eligible", availability: "available", contentOrigin: "fictional_fixture" });
    expect((await api.calendar(w.ownerA, w.psA, "2026-13")).status).toBe(422);
  });

  it("published lesson: the current revision with its fixture notice; an unpublished slot, a weekend and a bad level are 404 lesson_not_available", async () => {
    const r = await api.lesson(w.ownerA, "PS", "2026-10-21");
    expect(r.status).toBe(200);
    const l = await body<{ contentOrigin: string; fixtureNotice: string | null; contentSha256: string; content: { title: string } }>(r);
    expect(l.contentOrigin).toBe("fictional_fixture");
    expect(l.fixtureNotice).toContain("non approuvée par la propriétaire");
    expect(l.content.title.startsWith("[FICTIF] ")).toBe(true);
    for (const [lv, d] of [
      ["PS", "2026-10-22"],
      ["PS", "2026-10-24"],
      ["MS", "2026-10-21"],
    ] as const) {
      expect(await problemCode(await api.lesson(w.ownerA, lv, d))).toEqual({ status: 404, code: "lesson_not_available" });
    }
  });
});

describe("start, events, completion (owner items 2, 3, 10, 12, 13, 14, 23, 24)", () => {
  let sid: string;

  it("start today's lesson: 201, pinned revision, binding of the actual day, session_started event, audit and idempotency record", async () => {
    const s = await started(await api.start(w.ownerA, w.psA, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    sid = s.sessionId;
    expect(s).toMatchObject({ childId: w.psA, status: "in_progress", version: 1, startedOn: TODAY, usedInsteadOf: null, contentOrigin: "fictional_fixture" });
    const rows = await fx<{ kind: string; d: string; rev_ok: boolean }>(
      w.t,
      "select e.kind, e.actual_local_date::text as d, e.planned_lesson_revision_id = $2::uuid as rev_ok from activity_event e where e.session_id = $1",
      [sid, w.seed.lessonRevisionIds[`PS:${TODAY}`]],
    );
    expect(rows).toEqual([{ kind: "session_started", d: TODAY, rev_ok: true }]);
    expect(await fx(w.t, "select actual_local_date::text as d from session_day_binding where session_id = $1", [sid])).toEqual([{ d: TODAY }]);
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from audit_event where action = 'learning.session_started' and target_id = $1", [sid]))[0]!.n).toBe(1);
  });

  it("10: a second session the same actual day is 409 day_already_bound with the existing session, nothing written", async () => {
    const r = await unchanged(w.t, () => api.start(w.ownerA, w.psA, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: TODAY }));
    expect(await problemCode(r)).toEqual({ status: 409, code: "day_already_bound", existingSessionId: sid });
  });

  it("2, 3: the sibling at the same level starts the same lesson the same day independently; neither binding blocks the other", async () => {
    const other = await started(await api.start(w.ownerA, w.psB, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    expect(other.sessionId).not.toBe(sid);
    const b = await fx<{ child_id: string; session_id: string }>(w.t, "select child_id::text, session_id::text from session_day_binding where actual_local_date = $1 order by child_id", [TODAY]);
    expect(b.map((x) => [x.child_id, x.session_id]).sort()).toEqual([
      [w.psA, sid],
      [w.psB, other.sessionId],
    ].sort());
  });

  it("activity_done, then the SAME slot again with another key: 200 replayed with the existing event and ZERO mutation (14 semantic)", async () => {
    const first = await api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY });
    expect(first.status).toBe(201);
    const e = await body<EventRecorded>(first);
    expect(e).toMatchObject({ sessionId: sid, kind: "activity_done", actualDate: TODAY, sessionStatus: "in_progress", version: 2 });
    // 23: a second adult (record caregiver) on the same session and day: same slot -> replay.
    const again = await unchanged(w.t, () => api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }));
    expect(again.status).toBe(200);
    expect(await body(again)).toMatchObject({ eventId: e.eventId, replayed: true });
  });

  it("13: the same slot with another VALID free date or another source is 409 activity_slot_conflict BEFORE any binding: no binding, event, record or audit", async () => {
    const early = await started(await api.start(w.ownerA, w.psB, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" }));
    const done = await body<EventRecorded>(await api.event(w.ownerA, early.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" }));
    // 2026-10-22 is inside the window, after the start, and free: only the slot rule refuses it.
    const r1 = await unchanged(w.t, () => api.event(w.ownerA, early.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-22" }));
    expect(await problemCode(r1)).toEqual({ status: 409, code: "activity_slot_conflict", existingEventId: done.eventId });
    const r2 = await unchanged(w.t, () =>
      api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY, catchUp: { plannedLesson: lessonRef("PS", "2026-10-21"), activityIndex: 2 } }),
    );
    expect((await problemCode(r2)).code).toBe("activity_slot_conflict");
    expect(await fx(w.t, "select actual_local_date::text as d from session_day_binding where session_id = $1", [early.sessionId])).toEqual([{ d: "2026-10-21" }]);
    // An out-of-window other date is refused by the window first (422), equally with nothing written.
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, early.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-24" })))).toEqual({ status: 422, code: "actual_date_out_of_window" });
  });

  it("14 stored: same key + same body replays the stored response (Idempotent-Replay); same key + another body is 409 idempotency_key_reused", async () => {
    const key = randomUUID();
    const a = await api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 2, actualDate: TODAY }, key);
    expect(a.status).toBe(201);
    const stored = await body(a);
    const b = await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 2, actualDate: TODAY }, key));
    expect(b.status).toBe(201);
    expect(b.headers.get("idempotent-replay")).toBe("true");
    expect(await body(b)).toEqual(stored);
    const c = await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 3, actualDate: TODAY }, key));
    expect(await problemCode(c)).toEqual({ status: 409, code: "idempotency_key_reused" });
    const missing = await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 3, actualDate: TODAY }, null));
    expect(await problemCode(missing)).toEqual({ status: 400, code: "idempotency_key_required" });
  });

  it("validation: unknown slot 422 activity_index, PS skip of a required block 422 activity_not_optional, unknown field 422, pause with a slot 422", async () => {
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 5, actualDate: TODAY })))).toEqual({ status: 422, code: "validation_failed" });
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", actualDate: TODAY })))).toEqual({ status: 422, code: "activity_index" });
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_skipped", activityIndex: 3, actualDate: TODAY })))).toEqual({ status: 422, code: "activity_not_optional" });
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "session_paused", activityIndex: 3, actualDate: TODAY })))).toEqual({ status: 422, code: "activity_index" });
    expect((await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 3, actualDate: TODAY, recordedBy: "x" })))).code).toBe("unknown_field");
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 3, actualDate: "2026-10-24" })))).toEqual({ status: 422, code: "actual_date_out_of_window" });
  });

  it("24 + R3: completion with a required block undone is ended_partial; observationsCreated 0; stale version 409; closed session refuses further writes but replays an exact DONE", async () => {
    const s = await body<SessionDetail>(await api.session(w.ownerA, sid));
    const stale = await unchanged(w.t, () => api.complete(w.ownerA, sid, { actualDate: TODAY, selfReportedMinutes: 30, expectedVersion: s.version - 1 }));
    expect(await problemCode(stale)).toEqual({ status: 409, code: "version_conflict", currentVersion: s.version });
    expect((await problemCode(await unchanged(w.t, () => api.complete(w.ownerA, sid, { actualDate: TODAY, selfReportedMinutes: 0, expectedVersion: s.version })))).code).toBe("minutes_range");
    const done = await api.complete(w.ownerA, sid, { actualDate: TODAY, selfReportedMinutes: 30, expectedVersion: s.version });
    expect(done.status).toBe(200);
    expect(await body(done)).toEqual({ sessionId: sid, status: "ended_partial", version: s.version + 1, closedOn: TODAY, observationsCreated: 0 });
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 3, actualDate: TODAY })))).toEqual({ status: 409, code: "session_closed" });
    expect(await problemCode(await unchanged(w.t, () => api.resume(w.ownerA, sid, { actualDate: TODAY })))).toEqual({ status: 409, code: "session_closed" });
    const replay = await unchanged(w.t, () => api.event(w.careRecord, sid, { kind: "activity_done", activityIndex: 1, actualDate: TODAY }));
    expect(replay.status).toBe(200);
    expect(await body(replay)).toMatchObject({ replayed: true, sessionStatus: "ended_partial" });
  });

  it("GS: optional Block 4 skipped, every required block done -> completed; a skip never blocks a later DONE of that slot while open", async () => {
    const s = await started(await api.start(w.careRecord, w.gsA, { plannedLesson: lessonRef("GS", "2026-10-21"), actualDate: "2026-10-21" }));
    expect(s.usedInsteadOf).toBeNull();
    for (const i of [1, 2, 3]) expect((await api.event(w.careRecord, s.sessionId, { kind: "activity_done", activityIndex: i, actualDate: "2026-10-21" })).status).toBe(201);
    expect((await api.event(w.careRecord, s.sessionId, { kind: "activity_skipped", activityIndex: 4, actualDate: "2026-10-21" })).status).toBe(201);
    expect((await api.event(w.careRecord, s.sessionId, { kind: "activity_done", activityIndex: 4, actualDate: "2026-10-21" })).status).toBe(201);
    expect(await problemCode(await unchanged(w.t, () => api.event(w.careRecord, s.sessionId, { kind: "activity_skipped", activityIndex: 4, actualDate: "2026-10-21" })))).toMatchObject({ status: 409, code: "activity_slot_conflict" });
    const d = await body<SessionDetail>(await api.session(w.careRecord, s.sessionId));
    expect([d.done, d.skipped]).toEqual([[1, 2, 3, 4], [4]]);
    const c = await api.complete(w.careRecord, s.sessionId, { actualDate: "2026-10-21", selfReportedMinutes: null, expectedVersion: d.version });
    expect(await body(c)).toMatchObject({ status: "completed", observationsCreated: 0 });
    expect((await fx<{ m: number | null }>(w.t, "select self_reported_minutes as m from learning_session where id = $1", [s.sessionId]))[0]!.m).toBeNull();
    // A three-block lesson has no slot 4.
    const three = await started(await api.start(w.careRecord, w.gsA, { plannedLesson: lessonRef("GS", "2026-10-20"), actualDate: "2026-10-20" }));
    expect(await problemCode(await unchanged(w.t, () => api.event(w.careRecord, three.sessionId, { kind: "activity_done", activityIndex: 4, actualDate: "2026-10-20" })))).toEqual({ status: 422, code: "activity_index" });
  });
});

describe("dates: window, weekend, earlier lesson instead of today's, pause/resume (owner item 11, Q2, Q9)", () => {
  it("future 422, 15 days back 422, 14 days back accepted; before the enrollment opened 422", async () => {
    await setLearningClock(w.t.fixtureUrl, "2026-10-27");
    try {
      const kid = await child(w, w.ownerA, w.hidA, "Évariste", "PS", "2026-10-01T08:00:00+01:00");
      expect(await problemCode(await unchanged(w.t, () => api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-13"), actualDate: "2026-10-28" })))).toEqual({ status: 422, code: "actual_date_out_of_window" });
      expect(await problemCode(await unchanged(w.t, () => api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-13"), actualDate: "2026-10-12" })))).toEqual({ status: 422, code: "actual_date_out_of_window" });
      const ok = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-13"), actualDate: "2026-10-13" }));
      expect(ok.usedInsteadOf).toBeNull();
      const late = await child(w, w.ownerA, w.hidA, "Fulgence", "PS", "2026-10-22T09:00:00+01:00");
      expect(await problemCode(await unchanged(w.t, () => api.start(w.ownerA, late, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" })))).toEqual({ status: 422, code: "actual_date_out_of_window" });
    } finally {
      await setLearningClock(w.t.fixtureUrl, TODAY);
    }
  });

  it("an earlier lesson used instead of today's (eligible day) records usedInsteadOf; a voluntary weekend session does not; a future lesson is not available", async () => {
    await setLearningClock(w.t.fixtureUrl, "2026-10-26");
    try {
      const kid = await child(w, w.ownerA, w.hidA, "Gaspard-Noël", "PS");
      const weekend = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-24" }));
      expect(weekend).toMatchObject({ startedOn: "2026-10-24", usedInsteadOf: null });
      const monday = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-23"), actualDate: "2026-10-26" }));
      expect(monday).toMatchObject({ startedOn: "2026-10-26", usedInsteadOf: "2026-10-26", plannedLesson: { date: "2026-10-23" } });
      const other = await child(w, w.ownerA, w.hidA, "Hortense", "PS");
      expect(await problemCode(await unchanged(w.t, () => api.start(w.ownerA, other, { plannedLesson: lessonRef("PS", "2026-10-23"), actualDate: "2026-10-22" })))).toEqual({ status: 409, code: "lesson_not_available" });
      expect(await problemCode(await unchanged(w.t, () => api.start(w.ownerA, other, { plannedLesson: lessonRef("GS", "2026-10-21"), actualDate: "2026-10-22" })))).toEqual({ status: 409, code: "lesson_not_available" });
    } finally {
      await setLearningClock(w.t.fixtureUrl, TODAY);
    }
  });

  it("11: paused one day, resumed another free day (both bound to the session); resuming on a day owned by another session is 409 with nothing written", async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Isidore", "PS");
    const s = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" }));
    expect((await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" })).status).toBe(201);
    const p = await body<EventRecorded>(await api.event(w.ownerA, s.sessionId, { kind: "session_paused", actualDate: "2026-10-21" }));
    expect(p.sessionStatus).toBe("paused");
    const other = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    expect(await problemCode(await unchanged(w.t, () => api.resume(w.ownerA, s.sessionId, { actualDate: TODAY })))).toEqual({ status: 409, code: "day_already_bound", existingSessionId: other.sessionId });
    const r = await api.resume(w.ownerA, s.sessionId, { actualDate: "2026-10-22" });
    expect(r.status).toBe(200);
    expect(await body(r)).toMatchObject({ status: "in_progress", boundDates: ["2026-10-21", "2026-10-22"] });
    // A dated event on yet another free day binds it too (every dated write binds its day).
    expect((await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 2, actualDate: "2026-10-20" })).status).toBe(422); // before the start: refused
    const list = await body<SessionList>(await api.sessions(w.ownerA, kid));
    expect(list.sessions.find((x) => x.sessionId === s.sessionId)).toMatchObject({ actualDates: ["2026-10-21", "2026-10-22"], done: [1], status: "in_progress" });
  });
});

describe("catch-up: one earlier available item per actual day (LATE_START §2/§5)", () => {
  it("one replacement block in today's lesson from an earlier lesson; a second one the same day 409; overlap with today's revisit, too long, or inside a whole-lesson catch-up 422", async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Joséphine", "PS");
    const s = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }));
    const cu = (date: string, activityIndex: number) => ({ plannedLesson: lessonRef("PS", date), activityIndex });
    // Overlap: 10-13 activity 1 serves TK-PS-TSP-EXS-07, a revisit already due in today's lesson.
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: TODAY, catchUp: cu("2026-10-13", 1) })))).toEqual({ status: 422, code: "catch_up_invalid" });
    // Too long: a 4-minute source block in a 3-minute slot; a 12-minute play is not a catch-up block.
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 2, actualDate: TODAY, catchUp: cu("2026-10-21", 1) })))).toEqual({ status: 422, code: "catch_up_invalid" });
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 3, actualDate: TODAY, catchUp: cu("2026-10-21", 3) })))).toEqual({ status: 422, code: "catch_up_invalid" });
    // Not earlier / not available.
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: TODAY, catchUp: cu("2026-10-22", 1) })))).toEqual({ status: 422, code: "catch_up_invalid" });
    const ok = await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: TODAY, catchUp: cu("2026-10-21", 2) });
    expect(ok.status).toBe(201);
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 4, actualDate: TODAY, catchUp: cu("2026-10-21", 4) })))).toEqual({ status: 409, code: "catch_up_already_used" });
    const d = await body<SessionDetail>(await api.session(w.ownerA, s.sessionId));
    expect(d.events.find((e) => e.kind === "activity_done")!.catchUp).toMatchObject({ plannedLesson: { level: "PS", date: "2026-10-21" }, activityIndex: 2 });
    // A whole earlier lesson instead of today's is the day's catch-up item: no block inside it.
    const kid2 = await child(w, w.ownerA, w.hidA, "Léopoldine", "PS");
    const whole = await started(await api.start(w.ownerA, kid2, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: TODAY }));
    expect(whole.usedInsteadOf).toBe(TODAY);
    expect(await problemCode(await unchanged(w.t, () => api.event(w.ownerA, whole.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: TODAY, catchUp: cu("2026-10-13", 2) })))).toEqual({ status: 422, code: "catch_up_invalid" });
  });
});

describe("access (owner items 1, 4, 5, 6, 8, 9, 25)", () => {
  let sid: string;
  beforeAll(async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Marcelline", "PS");
    sid = (await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" }))).sessionId;
  });

  it("1, 9: another household's owner gets the same 404 as an unknown id on every route; nothing written", async () => {
    await unchanged(w.t, async () => {
      for (const r of [
        await api.today(w.ownerB, w.psA),
        await api.calendar(w.ownerB, w.psA, "2026-10"),
        await api.sessions(w.ownerB, w.psA),
        await api.session(w.ownerB, sid),
        await api.start(w.ownerB, w.psA, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }),
        await api.event(w.ownerB, sid, { kind: "activity_done", activityIndex: 2, actualDate: "2026-10-21" }),
        await api.resume(w.ownerB, sid, { actualDate: "2026-10-22" }),
        await api.complete(w.ownerB, sid, { actualDate: "2026-10-21", selfReportedMinutes: null, expectedVersion: 1 }),
        await api.session(w.ownerB, randomUUID()),
        await api.today(w.ownerB, randomUUID()),
      ]) {
        expect(await problemCode(r)).toEqual({ status: 404, code: "not_found" });
      }
    });
  });

  it("4: a caregiver with no grant: 404; 5: a read-only caregiver reads (200) and every write is 403 with nothing written", async () => {
    await unchanged(w.t, async () => {
      expect((await api.today(w.careNone, w.psA)).status).toBe(404);
      expect((await api.start(w.careNone, w.psA, { plannedLesson: lessonRef("PS", "2026-10-22"), actualDate: "2026-10-22" })).status).toBe(404);
      expect((await api.today(w.careRead, w.psA)).status).toBe(200);
      expect((await body<TodayView>(await api.today(w.careRead, w.psA))).reason).toBe("read_only");
      expect((await api.sessions(w.careRead, w.psA)).status).toBe(200);
      expect(await problemCode(await api.start(w.careRead, w.psA, { plannedLesson: lessonRef("PS", "2026-10-22"), actualDate: "2026-10-22" }))).toEqual({ status: 403, code: "forbidden" });
    });
  });

  it("6: a record caregiver writes for the granted child only (sibling 404)", async () => {
    await unchanged(w.t, async () => {
      expect((await api.start(w.careRecord, w.psB, { plannedLesson: lessonRef("PS", "2026-10-22"), actualDate: "2026-10-22" })).status).toBe(404);
      expect((await api.today(w.careRecord, w.psB)).status).toBe(404);
    });
  });

  it("8: an archived child receives no record (409 child_archived, nothing written); its history stays readable; restored, it records again", async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Nathanaël", "PS");
    const s = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" }));
    expect((await api.archive(w.ownerA, kid, 1)).status).toBe(200);
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" }))).toEqual({ status: 409, code: "child_archived" });
      expect(await problemCode(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }))).toEqual({ status: 409, code: "child_archived" });
      expect((await api.session(w.ownerA, s.sessionId)).status).toBe(200);
      expect((await body<SessionList>(await api.sessions(w.ownerA, kid))).sessions).toHaveLength(1);
    });
    expect((await api.restore(w.ownerA, kid, 2)).status).toBe(200);
    expect((await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" })).status).toBe(201);
  });

  it("inactive (deletion-scheduled) household: refused without data for every member, nothing written", async () => {
    const kid = await child(w, w.ownerB, w.hidB, "Octavienne", "PS");
    await fx(w.t, "update household set status = 'deletion_scheduled', deletion_scheduled_at = now(), deletion_effective_after = now() + interval '7 days' where id = $1", [w.hidB]);
    try {
      await unchanged(w.t, async () => {
        expect((await api.today(w.ownerB, kid)).status).toBe(404);
        expect((await api.start(w.ownerB, kid, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY })).status).toBe(404);
      });
    } finally {
      await fx(w.t, "update household set status = 'active', deletion_scheduled_at = null, deletion_effective_after = null where id = $1", [w.hidB]);
    }
  });

  it("25: a REAL MFA-qualified staff adult (password_totp session) with no membership or grant is refused on every learning route; nothing written", async () => {
    const staff = await staffAdult(w.h, w.t, "learn.staff");
    const { secret } = await enrol(w.h, staff);
    const { res, cookie } = await mfaSignIn(w.h, staff.email, secret, 1);
    expect(res.status).toBe(200);
    const s = { cookie, actor: { userId: staff.userId } } as never;
    // The context itself is accepted (0008): the refusal comes only from family scope.
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.today(s, w.psA))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.session(s, sid))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.start(s, w.psA, { plannedLesson: lessonRef("PS", TODAY), actualDate: TODAY }))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.event(s, sid, { kind: "activity_done", activityIndex: 2, actualDate: "2026-10-21" }))).toEqual({ status: 404, code: "not_found" });
    });
    // Positive control on the same routes: the staff adult's identity is valid (it reads a published lesson).
    expect((await api.lesson(s, "PS", "2026-10-21")).status).toBe(200);
  });
});

describe("expired idempotency records: read-only lookup, exact-scope replacement on a NEW success only", () => {
  it("a semantic replay and a refusal with an expired key leave the expired record in place; a new success replaces exactly that scope", async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Philomène", "PS");
    const s = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("PS", "2026-10-21"), actualDate: "2026-10-21" }));
    const key = randomUUID();
    const otherKey = randomUUID();
    expect((await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" }, key)).status).toBe(201);
    expect((await api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 2, actualDate: "2026-10-21" }, otherKey)).status).toBe(201);
    // Age both records (labelled fixture, disposable database).
    await fx(w.t, "update idempotency_record set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where idempotency_key in ($1::uuid, $2::uuid)", [key, otherKey]);
    // Semantic replay with the expired key: 200, zero mutation (the expired record stays).
    const replay = await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" }, key));
    expect(await body(replay)).toMatchObject({ replayed: true });
    // A refusal with it: nothing deleted either.
    await unchanged(w.t, () => api.event(w.ownerA, s.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-22" }, key));
    // A genuinely new success with the expired key: its own scope is replaced, the other expired record is untouched.
    expect((await api.event(w.ownerA, s.sessionId, { kind: "session_paused", actualDate: "2026-10-21" }, key)).status).toBe(201);
    const recs = await fx<{ k: string; live: boolean }>(w.t, "select idempotency_key::text as k, expires_at > now() as live from idempotency_record where idempotency_key in ($1::uuid, $2::uuid) order by 1", [key, otherKey]);
    expect(recs.map((r) => [r.k === key ? "key" : "other", r.live]).sort()).toEqual([
      ["key", true],
      ["other", false],
    ]);
  });
});

describe("revision pinning (R4) and publication states (owner item 20)", () => {
  it("a newer revision becomes the start pointer; the earlier session keeps its pinned content, resumes and records", async () => {
    const kid = await child(w, w.ownerA, w.hidA, "Quirinne", "GS");
    const old = await started(await api.start(w.ownerA, kid, { plannedLesson: lessonRef("GS", "2026-10-22"), actualDate: "2026-10-22" }));
    expect((await api.event(w.ownerA, old.sessionId, { kind: "session_paused", actualDate: "2026-10-22" })).status).toBe(201);
    const before = await body<SessionDetail>(await api.session(w.ownerA, old.sessionId));
    const gs22 = FICTIONAL_LESSONS.find((l) => l.level === "GS" && l.date === "2026-10-22")!;
    // Revision 2 WITHOUT a decision: nothing of the package is startable any more (MONTHLY §5).
    await seedFictionalLessons(w.t.fixtureUrl, { lessons: [revisedCopy(gs22, "révision 2")], decision: null });
    expect(await problemCode(await api.lesson(w.ownerA, "GS", "2026-10-22"))).toEqual({ status: 404, code: "lesson_not_available" });
    const kid2 = await child(w, w.ownerA, w.hidA, "Rosalinde", "GS");
    expect(await problemCode(await unchanged(w.t, () => api.start(w.ownerA, kid2, { plannedLesson: lessonRef("GS", "2026-10-22"), actualDate: TODAY })))).toEqual({ status: 409, code: "lesson_not_available" });
    // The pinned session still reads its original revision, resumes and records.
    expect((await api.resume(w.ownerA, old.sessionId, { actualDate: TODAY })).status).toBe(200);
    expect((await api.event(w.ownerA, old.sessionId, { kind: "activity_done", activityIndex: 1, actualDate: TODAY })).status).toBe(201);
    const after = await body<SessionDetail>(await api.session(w.ownerA, old.sessionId));
    expect([after.lesson.lessonRevisionId, after.lesson.contentSha256]).toEqual([before.lesson.lessonRevisionId, before.lesson.contentSha256]);
    // Revision 3, accepted: new starts use it; the old session is still pinned.
    const r3 = await seedFictionalLessons(w.t.fixtureUrl, { lessons: [revisedCopy(gs22, "révision 3")] });
    const l3 = await body<{ lessonRevisionId: string; content: { title: string } }>(await api.lesson(w.ownerA, "GS", "2026-10-22"));
    expect(l3.lessonRevisionId).toBe(r3.lessonRevisionIds["GS:2026-10-22"]);
    expect(l3.content.title.endsWith("(révision 3)")).toBe(true);
    const fresh = await started(await api.start(w.ownerA, kid2, { plannedLesson: lessonRef("GS", "2026-10-22"), actualDate: TODAY }));
    expect((await body<SessionDetail>(await api.session(w.ownerA, fresh.sessionId))).lesson.lessonRevisionId).toBe(l3.lessonRevisionId);
    expect((await body<SessionDetail>(await api.session(w.ownerA, old.sessionId))).lesson.lessonRevisionId).toBe(before.lesson.lessonRevisionId);
    registerPrivate(fresh.sessionId);
  });
});
