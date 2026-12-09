/**
 * Representative probe of one Batch 3 fixture day in the INSTALLED stock Firefox, over WebDriver BiDi.
 * For machines where Playwright's bundled Firefox fails before navigation. Installs nothing.
 *
 *   node docs/v2-phase05/native-firefox.mjs DAY FIXTURE.json OUTDIR [PORT]      (cwd: repo root)
 *
 * DAY      2026-09-16 | 2026-09-17 | 2026-09-21 (the app must already serve it)
 * FIXTURE  private JSON outside the repository, chmod 600: { cookie, children: [{ grade, id }] },
 *          fictional disposable accounts only. The probe PLAYS each lesson, so it writes runs.
 *          Only the session cookie is used: no sign-in, email and password are never read.
 * OUTDIR   outside the repository; receives <DAY>-b3-native-firefox.json
 * PORT     app port on http://localhost, default 4369. Pass another only for a candidate app.
 *
 * TEKA_V2_FIREFOX overrides the Firefox executable path.
 *
 * TEKA_V2_PROBE_MONTH=november (Phase 06-B, 2026-12-07): probes a November 2026 day instead (any day of
 * docs/v2-november/COVERAGE.tsv, its batch from that matrix, content/v2/november/<day>/<grade>.json, lesson key
 * "pilot.november.<lessonId>"); OUTDIR receives <DAY>-b<batch>-native-firefox.json. Unset: exactly the September
 * behaviour above. TEKA_V2_PROBE_MONTH=january (Phase 06-C) likewise with docs/v2-january/COVERAGE.tsv, days 2027-01-DD,
 * content/v2/january, "pilot.january.<lessonId>".
 *
 * Not covered, unlike probe-batch-day.cjs: axe, screenshots, media hashes and decoding, audio, touch.
 * The report is NOT read by browser-coverage.cjs and does not stand for the "firefox" engine there.
 * Error text from the browser or app is never printed.
 */
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync, statSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { isAbsolute, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const MONTH = process.env.TEKA_V2_PROBE_MONTH ?? "september";
if (!["september", "november", "january"].includes(MONTH)) throw new Error("TEKA_V2_PROBE_MONTH must be unset, november or january");
const MATRIX_MONTH = MONTH === "november" || MONTH === "january";
const COVERAGE = MATRIX_MONTH ? `docs/v2-${MONTH}/COVERAGE.tsv` : "docs/v2-phase04/SEPTEMBER-COVERAGE.tsv";
const coverageRows = () => {
  const lines = readFileSync(COVERAGE, "utf8").trim().split(/\r?\n/);
  const names = lines.shift().split("\t");
  return lines.map((l) => Object.fromEntries(l.split("\t").map((v, i) => [names[i], v])));
};
const DAYS = MATRIX_MONTH ? [...new Set(coverageRows().map((r) => r.date))] : ["2026-09-16", "2026-09-17", "2026-09-21"];
const GRADES = ["PS", "MS", "GS"];
const BATCH = MATRIX_MONTH ? (coverageRows().find((r) => r.date === process.argv[2])?.batch ?? "x") : "3";
const SESSION_COOKIE = "teka3e.session_token";
const EXE = process.env.TEKA_V2_FIREFOX ?? "/Applications/Firefox.app/Contents/MacOS/firefox";

const [day, fixtureFile, outDir, portArg = "4369"] = process.argv.slice(2);
const report = { engine: "native-firefox-bidi", day, batch: BATCH, result: "failed", step: "arguments", grades: {}, kindsPlayed: [], failures: [] };
const kindsPlayed = new Set();
if (MONTH !== "september") report.month = MONTH;

/** The only errors whose text is reported: our own fixed messages. */
class CheckFailed extends Error {}
const check = (ok, what) => {
  if (!ok) throw new CheckFailed(what);
};
const fail = (grade, error) =>
  report.failures.push({ grade, step: report.step, reason: error instanceof CheckFailed ? error.message : "unexpected error" });
const outsideRepo = (path) => {
  const rel = relative(realpathSync(process.cwd()), realpathSync(path));
  return rel.startsWith("..") || isAbsolute(rel);
};
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function loadInputs() {
  check(DAYS.includes(day) && Boolean(fixtureFile && outDir), "usage: DAY FIXTURE.json OUTDIR [PORT]");
  const port = Number(portArg);
  // 4366 is the accepted app: this probe writes runs and must never reach it.
  check(/^\d{4,5}$/.test(portArg) && port >= 1024 && port <= 65535 && port !== 4366, "refused app port");

  check(outsideRepo(fixtureFile), "fixture must be outside the repository");
  check((statSync(fixtureFile).mode & 0o077) === 0, "fixture must be chmod 600");
  const fx = readJson(fixtureFile);
  const text = typeof fx.cookie === "string" ? fx.cookie.trim() : "";
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const cookie = (at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1) : text).split(";")[0];
  check(/^[^\s;,"=][^\s;,"]*$/.test(cookie), "fixture needs the session cookie");
  const children = GRADES.map((grade) => {
    const own = (fx.children ?? []).filter((c) => c.grade === grade);
    check(own.length === 1 && /^[0-9a-f-]{36}$/i.test(own[0].id), `fixture needs exactly one ${grade} child`);
    return { grade, id: own[0].id.toLowerCase() };
  });

  const rows = coverageRows();
  const expected = Object.fromEntries(
    GRADES.map((grade) => {
      const own = rows.filter((r) => r.date === day && r.batch === BATCH && r.grade === grade);
      check(own.length === 1, `matrix needs exactly one ${grade} row`);
      const candidate = readJson(`content/v2/${MONTH}/${day}/${grade}.json`);
      const { lesson } = candidate.fixture;
      check(lesson.titleFr === own[0].title, `${grade} matrix and candidate titles agree`);
      return [grade, { lessonId: `pilot.${MONTH}.${candidate.lessonId}`, lesson }];
    }),
  );

  mkdirSync(outDir, { recursive: true });
  check(outsideRepo(outDir), "OUTDIR must be outside the repository");
  return { origin: `http://localhost:${port}`, cookie, children, expected };
}

