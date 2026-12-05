/**
 * Phase 05 bounded browser probe: the NORMAL family fixture flow of the PS child on the pilot day
 * 2026-09-03, plus one lost transition request and one lost audio request, against the local app on
 * http://localhost:4380 ONLY. Chromium only. Written, not run.
 *
 *   node docs/v2-phase05/browser-offline.cjs FIXTURE.json
 *
 * FIXTURE.json (private, outside the repo, chmod 600): { email, password, cookie?, children: [{ grade, id }] },
 * fictional disposable accounts only. The probe PLAYS the PS lesson (it writes runs: one to completion if
 * none is complete yet, then one replay to completion).
 *
 * 1. A signed-out read of the child API is refused.
 * 2. The parent signs in through the form, ONCE (never retried). If that is not accepted, the stored cookie
 *    is used so the rest can still be observed, and the result is "incomplete", never "passed".
 * 3. Child home, lesson (if not already complete), parent exit, profile, progression, chooser, child home,
 *    pilot parent zone, back to play.
 * 4. Replay. The intro clip request is aborted once: failure notice, French text, then retry.
 * 5. The first answer request of the replay is aborted once before it is sent: no write, honest notice,
 *    same activity, completed history unchanged; then « Réessayer l'envoi » stores it once.
 *
 * The outage is a request abort in the browser: it is not a device going offline (navigator.onLine stays
 * true), and nothing here covers an answer lost AFTER the server stored it. Audio is not heard.
 *
 * Output: stdout JSON only (step names, booleans, counts, fixed messages). No file, screenshot, trace,
 * video or storage state. Error messages are never printed. Exit 0 passed, 1 otherwise.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");

const ORIGIN = "http://localhost:4380";
const DAY = "2026-09-03";
const SESSION_COOKIE = "teka3e.session_token";
const REPO = path.resolve(__dirname, "../..");

const fixtureFile = process.argv[2];
const report = { day: DAY, grade: "PS", result: "failed", step: "arguments", checks: 0, signIn: "not-tried", passed: [] };

class CheckFailed extends Error {}
function check(ok, what) {
  report.checks += 1;
  if (!ok) throw new CheckFailed(what);
}
const done = (name) => report.passed.push(name);

function loadFixture() {
  check(Boolean(fixtureFile), "usage: browser-offline.cjs FIXTURE.json");
  const real = fs.realpathSync(fixtureFile);
  const rel = path.relative(fs.realpathSync(REPO), real);
  check(rel.startsWith("..") || path.isAbsolute(rel), "fixture must be outside the repository");
  check((fs.statSync(real).mode & 0o077) === 0, "fixture must be chmod 600");
  const fx = JSON.parse(fs.readFileSync(real, "utf8"));
  check(typeof fx.email === "string" && typeof fx.password === "string", "fixture needs email and password");
  const own = (fx.children ?? []).filter((c) => c.grade === "PS");
  check(own.length === 1 && /^[0-9a-f-]{36}$/i.test(own[0].id), "fixture needs exactly one PS child");
  return { email: fx.email, password: fx.password, cookie: fx.cookie, childId: own[0].id.toLowerCase() };
}

/* ------------------------------------------------------------------ context and scoped faults */

/** `fault.next`: a predicate; the FIRST matching request is aborted before it leaves, then it is disarmed. */
async function newContext(browser, fault) {
  const context = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR", timezoneId: "Africa/Kinshasa", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  context.setDefaultTimeout(10_000);
  context.setDefaultNavigationTimeout(30_000);
  await context.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== ORIGIN) return route.abort();
    if (fault.next?.(request)) {
      fault.next = null;
      fault.aborted += 1;
      fault.body = request.postData();
      return route.abort("failed");
    }
    return route.continue();
  });
  return context;
}

/* ------------------------------------------------------------------ reads */

const apiPath = (childId) => `/api/v2/pilot/children/${childId}`;

/** A read through the signed-in context (never through the page, so no fault applies to it). */
async function read(context, url) {
  const res = await context.request.get(`${ORIGIN}${url}`, { maxRedirects: 0, timeout: 30_000, headers: { Accept: "application/json" } });
  check(res.status() === 200, `pilot GET answered ${res.status()}`);
  return res.json();
}

async function stored(context, childId, lessonVersionId) {
  const { session } = await read(context, `${apiPath(childId)}?lessonVersionId=${encodeURIComponent(lessonVersionId)}`);
  check(session?.lessonVersionId === lessonVersionId, "session of the planned lesson");
  return session;
}

