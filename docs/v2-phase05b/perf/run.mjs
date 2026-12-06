/**
 * Phase 05-B constrained LOCAL benchmark: the prebuilt standalone app in a CPU/memory limited container,
 * driven by real Chromium "active children", against ONE synthetic database on the host. See README.md.
 *
 *   node docs/v2-phase05b/perf/run.mjs --guard-selftest
 *   node docs/v2-phase05b/perf/run.mjs <inputs>              (plan: checks files only; no docker, database or network)
 *   node docs/v2-phase05b/perf/run.mjs <inputs> --execute
 *   node docs/v2-phase05b/perf/run.mjs --compare BASELINE.json CANDIDATE.json
 *
 * Never builds, pulls, publishes or migrates. Output holds numbers and fixed codes: no secret, id, URL or error text.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const REPO = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."));
const require_ = createRequire(path.join(REPO, "package.json"));
const exec = promisify(execFile);

/* Pinned scope. Changing any of these is a reviewed code change, not an argument. */
const PORT = 4392;
const ORIGIN = `http://localhost:${PORT}`;
const DB_PORT = "45530";
const DB_NAME = "teka_test_phase05b_candidate";
const IMAGE = "node@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54"; // Dockerfile NODE_IMAGE
const CONTAINER = "teka-v2-p05b-perf";
const SESSION_COOKIE = "teka3e.session_token";
const PROFILES = { current: { cpus: "0.75", memoryMiB: 512 }, proposed: { cpus: "1.25", memoryMiB: 736 } };
const SIZES = [1, 5, 10];
/** One iteration of an active child: home, read, library, look. Dwell is time without navigation. */
const SCENARIO = { homeDwellMs: 8_000, libraryDwellMs: 12_000, rampMs: 10_000, warmupVisits: 1, viewport: { width: 390, height: 844 } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class Refused extends Error {}
const need = (ok, code) => {
  if (!ok) throw new Refused(code);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n) => Math.round(n * 10) / 10;

/* ---------------------------------------------------------------- guards */

/** The host-side URL must be exactly the loopback synthetic database; returns the container's view of it. */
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
  // "db" is the one non-loopback name the app's local guard accepts; --add-host points it at the Docker host.
  inside.hostname = "db";
  return { host: value, container: inside.toString() };
}

function selftest() {
  const ok = `postgres://teka_app:x@127.0.0.1:${DB_PORT}/${DB_NAME}`;
  const bad = [
    ok.replace("127.0.0.1", "10.0.0.5"),
    ok.replace("127.0.0.1", "localhost"),
    ok.replace(DB_PORT, "5432"),
    ok.replace(DB_NAME, "teka_dev"),
    ok.replace("teka_app", "teka_admin"),
    `${ok}?host=example.com`,
    "",
  ];
  const passes = (v) => {
    try {
      guardDbUrl(v);
      return true;
    } catch {
      return false;
    }
  };
  const wrong = [passes(ok) ? null : "accept#0", ...bad.map((v, i) => (passes(v) ? `refuse#${i}` : null))].filter(Boolean);
  if (guardDbUrl(ok).container !== ok.replace("127.0.0.1", "db")) wrong.push("rewrite");
  wrong.push(...failureSelftest());
  return { mode: "guard-selftest", wrong, result: wrong.length ? "failed" : "passed" };
}

/** A regular, owner-only file outside the repository. */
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
  need(st.isFile() && (st.mode & 0o077) === 0 && st.size <= 64 * 1024, "private_file_mode_or_size");
  return fs.readFileSync(real, "utf8");
}

/** Reads (never sources) KEY=VALUE or `export KEY="VALUE"` lines; only the three named keys are used. */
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

function loadFixture(file) {
  let fx;
  try {
    fx = JSON.parse(privateText(file));
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused("fixture_not_json");
  }
  const text = String(fx.cookie ?? "").trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const cookie = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  need(/^[A-Za-z0-9._~%+/=-]{16,512}$/.test(cookie), "fixture_cookie_format");
  const children = (Array.isArray(fx.children) ? fx.children : []).filter((c) => ["PS", "MS", "GS"].includes(c?.grade) && UUID.test(c.id));
  need(children.length === 3 && new Set(children.map((c) => c.grade)).size === 3, "fixture_needs_one_child_per_grade");
  return { cookie, children: children.map((c) => ({ grade: c.grade, id: c.id.toLowerCase() })) };
}

