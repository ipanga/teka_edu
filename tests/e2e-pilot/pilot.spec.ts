/**
 * TEKA-V2-P03 browser regression suite of the family pilot « Le jardin d’Oka »
 * (playwright.pilot.config.ts, docs/v2-phase03/BROWSER.md).
 *
 * Against an EXISTING local app (V2 fixture gate on) with a REAL adult account and three fictional
 * children read from the private JSON named by TEKA_V2_FAMILY_FIXTURE:
 *   { email, password, cookie, household, children: [{ id, grade: "PS"|"MS"|"GS", placed }] }
 * Family UI (Phase 01 composition): a placed, writable child lands on the child home; the day's plans
 * are behind « Pour les parents »; a game is left with « Pause » then « Quitter le jeu » (back to the
 * child home, run kept); the child's profile is linked from the parent zone and the completion screen.
 * Each grade also checks chooser -> child home -> play in two activations.
 * One whole lesson per grade, through the real family page (src/components/v2/pilot-family/**) and
 * the real player (src/components/v2/pilot/**), every answer chosen from the authored descriptors
 * content/v2/pilot/*.json:
 *   - PS, pointer: help, a sampled retry, reload at an introduction and in practice, pause / quit
 *     and resume, completion, reload, replay from the plans, parent exit (profile);
 *   - MS, keyboard only (Tab / Shift+Tab, Enter, Space, arrows, Escape): owner placement when
 *     unplaced, sorting with focus follow-up, a sampled retry keeping placements, Escape put-down,
 *     completion, reload, replay from the completion screen, child exit;
 *   - GS, touch when the browser supports it (keyboard otherwise): quantity drawings checked
 *     against the descriptor (count, same canvas, same item size, description), a sampled retry,
 *     completion, reload, replay from the plans, child exit.
 * Completion and replay are verified on the server too (GET of the pilot API from the page): the
 * completed attempt stays complete and the replay is ONE new attempt flagged `replay`.
 *
 * Fixture reuse (the same file across runs and browser projects; nothing is ever deleted): before
 * the full lesson, a never-opened plan is started, a completed one is replayed, and an in-progress
 * one is resumed, finished with correct answers, then replayed. A separate file per project can be
 * given with TEKA_V2_FAMILY_FIXTURE_CHROMIUM / _FIREFOX / _WEBKIT.
 *
 * Privacy: every fixture value (email, password, cookie, household strings, child ids) and each
 * child's displayed name are registered with tests/e2e/support/secrets.ts BEFORE use, and every
 * phase runs in secretStep(), so any error is redacted before Playwright records it. Assertions on
 * private data compare booleans only; navigation to a child goes through a marked link and API
 * reads go through page.evaluate(fetch), so no child id appears in a step title. Summaries hold
 * counts, enums, status codes and axe rule ids only. No cookies, traces, screenshots or videos.
 *
 * No timing: no waitForTimeout, no polling loop, no retry. Waits are web-first assertions,
 * waitForURL / waitForResponse predicates, and bounded keyboard traversal (MAX_TABS presses).
 */
import { registerPrivate, registerSecret, secretStep } from "../e2e/support/secrets";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { COPY } from "../../src/components/v2/pilot/copy";
import { FAMILY_COPY as C, GRADE_LABEL_FR } from "../../src/components/v2/pilot-family/copy";
import { SESSION_COOKIE } from "../../src/server/config/cookies";
import {
  PILOT_FIXTURE_DAY,
  PILOT_GRADES,
  pilotChildPath,
  pilotChildViewWire,
  pilotEnrollmentPath,
  type PilotChildViewWire,
  type PilotGrade,
} from "../../src/shared/contracts/v2/pilot-transport";

/* ================================================================== constants */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const CONTENT_DIR = path.join(REPO, "content/v2/pilot");
const OUT_DIR = path.join(REPO, "test-results/v2-pilot-browser");
const AUTHORED_FILES: Record<PilotGrade, string> = {
  PS: "ps-les-mots-du-jardin.json",
  MS: "ms-le-panier-d-oka.json",
  GS: "gs-les-coquillages-d-oka.json",
};
const EXPECTED_KIND: Record<PilotGrade, Act["kind"]> = { PS: "listen_and_choose", MS: "sort_by_group", GS: "compare_quantities" };
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Upper bound of Tab presses to reach one control (the family shell + the player stay far below). */
const MAX_TABS = 150;

/* ================================================================== authored descriptors */

type BaseAct = { key: string; introFr: string; promptFr: string; helpFr: string; positiveFr: string; retryFr: string };
type ListenAct = BaseAct & { kind: "listen_and_choose"; params: { choices: { key: string; labelFr: string }[]; correctKey: string } };
type SortAct = BaseAct & {
  kind: "sort_by_group";
  params: { groups: { key: string; labelFr: string }[]; items: { key: string; labelFr: string; groupKey: string }[] };
};
type CompareGroup = { key: string; labelFr: string; quantity: number; distribution?: string };
type CompareAct = BaseAct & { kind: "compare_quantities"; params: { target: "most" | "fewest"; groups: CompareGroup[] } };
type Act = ListenAct | SortAct | CompareAct;
type AuthoredLesson = { titleFr: string; parentSummaryFr: string; activities: Act[] };
type Authored = { grade: PilotGrade; plannedDate: string; lesson: AuthoredLesson };

const authoredCache = new Map<PilotGrade, Authored>();

function loadAuthored(grade: PilotGrade): Authored {
  const cached = authoredCache.get(grade);
  if (cached) return cached;
  const raw = JSON.parse(readFileSync(path.join(CONTENT_DIR, AUTHORED_FILES[grade]), "utf8")) as Authored;
  const acts = raw.lesson?.activities;
  if (raw.grade !== grade || raw.plannedDate !== PILOT_FIXTURE_DAY || !Array.isArray(acts) || acts.length < 3) {
    throw new Error(`authored ${grade} descriptor is not the expected pilot fixture lesson`);
  }
  if (!acts.every((a) => a.kind === EXPECTED_KIND[grade])) throw new Error(`authored ${grade} descriptor: unexpected activity kind`);
  authoredCache.set(grade, raw);
  return raw;
}

function nth<T>(list: readonly T[], i: number): T {
  const v = list[i];
  if (v === undefined) throw new Error(`index ${i} out of range`);
  return v;
}

/** The answer-relevant shape of one activity (served and authored must agree on it). */
function answerShape(a: Act): unknown {
  switch (a.kind) {
    case "listen_and_choose":
      return { choices: a.params.choices.map((c) => [c.key, c.labelFr]), correctKey: a.params.correctKey };
    case "sort_by_group":
      return { groups: a.params.groups.map((g) => [g.key, g.labelFr]), items: a.params.items.map((i) => [i.key, i.labelFr, i.groupKey]) };
    case "compare_quantities":
      return { target: a.params.target, groups: a.params.groups.map((g) => [g.key, g.labelFr, g.quantity, g.distribution ?? null]) };
  }
}

/** Field paths (never values) where the served lesson differs from the authored descriptor. */
function contentDiffs(served: AuthoredLesson, authored: AuthoredLesson): string[] {
  const out: string[] = [];
  const same = (p: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(p);
  };
  same("titleFr", served.titleFr, authored.titleFr);
  same("parentSummaryFr", served.parentSummaryFr, authored.parentSummaryFr);
  same("activities.length", served.activities.length, authored.activities.length);
  authored.activities.forEach((a, i) => {
    const s = served.activities[i];
    if (!s) return;
    for (const f of ["key", "kind", "introFr", "promptFr", "helpFr", "positiveFr", "retryFr"] as const) same(`activities[${i}].${f}`, s[f], a[f]);
    same(`activities[${i}].params`, answerShape(s), answerShape(a));
  });
  return out;
}

function correctGroup(a: CompareAct): CompareGroup {
  const sorted = [...a.params.groups].sort((x, y) => x.quantity - y.quantity);
  return a.params.target === "most" ? nth(sorted, sorted.length - 1) : nth(sorted, 0);
}

function wrongGroup(a: CompareAct): CompareGroup {
  const sorted = [...a.params.groups].sort((x, y) => x.quantity - y.quantity);
  return a.params.target === "most" ? nth(sorted, 0) : nth(sorted, sorted.length - 1);
}

/* ================================================================== private fixture */

