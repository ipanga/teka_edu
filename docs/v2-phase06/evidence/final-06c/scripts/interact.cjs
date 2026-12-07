// Phase 06-B interaction checks on ONE served fixture day (local fictional fixture only; never production).
// Usage (cwd: repo root, for @playwright/test):
//   node interact.cjs MODE DAY FAMILY.json OUT.json [GRADES]     MODE = keyboard | touch | audio | answers
//   env: TEKA_P06B_ORIGIN=http://localhost:4430, TEKA_P06B_ENGINE=chromium|webkit (default chromium)
// keyboard: every control of the lesson (home « Jouer », « Commencer », answers, « Continuer »/« Terminer ») is reached
//           with Tab / Shift+Tab only and activated with Enter (cards: Enter; nothing is clicked, the mouse is never used).
// touch:    hasTouch + isMobile context at 390x844; every control activated with locator.tap().
// audio:    « Réécouter » plays the phase clip; the first practice prompt audio URL is ABORTED (page.route): the player
//           must show its no-sound fallback (text kept, choices usable); unblocked, « Remettre le son » must replay it;
//           after the first activity, a reload in the second practice must resume the same activity.
// answers:  at EVERY practice screen, before answering: no is-correct/is-wrong/is-dim/[data-result] marker, no « Bravo »,
//           and every set of >= 2 comparable cards has one attribute/class signature (logic of answer-check.cjs).
// Report: public lesson data, counts and fixed step names only; error text is truncated, ids are never written.
"use strict";
const fs = require("node:fs");
const [mode, day, famFile, out, gradeArg] = process.argv.slice(2);
const ORIGIN = process.env.TEKA_P06B_ORIGIN ?? "http://localhost:4430";
const ENGINE = process.env.TEKA_P06B_ENGINE ?? "chromium";
if (!["keyboard", "touch", "audio", "answers"].includes(mode) || !/^(2026-1[0-2]|2027-01)-\d\d$/.test(day ?? "") || !famFile || !out) throw new Error("usage");
if (!/^http:\/\/localhost:\d{4,5}$/.test(ORIGIN) || !["chromium", "webkit"].includes(ENGINE)) throw new Error("origin/engine");
const fx = JSON.parse(fs.readFileSync(famFile, "utf8"));
const GRADES = (gradeArg ?? "PS,MS,GS").split(",");
const SESSION_COOKIE = "teka3e.session_token";
const report = { mode, day, engine: ENGINE, result: "failed", grades: {} };
class CheckFailed extends Error {}
const check = (ok, what) => {
  if (!ok) throw new CheckFailed(what);
};
const named = (t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);
const IGNORED = ["aria-label", "alt", "src", "srcset", "title", "style", "sizes", "data-count", "width", "height", "decoding", "loading", "fetchpriority", "aria-describedby", "aria-labelledby", "id", "href", "x", "y"];

