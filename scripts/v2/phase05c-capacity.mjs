/**
 * Phase 05-C work order D: sustained multi-household LOCAL capacity scenario with think time and real progress writes.
 * Lineage: docs/v2-phase05b/perf/run.mjs (same pinned image, same constrained container, same failure vocabulary).
 * Differences: several fictional households, seeded think time, lessons PLAYED through the UI (POST open / start /
 * answer / advance), minutes instead of seconds, host and database impact sampled, one profile only (0.75 CPU / 512 MiB).
 *
 *   node scripts/v2/phase05c-capacity.mjs --selftest
 *   node scripts/v2/phase05c-capacity.mjs <inputs>              plan: reads files only; no docker, database or network
 *   node scripts/v2/phase05c-capacity.mjs <inputs> --execute
 *
 * Inputs: --label baseline|candidate… --build-root DIR --env-file FILE --fixture FILE --media-root DIR --out FILE
 *         [--sizes 5,10] [--minutes 20] [--households N] [--seed N] [--db-container NAME]
 * Never builds, pulls, publishes or migrates. Output: numbers and fixed codes only (no secret, id, URL, error text).
 * Production is never a target: the database URL must be the pinned loopback fictional fixture and the server must say so.
 */
/* global fetch, AbortSignal -- Node 18+ globals (this file runs in Node only). */
/* global document -- used only inside page.waitForFunction callbacks, which execute in the browser page. */
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setInterval, clearInterval, setTimeout } from "node:timers";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";

const REPO = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const require_ = createRequire(path.join(REPO, "package.json"));
const exec = promisify(execFile);

/* Pinned scope. Changing any of these is a reviewed code change, not an argument. */
const PORT = 4393;
const ORIGIN = `http://localhost:${PORT}`;
const DB_PORT = "45530";
const DB_NAME = "teka_test_phase05c_capacity";
const IMAGE = "node@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54"; // Dockerfile NODE_IMAGE
const CONTAINER = "teka-v2-p05c-capacity";
const SESSION_COOKIE = "teka3e.session_token";
/** The one measured allocation: the current production values (compose.production.yaml, verified live 5 Dec). */
const LIMITS = { cpus: "0.75", memoryMiB: 512 };
const GATE = { p95Ms: 1_000, peakFraction: 0.85, httpErrors: 0, realFailures: 0 }; // rollout.md G5
const SIZES_ALLOWED = [1, 5, 10, 15];
/** Think time (ms), uniform in [min, max], seeded. A child reads, looks, answers; it is not a request loop. */
const THINK = { homeDwell: [8_000, 20_000], afterOpen: [3_000, 6_000], answer: [4_000, 15_000], afterFeedback: [2_000, 5_000], afterLesson: [10_000, 25_000], libraryDwell: [8_000, 20_000], libraryShare: 0.15 };
const SAMPLE_MS = 5_000;
const BUCKET_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ["listen_and_choose", "compare_quantities", "match_equal_sets", "sort_by_group", "order_sequence", "build_collection", "guided_practice"];

class Refused extends Error {}
const need = (ok, code) => {
  if (!ok) throw new Refused(code);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n) => Math.round(n * 10) / 10;

/** Seeded generator (mulberry32): a rerun with the same seed plays the same think times. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (rand, [lo, hi]) => Math.round(lo + rand() * (hi - lo));

/* ---------------------------------------------------------------- guards */

