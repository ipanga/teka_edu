/**
 * Phase 09-A app stream: PILOT BROWSER VERIFICATION on the local canonical rig (rig-db.ts; LOCAL ONLY). One fictional
 * household per browser project, created through the real UI, on the real clock (December, far from the September
 * lessons), with the exact pilot lesson versions published by the rig (September packages: base + 09-03 edition 2 +
 * 09-03 GS edition 3 + r5 corrections). Covers: registration, e-mail confirmation (local Mailpit), sign-in, household,
 * operator invitation (as the operator would: migrator SQL on the disposable DB), PS/MS/GS children through the add-child
 * form, the programme day (« Programme pilote, jour N sur 9 »), lesson start, audio playback (media 200/206, the element
 * plays to its end), completion, resume after a reload, audio failure (aborted clip) and recovery (« Réessayer le son »),
 * parent progress, a later programme day (09-03 GS = edition 3), phone/tablet viewports, axe-core, keyboard reachability,
 * French UI wording. Results go to RIG_OUT/<project>-*.json; screenshots (few, JPEG) to RIG_OUT/shots.
 *
 * env: RIG_BASE (app origin), RIG_MIGRATOR_URL + RIG_ADMIN_URL (the disposable rig DB), MAILPIT_API, RIG_OUT.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { COPY } from "../../../../src/components/v2/pilot/copy";
import { answer, apiGet, playToEnd, waitForAnswers, type ServedLesson, type Snapshot } from "../../../../tests/e2e-pilot/support/play";

const BASE = process.env.RIG_BASE!;
const MAILPIT = process.env.MAILPIT_API ?? "http://127.0.0.1:8029";
const OUT = process.env.RIG_OUT!;
const PASSWORD = "Une phrase locale assez longue pour les essais";
const SHOTS = path.join(OUT, "shots");
mkdirSync(SHOTS, { recursive: true });

type Grade = "PS" | "MS" | "GS";
const LEVEL: Record<Grade, string> = { PS: "Petite section", MS: "Moyenne section", GS: "Grande section" };
const record: Record<string, unknown> = {};
const note = (k: string, v: unknown) => {
  record[k] = v;
};

async function sql<T = any>(url: string, text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}
const migrator = <T = any>(t: string, p: unknown[] = []) => sql<T>(process.env.RIG_MIGRATOR_URL!, t, p);
const admin = <T = any>(t: string, p: unknown[] = []) => sql<T>(process.env.RIG_ADMIN_URL!, t, p);
/** The operator's programme write (PILOT-ACCESS.md section 3): every column and the trace, never a partial update. */
const setProgramme = (startsOn: string) =>
  migrator(
    `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference)
     values (1, date '2026-09-01', date '2026-09-11', $1::date, 'FICTIF rig 09-A', 'FICTIF rig 09-A (local, disposable)')
     on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
       starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = now()`,
    [startsOn],
  );

