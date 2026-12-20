/**
 * TEKA-V2-P09A: the date-independent pilot programme (migration 0032, teka_v2_release.pilot_programme) through the REAL
 * route handlers on a disposable database SEALED canonical_rehearsal (local lab only; nothing reaches production).
 *
 * The pilot lessons are dated 2026-09-01 … 2026-09-11; the suite runs on the real date (December or later), far from
 * September. Without a programme row an admitted household sees the real calendar (that "before" state is asserted
 * first). With the row, an ADMITTED household follows pilot day N → the N-th lesson date of the window, regardless of
 * today's date; every other gate is unchanged (invitation, revocation, switches, exact approval, grade route, cap of 5).
 *
 * Fixtures are FICTIF. Operator rows (invitations, switches, approvals, editions, programme) are written AS teka_migrator;
 * every answer under test comes from the app routes as teka_app.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as pilotRoute from "@/app/api/v2/pilot/children/[childId]/route";
import * as mediaRoute from "@/app/api/v2/pilot/media/[sha256]/route";
import type * as Domains from "@/components/v2/pilot-library/domains";
import type { LibraryView } from "@/components/v2/pilot-library/types";
import type { Actor } from "@/server/actor/actor";
import type { ContextTx } from "@/server/db/context";
import { resetEnvCacheForTests } from "@/server/config/env";
import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { pilotEntry } from "@/server/v2/pilot/family";
import { pilotCalendarView, pilotChildViewWithRevision, pilotLibraryView, pilotProgressView } from "@/server/v2/pilot/library";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_ROOT_ENV, PILOT_MEDIA_RELEASE_SCHEMA } from "@/server/v2/pilot/media";
import { weekdaysBetween } from "@/server/v2/release/programme";
import { civilDateInTimeZone } from "@/shared/contracts/v2/calendar";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, pilotChildViewWire, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { pilotProgramme, type ProgrammeCommand } from "../../scripts/db/production/programme-lib";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, verifiedAdult } from "./helpers/flows";
import { fixtureExec } from "./helpers/scenario";
import { registeredApi } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
let mediaDir: string;

type Adult = { cookie: string; actor: Actor };
type Home = { a: Adult; hid: string };
type Snap = { key: string; revision: number; sequence: number; activityIndex: number; stage: string };

/**
 * P10B review MINOR-3 (bc73cb1a): a switch that makes libraryDomainOf throw. It is called only by the library's edition
 * scope (src/server/v2/pilot/library.ts eligibleEditions), so inside the revision suggestion's savepoint on an empty
 * day; off (pass-through) for every other case.
 */
const inject = vi.hoisted(() => ({ domainThrows: false, domainCalls: 0 }));
vi.mock("@/components/v2/pilot-library/domains", async (importOriginal) => {
  const m = await importOriginal<typeof Domains>();
  return {
    ...m,
    libraryDomainOf: (...a: Parameters<typeof m.libraryDomainOf>) => {
      if (inject.domainThrows) {
        inject.domainCalls++;
        throw new Error("FICTIF injected failure inside the revision suggestion");
      }
      return m.libraryDomainOf(...a);
    },
  };
});

