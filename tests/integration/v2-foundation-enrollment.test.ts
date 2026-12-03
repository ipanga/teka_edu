/**
 * TEKA-V2-P02-C4: the owner's V2 enrollment through the REAL route handler
 * (src/app/api/v2/foundation/children/[childId]/enrollment/route.ts: gate, withActor, origin / JSON guard,
 * strict body, request-context transaction, service, RLS of migration 0024) on a disposable PostgreSQL
 * database migrated with the reviewed SQL (0024 included).
 *
 * Fixtures (all FICTIF, disposable database only):
 * - adults, households and V1 children are created through the real /api/v1 routes;
 * - caregiver memberships / grants and revocations: the labelled PRIVILEGED FIXTURE (helpers/scenario.ts);
 * - V2 catalog rows (releases, calendar profiles / versions, an extra inactive grade) and the runtime toggles:
 *   written AS teka_migrator through the reviewed migrator functions (create_draft_release / publish_release),
 *   exactly as an operator import would; no lesson, assignment or other content is created;
 * - ground truth (counts, V1 snapshots) is read through the superuser fixture handle, never for an authorisation
 *   assertion: every assertion of an answer runs as teka_app through the route.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as archiveRoute from "@/app/api/v1/children/[childId]/archive/route";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as scheduleRoute from "@/app/api/v2/foundation/children/[childId]/schedule/route";
import type { Actor } from "@/server/actor/actor";
import { resetEnvCacheForTests } from "@/server/config/env";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { inCtx, resetRateLimits, verifiedAdult } from "./helpers/flows";
import { fixtureCaregiver, fixtureExec, fixtureGrant } from "./helpers/scenario";
import { registeredApi } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;

type Adult = { cookie: string; actor: Actor };
let ownerA: Adult;
let ownerB: Adult;
let careRead: Adult;
let careRecord: Adult;
let careRevoked: Adult;
let hidA: string;
let hidB: string;

const YEAR = "2026-2027";
const RELEASE_A = "fx-v2-release-a";
const RELEASE_B = "fx-v2-release-b";
const RELEASE_DRAFT = "fx-v2-release-draft";

const P = <T>(v: T) => ({ params: Promise.resolve(v) });

function req(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if ((opts.body !== undefined || opts.raw !== undefined) && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + path, { method, headers, body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
}
const body = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

const api = registeredApi({
  enroll: (a: Adult | null, cid: string, b: unknown, headers: Record<string, string> = {}) =>
    enrollmentRoute.POST(req("POST", `/api/v2/foundation/children/${cid}/enrollment`, { cookie: a?.cookie, body: b, headers }), P({ childId: cid })),
  enrollRaw: (a: Adult, cid: string, raw: string, headers: Record<string, string> = {}) =>
    enrollmentRoute.POST(req("POST", `/api/v2/foundation/children/${cid}/enrollment`, { cookie: a.cookie, raw, headers }), P({ childId: cid })),
  schedule: (a: Adult, cid: string, date: string) =>
    scheduleRoute.GET(req("GET", `/api/v2/foundation/children/${cid}/schedule?date=${date}`, { cookie: a.cookie }), P({ childId: cid })),
  archive: (a: Adult, cid: string, v: number) => archiveRoute.POST(req("POST", `/api/v1/children/${cid}/archive`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ childId: cid })),
});

type EnrollBody = { gradeCode: string; academicYear: string; calendar: { profileId: string; versionNo: number }; startDate?: string | null; replaceEnrollmentId?: string };
const enrollBody = (gradeCode: string, extra: Partial<EnrollBody> = {}): EnrollBody => ({
  gradeCode,
  academicYear: YEAR,
  calendar: { profileId: "fx-calendar", versionNo: 1 },
  ...extra,
});

type Ok = {
  enrollment: string;
  enrollmentVersion: number;
  outcome: "created" | "replaced" | "unchanged";
  current: { id: string; childId: string; gradeCode: string; academicYearId: string; calendar: { profileId: string; versionNo: number; releaseId: string }; startDate: string | null; openedAt: string };
  replacedEnrollmentId: string | null;
};
type ProblemJson = { status: number; code: string; errors?: { field: string; code: string }[]; currentEnrollmentId?: string | null };

/** A fictional calendar configuration passing the V2 calendar contract (src/shared/contracts/v2/calendar.ts). */
function fictionalCalendar(id: string, version: number): Record<string, unknown> {
  return {
    schema: "teka-v2-calendar/1",
    id,
    version,
    jurisdiction: "CD",
    academicYear: YEAR,
    range: { start: "2026-09-01", end: "2027-07-02" },
    eligibleWeekdays: [1, 2, 3, 4, 5],
    defaultVacationPolicy: "recommend",
    jurisdictionTimeZones: ["Africa/Kinshasa"],
    provenance: { referenceTable: "content/v2/foundations/fixture-calendar.csv", note: "FICTIF : calendrier de test, aucune donnée réelle." },
    holidays: [],
    vacations: [],
  };
}

