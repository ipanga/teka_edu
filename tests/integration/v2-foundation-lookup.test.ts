/**
 * TEKA-V2-P02-C2: GET /api/v2/foundation/children/{childId}/schedule?date=YYYY-MM-DD on a disposable PostgreSQL 17
 * database, through the REAL route handler (real Better Auth session, withActor, request-context transaction as the
 * restricted runtime role teka_app, RLS), docs/v2-phase02/LOOKUP.md.
 *
 * Gate: TEKA_V2_FOUNDATION=fixture is set ONLY inside this file (restored afterwards), with TEKA_ENV test/ci and the
 * disposable teka_test_* DATABASE_URL buildWorld installs. Gate-off cases prove the 404 comes before any identity.
 *
 * Labelled privileged fixtures (local superuser of THIS disposable database only, never an authorisation assertion):
 * the V1 world of helpers/learning.ts, a closed V1 enrollment, a revoked grant, and, when migration 0024 (teka_v2) is
 * present, a FICTIONAL published V2 release (calendar profile version, lesson version, daily assignment, the
 * published_read toggle) plus a never-published draft release, and V2 enrollments. Suites needing teka_v2 are SKIPPED
 * (reported, not passed) on a database without the schema.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as scheduleRoute from "@/app/api/v2/foundation/children/[childId]/schedule/route";
import * as probeRoute from "@/app/api/v2/foundation/route";
import { addDays } from "@/server/services/learning";
import { api, body, buildWorld, child, dropWorld, fx, P, problemCode, req, type Adult, type World } from "./helpers/learning";
import { registeredApi, registerPrivate } from "./helpers/secrets";

const YEAR = "2026-2027";
/** Friday (ISO 5) inside the fixture calendar. */
const FRIDAY = "2026-10-23";
const SATURDAY = "2026-10-24";
/** Tuesday: the fixture's statutory holiday. */
const HOLIDAY = "2026-11-17";
/** Tuesday inside the fixture vacation (policy "recommend": eligible, flagged). */
const VACATION_DAY = "2026-12-22";
const R1 = "fixture-v2-c2-r1";
const R2_DRAFT = "fixture-v2-c2-r2-draft";
const PROFILE = "FIX-CAL-C2";
const LESSON_PUBLISHED = "FIX-PS-C2-0001";
const LESSON_DRAFT = "FIX-PS-C2-0002";
const HIDDEN_ANSWER = "REPONSE-CACHEE-C2";
const DRAFT_TITLE = "Brouillon fictif C2";

const saved = { flag: process.env.TEKA_V2_FOUNDATION, env: process.env.TEKA_ENV };

const v2 = registeredApi({
  schedule: (a: Adult | null, cid: string, q = `?date=${FRIDAY}`) =>
    scheduleRoute.GET(req("GET", `/api/v2/foundation/children/${cid}/schedule${q}`, a ? { cookie: a.cookie } : {}), P({ childId: cid })),
});

let w: World;
let psStart: string;
let archived: string;
let hasV2 = false;

function enable(): void {
  process.env.TEKA_V2_FOUNDATION = "fixture";
  if (process.env.TEKA_ENV !== "test" && process.env.TEKA_ENV !== "ci") process.env.TEKA_ENV = "test";
}
function disable(): void {
  delete process.env.TEKA_V2_FOUNDATION;
}

function expectNoStore(r: Response): void {
  expect(r.headers.get("cache-control")).toBe("no-store, max-age=0");
  expect(r.headers.get("pragma")).toBe("no-cache");
}

const SCHEDULE_KEYS = ["assignments", "childId", "date", "day", "enrollment", "schedule", "scheduleVersion", "status", "timeZone"];

async function ok(r: Response): Promise<Record<string, unknown>> {
  expect(r.status).toBe(200);
  expectNoStore(r);
  expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
  const b = await body(r);
  expect(Object.keys(b).sort()).toEqual(SCHEDULE_KEYS);
  expect(b.schedule).toBe("v2_child_schedule");
  expect(b.scheduleVersion).toBe(1);
  return b;
}

