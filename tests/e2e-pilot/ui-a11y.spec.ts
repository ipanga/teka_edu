/**
 * TEKA-V2-P07D: UI consistency and targeted accessibility checks across the family, staff and Superadmin areas, plus the
 * TD-7 onboarding navigation (V2 adult: V2 menu; V1 / V2 off: the V1 menu, unchanged).
 * Config: playwright.ui-a11y.config.ts (env documented there). Fictional accounts only; reads only, except two new
 * fictional registrations (@exemple.test) and their households for the onboarding tests.
 *
 * Per page and viewport (390, 768, 1440): HTTP 200, no page error, no horizontal overflow, one <main>, one <h1>, every
 * <nav> named, no heading level skipped downwards, axe-core 4.14 (already installed: @axe-core/playwright) with the WCAG
 * 2.0/2.1/2.2 A and AA tags (includes color-contrast, label, button-name, link-name, landmarks), every visible control at
 * least 24 x 24 px (WCAG 2.2 2.5.8) and at least 44 x 44 px (Teka target) apart from the exceptions listed in TARGET_44_EXCEPTIONS.
 * At 1440 px: the keyboard (Tab; Option+Tab in WebKit, whose default skips links) reaches every visible focusable control,
 * in document order, and each focused control shows a visible change of outline or shadow.
 * Results are appended to test-results/v2-ui-a11y-<browser>/results.jsonl, one line per page and viewport (numbers, rule ids,
 * selectors, control labels; no personal data).
 */
import { createHmac } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

type Account = { email: string; password: string; totpKeyUtf8?: string | null };
type Fixture = { parent: Account; admin: Account; editor: Account };
const FX = JSON.parse(readFileSync(process.env.TEKA_QA_UI_FIXTURE!, "utf8")) as Fixture;
const V2 = process.env.TEKA_QA_V2_ORIGIN!;
const V1 = process.env.TEKA_QA_V1_ORIGIN!;
const MAILPIT = process.env.TEKA_QA_MAILPIT!;
const BROWSER = process.env.TEKA_QA_BROWSER ?? "chromium";
const OUT = `test-results/v2-ui-a11y-${BROWSER}`;
const VIEWPORTS = [
  { w: 390, h: 844 },
  { w: 768, h: 1024 },
  { w: 1440, h: 900 },
] as const;
type State = Awaited<ReturnType<BrowserContext["storageState"]>>;

/**
 * Documented exceptions to the 44 px target (each still passes 24 px):
 *  - a radio / checkbox wrapped by its label: the label is the target and is measured instead;
 *  - a link inside running text (WCAG 2.5.8 « inline » exception);
 *  - a day of the V1 month grid (/app/calendrier, V2 off) on phones: V1 pages may change only in label text and the
 *    selected-chip contrast in 07-D.1 (owner order §6.4, §6.6); its layout is not changed.
 * TEKA-V2-P07D1: the V2 calendar exception (« v2-cal-day-phone ») is gone: on phones the V2 month shows Monday to Friday and
 * every day link is ≥ 44 px.
 */
const TARGET_44_EXCEPTIONS = ["wrapped-input", "inline-text-link", "v1-cal-day-phone"] as const;

/* ------------------------------------------------------------------ helpers */

function totp(key: string, t: number): string {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(Math.floor(t / 30_000)));
  const h = createHmac("sha1", Buffer.from(key, "utf8")).update(c).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

async function context(browser: Browser, origin: string, state?: State): Promise<{ ctx: BrowserContext; errors: string[]; page: Page }> {
  const ctx = await browser.newContext({ baseURL: origin, storageState: state, locale: "fr-FR", timezoneId: "Africa/Kinshasa", serviceWorkers: "block" });
  await ctx.route("**/*", (r) => (new URL(r.request().url()).hostname.match(/^(localhost|127\.0\.0\.1)$/) ? r.continue() : r.abort()));
  const page = await ctx.newPage();
  const errors: string[] = [];
  // Same WebKit exemption as family-regression.spec.ts: a Next.js RSC prefetch cancelled by a navigation.
  const host = new URL(origin).host.replace(/[.]/g, "\\.");
  const prefetchUrl = new RegExp(`^/{0,2}${host}/[^ ]*[?&]_rsc=[^ ]* due to access control checks\\.$`);
  page.on("pageerror", (e) => {
    if (/^Fetch API cannot load https?$/.test(e.name) && prefetchUrl.test(e.message)) return;
    errors.push(`pageerror ${e.name}: ${e.message.slice(0, 160)}`);
  });
  return { ctx, errors, page };
}

