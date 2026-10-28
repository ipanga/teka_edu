/**
 * Phase 3C.4 statistics C1-C14 (INDIVIDUAL_PROGRESS_AND_STATISTICS.md §3-§4) and the complete
 * session history (R68) on real PostgreSQL 17, through the REAL route handlers as the
 * restricted runtime role teka_app (own disposable database, fixed learning date 2026-10-23).
 * Every expected figure below is derived by hand from the fictional records the test writes
 * through the API; the C10-C13 effective sets are also compared with an INDEPENDENT reference
 * query (the accepted §4 SQL) on the labelled fixture connection (ground truth only).
 *
 * Covered: C1 distinct DONE days only (start / pause / resume / skip / observation days
 * excluded, two adults one day counted once), C2 by closed date, C3 open by latest ACTUAL event
 * date (out-of-order ingestion), all open without a period, ended_partial apart, C4 one per
 * slot, C5 null vs declared minutes, C6 calendar months (current month partial), C7-C9 through
 * the PINNED revision and the catch-up SOURCE (never planning tags; a newer revision with
 * DIFFERENT activity links leaves old exposures unchanged), C8 later date only, C10-C12 as of
 * the period end (before / on the correction date, future-dated, back-dated, chain,
 * retraction without resurrection, deterministic ties), C13 effective help in the period, C14
 * complete history vs effective counts, domain / month / range filters and their validation,
 * siblings independence, previous enrollment history, pagination over 50 records with ties,
 * and authorisation (readers, revocation, no grant, other household, staff, deletion-scheduled
 * household, archived child readable, pooled context).
 *
 * Privacy (R10): every response is registered before any assertion (helpers/learning api);
 * names, ids and notes a test creates are registered with registerPrivate first.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbHandle } from "@/server/db/client";
import { withRequestContext } from "@/server/db/context";
import { FICTIONAL_LESSONS } from "../fixtures/learning/lessons";
import { seedFictionalLessons } from "../fixtures/learning/seed";
import { api, body, buildWorld, child, dropWorld, fx, lessonRef, problemCode, TODAY, unchanged, type Adult, type World } from "./helpers/learning";
import { enrol, mfaSignIn, staffAdult } from "./helpers/mfa";
import { fixtureGrant } from "./helpers/scenario";
import { registerPrivate } from "./helpers/secrets";
import type { SessionList, SessionStarted } from "@/shared/contracts/learning";
import { isEffectiveAsOf, type ObservationHistory, type ObservationRecorded } from "@/shared/contracts/observation";
import type { ChildStats } from "@/shared/contracts/statistics";
import type { LessonContent } from "@/shared/contracts/lesson";

let w: World;

beforeAll(async () => {
  w = await buildWorld("stats");
});
afterAll(async () => {
  await dropWorld(w);
});

async function kid(name: string, level: "PS" | "GS" = "PS"): Promise<string> {
  const k = await child(w, w.ownerA, w.hidA, name, level);
  await fixtureGrant(w.t, w.hidA, w.membership.careRecord, k, "record", w.ownerA.actor.userId);
  return k;
}

async function start(a: Adult, k: string, actual: string, planned = actual, level: "PS" | "GS" = "PS"): Promise<string> {
  const r = await api.start(a, k, { plannedLesson: lessonRef(level, planned), actualDate: actual });
  expect(r.status).toBe(201);
  const sid = (await body<SessionStarted>(r)).sessionId;
  registerPrivate(sid);
  return sid;
}

async function ev(a: Adult, sid: string, b: Record<string, unknown>, status = 201): Promise<void> {
  const r = await api.event(a, sid, b);
  expect(r.status).toBe(status);
}
const done = (a: Adult, sid: string, i: number, d: string, catchUp?: { date: string; i: number }) =>
  ev(a, sid, { kind: "activity_done", activityIndex: i, actualDate: d, ...(catchUp ? { catchUp: { plannedLesson: lessonRef("PS", catchUp.date), activityIndex: catchUp.i } } : {}) });
const pause = (a: Adult, sid: string, d: string) => ev(a, sid, { kind: "session_paused", actualDate: d });
async function resume(a: Adult, sid: string, d: string): Promise<void> {
  expect((await api.resume(a, sid, { actualDate: d })).status).toBe(200);
}
async function complete(a: Adult, sid: string, d: string, minutes: number | null): Promise<void> {
  const v = (await fx<{ v: number }>(w.t, "select version as v from learning_session where id = $1", [sid]))[0]!.v;
  expect((await api.complete(a, sid, { actualDate: d, selfReportedMinutes: minutes, expectedVersion: v })).status).toBe(200);
}

async function stats(a: Adult, k: string, q = ""): Promise<ChildStats> {
  const r = await api.stats(a, k, q);
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toContain("no-store");
  return body<ChildStats>(r);
}

const ids = (xs: { competencyId: string }[]) => xs.map((x) => x.competencyId).sort();

const ob = (competencyId: string, over: Record<string, unknown> = {}) => ({
  competencyId,
  observedOn: TODAY,
  kind: "spontaneous",
  concept: "developing",
  comprehension: "understood",
  production: "words",
  help: "prompted",
  evidenceScope: "home",
  ...over,
});
async function observe(a: Adult, k: string, b: Record<string, unknown>): Promise<string> {
  const r = await api.observe(a, k, b);
  expect(r.status).toBe(201);
  const o = await body<ObservationRecorded>(r);
  registerPrivate(o.observationId);
  return o.observationId;
}

type Comp = { id: string; domain: string };
async function comp(where: string): Promise<Comp> {
  return (
    await fx<Comp>(
      w.t,
      `select c.id, c.domain from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed
        where ${where} order by c.source_position limit 1`,
    )
  )[0]!;
}

describe("C1-C6 sessions (whole-session figures)", () => {
  let k: string;
  let sOpen: string;
  beforeAll(async () => {
    k = await kid("Statistique-Aurore");
    // 10-13: lesson 10-13, DONE 1 (owner) and 2 (record caregiver, same day), paused.
    const s1 = await start(w.ownerA, k, "2026-10-13");
    await done(w.ownerA, s1, 1, "2026-10-13");
    await done(w.careRecord, s1, 2, "2026-10-13");
    await pause(w.ownerA, s1, "2026-10-13");
    // 10-14: resumed, DONE 3, closed with 30 declared minutes; slot 4 never done -> ended_partial.
    await resume(w.ownerA, s1, "2026-10-14");
    await done(w.ownerA, s1, 3, "2026-10-14");
    await complete(w.ownerA, s1, "2026-10-14", 30);
    // 10-16: a session started and paused, no DONE ever (a start + pause day only).
    const s2 = await start(w.ownerA, k, "2026-10-16", "2026-10-13");
    await pause(w.ownerA, s2, "2026-10-16");
    // 10-21: lesson 10-21 fully done, completed without declared time.
    const s3 = await start(w.ownerA, k, "2026-10-21");
    for (const i of [1, 2, 3, 4]) await done(w.ownerA, s3, i, "2026-10-21");
    await complete(w.ownerA, s3, "2026-10-21", null);
    // 10-23: lesson 10-23, DONE 3 (TK-PS-TSP-EXS-07 revisited, first seen 10-13), left open.
    sOpen = await start(w.ownerA, k, TODAY);
    await done(w.ownerA, sOpen, 3, TODAY);
    // An observation on 10-22 (no session that day) is not a learning day.
    await observe(w.ownerA, k, ob((await comp("c.level = 'PS' and not c.language_guard and not c.context_guard")).id, { observedOn: "2026-10-22" }));
  });

  it("all time: C1 4 DONE days (not the start/pause or observation days), C2 1, C3 open 2 / partial 1, C4 8 slots, C5 30 min over 1 of 2 closed, C6 one partial month", async () => {
    const s = await stats(w.ownerA, k);
    expect(s.period).toEqual({ from: null, to: null, month: null, asOf: TODAY, domain: null });
    expect(s.sessions.domainApplies).toBe(false);
    expect(s.sessions.learningDays).toEqual({ count: 4, dates: ["2026-10-13", "2026-10-14", "2026-10-21", TODAY] });
    expect(s.sessions.completedSessions).toBe(1);
    expect([s.sessions.openSessions, s.sessions.endedPartialSessions]).toEqual([2, 1]);
    expect(s.sessions.activitiesDone).toBe(8);
    expect(s.sessions.declaredTime).toEqual({ minutes: 30, sessionsWithTime: 1, sessionsClosed: 2 });
    expect(s.sessions.months).toEqual([{ month: "2026-10", partial: true, learningDays: 4, activitiesDone: 8, completedSessions: 1, openSessions: 2, endedPartialSessions: 1 }]);
  });

  it("periods: C2/C3 by closed date and latest ACTUAL event date; C5 null when nothing declared (never 0)", async () => {
    const a = await stats(w.ownerA, k, "?from=2026-10-13&to=2026-10-14");
    expect(a.sessions.learningDays.count).toBe(2);
    expect([a.sessions.completedSessions, a.sessions.endedPartialSessions, a.sessions.openSessions]).toEqual([0, 1, 0]);
    expect(a.sessions.declaredTime).toEqual({ minutes: 30, sessionsWithTime: 1, sessionsClosed: 1 });
    const b = await stats(w.ownerA, k, "?from=2026-10-15&to=2026-10-21");
    expect(b.sessions.learningDays).toEqual({ count: 1, dates: ["2026-10-21"] });
    // The 10-16 session (start + pause only) is open with its latest actual event on 10-16.
    expect([b.sessions.completedSessions, b.sessions.openSessions, b.sessions.endedPartialSessions, b.sessions.activitiesDone]).toEqual([1, 1, 0, 4]);
    expect(b.sessions.declaredTime).toEqual({ minutes: null, sessionsWithTime: 0, sessionsClosed: 1 });
    const c = await stats(w.ownerA, k, "?from=2026-10-22&to=2026-10-22");
    expect([c.sessions.learningDays.count, c.sessions.openSessions, c.sessions.activitiesDone]).toEqual([0, 0, 0]);
    expect(c.sessions.declaredTime).toEqual({ minutes: null, sessionsWithTime: 0, sessionsClosed: 0 });
    // A month row cut by the bounds is partial; a fully past, uncut month is not.
    expect(c.sessions.months).toEqual([{ month: "2026-10", partial: true, learningDays: 0, activitiesDone: 0, completedSessions: 0, openSessions: 0, endedPartialSessions: 0 }]);
    const sept = await stats(w.ownerA, k, "?month=2026-09");
    expect(sept.period).toMatchObject({ from: "2026-09-01", to: "2026-09-30", month: "2026-09", asOf: "2026-09-30" });
    expect(sept.sessions.months).toEqual([{ month: "2026-09", partial: false, learningDays: 0, activitiesDone: 0, completedSessions: 0, openSessions: 0, endedPartialSessions: 0 }]);
  });

  it("C4-EMPTY-MONTH-RANGE: a far start never pads empty months before the child's own history or enrolled year; from/to stay as requested", async () => {
    const far = await stats(w.ownerA, k, "?from=0001-01-01");
    expect(far.period).toMatchObject({ from: "0001-01-01", to: null, month: null, asOf: TODAY });
    // Earliest of the first actual day (10-13) and the enrolled year's start (2026-09-01).
    expect(far.sessions.months.map((m) => m.month)).toEqual(["2026-10", "2026-09"]);
    expect(far.sessions.months[0]).toMatchObject({ partial: true, learningDays: 4, activitiesDone: 8 });
    const both = await stats(w.ownerA, k, "?from=0001-01-01&to=9999-12-31");
    expect(both.period).toMatchObject({ from: "0001-01-01", to: "9999-12-31", asOf: "9999-12-31" });
    expect(both.sessions.months.map((m) => m.month)).toEqual(["2026-10", "2026-09"]);
    expect(JSON.stringify(both).length).toBeLessThan(20_000);
    // A child without any history: no padding at all without a start, its enrolled year with one,
    // and an explicitly chosen month is always its one row.
    const empty = await kid("Statistique-Sans-Historique");
    expect((await stats(w.ownerA, empty)).sessions.months).toEqual([]);
    expect((await stats(w.ownerA, empty, "?from=0001-01-01")).sessions.months.map((m) => [m.month, m.learningDays])).toEqual([
      ["2026-10", 0],
      ["2026-09", 0],
    ]);
    expect((await stats(w.ownerA, empty, "?month=2026-09")).sessions.months).toEqual([{ month: "2026-09", partial: false, learningDays: 0, activitiesDone: 0, completedSessions: 0, openSessions: 0, endedPartialSessions: 0 }]);
    expect((await stats(w.ownerA, empty, "?from=0001-01-01&to=0001-12-31")).sessions.months).toEqual([]);
  });

  it("out-of-order ingestion: an open session is attributed to its latest ACTUAL date, not to the latest ingested record", async () => {
    const k2 = await kid("Statistique-Bastien");
    const s = await start(w.ownerA, k2, "2026-10-20", "2026-10-13");
    await done(w.ownerA, s, 2, "2026-10-22"); // ingested first, actual 10-22
    await done(w.ownerA, s, 1, "2026-10-20"); // ingested last, actual 10-20
    expect((await stats(w.ownerA, k2, "?from=2026-10-22&to=2026-10-22")).sessions.openSessions).toBe(1);
    expect((await stats(w.ownerA, k2, "?from=2026-10-20&to=2026-10-21")).sessions.openSessions).toBe(0);
    expect((await stats(w.ownerA, k2)).sessions.learningDays.dates).toEqual(["2026-10-20", "2026-10-22"]);
  });

  it("a session with no DONE gives no learning day, activity or exposure; siblings of the same level on the same date stay independent", async () => {
    const quiet = await kid("Statistique-Céleste");
    const s = await start(w.ownerA, quiet, TODAY);
    await ev(w.ownerA, s, { kind: "activity_skipped", activityIndex: 4, actualDate: TODAY }, 422); // PS: no optional block
    await pause(w.ownerA, s, TODAY);
    const q = await stats(w.ownerA, quiet);
    expect([q.sessions.learningDays.count, q.sessions.activitiesDone, q.sessions.openSessions, q.competencies.introduced.length, q.competencies.workedCount]).toEqual([0, 0, 1, 0, 0]);
    // Two PS siblings, the same 10-21 lesson on the same day: each child's figures are its own.
    const sib1 = await kid("Statistique-Dorine");
    const sib2 = await kid("Statistique-Elouan");
    const a = await start(w.ownerA, sib1, "2026-10-21");
    const b = await start(w.ownerA, sib2, "2026-10-21");
    for (const i of [1, 2, 3, 4]) await done(w.ownerA, a, i, "2026-10-21");
    await done(w.ownerA, b, 2, "2026-10-21");
    const [s1, s2] = [await stats(w.ownerA, sib1), await stats(w.ownerA, sib2)];
    expect([s1.sessions.activitiesDone, s2.sessions.activitiesDone]).toEqual([4, 1]);
    expect(ids(s2.competencies.introduced)).toEqual(["TK-PS-MTH-MOT-02"]);
    expect(ids(s1.competencies.introduced)).toEqual(["TK-PS-LNG-DIS-01", "TK-PS-MTH-MOT-02", "TK-PS-TSP-EXS-03", "TK-PS-VIV-OBJ-03"]);
  });

  it("C7-C9 through the pinned revision: first-ever exposures, a revisit on a LATER date only, the union in the period", async () => {
    const all = await stats(w.ownerA, k);
    // 10-13 a1 EXS-07, a2 QTY-03; 10-14 a3 GES-01 + ART-INS-01; 10-21 all four; 10-23 a3 EXS-04 + EXS-07 (revisit).
    expect(ids(all.competencies.introduced)).toEqual([
      "TK-PS-ART-INS-01",
      "TK-PS-LNG-DIS-01",
      "TK-PS-LNG-GES-01",
      "TK-PS-MTH-MOT-02",
      "TK-PS-MTH-QTY-03",
      "TK-PS-TSP-EXS-03",
      "TK-PS-TSP-EXS-04",
      "TK-PS-TSP-EXS-07",
      "TK-PS-VIV-OBJ-03",
    ]);
    const exs07 = all.competencies.introduced.find((c) => c.competencyId === "TK-PS-TSP-EXS-07")!;
    expect(exs07).toMatchObject({ firstDate: "2026-10-13", level: "PS", domain: "TSP" });
    expect(exs07.objectiveFr.length).toBeGreaterThan(10);
    expect(exs07.firstExposure).toMatchObject({ date: "2026-10-13", activityIndex: 1, lessonActivityIndex: 1, lessonDate: "2026-10-13", catchUp: false, lessonRevisionId: w.seed.lessonRevisionIds["PS:2026-10-13"] });
    expect(all.competencies.revisited.map((c) => [c.competencyId, c.firstDate, c.revisitDates])).toEqual([["TK-PS-TSP-EXS-07", "2026-10-13", [TODAY]]]);
    expect(all.competencies.workedCount).toBe(9);
    const late = await stats(w.ownerA, k, "?from=2026-10-21&to=2026-10-23");
    expect(ids(late.competencies.introduced)).toEqual(["TK-PS-LNG-DIS-01", "TK-PS-MTH-MOT-02", "TK-PS-TSP-EXS-03", "TK-PS-TSP-EXS-04", "TK-PS-VIV-OBJ-03"]);
    expect(ids(late.competencies.revisited)).toEqual(["TK-PS-TSP-EXS-07"]);
    expect(late.competencies.workedCount).toBe(6);
    // Same-day repeats are not revisits: 10-13 a1 and a4 both serve EXS-07 on the same day.
    const same = await kid("Statistique-Fanny");
    const s = await start(w.ownerA, same, "2026-10-13");
    await done(w.ownerA, s, 1, "2026-10-13");
    await done(w.ownerA, s, 4, "2026-10-13");
    const st = await stats(w.ownerA, same);
    expect([ids(st.competencies.introduced), st.competencies.revisited.length]).toEqual([["TK-PS-TSP-EXS-07"], 0]);
  });

  it("planning tags without a DONE give no exposure (owner item 19); a skipped slot neither", async () => {
    const k3 = await kid("Statistique-Gaspard");
    await start(w.ownerA, k3, TODAY);
    const s = await stats(w.ownerA, k3);
    expect([s.competencies.introduced.length, s.competencies.revisited.length, s.competencies.workedCount]).toEqual([0, 0, 0]);
  });

  it("domain narrows C7-C14 only; C1-C6 are unchanged and labelled whole-session", async () => {
    const all = await stats(w.ownerA, k);
    const tsp = await stats(w.ownerA, k, "?domain=TSP");
    expect(tsp.sessions).toEqual(all.sessions);
    expect([tsp.sessions.domainApplies, tsp.competencies.domainApplies, tsp.observations.domainApplies, tsp.observationRecords.domainApplies]).toEqual([false, true, true, true]);
    expect(ids(tsp.competencies.introduced)).toEqual(["TK-PS-TSP-EXS-03", "TK-PS-TSP-EXS-04", "TK-PS-TSP-EXS-07"]);
    expect(tsp.competencies.introduced.every((c) => c.domain === "TSP")).toBe(true);
    const mth = await stats(w.ownerA, k, "?domain=MTH&month=2026-10");
    expect(ids(mth.competencies.introduced)).toEqual(["TK-PS-MTH-MOT-02", "TK-PS-MTH-QTY-03"]);
    expect(mth.period).toMatchObject({ from: "2026-10-01", to: "2026-10-31", month: "2026-10", asOf: "2026-10-31", domain: "MTH" });
  });

  it("validation before SQL: impossible days and months, year 0000, inverted range, month with a range, unknown domain: 422, nothing written", async () => {
    await unchanged(w.t, async () => {
      for (const [q, field, code] of [
        ["?from=2026-02-30", "from", "invalid_date"],
        ["?to=0000-01-01", "to", "invalid_date"],
        ["?from=2026-10-23&to=2026-10-01", "to", "invalid_range"],
        ["?month=2026-13", "month", "invalid_month"],
        ["?month=0000-01", "month", "invalid_month"],
        ["?month=2026-10&from=2026-10-01", "month", "conflicting_period"],
        ["?domain=XYZ", "domain", "invalid_domain"],
        ["?domain=lng", "domain", "invalid_domain"],
      ] as const) {
        const r = await api.stats(w.ownerA, k, q);
        expect([q, r.status, (await body<{ errors?: { field: string; code: string }[] }>(r)).errors]).toEqual([q, 422, [{ field, code }]]);
      }
      expect((await api.stats(w.ownerA, k, "?from=0001-01-01&to=9999-12-31")).status).toBe(200);
    });
  });

  it("the open session without a binding on the current day stays readable in the complete history", async () => {
    const l = await body<SessionList>(await api.sessions(w.ownerA, k));
    expect(l.totalRecords).toBe(4);
    expect(l.nextCursor).toBeNull();
    expect(l.sessions.map((s) => [s.startedOn, s.status, s.activityCount])).toEqual([
      [TODAY, "in_progress", 4],
      ["2026-10-21", "completed", 4],
      ["2026-10-16", "paused", 4],
      ["2026-10-13", "ended_partial", 4],
    ]);
    expect(l.sessions.every((s) => s.lessonTitle?.startsWith("[FICTIF] "))).toBe(true);
    expect(l.sessions.find((s) => s.sessionId === sOpen)!.lessonRevisionId).toBe(w.seed.lessonRevisionIds[`PS:${TODAY}`]);
  });
});

describe("C10-C14 observations: effective as of the period end", () => {
  let k: string;
  let X: Comp;
  let Y: Comp;
  let Z: Comp;
  let L: Comp;
  const o: Record<string, string> = {};
  beforeAll(async () => {
    k = await kid("Statistique-Héloïse");
    X = await comp("c.level = 'PS' and c.domain = 'MTH' and not c.language_guard and not c.context_guard");
    Y = await comp("c.level = 'PS' and c.domain = 'TSP' and not c.language_guard and not c.context_guard");
    Z = await comp("c.level = 'PS' and c.domain = 'ART' and not c.language_guard and not c.context_guard");
    L = await comp("c.level = 'PS' and c.language_guard and not c.context_guard");
    // X: 10-20 developing / english_mixed / prompted; 10-21 demonstrated (non-language objective, first-hand English answer).
    o.x1 = await observe(w.ownerA, k, ob(X.id, { observedOn: "2026-10-20", concept: "developing", production: "english_mixed", help: "prompted" }));
    o.x2 = await observe(w.ownerA, k, ob(X.id, { observedOn: "2026-10-21", concept: "demonstrated", production: "english_mixed", help: "independent" }));
    // Retraction of x2 dated 10-22: concept and production not observed, comprehension kept.
    o.x3 = await observe(w.careRecord, k, ob(X.id, { observedOn: "2026-10-22", concept: "not_observed", production: "not_observed", comprehension: "needed_model", help: "modelled", supersedesObservationId: o.x2 }));
    // Y: chain y1 (10-15) <- y2 (10-16) <- y3 (10-17).
    o.y1 = await observe(w.ownerA, k, ob(Y.id, { observedOn: "2026-10-15", concept: "not_yet_seen" }));
    o.y2 = await observe(w.ownerA, k, ob(Y.id, { observedOn: "2026-10-16", concept: "developing", supersedesObservationId: o.y1 }));
    o.y3 = await observe(w.ownerA, k, ob(Y.id, { observedOn: "2026-10-17", concept: "demonstrated", supersedesObservationId: o.y2 }));
    // Z: target 10-21, BACK-DATED correction 10-19 (a real date fix before the target).
    o.z1 = await observe(w.ownerA, k, ob(Z.id, { observedOn: "2026-10-21", concept: "demonstrated", help: "independent" }));
    o.z2 = await observe(w.ownerA, k, ob(Z.id, { observedOn: "2026-10-19", concept: "developing", help: "prompted", supersedesObservationId: o.z1 }));
    // L (language objective): words required for "demonstrated"; two records on the SAME day (deterministic tie).
    o.l1 = await observe(w.ownerA, k, ob(L.id, { observedOn: "2026-10-23", concept: "developing", production: "non_verbal" }));
    o.l2 = await observe(w.ownerA, k, ob(L.id, { observedOn: "2026-10-23", concept: "demonstrated", production: "sentence" }));
  });

  /** The accepted §4 reference effective set, on the fixture connection (ground truth). */
  async function referenceEffective(asOf: string): Promise<string[]> {
    const r = await fx<{ id: string }>(
      w.t,
      `select o.id::text as id from observation o where o.child_id = $1 and o.observed_on <= $2::date
         and not exists (select 1 from observation c where c.supersedes_observation_id = o.id and c.child_id = o.child_id and c.household_id = o.household_id and c.observed_on <= $2::date)
       order by 1`,
      [k, asOf],
    );
    return r.map((x) => x.id);
  }
  const dim = (s: ChildStats, id: string) => s.observations.byCompetency.find((c) => c.competencyId === id);

  it("as of the day BEFORE the retraction: x2 effective (demonstrated with an English answer); ON the retraction day: x2 removed first, x1's own older value stays, x2's never resurrects", async () => {
    const before = await stats(w.ownerA, k, "?to=2026-10-21");
    expect(before.observations.asOf).toBe("2026-10-21");
    expect(dim(before, X.id)).toMatchObject({ effectiveCount: 2, concept: { value: "demonstrated", observedOn: "2026-10-21", observationId: o.x2, observedCount: 2 }, production: { value: "english_mixed", observationId: o.x2 } });
    const on = await stats(w.ownerA, k, "?to=2026-10-22");
    const x = dim(on, X.id)!;
    expect(x.effectiveCount).toBe(2); // x1 and x3
    expect(x.concept).toMatchObject({ value: "developing", observationId: o.x1, observedCount: 1 });
    expect(x.production).toMatchObject({ value: "english_mixed", observationId: o.x1 });
    expect(x.comprehension).toMatchObject({ value: "needed_model", observationId: o.x3, observedCount: 2 });
    for (const asOf of ["2026-10-15", "2026-10-16", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"]) {
      const s = await stats(w.ownerA, k, `?to=${asOf}`);
      const got = s.observations.byCompetency.reduce((n, c) => n + c.effectiveCount, 0);
      expect([asOf, got]).toEqual([asOf, (await referenceEffective(asOf)).length]);
    }
  });

  it("a chain is effective at its head as of each date; a BACK-DATED correction suppresses its later target as soon as both are on or before the period end", async () => {
    expect(dim(await stats(w.ownerA, k, "?to=2026-10-15"), Y.id)?.concept).toMatchObject({ value: "not_yet_seen", observationId: o.y1 });
    expect(dim(await stats(w.ownerA, k, "?to=2026-10-16"), Y.id)?.concept).toMatchObject({ value: "developing", observationId: o.y2 });
    expect(dim(await stats(w.ownerA, k, "?to=2026-10-17"), Y.id)).toMatchObject({ effectiveCount: 1, concept: { value: "demonstrated", observationId: o.y3 } });
    // Z as of 10-19 / 10-20: only the back-dated correction exists yet; as of 10-21 the target is already superseded.
    expect(dim(await stats(w.ownerA, k, "?to=2026-10-20"), Z.id)).toMatchObject({ effectiveCount: 1, concept: { value: "developing", observationId: o.z2 } });
    expect(dim(await stats(w.ownerA, k, "?to=2026-10-21"), Z.id)).toMatchObject({ effectiveCount: 1, concept: { value: "developing", observationId: o.z2 } });
    expect(dim(await stats(w.ownerA, k, "?to=2026-10-18"), Z.id)).toBeUndefined();
  });

  it("same-day records: the later recordedAt wins, deterministically; an unobserved dimension is null, never a value", async () => {
    const s = await stats(w.ownerA, k);
    expect(dim(s, L.id)).toMatchObject({ effectiveCount: 2, concept: { value: "demonstrated", observationId: o.l2 }, production: { value: "sentence", observationId: o.l2 } });
    const onlyComp = await kid("Statistique-Ismaël");
    await observe(w.ownerA, onlyComp, ob(X.id, { concept: "not_observed", production: "not_observed", help: "not_observed", comprehension: "understood" }));
    const c = (await stats(w.ownerA, onlyComp)).observations.byCompetency[0]!;
    expect([c.concept, c.production, c.comprehension?.value]).toEqual([null, null, "understood"]);
  });

  it("C13 counts EFFECTIVE observations of the period by help (not_observed excluded); C14 total records vs effective vs replaced", async () => {
    const p = await stats(w.ownerA, k, "?from=2026-10-19&to=2026-10-22");
    // Effective as of 10-22 in [10-19, 10-22]: x1 (prompted), x3 (modelled), z2 (prompted). x2 and z1 are replaced.
    expect(p.observations.help).toEqual({ independent: 0, prompted: 2, modelled: 1 });
    expect(p.observationRecords).toEqual({ domainApplies: false, totalInPeriod: 5, effectiveInPeriod: 3, replacedInPeriod: 2 });
    const all = await stats(w.ownerA, k);
    expect(all.observationRecords).toMatchObject({ totalInPeriod: 10, effectiveInPeriod: 6, replacedInPeriod: 4 });
    // The complete history shows every record; isEffectiveAsOf agrees with the server counts.
    const h = await body<ObservationHistory>(await api.observations(w.ownerA, k, "?from=2026-10-19&to=2026-10-22"));
    expect(h.totalRecords).toBe(5);
    expect(h.observations.filter((x) => isEffectiveAsOf(x, "2026-10-22")).length).toBe(3);
    expect(h.observations.every((x) => x.objectiveFr.length > 0 && x.domain.length === 3)).toBe(true);
    const tsp = await body<ObservationHistory>(await api.observations(w.ownerA, k, "?domain=TSP"));
    expect([tsp.totalRecords, tsp.observations.every((x) => x.domain === "TSP")]).toEqual([3, true]);
    expect((await stats(w.ownerA, k, "?domain=TSP")).observationRecords).toMatchObject({ domainApplies: true, totalInPeriod: 3, effectiveInPeriod: 1, replacedInPeriod: 2 });
  });

  it("refused writes (language and context guards) and a same-key replay leave every figure unchanged", async () => {
    const before = await stats(w.ownerA, k);
    const C = await comp("c.level = 'PS' and c.context_guard");
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.ownerA, k, ob(L.id, { concept: "demonstrated", production: "english_mixed" })))).toEqual({ status: 422, code: "language_objective_needs_french_answer" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.id, { concept: "demonstrated", evidenceScope: "home" })))).toEqual({ status: 422, code: "context_limited_needs_authentic_setting" });
    });
    const key = randomUUID();
    const r1 = await api.observe(w.ownerA, k, ob(X.id, { observedOn: "2026-10-23", concept: "developing" }), key);
    expect(r1.status).toBe(201);
    registerPrivate((await body<ObservationRecorded>(r1)).observationId);
    const mid = await stats(w.ownerA, k);
    await unchanged(w.t, async () => {
      expect((await api.observe(w.ownerA, k, ob(X.id, { observedOn: "2026-10-23", concept: "developing" }), key)).headers.get("idempotent-replay")).toBe("true");
    });
    expect(await stats(w.ownerA, k)).toEqual(mid);
    expect(mid.observationRecords.totalInPeriod).toBe(before.observationRecords.totalInPeriod + 1);
  });
});

