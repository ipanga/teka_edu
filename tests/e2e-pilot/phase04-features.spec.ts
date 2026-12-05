/**
 * TEKA-V2-P04 browser checks of the integrated mouse tutorial and library, against an EXISTING local
 * app. Same opt-in, private fixture file, loopback origin and privacy rules as pilot.spec.ts
 * (playwright.pilot.config.ts). The server's September fixture day is whatever the app was started with.
 *
 * Read only by construction: neither test places a child or opens a daily run, every non-GET request of
 * the browser contexts is counted (expected: none), and the daily view (plans, snapshots, history) is
 * compared before and after. A fixture child without a V2 placement is not placed here.
 *
 * Wrong-household, ungranted-adult and disabled-gate refusals are NOT covered here: they need other
 * accounts or another server configuration and belong to the integration suite.
 *
 * Library on a later day: the app also lists earlier eligible dates. Their expected cards come from the
 * optional TEKA_V2_LIBRARY_EXPECTED_PAST, written from published evidence, never from the app under
 * test: the absolute path of a *.json file outside the repository (at most 64 KiB) holding
 *   [{ "date": "2026-09-01", "grade": "PS", "title": "…", "objectiveIds": ["LAN.<FAMILY>.PS.01"] }]
 * Exactly these four fields, nothing sensitive. Each library expects the daily cards plus the entries of
 * its grade dated before the daily date (others are ignored). Earlier cards may show any badge.
 * Unset: only the daily lessons are expected (single-day fixture).
 *
 * Privacy: child ids never reach a navigation or assertion step title (marked links, in-page
 * comparisons, page.evaluate); private comparisons are booleans.
 */
import { registerPrivate, registerSecret, secretStep } from "../e2e/support/secrets";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { COPY } from "../../src/components/v2/pilot/copy";
import { LIBRARY_DOMAINS, libraryDomainOf } from "../../src/components/v2/pilot-library/domains";
import { TUTORIAL_COPY as T } from "../../src/components/v2/pilot-tutorial/copy";
import { TUTORIAL_CLIPS } from "../../src/components/v2/pilot-tutorial/logic";
import { SESSION_COOKIE } from "../../src/server/config/cookies";
import { pilotChildPath, pilotChildViewWire, type PilotChildViewWire } from "../../src/shared/contracts/v2/pilot-transport";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const MAX_TABS = 150;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_FR = { new: "Nouveau", "in-progress": "À reprendre", completed: "Fini" } as const;

type Session = NonNullable<PilotChildViewWire["session"]>;
type Activity = Session["lesson"]["content"]["activities"][number];