/** Runs statements AS teka_migrator (the operator role that seeds and publishes V2 content). */
async function asMigrator(fn: (c: pg.Client) => Promise<void>): Promise<void> {
  const c = new pg.Client({ connectionString: t.migratorUrl });
  await c.connect();
  try {
    await c.query("begin");
    await fn(c);
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

async function calendarVersion(c: pg.Client, profileId: string, versionNo: number, releaseId: string, settings: Record<string, unknown>): Promise<void> {
  await c.query(
    `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
     values ($1, $2, $3, $4, date '2026-09-01', date '2027-07-02', date '2026-09-01', $5::jsonb, public.teka_jsonb_sha256($5::jsonb))`,
    [profileId, versionNo, releaseId, YEAR, JSON.stringify(settings)],
  );
}

async function setToggles(v: { publishedRead: boolean; familyEnrollmentWrite: boolean }): Promise<void> {
  await asMigrator(async (c) => {
    await c.query("update teka_v2.runtime_toggle set published_read = $1, family_enrollment_write = $2 where id = 1", [v.publishedRead, v.familyEnrollmentWrite]);
  });
}

async function seedCatalog(): Promise<void> {
  await asMigrator(async (c) => {
    // An extra registry grade, then deactivated (out of scope for a family enrolment).
    await c.query("select teka_v2.ensure_grade('CP', 'Cours préparatoire', 40)");
    await c.query("update teka_v2.grade set active = false where code = 'CP'");
    for (const [id, label] of [
      ["fx-calendar", "FICTIF calendrier"],
      ["fx-old", "FICTIF calendrier remplacé"],
      ["fx-bad", "FICTIF calendrier illisible"],
      ["fx-draft", "FICTIF calendrier brouillon"],
    ] as const) {
      await c.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, $3)", [id, YEAR, label]);
    }
    // Release A: fx-calendar v1, fx-old v1, fx-bad v1 (settings outside the V2 calendar contract).
    await c.query("select teka_v2.create_draft_release($1, $2, $3)", [RELEASE_A, YEAR, "FICTIF version A"]);
    await calendarVersion(c, "fx-calendar", 1, RELEASE_A, fictionalCalendar("fx-calendar", 1));
    await calendarVersion(c, "fx-old", 1, RELEASE_A, fictionalCalendar("fx-old", 1));
    await calendarVersion(c, "fx-bad", 1, RELEASE_A, { schema: "fixture-not-a-calendar" });
    await c.query("select teka_v2.publish_release($1)", [RELEASE_A]);
    // Release B (now the published pointer of the year): fx-old v2 supersedes fx-old v1.
    await c.query("select teka_v2.create_draft_release($1, $2, $3)", [RELEASE_B, YEAR, "FICTIF version B"]);
    await calendarVersion(c, "fx-old", 2, RELEASE_B, fictionalCalendar("fx-old", 2));
    await c.query("select teka_v2.publish_release($1)", [RELEASE_B]);
    // A draft release that is never published.
    await c.query("select teka_v2.create_draft_release($1, $2, $3)", [RELEASE_DRAFT, YEAR, "FICTIF brouillon"]);
    await calendarVersion(c, "fx-draft", 1, RELEASE_DRAFT, fictionalCalendar("fx-draft", 1));
  });
}

/** PRIVILEGED FIXTURE: one active caregiver membership of household A per adult (created once, reused). */
const memberships = new Map<string, string>();
async function caregiverOfA(a: Adult): Promise<string> {
  let m = memberships.get(a.actor.userId);
  if (!m) {
    m = await fixtureCaregiver(t, hidA, a.actor.userId);
    memberships.set(a.actor.userId, m);
  }
  return m;
}

async function adult(label: string): Promise<Adult> {
  await resetRateLimits(h);
  return verifiedAdult(h, uniqueEmail(label));
}

async function withHousehold(label: string, name: string): Promise<{ a: Adult; hid: string }> {
  const a = await adult(label);
  const r = await householdsRoute.POST(req("POST", "/api/v1/households", { cookie: a.cookie, body: { displayName: name }, headers: { "idempotency-key": randomUUID() } }));
  expect(r.status).toBe(201);
  return { a, hid: (await body<{ id: string }>(r)).id };
}

/** A V1 child (real V1 route): profile + open V1 enrollment at `level`. */
async function v1Child(owner: Adult, hid: string, name: string, level: "PS" | "GS" = "PS"): Promise<string> {
  const r = await hhChildrenRoute.POST(
    req("POST", `/api/v1/households/${hid}/children`, {
      cookie: owner.cookie,
      body: { preferredName: name, level, academicYear: YEAR, startDate: null },
      headers: { "idempotency-key": randomUUID() },
    }),
    P({ householdId: hid }),
  );
  expect(r.status).toBe(201);
  return (await body<{ child: { id: string } }>(r)).child.id;
}

/** Ground truth (superuser fixture handle): every V2 row of a child, oldest first. */
async function v2Rows(cid: string): Promise<{ id: string; grade_code: string; closed_at: Date | null; created_by_user_id: string; household_id: string }[]> {
  const r = await fixtureExec(t, "select id::text as id, grade_code, closed_at, created_by_user_id::text as created_by_user_id, household_id::text as household_id from teka_v2.child_grade_enrollment where child_id = $1 order by opened_at", [cid]);
  return r.rows as { id: string; grade_code: string; closed_at: Date | null; created_by_user_id: string; household_id: string }[];
}

/** Ground truth: the V1 child row and its whole V1 enrollment history (must never change). */
async function v1Snapshot(cid: string): Promise<string> {
  const p = await fixtureExec(t, "select * from child_profile where id = $1", [cid]);
  const e = await fixtureExec(t, "select * from child_enrollment where child_id = $1 order by opened_at", [cid]);
  return JSON.stringify({ profile: p.rows, enrollments: e.rows });
}

const expectNoStore = (r: Response) => expect(r.headers.get("cache-control")).toContain("no-store");

async function expectProblem(r: Response, status: number, code: string, field?: { field: string; code: string }): Promise<ProblemJson> {
  expectNoStore(r);
  const b = await body<ProblemJson>(r);
  expect([r.status, b.code]).toEqual([status, code]);
  if (field) expect(b.errors).toEqual([field]);
  return b;
}

const savedEnv = {
  DATABASE_URL: process.env.DATABASE_URL,
  APP_ORIGIN: process.env.APP_ORIGIN,
  MAIL_FROM: process.env.MAIL_FROM,
  TEKA_ENV: process.env.TEKA_ENV,
  TEKA_V2_FOUNDATION: process.env.TEKA_V2_FOUNDATION,
};

beforeAll(async () => {
  t = await createTestDb("v2enroll");
  h = createHarness(t);
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  process.env.TEKA_ENV = "test";
  process.env.TEKA_V2_FOUNDATION = "fixture";
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];

  const a = await withHousehold("v2.owner.a", "Foyer A");
  const b = await withHousehold("v2.owner.b", "Foyer B");
  ownerA = a.a;
  hidA = a.hid;
  ownerB = b.a;
  hidB = b.hid;
  careRead = await adult("v2.care.read");
  careRecord = await adult("v2.care.record");
  careRevoked = await adult("v2.care.revoked");
  await seedCatalog();
});