/** Fields that exist only in a schedule answer (never in a problem body). */
const SCHEDULE_ONLY_KEYS = ["schedule", "scheduleVersion", "childId", "date", "timeZone", "enrollment", "day", "assignments"];

/**
 * A refusal: problem JSON, no-store, the expected HTTP status AND the same numeric `status` member in the body
 * (RFC 9457 problem details carry it; it is the HTTP status, not the schedule's string status), the expected code,
 * and no schedule-only field at all.
 */
async function refused(r: Response, status: number, code: string): Promise<void> {
  expect(r.status).toBe(status);
  expectNoStore(r);
  expect(r.headers.get("content-type")).toBe("application/problem+json; charset=utf-8");
  expect(await problemCode(r)).toEqual({ status, code });
  const b = await body(r);
  expect(b.status).toBe(status);
  expect(typeof b.status).toBe("number");
  expect(b.code).toBe(code);
  for (const k of SCHEDULE_ONLY_KEYS) expect(b).not.toHaveProperty(k);
}

beforeAll(async () => {
  w = await buildWorld("v2lookup", { seed: false });
  psStart = await child(w, w.ownerA, w.hidA, "Fernande", "PS");
  archived = await child(w, w.ownerA, w.hidA, "Gisèle", "PS");
  const v = (await fx<{ version: number }>(w.t, "select version from child_profile where id = $1", [archived]))[0]!.version;
  expect((await api.archive(w.ownerA, archived, v)).status).toBe(200);
  // psB: no enrollment at all (labelled fixture: its V1 enrollment is closed).
  await fx(w.t, "update child_enrollment set closed_at = now(), close_reason = 'level_change' where child_id = $1 and closed_at is null", [w.psB]);
  hasV2 = (await fx<{ ok: boolean }>(w.t, "select to_regclass('teka_v2.child_grade_enrollment') is not null as ok"))[0]!.ok;
  enable();
}, 120_000);

afterAll(async () => {
  if (saved.flag === undefined) delete process.env.TEKA_V2_FOUNDATION;
  else process.env.TEKA_V2_FOUNDATION = saved.flag;
  if (saved.env === undefined) delete process.env.TEKA_ENV;
  else process.env.TEKA_ENV = saved.env;
  await dropWorld(w);
});

describe("gate off (default): 404 no-store before any identity", () => {
  it.each([
    ["flag absent", () => disable()],
    ["production with flag", () => {
      process.env.TEKA_ENV = "production";
    }],
    ["invalid flag", () => {
      process.env.TEKA_V2_FOUNDATION = "on";
    }],
  ])("%s", async (_label, arrange) => {
    const env = process.env.TEKA_ENV;
    arrange();
    try {
      for (const a of [w.ownerA, null]) {
        const r = await v2.schedule(a, w.psA);
        expect(r.status).toBe(404);
        expectNoStore(r);
        expect(r.headers.get("content-type")).toBe("application/problem+json; charset=utf-8");
        // No session work: a valid cookie is neither refreshed nor answered 401 / 200.
        expect(r.headers.get("set-cookie")).toBeNull();
        expect(await body(r)).toMatchObject({ status: 404, code: "not_found" });
      }
      const post = scheduleRoute.POST();
      expect(post.status).toBe(404);
      expectNoStore(post);
    } finally {
      if (env === undefined) delete process.env.TEKA_ENV;
      else process.env.TEKA_ENV = env;
      enable();
    }
  });
});

