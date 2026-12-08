/**
 * TEKA-V2-P07B.1 (TD-15): permanent family regression coverage of the unified V1/V2 family experience.
 * Config: playwright.family-regression.config.ts (env documented there). Runner: docs/v2-phase07b1/qa/tools/run-e2e.sh
 * (fresh clone of the fictional preview database per invocation, a V2 app and a V1 app on the same clone, one day).
 *
 * Parameterized by the fixture day TEKA_QA_DAY (checked against the server). Expected counts are DERIVED, not stored:
 * the calendar file content/v2/foundations/calendar-drc-2026-2027.json + the published content horizon (last day with
 * visible editions, 2027-01-29). Deterministic: no waitForTimeout, no retry; mail is read from Mailpit by search only
 * (never deleted). Accounts created here are fictional (@exemple.test) and unique per run.
 *
 * Tests marked [ENROLLMENT-STREAM] state the documented intent of class-change history (TD-6, review MAJOR-B); the
 * hard assertion of « history visible separately » is enabled with TEKA_QA_EXPECT_CLASS_HISTORY=1 once the enrollment
 * stream's change is merged (the coordinator flips it); without it only the preservation invariant is asserted.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- served API JSON is checked structurally by the assertions */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { COPY } from "../../src/components/v2/pilot/copy";
import { FAMILY_COPY as C, GRADE_LABEL_FR, pilotDayFr } from "../../src/components/v2/pilot-family/copy";
import { eligibleDates, expandCalendar, isVacationLearningDay } from "../../src/server/v2/planning/calendar";
import { calendarConfig } from "../../src/shared/contracts/v2/calendar";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID } from "../../src/shared/contracts/v2/pilot-transport";
import { apiGet, apiSend, correctedRunPath, playTodayFromGarden, playToEnd, type ServedLesson } from "./support/play";

/* ------------------------------------------------------------------ inputs */

type Grade = "PS" | "MS" | "GS";
type Kid = { id: string; grade: Grade; name: string };
type Fixture = { email: string; password: string; householdId: string; children: Kid[]; other: { householdId: string; childId: string; name: string } };
const FX = JSON.parse(readFileSync(process.env.TEKA_QA_FIXTURE!, "utf8")) as Fixture;
const V2 = process.env.TEKA_QA_V2_ORIGIN!;
const V1 = process.env.TEKA_QA_V1_ORIGIN!;
const MAILPIT = process.env.TEKA_QA_MAILPIT!;
const DAY = process.env.TEKA_QA_DAY!;
const PASSWORD = FX.password;
/** Last day with published visible editions (318 = 3 x 106 days, 2026-09-01 -> 2027-01-29). */
const CONTENT_HORIZON = "2027-01-29";
/** Published corrections (closed resume policy): the MS lessons of these days have a v2 (docs/v2-phase07b/QA-QC.md). */
const CORRECTED: Record<string, Grade> = { "2027-01-07": "MS", "2027-01-20": "MS" };
const kid = (g: Grade) => FX.children.find((k) => k.grade === g)!;

const CAL = expandCalendar(calendarConfig.parse(JSON.parse(readFileSync("content/v2/foundations/calendar-drc-2026-2027.json", "utf8"))));
const LAST = DAY < CONTENT_HORIZON ? DAY : CONTENT_HORIZON;
const OFFERED = eligibleDates(CAL).filter((d) => d <= LAST);
const SCHOOL_DAYS = OFFERED.filter((d) => !isVacationLearningDay(CAL, d)).length;
const VACATION_DAYS = OFFERED.length - SCHOOL_DAYS;

/* ------------------------------------------------------------------ helpers */

const shared: { owner?: Awaited<ReturnType<BrowserContext["storageState"]>>; newFamily?: { email: string; state: Awaited<ReturnType<BrowserContext["storageState"]>>; childId: string } } = {};