afterAll(async () => {
  const g = globalThis as Record<symbol, { pool?: { end: () => Promise<void> } } | undefined>;
  await g[Symbol.for("teka.db")]?.pool?.end();
  delete g[Symbol.for("teka.db")];
  delete g[Symbol.for("teka.auth")];
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetEnvCacheForTests();
  await t?.drop();
});

beforeEach(async () => {
  await resetRateLimits(h);
  process.env.TEKA_V2_FOUNDATION = "fixture";
  await setToggles({ publishedRead: true, familyEnrollmentWrite: true });
});

describe("gate and DB toggles (default-off)", () => {
  it("gate off: the route is the 404 of an absent path, before any identity or database work; nothing is written", async () => {
    const cid = await v1Child(ownerA, hidA, "Lina");
    delete process.env.TEKA_V2_FOUNDATION;
    const r = await api.enroll(ownerA, cid, enrollBody("MS"));
    await expectProblem(r, 404, "not_found");
    expect(r.headers.get("set-cookie")).toBeNull();
    for (const m of ["GET", "PUT", "PATCH", "DELETE"] as const) await expectProblem(enrollmentRoute[m](), 404, "not_found");
    process.env.TEKA_V2_FOUNDATION = "fixture";
    const get = enrollmentRoute.GET();
    await expectProblem(get, 405, "method_not_allowed");
    expect(get.headers.get("allow")).toBe("POST");
    expect(await v2Rows(cid)).toEqual([]);
  });

  it("production is never enabled, whatever the flag", async () => {
    const cid = await v1Child(ownerA, hidA, "Pia");
    process.env.TEKA_ENV = "production";
    try {
      await expectProblem(await api.enroll(ownerA, cid, enrollBody("MS")), 404, "not_found");
    } finally {
      process.env.TEKA_ENV = "test";
    }
    expect(await v2Rows(cid)).toEqual([]);
  });

  it.each([
    ["family_enrollment_write off", { publishedRead: true, familyEnrollmentWrite: false }],
    ["published_read off", { publishedRead: false, familyEnrollmentWrite: true }],
    ["both off (migration default)", { publishedRead: false, familyEnrollmentWrite: false }],
  ])("DB gate %s: 404 v2_enrollment_unavailable for the owner, no success claimed, nothing written", async (_label, toggles) => {
    const cid = await v1Child(ownerA, hidA, "Noa");
    await setToggles(toggles);
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("MS")), 404, "not_found", { field: "enrollment", code: "v2_enrollment_unavailable" });
    expect(await v2Rows(cid)).toEqual([]);
    // Positive control on the same route once the toggles are back on.
    await setToggles({ publishedRead: true, familyEnrollmentWrite: true });
    expect((await api.enroll(ownerA, cid, enrollBody("MS"))).status).toBe(201);
  });
});

