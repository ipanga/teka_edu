/**
 * Supervisor browser QA of one pilot fixture day, against the local app on http://localhost:4369 ONLY.
 *
 *   node docs/v2-phase04/tools/probe-batch-day.cjs YYYY-MM-DD BATCH FIXTURE.json OUTDIR   (cwd: repo root)
 *
 * TEKA_V2_PROBE_ENGINE=chromium|webkit|firefox picks the bundled browser (default chromium). A webkit or
 * firefox run adds "engine" to the report and "-<engine>" to its report and screenshot names, so Chromium
 * evidence is kept. A failed grade also gets one "-failure" screenshot when a pilot screen is showing.
 *
 * The app must already run with that fixture day. FIXTURE.json (private, outside the repo, chmod 600):
 * { email, password, cookie?, children: [{ grade: "PS"|"MS"|"GS", id }] }, fictional disposable accounts
 * only: the probe PLAYS each lesson (one attempt per grade), so it writes runs.
 *
 * The stored session cookie is used first, to stay clear of the sign-in rate limiter; the form sign-in
 * runs only when the fixture has no cookie and the API answers 401.
 *
 * Sep 3 baseline: the repository files are unpinned and keep the v1 art, so the expected edition is the
 * accepted one served by http://localhost:4366 (read-only GETs from Node, same cookie), compared exactly,
 * media pins included. Other days are compared with their candidate JSON.
 *
 * Privacy: stdout and OUTDIR/<day>-b<batch>.json hold public lesson data, counts, step names and axe rule
 * ids. Error messages are never printed (they can quote filled values, URLs or child ids). No trace,
 * video, storage state or sign-in screenshot. Screenshots show only the pilot screens.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");

const ORIGIN = "http://localhost:4369";
const ACCEPTED_ORIGIN = "http://localhost:4366";
/** SESSION_COOKIE of src/server/config/cookies.ts. */
const SESSION_COOKIE = "teka3e.session_token";
const GRADES = ["PS", "MS", "GS"];
const NEW_KINDS = ["order_sequence", "build_collection", "match_equal_sets", "guided_practice"];
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const BASELINE_DAY = "2026-09-03";

const [day, batch, fixtureFile, outDir] = process.argv.slice(2);
const report = { day, batch, result: "failed", checks: 0, step: "arguments", grades: {}, kindsPlayed: [], newKindsNotRepresented: [], axe: [], screenshots: 0, failures: [] };
const kindsPlayed = new Set();
const ENGINE = process.env.TEKA_V2_PROBE_ENGINE ?? "chromium";
const ENGINE_OK = ["chromium", "webkit", "firefox"].includes(ENGINE);
const SUFFIX = ENGINE_OK && ENGINE !== "chromium" ? `-${ENGINE}` : "";
// Only a whitelisted value is ever reported.
if (SUFFIX) report.engine = ENGINE;

/** The only errors whose text is reported: our own fixed messages. */
class CheckFailed extends Error {}
function check(ok, what) {
  report.checks += 1;
  if (!ok) throw new CheckFailed(what);
}
function fail(grade, error) {
  report.failures.push({ grade, step: report.step, reason: error instanceof CheckFailed ? error.message : `unexpected ${String(error?.name ?? "error").replace(/\W/g, "")}` });
}

/* ------------------------------------------------------------------ inputs */

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadFixture() {
  const real = fs.realpathSync(fixtureFile);
  const rel = path.relative(fs.realpathSync(process.cwd()), real);
  check(rel.startsWith("..") || path.isAbsolute(rel), "fixture must be outside the repository");
  check((fs.statSync(real).mode & 0o077) === 0, "fixture must be chmod 600");
  const fx = readJson(real);
  check(typeof fx.email === "string" && typeof fx.password === "string", "fixture needs email and password");
  for (const g of GRADES) {
    const own = (fx.children ?? []).filter((c) => c.grade === g);
    check(own.length === 1 && /^[0-9a-f-]{36}$/i.test(own[0].id), `fixture needs exactly one ${g} child`);
  }
  return fx;
}