function parseArgs(argv) {
  const a = { sizes: SIZES, seconds: 180, execute: false };
  const names = { "--label": "label", "--profile": "profile", "--build-root": "buildRoot", "--env-file": "envFile", "--fixture": "fixture", "--media-root": "mediaRoot", "--out": "out" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--execute") a.execute = true;
    else {
      const v = argv[++i];
      need(v !== undefined, "argument_missing_value");
      if (names[k]) a[names[k]] = v;
      else if (k === "--seconds") {
        a.seconds = Number(v);
        need(Number.isInteger(a.seconds) && a.seconds >= 30 && a.seconds <= 600, "seconds_out_of_bounds");
      } else if (k === "--sizes") {
        a.sizes = v.split(",").map(Number);
        need(a.sizes.every((n) => SIZES.includes(n)), "sizes_must_be_from_1_5_10");
      } else throw new Refused("argument_unknown");
    }
  }
  need(Object.values(names).every((n) => a[n]), "arguments_incomplete");
  need(/^(baseline|candidate)[a-z0-9-]{0,24}$/.test(a.label), "label_must_start_with_baseline_or_candidate");
  need(Object.hasOwn(PROFILES, a.profile), "profile_unknown");
  return a;
}

/* ---------------------------------------------------------------- build staging */

/** The same three copies as the Dockerfile runtime stage, into a fresh temporary directory. */
function stageBuild(buildRoot) {
  const parts = [
    [".next/standalone", "."],
    [".next/static", ".next/static"],
    ["public", "public"],
  ];
  for (const [from] of parts) need(fs.existsSync(path.join(buildRoot, from)), "build_output_missing");
  need(fs.existsSync(path.join(buildRoot, ".next/standalone/server.js")), "standalone_server_missing");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "teka-p05b-app-"));
  for (const [from, to] of parts) fs.cpSync(path.join(buildRoot, from), path.join(dir, to), { recursive: true, verbatimSymlinks: true });
  let nativeAddons = 0;
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const full = path.join(entry.parentPath, entry.name);
    // An env file in the trace would carry host configuration into the container.
    need(!entry.name.startsWith(".env"), "env_file_in_build_output");
    if (entry.isSymbolicLink()) need(!path.relative(dir, path.resolve(entry.parentPath, fs.readlinkSync(full))).startsWith(".."), "symlink_escapes_build");
    if (entry.name.endsWith(".node")) nativeAddons += 1;
  }
  fs.mkdirSync(path.join(dir, ".next/cache"), { recursive: true });
  fs.chmodSync(dir, 0o755);
  const idFile = path.join(buildRoot, ".next/BUILD_ID");
  return { dir, nativeAddons, buildId: fs.existsSync(idFile) ? fs.readFileSync(idFile, "utf8").trim().slice(0, 64) : null };
}

/* ---------------------------------------------------------------- docker, database */

const docker = async (args, env) => (await exec("docker", args, { env: { ...process.env, ...env }, maxBuffer: 4 * 1024 * 1024 })).stdout.trim();