describe("owner creation (a V1 PS child placed in MS)", () => {
  it("creates one open V2 entry from a published calendar version; V1 profile, enrollment and history are unchanged", async () => {
    const cid = await v1Child(ownerA, hidA, "Mila", "PS");
    const before = await v1Snapshot(cid);
    const r = await api.enroll(ownerA, cid, enrollBody("MS", { startDate: "2026-11-16" }));
    expect(r.status).toBe(201);
    expectNoStore(r);
    const b = await body<Ok>(r);
    expect(b).toMatchObject({
      enrollment: "v2_child_enrollment",
      enrollmentVersion: 1,
      outcome: "created",
      replacedEnrollmentId: null,
      current: { childId: cid, gradeCode: "MS", academicYearId: YEAR, calendar: { profileId: "fx-calendar", versionNo: 1, releaseId: RELEASE_A }, startDate: "2026-11-16" },
    });
    expect(b.current.openedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(await v2Rows(cid)).toEqual([{ id: b.current.id, grade_code: "MS", closed_at: null, created_by_user_id: ownerA.actor.userId, household_id: hidA }]);
    expect(await v1Snapshot(cid)).toBe(before);
    // The V1 level stays PS: the legacy enrollment is not replaced.
    const v1 = await fixtureExec(t, "select level, closed_at from child_enrollment where child_id = $1", [cid]);
    expect(v1.rows).toEqual([{ level: "PS", closed_at: null }]);
    // The C2 lookup now reads the V2 sidecar (no lesson is created by an enrolment: no assignment).
    const s = await api.schedule(ownerA, cid, "2026-12-01");
    expect(s.status).toBe(200);
    expect(await body(s)).toMatchObject({ status: "no_assignment", enrollment: { source: "v2_enrollment", gradeCode: "MS" }, assignments: [] });
  });

  it("a retry of the same request is 200 unchanged with the same entry; a different request while one is open is 409 with the open id", async () => {
    const cid = await v1Child(ownerA, hidA, "Kito");
    const first = await body<Ok>(await api.enroll(ownerA, cid, enrollBody("MS")));
    const retry = await api.enroll(ownerA, cid, enrollBody("MS"));
    expect(retry.status).toBe(200);
    const rb = await body<Ok>(retry);
    expect([rb.outcome, rb.current.id, rb.current.openedAt]).toEqual(["unchanged", first.current.id, first.current.openedAt]);
    const other = await api.enroll(ownerA, cid, enrollBody("GS"));
    const p = await expectProblem(other, 409, "version_conflict", { field: "replaceEnrollmentId", code: "v2_enrollment_open" });
    expect(p.currentEnrollmentId).toBe(first.current.id);
    expect((await v2Rows(cid)).map((x) => [x.id, x.grade_code, x.closed_at])).toEqual([[first.current.id, "MS", null]]);
  });

  it("accepts every active registry grade (GS) and a null start date", async () => {
    const cid = await v1Child(ownerA, hidA, "Ama", "GS");
    const b = await body<Ok>(await api.enroll(ownerA, cid, enrollBody("GS", { startDate: null })));
    expect([b.outcome, b.current.gradeCode, b.current.startDate]).toEqual(["created", "GS", null]);
  });
});

describe("validation (422, nothing written)", () => {
  it.each([
    ["an inactive registry grade", enrollBody("CP"), "validation_failed", { field: "gradeCode", code: "grade_unavailable" }],
    ["an unknown grade", enrollBody("ZZ"), "validation_failed", { field: "gradeCode", code: "grade_unavailable" }],
    ["a draft calendar version", enrollBody("MS", { calendar: { profileId: "fx-draft", versionNo: 1 } }), "validation_failed", { field: "calendar", code: "calendar_unavailable" }],
    ["an unknown calendar version", enrollBody("MS", { calendar: { profileId: "fx-calendar", versionNo: 9 } }), "validation_failed", { field: "calendar", code: "calendar_unavailable" }],
    ["a superseded calendar version", enrollBody("MS", { calendar: { profileId: "fx-old", versionNo: 1 } }), "validation_failed", { field: "calendar", code: "calendar_superseded" }],
    ["calendar settings outside the V2 contract", enrollBody("MS", { calendar: { profileId: "fx-bad", versionNo: 1 } }), "validation_failed", { field: "calendar", code: "calendar_unavailable" }],
    ["another academic year than the calendar's", enrollBody("MS", { academicYear: "2027-2028" }), "validation_failed", { field: "academicYear", code: "academic_year_mismatch" }],
    ["a start date outside the academic year", enrollBody("MS", { startDate: "2027-08-02" }), "date_outside_year", { field: "startDate", code: "date_outside_year" }],
  ])("%s", async (_label, b, code, field) => {
    const cid = await v1Child(ownerA, hidA, "Zia");
    await expectProblem(await api.enroll(ownerA, cid, b), 422, code, field);
    expect(await v2Rows(cid)).toEqual([]);
  });

  it("the superseding version of the same profile is accepted (positive control)", async () => {
    const cid = await v1Child(ownerA, hidA, "Ola");
    const b = await body<Ok>(await api.enroll(ownerA, cid, enrollBody("MS", { calendar: { profileId: "fx-old", versionNo: 2 } })));
    expect(b.current.calendar).toEqual({ profileId: "fx-old", versionNo: 2, releaseId: RELEASE_B });
  });

  it.each([
    ["a lower-case grade code", { ...enrollBody("MS"), gradeCode: "ms" }, "validation_failed"],
    ["an unknown field (household id)", { ...enrollBody("MS"), householdId: randomUUID() }, "unknown_field"],
    ["a calendar database uuid instead of the stable id", { ...enrollBody("MS"), calendar: { id: randomUUID() } }, "unknown_field"],
    ["an invalid civil date", enrollBody("MS", { startDate: "2027-02-30" }), "validation_failed"],
    ["a malformed replaceEnrollmentId", enrollBody("MS", { replaceEnrollmentId: "nope" }), "validation_failed"],
  ])("strict body: %s", async (_label, b, code) => {
    const cid = await v1Child(ownerA, hidA, "Eli");
    await expectProblem(await api.enroll(ownerA, cid, b), 422, code);
    expect(await v2Rows(cid)).toEqual([]);
  });

  it("existing origin / JSON guards: no Origin 403, foreign Origin 403, cross-site 403, non-JSON 415, invalid JSON 400", async () => {
    const cid = await v1Child(ownerA, hidA, "Teo");
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("MS"), { origin: "" }), 403, "origin_required");
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("MS"), { origin: "https://exemple.test" }), 403, "origin_mismatch");
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("MS"), { "sec-fetch-site": "cross-site" }), 403, "origin_mismatch");
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("MS"), { "content-type": "text/plain" }), 415, "unsupported_media_type");
    await expectProblem(await api.enrollRaw(ownerA, cid, "{"), 400, "invalid_json");
    expect(await v2Rows(cid)).toEqual([]);
  });
});

