/**
 * Phase 3C.4 learning client rules (C4-UNSHAPED-MUTATION-SUCCESS,
 * C4-UNKNOWN-OBSERVATION-KEY-DISCARD, C4-HISTORY-SILENT-GUARD-COMPLETION), over a REAL local
 * HTTP server (node:http on 127.0.0.1, real fetch transport):
 * - a learning success counts only with a body of the expected RUNTIME shape: 204, {}, a wrong
 *   shape, malformed or truncated JSON are an unknown outcome, never a success;
 * - a refusal is definitive only as a known 4xx problem whose status agrees; an unreadable or
 *   unknown problem is unknown, so it never releases the intent;
 * - a frozen intent re-sends the SAME key, path and body (whatever the caller passes later)
 *   until a definitive answer, then the next intent gets a new key;
 * - the history page loop: complete only when every rule holds; cursor loops, empty pages
 *   with a cursor, changed totals, duplicates and count mismatches are reported, never
 *   claimed complete;
 * - the response and history row shapes accept genuine DTOs (a 280-code-point astral note
 *   included) and reject wrong ones (281 code points, bad dates, unknown values);
 * - instants (C4-RUNTIME-INVALID-INSTANT): valid UTC/offset/microsecond forms accepted and
 *   formatted, impossible ones (year 0000, month 13, 30 February, hour 25, minute 60, bad
 *   offsets) rejected in every row and answer field before any formatter.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliverIntent, FrozenIntents, type Pending } from "@/components/learning/intent";
import { collectPages, type Page } from "@/components/learning/usePagedHistory";
import {
  eventRecordedShape,
  learningProblemShape,
  observationPageShape,
  observationRecordedShape,
  observationViewShape,
  sessionClosedShape,
  sessionPageShape,
  sessionResumedShape,
  sessionStartedShape,
} from "@/shared/contracts/learning-responses";
import { instantFr, kinshasaDay } from "@/shared/format-fr";

const IDS = {
  child: "0b6c3f9e-4a8d-4a57-9c3e-6f1d2a3b4c5d",
  session: "1c7d4a0f-5b9e-4b68-8d4f-7a2e3b4c5d6e",
  event: "2d8e5b1a-6cae-4c79-9e5a-8b3f4c5d6e7f",
  obs: "3e9f6c2b-7dbf-4d8a-af6b-9c4a5d6e7f80",
  obs2: "4fa07d3c-8ec0-4e9b-b07c-ad5b6e7f8091",
  enrollment: "5ab18e4d-9fd1-4fac-81a8-be6c7f8091a2",
  lesson: "6bc29f5e-a0e2-40bd-92b9-cf7d8091a2b3",
};

const started = { sessionId: IDS.session, childId: IDS.child, status: "in_progress", version: 1, plannedLesson: { level: "PS", date: "2026-10-23" }, startedOn: "2026-10-23", usedInsteadOf: null, contentOrigin: "fictional_fixture" };
const recorded = {
  observationId: IDS.obs,
  childId: IDS.child,
  competencyId: "TK-PS-TSP-EXS-04",
  curriculumRevisionId: "TK-CUR-2026-2027-R1",
  observedOn: "2026-10-23",
  recordedAt: "2026-10-27T10:00:00.123Z",
  supersedesObservationId: null,
};
/** 280 code points, each an astral blue square (2 UTF-16 code units): 560 code units. */
const ASTRAL_280 = "\u{1F7E6}".repeat(280);

let server: http.Server;
let base = "";
const seen: { key: string | undefined; body: string; path: string }[] = [];
type Reply = { status: number; body?: string; type?: string };
let replies: Reply[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => {
      seen.push({ key: req.headers["idempotency-key"] as string | undefined, body, path: req.url ?? "" });
      const r = replies.shift() ?? { status: 500 };
      if (r.body === undefined) {
        res.writeHead(r.status);
        res.end();
        return;
      }
      res.writeHead(r.status, { "Content-Type": r.type ?? "application/json" });
      res.end(r.body);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
});

const pending = (body: unknown = { a: 1 }): Pending => ({ key: "k-1", path: `${base}/api/v1/children/x/observations`, body: JSON.stringify(body) });
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) => JSON.stringify({ type: "https://teka.invalid/problems/x", title: "x", status, code, ...extra });