/** The stored cookie value (bare, "name=value" or a Set-Cookie line), or null when there is none. */
function sessionCookie(fx) {
  if (fx.cookie === undefined || fx.cookie === null || fx.cookie === "") return null;
  check(typeof fx.cookie === "string", "fixture cookie must be a string");
  const text = fx.cookie.trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const value = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  check(/^[^\s;,"]+$/.test(value), "fixture cookie format");
  return value;
}

/** Expected lesson per grade: the matrix row, plus its candidate JSON (Sep 3: see acceptedEdition). */
function loadExpected() {
  const [header, ...lines] = fs.readFileSync("docs/v2-phase04/SEPTEMBER-COVERAGE.tsv", "utf8").trim().split(/\r?\n/);
  const names = header.split("\t");
  const rows = lines.map((l) => Object.fromEntries(l.split("\t").map((v, i) => [names[i], v])));

  return Object.fromEntries(
    GRADES.map((grade) => {
      const own = rows.filter((r) => r.date === day && r.batch === batch && r.grade === grade);
      check(own.length === 1, `matrix needs exactly one ${grade} row for this day and batch`);
      // Baseline: no key or content is guessed from the repository, both come from the accepted edition.
      if (day === BASELINE_DAY) return [grade, { titleFr: own[0].title }];
      // The server's lessonId is the edition's lesson_key: "pilot.september.<catalog id>" (publish-batch.mjs).
      const candidate = readJson(`content/v2/september/${day}/${grade}.json`);
      const lesson = candidate.fixture.lesson;
      check(lesson.titleFr === own[0].title, `${grade} matrix and candidate titles agree`);
      return [grade, { lessonId: `pilot.september.${candidate.lessonId}`, lesson }];
    }),
  );
}

/* ------------------------------------------------------------------ accepted baseline (Node, GET only) */

async function acceptedGet(url, cookie) {
  const res = await fetch(`${ACCEPTED_ORIGIN}${url}`, {
    method: "GET",
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "application/json", Cookie: `${SESSION_COOKIE}=${cookie}` },
    signal: AbortSignal.timeout(30_000),
  });
  check(res.status === 200, `accepted edition GET answered ${res.status}`);
  return res.json();
}

/** The Sep 3 edition the accepted app serves to this child: the exact expectation for the same child here. */
async function acceptedEdition(child, grade, titleFr, cookie) {
  report.step = "accepted-edition";
  const base = `/api/v2/pilot/children/${child.id.toLowerCase()}`;
  const view = await acceptedGet(base, cookie);
  check(view.date.day === day && view.plans.length === 1, "accepted app plans one slot on the requested day");
  const [plan] = view.plans;
  check(plan.gradeCode === grade && plan.date === day && plan.titleFr === titleFr, "accepted slot grade, date and title");
  const { session } = await acceptedGet(`${base}?lessonVersionId=${encodeURIComponent(plan.lessonVersionId)}`, cookie);
  check(session?.lessonVersionId === plan.lessonVersionId, "accepted session of the planned lesson");
  check(typeof session.lesson.lessonId === "string" && session.lesson.content.titleFr === titleFr, "accepted lesson key and title");
  return { lessonId: session.lesson.lessonId, lesson: session.lesson.content, media: session.media };
}

/* ------------------------------------------------------------------ API and media (read only) */

/** Field paths where two JSON values differ (paths only), to name a content mismatch. */
function diffPaths(a, b, at = "lesson", out = []) {
  if (isDeepStrictEqual(a, b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], `${at}.${k}`, out);
  } else out.push(at);
  return out;
}

async function apiGet(page, url) {
  const r = await page.evaluate(async (u) => {
    const res = await fetch(u, { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } });
    return { status: res.status, body: res.ok ? await res.json() : null };
  }, url);
  check(r.status === 200, `pilot GET answered ${r.status}`);
  return r.body;
}

/** A lesson without its media pin hashes (the candidate files are unpinned; pins are checked on their own). */
function withoutPins(node) {
  if (Array.isArray(node)) return node.map(withoutPins);
  if (!node || typeof node !== "object") return node;
  const isRef = typeof node.mediaId === "string";
  return Object.fromEntries(Object.entries(node).filter(([k]) => !(isRef && k === "sha256")).map(([k, v]) => [k, withoutPins(v)]));
}