async function portFree() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(PORT, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

async function startContainer(profile, env, appDir, mediaRoot) {
  const p = PROFILES[profile];
  // Secrets are passed by NAME: values travel in the docker client's environment, never in argv.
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
    MAIL_FROM: "Teka Edu (perf) <ne-pas-repondre@teka-local.test>",
  };
  await docker(
    [
      "run", "--detach", "--pull=never", "--name", CONTAINER,
      "--cpus", p.cpus, "--memory", `${p.memoryMiB}m`, "--memory-swap", `${p.memoryMiB}m`, "--pids-limit", "256",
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

/** cgroup v2 counters of the app container (whole container: Node, native memory, page cache). */
async function cgroup() {
  // One exec per sample: each exec costs a little of the measured CPU. grep prints "file:line".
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
    usageUsec: v["cpu.stat.usage_usec"],
    throttledUsec: v["cpu.stat.throttled_usec"],
    periods: v["cpu.stat.nr_periods"],
    throttled: v["cpu.stat.nr_throttled"],
    current: v["memory.current"],
    peak: v["memory.peak"],
    anon: v["memory.stat.anon"],
    oomKill: v["memory.events.oom_kill"],
  };
}

async function openDb(url) {
  const { Client } = require_("pg");
  const client = new Client({ connectionString: url, application_name: "teka-p05b-perf", connectionTimeoutMillis: 3_000, query_timeout: 5_000, options: "-c default_transaction_read_only=on" });
  client.on("error", () => {});
  await client.connect();
  const r = (await client.query("select current_database() as db, public.teka_database_purpose_class() as class")).rows[0];
  need(r.db === DB_NAME && r.class === "fictional_fixture", "database_not_the_synthetic_fixture");
  return client;
}

const dbCounters = async (c) =>
  (await c.query("select xact_commit, xact_rollback, blks_hit, blks_read, tup_returned, tup_fetched, tup_inserted, tup_updated, tup_deleted, temp_bytes from pg_catalog.pg_stat_database where datname = current_database()")).rows[0];
const webConnections = async (c) => (await c.query("select count(*)::int as n from pg_catalog.pg_stat_activity where datname = current_database() and application_name = 'teka-web'")).rows[0].n;

/* ---------------------------------------------------------------- browser */

const classOf = (u) => {
  if (u.origin !== ORIGIN) return "external";
  if (u.pathname.startsWith("/api/v2/pilot/media/")) return "media";
  if (u.pathname.startsWith("/api/v2/pilot/library-media/")) return "libraryMedia";
  if (u.pathname.startsWith("/api/v2/pilot/children/")) return "api";
  if (u.pathname.startsWith("/_next/static/")) return "static";
  if (u.pathname.startsWith("/app/")) return u.search.includes("_rsc") ? "rsc" : "page";
  return "other";
};

const RESOURCE_TYPES = ["document", "stylesheet", "image", "media", "font", "script", "texttrack", "xhr", "fetch", "eventsource", "websocket", "manifest", "other"];
const FAILURE_GROUPS = 40;

/**
 * One failed request as fixed labels. Only two cancellations are recognised, both a same-origin Next RSC GET fetch
 * ended with net::ERR_ABORTED: during the run, after an observed HTTP 200; during the browser context stop, also
 * with no response yet. The label says what was seen, not who cancelled or why. Everything else is a failure.
 */
function describeFailure({ url, method, resourceType, errorText, status, stopping }) {
  const u = new URL(url);
  const code = /^net::(ERR_[A-Z0-9_]{1,60})$/.exec(errorText ?? "")?.[1] ?? "OTHER";
  const type = RESOURCE_TYPES.includes(resourceType) ? resourceType : "other";
  const rscAbort = code === "ERR_ABORTED" && type === "fetch" && method === "GET" && u.origin === ORIGIN && (u.pathname === "/app" || u.pathname.startsWith("/app/")) && u.searchParams.has("_rsc");
  let category = "failure";
  if (rscAbort && stopping && (status === 200 || status === undefined)) category = "rscCancelledAtContextStop";
  else if (rscAbort && status === 200) category = "rscCancelledAfter200";
  return { category, code, type, class: classOf(u), status: status ?? "none" };
}

function failureSelftest() {
  const base = { url: `${ORIGIN}/app/pilote?_rsc=a`, method: "GET", resourceType: "fetch", errorText: "net::ERR_ABORTED", status: 200, stopping: false };
  const cases = [
    [{}, "rscCancelledAfter200"],
    [{ stopping: true }, "rscCancelledAtContextStop"],
    [{ stopping: true, status: undefined }, "rscCancelledAtContextStop"],
    [{ status: undefined }, "failure"],
    [{ status: 500 }, "failure"],
    [{ status: 404, stopping: true }, "failure"],
    [{ errorText: "net::ERR_CONNECTION_RESET" }, "failure"],
    [{ resourceType: "image" }, "failure"],
    [{ resourceType: "script", stopping: true }, "failure"],
    [{ method: "POST" }, "failure"],
    [{ url: `${ORIGIN}/app/pilote` }, "failure"],
    [{ url: `${ORIGIN}/api/v2/pilot/children/x?_rsc=a` }, "failure"],
    [{ url: "http://example.test/app/pilote?_rsc=a" }, "failure"],
  ];
  return cases.flatMap(([change, expected], i) => (describeFailure({ ...base, ...change }).category === expected ? [] : [`failure#${i}`]));
}

/** Identical label sets counted; at most FAILURE_GROUPS groups are listed and the rest are only summed. */
function groupFailures(labels) {
  const groups = new Map();
  for (const l of labels) {
    const key = JSON.stringify(l);
    groups.set(key, { ...l, count: (groups.get(key)?.count ?? 0) + 1 });
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count);
  return { groups: sorted.slice(0, FAILURE_GROUPS), omitted: sorted.slice(FAILURE_GROUPS).reduce((n, g) => n + g.count, 0) };
}

/** `phase.stopping` routes events seen while contexts close into their own list, outside every run statistic. */
function observe(page, statuses, phase) {
  const into = () => (phase.stopping ? phase.stopRecords : phase.records);
  page.on("requestfinished", async (r) => {
    const records = into();
    const res = await r.response().catch(() => null);
    const t = r.timing();
    const size = await r.sizes().catch(() => null);
    records.push({ cls: classOf(new URL(r.url())), method: r.method(), status: res?.status() ?? 0, ms: Math.max(0, t.responseEnd - t.requestStart), bytes: size?.responseBodySize ?? 0 });
  });
  page.on("requestfailed", (r) => {
    const failure = describeFailure({ url: r.url(), method: r.method(), resourceType: r.resourceType(), errorText: r.failure()?.errorText, status: statuses.get(r), stopping: phase.stopping });
    into().push({ cls: failure.class, method: r.method(), status: 0, ms: null, bytes: 0, failure });
  });
}

/** Navigate and wait until the screen is usable and its pictures are decoded. */
async function visit(page, url, ready) {
  const started = performance.now();
  const res = await page.goto(url, { waitUntil: "load", timeout: 60_000 });
  need(res?.status() === 200 && new URL(page.url()).pathname === url, "navigation_refused");
  await page.locator(ready).first().waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 60_000 });
  return performance.now() - started;
}

