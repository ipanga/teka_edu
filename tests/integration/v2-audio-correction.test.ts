/**
 * TEKA-V2-P09A.1 (owner directive 2026-12-11 §8, §10, §11): the POST-RELEASE AUDIO CORRECTION path and the pilot schedule
 * edge cases, through the EXISTING release mechanism only: release-lib loadPackage -> a signed (Ed25519, test key) LOCAL
 * rehearsal approval -> verifyApproval -> withRehearsal + publishPackage (the code `scripts/operator/v2-release.ts publish`
 * runs), a per-SHA read-only media store, and the REAL family route handlers as teka_app. Disposable database SEALED
 * canonical_rehearsal (local lab only; nothing reaches production). No migration is run by any case.
 *
 * Fixtures are FICTIF: media bytes are the text "<mediaId>@<version>", approvals are synthetic test approvals (not owner
 * approvals). Operator-only rows (invitations, switches, programme, withdrawal) are written AS teka_migrator.
 */
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
import { pilotCalendarView, pilotLibraryView, pilotProgressView } from "@/server/v2/pilot/library";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_ROOT_ENV, PILOT_MEDIA_RELEASE_SCHEMA } from "@/server/v2/pilot/media";
import { weekdaysBetween } from "@/server/v2/release/programme";
import { civilDateInTimeZone } from "@/shared/contracts/v2/calendar";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, pilotChildViewWire, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import {
  APPROVAL_SCHEMA,
  digestOf,
  EXERCISE_ENV,
  EXERCISE_VALUE,
  loadPackage,
  PACKAGE_SCHEMA,
  publishPackage,
  recordedManifests,
  ReleaseRefused,
  sha256 as sha256Lib,
  verifyApproval,
  verifyAudioBinding,
  withRehearsal,
  type LoadedPackage,
} from "../../scripts/v2/release-lib";
import { lessonAudio, writeAudioGate } from "../support/audio-gate-fixture";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, verifiedAdult } from "./helpers/flows";
import { fixtureExec } from "./helpers/scenario";
import { registeredApi } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
/** The read-only release media store the app serves from (<store>/<manifest sha256>/...). */
let store: string;
/** Scratch: package directories and approval files. */
let work: string;

type Adult = { cookie: string; actor: Actor };
type Home = { a: Adult; hid: string };
type Snap = { key: string; revision: number; sequence: number; activityIndex: number; stage: string };