/** Password sign-in; staff accounts then enter a TOTP code of a fresh 30 s slot (a code is never replayed). */
async function signIn(page: Page, a: Account): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    await page.goto("/connexion");
    await page.getByLabel(/adresse e-mail/i).fill(a.email);
    await page.locator('input[type="password"]').first().fill(a.password);
    await page.getByRole("button", { name: /se connecter/i }).last().click();
    try {
      await page.waitForURL((u) => !u.pathname.startsWith("/connexion") || u.pathname.startsWith("/connexion/deux-etapes"), { timeout: 15_000 });
      break;
    } catch (e) {
      if (attempt >= 2) throw e;
      await page.waitForTimeout(62_000); // sign-in rate limit window (5 per minute), respected, never reset here
    }
  }
  if (a.totpKeyUtf8) {
    await page.waitForURL(/\/connexion\/deux-etapes/);
    const slotEnd = (Math.floor(Date.now() / 30_000) + 1) * 30_000;
    await page.waitForTimeout(slotEnd - Date.now() + 500); // a fresh slot: an earlier run may have used this one
    await page.getByLabel(/code/i).first().fill(totp(a.totpKeyUtf8, Date.now()));
    await page.getByRole("button", { name: /valider|vérifier|continuer|connexion/i }).first().click();
  }
  await page.waitForURL((u) => !u.pathname.startsWith("/connexion"), { timeout: 20_000 });
}

const states: Partial<Record<"parent" | "admin" | "editor" | "parentV1", State>> = {};
async function stateFor(browser: Browser, who: "parent" | "admin" | "editor" | "parentV1"): Promise<State> {
  if (!states[who]) {
    const { ctx, page } = await context(browser, who === "parentV1" ? V1 : V2);
    await signIn(page, FX[who === "parentV1" ? "parent" : who]);
    states[who] = await ctx.storageState();
    await ctx.close();
  }
  return states[who];
}

type Measure = {
  overflow: number;
  mains: number;
  h1s: number;
  unnamedNavs: number;
  headingSkips: string[];
  under24: string[];
  under44: string[];
  exceptions: Record<string, number>;
};

