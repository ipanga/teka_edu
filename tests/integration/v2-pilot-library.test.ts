/**
 * Pilot « Bibliothèque » read model (src/server/v2/pilot/library.ts) as teka_app inside withActor, on a
 * disposable database: authorisation, grade and visibility narrowing, and daily history invariance.
 * All fixtures are FICTIF (same recipe as v2-pilot-family.test.ts).
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as pilotRoute from "@/app/api/v2/pilot/children/[childId]/route";
import * as libraryMediaRoute from "@/app/api/v2/pilot/library-media/[sha256]/route";
import * as dailyMediaRoute from "@/app/api/v2/pilot/media/[sha256]/route";
import { createRevisionRun } from "@/components/v2/pilot-library/revision";
import type { LibraryView } from "@/components/v2/pilot-library/types";
import type { Actor } from "@/server/actor/actor";
import { resetEnvCacheForTests } from "@/server/config/env";
import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { pilotCalendarView, pilotLibraryView, pilotProgressView } from "@/server/v2/pilot/library";
import { PILOT_FIXTURE_DAY_ENV } from "@/server/v2/pilot/fixture-day";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_FIXTURE_MANIFESTS_ENV, PILOT_MEDIA_ROOT_ENV } from "@/server/v2/pilot/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, PILOT_FIXTURE_DAY, pilotChildViewWire, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, verifiedAdult } from "./helpers/flows";
import { fixtureCaregiver, fixtureExec, fixtureGrant } from "./helpers/scenario";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;

type Adult = { cookie: string; actor: Actor };
type Snap = { key: string; revision: number; sequence: number; stage: string };
let ownerA: Adult;
let ownerB: Adult;
let careRead: Adult;
let careRecord: Adult;
let hidA: string;

const YEAR = "2026-2027";
const RELEASE = "fx-v2-library-release";
const OBJECTIVE = "LAN.VOC.PS.01";
const KEY_MAIN = "fx-library-ps-jardin";
const KEY_OTHER = "fx-library-ps-autre";
const KEY_RESUME = "fx-library-ps-reprise";
let edMain: string;
let edOther: string;
let edResume: string;

const P = <T>(v: T) => ({ params: Promise.resolve(v) });

function req(method: string, p: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + p, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
}
const body = async <T>(r: Response) => (await r.json()) as T;

const post = (a: Adult, cid: string, b: unknown) => pilotRoute.POST(req("POST", `/api/v2/pilot/children/${cid}`, { cookie: a.cookie, body: b }), P({ childId: cid }));
const enroll = (a: Adult, cid: string, gradeCode: "PS" | "GS") =>
  enrollmentRoute.POST(
    req("POST", `/api/v2/foundation/children/${cid}/enrollment`, {
      cookie: a.cookie,
      body: { gradeCode, academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null },
    }),
    P({ childId: cid }),
  );

/* ------------------------------------------------------------------ fixtures */

function fixtureLesson(titleFr?: string): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { plannedDate: string; lesson: unknown };
  if (raw.plannedDate !== PILOT_FIXTURE_DAY) throw new Error("the packaged pilot date is not the fixture override day");
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && !("sha256" in o)) o.sha256 = createHash("sha256").update(`${o.mediaId}@${String(o.version)}`).digest("hex");
    return o;
  };
  const lesson = pilotLesson.parse(pin(raw.lesson));
  return titleFr ? pilotLesson.parse({ ...lesson, titleFr }) : lesson;
}
const LESSON = fixtureLesson();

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