const YEAR = "2026-2027";
const RELEASE = "fx-v2-correction-release";
const OBJECTIVE = "LAN.VOC.PS.01";
const ZONE = "Africa/Kinshasa";
const FIRST = "2026-09-01";
const LAST = "2026-09-11";
/** Every weekday number is eligible on the suite calendar (as v2-release / v2-pilot-programme): 11 window dates. */
const WINDOW = Array.from({ length: 11 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`);
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const TODAY = civilDateInTimeZone(Date.now(), ZONE);
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
function startFor(n: number): string {
  let d = TODAY;
  for (let i = 0; i < 400; i++, d = shift(d, -1)) if (weekdaysBetween(d, TODAY) === n) return d;
  throw new Error("no start date");
}

/** The defective narration and its corrected re-render (a NEW media version, so NEW bytes and a NEW sha256). */
const FIXED = "MED2-PILOT-VOICE-PS-ECOUTE-POMME-PROMPT";
const D_OLD = sha(`${FIXED}@1`);
const D_NEW = sha(`${FIXED}@2`);
/** An audio file the correction does not touch. */
const D_SAME = sha("MED2-PILOT-VOICE-PS-ECOUTE-FLEUR-PROMPT@1");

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
  enroll: (a: Adult, cid: string) =>
    enrollmentRoute.POST(
      req("POST", `/api/v2/foundation/children/${cid}/enrollment`, {
        cookie: a.cookie,
        body: { gradeCode: "PS", academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null },
      }),
      P({ childId: cid }),
    ),
  media: (a: Adult, cid: string, digest: string) => mediaRoute.GET(req("GET", `/api/v2/pilot/media/${digest}?child=${cid}`, { cookie: a.cookie }), P({ sha256: digest })),
});

async function view(a: Adult, cid: string, lessonVersionId?: string) {
  const r = await api.view(a, cid, lessonVersionId);
  expect(r.status).toBe(200); // never an error page
  return pilotChildViewWire.parse(await body(r));
}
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
const mediaStatus = async (a: Adult, cid: string, d: string) => (await api.media(a, cid, d)).status;

/* ------------------------------------------------------------------ content, packages, store */

/** The packaged PS lesson, every ref pinned to the digest of "<mediaId>@<version>"; `versions` overrides single media. */
function lessonWith(versions: Record<string, number> = {}, bytesOf: (mediaId: string, version: number) => string = (m, v) => `${m}@${v}`): PilotLesson {
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) {
      const version: number = versions[o.mediaId] ?? o.version;
      o.version = version;
      o.sha256 = sha(bytesOf(o.mediaId, version));
    }
    return o;
  };
  return pilotLesson.parse(pin(raw.lesson));
}
const V1 = lessonWith();
const V2 = lessonWith({ [FIXED]: 2 });
const PLAY = V1.activities.map((a) => {
  if (a.kind !== "listen_and_choose") throw new Error("fixture expects listen_and_choose");
  return [a.key, a.params.correctKey] as const;
});

type EditionSpec = { lessonKey: string; versionNo: number; date: string; slot: number; supersedes: { lessonKey: string; versionNo: number } | null; resumePolicy: "closed" | "resume_allowed" | null; content: PilotLesson };

/** A canonical release package directory (package.json, manifest.json, media bytes), as the package builder lays it out. */
function packageDir(label: string, editions: EditionSpec[], bytesOf: (mediaId: string, version: number) => string = (m, v) => `${m}@${v}`): string {
  const dir = mkdtempSync(path.join(work, `${label}-`));
  const assets = new Map<string, Record<string, unknown>>();
  for (const e of editions) {
    const activities = new Map(e.content.activities.map((a) => [a.key, a] as const));
    for (const u of pilotMediaUses(e.content)) {
      const key = mediaRefKey(u.ref);
      if (assets.has(key)) continue;
      const bytes = Buffer.from(bytesOf(u.ref.mediaId, u.ref.version));
      const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY };
      if (u.kind === "illustration") {
        assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "FICTIF : illustration de test", widthPx: 256, heightPx: 256 });
      } else {
        const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
        const text = field ? activities.get(u.activityKey)?.[field] : undefined;
        assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "FICTIF : transcription de test", durationMs: 1200 });
      }
      writeFileSync(path.join(dir, `${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`), bytes);
    }
  }
  // Sorted assets: the same media set always gives the same manifest bytes (a rollback reuses the earlier manifest).
  const sorted = [...assets.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([, v]) => v);
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: sorted }));
  const pkg = {
    schema: PACKAGE_SCHEMA,
    contentOrigin: "canonical",
    sourceReleaseId: RELEASE,
    calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 },
    editions: editions.map((e) => ({
      lessonKey: e.lessonKey,
      versionNo: e.versionNo,
      grade: "PS",
      date: e.date,
      slot: e.slot,
      supersedes: e.supersedes,
      resumePolicy: e.resumePolicy,
      contentPin: digestOf(e.content),
      content: e.content,
    })),
  };
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
  return dir;
}

/** Installs a package's manifest + media into <store>/<manifest sha256>/ (new directory, then read-only). Never overwrites. */
function install(dir: string): string {
  const manifest = readFileSync(path.join(dir, "manifest.json"));
  const digest = sha(manifest);
  const target = path.join(store, digest);
  chmodSync(store, 0o755);
  try {
    try {
      mkdirSync(target); // an existing directory = the same approved manifest, already installed: left untouched
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return digest;
      throw e;
    }
    for (const f of readdirSync(dir)) if (f !== "package.json") copyFileSync(path.join(dir, f), path.join(target, f));
    chmodSync(target, 0o555);
  } finally {
    chmodSync(store, 0o555);
  }
  return digest;
}

/** sha256 of every file of the store (path -> digest): proves nothing installed earlier is rewritten or removed. */
function storeDigest(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of readdirSync(store).sort()) for (const f of readdirSync(path.join(store, d)).sort()) out[`${d}/${f}`] = sha(readFileSync(path.join(store, d, f)));
  return out;
}

/* ------------------------------------------------------------------ signed approvals (synthetic test key) */

const keys = generateKeyPairSync("ed25519");
const KEY_PIN = sha256Lib(keys.publicKey.export({ type: "spki", format: "der" }));
const OPERATOR = "FICTIF operateur";
const renv = () => ({ TEKA_ENV: "test", [EXERCISE_ENV]: EXERCISE_VALUE, DATABASE_MIGRATOR_URL: t.migratorUrl });

type ApprovalFiles = { approval: string; signature: string; key: string };
/** A signed rehearsal approval of exactly this package (subject = package.json digest, manifest = manifest.json digest). */
/** TD-72: a publish envelope names the audio gate; tests that do not publish use this placeholder digest. */
const NO_GATE = sha256Lib("FICTIF: no gate (approval-only checks)");
function signedApproval(pkg: Pick<LoadedPackage, "packageSha256" | "mediaManifestSha256">, audioGateSha256: string = NO_GATE): ApprovalFiles {
  const dir = mkdtempSync(path.join(work, "approval-"));
  const now = Date.now();
  const bytes = JSON.stringify({
    schema: APPROVAL_SCHEMA,
    action: "publish",
    subjectSha256: pkg.packageSha256,
    mediaManifestSha256: pkg.mediaManifestSha256,
    purpose: "canonical_rehearsal",
    databaseName: t.name,
    operator: OPERATOR,
    approvedBy: "FICTIF approbateur de test",
    approvalReference: "FICTIF-09A1-CORRECTION",
    approvedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
    actorUserId: randomUUID(),
    attestsNoFictionalContent: true,
    acknowledgesProvisionalCurriculum: false,
    audioGateSha256,
  });
  const files = { approval: path.join(dir, "approval.json"), signature: path.join(dir, "approval.sig"), key: path.join(dir, "approver.pem") };
  writeFileSync(files.approval, bytes);
  writeFileSync(files.signature, sign(null, Buffer.from(bytes), keys.privateKey).toString("base64"));
  writeFileSync(files.key, keys.publicKey.export({ type: "spki", format: "pem" }).toString());
  return files;
}
const verified = (files: ApprovalFiles, pkg: Pick<LoadedPackage, "packageSha256" | "mediaManifestSha256">, audioGateSha256: string = NO_GATE) =>
  verifyApproval(files, { action: "publish", subjectSha256: pkg.packageSha256, mediaManifestSha256: pkg.mediaManifestSha256, operator: OPERATOR, databaseName: t.name, audioGateSha256 }, KEY_PIN);

/** TD-72: the synthetic audio gate of a package (every audio file AUTO_ACCEPTED unless `states` says otherwise). */
const gateOf = (pkg: LoadedPackage, states: Record<string, string> = {}) =>
  writeAudioGate(
    work,
    [...new Map(pkg.editions.map((e) => [e.lessonKey, e] as const)).values()].map((e) => ({ lesson: `${e.date}-${e.grade}`, lessonKey: e.lessonKey, audio: lessonAudio(e.content) })),
    { states },
  );

/**
 * The operator's publish, step for step: load + verify offline, audio binding (TD-72), install, signed approval naming the
 * gate, ONE guarded transaction.
 */
async function release(dir: string, o: { states?: Record<string, string>; envelopeGate?: string } = {}) {
  const pkg = await loadPackage(dir);
  const audio = verifyAudioBinding(pkg, gateOf(pkg, o.states));
  const manifest = install(dir);
  expect(manifest).toBe(pkg.mediaManifestSha256);
  const a = verified(signedApproval(pkg, o.envelopeGate ?? audio.gateSha256), pkg, o.envelopeGate ?? audio.gateSha256);
  const results = await withRehearsal(renv(), (c) => publishPackage(c, pkg, a, store, audio));
  return { pkg, results, id: (key: string, v: number) => results.find((r) => r.lessonKey === key && r.versionNo === v)!.editionId };
}

const refusedSync = (code: string, fn: () => unknown) => {
  let e: unknown = null;
  try {
    fn();
  } catch (x) {
    e = x;
  }
  expect(e).toBeInstanceOf(ReleaseRefused);
  expect((e as ReleaseRefused).code).toBe(code);
};
const refusedWith = async (code: string, p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(ReleaseRefused);
  expect((e as ReleaseRefused).code).toBe(code);
};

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
const invitedLongAgo = (hid: string) => operator("update teka_v2_release.pilot_household set invited_at = timestamptz '2026-09-01 00:00+01' where household_id = $1", [hid]);
const setProgramme = (startsOn: string) =>
  operator(
    `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference)
     values (1, $1::date, $2::date, $3::date, 'FICTIF opérateur', 'FICTIF essai local 09-A.1')
     on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date, starts_on = excluded.starts_on,
       recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = now()`,
    [FIRST, LAST, startsOn],
  );
const clearProgramme = () => operator("delete from teka_v2_release.pilot_programme");

/** Schema fingerprint: migration journal size + every relation, column, function and trigger of the V2 schemas. */
async function schemaFingerprint(): Promise<{ journal: number; catalog: string }> {
  const r = await fixtureExec(
    t,
    `select (select count(*)::int from drizzle.__drizzle_migrations) as journal,
            md5(coalesce((select string_agg(x, '|' order by x) from (
               select n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || coalesce(a.attname, '') || ':' || coalesce(format_type(a.atttypid, a.atttypmod), '') as x
                 from pg_class c join pg_namespace n on n.oid = c.relnamespace left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                where n.nspname like 'teka_v2%'
               union all
               select n.nspname || '.' || p.proname || ':' || md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname like 'teka_v2%'
               union all
               select tg.tgname || ':' || tg.tgenabled::text from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname like 'teka_v2%'
             ) s), '')) as catalog`,
  );
  return r.rows[0] as { journal: number; catalog: string };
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
    await c.query("insert into teka_v2.objective (id, grade_code) values ($1, 'PS')", [OBJECTIVE]);
    await c.query("insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, 'PS', 1, $2, 'LAN', 'FICTIF : mots familiers.')", [
      OBJECTIVE,
      RELEASE,
    ]);
    await c.query("select teka_v2.publish_release($1)", [RELEASE]);
    await c.query("update teka_v2.runtime_toggle set published_read = true, family_enrollment_write = true where id = 1");
    await c.query("update teka_v2_release.runtime_toggle set family_read = true, family_progress = true where id = 1");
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
async function child({ a, hid }: Home, name = "Ama"): Promise<string> {
  const r = await hhChildrenRoute.POST(
    req("POST", `/api/v1/households/${hid}/children`, {
      cookie: a.cookie,
      body: { preferredName: name, level: "PS", academicYear: YEAR, startDate: null },
      headers: { "idempotency-key": randomUUID() },
    }),
    P({ householdId: hid }),
  );
  expect(r.status).toBe(201);
  return (await body<{ child: { id: string } }>(r)).child.id;
}
async function admitted(label: string): Promise<Home & { cid: string }> {
  const f = await home(label);
  const cid = await child(f);
  await invite(f.hid);
  expect((await api.enroll(f.a, cid)).status).toBe(201);
  return { ...f, cid };
}
type AttemptRow = { id: string; edition_id: string; state: string; revision: number; cursor: number; events: number };
const attempts = async (cid: string) =>
  (
    await fixtureExec(
      t,
      `select a.id::text as id, a.edition_id::text as edition_id, a.state, a.revision, a.cursor,
              (select count(*)::int from teka_v2_pilot.attempt_event x where x.attempt_id = a.id) as events
         from teka_v2_pilot.lesson_attempt a where a.child_id = $1 order by a.started_at`,
      [cid],
    )
  ).rows as AttemptRow[];

async function open(a: Adult, cid: string, editionId: string, expected = 201): Promise<Snap> {
  const opened = await api.post(a, cid, { type: "open", lessonVersionId: editionId });
  expect(opened.status).toBe(expected);
  return pilotOpenResultWire.parse(await body(opened)).session.snapshot as Snap;
}
async function step(a: Adult, cid: string, s: Snap, transition: Record<string, unknown>): Promise<Response> {
  return api.post(a, cid, { type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition } });
}
async function stepOk(a: Adult, cid: string, s: Snap, transition: Record<string, unknown>): Promise<Snap> {
  const r = await step(a, cid, s, transition);
  expect(r.status).toBe(200);
  return pilotTransitionOutcomeWire.parse(await body(r)).outcome.snapshot;
}
async function playRest(a: Adult, cid: string, s: Snap, from = 0): Promise<void> {
  for (const [activityKey, choiceKey] of PLAY.slice(from)) {
    s = await stepOk(a, cid, s, { type: "start", activityKey });
    s = await stepOk(a, cid, s, { type: "answer", activityKey, answer: { kind: "listen_and_choose", choiceKey } });
    s = await stepOk(a, cid, s, { type: "advance", activityKey });
  }
}
const playAll = async (a: Adult, cid: string, editionId: string) => playRest(a, cid, await open(a, cid, editionId));
/** Opens and plays the first activity only: a run in progress. */
async function startOnly(a: Adult, cid: string, editionId: string): Promise<Snap> {
  let s = await open(a, cid, editionId);
  s = await stepOk(a, cid, s, { type: "start", activityKey: PLAY[0]![0] });
  s = await stepOk(a, cid, s, { type: "answer", activityKey: PLAY[0]![0], answer: { kind: "listen_and_choose", choiceKey: PLAY[0]![1] } });
  return stepOk(a, cid, s, { type: "advance", activityKey: PLAY[0]![0] });
}
const planIds = async (a: Adult, cid: string, slot?: number) => (await view(a, cid)).plans.filter((p) => slot === undefined || p.slot === slot).map((p) => p.lessonVersionId);

/* ------------------------------------------------------------------ lifecycle */

const ENV_KEYS = ["DATABASE_URL", "APP_ORIGIN", "MAIL_FROM", "TEKA_ENV", "TEKA_V2_FOUNDATION", "TEKA_V2_RELEASE", "TEKA_V2_RELEASE_CONFIRM", PILOT_MEDIA_RELEASE_ROOT_ENV];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
function releaseEnv(): void {
  delete process.env.TEKA_V2_FOUNDATION;
  process.env.TEKA_ENV = "test";
  process.env.TEKA_V2_RELEASE = "canonical_pilot";
  process.env.TEKA_V2_RELEASE_CONFIRM = "invited_households_only";
  process.env[PILOT_MEDIA_RELEASE_ROOT_ENV] = store;
}

beforeAll(async () => {
  expect(TODAY > LAST && TODAY <= "2027-07-01", "run after the pilot window, inside the 2026-2027 school year").toBe(true);
  t = await createTestDb("v2correction");
  expect((await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
  h = createHarness(t);
  store = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-v2-correction-store-")));
  chmodSync(store, 0o555);
  work = realpathSync(mkdtempSync(path.join(tmpdir(), "teka-v2-correction-work-")));
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  releaseEnv();
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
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
  if (store) {
    chmodSync(store, 0o755);
    for (const d of readdirSync(store)) chmodSync(path.join(store, d), 0o755);
    rmSync(store, { recursive: true, force: true });
  }
  if (work) rmSync(work, { recursive: true, force: true });
  await t?.drop();
});

beforeEach(async () => {
  await resetRateLimits(h);
  releaseEnv();
  await operator("update teka_v2_release.pilot_household set revoked_at = now() where revoked_at is null");
});

/* ------------------------------------------------------------------ A. the correction path (calendar mode, today's routes) */

describe("A. post-release audio correction through the existing signed publication (content only)", () => {
  it("A1-A3: a new edition pinning a NEW media version supersedes the defective one; records, history and old media are kept; new sessions get the correction", async () => {
    const KEY = "fx-corr-jour";
    const first = await release(packageDir("v1", [{ lessonKey: KEY, versionNo: 1, date: TODAY, slot: 1, supersedes: null, resumePolicy: null, content: V1 }]));
    const v1 = first.id(KEY, 1);
    const m1 = first.pkg.mediaManifestSha256;

    const done = await admitted("corr.done");
    const started = await admitted("corr.started");
    await playAll(done.a, done.cid, v1);
    await startOnly(started.a, started.cid, v1);
    expect(await mediaStatus(done.a, done.cid, D_OLD)).toBe(200);
    const doneBefore = await attempts(done.cid);
    const startedBefore = await attempts(started.cid);
    expect(doneBefore.map((x) => [x.edition_id, x.state])).toEqual([[v1, "completed"]]);
    expect(startedBefore.map((x) => [x.edition_id, x.state])).toEqual([[v1, "in_progress"]]);

    const schemaBefore = await schemaFingerprint();
    const storeBefore = storeDigest();

    // The correction: version 2 of the same lesson key, ONE audio ref moved to a new media version (new bytes, new sha256).
    const corr = await release(
      packageDir("v2", [{ lessonKey: KEY, versionNo: 2, date: TODAY, slot: 1, supersedes: { lessonKey: KEY, versionNo: 1 }, resumePolicy: "closed", content: V2 }]),
    );
    const v2 = corr.id(KEY, 2);
    const m2 = corr.pkg.mediaManifestSha256;
    expect(corr.results.map((r) => r.status)).toEqual(["published"]);
    expect(m2).not.toBe(m1);
    expect(new Set(pilotMediaUses(V2).map((u) => u.ref.sha256))).not.toContain(D_OLD);
    expect(new Set(pilotMediaUses(V2).map((u) => u.ref.sha256))).toContain(D_NEW);

    // Content-only: no migration, no schema change; nothing installed earlier was rewritten or removed.
    expect(await schemaFingerprint()).toEqual(schemaBefore);
    const storeAfter = storeDigest();
    for (const [f, d] of Object.entries(storeBefore)) expect([f, storeAfter[f]]).toEqual([f, d]);
    expect(Object.keys(storeAfter).filter((f) => !(f in storeBefore)).every((f) => f.startsWith(`${m2}/`))).toBe(true);

    // Immutable edition history: both editions, each bound to its exact content digest and its own manifest.
    const rows = (
      await operator(
        `select e.id::text as id, e.version_no, e.content_sha256 = a.content_sha256 as exact, a.media_manifest_sha256 as manifest
           from teka_v2_pilot.lesson_edition e join teka_v2_release.edition_approval a on a.edition_id = e.id where e.lesson_key = $1 order by e.version_no`,
        [KEY],
      )
    ).rows;
    expect(rows).toEqual([
      { id: v1, version_no: 1, exact: true, manifest: m1 },
      { id: v2, version_no: 2, exact: true, manifest: m2 },
    ]);
    const events = (await operator("select edition_id::text as id, kind, resume_policy from teka_v2_pilot.edition_event where edition_id = any($1::uuid[]) order by recorded_at, seq", [[v1, v2]])).rows;
    expect(events).toEqual([
      { id: v1, kind: "published", resume_policy: null },
      { id: v2, kind: "published", resume_policy: "closed" },
      { id: v1, kind: "superseded", resume_policy: "closed" },
    ]);

    // A2: the completed record is untouched; its history still resolves the OLD edition and the OLD bytes.
    expect(await attempts(done.cid)).toEqual(doneBefore);
    const hist = await view(done.a, done.cid, v1);
    expect(hist.session?.lessonVersionId).toBe(v1);
    expect(await mediaStatus(done.a, done.cid, D_OLD)).toBe(200);
    // A3: the daily plan now offers the corrected edition (as a new lesson: statuses are per edition, see the doc).
    expect(await planIds(done.a, done.cid, 1)).toEqual([v2]);
    expect(await mediaStatus(done.a, done.cid, D_NEW)).toBe(200);

    // A2 (started, policy « closed »): the open run is kept; the plan offers the correction; starting it ends the old run AS-IS.
    expect(await planIds(started.a, started.cid, 1)).toEqual([v2]);
    expect((await attempts(started.cid))[0]).toEqual(startedBefore[0]);
    expect(await mediaStatus(started.a, started.cid, D_OLD)).toBe(200); // its history
    await playAll(started.a, started.cid, v2);
    const after = await attempts(started.cid);
    expect(after.map((x) => [x.edition_id, x.state])).toEqual([
      [v1, "ended"],
      [v2, "completed"],
    ]);
    expect(after[0]!.cursor).toBe(startedBefore[0]!.cursor); // progress kept as it was
    expect(after[0]!.events).toBe(startedBefore[0]!.events + 1); // one more history row (ended), none rewritten
    expect((await view(started.a, started.cid, v1)).session?.lessonVersionId).toBe(v1);

    // A3: a child with no history gets only the correction: never the old edition, never the old bytes.
    const fresh = await admitted("corr.fresh");
    expect(await planIds(fresh.a, fresh.cid, 1)).toEqual([v2]);
    expect((await api.post(fresh.a, fresh.cid, { type: "open", lessonVersionId: v1 })).status).toBe(404);
    expect(await mediaStatus(fresh.a, fresh.cid, D_OLD)).toBe(404);
    expect(await mediaStatus(fresh.a, fresh.cid, D_NEW)).toBe(200);
    expect(await mediaStatus(fresh.a, fresh.cid, D_SAME)).toBe(200);
    expect((await library(fresh.a, fresh.cid)).entries.map((e) => e.lessonVersionId)).toContain(v2);
    expect((await library(fresh.a, fresh.cid)).entries.map((e) => e.lessonVersionId)).not.toContain(v1);

    // Parent views after the correction (current behaviour, AUDIO-CORRECTION-RELEASE-PATH.md §5): statuses are per edition,
    // so the child who completed v1 sees v2 as « new »; v1 stays listed as completed.
    const doneLib = (await library(done.a, done.cid)).entries.find((e) => e.lessonVersionId === v2);
    expect(doneLib?.status).toBe("new");
    // The completed v1 run stays listed as « completed » (canonical history), next to v2.
    expect((await library(done.a, done.cid)).entries.find((e) => e.lessonVersionId === v1)?.status).toBe("completed");
    const doneProg = await progress(done.a, done.cid);
    expect(doneProg.lessons.find((l) => l.lessonVersionId === v1)?.status).toBe("completed");
    expect(doneProg.lessons.find((l) => l.lessonVersionId === v2)?.status).toBe("new");
  });

  it("A2 (policy « resume_allowed »): a run started on the old edition may be finished on it, with its own media", async () => {
    const KEY = "fx-corr-reprise";
    const v1 = (await release(packageDir("r1", [{ lessonKey: KEY, versionNo: 1, date: TODAY, slot: 2, supersedes: null, resumePolicy: null, content: V1 }]))).id(KEY, 1);
    const f = await admitted("corr.resume");
    const s = await startOnly(f.a, f.cid, v1);
    const v2 = (
      await release(packageDir("r2", [{ lessonKey: KEY, versionNo: 2, date: TODAY, slot: 2, supersedes: { lessonKey: KEY, versionNo: 1 }, resumePolicy: "resume_allowed", content: V2 }]))
    ).id(KEY, 2);
    const plan = (await view(f.a, f.cid)).plans.find((p) => p.slot === 2)!;
    expect(plan.lessonVersionId).toBe(v1); // « Reprendre » on the edition the child started
    expect(plan.run?.key).toBe(s.key);
    expect(await mediaStatus(f.a, f.cid, D_OLD)).toBe(200);
    await playRest(f.a, f.cid, s, 1);
    expect((await attempts(f.cid)).map((x) => [x.edition_id, x.state])).toEqual([[v1, "completed"]]);
    // Once finished, the slot offers the visible (corrected) edition; a fresh child only ever gets v2.
    expect(await planIds(f.a, f.cid, 2)).toEqual([v2]);
    const fresh = await admitted("corr.resume.fresh");
    expect(await planIds(fresh.a, fresh.cid, 2)).toEqual([v2]);
  });

  it("A4: rollback = a new version re-publishing the earlier approved content and manifest; emergency per-route withdrawal; history kept", async () => {
    const KEY = "fx-corr-retour";
    const first = await release(packageDir("b1", [{ lessonKey: KEY, versionNo: 1, date: TODAY, slot: 3, supersedes: null, resumePolicy: null, content: V1 }]));
    const v1 = first.id(KEY, 1);
    const bad = await release(packageDir("b2", [{ lessonKey: KEY, versionNo: 2, date: TODAY, slot: 3, supersedes: { lessonKey: KEY, versionNo: 1 }, resumePolicy: "closed", content: V2 }]));
    const v2 = bad.id(KEY, 2);
    const f = await admitted("corr.rollback");
    await playAll(f.a, f.cid, v2); // a run on the version that turns out defective
    const manifestsBefore = (await asMigrator((c) => recordedManifests(c))).sort();

    // A superseded edition is never published again (0025 state machine): there is no « re-point » shortcut.
    await expect(
      operator(
        `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
         select id, 'published', content_sha256, $2::uuid, 'closed', null, $3::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition where id = $1::uuid`,
        [v1, v2, randomUUID()],
      ),
    ).rejects.toMatchObject({ constraint: "teka_v2_pilot_event_transition" });

    // Rollback: version 3 = exactly version 1's content; its package carries exactly version 1's manifest (same digest).
    const back = await release(packageDir("b3", [{ lessonKey: KEY, versionNo: 3, date: TODAY, slot: 3, supersedes: { lessonKey: KEY, versionNo: 2 }, resumePolicy: "closed", content: V1 }]));
    const v3 = back.id(KEY, 3);
    expect(back.pkg.mediaManifestSha256).toBe(first.pkg.mediaManifestSha256);
    expect((await asMigrator((c) => recordedManifests(c))).sort()).toEqual(manifestsBefore); // no new manifest
    const fresh = await admitted("corr.rollback.fresh");
    expect(await planIds(fresh.a, fresh.cid, 3)).toEqual([v3]);
    expect(await mediaStatus(fresh.a, fresh.cid, D_OLD)).toBe(200);
    // (D_NEW stays served to this child through ANOTHER route of today that pins it: slot 1 / 2 of the earlier cases.)
    // The child who played the defective v2 keeps that record and its media (history), and is offered v3.
    expect((await attempts(f.cid)).map((x) => [x.edition_id, x.state])).toEqual([[v2, "completed"]]);
    expect((await view(f.a, f.cid, v2)).session?.lessonVersionId).toBe(v2);
    expect(await mediaStatus(f.a, f.cid, D_NEW)).toBe(200);
    expect(await planIds(f.a, f.cid, 3)).toEqual([v3]);

    // Emergency, one route: withdrawal of the visible edition (operator SQL as teka_migrator; no reviewed CLI exists).
    await operator(
      `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
       select id, 'withdrawn', content_sha256, null, 'closed', 'FICTIF retrait d''urgence 09-A.1', $2::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition where id = $1::uuid`,
      [v3, randomUUID()],
    );
    expect(await planIds(fresh.a, fresh.cid, 3)).toEqual([]); // the slot is simply empty: no error, no other lesson
    expect(await mediaStatus(fresh.a, fresh.cid, D_OLD)).toBe(404);
    expect((await api.post(fresh.a, fresh.cid, { type: "open", lessonVersionId: v3 })).status).toBe(404);
    expect((await attempts(f.cid)).map((x) => [x.edition_id, x.state])).toEqual([[v2, "completed"]]);
    // The route is empty, so the next signed publication names no predecessor (supersedes null).
    await refusedWith(
      "route_refused",
      release(packageDir("b4x", [{ lessonKey: KEY, versionNo: 4, date: TODAY, slot: 3, supersedes: { lessonKey: KEY, versionNo: 3 }, resumePolicy: "closed", content: V1 }])),
    );
    // The refused run wrote nothing: version 4 is still the next one (versions are dense, 0025 edition_guard).
    const v4 = (await release(packageDir("b4", [{ lessonKey: KEY, versionNo: 4, date: TODAY, slot: 3, supersedes: null, resumePolicy: null, content: V1 }]))).id(KEY, 4);
    expect(await planIds(fresh.a, fresh.cid, 3)).toEqual([v4]);
    const kinds = (await operator("select e.version_no, x.kind from teka_v2_pilot.edition_event x join teka_v2_pilot.lesson_edition e on e.id = x.edition_id where e.lesson_key = $1 order by e.version_no, x.seq", [KEY])).rows;
    expect(kinds).toEqual([
      { version_no: 1, kind: "published" },
      { version_no: 1, kind: "superseded" },
      { version_no: 2, kind: "published" },
      { version_no: 2, kind: "superseded" },
      { version_no: 3, kind: "published" },
      { version_no: 3, kind: "withdrawn" },
      { version_no: 4, kind: "published" },
    ]);
  });

  it("A5: the signed approval binds the exact package and manifest digests; changed bytes never pass under an earlier approval", async () => {
    const KEY = "fx-corr-signature";
    const spec = (versionNo: number, content: PilotLesson, date = shift(TODAY, -1)): EditionSpec => ({ lessonKey: KEY, versionNo, date, slot: 1, supersedes: null, resumePolicy: null, content });
    const goodDir = packageDir("s-good", [spec(1, V2)]);
    const good = await loadPackage(goodDir);
    const approvalOfGood = signedApproval(good);
    expect(verified(approvalOfGood, good).subjectSha256).toBe(good.packageSha256);

    // 1. Same package.json, one media file's bytes changed: refused offline (the pinned sha256 no longer matches).
    const tampered = mkdtempSync(path.join(work, "s-bytes-"));
    cpSync(goodDir, tampered, { recursive: true });
    writeFileSync(path.join(tampered, `${D_NEW}.mp3`), "FICTIF autres octets");
    await refusedWith("media_unresolved", loadPackage(tampered));

    // 2. New bytes re-pinned in the lesson (a new sha256 under the same media version): another package digest, so the
    //    earlier approval does not verify for it.
    const otherRender = (m: string, v: number) => (m === FIXED ? `${m}@${v}-autre-rendu` : `${m}@${v}`);
    const repinned = await loadPackage(packageDir("s-repin", [spec(1, lessonWith({ [FIXED]: 2 }, otherRender))], otherRender));
    expect(repinned.packageSha256).not.toBe(good.packageSha256);
    refusedSync("approval_mismatch", () => verified(approvalOfGood, repinned));

    // 3. Only the manifest changed, package.json identical. (a) another duration: same package digest, other manifest
    //    digest: the earlier approval does not verify. (b) another transcript: refused offline (checked against the text).
    const manifestVariant = (label: string, edit: (a: Record<string, unknown>) => void): string => {
      const d = mkdtempSync(path.join(work, label));
      cpSync(goodDir, d, { recursive: true });
      const raw = JSON.parse(readFileSync(path.join(d, "manifest.json"), "utf8")) as { assets: Record<string, unknown>[] };
      edit(raw.assets.find((x) => x.mediaId === FIXED)!);
      writeFileSync(path.join(d, "manifest.json"), JSON.stringify(raw));
      return d;
    };
    const otherManifest = await loadPackage(manifestVariant("s-duration-", (a) => (a.durationMs = 1300)));
    expect(otherManifest.packageSha256).toBe(good.packageSha256);
    expect(otherManifest.mediaManifestSha256).not.toBe(good.mediaManifestSha256);
    refusedSync("approval_mismatch", () => verified(approvalOfGood, otherManifest));
    await refusedWith("media_unresolved", loadPackage(manifestVariant("s-transcript-", (a) => (a.transcriptFr = `${String(a.transcriptFr)} (modifié)`))));

    // 4. A published lessonKey@version is never re-published with other content (append-only pin), whatever is signed.
    await release(goodDir);
    await refusedWith("pin_rewrite", release(packageDir("s-rewrite", [spec(1, V1)])));

    // 5. The database binds the approval to the exact content digest (0026 publication guard).
    const id = ((await operator("select id::text as id from teka_v2_pilot.lesson_edition where lesson_key = $1 and version_no = 1", [KEY])).rows[0] as { id: string }).id;
    expect((await operator("select content_sha256 = (select content_sha256 from teka_v2_pilot.lesson_edition where id = $1::uuid) as exact from teka_v2_release.edition_approval where edition_id = $1::uuid", [id])).rows).toEqual([
      { exact: true },
    ]);
    await expect(operator("update teka_v2_release.edition_approval set content_sha256 = $2 where edition_id = $1::uuid", [id, "0".repeat(64)])).rejects.toMatchObject({
      constraint: "teka_v2_pilot_immutable_row",
    });

    // 6. Bytes changed in the store after publication are never served (digest re-checked at every read).
    const f = await admitted("corr.signature");
    const dir = path.join(store, good.mediaManifestSha256);
    const file = path.join(dir, `${D_NEW}.mp3`);
    const before = readFileSync(file);
    // Same V2 media set as the A1 correction, so the same manifest directory: today's slot-1 lesson serves these bytes.
    chmodSync(dir, 0o755);
    try {
      writeFileSync(file, "FICTIF octets modifiés");
      expect(await mediaStatus(f.a, f.cid, D_NEW)).not.toBe(200);
    } finally {
      writeFileSync(file, before);
      chmodSync(dir, 0o555);
    }
  });
});

describe("A7 (TD-72): the audio gate is a required, hashed input of the signed publication", () => {
  it("refuses non-eligible audio, an envelope naming another gate and a rollback whose bytes are no longer eligible, writing nothing; publishes, corrects and rolls back when eligible", async () => {
    const KEY = "fx-corr-td72";
    const spec = (versionNo: number, content: PilotLesson, supersedes: number | null): EditionSpec => ({
      lessonKey: KEY,
      versionNo,
      date: TODAY,
      slot: 4,
      supersedes: supersedes === null ? null : { lessonKey: KEY, versionNo: supersedes },
      resumePolicy: supersedes === null ? null : "closed",
      content,
    });
    const rows = async () => (await operator("select count(*)::int as n from teka_v2_pilot.lesson_edition where lesson_key = $1", [KEY])).rows[0] as { n: number };
    const events = async () => (await operator("select count(*)::int as n from teka_v2_pilot.edition_event e join teka_v2_pilot.lesson_edition l on l.id = e.edition_id where l.lesson_key = $1", [KEY])).rows[0] as { n: number };

    // 1. A confirmed defect, a lesson waiting for review and unknown bytes are each refused offline; nothing is written.
    const v1Dir = packageDir("g-v1", [spec(1, V1, null)]);
    for (const state of ["BLOCKED", "REGENERATION_REQUIRED", "HUMAN_REVIEW_REQUIRED"]) {
      await refusedWith("audio_not_eligible", release(v1Dir, { states: { [D_OLD]: state } }));
    }
    expect(await rows()).toEqual({ n: 0 });

    // 2. A signed envelope naming another gate: refused inside the guarded transaction before any write.
    await refusedWith("approval_mismatch", release(v1Dir, { envelopeGate: sha256Lib("FICTIF: another gate") }));
    expect(await rows()).toEqual({ n: 0 });

    // 3. Eligible: published, and the gate digest is recorded with the publication event.
    const first = await release(v1Dir);
    expect(first.results.map((r) => r.status)).toEqual(["published"]);
    const gate1 = gateOf(first.pkg).gateSha256;
    const reason = ((await operator("select reason from teka_v2_pilot.edition_event where edition_id = $1::uuid and kind = 'published'", [first.id(KEY, 1)])).rows[0] as { reason: string }).reason;
    expect(reason).toContain(`audio-gate:${gate1}`);

    // 4. Correction to a new media version: its new bytes must be in the current gate (UNKNOWN refused), then published.
    const v2Dir = packageDir("g-v2", [spec(2, V2, 1)]);
    const v2 = await loadPackage(v2Dir);
    expect(() => verifyAudioBinding(v2, writeAudioGate(work, [{ lesson: "L", lessonKey: KEY, audio: lessonAudio(V2) }], { omit: [D_NEW] }))).toThrow(/UNKNOWN/);
    const corr = await release(v2Dir);
    expect(corr.results.map((r) => `${r.versionNo}:${r.status}`)).toEqual(["2:published"]);

    // 5. Rollback to the v1 bytes while the CURRENT state has them as REGENERATION_REQUIRED: refused, nothing written.
    const backDir = packageDir("g-v3", [spec(3, V1, 2)]);
    const before = { rows: await rows(), events: await events() };
    await expect(release(backDir, { states: { [D_OLD]: "REGENERATION_REQUIRED" } })).rejects.toThrow(/eligible in the CURRENT gate/);
    expect({ rows: await rows(), events: await events() }).toEqual(before);
    // With the v1 bytes eligible in the current gate, the rollback publishes (the earlier manifest is reused).
    const back = await release(backDir);
    expect(back.results.map((r) => `${r.versionNo}:${r.status}`)).toEqual(["3:published"]);
    expect(back.pkg.mediaManifestSha256).toBe(first.pkg.mediaManifestSha256);
  });
});

/* ------------------------------------------------------------------ A6 + B. pilot programme (0032) */

describe("A6 + B. the pilot programme after a correction, and the schedule edge cases", () => {
  const win = new Map<string, string>();

  beforeAll(async () => {
    // The 11 window lessons in ONE signed multi-edition package (window keys only; nothing on today's routes).
    const r = await release(
      packageDir(
        "window",
        WINDOW.map((d) => ({ lessonKey: `fx-win-${d}`, versionNo: 1, date: d, slot: 1, supersedes: null, resumePolicy: null, content: V1 })),
      ),
    );
    for (const d of WINDOW) win.set(d, r.id(`fx-win-${d}`, 1));
  });
  afterAll(async () => {
    await clearProgramme();
  });

  it("A6: a correction of a window lesson is served on its pilot day; the pilot day, the records and the old history stay", async () => {
    const f = await admitted("prog.corr");
    await invitedLongAgo(f.hid);
    await setProgramme(startFor(3));
    const day3 = WINDOW[2]!;
    const old3 = win.get(day3)!;
    let v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: day3, source: "programme", programme: { pilotDay: 3 } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([old3]);
    await playAll(f.a, f.cid, old3);

    const corr = await release(
      packageDir("win-corr", [{ lessonKey: `fx-win-${day3}`, versionNo: 2, date: day3, slot: 1, supersedes: { lessonKey: `fx-win-${day3}`, versionNo: 1 }, resumePolicy: "closed", content: V2 }]),
    );
    const c3 = corr.id(`fx-win-${day3}`, 2);
    win.set(day3, c3); // the visible lesson of day 3 from now on (later cases)
    v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: day3, source: "programme", programme: { pilotDay: 3 } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([c3]);
    expect((await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId)).toEqual([win.get(WINDOW[0]!), win.get(WINDOW[1]!), c3, old3]); // visible lessons, then the completed old edition (history)
    expect((await view(f.a, f.cid, old3)).session?.lessonVersionId).toBe(old3);
    expect(await mediaStatus(f.a, f.cid, D_OLD)).toBe(200); // history
    expect(await mediaStatus(f.a, f.cid, D_NEW)).toBe(200); // today's corrected lesson
    expect((await attempts(f.cid)).map((x) => [x.edition_id, x.state])).toEqual([[old3, "completed"]]);
    await playAll(f.a, f.cid, c3);
    expect((await attempts(f.cid)).map((x) => x.state)).toEqual(["completed", "completed"]);

    // A household at another pilot day is not affected; a household invited today starts at day 1.
    const late = await admitted("prog.corr.late");
    expect((await view(late.a, late.cid)).plans.map((p) => p.lessonVersionId)).toEqual([win.get(FIRST)]);
  });

  it("B(c): after the last window day the child and parent see a calm state: the last day stays, everything done is kept, no error", async () => {
    const f = await admitted("prog.end");
    await invitedLongAgo(f.hid);
    // Walk the whole programme one pilot day at a time, completing each day's lesson.
    for (let n = 1; n <= WINDOW.length; n++) {
      await setProgramme(startFor(n));
      const v = await view(f.a, f.cid);
      expect([n, v.date.programme?.pilotDay]).toEqual([n, n]);
      await playAll(f.a, f.cid, v.plans[0]!.lessonVersionId);
    }
    const lastPlayed = (await view(f.a, f.cid)).plans[0]!.lessonVersionId;
    // Days, then weeks after the end: the day stays clamped on the last lesson, marked done (« Rejouer »), nothing new.
    for (const n of [WINDOW.length + 1, WINDOW.length + 10]) {
      await setProgramme(startFor(n));
      const v = await view(f.a, f.cid);
      expect(v).toMatchObject({ enabled: true, date: { day: LAST, source: "programme", programme: { pilotDay: WINDOW.length, pilotDays: WINDOW.length } } });
      expect(v.plans.map((p) => p.lessonVersionId)).toEqual([lastPlayed]);
      expect(v.plans[0]!.run?.stage).toBe("complete");
      const lib = await library(f.a, f.cid);
      expect(lib.entries).toHaveLength(WINDOW.length);
      expect(lib.entries.every((e) => e.status === "completed")).toBe(true);
      const prog = await progress(f.a, f.cid);
      expect(prog.lessons.filter((l) => l.status === "completed")).toHaveLength(WINDOW.length);
      const cal = await calendar(f.a, f.cid);
      expect(cal).toMatchObject({ enabled: true, today: LAST, programme: { pilotDay: WINDOW.length, pilotDays: WINDOW.length } });
      expect(await mediaStatus(f.a, f.cid, D_SAME)).toBe(200);
      // Opening the last lesson again answers the existing finished run (200): no new record.
      await open(f.a, f.cid, lastPlayed, 200);
    }
    const all = await attempts(f.cid);
    expect(all).toHaveLength(WINDOW.length);
    expect(all.every((x) => x.state === "completed")).toBe(true);
  });

  it("B(d): a child added mid-pilot follows the household's pilot day; earlier days are in the library (revision), never recorded", async () => {
    const f = await admitted("prog.sibling");
    await invitedLongAgo(f.hid);
    await setProgramme(startFor(4));
    const day4 = WINDOW[3]!;
    await playAll(f.a, f.cid, win.get(day4)!);
    const sib = await child(f, "Bela");
    expect((await api.enroll(f.a, sib)).status).toBe(201);
    const v = await view(f.a, sib);
    expect(v.date).toMatchObject({ day: day4, programme: { pilotDay: 4 } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([win.get(day4)]);
    expect(v.plans[0]!.run).toBeNull(); // the sibling's own record, not the first child's
    const lib = await library(f.a, sib);
    expect(lib.entries.map((e) => [e.lessonVersionId, e.status])).toEqual(WINDOW.slice(0, 4).map((d) => [win.get(d), "new"]));
    expect(lib.entries.every((e) => e.play !== null)).toBe(true); // playable as revision
    expect((await api.post(f.a, sib, { type: "open", lessonVersionId: win.get(FIRST) })).status).toBe(404); // not recorded
    expect(await attempts(sib)).toEqual([]);
    expect((await attempts(f.cid)).map((x) => x.state)).toEqual(["completed"]);
  });

  it("B(a): a household invited after the programme start begins at pilot day 1 on its invitation date", async () => {
    await setProgramme(startFor(6));
    const f = await admitted("prog.late"); // invited now
    const v = await view(f.a, f.cid);
    expect(v.date).toMatchObject({ day: FIRST, programme: { pilotDay: 1 } });
    expect(v.plans.map((p) => p.lessonVersionId)).toEqual([win.get(FIRST)]);
    expect((await library(f.a, f.cid)).entries.map((e) => e.lessonVersionId)).toEqual([win.get(FIRST)]);
  });
});