async function mailLink(request: APIRequestContext, to: string): Promise<string> {
  let link: string | null = null;
  await expect
    .poll(
      async () => {
        const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=5`);
        const msg = ((await res.json()) as { messages: { ID: string; Subject: string }[] }).messages.find((m) => m.Subject.includes("Confirmez"));
        if (!msg) return false;
        const full = (await (await request.get(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
        link = full.Text.match(new RegExp(`${BASE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/api/v1/auth/[^\\s]+`))?.[0] ?? null;
        return link !== null;
      },
      { timeout: 30_000, intervals: [500, 1000] },
    )
    .toBe(true);
  return link!;
}

/**
 * Types like a person (click, then key by key). The installed Firefox driven over WebDriver BiDi does not deliver the
 * input events of locator.fill() to React (the fields stayed empty, measured 2026-12-10); typing works in every engine.
 */
async function typeInto(field: Locator, text: string): Promise<void> {
  await field.click();
  await field.pressSequentially(text);
  await expect(field).toHaveValue(text);
}

/** Counts media playback in the page: every HTMLMediaElement that starts playing / reaches its end. */
async function instrumentMedia(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as any;
    w.__teka = { playing: 0, ended: 0, errors: 0 };
    const seen = new WeakSet<HTMLMediaElement>();
    const hook = (el: HTMLMediaElement) => {
      if (seen.has(el)) return;
      seen.add(el);
      el.addEventListener("playing", () => w.__teka.playing++);
      el.addEventListener("ended", () => w.__teka.ended++);
      el.addEventListener("error", () => w.__teka.errors++);
    };
    // eslint-disable-next-line @typescript-eslint/unbound-method -- re-bound with call(this) below
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      hook(this);
      return play.call(this);
    };
  });
}
const mediaStats = (page: Page) => page.evaluate(() => (window as any).__teka as { playing: number; ended: number; errors: number });

/** Visible text checks: no English UI words, no placeholder / debug strings. */
async function frenchCheck(page: Page, where: string): Promise<string[]> {
  const text = await page.evaluate(() => document.body.innerText);
  const bad: string[] = [];
  for (const rx of [/\b(Loading|Error|Submit|Cancel|Next|Back|Play|Settings|Sign in|Sign out|Continue|Retry)\b/, /\b(undefined|null|NaN|TODO|FIXME|lorem|placeholder)\b/i, /\{\{|\}\}/]) {
    const m = text.match(rx);
    if (m) bad.push(`${where}: « ${m[0]} »`);
  }
  return bad;
}

/** axe after the page settled (network idle, reduced motion: no fade-in caught half-way), with the first targets. */
async function axe(page: Page, where: string): Promise<string[]> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForLoadState("networkidle");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations.map(
    (v) =>
      `${where}: ${v.id}(${v.impact ?? "?"}) x${v.nodes.length}: ${v.nodes
        .slice(0, 3)
        .map((n) => `${n.target.join(" ")}${n.any[0]?.message ? ` [${n.any[0].message.slice(0, 140)}]` : ""}`)
        .join(" | ")}`,
  );
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(SHOTS, `${name}.jpg`), type: "jpeg", quality: 45, fullPage: false });
}

const isPilotPost = (base: string) => (r: { request(): { method(): string }; url(): string }) => r.request().method() === "POST" && new URL(r.url()).pathname === base;

async function writeJson(page: Page, base: string, click: () => Promise<void>): Promise<any> {
  const [res] = await Promise.all([page.waitForResponse(isPilotPost(base), { timeout: 30_000 }), click()]);
  expect(res.ok(), `pilot write ${res.status()}`).toBe(true);
  return res.json();
}

test.describe.configure({ mode: "serial" });

test("pilot journey on the canonical rig: account, children, programme day, play, audio, resume, failure/recovery, progress, viewports, a11y", async ({ page, request, browserName }, info) => {
  test.setTimeout(20 * 60_000);
  const project = info.project.name;
  const failures: string[] = [];
  const soft = (ok: boolean, what: string) => {
    if (!ok) failures.push(what);
  };
  await instrumentMedia(page);
  const mediaResponses: { status: number; type: string }[] = [];
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v2/pilot/media/")) mediaResponses.push({ status: r.status(), type: r.headers()["content-type"] ?? "" });
  });
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(`${e.name}: ${e.message.slice(0, 160)}`));

  /* 1. registration, confirmation, sign-in, household */
  const email = `p09a.${project}.${Date.now().toString(36)}@exemple.test`;
  await page.goto(`${BASE}/inscription`);
  await page.waitForLoadState("networkidle"); // forms are filled once hydrated (BiDi Firefox types before hydration otherwise)
  await typeInto(page.getByLabel("Adresse e-mail"), email);
  await typeInto(page.getByLabel("Mot de passe", { exact: true }), PASSWORD);
  await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
  await page.goto(await mailLink(request, email));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  await page.goto(`${BASE}/connexion`);
  await page.waitForLoadState("networkidle"); // forms are filled once hydrated (BiDi Firefox types before hydration otherwise)
  await typeInto(page.getByLabel("Adresse e-mail"), email);
  await typeInto(page.getByLabel("Mot de passe", { exact: true }), PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/bienvenue$/);
  await page.waitForLoadState("networkidle");
  await typeInto(page.getByLabel("Nom du foyer (facultatif)"), `Foyer FICTIF ${project}`);
  await page.getByRole("button", { name: "Créer mon foyer" }).click();
  await expect(page.getByRole("heading", { name: "Votre foyer est prêt" })).toBeVisible();
  note("registration_signin_household", "ok");

  /* 2. operator invitation (as the operator: migrator, guard + cap of 0026 apply) */
  const hid = (await admin<{ id: string }>("select m.household_id::text as id from public.household_membership m join public.auth_user u on u.id = m.user_id where lower(u.email) = lower($1) and m.role = 'owner'", [email]))[0]!.id;
  await migrator("insert into teka_v2_release.pilot_household (household_id, time_zone) values ($1, 'Africa/Kinshasa')", [hid]);
  note("invited", true);

  /* 3. three children PS / MS / GS through the real form (V2 enrollment offered to an admitted household) */
  const kids: Record<Grade, string> = { PS: "", MS: "", GS: "" };
  for (const [g, name] of [["PS", "Ama"], ["MS", "Bilo"], ["GS", "Cimi"]] as const) {
    await page.goto(`${BASE}/app/enfants/ajouter`);
    await page.waitForLoadState("networkidle");
    await typeInto(page.getByLabel("Prénom d’usage ou surnom"), name);
    await page.locator("label.choice", { hasText: LEVEL[g] }).click();
    await page.getByRole("button", { name: "Créer le profil" }).click();
    await expect(page.getByRole("heading", { name: `Profil de ${name} créé` })).toBeVisible({ timeout: 20_000 });
    // V2 household: the success card offers « Jouer avec <prénom> » (the class was recorded) instead of the profile link.
    const href = await page.getByRole("link", { name: `Jouer avec ${name}` }).getAttribute("href");
    kids[g] = href!.match(/\/app\/pilote\/([0-9a-f-]{36})/)![1]!;
  }
  const expected = await admin<{ grade: Grade; date: string; key: string; version: number; id: string; title: string }>(
    `select v.grade_code as grade, v.assignment_date::text as date, e.lesson_key as key, e.version_no as version, e.id::text as id, e.content->>'titleFr' as title
       from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
      where v.assignment_date between date '2026-09-01' and date '2026-09-11' order by 2, 1`,
  );
  const views: Record<string, any> = {};
  for (const g of ["PS", "MS", "GS"] as Grade[]) {
    const v = (await apiGet(page, `/api/v2/pilot/children/${kids[g]}`)).body;
    views[g] = { enabled: v.enabled, grade: v.placement.gradeCode, date: v.date, plans: v.plans.map((p: any) => p.lessonVersionId) };
    const want = expected.find((x) => x.grade === g && x.date === "2026-09-01")!;
    soft(v.placement.gradeCode === g, `${g}: placement ${v.placement.gradeCode}`);
    soft(v.date.source === "programme" && v.date.day === "2026-09-01" && v.date.programme?.pilotDay === 1 && v.date.programme?.pilotDays === 9, `${g}: date ${JSON.stringify(v.date)}`);
    soft(v.plans.length === 1 && v.plans[0].lessonVersionId === want.id, `${g}: plan is ${want.key}@${want.version}`);
  }
  note("children_views_day1", views);
  note("real_clock_utc", new Date().toISOString());

  /* 4. garden: programme wording, French text, axe, keyboard */
  // The programme line is in the parent zone (« Pour les parents »); the child home shows only the game.
  await page.goto(`${BASE}/app/pilote/${kids.PS}`);
  await page.getByRole("button", { name: "Pour les parents" }).click();
  await expect(page.getByText(/Programme pilote, jour 1 sur 9 : leçon du mardi 1(er)? septembre/)).toBeVisible();
  const french: string[] = [...(await frenchCheck(page, "parent-zone"))];
  const axeFindings: string[] = [...(await axe(page, "parent-zone"))];
  await shot(page, `${project}-parent-zone-desktop`);
  await page.goto(`${BASE}/app/pilote/${kids.PS}`);
  await page.locator("button.play-btn").waitFor();
  const lang = await page.evaluate(() => document.documentElement.lang);
  soft(lang === "fr", `html lang ${lang}`);
  french.push(...(await frenchCheck(page, "garden")));
  axeFindings.push(...(await axe(page, "garden")));
  await shot(page, `${project}-garden-desktop`);
  // Keyboard: the « play » control is reachable with Tab and named.
  let reached = false;
  await page.locator("body").focus();
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
    reached = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.classList.contains("play-btn") ?? false);
  }
  note("keyboard_play_reachable", reached);
  soft(reached, "keyboard: play button not reached with Tab");
  const playName = await page.locator("button.play-btn").getAttribute("aria-label").catch(() => null);
  note("play_button_name", playName ?? (await page.locator("button.play-btn").innerText()));

  /* 5. PS: play the whole lesson; audio requests 200/206 and media elements play to their end */
  const psBase = `/api/v2/pilot/children/${kids.PS}`;
  const psPlan = views.PS.plans[0];
  const psSession = (await apiGet(page, `${psBase}?lessonVersionId=${psPlan}`)).body.session;
  const psContent = psSession.lesson.content as ServedLesson;
  const open = await writeJson(page, psBase, () => page.locator("button.play-btn").click());
  await shot(page, `${project}-player-desktop`);
  axeFindings.push(...(await axe(page, "player")));
  french.push(...(await frenchCheck(page, "player")));
  const solved = await playToEnd(page, psContent, open.session.snapshot as Snapshot);
  const after = (await apiGet(page, psBase)).body;
  soft(after.plans[0]?.run?.stage === "complete", "PS: run not complete on the server");
  const stats = await mediaStats(page);
  note("ps_play", { lesson: psSession.lesson.lessonId, version: psSession.lesson.version, activities: psContent.activities.length, solved, media: stats, mediaResponses: mediaResponses.length, mediaStatuses: [...new Set(mediaResponses.map((m) => m.status))] });
  soft(stats.playing > 0 && stats.ended > 0, `PS: media did not play (${JSON.stringify(stats)})`);
  soft(mediaResponses.every((m) => [200, 206, 304].includes(m.status)), `media statuses ${JSON.stringify([...new Set(mediaResponses.map((m) => m.status))])}`);
  await expect(page.getByRole("heading", { name: "Séance terminée" })).toBeVisible();
  french.push(...(await frenchCheck(page, "end")));

  /* 6. MS: resume after a reload (same run, same activity) then completion */
  const msBase = `/api/v2/pilot/children/${kids.MS}`;
  const msSession = (await apiGet(page, `${msBase}?lessonVersionId=${views.MS.plans[0]}`)).body.session;
  const msContent = msSession.lesson.content as ServedLesson;
  await page.goto(`${BASE}/app/pilote/${kids.MS}`);
  await writeJson(page, msBase, () => page.locator("button.play-btn").click());
  const snap = (await writeJson(page, msBase, () => page.locator("button.btn--start").click())).outcome.snapshot;
  const res1 = await answer(page, msContent.activities[snap.activityIndex] as any);
  const s1 = (await res1.json()).outcome.snapshot as Snapshot & { key?: string };
  await page.reload();
  await page.goto(`${BASE}/app/pilote/${kids.MS}`);
  const resumed = (await writeJson(page, msBase, () => page.locator("button.play-btn").click())).session.snapshot as Snapshot;
  note("ms_resume", { before: { stage: s1.stage, activityIndex: s1.activityIndex }, after: { stage: resumed.stage, activityIndex: resumed.activityIndex } });
  soft(resumed.activityIndex === s1.activityIndex && resumed.stage === s1.stage, "MS: resume did not continue the same run");
  await playToEnd(page, msContent, resumed);

  /* 7. GS: audio failure (the first instruction clip is refused) and recovery */
  const gsBase = `/api/v2/pilot/children/${kids.GS}`;
  const gsSession = (await apiGet(page, `${gsBase}?lessonVersionId=${views.GS.plans[0]}`)).body.session;
  const gsContent = gsSession.lesson.content as ServedLesson & { activities: any[] };
  const a0 = gsContent.activities[0];
  const promptSrc = gsSession.media.audio[`${a0.promptAudio?.mediaId}@${a0.promptAudio?.version}`]?.src as string | undefined;
  const failure: Record<string, unknown> = { firstKind: a0.kind };
  if (promptSrc) {
    const href = new URL(promptSrc, BASE).href;
    const cut = (u: URL) => u.href === href;
    await page.route(cut, (r) => r.abort("connectionreset"));
    await page.goto(`${BASE}/app/pilote/${kids.GS}`);
    await writeJson(page, gsBase, () => page.locator("button.play-btn").click());
    const st = (await writeJson(page, gsBase, () => page.locator("button.btn--start").click())).outcome.snapshot as Snapshot;
    failure.stage = st.stage;
    const silent = await page
      .locator('.screen--player[data-silent="true"], [data-audio-unavailable], [data-adult-fallback]')
      .first()
      .waitFor({ timeout: 45_000 })
      .then(
        () => true,
        () => false,
      );
    failure.unavailableShown = silent;
    soft(silent, "GS: the no-sound state was not shown");
    await shot(page, `${project}-sound-unavailable`);
    french.push(...(await frenchCheck(page, "sound-unavailable")));
    await page.unroute(cut);
    const retry = page.getByRole("button", { name: COPY.retrySound });
    if (await retry.isVisible()) await retry.click();
    const back = await page.locator("[data-audio-unavailable]").waitFor({ state: "detached", timeout: 30_000 }).then(
      () => true,
      () => false,
    );
    failure.recovered = back;
    soft(back, "GS: sound did not recover after « Réessayer le son »");
    if (back && st.stage === "practice") {
      await waitForAnswers(page);
      const judged = (await (await answer(page, a0)).json()).outcome.snapshot as Snapshot;
      failure.answerAfterRecovery = judged.lastResult ?? null;
      await playToEnd(page, gsContent, judged);
    }
  } else failure.skipped = "first activity has no instruction clip";
  note("gs_failure_recovery", failure);

  /* 8. parent progress, calendar, library */
  await page.goto(`${BASE}/app/pilote/progression`);
  await expect(page.locator("main")).toBeVisible();
  const progressText = await page.locator("main").innerText();
  note("progress_has_completed", /termin/i.test(progressText));
  soft(/termin/i.test(progressText), "progress page shows no completed lesson");
  axeFindings.push(...(await axe(page, "progress")));
  french.push(...(await frenchCheck(page, "progress")));
  await shot(page, `${project}-progress-desktop`);
  await page.goto(`${BASE}/app/pilote/calendrier`);
  await expect(page.getByText(/Programme pilote, jour 1 sur 9/)).toBeVisible();
  axeFindings.push(...(await axe(page, "calendar")));
  french.push(...(await frenchCheck(page, "calendar")));

  /* 9. a later programme day: programme and invitation moved 2 weekdays back -> pilot day 3 = 2026-09-03 (GS = edition 3),
   *    played to its end in the browser; then restored to day 1. */
  const kin = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kinshasa" }).format(new Date());
  const back = new Date(`${kin}T12:00:00Z`);
  for (let n = 0; n < 2; ) {
    back.setUTCDate(back.getUTCDate() - 1);
    if (back.getUTCDay() !== 0 && back.getUTCDay() !== 6) n++;
  }
  const startDay = back.toISOString().slice(0, 10);
  await setProgramme(startDay);
  await migrator("update teka_v2_release.pilot_household set invited_at = ($1::date)::timestamp at time zone 'Africa/Kinshasa' where household_id = $2", [startDay, hid]);
  const later = (await apiGet(page, gsBase)).body;
  const want3 = expected.find((x) => x.grade === "GS" && x.date === "2026-09-03");
  const day3: Record<string, unknown> = { kinshasaToday: kin, startsOn: startDay, date: later.date, plan: later.plans.map((p: any) => p.lessonVersionId), expected: want3 ? `${want3.key}@${want3.version}` : null };
  soft(later.date.source === "programme" && later.date.day === "2026-09-03" && later.date.programme?.pilotDay === 3, `day 3: date ${JSON.stringify(later.date)}`);
  soft(later.plans.length === 1 && later.plans[0]?.lessonVersionId === want3?.id, "day 3: GS plan is not the visible 2026-09-03 edition");
  if (later.plans[0]?.lessonVersionId === want3?.id) {
    const s3 = (await apiGet(page, `${gsBase}?lessonVersionId=${want3!.id}`)).body.session;
    await page.goto(`${BASE}/app/pilote/${kids.GS}`);
    const before = await mediaStats(page);
    const opened = await writeJson(page, gsBase, () => page.locator("button.play-btn").click());
    day3.solved = await playToEnd(page, s3.lesson.content as ServedLesson, opened.session.snapshot as Snapshot);
    day3.version = s3.lesson.version;
    day3.media = await mediaStats(page);
    day3.mediaBefore = before;
    day3.complete = (await apiGet(page, gsBase)).body.plans[0]?.run?.stage ?? null;
    soft(day3.complete === "complete", "day 3: GS edition 3 run not complete");
  }
  note("later_day", day3);
  await setProgramme(kin);
  await migrator("update teka_v2_release.pilot_household set invited_at = now() where household_id = $1", [hid]);

  /* 10. viewports: phone 390x844, tablets 820x1180 and 1024x1366: no horizontal overflow, play control visible */
  const vp: Record<string, unknown> = {};
  for (const [w, h] of [[390, 844], [820, 1180], [1024, 1366]] as const) {
    await page.setViewportSize({ width: w, height: h });
    const res: Record<string, unknown> = {};
    for (const [name, url] of [["garden", `/app/pilote/${kids.PS}`], ["progress", "/app/pilote/progression"], ["calendar", "/app/pilote/calendrier"]] as const) {
      await page.goto(`${BASE}${url}`);
      await page.locator("main").waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      res[name] = { overflowPx: overflow };
      soft(overflow <= 1, `${w}x${h} ${name}: horizontal overflow ${overflow}px`);
    }
    await page.goto(`${BASE}/app/pilote/${kids.PS}`);
    const playVisible = await page.locator("button.play-btn").waitFor({ timeout: 15_000 }).then(
      () => true,
      () => false,
    );
    res.playVisible = playVisible;
    soft(playVisible, `${w}x${h}: play button not visible`);
    await writeJson(page, psBase, () => page.locator("button.play-btn").click());
    const box = await page.locator("button.btn--start").boundingBox();
    res.startButton = box ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) } : null;
    soft(box !== null && box.x >= 0 && box.x + box.width <= w + 1 && box.height >= 40, `${w}x${h}: start button not usable`);
    res.playerOverflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (w === 390 || w === 820) await shot(page, `${project}-player-${w}x${h}`);
    vp[`${w}x${h}`] = res;
  }
  note("viewports", vp);
  note("axe", axeFindings);
  note("french", french);
  note("pageErrors", pageErrors);
  note("failures", failures);
  writeFileSync(path.join(OUT, `${project}-result.json`), JSON.stringify(record, null, 2));

  /* free the household place (cap of five) */
  await migrator("update teka_v2_release.pilot_household set revoked_at = now() where household_id = $1", [hid]);
  expect(failures, failures.join("\n")).toEqual([]);
});