function guardDbUrl(value) {
  need(typeof value === "string" && !/[?#\s]/.test(value), "db_url_shape");
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Refused("db_url_invalid");
  }
  need(["postgres:", "postgresql:"].includes(url.protocol), "db_protocol");
  need(url.hostname === "127.0.0.1", "db_not_ipv4_loopback");
  need(url.port === DB_PORT, "db_port_not_pinned");
  need(url.pathname === `/${DB_NAME}`, "db_name_not_pinned");
  need(url.username === "teka_app", "db_role_not_teka_app");
  const inside = new URL(url);
  inside.hostname = "db"; // the one non-loopback name the app's local guard accepts; --add-host points it at the Docker host
  return { host: value, container: inside.toString() };
}

/** Docker names the container reads for DB stats: a plain name, never the app container, never a production-looking one. */
const guardDbContainer = (name) => need(/^[a-z0-9][a-z0-9_.-]{0,62}$/.test(name) && name !== CONTAINER && !/prod|tootiye|footrdc|acturdc|sportrdc|ovh/i.test(name), "db_container_name_refused");

function selftest() {
  const ok = `postgres://teka_app:x@127.0.0.1:${DB_PORT}/${DB_NAME}`;
  const bad = [ok.replace("127.0.0.1", "10.0.0.5"), ok.replace("127.0.0.1", "localhost"), ok.replace(DB_PORT, "5432"), ok.replace(DB_NAME, "teka_production"), ok.replace(DB_NAME, "teka_test_phase05b_candidate"), ok.replace("teka_app", "teka_admin"), `${ok}?host=example.com`, ""];
  const passes = (f, v) => {
    try {
      f(v);
      return true;
    } catch {
      return false;
    }
  };
  const wrong = [passes(guardDbUrl, ok) ? null : "accept#0", ...bad.map((v, i) => (passes(guardDbUrl, v) ? `refuse#${i}` : null))].filter(Boolean);
  if (guardDbUrl(ok).container !== ok.replace("127.0.0.1", "db")) wrong.push("rewrite");
  for (const n of ["teka-pg-test", "pg_local.1"]) if (!passes(guardDbContainer, n)) wrong.push(`container-accept:${n}`);
  for (const n of ["tootiye-prod-web", "mariadb-ovh", CONTAINER, "Bad Name", ""]) if (passes(guardDbContainer, n)) wrong.push(`container-refuse:${n}`);
  wrong.push(...failureSelftest());
  wrong.push(...attributionSelftest());
  const r = rng(7);
  const [a, b] = [r(), r()];
  if (!(a >= 0 && a < 1 && a !== b) || rng(7)() !== a) wrong.push("rng");
  return { mode: "selftest", wrong, result: wrong.length ? "failed" : "passed" };
}

function privateText(file) {
  let real;
  let st;
  try {
    real = fs.realpathSync(file);
    st = fs.statSync(real);
  } catch {
    throw new Refused("private_file_unreadable");
  }
  need(path.relative(REPO, real).startsWith(".."), "private_file_inside_repository");
  need(st.isFile() && (st.mode & 0o077) === 0 && st.size <= 512 * 1024, "private_file_mode_or_size");
  return fs.readFileSync(real, "utf8");
}

function loadEnv(file) {
  const found = {};
  for (const line of privateText(file).split("\n")) {
    const m = /^\s*(?:export\s+)?(DATABASE_URL|BETTER_AUTH_SECRET|TEKA_V2_PILOT_FIXTURE_DAY)=(.*)$/.exec(line);
    if (m) found[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  need(found.DATABASE_URL && found.BETTER_AUTH_SECRET?.length >= 32, "env_file_incomplete");
  need(/^2026-09-\d\d$/.test(found.TEKA_V2_PILOT_FIXTURE_DAY ?? ""), "env_file_needs_fixture_day");
  return { ...found, db: guardDbUrl(found.DATABASE_URL) };
}

const cookieOf = (raw) => {
  const text = String(raw ?? "").trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const value = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  need(/^[A-Za-z0-9._~%+/=-]{16,512}$/.test(value), "fixture_cookie_format");
  return value;
};

/**
 * Private fixture (mode 600, outside the repository):
 *   { "households": [ { "cookie": "…", "children": [ {grade:"PS",id}, {grade:"MS",id}, {grade:"GS",id} ] }, … ],
 *     "lessons": { "PS": { titleFr, activities:[{key, kind, params}] }, "MS": …, "GS": … } }
 * `lessons` has the shape the Phase 04 probe uses (docs/v2-phase04/tools/probe-batch-day.cjs `content`).
 */
function loadFixture(file) {
  let fx;
  try {
    fx = JSON.parse(privateText(file));
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused("fixture_not_json");
  }
  const households = (Array.isArray(fx.households) ? fx.households : []).map((h) => {
    const children = (Array.isArray(h.children) ? h.children : []).filter((c) => ["PS", "MS", "GS"].includes(c?.grade) && UUID.test(c.id));
    need(children.length >= 1, "fixture_household_without_children");
    return { cookie: cookieOf(h.cookie), children: children.map((c) => ({ grade: c.grade, id: c.id.toLowerCase() })) };
  });
  need(households.length >= 2, "fixture_needs_two_households");
  need(new Set(households.map((h) => h.cookie)).size === households.length, "fixture_households_share_a_session");
  for (const g of ["PS", "MS", "GS"]) {
    const l = fx.lessons?.[g];
    need(l && typeof l.titleFr === "string" && Array.isArray(l.activities) && l.activities.length > 0 && l.activities.every((a) => KINDS.includes(a.kind)), `fixture_lesson_${g}_invalid`);
  }
  return { households, lessons: fx.lessons };
}

function parseArgs(argv) {
  const a = { sizes: [5, 10], minutes: 20, households: null, seed: 5, dbContainer: null, execute: false };
  const names = { "--label": "label", "--build-root": "buildRoot", "--env-file": "envFile", "--fixture": "fixture", "--media-root": "mediaRoot", "--out": "out" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--execute") {
      a.execute = true;
      continue;
    }
    const v = argv[++i];
    need(v !== undefined, "argument_missing_value");
    if (names[k]) a[names[k]] = v;
    else if (k === "--minutes") {
      a.minutes = Number(v);
      need(Number.isInteger(a.minutes) && a.minutes >= 2 && a.minutes <= 60, "minutes_out_of_bounds");
    } else if (k === "--sizes") {
      a.sizes = v.split(",").map(Number);
      need(a.sizes.every((n) => SIZES_ALLOWED.includes(n)), "sizes_must_be_from_1_5_10_15");
    } else if (k === "--households") {
      a.households = Number(v);
      need(Number.isInteger(a.households) && a.households >= 2 && a.households <= 5, "households_out_of_bounds");
    } else if (k === "--seed") {
      a.seed = Number(v);
      need(Number.isInteger(a.seed) && a.seed >= 0, "seed_invalid");
    } else if (k === "--db-container") {
      guardDbContainer(v);
      a.dbContainer = v;
    } else throw new Refused("argument_unknown");
  }
  need(Object.values(names).every((n) => a[n]), "arguments_incomplete");
  need(/^(baseline|candidate)[a-z0-9-]{0,24}$/.test(a.label), "label_must_start_with_baseline_or_candidate");
  return a;
}

/* ---------------------------------------------------------------- build staging, docker, database (as run.mjs) */

function stageBuild(buildRoot) {
  const parts = [
    [".next/standalone", "."],
    [".next/static", ".next/static"],
    ["public", "public"],
  ];
  for (const [from] of parts) need(fs.existsSync(path.join(buildRoot, from)), "build_output_missing");
  need(fs.existsSync(path.join(buildRoot, ".next/standalone/server.js")), "standalone_server_missing");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "teka-p05c-app-"));
  for (const [from, to] of parts) fs.cpSync(path.join(buildRoot, from), path.join(dir, to), { recursive: true, verbatimSymlinks: true });
  let nativeAddons = 0;
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const full = path.join(entry.parentPath, entry.name);
    need(!entry.name.startsWith(".env"), "env_file_in_build_output");
    if (entry.isSymbolicLink()) need(!path.relative(dir, path.resolve(entry.parentPath, fs.readlinkSync(full))).startsWith(".."), "symlink_escapes_build");
    if (entry.name.endsWith(".node")) nativeAddons += 1;
  }
  fs.mkdirSync(path.join(dir, ".next/cache"), { recursive: true });
  fs.chmodSync(dir, 0o755);
  const idFile = path.join(buildRoot, ".next/BUILD_ID");
  return { dir, nativeAddons, buildId: fs.existsSync(idFile) ? fs.readFileSync(idFile, "utf8").trim().slice(0, 64) : null };
}

const docker = async (args, env) => (await exec("docker", args, { env: { ...process.env, ...env }, maxBuffer: 4 * 1024 * 1024 })).stdout.trim();

