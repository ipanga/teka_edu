/**
 * Phase 05-C capacity fixture bootstrap (LOCAL, FICTIONAL ONLY). Creates the disposable database
 * teka_test_phase05c_capacity on the local PostgreSQL (127.0.0.1:45530), migrates it, seeds a fictional
 * catalog and the pinned September lessons of ONE day (PS, MS, GS), starts the already-built app on a
 * temporary loopback port, creates N independent households through the REAL local auth and API
 * (sign-up, e-mail verification via Mailpit, sign-in, household, 3 children, V2 placement), then writes the two
 * private files scripts/v2/phase05c-capacity.mjs reads. Docs: docs/v2-phase05c/CAPACITY-SETUP.md.
 *
 *   tsx scripts/v2/phase05c-capacity-setup.ts --admin-env F --build-root D --media-root D --out-dir D [options]
 *   tsx scripts/v2/phase05c-capacity-setup.ts --teardown --admin-env F --out-dir D
 *
 * Options: --day 2026-09-NN (default 2026-09-16) --households 2..5 (default 4) --app-port 4394
 *          --mailpit-smtp-port P --mailpit-api-port P (default 11252 / 18052) --recreate
 * Output: counts and fixed codes only. Never prints a cookie, password, id, e-mail address or error text.
 * Never touches production, the owner review preview, or any database but the one pinned below.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { assertLocalAdminUrl } from "../../src/server/config/local-guards";
import { SESSION_COOKIE } from "../../src/server/config/cookies";
import { buildPilotMediaIndex, PILOT_MEDIA_MANIFEST_MAX_BYTES, pilotMediaIssues, readPilotMediaFile } from "../../src/server/v2/pilot/media";
import { pinPilotLesson, type UnpinnedPilotLesson } from "../../src/server/v2/pilot/authoring";
import { LEGAL_NOTICE_VERSION } from "../../src/shared/legal";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID } from "../../src/shared/contracts/v2/pilot-transport";
import { septemberCandidate } from "./september";
import { importCurriculum } from "../curriculum/import-lib";
import { runMigrations } from "../db/migrate-lib";
import { APP_ROLE, dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, roleUrl } from "../db/roles";

const REPO = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const DB_NAME = "teka_test_phase05c_capacity";
const DB_PORT = "45530";
const YEAR = "2026-2027";
const RELEASE = "fx-p05c-capacity-release";
const GRADES = ["PS", "MS", "GS"] as const;
const ELIGIBILITY = "isolated_evaluation_only";
const MAIL_DOMAIN = "exemple.test";

class Refused extends Error {}
function need(ok: unknown, code: string): asserts ok {
  if (!ok) throw new Refused(code);
}

/* ------------------------------------------------------------------ arguments and private files */

type Args = { adminEnv: string; buildRoot: string; mediaRoot: string; outDir: string; day: string; households: number; appPort: number; smtpPort: number; mailApiPort: number; recreate: boolean; teardown: boolean };

function parseArgs(argv: string[]): Args {
  const a: Record<string, string | boolean> = { day: "2026-09-16", households: "4", "app-port": "4394", "mailpit-smtp-port": "11252", "mailpit-api-port": "18052" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!;
    need(k.startsWith("--"), "argument_unknown");
    if (k === "--recreate" || k === "--teardown") {
      a[k.slice(2)] = true;
      continue;
    }
    const v = argv[++i];
    need(v !== undefined && ["admin-env", "build-root", "media-root", "out-dir", "day", "households", "app-port", "mailpit-smtp-port", "mailpit-api-port"].includes(k.slice(2)), "argument_unknown");
    a[k.slice(2)] = v;
  }
  const num = (key: string, lo: number, hi: number, code: string): number => {
    const n = Number(a[key]);
    need(Number.isInteger(n) && n >= lo && n <= hi, code);
    return n;
  };
  const teardown = a.teardown === true;
  need(typeof a["admin-env"] === "string" && typeof a["out-dir"] === "string", "arguments_incomplete");
  if (!teardown) need(typeof a["build-root"] === "string" && typeof a["media-root"] === "string", "arguments_incomplete");
  need(/^2026-09-(0[1-9]|[12]\d|30)$/.test(String(a.day)), "day_invalid");
  return {
    adminEnv: String(a["admin-env"]),
    buildRoot: String(a["build-root"] ?? ""),
    mediaRoot: String(a["media-root"] ?? ""),
    outDir: String(a["out-dir"]),
    day: String(a.day),
    households: num("households", 2, 5, "households_out_of_bounds"),
    appPort: num("app-port", 4394, 4399, "app_port_out_of_bounds"), // never 4393: the capacity container owns it
    smtpPort: num("mailpit-smtp-port", 1025, 65535, "mailpit_port_invalid"),
    mailApiPort: num("mailpit-api-port", 1025, 65535, "mailpit_port_invalid"),
    recreate: a.recreate === true,
    teardown,
  };
}