function pinnedRefs(node, out = new Map()) {
  if (node && typeof node === "object") {
    if (typeof node.mediaId === "string") out.set(`${node.mediaId}@${node.version}`, node.sha256);
    else for (const v of Object.values(node)) pinnedRefs(v, out);
  }
  return out;
}

/** Fetches one served asset once, then hashes and decodes those same received bytes. */
async function probeAsset(page, src, kind) {
  return page.evaluate(
    async ({ src, kind }) => {
      const res = await fetch(src, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return { status: res.status };
      const type = res.headers.get("content-type") ?? "";
      const bytes = await res.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const decode =
        kind === "illustrations"
          ? createImageBitmap(new Blob([bytes], { type })).then((i) => i.width > 0 && i.height > 0)
          : new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes).then((a) => a.duration > 0);
      const usable = await Promise.race([decode.catch(() => false), new Promise((resolve) => setTimeout(() => resolve(false), 20_000))]);
      return { status: res.status, typeOk: type.startsWith(kind === "illustrations" ? "image/" : "audio/"), sha, usable };
    },
    { src, kind },
  );
}

async function verifyGrade(page, child, grade, expected, entry) {
  report.step = "view";
  const base = `/api/v2/pilot/children/${child.id.toLowerCase()}`;
  const view = await apiGet(page, base);
  check(view.enabled === true && view.access.canWrite === true, "pilot enabled and writable");
  check(view.date.day === day, "server fixture day is the requested day");
  check(view.plans.length === 1, "exactly one planned slot");
  const [plan] = view.plans;
  check(plan.gradeCode === grade && plan.date === day && plan.titleFr === expected.lesson.titleFr, "slot grade, date and title");

  report.step = "session";
  const { session } = await apiGet(page, `${base}?lessonVersionId=${encodeURIComponent(plan.lessonVersionId)}`);
  check(session?.lessonVersionId === plan.lessonVersionId, "session of the planned lesson");
  const content = session.lesson.content;
  check(session.lesson.lessonId === expected.lessonId, "lesson key");
  check(content.titleFr === expected.lesson.titleFr, "lesson title");
  check(isDeepStrictEqual(content.activities.map((a) => a.kind), expected.lesson.activities.map((a) => a.kind)), "activity kinds");
  const exact = day === BASELINE_DAY;
  const differs = exact ? diffPaths(content, expected.lesson) : diffPaths(withoutPins(content), withoutPins(expected.lesson));
  check(differs.length === 0, `${exact ? "accepted lesson content, pins included" : "canonical lesson content, pin hashes excluded"}: ${differs.length} differ (${differs.slice(0, 8).join(", ")})`);
  // Paths are not reported here: media URLs carry the child id.
  if (exact) check(isDeepStrictEqual(session.media, expected.media), "served media equals the accepted edition");

  report.step = "media";
  const refs = pinnedRefs(content);
  const served = ["illustrations", "audio"].flatMap((kind) => Object.entries(session.media[kind]).map(([key, a]) => ({ kind, key, src: a.src })));
  check(isDeepStrictEqual(served.map((a) => a.key).sort(), [...refs.keys()].sort()), "every pinned asset is served, and no other");
  const queue = [...served];
  const probeNext = async () => {
    for (let asset = queue.shift(); asset; asset = queue.shift()) {
      const sha = refs.get(asset.key);
      check(/^[0-9a-f]{64}$/.test(sha ?? "") && asset.src === `/api/v2/pilot/media/${sha}?child=${child.id.toLowerCase()}`, `pinned URL of ${asset.key}`);
      const r = await probeAsset(page, asset.src, asset.kind);
      check(r.status === 200 && r.sha === sha, `bytes of ${asset.key}`);
      check(r.typeOk === true, `content type of ${asset.key}`);
      check(r.usable === true, `${asset.kind === "audio" ? "audio" : "image"} decodes: ${asset.key}`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, probeNext));
  entry.assets = served.length;
  entry.title = content.titleFr;
  entry.lessonId = session.lesson.lessonId;
  entry.kinds = content.activities.map((a) => a.kind);
  return content;
}

/* ------------------------------------------------------------------ browser play */

/** Name matcher tolerant of the narrow no-break spaces of French copy. */
function named(text) {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);
}