describe("history pagination over 50 records (R68): no hole, no duplicate, ties to the microsecond", () => {
  it("sessions: 57 records (three sharing a start day and creation instant) page at limits 1/7/50 identically to one ordered read", async () => {
    const k = await kid("Statistique-Joachim");
    const rev = w.seed.lessonRevisionIds["PS:2026-10-13"]!;
    // PRIVILEGED HISTORICAL ARRANGEMENT (disposable database, labelled): 57 sessions inserted in
    // ONE statement (one created_at), triggers off for this statement only (as
    // backdateOpenEnrollment). Three share one start day: a tie the API could never create, so
    // the id tie-break is really exercised.
    const pgc = new pg.Client({ connectionString: w.t.fixtureUrl });
    await pgc.connect();
    try {
      await pgc.query("begin");
      await pgc.query("set local session_replication_role = replica");
      await pgc.query(
        `with e as (select id, household_id from child_enrollment where child_id = $1 and closed_at is null)
         insert into learning_session (household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, content_origin, started_on, activity_count, created_by_user_id)
         select e.household_id, $1, e.id, 'PS', '2026-2027', $2, '2026-10-13', 'fictional_fixture', d::date, 4, $3
           from e, (select '2026-10-13'::date + g as d from generate_series(0, 53) g union all select '2026-11-01'::date from generate_series(1, 3)) days`,
        [k, rev, w.ownerA.actor.userId],
      );
      await pgc.query("commit");
    } finally {
      await pgc.end();
    }
    const truth = (await fx<{ id: string }>(w.t, "select id::text as id from learning_session where child_id = $1 order by started_on desc, created_at desc, id desc", [k])).map((x) => x.id);
    truth.forEach(registerPrivate);
    expect(truth.length).toBe(57);
    for (const limit of [1, 7, 50]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const q: string = `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const page: SessionList = await body<SessionList>(await api.sessions(w.ownerA, k, q));
        expect(page.totalRecords).toBe(57);
        seen.push(...page.sessions.map((s) => s.sessionId));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 100);
      expect([limit, seen.length, new Set(seen).size, seen.every((x, i) => x === truth[i])]).toEqual([limit, 57, 57, true]);
    }
    const first = await body<SessionList>(await api.sessions(w.ownerA, k));
    expect([first.sessions.length, first.nextCursor !== null]).toEqual([50, true]);
    await unchanged(w.t, async () => {
      for (const bad of ["x", Buffer.from(JSON.stringify(["2026-02-30", "2026-10-27T10:00:00.000000Z", randomUUID()])).toString("base64url"), Buffer.from(JSON.stringify(["2026-10-23", "2026-10-27T25:00:00.000000Z", randomUUID()])).toString("base64url")]) {
        registerPrivate(bad);
        const r = await api.sessions(w.ownerA, k, `?cursor=${encodeURIComponent(bad)}`);
        expect([r.status, (await body<{ errors?: { code: string }[] }>(r)).errors?.[0]?.code]).toEqual([422, "invalid_cursor"]);
      }
      for (const lim of ["0", "51", "abc"]) expect((await api.sessions(w.ownerA, k, `?limit=${lim}`)).status).toBe(422);
    });
  });

  it("observations: 55 records over three days (ties within a day) page completely at limits 1/8/50", async () => {
    const k = await kid("Statistique-Katell");
    const X = await comp("c.level = 'PS' and not c.language_guard and not c.context_guard");
    for (let i = 0; i < 55; i++) await observe(w.ownerA, k, ob(X.id, { observedOn: ["2026-10-21", "2026-10-22", "2026-10-23"][i % 3], help: ["independent", "prompted", "modelled"][i % 3] }));
    const truth = (await fx<{ id: string }>(w.t, "select id::text as id from observation where child_id = $1 order by observed_on desc, recorded_at desc, id desc", [k])).map((x) => x.id);
    for (const limit of [1, 8, 50]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const q: string = `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const page: ObservationHistory = await body<ObservationHistory>(await api.observations(w.ownerA, k, q));
        expect(page.totalRecords).toBe(55);
        seen.push(...page.observations.map((x) => x.observationId));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 100);
      expect([limit, seen.length, new Set(seen).size, seen.every((x, i) => x === truth[i])]).toEqual([limit, 55, 55, true]);
    }
    expect((await stats(w.ownerA, k)).observationRecords).toMatchObject({ totalInPeriod: 55, effectiveInPeriod: 55 });
  });
});

