/**
 * TEKA-V2-P03: the family pilot API through the REAL route handler
 * (src/app/api/v2/pilot/children/[childId]/route.ts: gate, withActor, origin / JSON guard, strict body,
 * request-context transaction, service src/server/v2/pilot/family.ts, RLS of migration 0025) on a disposable
 * PostgreSQL database migrated with the reviewed SQL (0024 + 0025).
 *
 * Fixtures (all FICTIF, disposable database only):
 * - adults, households, V1 children: the real /api/v1 routes; V2 placement: the real Phase 02 enrollment route;
 * - caregiver memberships / grants: the labelled PRIVILEGED FIXTURE (helpers/scenario.ts);
 * - Phase 02 catalog rows, the pilot toggles AND the pilot editions / publication events: written AS
 *   teka_migrator (table owner; the 0025 guards still run). Staff publication through the editorial API is a
 *   separate task: this suite never exercises it;
 * - ground truth (attempt rows, history rows) is read through the superuser fixture handle, never for an
 *   authorisation assertion: every answer under test runs as teka_app through the route.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import pg from "pg";
import { z } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as pilotRoute from "@/app/api/v2/pilot/children/[childId]/route";
import type { Actor } from "@/server/actor/actor";
import { resetEnvCacheForTests } from "@/server/config/env";
import type { ContextTx } from "@/server/db/context";
import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { refusalAsNull } from "@/server/pages/v2-family";
import { childClassesOf, classLabel } from "@/server/services/child-class";
import { today } from "@/server/services/learning";
import { pilotCalendarView, pilotEnrollmentHistory, pilotLibraryView, pilotProgressView } from "@/server/v2/pilot/library";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_ROOT_ENV } from "@/server/v2/pilot/media";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, PILOT_FIXTURE_DAY, pilotChildViewWire, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, verifiedAdult } from "./helpers/flows";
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
let hidA: string;

const YEAR = "2026-2027";
const RELEASE = "fx-v2-pilot-release";
const OBJECTIVE = "LAN.VOC.PS.01";
const KEY_MAIN = "fx-pilot-ps-jardin";
const KEY_CLOSED = "fx-pilot-ps-ferme";
const KEY_RESUME = "fx-pilot-ps-reprise";
let edMain: string;
let edClosed: string;
let edResume: string;

const P = <T>(v: T) => ({ params: Promise.resolve(v) });

function req(method: string, p: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if (opts.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + p, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
}
const body = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

const api = registeredApi({
  view: (a: Adult | null, cid: string, query = "") => pilotRoute.GET(req("GET", `/api/v2/pilot/children/${cid}${query}`, { cookie: a?.cookie }), P({ childId: cid })),
  post: (a: Adult | null, cid: string, b: unknown, headers: Record<string, string> = {}) =>
    pilotRoute.POST(req("POST", `/api/v2/pilot/children/${cid}`, { cookie: a?.cookie, body: b, headers }), P({ childId: cid })),
  enroll: (a: Adult, cid: string, b: unknown) => enrollmentRoute.POST(req("POST", `/api/v2/foundation/children/${cid}/enrollment`, { cookie: a.cookie, body: b }), P({ childId: cid })),
});

type ProblemJson = { status: number; code: string; errors?: { field: string; code: string }[] };
type Snap = { key: string; lessonId: string; lessonVersion: number; revision: number; sequence: number; activityIndex: number; stage: string; lastResult: string | null; transition: string | null; notAssessed?: readonly string[] };

const expectNoStore = (r: Response) => expect(r.headers.get("cache-control")).toContain("no-store");

async function expectProblem(r: Response, status: number, code: string, field?: { field: string; code: string }): Promise<ProblemJson> {
  expectNoStore(r);
  const b = await body<ProblemJson>(r);
  expect([r.status, b.code]).toEqual([status, code]);
  if (field) expect(b.errors).toEqual([field]);
  return b;
}

/* ------------------------------------------------------------------ fixture content */

/** The packaged PS pilot lesson with every media ref pinned to a fictional digest (the package is "unpinned"). */
function fixtureLesson(titleFr?: string): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { plannedDate: string; lesson: unknown };
  if (raw.plannedDate !== PILOT_FIXTURE_DAY) throw new Error("the packaged pilot date is not the fixture override day");
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (v && typeof v === "object") {
      const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
      if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) o.sha256 = createHash("sha256").update(`${o.mediaId}@${o.version}`).digest("hex");
      return o;
    }
    return v;
  };
  const lesson = pilotLesson.parse(pin(raw.lesson));
  return titleFr ? pilotLesson.parse({ ...lesson, titleFr }) : lesson;
}
const LESSON = fixtureLesson();
/** [activityKey, correct answer, wrong answer] of the packaged lesson. */
const PLAY = LESSON.activities.map((a) => {
  if (a.kind !== "listen_and_choose") throw new Error("fixture expects listen_and_choose");
  return [a.key, a.params.correctKey, a.params.choices.find((c) => c.key !== a.params.correctKey)!.key] as const;
});

/* ------------------------------------------------------------------ migrator fixtures */

async function asMigrator<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: t.migratorUrl });
  await c.connect();
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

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

async function seedCatalog(): Promise<void> {
  await asMigrator(async (c) => {
    await c.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, $3)", [PILOT_FIXTURE_CALENDAR_PROFILE_ID, YEAR, "FICTIF calendrier pilote"]);
    await c.query("select teka_v2.create_draft_release($1, $2, $3)", [RELEASE, YEAR, "FICTIF version pilote"]);
    const settings = JSON.stringify(fictionalCalendar(PILOT_FIXTURE_CALENDAR_PROFILE_ID, 1));
    await c.query(
      `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
       values ($1, 1, $2, $3, date '2026-09-01', date '2027-07-02', date '2026-09-01', $4::jsonb, public.teka_jsonb_sha256($4::jsonb))`,
      [PILOT_FIXTURE_CALENDAR_PROFILE_ID, RELEASE, YEAR, settings],
    );
    await c.query("insert into teka_v2.objective (id, grade_code) values ($1, 'PS')", [OBJECTIVE]);
    await c.query("insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, 'PS', 1, $2, 'LAN', $3)", [
      OBJECTIVE,
      RELEASE,
      "FICTIF : reconnaître à l’oral des mots d’objets familiers.",
    ]);
    await c.query("select teka_v2.publish_release($1)", [RELEASE]);
  });
}

/** A new edition (version n of lessonKey) on the fixture route slot, published as the visible one (supersedes the current one when given). */
async function publishEdition(lessonKey: string, versionNo: number, slot: number, content: PilotLesson, supersede: { id: string; policy: "closed" | "resume_allowed" } | null): Promise<string> {
  return asMigrator(async (c) => {
    const ins = await c.query<{ id: string }>(
      `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
              assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
       select $1, $2, 'PS', $3, date '2026-09-01', date '2027-07-02', v.id, $4::date, $5, $6, o.id, 'fictional_fixture', 'teka-v2-pilot/1', 'teka-v2-pilot/1',
              $7::jsonb, public.teka_jsonb_sha256($7::jsonb), $8, $9
         from teka_v2.calendar_profile_version v, teka_v2.objective_version o
        where v.profile_id = $10 and v.version_no = 1 and o.objective_id = $11
       returning id::text as id`,
      [lessonKey, versionNo, YEAR, PILOT_FIXTURE_DAY, slot, RELEASE, JSON.stringify(content), content.activities.length, randomUUID(), PILOT_FIXTURE_CALENDAR_PROFILE_ID, OBJECTIVE],
    );
    const id = ins.rows[0]!.id;
    await c.query(
      `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
       select e.id, 'published', e.content_sha256, $2::uuid, $3, null, $4::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition e where e.id = $1::uuid`,
      [id, supersede?.id ?? null, supersede?.policy ?? null, randomUUID()],
    );
    return id;
  });
}

async function setToggles(v: { familyRead: boolean; familyProgress: boolean }): Promise<void> {
  await asMigrator(async (c) => {
    await c.query("update teka_v2.runtime_toggle set published_read = true, family_enrollment_write = true where id = 1");
    await c.query("update teka_v2_pilot.runtime_toggle set family_read = $1, family_progress = $2 where id = 1", [v.familyRead, v.familyProgress]);
  });
}

/* ------------------------------------------------------------------ family fixtures */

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

async function v1Child(owner: Adult, hid: string, name: string): Promise<string> {
  const r = await hhChildrenRoute.POST(
    req("POST", `/api/v1/households/${hid}/children`, {
      cookie: owner.cookie,
      body: { preferredName: name, level: "PS", academicYear: YEAR, startDate: null },
      headers: { "idempotency-key": randomUUID() },
    }),
    P({ householdId: hid }),
  );
  expect(r.status).toBe(201);
  return (await body<{ child: { id: string } }>(r)).child.id;
}

/** A V1 PS child of household A placed in V2 PS on the fixture calendar (the real Phase 02 route). */
async function pilotChild(name: string): Promise<string> {
  const cid = await v1Child(ownerA, hidA, name);
  const r = await api.enroll(ownerA, cid, { gradeCode: "PS", academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null });
  expect(r.status).toBe(201);
  return cid;
}

const memberships = new Map<string, string>();
async function grant(a: Adult, cid: string, permission: "read" | "record"): Promise<void> {
  let m = memberships.get(a.actor.userId);
  if (!m) {
    m = await fixtureCaregiver(t, hidA, a.actor.userId);
    memberships.set(a.actor.userId, m);
  }
  await fixtureGrant(t, hidA, m, cid, permission, ownerA.actor.userId);
}