/** A regular, owner-only file outside the repository; returns the text. */
function privateText(file: string): string {
  let real: string;
  let st: fs.Stats;
  try {
    real = fs.realpathSync(file);
    st = fs.statSync(real);
  } catch {
    throw new Refused("private_file_unreadable");
  }
  need(path.relative(REPO, real).startsWith(".."), "private_file_inside_repository");
  need(st.isFile() && (st.mode & 0o077) === 0 && st.size <= 64 * 1024, "private_file_mode_or_size");
  return fs.readFileSync(real, "utf8");
}

/** Reads (never sources) KEY=VALUE lines; only the three role/admin keys are used. */
function loadAdminEnv(file: string): { adminUrl: string; migrator: string; app: string } {
  const found: Record<string, string> = {};
  for (const line of privateText(file).split("\n")) {
    const m = /^\s*(?:export\s+)?(DATABASE_ADMIN_URL|TEKA_DB_MIGRATOR_PASSWORD|TEKA_DB_APP_PASSWORD)=(.*)$/.exec(line);
    if (m) found[m[1]!] = m[2]!.trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  const adminUrl = found.DATABASE_ADMIN_URL ?? "";
  need(adminUrl && (found.TEKA_DB_MIGRATOR_PASSWORD?.length ?? 0) >= 24 && (found.TEKA_DB_APP_PASSWORD?.length ?? 0) >= 24, "admin_env_incomplete");
  let u: URL;
  try {
    u = new URL(adminUrl);
    assertLocalAdminUrl(adminUrl);
  } catch {
    throw new Refused("admin_url_refused");
  }
  need(u.hostname === "127.0.0.1" && u.port === DB_PORT && u.pathname === "/postgres", "admin_url_not_pinned");
  return { adminUrl, migrator: found.TEKA_DB_MIGRATOR_PASSWORD!, app: found.TEKA_DB_APP_PASSWORD! };
}

function outDirOf(dir: string, create: boolean): string {
  const abs = path.resolve(dir);
  if (create) {
    need(path.relative(REPO, abs).startsWith(".."), "out_dir_inside_repository");
    need(!fs.existsSync(abs) || fs.readdirSync(abs).length === 0, "out_dir_not_empty");
    fs.mkdirSync(abs, { recursive: true, mode: 0o700 });
    fs.chmodSync(abs, 0o700);
  }
  const real = fs.realpathSync(abs);
  need(path.relative(REPO, real).startsWith(".."), "out_dir_inside_repository");
  need((fs.statSync(real).mode & 0o077) === 0, "out_dir_mode");
  return real;
}

const writePrivate = (file: string, text: string): void => {
  const fd = fs.openSync(file, "wx", 0o600);
  fs.writeFileSync(fd, text);
  fs.closeSync(fd);
};

const superUrl = (adminUrl: string): string => {
  const u = new URL(adminUrl);
  u.pathname = `/${DB_NAME}`;
  return u.toString();
};

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url, application_name: "teka-p05c-setup" });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/* ------------------------------------------------------------------ database and catalog */