const completed = (session) => session.history.filter((h) => h.stage === "complete");
const keeps = (before, after) => completed(before).every((h) => after.history.some((x) => isDeepStrictEqual(x, h)));

/* ------------------------------------------------------------------ sign-in */

async function signIn(browser, fault, fx) {
  report.step = "sign-in";
  let context = await newContext(browser, fault);
  let page = await context.newPage();
  await page.goto("/connexion", { waitUntil: "networkidle" });
  await page.getByLabel(/^Adresse e-mail/).fill(fx.email, { timeout: 30_000 });
  await page.locator('input[type="password"]').fill(fx.password);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  try {
    await page.waitForURL((u) => u.pathname === "/app" || u.pathname.startsWith("/app/") || u.pathname === "/connexion/deux-etapes", { timeout: 30_000 });
    report.signIn = new URL(page.url()).pathname === "/connexion/deux-etapes" ? "second-factor-required" : "accepted";
  } catch {
    report.signIn = "not-accepted";
  }
  if (report.signIn === "accepted") {
    done("form-sign-in");
    return { context, page };
  }
  // No second attempt. The fixture's own stored session, if any, in a clean context.
  await context.close();
  report.step = "stored-cookie";
  check(typeof fx.cookie === "string" && fx.cookie !== "", "sign-in not accepted and the fixture has no cookie");
  const text = fx.cookie.trim();
  const at = text.indexOf(`${SESSION_COOKIE}=`);
  const value = at >= 0 ? text.slice(at + SESSION_COOKIE.length + 1).split(";")[0] : text;
  check(/^[^\s;,"]+$/.test(value), "fixture cookie format");
  context = await newContext(browser, fault);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
  page = await context.newPage();
  return { context, page };
}

/* ------------------------------------------------------------------ play */

function named(text) {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);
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

/** Gives the correct answer of one activity; `send` receives the last click, the one that is sent. */
async function answer(page, activity, send) {
  const stage = page.locator(".step--choice");
  const button = (name) => stage.getByRole("button", { name: named(name) });
  const withText = (selector, text) => stage.locator(selector).filter({ has: page.getByText(text, { exact: true }) });
  const p = activity.params;
  switch (activity.kind) {
    case "listen_and_choose":
      return send(withText("button.option", p.choices.find((c) => c.key === p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return send(button(p.groups.find((g) => g.quantity === pick).labelFr));
    }
    case "match_equal_sets":
      return send(button(p.groups.find((g) => g.quantity === p.model.quantity).labelFr));
    case "sort_by_group":
      for (const item of p.items) {
        await withText("button.discover-card", item.labelFr).click();
        await button(`Ranger dans ${p.groups.find((g) => g.key === item.groupKey).labelFr}`).click();
      }
      return send(button("Vérifier"));
    case "order_sequence":
      for (const item of p.items) await withText("button.discover-card", item.labelFr).click();
      return send(button("Vérifier"));
    case "build_collection":
      for (const t of p.targets) {
        for (let i = 0; i < t.count; i += 1) await button(`Ajouter ${p.token.labelFr} : ${t.labelFr}`).click();
      }
      return send(button("Vérifier"));
    case "guided_practice":
      return send(button("J’ai fini"));
    default:
      throw new CheckFailed("unknown activity kind");
  }
}

/** From the stored snapshot to the end of the lesson, by the player's own controls. */
async function finish(page, content, snapshot) {
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    check(turn < 30, "lesson ends");
    const activity = content.activities[snapshot.activityIndex];
    let body;
    if (snapshot.stage === "intro") body = await write(page, page.locator("button.btn--start"));
    else if (snapshot.stage === "practice") {
      await page.locator(".step--choice").waitFor();
      body = await answer(page, activity, (control) => write(page, control));
    } else body = await write(page, page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }));
    check(body.outcome?.status === "applied", "transition applied");
    snapshot = body.outcome.snapshot;
  }
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor();
}

async function childHome(page, title) {
  const play = page.locator("button.play-btn");
  await play.waitFor({ timeout: 30_000 });
  check((await page.locator(".hero__next").innerText()).trim() === title, "child home announces the lesson");
  return play;
}

/* ------------------------------------------------------------------ the flow */

async function parentTour(page, childId, title) {
  report.step = "parent-profile";
  await page.getByRole("link", { name: "Espace parent", exact: true }).click();
  await page.waitForURL((u) => u.pathname === `/app/enfants/${childId}`, { timeout: 30_000 });
  await page.getByRole("heading", { name: "Séances et suivi" }).waitFor();
  done("parent-profile");

  // The V1 progression page: pilot runs are not part of it, so only that it opens normally is checked.
  report.step = "parent-progression";
  await page.getByRole("link", { name: "Progression", exact: true }).and(page.locator(`a[href*="${childId}/progression"]`)).click();
  await page.waitForURL((u) => u.pathname === `/app/enfants/${childId}/progression`, { timeout: 30_000 });
  await page.getByRole("heading", { level: 1, name: /^Progression de / }).waitFor();
  done("parent-progression-opens");

  report.step = "child-return";
  await page.goto("/app/pilote");
  await page.locator(`a[href^="/app/pilote/${childId}"]`).first().click();
  await page.waitForURL((u) => u.pathname === `/app/pilote/${childId}`, { timeout: 30_000 });
  await childHome(page, title);
  done("child-return-home");

  report.step = "pilot-parent-zone";
  await page.getByRole("button", { name: "Pour les parents", exact: true }).click();
  await page.getByRole("heading", { name: /^Pour les parents/ }).waitFor();
  await page.getByText("Terminée", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: /Revenir à l.écran de jeu/ }).click();
  await childHome(page, title);
  done("pilot-parent-zone-and-back");
}

