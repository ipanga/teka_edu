/**
 * TEKA-V2-P05B: the canonical release track (migration 0026) through the REAL route handlers on a disposable
 * database SEALED canonical_rehearsal (local lab). Covers closed gates, invitation eligibility, exact approvals and
 * version publication, the five-household cap, revocation, history, dates and private media.
 *
 * Fixtures are FICTIF. Invitations, switches, approvals and editions are written AS teka_migrator (the operator's
 * role; guards still run). Every answer under test comes from the app routes as teka_app. "Today" is the real
 * Africa/Kinshasa civil date, so the suite needs a run inside the 2026-2027 school year.
 */
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as pilotRoute from "@/app/api/v2/pilot/children/[childId]/route";
import * as mediaRoute from "@/app/api/v2/pilot/media/[sha256]/route";
import type { LibraryView } from "@/components/v2/pilot-library/types";
import type { Actor } from "@/server/actor/actor";
import { resetEnvCacheForTests } from "@/server/config/env";
import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { pilotLibraryView } from "@/server/v2/pilot/library";
import { PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_ROOT_ENV, PILOT_MEDIA_RELEASE_SCHEMA, PILOT_AUDIO_TEXT_FIELD } from "@/server/v2/pilot/media";
import { civilDateInTimeZone } from "@/shared/contracts/v2/calendar";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, pilotChildViewWire, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import { activateProduction, publishCalendarRelease, ReleaseRefused, setSwitches, switchesFor, switchStateOf, type SwitchState } from "../../scripts/v2/release-lib";
import { importFoundationsDraftInTransaction, packageDigest, readFoundationsPackage, V2ImportError } from "@/server/v2/application/importer";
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

const YEAR = "2026-2027";
const RELEASE = "fx-v2-canonical-release";
const OBJECTIVE = "LAN.VOC.PS.01";
const ZONE = "Africa/Kinshasa";
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const TODAY = civilDateInTimeZone(Date.now(), ZONE);
const YESTERDAY = shift(TODAY, -1);
const TOMORROW = shift(TODAY, 1);
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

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
  view: (a: Adult, cid: string) => pilotRoute.GET(req("GET", `/api/v2/pilot/children/${cid}`, { cookie: a.cookie }), P({ childId: cid })),
  post: (a: Adult, cid: string, b: unknown) => pilotRoute.POST(req("POST", `/api/v2/pilot/children/${cid}`, { cookie: a.cookie, body: b }), P({ childId: cid })),
  enroll: (a: Adult, cid: string, gradeCode: "PS" | "MS", replaceEnrollmentId?: string) =>
    enrollmentRoute.POST(
      req("POST", `/api/v2/foundation/children/${cid}/enrollment`, {
        cookie: a.cookie,
        body: {
          gradeCode,
          academicYear: YEAR,
          calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 },
          startDate: null,
          ...(replaceEnrollmentId ? { replaceEnrollmentId } : {}),
        },
      }),
      P({ childId: cid }),
    ),
  media: (a: Adult, cid: string, digest: string) => mediaRoute.GET(req("GET", `/api/v2/pilot/media/${digest}?child=${cid}`, { cookie: a.cookie }), P({ sha256: digest })),
});

const view = async (a: Adult, cid: string) => pilotChildViewWire.parse(await body(await api.view(a, cid)));

async function library(a: Adult, cid: string): Promise<LibraryView> {
  const r = await withActor(
    req("GET", "/test-only/library", { cookie: a.cookie }),
    async (actor, ctx) => json(200, await pilotLibraryView(ctx.tx, actor, cid), { requestId: ctx.requestId }),
    { abort: learningAbort },
  );
  expect(r.status).toBe(200);
  return body<LibraryView>(r);
}

/* ------------------------------------------------------------------ content and media */

/** The packaged PS lesson, each ref pinned to the digest of the fictional bytes "<mediaId>@<version>". */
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
const PLAY = LESSON.activities.map((a) => {
  if (a.kind !== "listen_and_choose") throw new Error("fixture expects listen_and_choose");
  return [a.key, a.params.correctKey] as const;
});
const DIGEST = pilotMediaUses(LESSON)[0]!.ref.sha256;