const fictionalCalendar = () => ({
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

type Lesson = ReturnType<typeof pinPilotLesson>;

/** The September candidate of (day, grade), its media pinned to the manifest exactly as publish-batch does. */
async function pinnedLessons(day: string, mediaRoot: string): Promise<Record<(typeof GRADES)[number], { lessonKey: string; lesson: Lesson }>> {
  const manifestFile = path.join(fs.realpathSync(mediaRoot), "manifest.json");
  need(fs.existsSync(manifestFile) && fs.statSync(manifestFile).size <= PILOT_MEDIA_MANIFEST_MAX_BYTES, "media_manifest_missing");
  let index: Awaited<ReturnType<typeof buildPilotMediaIndex>>;
  try {
    index = await buildPilotMediaIndex(JSON.parse(fs.readFileSync(manifestFile, "utf8")), path.dirname(manifestFile));
  } catch {
    throw new Refused("media_manifest_invalid");
  }
  const verified = new Set<string>();
  const out = {} as Record<(typeof GRADES)[number], { lessonKey: string; lesson: Lesson }>;
  for (const grade of GRADES) {
    const file = path.join(REPO, "content/v2/september", day, `${grade}.json`);
    need(fs.existsSync(file), `candidate_missing:${grade}`);
    const c = septemberCandidate.parse(JSON.parse(fs.readFileSync(file, "utf8")));
    need(c.version === 1 && c.fixture.grade === grade && c.fixture.plannedDate === day, `candidate_mismatch:${grade}`);
    const pins: Record<string, string> = {};
    for (const r of c.media.requests) {
      const key = `${r.mediaId}@${r.version}`;
      const entry = index.byRef.get(key);
      need(entry && entry.releaseEligibility === ELIGIBILITY && entry.kind === r.kind, `media_entry_mismatch:${grade}`);
      const sameText = entry.kind === "audio" ? r.kind === "audio" && entry.transcriptFr === r.transcriptFr : r.kind === "illustration" && entry.altFr === r.altFr;
      need(sameText, `media_text_mismatch:${grade}`);
      if (!verified.has(entry.sha256)) {
        need((await readPilotMediaFile(index, entry.sha256)).ok, `media_bytes_unverified:${grade}`);
        verified.add(entry.sha256);
      }
      pins[key] = entry.sha256;
    }
    let lesson: Lesson;
    try {
      lesson = pinPilotLesson(c.fixture.lesson as UnpinnedPilotLesson, pins) // the fixture field is z.unknown(); pilotLesson.parse inside re-validates it;
    } catch {
      throw new Refused(`pinned_lesson_invalid:${grade}`);
    }
    need(pilotMediaIssues(lesson, index).length === 0, `media_issues:${grade}`);
    out[grade] = { lessonKey: `pilot.september.${c.lessonId}`, lesson };
  }
  return out;
}

async function seedCatalog(migratorUrl: string, day: string, lessons: Awaited<ReturnType<typeof pinnedLessons>>): Promise<void> {
  await withClient(migratorUrl, async (c) => {
    await c.query("begin");
    await c.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, $3)", [PILOT_FIXTURE_CALENDAR_PROFILE_ID, YEAR, "FICTIF calendrier capacité"]);
    await c.query("select teka_v2.create_draft_release($1, $2, $3)", [RELEASE, YEAR, "FICTIF version capacité"]);
    const settings = JSON.stringify(fictionalCalendar());
    await c.query(
      `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
       values ($1, 1, $2, $3, date '2026-09-01', date '2027-07-02', date '2026-09-01', $4::jsonb, public.teka_jsonb_sha256($4::jsonb))`,
      [PILOT_FIXTURE_CALENDAR_PROFILE_ID, RELEASE, YEAR, settings],
    );
    for (const g of GRADES) {
      const objective = `LAN.VOC.${g}.01`;
      await c.query("insert into teka_v2.objective (id, grade_code) values ($1, $2)", [objective, g]);
      await c.query("insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, family, statement) values ($1, $2, 1, $3, 'LAN', $4)", [
        objective,
        g,
        RELEASE,
        "FICTIF : objectif de test de capacité.",
      ]);
    }
    await c.query("select teka_v2.publish_release($1)", [RELEASE]);
    for (const g of GRADES) {
      const { lessonKey, lesson } = lessons[g];
      const ins = await c.query<{ id: string }>(
        `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
                assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
         select $1, 1, $2, $3, date '2026-09-01', date '2027-07-02', v.id, $4::date, 1, $5, o.id, 'fictional_fixture', 'teka-v2-pilot/1', 'teka-v2-pilot/1',
                $6::jsonb, public.teka_jsonb_sha256($6::jsonb), $7, $8
           from teka_v2.calendar_profile_version v, teka_v2.objective_version o
          where v.profile_id = $9 and v.version_no = 1 and o.objective_id = $10 and o.grade_code = $2
         returning id::text as id`,
        [lessonKey, g, YEAR, day, RELEASE, JSON.stringify(lesson), lesson.activities.length, randomUUID(), PILOT_FIXTURE_CALENDAR_PROFILE_ID, `LAN.VOC.${g}.01`],
      );
      await c.query(
        `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
         select e.id, 'published', e.content_sha256, null, null, null, $2::uuid, 'editorial_owner' from teka_v2_pilot.lesson_edition e where e.id = $1::uuid`,
        [ins.rows[0]!.id, randomUUID()],
      );
    }
    await c.query("update teka_v2.runtime_toggle set published_read = true, family_enrollment_write = true where id = 1");
    await c.query("update teka_v2_pilot.runtime_toggle set family_read = true, family_progress = true where id = 1");
    await c.query("commit");
  });
}

/* ------------------------------------------------------------------ the app, mail, HTTP */

function startApp(a: Args, buildRoot: string, env: NodeJS.ProcessEnv): ChildProcess {
  const dir = path.join(buildRoot, ".next/standalone");
  need(fs.existsSync(path.join(dir, "server.js")), "standalone_server_missing");
  need(!fs.readdirSync(dir).some((n) => n.startsWith(".env")), "env_file_in_build_output");
  const child = spawn(process.execPath, ["server.js"], { cwd: dir, env, stdio: "ignore" });
  child.on("error", () => {});
  return child;
}

class Http {
  readonly origin: string;
  constructor(port: number) {
    this.origin = `http://localhost:${port}`;
  }
  async call(method: string, p: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (method !== "GET") headers.origin = this.origin;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    if (opts.cookie) headers.cookie = `${SESSION_COOKIE}=${opts.cookie}`;
    return fetch(this.origin + p, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: "manual", signal: AbortSignal.timeout(30_000) });
  }
}