const YEAR = "2026-2027";
const RELEASE = "fx-v2-programme-release";
const ZONE = "Africa/Kinshasa";
const FIRST = "2026-09-01";
const LAST = "2026-09-11";
/** The window's eligible dates on the suite calendar (every weekday number is eligible, as in v2-release.test.ts). */
const WINDOW = Array.from({ length: 11 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`);
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const TODAY = civilDateInTimeZone(Date.now(), ZONE);
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
/** The latest civil date D <= TODAY such that weekdaysBetween(D, TODAY) === n (n >= 1). */
function startFor(n: number): string {
  let d = TODAY;
  for (let i = 0; i < 400; i++, d = shift(d, -1)) if (weekdaysBetween(d, TODAY) === n) return d;
  throw new Error("no start date");
}
/** The pilot day the household has today for a given start (as src/server/v2/release/programme.ts). */
const dayFor = (start: string) => Math.max(1, weekdaysBetween(start, TODAY));

const P = <T>(v: T) => ({ params: Promise.resolve(v) });
function req(method: string, p: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + p, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
}
const body = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

const api = registeredApi({
  view: (a: Adult, cid: string, lessonVersionId?: string) =>
    pilotRoute.GET(req("GET", `/api/v2/pilot/children/${cid}${lessonVersionId ? `?lessonVersionId=${lessonVersionId}` : ""}`, { cookie: a.cookie }), P({ childId: cid })),
  post: (a: Adult, cid: string, b: unknown) => pilotRoute.POST(req("POST", `/api/v2/pilot/children/${cid}`, { cookie: a.cookie, body: b }), P({ childId: cid })),
  enroll: (a: Adult, cid: string, gradeCode: "PS" | "MS") =>
    enrollmentRoute.POST(
      req("POST", `/api/v2/foundation/children/${cid}/enrollment`, {
        cookie: a.cookie,
        body: { gradeCode, academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null },
      }),
      P({ childId: cid }),
    ),
  media: (a: Adult, cid: string, digest: string) => mediaRoute.GET(req("GET", `/api/v2/pilot/media/${digest}?child=${cid}`, { cookie: a.cookie }), P({ sha256: digest })),
});

const view = async (a: Adult, cid: string, lessonVersionId?: string) => pilotChildViewWire.parse(await body(await api.view(a, cid, lessonVersionId)));

async function asActor<T>(a: Adult, fn: (actor: Actor, tx: Parameters<typeof pilotLibraryView>[0]) => Promise<T>): Promise<T> {
  const r = await withActor(req("GET", "/test-only/read", { cookie: a.cookie }), async (actor, ctx) => json(200, await fn(actor, ctx.tx), { requestId: ctx.requestId }), {
    abort: learningAbort,
  });
  expect(r.status).toBe(200);
  return body<T>(r);
}
const library = (a: Adult, cid: string) => asActor<LibraryView>(a, (actor, tx) => pilotLibraryView(tx, actor, cid));
const calendar = (a: Adult, cid: string) => asActor<Awaited<ReturnType<typeof pilotCalendarView>>>(a, (actor, tx) => pilotCalendarView(tx, actor, cid));
const progress = (a: Adult, cid: string) => asActor<Awaited<ReturnType<typeof pilotProgressView>>>(a, (actor, tx) => pilotProgressView(tx, actor, cid));

/* ------------------------------------------------------------------ content and media (as v2-release.test.ts) */

function lesson(bump = 0): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) {
      const version = o.version + bump;
      o.version = version;
      o.sha256 = sha(`${o.mediaId}@${version}`);
    }
    return o;
  };
  return pilotLesson.parse(pin(raw.lesson));
}
const LESSON = lesson();
/** TEKA-V2-P10A: the same lesson under an MS objective, so MS editions are listed by the (grade-checked) library. */
const LESSON_MS = pilotLesson.parse(JSON.parse(JSON.stringify(LESSON).replaceAll('"LAN.VOC.PS.01"', '"LAN.VOC.MS.01"')));
const PLAY = LESSON.activities.map((a) => {
  if (a.kind !== "listen_and_choose") throw new Error("fixture expects listen_and_choose");
  return [a.key, a.params.correctKey] as const;
});
const DIGEST = pilotMediaUses(LESSON)[0]!.ref.sha256;

function writeReleaseMedia(content: PilotLesson): string {
  const activities = new Map(content.activities.map((a) => [a.key, a] as const));
  const assets = new Map<string, Record<string, unknown>>();
  for (const u of pilotMediaUses(content)) {
    const key = mediaRefKey(u.ref);
    if (assets.has(key)) continue;
    const bytes = Buffer.from(`${u.ref.mediaId}@${u.ref.version}`);
    const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY };
    if (u.kind === "illustration") {
      assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "FICTIF : illustration de test", widthPx: 256, heightPx: 256 });
    } else {
      const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const text = field ? activities.get(u.activityKey)?.[field] : undefined;
      assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "FICTIF : transcription de test", durationMs: 1200 });
    }
    writeFileSync(path.join(mediaDir, `${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`), bytes);
  }
  const manifest = JSON.stringify({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: [...assets.values()] });
  writeFileSync(path.join(mediaDir, "manifest.json"), manifest);
  return sha(manifest);
}
let manifestSha: string;

/* ------------------------------------------------------------------ operator (teka_migrator) */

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
const operator = (statement: string, params: unknown[] = []) => asMigrator((c) => c.query(statement, params));
const invite = (hid: string) => operator("insert into teka_v2_release.pilot_household (household_id, time_zone) values ($1, $2)", [hid, ZONE]);
const revoke = (hid: string) => operator("update teka_v2_release.pilot_household set revoked_at = now() where household_id = $1", [hid]);
const toggles = (read: boolean, progress: boolean) => operator("update teka_v2_release.runtime_toggle set family_read = $1, family_progress = $2 where id = 1", [read, progress]);
const setProgramme = (startsOn: string, first = FIRST, last = LAST) =>
  operator(
    `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference)
     values (1, $1::date, $2::date, $3::date, 'FICTIF opérateur', 'FICTIF essai local 09-A')
     on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date, starts_on = excluded.starts_on,
       recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = now()`,
    [first, last, startsOn],
  );
const clearProgramme = () => operator("delete from teka_v2_release.pilot_programme");

const OBJECTIVE: Record<"PS" | "MS", string> = { PS: "LAN.VOC.PS.01", MS: "LAN.VOC.MS.01" };
async function draft(key: string, date: string, slot: number, grade: "PS" | "MS" = "PS", versionNo = 1): Promise<string> {
  const r = await asMigrator((c) =>
    c.query<{ id: string }>(
      `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
              assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
       select $1, $2, $3, $4, date '2026-09-01', date '2027-07-02', v.id, $5::date, $6, $7, o.id, 'canonical', 'teka-v2-pilot/1', 'teka-v2-pilot/1',
              $8::jsonb, public.teka_jsonb_sha256($8::jsonb), $9, $10
         from teka_v2.calendar_profile_version v, teka_v2.objective_version o
        where v.profile_id = $11 and v.version_no = 1 and o.objective_id = $12
       returning id::text as id`,
      [key, versionNo, grade, YEAR, date, slot, RELEASE, JSON.stringify(grade === "MS" ? LESSON_MS : LESSON), LESSON.activities.length, randomUUID(), PILOT_FIXTURE_CALENDAR_PROFILE_ID, OBJECTIVE[grade]],
    ),
  );
  return r.rows[0]!.id;
}
const approve = (editionId: string) =>
  operator(
    `insert into teka_v2_release.edition_approval (edition_id, content_sha256, media_manifest_sha256, approved_by, approval_reference)
     select id, content_sha256, $2, 'FICTIF relecteur', 'FICTIF essai local' from teka_v2_pilot.lesson_edition where id = $1::uuid`,
    [editionId, manifestSha],
  );
const publish = (editionId: string) =>
  operator(
    `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
     select id, 'published', content_sha256, null, null, null, $2::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition where id = $1::uuid`,
    [editionId, randomUUID()],
  );
async function approvedAndPublished(key: string, date: string, slot: number, grade: "PS" | "MS" = "PS"): Promise<string> {
  const id = await draft(key, date, slot, grade);
  await approve(id);
  await publish(id);
  return id;
}

async function seedCatalog(): Promise<void> {
  const settings = JSON.stringify({
    schema: "teka-v2-calendar/1",
    id: PILOT_FIXTURE_CALENDAR_PROFILE_ID,
    version: 1,
    jurisdiction: "CD",
    academicYear: YEAR,
    range: { start: "2026-09-01", end: "2027-07-02" },
    eligibleWeekdays: [1, 2, 3, 4, 5, 6, 7],
    defaultVacationPolicy: "recommend",
    jurisdictionTimeZones: [ZONE],
    provenance: { referenceTable: "content/v2/foundations/fixture-calendar.csv", note: "FICTIF : calendrier de test, aucune donnée réelle." },
    holidays: [],
    vacations: [],
  });
  await asMigrator(async (c) => {
    await c.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, 'FICTIF calendrier')", [PILOT_FIXTURE_CALENDAR_PROFILE_ID, YEAR]);
    await c.query("select teka_v2.create_draft_release($1, $2, 'FICTIF version canonique')", [RELEASE, YEAR]);
    await c.query(
      `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
       values ($1, 1, $2, $3, date '2026-09-01', date '2027-07-02', date '2026-09-01', $4::jsonb, public.teka_jsonb_sha256($4::jsonb))`,
      [PILOT_FIXTURE_CALENDAR_PROFILE_ID, RELEASE, YEAR, settings],
    );
    for (const g of ["PS", "MS"] as const) {
      await c.query("insert into teka_v2.objective (id, grade_code) values ($1, $2)", [OBJECTIVE[g], g]);
      await c.query("insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, $2, 1, $3, 'LAN', 'FICTIF : mots familiers.')", [
        OBJECTIVE[g],
        g,
        RELEASE,
      ]);
    }
    await c.query("select teka_v2.publish_release($1)", [RELEASE]);
    await c.query("update teka_v2.runtime_toggle set published_read = true, family_enrollment_write = true where id = 1");
  });
}

/* ------------------------------------------------------------------ family */

async function home(label: string): Promise<Home> {
  await resetRateLimits(h);
  const a = await verifiedAdult(h, uniqueEmail(label));
  const r = await householdsRoute.POST(req("POST", "/api/v1/households", { cookie: a.cookie, body: { displayName: "Foyer FICTIF" }, headers: { "idempotency-key": randomUUID() } }));
  expect(r.status).toBe(201);
  return { a, hid: (await body<{ id: string }>(r)).id };
}
async function child({ a, hid }: Home): Promise<string> {
  const r = await hhChildrenRoute.POST(
    req("POST", `/api/v1/households/${hid}/children`, {
      cookie: a.cookie,
      body: { preferredName: "Ama", level: "PS", academicYear: YEAR, startDate: null },
      headers: { "idempotency-key": randomUUID() },
    }),
    P({ householdId: hid }),
  );
  expect(r.status).toBe(201);
  return (await body<{ child: { id: string } }>(r)).child.id;
}
/** An admitted household with one enrolled child of that grade. */
async function admitted(label: string, grade: "PS" | "MS" = "PS"): Promise<Home & { cid: string }> {
  const f = await home(label);
  const cid = await child(f); // V1 knows PS / GS only; the V2 enrollment sets the grade (as the UI does for MS)
  await invite(f.hid);
  expect((await api.enroll(f.a, cid, grade)).status).toBe(201);
  return { ...f, cid };
}
const attempts = async (cid: string) =>
  (await fixtureExec(t, "select id::text as id, edition_id::text as edition_id, state, revision from teka_v2_pilot.lesson_attempt where child_id = $1 order by id", [cid])).rows as {
    id: string;
    edition_id: string;
    state: string;
    revision: number;
  }[];

async function open(a: Adult, cid: string, editionId: string): Promise<Snap> {
  const opened = await api.post(a, cid, { type: "open", lessonVersionId: editionId });
  expect(opened.status).toBe(201);
  return pilotOpenResultWire.parse(await body(opened)).session.snapshot as Snap;
}
async function step(a: Adult, cid: string, s: Snap, transition: Record<string, unknown>): Promise<Snap> {
  const r = await api.post(a, cid, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition } });
  expect(r.status).toBe(200);
  return pilotTransitionOutcomeWire.parse(await body(r)).outcome.snapshot;
}
async function playAll(a: Adult, cid: string, editionId: string): Promise<void> {
  let s = await open(a, cid, editionId);
  for (const [activityKey, choiceKey] of PLAY) {
    s = await step(a, cid, s, { type: "start", activityKey });
    s = await step(a, cid, s, { type: "answer", activityKey, answer: { kind: "listen_and_choose", choiceKey } });
    s = await step(a, cid, s, { type: "advance", activityKey });
  }
}

/* ------------------------------------------------------------------ lifecycle */

const ENV_KEYS = ["DATABASE_URL", "APP_ORIGIN", "MAIL_FROM", "TEKA_ENV", "TEKA_V2_FOUNDATION", "TEKA_V2_RELEASE", "TEKA_V2_RELEASE_CONFIRM", PILOT_MEDIA_RELEASE_ROOT_ENV];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
function releaseEnv(): void {
  delete process.env.TEKA_V2_FOUNDATION;
  process.env.TEKA_ENV = "test";
  process.env.TEKA_V2_RELEASE = "canonical_pilot";
  process.env.TEKA_V2_RELEASE_CONFIRM = "invited_households_only";
  process.env[PILOT_MEDIA_RELEASE_ROOT_ENV] = mediaDir;
}

/** PS editions of the window, by date (slot 1). */
const ps = new Map<string, string>();
let msSept01: string;
let psOutside: string;
let psToday: string;

beforeAll(async () => {
  expect(TODAY > LAST && TODAY <= "2027-07-01", "run after the pilot window, inside the 2026-2027 school year").toBe(true);
  t = await createTestDb("v2programme");
  expect((await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
  h = createHarness(t);
  mediaDir = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-v2-programme-media-")));
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  releaseEnv();
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
  manifestSha = writeReleaseMedia(LESSON);
  await seedCatalog();
  for (const d of WINDOW) ps.set(d, await approvedAndPublished(`fx-prog-ps-${d}`, d, 1));
  msSept01 = await approvedAndPublished("fx-prog-ms-0901", FIRST, 1, "MS");
  psOutside = await approvedAndPublished("fx-prog-ps-0914", "2026-09-14", 1);
  psToday = await approvedAndPublished("fx-prog-ps-aujourdhui", TODAY, 1);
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
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true });
  await t?.drop();
});

beforeEach(async () => {
  await resetRateLimits(h);
  releaseEnv();
  await toggles(true, true);
  await clearProgramme();
  await operator("update teka_v2_release.pilot_household set revoked_at = now() where revoked_at is null");
});

/* ------------------------------------------------------------------ cases */

describe("migration 0032: the table, its grants and the default (no programme)", () => {
  it("is empty after migrating; teka_app reads it and cannot write it; the window is bounded", async () => {
    expect((await operator("select count(*)::int as n from teka_v2_release.pilot_programme")).rows[0]).toEqual({ n: 0 });
    const app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    try {
      expect((await app.query("select count(*)::int as n from teka_v2_release.pilot_programme")).rows[0]).toEqual({ n: 0 });
      await expect(app.query("insert into teka_v2_release.pilot_programme (first_lesson_date, last_lesson_date, starts_on, recorded_by, reference) values ('2026-09-01', '2026-09-11', '2026-12-01', 'x', 'y')")).rejects.toMatchObject({
        code: "42501",
      });
    } finally {
      await app.end();
    }
    await expect(setProgramme(TODAY, "2026-09-11", "2026-09-01")).rejects.toMatchObject({ constraint: "pilot_programme_window_check" });
    // TEKA-V2-P10A (0033): up to one school year (366 days); 2026-09-01 … 2027-07-02 is accepted, 367 days are not.
    await expect(setProgramme(TODAY, "2026-09-01", "2027-09-03")).rejects.toMatchObject({ constraint: "pilot_programme_window_check" });
    await setProgramme(TODAY, "2026-09-01", "2027-07-02");
    await clearProgramme();
    await expect(operator("insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference) values (2, '2026-09-01', '2026-09-11', '2026-12-01', 'x', 'y')")).rejects.toMatchObject({
      constraint: "pilot_programme_singleton",
    });
  });

  it("re-running the 0032 and 0033 SQL is a no-op (idempotent); the down scripts remove exactly 0033 then 0032 and migrate re-applies both", async () => {
    const runFile = (file: string) =>
      asMigrator(async (c) => {
        for (const stmt of readFileSync(path.join(MIGRATIONS_FOLDER, file), "utf8").split("--> statement-breakpoint")) await c.query(stmt);
      });
    const runScript = async (file: string) => {
      const c = new pg.Client({ connectionString: t.migratorUrl });
      await c.connect();
      try {
        await c.query(readFileSync(path.join(process.cwd(), file), "utf8"));
      } finally {
        await c.end();
      }
    };
    const rule = async () =>
      String(
        (
          await asMigrator((c) =>
            c.query<{ d: string }>("select pg_catalog.pg_get_constraintdef(oid) as d from pg_catalog.pg_constraint where conname = 'pilot_programme_window_check' and conrelid = 'teka_v2_release.pilot_programme'::regclass"),
          )
        ).rows[0]?.d ?? "",
      );
    // 0033 on a database holding a programme row: the row is kept; re-running it (and 0032) changes nothing.
    await setProgramme(TODAY, FIRST, "2027-07-02");
    await runFile("0032_v2_pilot_programme.sql");
    await runFile("0033_v2_programme_school_year.sql");
    expect(await rule()).toBe("CHECK (((first_lesson_date <= last_lesson_date) AND ((last_lesson_date - first_lesson_date) <= 366)))");
    expect((await operator("select first_lesson_date::text as f, last_lesson_date::text as l from teka_v2_release.pilot_programme")).rows).toEqual([{ f: FIRST, l: "2027-07-02" }]);
    // The 0033 down script never cuts a recorded window: a window longer than 62 days is refused, nothing changed.
    await expect(runScript("docs/v2-phase10a/rollback-0033.sql")).rejects.toThrow(/longer than 62 days/);
    expect(await rule()).toMatch(/<= 366/);
    await setProgramme(TODAY); // a window the 0032 rule accepts
    await runScript("docs/v2-phase10a/rollback-0033.sql");
    expect(await rule()).toBe("CHECK (((first_lesson_date <= last_lesson_date) AND ((last_lesson_date - first_lesson_date) <= 62)))");
    expect((await operator("select count(*)::int as n from teka_v2_release.pilot_programme")).rows[0]).toEqual({ n: 1 });
    // At 0032 (the production state before 10-A) a window beyond 62 days is refused by the database rule.
    await expect(setProgramme(TODAY, FIRST, "2027-01-29")).rejects.toMatchObject({ constraint: "pilot_programme_window_check" });
    await expect(runScript("docs/v2-phase10a/rollback-0033.sql")).rejects.toThrow(/not exactly at migration 0033/);
    // The 0032 down script refuses while a programme row exists (it never discards an operator decision silently).
    await expect(runScript("docs/v2-phase09a/rollback-0032.sql")).rejects.toThrow(/programme row exists/);
    await clearProgramme();
    await runScript("docs/v2-phase09a/rollback-0032.sql");
    expect((await operator("select pg_catalog.to_regclass('teka_v2_release.pilot_programme') is null as gone")).rows[0]).toEqual({ gone: true });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 2, total: 34 });
    expect((await operator("select count(*)::int as n from teka_v2_release.pilot_programme")).rows[0]).toEqual({ n: 0 });
    expect(await rule()).toMatch(/<= 366/);
  });
});

describe("before: an admitted household without a programme row follows the real calendar", () => {
  it("today's plan only (nothing of the pilot window); the window's days are past days in the library; nothing is recorded for them", async () => {
    const f = await admitted("v2p.before");
    const v = await view(f.a, f.cid);
    expect(v).toMatchObject({ enabled: true, date: { day: TODAY, source: "calendar" } });
    expect(v.date.programme).toBeUndefined();
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([psToday]);
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: ps.get(FIRST)! })).status).toBe(404);
    const listed = (await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId);
    expect(listed).toEqual(expect.arrayContaining([...ps.values(), psOutside, psToday]));
  });
});

describe("programme: date-independent pilot access for admitted households", () => {
  it("pilot day 1 offers exactly the first window lesson of the child's grade, plays it to completion, serves its approved media", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.day1");
    const v = await view(f.a, f.cid);
    expect(v.date).toEqual({ day: FIRST, source: "programme", programme: { pilotDay: 1, pilotDays: WINDOW.length, firstLessonDate: FIRST, lastLessonDate: LAST } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([ps.get(FIRST)]);
    expect(v.plans.map((p) => p.lessonVersionId)).not.toContain(msSept01); // wrong grade
    // Library and calendar: only the window up to the pilot day; never a later window day, never outside the window.
    expect((await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId)).toEqual([ps.get(FIRST)]);
    const cal = await calendar(f.a, f.cid);
    expect(cal).toMatchObject({ today: FIRST, programme: { pilotDay: 1, pilotDays: WINDOW.length } });
    expect(cal.days.flatMap((d) => d.lessons.map((l) => l.lessonVersionId))).toEqual([ps.get(FIRST)]);
    for (const later of [ps.get("2026-09-02")!, psOutside, psToday]) expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: later })).status).toBe(404);

    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(200);
    await playAll(f.a, f.cid, ps.get(FIRST)!);
    expect((await attempts(f.cid)).map((a) => [a.edition_id, a.state])).toEqual([[ps.get(FIRST), "completed"]]);
    const prog = await progress(f.a, f.cid);
    expect(prog.lessons.map((l) => [l.lessonVersionId, l.status])).toEqual([[ps.get(FIRST), "completed"]]);
  });

  it("pilot day N is the N-th window lesson (weekdays since the programme start); the end of the window stays on the last day", async () => {
    const f = await admitted("v2p.pace");
    // The invitation is older than every programme start used below (the later of the two dates counts).
    await operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [f.hid]);
    for (const n of [2, 3, 6]) {
      await setProgramme(startFor(n));
      const v = await view(f.a, f.cid);
      expect([n, v.date.day, v.date.programme?.pilotDay]).toEqual([n, WINDOW[n - 1], n]);
      expect([n, v.plans.map((p) => p.lessonVersionId)]).toEqual([n, [ps.get(WINDOW[n - 1]!)]]);
      expect([n, (await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId)]).toEqual([n, WINDOW.slice(0, n).map((d) => ps.get(d))]);
    }
    await setProgramme("2026-09-01"); // long ago: clamped to the last window day
    const end = await view(f.a, f.cid);
    expect(end.date).toMatchObject({ day: LAST, source: "programme", programme: { pilotDay: WINDOW.length, pilotDays: WINDOW.length } });
    expect(end.plans.map((p) => p.lessonVersionId)).toEqual([ps.get(LAST)]);
    const all = (await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId);
    expect(all).toEqual(WINDOW.map((d) => ps.get(d)));
    expect(all).not.toContain(psOutside);
    expect(all).not.toContain(psToday);
  });

  it("a household invited after the programme start begins at day 1 (its own invitation date counts)", async () => {
    await setProgramme(startFor(5));
    const f = await admitted("v2p.late"); // invited now
    expect((await view(f.a, f.cid)).date).toMatchObject({ day: FIRST, programme: { pilotDay: dayFor(TODAY) } });
  });

  it("an MS child gets the MS lesson of its pilot day, never the PS one", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.ms", "MS");
    const v = await view(f.a, f.cid);
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([msSept01]);
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: ps.get(FIRST)! })).status).toBe(404);
  });

  it("an approved but unpublished edition, or an unapproved one, is never offered; an unapproved one cannot be published", async () => {
    await setProgramme(TODAY);
    const approvedOnly = await draft("fx-prog-approuve-non-publie", FIRST, 2);
    await approve(approvedOnly);
    const unapproved = await draft("fx-prog-non-approuve", FIRST, 3);
    await expect(publish(unapproved)).rejects.toMatchObject({ constraint: "teka_v2_release_unapproved" });
    const f = await admitted("v2p.unapproved");
    const v = await view(f.a, f.cid);
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([ps.get(FIRST)]);
    for (const id of [approvedOnly, unapproved]) expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: id })).status).toBe(404);
    expect((await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId)).toEqual([ps.get(FIRST)]);
  });
});

describe("programme: every other gate still applies", () => {
  it("an uninvited household sees nothing and cannot enroll", async () => {
    await setProgramme("2026-09-01");
    const f = await home("v2p.uninvited");
    const cid = await child(f);
    expect(await view(f.a, cid)).toMatchObject({ enabled: false, plans: [], session: null });
    expect((await api.enroll(f.a, cid, "PS")).status).toBe(404);
    expect((await library(f.a, cid)).entries).toEqual([]);
    expect((await api.media(f.a, cid, DIGEST)).status).toBe(404);
  });

  it("read-only switches: the programme day is shown, nothing can be recorded; switches off: nothing at all", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.toggles");
    await toggles(true, false);
    const ro = await view(f.a, f.cid);
    expect(ro).toMatchObject({ enabled: true, access: { canWrite: false }, date: { day: FIRST, source: "programme" } });
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: ps.get(FIRST)! })).status).toBe(404);
    await toggles(false, false);
    expect(await view(f.a, f.cid)).toMatchObject({ enabled: false, plans: [] });
    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(404);
    expect(await attempts(f.cid)).toEqual([]);
  });

  it("revocation closes the programme at once (view, library, media, writes); history is kept", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.revoked");
    await playAll(f.a, f.cid, ps.get(FIRST)!);
    await revoke(f.hid);
    expect(await view(f.a, f.cid)).toMatchObject({ enabled: false, plans: [], session: null });
    expect((await library(f.a, f.cid)).entries).toEqual([]);
    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(404);
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: ps.get(FIRST)! })).status).toBe(404);
    expect((await attempts(f.cid)).map((a) => a.state)).toEqual(["completed"]);
  });

  it("the cap of five households still holds: a sixth invitation is refused", async () => {
    await setProgramme(TODAY);
    const homes: Home[] = [];
    for (let i = 0; i < 6; i++) homes.push(await home(`v2p.cap${i}`));
    for (const f of homes.slice(0, 5)) await invite(f.hid);
    await expect(invite(homes[5]!.hid)).rejects.toMatchObject({ constraint: "pilot_household_limit" });
  });
});

describe("programme: existing data, history and progress survive", () => {
  it("a run recorded on the real calendar stays intact and readable when the programme starts, and counts again when it ends", async () => {
    const f = await admitted("v2p.history");
    await playAll(f.a, f.cid, psToday); // recorded before the programme exists (calendar mode)
    const before = await attempts(f.cid);
    expect(before.map((a) => [a.edition_id, a.state])).toEqual([[psToday, "completed"]]);

    await setProgramme(TODAY);
    // Same rows, unchanged; the earlier run stays readable by its lesson version (history), but is not offered as a plan.
    expect(await attempts(f.cid)).toEqual(before);
    const hist = await view(f.a, f.cid, psToday);
    expect(hist.session?.lessonVersionId).toBe(psToday);
    expect(hist.plans.map((p) => p.lessonVersionId)).toEqual([ps.get(FIRST)]);

    // A run on the programme, partly played (resume), then the next pilot day.
    let s = await open(f.a, f.cid, ps.get(FIRST)!);
    s = await step(f.a, f.cid, s, { type: "start", activityKey: PLAY[0]![0] });
    const resumed = await view(f.a, f.cid);
    expect(resumed.plans[0]).toMatchObject({ lessonVersionId: ps.get(FIRST), run: { key: s.key } });
    expect(resumed.plans[0]!.run?.stage).not.toBe("complete");
    await operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [f.hid]);
    await setProgramme(startFor(2));
    const next = await view(f.a, f.cid);
    expect(next.plans.map((p) => p.lessonVersionId)).toEqual([ps.get("2026-09-02")]);
    // The open run of day 1 is not ended by the new day; it is still reachable through its lesson version.
    expect((await view(f.a, f.cid, ps.get(FIRST))).session?.lessonVersionId).toBe(ps.get(FIRST));
    expect((await attempts(f.cid)).find((a) => a.edition_id === ps.get(FIRST))).toMatchObject({ state: "in_progress" });

    // Removing the programme returns to the real calendar; every run is still there.
    await clearProgramme();
    const back = await view(f.a, f.cid);
    expect(back.date).toMatchObject({ day: TODAY, source: "calendar" });
    expect((await attempts(f.cid)).length).toBe(2);
    expect((await progress(f.a, f.cid)).lessons.find((l) => l.lessonVersionId === psToday)).toMatchObject({ status: "completed" });
  });
});

/* ------------------------------------------------------------------ independent review 11 (m1, m2, m3, m5, n4) */

describe("programme: no servable lesson date is CLOSED, never the real calendar (review 11)", () => {
  /** Closed for this child: no plan, no library, no calendar lesson, no media, no write, nothing recorded. */
  async function expectClosed(f: Home & { cid: string }, editions: string[]): Promise<void> {
    const v = await view(f.a, f.cid);
    expect(v).toMatchObject({ enabled: false, plans: [], session: null, date: { day: TODAY, source: "programme" } });
    expect(v.date.programme).toBeUndefined();
    expect((await library(f.a, f.cid)).entries).toEqual([]);
    expect((await calendar(f.a, f.cid)).days).toEqual([]);
    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(404);
    for (const id of editions) expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: id })).status).toBe(404);
    expect(await attempts(f.cid)).toEqual([]);
  }

  it("m3: before starts_on (household zone) the programme is not open; on starts_on it is day 1", async () => {
    const f = await admitted("v2p.notyet");
    await setProgramme(shift(TODAY, 1));
    await expectClosed(f, [ps.get(FIRST)!, psToday]);
    await setProgramme(TODAY);
    const v = await view(f.a, f.cid);
    expect(v).toMatchObject({ enabled: true, date: { day: FIRST, programme: { pilotDay: 1 } } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([ps.get(FIRST)]);
  });

  it("review 13: a closed programme serves no media, not even for a lesson the child already played", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.closedmedia");
    await playAll(f.a, f.cid, ps.get(FIRST)!);
    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(200);
    await setProgramme(shift(TODAY, 1)); // starts_on moved to tomorrow: not open
    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(404);
    expect((await view(f.a, f.cid, ps.get(FIRST))).session).toBeNull();
    expect((await attempts(f.cid)).map((x) => x.state)).toEqual(["completed"]); // history kept
    await setProgramme(TODAY);
    expect((await api.media(f.a, f.cid, DIGEST)).status).toBe(200);
  });

  it("m1: a window without any eligible date on the child's route is closed", async () => {
    const f = await admitted("v2p.empty");
    await setProgramme(TODAY, "2026-08-01", "2026-08-20"); // before the school year: no eligible date
    await expectClosed(f, [ps.get(FIRST)!, psToday]);
  });

  it("m5: a window after the household's real today is never served; a window straddling today stops at today", async () => {
    const futureDay = shift(TODAY, 21);
    expect(futureDay <= "2027-07-02", "the future edition stays inside the school year").toBe(true);
    const psFuture = await approvedAndPublished(`fx-prog-ps-futur-${futureDay}`, futureDay, 1);
    const f = await admitted("v2p.future");
    await setProgramme("2026-09-01", shift(TODAY, 14), shift(TODAY, 28));
    await expectClosed(f, [psFuture, psToday]);
    await setProgramme("2026-09-01", TODAY, shift(TODAY, 28)); // pilot day far beyond: clamped to today, never later
    const v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: TODAY, source: "programme" });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([psToday]);
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: psFuture })).status).toBe(404);
    const listed = (await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId);
    expect(listed).toEqual([psToday]);
    expect((await calendar(f.a, f.cid)).days.flatMap((d) => d.lessons.map((l) => l.lessonVersionId))).toEqual([psToday]);
  });

  it("n4: a programme table teka_app cannot read closes V2 for the household (no error)", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.unreadable");
    await operator("revoke select on teka_v2_release.pilot_programme from teka_app");
    try {
      const r = await api.view(f.a, f.cid);
      expect(r.status).toBe(200);
      expect(pilotChildViewWire.parse(await body(r))).toMatchObject({ enabled: false, plans: [] });
      expect(await asActor(f.a, async (_actor, tx) => (await pilotEntry(tx, f.hid)) !== null)).toBe(false);
    } finally {
      await operator("grant select on teka_v2_release.pilot_programme to teka_app");
    }
    expect((await view(f.a, f.cid)).enabled).toBe(true);
  });

  it("m2: without USAGE on teka_v2_release the clock is closed cleanly (V1 fallback), never an error", async () => {
    await setProgramme(TODAY);
    const f = await admitted("v2p.nousage");
    await operator("revoke usage on schema teka_v2_release from teka_app");
    try {
      const r = await api.view(f.a, f.cid);
      expect(r.status).toBe(200);
      expect(pilotChildViewWire.parse(await body(r))).toMatchObject({ enabled: false, plans: [] });
      // The family-mode decision (decideFamilyMode -> pilotEntry) answers "not admitted": the V1 pages render.
      expect(await asActor(f.a, async (_actor, tx) => (await pilotEntry(tx, f.hid)) !== null)).toBe(false);
    } finally {
      await operator("grant usage on schema teka_v2_release to teka_app");
    }
    expect((await view(f.a, f.cid)).enabled).toBe(true);
  });

  it("n4: Monday-Friday pacing from a weekend start, on a fixed clock (Saturday, Sunday, Monday = day 1; Tuesday = day 2)", async () => {
    const f = await admitted("v2p.weekend");
    await operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [f.hid]);
    let sat = shift(TODAY, 1);
    while (new Date(`${sat}T00:00:00Z`).getUTCDay() !== 6) sat = shift(sat, 1);
    await setProgramme(sat);
    // Noon in Kinshasa (UTC+1) on each civil date; only Date is faked (timers stay real for the database driver).
    const at = (d: string) => vi.setSystemTime(new Date(`${d}T11:00:00Z`));
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      at(shift(sat, -1)); // the Friday before: not open
      expect(await view(f.a, f.cid)).toMatchObject({ enabled: false, plans: [] });
      const seen: [string, number | undefined, string][] = [];
      for (const d of [sat, shift(sat, 1), shift(sat, 2), shift(sat, 3)]) {
        at(d);
        const v = await view(f.a, f.cid);
        seen.push([v.date.day, v.date.programme?.pilotDay, v.plans[0]?.lessonVersionId ?? ""]);
      }
      expect(seen).toEqual([
        [WINDOW[0], 1, ps.get(WINDOW[0]!)],
        [WINDOW[0], 1, ps.get(WINDOW[0]!)],
        [WINDOW[0], 1, ps.get(WINDOW[0]!)],
        [WINDOW[1], 2, ps.get(WINDOW[1]!)],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ------------------------------------------------------------------ TEKA-V2-P10A: school-year window, monthly publication */

describe("10-A: a school-year window follows the monthly publications (docs/v2-phase10a/PROGRAMME-EXTENSION.md)", () => {
  const YEAR_END = "2027-07-02";
  const operatorCommand = async (cmd: ProgrammeCommand) => {
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    try {
      return await pilotProgramme(c, cmd);
    } finally {
      await c.end();
    }
  };
  const sept = (d: number) => `2026-09-${String(d).padStart(2, "0")}`;
  /**
   * TD-88 oracle, independent of programme-lib: the grades of the open enrollments of admitted households, every calendar
   * day in (from, to] (this fixture calendar has every day eligible and no holiday), minus the visible editions.
   */
  const missingOracle = async (from: string, to: string): Promise<string[]> => {
    const grades = (await fixtureExec(t, `select distinct e.grade_code as g from teka_v2.child_grade_enrollment e
        join teka_v2_release.pilot_household h on h.household_id = e.household_id and h.revoked_at is null where e.closed_at is null`)).rows.map((r) => (r as { g: string }).g);
    const shown = new Set((await fixtureExec(t, "select grade_code || ':' || assignment_date::text as k from teka_v2_pilot.visible_edition")).rows.map((r) => (r as { k: string }).k));
    const out: string[] = [];
    for (let d = shift(from, 1); d <= to; d = shift(d, 1)) for (const g of ["PS", "MS", "GS"]) if (grades.includes(g) && !shown.has(`${g}:${d}`)) out.push(`${g}:${d}`);
    return out;
  };

  it("extend while the pilot runs, then publish 12-30 September: days already reached keep their lesson, history and replay are kept, a gap is an empty day", async () => {
    // The MS route holds the first window (1-11 September), as production holds the 24 pilot lessons.
    const ms = new Map<string, string>([[FIRST, msSept01]]);
    for (const d of WINDOW.slice(1)) ms.set(d, await approvedAndPublished(`fx-p10-ms-${d}`, d, 1, "MS"));
    const f = await admitted("v2p.p10a", "MS");
    await operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [f.hid]);

    // Pilot day 13 on the 09-A window (11 dates on this every-day calendar): clamped to the last date, as in production after day 9.
    await setProgramme(startFor(13));
    let v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: LAST, source: "programme", programme: { pilotDay: 11, pilotDays: 11, lastLessonDate: LAST } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([ms.get(LAST)]);
    await playAll(f.a, f.cid, ms.get(LAST)!);
    const [done] = await attempts(f.cid);
    expect(done).toMatchObject({ edition_id: ms.get(LAST), state: "completed" });

    // The operator extends the window WHILE the switches are on. Extend never goes beyond what every ENROLLED route has
    // published (MS: 11 September here) except the exact (grade, date) pairs listed with --allow-missing (TD-88).
    const extCmd: ProgrammeCommand = { action: "extend", execute: true, lastLessonDate: sept(30), recordedBy: "FICTIF opérateur", reference: "FICTIF paquet septembre" };
    expect(await operatorCommand(extCmd).catch((e: { code?: string }) => e.code)).toBe("programme_unpublished");
    const allowMissing = await missingOracle(LAST, sept(30));
    expect(allowMissing).toContain(`MS:${sept(12)}`);
    const ext = await operatorCommand({ ...extCmd, allowMissing });
    expect(ext).toMatchObject({
      status: "extended",
      switchesOn: 2,
      publishedThrough: LAST,
      coverage: { from: LAST, to: sept(30), missing: allowMissing },
      previous: { last_lesson_date: LAST },
      programme: { first_lesson_date: FIRST, last_lesson_date: sept(30), starts_on: startFor(13) },
    });

    // Nothing published after 11 September on this route yet: the same day, the same lesson, the same « jour N sur M ».
    v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: LAST, programme: { pilotDay: 11, pilotDays: 11, lastLessonDate: sept(30) } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([ms.get(LAST)]);
    expect((await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId)).toEqual(WINDOW.map((d) => ms.get(d)));

    // Replay of the completed lesson: a NEW run; the original completed run is never written again.
    const replay = await api.post(f.a, f.cid, { type: "open", lessonVersionId: ms.get(LAST)!, replay: true, replayFromKey: done!.id });
    expect(replay.status).toBe(201);
    const afterReplay = await attempts(f.cid);
    expect(afterReplay).toHaveLength(2);
    expect(afterReplay.find((a) => a.id === done!.id)).toEqual(done);

    // The next monthly package: 12-30 September, without 13 September (an excluded lesson). No release, no re-record.
    for (let d = 12; d <= 30; d++) if (d !== 13) ms.set(sept(d), await approvedAndPublished(`fx-p10-ms-${sept(d)}`, sept(d), 1, "MS"));
    v = await view(f.a, f.cid);
    // Pilot day 13 now has a date of its own: 13 September, which has no lesson on this route (an empty day, as for
    // MS 2 September in production); the library keeps every earlier day.
    expect(v).toMatchObject({ enabled: true, date: { day: sept(13), programme: { pilotDay: 13, pilotDays: 30 } } });
    expect(v.plans).toEqual([]);
    const libraryAt13 = await library(f.a, f.cid);
    expect(libraryAt13.entries.map((e) => e.lessonVersionId)).toEqual([...WINDOW, sept(12)].map((d) => ms.get(d)));
    // TEKA-V2-P10B (owner decision 2026-12-12): the empty day names the most recent EARLIER library lesson as a revision
    // (12 September); it is one of the library's entries, it is not a plan, and reading it records nothing.
    const attemptsAt13 = await attempts(f.cid);
    expect(v.revision).toEqual({ lessonVersionId: ms.get(sept(12)), date: sept(12), titleFr: LESSON_MS.titleFr });
    expect(libraryAt13.entries.some((e) => e.lessonVersionId === v.revision?.lessonVersionId)).toBe(true);
    // An approved but UNPUBLISHED edition (a slot-2 lesson on 12 September) is never the suggestion: only the visible
    // pointer counts.
    const hidden = await draft("fx-p10-ms-0912-hidden", sept(12), 2, "MS");
    await approve(hidden);
    expect((await view(f.a, f.cid)).revision?.lessonVersionId).toBe(ms.get(sept(12)));
    // The suggestion cannot be opened as a run (it is not the day's plan): 404, nothing written.
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: ms.get(sept(12))! })).status).toBe(404);
    expect(await attempts(f.cid)).toEqual(attemptsAt13);
    // History: the completed run stays readable by its lesson version and counted in progress.
    const hist = await view(f.a, f.cid, ms.get(LAST));
    expect(hist.session?.lessonVersionId).toBe(ms.get(LAST));
    expect((await progress(f.a, f.cid)).lessons.find((l) => l.lessonVersionId === ms.get(LAST))?.status).toBe("completed");

    // The next weekday: day 14 = 14 September, offered and playable; the 11 September runs are untouched.
    await setProgramme(startFor(14), FIRST, YEAR_END);
    v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: sept(14), programme: { pilotDay: 14, pilotDays: 30 } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([ms.get(sept(14))]);
    expect(v.revision).toBeUndefined(); // a day with a plan has no revision suggestion
    await playAll(f.a, f.cid, ms.get(sept(14))!);
    const final = await attempts(f.cid);
    expect(final.find((a) => a.id === done!.id)).toEqual(done);
    expect(final.filter((a) => a.edition_id === ms.get(sept(14))).map((a) => a.state)).toEqual(["completed"]);
    // Later September dates are never offered before their day; media follow the same day (no grant for a later date).
    expect((await api.post(f.a, f.cid, { type: "open", lessonVersionId: ms.get(sept(15))! })).status).toBe(404);

    // Another household (PS, invited today) is not affected by this household's day: its own day 1 on its own route.
    const other = await admitted("v2p.p10a.other");
    expect((await view(other.a, other.cid)).date).toMatchObject({ day: FIRST, programme: { pilotDay: 1 } });
    expect((await view(f.a, f.cid)).date.day).toBe(sept(14));
  });

  it("extend refuses without a row and never shortens; a pilot day beyond every published date stays on the last one (not an empty day)", async () => {
    expect((await operatorCommand({ action: "extend", execute: true, lastLessonDate: YEAR_END, recordedBy: "x", reference: "y" }).catch((e: { code?: string }) => e.code))).toBe("programme_absent");
    await setProgramme(startFor(3), FIRST, "2026-09-30");
    expect((await operatorCommand({ action: "extend", execute: true, lastLessonDate: "2026-09-20", recordedBy: "x", reference: "y" }).catch((e: { code?: string }) => e.code))).toBe("programme_shorten");
    expect((await operatorCommand({ action: "extend", execute: true, lastLessonDate: "2026-09-30", recordedBy: "x", reference: "y" }).catch((e: { code?: string }) => e.code))).toBe("programme_unchanged");
    // An MS household far beyond the published MS dates (pilot day 60): it stays on the last published MS date.
    const f = await admitted("v2p.p10a.beyond", "MS");
    // TD-88: the enrolled route is this household's MS route only (every other household is revoked before each case).
    // Its unpublished October days are refused; listing them is refused too (exceptions: September 2026 only).
    const allowMissing = await missingOracle("2026-09-30", "2026-10-31");
    expect(allowMissing.length).toBeGreaterThan(0);
    expect(allowMissing.every((p) => p.startsWith("MS:"))).toBe(true);
    const dryCmd: ProgrammeCommand = { action: "extend", execute: false, lastLessonDate: "2026-10-31", recordedBy: "x", reference: "y" };
    expect(await operatorCommand(dryCmd).catch((e: { code?: string; issues?: string[] }) => `${e.code} ${e.issues?.join(" ")}`)).toMatch(/^programme_unpublished .*enrolled routes 1, grades MS/);
    expect(await operatorCommand({ ...dryCmd, allowMissing }).catch((e: { code?: string }) => e.code)).toBe("usage");
    // Owner decision 2026-12-20 cited in the reference: the exact list is accepted (dry run, nothing written).
    expect(await operatorCommand({ ...dryCmd, reference: "owner-decision:2026-12-20 y", allowMissing })).toMatchObject({ status: "dry_run", coverage: { missing: allowMissing } });
    await operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [f.hid]);
    await setProgramme(startFor(60), FIRST, YEAR_END);
    const v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: "2026-09-30", programme: { pilotDay: 30, pilotDays: 30 } });
    expect(v.plans).toHaveLength(1);
  });

  it("fix check MINOR-2/3: the default extend needs CONTINUOUS publication on every pilot route after the current last date", async () => {
    // State of the shared fixture here: PS 1-11, 14 September and today; MS 1-12 and 14-30 September (13 excluded).
    await setProgramme(startFor(3), FIRST, LAST);
    // TD-88: the guard reads the ENROLLED routes: one admitted PS household and one admitted MS household.
    await admitted("v2p.p10a.fc.ps");
    await admitted("v2p.p10a.fc.ms", "MS");
    const ext = (lastLessonDate: string) => operatorCommand({ action: "extend", execute: true, lastLessonDate, recordedBy: "FICTIF opérateur", reference: "FICTIF paquet" });
    const refused = (lastLessonDate: string) => ext(lastLessonDate).catch((e: { code?: string; issues?: string[] }) => `${e.code} ${e.issues?.join(" ")}`);
    // PS lacks 12 September: the shorter route wins, although MS is published through 30 September.
    expect(await refused(sept(12))).toMatch(/^programme_unpublished 1 unpublished lesson day\(s\)[^:]*: PS:2026-09-12 /);
    await approvedAndPublished("fx-p10-ps-0912", sept(12), 1);
    // D equal to the last continuously published date of every route: accepted (publishedThrough = earliest latest date).
    expect(await ext(sept(12))).toMatchObject({ status: "extended", previous: { last_lesson_date: LAST }, proposed: { last_lesson_date: sept(12) }, programme: { last_lesson_date: sept(12) } });
    // One day later: 13 September is missing on both routes: refused.
    expect(await refused(sept(13))).toMatch(/^programme_unpublished 2 unpublished lesson day\(s\)[^:]*: PS:2026-09-13,MS:2026-09-13 /);
    // A hole in the middle is refused even when a later date is published on every route (September and "November"
    // published, "October" missing): MS 30 September exists, PS 14 September exists, the dates between do not.
    await approvedAndPublished("fx-p10-ps-0913", sept(13), 1);
    expect(await refused(sept(14))).toMatch(/^programme_unpublished 1 unpublished lesson day\(s\)[^:]*: MS:2026-09-13 /); // MS 13 still missing
    expect(await refused(sept(30))).toMatch(/^programme_unpublished \d+ unpublished lesson day\(s\)[^:]*: [A-Z:0-9,-]*MS:2026-09-13/);
    expect((await operator("select last_lesson_date::text as l from teka_v2_release.pilot_programme")).rows[0]).toEqual({ l: sept(12) });
  });
});

/* ------------------------------------------------------------------ P10B review MINOR-3 (bc73cb1a): the revision suggestion fails alone */

describe("P10B MINOR-3: a failure inside the empty-day revision suggestion leaves the plain empty day (savepoint)", () => {
  /** An MS household on an empty day of its route (a September date with no visible MS edition, after 1 September). */
  async function emptyDay(label: string) {
    const free = (await operator(
      `select d::date::text as d from generate_series(date '2026-09-02', date '2026-09-30', interval '1 day') d
        where not exists (select 1 from teka_v2_pilot.visible_edition v where v.grade_code = 'MS' and v.assignment_date = d::date)
        order by 1 limit 1`,
    )).rows[0] as { d: string } | undefined;
    expect(free, "the fixture has an MS date without a lesson in September").toBeDefined();
    const day = free!.d;
    // A later MS date must be published, otherwise the pilot day is clamped to the route's last published date (not an
    // empty day); true after the 10-A case above, created here when this describe runs alone.
    const later = (await operator("select 1 from teka_v2_pilot.visible_edition where grade_code = 'MS' and assignment_date > $1::date", [day])).rowCount;
    if (!later) await approvedAndPublished(`fx-p10b-ms-${shift(day, 1)}`, shift(day, 1), 1, "MS");
    const earlier = (await operator("select e.id::text as id, v.assignment_date::text as d from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id where v.grade_code = 'MS' and v.assignment_date < $1::date order by v.assignment_date desc, v.slot limit 1", [day])).rows[0] as { id: string; d: string };
    const f = await admitted(label, "MS");
    await operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [f.hid]);
    // This fixture calendar has every day eligible: pilot day N is the N-th day of September.
    await setProgramme(startFor(Number(day.slice(8, 10))), FIRST, sept30);
    return { f, day, earlier };
  }
  const sept30 = "2026-09-30";
  const attemptRows = async (cid: string) =>
    (await operator("select id::text as id, md5(row_to_json(a)::text) as row from teka_v2_pilot.lesson_attempt a where child_id = $1 order by id", [cid])).rows as { id: string; row: string }[];

  it("GET: an error thrown inside the suggestion answers 200 with the plain empty day; the next GET suggests again", async () => {
    const { f, day, earlier } = await emptyDay("v2p.p10b.sp.get");
    const before = await attemptRows(f.cid);
    const ok = await view(f.a, f.cid);
    expect(ok).toMatchObject({ enabled: true, plans: [], date: { day }, revision: { lessonVersionId: earlier.id, date: earlier.d } });
    inject.domainCalls = 0;
    inject.domainThrows = true;
    let failing: Response;
    try {
      failing = await api.view(f.a, f.cid);
    } finally {
      inject.domainThrows = false;
    }
    expect(inject.domainCalls).toBeGreaterThan(0); // the injected failure really ran inside the suggestion
    expect(failing.status).toBe(200);
    const plain = pilotChildViewWire.parse(await body(failing));
    expect(plain).toMatchObject({ enabled: true, plans: [], date: { day } });
    expect(plain.revision).toBeUndefined();
    const { revision: _suggested, ...plainOfOk } = ok;
    expect(plain).toEqual(plainOfOk);
    expect(await view(f.a, f.cid)).toEqual(ok);
    expect(await attemptRows(f.cid)).toEqual(before);
  });

  it("a real SQL error (statement timeout) inside the savepoint: plain empty day; the request transaction stays usable and commits", async () => {
    const { f, day, earlier } = await emptyDay("v2p.p10b.sp.sql");
    const before = await attemptRows(f.cid);
    const seen: { sqlstate?: string; spCalls: number } = { spCalls: 0 };
    const r = await withActor(
      req("GET", "/test-only/read", { cookie: f.a.cookie }),
      async (actor, ctx) => {
        const timeoutBefore = ((await ctx.tx.execute<{ statement_timeout: string }>(sql`show statement_timeout`)).rows[0] as { statement_timeout: string }).statement_timeout;
        // The request transaction, except that the suggestion's savepoint runs its first statement under a 20 ms
        // statement_timeout after a 1 s sleep: a real PostgreSQL error (57014) inside the savepoint.
        const wrapped = new Proxy(ctx.tx, {
          get(target, key) {
            if (key === "transaction") {
              return (fn: (sp: ContextTx) => Promise<unknown>) =>
                target.transaction(async (sp) => {
                  seen.spCalls++;
                  let fired = false;
                  const failingSp = new Proxy(sp, {
                    get(s, k) {
                      if (k === "execute")
                        return async (q: Parameters<typeof s.execute>[0]) => {
                          if (!fired) {
                            fired = true;
                            await s.execute(sql`set local statement_timeout = '20ms'`);
                            try {
                              await s.execute(sql`select pg_sleep(1)`);
                            } catch (e) {
                              const c = e as { code?: string; cause?: { code?: string } };
                              seen.sqlstate = c.code ?? c.cause?.code;
                              throw e;
                            }
                          }
                          return s.execute(q);
                        };
                      const v = Reflect.get(s, k) as unknown;
                      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(s) : v;
                    },
                  });
                  return fn(failingSp as unknown as ContextTx);
                });
            }
            const v = Reflect.get(target, key) as unknown;
            return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
          },
        });
        const plain = await pilotChildViewWithRevision(wrapped, actor, f.cid, null);
        // The same request transaction afterwards: usable, the savepoint's SET LOCAL rolled back, a second suggestion works.
        const timeoutAfter = ((await ctx.tx.execute<{ statement_timeout: string }>(sql`show statement_timeout`)).rows[0] as { statement_timeout: string }).statement_timeout;
        const one = ((await ctx.tx.execute<{ one: number }>(sql`select 1 as one`)).rows[0] as { one: number }).one;
        const again = await pilotChildViewWithRevision(ctx.tx, actor, f.cid, null);
        return json(200, { plain, again, timeoutBefore, timeoutAfter, one }, { requestId: ctx.requestId });
      },
      { abort: learningAbort },
    );
    expect(r.status).toBe(200);
    const out = await body<{ plain: Record<string, unknown>; again: Record<string, unknown>; timeoutBefore: string; timeoutAfter: string; one: number }>(r);
    expect(seen).toEqual({ sqlstate: "57014", spCalls: 1 });
    expect(out.plain).toMatchObject({ enabled: true, plans: [], date: { day } });
    expect(out.plain.revision).toBeUndefined();
    expect(out.again).toMatchObject({ enabled: true, plans: [], date: { day }, revision: { lessonVersionId: earlier.id, date: earlier.d } });
    expect(out.timeoutAfter).toBe(out.timeoutBefore);
    expect(out.one).toBe(1);
    // The request committed (withActor answered 200 after its commit) and nothing was recorded.
    expect(await attemptRows(f.cid)).toEqual(before);
    expect(await view(f.a, f.cid)).toMatchObject({ revision: { lessonVersionId: earlier.id } });
  });
});