describe("deliverIntent: only validated answers are definitive", () => {
  it.each<[string, Reply, string]>([
    ["201 with the expected shape", { status: 201, body: JSON.stringify(recorded) }, "ok"],
    ["200 semantic replay (replayed: true)", { status: 200, body: JSON.stringify({ ...recorded, replayed: true }) }, "ok"],
    ["201 with an empty JSON object", { status: 201, body: "{}" }, "uncertain"],
    ["201 with a wrong shape (id missing)", { status: 201, body: JSON.stringify({ ...recorded, observationId: undefined }) }, "uncertain"],
    ["201 with a wrong date", { status: 201, body: JSON.stringify({ ...recorded, observedOn: "2026-02-30" }) }, "uncertain"],
    ["201 malformed JSON", { status: 201, body: '{"observationId":' }, "uncertain"],
    ["201 JSON null", { status: 201, body: "null" }, "uncertain"],
    ["201 empty body", { status: 201, body: "" }, "uncertain"],
    ["204 no content", { status: 204 }, "uncertain"],
    ["500 with a problem", { status: 500, body: problem(500, "internal_error") }, "uncertain"],
    ["502 gateway page", { status: 502, body: "<html>bad gateway</html>", type: "text/html" }, "uncertain"],
    ["409 empty object", { status: 409, body: "{}" }, "uncertain"],
    ["409 unknown code", { status: 409, body: problem(409, "something_else") }, "uncertain"],
    ["422 problem whose status disagrees", { status: 422, body: problem(409, "all_not_observed") }, "uncertain"],
    ["409 malformed problem", { status: 409, body: '{"code":' }, "uncertain"],
    ["422 known problem", { status: 422, body: problem(422, "all_not_observed") }, "refused"],
    ["409 known conflict with its session", { status: 409, body: problem(409, "day_already_bound", { existingSessionId: IDS.session }) }, "refused"],
    ["401 unauthenticated", { status: 401, body: problem(401, "unauthenticated") }, "expired"],
  ])("%s", async (_t, reply, kind) => {
    replies = [reply];
    const r = await deliverIntent(pending(), observationRecordedShape);
    expect(r.kind).toBe(kind);
  });

  it("a network failure is uncertain", async () => {
    const r = await deliverIntent({ key: "k", path: "http://127.0.0.1:9/nothing", body: "{}" }, observationRecordedShape);
    expect(r.kind).toBe("uncertain");
  });
});

describe("FrozenIntents: same key, path and body until a definitive answer", () => {
  it("retries after unknown outcomes re-send the FROZEN request, whatever the caller passes; a definitive answer releases it", async () => {
    seen.length = 0;
    const intents = new FrozenIntents();
    const path = `${base}/api/v1/children/${IDS.child}/observations`;
    replies = [{ status: 201, body: "{}" }, { status: 204 }, { status: 200, body: JSON.stringify({ ...recorded, replayed: true }) }];
    expect((await intents.send("obs", path, { note: "première" }, observationRecordedShape)).kind).toBe("uncertain");
    expect(intents.unknown("obs")).toBe(true);
    // The fields changed in the meantime: the retry still sends the original body under the original key.
    expect((await intents.send("obs", `${base}/autre`, { note: "modifiée" }, observationRecordedShape)).kind).toBe("uncertain");
    expect((await intents.send("obs", path, { note: "encore modifiée" }, observationRecordedShape)).kind).toBe("ok");
    expect(intents.unknown("obs")).toBe(false);
    expect(seen).toHaveLength(3);
    expect(new Set(seen.map((s) => s.key)).size).toBe(1);
    expect(new Set(seen.map((s) => s.body))).toEqual(new Set([JSON.stringify({ note: "première" })]));
    expect(new Set(seen.map((s) => s.path))).toEqual(new Set([`/api/v1/children/${IDS.child}/observations`]));
    // The next intent gets a NEW key.
    replies = [{ status: 201, body: JSON.stringify(recorded) }];
    await intents.send("obs", path, { note: "suivante" }, observationRecordedShape);
    expect(seen[3]!.key).not.toBe(seen[0]!.key);
    expect(seen[3]!.body).toBe(JSON.stringify({ note: "suivante" }));
  });

  it("an unreadable refusal keeps the key; a readable refusal releases it; ids never share keys", async () => {
    seen.length = 0;
    const intents = new FrozenIntents();
    replies = [{ status: 409, body: "{}" }, { status: 409, body: problem(409, "version_conflict", { currentVersion: 3 }) }, { status: 201, body: JSON.stringify(started) }];
    expect((await intents.send("close", `${base}/c`, { v: 1 }, sessionClosedShape)).kind).toBe("uncertain");
    expect((await intents.send("close", `${base}/c`, { v: 2 }, sessionClosedShape)).kind).toBe("refused");
    expect(seen[0]!.key).toBe(seen[1]!.key);
    expect(seen[1]!.body).toBe(JSON.stringify({ v: 1 }));
    expect(intents.unknown("close")).toBe(false);
    await intents.send("start", `${base}/s`, {}, sessionStartedShape);
    expect(seen[2]!.key).not.toBe(seen[0]!.key);
  });
});