/* ------------------------------------------------------------------ ground truth */

type AttemptTruth = { id: string; edition_id: string; revision: number; state: string; cursor: number; summary: Record<string, unknown> | null; created_by_user_id: string };
async function attempts(cid: string): Promise<AttemptTruth[]> {
  const r = await fixtureExec(
    t,
    "select id::text as id, edition_id::text as edition_id, revision, state, cursor, summary, created_by_user_id::text as created_by_user_id from teka_v2_pilot.lesson_attempt where child_id = $1 order by started_at",
    [cid],
  );
  return r.rows as AttemptTruth[];
}
async function historyCount(attemptId: string): Promise<number> {
  const r = await fixtureExec(t, "select count(*)::int as n from teka_v2_pilot.attempt_event where attempt_id = $1", [attemptId]);
  return (r.rows[0] as { n: number }).n;
}

/* ------------------------------------------------------------------ player helpers */

/** Start / resume, or (replayFromKey: a run key) the replay of that completed run. */
async function open(a: Adult, cid: string, lessonVersionId: string, replayFromKey: string | null = null): Promise<Response> {
  return api.post(a, cid, replayFromKey !== null ? { type: "open", lessonVersionId, replay: true, replayFromKey } : { type: "open", lessonVersionId });
}

/** The full stored row of one attempt (ground truth for "the completed run is never written again"). */
async function attemptRow(id: string): Promise<Record<string, unknown>> {
  const r = await fixtureExec(
    t,
    "select revision, state, cursor, progress, summary, started_at, finished_at, updated_at, start_key, last_mutation_key, last_mutation_sha256 from teka_v2_pilot.lesson_attempt where id = $1",
    [id],
  );
  return r.rows[0] as Record<string, unknown>;
}

/** TEKA-V2-P07D.1: the 0031 not-assessed side rows of one attempt (ground truth). */
async function sideRows(id: string): Promise<{ activity_index: number; activity_key: string; sequence: number; revision: number; reason: string }[]> {
  const r = await fixtureExec(
    t,
    "select activity_index, activity_key, sequence, revision, reason from teka_v2_pilot.attempt_not_assessed where attempt_id = $1 order by activity_index",
    [id],
  );
  return r.rows as { activity_index: number; activity_key: string; sequence: number; revision: number; reason: string }[];
}

/**
 * TEKA-V2-P07D.1: runs `fn` as teka_app in one transaction carrying `a`'s request context (always rolled back); returns
 * the query result, or the driver error (with its SQLSTATE `code`) when the statement is refused.
 */
async function asAppCtx(a: Adult, _cid: string, fn: (c: pg.Client) => Promise<unknown>): Promise<unknown> {
  const c = new pg.Client({ connectionString: t.appUrl });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [
      a.actor.sessionId,
      a.actor.userId,
    ]);
    return await fn(c);
  } catch (e) {
    return { code: (e as { code?: string }).code };
  } finally {
    await c.query("rollback").catch(() => undefined);
    await c.end();
  }
}

/** TEKA-V2-P07D.1: the 0031 rollback counter, as the preflight reads it (migrator, READ ONLY transaction). */
async function compatCounts(): Promise<{ runs: number; unreadableBy07c: Record<string, number>; runsWithNotAssessedRecords: number; notAssessedRecords: number; completedNothingAssessed: number }> {
  const c = new pg.Client({ connectionString: t.migratorUrl });
  await c.connect();
  try {
    await c.query("begin transaction isolation level repeatable read read only");
    const r = await c.query("select teka_v2_pilot.rollback_compat_counts() as c");
    return (r.rows[0] as { c: never }).c;
  } finally {
    await c.query("rollback").catch(() => undefined);
    await c.end();
  }
}

/**
 * The 07-C reader's EXACT stored-progress schema (v2-phase07c-candidate 20be153, src/server/v2/pilot/family.ts
 * storedProgress / storedSnapshot, enums from its pilot-transport.ts / pilot.ts), copied verbatim: what an application
 * rollback to 07-C must still parse (TD-32).
 */
const strict07c = z.strictObject({
  schema: z.literal("teka-v2-pilot-progress/1"),
  run: z.number().int().min(1).max(1000),
  snapshot: z.strictObject({
    sequence: z.number().int().min(0),
    activityIndex: z.number().int().min(0),
    stage: z.enum(["intro", "practice", "solved", "complete"]),
    lastResult: z.enum(["correct", "retry", "invalid"]).nullable(),
    transition: z.enum(["start", "answer", "advance"]).nullable(),
  }),
});

async function openSnap(a: Adult, cid: string, lessonVersionId: string): Promise<Snap> {
  const r = await open(a, cid, lessonVersionId);
  expect([200, 201]).toContain(r.status);
  const parsed = pilotOpenResultWire.parse(await body(r));
  return parsed.session.snapshot as Snap;
}

function transition(s: Snap, tr: Record<string, unknown>, over: { revision?: number; sequence?: number } = {}) {
  return { type: "transition", request: { key: s.key, revision: over.revision ?? s.revision, sequence: over.sequence ?? s.sequence + 1, transition: tr } };
}

async function step(a: Adult, cid: string, s: Snap, tr: Record<string, unknown>, over: { revision?: number; sequence?: number } = {}): Promise<{ status: string; snapshot: Snap }> {
  const r = await api.post(a, cid, transition(s, tr, over));
  expect(r.status).toBe(200);
  return pilotTransitionOutcomeWire.parse(await body(r)).outcome;
}

const choose = (activityKey: string, choiceKey: string) => ({ type: "answer", activityKey, answer: { kind: "listen_and_choose", choiceKey } });

/** Plays the whole lesson from a fresh snapshot (one wrong answer on the first activity). */
async function playAll(a: Adult, cid: string, s0: Snap): Promise<Snap> {
  let s = s0;
  for (const [i, [key, right, wrong]] of PLAY.entries()) {
    s = (await step(a, cid, s, { type: "start", activityKey: key })).snapshot;
    if (i === 0) {
      const w = await step(a, cid, s, choose(key, wrong));
      expect([w.status, w.snapshot.stage, w.snapshot.lastResult]).toEqual(["applied", "practice", "retry"]);
      s = w.snapshot;
    }
    s = (await step(a, cid, s, choose(key, right))).snapshot;
    expect([s.stage, s.lastResult]).toEqual(["solved", "correct"]);
    s = (await step(a, cid, s, { type: "advance", activityKey: key })).snapshot;
  }
  return s;
}

/* ------------------------------------------------------------------ lifecycle */

const savedEnv = {
  DATABASE_URL: process.env.DATABASE_URL,
  APP_ORIGIN: process.env.APP_ORIGIN,
  MAIL_FROM: process.env.MAIL_FROM,
  TEKA_ENV: process.env.TEKA_ENV,
  TEKA_V2_FOUNDATION: process.env.TEKA_V2_FOUNDATION,
  [PILOT_MEDIA_ROOT_ENV]: process.env[PILOT_MEDIA_ROOT_ENV],
};

beforeAll(async () => {
  t = await createTestDb("v2pilotfam");
  h = createHarness(t);
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  process.env.TEKA_ENV = "test";
  process.env.TEKA_V2_FOUNDATION = "fixture";
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];

  const a = await withHousehold("v2p.owner.a", "Foyer A");
  const b = await withHousehold("v2p.owner.b", "Foyer B");
  ownerA = a.a;
  hidA = a.hid;
  ownerB = b.a;
  careRead = await adult("v2p.care.read");
  careRecord = await adult("v2p.care.record");
  await seedCatalog();
  edMain = await publishEdition(KEY_MAIN, 1, 1, LESSON, null);
  edClosed = await publishEdition(KEY_CLOSED, 1, 2, LESSON, null);
  edResume = await publishEdition(KEY_RESUME, 1, 3, LESSON, null);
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
  process.env.TEKA_ENV = "test";
  // Synthetic default: NO fixture media manifest (sessions fall back to empty media). The "media" block sets its own.
  delete process.env[PILOT_MEDIA_ROOT_ENV];
  await setToggles({ familyRead: true, familyProgress: true });
});

/* ------------------------------------------------------------------ gates */