describe("identity and child authorisation (gate on)", () => {
  it("anonymous: 401, never a validation or schedule answer", async () => {
    await refused(await v2.schedule(null, w.psA), 401, "unauthenticated");
    await refused(await v2.schedule(null, w.psA, "?date=nope"), 401, "unauthenticated");
  });

  it("unknown, malformed and cross-household children: the same 404, no metadata", async () => {
    await refused(await v2.schedule(w.ownerA, "00000000-0000-4000-8000-0000000000c2"), 404, "not_found");
    await refused(await v2.schedule(w.ownerA, "not-a-uuid"), 404, "not_found");
    await refused(await v2.schedule(w.ownerA, w.psOther), 404, "not_found");
    await refused(await v2.schedule(w.ownerB, w.psA), 404, "not_found");
    await refused(await v2.schedule(w.ownerB, archived), 404, "not_found");
  });

  it("caregiver without a grant on the child: 404", async () => {
    await refused(await v2.schedule(w.careNone, w.psA), 404, "not_found");
    await refused(await v2.schedule(w.careRead, w.gsA), 404, "not_found");
  });

  it("archived child: 409 child_archived for its owner, no schedule field", async () => {
    await refused(await v2.schedule(w.ownerA, archived), 409, "child_archived");
  });

  it("date: absent, repeated, malformed or impossible → 422 validation_failed (field date)", async () => {
    for (const q of ["", "?date=", `?date=${FRIDAY}&date=${FRIDAY}`, "?date=2026-02-29", "?date=26-10-23", "?date=1969-12-31", `?date=${FRIDAY}T00:00`]) {
      const r = await v2.schedule(w.ownerA, w.psA, q);
      expectNoStore(r);
      expect(r.status).toBe(422);
      expect(await body(r)).toMatchObject({ code: "validation_failed", errors: [{ field: "date", code: "invalid_date" }] });
    }
  });

  it("other methods: 405 with Allow once enabled", () => {
    const r = scheduleRoute.DELETE();
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET, HEAD");
    expectNoStore(r);
  });
});

/*
 * Explicit OPTIONS on the three V2 foundation route modules (and HEAD on enrollment). Without an exported OPTIONS,
 * Next answers OPTIONS itself (204 + Allow) without calling any module handler, bypassing the gate. These handlers
 * take NO argument: when disabled they cannot read a request, a cookie, a session or the database by construction.
 * HTTP-boundary method behaviour (Next's own dispatch) is verified independently; this suite covers the module exports.
 */
const GATED_ROUTES = [
  { name: "probe /api/v2/foundation", mod: probeRoute as Record<string, unknown>, allow: "GET, HEAD" },
  { name: "schedule", mod: scheduleRoute as Record<string, unknown>, allow: "GET, HEAD" },
  { name: "enrollment", mod: enrollmentRoute as Record<string, unknown>, allow: "POST" },
] as const;

function gatedHandler(mod: Record<string, unknown>, method: string): () => Response {
  const h = mod[method];
  expect(typeof h).toBe("function");
  return h as () => Response;
}

/** The generic disabled answer: the same no-store problem 404 as an unknown path, no Allow, no cookie. */
async function disabled404(r: Response): Promise<void> {
  expect(r.status).toBe(404);
  expectNoStore(r);
  expect(r.headers.get("content-type")).toBe("application/problem+json; charset=utf-8");
  expect(r.headers.get("allow")).toBeNull();
  expect(r.headers.get("set-cookie")).toBeNull();
  expect(await body(r)).toMatchObject({ status: 404, code: "not_found" });
}

describe("explicit OPTIONS (all three routes) and enrollment HEAD", () => {
  it("module exports: OPTIONS on all three; HEAD only on enrollment (GET routes keep Next's HEAD-to-GET delegation)", () => {
    for (const { mod } of GATED_ROUTES) expect(typeof mod.OPTIONS).toBe("function");
    expect(typeof (enrollmentRoute as Record<string, unknown>).HEAD).toBe("function");
    expect((probeRoute as Record<string, unknown>).HEAD).toBeUndefined();
    expect((scheduleRoute as Record<string, unknown>).HEAD).toBeUndefined();
  });

  it.each([
    ["flag absent", () => disable()],
    ["production with flag", () => {
      process.env.TEKA_ENV = "production";
    }],
    ["invalid flag", () => {
      process.env.TEKA_V2_FOUNDATION = "on";
    }],
  ])("disabled (%s): generic no-store 404, no Allow, before any actor or database", async (_label, arrange) => {
    const env = process.env.TEKA_ENV;
    arrange();
    try {
      for (const { mod } of GATED_ROUTES) await disabled404(gatedHandler(mod, "OPTIONS")());
      await disabled404(gatedHandler(enrollmentRoute, "HEAD")());
    } finally {
      if (env === undefined) delete process.env.TEKA_ENV;
      else process.env.TEKA_ENV = env;
      enable();
    }
  });

  it("enabled: 405 method_not_allowed, no-store, with the route's existing Allow", async () => {
    for (const { mod, allow } of GATED_ROUTES) {
      const r = gatedHandler(mod, "OPTIONS")();
      expect(r.headers.get("allow")).toBe(allow);
      await refused(r, 405, "method_not_allowed");
    }
    const head = gatedHandler(enrollmentRoute, "HEAD")();
    expect(head.headers.get("allow")).toBe("POST");
    await refused(head, 405, "method_not_allowed");
  });
});