describe("collectPages: never claims a history complete when it is not", () => {
  type Row = { id: string };
  const rows = (from: number, n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}` }));
  const run = (pages: (Page<Row> | "error")[]) => {
    const asked: (string | null)[] = [];
    let i = 0;
    return {
      asked,
      result: collectPages<Row>((c) => {
        asked.push(c);
        return Promise.resolve(pages[Math.min(i++, pages.length - 1)]!);
      }, (r) => r.id),
    };
  };

  it("complete: every page, cursors passed back exactly, rows add up", async () => {
    const r = run([
      { items: rows(0, 50), nextCursor: "c1+/=", totalRecords: 120 },
      { items: rows(50, 50), nextCursor: "c2", totalRecords: 120 },
      { items: rows(100, 20), nextCursor: null, totalRecords: 120 },
    ]);
    const out = await r.result;
    expect(out).toMatchObject({ kind: "ok", total: 120, incomplete: null });
    expect(out.kind === "ok" && out.items.length).toBe(120);
    expect(r.asked).toEqual([null, "c1+/=", "c2"]);
  });
  it.each<[string, Page<Row>[], string]>([
    ["a repeated cursor", [{ items: rows(0, 50), nextCursor: "c1", totalRecords: 200 }, { items: rows(50, 50), nextCursor: "c1", totalRecords: 200 }], "cursor_loop"],
    ["an empty page that still has a cursor", [{ items: [], nextCursor: "c1", totalRecords: 3 }], "cursor_loop"],
    ["a total that changed between pages", [{ items: rows(0, 50), nextCursor: "c1", totalRecords: 60 }, { items: rows(50, 11), nextCursor: null, totalRecords: 61 }], "changed"],
    ["a duplicated row", [{ items: rows(0, 50), nextCursor: "c1", totalRecords: 60 }, { items: rows(49, 11), nextCursor: null, totalRecords: 60 }], "duplicate"],
    ["fewer rows than announced", [{ items: rows(0, 10), nextCursor: null, totalRecords: 11 }], "count_mismatch"],
  ])("%s is reported as incomplete", async (_t, pages, reason) => {
    expect(await run(pages).result).toMatchObject({ kind: "ok", incomplete: reason });
  });
  it("more pages than the total allows stops at the bound (no endless loop)", async () => {
    let n = 0;
    const out = await collectPages<Row>(() => Promise.resolve({ items: rows(n++ * 50, 50), nextCursor: `c${n}`, totalRecords: 100 }), (r) => r.id);
    expect(out).toMatchObject({ kind: "ok", incomplete: "page_bound" });
    expect(n).toBe(4); // ceil(100 / 50) + 2
  });
  it("an error page is an error, never a partial success", async () => {
    expect(await run([{ items: rows(0, 50), nextCursor: "c1", totalRecords: 80 }, "error"]).result).toEqual({ kind: "error" });
  });
});

/** A genuine history row (280 astral code points note, replaced by a later correction). */
const validView = () => ({
    observationId: IDS.obs,
    competencyId: "TK-GS-LNG-PHM-02",
    curriculumRevisionId: "TK-CUR-2026-2027-R1",
    competencyLevel: "GS",
    objectiveFr: "Trouver des mots qui riment",
    domain: "LNG",
    guards: { language: true, context: false },
    kind: "spontaneous",
    sessionId: null,
    observedOn: "2026-10-22",
    recordedAt: "2026-10-27T10:00:00.123Z",
    concept: "developing",
    comprehension: "not_observed",
    production: "words",
    help: "prompted",
    evidenceScope: "home",
    note: ASTRAL_280,
    supersedes: null,
    supersededBy: { supersededByObservationId: IDS.obs2, observedOn: "2026-10-23", recordedAt: "2026-10-27T11:00:00.000Z" },
    current: false,
});

describe("runtime shapes accept genuine DTOs and reject wrong ones", () => {
  const view = validView();
  it("a 280-code-point astral note (560 UTF-16 units) is valid history; 281 code points is not", () => {
    expect(ASTRAL_280.length).toBe(560);
    expect(observationViewShape.safeParse(view).success).toBe(true);
    expect(observationViewShape.safeParse({ ...view, note: `${ASTRAL_280}x` }).success).toBe(false);
    expect(observationViewShape.safeParse({ ...view, note: "Une note\nsur deux lignes, « guillemets » et 100 %" }).success).toBe(true);
  });
  it.each<[string, Record<string, unknown>]>([
    ["an unknown dimension value", { concept: "mastered" }],
    ["an impossible date", { observedOn: "2026-13-01" }],
    ["year zero", { observedOn: "0000-01-01" }],
    ["a bare id instead of a uuid", { observationId: "42" }],
    ["a missing correction link field", { supersededBy: { observedOn: "2026-10-23" } }],
  ])("rejects a row with %s", (_t, patch) => {
    expect(observationViewShape.safeParse({ ...view, ...patch }).success).toBe(false);
  });
  it("pages: rows validated one by one", () => {
    expect(observationPageShape.safeParse({ childId: IDS.child, observations: [view], nextCursor: null, totalRecords: 1 }).success).toBe(true);
    expect(observationPageShape.safeParse({ childId: IDS.child, observations: [view, { observationId: IDS.obs2 }], nextCursor: null, totalRecords: 2 }).success).toBe(false);
    const summary = {
      sessionId: IDS.session,
      enrollmentId: IDS.enrollment,
      level: "PS",
      plannedDate: "2026-10-23",
      startedOn: "2026-10-23",
      usedInsteadOf: null,
      status: "completed",
      version: 6,
      contentOrigin: "fictional_fixture",
      actualDates: ["2026-10-23"],
      done: [1, 2, 3, 4],
      skipped: [],
      closedOn: "2026-10-23",
      selfReportedMinutes: null,
      activityCount: 4,
      lessonTitle: "[FICTIF] Le livre à l’endroit",
      lessonRevisionId: IDS.lesson,
      ingestedFrom: "2026-10-27T10:00:00.000Z",
      ingestedTo: "2026-10-27T10:30:00.000Z",
    };
    expect(sessionPageShape.safeParse({ childId: IDS.child, sessions: [summary], nextCursor: "abc", totalRecords: 51 }).success).toBe(true);
    expect(sessionPageShape.safeParse({ childId: IDS.child, sessions: [{ ...summary, done: [5] }], nextCursor: null, totalRecords: 1 }).success).toBe(false);
    expect(sessionPageShape.safeParse({ childId: IDS.child, sessions: [{ ...summary, selfReportedMinutes: 0 }], nextCursor: null, totalRecords: 1 }).success).toBe(false);
  });
  it("mutation answers", () => {
    expect(sessionStartedShape.safeParse(started).success).toBe(true);
    expect(sessionStartedShape.safeParse({ ...started, sessionId: undefined }).success).toBe(false);
    expect(eventRecordedShape.safeParse({ eventId: IDS.event, sessionId: IDS.session, kind: "activity_done", actualDate: "2026-10-23", ingestedAt: "2026-10-27T10:00:00.123456Z", sessionStatus: "in_progress", version: 2 }).success).toBe(true);
    expect(sessionResumedShape.safeParse({ sessionId: IDS.session, status: "in_progress", version: 4, boundDates: ["2026-10-22", "2026-10-23"] }).success).toBe(true);
    expect(sessionClosedShape.safeParse({ sessionId: IDS.session, status: "ended_partial", version: 5, closedOn: "2026-10-23", observationsCreated: 0 }).success).toBe(true);
    expect(sessionClosedShape.safeParse({ sessionId: IDS.session, status: "ended_partial", version: 5, closedOn: "2026-10-23", observationsCreated: 1 }).success).toBe(false);
    expect(learningProblemShape.safeParse({ status: 409, code: "correction_target_already_superseded" }).success).toBe(true);
    expect(learningProblemShape.safeParse({ status: 503, code: "internal_error" }).success).toBe(false);
  });
});

/**
 * C4-RUNTIME-INVALID-INSTANT: an instant is checked as a real RFC 3339 instant (calendar day,
 * year 0001-9999, time and offset in range) BEFORE the shared formatter can see it; every
 * accepted value formats without throwing and keeps its meaning (the offset is honoured).
 */
describe("instants of learning answers: real calendar, time and offset", () => {
  const VALID: [string, string][] = [
    ["API UTC milliseconds", "2026-10-27T10:00:00.123Z"],
    ["UTC without fraction", "2026-10-27T10:00:00Z"],
    ["UTC microseconds", "2026-10-27T10:00:00.123456Z"],
    ["positive offset", "2026-10-27T11:00:00+01:00"],
    ["negative offset with minutes", "2026-10-27T04:30:00.5-05:30"],
    ["leap day", "2028-02-29T23:59:59.999999Z"],
    ["first PostgreSQL year", "0001-01-01T00:00:00Z"],
    ["last year", "9999-12-31T23:59:59.999999Z"],
  ];
  const INVALID: [string, string][] = [
    ["year 0000", "0000-01-01T12:00:00.000Z"],
    ["month 13", "2026-13-01T12:00:00.000Z"],
    ["month 00", "2026-00-10T12:00:00.000Z"],
    ["30 February", "2026-02-30T12:00:00.000Z"],
    ["29 February of a common year", "2026-02-29T12:00:00.000Z"],
    ["hour 24", "2026-10-27T24:00:00.000Z"],
    ["hour 25", "2026-10-27T25:00:00.000Z"],
    ["minute 60", "2026-10-27T10:60:00.000Z"],
    ["second 60", "2026-10-27T10:00:60.000Z"],
    ["offset hour 24", "2026-10-27T10:00:00+24:00"],
    ["offset minute 60", "2026-10-27T10:00:00+01:60"],
    ["offset without colon", "2026-10-27T10:00:00+0100"],
    ["no zone", "2026-10-27T10:00:00.000"],
    ["seven fractional digits", "2026-10-27T10:00:00.1234567Z"],
    ["a date only", "2026-10-27"],
  ];
  const instantFields = (t: string) => ({
    view: [
      { ...validView(), recordedAt: t },
      { ...validView(), supersedes: { supersedesObservationId: IDS.obs2, observedOn: "2026-10-21", recordedAt: t } },
      { ...validView(), supersededBy: { supersededByObservationId: IDS.obs2, observedOn: "2026-10-23", recordedAt: t } },
    ],
    recorded: { ...recorded, recordedAt: t },
    event: { eventId: IDS.event, sessionId: IDS.session, kind: "activity_done", actualDate: "2026-10-23", ingestedAt: t, sessionStatus: "in_progress", version: 2 },
  });

  it.each(VALID)("accepts %s in every instant field, formats it without throwing", (_t, value) => {
    const f = instantFields(value);
    for (const v of f.view) expect(observationViewShape.safeParse(v).success).toBe(true);
    expect(observationRecordedShape.safeParse(f.recorded).success).toBe(true);
    expect(eventRecordedShape.safeParse(f.event).success).toBe(true);
    expect(() => instantFr(value)).not.toThrow();
    expect(() => kinshasaDay(value)).not.toThrow();
  });

  it.each(INVALID)("rejects %s in every instant field (history row and mutation answers)", (_t, value) => {
    const f = instantFields(value);
    for (const v of f.view) expect(observationViewShape.safeParse(v).success).toBe(false);
    expect(observationRecordedShape.safeParse(f.recorded).success).toBe(false);
    expect(eventRecordedShape.safeParse(f.event).success).toBe(false);
  });

  it("the offset keeps its meaning: the same Kinshasa minute whatever the written form", () => {
    expect(instantFr("2026-10-27T10:00:00.123Z")).toBe(instantFr("2026-10-27T11:00:00+01:00"));
    expect(instantFr("2026-10-27T10:00:00.123456Z")).toContain("27 octobre 2026");
    expect(instantFr("2026-10-27T10:00:00.123456Z")).toContain("11:00");
    expect(kinshasaDay("2026-10-27T23:30:00Z")).toBe("2026-10-28");
  });

  it("a 280-astral-code-point note row with a valid microsecond instant stays valid history", () => {
    expect(observationViewShape.safeParse({ ...validView(), recordedAt: "2026-10-27T10:00:00.654321Z" }).success).toBe(true);
  });

  it("a 201 whose recordedAt is impossible is an unknown outcome: the SAME frozen intent is re-sent", async () => {
    seen.length = 0;
    const intents = new FrozenIntents();
    const path = `${base}/api/v1/children/${IDS.child}/observations`;
    replies = [{ status: 201, body: JSON.stringify({ ...recorded, recordedAt: "2026-13-01T10:00:00.000Z" }) }, { status: 200, body: JSON.stringify({ ...recorded, replayed: true }) }];
    expect((await intents.send("obs", path, { note: "d’origine" }, observationRecordedShape)).kind).toBe("uncertain");
    expect(intents.unknown("obs")).toBe(true);
    expect((await intents.send("obs", path, { note: "modifiée" }, observationRecordedShape)).kind).toBe("ok");
    expect(seen).toHaveLength(2);
    expect(seen[1]!.key).toBe(seen[0]!.key);
    expect(seen[1]!.body).toBe(JSON.stringify({ note: "d’origine" }));
  });
});