const portFree = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(PORT, "127.0.0.1", () => s.close(() => resolve(true)));
  });

async function startContainer(env, appDir, mediaRoot) {
  const secret = { DATABASE_URL: env.db.container, BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET };
  const plain = {
    NODE_ENV: "production",
    HOSTNAME: "0.0.0.0",
    PORT: "3000",
    NEXT_TELEMETRY_DISABLED: "1",
    BETTER_AUTH_TELEMETRY: "0",
    TEKA_ENV: "test",
    TEKA_V2_FOUNDATION: "fixture",
    TEKA_V2_PILOT_FIXTURE_DAY: env.TEKA_V2_PILOT_FIXTURE_DAY,
    TEKA_V2_PILOT_MEDIA_ROOT: "/pilot-media",
    APP_ORIGIN: ORIGIN,
    SMTP_HOST: "localhost",
    SMTP_PORT: "9",
    MAIL_FROM: "Teka Edu (capacity) <ne-pas-repondre@teka-local.test>",
  };
  await docker(
    [
      "run", "--detach", "--pull=never", "--name", CONTAINER,
      "--cpus", LIMITS.cpus, "--memory", `${LIMITS.memoryMiB}m`, "--memory-swap", `${LIMITS.memoryMiB}m`, "--pids-limit", "256",
      "--read-only", "--tmpfs", "/tmp", "--tmpfs", "/app/.next/cache:uid=1000,gid=1000",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "node",
      "--publish", `127.0.0.1:${PORT}:3000`, "--add-host", "db:host-gateway",
      "--volume", `${appDir}:/app:ro`, "--volume", `${mediaRoot}:/pilot-media:ro`, "--workdir", "/app",
      ...Object.entries(plain).flatMap(([k, v]) => ["--env", `${k}=${v}`]),
      ...Object.keys(secret).flatMap((k) => ["--env", k]),
      IMAGE, "node", "server.js",
    ],
    secret,
  );
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${ORIGIN}/connexion`, { redirect: "manual", signal: AbortSignal.timeout(2_000) })).status === 200) return;
    } catch {
      // Not listening yet.
    }
    await sleep(1_000);
  }
  throw new Refused("app_did_not_start");
}

const removeContainer = () => docker(["rm", "--force", CONTAINER]).catch(() => {});

async function cgroup() {
  const files = ["cpu.stat", "memory.current", "memory.peak", "memory.events", "memory.stat"];
  const out = await docker(["exec", "--workdir", "/sys/fs/cgroup", CONTAINER, "grep", "-H", ".", ...files]);
  const v = {};
  for (const line of out.split("\n")) {
    const [file, rest] = line.split(":");
    const [key, value] = rest.split(" ");
    if (value === undefined) v[file] = Number(key);
    else v[`${file}.${key}`] = Number(value);
  }
  return {
    usageUsec: v["cpu.stat.usage_usec"], throttledUsec: v["cpu.stat.throttled_usec"], periods: v["cpu.stat.nr_periods"], throttled: v["cpu.stat.nr_throttled"],
    current: v["memory.current"], peak: v["memory.peak"], anon: v["memory.stat.anon"], oomKill: v["memory.events.oom_kill"], oom: v["memory.events.oom"], max: v["memory.events.max"],
  };
}

async function openDb(url) {
  const { Client } = require_("pg");
  const client = new Client({ connectionString: url, application_name: "teka-p05c-capacity", connectionTimeoutMillis: 3_000, query_timeout: 5_000, options: "-c default_transaction_read_only=on" });
  client.on("error", () => {});
  await client.connect();
  const r = (await client.query("select current_database() as db, public.teka_database_purpose_class() as class")).rows[0];
  need(r.db === DB_NAME && r.class === "fictional_fixture", "database_not_the_synthetic_fixture");
  return client;
}

const dbCounters = async (c) =>
  (await c.query("select xact_commit, xact_rollback, blks_hit, blks_read, tup_returned, tup_fetched, tup_inserted, tup_updated, tup_deleted, temp_bytes, deadlocks, conflicts from pg_catalog.pg_stat_database where datname = current_database()")).rows[0];
const webConnections = async (c) => (await c.query("select count(*)::int as n from pg_catalog.pg_stat_activity where datname = current_database() and application_name = 'teka-web'")).rows[0].n;
const dbSize = async (c) => Number((await c.query("select pg_database_size(current_database())::bigint as n")).rows[0].n);

/** CPU % and memory of the optional local database CONTAINER (read-only `docker stats`). Native databases: null. */
async function dbContainerStats(name) {
  if (!name) return null;
  const line = await docker(["stats", "--no-stream", "--format", "{{.CPUPerc}}|{{.MemUsage}}", name]).catch(() => "");
  const m = /^([\d.]+)%\|([\d.]+)(MiB|GiB)/.exec(line);
  return m ? { cpuPercent: Number(m[1]), memMiB: Number(m[2]) * (m[3] === "GiB" ? 1024 : 1) } : null;
}

/** Host busy fraction from two `os.cpus()` readings. The load generator shares this host: it is host impact, not VPS CPU. */
const cpuTimes = () => os.cpus().reduce((t, c) => ({ idle: t.idle + c.times.idle, all: t.all + Object.values(c.times).reduce((s, n) => s + n, 0) }), { idle: 0, all: 0 });
const busyBetween = (a, b) => (b.all > a.all ? round((100 * (1 - (b.idle - a.idle) / (b.all - a.all)))) : null);

/* ---------------------------------------------------------------- requests: classes and failure vocabulary */

const classOf = (u, method) => {
  if (u.origin !== ORIGIN) return "external";
  if (u.pathname.startsWith("/api/v2/pilot/media/")) return "media";
  if (u.pathname.startsWith("/api/v2/pilot/library-media/")) return "libraryMedia";
  if (u.pathname.startsWith("/api/v2/pilot/children/")) return method === "POST" ? "write" : "api";
  if (u.pathname.startsWith("/_next/static/")) return "static";
  if (u.pathname.startsWith("/app/")) return u.search.includes("_rsc") ? "rsc" : "page";
  return "other";
};
const RESOURCE_TYPES = ["document", "stylesheet", "image", "media", "font", "script", "texttrack", "xhr", "fetch", "eventsource", "websocket", "manifest", "other"];

/**
 * Fixed labels for one failed request. Cancellation = a same-origin Next RSC GET fetch ended with ERR_ABORTED, after an
 * observed 200 (during the run) or while the contexts close. A POST that fails is NEVER a cancellation: the outcome of
 * a progress write is then unknown, and it is counted as `writeFailed`. The label says what was seen, not who cancelled.
 */
function describeFailure({ url, method, resourceType, errorText, status, stopping }) {
  const u = new URL(url);
  const code = /^net::(ERR_[A-Z0-9_]{1,60})$/.exec(errorText ?? "")?.[1] ?? "OTHER";
  const type = RESOURCE_TYPES.includes(resourceType) ? resourceType : "other";
  const rscAbort = code === "ERR_ABORTED" && type === "fetch" && method === "GET" && u.origin === ORIGIN && (u.pathname === "/app" || u.pathname.startsWith("/app/")) && u.searchParams.has("_rsc");
  let category = "failure";
  if (method === "POST") category = "writeFailed";
  else if (rscAbort && stopping && (status === 200 || status === undefined)) category = "rscCancelledAtContextStop";
  else if (rscAbort && status === 200) category = "rscCancelledAfter200";
  else if (code === "ERR_ABORTED" && type === "media" && method === "GET" && u.origin === ORIGIN && stopping) category = "mediaCancelledAtContextStop";
  return { category, code, type, class: classOf(u, method), status: status ?? "none" };
}

function failureSelftest() {
  const base = { url: `${ORIGIN}/app/pilote?_rsc=a`, method: "GET", resourceType: "fetch", errorText: "net::ERR_ABORTED", status: 200, stopping: false };
  const cases = [
    [{}, "rscCancelledAfter200"],
    [{ stopping: true, status: undefined }, "rscCancelledAtContextStop"],
    [{ status: undefined }, "failure"],
    [{ status: 500 }, "failure"],
    [{ errorText: "net::ERR_CONNECTION_RESET" }, "failure"],
    [{ resourceType: "image" }, "failure"],
    [{ url: `${ORIGIN}/api/v2/pilot/children/x`, method: "POST", resourceType: "fetch" }, "writeFailed"],
    [{ url: `${ORIGIN}/api/v2/pilot/children/x`, method: "POST", stopping: true }, "writeFailed"],
    [{ url: `${ORIGIN}/api/v2/pilot/children/x?_rsc=a` }, "failure"],
    [{ url: "http://example.test/app/pilote?_rsc=a" }, "failure"],
    [{ url: `${ORIGIN}/api/v2/pilot/media/a.wav`, resourceType: "media", stopping: true, status: undefined }, "mediaCancelledAtContextStop"],
    [{ url: `${ORIGIN}/api/v2/pilot/media/a.wav`, resourceType: "media", stopping: false, status: undefined }, "failure"],
    [{ url: "http://example.test/a.wav", resourceType: "media", stopping: true }, "failure"],
  ];
  return cases.flatMap(([change, expected], i) => (describeFailure({ ...base, ...change }).category === expected ? [] : [`failure#${i}`]));
}