/** Writes the release package (bytes and manifest) and returns the manifest digest an approval must record. */
function writeReleaseMedia(content: PilotLesson = LESSON, ownDirectory = false): string {
  const activities = new Map(content.activities.map((a) => [a.key, a] as const));
  const assets = new Map<string, Record<string, unknown>>();
  const files: [string, Buffer][] = [];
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
    files.push([`${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`, bytes]);
  }
  const manifest = JSON.stringify({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: [...assets.values()] });
  // An approved manifest may live in its own immutable directory <root>/<sha256 of manifest.json>.
  const dir = ownDirectory ? path.join(mediaDir, sha(manifest)) : mediaDir;
  if (ownDirectory) mkdirSync(dir);
  for (const [name, bytes] of files) writeFileSync(path.join(dir, name), bytes);
  writeFileSync(path.join(dir, "manifest.json"), manifest);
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

async function draft(key: string, versionNo: number, date: string, slot: number, origin = "canonical", content: PilotLesson = LESSON): Promise<string> {
  const r = await asMigrator((c) =>
    c.query<{ id: string }>(
      `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
              assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
       select $1, $2, 'PS', $3, date '2026-09-01', date '2027-07-02', v.id, $4::date, $5, $6, o.id, $7, 'teka-v2-pilot/1', 'teka-v2-pilot/1',
              $8::jsonb, public.teka_jsonb_sha256($8::jsonb), $9, $10
         from teka_v2.calendar_profile_version v, teka_v2.objective_version o
        where v.profile_id = $11 and v.version_no = 1 and o.objective_id = $12
       returning id::text as id`,
      [key, versionNo, YEAR, date, slot, RELEASE, origin, JSON.stringify(content), content.activities.length, randomUUID(), PILOT_FIXTURE_CALENDAR_PROFILE_ID, OBJECTIVE],
    ),
  );
  return r.rows[0]!.id;
}
/** contentSha null: the edition's own digest (an exact approval). */
const approve = (editionId: string, contentSha: string | null = null, manifest: string = manifestSha) =>
  operator(
    `insert into teka_v2_release.edition_approval (edition_id, content_sha256, media_manifest_sha256, approved_by, approval_reference)
     select id, coalesce($2, content_sha256), $3, 'FICTIF relecteur', 'FICTIF essai local' from teka_v2_pilot.lesson_edition where id = $1::uuid`,
    [editionId, contentSha, manifest],
  );
const publish = (editionId: string, supersedes: string | null = null) =>
  operator(
    `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
     select id, 'published', content_sha256, $2::uuid, $3, null, $4::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition where id = $1::uuid`,
    [editionId, supersedes, supersedes ? "closed" : null, randomUUID()],
  );