/** Layout, landmarks, headings and target sizes, measured in the page (no screenshot, no text kept beyond labels). */
function measure(): Measure {
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    // checkVisibility: also false inside a closed <details> (content-visibility), where a rect may still exist.
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true });
  };
  const label = (e: Element) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${typeof (e as HTMLElement).className === "string" && (e as HTMLElement).className ? "." + (e as HTMLElement).className.trim().split(/\s+/).slice(0, 2).join(".") : ""} « ${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 32)} »`;
  const hs = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(visible);
  const headingSkips: string[] = [];
  for (let i = 1; i < hs.length; i += 1) {
    const prev = Number(hs[i - 1]!.tagName[1]);
    const cur = Number(hs[i]!.tagName[1]);
    if (cur > prev + 1) headingSkips.push(`h${prev}→h${cur} ${label(hs[i]!)}`);
  }
  const controls = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [tabindex="0"]')].filter(visible);
  const under24: string[] = [];
  const under44: string[] = [];
  const exceptions: Record<string, number> = {};
  const except = (k: string) => (exceptions[k] = (exceptions[k] ?? 0) + 1);
  const phone = window.innerWidth <= 480;
  for (const e of controls) {
    let target: Element = e;
    const r0 = e.getBoundingClientRect();
    const input = e as HTMLInputElement;
    if (e.tagName === "INPUT" && (input.type === "radio" || input.type === "checkbox") && e.closest("label")) target = e.closest("label")!;
    const r = target.getBoundingClientRect();
    const size = `${Math.round(r.width)}x${Math.round(r.height)}`;
    const block = e.closest("p, li, dd, td, .notice-body");
    const inline = e.tagName === "A" && getComputedStyle(e).display === "inline" && block !== null && (block.textContent ?? "").trim().length > (e.textContent ?? "").trim().length + 1;
    if (!inline && (r.width < 24 || r.height < 24)) under24.push(`${label(e)} ${size}`);
    if (r.width >= 44 && r.height >= 44) {
      if (target !== e && (r0.width < 44 || r0.height < 44)) except("wrapped-input");
      continue;
    }
    if (inline) except("inline-text-link");
    else if (phone && e.matches(".cal-grid a.day") && !document.querySelector(".app[data-family]")) except("v1-cal-day-phone");
    else under44.push(`${label(e)} ${size}`);
  }
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    mains: document.querySelectorAll("main").length,
    h1s: document.querySelectorAll("h1").length,
    unnamedNavs: [...document.querySelectorAll("nav")].filter((n) => !n.getAttribute("aria-label") && !n.getAttribute("aria-labelledby")).length,
    headingSkips,
    under24: [...new Set(under24)],
    under44: [...new Set(under44)],
    exceptions,
  };
}

/** Keyboard pass: every visible focusable control is reached by Tab in order, each with a visible focus change. */
async function keyboardPass(page: Page): Promise<{ focusables: number; reached: number; missing: string[]; noVisibleFocus: string[]; nativeFocusOnly: string[] }> {
  const key = BROWSER === "webkit" ? "Alt+Tab" : "Tab";
  const ids = await page.evaluate(() => {
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      // checkVisibility: also false inside a closed <details> (content-visibility), where a rect may still exist.
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true });
    };
    const list = [...document.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]')]
      .filter((e) => e.tabIndex >= 0 && visible(e) && !e.closest("[inert], [aria-hidden='true']"))
      // one stop per radio group (the browser tabs to the checked or first radio only)
      .filter((e, i, all) => !(e instanceof HTMLInputElement && e.type === "radio" && all.slice(0, i).some((p) => p instanceof HTMLInputElement && p.type === "radio" && p.name === e.name)));
    list.forEach((e, i) => e.setAttribute("data-kbd", String(i)));
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
    return list.length;
  });
  const reached = new Set<string>();
  const noVisibleFocus: string[] = [];
  const nativeFocus = new Set<string>();
  await page.locator("body").focus().catch(() => {});
  // A date input is several Tab stops (day, month, year, picker): the budget is generous, the pass ends when all are reached.
  for (let i = 0; i < ids * 4 + 20 && reached.size < ids; i += 1) {
    await page.keyboard.press(key);
    const r = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e || e === document.body) return null;
      // The focus may be drawn on the control, its label, the element after it (custom radio) or its parent.
      const parts = [e, e.closest("label"), e.nextElementSibling, e.parentElement].filter((x): x is Element => x !== null);
      const sig = () => parts.map((x) => { const c = getComputedStyle(x); return `${c.outlineStyle}|${c.outlineWidth}|${c.outlineColor}|${c.boxShadow}|${c.borderColor}|${c.backgroundColor}|${c.textDecorationLine}`; }).join("/");
      const on = getComputedStyle(e);
      const strongOutline = on.outlineStyle !== "none" && parseFloat(on.outlineWidth) >= 2;
      // A date input is focused segment by segment inside the browser's own control, which highlights the active segment
      // (native indicator, not readable from the page). It is never blurred here: re-focusing it would restart at its
      // first segment and trap the pass. Recorded as "native" instead of measured.
      const nativeSegments = e instanceof HTMLInputElement && ["date", "time", "datetime-local", "month", "week"].includes(e.type);
      const focused = sig();
      let unfocused = focused;
      if (!strongOutline && !nativeSegments) {
        // Same element unfocused: the focus must change something visible. Focus is put back without a click.
        e.blur();
        unfocused = sig();
        e.focus({ focusVisible: true });
      }
      const name = `${e.tagName.toLowerCase()}${(e as HTMLInputElement).type ? "[" + (e as HTMLInputElement).type + "]" : ""}${e.id ? "#" + e.id : ""} « ${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 32)} »`;
      return { kbd: e.getAttribute("data-kbd"), visibleChange: strongOutline || nativeSegments || unfocused !== focused, native: nativeSegments && !strongOutline, name };
    });
    if (!r) continue;
    if (r.kbd !== null) reached.add(r.kbd);
    if (!r.visibleChange) noVisibleFocus.push(r.name);
    if (r.native) nativeFocus.add(r.name);
  }
  const missing = await page.evaluate((got) => [...document.querySelectorAll<HTMLElement>("[data-kbd]")].filter((e) => !got.includes(e.getAttribute("data-kbd")!)).map((e) => `${e.tagName.toLowerCase()} « ${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 32)} »`), [...reached]);
  return { focusables: ids, reached: reached.size, missing, noVisibleFocus: [...new Set(noVisibleFocus)], nativeFocusOnly: [...nativeFocus] };
}

/**
 * All checks of one page; returns the list of failures (empty = pass) and records the measurements. `prepare` runs after
 * each load and before the measurements (e.g. open a menu or a disclosure: the audit then covers that state); `tag`
 * names the state in the results.
 */
async function auditPage(
  browser: Browser,
  origin: string,
  state: State | undefined,
  who: string,
  url: string,
  prepare?: (page: Page, width: number) => Promise<void>,
  tag = "",
): Promise<string[]> {
  const fails: string[] = [];
  const { ctx, page, errors } = await context(browser, origin, state);
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const res = await page.goto(url);
    await page.waitForLoadState("networkidle");
    if (prepare) await prepare(page, vp.w);
    const at = `${who} ${url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>")}${tag ? ` [${tag}]` : ""} @${vp.w}`;
    if (res?.status() !== 200) fails.push(`${at}: HTTP ${res?.status()}`);
    const m = await page.evaluate(measure);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const violations = axe.violations.map((v) => `${v.id}(${v.impact ?? "?"}) x${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    if (m.overflow > 0) fails.push(`${at}: horizontal overflow ${m.overflow}px`);
    if (m.mains !== 1) fails.push(`${at}: ${m.mains} <main>`);
    if (m.h1s !== 1) fails.push(`${at}: ${m.h1s} <h1>`);
    if (m.unnamedNavs > 0) fails.push(`${at}: ${m.unnamedNavs} unnamed <nav>`);
    for (const s of m.headingSkips) fails.push(`${at}: heading skip ${s}`);
    for (const v of violations) fails.push(`${at}: axe ${v}`);
    for (const t of m.under24) fails.push(`${at}: target < 24 px ${t}`);
    for (const t of m.under44) fails.push(`${at}: target < 44 px ${t}`);
    for (const k of Object.keys(m.exceptions)) if (!(TARGET_44_EXCEPTIONS as readonly string[]).includes(k)) fails.push(`${at}: unknown target exception ${k}`);
    if (Object.keys(m.exceptions).length > 0) test.info().annotations.push({ type: "44 px exceptions", description: `${at} ${JSON.stringify(m.exceptions)}` });
    let kbd: Awaited<ReturnType<typeof keyboardPass>> | null = null;
    if (vp.w === 1440) {
      kbd = await keyboardPass(page);
      for (const x of kbd.missing) fails.push(`${at}: not reached by keyboard ${x}`);
      for (const x of kbd.noVisibleFocus) fails.push(`${at}: no visible focus ${x}`);
    }
    mkdirSync(OUT, { recursive: true });
    appendFileSync(`${OUT}/results.jsonl`, JSON.stringify({ browser: BROWSER, who, url: url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>"), state: tag || null, viewport: vp.w, status: res?.status(), ...m, axe: violations, keyboard: kbd }) + "\n");
  }
  for (const e of errors) fails.push(`${who} ${url}: ${e}`);
  await ctx.close();
  return fails;
}

/** Newest message to `email` with a link of `origin` matching `re` (Mailpit search, read-only). */
async function mailLink(origin: string, email: string, re: RegExp, after: number): Promise<string> {
  let link: string | null = null;
  await expect
    .poll(
      async () => {
        const s = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages?: { ID: string; Created: string }[] };
        for (const m of s.messages ?? []) {
          if (Date.parse(m.Created) < after - 5_000) continue;
          const full = (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as { Text?: string };
          const hit = (String(full.Text ?? "").match(new RegExp(`${origin.replace(/[.:/]/g, "\\$&")}/[^\\s>)\\]]+`, "g")) ?? []).find((l) => re.test(l));
          if (hit) {
            link = hit;
            return true;
          }
        }
        return false;
      },
      { timeout: 30_000, message: "mail with the confirmation link" },
    )
    .toBe(true);
  return link!;
}

/** A new fictional parent on `origin`, confirmed by mail, signed in, on /bienvenue. */
async function registerToWelcome(page: Page, origin: string): Promise<void> {
  const email = `parent.p07d-ui-${Date.now().toString(36)}@exemple.test`;
  const t0 = Date.now();
  await page.goto("/inscription");
  await page.getByLabel(/adresse e-mail/i).fill(email);
  await page.locator('input[type="password"]').first().fill(FX.parent.password);
  for (const cb of await page.locator('input[type="checkbox"]').all()) await cb.check();
  await page.getByRole("button", { name: /créer mon compte/i }).click();
  await page.goto(await mailLink(origin, email, /\/api\/v1\/auth\//, t0));
  if (!new URL(page.url()).pathname.startsWith("/bienvenue")) {
    if (!/^\/app/.test(new URL(page.url()).pathname)) await signIn(page, { email, password: FX.parent.password });
    await page.goto("/bienvenue");
  }
  await expect(page.getByRole("heading", { level: 1, name: "Créer votre foyer" })).toBeVisible();
}

const sidebar = (page: Page) => page.locator(".sidebar .nav a").evaluateAll((as) => as.map((a) => `${a.textContent?.trim()} ${new URL((a as HTMLAnchorElement).href).pathname}`));
const V2_MENU = ["Qui joue ? /app/pilote", "Calendrier /app/pilote/calendrier", "Progression /app/pilote/progression", "Mes enfants /app/enfants", "Mon foyer /app/foyer", "Mon compte /app/compte"];
const V1_MENU = ["Aujourd’hui /app/aujourdhui", "Calendrier /app/calendrier", "Mes enfants /app", "Mon foyer /app/foyer", "Mon compte /app/compte"];

/* ------------------------------------------------------------------ TD-7 */

test.describe("TD-7 onboarding navigation", () => {
  test("V2 adult without a household: /bienvenue shows the V2 menu, before and after the household is created", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2);
    await registerToWelcome(page, V2);
    expect(await sidebar(page)).toEqual(V2_MENU);
    await expect(page.locator(".app")).toHaveAttribute("data-family", "v2");
    await expect(page.locator(".tabbar a")).toHaveText(["Jouer", "Calendrier", "Progrès", "Enfants", "Compte"]);
    await page.getByRole("button", { name: /créer mon foyer/i }).click();
    await expect(page.getByRole("heading", { name: /votre foyer est prêt/i })).toBeVisible();
    expect(await sidebar(page)).toEqual(V2_MENU);
    // « Aller à Mes enfants » names the V2 children page (/app would open « Qui joue ? »).
    expect(new URL(await page.getByRole("link", { name: /aller à mes enfants/i }).evaluate((a) => (a as HTMLAnchorElement).href)).pathname).toBe("/app/enfants");
    await page.getByRole("link", { name: /aller à mes enfants/i }).click();
    await page.waitForURL((u) => u.pathname === "/app/enfants");
    await expect(page.getByRole("heading", { level: 1, name: "Mes enfants" })).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("V2 off (same database, V1 mode): /bienvenue keeps the V1 menu and « Aller à Mes enfants » keeps /app", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V1);
    await registerToWelcome(page, V1);
    expect(await sidebar(page)).toEqual(V1_MENU);
    await expect(page.locator(".app")).not.toHaveAttribute("data-family", /.+/);
    await page.getByRole("button", { name: /créer mon foyer/i }).click();
    await expect(page.getByRole("heading", { name: /votre foyer est prêt/i })).toBeVisible();
    expect(await sidebar(page)).toEqual(V1_MENU);
    expect(new URL(await page.getByRole("link", { name: /aller à mes enfants/i }).evaluate((a) => (a as HTMLAnchorElement).href)).pathname).toBe("/app");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("V2 adult who owns a V2 household: /bienvenue still redirects to the family home", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await stateFor(browser, "parent"));
    await page.goto("/bienvenue");
    await page.waitForURL((u) => u.pathname === "/app/pilote");
    await ctx.close();
  });

  test("onboarding page accessibility (V2 menu)", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2);
    await registerToWelcome(page, V2);
    const state = await ctx.storageState();
    await ctx.close();
    expect(await auditPage(browser, V2, state, "new-parent", "/bienvenue")).toEqual([]);
  });
});

/* ------------------------------------------------------------------ pages */

test.describe("public pages", () => {
  for (const url of ["/", "/connexion", "/inscription", "/mot-de-passe-oublie", "/conditions", "/confidentialite"]) {
    test(`public ${url}`, async ({ browser }) => {
      expect(await auditPage(browser, V2, undefined, "public", url)).toEqual([]);
    });
  }
});

test.describe("V2 family", () => {
  let kid = "";
  test.beforeAll(async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await stateFor(browser, "parent"));
    await page.goto("/app/pilote");
    const hrefs = await page.locator('main a[href^="/app/pilote/"]').evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
    kid = hrefs.map((h) => h.split("/")[3] ?? "").find((x) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(x)) ?? "";
    expect(kid, "a child card on « Qui joue ? »").not.toBe("");
    await ctx.close();
  });
  const pages: [string, () => string][] = [
    ["chooser « Qui joue aujourd'hui ? »", () => "/app/pilote"],
    ["child garden", () => `/app/pilote/${kid}`],
    ["parent zone of a child", () => `/app/pilote/${kid}?parents=1`],
    ["library", () => `/app/pilote/${kid}/bibliotheque`],
    ["calendar", () => `/app/pilote/calendrier?enfant=${kid}`],
    ["progression", () => `/app/pilote/progression?enfant=${kid}`],
    ["children", () => "/app/enfants"],
    ["add a child", () => "/app/enfants/ajouter"],
    ["child profile", () => `/app/enfants/${kid}/modifier`],
    ["household", () => "/app/foyer"],
    ["account", () => "/app/compte"],
  ];
  for (const [name, url] of pages) {
    test(`family ${name}`, async ({ browser }) => {
      expect(await auditPage(browser, V2, await stateFor(browser, "parent"), "parent", url())).toEqual([]);
    });
  }
});

test.describe("pedagogical staff", () => {
  for (const url of ["/pedagogie", "/pedagogie/pilote", "/pedagogie/pilote/tableau", "/app/compte"]) {
    test(`editorial ${url}`, async ({ browser }) => {
      expect(await auditPage(browser, V2, await stateFor(browser, "editor"), "editor", url)).toEqual([]);
    });
  }
});

test.describe("Superadmin console", () => {
  const modules = ["/admin", "/admin/foyers", "/admin/inscriptions", "/admin/programme", "/admin/lecons", "/admin/medias", "/admin/publication", "/admin/sauvegardes", "/admin/roles", "/admin/journal", "/app/compte"];
  for (const url of modules) {
    test(`superadmin ${url}`, async ({ browser }) => {
      expect(await auditPage(browser, V2, await stateFor(browser, "admin"), "admin", url)).toEqual([]);
    });
  }
  test("superadmin media review page", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await stateFor(browser, "admin"));
    await page.goto("/admin/medias");
    const href = await page.locator('a[href^="/admin/medias/revue?"]').first().getAttribute("href");
    await ctx.close();
    expect(href, "a review link in the inventory").not.toBeNull();
    expect(await auditPage(browser, V2, await stateFor(browser, "admin"), "admin", href!)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ TEKA-V2-P07D1 (owner order §6) */

test.describe("V1 pages (V2 off, same database): selected chips AA, labels, nothing else changed", () => {
  // /app at 390 px shows the .kid-chooser (selected child); /app/aujourdhui and /app/calendrier the .kid-nav selected link.
  for (const url of ["/app", "/app/aujourdhui", "/app/calendrier", "/app/compte"]) {
    test(`V1 ${url}`, async ({ browser }) => {
      expect(await auditPage(browser, V1, await stateFor(browser, "parentV1"), "parent-v1", url)).toEqual([]);
    });
  }
  test("V1 selected chips: text contrast ≥ 4.5:1 (computed), V1 menu unchanged", async ({ browser }) => {
    const { ctx, page } = await context(browser, V1, await stateFor(browser, "parentV1"));
    const ratio = (sel: string) =>
      page.locator(sel).first().evaluate((e) => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const lum = (c: number[]) => {
          const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        const s = getComputedStyle(e);
        const [a, b] = [lum(rgb(s.color)), lum(rgb(s.backgroundColor))];
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app");
    expect(await ratio('.kid-chooser button[aria-pressed="true"]')).toBeGreaterThanOrEqual(4.5);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const url of ["/app/aujourdhui", "/app/calendrier"]) {
      await page.goto(url);
      expect(await ratio('.kid-nav a[aria-current="page"]'), url).toBeGreaterThanOrEqual(4.5);
    }
    expect(await sidebar(page)).toEqual(V1_MENU);
    await ctx.close();
  });
});

test.describe("V2 calendar on phones (TD-35)", () => {
  test("390 px: Monday to Friday only, every day link ≥ 44 px, « Les jeux du mois » kept; 1440 px: seven columns", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await stateFor(browser, "parent"));
    await page.goto("/app/pilote");
    const href = await page.locator('main a[href^="/app/pilote/"]').evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname).find((h) => /^\/app\/pilote\/[0-9a-f-]{36}$/.test(h)) ?? "");
    const kid = href.split("/")[3]!;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/app/pilote/calendrier?enfant=${kid}`);
    const grid = page.locator("ol.v2-cal__grid");
    const cols = () => grid.evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length);
    await expect(grid).toHaveClass(/is-weekdays-phone/);
    expect(await cols()).toBe(5);
    await expect(page.locator(".v2-cal__wd:visible")).toHaveText(["Lun.", "Mar.", "Mer.", "Jeu.", "Ven."]);
    const sizes = await page.locator("a.v2-cal__link:visible").evaluateAll((as) => as.map((a) => a.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
    await expect(page.locator(".v2-cal__wknote")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Les jeux du mois" })).toBeVisible();
    expect(await page.locator(".v2-cal__list a").count()).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await cols()).toBe(7);
    await expect(page.locator(".v2-cal__wknote")).toBeHidden();
    await ctx.close();
  });
});