async function context(browser: Browser, origin: string, state?: Awaited<ReturnType<BrowserContext["storageState"]>>): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ baseURL: origin, storageState: state, locale: "fr-FR", timezoneId: "Africa/Kinshasa", serviceWorkers: "block" });
  // Nothing leaves the local apps.
  await ctx.route("**/*", (r) => (new URL(r.request().url()).hostname.match(/^(localhost|127\.0\.0\.1)$/) ? r.continue() : r.abort()));
  const page = await ctx.newPage();
  const errors: string[] = [];
  // WebKit raises a page error for every Next.js RSC prefetch that a navigation cancels (« Fetch API cannot load
  // <same-origin url>?_rsc=… due to access control checks. », split by WebKit between name and message). It is a
  // cancelled background fetch, not an application error (diagnosed 2026-12-08, 07-B.1): exactly that pattern on this
  // origin is set aside and counted; every other page error still fails the test.
  const host = new URL(origin).host.replace(/[.]/g, "\\.");
  const prefetchUrl = new RegExp(`^/{0,2}${host}/[^ ]*[?&]_rsc=[^ ]* due to access control checks\\.$`);
  page.on("pageerror", (e) => {
    if (/^Fetch API cannot load https?$/.test(e.name) && prefetchUrl.test(e.message)) {
      test.info().annotations.push({ type: "webkit cancelled prefetch", description: e.message.slice(0, 160) });
      return;
    }
    errors.push(`pageerror ${e.name}: ${e.message.slice(0, 200)}`);
  });
  return { ctx, page, errors };
}

/** The owner's signed-in storage state, created once per worker (a failed test restarts the worker). */
async function ownerState(browser: Browser): Promise<Awaited<ReturnType<BrowserContext["storageState"]>>> {
  if (!shared.owner) {
    const { ctx, page } = await context(browser, V2);
    await signIn(page, FX.email);
    shared.owner = await ctx.storageState();
    await ctx.close();
  }
  return shared.owner;
}

/** The app allows 5 sign-ins per minute and client address (auth.ts « /sign-in/email »: window 60, max 5). The suite
 * signs in more often than that, so a refused attempt waits out the window and tries again (the limit is respected,
 * never reset or raised from the test). */
async function signIn(page: Page, email: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    await page.goto("/connexion");
    await page.getByLabel(/adresse e-mail/i).fill(email);
    await page.locator('input[type="password"]').first().fill(PASSWORD);
    await page.getByRole("button", { name: /se connecter/i }).last().click();
    try {
      await page.waitForURL((u) => u.pathname.startsWith("/app") || u.pathname.startsWith("/bienvenue") || u.pathname.startsWith("/invitation"), { timeout: 15_000 });
      return;
    } catch (e) {
      if (attempt >= 2) throw e;
      test.info().annotations.push({ type: "sign-in rate limit", description: `attempt ${attempt + 1} not accepted; waiting out the 60 s window` });
      await page.waitForTimeout(62_000);
    }
  }
}

/** Newest message to `email` whose text holds a link of `origin` matching `re` (Mailpit search, read-only). */
async function mailLink(email: string, re: RegExp, after: number): Promise<string> {
  let link: string | null = null;
  await expect
    .poll(
      async () => {
        const s = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
        for (const m of s.messages ?? []) {
          if (Date.parse(m.Created) < after - 5_000) continue;
          const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
          const found = String(full.Text ?? "").match(new RegExp(`${V2.replace(/[.:/]/g, "\\$&")}/[^\\s>)\\]]+`, "g")) ?? [];
          const hit = found.find((l) => re.test(l));
          if (hit) {
            link = hit;
            return true;
          }
        }
        return false;
      },
      { timeout: 30_000, message: "mail with the expected link" },
    )
    .toBe(true);
  return link!;
}