async function approvedAndPublished(key: string, date: string, slot: number): Promise<string> {
  const id = await draft(key, 1, date, slot);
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
    // Every weekday number: the suite runs on any day of the week.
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
    await c.query("insert into teka_v2.objective (id, grade_code) values ($1, 'PS')", [OBJECTIVE]);
    await c.query("insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, 'PS', 1, $2, 'LAN', 'FICTIF : mots familiers.')", [
      OBJECTIVE,
      RELEASE,
    ]);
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
const attemptCount = async (cid: string) => ((await fixtureExec(t, "select count(*)::int as n from teka_v2_pilot.lesson_attempt where child_id = $1", [cid])).rows[0] as { n: number }).n;

async function playAll(a: Adult, cid: string, editionId: string): Promise<void> {
  const opened = await api.post(a, cid, { type: "open", lessonVersionId: editionId });
  expect(opened.status).toBe(201);
  let s = pilotOpenResultWire.parse(await body(opened)).session.snapshot as Snap;
  const step = async (transition: Record<string, unknown>) => {
    const r = await api.post(a, cid, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition } });
    expect(r.status).toBe(200);
    s = pilotTransitionOutcomeWire.parse(await body(r)).outcome.snapshot;
  };
  for (const [activityKey, choiceKey] of PLAY) {
    await step({ type: "start", activityKey });
    await step({ type: "answer", activityKey, answer: { kind: "listen_and_choose", choiceKey } });
    await step({ type: "advance", activityKey });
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

let edToday: string;
let edYesterday: string;
let edTomorrow: string;

beforeAll(async () => {
  expect(TODAY >= "2026-09-02" && TODAY <= "2027-07-01", "run inside the 2026-2027 school year").toBe(true);
  t = await createTestDb("v2release");
  expect((await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
  h = createHarness(t);
  mediaDir = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-v2-release-media-")));
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  releaseEnv();
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
  manifestSha = writeReleaseMedia();
  await seedCatalog();
  edYesterday = await approvedAndPublished("fx-rel-hier", YESTERDAY, 1);
  edToday = await approvedAndPublished("fx-rel-jour", TODAY, 1);
  edTomorrow = await approvedAndPublished("fx-rel-demain", TOMORROW, 1);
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
  // Invitations are revoked, not deleted, between cases: the cap counts current ones only.
  await operator("update teka_v2_release.pilot_household set revoked_at = now() where revoked_at is null");
});

/* ------------------------------------------------------------------ cases */

describe("publication: canonical origin and exact approval", () => {
  it("refuses a fixture edition on a canonical database", async () => {
    await expect(draft("fx-rel-fixture", 1, TODAY, 4, "fictional_fixture")).rejects.toMatchObject({ constraint: "teka_v2_release_origin" });
  });

  it("publishes only with an approval of exactly this content; an approval is immutable; a new version needs its own", async () => {
    const v1 = await draft("fx-rel-version", 1, TODAY, 2);
    await expect(publish(v1)).rejects.toMatchObject({ constraint: "teka_v2_release_unapproved" });
    await approve(v1);
    await publish(v1);
    await expect(operator("update teka_v2_release.edition_approval set approved_by = 'x' where edition_id = $1", [v1])).rejects.toMatchObject({
      constraint: "teka_v2_pilot_immutable_row",
    });
    const v2 = await draft("fx-rel-version", 2, TODAY, 2);
    await expect(publish(v2, v1)).rejects.toMatchObject({ constraint: "teka_v2_release_unapproved" });
    await approve(v2);
    await publish(v2, v1);
    const other = await draft("fx-rel-autre-contenu", 1, TODAY, 3);
    await approve(other, "0".repeat(64));
    await expect(publish(other)).rejects.toMatchObject({ constraint: "teka_v2_release_unapproved" });
  });
});

describe("closed gates and invitation eligibility", () => {
  it("an uninvited household sees nothing and cannot enroll; invitation opens it; switches close it again", async () => {
    const f = await home("v2r.gate");
    const cid = await child(f);
    expect(await view(f.a, cid)).toMatchObject({ enabled: false, plans: [], session: null });
    expect((await api.enroll(f.a, cid, "PS")).status).toBe(404);
    await invite(f.hid);
    expect((await api.enroll(f.a, cid, "PS")).status).toBe(201);
    expect(await view(f.a, cid)).toMatchObject({ enabled: true, date: { day: TODAY, source: "calendar" } });
    await toggles(true, false);
    expect((await view(f.a, cid)).access.canWrite).toBe(false);
    expect((await api.post(f.a, cid, { type: "open", lessonVersionId: edToday })).status).toBe(404);
    await toggles(false, false);
    expect((await view(f.a, cid)).enabled).toBe(false);
    expect(await attemptCount(cid)).toBe(0);
  });

  it("an inexact opt-in is absent (404); the fixture capability never serves a canonical database", async () => {
    const f = await home("v2r.env");
    const cid = await child(f);
    await invite(f.hid);
    expect((await api.enroll(f.a, cid, "PS")).status).toBe(201);
    process.env.TEKA_V2_RELEASE_CONFIRM = "yes";
    expect((await api.view(f.a, cid)).status).toBe(404);
    releaseEnv();
    process.env.TEKA_V2_FOUNDATION = "fixture"; // both set: release is off, and the fixture path refuses this database
    expect(await view(f.a, cid)).toMatchObject({ enabled: false, plans: [] });
  });
});

describe("dates, private media, history and revocation", () => {
  it("today only for the daily plan, past days in the library, never a future day; approved media; history survives a grade change; revocation closes all", async () => {
    const f = await home("v2r.flow");
    const stranger = await home("v2r.stranger");
    const cid = await child(f);
    await invite(f.hid);
    await invite(stranger.hid);
    expect((await api.enroll(f.a, cid, "PS")).status).toBe(201);

    const v = await view(f.a, cid);
    expect(v.plans.map((p) => p.lessonVersionId)).toContain(edToday);
    expect(v.plans.every((p) => p.date === TODAY)).toBe(true);
    const listed = (await library(f.a, cid)).entries.map((e) => e.lessonVersionId);
    expect(listed).toEqual(expect.arrayContaining([edYesterday, edToday]));
    expect(listed).not.toContain(edTomorrow);

    const served = await api.media(f.a, cid, DIGEST);
    expect(served.status).toBe(200);
    expect(served.headers.get("cache-control")).toContain("no-store");
    expect((await api.media(stranger.a, cid, DIGEST)).status).toBe(404);
    // A manifest that differs by one byte from the approved one serves nothing.
    const file = path.join(mediaDir, "manifest.json");
    const approved = readFileSync(file, "utf8");
    writeFileSync(file, `${approved}\n`);
    try {
      expect((await api.media(f.a, cid, DIGEST)).status).toBe(404);
    } finally {
      writeFileSync(file, approved);
    }

    await playAll(f.a, cid, edToday);
    const placed = await view(f.a, cid);
    expect((await api.enroll(f.a, cid, "MS", placed.placement.enrollmentId!)).status).toBe(201);
    expect((await library(f.a, cid)).entries.map((e) => e.lessonVersionId)).toEqual([edToday]);
    expect((await api.media(f.a, cid, DIGEST)).status).toBe(200);

    await revoke(f.hid);
    expect(await view(f.a, cid)).toMatchObject({ enabled: false, plans: [], session: null });
    expect((await library(f.a, cid)).entries).toEqual([]);
    expect((await api.media(f.a, cid, DIGEST)).status).toBe(404);
    expect((await api.post(f.a, cid, { type: "open", lessonVersionId: edToday })).status).toBe(404);
    expect(await attemptCount(cid)).toBe(1); // history is kept, not deleted
  });
});

describe("two approved versions: historical media and immutable edition history", () => {
  it("serves earlier and current media from their own approved manifests, to the owning household only; history is immutable", async () => {
    const LESSON_V1 = lesson(100);
    const LESSON_V2 = lesson(200);
    const D1 = pilotMediaUses(LESSON_V1)[0]!.ref.sha256;
    const D2 = pilotMediaUses(LESSON_V2)[0]!.ref.sha256;
    expect(new Set([D1, D2, DIGEST]).size).toBe(3);
    // Each version has its own approved manifest in its own <root>/<sha256> directory.
    const m1 = writeReleaseMedia(LESSON_V1, true);
    const m2 = writeReleaseMedia(LESSON_V2, true);
    expect(m1).not.toBe(m2);

    const f = await home("v2r.history");
    const stranger = await home("v2r.history.other");
    const cid = await child(f);
    const strangerChild = await child(stranger);
    await invite(f.hid);
    await invite(stranger.hid);
    expect((await api.enroll(f.a, cid, "PS")).status).toBe(201);
    expect((await api.enroll(stranger.a, strangerChild, "PS")).status).toBe(201);

    const v1 = await draft("fx-rel-histoire", 1, TODAY, 3, "canonical", LESSON_V1);
    await approve(v1, null, m1);
    await publish(v1);
    expect((await api.media(f.a, cid, D1)).status).toBe(200);
    await playAll(f.a, cid, v1); // an attempt on version 1: the child's history

    const v2 = await draft("fx-rel-histoire", 2, TODAY, 3, "canonical", LESSON_V2);
    await approve(v2, null, m2);
    await publish(v2, v1);

    // Current version: its own manifest. Earlier version: still served from ITS manifest, because of the attempt.
    const served2 = await api.media(f.a, cid, D2);
    expect(served2.status).toBe(200);
    expect(served2.headers.get("cache-control")).toContain("no-store");
    expect((await api.media(f.a, cid, D1)).status).toBe(200);
    expect((await api.media(f.a, cid, DIGEST)).status).toBe(200); // other editions, root manifest, unaffected

    // Another household (invited, with a current PS enrollment on the same entitled calendar route):
    // - someone else's child gets nothing for either version;
    // - its own child is eligible for D2 (the currently published shared lesson) -> 200;
    // - its own child has no attempt on superseded v1, so D1 stays 404.
    for (const d of [D1, D2]) expect((await api.media(stranger.a, cid, d)).status).toBe(404);
    expect((await api.media(stranger.a, strangerChild, D2)).status).toBe(200);
    expect((await api.media(stranger.a, strangerChild, D1)).status).toBe(404);
    // An anonymous caller gets nothing for either version.
    const anon = (d: string) => mediaRoute.GET(req("GET", `/api/v2/pilot/media/${d}?child=${cid}`), P({ sha256: d }));
    for (const d of [D1, D2]) expect([401, 404]).toContain((await anon(d)).status);

    // The second manifest differs by one byte from what was approved: its media is refused, the first still serves.
    const second = path.join(mediaDir, m2, "manifest.json");
    const approved2 = readFileSync(second, "utf8");
    writeFileSync(second, `${approved2}\n`);
    try {
      expect((await api.media(f.a, cid, D2)).status).toBe(404);
      expect((await api.media(f.a, cid, D1)).status).toBe(200);
    } finally {
      writeFileSync(second, approved2);
    }
    expect((await api.media(f.a, cid, D2)).status).toBe(200);

    // Immutable history: both editions keep content, approvals and events; the attempt stays on version 1.
    const rows = (
      await operator(
        `select e.id::text as id, e.version_no, a.media_manifest_sha256 as manifest
           from teka_v2_pilot.lesson_edition e join teka_v2_release.edition_approval a on a.edition_id = e.id
          where e.lesson_key = 'fx-rel-histoire' order by e.version_no`,
      )
    ).rows as { id: string; version_no: number; manifest: string }[];
    expect(rows.map((r) => [r.id, r.version_no, r.manifest])).toEqual([
      [v1, 1, m1],
      [v2, 2, m2],
    ]);
    await expect(operator("update teka_v2_pilot.lesson_edition set content = content where id = $1::uuid", [v1])).rejects.toMatchObject({ constraint: "teka_v2_pilot_immutable_row" });
    await expect(operator("delete from teka_v2_release.edition_approval where edition_id = $1::uuid", [v1])).rejects.toBeDefined();
    const events = (
      await operator("select edition_id::text as id, kind from teka_v2_pilot.edition_event where edition_id = any($1::uuid[]) order by (edition_id = $2::uuid) desc, seq", [[v1, v2], v1])
    ).rows as { id: string; kind: string }[];
    expect(events.map((e) => [e.id, e.kind])).toEqual([
      [v1, "published"],
      [v1, "superseded"],
      [v2, "published"],
    ]);
    const onV1 = await fixtureExec(t, "select count(*)::int as n from teka_v2_pilot.lesson_attempt where child_id = $1 and edition_id = $2::uuid", [cid, v1]);
    expect((onV1.rows[0] as { n: number }).n).toBe(1);

    // Revocation closes both versions at once; history is kept.
    await revoke(f.hid);
    for (const d of [D1, D2]) expect((await api.media(f.a, cid, d)).status).toBe(404);
    expect(await attemptCount(cid)).toBe(1);
  });
});

describe("five-household cap", () => {
  it("admits exactly five of eight concurrent invitations; revoking frees one place", async () => {
    const homes: Home[] = [];
    for (let i = 0; i < 8; i++) homes.push(await home(`v2r.cap${i}`));
    const results = await Promise.allSettled(homes.map((f) => invite(f.hid)));
    const admitted = homes.filter((_, i) => results[i]!.status === "fulfilled");
    const refused = homes.filter((_, i) => results[i]!.status === "rejected");
    expect([admitted.length, refused.length]).toEqual([5, 3]);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ constraint: "pilot_household_limit" });
    await revoke(admitted[0]!.hid);
    await invite(refused[0]!.hid);
    // Re-admitting the revoked household while full is refused too.
    await expect(operator("update teka_v2_release.pilot_household set revoked_at = null where household_id = $1", [admitted[0]!.hid])).rejects.toMatchObject({
      constraint: "pilot_household_limit",
    });
  });
});

/* ------------------------------------------------------------------ production operations at canonical_rehearsal */

describe("calendar operations: draft import + publication in ONE transaction (canonical_rehearsal, own disposable database)", () => {
  // calendarProduction itself is hard-wired to the production purpose and stays so; its two exact underlying functions run here.
  let cal: TestDb;
  const pkg = readFoundationsPackage();
  const inTx = async <T>(fn: (c: pg.Client) => Promise<T>, { commit }: { commit: boolean }): Promise<T> => {
    const c = new pg.Client({ connectionString: cal.migratorUrl });
    await c.connect();
    try {
      await c.query("begin");
      const out = await fn(c);
      await c.query(commit ? "commit" : "rollback");
      return out;
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      await c.end();
    }
  };
  const importDraft = (c: pg.Client) => importFoundationsDraftInTransaction(c, pkg, { database: cal.name, purpose: "canonical_rehearsal" });
  const stored = async () =>
    (await fixtureExec(cal, "select status from teka_v2.curriculum_release where id = $1", [pkg.release.releaseId])).rows as { status: string }[];

  beforeAll(async () => {
    cal = await createTestDb("v2calops");
    expect((await sealDatabasePurpose({ migratorUrl: cal.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
  });
  afterAll(async () => {
    await cal?.drop();
  });

  it("refuses outside a transaction or with another sealed purpose, writing nothing", async () => {
    const c = new pg.Client({ connectionString: cal.migratorUrl });
    await c.connect();
    try {
      await expect(importFoundationsDraftInTransaction(c, pkg, { database: cal.name, purpose: "canonical_rehearsal" })).rejects.toMatchObject({ code: "connection_refused" });
    } finally {
      await c.end();
    }
    await expect(inTx((c2) => importFoundationsDraftInTransaction(c2, pkg, { database: cal.name, purpose: "canonical_production" }), { commit: false })).rejects.toBeInstanceOf(V2ImportError);
    expect(await stored()).toEqual([]);
  });

  it("a refused publication rolls the draft import back; a rolled-back success leaves nothing either", async () => {
    await expect(
      inTx(async (c) => {
        expect((await importDraft(c)).status).toBe("imported");
        return publishCalendarRelease(c, pkg.release.releaseId, "0".repeat(64));
      }, { commit: true }),
    ).rejects.toMatchObject({ code: "calendar_state" });
    expect(await stored()).toEqual([]);

    const done = await inTx(async (c) => {
      const imported = await importDraft(c);
      // Drafted inside THIS transaction: visible to it as a draft, published by the very next call.
      expect((await c.query("select status from teka_v2.curriculum_release where id = $1", [imported.releaseId])).rows[0]).toEqual({ status: "draft" });
      return publishCalendarRelease(c, imported.releaseId, packageDigest(pkg));
    }, { commit: false });
    expect(done).toBe("published");
    expect(await stored()).toEqual([]);
  });

  it("commits import + publication together; a repeat is unchanged", async () => {
    const first = await inTx(async (c) => {
      const imported = await importDraft(c);
      return { status: imported.status, publication: await publishCalendarRelease(c, imported.releaseId, packageDigest(pkg)) };
    }, { commit: true });
    expect(first).toEqual({ status: "imported", publication: "published" });
    expect(await stored()).toEqual([{ status: "published" }]);

    const countObjectives = async (): Promise<number> => {
      const row: unknown = (await fixtureExec(cal, "select count(*)::int as n from teka_v2.objective_version where release_id = $1", [pkg.release.releaseId])).rows[0];
      return Number((row as { n: unknown }).n);
    };
    const before = await countObjectives();
    const again = await inTx(async (c) => {
      const imported = await importDraft(c);
      return { status: imported.status, publication: await publishCalendarRelease(c, imported.releaseId, packageDigest(pkg)) };
    }, { commit: true });
    expect(again).toEqual({ status: "unchanged", publication: "unchanged" });
    expect(await countObjectives()).toBe(before);
    expect(await stored()).toEqual([{ status: "published" }]);
  });
});

describe("activateProduction (actual operation, as teka_migrator, test-pinned manifests and store)", () => {
  let store: string;
  const state = async (): Promise<SwitchState | null> => {
    const r = await asMigrator(async (c) => ({
      a: (await c.query("select published_read, family_enrollment_write from teka_v2.runtime_toggle where id = 1")).rows[0] as { published_read: boolean; family_enrollment_write: boolean },
      b: (await c.query("select family_read, family_progress from teka_v2_release.runtime_toggle where id = 1")).rows[0] as { family_read: boolean; family_progress: boolean },
    }));
    return switchStateOf({ publishedRead: r.a.published_read, familyEnrollmentWrite: r.a.family_enrollment_write, familyRead: r.b.family_read, familyProgress: r.b.family_progress });
  };
  const put = (to: SwitchState) => asMigrator((c) => setSwitches(c, switchesFor(to)));
  const recorded = async () => ((await operator("select distinct media_manifest_sha256 as sha from teka_v2_release.edition_approval")).rows as { sha: string }[]).map((r) => r.sha).sort();
  const activate = async (to: "on" | "read-only") => {
    const manifestDigests = await recorded();
    return asMigrator((c) => activateProduction(c, to, { manifestDigests }, store));
  };

  beforeAll(async () => {
    // A read-only copy of exactly the recorded manifests, each in its own <store>/<sha256> directory (the app's resolution).
    store = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-v2-release-store-")));
    for (const digest of await recorded()) {
      const from = existsSync(path.join(mediaDir, digest)) ? path.join(mediaDir, digest) : mediaDir;
      const to = path.join(store, digest);
      mkdirSync(to);
      for (const name of readdirSync(from)) if (name === "manifest.json" || name.includes(".")) copyFileSync(path.join(from, name), path.join(to, name));
      chmodSync(to, 0o555);
    }
    chmodSync(store, 0o555);
  });
  afterAll(() => {
    if (!store) return;
    chmodSync(store, 0o755);
    for (const d of readdirSync(store)) chmodSync(path.join(store, d), 0o755);
    rmSync(store, { recursive: true, force: true });
  });

  it("refuses off -> on; moves off -> read-only -> on; the same state again changes nothing", async () => {
    const f = await home("v2r.activate");
    await invite(f.hid); // one admitted household: activation needs 1..5

    await put("off");
    await expect(activate("on")).rejects.toMatchObject({ code: "switch_state" });
    await expect(activate("on")).rejects.toBeInstanceOf(ReleaseRefused);
    expect(await state()).toBe("off");

    expect(await activate("read-only")).toMatchObject({ state: "read-only", changed: true, households: 1 });
    expect(await state()).toBe("read-only");

    expect(await activate("on")).toMatchObject({ state: "on", changed: true });
    expect(await state()).toBe("on");

    expect(await activate("on")).toMatchObject({ state: "on", changed: false });
    expect(await state()).toBe("on");

    // A wrong approved manifest set refuses and writes nothing.
    await put("read-only");
    await expect(asMigrator((c) => activateProduction(c, "on", { manifestDigests: ["0".repeat(64)] }, store))).rejects.toMatchObject({ code: "approval_mismatch" });
    expect(await state()).toBe("read-only");
  });
});
