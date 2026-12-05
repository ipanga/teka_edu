/**
 * Bounded, read-only capacity probe of the LOCAL pilot app on http://localhost:4380 ONLY.
 * Usage, limits and report fields: docs/v2-phase05/capacity-USAGE.md.
 *
 *   node docs/v2-phase05/capacity-probe.mjs --guard-selftest
 *   node docs/v2-phase05/capacity-probe.mjs --fixture /private/path.json              (plan only, no network)
 *   node docs/v2-phase05/capacity-probe.mjs --fixture /private/path.json --execute
 *
 * Without --execute nothing touches the network, the database or other processes. GET only, no sign-in.
 * Output holds counts, timings, byte totals and fixed codes: never the cookie, ids, URLs or error text.
 */
import { execFileSync } from "node:child_process";
import { lookup } from "node:dns/promises";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const ORIGIN = "http://localhost:4380";
const PORT = 4380;
const SESSION_COOKIE = "teka3e.session_token";
const GRADES = ["PS", "MS", "GS"];
const STAGES = [1, 10, 25, 50];
const CLASSES = ["page", "api", "application", "audio", "art"];
const LIMITS = {
  stageSeconds: { def: 30, min: 5, max: 60 },
  timeoutMs: { def: 10_000, min: 1_000, max: 20_000 },
};
const TOTAL_CAP_MS = 6 * 60_000;
const STAGE_MAX_REQUESTS = 6_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const THINK_MS = 250;
const PAUSE_MS = 5_000;
const MEDIA_PER_KIND = 3;
const STATIC_MAX = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Every path the probe may request. Anything else is refused before a socket is opened. */
const ALLOWED = [
  new RegExp(`^/app/pilote(/${ID})?$`),
  new RegExp(`^/api/v2/pilot/children/${ID}(\\?lessonVersionId=${ID})?$`),
  new RegExp(`^/api/v2/pilot/media/[0-9a-f]{64}\\?child=${ID}$`),
  /^\/_next\/static\/[A-Za-z0-9_\-./~[\]%]+$/,
  /^\/media\/[A-Za-z0-9_\-./]+$/,
];

class Refused extends Error {}
function need(ok, code) {
  if (!ok) throw new Refused(code);
}

/** The absolute URL of an allowed path. Refuses other origins, dot segments and any rewriting by the parser. */
function guardUrl(p) {
  need(typeof p === "string" && p.startsWith("/") && !p.startsWith("//") && !p.includes("\\"), "path_shape");
  need(!/\.\.|%2e|%2f|%5c/i.test(p), "path_traversal");
  const url = new URL(p, ORIGIN);
  need(url.origin === ORIGIN && !url.username && !url.password && !url.hash, "path_origin");
  need(url.pathname + url.search === p, "path_rewritten");
  need(ALLOWED.some((re) => re.test(p)), "path_not_allowed");
  return url;
}

function selftest() {
  const id = "00000000-0000-4000-8000-000000000000";
  const accept = ["/app/pilote", `/app/pilote/${id}`, `/api/v2/pilot/children/${id}`, `/api/v2/pilot/media/${"a".repeat(64)}?child=${id}`, "/_next/static/chunks/a-1.js"];
  const refuse = [
    "http://example.com/app/pilote",
    "https://localhost:4380/app/pilote",
    "//example.com/app/pilote",
    "/\\example.com",
    "/_next/static/../../api/v1/me",
    "/_next/static/%2e%2e/x",
    "/api/v1/auth/sign-in/email",
    "/api/v1/me",
    "/app/pilote?x=1",
    "/app/compte",
    `/api/v2/pilot/children/${id}#x`,
    "",
  ];
  const passes = (p) => {
    try {
      guardUrl(p);
      return true;
    } catch {
      return false;
    }
  };
  const wrong = [...accept.map((p, i) => (passes(p) ? null : `accept#${i}`)), ...refuse.map((p, i) => (passes(p) ? `refuse#${i}` : null))].filter(Boolean);
  return { mode: "guard-selftest", accepted: accept.length, refused: refuse.length, wrong, result: wrong.length === 0 ? "passed" : "failed" };
}