type FixtureChild = { id: string; grade: PilotGrade; placed: boolean };
type Fixture = { email: string | null; password: string | null; cookie: { name: string; value: string } | null; children: FixtureChild[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fixtures = new Map<string, Fixture>();

function refuse(message: string): never {
  throw new Error(`v2 pilot browser suite: ${message}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function nonEmpty(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function walkStrings(v: unknown, visit: (s: string) => void, depth = 0): void {
  if (depth > 6) return;
  if (typeof v === "string") visit(v);
  else if (Array.isArray(v)) for (const x of v) walkStrings(x, visit, depth + 1);
  else if (isRecord(v)) for (const x of Object.values(v)) walkStrings(x, visit, depth + 1);
}

function fixtureEnvName(project: string): string {
  const specific = `TEKA_V2_FAMILY_FIXTURE_${project.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  return process.env[specific] ? specific : "TEKA_V2_FAMILY_FIXTURE";
}

/** Same rules as checkPrivateFixture() in playwright.pilot.config.ts. The path is never printed. */
function privateFixturePath(name: string): string {
  if (process.env.TEKA_V2_PILOT_BROWSER !== "fixture") refuse("TEKA_V2_PILOT_BROWSER=fixture is required");
  const raw = process.env[name];
  if (raw === undefined || raw === "") refuse(`${name} is required`);
  if (!path.isAbsolute(raw)) refuse(`${name} must be an absolute path`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.json$/.test(path.basename(raw))) refuse(`${name} must name a plain *.json file`);
  let real: string;
  try {
    real = realpathSync(raw);
  } catch {
    refuse(`${name}: file not found or not readable`);
  }
  const rel = path.relative(realpathSync(REPO), real);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) refuse(`${name}: the fixture must live outside the repository`);
  const st = lstatSync(real);
  if (!st.isFile() || st.size === 0 || st.size > 64 * 1024) refuse(`${name}: not a small regular file`);
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) refuse(`${name}: the fixture must not be readable by group or others (chmod 600)`);
  return real;
}

/** Reads, REGISTERS (before any use) and validates the private fixture of this project. */
function loadFixture(project: string): Fixture {
  const cached = fixtures.get(project);
  if (cached) return cached;
  const env = fixtureEnvName(project);
  const file = privateFixturePath(env);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    refuse(`${env}: not readable JSON (content not shown)`);
  }
  if (!isRecord(raw)) refuse(`${env}: the fixture must be a JSON object`);

  // 1. Register every private value first.
  const email = nonEmpty(raw.email);
  const password = nonEmpty(raw.password);
  const cookieRaw = nonEmpty(raw.cookie);
  if (email) {
    registerPrivate(email);
    registerPrivate(email.toLowerCase());
  }
  if (password) {
    if (password.length < 6) refuse(`${env}: password shorter than 6 characters cannot be redacted; refused`);
    registerSecret(password);
  }
  let cookie: Fixture["cookie"] = null;
  if (cookieRaw) {
    if (cookieRaw.length < 6) refuse(`${env}: cookie too short to be a session cookie`);
    registerSecret(cookieRaw);
    if (/[;\s]/.test(cookieRaw)) refuse(`${env}: cookie must be the session cookie value, or "${SESSION_COOKIE}=<value>", without attributes`);
    const value = cookieRaw.startsWith(`${SESSION_COOKIE}=`) ? cookieRaw.slice(SESSION_COOKIE.length + 1) : cookieRaw;
    if (value.length < 6) refuse(`${env}: cookie value too short`);
    registerSecret(value);
    cookie = { name: SESSION_COOKIE, value };
  }
  walkStrings(raw.household, (s) => registerPrivate(s));
  const kids = Array.isArray(raw.children) ? raw.children : [];
  for (const k of kids) {
    if (isRecord(k) && typeof k.id === "string") {
      registerPrivate(k.id);
      registerPrivate(k.id.toLowerCase());
    }
  }

  // 2. Validate the shape (messages name fields, never values).
  if (!cookie && !(email && password)) refuse(`${env}: needs a session cookie or email + password`);
  if (kids.length !== 3) refuse(`${env}: children must list exactly 3 fictional children`);
  const children: FixtureChild[] = kids.map((k, i) => {
    if (!isRecord(k)) refuse(`${env}: children[${i}] must be an object`);
    if (typeof k.id !== "string" || !UUID_RE.test(k.id)) refuse(`${env}: children[${i}].id must be a uuid`);
    if (typeof k.grade !== "string" || !(PILOT_GRADES as readonly string[]).includes(k.grade)) refuse(`${env}: children[${i}].grade must be PS, MS or GS`);
    if (typeof k.placed !== "boolean") refuse(`${env}: children[${i}].placed must be a boolean`);
    return { id: k.id.toLowerCase(), grade: k.grade as PilotGrade, placed: k.placed };
  });
  for (const g of PILOT_GRADES) if (children.filter((c) => c.grade === g).length !== 1) refuse(`${env}: exactly one child per grade (PS, MS, GS)`);
  const fx: Fixture = { email, password, cookie, children };
  fixtures.set(project, fx);
  return fx;
}

function childOf(fx: Fixture, grade: PilotGrade): FixtureChild {
  const c = fx.children.find((x) => x.grade === grade);
  if (!c) refuse(`no fixture child for ${grade}`);
  return c;
}

/* ================================================================== origin, contexts, authentication */

function loopbackBase(info: TestInfo): string {
  const raw = info.project.use.baseURL;
  if (typeof raw !== "string") refuse("baseURL missing");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    refuse("baseURL is not a URL");
  }
  if (u.protocol !== "http:" || !LOOPBACK_HOSTS.has(u.hostname) || u.port === "" || u.username !== "" || u.password !== "" || raw !== u.origin) {
    refuse("baseURL must be a bare http loopback origin");
  }
  return u.origin;
}

function contextOptions(info: TestInfo, hasTouch: boolean) {
  return {
    baseURL: loopbackBase(info),
    locale: "fr-FR",
    timezoneId: "Africa/Kinshasa",
    viewport: info.project.use.viewport ?? { width: 1280, height: 800 },
    reducedMotion: "reduce" as const,
    serviceWorkers: "block" as const,
    acceptDownloads: false,
    hasTouch,
  };
}

type AuthState = Awaited<ReturnType<BrowserContext["storageState"]>>;
type AuthMode = "cookie" | "login" | "cookie-rejected+login";
let workerAuth: { project: string; state: AuthState; mode: AuthMode } | null = null;

type ApiAnswer = { status: number; body: unknown };