function refuse(message: string): never {
  throw new Error(`v2 phase 04 browser suite: ${message}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/* ================================================================== private fixture */

type Fixture = { email: string | null; password: string | null; cookie: string | null; childIds: string[] };

function registerStrings(v: unknown, depth = 0): void {
  if (depth > 6) return;
  if (typeof v === "string") registerPrivate(v);
  else if (Array.isArray(v)) for (const x of v) registerStrings(x, depth + 1);
  else if (isRecord(v)) for (const x of Object.values(v)) registerStrings(x, depth + 1);
}

/** Same file and rules as pilot.spec.ts. Values are registered before use; the path is never printed. */
function loadFixture(project: string): Fixture {
  if (process.env.TEKA_V2_PILOT_BROWSER !== "fixture") refuse("TEKA_V2_PILOT_BROWSER=fixture is required");
  const specific = `TEKA_V2_FAMILY_FIXTURE_${project.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  const env = process.env[specific] ? specific : "TEKA_V2_FAMILY_FIXTURE";
  const raw = process.env[env];
  if (!raw || !path.isAbsolute(raw) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.json$/.test(path.basename(raw))) refuse(`${env} must be an absolute path of a *.json file`);
  let data: unknown;
  try {
    const real = realpathSync(raw);
    const rel = path.relative(realpathSync(REPO), real);
    if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) refuse("inside repository");
    const st = lstatSync(real);
    if (!st.isFile() || st.size === 0 || st.size > 64 * 1024 || (process.platform !== "win32" && (st.mode & 0o077) !== 0)) refuse("file rules");
    data = JSON.parse(readFileSync(real, "utf8")) as unknown;
  } catch {
    refuse(`${env}: must be a private (chmod 600) JSON file outside the repository`);
  }
  if (!isRecord(data)) refuse(`${env}: the fixture must be a JSON object`);

  const text = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
  const email = text(data.email);
  const password = text(data.password);
  const cookieRaw = text(data.cookie);
  if (email) {
    registerPrivate(email);
    registerPrivate(email.toLowerCase());
  }
  if (password) registerSecret(password);
  let cookie: string | null = null;
  if (cookieRaw) {
    registerSecret(cookieRaw);
    if (/[;\s]/.test(cookieRaw)) refuse(`${env}: cookie must be a bare session value, without attributes`);
    cookie = cookieRaw.startsWith(`${SESSION_COOKIE}=`) ? cookieRaw.slice(SESSION_COOKIE.length + 1) : cookieRaw;
    registerSecret(cookie);
  }
  registerStrings(data.household);
  const childIds = (Array.isArray(data.children) ? data.children : []).map((c) => {
    if (!isRecord(c) || typeof c.id !== "string" || !UUID_RE.test(c.id)) refuse(`${env}: every child needs a uuid id`);
    registerPrivate(c.id);
    registerPrivate(c.id.toLowerCase());
    return c.id.toLowerCase();
  });
  if (childIds.length === 0) refuse(`${env}: no fixture child`);
  if (!cookie && !(email && password)) refuse(`${env}: needs a session cookie or email + password`);
  return { email, password, cookie, childIds };
}

/* ================================================================== expected earlier library cards */

const PAST_ENV = "TEKA_V2_LIBRARY_EXPECTED_PAST";
const PAST_KEYS = "date,grade,objectiveIds,title";

type Past = { date: string; grade: "PS" | "MS" | "GS"; title: string; domain: string };

/**
 * Optional, read only: absolute path of a *.json file outside the repository, written from published
 * evidence. A strict array of exactly {date, grade, title, objectiveIds}. Unset: no earlier card.
 * Refusals never print the path or a value.
 */
function loadExpectedPast(): Past[] {
  const raw = process.env[PAST_ENV];
  if (raw === undefined) return [];
  const bad = (why: string): never => refuse(`${PAST_ENV}: ${why}`);
  if (!path.isAbsolute(raw) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.json$/.test(path.basename(raw))) bad("must be an absolute path of a *.json file");
  let data: unknown;
  try {
    const real = realpathSync(raw);
    const rel = path.relative(realpathSync(REPO), real);
    const st = lstatSync(real);
    if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel)) || !st.isFile() || st.size === 0 || st.size > 64 * 1024) throw new Error("file rules");
    data = JSON.parse(readFileSync(real, "utf8")) as unknown;
  } catch {
    bad("must be a readable JSON file (at most 64 KiB) outside the repository");
  }
  if (!Array.isArray(data)) return bad("must be a JSON array");
  const seen = new Set<string>();
  return data.map((item: unknown, i) => {
    const at = `entry ${i + 1}`;
    if (!isRecord(item) || Object.keys(item).sort().join() !== PAST_KEYS) return bad(`${at} needs exactly date, grade, title, objectiveIds`);
    const { date, grade, title, objectiveIds } = item;
    if (typeof date !== "string" || !/^2026-09-(0[1-9]|[12]\d|30)$/.test(date)) return bad(`${at}: date must be a September 2026 day`);
    if (grade !== "PS" && grade !== "MS" && grade !== "GS") return bad(`${at}: grade must be PS, MS or GS`);
    if (typeof title !== "string" || title === "" || title !== title.trim()) return bad(`${at}: title must be a trimmed, non-empty string`);
    if (!Array.isArray(objectiveIds) || !objectiveIds.every((id): id is string => typeof id === "string")) return bad(`${at}: objectiveIds must be an array of strings`);
    const domain = libraryDomainOf(objectiveIds, grade);
    if (!domain) return bad(`${at}: objectiveIds give no library domain for this grade`);
    const key = JSON.stringify([date, grade, title]);
    if (seen.has(key)) return bad(`${at}: duplicate entry`);
    seen.add(key);
    return { date, grade, title, domain };
  });
}

/** The fixture's cards of this child's grade dated before the child's daily date. */
function pastFor(past: Past[], d: Daily): Past[] {
  return past.filter((p) => p.grade === d.view.placement.gradeCode && p.date < d.view.date.day);
}

/** Every title this child's library is expected to show. */
function libraryTitles(past: Past[], d: Daily): string[] {
  return [...expectedEntries(d), ...pastFor(past, d)].map((e) => e.title);
}

/* ================================================================== contexts and authentication */