const percentile = (values, p) => (values.length ? round([...values].sort((a, b) => a - b)[Math.ceil((p / 100) * values.length) - 1]) : null);
const spread = (values) => ({ n: values.length, p50: percentile(values, 50), p95: percentile(values, 95), max: percentile(values, 100) });

async function runSize(browser, fx, size, seconds, db) {
  const phase = { stopping: false, records: [], stopRecords: [] };
  const { records, stopRecords } = phase;
  const statuses = new WeakMap();
  const screens = { home: [], library: [] };
  const errors = {};
  const contexts = [];
  const child = async (n) => {
    const context = await browser.newContext({ baseURL: ORIGIN, viewport: SCENARIO.viewport, locale: "fr-FR", timezoneId: "Africa/Kinshasa", serviceWorkers: "block" });
    contexts.push(context);
    await context.addCookies([{ name: SESSION_COOKIE, value: fx.cookie, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    // From the start, so a warm-up request cancelled during the run still has its observed status.
    page.on("response", (r) => statuses.set(r.request(), r.status()));
    const base = `/app/pilote/${fx.children[n % fx.children.length].id}`;
    return { page, base };
  };
  try {
    const kids = [];
    for (let n = 0; n < size; n++) kids.push(await child(n));
    // Warm-up (not measured): the server compiles nothing, but pools, caches and module loading settle.
    for (let i = 0; i < SCENARIO.warmupVisits; i++) {
      await visit(kids[0].page, kids[0].base, "button.play-btn");
      await visit(kids[0].page, `${kids[0].base}/bibliotheque`, ".act-card");
    }
    for (const k of kids) observe(k.page, statuses, phase);
    const before = await cgroup();
    const dbBefore = await dbCounters(db);
    const memory = [];
    let webMax = 0;
    let sampling = false;
    const timer = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        const [c, w] = await Promise.all([cgroup(), webConnections(db)]);
        memory.push(c.anon);
        webMax = Math.max(webMax, w);
      } catch {
        errors.sample = (errors.sample ?? 0) + 1;
      }
      sampling = false;
    }, 2_000);
    const started = performance.now();
    const deadline = started + seconds * 1000;
    await Promise.all(
      kids.map(async ({ page, base }, n) => {
        await sleep((n * SCENARIO.rampMs) / size);
        while (performance.now() < deadline) {
          for (const [name, url, ready, dwell] of [
            ["home", base, "button.play-btn", SCENARIO.homeDwellMs],
            ["library", `${base}/bibliotheque`, ".act-card", SCENARIO.libraryDwellMs],
          ]) {
            try {
              screens[name].push(await visit(page, url, ready));
            } catch (e) {
              const code = e instanceof Refused ? e.message : "screen_timeout_or_error";
              errors[code] = (errors[code] ?? 0) + 1;
            }
            await sleep(dwell);
          }
        }
      }),
    );
    clearInterval(timer);
    while (sampling) await sleep(50);
    const wall = (performance.now() - started) / 1000;
    const after = await cgroup();
    // PostgreSQL publishes statistics with a delay.
    await sleep(2_000);
    const dbAfter = await dbCounters(db);
    // Close here, after every measurement, so that what the stop itself cancels is seen and kept apart.
    phase.stopping = true;
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    const dynamic = records.filter((r) => ["page", "rsc", "api", "media", "libraryMedia"].includes(r.cls)).length;
    const all = [...records, ...stopRecords];
    const bad = all.filter((r) => r.failure?.category === "failure" || r.status >= 400);
    const failures = all.flatMap((r) => (r.failure ? [r.failure] : []));
    const count = (category) => failures.filter((f) => f.category === category).length;
    const deltas = Object.fromEntries(Object.keys(dbBefore).map((k) => [k, Number(dbAfter[k]) - Number(dbBefore[k])]));
    return {
      activeChildren: size,
      seconds: round(wall),
      requests: records.length,
      dynamicRequests: dynamic,
      requestsPerSecond: round(records.length / wall),
      failedRequests: bad.length,
      httpErrorResponses: all.filter((r) => r.status >= 400).length,
      rscCancelledAfter200: count("rscCancelledAfter200"),
      rscCancelledAtContextStop: count("rscCancelledAtContextStop"),
      requestFailures: groupFailures(failures),
      nonGetRequests: all.filter((r) => r.method !== "GET").length,
      externalRequests: all.filter((r) => r.cls === "external").length,
      screenErrors: errors,
      screenReadyMs: { home: spread(screens.home), library: spread(screens.library) },
      requestMs: Object.fromEntries([...new Set(records.map((r) => r.cls))].sort().map((c) => [c, spread(records.filter((r) => r.cls === c && r.ms !== null).map((r) => r.ms))])),
      bodyBytes: records.reduce((s, r) => s + r.bytes, 0),
      app: {
        cpuSeconds: round((after.usageUsec - before.usageUsec) / 1e6),
        cpuCoresAverage: Math.round((after.usageUsec - before.usageUsec) / 1e4 / wall) / 100,
        throttledPeriodsPercent: after.periods > before.periods ? round((100 * (after.throttled - before.throttled)) / (after.periods - before.periods)) : 0,
        throttledSeconds: round((after.throttledUsec - before.throttledUsec) / 1e6),
        anonMiBMax: memory.length ? round(Math.max(...memory) / 1048576) : null,
        cgroupPeakMiBSinceStart: round(after.peak / 1048576),
        cgroupCurrentMiBEnd: round(after.current / 1048576),
        oomKills: after.oomKill,
      },
      database: { webConnectionsMax: webMax, deltas, blocksPerDynamicRequest: dynamic ? Math.round((deltas.blks_hit + deltas.blks_read) / dynamic) : null, transactionsPerDynamicRequest: dynamic ? round(deltas.xact_commit / dynamic) : null },
    };
  } finally {
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
  }
}