describe("authorisation (V1 facts + SQL policies)", () => {
  it("anonymous 401; another household's owner, an unknown id and a malformed id are the same 404; nothing written", async () => {
    const cid = await v1Child(ownerA, hidA, "Sami");
    await expectProblem(await api.enroll(null, cid, enrollBody("MS")), 401, "unauthenticated");
    await expectProblem(await api.enroll(ownerB, cid, enrollBody("MS")), 404, "not_found");
    await expectProblem(await api.enroll(ownerB, randomUUID(), enrollBody("MS")), 404, "not_found");
    await expectProblem(await api.enroll(ownerB, "not-a-uuid", enrollBody("MS")), 404, "not_found");
    expect(await v2Rows(cid)).toEqual([]);
    // Positive control: owner B enrols B's own child.
    const own = await v1Child(ownerB, hidB, "Bea");
    expect((await api.enroll(ownerB, own, enrollBody("MS"))).status).toBe(201);
  });

  it("caregivers with a read or a record grant are 403; without grant / revoked grant 404; nothing written", async () => {
    const cid = await v1Child(ownerA, hidA, "Imani");
    const mRead = await caregiverOfA(careRead);
    const mRecord = await caregiverOfA(careRecord);
    const mRevoked = await caregiverOfA(careRevoked);
    await fixtureGrant(t, hidA, mRead, cid, "read", ownerA.actor.userId);
    await fixtureGrant(t, hidA, mRecord, cid, "record", ownerA.actor.userId);
    const revoked = await fixtureGrant(t, hidA, mRevoked, cid, "record", ownerA.actor.userId);
    expect((await api.enroll(careRevoked, cid, enrollBody("MS"))).status).toBe(403);
    // PRIVILEGED FIXTURE: V1 check child_grant_revocation_consistency (0003) requires revoked_at and
    // revoked_by_user_id together; same paired values as tests/integration/rls/isolation.test.ts.
    await fixtureExec(t, "update child_grant set revoked_at = now(), revoked_by_user_id = $2 where id = $1 and revoked_at is null", [revoked, ownerA.actor.userId]);
    await expectProblem(await api.enroll(careRead, cid, enrollBody("MS")), 403, "forbidden");
    await expectProblem(await api.enroll(careRecord, cid, enrollBody("MS")), 403, "forbidden");
    await expectProblem(await api.enroll(careRevoked, cid, enrollBody("MS")), 404, "not_found");
    expect(await v2Rows(cid)).toEqual([]);
    // Positive control on the same child and route: its owner.
    expect((await api.enroll(ownerA, cid, enrollBody("MS"))).status).toBe(201);
  });

  it("an archived child is 409 child_archived (create and replace); nothing written", async () => {
    const cid = await v1Child(ownerA, hidA, "Nia");
    const first = await body<Ok>(await api.enroll(ownerA, cid, enrollBody("MS")));
    expect((await api.archive(ownerA, cid, 1)).status).toBe(200);
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("GS", { replaceEnrollmentId: first.current.id })), 409, "child_archived");
    const other = await v1Child(ownerA, hidA, "Nora");
    expect((await api.archive(ownerA, other, 1)).status).toBe(200);
    await expectProblem(await api.enroll(ownerA, other, enrollBody("MS")), 409, "child_archived");
    expect(await v2Rows(other)).toEqual([]);
    expect((await v2Rows(cid)).map((x) => x.closed_at)).toEqual([null]);
  });
});