(async () => {
  const pw = require("node:module").createRequire(process.cwd() + "/package.json")("@playwright/test");
  const browser = await pw[ENGINE].launch(ENGINE === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {});
  report.browserVersion = browser.version();
  try {
    const touch = mode === "touch";
    const ctx = await browser.newContext({
      baseURL: ORIGIN, locale: "fr-FR", timezoneId: "Africa/Kinshasa", reducedMotion: "reduce", serviceWorkers: "block",
      viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      ...(touch ? { hasTouch: true, isMobile: ENGINE === "chromium" } : {}),
    });
    ctx.setDefaultTimeout(10_000);
    await ctx.route("**/*", (r) => (new URL(r.request().url()).origin === ORIGIN ? r.continue() : r.abort()));
    // Session: stored cookie first, the sign-in form when it is no longer valid.
    const v = typeof fx.cookie === "string" && fx.cookie ? fx.cookie.split(`${SESSION_COOKIE}=`).pop().split(";")[0] : null;
    if (v) await ctx.addCookies([{ name: SESSION_COOKIE, value: v, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const page = await ctx.newPage();
    const probe = await ctx.request.get(`/api/v2/pilot/children/${fx.children[0].id.toLowerCase()}`, { maxRedirects: 0 });
    if (probe.status() === 401 || !v) {
      await ctx.clearCookies();
      await page.goto("/connexion", { waitUntil: "networkidle" });
      await page.getByLabel(/^Adresse e-mail/).fill(fx.email);
      await page.locator('input[type="password"]').fill(fx.password);
      await page.getByRole("button", { name: "Se connecter", exact: true }).click();
      await page.waitForURL((u) => u.pathname.startsWith("/app"), { timeout: 30_000 });
      report.signedInByForm = true;
    }
    for (const grade of GRADES) {
      const child = fx.children.find((c) => c.grade === grade);
      const entry = (report.grades[grade] = { result: "failed" });
      try {
        await runGrade(page, child.id.toLowerCase(), entry);
        entry.result = "passed";
      } catch (e) {
        entry.failure = `${entry.step ?? "?"}: ${e instanceof CheckFailed ? e.message : String(e?.message ?? e).split("\n")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>").slice(0, 200)}`;
        await page.screenshot({ path: out.replace(/\.json$/, `-${grade}-failure.png`) }).catch(() => {});
      }
    }
  } finally {
    await browser.close();
  }
  report.result = GRADES.every((g) => report.grades[g]?.result === "passed") ? "passed" : "failed";
})()
  .catch((e) => {
    report.fatal = String(e?.message ?? e).split("\n")[0].slice(0, 200);
  })
  .finally(() => {
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ mode, day, engine: ENGINE, result: report.result, grades: Object.fromEntries(Object.entries(report.grades).map(([g, e]) => [g, e.result + (e.failure ? ` (${e.failure})` : "")])) })}\n`);
    process.exitCode = report.result === "passed" ? 0 : 1;
  });

/* ------------------------------------------------------------------ helpers */

async function lessonOf(page, childId) {
  const view = await (await page.request.get(`/api/v2/pilot/children/${childId}`)).json();
  check(view.enabled === true && view.date?.day === day && view.plans?.length === 1, "one planned lesson on the served day");
  const s = await (await page.request.get(`/api/v2/pilot/children/${childId}?lessonVersionId=${encodeURIComponent(view.plans[0].lessonVersionId)}`)).json();
  check(s.session?.lesson?.content?.activities?.length > 0, "session lesson content");
  return { content: s.session.lesson.content, media: s.session.media };
}

const stageOf = (page) => page.locator(".step--choice");
const buttonIn = (page, name) => stageOf(page).getByRole("button", { name: named(name) });
const withText = (page, sel, text) => stageOf(page).locator(sel).filter({ has: page.getByText(text, { exact: true }) });
const isWrite = (r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/");

let tabs = 0;
let focusShown = 0;
let focusSeen = 0;
/** Keyboard only: Tab (then Shift+Tab) until `loc` holds the focus, then Enter. */
async function kb(page, loc) {
  const target = loc.first();
  await target.waitFor({ state: "visible" });
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 120; i += 1) {
      if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) {
        focusSeen += 1;
        // Visible focus indicator: an outline or a box-shadow on the focused control (observation only).
        if (await target.evaluate((el) => { const cs = getComputedStyle(el); return (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none"; })) focusShown += 1;
        await page.keyboard.press("Enter");
        return;
      }
      await page.keyboard.press(key);
      tabs += 1;
    }
  }
  throw new CheckFailed("control not reachable with Tab / Shift+Tab");
}

function activator(page) {
  if (mode === "keyboard") return (loc) => kb(page, loc);
  if (mode === "touch") return (loc) => loc.first().tap();
  return async (loc) => {
    await page.mouse.move(2, 2);
    await loc.first().click();
  };
}

async function write(page, act, loc) {
  const [res] = await Promise.all([page.waitForResponse(isWrite, { timeout: 30_000 }), act(loc)]);
  check(res.ok(), `pilot write answered ${res.status()}`);
  return res.json();
}

async function answer(page, act, a) {
  const p = a.params;
  const verify = () => buttonIn(page, "Vérifier");
  switch (a.kind) {
    case "listen_and_choose":
      return write(page, act, withText(page, "button.option", p.choices.find((c) => c.key === p.correctKey).labelFr));
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return write(page, act, buttonIn(page, p.groups.find((g) => g.quantity === pick).labelFr));
    }
    case "match_equal_sets":
      return write(page, act, buttonIn(page, p.groups.find((g) => g.quantity === p.model.quantity).labelFr));
    case "sort_by_group":
      for (const item of p.items) {
        await act(withText(page, "button.discover-card", item.labelFr));
        await act(buttonIn(page, `Ranger dans ${p.groups.find((g) => g.key === item.groupKey).labelFr}`));
      }
      return write(page, act, verify());
    case "order_sequence":
      for (const item of p.items) await act(withText(page, "button.discover-card", item.labelFr));
      return write(page, act, verify());
    case "build_collection":
      for (const t of p.targets) for (let i = 0; i < t.count; i += 1) await act(buttonIn(page, `Ajouter ${p.token.labelFr} : ${t.labelFr}`));
      return write(page, act, verify());
    case "guided_practice":
      return write(page, act, buttonIn(page, "J’ai fini"));
    default:
      throw new CheckFailed("unknown activity kind");
  }
}

async function disclosure(page) {
  await page.waitForTimeout(300);
  return page.evaluate((ignored) => {
    const ign = new Set(ignored);
    const markers = document.querySelectorAll(".is-correct, .is-wrong, .is-dim, [data-result]").length;
    const bravo = /Bravo/.test(document.body.innerText);
    const cards = [...document.querySelectorAll("section.stage button, section.stage li")].filter((el) => !el.closest(".step-actions") && !el.matches(".ctl, .btn"));
    const sig = (el) => [el.tagName, [...el.classList].sort().join("."), [...el.attributes].filter((x) => x.name !== "class" && !ign.has(x.name)).map((x) => `${x.name}=${x.value}`).sort().join("&")].join("#");
    const parents = new Map();
    for (const el of cards) { const k = el.tagName + "." + (el.classList[0] ?? ""); if (!parents.has(k)) parents.set(k, []); parents.get(k).push(el); }
    const sets = [...parents.values()].filter((els) => els.length >= 2).map((els) => new Set(els.map(sig)).size);
    return { markers, bravo, cards: cards.length, sets: sets.length, uniform: sets.every((n) => n === 1) };
  }, IGNORED);
}

const replayStatus = (page) => page.locator("header.player-bar button.ctl--replay").getAttribute("data-audio-status");
async function waitStatus(page, wanted, ms = 8000) {
  const stop = Date.now() + ms;
  let s = null;
  while (Date.now() < stop) {
    s = await replayStatus(page).catch(() => null);
    if (wanted.includes(s)) return s;
    await page.waitForTimeout(100);
  }
  return s;
}

/* ------------------------------------------------------------------ one grade */

async function runGrade(page, childId, entry) {
  const act = activator(page);
  entry.step = "lesson";
  const { content, media } = await lessonOf(page, childId);
  entry.title = content.titleFr;
  entry.kinds = content.activities.map((a) => a.kind);
  entry.step = "home";
  await page.goto(`/app/pilote/${childId}`);
  if (mode === "keyboard") await page.locator("body").focus().catch(() => {});
  const play = page.locator("button.play-btn");
  await play.waitFor({ timeout: 30_000 });
  tabs = 0; focusShown = 0; focusSeen = 0;
  let snap = (await write(page, act, play)).session.snapshot;
  entry.fresh = snap.stage === "intro" && snap.activityIndex === 0;
  const audioUrl = (ref) => (ref ? media?.audio?.[`${ref.mediaId}@${ref.version}`]?.src ?? null : null);
  let blocked = null;
  let resumeChecked = false;
  const played = [];
  const disclosures = [];
  for (let turn = 0; snap.stage !== "complete"; turn += 1) {
    check(turn < 40, "lesson ends");
    const a = content.activities[snap.activityIndex];
    entry.step = `${snap.stage}:${a.kind}:${snap.activityIndex}`;
    let body;
    if (snap.stage === "intro") {
      const start = page.locator("button.btn--start");
      await start.waitFor();
      if (mode === "audio" && snap.activityIndex === 0) {
        // « Réécouter » at the introduction plays the intro clip.
        await page.locator("header.player-bar button.ctl--replay").click();
        entry.introReplay = await waitStatus(page, ["playing"]);
        check(entry.introReplay === "playing", "« Réécouter » plays the introduction clip");
        // Block exactly the first practice prompt's audio URL before it is ever requested.
        const url = audioUrl(content.activities[0].promptAudio);
        check(url !== null, "first activity has a prompt audio");
        blocked = { url, aborted: 0, matcher: (u) => u.pathname + u.search === url };
        await page.route(blocked.matcher, (r) => { blocked.aborted += 1; return r.abort("failed"); });
      }
      body = await write(page, act, start);
    } else if (snap.stage === "practice") {
      await stageOf(page).waitFor();
      if (mode === "audio" && blocked && !entry.fallback) {
        // The player must fall back to text: the no-sound panel shows, the prompt text and the choices stay usable.
        const panel = page.locator(".nosound");
        await panel.waitFor({ timeout: 10_000 });
        const text = (await panel.innerText()).replace(/\s+/g, " ");
        entry.fallback = { panel: true, errorText: text.includes("Le son ne marche pas pour le moment"), aborted: blocked.aborted, silent: await page.locator(".screen--player").getAttribute("data-silent"), choicesEnabled: await stageOf(page).locator("button:not([disabled])").count() };
        check(entry.fallback.errorText && blocked.aborted > 0 && entry.fallback.choicesEnabled > 0, "no-sound fallback shown, text kept, choices usable");
        await page.unroute(blocked.matcher);
        const [res] = await Promise.all([
          page.waitForResponse((r) => new URL(r.url()).pathname + new URL(r.url()).search === blocked.url, { timeout: 10_000 }),
          page.getByRole("button", { name: "Remettre le son" }).click(),
        ]);
        entry.recovery = { status: res.status(), replay: await waitStatus(page, ["playing", "idle"]) };
        await page.waitForTimeout(300);
        entry.recovery.panelGone = (await page.locator(".nosound").count()) === 0;
        check([200, 206].includes(entry.recovery.status) && entry.recovery.panelGone, "« Remettre le son » replays the clip and the fallback closes");
        // « Réécouter » in practice says the prompt again.
        await page.locator("header.player-bar button.ctl--replay").click();
        entry.practiceReplay = await waitStatus(page, ["playing"]);
        check(entry.practiceReplay === "playing", "« Réécouter » plays the prompt");
      }
      if (mode === "audio" && !resumeChecked && snap.activityIndex === 1) {
        // Reload in the second activity's practice: the run must resume there.
        await page.reload();
        await page.locator(".step--choice, button.play-btn").first().waitFor({ timeout: 30_000 });
        if ((await stageOf(page).count()) === 0) {
          const resumed = (await write(page, act, page.locator("button.play-btn"))).session.snapshot;
          entry.resume = { via: "home play", stage: resumed.stage, activityIndex: resumed.activityIndex };
        } else entry.resume = { via: "direct", stage: "practice", activityIndex: snap.activityIndex };
        check(entry.resume.stage === "practice" && entry.resume.activityIndex === 1, "run resumed at the second activity after reload");
        await stageOf(page).waitFor();
        resumeChecked = true;
      }
      if (mode === "answers") {
        const d = await disclosure(page);
        disclosures.push({ kind: a.kind, ...d });
        check(d.markers === 0 && !d.bravo && d.uniform, `answer not disclosed before the response (${a.kind})`);
      }
      body = await answer(page, act, a);
      check(body.outcome?.snapshot?.stage === "solved" && body.outcome.snapshot.lastResult === "correct", `correct answer accepted (${a.kind})`);
      played.push(a.kind);
    } else {
      body = await write(page, act, page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }));
    }
    check(body.outcome?.status === "applied", "transition applied");
    snap = body.outcome.snapshot;
  }
  entry.step = "complete";
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor({ timeout: 15_000 });
  entry.played = played;
  if (mode === "keyboard") entry.keyboard = { tabPresses: tabs, focusedActivations: focusSeen, withVisibleFocusStyle: focusShown };
  if (mode === "answers") entry.disclosures = disclosures;
  if (mode === "audio") check(resumeChecked || content.activities.length < 2, "resume checked");
  delete entry.step;
}