/**
 * B4 (Phase 05-C closure): attribution of media aborts. A page-side hook reports every media source change, source
 * removal and load() with the URL being left (`from`), plus `playing` and element `error` events. A media ERR_ABORTED
 * is attributed ONLY when the same page left exactly that URL within [-ATTRIBUTE_BEFORE_MS, +ATTRIBUTE_AFTER_MS] of the
 * failure (the player's single-channel replacement/stop: src/audio.ts) or its main frame navigated in that window.
 * Anything else stays a real failure; an element `error` while it still has a source is a real failure too.
 */
const ATTRIBUTE_BEFORE_MS = 5_000; // the cause precedes the abort (the player changed or removed the source)
const ATTRIBUTE_AFTER_MS = 250; // clock skew only: page and Node read the same host clock; later events are not causes
const NAV_BEFORE_MS = 1_000; // a navigation that commits shortly after it cancelled the page's requests
const NAV_AFTER_MS = 2_000;
const MEDIA_HOOK = `(() => {
  const P = HTMLMediaElement.prototype;
  const send = (m) => { try { window.__p05cMedia && window.__p05cMedia({ at: Date.now(), ...m }); } catch {} };
  const hooked = new WeakSet();
  const hook = (el) => {
    if (hooked.has(el)) return;
    hooked.add(el);
    el.addEventListener("error", () => { if (el.getAttribute("src")) send({ ev: "error", from: el.currentSrc || el.src, code: (el.error && el.error.code) || 0 }); });
    el.addEventListener("playing", () => send({ ev: "playing", from: el.currentSrc }));
  };
  const d = Object.getOwnPropertyDescriptor(P, "src");
  Object.defineProperty(P, "src", { configurable: true, enumerable: d.enumerable, get() { return d.get.call(this); },
    set(v) { hook(this); send({ ev: "src", from: this.currentSrc || this.getAttribute("src") || "" }); d.set.call(this, v); } });
  const removeAttribute = Element.prototype.removeAttribute;
  P.removeAttribute = function (n) { if (String(n).toLowerCase() === "src") { hook(this); send({ ev: "removeSrc", from: this.currentSrc || this.getAttribute("src") || "" }); } return removeAttribute.call(this, n); };
  const load = P.load;
  P.load = function () { hook(this); send({ ev: "load", from: this.currentSrc || "" }); return load.call(this); };
})();`;