describe("explicit replacement", () => {
  it("closes the expected open entry and opens the new one (history kept); a retry is 200 unchanged; a stale id is 409", async () => {
    const cid = await v1Child(ownerA, hidA, "Rafi");
    const before = await v1Snapshot(cid);
    const first = await body<Ok>(await api.enroll(ownerA, cid, enrollBody("MS")));
    const rep = await api.enroll(ownerA, cid, enrollBody("GS", { replaceEnrollmentId: first.current.id.toUpperCase() }));
    expect(rep.status).toBe(201);
    const rb = await body<Ok>(rep);
    expect([rb.outcome, rb.replacedEnrollmentId, rb.current.gradeCode]).toEqual(["replaced", first.current.id, "GS"]);
    const rows = await v2Rows(cid);
    expect(rows.map((x) => [x.id, x.grade_code, x.closed_at === null])).toEqual([
      [first.current.id, "MS", false],
      [rb.current.id, "GS", true],
    ]);
    // Retry of the committed replacement: same answer, nothing written.
    const retry = await api.enroll(ownerA, cid, enrollBody("GS", { replaceEnrollmentId: first.current.id }));
    expect(retry.status).toBe(200);
    expect(await body<Ok>(retry)).toMatchObject({ outcome: "unchanged", replacedEnrollmentId: first.current.id, current: { id: rb.current.id } });
    // The stale predecessor with ANOTHER target: 409 with the current open id.
    const stale = await expectProblem(await api.enroll(ownerA, cid, enrollBody("PS", { replaceEnrollmentId: first.current.id })), 409, "version_conflict");
    expect(stale.currentEnrollmentId).toBe(rb.current.id);
    // Replacing with an identical entry is not a change.
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("GS", { replaceEnrollmentId: rb.current.id })), 422, "same_level");
    // An unknown id, or a replacement when nothing is open.
    await expectProblem(await api.enroll(ownerA, cid, enrollBody("PS", { replaceEnrollmentId: randomUUID() })), 409, "version_conflict");
    const none = await v1Child(ownerA, hidA, "Yara");
    const p = await expectProblem(await api.enroll(ownerA, none, enrollBody("MS", { replaceEnrollmentId: randomUUID() })), 409, "version_conflict", {
      field: "replaceEnrollmentId",
      code: "v2_enrollment_not_open",
    });
    expect(p.currentEnrollmentId).toBeNull();
    expect(await v2Rows(none)).toEqual([]);
    expect((await v2Rows(cid)).length).toBe(2);
    expect(await v1Snapshot(cid)).toBe(before);
  });

  it("another household's open entry id is never usable as replaceEnrollmentId", async () => {
    const mine = await v1Child(ownerA, hidA, "Ines");
    const theirs = await v1Child(ownerB, hidB, "Jo");
    const t1 = await body<Ok>(await api.enroll(ownerB, theirs, enrollBody("MS")));
    await expectProblem(await api.enroll(ownerA, mine, enrollBody("GS", { replaceEnrollmentId: t1.current.id })), 409, "version_conflict");
    expect((await v2Rows(theirs)).map((x) => x.closed_at)).toEqual([null]);
    expect(await v2Rows(mine)).toEqual([]);
  });
});