test.describe("Superadmin menu on phones (TD-35)", () => {
  const toggle = (page: Page) => page.locator("button.sa-nav-toggle");
  test("disclosure: closed by default at 390 px, button with aria-expanded / aria-controls, keyboard, Escape, route change; desktop unchanged; no JavaScript = open", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2, await stateFor(browser, "admin"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/journal");
    const links = page.locator("#sa-nav-panel ul a");
    await expect(toggle(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(toggle(page)).toHaveAttribute("aria-controls", "sa-nav-panel");
    await expect(toggle(page)).toContainText("Journal d’audit");
    await expect(links.first()).toBeHidden();
    // Keyboard: Tab reaches the button, Enter opens, the links follow in Tab order, Escape closes and keeps focus.
    await toggle(page).focus();
    await page.keyboard.press("Enter");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(links).toHaveCount(10);
    await expect(links.first()).toBeVisible();
    await page.keyboard.press(BROWSER === "webkit" ? "Alt+Tab" : "Tab");
    await expect(links.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(toggle(page)).toBeFocused();
    await expect(links.first()).toBeHidden();
    // Space opens too; choosing a module navigates, closes the menu and moves focus to the new page title.
    await page.keyboard.press("Space");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("link", { name: "Foyers et comptes" }).click();
    await page.waitForURL((u) => u.pathname === "/admin/foyers");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(toggle(page)).toContainText("Foyers et comptes");
    await expect(page.locator("main h1")).toBeFocused();
    // Desktop: no button, the side menu as before.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(toggle(page)).toBeHidden();
    await expect(links).toHaveCount(10);
    for (const l of await links.all()) await expect(l).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
    // Without JavaScript the menu is open and the button absent (no dead end).
    const nojs = await browser.newContext({ baseURL: V2, storageState: await stateFor(browser, "admin"), javaScriptEnabled: false, locale: "fr-FR", viewport: { width: 390, height: 844 } });
    const p2 = await nojs.newPage();
    await p2.goto("/admin/journal");
    await expect(p2.locator("button.sa-nav-toggle")).toBeHidden();
    await expect(p2.locator("#sa-nav-panel ul a")).toHaveCount(10);
    for (const l of await p2.locator("#sa-nav-panel ul a").all()) await expect(l).toBeVisible();
    await nojs.close();
  });
  test("superadmin /admin with the phone menu OPEN", async ({ browser }) => {
    const open = async (page: Page) => {
      if (await toggle(page).isVisible()) {
        await toggle(page).click();
        await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
      }
    };
    expect(await auditPage(browser, V2, await stateFor(browser, "admin"), "admin", "/admin", open, "menu open")).toEqual([]);
  });
});

test.describe("Audit log cards on phones (TD-35)", () => {
  test("≤ 600 px: one card per event with the table's cells (same data, same order); > 600 px: the table; pager unchanged", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await stateFor(browser, "admin"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/journal");
    const table = page.locator(".sa-table-only table");
    const cards = page.locator("ol.sa-cards > li");
    await expect(table).toBeVisible();
    await expect(cards.first()).toBeHidden();
    const norm = (t: string | null) => (t ?? "").replace(/\s+/g, " ").trim();
    const rows = (await table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent)))).map((r) => r.map(norm));
    const heads = (await table.locator("thead th").allTextContents()).map(norm);
    const cardData = (await cards.evaluateAll((lis) => lis.map((li) => [...li.querySelectorAll("dt, dd")].map((x) => x.textContent)))).map((r) => r.map(norm));
    expect(rows.length).toBeGreaterThan(0);
    expect(cardData).toEqual(rows.map((r) => r.flatMap((cell, i) => [heads[i]!, cell])));
    const pager = norm(await page.locator('nav[aria-label="Pages du journal"]').textContent());
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cards.first()).toBeVisible();
    await expect(table).toBeHidden();
    expect(await cards.count()).toBe(rows.length);
    expect(norm(await page.locator('nav[aria-label="Pages du journal"]').textContent())).toBe(pager);
    const fit = await cards.first().evaluate((li) => li.getBoundingClientRect().right <= document.documentElement.clientWidth);
    expect(fit).toBe(true);
    await ctx.close();
  });
});