describe("before any V2 publication", () => {
  it("owner read: 200 catalog_unavailable (no schema, no grant, or published_read off), nothing else", async () => {
    const b = await ok(await v2.schedule(w.ownerA, w.psA));
    expect(b).toEqual({ schedule: "v2_child_schedule", scheduleVersion: 1, childId: w.psA, date: FRIDAY, status: "catalog_unavailable", timeZone: null, enrollment: null, day: null, assignments: [] });
  });
});

/* ------------------------------------------------------------------ published fixture (needs migration 0024) */

function calendarSettings(start: string, end: string): Record<string, unknown> {
  return {
    schema: "teka-v2-calendar/1",
    id: "fix-cal-c2",
    version: 1,
    jurisdiction: "CD",
    academicYear: YEAR,
    range: { start, end },
    eligibleWeekdays: [1, 2, 3, 4, 5],
    defaultVacationPolicy: "recommend",
    jurisdictionTimeZones: ["Africa/Kinshasa", "Africa/Lubumbashi"],
    provenance: { referenceTable: "content/v2/foundations/drc-calendar-2026-27.csv", note: "Calendrier FICTIF de test C2" },
    holidays: [{ kind: "statutory", date: HOLIDAY, key: "fixture-holiday" }],
    vacations: [{ key: "fixture-break", start: "2026-12-21", end: "2027-01-01" }],
  };
}

const sha = (param: string) => `encode(sha256(convert_to(${param}::jsonb::text, 'UTF8')), 'hex')`;

async function lessonVersion(release: string, lesson: string, title: string): Promise<string> {
  await fx(w.t, "insert into teka_v2.lesson (id, grade_code) values ($1, 'PS') on conflict (id) do nothing", [lesson]);
  const content = JSON.stringify({ schema: "teka-v2-lesson/1", titleFr: title, activities: [{ template: "listen-and-choose", answer: HIDDEN_ANSWER }] });
  return (
    await fx<{ id: string }>(
      w.t,
      `insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256)
       values ($1, 'PS', (select coalesce(max(version_no), 0) + 1 from teka_v2.lesson_version where lesson_id = $1), $2, 'listen-and-choose/1', 'teka-v2-lesson/1', $3::jsonb, ${sha("$3")})
       returning id::text as id`,
      [lesson, release, content],
    )
  )[0]!.id;
}

async function assign(release: string, cpv: string, b: { start: string; end: string }, date: string, slot: number, lv: string): Promise<void> {
  await fx(
    w.t,
    `insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, slot, lesson_version_id)
     values ($1, $2, $3, $4, $5, 'PS', $6, $7, $8)`,
    [release, cpv, YEAR, b.start, b.end, date, slot, lv],
  );
}