/** failure {url, at} + that page's log [{at, ev, from}] -> {category, lagMs} (pure; selftested). */
function attributeMedia(failure, log) {
  const near = (e) => e.at >= failure.at - ATTRIBUTE_BEFORE_MS && e.at <= failure.at + ATTRIBUTE_AFTER_MS;
  const left = log.filter((e) => near(e) && ["src", "removeSrc", "load"].includes(e.ev) && e.from === failure.url);
  if (left.length) return { category: "mediaSupersededByPlayer", lagMs: Math.min(...left.map((e) => Math.abs(failure.at - e.at))) };
  const nav = log.filter((e) => e.ev === "nav" && e.at >= failure.at - NAV_BEFORE_MS && e.at <= failure.at + NAV_AFTER_MS);
  if (nav.length) return { category: "mediaAbortedByNavigation", lagMs: Math.min(...nav.map((e) => Math.abs(failure.at - e.at))) };
  return { category: "failure", lagMs: null };
}

function attributionSelftest() {
  const url = `${ORIGIN}/api/v2/pilot/media/a.wav`;
  const f = { url, at: 100_000 };
  const cases = [
    [[{ at: 99_990, ev: "src", from: url }], "mediaSupersededByPlayer"],
    [[{ at: 100_200, ev: "removeSrc", from: url }], "mediaSupersededByPlayer"],
    [[{ at: 100_500, ev: "removeSrc", from: url }], "failure"],
    [[{ at: 97_000, ev: "nav", from: "" }], "failure"],
    [[{ at: 99_000, ev: "load", from: url }], "mediaSupersededByPlayer"],
    [[{ at: 99_990, ev: "src", from: `${ORIGIN}/api/v2/pilot/media/b.wav` }], "failure"],
    [[{ at: 90_000, ev: "src", from: url }], "failure"],
    [[{ at: 103_000, ev: "removeSrc", from: url }], "failure"],
    [[{ at: 99_999, ev: "playing", from: url }, { at: 99_999, ev: "error", from: url }], "failure"],
    [[{ at: 100_100, ev: "nav", from: "" }], "mediaAbortedByNavigation"],
    [[], "failure"],
  ];
  return cases.flatMap(([log, expected], i) => (attributeMedia(f, log).category === expected ? [] : [`attribution#${i}`]));
}

function groupFailures(labels) {
  const groups = new Map();
  for (const l of labels) {
    const key = JSON.stringify(l);
    groups.set(key, { ...l, count: (groups.get(key)?.count ?? 0) + 1 });
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count);
  return { groups: sorted.slice(0, 40), omitted: sorted.slice(40).reduce((n, g) => n + g.count, 0) };
}

function observe(page, statuses, phase, writes, log) {
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) log.push({ at: Date.now(), ev: "nav", from: "" });
  });
  const into = () => (phase.stopping ? phase.stopRecords : phase.records);
  page.on("requestfinished", async (r) => {
    const records = into();
    const res = await r.response().catch(() => null);
    const t = r.timing();
    const size = await r.sizes().catch(() => null);
    const cls = classOf(new URL(r.url()), r.method());
    records.push({ cls, method: r.method(), status: res?.status() ?? 0, ms: Math.max(0, t.responseEnd - t.requestStart), bytes: size?.responseBodySize ?? 0 });
    if (cls === "write" && res) {
      const outcome = await res.json().then((b) => b?.outcome?.status ?? (b?.session ? "opened" : "other"), () => "unreadable").catch(() => "unreadable");
      writes[outcome] = (writes[outcome] ?? 0) + 1;
    }
  });
  page.on("requestfailed", (r) => {
    const failure = describeFailure({ url: r.url(), method: r.method(), resourceType: r.resourceType(), errorText: r.failure()?.errorText, status: statuses.get(r), stopping: phase.stopping });
    const at = Date.now();
    into().push({ cls: failure.class, method: r.method(), status: 0, ms: null, bytes: 0, failure, media: failure.type === "media" && failure.code === "ERR_ABORTED" && failure.category === "failure" ? { url: r.url(), at, log } : null });
  });
}

const percentile = (values, p) => (values.length ? round([...values].sort((a, b) => a - b)[Math.ceil((p / 100) * values.length) - 1]) : null);
const spread = (values) => ({ n: values.length, p50: percentile(values, 50), p95: percentile(values, 95), p99: percentile(values, 99), max: percentile(values, 100) });
const named = (text) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);

/* ---------------------------------------------------------------- one child's session */

async function visit(page, url, ready) {
  const started = performance.now();
  const res = await page.goto(url, { waitUntil: "load", timeout: 60_000 });
  need(res?.status() === 200 && new URL(page.url()).pathname === url, "navigation_refused");
  await page.locator(ready).first().waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 60_000 });
  return performance.now() - started;
}

/** One click that sends a progress write; returns the stored snapshot. */
async function write(page, control) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/"), { timeout: 30_000 }),
    control.click(),
  ]);
  need(res.ok(), "write_not_ok");
  return res.json();
}

/** The correct answer of one activity (same solvers as the Phase 04 probe); the last click is the write. */
async function answer(page, activity) {
  const stage = page.locator(".step--choice");
  const button = (name) => stage.getByRole("button", { name: named(name) });
  const withText = (selector, text) => stage.locator(selector).filter({ has: page.getByText(text, { exact: true }) });
  const p = activity.params;
  const verify = () => button("Vérifier");
  switch (activity.kind) {
    case "listen_and_choose":
      return write(page, withText("button.option", p.choices.find((c) => c.key === p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return write(page, button(p.groups.find((g) => g.quantity === pick).labelFr));
    }
    case "match_equal_sets":
      return write(page, button(p.groups.find((g) => g.quantity === p.model.quantity).labelFr));
    case "sort_by_group":
      for (const item of p.items) {
        await withText("button.discover-card", item.labelFr).click();
        await button(`Ranger dans ${p.groups.find((g) => g.key === item.groupKey).labelFr}`).click();
      }
      return write(page, verify());
    case "order_sequence":
      for (const item of p.items) await withText("button.discover-card", item.labelFr).click();
      return write(page, verify());
    case "build_collection":
      for (const t of p.targets) for (let i = 0; i < t.count; i += 1) await button(`Ajouter ${p.token.labelFr} : ${t.labelFr}`).click();
      return write(page, verify());
    case "guided_practice":
      return write(page, button("J’ai fini"));
    default:
      throw new Refused("unknown_activity_kind");
  }
}

/** Home → Jouer → intro → every activity (think time before each answer) → complete. Returns the writes made. */
async function playLesson(page, base, lesson, rand, screens) {
  screens.home.push(await visit(page, base, "button.play-btn"));
  await sleep(between(rand, THINK.homeDwell));
  let snapshot = (await write(page, page.locator("button.play-btn"))).session.snapshot;
  let writes = 1;
  await sleep(between(rand, THINK.afterOpen));
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    need(turn < 60, "lesson_did_not_end");
    const activity = lesson.activities[snapshot.activityIndex];
    let body;
    if (snapshot.stage === "intro") body = await write(page, page.locator("button.btn--start"));
    else if (snapshot.stage === "practice") {
      await page.locator(".step--choice").waitFor();
      await sleep(between(rand, THINK.answer));
      body = await answer(page, activity);
    } else {
      await sleep(between(rand, THINK.afterFeedback));
      body = await write(page, page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }));
    }
    writes += 1;
    need(body.outcome?.status === "applied", body.outcome?.status === "conflict" ? "write_conflict" : "write_not_applied");
    snapshot = body.outcome.snapshot;
  }
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor({ timeout: 30_000 });
  return writes;
}