function baseOf(info: TestInfo): string {
  const raw = info.project.use.baseURL;
  if (typeof raw !== "string") refuse("baseURL missing");
  const u = new URL(raw);
  if (u.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) || raw !== u.origin) refuse("baseURL must be a bare http loopback origin");
  return raw;
}

function contextOptions(info: TestInfo, viewport: { width: number; height: number }, hasTouch: boolean) {
  return {
    baseURL: baseOf(info),
    locale: "fr-FR",
    timezoneId: "Africa/Kinshasa",
    viewport,
    hasTouch,
    reducedMotion: "reduce" as const,
    serviceWorkers: "block" as const,
    acceptDownloads: false,
  };
}

type AuthState = Awaited<ReturnType<BrowserContext["storageState"]>>;
let workerAuth: { project: string; state: AuthState } | null = null;

/** Fixture cookie if accepted, otherwise a real sign-in; once per project, kept in memory only. */
async function ensureAuth(browser: Browser, info: TestInfo, fx: Fixture): Promise<AuthState> {
  if (workerAuth?.project === info.project.name) return workerAuth.state;
  const base = baseOf(info);
  const context = await browser.newContext(contextOptions(info, DESKTOP, false));
  try {
    const page = await context.newPage();
    let ok = false;
    if (fx.cookie) {
      await context.addCookies([{ name: SESSION_COOKIE, value: fx.cookie, url: base, httpOnly: true, sameSite: "Lax", secure: false }]);
      await page.goto("/app/pilote");
      ok = (await apiGet(page, "/api/v2/foundation")).status === 200;
      if (!ok) await context.clearCookies();
    }
    if (!ok) {
      if (!fx.email || !fx.password) refuse("no usable credential");
      const res = await context.request.post("/api/v1/auth/sign-in/email", {
        data: { email: fx.email, password: fx.password },
        headers: { Origin: base, Accept: "application/json" },
        failOnStatusCode: false,
        maxRedirects: 0,
      });
      expect(res.status(), "sign-in status").toBe(200);
      await page.goto("/app/pilote");
    }
    const probe = await apiGet(page, "/api/v2/foundation");
    expect(probe.status === 200 && isRecord(probe.body) && probe.body.mode === "fixture", `V2 fixture probe (status ${probe.status})`).toBe(true);
    const state = await context.storageState();
    for (const c of state.cookies) if (c.value.length >= 6) registerSecret(c.value);
    workerAuth = { project: info.project.name, state };
    return state;
  } finally {
    await context.close();
  }
}

type Opened = { context: BrowserContext; page: Page; writes: () => number };

/** A signed-in context that counts every non-GET / non-HEAD request it makes. */
async function openSignedIn(browser: Browser, info: TestInfo, fx: Fixture, viewport: { width: number; height: number }, hasTouch: boolean): Promise<Opened> {
  const state = await ensureAuth(browser, info, fx);
  const context = await browser.newContext({ ...contextOptions(info, viewport, hasTouch), storageState: state });
  let writes = 0;
  context.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD") writes++;
  });
  return { context, page: await context.newPage(), writes: () => writes };
}

/* ================================================================== API reads (never a write) */