describe("authoritative SQL (direct teka_app statements under the real request context)", () => {
  /** SQLSTATE of a rejected statement (walks the driver / ORM cause chain); null = it succeeded. */
  async function sqlState(run: Promise<unknown>): Promise<string | null> {
    try {
      await run;
      return null;
    } catch (e) {
      for (let cur: unknown = e, d = 0; cur && typeof cur === "object" && d < 5; cur = (cur as { cause?: unknown }).cause, d++) {
        const code = (cur as { code?: unknown }).code;
        if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
      }
      throw e;
    }
  }
  async function versionId(profileId: string, versionNo: number): Promise<string> {
    const r = await fixtureExec(t, "select id::text as id from teka_v2.calendar_profile_version where profile_id = $1 and version_no = $2", [profileId, versionNo]);
    return (r.rows[0] as { id: string }).id;
  }
  const insertAs = (a: Adult, hid: string, cid: string, cal: string, grade = "MS") =>
    inCtx(h, a.actor, (tx) =>
      tx.execute(sql`insert into teka_v2.child_grade_enrollment (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, created_by_user_id)
                     values (${hid}::uuid, ${cid}::uuid, ${grade}, ${cal}::uuid, ${YEAR}, date '2026-09-01', date '2027-07-02', ${a.actor.userId}::uuid)`),
    );

  it("policies refuse a caregiver, a draft calendar, an inactive grade and a write with the toggle off; the unique index refuses a second open row; nobody deletes", async () => {
    const cid = await v1Child(ownerA, hidA, "Sol");
    const cal = await versionId("fx-calendar", 1);
    await fixtureGrant(t, hidA, await caregiverOfA(careRecord), cid, "record", ownerA.actor.userId); // PRIVILEGED FIXTURE
    expect(await sqlState(insertAs(careRecord, hidA, cid, cal))).toBe("42501");
    expect(await sqlState(insertAs(ownerA, hidA, cid, await versionId("fx-draft", 1)))).toBe("42501");
    expect(await sqlState(insertAs(ownerA, hidA, cid, cal, "CP"))).toBe("42501");
    expect(await sqlState(insertAs(ownerB, hidA, cid, cal))).toBe("42501");
    await setToggles({ publishedRead: true, familyEnrollmentWrite: false });
    expect(await sqlState(insertAs(ownerA, hidA, cid, cal))).toBe("42501");
    await setToggles({ publishedRead: true, familyEnrollmentWrite: true });
    expect(await v2Rows(cid)).toEqual([]);
    // Positive control, then the second open row.
    expect(await sqlState(insertAs(ownerA, hidA, cid, cal))).toBeNull();
    expect(await sqlState(insertAs(ownerA, hidA, cid, cal, "GS"))).toBe("23505");
    expect(await sqlState(inCtx(h, ownerA.actor, (tx) => tx.execute(sql`delete from teka_v2.child_grade_enrollment where child_id = ${cid}::uuid`)))).toBe("42501");
    expect((await v2Rows(cid)).map((x) => x.grade_code)).toEqual(["MS"]);
  });
});