async function shoot(page, grade, stage) {
  let sortLabels = null;
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: path.join(outDir, `${day}-${grade}-${size}-${stage}${SUFFIX}.png`) });
    report.screenshots += 1;
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no horizontal overflow at ${size} (${stage})`);
    if (size === "390" && stage === "sort_by_group") sortLabels = await measureSortLabels(page);
  }
  await page.setViewportSize(SIZES[1440]);
  // Checked after the reset, so a failure does not leave the next grade at 390.
  if (sortLabels && sortLabels.total > 0) {
    check(sortLabels.outside === 0, `sort item labels inside their button border at 390 (${grade}, ${day}): ${sortLabels.outside} of ${sortLabels.total} outside or not visible`);
  }
}

/**
 * Regression of SortByGroup's narrow-screen labels: every rendered line of text (one range rect per wrapped
 * line) must lie inside its button's inner border, with 1 px for rounding. Only sorting cards are read: they
 * are the discover cards with aria-pressed (the module class names of SortByGroup are hashed by the build).
 */
async function measureSortLabels(page) {
  return page.locator(".step--choice button.discover-card[aria-pressed]:has(.discover-card__label)").evaluateAll((buttons) => {
    const outside = buttons.filter((button) => {
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const left = box.left + parseFloat(style.borderLeftWidth) - 1;
      const right = box.right - parseFloat(style.borderRightWidth) + 1;
      const top = box.top + parseFloat(style.borderTopWidth) - 1;
      const bottom = box.bottom - parseFloat(style.borderBottomWidth) + 1;
      const label = button.querySelector(".discover-card__label");
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = getComputedStyle(label).visibility === "visible" ? [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0) : [];
      return lines.length === 0 || lines.some((r) => r.left < left || r.right > right || r.top < top || r.bottom > bottom);
    });
    return { total: buttons.length, outside: outside.length };
  });
}

/**
 * Optional diagnostics per axe node: tag and class names, and contrast ratios when axe gives them. Never
 * text, ids, attributes, URLs or HTML; the axe selector itself is only used to find the element.
 */
async function nodeDetails(page, nodes) {
  return Promise.all(
    nodes.map(async (node) => {
      const detail = {};
      try {
        const selector = node.target.length === 1 && typeof node.target[0] === "string" ? node.target[0] : null;
        const found = selector
          ? await page.evaluate((s) => {
              const el = document.querySelector(s);
              return el && { tag: el.tagName.toLowerCase(), classes: [...el.classList] };
            }, selector)
          : null;
        if (found) {
          detail.tag = found.tag;
          detail.classes = found.classes.filter((c) => /^[A-Za-z_-]{1,40}[0-9]{0,3}$|^[a-z]+(?:[_-]{1,2}[a-z0-9]{1,20}){1,5}$/.test(c));
        }
      } catch {
        // Diagnostics only: the finding is still reported and still fails the check.
      }
      const data = [...node.any, ...node.all, ...node.none].map((c) => c.data).find((d) => typeof d?.contrastRatio === "number");
      if (data) {
        detail.contrastRatio = data.contrastRatio;
        const expected = Number.parseFloat(data.expectedContrastRatio);
        if (Number.isFinite(expected)) detail.expectedContrastRatio = expected;
      }
      return detail;
    }),
  );
}

/** Rendered images decoded, one focused axe pass on the pilot screen, and both screenshots. */
async function inspect(page, grade, stage) {
  const AxeBuilder = require("@axe-core/playwright").default;
  const broken = await page.evaluate(async () => {
    const images = [...document.querySelectorAll(".teka-phase01 img")];
    const ok = await Promise.all(images.map((i) => i.decode().then(() => i.naturalWidth > 0, () => false)));
    return ok.filter((x) => !x).length;
  });
  check(broken === 0, `rendered images decode (${stage})`);
  // Visual measurements (contrast) must see the rendered state: fonts loaded, then two frames.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const { violations } = await new AxeBuilder({ page }).include(".teka-phase01").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of violations) report.axe.push({ grade, stage, rule: v.id, impact: v.impact, nodes: v.nodes.length, details: await nodeDetails(page, v.nodes) });
  await shoot(page, grade, stage);
  check(!violations.some((v) => v.impact === "serious" || v.impact === "critical"), `no serious axe violation (${stage})`);
}

/** Clicks one control and returns the stored answer of the resulting write. */
async function write(page, control) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/"), { timeout: 30_000 }),
    control.click(),
  ]);
  check(res.ok(), `pilot write answered ${res.status()}`);
  return res.json();
}

/** Gives the correct answer of one activity; the last click is the one that is sent. */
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
      for (const t of p.targets) {
        for (let i = 0; i < t.count; i += 1) await button(`Ajouter ${p.token.labelFr} : ${t.labelFr}`).click();
      }
      return write(page, verify());
    case "guided_practice":
      return write(page, button("J’ai fini"));
    default:
      throw new CheckFailed("unknown activity kind");
  }
}

/**
 * Home « Jouer », then the lesson to its end, following the snapshot the server stores after each write.
 * One attempt only. A run left unfinished by an earlier probe is resumed and finished (same checks), but
 * fails the grade: only a run played from its start passes. The next invocation then gets a fresh one.
 */
async function playGrade(page, child, grade, content) {
  report.step = "home";
  await page.goto(`/app/pilote/${child.id.toLowerCase()}`);
  const play = page.locator("button.play-btn");
  await play.waitFor({ timeout: 30_000 });
  check((await page.locator(".hero__next").innerText()).trim() === content.titleFr, "home announces the lesson title");
  await inspect(page, grade, "home");

  report.step = "open";
  // A completed run is replayed, an unfinished one resumed (possibly past the introduction).
  let snapshot = (await write(page, play)).session.snapshot;
  const fresh = snapshot.stage === "intro" && snapshot.activityIndex === 0;
  let introSeen = false;
  const shown = new Set();
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    check(turn < 30, "lesson ends");
    const activity = content.activities[snapshot.activityIndex];
    report.step = `${snapshot.stage}:${activity.key}`;
    let control = null;
    if (snapshot.stage === "intro") {
      control = page.locator("button.btn--start");
      await control.waitFor();
      check((await page.locator("h2.step-title").innerText()).trim() === content.titleFr, "intro shows the lesson title");
      if (!introSeen) await inspect(page, grade, "intro");
      introSeen = true;
    } else if (snapshot.stage === "practice") {
      await page.locator(".step--choice").waitFor();
      if (!shown.has(activity.kind)) await inspect(page, grade, activity.kind);
      shown.add(activity.kind);
    } else {
      control = page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ });
    }
    const body = control ? await write(page, control) : await answer(page, activity);
    const outcome = body.outcome;
    check(outcome?.status === "applied", "transition applied");
    if (snapshot.stage === "practice") {
      check(outcome.snapshot.stage === "solved" && outcome.snapshot.lastResult === "correct", "correct answer accepted");
      kindsPlayed.add(activity.kind);
    }
    snapshot = outcome.snapshot;
  }
  report.step = "complete";
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor();
  await inspect(page, grade, "complete");
  check(fresh, "the run was fresh (a resumed run was finished; run the probe again)");
  check(introSeen, "an introduction was played");
}

/* ------------------------------------------------------------------ run */

/**
 * What was on screen when a grade failed. Lesson pages only (never sign-in or any other page). The report
 * keeps the file name, or null when nothing could be captured.
 */
async function shootFailure(page, grade) {
  const failure = report.failures[report.failures.length - 1];
  failure.screenshot = null;
  try {
    if (!new URL(page.url()).pathname.startsWith("/app/pilote/")) return;
    const name = `${day}-${grade}-failure${SUFFIX}.png`;
    await page.screenshot({ path: path.join(outDir, name), timeout: 15_000 });
    failure.screenshot = name;
  } catch {
    // The failure itself is already recorded.
  }
}

/** Stored cookie first; the form sign-in only for a 401 without any stored cookie. */
async function authenticate(context, page, fx, cookie) {
  report.step = "session-cookie";
  if (cookie !== null) await context.addCookies([{ name: SESSION_COOKIE, value: cookie, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
  const child = fx.children.find((c) => c.grade === GRADES[0]);
  const res = await context.request.get(`${ORIGIN}/api/v2/pilot/children/${child.id.toLowerCase()}`, { maxRedirects: 0, timeout: 30_000 });
  if (res.status() === 401 && cookie === null) return signIn(page, fx);
  check(res.status() === 200, `session check answered ${res.status()}`);
  // context.request leaves the page at about:blank, where the relative GETs of page.evaluate have no origin.
  const landed = await page.goto("/app/pilote");
  const at = new URL(page.url());
  check(landed?.status() === 200 && at.origin === ORIGIN && at.pathname === "/app/pilote", "signed-in pilot page opens");
}

async function signIn(page, fx) {
  report.step = "sign-in";
  await page.goto("/connexion", { waitUntil: "networkidle" });
  // The first page of a cold dev server compiles on demand: longer than the per-locator default.
  await page.getByLabel(/^Adresse e-mail/).fill(fx.email, { timeout: 30_000 });
  await page.locator('input[type="password"]').fill(fx.password);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/app" || u.pathname.startsWith("/app/"), { timeout: 30_000 });
  check(true, "signed in");
}

async function main() {
  check(ENGINE_OK, "TEKA_V2_PROBE_ENGINE must be chromium, webkit or firefox");
  check(/^2026-09-(0[1-9]|[12]\d|30)$/.test(day ?? "") && /^[1-5]$/.test(batch ?? "") && Boolean(fixtureFile && outDir), "usage: DAY BATCH FIXTURE.json OUTDIR");
  report.step = "inputs";
  const fx = loadFixture();
  const expected = loadExpected();
  const cookie = sessionCookie(fx);
  check(day !== BASELINE_DAY || cookie !== null, "the baseline day needs the fixture cookie");
  fs.mkdirSync(outDir, { recursive: true });

  const playwright = require("@playwright/test");
  // The autoplay switch is a Chromium flag: WebKit and Firefox are launched without arguments.
  const browser = await playwright[ENGINE].launch(ENGINE === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {});
  try {
    report.browserVersion = browser.version();
    const context = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR", timezoneId: "Africa/Kinshasa", viewport: SIZES[1440], reducedMotion: "reduce", serviceWorkers: "block" });
    context.setDefaultTimeout(8_000);
    context.setDefaultNavigationTimeout(30_000);
    // Nothing leaves the local app.
    await context.route("**/*", (route) => (new URL(route.request().url()).origin === ORIGIN ? route.continue() : route.abort()));
    const page = await context.newPage();
    await authenticate(context, page, fx, cookie);
    for (const grade of GRADES) {
      const child = fx.children.find((c) => c.grade === grade);
      const entry = (report.grades[grade] = { result: "failed" });
      try {
        const wanted = day === BASELINE_DAY ? await acceptedEdition(child, grade, expected[grade].titleFr, cookie) : expected[grade];
        const content = await verifyGrade(page, child, grade, wanted, entry);
        await playGrade(page, child, grade, content);
        entry.result = "passed";
      } catch (error) {
        fail(grade, error);
        await shootFailure(page, grade);
      }
    }
  } finally {
    await browser.close();
  }
}

main()
  .catch((error) => fail(null, error))
  .finally(() => {
    report.kindsPlayed = [...kindsPlayed].sort();
    report.newKindsNotRepresented = NEW_KINDS.filter((k) => !kindsPlayed.has(k));
    report.result = report.failures.length === 0 && GRADES.every((g) => report.grades[g]?.result === "passed") ? "passed" : "failed";
    delete report.step;
    const text = `${JSON.stringify(report, null, 2)}\n`;
    process.stdout.write(text);
    process.exitCode = report.result === "passed" ? 0 : 1;
    try {
      // A refused engine writes nothing: it must not replace an earlier default report.
      if (ENGINE_OK && /^2026-09-\d\d$/.test(day) && /^[1-5]$/.test(batch)) fs.writeFileSync(path.join(outDir, `${day}-b${batch}${SUFFIX}.json`), text);
    } catch {
      process.exitCode = 1;
    }
  });