/* ------------------------------------------------------------------ arguments and private files */

function parseArgs(argv) {
  const a = { stages: STAGES, stageSeconds: LIMITS.stageSeconds.def, timeoutMs: LIMITS.timeoutMs.def, execute: false, selftest: false };
  const int = (v, { min, max }) => {
    const n = Number(v);
    need(Number.isInteger(n) && n >= min && n <= max, "argument_out_of_bounds");
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--execute") a.execute = true;
    else if (k === "--guard-selftest") a.selftest = true;
    else {
      const v = argv[++i];
      need(v !== undefined, "argument_missing_value");
      if (k === "--fixture") a.fixture = v;
      else if (k === "--pg-url-file") a.pgUrlFile = v;
      else if (k === "--out") a.out = v;
      else if (k === "--stage-seconds") a.stageSeconds = int(v, LIMITS.stageSeconds);
      else if (k === "--timeout-ms") a.timeoutMs = int(v, LIMITS.timeoutMs);
      else if (k === "--stages") {
        a.stages = v.split(",").map(Number);
        need(a.stages.every((n, j) => STAGES.includes(n) && (j === 0 || n > a.stages[j - 1])), "stages_must_be_ascending_subset");
      } else throw new Refused("argument_unknown");
    }
  }
  return a;
}

/** A regular, owner-only file outside the repository. */
function privateFile(file) {
  const repo = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
  let real;
  let st;
  try {
    real = fs.realpathSync(file);
    st = fs.statSync(real);
  } catch {
    throw new Refused("private_file_unreadable");
  }
  const rel = path.relative(repo, real);
  need(rel.startsWith("..") || path.isAbsolute(rel), "private_file_inside_repository");
  need(st.isFile() && (st.mode & 0o077) === 0 && st.size <= 64 * 1024, "private_file_mode_or_size");
  return fs.readFileSync(real, "utf8");
}

/** { cookie, children: [{ grade, id }] }. email / password of a shared fixture file are never read further. */
function loadFixture(file) {
  let fx;
  try {
    fx = JSON.parse(privateFile(file));
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused("fixture_not_json");
  }
  need(typeof fx?.cookie === "string" && fx.cookie !== "", "fixture_needs_cookie");
  const text = fx.cookie.trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const cookie = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  need(/^[A-Za-z0-9._~%+/=-]{16,512}$/.test(cookie), "fixture_cookie_format");
  const children = GRADES.map((grade) => {
    const own = (Array.isArray(fx.children) ? fx.children : []).filter((c) => c?.grade === grade);
    need(own.length === 1 && UUID.test(own[0].id), "fixture_needs_one_child_per_grade");
    return { grade, id: own[0].id.toLowerCase() };
  });
  return { cookie, children };
}