describe("concurrency (one open entry at most, deterministic answers)", () => {
  it("5 simultaneous identical creations: one 201, four 200 unchanged, one row", async () => {
    const cid = await v1Child(ownerA, hidA, "Lou");
    const rs = await Promise.all(Array.from({ length: 5 }, () => api.enroll(ownerA, cid, enrollBody("MS"))));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
    const bodies = await Promise.all(rs.map((r) => body<Ok>(r)));
    expect(new Set(bodies.map((b) => b.current.id)).size).toBe(1);
    expect((await v2Rows(cid)).length).toBe(1);
  });

  it("simultaneous creations with different grades: one 201, the others 409; one open row", async () => {
    const cid = await v1Child(ownerA, hidA, "Max");
    const rs = await Promise.all(["MS", "GS", "PS", "MS"].map((g) => api.enroll(ownerA, cid, enrollBody(g))));
    const statuses = rs.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.every((s) => s === 201 || s === 200 || s === 409)).toBe(true);
    const rows = await v2Rows(cid);
    expect(rows.filter((x) => x.closed_at === null)).toHaveLength(1);
    expect(rows).toHaveLength(1);
  });

  it("simultaneous replacements of the same entry with different targets: exactly one wins, the others 409", async () => {
    const cid = await v1Child(ownerA, hidA, "Ada");
    const first = await body<Ok>(await api.enroll(ownerA, cid, enrollBody("MS")));
    const rs = await Promise.all(["GS", "PS", "GS"].map((g, i) => api.enroll(ownerA, cid, enrollBody(g, { replaceEnrollmentId: first.current.id, startDate: i === 2 ? "2026-12-01" : null }))));
    const statuses = rs.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    const rows = await v2Rows(cid);
    expect(rows).toHaveLength(2);
    expect(rows.filter((x) => x.closed_at === null)).toHaveLength(1);
    expect(rows[0]!.id).toBe(first.current.id);
  });
});