/* ---------------------------------------------------------------- one size */

async function runSize(browser, fx, size, minutes, seed, db, dbContainer) {
  const households = fx.households.slice(0, Math.min(fx.households.length, 5));
  const phase = { stopping: false, records: [], stopRecords: [] };
  const { records, stopRecords } = phase;
  const statuses = new WeakMap();
  const screens = { home: [], library: [] };
  const writeOutcomes = {};
  const errors = {};
  const contexts = [];
  const counts = { lessonsCompleted: 0, progressWrites: 0, libraryVisits: 0 };
  const kids = [];
  for (let n = 0; n < size; n++) {
    const h = households[n % households.length];
    const child = h.children[Math.floor(n / households.length) % h.children.length];
    const context = await browser.newContext({ baseURL: ORIGIN, viewport: { width: 390, height: 844 }, locale: "fr-FR", timezoneId: "Africa/Kinshasa", serviceWorkers: "block" });
    contexts.push(context);
    await context.addCookies([{ name: SESSION_COOKIE, value: h.cookie, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const log = [];
    await context.exposeBinding("__p05cMedia", (_source, m) => {
      if (m && typeof m === "object" && typeof m.ev === "string") log.push({ at: Number(m.at), ev: m.ev, from: String(m.from ?? ""), code: m.code });
    });
    await context.addInitScript(MEDIA_HOOK);
    const page = await context.newPage();
    page.on("response", (r) => statuses.set(r.request(), r.status()));
    kids.push({ page, log, base: `/app/pilote/${child.id}`, lesson: fx.lessons[child.grade], rand: rng(seed * 1000 + n) });
  }
  try {
    // Warm-up, not measured: one read of home, one of the library.
    await visit(kids[0].page, kids[0].base, "button.play-btn");
    await visit(kids[0].page, `${kids[0].base}/bibliotheque`, ".act-card");
    for (const k of kids) {
      k.log.length = 0; // the warm-up is not measured
      observe(k.page, statuses, phase, writeOutcomes, k.log);
    }
    const before = await cgroup();
    const dbBefore = await dbCounters(db);
    const sizeBefore = await dbSize(db);
    const hostBefore = cpuTimes();
    const series = [];
    let webMax = 0;
    let sampling = false;
    let last = { cg: before, host: hostBefore, at: performance.now() };
    const started = performance.now();
    const deadline = started + minutes * 60_000;
    const timer = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        const [cg, w, dbc] = await Promise.all([cgroup(), webConnections(db), dbContainerStats(dbContainer)]);
        const host = cpuTimes();
        const at = performance.now();
        webMax = Math.max(webMax, w);
        const dt = (at - last.at) / 1000;
        series.push({
          t: Math.round((at - started) / 1000), anonMiB: round(cg.anon / 1048576), currentMiB: round(cg.current / 1048576),
          cores: round(((cg.usageUsec - last.cg.usageUsec) / 1e6) / dt), throttledPct: cg.periods > last.cg.periods ? round((100 * (cg.throttled - last.cg.throttled)) / (cg.periods - last.cg.periods)) : 0,
          webConnections: w, hostBusyPct: busyBetween(last.host, host), hostFreeMiB: Math.round(os.freemem() / 1048576), dbContainer: dbc,
        });
        last = { cg, host, at };
      } catch {
        errors.sample = (errors.sample ?? 0) + 1;
      }
      sampling = false;
    }, SAMPLE_MS);
    await Promise.all(
      kids.map(async (k, n) => {
        await sleep(Math.round((n * 20_000) / size)); // spread the entrance over 20 s
        while (performance.now() < deadline) {
          try {
            // Await first: `counts.x += await ...` reads counts.x before the await and loses concurrent increments
            // (found 2026-12-06: both sizes reported 40 while writeOutcomes counted 160 and 330).
            const lessonWrites = await playLesson(k.page, k.base, k.lesson, k.rand, screens);
            counts.progressWrites += lessonWrites;
            counts.lessonsCompleted += 1;
            if (k.rand() < THINK.libraryShare) {
              screens.library.push(await visit(k.page, `${k.base}/bibliotheque`, ".act-card"));
              counts.libraryVisits += 1;
              await sleep(between(k.rand, THINK.libraryDwell));
            }
          } catch (e) {
            const code = e instanceof Refused ? e.message : "screen_timeout_or_error";
            errors[code] = (errors[code] ?? 0) + 1;
            await sleep(2_000); // never a tight retry loop
          }
          await sleep(between(k.rand, THINK.afterLesson));
        }
      }),
    );
    clearInterval(timer);
    while (sampling) await sleep(50);
    const wall = (performance.now() - started) / 1000;
    const after = await cgroup();
    await sleep(2_000); // PostgreSQL publishes statistics with a delay
    const dbAfter = await dbCounters(db);
    const sizeAfter = await dbSize(db);
    const hostAfter = cpuTimes();
    phase.stopping = true;
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));

    const all = [...records, ...stopRecords];
    const lags = [];
    for (const r of all) {
      if (!r.media) continue;
      const { category, lagMs } = attributeMedia(r.media, r.media.log);
      r.failure = { ...r.failure, category };
      if (lagMs !== null) lags.push(lagMs);
      r.media = null;
    }
    const failures = all.flatMap((r) => (r.failure ? [r.failure] : []));
    const mediaEvents = kids.flatMap((k) => k.log);
    const mediaEv = (ev) => mediaEvents.filter((e) => e.ev === ev).length;
    const mediaElementErrors = mediaEv("error");
    const count = (category) => failures.filter((f) => f.category === category).length;
    const httpErrors = all.filter((r) => r.status >= 400);
    const dynamic = records.filter((r) => ["page", "rsc", "api", "write", "media", "libraryMedia"].includes(r.cls)).length;
    const deltas = Object.fromEntries(Object.keys(dbBefore).map((k) => [k, Number(dbAfter[k]) - Number(dbBefore[k])]));
    const ms = (cls) => spread(records.filter((r) => r.cls === cls && r.ms !== null).map((r) => r.ms));
    const half = Math.floor(series.length / 2);
    const med = (rows, key) => percentile(rows.map((r) => r[key]).filter((v) => v !== null), 50);
    const realFailures = count("failure") + count("writeFailed") + httpErrors.length + mediaElementErrors;
    const peakMiB = round(after.peak / 1048576);
    const requestMs = Object.fromEntries(["page", "api", "write", "media", "libraryMedia", "rsc"].map((c) => [c, ms(c)]));
    return {
      activeChildren: size,
      households: Math.min(households.length, size),
      minutes: round(wall / 60),
      lessonsCompleted: counts.lessonsCompleted,
      progressWrites: counts.progressWrites,
      libraryVisits: counts.libraryVisits,
      writeOutcomes,
      requests: records.length,
      requestsPerSecond: round(records.length / wall),
      dynamicRequests: dynamic,
      cancellations: { rscCancelledAfter200: count("rscCancelledAfter200"), rscCancelledAtContextStop: count("rscCancelledAtContextStop"), mediaSupersededByPlayer: count("mediaSupersededByPlayer"), mediaAbortedByNavigation: count("mediaAbortedByNavigation"), mediaCancelledAtContextStop: count("mediaCancelledAtContextStop") },
      media: { playing: mediaEv("playing"), sourceChanges: mediaEv("src"), sourceRemovals: mediaEv("removeSrc"), loads: mediaEv("load"), navigations: mediaEv("nav"), elementErrors: mediaElementErrors, elementErrorCodes: Object.fromEntries([...new Set(mediaEvents.filter((e) => e.ev === "error").map((e) => e.code))].map((c) => [c, mediaEvents.filter((e) => e.ev === "error" && e.code === c).length])), attributionLagMs: spread(lags), window: { beforeMs: ATTRIBUTE_BEFORE_MS, afterMs: ATTRIBUTE_AFTER_MS, navBeforeMs: NAV_BEFORE_MS, navAfterMs: NAV_AFTER_MS } },
      realFailures: { other: count("failure"), writeFailed: count("writeFailed"), mediaElementErrors, httpErrors: httpErrors.length, httpErrorsByStatus: Object.fromEntries([...new Set(httpErrors.map((r) => r.status))].map((s) => [s, httpErrors.filter((r) => r.status === s).length])), total: realFailures },
      requestFailures: groupFailures(failures),
      nonGetRequestsOutsideProgressWrites: all.filter((r) => r.method !== "GET" && r.cls !== "write").length,
      externalRequests: all.filter((r) => r.cls === "external").length,
      screenErrors: errors,
      screenReadyMs: { home: spread(screens.home), library: spread(screens.library) },
      requestMs,
      app: {
        cpuSeconds: round((after.usageUsec - before.usageUsec) / 1e6),
        cpuCoresAverage: Math.round((after.usageUsec - before.usageUsec) / 1e4 / wall) / 100,
        throttledPeriodsPercent: after.periods > before.periods ? round((100 * (after.throttled - before.throttled)) / (after.periods - before.periods)) : 0,
        cgroupPeakMiB: peakMiB,
        cgroupPeakFractionOfLimit: Math.round((1000 * peakMiB) / LIMITS.memoryMiB) / 1000,
        memoryLimitHits: after.max - before.max,
        oomEvents: after.oom - before.oom,
        oomKills: after.oomKill,
        // Retention: median anonymous memory of the first and second half of the run. A rise is a leak candidate.
        anonMiBMedianFirstHalf: med(series.slice(0, half), "anonMiB"),
        anonMiBMedianSecondHalf: med(series.slice(half), "anonMiB"),
      },
      database: {
        webConnectionsMax: webMax,
        deltas,
        sizeGrowthBytes: sizeAfter - sizeBefore,
        blocksPerDynamicRequest: dynamic ? Math.round((deltas.blks_hit + deltas.blks_read) / dynamic) : null,
        transactionsPerDynamicRequest: dynamic ? round(deltas.xact_commit / dynamic) : null,
        rowsWrittenPerProgressWrite: counts.progressWrites ? round((deltas.tup_inserted + deltas.tup_updated) / counts.progressWrites) : null,
        container: dbContainer ? { cpuPercentMedian: med(series.map((s) => s.dbContainer ?? {}).map((d) => ({ v: d.cpuPercent ?? null })), "v"), cpuPercentMax: Math.max(0, ...series.map((s) => s.dbContainer?.cpuPercent ?? 0)), memMiBMax: Math.max(0, ...series.map((s) => s.dbContainer?.memMiB ?? 0)) } : "not_sampled_native_or_unnamed",
      },
      host: {
        platform: `${os.platform()}/${os.arch()}`,
        cpus: os.cpus().length,
        busyPercentOverall: busyBetween(hostBefore, hostAfter),
        busyPercentMedian: med(series, "hostBusyPct"),
        busyPercentMax: Math.max(0, ...series.map((s) => s.hostBusyPct ?? 0)),
        freeMiBMin: Math.min(...series.map((s) => s.hostFreeMiB)),
        loadAverage1m: round(os.loadavg()[0]),
      },
      gate: {
        // rollout.md G5. `unmeasured` means no basis; it is never rounded to pass.
        writeP95Ms: requestMs.write.p95,
        pageP95Ms: requestMs.page.p95,
        p95Within1000: requestMs.write.p95 !== null && requestMs.page.p95 !== null ? requestMs.write.p95 <= GATE.p95Ms && requestMs.page.p95 <= GATE.p95Ms : "unmeasured",
        peakWithin85Percent: peakMiB <= GATE.peakFraction * LIMITS.memoryMiB,
        noOom: after.oomKill === 0 && after.oom - before.oom === 0,
        noHttpErrors: httpErrors.length === GATE.httpErrors,
        noRealFailures: realFailures === GATE.realFailures,
      },
      timeSeriesPer60s: bucket(series),
    };
  } finally {
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
  }
}