test.describe("Mon compte: other devices collapsed (owner order §6.5)", () => {
  test("this device first; « Voir les autres appareils (N) » closed then open; sign-out actions kept", async ({ browser }) => {
    // A second session of the same fictional parent (another browser context) so that « other devices » exist.
    const other = await context(browser, V2);
    await signIn(other.page, FX.parent);
    const { ctx, page } = await context(browser, V2, await stateFor(browser, "parent"));
    await page.goto("/app/compte");
    const rows = page.locator("#sec-dev .device-row");
    await expect(rows.first()).toContainText("Cet appareil");
    const n = (await rows.count()) - 1;
    expect(n).toBeGreaterThan(0);
    const summary = page.locator("#sec-dev details.sessions-others > summary");
    await expect(summary).toHaveText(`Voir les autres appareils (${n})`);
    await expect(rows.nth(1)).toBeHidden();
    await expect(page.getByRole("button", { name: "Déconnecter les autres appareils" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Déconnecter tous les appareils, y compris celui-ci" })).toBeVisible();
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(rows.nth(1)).toBeVisible();
    await expect(rows.nth(1).getByRole("button", { name: /^Déconnecter/ })).toBeVisible();
    await ctx.close();
    for (const [tag, prepare] of [
      ["others collapsed", undefined],
      ["others open", async (p: Page) => { await p.locator("#sec-dev details.sessions-others > summary").click(); }],
    ] as const) {
      expect(await auditPage(browser, V2, await stateFor(browser, "parent"), "parent", "/app/compte", prepare, tag)).toEqual([]);
    }
    await other.ctx.close();
  });
});