/* ---------------------------------------------------------------- compare */

function compare(a, b) {
  const [x, y] = [a, b].map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  need(JSON.stringify(x.config) === JSON.stringify(y.config), "configurations_differ");
  need(x.result === "completed" && y.result === "completed", "a_run_did_not_complete");
  const pick = (s) => ({
    homeP95: s.screenReadyMs.home.p95,
    libraryP95: s.screenReadyMs.library.p95,
    mediaP95: s.requestMs.media?.p95 ?? null,
    libraryMediaP95: s.requestMs.libraryMedia?.p95 ?? null,
    cpuSecondsPerDynamicRequest: s.dynamicRequests ? Math.round((1000 * s.app.cpuSeconds) / s.dynamicRequests) / 1000 : null,
    anonMiBMax: s.app.anonMiBMax,
    throttledPeriodsPercent: s.app.throttledPeriodsPercent,
    blocksPerDynamicRequest: s.database.blocksPerDynamicRequest,
    requests: s.requests,
  });
  return { baseline: x.build, candidate: y.build, profile: x.config.profile, sizes: x.sizes.map((s, i) => ({ activeChildren: s.activeChildren, baseline: pick(s), candidate: pick(y.sizes[i]) })) };
}

/* ---------------------------------------------------------------- main */

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "--guard-selftest") return selftest();
  if (argv[0] === "--compare") return compare(argv[1], argv[2]);
  const args = parseArgs(argv);
  need(selftest().result === "passed", "guard_selftest_failed");
  const env = loadEnv(args.envFile);
  const fx = loadFixture(args.fixture);
  const mediaRoot = fs.realpathSync(args.mediaRoot);
  need(fs.existsSync(path.join(mediaRoot, "manifest.json")), "media_manifest_missing");
  need(!mediaRoot.includes(":"), "media_root_path");
  const manifestBytes = fs.statSync(path.join(mediaRoot, "manifest.json")).size;
  const config = { profile: args.profile, limits: PROFILES[args.profile], sizes: args.sizes, seconds: args.seconds, scenario: SCENARIO, image: IMAGE, database: DB_NAME, fixtureDay: env.TEKA_V2_PILOT_FIXTURE_DAY, manifestBytes };
  if (!args.execute) return { mode: "plan", config, result: "not_run" };

  need(!process.env.DOCKER_HOST, "docker_host_override_refused");
  need((await docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"])).startsWith("unix://"), "docker_context_not_local");
  const platform = await docker(["image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", IMAGE]).catch(() => {
    throw new Refused("base_image_not_cached");
  });
  need(platform === (process.arch === "arm64" ? "linux/arm64" : "linux/amd64"), "cached_image_wrong_architecture");
  need(!(await docker(["ps", "--all", "--quiet", "--filter", `name=^${CONTAINER}$`])), "container_name_already_in_use");
  need(await portFree(), "port_4392_in_use");

  const outFd = fs.openSync(args.out, "wx", 0o600);
  const report = { label: args.label, startedAt: new Date().toISOString(), platform, config, build: null, sizes: [], result: "failed" };
  let db = null;
  let build = null;
  let browser = null;
  const stop = async () => {
    await removeContainer();
    if (build) fs.rmSync(build.dir, { recursive: true, force: true });
  };
  const interrupted = () => void stop().finally(() => process.exit(130));
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);
  try {
    db = await openDb(env.db.host);
    need((await webConnections(db)) === 0, "another_app_is_using_the_database");
    build = stageBuild(fs.realpathSync(args.buildRoot));
    report.build = { buildId: build.buildId, nativeAddons: build.nativeAddons };
    const { chromium } = require_("@playwright/test");
    browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] });
    for (const size of args.sizes) {
      // A fresh container per size: cold memory, own peak and OOM counters.
      await startContainer(args.profile, env, build.dir, mediaRoot);
      try {
        const r = await runSize(browser, fx, size, args.seconds, db);
        report.sizes.push(r);
        // The app under test must be talking to the database that was just verified.
        need(r.database.webConnectionsMax > 0, "app_not_seen_on_verified_database");
        if (r.app.oomKills > 0) break;
      } catch (e) {
        const state = await docker(["inspect", "--format", "{{.State.OOMKilled}} {{.State.ExitCode}}", CONTAINER]).catch(() => "unknown");
        report.containerState = state;
        throw e;
      } finally {
        await removeContainer();
      }
    }
    const clean = report.sizes.length === args.sizes.length && report.sizes.every((s) => s.failedRequests === 0 && s.nonGetRequests === 0 && s.externalRequests === 0 && s.app.oomKills === 0 && Object.keys(s.screenErrors).length === 0);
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
    process.exitCode = report.result === undefined || ["passed", "not_run", "completed"].includes(report.result) ? 0 : 1;
  })
  .catch((e) => {
    process.stdout.write(`${JSON.stringify({ result: "refused", reason: e instanceof Refused ? e.message : "unexpected_error" })}\n`);
    process.exitCode = 2;
  });