describe("feature gate and database gate (default-off)", () => {
  it("feature gate off: every method is the 404 of an absent path, before identity or database; nothing written", async () => {
    const cid = await pilotChild("Lina");
    delete process.env.TEKA_V2_FOUNDATION;
    const g = await api.view(ownerA, cid);
    await expectProblem(g, 404, "not_found");
    expect(g.headers.get("set-cookie")).toBeNull();
    await expectProblem(await open(ownerA, cid, edMain), 404, "not_found");
    for (const m of ["PUT", "PATCH", "DELETE", "OPTIONS"] as const) await expectProblem(pilotRoute[m](), 404, "not_found");
    process.env.TEKA_V2_FOUNDATION = "fixture";
    const o = pilotRoute.OPTIONS();
    await expectProblem(o, 405, "method_not_allowed");
    expect(o.headers.get("allow")).toBe("GET, HEAD, POST");
    expect(await attempts(cid)).toEqual([]);
  });

  it("production is never enabled, whatever the flag", async () => {
    const cid = await pilotChild("Pia");
    process.env.TEKA_ENV = "production";
    try {
      await expectProblem(await api.view(ownerA, cid), 404, "not_found");
      await expectProblem(await open(ownerA, cid, edMain), 404, "not_found");
    } finally {
      process.env.TEKA_ENV = "test";
    }
    expect(await attempts(cid)).toEqual([]);
  });

  it("family_read off (migration default): the view says disabled with nothing else; writes are 404 v2_pilot_unavailable", async () => {
    const cid = await pilotChild("Noa");
    await setToggles({ familyRead: false, familyProgress: false });
    const r = await api.view(ownerA, cid);
    expect(r.status).toBe(200);
    const v = pilotChildViewWire.parse(await body(r));
    expect(v).toMatchObject({ enabled: false, access: { canWrite: false, canEnroll: false }, plans: [], session: null, enrollmentOffer: null, placement: { source: "unavailable" } });
    await expectProblem(await open(ownerA, cid, edMain), 404, "not_found", { field: "pilot", code: "v2_pilot_unavailable" });
    expect(await attempts(cid)).toEqual([]);
  });

  it("family_progress off: read-only view (canWrite false), writes refused, nothing written", async () => {
    const cid = await pilotChild("Ezra");
    await setToggles({ familyRead: true, familyProgress: false });
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v.enabled).toBe(true);
    expect(v.access).toEqual({ canWrite: false, canEnroll: false });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([edMain, edClosed, edResume]);
    await expectProblem(await open(ownerA, cid, edMain), 404, "not_found", { field: "pilot", code: "v2_pilot_unavailable" });
    expect(await attempts(cid)).toEqual([]);
  });

  it("gate closed WHILE the open waits on the route lock (07-C review M2): fresh gate after the wait, 404 v2_pilot_unavailable (not 500), nothing written", async () => {
    const cid = await pilotChild("Iris");
    await setToggles({ familyRead: true, familyProgress: true });
    const enr = (await fixtureExec(t, "select id::text as id from teka_v2.child_grade_enrollment where child_id = $1 and closed_at is null", [cid])).rows[0] as { id: string };
    const key = `teka.v2pilot.family:${enr.id}/${PILOT_FIXTURE_DAY}/1`;
    const holder = new pg.Client({ connectionString: t.migratorUrl });
    await holder.connect();
    try {
      await holder.query("begin");
      await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
      const pending = open(ownerA, cid, edMain); // reads an OPEN gate, then waits on the route lock
      // Wait until the request is really blocked on that advisory lock.
      for (let i = 0; ; i += 1) {
        const w = await holder.query<{ n: number }>("select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted");
        if ((w.rows[0]?.n ?? 0) > 0) break;
        if (i > 200) throw new Error("the open never waited on the route lock");
        await new Promise((r) => setTimeout(r, 25));
      }
      // The gate closes and commits while the request waits.
      await asMigrator((c) => c.query("update teka_v2_pilot.runtime_toggle set family_progress = false where id = 1"));
      await holder.query("commit");
      await expectProblem(await pending, 404, "not_found", { field: "pilot", code: "v2_pilot_unavailable" });
    } finally {
      await holder.query("rollback").catch(() => undefined);
      await holder.end();
    }
    expect(await attempts(cid)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ view */

describe("GET view", () => {
  it("owner: fixture day, V2 placement, fixture-calendar offer, three plans without runs; naming a plan is a pure read", async () => {
    const cid = await pilotChild("Mila");
    const r = await api.view(ownerA, cid);
    expect(r.status).toBe(200);
    expectNoStore(r);
    const v = pilotChildViewWire.parse(await body(r));
    expect(v).toMatchObject({
      pilot: "v2_pilot_child",
      pilotVersion: 1,
      childId: cid,
      enabled: true,
      date: { day: "2026-09-03", source: "fixture" },
      access: { canWrite: true, canEnroll: true },
      placement: { source: "v2_enrollment", gradeCode: "PS", academicYearId: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 } },
      enrollmentOffer: { academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 } },
      session: null,
    });
    expect(v.placement.enrollmentId).toMatch(/^[0-9a-f-]{36}$/);
    expect(v.plans).toEqual([
      { lessonVersionId: edMain, slot: 1, gradeCode: "PS", date: "2026-09-03", titleFr: LESSON.titleFr, summaryFr: LESSON.parentSummaryFr, activityCount: 3, duringVacation: false, run: null },
      expect.objectContaining({ lessonVersionId: edClosed, slot: 2, run: null }),
      expect.objectContaining({ lessonVersionId: edResume, slot: 3, run: null }),
    ]);
    const s = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`)));
    expect(s.session).toMatchObject({ lessonVersionId: edMain, lesson: { lessonId: KEY_MAIN, version: 1 }, snapshot: null, history: [], media: { illustrations: {}, audio: {} } });
    expect(s.session?.lesson.content).toEqual(LESSON);
    expect(await attempts(cid)).toEqual([]);
  });

  it("422 for an invalid or repeated lessonVersionId (after identity); an unknown one is simply no session", async () => {
    const cid = await pilotChild("Iris");
    await expectProblem(await api.view(ownerA, cid, "?lessonVersionId=%2Fetc"), 422, "validation_failed", { field: "lessonVersionId", code: "invalid_lesson_version_id" });
    await expectProblem(await api.view(ownerA, cid, `?lessonVersionId=${edMain}&lessonVersionId=${edMain}`), 422, "validation_failed");
    await expectProblem(await api.view(null, cid, "?lessonVersionId=%2Fetc"), 401, "unauthenticated");
    expect(pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${randomUUID()}`))).session).toBeNull();
  });

  it("a V1-only child: v1_level_mapping placement, no plans; open is 409 enrollment_closed", async () => {
    const cid = await v1Child(ownerA, hidA, "Sacha");
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v.placement).toEqual({ source: "v1_level_mapping", gradeCode: "PS", academicYearId: YEAR, calendar: null, enrollmentId: null });
    expect(v.plans).toEqual([]);
    await expectProblem(await open(ownerA, cid, edMain), 409, "enrollment_closed", { field: "placement", code: "v2_enrollment_required" });
    expect(await attempts(cid)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ media */

/**
 * A FICTIONAL fixture media manifest for LESSON (no bytes are written: the family session only resolves the
 * manifest; the bytes are the media route's concern). One entry per pinned ref, with the pinned digest, the kind of
 * its use and, for text-bearing audio roles, the exact activity text as transcript. `drop` omits one ref.
 */
function fixtureManifest(drop?: string): unknown {
  const activities = new Map(LESSON.activities.map((a) => [a.key, a] as const));
  const assets = new Map<string, Record<string, unknown>>();
  for (const u of pilotMediaUses(LESSON)) {
    const key = mediaRefKey(u.ref);
    if (key === drop || assets.has(key)) continue;
    const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: 1024, releaseEligibility: "isolated_evaluation_only" };
    if (u.kind === "illustration") {
      assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "FICTIF : illustration de test", widthPx: 256, heightPx: 256 });
    } else {
      const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const text = field ? activities.get(u.activityKey)?.[field] : undefined;
      assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "FICTIF : transcription de test", durationMs: 1200 });
    }
  }
  return { schema: "teka-v2-pilot-media/1", assets: [...assets.values()] };
}