async function mailLink(api: string, email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const found = (await (await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, { signal: AbortSignal.timeout(5_000) })).json()) as { messages?: { ID: string }[] };
    const id = found.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${api}/api/v1/message/${id}`, { signal: AbortSignal.timeout(5_000) })).json()) as { Text?: string };
      const m = /https?:\/\/[^\s<>"]+/.exec(msg.Text ?? "");
      if (m) return m[0];
    }
    await sleep(500);
  }
  throw new Refused("verification_mail_not_found");
}

const deleteMail = (api: string, email: string): Promise<unknown> =>
  fetch(`${api}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, { method: "DELETE", signal: AbortSignal.timeout(5_000) }).catch(() => null);

function sessionOf(res: Response): string {
  for (const line of res.headers.getSetCookie()) {
    const m = new RegExp(`^${SESSION_COOKIE.replace(/\./g, "\\.")}=([^;]+)`).exec(line);
    if (m) return m[1]!;
  }
  throw new Refused("no_session_cookie");
}

type Household = { cookie: string; children: { grade: (typeof GRADES)[number]; id: string }[] };

async function createHousehold(http: Http, mailApi: string, superClient: pg.Client, n: number): Promise<Household> {
  const email = `capacite-${n}-${randomBytes(4).toString("hex")}@${MAIL_DOMAIN}`;
  const password = `${randomBytes(18).toString("base64url")} fictif ${randomBytes(6).toString("hex")}`;
  await superClient.query("delete from auth_rate_limit"); // disposable fixture database only
  const consent = { adult: true, privacy: true, transfer: true, version: LEGAL_NOTICE_VERSION };
  need((await http.call("POST", "/api/v1/auth/sign-up/email", { body: { email, password, consent } })).status === 200, "sign_up_refused");
  const link = new URL(await mailLink(mailApi, email));
  need(link.origin === http.origin, "verification_link_origin");
  need((await http.call("GET", link.pathname + link.search)).status === 302, "verification_refused");
  await superClient.query("delete from auth_rate_limit");
  const signIn = await http.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password } });
  need(signIn.status === 200, "sign_in_refused");
  const cookie = sessionOf(signIn);
  await deleteMail(mailApi, email);

  const hh = await http.call("POST", "/api/v1/households", { cookie, body: { displayName: `Foyer capacité ${n}` }, headers: { "idempotency-key": randomUUID() } });
  need(hh.status === 201, "household_refused");
  const hid = ((await hh.json()) as { id: string }).id;
  const children: Household["children"] = [];
  for (const grade of GRADES) {
    // The V1 children contract supports PS and GS only: MS gets a PS compatibility enrollment, then is placed as MS through V2.
    const v1Level = grade === "MS" ? "PS" : grade;
    const r = await http.call("POST", `/api/v1/households/${hid}/children`, {
      cookie,
      body: { preferredName: `Enfant ${grade} ${n}`, level: v1Level, academicYear: YEAR, startDate: null },
      headers: { "idempotency-key": randomUUID() },
    });
    need(r.status === 201, `child_refused:${grade}`);
    const id = ((await r.json()) as { child: { id: string } }).child.id;
    const e = await http.call("POST", `/api/v2/foundation/children/${id}/enrollment`, {
      cookie,
      body: { gradeCode: grade, academicYear: YEAR, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null },
    });
    need(e.status === 201, `placement_refused:${grade}`);
    const view = await http.call("GET", `/api/v2/pilot/children/${id}`, { cookie });
    need(view.status === 200, `plan_unreadable:${grade}`);
    need(((await view.json()) as { placement?: { gradeCode?: string } }).placement?.gradeCode === grade, `placement_grade_mismatch:${grade}`);
    children.push({ grade, id });
  }
  return { cookie, children };
}