/* ------------------------------------------------------------------ Firefox and BiDi */

let firefox;
let profile;
let ws;
let commandId = 0;
const pending = new Map();

function bidi(method, params = {}) {
  return new Promise((res, rej) => {
    const id = ++commandId;
    const timer = setTimeout(() => {
      pending.delete(id);
      rej(new CheckFailed(`${method} timed out`));
    }, 30_000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      if (msg.type === "error") rej(new CheckFailed(`${method} refused`));
      else res(msg.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function freePort() {
  const server = createServer();
  await new Promise((res, rej) => {
    server.once("error", rej);
    server.listen(0, "127.0.0.1", res);
  });
  const { port } = server.address();
  await new Promise((res) => server.close(res));
  return port;
}

async function launch() {
  report.step = "launch";
  report.browserVersion = execFileSync(EXE, ["--version"], { encoding: "utf8" }).trim();
  profile = mkdtempSync(join(resolve(outDir), "ff-profile-"));
  // Scratch profile only. The dead proxy stops every non-loopback request (Firefox never proxies localhost).
  const prefs = {
    "accessibility.tabfocus": 7,
    "network.proxy.type": 1,
    "network.proxy.http": "127.0.0.1",
    "network.proxy.http_port": 9,
    "network.proxy.ssl": "127.0.0.1",
    "network.proxy.ssl_port": 9,
    "app.update.disabledForTesting": true,
    "datareporting.policy.dataSubmissionEnabled": false,
    "toolkit.telemetry.reportingpolicy.firstRun": false,
    "browser.shell.checkDefaultBrowser": false,
    "dom.serviceWorkers.enabled": false,
  };
  writeFileSync(join(profile, "user.js"), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(""));
  const port = await freePort();
  firefox = spawn(EXE, ["-headless", "-no-remote", "-profile", profile, "--remote-debugging-port", String(port), "-width", "768", "-height", "1024"], { stdio: "ignore" });
  firefox.on("error", () => {});

  for (let i = 0; i < 60 && !ws; i += 1) {
    await sleep(300);
    check(firefox.exitCode === null, "Firefox exited before binding");
    const socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
    const open = await new Promise((res) => {
      socket.onopen = () => res(true);
      socket.onerror = () => res(false);
    });
    if (open) ws = socket;
  }
  check(Boolean(ws), "native remote agent did not bind");

  // The listener must be our own process, on loopback only.
  let listeners = [];
  try {
    listeners = execFileSync("/usr/sbin/lsof", ["-nP", "-a", "-p", String(firefox.pid), `-iTCP:${port}`, "-sTCP:LISTEN", "-Fn"], { encoding: "utf8" })
      .split("\n")
      .filter((l) => l.startsWith("n"));
  } catch {
    // No listener of our PID: refused below.
  }
  check(listeners.length > 0 && listeners.every((l) => l.startsWith("n127.0.0.1:") || l.startsWith("n[::1]:")), "remote agent is not our loopback listener");

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  };
  await bidi("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: false } } });
}

async function shutdown() {
  if (ws) {
    await bidi("session.end").catch(() => null);
    ws.close();
    ws = undefined;
  }
  if (firefox && firefox.exitCode === null && firefox.signalCode === null) {
    const gone = new Promise((res) => firefox.once("exit", res));
    firefox.kill("SIGTERM");
    const force = setTimeout(() => firefox.kill("SIGKILL"), 5_000);
    await gone;
    clearTimeout(force);
  }
  // The profile holds the session cookie.
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/* ------------------------------------------------------------------ page helpers */

let context;

async function evaluate(expression) {
  const r = await bidi("script.evaluate", { expression, target: { context }, awaitPromise: true, resultOwnership: "none" });
  check(r.type !== "exception", "page script failed");
  return r.result.value;
}
const value = async (expression) => JSON.parse(await evaluate(`(async()=>JSON.stringify((${expression}) ?? null))()`));

async function until(expression, what) {
  const stop = Date.now() + 30_000;
  while (Date.now() < stop) {
    // A navigation can destroy the script realm between two polls.
    if (await evaluate(`Boolean(${expression})`).catch(() => false)) return;
    await sleep(125);
  }
  throw new CheckFailed(`waited for ${what}`);
}

async function click(element, what) {
  const usable = `((e)=>e&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&e.getClientRects().length?e:null)(${element})`;
  await until(usable, what);
  const point = await value(`(()=>{const e=${usable};e.scrollIntoView({block:'center',inline:'nearest'});const b=e.getBoundingClientRect();return{x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}})()`);
  await bidi("input.performActions", {
    context,
    actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", ...point }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }],
  });
}

const q = JSON.stringify;
const first = (selector) => `document.querySelector(${q(selector)})`;
const all = (selector) => `Array.from(document.querySelectorAll(${q(selector)}))`;
/** Text compared without any white space, tolerant of the narrow no-break spaces of French copy. */
const squash = (text) => text.replace(/\s+/g, "");
const same = (js, text) => `(${js}??'').replace(/\\s+/g,'')===${q(squash(text))}`;
const named = (selector, name) => `${all(selector)}.find(b=>b.getClientRects().length&&${same("(b.getAttribute('aria-label')||b.textContent)", name)})`;
const stageButton = (name) => named(".step--choice button", name);
const withText = (selector, text) => `${all(`.step--choice ${selector}`)}.find(b=>Array.from(b.querySelectorAll('*')).some(n=>${same("n.textContent", text)}))`;
const heading = (text) => `${all("h1,h2,h3")}.some(h=>${same("h.textContent", text)})`;

/** Records the answers of the app's own pilot writes, from before any page script runs. */
const RECORDER = `() => {
  const real = window.fetch.bind(window);
  window.__tekaWrites = [];
  window.fetch = async (input, init) => {
    const res = await real(input, init);
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input), location.href);
    if ((init?.method ?? input?.method) === "POST" && url.pathname.startsWith("/api/v2/pilot/children/")) {
      const body = await res.clone().json().catch(() => null);
      window.__tekaWrites.push({ status: res.status, body });
    }
    return res;
  };
}`;

/** Clicks one control and returns the stored answer of the resulting write. */
async function write(element, what) {
  const seen = await value("window.__tekaWrites.length");
  await click(element, what);
  await until(`window.__tekaWrites.length>${Number(seen)}`, `write after ${what}`);
  const res = await value(`window.__tekaWrites[${Number(seen)}]`);
  check(res.status >= 200 && res.status < 300, `pilot write answered ${Number(res.status)}`);
  return res.body;
}

async function apiGet(url) {
  const r = await value(`await fetch(${q(url)},{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'}}).then(async r=>({status:r.status,body:r.ok?await r.json():null}))`);
  check(r.status === 200, `pilot GET answered ${Number(r.status)}`);
  return r.body;
}

/* ------------------------------------------------------------------ checks and play */

/** The served day, title, lesson key and kinds must be the candidate's, before anything is written. */
async function verify(child, expected) {
  report.step = "view";
  const base = `/api/v2/pilot/children/${child.id}`;
  const view = await apiGet(base);
  check(view.enabled === true && view.access.canWrite === true, "pilot enabled and writable");
  check(view.date.day === day && view.plans.length === 1, "one planned slot on the requested day");
  const [plan] = view.plans;
  check(plan.gradeCode === child.grade && plan.date === day && plan.titleFr === expected.lesson.titleFr, "slot grade, date and title");
  report.step = "session";
  const { session } = await apiGet(`${base}?lessonVersionId=${encodeURIComponent(plan.lessonVersionId)}`);
  check(session?.lessonVersionId === plan.lessonVersionId, "session of the planned lesson");
  check(session.lesson.lessonId === expected.lessonId && session.lesson.content.titleFr === expected.lesson.titleFr, "lesson key and title");
  const kinds = (lesson) => lesson.activities.map((a) => a.kind).join();
  check(kinds(session.lesson.content) === kinds(expected.lesson), "activity kinds");
  return session.lesson.content;
}

/** Gives the correct answer of one activity; the last click is the one that is sent. */
// TEKA-V2-P07D.1 (owner order §3), as play-day.cjs: an audio-dependent activity opens its answers only once its
// instruction has been heard to its end; press « Écouter la consigne » (a real pointer gesture) when the player asks.
async function waitForAnswers() {
  const stop = Date.now() + 60_000;
  while (await evaluate(`Boolean(${first(".step--choice [data-answers-locked]")})`).catch(() => true)) {
    if (Date.now() > stop) throw new CheckFailed("the instruction was never heard (answers stayed locked)");
    if (await evaluate(`Boolean(${named("button", "Écouter la consigne")})`).catch(() => false)) {
      await click(named("button", "Écouter la consigne"), "« Écouter la consigne »");
    }
    await sleep(250);
  }
}

async function answer(activity) {
  await waitForAnswers();
  const p = activity.params;
  const send = (element) => write(element, `${activity.kind} answer`);
  const press = (element) => click(element, `${activity.kind} control`);
  switch (activity.kind) {
    case "listen_and_choose":
      return send(withText("button.option", p.choices.find((c) => c.key === p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return send(stageButton(p.groups.find((g) => g.quantity === pick).labelFr));
    }
    case "match_equal_sets":
      return send(stageButton(p.groups.find((g) => g.quantity === p.model.quantity).labelFr));
    case "sort_by_group":
      for (const item of p.items) {
        await press(withText("button.discover-card", item.labelFr));
        await press(stageButton(`Ranger dans ${p.groups.find((g) => g.key === item.groupKey).labelFr}`));
      }
      return send(stageButton("Vérifier"));
    case "order_sequence":
      for (const item of p.items) await press(withText("button.discover-card", item.labelFr));
      return send(stageButton("Vérifier"));
    case "build_collection":
      for (const t of p.targets) {
        for (let i = 0; i < t.count; i += 1) await press(stageButton(`Ajouter ${p.token.labelFr} : ${t.labelFr}`));
      }
      return send(stageButton("Vérifier"));
    case "guided_practice":
      return send(stageButton("J’ai fini"));
    default:
      throw new CheckFailed("unknown activity kind");
  }
}

/**
 * Home « Jouer », then the lesson to its end, following the stored snapshot. One reload in the first
 * practice and one on completion check persistence. A resumed run is finished but fails the grade.
 */
async function play(origin, child, content, entry) {
  report.step = "home";
  const url = `${origin}/app/pilote/${child.id}`;
  await bidi("browsingContext.navigate", { context, url, wait: "complete" });
  await until(first("button.play-btn"), "home play button");
  check(await evaluate(same(`${first(".hero__next")}?.textContent`, content.titleFr)), "home announces the lesson title");

  report.step = "open";
  let snapshot = (await write(first("button.play-btn"), "play")).session.snapshot;
  const fresh = snapshot.stage === "intro" && snapshot.activityIndex === 0;
  let reloaded = false;
  const fits = async () => check(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"), "no horizontal overflow");
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    check(turn < 30, "lesson ends");
    const activity = content.activities[snapshot.activityIndex];
    report.step = `${snapshot.stage}:${activity.key}`;
    let body;
    if (snapshot.stage === "intro") {
      await until(first("button.btn--start"), "start button");
      await fits();
      body = await write(first("button.btn--start"), "start");
    } else if (snapshot.stage === "practice") {
      await until(first(".step--choice"), "practice");
      if (!reloaded) {
        // After a reload the app may return to its home: « play » again, which must keep the practice.
        await bidi("browsingContext.reload", { context, wait: "complete" });
        await until(`${first(".step--choice")}||${first("button.play-btn")}`, "page after reload");
        if (await evaluate(`!${first(".step--choice")}`)) {
          const resumed = (await write(first("button.play-btn"), "resume")).session.snapshot;
          check(resumed.stage === "practice" && resumed.activityIndex === snapshot.activityIndex, "practice persisted after reload");
        }
        await until(first(".step--choice"), "practice after reload");
        reloaded = true;
        entry.resumedAfterReload = true;
      }
      await fits();
      body = await answer(activity);
    } else {
      await fits();
      body = await write(`${all("footer.player-foot button")}.find(b=>/^(Continuer|Terminer)$/.test(b.textContent.trim()))`, "continue");
    }
    const outcome = body?.outcome;
    check(outcome?.status === "applied", "transition applied");
    if (snapshot.stage === "practice") {
      check(outcome.snapshot.stage === "solved" && outcome.snapshot.lastResult === "correct", "correct answer accepted");
      kindsPlayed.add(activity.kind);
    }
    snapshot = outcome.snapshot;
  }
  report.step = "complete";
  await until(heading("Séance terminée"), "completion");
  await fits();
  check(fresh, "the run was fresh (a resumed run was finished; run the probe again)");
}

/* ------------------------------------------------------------------ run */

async function main() {
  const { origin, cookie, children, expected } = loadInputs();
  report.origin = origin;
  await launch();
  context = (await bidi("browsingContext.getTree")).contexts[0].context;
  await bidi("script.addPreloadScript", { functionDeclaration: RECORDER });
  report.step = "session-cookie";
  await bidi("browsingContext.navigate", { context, url: `${origin}/connexion`, wait: "complete" });
  await bidi("storage.setCookie", { cookie: { name: SESSION_COOKIE, value: { type: "string", value: cookie }, domain: "localhost", path: "/", httpOnly: true, sameSite: "lax" } });
  await bidi("browsingContext.navigate", { context, url: `${origin}/app/pilote`, wait: "complete" });
  check(await evaluate(`location.origin===${q(origin)}&&location.pathname==='/app/pilote'`), "signed-in pilot page opens");

  for (const child of children) {
    const entry = (report.grades[child.grade] = { result: "failed" });
    try {
      const content = await verify(child, expected[child.grade]);
      entry.title = content.titleFr;
      entry.kinds = content.activities.map((a) => a.kind);
      await play(origin, child, content, entry);
      entry.result = "passed";
    } catch (error) {
      fail(child.grade, error);
    }
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => shutdown().finally(() => process.exit(130)));
}

try {
  await main();
} catch (error) {
  fail(null, error);
} finally {
  await shutdown().catch(() => fail(null, new CheckFailed("Firefox or profile cleanup failed")));
  report.kindsPlayed = [...kindsPlayed].sort();
  report.result = report.failures.length === 0 && GRADES.every((g) => report.grades[g]?.result === "passed") ? "passed" : "failed";
  delete report.step;
  const text = `${JSON.stringify(report, null, 2)}\n`;
  process.stdout.write(text);
  process.exitCode = report.result === "passed" ? 0 : 1;
  try {
    if (DAYS.includes(day) && outDir && outsideRepo(outDir)) writeFileSync(join(outDir, `${day}-b${BATCH}-native-firefox.json`), text);
  } catch {
    process.exitCode = 1;
  }
}