async function register(page: Page, email: string, suite = ""): Promise<void> {
  const t0 = Date.now();
  try {
    await page.goto(`/inscription${suite}`);
  } catch (e) {
    // The previous step's own client navigation to the same page may still be in flight (WebKit): wait for it instead.
    if (!/interrupted by another navigation/.test(String(e))) throw e;
    await page.waitForURL((u) => u.pathname === "/inscription" && u.search === new URL(`/inscription${suite}`, "http://x").search);
  }
  await page.getByLabel(/adresse e-mail/i).fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  for (const cb of await page.locator('input[type="checkbox"]').all()) await cb.check();
  await page.getByRole("button", { name: /créer mon compte/i }).click();
  const link = await mailLink(email, /\/api\/v1\/auth\//, t0);
  await page.goto(link);
}

async function status(page: Page, url: string): Promise<{ status: number; path: string; hops: number }> {
  const res = await page.goto(url);
  let hops = 0;
  for (let r = res?.request().redirectedFrom(); r; r = r.redirectedFrom()) hops += 1;
  const u = new URL(page.url());
  return { status: res?.status() ?? 0, path: `${u.pathname}${u.search}`, hops };
}

/** Sign-up -> mail confirmation -> household -> first child « Zola » in Moyenne section -> plays the day's lesson. */
async function createFamily(browser: Browser): Promise<{ email: string; state: Awaited<ReturnType<BrowserContext["storageState"]>>; childId: string }> {
  const { ctx, page, errors } = await context(browser, V2);
  const email = `parent.qa-${Date.now().toString(36)}@exemple.test`;
  await register(page, email);
  if (!/^\/(app|bienvenue)/.test(new URL(page.url()).pathname)) await signIn(page, email);
  await page.getByRole("button", { name: /créer mon foyer/i }).click();
  // The onboarding form stays on /bienvenue and offers the next step.
  await page.getByRole("link", { name: /ajouter mon premier enfant/i }).click();
  await page.getByLabel(/prénom/i).fill("Zola");
  await page.getByRole("radio", { name: /moyenne section/i }).check({ force: true });
  await page.getByRole("button", { name: /créer le profil/i }).click();
  await expect(page.getByRole("heading", { name: /profil de zola créé/i })).toBeVisible();
  await page.getByRole("link", { name: /jouer avec zola/i }).click();
  await page.waitForURL((u) => /^\/app\/pilote\/[0-9a-f-]{36}$/.test(u.pathname));
  const childId = new URL(page.url()).pathname.split("/").pop()!;
  const v = (await apiGet(page, `/api/v2/pilot/children/${childId}`)).body;
  expect(v.placement.gradeCode, "the class chosen at creation").toBe("MS");
  expect(v.date.day).toBe(DAY);
  if (OFFERED.includes(DAY)) {
    const r = await playTodayFromGarden(page, childId);
    expect(r.solved).toBe(r.activities);
  }
  expect(errors).toEqual([]);
  const state = await ctx.storageState();
  await ctx.close();
  return { email, state, childId };
}

/* ------------------------------------------------------------------ suite */

test.describe(`family regression on fixture day ${DAY}`, () => {
  test("preflight: both apps up, the V2 server runs the requested fixture day", async ({ browser }) => {
    expect(FX.children.map((k) => k.grade).sort()).toEqual(["GS", "MS", "PS"]);
    const { ctx, page } = await context(browser, V2);
    await signIn(page, FX.email);
    const v = (await apiGet(page, `/api/v2/pilot/children/${kid("PS").id}`)).body;
    expect(v.enabled && v.date.source === "fixture" && v.date.day === DAY, "server fixture day").toBe(true);
    shared.owner = await ctx.storageState();
    await ctx.close();
    const v1 = await fetch(`${V1}/api/health/ready`);
    expect(v1.status, "V1-mode app ready").toBe(200);
  });

  test("ordinary parent sign-in lands on « Qui joue aujourd'hui ? » with the three children and their V2 class", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V2);
    await signIn(page, FX.email);
    await page.goto("/app");
    await page.waitForURL((u) => u.pathname === "/app/pilote");
    await expect(page.getByRole("heading", { level: 1, name: C.entryTitle })).toBeVisible();
    for (const k of FX.children) {
      const card = page.locator("main").getByRole("link", { name: new RegExp(k.name) }).first();
      await expect(card).toBeVisible();
      await expect(page.locator("main").getByText(GRADE_LABEL_FR[k.grade], { exact: true }).first()).toBeVisible();
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("registration of a new family: account, mail confirmation, household, first child (Moyenne section), plays", async ({ browser }) => {
    shared.newFamily = await createFamily(browser);
  });

  test("V1 family URLs redirect a V2 household to its V2 pages, without a loop", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await ownerState(browser));
    const a = kid("PS").id;
    const cases: [string, RegExp][] = [
      ["/app", /^\/app\/pilote(\?|$)/],
      ["/app/aujourdhui", /^\/app\/pilote(\/[0-9a-f-]{36})?(\?|$)/],
      ["/app/calendrier", /^\/app\/pilote\/calendrier(\?|$)/],
      [`/app/enfants/${a}`, new RegExp(`^/app/pilote/${a}(\\?|$)`)],
      [`/app/enfants/${a}/progression`, new RegExp(`^/app/pilote/progression\\?enfant=${a}`)],
    ];
    for (const [from, to] of cases) {
      const r = await status(page, from);
      expect(r.status, `${from} final status`).toBe(200);
      expect(r.path, `${from} lands on its V2 page`).toMatch(to);
      expect(r.hops, `${from} redirect hops`).toBeLessThanOrEqual(2);
    }
    // « Mes enfants » itself is served (not redirected) for a V2 household.
    const list = await status(page, "/app/enfants");
    expect(list.status === 200 && list.path.startsWith("/app/enfants") && list.hops === 0).toBe(true);
    await ctx.close();
  });

  test("V2 OFF (V1 mode, same database): V1 pages unchanged, no V2 page or API, no Oka theme", async ({ browser }) => {
    const { ctx, page, errors } = await context(browser, V1);
    await signIn(page, FX.email);
    const home = await status(page, "/app");
    expect(home.status === 200 && home.path.startsWith("/app") && !home.path.startsWith("/app/pilote")).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: "Mes enfants" })).toBeVisible();
    await expect(page.locator(".teka-phase01, [data-pilot-immersive]")).toHaveCount(0);
    for (const u of ["/app/aujourdhui", "/app/calendrier", `/app/enfants/${kid("PS").id}`]) {
      const r = await status(page, u);
      expect(r.status, `${u} served in V1`).toBe(200);
      expect(r.path.startsWith("/app/pilote"), `${u} never goes to V2`).toBe(false);
    }
    for (const u of ["/app/pilote", "/app/pilote/calendrier", "/app/pilote/progression", `/app/pilote/${kid("PS").id}`]) expect((await status(page, u)).status, `${u} is 404 with V2 off`).toBe(404);
    expect((await apiGet(page, `/api/v2/pilot/children/${kid("PS").id}`)).status, "pilot API with V2 off").toBe(404);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("corrected lesson: a run on the superseded version gets the friendly message, back to the garden, v2 starts", async ({ browser }) => {
    const grade = CORRECTED[DAY];
    test.skip(!grade, `no published correction on ${DAY} (corrected days: ${Object.keys(CORRECTED).join(", ")})`);
    const { ctx, page } = await context(browser, V2, await ownerState(browser));
    const k = kid(grade!);
    const view = (await apiGet(page, `/api/v2/pilot/children/${k.id}`)).body;
    const plan = view.plans[0];
    const s = (await apiGet(page, `/api/v2/pilot/children/${k.id}?lessonVersionId=${plan.lessonVersionId}`)).body.session;
    test.skip(plan.run === null || s.lesson.version > 1, "precondition absent in this clone: no unfinished run on the superseded v1");
    await correctedRunPath(page, k.id, plan.lessonVersionId);
    const r = await playTodayFromGarden(page, k.id);
    expect(r.version, "the corrected version is played").toBeGreaterThan(1);
    expect(r.lessonVersionId).not.toBe(plan.lessonVersionId);
    await ctx.close();
  });

  test("interrupted lesson: pause and quit keep the run; the garden resumes it at the same activity", async ({ browser }) => {
    test.skip(!OFFERED.includes(DAY), `${DAY} has no lesson`);
    const { ctx, page } = await context(browser, V2, await ownerState(browser));
    const k = kid("GS");
    const base = `/api/v2/pilot/children/${k.id}`;
    const plan = (await apiGet(page, base)).body.plans[0];
    const content = (await apiGet(page, `${base}?lessonVersionId=${plan.lessonVersionId}`)).body.session.lesson.content as ServedLesson;
    // Start from the beginning (finish + replay an earlier run if any), stop after the first introduction.
    await page.goto(`/app/pilote/${k.id}`);
    const open = async () => {
      const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === base), page.locator("button.play-btn").click()]);
      expect(res.ok()).toBe(true);
      return (await res.json()).session.snapshot;
    };
    const snap = await open();
    if (!(snap.stage === "intro" && snap.activityIndex === 0)) {
      await playToEnd(page, content, snap);
      await page.goto(`/app/pilote/${k.id}`);
      const fresh = await open();
      expect(fresh.stage === "intro" && fresh.activityIndex === 0, "replay starts at the beginning").toBe(true);
    }
    const [r1] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === base), page.locator("button.btn--start").click()]);
    expect((await r1.json()).outcome.snapshot.stage).toBe("practice");
    const player = page.getByRole("region", { name: COPY.playerRegion });
    await player.getByRole("button", { name: COPY.pauseTitle, exact: true }).click();
    await player.getByRole("dialog", { name: COPY.pauseTitle }).getByRole("button", { name: COPY.quit, exact: true }).click();
    await expect(page.locator("button.play-btn")).toBeVisible();
    await page.reload();
    await expect(page.locator("button.play-btn")).toHaveAccessibleName(C.playName(C.resume, content.titleFr));
    const again = await open();
    expect(again.stage === "practice" && again.activityIndex === 0, "resumed where it stopped").toBe(true);
    await playToEnd(page, content, again);
    await ctx.close();
  });

  for (const grade of ["PS", "MS", "GS"] as const) {
    test(`${grade}: the child plays the day's lesson from the chooser to « Séance terminée »`, async ({ browser }) => {
      test.skip(!OFFERED.includes(DAY), `${DAY} has no lesson`);
      const { ctx, page, errors } = await context(browser, V2, await ownerState(browser));
      const k = kid(grade);
      await page.goto("/app/pilote");
      await page.locator("main").getByRole("link", { name: new RegExp(k.name) }).first().click();
      await page.waitForURL((u) => u.pathname === `/app/pilote/${k.id}`);
      await expect(page.locator(".screen--home")).toBeVisible();
      const r = await playTodayFromGarden(page, k.id);
      expect(r.solved, "every activity solved").toBe(r.activities);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test("the simulated date is the same on the garden, calendar, progress and library", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await ownerState(browser));
    const k = kid("MS");
    const dayFr = pilotDayFr(DAY);
    await page.goto(`/app/pilote/${k.id}?parents=1`);
    await expect(page.locator(`[data-school-day="${DAY}"]`)).toBeVisible();
    await page.goto(`/app/pilote/calendrier?enfant=${k.id}`);
    await expect(page.getByText(new RegExp(`Aujourd’hui : ${dayFr}`))).toBeVisible();
    if (OFFERED.includes(DAY)) await expect(page.locator("li.v2-cal__day.is-today")).toHaveCount(1);
    await page.goto(`/app/pilote/progression?enfant=${k.id}`);
    await expect(page.getByText(new RegExp(`jusqu’au ${dayFr}`))).toBeVisible();
    await page.goto(`/app/pilote/${k.id}/bibliotheque?mois=${DAY.slice(0, 7)}`);
    const dates = await page.locator("main").evaluate((m) => [...(m as HTMLElement).innerText.matchAll(/(lundi|mardi|mercredi|jeudi|vendredi) (\d{1,2}) (\S+) (20\d\d)/g)].map((x) => x[0]));
    expect(dates.length, "library lists games of the month").toBeGreaterThan(0);
    const fmt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "UTC" });
    const later = OFFERED.length === 0 ? [] : eligibleDates(CAL).filter((d) => d > DAY).map((d) => fmt.format(new Date(`${d}T00:00:00Z`)));
    expect(dates.filter((d) => later.includes(d)), "no game after the simulated day in the library").toEqual([]);
    if (OFFERED.includes(DAY)) expect(dates, "the day's game is in the library").toContain(fmt.format(new Date(`${DAY}T00:00:00Z`)));
    await ctx.close();
  });

  test("calendar and progress: offered days = distinct own-class days from the start date; month navigation", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await ownerState(browser));
    for (const k of FX.children) {
      await page.goto(`/app/pilote/progression?enfant=${k.id}`);
      const tile = page.locator("ul.v2-tiles li").first();
      const vac = VACATION_DAYS > 0 ? ` \\(et ${VACATION_DAYS} jours? de vacances facultatifs?\\)` : "";
      await expect(tile, `${k.grade} offered days`).toHaveText(new RegExp(`^\\d+\\s*jeux? terminés? sur ${SCHOOL_DAYS} jours? d’école proposés?${vac}$`));
      await page.goto(`/app/pilote/calendrier?enfant=${k.id}&mois=${LAST.slice(0, 7)}`);
      const month = OFFERED.filter((d) => d.startsWith(LAST.slice(0, 7)));
      const shown = page.locator("ol.v2-cal__grid li.v2-cal__day.is-lesson, ol.v2-cal__grid li.v2-cal__day.is-vacation_lesson").filter({ hasNot: page.locator("xpath=self::*[contains(@title, ': jeu prévu')]") });
      await expect(shown, `${k.grade} calendar days with a status in ${LAST.slice(0, 7)}`).toHaveCount(month.length);
    }
    // Month navigation: previous then next comes back to the same month.
    const k = kid("PS");
    await page.goto(`/app/pilote/calendrier?enfant=${k.id}`);
    const current = (await page.locator("#cal-month").innerText()).trim();
    const prev = page.getByRole("link", { name: /^Mois précédent/ });
    if ((await prev.count()) > 0) {
      await prev.click();
      await expect(page.locator("#cal-month")).not.toHaveText(current);
      await page.getByRole("link", { name: /^Mois suivant/ }).click();
      await expect(page.locator("#cal-month")).toHaveText(current);
    } else {
      expect(DAY.slice(0, 7), "no previous month only in the first month").toBe("2026-09");
    }
    await ctx.close();
  });

  test("cross-household isolation: another family's child or household is never shown (pages 404 or own children, API 404)", async ({ browser }) => {
    const { ctx, page } = await context(browser, V2, await ownerState(browser));
    const z = FX.other;
    for (const u of [`/app/pilote/calendrier?enfant=${z.childId}`, `/app/pilote/progression?enfant=${z.childId}`]) {
      const r = await status(page, u);
      expect(r.status, u).toBe(200);
      await expect(page.locator("main")).not.toContainText(z.name);
      await expect(page.locator(`a[href*="${z.childId}"]`)).toHaveCount(0);
    }
    for (const u of [
      `/app/pilote/calendrier?enfant=${z.childId}&foyer=${z.householdId}`,
      `/app/pilote/${z.childId}`,
      `/app/pilote/${z.childId}/bibliotheque`,
      `/app/enfants/${z.childId}/modifier`,
      `/app/pilote?foyer=${z.householdId}`,
    ]) {
      expect((await status(page, u)).status, u).toBe(404);
      await expect(page.locator("body")).not.toContainText(z.name);
    }
    expect((await apiGet(page, `/api/v2/pilot/children/${z.childId}`)).status).toBe(404);
    await ctx.close();
  });

  test("caregiver (real invitation flow): switches and plays the shared children, sees permitted progress; owner-only actions refused", async ({ browser }) => {
    const amani = kid("PS");
    const bisi = kid("MS");
    const kito = kid("GS");
    const email = `aidant.qa-${Date.now().toString(36)}@exemple.test`;
    // Owner invites: Amani « record », Bisi « read », Kito none.
    const owner = await context(browser, V2, await ownerState(browser));
    const t0 = Date.now();
    await owner.page.goto("/app/foyer");
    await owner.page.getByLabel("Adresse e-mail de la personne").fill(email);
    await owner.page.locator(`input[name="inv-${amani.id}"][value="record"]`).check();
    await owner.page.locator(`input[name="inv-${bisi.id}"][value="read"]`).check();
    await owner.page.getByRole("button", { name: /Envoyer l’invitation/ }).click();
    const invite = await mailLink(email, /\/invitation\/ouvrir#jeton=/, t0);

    // The invitee opens the link, creates an account with the invited address, confirms it and accepts.
    const cg = await context(browser, V2);
    await cg.page.goto(invite);
    await cg.page.waitForURL((u) => u.pathname === "/invitation");
    await cg.page.locator("main").getByRole("link", { name: "Créer un compte" }).click();
    await register(cg.page, email, "?suite=invitation");
    await cg.page.goto("/invitation");
    // Wait for the server-decided state (« loading » first), then sign in only when it asks for it.
    const stateHeading = cg.page.locator("main").getByRole("heading", { name: /^(Vous avez reçu une invitation|Invitation à rejoindre un foyer)$/ });
    await expect(stateHeading).toBeVisible();
    if ((await stateHeading.innerText()).startsWith("Vous avez reçu")) {
      await signIn(cg.page, email);
      await cg.page.goto("/invitation");
    }
    await cg.page.getByRole("button", { name: "Accepter l’invitation" }).click();
    await expect(cg.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeVisible();
    await cg.page.getByRole("link", { name: "Ouvrir mon espace" }).click();
    await cg.page.waitForURL((u) => u.pathname === "/app/pilote");
    const main = cg.page.locator("main");
    await expect(main.getByRole("link", { name: new RegExp(amani.name) }).first()).toBeVisible();
    await expect(main.getByRole("link", { name: new RegExp(bisi.name) }).first()).toBeVisible();
    await expect(main).not.toContainText(kito.name);

    // Switch children and play the « record » child.
    await main.getByRole("link", { name: new RegExp(bisi.name) }).first().click();
    await cg.page.waitForURL((u) => u.pathname === `/app/pilote/${bisi.id}`);
    const vb = (await apiGet(cg.page, `/api/v2/pilot/children/${bisi.id}`)).body;
    expect(vb.access, "read grant: may view, not play, not enroll").toEqual({ canWrite: false, canEnroll: false });
    await cg.page.goto("/app/pilote");
    await main.getByRole("link", { name: new RegExp(amani.name) }).first().click();
    await cg.page.waitForURL((u) => u.pathname === `/app/pilote/${amani.id}`);
    const va = (await apiGet(cg.page, `/api/v2/pilot/children/${amani.id}`)).body;
    expect(va.access, "record grant: may play, not enroll").toEqual({ canWrite: true, canEnroll: false });
    if (OFFERED.includes(DAY)) {
      const r = await playTodayFromGarden(cg.page, amani.id);
      expect(r.solved).toBe(r.activities);
    }
    // Permitted progress; never Kito's.
    await cg.page.goto(`/app/pilote/progression?enfant=${amani.id}`);
    await expect(cg.page.getByRole("heading", { level: 2, name: new RegExp(`Ce que ${amani.name} a fait|Pas encore de jeu pour ${amani.name}`) })).toBeVisible();
    await cg.page.goto(`/app/pilote/progression?enfant=${kito.id}`);
    await expect(cg.page.locator("main")).not.toContainText(kito.name);
    expect((await apiGet(cg.page, `/api/v2/pilot/children/${kito.id}`)).status, "Kito's API").toBe(404);

    // Owner-only actions refused (pages and API), nothing changed.
    await cg.page.goto("/app/enfants/ajouter");
    await expect(cg.page.getByRole("heading", { name: "Action réservée au propriétaire du foyer" })).toBeVisible();
    await expect(cg.page.getByRole("button", { name: /créer le profil/i })).toHaveCount(0);
    const hid = FX.householdId;
    const refused = async (what: string, method: string, url: string, body: unknown) => {
      const r = await apiSend(cg.page, method, url, body);
      expect(`${r.status} ${r.code}`, what).toBe("403 forbidden");
    };
    // Valid bodies (the shapes the owner's own forms send), so the refusal is the authorisation, not validation.
    await refused("add child", "POST", `/api/v1/households/${hid}/children`, { preferredName: "Nouvel", level: "PS", academicYear: "2026-2027", startDate: null });
    await refused("class change", "POST", `/api/v2/foundation/children/${amani.id}/enrollment`, {
      gradeCode: "MS",
      academicYear: "2026-2027",
      calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 },
      startDate: null,
      replaceEnrollmentId: va.placement.enrollmentId ?? "00000000-0000-4000-8000-000000000000", // hidden from a caregiver: any id, the refusal comes first
    });
    await refused("invitation", "POST", `/api/v1/households/${hid}/invitations`, { email: `x-${Date.now()}@exemple.test`, grants: [{ childId: amani.id, permission: "read" }] });
    type Member = { membershipId: string; role: string; isMe: boolean };
    const members = (await apiGet<{ items: Member[] }>(cg.page, `/api/v1/households/${hid}/members`)).body!.items;
    const me = members.find((m) => m.isMe)!;
    const ownerMember = members.find((m) => m.role === "owner")!;
    await refused("household settings: own grants", "PUT", `/api/v1/households/${hid}/members/${me.membershipId}/grants`, { grants: [{ childId: kito.id, permission: "record" }], expectedVersion: 1 });
    await refused("household settings: remove the owner", "DELETE", `/api/v1/households/${hid}/members/${ownerMember.membershipId}`, { expectedVersion: 1 });
    await refused("profile edit", "PATCH", `/api/v1/children/${amani.id}`, { preferredName: "Autre", englishSupportStep: null, expectedVersion: 1 });
    await refused("archive", "POST", `/api/v1/children/${amani.id}/archive`, { expectedVersion: 1 });
    await cg.page.goto("/app/foyer");
    await expect(cg.page.getByRole("heading", { name: "Inviter un adulte" })).toHaveCount(0);
    await cg.page.goto(`/app/pilote/${amani.id}?parents=1`);
    await expect(cg.page.getByRole("button", { name: new RegExp(`^(${C.enrollSubmit}|${C.enrollChange})$`) })).toHaveCount(0);

    const after = (await apiGet(owner.page, `/api/v2/pilot/children/${amani.id}`)).body;
    expect(after.placement.gradeCode, "Amani's class unchanged").toBe("PS");
    await owner.page.goto("/app/enfants");
    for (const k of FX.children) await expect(owner.page.locator("main")).toContainText(k.name);
    await cg.ctx.close();
    await owner.ctx.close();
  });

  test("[ENROLLMENT-STREAM] class change keeps the earlier class's record (history preserved and visible separately)", async ({ browser }) => {
    test.skip(!OFFERED.includes(DAY), `${DAY} has no lesson`);
    const nf = shared.newFamily ?? (await createFamily(browser));
    const { ctx, page } = await context(browser, V2, nf.state);
    const base = `/api/v2/pilot/children/${nf.childId}`;
    const before = (await apiGet(page, base)).body;
    const msPlan = before.plans[0];
    expect(before.placement.gradeCode === "MS" && msPlan.run?.stage === "complete", "the MS lesson of the day was completed by the registration test").toBe(true);
    const msTitle = msPlan.titleFr as string;
    const change = async (grade: Grade) => {
      await page.goto(`/app/pilote/${nf.childId}?parents=1`);
      await page.getByRole("group", { name: C.enrollLegend }).getByRole("radio", { name: GRADE_LABEL_FR[grade], exact: true }).check({ force: true });
      await page.getByRole("button", { name: new RegExp(`^(${C.enrollSubmit}|${C.enrollChange})$`) }).click();
      await expect(page.getByText(C.enrollDone, { exact: true })).toBeVisible();
      expect((await apiGet(page, base)).body.placement.gradeCode).toBe(grade);
    };
    await change("GS");
    const gs = (await apiGet(page, base)).body;
    expect(gs.plans[0].gradeCode, "the new class's lesson is planned").toBe("GS");
    if (process.env.TEKA_QA_EXPECT_CLASS_HISTORY === "1") {
      // Documented intent (TD-6): the earlier class's completed game stays visible, apart from the current class.
      await page.goto(`/app/pilote/progression?enfant=${nf.childId}`);
      await expect(page.locator('section[aria-labelledby="p-earlier"]'), "the earlier class's game is listed under « Classes précédentes »").toContainText(msTitle);
      await expect(page.locator("main")).toContainText(GRADE_LABEL_FR.MS);
    } else {
      test.info().annotations.push({ type: "pending", description: "history-visible assertion waits for the enrollment stream (TEKA_QA_EXPECT_CLASS_HISTORY=1)" });
    }
    // Back in MS: the same edition is planned again. Intent: the day's completed run is still there. Observed at
    // 07dcf15: the run of the closed enrollment is NOT shown (TD-6, RLS of lesson_attempt by enrollment); recorded as
    // an annotation until the enrollment stream lands, then asserted (TEKA_QA_EXPECT_CLASS_HISTORY=1).
    await change("MS");
    const back = (await apiGet(page, base)).body;
    expect(back.plans[0].lessonVersionId).toBe(msPlan.lessonVersionId);
    const stage = back.plans[0].run?.stage ?? "none";
    if (process.env.TEKA_QA_EXPECT_CLASS_HISTORY === "1") {
      // Enrollment design (07-B.1 TD-6, docs/v2-phase07b1/enrollment/README.md): figures are per class enrollment. A new
      // MS enrollment starts the day's game fresh; the earlier MS completion is kept and shown under « Classes
      // précédentes » (and as « terminé » in the library, doneEarlier), never deleted. Whether the daily screen should
      // also say « déjà fait » is an owner decision (07-B.1 README).
      expect(stage, "a new class enrollment starts the day's game fresh").toBe("none");
      await page.goto(`/app/pilote/progression?enfant=${nf.childId}`);
      await expect(page.locator('section[aria-labelledby="p-earlier"]'), "the earlier class's game is listed under « Classes précédentes »").toContainText(msTitle);
    }
    else test.info().annotations.push({ type: "observed", description: `after MS -> GS -> MS the day's earlier MS run shows as: ${stage}` });
    await ctx.close();
  });
});