/** The intro clip is lost once: the failure is said, the French text stays, a retry loads it. */
async function audioInterruption(page, context, fault, childId, lessonVersionId, activity) {
  report.step = "audio-interruption";
  const before = await stored(context, childId, lessonVersionId);
  const asset = before.media.audio[`${activity.introAudio.mediaId}@${activity.introAudio.version}`];
  check(Boolean(asset), "the intro clip is served");
  const isClip = (url) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}` === asset.src;
  };
  const aborted = fault.aborted;
  fault.next = (request) => isClip(request.url());
  await page.locator("button.ctl--replay").first().click();
  const panel = page.getByRole("region", { name: "Sans le son", exact: true });
  await panel.getByText(/Le son ne marche pas pour le moment\. Le texte est affiché\./).waitFor();
  check(fault.aborted === aborted + 1, "exactly one audio request was aborted");
  check((await page.locator("figcaption.bubble").innerText()).trim() === activity.introFr.trim(), "the French text of the clip is shown");
  done("audio-failure-said-with-text");

  const [response] = await Promise.all([
    page.waitForResponse((r) => isClip(r.url()), { timeout: 30_000 }),
    panel.getByRole("button", { name: "Remettre le son", exact: true }).click(),
  ]);
  check(response.status() === 200 || response.status() === 206, `audio retry answered ${response.status()}`);
  await panel.waitFor({ state: "hidden" });
  const after = await stored(context, childId, lessonVersionId);
  check(isDeepStrictEqual(after.snapshot, before.snapshot) && isDeepStrictEqual(after.history, before.history), "audio failure and retry wrote nothing");
  done("audio-retry-recovers-no-write");
}

/** One answer is lost before it is sent, then resent by the player's own button. */
async function lostAnswer(page, context, fault, childId, lessonVersionId, activity, baseline) {
  report.step = "lost-answer";
  await page.locator(".step--choice").waitFor();
  const before = await stored(context, childId, lessonVersionId);
  check(before.snapshot?.stage === "practice", "stored run is on the practice stage");
  const progress = await page.getByText(/^Activité \d+ sur \d+$/).innerText();
  const aborted = fault.aborted;
  await answer(page, activity, async (control) => {
    fault.next = (request) => request.method() === "POST" && new URL(request.url()).pathname === apiPath(childId);
    await control.click();
  });
  const notice = page.locator(".nosound__text").filter({ hasText: "pas pu être enregistrée" });
  await notice.waitFor();
  check(fault.aborted === aborted + 1, "exactly one transition request was aborted");
  const lost = fault.body;
  done("outage-notice-shown");

  const during = await stored(context, childId, lessonVersionId);
  check(isDeepStrictEqual(during.snapshot, before.snapshot), "no daily mutation: stored run unchanged");
  check(isDeepStrictEqual(during.history, before.history), "history unchanged during the outage");
  check(keeps(baseline, during), "completed history preserved during the outage");
  check(await page.locator(".step--choice").isVisible(), "same activity still on screen");
  check((await page.getByText(/^Activité \d+ sur \d+$/).innerText()) === progress, "progress unchanged on screen");
  check((await page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }).count()) === 0, "no false success is offered");
  done("outage-no-write-state-kept");

  report.step = "online-retry";
  const resend = page.getByRole("button", { name: /^Réessayer l.envoi$/ });
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === apiPath(childId), { timeout: 30_000 }),
    resend.click(),
  ]);
  check(res.ok(), `retry answered ${res.status()}`);
  check(res.request().postData() === lost, "the retry resends the same request");
  const { outcome } = await res.json();
  check(outcome?.status === "applied", "retry applied");
  check(outcome.snapshot.stage === "solved" && outcome.snapshot.lastResult === "correct", "retried answer accepted");
  check(outcome.snapshot.sequence === before.snapshot.sequence + 1, "stored exactly once");
  await notice.waitFor({ state: "hidden" });
  const after = await stored(context, childId, lessonVersionId);
  check(isDeepStrictEqual(after.snapshot, outcome.snapshot), "stored run is the retried one");
  check(keeps(baseline, after), "completed history preserved after the retry");
  done("online-retry-stored-once");
  return outcome.snapshot;
}

async function main() {
  report.step = "inputs";
  const fx = loadFixture();
  const { childId } = fx;
  const { chromium } = require("@playwright/test");
  const browser = await chromium.launch();
  try {
    const fault = { next: null, aborted: 0, body: null };

    report.step = "signed-out";
    const anonymous = await newContext(browser, fault);
    const refused = await anonymous.request.get(`${ORIGIN}${apiPath(childId)}`, { maxRedirects: 0, timeout: 60_000 });
    check(refused.status() === 401, `signed-out read answered ${refused.status()}`);
    await anonymous.close();
    done("signed-out-refused");

    const { context, page } = await signIn(browser, fault, fx);

    report.step = "view";
    const view = await read(context, apiPath(childId));
    check(view.enabled === true && view.access.canWrite === true, "pilot enabled and writable");
    check(view.date.day === DAY, "server fixture day is 2026-09-03");
    check(view.plans.length === 1 && view.plans[0].gradeCode === "PS", "one PS slot");
    const [plan] = view.plans;
    const { lessonVersionId, titleFr } = plan;
    const content = (await stored(context, childId, lessonVersionId)).lesson.content;

    report.step = "first-run";
    await page.goto(`/app/pilote/${childId}`);
    let play = await childHome(page, titleFr);
    if (plan.run?.stage !== "complete") {
      await finish(page, content, (await write(page, play)).session.snapshot);
      done("lesson-completed");
    } else {
      // Already complete: reach the completion exit through one replay, played normally.
      await finish(page, content, (await write(page, play)).session.snapshot);
      done("lesson-replayed-before-parent-tour");
    }
    const baseline = await stored(context, childId, lessonVersionId);
    check(completed(baseline).length >= 1, "a completed run is in the history");

    await parentTour(page, childId, titleFr);

    report.step = "replay";
    play = await childHome(page, titleFr);
    let snapshot = (await write(page, play)).session.snapshot;
    check(snapshot.stage === "intro" && snapshot.activityIndex === 0 && snapshot.key !== baseline.snapshot.key, "a fresh replay run");
    check(keeps(baseline, await stored(context, childId, lessonVersionId)), "completed history preserved by the replay");

    await audioInterruption(page, context, fault, childId, lessonVersionId, content.activities[0]);

    report.step = "replay-start";
    const started = await write(page, page.locator("button.btn--start"));
    check(started.outcome?.status === "applied", "transition applied");
    snapshot = await lostAnswer(page, context, fault, childId, lessonVersionId, content.activities[0], baseline);

    report.step = "replay-finish";
    await finish(page, content, snapshot);
    const final = await stored(context, childId, lessonVersionId);
    check(keeps(baseline, final), "earlier completed history preserved");
    check(completed(final).length === completed(baseline).length + 1, "exactly one more completed run");
    done("replay-completed-history-preserved");

    report.step = "safe-return";
    await page.getByRole("button", { name: "Revenir aux leçons du jour", exact: true }).click();
    await childHome(page, titleFr);
    done("safe-child-return");
  } finally {
    await browser.close();
  }
}

main()
  .then(() => {
    report.result = report.signIn === "accepted" ? "passed" : "incomplete";
    delete report.step;
  })
  .catch((error) => {
    // report.step stays: where it stopped. Only our own fixed messages are printed.
    report.reason = error instanceof CheckFailed ? error.message : `unexpected ${String(error?.name ?? "error").replace(/\W/g, "")}`;
  })
  .finally(() => {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.result === "passed" ? 0 : 1;
  });