async function apiGet(page: Page, p: string): Promise<{ status: number; body: unknown }> {
  return page.evaluate(async (target) => {
    const r = await fetch(target, { headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin", redirect: "manual" });
    let body: unknown;
    try {
      body = (await r.json()) as unknown;
    } catch {
      body = null;
    }
    return { status: r.status, body };
  }, p);
}

async function childView(page: Page, childId: string, lesson?: string): Promise<PilotChildViewWire> {
  const r = await apiGet(page, pilotChildPath(childId, lesson ?? null));
  expect(r.status, "pilot child view status").toBe(200);
  const parsed = pilotChildViewWire.safeParse(r.body);
  if (!parsed.success) refuse("pilot child view did not parse");
  return parsed.data;
}

type Daily = { view: PilotChildViewWire; sessions: Session[]; fingerprint: string };

/** Plans, and each plan's stored snapshot and history: the daily record of one child. */
async function daily(page: Page, childId: string): Promise<Daily> {
  const view = await childView(page, childId);
  const sessions: Session[] = [];
  for (const p of view.plans) {
    const s = (await childView(page, childId, p.lessonVersionId)).session;
    if (!s) refuse("a planned lesson has no session view");
    sessions.push(s);
  }
  // Media is left out on purpose: only the record must be stable.
  const fingerprint = JSON.stringify([view.date, view.placement, view.plans, sessions.map((s) => [s.lessonVersionId, s.snapshot, s.history])]);
  return { view, sessions, fingerprint };
}

/** First fixture child that already has an enabled, writable placement with lessons today. */
async function readyChildren(page: Page, fx: Fixture): Promise<{ childId: string; before: Daily }[]> {
  await page.goto("/app/pilote");
  const out: { childId: string; before: Daily }[] = [];
  for (const childId of fx.childIds) {
    const before = await daily(page, childId);
    const v = before.view;
    expect(v.date.day.startsWith("2026-09-"), "the app serves a September fixture day").toBe(true);
    if (v.enabled && v.access.canWrite && v.placement.source === "v2_enrollment" && v.plans.length > 0) out.push({ childId, before });
  }
  if (out.length === 0) refuse("no fixture child is placed with lessons on the configured day (place them first; this suite never writes)");
  return out;
}

/* ================================================================== page helpers */

async function openChildHome(page: Page, childId: string): Promise<void> {
  await page.goto("/app/pilote");
  const marked = await page.evaluate((id) => {
    const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((a) => new URL(a.href).pathname.toLowerCase() === `/app/pilote/${id}`);
    for (const a of links) a.setAttribute("data-e2e-target", "1");
    return links.length === 1;
  }, childId);
  expect(marked, "one entry link for the child").toBe(true);
  await page.locator('a[data-e2e-target="1"]').click();
  await expect(page.locator(".teka-phase01 .screen--home")).toBeVisible();
}

const atPath = (page: Page, pathname: string) => page.waitForURL((u) => u.pathname.toLowerCase() === pathname);
const tile = (page: Page, kind: "library" | "tuto") => page.locator(`.screen--home nav.home-nav a.tile.tile--${kind}`);

/** The two original tiles: exact label, icon and destination (compared in the page). */
async function expectHomeTiles(page: Page, childId: string): Promise<void> {
  await expect(page.locator(".screen--home nav.home-nav a.tile")).toHaveText(["Bibliothèque", "Apprendre la souris"]);
  for (const [kind, segment] of [["library", "bibliotheque"], ["tuto", "souris"]] as const) {
    const link = tile(page, kind);
    await expect(link).toHaveCount(1);
    await expect(link.locator("svg.tile__icon")).toHaveCount(1);
    const exact = await link.evaluate((a, want) => new URL((a as HTMLAnchorElement).href).pathname.toLowerCase() === want, `/app/pilote/${childId}/${segment}`);
    expect(exact, `${kind} tile destination`).toBe(true);
  }
}

async function activateByKeyboard(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press("Enter");
}

/** Safari's plain Tab skips buttons and links; Option+Tab (Alt+Tab) visits every control. */
type TabKey = "Tab" | "Alt+Tab";

async function tabTo(page: Page, target: Locator, tabKey: TabKey): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press(tabKey);
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  refuse("the Tab order did not reach the control");
}

async function expectAccessible(page: Page, label: string): Promise<void> {
  const s = await page.evaluate(() => ({
    h1: document.querySelectorAll("h1").length,
    main: document.querySelectorAll("main").length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  expect(s.h1 === 1 && s.main === 1, `${label}: one h1, one main`).toBe(true);
  expect(s.overflow <= 0, `${label}: no horizontal overflow`).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(
    result.violations.map((v) => `${v.id}:${v.impact ?? "none"}:${v.nodes.length}`),
    `${label}: axe violations`,
  ).toEqual([]);
}

/* ================================================================== tutorial helpers */

const exact = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const stepIs = (page: Page, step: string) => expect(page.locator(".screen--tutorial")).toHaveAttribute("data-tuto-step", step);
const said = (page: Page) => page.locator(".screen--tutorial .bubble");

/** Real mouse: hover, click, native drag and drop. */
async function mouseLoop(page: Page): Promise<void> {
  await stepIs(page, "move");
  await exact(page, T.star).hover();
  await stepIs(page, "click");
  await exact(page, T.balloon).click();
  await stepIs(page, "drag");
  await exact(page, T.star).dragTo(exact(page, T.basket));
  await stepIs(page, "done");
  await expect(said(page)).toHaveText(T.guide.doneMouse);
}

/** Tab (Option+Tab on WebKit) / Enter only. */
async function keyboardLoop(page: Page, tabKey: TabKey): Promise<void> {
  await stepIs(page, "move");
  await expect(page.getByRole("heading", { level: 1, name: T.title })).toBeFocused();
  // Reaching the star with Tab counts; the next control after the heading in this step.
  await tabTo(page, exact(page, T.star), tabKey);
  await stepIs(page, "click");
  await expect(exact(page, T.balloon)).toBeFocused();
  await page.keyboard.press("Enter");
  await stepIs(page, "drag");
  await expect(exact(page, T.star)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText(T.picked);
  await tabTo(page, exact(page, T.basket), tabKey);
  await page.keyboard.press("Enter");
  await stepIs(page, "done");
  await expect(said(page)).toHaveText(T.guide.doneOther);
}

/** Taps only. */
async function touchLoop(page: Page): Promise<void> {
  await stepIs(page, "move");
  await exact(page, T.star).tap();
  await stepIs(page, "click");
  await exact(page, T.balloon).tap();
  await stepIs(page, "drag");
  await exact(page, T.star).tap();
  await expect(said(page)).toHaveText(T.picked);
  await exact(page, T.basket).tap();
  await stepIs(page, "done");
  await expect(said(page)).toHaveText(T.guide.doneOther);
}

/**
 * Each fixed clip answers a byte range with 206, or is absent (404). With the first clip present the
 * fallback is provoked by blocking the clip route; absent, « Son » shows the written sentence.
 */
async function audioAndFallback(page: Page, childId: string): Promise<void> {
  const statuses: Record<string, number> = {};
  for (const [key, clip] of Object.entries(TUTORIAL_CLIPS)) {
    const r = await page.evaluate(async (target) => {
      const res = await fetch(target, { headers: { Range: "bytes=0-1" }, cache: "no-store", credentials: "same-origin" });
      const bytes = res.status === 206 ? (await res.arrayBuffer()).byteLength : 0;
      return { status: res.status, range: res.headers.get("content-range"), type: res.headers.get("content-type"), bytes };
    }, `/api/v2/pilot/tutorial/${childId}/${clip.slug}`);
    expect([206, 404], `clip ${key} status`).toContain(r.status);
    if (r.status === 206) {
      expect(r.range, `clip ${key} content-range`).toMatch(/^bytes 0-1\/\d+$/);
      expect(r.type, `clip ${key} content-type`).toMatch(/^audio\//);
      expect(r.bytes, `clip ${key} length`).toBe(2);
    }
    statuses[key] = r.status;
  }
  test.info().annotations.push({ type: "tutorial-clips", description: JSON.stringify(statuses) });

  const present = statuses.move === 206;
  const blocked = "**/api/v2/pilot/tutorial/**";
  if (present) await page.context().route(blocked, (route) => route.abort());
  await page.reload();
  await stepIs(page, "move");
  // Present but blocked: the autoplay failure already shows the panel.
  if (!present) await exact(page, T.soundListen).click();
  const panel = page.getByRole("region", { name: T.soundRegion, exact: true });
  await expect(panel.getByRole("status")).toHaveText(`${present ? T.soundFailed : T.soundMissing} ${T.guide.move}`);
  await expect(panel.getByRole("button", { name: T.soundRetry, exact: true })).toHaveCount(present ? 1 : 0);
  if (present) await page.context().unroute(blocked);
}

/* ================================================================== library helpers */

type Expected = { lessonVersionId: string; session: Session; title: string; domain: string; status: keyof typeof STATUS_FR };

function expectedEntries(d: Daily): Expected[] {
  const grade = d.view.placement.gradeCode;
  if (!grade) refuse("placed child without a grade");
  return d.sessions.flatMap((session) => {
    const domain = libraryDomainOf(session.lesson.content.objectiveIds, grade);
    if (!domain) return [];
    const plan = d.view.plans.find((p) => p.lessonVersionId === session.lessonVersionId);
    const status = session.history.some((h) => h.completedAt !== null) ? "completed" : plan?.run ? "in-progress" : "new";
    return [{ lessonVersionId: session.lessonVersionId, session, title: session.lesson.content.titleFr, domain, status }];
  });
}

const card = (page: Page, lessonVersionId: string) => page.locator(`.screen--library button.act-card[data-activity="${lessonVersionId}"]`);

/** The grade's screen, the domain shelves in catalog order, and exactly the expected cards on each. */
async function expectLibrary(page: Page, d: Daily, past: Past[]): Promise<void> {
  const entries = expectedEntries(d);
  const earlier = pastFor(past, d);
  const all = [...entries, ...earlier];
  const dailyIds = new Set(entries.map((e) => e.lessonVersionId));
  expect(entries.length, "the child has library entries").toBeGreaterThan(0);
  await expect(page.getByRole("heading", { level: 1, name: "Bibliothèque", exact: true })).toBeVisible();
  await expect(page.locator(`.screen--library.${d.view.placement.gradeCode === "GS" ? "grade-gs" : "grade-ps"}`)).toBeVisible();
  const shelves = LIBRARY_DOMAINS.filter((dom) => all.some((e) => e.domain === dom.code));
  await expect(page.locator(".screen--library section.shelf > h2")).toHaveText(shelves.map((s) => s.labelFr));
  await expect(page.locator(".screen--library button.act-card")).toHaveCount(all.length);
  for (const shelf of shelves) {
    const region = page.getByRole("region", { name: shelf.labelFr, exact: true });
    const mine = entries.filter((e) => e.domain === shelf.code);
    const minePast = earlier.filter((e) => e.domain === shelf.code);
    await expect(region.locator("button.act-card")).toHaveCount(mine.length + minePast.length);
    for (const e of mine) {
      const c = region.locator(`button.act-card[data-activity="${e.lessonVersionId}"]`);
      await expect(c.locator(".act-card__title")).toHaveText(e.title);
      await expect(c.locator(".badge")).toHaveText(STATUS_FR[e.status]);
      await expect(c).toBeEnabled();
    }
    // The shelf's other cards are exactly the earlier ones; the fixture is reused, so any badge is right.
    const pastTitles: string[] = [];
    for (const c of await region.locator("button.act-card").all()) {
      const id = await c.getAttribute("data-activity");
      if (id !== null && dailyIds.has(id)) continue;
      await expect(c.locator(".act-card__title")).toHaveCount(1);
      pastTitles.push((await c.locator(".act-card__title").textContent()) ?? "");
      await expect(c.locator(".badge")).toHaveText(new RegExp(`^(${Object.values(STATUS_FR).join("|")})$`));
      await expect(c).toBeEnabled();
    }
    expect(pastTitles.sort(), `earlier cards of ${shelf.labelFr}`).toEqual(minePast.map((e) => e.title).sort());
  }
}

/** The right answer of one activity, from the lesson the app itself serves. */
async function answer(r: Locator, a: Activity): Promise<void> {
  const button = (name: string) => r.getByRole("button", { name, exact: true });
  if (a.kind === "listen_and_choose") {
    const choice = a.params.choices.find((c) => c.key === a.params.correctKey) ?? refuse("no correct choice");
    await button(choice.labelFr).click();
  } else if (a.kind === "compare_quantities") {
    const sorted = [...a.params.groups].sort((x, y) => x.quantity - y.quantity);
    const group = (a.params.target === "most" ? sorted.at(-1) : sorted[0]) ?? refuse("no group");
    await button(group.labelFr).click();
  } else if (a.kind === "sort_by_group") {
    for (const item of a.params.items) {
      const group = a.params.groups.find((g) => g.key === item.groupKey) ?? refuse("no group for item");
      await button(item.labelFr).click();
      await button(COPY.sortPlaceIn(group.labelFr)).click();
    }
    await button(COPY.check).click();
  } else {
    refuse(`unexpected activity kind ${a.kind}`);
  }
}

/** One whole in-memory revision, one replay from its end, then quit back to the card. */
async function reviseAndReplay(page: Page, entry: Expected): Promise<void> {
  const r = page.getByRole("region", { name: COPY.playerRegion, exact: true });
  const button = (name: string) => r.getByRole("button", { name, exact: true });
  const activities = entry.session.lesson.content.activities;
  const progress = (i: number) => r.getByText(COPY.progress(i + 1, activities.length), { exact: true });

  await card(page, entry.lessonVersionId).click();
  for (const [i, a] of activities.entries()) {
    await expect(progress(i)).toBeAttached();
    await button(COPY.start).click();
    await answer(r, a);
    await expect(r.getByRole("heading", { name: COPY.feedbackPositiveHeading, exact: true })).toBeVisible();
    await button(i === activities.length - 1 ? COPY.finish : COPY.next).click();
  }
  await expect(r.getByRole("heading", { name: COPY.completeHeading, exact: true })).toBeVisible();
  await expect(button("Retour à la bibliothèque")).toBeVisible();
  await expectAccessible(page, "revision completion");

  await button("Recommencer").click();
  await expect(progress(0)).toBeAttached();
  await button(COPY.start).click();
  await expect(r.getByRole("heading", { name: COPY.practiceHeading, exact: true })).toBeVisible();
  await button(COPY.pauseTitle).click();
  await button(COPY.quit).click();
  await expect(card(page, entry.lessonVersionId)).toBeFocused();
}

/* ================================================================== tests */

test.describe("TEKA V2 Phase 04 mouse tutorial and library (fixture app, browser)", () => {
  test("tutorial, desktop: home tiles, real mouse, replay, keyboard alternative, audio and fallback, no write", async ({ browser }, info) => {
    const fx = await secretStep("load the private fixture", () => Promise.resolve(loadFixture(info.project.name)));
    const { context, page, writes } = await secretStep("sign in", () => openSignedIn(browser, info, fx, DESKTOP, false));
    try {
      await secretStep("tutorial on desktop", async () => {
        const [first] = await readyChildren(page, fx);
        if (!first) refuse("no ready child");
        const { childId, before } = first;
        const home = `/app/pilote/${childId}`;
        await openChildHome(page, childId);
        await expectHomeTiles(page, childId);
        await expectAccessible(page, "child home, desktop");

        // Pointer parked in a corner and the tile opened by keyboard: nothing rests where the star appears.
        await page.mouse.move(0, 0);
        await activateByKeyboard(page, tile(page, "tuto"));
        await atPath(page, `${home}/souris`);
        await expectAccessible(page, "tutorial start, desktop");
        await mouseLoop(page);
        await expectAccessible(page, "tutorial end, desktop");

        await page.mouse.move(0, 0);
        await activateByKeyboard(page, exact(page, T.replay));
        await keyboardLoop(page, info.project.name === "webkit" ? "Alt+Tab" : "Tab");
        await expect(page.getByRole("link", { name: T.play, exact: true })).toBeFocused();
        await page.keyboard.press("Enter");
        await atPath(page, home);
        await expect(page.locator(".screen--home")).toBeVisible();

        await activateByKeyboard(page, tile(page, "tuto"));
        await atPath(page, `${home}/souris`);
        await audioAndFallback(page, childId);
        await page.getByRole("link", { name: T.skip, exact: true }).click();
        await atPath(page, home);

        expect((await daily(page, childId)).fingerprint === before.fingerprint, "daily record unchanged").toBe(true);
        expect(writes(), "non-GET requests").toBe(0);
      });
    } finally {
      await context.close();
    }
  });

  test("tutorial, phone: touch alternative without a mouse claim, replay and return, no write", async ({ browser }, info) => {
    const fx = await secretStep("load the private fixture", () => Promise.resolve(loadFixture(info.project.name)));
    const { context, page, writes } = await secretStep("sign in", () => openSignedIn(browser, info, fx, PHONE, true));
    try {
      await secretStep("tutorial on a phone viewport", async () => {
        const [first] = await readyChildren(page, fx);
        if (!first) refuse("no ready child");
        const { childId, before } = first;
        const home = `/app/pilote/${childId}`;
        await openChildHome(page, childId);
        await expectHomeTiles(page, childId);
        await expectAccessible(page, "child home, phone");
        await tile(page, "tuto").tap();
        await atPath(page, `${home}/souris`);
        await expectAccessible(page, "tutorial start, phone");
        await touchLoop(page);
        await expectAccessible(page, "tutorial end, phone");
        await exact(page, T.replay).tap();
        await stepIs(page, "move");
        await page.getByRole("link", { name: T.skip, exact: true }).tap();
        await atPath(page, home);

        expect((await daily(page, childId)).fingerprint === before.fingerprint, "daily record unchanged").toBe(true);
        expect(writes(), "non-GET requests").toBe(0);
      });
    } finally {
      await context.close();
    }
  });

  test("library, desktop and phone: grade and domains, one independent revision and replay, no write", async ({ browser }, info) => {
    const fx = await secretStep("load the private fixture", () => Promise.resolve(loadFixture(info.project.name)));
    const past = await secretStep("load the expected earlier cards", () => Promise.resolve(loadExpectedPast()));
    const desktop = await secretStep("sign in (desktop)",() => openSignedIn(browser, info, fx, DESKTOP, false));
    let phone: Opened | null = null;
    try {
      await secretStep("library lists and revision", async () => {
        const { page } = desktop;
        const ready = await readyChildren(page, fx);
        test.info().annotations.push({ type: "library-children-checked", description: String(ready.length) });

        for (const { childId, before } of ready) {
          await openChildHome(page, childId);
          await tile(page, "library").click();
          await atPath(page, `/app/pilote/${childId}/bibliotheque`);
          await expectLibrary(page, before, past);
          // Another grade's lesson is never listed.
          const grade = before.view.placement.gradeCode;
          const own = new Set(libraryTitles(past, before));
          const foreign = new Set([
            ...past.filter((p) => p.grade !== grade).map((p) => p.title),
            ...ready.filter((o) => o.before.view.placement.gradeCode !== grade).flatMap((o) => libraryTitles(past, o.before)),
          ]);
          for (const title of foreign) {
            if (!own.has(title)) await expect(page.locator(".act-card__title").getByText(title, { exact: true })).toHaveCount(0);
          }
          await expectAccessible(page, "library, desktop");
        }

        const target = ready.at(-1) ?? refuse("no ready child");
        const entry = expectedEntries(target.before)[0] ?? refuse("no library entry");
        // The loop above ended on this child's library.
        await reviseAndReplay(page, entry);
        await page.reload();
        await expectLibrary(page, target.before, past);
        await page.getByRole("link", { name: "Accueil", exact: true }).click();
        await atPath(page, `/app/pilote/${target.childId}`);
        for (const { childId, before } of ready) {
          expect((await daily(page, childId)).fingerprint === before.fingerprint, "daily record and history unchanged").toBe(true);
        }

        phone = await openSignedIn(browser, info, fx, PHONE, true);
        const small = phone.page;
        await openChildHome(small, target.childId);
        await tile(small, "library").tap();
        await atPath(small, `/app/pilote/${target.childId}/bibliotheque`);
        await expectLibrary(small, target.before, past);
        await expectAccessible(small, "library, phone");
        await card(small, entry.lessonVersionId).tap();
        const r = small.getByRole("region", { name: COPY.playerRegion, exact: true });
        await r.getByRole("button", { name: COPY.start, exact: true }).tap();
        await expect(r.getByRole("heading", { name: COPY.practiceHeading, exact: true })).toBeVisible();
        await expectAccessible(small, "revision practice, phone");
        await r.getByRole("button", { name: COPY.pauseTitle, exact: true }).tap();
        await r.getByRole("button", { name: COPY.quit, exact: true }).tap();
        await expect(card(small, entry.lessonVersionId)).toBeVisible();

        expect((await daily(small, target.childId)).fingerprint === target.before.fingerprint, "daily record unchanged after phone revision").toBe(true);
        expect(desktop.writes() + phone.writes(), "non-GET requests").toBe(0);
      });
    } finally {
      await desktop.context.close();
      await (phone as Opened | null)?.context.close();
    }
  });

  test("anonymous and unknown child: no library or tutorial content", async ({ browser }, info) => {
    const fx = await secretStep("load the private fixture", () => Promise.resolve(loadFixture(info.project.name)));
    const past = await secretStep("load the expected earlier cards", () => Promise.resolve(loadExpectedPast()));
    const signedIn = await secretStep("sign in",() => openSignedIn(browser, info, fx, DESKTOP, false));
    const anonymous = await browser.newContext(contextOptions(info, DESKTOP, false));
    try {
      await secretStep("refusals", async () => {
        const [first] = await readyChildren(signedIn.page, fx);
        if (!first) refuse("no ready child");
        const titles = libraryTitles(past, first.before);
        const base = `/app/pilote/${first.childId}`;

        const page = await anonymous.newPage();
        await page.goto("/");
        for (const p of [`${base}/bibliotheque`, `${base}/souris`]) {
          const leaked = await page.evaluate(
            async ({ target, markers }) => {
              const body = await (await fetch(target, { cache: "no-store" })).text();
              return markers.some((m) => body.includes(m));
            },
            { target: p, markers: [...titles, "screen--library", "screen--tutorial"] },
          );
          expect(leaked, "anonymous page content").toBe(false);
        }
        const clip = await apiGet(page, `/api/v2/pilot/tutorial/${first.childId}/${TUTORIAL_CLIPS.move.slug}`);
        expect([401, 403, 404], "anonymous clip status").toContain(clip.status);

        const unknown = randomUUID();
        for (const segment of ["bibliotheque", "souris"]) {
          const res = await signedIn.page.goto(`/app/pilote/${unknown}/${segment}`);
          expect(res?.status(), `unknown child, ${segment}`).toBe(404);
        }
        expect((await apiGet(signedIn.page, `/api/v2/pilot/tutorial/${unknown}/${TUTORIAL_CLIPS.move.slug}`)).status, "unknown child clip").toBe(404);
        expect(signedIn.writes(), "non-GET requests").toBe(0);
      });
    } finally {
      await anonymous.close();
      await signedIn.context.close();
    }
  });
});