/** A loopback, disposable database URL without query or fragment. */
function loadPgUrl(file) {
  const value = privateFile(file).trim();
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Refused("pg_url_invalid");
  }
  need(["postgres:", "postgresql:"].includes(url.protocol), "pg_protocol");
  need(!/[?#\s]/.test(value), "pg_query_or_space");
  need(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "pg_not_loopback");
  need(/^\/teka_(test|e2e)_[a-z0-9_]{6,48}$/.test(url.pathname), "pg_not_disposable");
  return value;
}

/* ------------------------------------------------------------------ HTTP (GET only) */

const loopback = (a) => a === "::1" || a === "::ffff:127.0.0.1" || /^127\./.test(a);

async function assertLoopback() {
  need(!process.env.NODE_USE_ENV_PROXY, "env_proxy_enabled");
  const found = await lookup("localhost", { all: true });
  need(found.length > 0 && found.every((f) => loopback(f.address)), "localhost_not_loopback");
}

/** One GET. Redirects are never followed. Resolves a record; never rejects after the guard. */
function get(ctx, p, { etag, keep = false } = {}) {
  const url = guardUrl(p);
  const headers = { Cookie: `${SESSION_COOKIE}=${ctx.cookie}`, "Accept-Encoding": "gzip", "User-Agent": "teka-capacity-probe" };
  if (etag) headers["If-None-Match"] = etag;
  const started = performance.now();
  return new Promise((resolve) => {
    let done = false;
    let bytes = 0;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ms: performance.now() - started, bytes, ...r });
    };
    const req = http.request(url, { method: "GET", agent: ctx.agent, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => {
        bytes += c.length;
        if (bytes > MAX_BODY_BYTES) {
          finish({ status: res.statusCode, error: "body_too_large" });
          req.destroy();
        } else if (keep) chunks.push(c);
      });
      res.on("error", () => finish({ status: res.statusCode, error: "response_error" }));
      res.on("end", () => {
        let body;
        try {
          if (keep) {
            const raw = Buffer.concat(chunks);
            body = res.headers["content-encoding"] === "gzip" ? gunzipSync(raw, { maxOutputLength: MAX_BODY_BYTES }) : raw;
          }
        } catch {
          return finish({ status: res.statusCode, error: "decode_error" });
        }
        finish({ status: res.statusCode, headers: res.headers, body });
      });
    });
    const timer = setTimeout(() => {
      finish({ error: "timeout" });
      req.destroy();
    }, ctx.timeoutMs);
    req.on("error", () => finish({ error: "socket" }));
    req.end();
  });
}

/* ------------------------------------------------------------------ discovery (sequential, once) */

async function okGet(ctx, p, code) {
  const r = await get(ctx, p, { keep: true });
  // Any refusal of the stored session stops the run: there is no sign-in and no retry.
  need(!r.error && r.status === 200, `${code}_${r.error ?? r.status}`);
  return r;
}