/** One row per minute: max memory, mean cores, max throttle, max host busy. Keeps the report small and comparable. */
function bucket(series) {
  const rows = new Map();
  for (const s of series) {
    const k = Math.floor((s.t * 1000) / BUCKET_MS);
    const r = rows.get(k) ?? { minute: k, anonMiBMax: 0, coresSum: 0, n: 0, throttledPctMax: 0, hostBusyPctMax: 0, webConnectionsMax: 0 };
    r.anonMiBMax = Math.max(r.anonMiBMax, s.anonMiB);
    r.coresSum += s.cores;
    r.n += 1;
    r.throttledPctMax = Math.max(r.throttledPctMax, s.throttledPct);
    r.hostBusyPctMax = Math.max(r.hostBusyPctMax, s.hostBusyPct ?? 0);
    r.webConnectionsMax = Math.max(r.webConnectionsMax, s.webConnections);
    rows.set(k, r);
  }
  return [...rows.values()].map(({ coresSum, n, ...r }) => ({ ...r, coresMean: round(coresSum / n) }));
}

/* ---------------------------------------------------------------- main */

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "--selftest") return selftest();
  const args = parseArgs(argv);
  need(selftest().result === "passed", "selftest_failed");
  const env = loadEnv(args.envFile);
  const fx = loadFixture(args.fixture);
  if (args.households) fx.households = fx.households.slice(0, args.households);
  need(fx.households.length >= 2, "fixture_needs_two_households");
  need(args.sizes.every((n) => n >= fx.households.length || n === 1), "size_smaller_than_households");
  const mediaRoot = fs.realpathSync(args.mediaRoot);
  need(fs.existsSync(path.join(mediaRoot, "manifest.json")) && !mediaRoot.includes(":"), "media_manifest_missing");
  const config = { limits: LIMITS, sizes: args.sizes, minutes: args.minutes, households: fx.households.length, seed: args.seed, think: THINK, image: IMAGE, database: DB_NAME, fixtureDay: env.TEKA_V2_PILOT_FIXTURE_DAY, dbContainer: args.dbContainer ? "named" : "none" };
  if (!args.execute) return { mode: "plan", config, result: "not_run" };

  need(!process.env.DOCKER_HOST, "docker_host_override_refused");
  need((await docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"])).startsWith("unix://"), "docker_context_not_local");
  const platform = await docker(["image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", IMAGE]).catch(() => {
    throw new Refused("base_image_not_cached");
  });
  need(platform === (process.arch === "arm64" ? "linux/arm64" : "linux/amd64"), "cached_image_wrong_architecture");
  need(!(await docker(["ps", "--all", "--quiet", "--filter", `name=^${CONTAINER}$`])), "container_name_already_in_use");
  need(await portFree(), "port_4393_in_use");

  const outFd = fs.openSync(args.out, "wx", 0o600);
  const report = { label: args.label, startedAt: new Date().toISOString(), platform, config, build: null, sizes: [], result: "failed" };
  let db = null;
  let build = null;
  let browser = null;
  const stop = async () => {
    await removeContainer();
    if (build) fs.rmSync(build.dir, { recursive: true, force: true });
  };
  process.once("SIGINT", () => void stop().finally(() => process.exit(130)));
  process.once("SIGTERM", () => void stop().finally(() => process.exit(130)));
  try {
    db = await openDb(env.db.host);
    need((await webConnections(db)) === 0, "another_app_is_using_the_database");
    build = stageBuild(fs.realpathSync(args.buildRoot));
    report.build = { buildId: build.buildId, nativeAddons: build.nativeAddons };
    const { chromium } = require_("@playwright/test");
    browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] });
    for (const size of args.sizes) {
      await startContainer(env, build.dir, mediaRoot); // a fresh container per size: cold memory, own peak and OOM counters
      try {
        const r = await runSize(browser, fx, size, args.minutes, args.seed, db, args.dbContainer);
        report.sizes.push(r);
        need(r.database.webConnectionsMax > 0, "app_not_seen_on_verified_database");
        if (r.app.oomKills > 0) break;
      } catch (e) {
        report.containerState = await docker(["inspect", "--format", "{{.State.OOMKilled}} {{.State.ExitCode}}", CONTAINER]).catch(() => "unknown");
        throw e;
      } finally {
        await removeContainer();
      }
    }
    const clean = report.sizes.length === args.sizes.length && report.sizes.every((s) => s.realFailures.total === 0 && s.nonGetRequestsOutsideProgressWrites === 0 && s.externalRequests === 0 && s.app.oomKills === 0 && Object.keys(s.screenErrors).length === 0);
    report.result = clean ? "completed" : "completed_with_findings";
  } catch (e) {
    report.reason = e instanceof Refused ? e.message : "unexpected_error";
  } finally {
    await browser?.close().catch(() => {});
    await db?.end().catch(() => {});
    await stop();
    fs.writeFileSync(outFd, `${JSON.stringify(report, null, 2)}\n`);
    fs.closeSync(outFd);
  }
  return report;
}

main()
  .then((report) => {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = ["passed", "not_run", "completed"].includes(report.result) ? 0 : 1;
  })
  .catch((e) => {
    process.stdout.write(`${JSON.stringify({ result: "refused", reason: e instanceof Refused ? e.message : "unexpected_error" })}\n`);
    process.exitCode = 2;
  });