describe("session media (fixture manifest)", () => {
  let dir: string;
  const USES = pilotMediaUses(LESSON);
  const ILLU = [...new Set(USES.filter((u) => u.kind === "illustration").map((u) => mediaRefKey(u.ref)))].sort();
  const AUDIO = [...new Set(USES.filter((u) => u.kind === "audio").map((u) => mediaRefKey(u.ref)))].sort();
  const SRC = (cid: string) => new RegExp(`^/api/v2/pilot/media/[0-9a-f]{64}\\?child=${cid}$`);

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-v2-family-media-")));
    process.env[PILOT_MEDIA_ROOT_ENV] = dir;
  });
  afterEach(() => {
    delete process.env[PILOT_MEDIA_ROOT_ENV];
    rmSync(dir, { recursive: true, force: true });
  });

  it("a valid manifest: GET session and POST open carry every pinned ref as a same-origin src for THIS child, no path", async () => {
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(fixtureManifest()));
    const cid = await pilotChild("Aya");
    const raw = await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`));
    expect(JSON.stringify(raw)).not.toContain(dir);
    const media = pilotChildViewWire.parse(raw).session!.media;
    expect(Object.keys(media.illustrations).sort()).toEqual(ILLU);
    expect(Object.keys(media.audio).sort()).toEqual(AUDIO);
    for (const u of USES) {
      const e = u.kind === "illustration" ? media.illustrations[mediaRefKey(u.ref)]! : media.audio[mediaRefKey(u.ref)]!;
      expect(e.src).toBe(`/api/v2/pilot/media/${u.ref.sha256}?child=${cid}`);
      expect(e.src).toMatch(SRC(cid));
    }
    for (const a of Object.values(media.illustrations)) expect(a).toEqual({ src: expect.any(String) as string, altFr: "FICTIF : illustration de test", widthPx: 256, heightPx: 256 });

    const o = await open(ownerA, cid, edMain);
    expect(o.status).toBe(201);
    const opened = pilotOpenResultWire.parse(await body(o)).session.media;
    expect(opened).toEqual(media);
  });

  it("no manifest file, an invalid manifest, or one missing a pinned ref: empty media (all-or-nothing), never an error", async () => {
    const cid = await pilotChild("Tom");
    const mediaOf = async () => {
      const r = await api.view(ownerA, cid, `?lessonVersionId=${edMain}`);
      expect(r.status).toBe(200);
      const raw = await body(r);
      expect(JSON.stringify(raw)).not.toContain(dir);
      return pilotChildViewWire.parse(raw).session!.media;
    };
    expect(await mediaOf()).toEqual({ illustrations: {}, audio: {} });
    writeFileSync(path.join(dir, "manifest.json"), "{ not json");
    expect(await mediaOf()).toEqual({ illustrations: {}, audio: {} });
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(fixtureManifest(AUDIO[0])));
    expect(await mediaOf()).toEqual({ illustrations: {}, audio: {} });
  });
});

/* ------------------------------------------------------------------ authorisation */

describe("households, grants and roles", () => {
  it("another household's owner: the same 404 for view and writes, nothing learned, nothing written", async () => {
    const cid = await pilotChild("Yaël");
    const s = await openSnap(ownerA, cid, edMain);
    const unknown = randomUUID();
    for (const target of [cid, unknown]) {
      await expectProblem(await api.view(ownerB, target), 404, "not_found");
      await expectProblem(await open(ownerB, target, edMain), 404, "not_found");
      await expectProblem(await api.post(ownerB, target, transition(s, { type: "start", activityKey: PLAY[0]![0] })), 404, "not_found");
    }
    // A run key of household A named under household B's own child: still the generic 404.
    const other = await withHousehold("v2p.owner.c", "Foyer C");
    const theirs = await v1Child(other.a, other.hid, "Bo");
    await expectProblem(await api.post(other.a, theirs, transition(s, { type: "start", activityKey: PLAY[0]![0] })), 409, "enrollment_closed");
    const rows = await attempts(cid);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.revision).toBe(1);
    await expectProblem(await api.view(null, cid), 401, "unauthenticated");
  });

  it("read-grant caregiver: sees plans and run summaries read-only (no enrollment id), may not open or transition (403)", async () => {
    const cid = await pilotChild("Aya");
    await grant(careRead, cid, "read");
    const s = await openSnap(ownerA, cid, edMain);
    const v = pilotChildViewWire.parse(await body(await api.view(careRead, cid, `?lessonVersionId=${edMain}`)));
    expect(v.access).toEqual({ canWrite: false, canEnroll: false });
    expect(v.enrollmentOffer).toBeNull();
    expect(v.placement.enrollmentId).toBeNull();
    expect(v.plans[0]!.run).toEqual({ key: s.key, stage: "intro", activityIndex: 0 });
    expect(v.session?.snapshot).toEqual(s);
    await expectProblem(await open(careRead, cid, edMain), 403, "forbidden");
    await expectProblem(await api.post(careRead, cid, transition(s, { type: "start", activityKey: PLAY[0]![0] })), 403, "forbidden");
    expect((await attempts(cid))[0]!.revision).toBe(1);
  });

  it("record-grant caregiver: may start and progress a run (recorded as themselves), but never enroll", async () => {
    const cid = await pilotChild("Timo");
    await grant(careRecord, cid, "record");
    const v = pilotChildViewWire.parse(await body(await api.view(careRecord, cid)));
    expect(v.access).toEqual({ canWrite: true, canEnroll: false });
    const s = await openSnap(careRecord, cid, edMain);
    const n = await step(careRecord, cid, s, { type: "start", activityKey: PLAY[0]![0] });
    expect(n.status).toBe("applied");
    const rows = await attempts(cid);
    expect(rows[0]!.created_by_user_id).toBe(careRecord.actor.userId);
    const ev = await fixtureExec(t, "select recorded_by_user_id::text as u from teka_v2_pilot.attempt_event where attempt_id = $1 order by revision", [rows[0]!.id]);
    expect(ev.rows.map((x) => (x as { u: string }).u)).toEqual([careRecord.actor.userId, careRecord.actor.userId]);
  });

  it("mutating guards: a foreign Origin and an unknown body field are refused before any transaction", async () => {
    const cid = await pilotChild("Ines");
    const foreign = await api.post(ownerA, cid, { type: "open", lessonVersionId: edMain }, { origin: "https://evil.example" });
    expect(foreign.status).toBe(403);
    await expectProblem(await api.post(ownerA, cid, { type: "open", lessonVersionId: edMain, extra: 1 }), 422, "unknown_field");
    await expectProblem(await open(ownerA, cid, randomUUID()), 404, "not_found", { field: "lessonVersionId", code: "lesson_not_offered" });
    expect(await attempts(cid)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ runs */

describe("open, transitions, idempotency and concurrency", () => {
  it("open creates run 1 (201), a resend resumes it (200); a full play completes it with a de-identified summary", async () => {
    const cid = await pilotChild("Lou");
    const first = await open(ownerA, cid, edMain);
    expect(first.status).toBe(201);
    const s0 = pilotOpenResultWire.parse(await body(first)).session.snapshot as Snap;
    expect(s0).toMatchObject({ lessonId: KEY_MAIN, lessonVersion: 1, revision: 1, sequence: 0, activityIndex: 0, stage: "intro", lastResult: null, transition: null });
    const again = await open(ownerA, cid, edMain);
    expect(again.status).toBe(200);
    expect(pilotOpenResultWire.parse(await body(again)).session.snapshot).toEqual(s0);

    const done = await playAll(ownerA, cid, s0);
    expect(done).toMatchObject({ stage: "complete", activityIndex: 3, revision: 11, sequence: 10 });
    const [row] = await attempts(cid);
    expect(row).toMatchObject({ state: "completed", cursor: 3, revision: 11 });
    expect(row!.summary).toEqual({ schema: "teka-v2-pilot-summary/1", outcome: "completed", run: 1, replay: false, activityCount: 3, activitiesCompleted: 3, objectiveIds: [OBJECTIVE] });
    expect(await historyCount(row!.id)).toBe(11);
    // Nothing of the child's answers is stored: only digests.
    const raw = await fixtureExec(t, "select progress::text as p from teka_v2_pilot.lesson_attempt where id = $1", [row!.id]);
    expect((raw.rows[0] as { p: string }).p).not.toContain("choiceKey");

    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`)));
    expect(v.plans[0]!.run).toEqual({ key: s0.key, stage: "complete", activityIndex: 3 });
    expect(v.session?.history).toEqual([expect.objectContaining({ stage: "complete", activityIndex: 3, replay: false, completedAt: expect.any(String) as string })]);
    // A completed run is only answered as-is: any further transition is a conflict, nothing written.
    const c = await step(ownerA, cid, done, { type: "advance", activityKey: PLAY[2]![0] });
    expect(c).toEqual({ status: "conflict", snapshot: done });
  });

  it("not assessed (TEKA-V2-P07D): « skip / audio_unavailable » passes a judged activity WITHOUT a result, stored by key and left out of the summary; refused anywhere else", async () => {
    const cid = await pilotChild("Nina");
    const s0 = await openSnap(ownerA, cid, edMain);
    const [k0] = PLAY[0]!;
    const [k1, right1] = PLAY[1]!;
    const skip = (activityKey: string, reason = "audio_unavailable") => ({ type: "skip", activityKey, reason });
    // Not on an introduction, never with another reason (strict wire), never for another activity.
    expect(await step(ownerA, cid, s0, skip(k0))).toEqual({ status: "conflict", snapshot: s0 });
    const s1 = (await step(ownerA, cid, s0, { type: "start", activityKey: k0 })).snapshot;
    expect((await api.post(ownerA, cid, transition(s1, skip(k0, "bored")))).status).toBe(422);
    expect((await api.post(ownerA, cid, transition(s1, { ...skip(k0), result: "correct" }))).status).toBe(422);
    expect(await step(ownerA, cid, s1, skip(k1))).toEqual({ status: "conflict", snapshot: s1 });
    // Applied: the next introduction, no result at all (never "correct" / "retry").
    const s2 = await step(ownerA, cid, s1, skip(k0));
    expect(s2.status).toBe("applied");
    expect(s2.snapshot).toMatchObject({ activityIndex: 1, stage: "intro", lastResult: null, transition: "skip", revision: s1.revision + 1, notAssessed: [k0] });
    // 07-D review MINOR-2: a reload (open again) returns the same list, so the « non évaluée » marks survive.
    expect((await openSnap(ownerA, cid, edMain)).notAssessed).toEqual([k0]);
    const id = s2.snapshot.key;
    const row = await attemptRow(id);
    // TEKA-V2-P07D.1 (TD-32): progress keeps the exact 07-C shape ("skip" stored as "advance", no notAssessed key); the
    // fact lives in one 0031 side row tied to that revision. The 07-C strict reader accepts the stored document.
    expect(row.progress).toEqual({ schema: "teka-v2-pilot-progress/1", run: 1, snapshot: { sequence: s2.snapshot.sequence, activityIndex: 1, stage: "intro", lastResult: null, transition: "advance" } });
    expect(strict07c.safeParse(row.progress).success).toBe(true);
    expect(await sideRows(id)).toEqual([{ activity_index: 0, activity_key: k0, sequence: s2.snapshot.sequence, revision: s2.snapshot.revision, reason: "audio_unavailable" }]);
    expect(row.cursor).toBe(1);
    // An identical resend is answered as-is (nothing written twice).
    const resend = await api.post(ownerA, cid, transition(s1, skip(k0)));
    expect(resend.status).toBe(200);
    expect((await attemptRow(id)).revision).toBe(s2.snapshot.revision);
    expect(await sideRows(id)).toHaveLength(1);
    // Side rows are immutable (even for the superuser fixture handle: the guard trigger runs).
    await expect(fixtureExec(t, "update teka_v2_pilot.attempt_not_assessed set reason = reason where attempt_id = $1", [id])).rejects.toThrow(/immutable/);
    // A solved activity was already answered: it cannot be skipped afterwards.
    let s = (await step(ownerA, cid, s2.snapshot, { type: "start", activityKey: k1 })).snapshot;
    s = (await step(ownerA, cid, s, choose(k1, right1))).snapshot;
    expect(await step(ownerA, cid, s, skip(k1))).toEqual({ status: "conflict", snapshot: s });
    s = (await step(ownerA, cid, s, { type: "advance", activityKey: k1 })).snapshot;
    // The last activity is skipped too: the run completes, the summary counts only the answered activity.
    const [k2] = PLAY[2]!;
    s = (await step(ownerA, cid, s, { type: "start", activityKey: k2 })).snapshot;
    const done = (await step(ownerA, cid, s, skip(k2))).snapshot;
    expect(done).toMatchObject({ stage: "complete", activityIndex: 3, lastResult: null, notAssessed: [k0, k2] });
    const [final] = await attempts(cid);
    expect(final).toMatchObject({ state: "completed", cursor: 3 });
    expect(final!.summary).toEqual({ schema: "teka-v2-pilot-summary/1", outcome: "completed", run: 1, replay: false, activityCount: 3, activitiesCompleted: 1, activitiesNotAssessed: 2, activitiesAssessed: 1, objectiveIds: [OBJECTIVE] });
    const finalRow = await attemptRow(id);
    expect(finalRow.progress).not.toHaveProperty("notAssessed");
    expect(strict07c.safeParse(finalRow.progress).success).toBe(true);
    expect((await sideRows(id)).map((r) => [r.activity_index, r.activity_key])).toEqual([[0, k0], [2, k2]]);
    // 07-D review MAJOR-1: one activity was assessed, so the plan and the history show « Terminée » with the counts
    // (07-D.1: assessed and not assessed, separately).
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`)));
    expect(v.plans[0]!.run).toEqual({ key: id, stage: "complete", activityIndex: 3, notAssessed: 2, assessed: 1 });
    expect(v.session?.history[0]).toMatchObject({ stage: "complete", notAssessed: 2 });
    expect(v.session?.history[0]?.unassessed).toBeUndefined();
  });

  it("not assessed (07-D review MAJOR-1): a run with EVERY judged activity skipped is marked unassessed on the plan and in the history", async () => {
    const cid = await pilotChild("Noa");
    let s = await openSnap(ownerA, cid, edMain);
    for (const [k] of PLAY) {
      s = (await step(ownerA, cid, s, { type: "start", activityKey: k })).snapshot;
      s = (await step(ownerA, cid, s, { type: "skip", activityKey: k, reason: "audio_unavailable" })).snapshot;
    }
    expect(s).toMatchObject({ stage: "complete", notAssessed: PLAY.map(([k]) => k) });
    const [row] = await attempts(cid);
    expect(row!.summary).toMatchObject({ activitiesCompleted: 0, activitiesNotAssessed: 3, activitiesAssessed: 0 });
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`)));
    expect(v.plans[0]!.run).toEqual({ key: s.key, stage: "complete", activityIndex: 3, notAssessed: 3, assessed: 0, unassessed: true });
    expect(v.session?.history[0]).toMatchObject({ stage: "complete", notAssessed: 3, unassessed: true });
  });

  it("TD-32 (07-D.1): a run stored in the LEGACY 07-D shape stays readable, continues in that shape, and is counted unreadable-by-07-C; side rows are guarded", async () => {
    const cid = await pilotChild("Lino");
    let s = await openSnap(ownerA, cid, edMain);
    const [k0] = PLAY[0]!;
    const [k1, right1] = PLAY[1]!;
    const [k2] = PLAY[2]!;
    s = (await step(ownerA, cid, s, { type: "start", activityKey: k0 })).snapshot;
    s = (await step(ownerA, cid, s, { type: "skip", activityKey: k0, reason: "audio_unavailable" })).snapshot;
    const id = s.key;
    // LABELLED FIXTURE (disposable DB, superuser, triggers off for this one statement): turn this run into the exact row
    // the 07-D application writes (progress.notAssessed + transition "skip", no side row). The REAL 07-D rows are
    // produced by the 07-D build in the app-rollback demonstration (docs/v2-phase07d1/player/ROLLBACK.md).
    await fixtureExec(
      t,
      `begin; set local session_replication_role = replica;
       delete from teka_v2_pilot.attempt_not_assessed where attempt_id = '${id}'::uuid;
       update teka_v2_pilot.lesson_attempt set progress = jsonb_set(progress || jsonb_build_object('notAssessed', jsonb_build_array('${k0}')), '{snapshot,transition}', '"skip"') where id = '${id}'::uuid;
       commit;`,
    );
    expect(strict07c.safeParse((await attemptRow(id)).progress).success).toBe(false);
    // The 07-D.1 reader: same snapshot as 07-D produced (skip, notAssessed), never rewritten on read.
    const reopened = await openSnap(ownerA, cid, edMain);
    expect(reopened).toMatchObject({ key: id, transition: "skip", notAssessed: [k0] });
    // The counter sees it (migrator, read only, counts only).
    expect((await compatCounts()).unreadableBy07c).toEqual({ in_progress: 1, completed: 0, ended: 0 });
    // Continuing keeps the legacy shape (no mixed sources): the next skip goes into progress, not into a side row.
    s = (await step(ownerA, cid, reopened, { type: "start", activityKey: k1 })).snapshot;
    s = (await step(ownerA, cid, s, choose(k1, right1))).snapshot;
    s = (await step(ownerA, cid, s, { type: "advance", activityKey: k1 })).snapshot;
    s = (await step(ownerA, cid, s, { type: "start", activityKey: k2 })).snapshot;
    s = (await step(ownerA, cid, s, { type: "skip", activityKey: k2, reason: "audio_unavailable" })).snapshot;
    expect(s).toMatchObject({ stage: "complete", notAssessed: [k0, k2] });
    expect((await attemptRow(id)).progress).toMatchObject({ notAssessed: [k0, k2] });
    expect(await sideRows(id)).toEqual([]);
    const [row] = await attempts(cid);
    expect(row!.summary).toMatchObject({ activitiesNotAssessed: 2, activitiesAssessed: 1 });
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`)));
    expect(v.plans[0]!.run).toMatchObject({ notAssessed: 2, assessed: 1 });
    expect((await compatCounts()).unreadableBy07c).toMatchObject({ completed: 1 });
  });

  it("TD-32 (07-D.1): the 0031 side table refuses a row not tied to a skip of that revision and any update; the migrator reads nothing without the transaction-id GUC (a forged value opens nothing); teka_app cannot run the counter", async () => {
    const cid = await pilotChild("Sacha");
    let s = await openSnap(ownerA, cid, edMain);
    const [k0, right0] = PLAY[0]!;
    s = (await step(ownerA, cid, s, { type: "start", activityKey: k0 })).snapshot;
    const id = s.key;
    // As teka_app with the owner's request context, through the real write path's role: a row not tied to a skip of
    // this revision is refused (the run is at "start", not at a skip "advance").
    const forge = await asAppCtx(ownerA, cid, async (c) =>
      c.query(
        `insert into teka_v2_pilot.attempt_not_assessed (attempt_id, household_id, child_id, activity_index, activity_key, sequence, revision, reason, recorded_by_user_id)
         select id, household_id, child_id, 0, $2, $3, revision, 'audio_unavailable', $4 from teka_v2_pilot.lesson_attempt where id = $1::uuid`,
        [id, k0, s.sequence, ownerA.actor.userId],
      ),
    );
    expect(forge).toMatchObject({ code: "23514" });
    s = (await step(ownerA, cid, s, choose(k0, right0))).snapshot;
    const s2 = (await step(ownerA, cid, s, { type: "advance", activityKey: k0 })).snapshot;
    expect(s2.notAssessed).toBeUndefined();
    expect(await sideRows(id)).toEqual([]);
    // The migrator without the gate sees no attempt and no side row (FORCE RLS; the compat policy is gated), and a forged
    // value opens nothing. NOT a confidentiality boundary against the migrator itself (07-D.1 review M1): a migrator
    // session that sets the GUC to its own transaction id reads the rows, as with 0030's teka_superadmin.reading(); the
    // migrator owns these tables and could disable RLS anyway. The gate keeps the read out of ordinary migrator sessions.
    const seen = await asMigrator(async (c) => {
      const a = await c.query("select count(*)::int as n from teka_v2_pilot.lesson_attempt");
      const b = await c.query("select count(*)::int as n from teka_v2_pilot.attempt_not_assessed");
      await c.query("select set_config('teka_v2_pilot.compat_reading', 'forged', true)");
      const d = await c.query("select count(*)::int as n from teka_v2_pilot.lesson_attempt");
      return [(a.rows[0] as { n: number }).n, (b.rows[0] as { n: number }).n, (d.rows[0] as { n: number }).n];
    });
    expect(seen).toEqual([0, 0, 0]);
    // teka_app cannot call the counter.
    expect(await asAppCtx(ownerA, cid, (c) => c.query("select teka_v2_pilot.rollback_compat_counts()"))).toMatchObject({ code: "42501" });
  });

  it("never trusts the client: stale or ahead revision / sequence, wrong activity, invalid answer", async () => {
    const cid = await pilotChild("Remi");
    const s0 = await openSnap(ownerA, cid, edMain);
    const [k0] = PLAY[0]!;
    const s1 = (await step(ownerA, cid, s0, { type: "start", activityKey: k0 })).snapshot;
    expect(await step(ownerA, cid, s1, choose(k0, "pomme"), { revision: 1 })).toEqual({ status: "conflict", snapshot: s1 });
    expect(await step(ownerA, cid, s1, choose(k0, "pomme"), { revision: 99, sequence: 99 })).toEqual({ status: "conflict", snapshot: s1 });
    expect(await step(ownerA, cid, s1, choose(PLAY[1]![0], "fleur"))).toEqual({ status: "conflict", snapshot: s1 });
    expect(await step(ownerA, cid, s1, { type: "advance", activityKey: k0 })).toEqual({ status: "conflict", snapshot: s1 });
    const inv = await step(ownerA, cid, s1, choose(k0, "licorne"));
    expect([inv.status, inv.snapshot.stage, inv.snapshot.lastResult, inv.snapshot.revision]).toEqual(["applied", "practice", "invalid", 3]);
    const bad = await api.post(ownerA, cid, transition(inv.snapshot, { type: "answer", activityKey: k0, answer: { kind: "listen_and_choose", choiceKey: "pomme", score: 1 } }));
    await expectProblem(bad, 422, "unknown_field");
    expect((await attempts(cid))[0]).toMatchObject({ revision: 3, cursor: 0, state: "in_progress" });
  });

  it("an identical resend is answered with the same snapshot and writes nothing (Idempotent-Replay)", async () => {
    const cid = await pilotChild("Zoé");
    const s0 = await openSnap(ownerA, cid, edMain);
    const reqBody = transition(s0, { type: "start", activityKey: PLAY[0]![0] });
    const a = await api.post(ownerA, cid, reqBody);
    const b = await api.post(ownerA, cid, reqBody);
    expect(a.status).toBe(200);
    expect(b.headers.get("idempotent-replay")).toBe("true");
    expect(pilotTransitionOutcomeWire.parse(await body(b)).outcome).toEqual(pilotTransitionOutcomeWire.parse(await body(a)).outcome);
    expect((await attempts(cid))[0]!.revision).toBe(2);
  });

  it("concurrent identical transitions apply once; concurrent opens create one run", async () => {
    const cid = await pilotChild("Nina");
    const opens = await Promise.all([0, 1, 2].map(() => open(ownerA, cid, edMain)));
    expect(opens.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    const keys = new Set<string>();
    for (const r of opens) keys.add((pilotOpenResultWire.parse(await body(r)).session.snapshot as Snap).key);
    expect(keys.size).toBe(1);
    const s0 = await openSnap(ownerA, cid, edMain);
    const reqBody = transition(s0, { type: "start", activityKey: PLAY[0]![0] });
    const [x, y] = await Promise.all([api.post(ownerA, cid, reqBody), api.post(ownerA, cid, reqBody)]);
    const ox = pilotTransitionOutcomeWire.parse(await body(x)).outcome;
    const oy = pilotTransitionOutcomeWire.parse(await body(y)).outcome;
    expect([ox.status, oy.status]).toEqual(["applied", "applied"]);
    expect(ox).toEqual(oy);
    const rows = await attempts(cid);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.revision).toBe(2);
    expect(await historyCount(rows[0]!.id)).toBe(2);
  });

  it("replay: bound to a completed run key; refused before completion; after it a NEW run (201) next to the untouched completed one; a resend answers the same run (200)", async () => {
    const cid = await pilotChild("Odin");
    const s0 = await openSnap(ownerA, cid, edMain);
    // The intent always names the run it starts from.
    await expectProblem(await api.post(ownerA, cid, { type: "open", lessonVersionId: edMain, replay: true }), 422, "validation_failed", {
      field: "replayFromKey",
      code: "replay_from_key_required",
    });
    await expectProblem(await open(ownerA, cid, edMain, s0.key), 409, "version_conflict", { field: "replay", code: "replay_requires_complete" });
    await expectProblem(await open(ownerA, cid, edMain, randomUUID()), 404, "not_found", { field: "replayFromKey", code: "run_not_found" });
    await expectProblem(await open(ownerA, cid, edResume, s0.key), 409, "version_conflict", { field: "replayFromKey", code: "replay_run_mismatch" });
    expect(await attempts(cid)).toHaveLength(1);

    const done = await playAll(ownerA, cid, s0);
    const completedBefore = await attemptRow(done.key);
    const created = await open(ownerA, cid, edMain, done.key);
    expect(created.status).toBe(201);
    const r1 = pilotOpenResultWire.parse(await body(created)).session;
    expect(r1.snapshot).toMatchObject({ lessonId: KEY_MAIN, lessonVersion: 1, revision: 1, sequence: 0, activityIndex: 0, stage: "intro" });
    expect(r1.snapshot!.key).not.toBe(done.key);
    expect(r1.history).toEqual([
      expect.objectContaining({ replay: true, stage: "intro", activityIndex: 0, completedAt: null }),
      expect.objectContaining({ replay: false, stage: "complete", activityIndex: 3, completedAt: expect.any(String) as string }),
    ]);

    // The same intent again (a retry): the same successor, nothing written.
    const again = await open(ownerA, cid, edMain, done.key);
    expect(again.status).toBe(200);
    expect(again.headers.get("idempotent-replay")).toBe("true");
    expect(pilotOpenResultWire.parse(await body(again)).session.snapshot).toEqual(r1.snapshot);

    const rows = await attempts(cid);
    expect(rows.map((r) => [r.id, r.state])).toEqual([
      [done.key, "completed"],
      [r1.snapshot!.key, "in_progress"],
    ]);
    // The first run is immutable: the row and its 11 history rows are exactly as completed.
    expect(await attemptRow(done.key)).toEqual(completedBefore);
    expect(await historyCount(done.key)).toBe(11);
    expect(await historyCount(r1.snapshot!.key)).toBe(1);
    expect(rows[0]!.summary).toMatchObject({ outcome: "completed", run: 1, replay: false });

    // The plan now names the replay run; a plain open resumes it (start / resume unchanged).
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v.plans[0]!.run).toEqual({ key: r1.snapshot!.key, stage: "intro", activityIndex: 0 });
    const resumed = await open(ownerA, cid, edMain);
    expect(resumed.status).toBe(200);
    expect(pilotOpenResultWire.parse(await body(resumed)).session.snapshot).toEqual(r1.snapshot);
    // Another child's run key is not this child's run.
    const other = await pilotChild("Oda");
    await expectProblem(await open(ownerA, other, edMain, done.key), 404, "not_found", { field: "replayFromKey", code: "run_not_found" });
    expect(await attempts(other)).toEqual([]);
  });

  it("concurrent replays of the same completed run create ONE run; every answer names it", async () => {
    const cid = await pilotChild("Iris");
    const done = await playAll(ownerA, cid, await openSnap(ownerA, cid, edMain));
    const before = await attemptRow(done.key);
    const rs = await Promise.all([0, 1, 2].map(() => open(ownerA, cid, edMain, done.key)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    const keys = new Set<string>();
    for (const r of rs) keys.add((pilotOpenResultWire.parse(await body(r)).session.snapshot as Snap).key);
    expect(keys.size).toBe(1);
    expect(keys.has(done.key)).toBe(false);
    const rows = await attempts(cid);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.state)).toEqual(["completed", "in_progress"]);
    expect(await attemptRow(done.key)).toEqual(before);
  });

  it("a delayed resend after the replay run finished answers that finished run (no third run); a further replay needs the newest run's key", async () => {
    const cid = await pilotChild("Yann");
    const done1 = await playAll(ownerA, cid, await openSnap(ownerA, cid, edMain));
    const first = await open(ownerA, cid, edMain, done1.key);
    expect(first.status).toBe(201);
    const s2 = pilotOpenResultWire.parse(await body(first)).session.snapshot as Snap;
    const done2 = await playAll(ownerA, cid, s2);
    expect(done2).toMatchObject({ key: s2.key, stage: "complete" });
    const row1 = await attemptRow(done1.key);
    const row2 = await attemptRow(done2.key);

    // The old request arrives late: its one successor (now complete) is the answer, nothing is created.
    const late = await open(ownerA, cid, edMain, done1.key);
    expect(late.status).toBe(200);
    expect(late.headers.get("idempotent-replay")).toBe("true");
    expect(pilotOpenResultWire.parse(await body(late)).session.snapshot).toEqual(done2);
    expect((await attempts(cid)).map((r) => r.state)).toEqual(["completed", "completed"]);
    expect((await attempts(cid))[1]!.summary).toMatchObject({ outcome: "completed", run: 2, replay: true });

    // A new replay is asked from the newest completed run.
    const third = await open(ownerA, cid, edMain, done2.key);
    expect(third.status).toBe(201);
    const s3 = pilotOpenResultWire.parse(await body(third)).session;
    expect(s3.snapshot).toMatchObject({ stage: "intro", revision: 1 });
    expect(new Set([done1.key, done2.key, s3.snapshot!.key]).size).toBe(3);
    expect(s3.history.map((x) => [x.replay, x.stage])).toEqual([
      [true, "intro"],
      [true, "complete"],
      [false, "complete"],
    ]);
    // Older intents keep answering their own successor; nothing else is ever created or rewritten.
    expect(pilotOpenResultWire.parse(await body(await open(ownerA, cid, edMain, done1.key))).session.snapshot).toEqual(done2);
    expect(pilotOpenResultWire.parse(await body(await open(ownerA, cid, edMain, done2.key))).session.snapshot).toEqual(s3.snapshot);
    expect(await attempts(cid)).toHaveLength(3);
    expect(await attemptRow(done1.key)).toEqual(row1);
    expect(await attemptRow(done2.key)).toEqual(row2);
  });
});

/* ------------------------------------------------------------------ withdrawn / superseded editions */

describe("superseded editions (resume policy decided by SQL)", () => {
  it("closed (TEKA-V2-P07B1 TD-3, 0028): the in-progress run is NOT offered « Reprendre »; the successor is offered and starts directly, ending the old run as-is; history stays readable", async () => {
    const cid = await pilotChild("Malo");
    const stale = await pilotChild("Lia");
    const s0 = await openSnap(ownerA, cid, edClosed);
    await step(ownerA, cid, s0, { type: "start", activityKey: PLAY[0]![0] });
    const t0 = await openSnap(ownerA, stale, edClosed);
    const t1 = (await step(ownerA, stale, t0, { type: "start", activityKey: PLAY[0]![0] })).snapshot;
    const successor = await publishEdition(KEY_CLOSED, 2, 2, fixtureLesson("Les mots du jardin bis"), { id: edClosed, policy: "closed" });

    // Without 0028's function (EXECUTE revoked here, as on a database that does not hold 0028): the 07-B fallback, the
    // old run is still offered and the guard decides on its next write.
    await asMigrator((c) => c.query("revoke execute on function teka_v2_pilot.edition_resumable(uuid) from teka_app"));
    try {
      const fallback = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
      expect(fallback.plans.find((p) => p.slot === 2)).toMatchObject({ lessonVersionId: edClosed, run: { stage: "practice", activityIndex: 0 } });
    } finally {
      await asMigrator((c) => c.query("grant execute on function teka_v2_pilot.edition_resumable(uuid) to teka_app"));
    }

    // With 0028: the successor, with no run (« Commencer », never « Reprendre »).
    const v1 = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v1.plans.find((p) => p.slot === 2)).toMatchObject({ lessonVersionId: successor, run: null, titleFr: "Les mots du jardin bis" });
    await expectProblem(await open(ownerA, cid, edClosed), 404, "not_found", { field: "lessonVersionId", code: "lesson_not_offered" });
    const started = await open(ownerA, cid, successor);
    expect(started.status).toBe(201);
    expect(pilotOpenResultWire.parse(await body(started)).session.snapshot).toMatchObject({ lessonVersion: 2, activityIndex: 0 });
    const rows = await attempts(cid);
    expect(rows.map((r) => [r.edition_id, r.state, r.cursor])).toEqual([
      [edClosed, "ended", 0],
      [successor, "in_progress", 0],
    ]);
    expect(rows[0]!.summary).toMatchObject({ outcome: "ended", activitiesCompleted: 0 });
    const hist = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edClosed}`)));
    expect(hist.session).toMatchObject({ lessonVersionId: edClosed, history: [expect.objectContaining({ stage: "practice", completedAt: null })] });

    // A stale client (snapshot of the closed run, e.g. another tab) is still answered by the guard: ended as-is, 409.
    await expectProblem(await api.post(ownerA, stale, transition(t1, choose(PLAY[0]![0], PLAY[0]![1]))), 409, "lesson_not_available", { field: "key", code: "edition_closed" });
    expect((await attempts(stale))[0]).toMatchObject({ edition_id: edClosed, state: "ended", cursor: 0, revision: 3 });
    expect(pilotChildViewWire.parse(await body(await api.view(ownerA, stale))).plans.find((p) => p.slot === 2)).toMatchObject({ lessonVersionId: successor, run: null });
  });

  it("withdrawn, closed, no successor (07-B.1 review MINOR-1): the run is still offered so the guard ends it as-is; nothing stays in progress", async () => {
    const cid = await pilotChild("Noa");
    // Slot 2's current visible edition (the « closed » test's successor), withdrawn below with no successor.
    const edGone = (await asMigrator((c) => c.query<{ id: string }>(
      "select edition_id::text as id from teka_v2_pilot.visible_edition where assignment_date = $1::date and slot = 2 and grade_code = 'PS'", [PILOT_FIXTURE_DAY],
    ))).rows[0]!.id;
    const s0 = await openSnap(ownerA, cid, edGone);
    const s1 = (await step(ownerA, cid, s0, { type: "start", activityKey: PLAY[0]![0] })).snapshot;
    await asMigrator((c) => c.query(
      `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
       select e.id, 'withdrawn', e.content_sha256, null, 'closed', 'test: withdrawn without successor', $2::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition e where e.id = $1::uuid`,
      [edGone, randomUUID()],
    ));
    // Slot 2 has no visible edition any more: the closed run is still offered (not hidden forever) ...
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v.plans.find((p) => p.slot === 2)).toMatchObject({ lessonVersionId: edGone });
    // ... and its next write is ended as-is by the guard, with the friendly code.
    await expectProblem(await api.post(ownerA, cid, transition(s1, choose(PLAY[0]![0], PLAY[0]![1]))), 409, "lesson_not_available", { field: "key", code: "edition_closed" });
    expect((await attempts(cid)).find((r) => r.edition_id === edGone)).toMatchObject({ state: "ended", cursor: 0 });
    // Restore a visible edition on slot 2 for the later tests (a fresh publication, nothing superseded).
    await publishEdition(KEY_CLOSED, 3, 2, fixtureLesson("Les mots du jardin quater"), null);
  });

  it("resume_allowed: the run on the superseded edition continues to completion", async () => {
    const cid = await pilotChild("Elio");
    const s0 = await openSnap(ownerA, cid, edResume);
    await publishEdition(KEY_RESUME, 2, 3, fixtureLesson("Les mots du jardin ter"), { id: edResume, policy: "resume_allowed" });
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v.plans.find((p) => p.slot === 3)?.lessonVersionId).toBe(edResume);
    const done = await playAll(ownerA, cid, s0);
    expect(done.stage).toBe("complete");
    expect((await attempts(cid))[0]).toMatchObject({ edition_id: edResume, state: "completed" });
  });

  it("history is kept across versions: both runs of the old version stay readable, a late resend still answers its successor, a new replay of the old version is not offered", async () => {
    // Last test of the file: it moves the main route (slot 1) to a new version for everyone.
    const cid = await pilotChild("Noé");
    const done1 = await playAll(ownerA, cid, await openSnap(ownerA, cid, edMain));
    const s2 = pilotOpenResultWire.parse(await body(await open(ownerA, cid, edMain, done1.key))).session.snapshot as Snap;
    const done2 = await playAll(ownerA, cid, s2);
    const rows1 = [await attemptRow(done1.key), await attemptRow(done2.key)];

    const next = await publishEdition(KEY_MAIN, 2, 1, fixtureLesson("Les mots du jardin (v2)"), { id: edMain, policy: "closed" });
    const v = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect(v.plans.find((p) => p.slot === 1)).toMatchObject({ lessonVersionId: next, run: null });
    const hist = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${edMain}`)));
    expect(hist.session?.lessonVersionId).toBe(edMain);
    expect(hist.session?.history.map((x) => [x.replay, x.stage])).toEqual([
      [true, "complete"],
      [false, "complete"],
    ]);

    const late = await open(ownerA, cid, edMain, done1.key);
    expect(late.status).toBe(200);
    expect(pilotOpenResultWire.parse(await body(late)).session.snapshot).toEqual(done2);
    await expectProblem(await open(ownerA, cid, edMain, done2.key), 404, "not_found", { field: "lessonVersionId", code: "lesson_not_offered" });
    expect([await attemptRow(done1.key), await attemptRow(done2.key)]).toEqual(rows1);
    expect(await attempts(cid)).toHaveLength(2);
    // The new version starts its own first run.
    expect((await openSnap(ownerA, cid, next)).lessonVersion).toBe(2);
    expect((await attempts(cid)).map((r) => r.edition_id)).toEqual([edMain, edMain, next]);
  });
});

/* ------------------------------------------------------------------ TEKA-V2-P07B1: canonical class, history, resumable flag */

const inContext = <T>(a: Adult, read: (actor: Actor, tx: ContextTx) => Promise<T>) =>
  withActor(req("GET", "/app/pilote/progression", { cookie: a.cookie }), async (actor, ctx) => json(200, { v: await read(actor, ctx.tx) }), { abort: learningAbort });
async function readIn<T>(a: Adult, read: (actor: Actor, tx: ContextTx) => Promise<T>): Promise<T> {
  const r = await inContext(a, read);
  expect(r.status).toBe(200);
  return (await body<{ v: T }>(r)).v;
}

describe("TEKA-V2-P07B1 enrollment: canonical class (TD-1), history after a class change (TD-6), refusal state (TD-13)", () => {
  it("a V2 Moyenne Section child (V1 placeholder PS) is MS on every class read; V1 serves it nothing; a consistent PS child is unchanged", async () => {
    const ms = await v1Child(ownerA, hidA, "Bisi");
    const r = await api.enroll(ownerA, ms, { gradeCode: "MS", academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null });
    expect(r.status).toBe(201);
    const ps = await pilotChild("Amani");
    const got = await readIn(ownerA, async (actor, tx) => {
      const classes = await childClassesOf(tx, hidA);
      return {
        ms: classLabel(classes, { id: ms, archived: false, v1Level: "PS" }),
        ps: classLabel(classes, { id: ps, archived: false, v1Level: "PS" }),
        v2Household: classes.v2Household,
        msToday: await today(tx, actor, ms),
        psToday: await today(tx, actor, ps),
      };
    });
    expect([got.ms, got.ps, got.v2Household]).toEqual(["Moyenne Section", "Petite Section", true]);
    // V1 never treats the PS placeholder as the MS child's class (fallback / rollback): no V1 enrollment, no lesson.
    expect(got.msToday).toMatchObject({ enrollmentId: null, reason: "no_open_enrollment", plannedLesson: null, startable: false });
    expect(got.psToday.enrollmentId).not.toBeNull();
    // The V1 row itself is untouched (still the legacy placeholder): the canonical class lives in the V2 sidecar.
    expect((await fixtureExec(t, "select level from child_enrollment where child_id = $1 and closed_at is null", [ms])).rows).toEqual([{ level: "PS" }]);
  });

  it("a class change keeps every record: current class apart, earlier class in a read-only history with its titles; another household gets the not-available state", async () => {
    const cid = await pilotChild("Kito");
    const v0 = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    const plan = v0.plans[0]!;
    const done = await playAll(ownerA, cid, await openSnap(ownerA, cid, plan.lessonVersionId));
    expect(done.stage).toBe("complete");
    const before = await attempts(cid);
    const moved = await api.enroll(ownerA, cid, {
      gradeCode: "MS",
      academicYear: YEAR,
      calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 },
      startDate: null,
      replaceEnrollmentId: v0.placement.enrollmentId,
    });
    expect(moved.status).toBe(201);
    expect(await attempts(cid)).toEqual(before);

    const progress = await readIn(ownerA, (actor, tx) => pilotProgressView(tx, actor, cid));
    expect(progress.gradeCode).toBe("MS");
    expect(progress.lessons.filter((l) => l.status !== "new")).toEqual([]);
    expect(progress.history).toHaveLength(1);
    expect(progress.history[0]).toMatchObject({ gradeCode: "PS", academicYearId: YEAR });
    // The edition of the earlier class is still readable (0028 lesson_edition_family_history): its title is shown.
    expect(progress.history[0]!.lessons).toEqual([
      expect.objectContaining({ date: plan.date, titleFr: plan.titleFr, status: "completed", runs: 1, activitiesDone: plan.activityCount, activityCount: plan.activityCount }),
    ]);

    // TD-13: a refusal of the child view (here: another household's child) is the page's not-available state.
    expect(await readIn(ownerB, (actor, tx) => refusalAsNull(() => pilotProgressView(tx, actor, cid)))).toBeNull();
    expect(await readIn(ownerB, (actor, tx) => refusalAsNull(() => pilotCalendarView(tx, actor, cid)))).toBeNull();
    expect(await readIn(ownerB, (_actor, tx) => pilotEnrollmentHistory(tx, hidA, cid))).toEqual([]);
  });

  it("TEKA-V2-P07C decision 6: back in the same class after a change, the class starts fresh; calendar, library, daily view and progress agree (earlier completion is a neutral, uncounted marker)", async () => {
    const cid = await pilotChild("Nzuzi");
    const v0 = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    const plan = v0.plans[0]!;
    expect((await playAll(ownerA, cid, await openSnap(ownerA, cid, plan.lessonVersionId))).stage).toBe("complete");
    const change = async (gradeCode: "PS" | "MS", replaceEnrollmentId: string) =>
      api.enroll(ownerA, cid, { gradeCode, academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null, replaceEnrollmentId });
    expect((await change("MS", v0.placement.enrollmentId!)).status).toBe(201);
    const vMs = pilotChildViewWire.parse(await body(await api.view(ownerA, cid)));
    expect((await change("PS", vMs.placement.enrollmentId!)).status).toBe(201);

    // Daily view: the same edition is offered again, with no run of the earlier class (no « Recommencer », no snapshot).
    const v1 = pilotChildViewWire.parse(await body(await api.view(ownerA, cid, `?lessonVersionId=${plan.lessonVersionId}`)));
    expect(v1.placement.enrollmentId).not.toBe(v0.placement.enrollmentId);
    const again = v1.plans.find((p) => p.lessonVersionId === plan.lessonVersionId)!;
    expect(again.run).toBeNull();
    expect(v1.session).toMatchObject({ lessonVersionId: plan.lessonVersionId, snapshot: null, history: [] });

    const got = await readIn(ownerA, async (actor, tx) => ({
      cal: await pilotCalendarView(tx, actor, cid),
      lib: await pilotLibraryView(tx, actor, cid),
      prog: await pilotProgressView(tx, actor, cid),
    }));
    const calLesson = got.cal.days.flatMap((d) => d.lessons).find((l) => l.lessonVersionId === plan.lessonVersionId)!;
    const libEntry = got.lib.entries.find((e) => e.lessonVersionId === plan.lessonVersionId)!;
    const progLesson = got.prog.lessons.find((l) => l.lessonVersionId === plan.lessonVersionId)!;
    // One rule everywhere: status = the current class's (new); the earlier completion is the separate marker.
    expect([calLesson.status, calLesson.doneEarlier]).toEqual(["new", true]);
    expect([libEntry.status, libEntry.doneEarlier]).toEqual(["new", true]);
    expect([progLesson.status, progLesson.doneEarlier, progLesson.runs, progLesson.activitiesDone]).toEqual(["new", true, 0, 0]);
    // Nothing of the earlier class counts toward the current one; it is all under « Classes précédentes ».
    expect(got.prog.lessons.filter((l) => l.status !== "new")).toEqual([]);
    expect(got.cal.days.flatMap((d) => d.lessons).filter((l) => l.status !== "new")).toEqual([]);
    expect(got.prog.history.map((h) => h.gradeCode)).toEqual(["MS", "PS"]);
    expect(got.prog.history[1]!.lessons).toEqual([expect.objectContaining({ editionId: plan.lessonVersionId, status: "completed" })]);

    // Playing it now records it in the CURRENT class: then it is « completed » there and the marker goes away.
    expect((await playAll(ownerA, cid, await openSnap(ownerA, cid, plan.lessonVersionId))).stage).toBe("complete");
    const after = await readIn(ownerA, async (actor, tx) => ({ cal: await pilotCalendarView(tx, actor, cid), lib: await pilotLibraryView(tx, actor, cid) }));
    expect(after.cal.days.flatMap((d) => d.lessons).find((l) => l.lessonVersionId === plan.lessonVersionId)).toMatchObject({ status: "completed", doneEarlier: false });
    expect(after.lib.entries.find((e) => e.lessonVersionId === plan.lessonVersionId)).toMatchObject({ status: "completed", doneEarlier: false });
  });

  it("edition_resumable (0028, hardened by 0029): EXECUTE for teka_app only, SECURITY DEFINER, one boolean per edition (the guard's rule) in a valid request context only, NULL without one and while the family gate is closed; edition_event stays staff-only", async () => {
    const acl = await fixtureExec(
      t,
      `select p.prosecdef as sd, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app, has_function_privilege('public', p.oid, 'EXECUTE') as pub,
              has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor, has_function_privilege('teka_authz', p.oid, 'EXECUTE') as authz,
              pg_get_userbyid(p.proowner) as owner
         from pg_proc p where p.oid = 'teka_v2_pilot.edition_resumable(uuid)'::regprocedure`,
    );
    expect(acl.rows).toEqual([{ sd: true, app: true, pub: false, editor: false, authz: false, owner: "teka_migrator" }]);
    const visible2 = (await fixtureExec(t, "select edition_id::text as id from teka_v2_pilot.visible_edition where slot = 2")).rows[0] as { id: string };
    const app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    try {
      const ask = async (id: string) => (await app.query<{ r: boolean | null }>("select teka_v2_pilot.edition_resumable($1::uuid) as r", [id])).rows[0]!.r;
      // 07-C (migration 0029, 0028 review NOTE-1): without a valid request context the function answers NULL, whatever the id.
      expect([await ask(visible2.id), await ask(edClosed), await ask(edResume), await ask(randomUUID())]).toEqual([null, null, null, null]);
      // In a validated request context (a family adult): one boolean per edition, the guard's rule.
      const askIn = (ids: string[]) =>
        readIn(ownerA, async (_actor, tx) => {
          const out: (boolean | null)[] = [];
          for (const id of ids) out.push((await tx.execute<{ r: boolean | null }>(sql`select teka_v2_pilot.edition_resumable(${id}::uuid) as r`)).rows[0]!.r);
          return out;
        });
      expect(await askIn([visible2.id, edClosed, edResume, randomUUID()])).toEqual([true, false, true, false]);
      // No family read of edition_event is added (staff-only policy: nothing without a staff actor).
      expect((await app.query<{ n: number }>("select count(*)::int as n from teka_v2_pilot.edition_event")).rows[0]!.n).toBe(0);
      await setToggles({ familyRead: false, familyProgress: false });
      expect(await ask(visible2.id)).toBeNull();
      expect(await askIn([visible2.id])).toEqual([null]);
    } finally {
      await app.end();
    }
  });
});