/** Same-origin GET from the page (credentials of the context; the path never becomes a step title). */
async function apiGet(page: Page, p: string): Promise<ApiAnswer> {
  return page.evaluate(async (pathArg) => {
    const r = await fetch(pathArg, { headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin", redirect: "manual" });
    const text = await r.text();
    let body: unknown;
    try {
      body = text === "" ? null : (JSON.parse(text) as unknown);
    } catch {
      body = null;
    }
    return { status: r.status, body };
  }, p);
}

function safeCode(body: unknown): string | null {
  return isRecord(body) && typeof body.code === "string" && /^[a-z_]{1,64}$/.test(body.code) ? body.code : null;
}

function safeFields(body: unknown): string[] {
  if (!isRecord(body) || !Array.isArray(body.errors)) return [];
  return body.errors
    .map((e) => (isRecord(e) && typeof e.code === "string" && /^[a-z0-9_]{1,64}$/.test(e.code) ? e.code : null))
    .filter((c): c is string => c !== null)
    .slice(0, 10);
}

function expectFixtureProbe(p: ApiAnswer): void {
  const b = isRecord(p.body) ? p.body : {};
  const ready = isRecord(b.catalog) && b.catalog.ready === true;
  const fixtureMode = b.capability === "v2_foundation" && b.mode === "fixture";
  expect(p.status === 200 && fixtureMode && ready, `V2 fixture probe: status ${p.status}, fixture mode ${fixtureMode}, catalog ready ${ready}`).toBe(true);
}

/**
 * Once per worker (= per project): the fixture cookie if the server accepts it, otherwise a REAL
 * sign-in through the app's own auth route (/api/v1/auth/sign-in/email, same-origin JSON). The
 * request body is never part of a step title. The resulting state stays in memory only.
 */
async function ensureAuth(browser: Browser, info: TestInfo): Promise<{ state: AuthState; mode: AuthMode }> {
  if (workerAuth && workerAuth.project === info.project.name) return workerAuth;
  const fx = loadFixture(info.project.name);
  const base = loopbackBase(info);
  const context = await browser.newContext(contextOptions(info, false));
  try {
    const page = await context.newPage();
    let mode: AuthMode | null = null;
    let cookieRejected = false;
    if (fx.cookie) {
      await context.addCookies([{ name: fx.cookie.name, value: fx.cookie.value, url: base, httpOnly: true, sameSite: "Lax", secure: false }]);
      await page.goto("/app/pilote");
      const probe = await apiGet(page, "/api/v2/foundation");
      if (probe.status === 200) mode = "cookie";
      else if (probe.status === 401 || probe.status === 403) {
        cookieRejected = true;
        await context.clearCookies();
      } else expectFixtureProbe(probe); // 404 = the server gate is off: fail here with the status only
    }
    if (mode === null) {
      if (!fx.email || !fx.password) refuse(cookieRejected ? "the fixture cookie was refused and there is no email + password" : "no credential");
      const res = await context.request.post("/api/v1/auth/sign-in/email", {
        data: { email: fx.email, password: fx.password },
        headers: { Origin: base, Accept: "application/json" },
        failOnStatusCode: false,
        maxRedirects: 0,
      });
      let body: unknown = null;
      try {
        body = (await res.json()) as unknown;
      } catch {
        body = null;
      }
      const signedIn = res.ok() && isRecord(body) && body.status === "signed_in";
      if (!signedIn) refuse(`real sign-in did not open a session (status ${res.status()}, code ${safeCode(body) ?? "-"}; a second factor is not supported here)`);
      mode = cookieRejected ? "cookie-rejected+login" : "login";
      await page.goto("/app/pilote");
    }
    expectFixtureProbe(await apiGet(page, "/api/v2/foundation"));
    const state = await context.storageState();
    for (const c of state.cookies) if (c.value.length >= 6) registerSecret(c.value);
    workerAuth = { project: info.project.name, state, mode };
    return workerAuth;
  } finally {
    await context.close();
  }
}

async function openContext(browser: Browser, info: TestInfo, hasTouch: boolean): Promise<{ context: BrowserContext; page: Page; authMode: AuthMode }> {
  const auth = await ensureAuth(browser, info);
  const context = await browser.newContext({ ...contextOptions(info, hasTouch), storageState: auth.state });
  const page = await context.newPage();
  return { context, page, authMode: auth.mode };
}

/* ================================================================== summary (counts only) */

type Summary = {
  suite: "teka-v2-phase03-browser";
  project: string;
  test: string;
  result: "passed" | "failed";
  input: InputMode | "n/a";
  auth: AuthMode | "n/a";
  viewport: string;
  placement: string;
  initialRun: string;
  freshVia: string;
  retriesSampled: number;
  reloads: number;
  replays: number;
  escapeChecks: number;
  tabPresses: number;
  quantityGroupsChecked: number;
  historyBeforeReplay: number | null;
  historyAfterReplay: number | null;
  openStatuses: Record<string, number>;
  enrollStatuses: Record<string, number>;
  audio: { available: number; missing: number };
  axe: { label: string; violations: string[] }[];
  counts: Record<string, number>;
};

function newSummary(info: TestInfo, label: string): Summary {
  const vp = info.project.use.viewport;
  return {
    suite: "teka-v2-phase03-browser",
    project: info.project.name,
    test: label,
    result: "failed",
    input: "n/a",
    auth: "n/a",
    viewport: vp ? `${vp.width}x${vp.height}` : "default",
    placement: "n/a",
    initialRun: "n/a",
    freshVia: "n/a",
    retriesSampled: 0,
    reloads: 0,
    replays: 0,
    escapeChecks: 0,
    tabPresses: 0,
    quantityGroupsChecked: 0,
    historyBeforeReplay: null,
    historyAfterReplay: null,
    openStatuses: {},
    enrollStatuses: {},
    audio: { available: 0, missing: 0 },
    axe: [],
    counts: {},
  };
}

function inc(rec: Record<string, number>, key: string | number): void {
  rec[String(key)] = (rec[String(key)] ?? 0) + 1;
}

function writeSummary(sum: Summary): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const project = sum.project.replace(/[^a-z0-9-]/gi, "_");
  writeFileSync(path.join(OUT_DIR, `summary-${project}-${sum.test}.json`), `${JSON.stringify(sum, null, 1)}\n`, { mode: 0o600 });
  // Counts, enums, status codes and axe rule ids only (and the worker output is redacted anyway).
  console.info(`[teka-v2-pilot] ${JSON.stringify(sum)}`);
}

/* ================================================================== input driver */

type InputMode = "pointer" | "keyboard" | "touch";

class Driver {
  tabPresses = 0;

  constructor(
    readonly page: Page,
    readonly mode: InputMode,
    private readonly tabKey: "Tab" | "Alt+Tab",
  ) {}

  /** Pointer click, touch tap, or keyboard (Tab traversal to the control, then Enter). */
  async activate(target: Locator): Promise<void> {
    await expect(target).toBeVisible();
    if (this.mode === "pointer") return target.click();
    if (this.mode === "touch") return target.tap();
    await this.reach(target);
    await this.page.keyboard.press("Enter");
  }

  async press(key: string): Promise<void> {
    await this.page.keyboard.press(key);
  }

  /** Radio choice: click / tap, or keyboard (Tab into the group, arrows to the option, Space). */
  async select(radio: Locator): Promise<void> {
    await expect(radio).toBeVisible();
    if (this.mode === "pointer") {
      await radio.check();
    } else if (this.mode === "touch") {
      await radio.tap();
    } else {
      const name = await radio.getAttribute("name");
      if (!name || !/^[a-z-]{1,40}$/.test(name)) refuse("radio without a usable group name");
      const group = this.page.locator(`input[type="radio"][name="${name}"]`);
      const checked = this.page.locator(`input[type="radio"][name="${name}"]:checked`);
      await this.reach((await checked.count()) > 0 ? checked.first() : group.first());
      const count = await group.count();
      for (let i = 0; i < count; i++) {
        if (await radio.evaluate((el) => el === document.activeElement)) break;
        await this.page.keyboard.press("ArrowDown");
      }
      if (!(await radio.isChecked())) await this.page.keyboard.press("Space");
    }
    await expect(radio).toBeChecked();
  }

  /**
   * Real keyboard traversal: Tab (or Shift+Tab when the target comes earlier in the document)
   * until the target holds the focus. Bounded by MAX_TABS; Alt+Tab on WebKit (Safari's
   * "every control" traversal).
   */
  async reach(target: Locator): Promise<void> {
    await expect(target).toBeVisible();
    const handle = await target.elementHandle();
    if (!handle) refuse("control vanished before keyboard traversal");
    try {
      for (let i = 0; i <= MAX_TABS; i++) {
        const rel = await handle.evaluate((el) => {
          const a = document.activeElement;
          if (a === el) return 0;
          if (!a || a === document.body || a === document.documentElement) return 1;
          return a.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING ? -1 : 1;
        });
        if (rel === 0) return;
        if (i === MAX_TABS) break;
        await this.page.keyboard.press(rel < 0 ? `Shift+${this.tabKey}` : this.tabKey);
        this.tabPresses++;
      }
    } finally {
      await handle.dispose();
    }
    refuse(`keyboard: the Tab order did not reach the control within ${MAX_TABS} presses`);
  }
}

/* ================================================================== locators and page helpers */

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const button = (scope: Locator | Page, name: string) => scope.getByRole("button", { name, exact: true });
const heading = (scope: Locator | Page, name: string) => scope.getByRole("heading", { name, exact: true });
const playerRegion = (page: Page) => page.getByRole("region", { name: COPY.playerRegion, exact: true });

const childHome = (page: Page) => page.locator(".teka-phase01 > .screen.screen--home");
const parentZone = (page: Page) => page.locator(".teka-phase01 > .screen.screen--parent");
const playButton = (page: Page) => childHome(page).locator(".hero__action > button.play-btn");
/** Parent-zone plan entry only (the child home's day tiles are also list items with the title). */
function planItem(page: Page, title: string): Locator {
  return parentZone(page)
    .locator("li")
    .filter({ has: page.getByRole("heading", { level: 3, name: title, exact: true }) });
}
const planStatus = (plan: Locator) => plan.locator("strong");
/** Child-home day tile of one lesson. */
const dayTile = (page: Page, title: string) =>
  childHome(page)
    .locator("section.today li.act-item")
    .filter({ has: page.getByRole("heading", { level: 3, name: title, exact: true }) });
/** « Commencer / Reprendre / Recommencer » + a screen-reader suffix (lesson title and child's name). */
const planButton = (plan: Locator, label: string) => plan.getByRole("button", { name: new RegExp(`^${esc(label)}(\\s|$)`) });
/** compare_quantities: named by the label, followed by the described count. */
const compareButton = (r: Locator, label: string) => r.getByRole("button", { name: new RegExp(`^${esc(label)}(\\s|$)`) });

function answerButton(r: Locator, a: Act, which: "correct" | "wrong"): Locator {
  if (a.kind === "listen_and_choose") {
    const c = a.params.choices.find((ch) => (which === "correct" ? ch.key === a.params.correctKey : ch.key !== a.params.correctKey));
    if (!c) refuse("authored choice missing");
    return r.getByRole("button", { name: c.labelFr, exact: true });
  }
  if (a.kind === "compare_quantities") return compareButton(r, (which === "correct" ? correctGroup(a) : wrongGroup(a)).labelFr);
  refuse("sort_by_group has no single answer button");
}

/** Marks the fixture child's link on /app/pilote (matched by pathname in the page, nothing printed). */
async function markChildLink(page: Page, childId: string): Promise<boolean> {
  return page.evaluate((id) => {
    const want = `/app/pilote/${id}`.toLowerCase();
    const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((a) => new URL(a.href).pathname.toLowerCase() === want);
    for (const a of links) a.setAttribute("data-e2e-pilot-target", "1");
    return links.length === 1;
  }, childId);
}

async function childView(page: Page, childId: string, lesson?: string): Promise<PilotChildViewWire> {
  const r = await apiGet(page, pilotChildPath(childId, lesson ?? null));
  expect(r.status, "pilot child view HTTP status").toBe(200);
  const parsed = pilotChildViewWire.safeParse(r.body);
  if (!parsed.success) {
    refuse(`pilot child view did not parse (at: ${parsed.error.issues.slice(0, 5).map((i) => i.path.join(".")).join(", ")})`);
  }
  return parsed.data;
}

type PostResult = { status: number; ok: boolean; code: string | null; fields: string[] };

/** Runs `action` and returns the matching same-origin POST answer (status and problem codes only). */
async function withPost(page: Page, pathname: string, kind: "open" | "enroll", action: () => Promise<void>): Promise<PostResult> {
  const waiting = page.waitForResponse((res) => {
    const req = res.request();
    if (req.method() !== "POST" || new URL(res.url()).pathname !== pathname) return false;
    return kind === "enroll" || (req.postData() ?? "").includes('"type":"open"');
  });
  await action();
  const res = await waiting;
  let body: unknown;
  try {
    body = (await res.json()) as unknown;
  } catch {
    body = null;
  }
  return { status: res.status(), ok: res.ok(), code: safeCode(body), fields: safeFields(body) };
}

function expectPostOk(r: PostResult, label: string): void {
  expect(r.ok, `${label}: HTTP ${r.status} ${r.code ?? "-"} [${r.fields.join(",")}]`).toBe(true);
}

/** axe WCAG 2.x A/AA + the suite's structure checks. Only rule ids, impacts and node counts are kept. */
async function axeScan(page: Page, label: string, sum: Summary): Promise<void> {
  const structure = await page.evaluate(() => ({
    h1: document.querySelectorAll("h1").length,
    main: document.querySelectorAll("main").length,
    lang: document.documentElement.lang.toLowerCase().startsWith("fr"),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const ids = result.violations.map((v) => `${v.id}:${v.impact ?? "none"}:${v.nodes.length}`);
  sum.axe.push({ label, violations: ids });
  expect(structure.h1 === 1 && structure.main === 1 && structure.lang, `${label}: one h1, one main, lang fr`).toBe(true);
  expect(structure.overflow <= 0, `${label}: no horizontal overflow`).toBe(true);
  expect(ids, `${label}: axe WCAG 2.x A/AA violations`).toEqual([]);
}

/* ================================================================== player expectations */

async function expectProgress(r: Locator, i: number, n: number): Promise<void> {
  await expect(r.getByText(COPY.progress(i + 1, n), { exact: true })).toBeAttached();
}

/** The Phase 01 lesson composition: game bar, one dot per activity, stage, Oka's footer. */
async function expectPlayerShell(r: Locator, n: number): Promise<void> {
  const screen = r.locator(".screen.screen--player.grade-ps");
  await expect(screen).toBeVisible();
  for (const c of [".ctl--pause", ".ctl--replay", ".ctl--mute"]) await expect(screen.locator(`header.player-bar button${c}`)).toBeVisible();
  await expect(screen.locator("ol.dots > li.dot")).toHaveCount(n);
  await expect(screen.locator("section.stage")).toBeVisible();
  await expect(screen.locator("footer.player-foot")).toBeVisible();
}

async function expectIntro(r: Locator, a: Act, i: number, n: number, focus = false): Promise<void> {
  await expectPlayerShell(r, n);
  await expectProgress(r, i, n);
  const h = heading(r, COPY.introHeading);
  await expect(h).toBeVisible();
  if (focus) await expect(h).toBeFocused();
  await expect(r.locator("figcaption")).toHaveText(a.introFr);
  await expect(button(r, COPY.start)).toBeVisible();
}

async function expectPractice(r: Locator, a: Act, i: number, n: number, focus: boolean): Promise<void> {
  await expectProgress(r, i, n);
  const h = heading(r, COPY.practiceHeading);
  await expect(h).toBeVisible();
  if (focus) await expect(h).toBeFocused();
  await expect(r.getByText(a.promptFr, { exact: true })).toBeVisible();
}

async function expectRetry(r: Locator, a: Act): Promise<void> {
  const h = heading(r, COPY.feedbackRetryHeading);
  await expect(h).toBeVisible();
  await expect(h).toBeFocused();
  await expect(r.getByText(a.retryFr, { exact: true })).toBeVisible();
  await expect(button(r, COPY.tryAgain)).toBeVisible();
}

async function expectSolved(r: Locator, a: Act, last: boolean, focus = true): Promise<void> {
  const h = heading(r, COPY.feedbackPositiveHeading);
  await expect(h).toBeVisible();
  if (focus) await expect(h).toBeFocused();
  await expect(r.getByText(a.positiveFr, { exact: true })).toBeVisible();
  await expect(button(r, last ? COPY.finish : COPY.next)).toBeVisible();
}

async function expectCompletion(r: Locator, lesson: AuthoredLesson, focus: boolean): Promise<void> {
  const h = heading(r, COPY.completeHeading);
  await expect(h).toBeVisible();
  if (focus) await expect(h).toBeFocused();
  await expect(r.getByText(COPY.completeChildMessage, { exact: true })).toBeVisible();
  await expect(r.getByText(COPY.completeLead, { exact: true })).toBeVisible();
  await expect(r.getByText(lesson.parentSummaryFr, { exact: true })).toBeVisible();
  await expect(r.getByRole("listitem")).toHaveText(lesson.activities.map((a) => a.promptFr));
  await expect(r.getByText(COPY.completeNote, { exact: true })).toBeVisible();
  await expect(r.getByText(/^Activité \d+ sur \d+$/)).toHaveCount(0);
}

/** The large speaker: idle on arrival (nothing plays by itself); without media, disabled with the text fallback. */
async function audioControl(r: Locator, sum: Summary): Promise<void> {
  const speaker = button(r, COPY.listen);
  await expect(speaker).toBeVisible();
  await expect(speaker).toHaveClass(/(^|\s)ctl--replay(\s|$)/);
  await expect(speaker).toHaveAttribute("data-audio-status", "idle");
  if ((await speaker.getAttribute("aria-disabled")) === "true") {
    sum.audio.missing++;
    await expect(r.getByText(COPY.audioMissing, { exact: true })).toBeVisible();
  } else {
    sum.audio.available++;
  }
}

async function helpToggle(d: Driver, r: Locator, a: Act): Promise<void> {
  const help = button(r, COPY.help);
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await d.activate(help);
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await expect(r.getByText(a.helpFr, { exact: true })).toBeVisible();
  await d.activate(help);
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await expect(r.getByText(a.helpFr, { exact: true })).toBeHidden();
}

/** The same canvas, the same item size, exactly `quantity` marks, and the count as the accessible description. */
async function quantityVisuals(r: Locator, a: CompareAct, sum: Summary): Promise<void> {
  const seen: { viewBox: string | null; hidden: boolean; marks: number; sizes: string[]; w: number; h: number; cls: string }[] = [];
  for (const g of a.params.groups) {
    const btn = compareButton(r, g.labelFr);
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAccessibleDescription(new RegExp(`^${g.quantity}\\s+fois la même image`));
    const m = await btn.evaluate((el) => {
      const svg = el.querySelector("svg");
      const marks = svg ? [...svg.querySelectorAll("image, circle")] : [];
      const sizes = new Set(marks.map((x) => (x.tagName.toLowerCase() === "image" ? `${x.getAttribute("width")}x${x.getAttribute("height")}` : `r${x.getAttribute("r")}`)));
      const box = svg?.getBoundingClientRect();
      return {
        viewBox: svg?.getAttribute("viewBox") ?? null,
        hidden: svg?.getAttribute("aria-hidden") === "true",
        marks: marks.length,
        sizes: [...sizes],
        w: box ? Math.round(box.width) : 0,
        h: box ? Math.round(box.height) : 0,
        cls: el.getAttribute("class") ?? "",
      };
    });
    expect(m.marks === g.quantity, `${a.key}/${g.key}: the drawing shows the authored quantity`).toBe(true);
    seen.push(m);
    sum.quantityGroupsChecked++;
  }
  const first = nth(seen, 0);
  expect(
    seen.every((m) => m.viewBox === "0 0 100 100" && m.viewBox === first.viewBox && m.hidden),
    `${a.key}: every group uses the same decorative 100x100 canvas`,
  ).toBe(true);
  expect(seen.every((m) => m.sizes.length === 1 && m.sizes[0] === first.sizes[0]), `${a.key}: every item has the same size`).toBe(true);
  expect(seen.every((m) => m.w > 0 && Math.abs(m.w - first.w) <= 1 && Math.abs(m.h - first.h) <= 1), `${a.key}: canvases are drawn at the same size`).toBe(true);
  expect(seen.every((m) => m.cls === first.cls), `${a.key}: no group is styled differently before an answer`).toBe(true);
}

/* ================================================================== lesson actions */

type Kit = {
  page: Page;
  d: Driver;
  r: Locator;
  child: FixtureChild;
  lesson: AuthoredLesson;
  sum: Summary;
  apiPath: string;
  enrollPath: string;
  lessonVersionId: string;
  planRun: { stage: string; activityIndex: number } | null;
};

function sortControls(r: Locator, a: SortAct) {
  const groupLabel = new Map(a.params.groups.map((g) => [g.key, g.labelFr] as const));
  const itemLabel = new Map(a.params.items.map((i) => [i.key, i.labelFr] as const));
  return {
    item: (key: string) => r.getByRole("button", { name: itemLabel.get(key) ?? refuse("item"), exact: true }),
    target: (groupKey: string) => r.getByRole("button", { name: COPY.sortPlaceIn(groupLabel.get(groupKey) ?? refuse("group")), exact: true }),
    check: button(r, COPY.check),
  };
}

async function answerCorrect(k: Kit, a: Act): Promise<void> {
  if (a.kind !== "sort_by_group") return k.d.activate(answerButton(k.r, a, "correct"));
  const s = sortControls(k.r, a);
  for (const it of a.params.items) {
    await k.d.activate(s.item(it.key));
    await expect(s.item(it.key)).toHaveAttribute("aria-pressed", "true");
    await k.d.activate(s.target(it.groupKey));
    await expect(s.item(it.key)).toHaveAttribute("aria-pressed", "false");
  }
  await expect(k.r.getByText(COPY.sortTrayEmpty, { exact: true })).toBeVisible();
  await k.d.activate(s.check);
}

/** Correct answers from the stored position to the completion screen (used only to free a reused fixture). */
async function drainToCompletion(k: Kit, start: { stage: string; activityIndex: number }): Promise<void> {
  const A = k.lesson.activities;
  const n = A.length;
  let stage = start.stage;
  // Focus is only moved by the player after a stored transition, never on a resumed render.
  let moved = false;
  for (let i = start.activityIndex; i < n; i++) {
    const a = nth(A, i);
    if (stage === "intro") {
      await expectIntro(k.r, a, i, n, moved);
      await k.d.activate(button(k.r, COPY.start));
      stage = "practice";
      moved = true;
    }
    if (stage === "practice") {
      await expectPractice(k.r, a, i, n, moved);
      await answerCorrect(k, a);
      moved = true;
    }
    await expectSolved(k.r, a, i === n - 1, moved);
    await k.d.activate(button(k.r, i === n - 1 ? COPY.finish : COPY.next));
    stage = "intro";
    moved = true;
  }
  await expectCompletion(k.r, k.lesson, true);
}

/** The child home, default screen of a placed child: Phase 01 composition, no family shell, no parent plans. */
async function expectChildHome(k: Kit): Promise<void> {
  const home = childHome(k.page);
  await expect(home).toBeVisible();
  await expect(home).toHaveClass(k.child.grade === "GS" ? /(^|\s)grade-gs(\s|$)/ : /(^|\s)grade-ps(\s|$)/);
  await expect(home.locator("header.child-bar .who .who__name")).toBeVisible();
  await expect(home.locator("header.child-bar .who .chip")).toHaveText(GRADE_LABEL_FR[k.child.grade]);
  await expect(home.locator("section.hero .mascot.mascot--lg .bubble")).toBeVisible();
  await expect(playButton(k.page)).toBeVisible();
  await expect(dayTile(k.page, k.lesson.titleFr).locator("button.act-card")).toBeVisible();
  await expect(home.locator("nav.home-nav").getByRole("button", { name: C.parentZone, exact: true })).toBeVisible();
  await expect(parentZone(k.page)).toHaveCount(0);
  await expect(heading(k.page, C.placementHeading)).toHaveCount(0);
  await expect(k.page.locator(".sidebar:visible, .topbar:visible, .tabbar:visible")).toHaveCount(0);
}

/** Child home with this lesson's stored state: the big button and the day tile agree. */
async function expectHomeRun(k: Kit, status: string, label: string): Promise<void> {
  await expectChildHome(k);
  await expect(dayTile(k.page, k.lesson.titleFr).locator("strong")).toHaveText(status);
  await expect(playButton(k.page)).toHaveAccessibleName(C.playName(label, k.lesson.titleFr));
  // TEKA-V2-P07B: the big button shows its action (Jouer / Reprendre / Rejouer), the same word as its name.
  await expect(playButton(k.page).getByText(label, { exact: true })).toBeVisible();
}

/** « Pour les parents »: from the child home to the placement and the day's plans. */
async function openParentZone(k: Kit): Promise<void> {
  await k.d.activate(button(childHome(k.page), C.parentZone));
  await expect(parentZone(k.page)).toBeVisible();
  await expect(childHome(k.page)).toHaveCount(0);
  await expect(k.page.getByRole("heading", { level: 2, name: C.placementHeading, exact: true })).toBeVisible();
}

/** Leaves the game: « Pause » then « Quitter le jeu », back to the child home. */
async function quitGame(k: Kit): Promise<void> {
  await expect(button(k.page, C.childExit)).toHaveCount(0);
  await k.d.activate(button(k.r, COPY.pauseTitle));
  const dialog = k.r.getByRole("dialog", { name: COPY.pauseTitle, exact: true });
  await expect(dialog).toBeVisible();
  await expect(button(dialog, COPY.resume)).toBeFocused();
  await k.d.activate(button(dialog, COPY.quit));
  await expect(childHome(k.page)).toBeVisible();
  await expect(k.r).toHaveCount(0);
}

/** One activation on the chooser: the fixture child's card. */
async function chooseChild(k: Kit): Promise<void> {
  await k.page.goto("/app/pilote");
  await expect(k.page.getByRole("heading", { level: 1, name: C.entryTitle, exact: true })).toBeVisible();
  expect(await markChildLink(k.page, k.child.id), "the fixture child is listed exactly once on /app/pilote").toBe(true);
  await k.d.activate(k.page.locator("a[data-e2e-pilot-target]"));
  const want = `/app/pilote/${k.child.id}`;
  await k.page.waitForURL((u) => u.pathname.toLowerCase() === want);
}

/** Ends in the parent zone, whichever screen is the child's default. */
async function openChildPage(k: Kit): Promise<void> {
  await chooseChild(k);
  const name = k.page.getByRole("heading", { level: 1 });
  await expect(name).toBeAttached();
  registerPrivate(((await name.textContent()) ?? "").trim());
  const v = await childView(k.page, k.child.id);
  // Phase 07-A UX-B1: only a V2 enrollment opens the child home; a V1 level mapping opens the class confirmation.
  const placed = v.placement.source === "v2_enrollment";
  const homeByDefault = v.enabled && v.access.canWrite && placed;
  if (k.child.placed) expect(homeByDefault, "a child marked placed lands on the child home").toBe(true);
  if (homeByDefault) {
    await expect(childHome(k.page)).toBeVisible();
    await expect(parentZone(k.page)).toHaveCount(0);
    await expect(heading(k.page, C.placementHeading)).toHaveCount(0);
    await openParentZone(k);
  } else {
    await expect(parentZone(k.page)).toBeVisible();
    await expect(childHome(k.page)).toHaveCount(0);
    await expect(k.page.getByRole("heading", { level: 2, name: C.placementHeading, exact: true })).toBeVisible();
  }
}

/**
 * Chooser -> child home -> play in exactly two activations, on the fresh run: it is resumed, not
 * recreated, and stays at the first introduction.
 */
async function verifyTwoActivationsToPlay(k: Kit): Promise<void> {
  const n = k.lesson.activities.length;
  const before = (await childView(k.page, k.child.id, k.lessonVersionId)).session?.history.length ?? 0;
  await chooseChild(k); // activation 1
  await expectHomeRun(k, C.runProgress(0, n), C.resume);
  await expect(playButton(k.page)).toBeFocused();
  await axeScan(k.page, `${k.child.grade} child home`, k.sum);
  const res = await withPost(k.page, k.apiPath, "open", () => k.d.activate(playButton(k.page))); // activation 2
  inc(k.sum.openStatuses, res.status);
  expectPostOk(res, "play from the child home");
  expect(res.status, "playing from the home reopens the stored run").toBe(200);
  await expectIntro(k.r, nth(k.lesson.activities, 0), 0, n);
  const session = (await childView(k.page, k.child.id, k.lessonVersionId)).session;
  expect(session?.history.length === before, "playing from the home adds no attempt").toBe(true);
  expect(session?.snapshot?.stage === "intro" && session.snapshot.activityIndex === 0, "the run is still at the first introduction").toBe(true);
}

/** The owner places the child (fixture calendar, through the real form) only when it has no V2 placement yet. */
async function ensurePlacement(k: Kit): Promise<void> {
  const grade = k.child.grade;
  const v = await childView(k.page, k.child.id);
  expect(v.enabled, "the pilot is enabled in this fixture database").toBe(true);
  expect(v.access.canWrite, "the fixture adult may run lessons for this child").toBe(true);
  expect(v.date.day === PILOT_FIXTURE_DAY && v.date.source === "fixture", "the fixed pilot day").toBe(true);
  const p = v.placement;
  if (p.source === "v2_enrollment" && p.gradeCode === grade) {
    k.sum.placement = k.child.placed ? "fixture-placed" : "placed-by-an-earlier-run";
  } else {
    expect(k.child.placed, `fixture marks the child placed, but the pilot placement is ${p.source}/${p.gradeCode ?? "-"}`).toBe(false);
    expect(p.source !== "v2_enrollment", `already placed at ${p.gradeCode ?? "-"}: this suite never changes an existing V2 placement`).toBe(true);
    expect(v.access.canEnroll && (v.enrollmentOffer?.gradeCodes.includes(grade) ?? false), "the owner placement form offers the expected grade").toBe(true);
    await expect(k.page.getByRole("group", { name: C.enrollLegend, exact: true })).toBeVisible();
    await k.d.select(k.page.getByRole("radio", { name: GRADE_LABEL_FR[grade], exact: true }));
    const res = await withPost(k.page, k.enrollPath, "enroll", () => k.d.activate(button(k.page, C.enrollSubmit)));
    inc(k.sum.enrollStatuses, res.status);
    expectPostOk(res, "owner placement");
    await expect(k.page.getByText(new RegExp(`^(${esc(C.enrollDone)}|${esc(C.enrollUnchanged)})$`))).toBeVisible();
    const after = await childView(k.page, k.child.id);
    expect(after.placement.source === "v2_enrollment" && after.placement.gradeCode === grade, "the placement is stored as a V2 enrollment of the grade").toBe(true);
    k.sum.placement = "placed-now";
  }
  await expect(k.page.getByText(C.placement("v2_enrollment", GRADE_LABEL_FR[grade]), { exact: true })).toBeVisible();

  const view = await childView(k.page, k.child.id);
  const plan = view.plans.find((pl) => pl.titleFr === k.lesson.titleFr && pl.gradeCode === grade);
  expect(plan !== undefined, "the authored lesson is one of the day's plans").toBe(true);
  if (!plan) return;
  expect(plan.activityCount, "plan activity count").toBe(k.lesson.activities.length);
  k.lessonVersionId = plan.lessonVersionId;
  k.planRun = plan.run;
  await expect(planItem(k.page, k.lesson.titleFr)).toBeVisible();

  const session = (await childView(k.page, k.child.id, plan.lessonVersionId)).session;
  expect(session !== null, "the planned lesson's session is readable").toBe(true);
  if (!session) return;
  expect(contentDiffs(session.lesson.content as unknown as AuthoredLesson, k.lesson), "served lesson differs from the authored descriptor at").toEqual([]);
}

/**
 * Starts a FRESH run whatever the reused fixture holds: never opened -> « Commencer » (201);
 * completed -> « Recommencer » (replay); in progress -> « Reprendre », finish with correct answers,
 * then « Recommencer cette leçon ». Ends on the first introduction, checked on the server.
 */
async function prepareFreshRun(k: Kit): Promise<void> {
  const plan = planItem(k.page, k.lesson.titleFr);
  const n = k.lesson.activities.length;
  const run = k.planRun;
  if (run === null) {
    k.sum.initialRun = "none";
    await expect(planStatus(plan)).toHaveText(C.runNone);
    const res = await withPost(k.page, k.apiPath, "open", () => k.d.activate(planButton(plan, C.start)));
    inc(k.sum.openStatuses, res.status);
    expectPostOk(res, "first open");
    expect(res.status, "a first open creates the run").toBe(201);
    k.sum.freshVia = "start";
  } else if (run.stage === "complete") {
    k.sum.initialRun = "complete";
    await expect(planStatus(plan)).toHaveText(C.runComplete);
    const res = await withPost(k.page, k.apiPath, "open", () => k.d.activate(planButton(plan, C.replay)));
    inc(k.sum.openStatuses, res.status);
    expectPostOk(res, "replay of the reused fixture's completed run (FAMILY_API.md mismatch 1 when replay_unavailable)");
    k.sum.replays++;
    k.sum.freshVia = "replay";
  } else {
    k.sum.initialRun = "in_progress";
    await expect(planStatus(plan)).toHaveText(C.runProgress(run.activityIndex, n));
    const res = await withPost(k.page, k.apiPath, "open", () => k.d.activate(planButton(plan, C.resume)));
    inc(k.sum.openStatuses, res.status);
    expectPostOk(res, "resume of the reused fixture's run");
    expect(res.status, "a resume reopens the stored run").toBe(200);
    await drainToCompletion(k, run);
    const again = await withPost(k.page, k.apiPath, "open", () => k.d.activate(button(k.r, C.completionReplay)));
    inc(k.sum.openStatuses, again.status);
    expectPostOk(again, "replay after finishing the reused run (FAMILY_API.md mismatch 1 when replay_unavailable)");
    k.sum.replays++;
    k.sum.freshVia = "finish-then-replay";
  }
  await expectIntro(k.r, nth(k.lesson.activities, 0), 0, n);
  const s = (await childView(k.page, k.child.id, k.lessonVersionId)).session?.snapshot ?? null;
  expect(s !== null && s.stage === "intro" && s.activityIndex === 0, "the fresh run is stored at the first introduction").toBe(true);
}

/** Completion summary, persisted completion (server + reload), ONE separate replay attempt, then the exit. */
async function verifyCompletionAndReplay(k: Kit, via: "plan" | "completion", finalExit: "child" | "parent"): Promise<void> {
  const { page, d, r } = k;
  const A = k.lesson.activities;
  const n = A.length;
  const plan = planItem(page, k.lesson.titleFr);
  let before = 0;

  await secretStep("completion summary, stored as complete, still shown after a reload", async () => {
    await expectCompletion(r, k.lesson, true);
    const profile = r.getByRole("link", { name: C.parentExit, exact: true });
    await expect(profile).toBeVisible();
    const profilePath = await profile.evaluate((el) => new URL((el as HTMLAnchorElement).href).pathname.toLowerCase());
    expect(profilePath === `/app/enfants/${k.child.id}/modifier`, "the completion screen links to the child's profile").toBe(true);
    await axeScan(page, `${k.child.grade} completion`, k.sum);
    const session = (await childView(page, k.child.id, k.lessonVersionId)).session;
    expect(session !== null && session.snapshot?.stage === "complete", "the run is stored as complete").toBe(true);
    const h = session?.history ?? [];
    const newest = h[0];
    expect(newest !== undefined && newest.stage === "complete" && newest.completedAt !== null, "the newest attempt is the completed one").toBe(true);
    before = h.length;
    await page.reload();
    k.sum.reloads++;
    await expectCompletion(r, k.lesson, false);
  });

  await secretStep(`replay as a separate attempt (from the ${via})`, async () => {
    let res: PostResult;
    if (via === "completion") {
      res = await withPost(page, k.apiPath, "open", () => d.activate(button(r, C.completionReplay)));
    } else {
      await d.activate(button(r, C.completionBack));
      await expectHomeRun(k, C.runComplete, C.playAgain);
      await openParentZone(k);
      await expect(planStatus(plan)).toHaveText(C.runComplete);
      await axeScan(page, `${k.child.grade} parent plans (complete)`, k.sum);
      res = await withPost(page, k.apiPath, "open", () => d.activate(planButton(plan, C.replay)));
    }
    inc(k.sum.openStatuses, res.status);
    expectPostOk(res, "replay open (FAMILY_API.md mismatch 1 when replay_unavailable)");
    k.sum.replays++;
    await expectIntro(r, nth(A, 0), 0, n);

    const session = (await childView(page, k.child.id, k.lessonVersionId)).session;
    const h = session?.history ?? [];
    k.sum.historyBeforeReplay = before;
    k.sum.historyAfterReplay = h.length;
    expect(h.length === before + 1, `a replay adds exactly one attempt (before ${before}, after ${h.length})`).toBe(true);
    const [newest, previous] = h;
    expect(newest?.replay === true && newest.completedAt === null && newest.stage === "intro", "the newest attempt is the replay, open at the first introduction").toBe(true);
    expect(previous !== undefined && previous.completedAt !== null && previous.stage === "complete", "the previous attempt stays complete").toBe(true);
    const s = session?.snapshot;
    expect(s?.stage === "intro" && s.activityIndex === 0, "the stored snapshot is the replay's, not the completed run's").toBe(true);

    await page.reload();
    k.sum.reloads++;
    await expectIntro(r, nth(A, 0), 0, n);
  });

  await secretStep(`${finalExit} exit keeps the replay run`, async () => {
    await quitGame(k);
    await expectHomeRun(k, C.runProgress(0, n), C.resume);
    await openParentZone(k);
    await expect(planStatus(plan)).toHaveText(C.runProgress(0, n));
    await expect(planButton(plan, C.resume)).toBeVisible();
    if (finalExit === "parent") {
      await d.activate(parentZone(page).getByRole("link", { name: C.childProfile, exact: true }));
      const want = `/app/enfants/${k.child.id}/modifier`; // TEKA-V2-P07B: the V2 profile is the edit page
      await page.waitForURL((u) => u.pathname.toLowerCase() === want);
    }
    const p = (await childView(page, k.child.id)).plans.find((pl) => pl.lessonVersionId === k.lessonVersionId);
    expect(p?.run?.stage === "intro" && p.run.activityIndex === 0, "the replay run stays stored at the first introduction").toBe(true);
  });
}

/* ================================================================== grade flows */

/** PS, pointer: help, retry sample, reloads, pause (child exit) and resume, completion, plan replay, parent exit. */
async function psFlow(k: Kit): Promise<void> {
  const { page, d, r } = k;
  const A = k.lesson.activities;
  const n = A.length;

  await secretStep("PS activity 1: speaker, help, a retry, then the right image", async () => {
    const a = nth(A, 0);
    await expectIntro(r, a, 0, n);
    await audioControl(r, k.sum);
    await axeScan(page, "PS intro", k.sum);
    await d.activate(button(r, COPY.start));
    await expectPractice(r, a, 0, n, true);
    await helpToggle(d, r, a);
    await d.activate(answerButton(r, a, "wrong"));
    await expectRetry(r, a);
    k.sum.retriesSampled++;
    await axeScan(page, "PS retry feedback", k.sum);
    await d.activate(button(r, COPY.tryAgain));
    await expect(heading(r, COPY.feedbackRetryHeading)).toBeHidden();
    await d.activate(answerButton(r, a, "correct"));
    await expectSolved(r, a, false);
    await axeScan(page, "PS positive feedback", k.sum);
    await d.activate(button(r, COPY.next));
  });

  await secretStep("PS activity 2: reload at the introduction and in practice, pause, resume", async () => {
    const a = nth(A, 1);
    await expectIntro(r, a, 1, n, true);
    await page.reload();
    k.sum.reloads++;
    await expectIntro(r, a, 1, n);
    await d.activate(button(r, COPY.start));
    await expectPractice(r, a, 1, n, true);
    await page.reload();
    k.sum.reloads++;
    await expectPractice(r, a, 1, n, false);

    // Pause then quit keeps the run; the home and the plans show where it stopped.
    await quitGame(k);
    await expectHomeRun(k, C.runProgress(1, n), C.resume);
    await openParentZone(k);
    const plan = planItem(page, k.lesson.titleFr);
    await expect(planStatus(plan)).toHaveText(C.runProgress(1, n));
    const s = (await childView(page, k.child.id, k.lessonVersionId)).session?.snapshot ?? null;
    expect(s !== null && s.stage === "practice" && s.activityIndex === 1, "the paused run is stored at activity 2, in practice").toBe(true);
    await axeScan(page, "PS parent plans (paused)", k.sum);
    const res = await withPost(page, k.apiPath, "open", () => d.activate(planButton(plan, C.resume)));
    inc(k.sum.openStatuses, res.status);
    expectPostOk(res, "resume after the pause");
    expect(res.status, "a resume reopens the stored run").toBe(200);
    await expectPractice(r, a, 1, n, false);
    await d.activate(answerButton(r, a, "correct"));
    await expectSolved(r, a, n === 2);
    await d.activate(button(r, n === 2 ? COPY.finish : COPY.next));
  });

  await secretStep("PS remaining activities, then « Terminer »", async () => {
    for (let i = 2; i < n; i++) {
      const a = nth(A, i);
      await expectIntro(r, a, i, n, true);
      await d.activate(button(r, COPY.start));
      await expectPractice(r, a, i, n, true);
      await d.activate(answerButton(r, a, "correct"));
      await expectSolved(r, a, i === n - 1);
      await d.activate(button(r, i === n - 1 ? COPY.finish : COPY.next));
    }
  });

  await verifyCompletionAndReplay(k, "plan", "parent");
}

/** MS sorting by keyboard only: pick with Space, place with Enter, focus follow-up, retry keeps placements. */
async function sortByKeyboard(k: Kit, a: SortAct, opts: { wrongFirst?: boolean; escape?: boolean }): Promise<void> {
  const { d, r } = k;
  const s = sortControls(r, a);
  const items = a.params.items;
  const first = nth(items, 0);

  if (opts.escape) {
    await d.reach(s.item(first.key));
    await d.press("Space");
    await expect(s.item(first.key)).toHaveAttribute("aria-pressed", "true");
    await d.press("Escape");
    await expect(s.item(first.key)).toHaveAttribute("aria-pressed", "false");
    await expect(r.getByRole("dialog")).toHaveCount(0); // Escape put the image down; it did not pause
    k.sum.escapeChecks++;
  }

  const other = (groupKey: string) => (a.params.groups.find((g) => g.key !== groupKey) ?? refuse("second group")).key;
  for (let i = 0; i < items.length; i++) {
    const it = nth(items, i);
    const dest = opts.wrongFirst && i === 0 ? other(it.groupKey) : it.groupKey;
    await d.reach(s.item(it.key));
    await d.press("Space");
    await expect(s.item(it.key)).toHaveAttribute("aria-pressed", "true");
    await d.reach(s.target(dest));
    await d.press("Enter");
    const next = items[i + 1];
    // Documented focus follow-up: the next image still to sort, or « Vérifier » when all are placed.
    await expect(next ? s.item(next.key) : s.check).toBeFocused();
  }
  await expect(r.getByText(COPY.sortTrayEmpty, { exact: true })).toBeVisible();
  await d.press("Enter"); // « Vérifier » holds the focus

  if (opts.wrongFirst) {
    await expectRetry(r, a);
    k.sum.retriesSampled++;
    await axeScan(k.page, "MS retry feedback", k.sum);
    await d.reach(button(r, COPY.tryAgain));
    await d.press("Enter");
    await expect(heading(r, COPY.feedbackRetryHeading)).toBeHidden();
    await expect(s.target(nth(a.params.groups, 0).key)).toBeFocused();
    // Placements are kept after a retry: only the misplaced image moves.
    await expect(r.getByText(COPY.sortTrayEmpty, { exact: true })).toBeVisible();
    await d.reach(s.item(first.key));
    await d.press("Enter");
    await expect(s.item(first.key)).toHaveAttribute("aria-pressed", "true");
    await expect(button(r, COPY.sortBackToTray)).toBeVisible();
    await d.reach(s.target(first.groupKey));
    await d.press("Enter");
    await expect(s.check).toBeFocused();
    await d.press("Enter");
  }
}

async function msFlow(k: Kit): Promise<void> {
  const { page, d, r } = k;
  const A = k.lesson.activities;
  const n = A.length;
  for (let i = 0; i < n; i++) {
    const a = nth(A, i);
    if (a.kind !== "sort_by_group") refuse("MS lesson must be sorting");
    await secretStep(`MS activity ${i + 1} by keyboard${i === 0 ? " (retry sample)" : i === 1 ? " (Escape put-down)" : ""}`, async () => {
      await expectIntro(r, a, i, n, i > 0);
      if (i === 0) await axeScan(page, "MS intro", k.sum);
      await d.reach(button(r, COPY.start));
      await d.press("Enter");
      await expectPractice(r, a, i, n, true);
      if (i === 0) await axeScan(page, "MS practice (sorting)", k.sum);
      await sortByKeyboard(k, a, { wrongFirst: i === 0, escape: i === 1 });
      await expectSolved(r, a, i === n - 1);
      await d.reach(button(r, i === n - 1 ? COPY.finish : COPY.next));
      await d.press("Enter");
    });
  }
  await verifyCompletionAndReplay(k, "completion", "child");
}

/** GS, touch (keyboard fallback): quantity drawings checked on every activity, retry sample on the first. */
async function gsFlow(k: Kit): Promise<void> {
  const { page, d, r } = k;
  const A = k.lesson.activities;
  const n = A.length;
  for (let i = 0; i < n; i++) {
    const a = nth(A, i);
    if (a.kind !== "compare_quantities") refuse("GS lesson must be quantity comparison");
    await secretStep(`GS activity ${i + 1} (${k.d.mode})${i === 0 ? " with a retry" : ""}`, async () => {
      await expectIntro(r, a, i, n, i > 0);
      await d.activate(button(r, COPY.start));
      await expectPractice(r, a, i, n, true);
      await quantityVisuals(r, a, k.sum);
      if (i === 0) {
        await axeScan(page, "GS practice (quantities)", k.sum);
        await d.activate(answerButton(r, a, "wrong"));
        await expectRetry(r, a);
        k.sum.retriesSampled++;
        await d.activate(button(r, COPY.tryAgain));
        await expect(heading(r, COPY.feedbackRetryHeading)).toBeHidden();
      }
      await d.activate(answerButton(r, a, "correct"));
      await expectSolved(r, a, i === n - 1);
      await d.activate(button(r, i === n - 1 ? COPY.finish : COPY.next));
    });
  }
  await verifyCompletionAndReplay(k, "plan", "child");
}

/* ================================================================== runner */

async function runGrade(browser: Browser, info: TestInfo, grade: PilotGrade, mode: "pointer" | "keyboard" | "touch-or-keyboard", flow: (k: Kit) => Promise<void>): Promise<void> {
  info.setTimeout(300_000);
  const sum = newSummary(info, grade);
  let context: BrowserContext | null = null;
  let driver: Driver | null = null;
  try {
    // A sync throw inside .then() becomes a rejection, so secretStep still redacts fixture errors.
    const fx = await secretStep("load the private fixture", () => Promise.resolve().then(() => loadFixture(info.project.name)));
    const child = childOf(fx, grade);
    const authored = loadAuthored(grade);
    const wantTouch = mode === "touch-or-keyboard" && info.project.name !== "firefox";
    const opened = await secretStep("open an authenticated browser context", () => openContext(browser, info, wantTouch));
    context = opened.context;
    sum.auth = opened.authMode;
    const page = opened.page;
    let input: InputMode = mode === "pointer" ? "pointer" : "keyboard";
    if (mode === "touch-or-keyboard" && wantTouch && (await page.evaluate(() => navigator.maxTouchPoints > 0))) input = "touch";
    sum.input = input;
    driver = new Driver(page, input, info.project.name === "webkit" ? "Alt+Tab" : "Tab");
    const k: Kit = {
      page,
      d: driver,
      r: playerRegion(page),
      child,
      lesson: authored.lesson,
      sum,
      apiPath: pilotChildPath(child.id),
      enrollPath: pilotEnrollmentPath(child.id),
      lessonVersionId: "",
      planRun: null,
    };
    await secretStep("open the child's pilot page from the entry list", () => openChildPage(k));
    await secretStep("placement (the owner places the child only if unplaced)", () => ensurePlacement(k));
    await secretStep("start a fresh run (start, replay, or finish-then-replay on a reused fixture)", () => prepareFreshRun(k));
    await secretStep("chooser, child home, play: two activations", () => verifyTwoActivationsToPlay(k));
    await flow(k);
    sum.result = "passed";
  } finally {
    sum.tabPresses = driver?.tabPresses ?? 0;
    if (context) await context.close().catch(() => undefined);
    writeSummary(sum);
  }
}

/* ================================================================== tests */

test.describe("TEKA V2 Phase 03 family pilot (fixture app, browser)", () => {
  // trace / screenshot / video are "off" for the whole suite in playwright.pilot.config.ts
  // (top-level `use`); Playwright forbids setting them in a describe group.

  test("preflight: fixture gate, authenticated V2 probe, entry list of the three fixture children", async ({ browser }, info) => {
    const sum = newSummary(info, "preflight");
    let context: BrowserContext | null = null;
    try {
      const fx = await secretStep("load and validate the private fixture", () => Promise.resolve().then(() => loadFixture(info.project.name)));
      for (const g of PILOT_GRADES) loadAuthored(g);
      const opened = await secretStep("authenticate (cookie or real sign-in) and check the V2 fixture probe", () => openContext(browser, info, false));
      context = opened.context;
      sum.auth = opened.authMode;
      const page = opened.page;
      await secretStep("the entry list shows the three fixture children", async () => {
        await page.goto("/app/pilote");
        await expect(page.getByRole("heading", { level: 1, name: C.entryTitle, exact: true })).toBeVisible();
        let listed = 0;
        for (const c of fx.children) if (await markChildLink(page, c.id)) listed++;
        sum.counts.listedChildren = listed;
        expect(listed, "fixture children listed on /app/pilote").toBe(3);
        await axeScan(page, "entry list", sum);
      });
      await secretStep("each fixture child: pilot enabled and writable on the fixed day; states counted", async () => {
        for (const c of fx.children) {
          const v = await childView(page, c.id);
          expect(v.enabled && v.access.canWrite && v.date.day === PILOT_FIXTURE_DAY, "pilot enabled, writable, fixed day").toBe(true);
          inc(sum.counts, `placement_${v.placement.source}`);
          if (c.placed) {
            expect(v.placement.source === "v2_enrollment" && v.placement.gradeCode === c.grade, "a child marked placed has its V2 placement").toBe(true);
          }
          const title = loadAuthored(c.grade).lesson.titleFr;
          const p = v.plans.find((pl) => pl.titleFr === title);
          inc(sum.counts, `run_${!p ? "not_planned_yet" : p.run === null ? "none" : p.run.stage === "complete" ? "complete" : "in_progress"}`);
        }
      });
      sum.result = "passed";
    } finally {
      if (context) await context.close().catch(() => undefined);
      writeSummary(sum);
    }
  });

  test("PS, pointer: whole lesson with help, retry, reloads, pause/resume, persisted completion, replay, parent exit", async ({ browser }, info) => {
    await runGrade(browser, info, "PS", "pointer", psFlow);
  });

  test("MS, keyboard only: placement if unplaced, sorting with focus follow-up, retry, Escape, persisted completion, replay", async ({ browser }, info) => {
    await runGrade(browser, info, "MS", "keyboard", msFlow);
  });

  test("GS, touch (keyboard fallback): quantity drawings, retry, persisted completion, replay", async ({ browser }, info) => {
    await runGrade(browser, info, "GS", "touch-or-keyboard", gsFlow);
  });
});