/* ------------------------------------------------------------------ main */

async function setup(a: Args): Promise<Record<string, unknown>> {
  const { adminUrl, migrator, app } = loadAdminEnv(a.adminEnv);
  const buildRoot = fs.realpathSync(a.buildRoot);
  const out = outDirOf(a.outDir, true);
  const mailApi = `http://127.0.0.1:${a.mailApiPort}`;
  const lessons = await pinnedLessons(a.day, a.mediaRoot); // offline checks first: nothing is created if media or content is off

  // Mailpit must answer on loopback before any account is created.
  need((await fetch(`${mailApi}/api/v1/info`, { signal: AbortSignal.timeout(3_000) }).catch(() => null))?.ok, "mailpit_not_reachable");

  const exists = await withClient(adminUrl, async (c) => (await c.query("select 1 from pg_database where datname = $1", [DB_NAME])).rowCount === 1);
  if (exists) {
    need(a.recreate, "database_exists_use_recreate");
    await dropDisposableDatabase(adminUrl, DB_NAME);
  }
  // Roles are shared by every local teka_test_* database: realign them ONLY when missing, never rewrite their passwords.
  const roles = await withClient(adminUrl, async (c) => (await c.query("select rolname from pg_roles where rolname = any($1)", [[MIGRATOR_ROLE, APP_ROLE, "teka_authz", "teka_editor"]])).rowCount);
  if (roles !== 4) await ensureRoles(adminUrl, { migrator, app });
  await ensureDatabase(adminUrl, DB_NAME);
  const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, migrator, DB_NAME);
  const appUrl = roleUrl(adminUrl, APP_ROLE, app, DB_NAME);
  const migrations = await runMigrations(migratorUrl);
  await importCurriculum(migratorUrl);
  await withClient(appUrl, async (c) => need((await c.query<{ c: string }>("select public.teka_database_purpose_class() as c")).rows[0]?.c === "fictional_fixture", "database_not_the_synthetic_fixture"));
  await seedCatalog(migratorUrl, a.day, lessons);

  const secret = randomBytes(32).toString("hex");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "",
    NODE_ENV: "production",
    HOSTNAME: "127.0.0.1",
    PORT: String(a.appPort),
    NEXT_TELEMETRY_DISABLED: "1",
    BETTER_AUTH_TELEMETRY: "0",
    TEKA_ENV: "test",
    TEKA_V2_FOUNDATION: "fixture",
    TEKA_V2_PILOT_FIXTURE_DAY: a.day,
    TEKA_V2_PILOT_MEDIA_ROOT: fs.realpathSync(a.mediaRoot),
    APP_ORIGIN: `http://localhost:${a.appPort}`,
    DATABASE_URL: appUrl,
    BETTER_AUTH_SECRET: secret,
    SMTP_HOST: "localhost",
    SMTP_PORT: String(a.smtpPort),
    MAIL_FROM: "Teka Edu (capacity) <ne-pas-repondre@teka-local.test>",
  };
  const server = startApp(a, buildRoot, env);
  const households: Household[] = [];
  try {
    const http = new Http(a.appPort);
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      up = await http.call("GET", "/connexion").then((r) => r.status === 200, () => false);
      if (!up) await sleep(1_000);
    }
    need(up, "app_did_not_start");
    await withClient(superUrl(adminUrl), async (sc) => {
      for (let n = 1; n <= a.households; n++) households.push(await createHousehold(http, mailApi, sc, n));
    });
    // Verify through the real API with each household's own session: the day's plan is readable for every child.
    for (const h of households) {
      for (const ch of h.children) {
        const r = await http.call("GET", `/api/v2/pilot/children/${ch.id}`, { cookie: h.cookie });
        need(r.status === 200, `plan_unreadable:${ch.grade}`);
      }
    }
    need(new Set(households.map((h) => h.cookie)).size === households.length, "sessions_not_distinct");
  } finally {
    server.kill("SIGTERM");
    await sleep(500);
    if (server.exitCode === null) server.kill("SIGKILL");
  }
  // The capacity tool refuses to start while any app is connected: wait until the setup app is gone.
  let still = 1;
  for (let i = 0; i < 30 && still > 0; i++) {
    still = await withClient(superUrl(adminUrl), async (c) => (await c.query<{ n: number }>("select count(*)::int as n from pg_stat_activity where datname = current_database() and application_name = 'teka-web'")).rows[0]?.n ?? 1);
    if (still > 0) await sleep(1_000);
  }
  need(still === 0, "setup_app_still_connected");

  const lessonsOut = Object.fromEntries(GRADES.map((g) => [g, lessons[g].lesson]));
  writePrivate(path.join(out, "env"), `DATABASE_URL=${appUrl}\nBETTER_AUTH_SECRET=${secret}\nTEKA_V2_PILOT_FIXTURE_DAY=${a.day}\n`);
  writePrivate(path.join(out, "fixture.json"), `${JSON.stringify({ households, lessons: lessonsOut })}\n`);
  return { mode: "setup", result: "ready", database: DB_NAME, migrationsApplied: migrations.applied, day: a.day, households: households.length, children: households.length * GRADES.length, grades: GRADES, distinctSessions: households.length, files: ["env", "fixture.json"] };
}

async function teardown(a: Args): Promise<Record<string, unknown>> {
  const { adminUrl } = loadAdminEnv(a.adminEnv);
  const out = outDirOf(a.outDir, false);
  await dropDisposableDatabase(adminUrl, DB_NAME);
  // Only the two secret-bearing files go; run reports (numbers and codes) stay as evidence.
  for (const n of ["env", "fixture.json"]) fs.rmSync(path.join(out, n), { force: true });
  return { mode: "teardown", result: "removed", database: DB_NAME, reportsKept: fs.readdirSync(out).length };
}

try {
  const args = parseArgs(process.argv.slice(2));
  const report = await (args.teardown ? teardown(args) : setup(args));
  process.stdout.write(`${JSON.stringify(report)}\n`);
} catch (e) {
  process.stdout.write(`${JSON.stringify({ result: "refused", reason: e instanceof Refused ? e.message : "unexpected_error" })}\n`);
  process.exitCode = 2;
}
process.exit(process.exitCode ?? 0);
