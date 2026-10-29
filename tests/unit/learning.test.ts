/**
 * Phase 3C.2 learning, pure parts: the lesson document contract and its cross-field rules
 * (DAILY_LESSON_SPECIFICATION), the fictional fixtures, the strict request bodies, the
 * refusal mapper, and the PRIVACY MAPPING of every actual learning response shape to the
 * private registry (scripts/e2e/redaction.ts privateJsonValues): every private session,
 * event, child and enrollment id - including those of problem bodies - is registered, while
 * public content ids (lesson revision) are not (R10, Root privacy gate bound 3).
 */
import { describe, expect, it } from "vitest";
import { learningAbort } from "@/server/learning/http";
import { LearningRefusal } from "@/server/services/learning";
import { completeSessionBody, recordEventBody, startSessionBody, type CalendarView, type EventRecorded, type SessionDetail, type SessionList, type SessionStarted, type TodayView } from "@/shared/contracts/learning";
import { lessonContent, validateLesson, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
import { privateJsonValues } from "../../scripts/e2e/redaction";
import { FICTIONAL_LESSONS, revisedCopy } from "../fixtures/learning/lessons";

/** The slot tags a fixture claims (its competencyLinks), for the pure rules only; the real tags are checked on PostgreSQL. */
function claimedTags(l: LessonContent): SlotTag[] {
  const bridges = new Set(l.competencyLinks.readinessChecks.map((r) => r.competencyId));
  return (["focus", "review", "observe"] as const).flatMap((kind) => l.competencyLinks[kind].map((competencyId) => ({ kind, competencyId, readinessCheck: kind === "review" && bridges.has(competencyId) })));
}

describe("fictional fixtures and the lesson contract", () => {
  it("six fixtures (3 PS, 3 GS) parse strictly and satisfy every cross-field rule; all are labelled fictional", () => {
    expect(FICTIONAL_LESSONS.map((l) => `${l.level}:${l.date}`)).toEqual(["PS:2026-10-13", "PS:2026-10-21", "PS:2026-10-23", "GS:2026-10-20", "GS:2026-10-21", "GS:2026-10-22"]);
    for (const l of FICTIONAL_LESSONS) {
      expect(lessonContent.safeParse(l).success).toBe(true);
      expect([l.lessonId, validateLesson(l, claimedTags(l))]).toEqual([l.lessonId, []]);
      expect(l.title.startsWith("[FICTIF] ")).toBe(true);
      expect(l.contentOrigin).toBe("fictional_fixture");
      expect(l.englishParentBridge?.flagged).toBe(true);
    }
  });

  it("PS: adult guidance 10-15 min including rituals and story, inside a nominal 45 min; GS optional Block 4 replaces time", () => {
    const ps = FICTIONAL_LESSONS.find((l) => l.level === "PS")!;
    const guided = ps.segments.filter((s) => s.adultGuided).reduce((s, x) => s + x.minutes, 0) + ps.activities.filter((a) => a.adultGuided).reduce((s, a) => s + a.minutes, 0);
    expect(guided).toBe(13);
    const total = (l: LessonContent) => l.segments.reduce((s, x) => s + x.minutes, 0) + l.activities.reduce((s, a) => s + a.minutes, 0);
    for (const l of FICTIONAL_LESSONS) expect([l.lessonId, total(l)]).toEqual([l.lessonId, 45]);
    const gs4 = FICTIONAL_LESSONS.find((l) => l.level === "GS" && l.activities.length === 4)!;
    expect(gs4.activities[3]).toMatchObject({ optional: true, minutes: 5 });
    expect(gs4.activities.reduce((s, a) => s + a.minutes, 0)).toBe(28);
  });

  it("refuses: too much PS guidance, an unlabelled fixture, a required GS Block 4, a missing tag, an extra activity link, a stacked budget", () => {
    const ps = structuredClone<LessonContent>(FICTIONAL_LESSONS[1]!);
    ps.activities[3]!.minutes = 4;
    ps.activities[1]!.minutes = 4;
    ps.segments[0]!.minutes = 6;
    expect(validateLesson(ps, claimedTags(ps))).toEqual(expect.arrayContaining(["ps_guided_time_10_15", "nominal_budget_not_about_45"]));
    const unlabelled = { ...structuredClone(FICTIONAL_LESSONS[0]!), title: "Sans étiquette" } as LessonContent;
    expect(validateLesson(unlabelled, claimedTags(unlabelled))).toContain("fixture_title_label");
    const gs = structuredClone<LessonContent>(FICTIONAL_LESSONS[4]!);
    gs.activities[3]!.optional = false;
    expect(validateLesson(gs, claimedTags(gs))).toContain("gs_block4_optional_5_6");
    const missing = structuredClone<LessonContent>(FICTIONAL_LESSONS[2]!);
    expect(validateLesson(missing, [...claimedTags(missing), { kind: "observe", competencyId: "TK-PS-LNG-PHE-02", readinessCheck: false }])).toEqual(expect.arrayContaining(["matrix_links_not_exact", "matrix_tags_not_served_exactly"]));
    const extra = structuredClone<LessonContent>(FICTIONAL_LESSONS[2]!);
    extra.activities[0]!.competencies.push({ tagKind: "focus", competencyId: "TK-PS-ART-VOX-03" });
    expect(validateLesson(extra, claimedTags(extra))).toContain("matrix_tags_not_served_exactly");
    const canonicalWithLabel = { ...structuredClone(FICTIONAL_LESSONS[0]!), contentOrigin: "canonical" } as LessonContent;
    expect(validateLesson(canonicalWithLabel, claimedTags(canonicalWithLabel))).toContain("canonical_fixture_label");
    expect(lessonContent.safeParse({ ...FICTIONAL_LESSONS[0], extra: 1 }).success).toBe(false);
  });

  it("a revised copy is a different document of the same slot (newer revision tests)", () => {
    const r = revisedCopy(FICTIONAL_LESSONS[5]!, "révision 2");
    expect([r.level, r.date, r.title.endsWith("(révision 2)")]).toEqual(["GS", "2026-10-22", true]);
    expect(validateLesson(r, claimedTags(r))).toEqual([]);
  });
});

describe("strict learning request bodies", () => {
  it("unknown fields, impossible dates, out-of-range minutes and slots are refused", () => {
    expect(startSessionBody.safeParse({ plannedLesson: { level: "PS", date: "2026-10-21" }, actualDate: "2026-10-23" }).success).toBe(true);
    expect(startSessionBody.safeParse({ plannedLesson: { level: "PS", date: "2026-02-30" }, actualDate: "2026-10-23" }).success).toBe(false);
    expect(startSessionBody.safeParse({ plannedLesson: { level: "MS", date: "2026-10-21" }, actualDate: "2026-10-23" }).success).toBe(false);
    expect(startSessionBody.safeParse({ plannedLesson: { level: "PS", date: "2026-10-21" }, actualDate: "2026-10-23", childId: "x" }).success).toBe(false);
    expect(recordEventBody.safeParse({ kind: "activity_done", activityIndex: 5, actualDate: "2026-10-23" }).success).toBe(false);
    expect(recordEventBody.safeParse({ kind: "session_closed", actualDate: "2026-10-23" }).success).toBe(false);
    expect(recordEventBody.safeParse({ kind: "activity_done", activityIndex: 1, actualDate: "2026-10-23", ingestedAt: "2026-10-23T00:00:00Z" }).success).toBe(false);
    for (const m of [0, 181, 1.5]) {
      const r = completeSessionBody.safeParse({ actualDate: "2026-10-23", selfReportedMinutes: m, expectedVersion: 2 });
      expect([m, r.success, r.error?.issues[0]?.message]).toEqual([m, false, "minutes_range"]);
    }
    expect(completeSessionBody.safeParse({ actualDate: "2026-10-23", selfReportedMinutes: null, expectedVersion: 2 }).success).toBe(true);
  });
});

describe("refusals thrown across the transaction boundary", () => {
  it("a LearningRefusal becomes its problem+json with the conflict ids; any other error is not mapped (500)", async () => {
    const r = learningAbort(new LearningRefusal(409, "day_already_bound", { existingSessionId: "11111111-1111-4111-8111-111111111111" }), "req_x")!;
    expect(r.status).toBe(409);
    expect(r.headers.get("content-type")).toContain("application/problem+json");
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(await r.json()).toMatchObject({ code: "day_already_bound", existingSessionId: "11111111-1111-4111-8111-111111111111", requestId: "req_x" });
    expect(learningAbort(new Error("boom"), "req_y")).toBeNull();
  });
});

describe("privacy mapping of the ACTUAL learning response shapes (R10)", () => {
  const ids = {
    child: "c1c1c1c1-0000-4000-8000-000000000001",
    session: "5e5e5e5e-0000-4000-8000-000000000002",
    other: "5e5e5e5e-0000-4000-8000-000000000003",
    event: "e7e7e7e7-0000-4000-8000-000000000004",
    enrollment: "ab0ab0ab-0000-4000-8000-000000000005",
    lesson: "1e551e55-0000-4000-8000-000000000006",
  };
  const started: SessionStarted = { sessionId: ids.session, childId: ids.child, status: "in_progress", version: 1, plannedLesson: { level: "PS", date: "2026-10-21" }, startedOn: "2026-10-23", usedInsteadOf: "2026-10-23", contentOrigin: "fictional_fixture" };
  const event: EventRecorded = { eventId: ids.event, sessionId: ids.session, kind: "activity_done", actualDate: "2026-10-23", ingestedAt: "2026-10-27T10:00:00.000Z", sessionStatus: "in_progress", version: 2 };
  const summary = {
    sessionId: ids.session,
    enrollmentId: ids.enrollment,
    level: "PS" as const,
    plannedDate: "2026-10-21",
    startedOn: "2026-10-23",
    usedInsteadOf: null,
    status: "paused" as const,
    version: 3,
    contentOrigin: "fictional_fixture" as const,
    actualDates: ["2026-10-23"],
    done: [1],
    skipped: [],
    closedOn: null,
    selfReportedMinutes: null,
    activityCount: 4,
    lessonTitle: "[FICTIF] Leçon",
    lessonRevisionId: ids.lesson,
    ingestedFrom: null,
    ingestedTo: null,
  };
  // Phase 3C.4 (R68): the keyset cursor of the session history is private (it carries an id).
  const cursor = "WyIyMDI2LTEwLTIzIiwiMjAyNi0xMC0yN1QxMDowMDowMC4xMjM0NTZaIiwiNWU1ZTVlNWUiXQ";
  const list: SessionList = { childId: ids.child, sessions: [summary], nextCursor: cursor, totalRecords: 51 };
  const detail: SessionDetail = {
    ...summary,
    childId: ids.child,
    lesson: { lessonRevisionId: ids.lesson, level: "PS", date: "2026-10-21", contentSha256: "a".repeat(64), contentOrigin: "fictional_fixture", fixtureNotice: "x", content: {}, illustrations: [] },
    events: [{ eventId: ids.event, kind: "activity_done", activityIndex: 1, actualDate: "2026-10-23", ingestedAt: "2026-10-27T10:00:00.000Z", catchUp: { lessonRevisionId: ids.lesson, plannedLesson: { level: "PS", date: "2026-10-13" }, activityIndex: 2 } }],
    // Phase 3C.4: the pinned catch-up source revision (public content, no private field).
    catchUpSources: [{ lessonRevisionId: ids.lesson, level: "PS", date: "2026-10-13", contentSha256: "b".repeat(64), contentOrigin: "fictional_fixture", fixtureNotice: "x", content: {}, illustrations: [] }],
  };
  const today: TodayView = {
    childId: ids.child,
    enrollmentId: ids.enrollment,
    date: "2026-10-23",
    timeZone: "Africa/Kinshasa",
    calendar: "eligible",
    plannedLesson: null,
    binding: { sessionId: ids.session, status: "in_progress" },
    canRecord: true,
    startable: false,
    reason: "day_already_bound",
    catchUp: [],
    openSessions: [{ sessionId: ids.other, plannedDate: "2026-10-21", status: "paused" }],
  };
  const calendar: CalendarView = { childId: ids.child, level: "PS", month: "2026-10", timeZone: "Africa/Kinshasa", days: [{ date: "2026-10-23", calendar: "eligible", legalHoliday: null, schoolBreak: null, availability: "available", contentOrigin: "fictional_fixture", binding: { sessionId: ids.session, status: "in_progress", startDay: true } }] };

  it.each([
    ["session started", started, [ids.session, ids.child]],
    ["event recorded", event, [ids.event, ids.session]],
    ["session list", list, [ids.child, ids.session, ids.enrollment, cursor]],
    ["session detail", detail, [ids.session, ids.enrollment, ids.child, ids.event]],
    ["today", today, [ids.child, ids.enrollment, ids.session, ids.other]],
    ["calendar", calendar, [ids.child, ids.session]],
    ["409 day_already_bound", { code: "day_already_bound", existingSessionId: ids.other }, [ids.other]],
    ["409 activity_slot_conflict", { code: "activity_slot_conflict", existingEventId: ids.event }, [ids.event]],
  ] as const)("%s: every private id is registered, public content ids are not", (_name, dto, expected) => {
    const got = new Set(privateJsonValues(dto));
    for (const id of expected) expect([id, got.has(id)]).toEqual([id, true]);
    expect(got.has(ids.lesson)).toBe(false);
  });
});