async function seedCatalog(): Promise<void> {
  const settings = JSON.stringify({
    schema: "teka-v2-calendar/1",
    id: PILOT_FIXTURE_CALENDAR_PROFILE_ID,
    version: 1,
    jurisdiction: "CD",
    academicYear: YEAR,
    range: { start: "2026-09-01", end: "2027-07-02" },
    eligibleWeekdays: [1, 2, 3, 4, 5],
    defaultVacationPolicy: "recommend",
    jurisdictionTimeZones: ["Africa/Kinshasa"],
    provenance: { referenceTable: "content/v2/foundations/fixture-calendar.csv", note: "FICTIF : calendrier de test, aucune donnée réelle." },
    holidays: [],
    vacations: [],
  });
  await asMigrator(async (c) => {
    await c.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, $3)", [PILOT_FIXTURE_CALENDAR_PROFILE_ID, YEAR, "FICTIF calendrier pilote"]);
    await c.query("select teka_v2.create_draft_release($1, $2, $3)", [RELEASE, YEAR, "FICTIF version bibliothèque"]);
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

async function publishEdition(lessonKey: string, versionNo: number, slot: number, content: PilotLesson, supersede: { id: string; policy: "closed" | "resume_allowed" } | null, date: string = PILOT_FIXTURE_DAY): Promise<string> {
  return asMigrator(async (c) => {
    const ins = await c.query<{ id: string }>(
      `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
              assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
       select $1, $2, 'PS', $3, date '2026-09-01', date '2027-07-02', v.id, $4::date, $5, $6, o.id, 'fictional_fixture', 'teka-v2-pilot/1', 'teka-v2-pilot/1',
              $7::jsonb, public.teka_jsonb_sha256($7::jsonb), $8, $9
         from teka_v2.calendar_profile_version v, teka_v2.objective_version o
        where v.profile_id = $10 and v.version_no = 1 and o.objective_id = $11
       returning id::text as id`,
      [lessonKey, versionNo, YEAR, date, slot, RELEASE, JSON.stringify(content), content.activities.length, randomUUID(), PILOT_FIXTURE_CALENDAR_PROFILE_ID, OBJECTIVE],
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

async function setToggles(open: boolean): Promise<void> {
  await asMigrator(async (c) => {
    await c.query("update teka_v2.runtime_toggle set published_read = true, family_enrollment_write = true where id = 1");
    await c.query("update teka_v2_pilot.runtime_toggle set family_read = $1, family_progress = $1 where id = 1", [open]);
  });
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

async function child(name: string, gradeCode: "PS" | "GS" = "PS"): Promise<string> {
  const r = await hhChildrenRoute.POST(
    req("POST", `/api/v1/households/${hidA}/children`, {
      cookie: ownerA.cookie,
      body: { preferredName: name, level: "PS", academicYear: YEAR, startDate: null },
      headers: { "idempotency-key": randomUUID() },
    }),
    P({ householdId: hidA }),
  );
  expect(r.status).toBe(201);
  const cid = (await body<{ child: { id: string } }>(r)).child.id;
  expect((await enroll(ownerA, cid, gradeCode)).status).toBe(201);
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

/* ------------------------------------------------------------------ daily play (the real route) */

async function openDaily(cid: string, lessonVersionId: string, replayFromKey?: string): Promise<Snap> {
  const r = await post(ownerA, cid, replayFromKey ? { type: "open", lessonVersionId, replay: true, replayFromKey } : { type: "open", lessonVersionId });
  expect([200, 201]).toContain(r.status);
  return pilotOpenResultWire.parse(await body<unknown>(r)).session.snapshot as Snap;
}

/** TEKA-V2-P07D: `skip(i)` passes activity i without a result (skip / audio_unavailable) instead of answering it. */
async function completeDaily(cid: string, lessonVersionId: string, skip: (index: number) => boolean = () => false, replayFromKey?: string): Promise<void> {
  let s = await openDaily(cid, lessonVersionId, replayFromKey);
  const send = async (transition: Record<string, unknown>) => {
    const r = await post(ownerA, cid, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition } });
    expect(r.status).toBe(200);
    s = pilotTransitionOutcomeWire.parse(await body<unknown>(r)).outcome.snapshot;
  };
  for (const [i, a] of LESSON.activities.entries()) {
    if (a.kind !== "listen_and_choose") throw new Error("fixture expects listen_and_choose");
    await send({ type: "start", activityKey: a.key });
    if (skip(i)) {
      await send({ type: "skip", activityKey: a.key, reason: "audio_unavailable" });
      continue;
    }
    await send({ type: "answer", activityKey: a.key, answer: { kind: "listen_and_choose", choiceKey: a.params.correctKey } });
    await send({ type: "advance", activityKey: a.key });
  }
  expect(s.stage).toBe("complete");
}

/* ------------------------------------------------------------------ library */

const library = (a: Adult | null, cid: string) =>
  withActor(
    req("GET", `/app/pilote/${cid}/bibliotheque`, { cookie: a?.cookie }),
    async (actor, ctx) => json(200, await pilotLibraryView(ctx.tx, actor, cid)),
    { abort: learningAbort },
  );

async function view(a: Adult, cid: string): Promise<LibraryView> {
  const r = await library(a, cid);
  expect(r.status).toBe(200);
  return body<LibraryView>(r);
}
const ids = (v: LibraryView) => v.entries.map((e) => e.lessonVersionId);

/** Every stored daily row of a child: attempts and their history. */
async function daily(cid: string): Promise<{ attempts: unknown[]; events: unknown[] }> {
  const a = await fixtureExec(t, "select * from teka_v2_pilot.lesson_attempt where child_id = $1 order by id", [cid]);
  const e = await fixtureExec(
    t,
    "select e.* from teka_v2_pilot.attempt_event e join teka_v2_pilot.lesson_attempt a on a.id = e.attempt_id where a.child_id = $1 order by e::text",
    [cid],
  );
  return { attempts: a.rows, events: e.rows };
}

/* ------------------------------------------------------------------ lifecycle */

const savedEnv = {
  DATABASE_URL: process.env.DATABASE_URL,
  APP_ORIGIN: process.env.APP_ORIGIN,
  MAIL_FROM: process.env.MAIL_FROM,
  TEKA_ENV: process.env.TEKA_ENV,
  TEKA_V2_FOUNDATION: process.env.TEKA_V2_FOUNDATION,
  [PILOT_MEDIA_ROOT_ENV]: process.env[PILOT_MEDIA_ROOT_ENV],
  [PILOT_MEDIA_FIXTURE_MANIFESTS_ENV]: process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV],
  [PILOT_FIXTURE_DAY_ENV]: process.env[PILOT_FIXTURE_DAY_ENV],
};

beforeAll(async () => {
  t = await createTestDb("v2pilotlib");
  h = createHarness(t);
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  process.env.TEKA_ENV = "test";
  process.env.TEKA_V2_FOUNDATION = "fixture";
  delete process.env[PILOT_MEDIA_ROOT_ENV];
  delete process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV];
  delete process.env[PILOT_FIXTURE_DAY_ENV];
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];

  const a = await withHousehold("v2l.owner.a", "Foyer A");
  const b = await withHousehold("v2l.owner.b", "Foyer B");
  ownerA = a.a;
  hidA = a.hid;
  ownerB = b.a;
  careRead = await adult("v2l.care.read");
  careRecord = await adult("v2l.care.record");
  await seedCatalog();
  edMain = await publishEdition(KEY_MAIN, 1, 1, LESSON, null);
  edOther = await publishEdition(KEY_OTHER, 1, 2, LESSON, null);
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
  await setToggles(true);
});

/* ------------------------------------------------------------------ tests */

describe("authorisation", () => {
  it("owner and record grant may play; read grant lists without lesson content; others learn nothing", async () => {
    const cid = await child("Lib Droits");
    const owner = await view(ownerA, cid);
    expect(ids(owner)).toEqual([edMain, edOther, edResume]);
    expect(owner.entries.every((e) => e.play !== null && e.domain === "LAN" && e.status === "new")).toBe(true);

    expect((await library(ownerB, cid)).status).toBe(404);
    expect((await library(careRead, cid)).status).toBe(404);
    expect((await library(null, cid)).status).toBe(401);

    await grant(careRead, cid, "read");
    const read = await view(careRead, cid);
    expect([read.canPlay, ids(read), read.entries.map((e) => e.play)]).toEqual([false, ids(owner), [null, null, null]]);

    await grant(careRecord, cid, "record");
    expect((await view(careRecord, cid)).canPlay).toBe(true);
    expect((await daily(cid)).attempts).toEqual([]);
  });

  it("another grade has none of these editions; a closed read gate lists nothing", async () => {
    expect((await view(ownerA, await child("Lib Grande", "GS"))).entries).toEqual([]);

    const ps = await child("Lib Porte");
    await setToggles(false);
    expect(await view(ownerA, ps)).toMatchObject({ enabled: false, canPlay: false, entries: [] });
  });
});

describe("daily history invariance", () => {
  it("reading the library and playing a revision leave every daily row unchanged", async () => {
    const cid = await child("Lib Histoire");
    await completeDaily(cid, edMain);
    await openDaily(cid, edOther);
    const before = await daily(cid);

    const v = await view(ownerA, cid);
    expect(v.entries.map((e) => e.status)).toEqual(["completed", "in-progress", "new"]);
    const { lesson } = v.entries[0]!.play!;
    const run = createRevisionRun(lesson, "revision-1");
    const out = await run.onTransition({ key: "revision-1", revision: 1, sequence: 1, transition: { type: "start", activityKey: lesson.content.activities[0]!.key } });
    expect(out.status).toBe("applied");
    await view(ownerA, cid);

    expect(await daily(cid)).toEqual(before);
  });
});

describe("activities passed without a result (TEKA-V2-P07D review MAJOR-1)", () => {
  const progress = async (cid: string) => {
    const r = await withActor(req("GET", `/app/pilote/progression?child=${cid}`, { cookie: ownerA.cookie }), async (actor, ctx) => json(200, await pilotProgressView(ctx.tx, actor, cid)), { abort: learningAbort });
    expect(r.status).toBe(200);
    return body<Awaited<ReturnType<typeof pilotProgressView>>>(r);
  };
  const calendar = async (cid: string) => {
    const r = await withActor(req("GET", `/app/pilote/calendrier?child=${cid}`, { cookie: ownerA.cookie }), async (actor, ctx) => json(200, await pilotCalendarView(ctx.tx, actor, cid)), { abort: learningAbort });
    expect(r.status).toBe(200);
    return body<Awaited<ReturnType<typeof pilotCalendarView>>>(r);
  };

  it("a run with EVERY judged activity skipped is never « terminé » (library, progress, calendar) and stays playable; one assessed activity counts, with « dont N non évaluée(s) »", async () => {
    const cid = await child("Lib Sans Son");
    const count = LESSON.activities.length;
    await completeDaily(cid, edMain, () => true); // nothing assessed
    await completeDaily(cid, edOther, (i) => i === 0); // one not assessed, the rest answered
    const stored = await fixtureExec(t, "select edition_id::text as e, state, summary from teka_v2_pilot.lesson_attempt where child_id = $1", [cid]);
    expect(stored.rows.map((r) => (r as { state: string }).state)).toEqual(["completed", "completed"]);

    const lib = await view(ownerA, cid);
    const byId = new Map(lib.entries.map((e) => [e.lessonVersionId, e]));
    expect(byId.get(edMain)).toMatchObject({ status: "in-progress", doneEarlier: false });
    expect(byId.get(edMain)!.notAssessed).toBeUndefined();
    expect(byId.get(edMain)!.play).not.toBeNull();
    expect(byId.get(edOther)).toMatchObject({ status: "completed", notAssessed: 1, assessed: count - 1 }); // 07-D.1: separate counts

    const prog = await progress(cid);
    const pMain = prog.lessons.find((l) => l.lessonVersionId === edMain);
    const pOther = prog.lessons.find((l) => l.lessonVersionId === edOther);
    expect(pMain).toMatchObject({ status: "in-progress", notAssessed: 0, activitiesDone: 0 });
    expect(pOther).toMatchObject({ status: "completed", notAssessed: 1, assessed: count - 1, activitiesDone: count - 1 });

    const cal = await calendar(cid);
    const lessons = cal.days.flatMap((d) => d.lessons);
    expect(lessons.find((l) => l.lessonVersionId === edMain)).toMatchObject({ status: "in-progress", notAssessed: 0 });
    expect(lessons.find((l) => l.lessonVersionId === edOther)).toMatchObject({ status: "completed", notAssessed: 1, assessed: count - 1 });
    // 07-D.1 (TD-32): the skips are stored as 0031 side rows; progress keeps the 07-C shape.
    const side = await fixtureExec(t, "select count(*)::int as n from teka_v2_pilot.attempt_not_assessed where child_id = $1", [cid]);
    expect((side.rows[0] as { n: number }).n).toBe(count + 1);
    const legacy = await fixtureExec(t, "select count(*)::int as n from teka_v2_pilot.lesson_attempt where child_id = $1 and (progress ? 'notAssessed' or progress->'snapshot'->>'transition' = 'skip')", [cid]);
    expect((legacy.rows[0] as { n: number }).n).toBe(0);

    // Played again with an answer: the lesson then counts as usual (a counted completion without skips wins).
    const done = await fixtureExec(t, "select id::text as id from teka_v2_pilot.lesson_attempt where child_id = $1 and edition_id = $2", [cid, edMain]);
    await completeDaily(cid, edMain, () => false, (done.rows[0] as { id: string }).id);
    expect((await view(ownerA, cid)).entries.find((e) => e.lessonVersionId === edMain)).toMatchObject({ status: "completed" });
    expect((await progress(cid)).lessons.find((l) => l.lessonVersionId === edMain)).toMatchObject({ status: "completed", notAssessed: 0, activitiesDone: count });
  });
});

// From here on the published editions change.
describe("superseded editions", () => {
  it("are never listed, even with a run in progress or completed on them", async () => {
    const cid = await child("Lib Versions");
    await completeDaily(cid, edMain);
    await openDaily(cid, edResume);
    const main2 = await publishEdition(KEY_MAIN, 2, 1, fixtureLesson("FICTIF jardin, version 2"), { id: edMain, policy: "closed" });
    const resume2 = await publishEdition(KEY_RESUME, 2, 3, fixtureLesson("FICTIF reprise, version 2"), { id: edResume, policy: "resume_allowed" });
    // The library follows the visible pointer: the successor is listed despite the old run in progress.
    expect(ids(await view(ownerA, cid))).toEqual([main2, edOther, resume2]);
    expect(ids(await view(ownerA, await child("Lib Neuf")))).toEqual([main2, edOther, resume2]);
  });
});

describe("earlier September dates", () => {
  let root: string;
  let past: string;
  let future: string;

  /** The lesson with its first intro picture replaced by a ref of its own, so its grant can be told apart. */
  const marked = (id: string) => {
    const [first, ...rest] = LESSON.activities;
    const introIllustration = { mediaId: id, version: 1, sha256: createHash("sha256").update(`${id}@1`).digest("hex") };
    return pilotLesson.parse({ ...LESSON, activities: [{ ...first!, introIllustration }, ...rest] });
  };
  const PAST = marked("MED2-FX-PAST");
  const FUTURE = marked("MED2-FX-FUTURE");
  const digest = (l: PilotLesson) => l.activities[0]!.introIllustration.sha256;

  /** Each fictional file holds the text its pinned digest was derived from. */
  function writeMedia(lessons: PilotLesson[]): void {
    const assets = new Map<string, Record<string, unknown>>();
    for (const lesson of lessons) {
      for (const u of pilotMediaUses(lesson)) {
        const key = `${u.ref.mediaId}@${u.ref.version}`;
        const audio = u.kind === "audio";
        const field = PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD];
        const text = field ? lesson.activities.find((a) => a.key === u.activityKey)![field] : "FICTIF";
        assets.set(key, {
          mediaId: u.ref.mediaId,
          version: u.ref.version,
          sha256: u.ref.sha256,
          kind: u.kind,
          bytes: Buffer.byteLength(key),
          releaseEligibility: "isolated_evaluation_only",
          ...(audio ? { mime: "audio/mpeg", transcriptFr: text, durationMs: 1000 } : { mime: "image/png", altFr: "FICTIF image", widthPx: 64, heightPx: 64 }),
        });
        writeFileSync(path.join(root, `${u.ref.sha256}.${audio ? "mp3" : "png"}`), key);
      }
    }
    writeFileSync(path.join(root, "manifest.json"), JSON.stringify({ schema: "teka-v2-pilot-media/1", assets: [...assets.values()] }));
  }

  const media = (route: typeof libraryMediaRoute, a: Adult | null, cid: string, sha256: string, headers: Record<string, string> = {}) =>
    route.GET(req("GET", `/api/v2/pilot/library-media/${sha256}?child=${cid}`, { cookie: a?.cookie, headers }), P({ sha256 }));

  beforeAll(async () => {
    root = mkdtempSync(path.join(tmpdir(), "teka-v2-library-media-"));
    writeMedia([LESSON, PAST, FUTURE]);
    process.env[PILOT_MEDIA_ROOT_ENV] = root;
    past = await publishEdition("fx-library-ps-passe", 1, 1, PAST, null, "2026-09-01");
    future = await publishEdition("fx-library-ps-futur", 1, 1, FUTURE, null, "2026-09-04");
  });

  afterAll(() => {
    delete process.env[PILOT_MEDIA_ROOT_ENV];
    delete process.env[PILOT_FIXTURE_DAY_ENV];
    rmSync(root, { recursive: true, force: true });
  });

  it("lists and serves a past visible edition through the library route only, writing nothing", async () => {
    const cid = await child("Lib Passe");
    const before = await daily(cid);
    const v = await view(ownerA, cid);
    expect(v.entries[0]).toMatchObject({ lessonVersionId: past, date: "2026-09-01", status: "new" });
    expect(ids(v)).not.toContain(future);
    expect(v.entries[0]!.cover!.src).toBe(`/api/v2/pilot/library-media/${digest(PAST)}?child=${cid}`);

    expect((await media(libraryMediaRoute, ownerA, cid, digest(PAST))).status).toBe(200);
    expect((await media(libraryMediaRoute, ownerA, cid, digest(PAST), { range: "bytes=0-3" })).status).toBe(206);
    expect((await media(dailyMediaRoute, ownerA, cid, digest(PAST))).status).toBe(404);
    expect(await daily(cid)).toEqual(before);
  });

  it("refuses future, other grade, no access, cross-site and an invalid fixture day", async () => {
    const cid = await child("Lib Refus");
    expect((await media(libraryMediaRoute, ownerA, cid, digest(FUTURE))).status).toBe(404);
    expect((await media(libraryMediaRoute, ownerA, await child("Lib Refus GS", "GS"), digest(PAST))).status).toBe(404);
    expect((await media(libraryMediaRoute, ownerB, cid, digest(PAST))).status).toBe(404);
    expect((await media(libraryMediaRoute, null, cid, digest(PAST))).status).toBe(401);
    expect((await media(libraryMediaRoute, ownerA, cid, digest(PAST), { "sec-fetch-site": "cross-site" })).status).toBe(403);

    process.env[PILOT_FIXTURE_DAY_ENV] = "2027-09-01";
    expect((await view(ownerA, cid)).entries).toEqual([]);
    expect((await media(libraryMediaRoute, ownerA, cid, digest(PAST))).status).toBe(404);
    // Another month of the same calendar version (0027: no month list): earlier editions stay listed for catch-up.
    process.env[PILOT_FIXTURE_DAY_ENV] = "2026-10-01";
    expect(ids(await view(ownerA, cid))).toContain(past);
    process.env[PILOT_FIXTURE_DAY_ENV] = "2026-09-04";
    expect(ids(await view(ownerA, cid))).toContain(future);
    expect((await media(libraryMediaRoute, ownerA, cid, digest(FUTURE))).status).toBe(200);
    expect((await daily(cid)).attempts).toEqual([]);
  });
});

/*
 * TEKA-V2-P06C fixture media store (review 06-C S-3): the library view and the family player resolve each lesson
 * against the listed manifest that holds ALL of its media (never a merge), and a store that does not load gives no
 * media at all. Two fictional "months": A = the packaged lesson + PAST, B = FUTURE (its intro picture exists only in B).
 */
describe("multi-month fixture store (per-manifest directories)", () => {
  let store: string;
  let shaA: string;
  let shaB: string;
  let mixed: string;
  let futureId: string;
  const ref = (id: string) => ({ mediaId: id, version: 1, sha256: createHash("sha256").update(`${id}@1`).digest("hex") });
  const withIntro = (id: string, second?: string) => {
    const [first, next, ...rest] = LESSON.activities;
    const acts = [{ ...first!, introIllustration: ref(id) }, ...(next ? [second ? { ...next, introIllustration: ref(second) } : next] : []), ...rest];
    return pilotLesson.parse({ ...LESSON, activities: acts });
  };
  const PAST = withIntro("MED2-FX-PAST");
  const FUTURE = withIntro("MED2-FX-FUTURE");
  /** Intro of activity 1 only in A, intro of activity 2 only in B: resolvable in neither. */
  const MIXED = withIntro("MED2-FX-PAST", "MED2-FX-FUTURE");
  const intro = (l: PilotLesson) => l.activities[0]!.introIllustration.sha256;

  /** One month directory <store>/<sha256 of manifest.json>/ holding every ref of `lessons`; returns the digest. */
  function month(lessons: PilotLesson[]): string {
    const tmp = mkdtempSync(path.join(store, "tmp-"));
    const assets = new Map<string, Record<string, unknown>>();
    for (const lesson of lessons) {
      for (const u of pilotMediaUses(lesson)) {
        const key = `${u.ref.mediaId}@${u.ref.version}`;
        const audio = u.kind === "audio";
        const field = PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD];
        const text = field ? lesson.activities.find((a) => a.key === u.activityKey)![field] : "FICTIF";
        assets.set(key, {
          mediaId: u.ref.mediaId,
          version: u.ref.version,
          sha256: u.ref.sha256,
          kind: u.kind,
          bytes: Buffer.byteLength(key),
          releaseEligibility: "isolated_evaluation_only",
          ...(audio ? { mime: "audio/mpeg", transcriptFr: text, durationMs: 1000 } : { mime: "image/png", altFr: "FICTIF image", widthPx: 64, heightPx: 64 }),
        });
        writeFileSync(path.join(tmp, `${u.ref.sha256}.${audio ? "mp3" : "png"}`), key);
      }
    }
    const manifest = JSON.stringify({ schema: "teka-v2-pilot-media/1", assets: [...assets.values()] });
    writeFileSync(path.join(tmp, "manifest.json"), manifest);
    const sha = createHash("sha256").update(manifest).digest("hex");
    mkdirSync(path.join(store, sha));
    for (const f of readdirSync(tmp)) writeFileSync(path.join(store, sha, f), readFileSync(path.join(tmp, f)));
    rmSync(tmp, { recursive: true, force: true });
    return sha;
  }

  const libMedia = (cid: string, sha256: string) => libraryMediaRoute.GET(req("GET", `/api/v2/pilot/library-media/${sha256}?child=${cid}`, { cookie: ownerA.cookie }), P({ sha256 }));
  const dayMedia = (cid: string, sha256: string) => dailyMediaRoute.GET(req("GET", `/api/v2/pilot/media/${sha256}?child=${cid}`, { cookie: ownerA.cookie }), P({ sha256 }));
  const playerView = async (cid: string, lessonVersionId: string) =>
    pilotChildViewWire.parse(await body<unknown>(await pilotRoute.GET(req("GET", `/api/v2/pilot/children/${cid}?lessonVersionId=${lessonVersionId}`, { cookie: ownerA.cookie }), P({ childId: cid }))));

  beforeAll(async () => {
    store = mkdtempSync(path.join(tmpdir(), "teka-v2-library-store-"));
    shaA = month([LESSON, PAST]);
    shaB = month([FUTURE]);
    process.env[PILOT_MEDIA_ROOT_ENV] = store;
    process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV] = `${shaA},${shaB}`;
    process.env[PILOT_FIXTURE_DAY_ENV] = "2026-09-04";
    mixed = await publishEdition("fx-store-ps-melange", 1, 1, MIXED, null, "2026-09-02");
    // The earlier describe published FUTURE content on 2026-09-04 slot 1 with another digest; supersede-free: use slot 2.
    futureId = await publishEdition("fx-store-ps-mois-b", 1, 2, FUTURE, null, "2026-09-04");
  });

  afterAll(() => {
    delete process.env[PILOT_MEDIA_ROOT_ENV];
    delete process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV];
    delete process.env[PILOT_FIXTURE_DAY_ENV];
    rmSync(store, { recursive: true, force: true });
  });

  it("library: each lesson resolves against its own month; a lesson spanning two manifests gets no media", async () => {
    const cid = await child("Lib Magasin");
    const v = await view(ownerA, cid);
    const entry = (id: string) => v.entries.find((e) => e.lessonVersionId === id)!;
    // Month B only: FUTURE's intro picture is in no other manifest.
    expect(entry(futureId).cover!.src).toBe(`/api/v2/pilot/library-media/${intro(FUTURE)}?child=${cid}`);
    expect((await libMedia(cid, intro(FUTURE))).status).toBe(200);
    // Month A: the packaged lessons of 2026-09-03.
    const sept = v.entries.filter((e) => e.date === "2026-09-03");
    expect(sept.length).toBeGreaterThan(0);
    expect(sept.every((e) => e.cover !== null && Object.keys(e.play!.media.audio).length > 0)).toBe(true);
    // All-or-nothing: the mixed lesson is listed and playable as text, with no picture and no sound.
    expect(entry(mixed)).toMatchObject({ cover: null, intro: null });
    expect(entry(mixed).play!.media).toEqual({ illustrations: {}, audio: {} });
    expect((await daily(cid)).attempts).toEqual([]);
  });

  it("family player: the day's lesson gets its media from the second manifest; daily media route serves it", async () => {
    const cid = await child("Joueur Magasin");
    const v = await playerView(cid, futureId);
    expect(v.session?.lessonVersionId).toBe(futureId);
    const key = `${FUTURE.activities[0]!.introIllustration.mediaId}@1`;
    expect(v.session!.media.illustrations[key]?.src).toBe(`/api/v2/pilot/media/${intro(FUTURE)}?child=${cid}`);
    expect(Object.keys(v.session!.media.audio).length).toBeGreaterThan(0);
    const r = await dayMedia(cid, intro(FUTURE));
    expect(r.status).toBe(200);
    expect(createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex")).toBe(intro(FUTURE));
  });

  it("a store that does not load (a listed month missing, or a malformed list) gives no media anywhere", async () => {
    const cid = await child("Lib Magasin Casse");
    for (const list of [`${shaA},${shaB},${"0".repeat(64)}`, `${shaA};${shaB}`]) {
      process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV] = list;
      const v = await view(ownerA, cid);
      expect(v.entries.length).toBeGreaterThan(0);
      expect(v.entries.every((e) => e.cover === null && e.intro === null)).toBe(true);
      const p = await playerView(cid, futureId);
      expect(p.session!.media).toEqual({ illustrations: {}, audio: {} });
    }
    process.env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV] = `${shaA},${shaB}`;
  });
});