async function discover(ctx, children) {
  const targets = [];
  const statics = new Set();
  const collect = (html) => {
    for (const m of html.matchAll(/(?:src|href)="(\/(?:_next\/static|media)\/[^"?#]+)"/g)) {
      try {
        guardUrl(m[1]);
        if (statics.size < STATIC_MAX) statics.add(m[1]);
      } catch {
        // Not an allowed path: never requested.
      }
    }
  };
  collect((await okGet(ctx, "/app/pilote", "chooser")).body.toString("utf8"));
  for (const { grade, id } of children) {
    const page = `/app/pilote/${id}`;
    collect((await okGet(ctx, page, `page_${grade}`)).body.toString("utf8"));
    const api = `/api/v2/pilot/children/${id}`;
    const view = JSON.parse((await okGet(ctx, api, `view_${grade}`)).body);
    const plan = view?.plans?.[0];
    need(view?.enabled === true && plan?.gradeCode === grade && UUID.test(plan.lessonVersionId), `no_plan_${grade}`);
    const sessionPath = `${api}?lessonVersionId=${plan.lessonVersionId}`;
    const { session } = JSON.parse((await okGet(ctx, sessionPath, `session_${grade}`)).body);
    const pick = (kind) => Object.values(session?.media?.[kind] ?? {}).slice(0, MEDIA_PER_KIND).map((a) => a.src);
    const audio = pick("audio");
    const art = pick("illustrations");
    need(audio.length > 0 && art.length > 0, `no_media_${grade}`);
    [...audio, ...art].forEach(guardUrl);
    targets.push({ grade, requests: [["page", page], ["api", api], ["api", sessionPath], ...audio.map((p) => ["audio", p]), ...art.map((p) => ["art", p])] });
  }
  const shared = [...statics].map((p) => [/\.(js|css|woff2?)$/.test(p) ? "application" : "art", p]);
  return { targets, shared };
}

/** First GET of each distinct asset, then a conditional GET when it carried an ETag or Last-Modified. */
async function cacheSurvey(ctx, { targets, shared }) {
  const seen = new Map();
  for (const [cls, p] of [...shared, ...targets.flatMap((t) => t.requests)]) {
    const first = await get(ctx, p);
    need(!first.error && first.status === 200, `survey_${cls}_${first.error ?? first.status}`);
    const h = first.headers;
    const row = seen.get(cls) ?? { assets: 0, bytes: 0, cacheControl: {}, encoding: {}, withEtag: 0, conditional: {}, conditionalBytes: 0 };
    row.assets += 1;
    row.bytes += first.bytes;
    const cc = String(h["cache-control"] ?? "none").slice(0, 120);
    row.cacheControl[cc] = (row.cacheControl[cc] ?? 0) + 1;
    const enc = String(h["content-encoding"] ?? "identity").slice(0, 20);
    row.encoding[enc] = (row.encoding[enc] ?? 0) + 1;
    if (h.etag) {
      row.withEtag += 1;
      const again = await get(ctx, p, { etag: h.etag });
      const key = again.error ?? String(again.status);
      row.conditional[key] = (row.conditional[key] ?? 0) + 1;
      row.conditionalBytes += again.bytes;
    }
    seen.set(cls, row);
  }
  return Object.fromEntries(seen);
}

/* ------------------------------------------------------------------ server process and database samples */

/** Process tree of whatever listens on the probe port. */
function listenerPids() {
  try {
    return execFileSync("lsof", ["-nP", `-iTCP:${PORT}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" }).split(/\s+/).filter(Boolean).map(Number);
  } catch {
    return [];
  }
}

function cpuSeconds(text) {
  const [days, clock] = text.includes("-") ? text.split("-") : ["0", text];
  return Number(days) * 86_400 + clock.split(":").reduce((s, v) => s * 60 + Number(v), 0);
}

function processSample(roots) {
  try {
    const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,time="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((l) => l.trim().split(/\s+/));
    const tree = new Set(roots);
    for (let grew = true; grew; ) {
      grew = false;
      for (const [pid, ppid] of rows) {
        // The probe itself is never counted.
        if (tree.has(Number(ppid)) && !tree.has(Number(pid)) && Number(pid) !== process.pid) {
          tree.add(Number(pid));
          grew = true;
        }
      }
    }
    const cpu = new Map();
    let rssKiB = 0;
    for (const [pid, , rss, time] of rows) {
      if (!tree.has(Number(pid))) continue;
      rssKiB += Number(rss);
      cpu.set(pid, cpuSeconds(time));
    }
    return cpu.size ? { at: performance.now(), rssKiB, cpu } : null;
  } catch {
    return null;
  }
}

async function openPg(url) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({
    connectionString: url,
    application_name: "teka-capacity-probe",
    connectionTimeoutMillis: 3_000,
    query_timeout: 3_000,
    options: "-c default_transaction_read_only=on -c statement_timeout=2000",
  });
  client.on("error", () => {});
  await client.connect();
  return client;
}

const PG_CONNECTIONS = `
  select count(*)::int as total,
         count(*) filter (where application_name = 'teka-web')::int as web,
         count(*) filter (where application_name = 'teka-web' and state = 'active')::int as web_active,
         count(*) filter (where application_name = 'teka-web' and state is not null)::int as web_state_visible
    from pg_catalog.pg_stat_activity
   where datname = current_database() and pid <> pg_backend_pid()`;

async function databaseBytes(client) {
  if (!client) return null;
  try {
    return Number((await client.query("select pg_database_size(current_database()) as b")).rows[0].b);
  } catch {
    return null;
  }
}

/* Database resource use (Phase05, local, read-only). Numeric aggregates only. */

const PG_DATABASE_STATS = `
  select blks_hit, blks_read, temp_bytes, xact_commit, xact_rollback, tup_returned, tup_fetched,
         coalesce(extract(epoch from stats_reset), 0) as stats_reset
    from pg_catalog.pg_stat_database
   where datname = current_database()`;

const PG_BACKENDS = `
  select pid from pg_catalog.pg_stat_activity
   where datname = current_database() and application_name = 'teka-web' and pid <> pg_backend_pid()`;

const PG_NOTES = [
  "postgresDatabaseDeltas: database-wide counter increases, including the probe's own queries, other clients and maintenance; published with a delay, so stage boundaries are approximate.",
  "blks_read counts reads into shared buffers; the operating system cache may serve them without disk access.",
  "postgresBackends: once-per-second snapshots of local teka-web backends; CPU is approximate and misses short-lived work, the postmaster and background processes.",
  "rssSum counts shared pages once per backend that touched them; it is not PostgreSQL memory use.",
  "Probe, app and database share one host; other activity affects the figures. No per-host or production capacity claim.",
];

async function databaseStats(client) {
  if (!client) return null;
  try {
    return (await client.query(PG_DATABASE_STATS)).rows[0] ?? null;
  } catch {
    return null;
  }
}

/** Counter increase over a stage; not measured when a sample is missing or the counters were reset. */
function databaseDeltas(before, after) {
  if (!before || !after || Number(before.stats_reset) !== Number(after.stats_reset)) return "not_measured";
  const keys = Object.keys(before).filter((k) => k !== "stats_reset");
  return Object.fromEntries(
    keys.map((k) => {
      const d = Number(after[k]) - Number(before[k]);
      return [k, Number.isFinite(d) && d >= 0 ? d : null];
    }),
  );
}

/** Those pids that are PostgreSQL processes on this host. A server in a container or VM reports pids of another namespace. */
function localPostgresPids(pids) {
  if (!pids.length) return [];
  try {
    return execFileSync("ps", ["-o", "pid=,command=", "-p", pids.join(",")], { encoding: "utf8" })
      .split("\n")
      .map((l) => l.trim().match(/^(\d+)\s+(?:\S*\/)?postgres(?::|\s|$)/))
      .filter(Boolean)
      .map((m) => Number(m[1]));
  } catch {
    return [];
  }
}

/** CPU seconds between consecutive samples, counting only processes present in both. */
function cpuBetween(samples) {
  let cpu = 0;
  for (let i = 1; i < samples.length; i++) {
    const [a, b] = [samples[i - 1], samples[i]];
    if (a && b) for (const [pid, t] of b.cpu) if (a.cpu.has(pid)) cpu += Math.max(0, t - a.cpu.get(pid));
  }
  return cpu;
}

function startSampler(client) {
  const roots = listenerPids();
  // backends keeps one entry per tick (null when none was visible), so CPU is never summed across a gap.
  const out = { process: [], pg: [], pgErrors: 0, backends: [], backendErrors: 0 };
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const p = roots.length ? processSample(roots) : null;
      if (p) out.process.push(p);
      if (client) out.pg.push((await client.query(PG_CONNECTIONS)).rows[0]);
    } catch {
      out.pgErrors += 1;
    }
    try {
      if (client) {
        const pids = localPostgresPids((await client.query(PG_BACKENDS)).rows.map((r) => Number(r.pid)));
        const b = pids.length ? processSample(pids) : null;
        out.backends.push(b && { ...b, count: pids.length });
      }
    } catch {
      out.backendErrors += 1;
    } finally {
      busy = false;
    }
  };
  void tick();
  const timer = setInterval(tick, 1_000);
  return async () => {
    clearInterval(timer);
    while (busy) await sleep(50);
    await tick();
    const s = out.process;
    const cpu = cpuBetween(s);
    const b = out.backends.filter(Boolean);
    const wall = s.length > 1 ? (s.at(-1).at - s[0].at) / 1000 : 0;
    const max = (k) => (out.pg.length ? Math.max(...out.pg.map((r) => r[k])) : null);
    return {
      server: s.length
        ? { samples: s.length, cpuSeconds: round(cpu), cpuPercentOfOneCore: wall ? round((100 * cpu) / wall) : null, rssMiBMax: round(Math.max(...s.map((x) => x.rssKiB)) / 1024), rssMiBLast: round(s.at(-1).rssKiB / 1024) }
        : "not_measured",
      postgres: out.pg.length ? { samples: out.pg.length, errors: out.pgErrors, totalMax: max("total"), webMax: max("web"), webActiveMax: max("web_active"), webStateVisibleMax: max("web_state_visible") } : "not_measured",
      postgresBackends: b.length
        ? { samples: b.length, errors: out.backendErrors, countMax: Math.max(...b.map((x) => x.count)), cpuSecondsApprox: round(cpuBetween(out.backends)), rssSumMiBMax: round(Math.max(...b.map((x) => x.rssKiB)) / 1024), rssSumMiBLast: round(b.at(-1).rssKiB / 1024) }
        : "not_measured",
    };
  };
}

/* ------------------------------------------------------------------ load */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n) => Math.round(n * 10) / 10;

/** Nearest-rank percentile of an ascending array. */
const percentile = (sorted, p) => (sorted.length ? round(sorted[Math.ceil((p / 100) * sorted.length) - 1]) : null);

function summarise(records) {
  const times = records.map((r) => r.ms).sort((a, b) => a - b);
  const errors = {};
  for (const r of records) if (r.code) errors[r.code] = (errors[r.code] ?? 0) + 1;
  return { requests: records.length, errors, p50Ms: percentile(times, 50), p95Ms: percentile(times, 95), maxMs: times.length ? round(times.at(-1)) : null, bytes: records.reduce((s, r) => s + r.bytes, 0) };
}

async function runStage(base, plan, users, seconds, client, hardStop) {
  const records = [];
  let issued = 0;
  let failed = 0;
  let streak = 0;
  let stop = null;
  let iterations = 0;
  const statsBefore = await databaseStats(client);
  const stopSampling = startSampler(client);
  const started = performance.now();
  const deadline = Math.min(started + seconds * 1000, hardStop);
  const user = async (n) => {
    const ctx = { ...base, agent: new http.Agent({ keepAlive: true, maxSockets: 6 }) };
    const target = plan.targets[n % plan.targets.length];
    const one = async ([cls, p]) => {
      if (stop || performance.now() >= deadline) return;
      if (issued >= STAGE_MAX_REQUESTS) {
        stop = "request_cap";
        return;
      }
      issued += 1;
      const r = await get(ctx, p);
      const code = r.error ?? (r.status === 200 ? null : `http_${r.status}`);
      records.push({ cls, grade: target.grade, ms: r.ms, bytes: r.bytes, code });
      if (!code) {
        streak = 0;
        return;
      }
      failed += 1;
      streak += 1;
      if ([401, 403, 429].includes(r.status)) stop = `stopped_http_${r.status}`;
      else if (streak >= 5) stop = "stopped_consecutive_errors";
      else if (records.length >= 20 && failed / records.length > 0.1) stop = "stopped_error_rate";
    };
    await sleep((n * 2000) / users);
    while (!stop && performance.now() < deadline) {
      // Cold-cache visit: page, then the API reads, then assets six at a time.
      const [page, ...rest] = target.requests;
      await one(page);
      for (const r of rest.filter(([c]) => c === "api")) await one(r);
      const queue = [...plan.shared, ...rest.filter(([c]) => c !== "api")];
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          for (let next = queue.shift(); next; next = queue.shift()) await one(next);
        }),
      );
      if (!stop && performance.now() < deadline) iterations += 1;
      await sleep(THINK_MS);
    }
    ctx.agent.destroy();
  };
  await Promise.all(Array.from({ length: users }, (_, n) => user(n)));
  const elapsed = (performance.now() - started) / 1000;
  const group = (key, values) => Object.fromEntries(values.map((v) => [v, summarise(records.filter((r) => r[key] === v))]));
  const sampled = await stopSampling();
  const postgresDatabaseDeltas = databaseDeltas(statsBefore, await databaseStats(client));
  return {
    users,
    seconds: round(elapsed),
    stop,
    completedVisits: iterations,
    requestsPerSecond: round(records.length / elapsed),
    all: summarise(records),
    byClass: group("cls", CLASSES),
    byGrade: group("grade", GRADES),
    ...sampled,
    postgresDatabaseDeltas,
  };
}

/* ------------------------------------------------------------------ main */

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.selftest) return selftest();
  need(args.fixture, "fixture_argument_required");
  need(selftest().result === "passed", "guard_selftest_failed");
  const fx = loadFixture(args.fixture);
  const pgUrl = args.pgUrlFile ? loadPgUrl(args.pgUrlFile) : null;
  const config = { origin: ORIGIN, stages: args.stages, stageSeconds: args.stageSeconds, timeoutMs: args.timeoutMs, totalCapMs: TOTAL_CAP_MS, stageMaxRequests: STAGE_MAX_REQUESTS, thinkMs: THINK_MS, households: 1, pgSampling: pgUrl !== null };
  if (!args.execute) return { mode: "plan", config, result: "not_run" };

  await assertLoopback();
  // Reserve the report file first, so a bad --out never wastes a run; an existing file is never replaced.
  let outFd = null;
  if (args.out) {
    try {
      outFd = fs.openSync(args.out, "wx", 0o600);
    } catch {
      throw new Refused("out_exists_or_unwritable");
    }
  }
  const hardStop = performance.now() + TOTAL_CAP_MS;
  const watchdog = setTimeout(() => {
    process.stdout.write('{"result":"failed","reason":"total_cap"}\n');
    process.exit(1);
  }, TOTAL_CAP_MS + 30_000);
  const report = { mode: "execute", startedAt: new Date().toISOString(), node: process.version, platform: process.platform, config, stages: [], result: "failed" };
  const base = { cookie: fx.cookie, timeoutMs: args.timeoutMs, agent: new http.Agent({ keepAlive: true, maxSockets: 1 }) };
  let client = null;
  try {
    need(listenerPids().length > 0, "no_visible_listener_on_4380");
    if (pgUrl) {
      try {
        client = await openPg(pgUrl);
      } catch {
        throw new Refused("pg_connect_failed");
      }
    }
    const plan = await discover(base, fx.children);
    if (client) report.postgresResourceNotes = PG_NOTES;
    report.databaseBytesBefore = await databaseBytes(client);
    report.cache = await cacheSurvey(base, plan);
    report.assetsPerVisit = Object.fromEntries(plan.targets.map((t) => [t.grade, t.requests.length + plan.shared.length]));
    for (const users of args.stages) {
      if (performance.now() + args.stageSeconds * 1000 > hardStop) break;
      const stage = await runStage(base, plan, users, args.stageSeconds, client, hardStop);
      report.stages.push(stage);
      if (stage.stop) break;
      await sleep(PAUSE_MS);
    }
    report.databaseBytesAfter = await databaseBytes(client);
    const complete = report.stages.length === args.stages.length && report.stages.every((s) => !s.stop && Object.keys(s.all.errors).length === 0);
    report.result = complete ? "completed_without_errors" : "failed";
  } catch (e) {
    report.reason = e instanceof Refused ? e.message : "unexpected_error";
  } finally {
    clearTimeout(watchdog);
    base.agent.destroy();
    await client?.end().catch(() => {});
  }
  if (outFd !== null) {
    fs.writeFileSync(outFd, `${JSON.stringify(report, null, 2)}\n`);
    fs.closeSync(outFd);
  }
  return report;
}

main()
  .then((report) => {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = ["passed", "not_run", "completed_without_errors"].includes(report.result) ? 0 : 1;
  })
  .catch((e) => {
    // Only fixed codes are printed.
    process.stdout.write(`${JSON.stringify({ result: "refused", reason: e instanceof Refused ? e.message : "unexpected_error" })}\n`);
    process.exitCode = 2;
  });