describe("authorisation and context", () => {
  it("readers see the same figures; no grant, another household, unknown, a staff role alone, a revoked grant: 404; nothing written", async () => {
    const k = await kid("Statistique-Léandre");
    const rg = await fixtureGrant(w.t, w.hidA, w.membership.careRead, k, "read", w.ownerA.actor.userId);
    const s = await start(w.ownerA, k, TODAY);
    await done(w.ownerA, s, 1, TODAY);
    const owner = await stats(w.ownerA, k);
    await unchanged(w.t, async () => {
      expect(await stats(w.careRead, k)).toEqual(owner);
      expect(await stats(w.careRecord, k)).toEqual(owner);
      expect(await problemCode(await api.stats(w.careNone, k))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.stats(w.ownerB, k))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.stats(w.ownerA, randomUUID()))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.stats(w.ownerA, "not-a-uuid"))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.competencies(w.careNone, k))).toEqual({ status: 404, code: "not_found" });
    });
    await fx(w.t, "update child_grant set revoked_at = now(), revoked_by_user_id = $2 where id = $1 and revoked_at is null", [rg, w.ownerA.actor.userId]);
    expect(await problemCode(await api.stats(w.careRead, k))).toEqual({ status: 404, code: "not_found" });
    expect(await problemCode(await api.sessions(w.careRead, k))).toEqual({ status: 404, code: "not_found" });
    const staff = await staffAdult(w.h, w.t, "stats.staff");
    const { secret } = await enrol(w.h, staff);
    const { res, cookie } = await mfaSignIn(w.h, staff.email, secret, 1);
    expect(res.status).toBe(200);
    const st = { cookie, actor: { userId: staff.userId } } as never;
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.stats(st, k))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.competencies(st, k))).toEqual({ status: 404, code: "not_found" });
    });
  });

  it("an archived child's statistics stay readable; a deletion-scheduled household answers 404 to every member", async () => {
    const k = await kid("Statistique-Maëlys");
    const s = await start(w.ownerA, k, TODAY);
    await done(w.ownerA, s, 1, TODAY);
    const v = (await fx<{ v: number }>(w.t, "select version as v from child_profile where id = $1", [k]))[0]!.v;
    expect((await api.archive(w.ownerA, k, v)).status).toBe(200);
    expect((await stats(w.ownerA, k)).sessions.activitiesDone).toBe(1);
    const kb = await child(w, w.ownerB, w.hidB, "Statistique-Nathanaël", "PS");
    await fx(w.t, "update household set status = 'deletion_scheduled', deletion_scheduled_at = now(), deletion_effective_after = now() + interval '7 days' where id = $1", [w.hidB]);
    try {
      expect(await problemCode(await api.stats(w.ownerB, kb))).toEqual({ status: 404, code: "not_found" });
    } finally {
      await fx(w.t, "update household set status = 'active', deletion_scheduled_at = null, deletion_effective_after = null where id = $1", [w.hidB]);
    }
  });

  it("competency list: every competency of the open level (none truncated); after PS -> GS the PS history stays in the statistics", async () => {
    const k = await kid("Statistique-Octave");
    const list = await body<{ level: string; competencies: { competencyId: string; level: string }[] }>(await api.competencies(w.ownerA, k));
    const n = (await fx<{ n: number }>(w.t, "select count(*)::int as n from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed where c.level = 'PS'"))[0]!.n;
    expect([list.level, list.competencies.length, list.competencies.every((c) => c.level === "PS")]).toEqual(["PS", n, true]);
    const s = await start(w.ownerA, k, "2026-10-21");
    await done(w.ownerA, s, 2, "2026-10-21");
    await complete(w.ownerA, s, "2026-10-21", 20);
    const v = (await fx<{ v: number }>(w.t, "select version as v from child_profile where id = $1", [k]))[0]!.v;
    expect((await api.enroll(w.ownerA, k, { level: "GS", academicYear: "2026-2027", startDate: null, expectedVersion: v })).status).toBe(201);
    const after = await stats(w.ownerA, k);
    expect([after.sessions.activitiesDone, ids(after.competencies.introduced), after.sessions.declaredTime.minutes]).toEqual([1, ["TK-PS-MTH-MOT-02"], 20]);
    const gs = await body<{ level: string; competencies: { level: string }[] }>(await api.competencies(w.ownerA, k));
    expect([gs.level, gs.competencies.every((c) => c.level === "GS")]).toEqual(["GS", true]);
    const hist = await body<SessionList>(await api.sessions(w.ownerA, k));
    expect(hist.sessions.map((x) => x.level)).toEqual(["PS"]);
  });

  it("pooled connection: a statistics read leaves no context on the backend it used", async () => {
    const pool = createDbHandle(w.t.appUrl, 1);
    try {
      const identity = { sessionId: w.ownerA.actor.sessionId, userId: w.ownerA.actor.userId };
      const pid = await withRequestContext(pool.db, identity, async (tx) => (await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid, (select count(*) from learning_session) as n`)).rows[0]!.pid);
      const after = await pool.pool.query<{ n: number; o: number; pid: number }>("select (select count(*)::int from learning_session) as n, (select count(*)::int from observation) as o, pg_backend_pid() as pid");
      expect(after.rows[0]).toEqual({ n: 0, o: 0, pid });
    } finally {
      await pool.pool.end();
    }
  });
});

describe("a NEWER fictional revision with DIFFERENT activity links (runs last: it changes the current publication)", () => {
  it("old DONE exposures stay those of their pinned revision; a catch-up counts its ORIGINAL source; new sessions use the new links", async () => {
    const k = await kid("Statistique-Philippine");
    // Catch-up: slot 1 of the 10-21 lesson replaced by activity 2 of 10-13 (TK-PS-MTH-QTY-03).
    const s1 = await start(w.ownerA, k, "2026-10-21");
    await done(w.ownerA, s1, 1, "2026-10-21", { date: "2026-10-13", i: 2 });
    await done(w.ownerA, s1, 2, "2026-10-21");
    const before = await stats(w.ownerA, k);
    expect(ids(before.competencies.introduced)).toEqual(["TK-PS-MTH-MOT-02", "TK-PS-MTH-QTY-03"]);
    expect(before.competencies.introduced.find((c) => c.competencyId === "TK-PS-MTH-QTY-03")!.firstExposure).toMatchObject({
      activityIndex: 1,
      lessonActivityIndex: 2,
      lessonDate: "2026-10-13",
      catchUp: true,
      lessonRevisionId: w.seed.lessonRevisionIds["PS:2026-10-13"],
    });
    // Revision 2 of 10-21 (still the exact matrix tags): activities 1 and 2 swap their links.
    const base = FICTIONAL_LESSONS.find((l) => l.level === "PS" && l.date === "2026-10-21")!;
    const relinked: LessonContent = structuredClone(base);
    relinked.title = `${base.title} (liens révisés)`;
    [relinked.activities[0]!.competencies, relinked.activities[1]!.competencies] = [base.activities[1]!.competencies, base.activities[0]!.competencies];
    const r2 = await seedFictionalLessons(w.t.fixtureUrl, { lessons: [relinked] });
    const rev2 = r2.lessonRevisionIds["PS:2026-10-21"]!;
    expect(rev2).not.toBe(w.seed.lessonRevisionIds["PS:2026-10-21"]);
    expect(await fx(w.t, "select activity_index as i, competency_id as c from lesson_activity_competency where lesson_revision_id = $1 and activity_index = 1", [rev2])).toEqual([{ i: 1, c: "TK-PS-MTH-MOT-02" }]);
    // The old session is unchanged.
    expect(await stats(w.ownerA, k)).toEqual(before);
    // A new child's session pins revision 2: slot 1 now serves TK-PS-MTH-MOT-02 only.
    const k2 = await kid("Statistique-Quitterie");
    const s2 = await start(w.ownerA, k2, "2026-10-21");
    await done(w.ownerA, s2, 1, "2026-10-21");
    const st2 = await stats(w.ownerA, k2);
    expect(ids(st2.competencies.introduced)).toEqual(["TK-PS-MTH-MOT-02"]);
    expect(st2.competencies.introduced[0]!.firstExposure.lessonRevisionId).toBe(rev2);
  });

  it("C4-PINNED-REPLACEMENT-UI: a session's catch-up source is its PINNED revision, even after the source lesson's publication moves", async () => {
    // Every fictional lesson current again (a full newer package revision), then the flow.
    const full = await seedFictionalLessons(w.t.fixtureUrl);
    const pinned = full.lessonRevisionIds["PS:2026-10-13"]!;
    const k = await kid("Statistique-Rattrapage-Epingle");
    const s = await start(w.ownerA, k, "2026-10-23");
    await done(w.ownerA, s, 1, "2026-10-23", { date: "2026-10-13", i: 2 });
    // (Started before the next package revision, which publishes only its own lesson.)
    const plain = await start(w.ownerA, await kid("Statistique-Sans-Rattrapage"), "2026-10-23");
    const original = FICTIONAL_LESSONS.find((l) => l.level === "PS" && l.date === "2026-10-13")!;
    // A newer 10-13 revision renames the source activity: the recorded block keeps the old one.
    const renamed: LessonContent = structuredClone(original);
    renamed.title = `${original.title} (révisée)`;
    renamed.activities[1]!.title = "Activité renommée après coup";
    const r3 = await seedFictionalLessons(w.t.fixtureUrl, { lessons: [renamed] });
    expect(r3.lessonRevisionIds["PS:2026-10-13"]).not.toBe(pinned);
    const detail = await body<{ events: { kind: string; activityIndex: number | null; catchUp: { lessonRevisionId: string; activityIndex: number } | null }[]; catchUpSources: { lessonRevisionId: string; date: string; content: LessonContent }[] }>(await api.session(w.ownerA, s));
    const e = detail.events.find((x) => x.kind === "activity_done" && x.activityIndex === 1)!;
    expect(e.catchUp).toMatchObject({ lessonRevisionId: pinned, activityIndex: 2 });
    expect(detail.catchUpSources).toHaveLength(1);
    expect(detail.catchUpSources[0]).toMatchObject({ lessonRevisionId: pinned, date: "2026-10-13" });
    expect(detail.catchUpSources[0]!.content.activities[1]!.title).toBe(original.activities[1]!.title);
    // The current publication of 10-13 is the renamed one (what a naive lookup would show).
    const current = await body<{ lessonRevisionId: string; content: LessonContent }>(await api.lesson(w.ownerA, "PS", "2026-10-13"));
    expect(current.lessonRevisionId).toBe(r3.lessonRevisionIds["PS:2026-10-13"]);
    expect(current.content.activities[1]!.title).toBe("Activité renommée après coup");
    // A session without any catch-up has no source.
    expect((await body<{ catchUpSources: unknown[] }>(await api.session(w.ownerA, plain))).catchUpSources).toEqual([]);
  });
});