describe("published V2 fixture (migration 0024)", () => {
  let cpv = "";
  let bounds = { start: "", end: "" };

  beforeAll(async () => {
    if (!hasV2) return;
    await fx(w.t, "insert into teka_v2.academic_year (id, start_date, end_date) values ($1, '2026-09-01', '2027-07-31') on conflict (id) do nothing", [YEAR]);
    bounds = (await fx<{ start: string; end: string }>(w.t, "select start_date::text as start, end_date::text as end from teka_v2.academic_year where id = $1", [YEAR]))[0]!;
    await fx(w.t, "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ($1, $2, $3, $4, 'Release FICTIVE C2')", [R1, YEAR, bounds.start, bounds.end]);
    await fx(w.t, "insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, 'Calendrier FICTIF C2')", [PROFILE, YEAR]);
    const settings = JSON.stringify(calendarSettings(bounds.start, bounds.end));
    cpv = (
      await fx<{ id: string }>(
        w.t,
        `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
         values ($1, 1, $2, $3, $4, $5, $4, $6::jsonb, ${sha("$6")}) returning id::text as id`,
        [PROFILE, R1, YEAR, bounds.start, bounds.end, settings],
      )
    )[0]!.id;
    const lv1 = await lessonVersion(R1, LESSON_PUBLISHED, "Écouter et choisir (fictif)");
    await assign(R1, cpv, bounds, FRIDAY, 1, lv1);
    // Since 0027 the database refuses an assignment on a day that is not a learning day of its calendar version; the
    // lookup below still proves a Saturday is never shown.
    await expect(assign(R1, cpv, bounds, SATURDAY, 1, lv1)).rejects.toMatchObject({ code: "23514", constraint: "daily_assignment_learning_day" });
    await fx(w.t, "select teka_v2.publish_release($1)", [R1]);
    // A later DRAFT release on the same calendar version and day: never visible to a family.
    await fx(w.t, "insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ($1, $2, $3, $4, 'Brouillon FICTIF C2')", [R2_DRAFT, YEAR, bounds.start, bounds.end]);
    const lv2 = await lessonVersion(R2_DRAFT, LESSON_DRAFT, DRAFT_TITLE);
    await assign(R2_DRAFT, cpv, bounds, FRIDAY, 2, lv2);
    await fx(w.t, "insert into teka_v2.runtime_toggle (id, published_read) values (1, true) on conflict (id) do update set published_read = true, updated_at = now()");
    const enroll = `insert into teka_v2.child_grade_enrollment (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, start_date, created_by_user_id)
                    values ($1, $2, 'PS', $3, $4, $5, $6, $7, $8)`;
    await fx(w.t, enroll, [w.hidA, w.psA, cpv, YEAR, bounds.start, bounds.end, null, w.ownerA.actor.userId]);
    await fx(w.t, enroll, [w.hidA, psStart, cpv, YEAR, bounds.start, bounds.end, "2026-11-02", w.ownerA.actor.userId]);
    registerPrivate(cpv);
  }, 60_000);

  const needsV2 = (ctx: TestContext) => ctx.skip(!hasV2, "teka_v2 (migration 0024) absent from this database");

  it("owner read of a V2-enrolled child on a learning day: the published assignment only (no draft, no content)", async (ctx) => {
    needsV2(ctx);
    const r = await v2.schedule(w.ownerA, w.psA);
    const text = await r.clone().text();
    const b = await ok(r);
    expect(b).toEqual({
      schedule: "v2_child_schedule",
      scheduleVersion: 1,
      childId: w.psA,
      date: FRIDAY,
      status: "scheduled",
      timeZone: "Africa/Kinshasa",
      enrollment: { source: "v2_enrollment", gradeCode: "PS", academicYearId: YEAR, calendar: { profileId: PROFILE, versionNo: 1, releaseId: R1 }, startDate: null },
      day: { isoWeekday: 5, eligible: true, exclusionReasons: [], statutoryHolidays: [], observedHolidays: [], vacation: null, duringVacation: false, vacationPolicy: "recommend" },
      assignments: [{ slot: 1, lessonId: LESSON_PUBLISHED, lessonVersion: 1, titleFr: "Écouter et choisir (fictif)" }],
    });
    for (const secret of [HIDDEN_ANSWER, DRAFT_TITLE, LESSON_DRAFT, R2_DRAFT, "activities", "content", w.hidA, w.ownerA.actor.userId]) expect(text).not.toContain(secret);
  });

  it("granted caregiver reads the same; after revocation the same 404 as unknown", async (ctx) => {
    needsV2(ctx);
    expect((await ok(await v2.schedule(w.careRead, w.psA))).status).toBe("scheduled");
    await fx(w.t, "update child_grant set revoked_at = now(), revoked_by_user_id = $2 where id = $1 and revoked_at is null", [w.grant.psARead, w.ownerA.actor.userId]);
    await refused(await v2.schedule(w.careRead, w.psA), 404, "not_found");
  });

  it("weekday, holiday, vacation and range are evaluated from the published calendar", async (ctx) => {
    needsV2(ctx);
    const sat = await ok(await v2.schedule(w.ownerA, w.psA, `?date=${SATURDAY}`));
    expect(sat.status).toBe("not_a_learning_day");
    expect(sat.day).toMatchObject({ isoWeekday: 6, eligible: false, exclusionReasons: ["weekend"] });
    expect(sat.assignments).toEqual([]);
    const hol = await ok(await v2.schedule(w.ownerA, w.psA, `?date=${HOLIDAY}`));
    expect(hol.status).toBe("not_a_learning_day");
    expect(hol.day).toMatchObject({ isoWeekday: 2, eligible: false, exclusionReasons: ["statutory_holiday"], statutoryHolidays: ["fixture-holiday"] });
    const vac = await ok(await v2.schedule(w.ownerA, w.psA, `?date=${VACATION_DAY}`));
    expect(vac.status).toBe("no_assignment");
    expect(vac.day).toMatchObject({ eligible: true, vacation: "fixture-break", duringVacation: true, vacationPolicy: "recommend" });
    const out = await ok(await v2.schedule(w.ownerA, w.psA, `?date=${addDays(bounds.start, -1)}`));
    expect(out).toMatchObject({ status: "outside_calendar", day: null, assignments: [] });
  });

  it("before the V2 enrollment start date: before_start, no assignment", async (ctx) => {
    needsV2(ctx);
    const b = await ok(await v2.schedule(w.ownerA, psStart));
    expect(b).toMatchObject({ status: "before_start", enrollment: { source: "v2_enrollment", startDate: "2026-11-02" }, assignments: [] });
  });

  it("no V2 enrollment, open V1 GS enrollment: dynamic read-only mapping to the single published calendar", async (ctx) => {
    needsV2(ctx);
    const before = await fx<{ n: number }>(w.t, "select count(*)::int as n from teka_v2.child_grade_enrollment");
    const b = await ok(await v2.schedule(w.ownerA, w.gsA));
    expect(b).toMatchObject({
      status: "no_assignment",
      enrollment: { source: "v1_level_mapping", gradeCode: "GS", academicYearId: YEAR, calendar: { profileId: PROFILE, versionNo: 1, releaseId: R1 }, startDate: null },
      day: { eligible: true },
      assignments: [],
    });
    expect(await fx<{ n: number }>(w.t, "select count(*)::int as n from teka_v2.child_grade_enrollment")).toEqual(before);
  });

  it("no enrollment at all (neither V2 nor open V1): no_enrollment, nothing else", async (ctx) => {
    needsV2(ctx);
    const b = await ok(await v2.schedule(w.ownerA, w.psB));
    expect(b).toEqual({ schedule: "v2_child_schedule", scheduleVersion: 1, childId: w.psB, date: FRIDAY, status: "no_enrollment", timeZone: null, enrollment: null, day: null, assignments: [] });
  });

  it("cross-household owner of a V2-enrolled child still gets 404; the other household's own child reads normally", async (ctx) => {
    needsV2(ctx);
    await refused(await v2.schedule(w.ownerB, w.psA), 404, "not_found");
    const own = await ok(await v2.schedule(w.ownerB, w.psOther));
    expect(own.enrollment).toMatchObject({ source: "v1_level_mapping", gradeCode: "PS" });
  });

  it("published_read switched off: catalog_unavailable again", async (ctx) => {
    needsV2(ctx);
    await fx(w.t, "update teka_v2.runtime_toggle set published_read = false where id = 1");
    try {
      expect((await ok(await v2.schedule(w.ownerA, w.psA))).status).toBe("catalog_unavailable");
    } finally {
      await fx(w.t, "update teka_v2.runtime_toggle set published_read = true where id = 1");
    }
  });
});
