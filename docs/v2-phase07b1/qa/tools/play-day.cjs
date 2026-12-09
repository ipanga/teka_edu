/**
 * TEKA-V2-P07B.1 (QA stream): REAL playback of the visible edition of ONE fixture day for PS, MS and GS, against a
 * LOCAL app (loopback only) that already runs with TEKA_V2_PILOT_FIXTURE_DAY = DAY. Derived from
 * docs/v2-phase04/tools/probe-batch-day.cjs (same answer driver for the 7 activity kinds); differences:
 *   - the expectation is the database's visible edition of (grade, DAY) (EXPECTED.json, exported read-only by
 *     run-318.sh from teka_v2_pilot.visible_edition): the planned edition id, lesson key and version must match;
 *   - every pinned asset of the session is fetched once and checked (status 200, SHA-256 = pin, content type,
 *     decodes); every media request the PAGE itself makes while playing is counted and must answer 200/206/304;
 *   - an unfinished run left by an earlier session is resumed and finished, then the lesson is REPLAYED from its
 *     start (the ledger says "resumed+replayed"); a run on a corrected (superseded) version follows the 07-B policy:
 *     the first answer is refused, the friendly « nouvelle version » message shows, « Retour au jardin », and the
 *     corrected edition is played from its start (ledger: "corrected-path");
 *   - no screenshots, no layout checks (the month probes and e2e specs cover those): this is the 318-edition ledger.
 *
 *   node play-day.cjs ORIGIN DAY FIXTURE.json EXPECTED.json OUT.json      (ENGINE env: chromium | webkit | firefox)
 *
 * FIXTURE.json (private, outside the repo, chmod 600): { cookie, children: [{ grade, id }] } of a fictional account.
 * OUT.json: public lesson data, counts and fixed check names only; child ids are never written.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const [origin, day, fixtureFile, expectedFile, outFile] = process.argv.slice(2);
const ENGINE = process.env.ENGINE ?? "chromium";
const SESSION_COOKIE = "teka3e.session_token";
const GRADES = ["PS", "MS", "GS"];
const report = { day, engine: ENGINE, result: "failed", checks: 0, editions: [], failures: [] };

class CheckFailed extends Error {}
function check(ok, what) {
  report.checks += 1;
  if (!ok) throw new CheckFailed(what);
}

function named(text) {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}$`);
}

async function apiGet(page, url) {
  const r = await page.evaluate(async (u) => {
    const res = await fetch(u, { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } });
    return { status: res.status, body: res.ok ? await res.json() : null };
  }, url);
  check(r.status === 200, `pilot GET answered ${r.status}`);
  return r.body;
}

function pinnedRefs(node, out = new Map()) {
  if (node && typeof node === "object") {
    if (typeof node.mediaId === "string") out.set(`${node.mediaId}@${node.version}`, node.sha256);
    else for (const v of Object.values(node)) pinnedRefs(v, out);
  }
  return out;
}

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

/** Served session of the planned edition + every pinned asset checked (bytes, type, decode). */
async function verifySession(page, base, lessonVersionId, entry) {
  const { session } = await apiGet(page, `${base}?lessonVersionId=${encodeURIComponent(lessonVersionId)}`);
  check(session?.lessonVersionId === lessonVersionId, "session of the planned edition");
  const refs = pinnedRefs(session.lesson.content);
  const served = ["illustrations", "audio"].flatMap((kind) => Object.entries(session.media[kind]).map(([key, a]) => ({ kind, key, src: a.src })));
  check(JSON.stringify(served.map((a) => a.key).sort()) === JSON.stringify([...refs.keys()].sort()), "every pinned asset is served, and no other");
  const queue = [...served];
  let ok = 0;
  const next = async () => {
    for (let a = queue.shift(); a; a = queue.shift()) {
      const r = await probeAsset(page, a.src, a.kind);
      check(r.status === 200 && r.sha === refs.get(a.key), `bytes of ${a.key}`);
      check(r.typeOk === true && r.usable === true, `type and decode of ${a.key}`);
      ok += 1;
    }
  };
  await Promise.all(Array.from({ length: 6 }, next));
  entry.assetsChecked = ok;
  entry.assetsServed = served.length;
  return session;
}

async function write(page, control, allowRefusal = false) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v2/pilot/children/"), { timeout: 30_000 }),
    control.click(),
  ]);
  if (allowRefusal && !res.ok()) return { refusedStatus: res.status() };
  check(res.ok(), `pilot write answered ${res.status()}`);
  return res.json();
}

// TEKA-V2-P07D.1 (owner order §3): an audio-dependent activity opens its answers only once its instruction has been
// heard to its end; tap « Écouter la consigne » when the player asks for it. Visual / guided activities return at once.
async function waitForAnswers(page) {
  const locked = page.locator(".step--choice [data-answers-locked]");
  const listen = page.getByRole("button", { name: "Écouter la consigne" });
  const deadline = Date.now() + 60_000;
  while ((await locked.count()) > 0) {
    check(Date.now() < deadline, "the instruction was never heard (answers stayed locked)");
    if (await listen.isVisible()) await listen.click();
    await page.waitForTimeout(250);
  }
}

async function answer(page, activity, allowRefusal = false) {
  const stage = page.locator(".step--choice");
  await stage.waitFor();
  await waitForAnswers(page);
  const button = (name) => stage.getByRole("button", { name: named(name) });
  const withText = (selector, text) => stage.locator(selector).filter({ has: page.getByText(text, { exact: true }) });
  const p = activity.params;
  const verify = () => button("Vérifier");
  switch (activity.kind) {
    case "listen_and_choose":
      return write(page, withText("button.option", p.choices.find((c) => c.key === p.correctKey).labelFr), allowRefusal);
    case "compare_quantities": {
      const pick = Math[p.target === "most" ? "max" : "min"](...p.groups.map((g) => g.quantity));
      return write(page, button(p.groups.find((g) => g.quantity === pick).labelFr), allowRefusal);
    }
    case "match_equal_sets":
      return write(page, button(p.groups.find((g) => g.quantity === p.model.quantity).labelFr), allowRefusal);
    case "sort_by_group":
      for (const item of p.items) {
        await withText("button.discover-card", item.labelFr).click();
        await button(`Ranger dans ${p.groups.find((g) => g.key === item.groupKey).labelFr}`).click();
      }
      return write(page, verify(), allowRefusal);
    case "order_sequence":
      for (const item of p.items) await withText("button.discover-card", item.labelFr).click();
      return write(page, verify(), allowRefusal);
    case "build_collection":
      for (const t of p.targets) for (let i = 0; i < t.count; i += 1) await button(`Ajouter ${p.token.labelFr} : ${t.labelFr}`).click();
      return write(page, verify(), allowRefusal);
    case "guided_practice":
      return write(page, button("J’ai fini"), allowRefusal);
    default:
      throw new CheckFailed(`unknown activity kind ${activity.kind}`);
  }
}

/** Plays from the current snapshot to « Séance terminée ». Returns the practice activities answered and kinds. */
async function playToEnd(page, content, snapshot, tally) {
  for (let turn = 0; snapshot.stage !== "complete"; turn += 1) {
    check(turn < 60, "lesson ends");
    const activity = content.activities[snapshot.activityIndex];
    let body;
    if (snapshot.stage === "intro") {
      const control = page.locator("button.btn--start");
      await control.waitFor();
      check((await page.locator("h2.step-title").innerText()).trim() === content.titleFr, "intro shows the lesson title");
      tally.intro = true;
      body = await write(page, control);
    } else if (snapshot.stage === "practice") {
      body = await answer(page, activity);
      check(body.outcome?.snapshot?.stage === "solved" && body.outcome.snapshot.lastResult === "correct", "correct answer accepted");
      tally.solved.add(snapshot.activityIndex);
      tally.kinds.add(activity.kind);
    } else {
      body = await write(page, page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ }));
    }
    check(body.outcome?.status === "applied", "transition applied");
    snapshot = body.outcome.snapshot;
  }
  await page.getByRole("heading", { name: "Séance terminée" }).waitFor();
}

async function home(page, childPath) {
  await page.goto(childPath);
  const play = page.locator("button.play-btn");
  await play.waitFor({ timeout: 30_000 });
  return play;
}

async function playGrade(page, child, grade, expected, entry, mediaSeen) {
  const childPath = `/app/pilote/${child.id.toLowerCase()}`;
  const base = `/api/v2/pilot/children/${child.id.toLowerCase()}`;
  entry.step = "view";
  const view = await apiGet(page, base);
  check(view.enabled === true && view.access.canWrite === true, "pilot enabled and writable");
  check(view.date.day === day, "server fixture day is the requested day");
  check(view.placement.gradeCode === grade, "child's class");
  check(view.plans.length === 1, "exactly one planned slot");
  const [plan] = view.plans;
  check(plan.date === day && plan.gradeCode === grade, "slot grade and date");

  let path = "fresh";
  if (plan.lessonVersionId !== expected.edition_id) {
    // Only legitimate case: an unfinished run on a superseded (corrected) version of this day's lesson.
    check(plan.run !== null && expected.version_no > 1, "planned edition is the visible edition (or a run on a corrected version)");
    entry.step = "corrected-path";
    const old = await apiGet(page, `${base}?lessonVersionId=${encodeURIComponent(plan.lessonVersionId)}`);
    check(old.session.lesson.lessonId === expected.lesson_key && old.session.lesson.version < expected.version_no, "the run is on an older version of the same lesson");
    const play = await home(page, childPath);
    let snap = (await write(page, play)).session.snapshot;
    const content = old.session.lesson.content;
    // Reach a practice screen of the old version, answer: the server ends the run as-is (closed policy).
    for (let i = 0; snap.stage !== "practice" && i < 10; i += 1) {
      const ctl = snap.stage === "intro" ? page.locator("button.btn--start") : page.locator("footer.player-foot").getByRole("button", { name: /^(Continuer|Terminer)$/ });
      const b = await write(page, ctl, true);
      if (b.refusedStatus) break;
      snap = b.outcome.snapshot;
    }
    if (snap.stage === "practice") {
      const r = await answer(page, content.activities[snap.activityIndex], true);
      check(r.refusedStatus === 409, "answer on the corrected version is refused (409)");
    }
    await page.getByText("Oka a préparé une nouvelle version de ce jeu. Reviens au jardin pour la commencer.").waitFor();
    await page.getByRole("button", { name: "Retour au jardin" }).click();
    path = "corrected-path";
    const again = await apiGet(page, base);
    check(again.plans.length === 1 && again.plans[0].lessonVersionId === expected.edition_id, "after the message the garden plans the corrected edition");
  }

  entry.step = "session";
  mediaSeen.probing = true;
  const session = await verifySession(page, base, expected.edition_id, entry).finally(() => {
    mediaSeen.probing = false;
  });
  const content = session.lesson.content;
  check(session.lesson.lessonId === expected.lesson_key && session.lesson.version === expected.version_no, "lesson key and version");
  check(content.activities.length === expected.activity_count, "activity count");
  entry.title = content.titleFr;

  entry.step = "play";
  const before = mediaSeen.total;
  let play = await home(page, childPath);
  check((await page.locator(".hero__next").innerText()).trim() === content.titleFr, "home announces the lesson title");
  let snapshot = (await write(page, play)).session.snapshot;
  check(snapshot.lessonVersion === expected.version_no, "run on the visible version");
  const tally = { intro: false, solved: new Set(), kinds: new Set() };
  if (!(snapshot.stage === "intro" && snapshot.activityIndex === 0)) {
    // Earlier unfinished run: finish it, then replay the whole lesson from its start.
    await playToEnd(page, content, snapshot, { intro: false, solved: new Set(), kinds: new Set() });
    path = path === "fresh" ? "resumed+replayed" : `${path}+resumed+replayed`;
    play = await home(page, childPath);
    snapshot = (await write(page, play)).session.snapshot;
    check(snapshot.stage === "intro" && snapshot.activityIndex === 0, "replay starts at the beginning");
  }
  await playToEnd(page, content, snapshot, tally);
  check(tally.intro, "an introduction was played");
  check(tally.solved.size === content.activities.length, "every activity was answered and solved");

  entry.step = "server";
  const after = await apiGet(page, base);
  const p = after.plans.find((x) => x.lessonVersionId === expected.edition_id);
  check(p && p.run && p.run.stage === "complete", "server records the run complete");
  entry.activitiesPlayed = tally.solved.size;
  entry.kinds = [...tally.kinds].sort();
  entry.path = path;
  entry.pageMediaRequests = mediaSeen.total - before;
  entry.pageMediaFailed = mediaSeen.failed;
  check(mediaSeen.failed === 0, "every media request of the page answered 200/206/304");
}

async function main() {
  check(/^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(origin ?? ""), "origin must be a loopback http origin");
  check(/^20\d\d-\d\d-\d\d$/.test(day ?? ""), "usage: ORIGIN DAY FIXTURE EXPECTED OUT");
  check(["chromium", "webkit", "firefox"].includes(ENGINE), "ENGINE");
  const real = fs.realpathSync(fixtureFile);
  check((fs.statSync(real).mode & 0o077) === 0, "fixture must be chmod 600");
  const fx = JSON.parse(fs.readFileSync(real, "utf8"));
  const expected = JSON.parse(fs.readFileSync(expectedFile, "utf8")).filter((e) => e.date === day);
  check(expected.length === 3, "three visible editions expected for the day");

  const playwright = require("@playwright/test");
  const browser = await playwright[ENGINE].launch(ENGINE === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {});
  report.browserVersion = browser.version();
  try {
    const context = await browser.newContext({ baseURL: origin, locale: "fr-FR", timezoneId: "Africa/Kinshasa", viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", serviceWorkers: "block" });
    context.setDefaultTimeout(15_000);
    context.setDefaultNavigationTimeout(45_000);
    await context.route("**/*", (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
    await context.addCookies([{ name: SESSION_COOKIE, value: fx.cookie, url: origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    const mediaSeen = { total: 0, failed: 0, probing: false };
    page.on("response", (r) => {
      const u = new URL(r.url());
      if (r.request().resourceType() === "fetch" && r.request().method() === "GET" && /^\/api\/v2\/pilot\/children\//.test(u.pathname)) return;
      if (u.pathname.startsWith("/api/v2/pilot/media/") || u.pathname.startsWith("/api/v2/pilot/library-media/")) {
        if (mediaSeen.probing) return; // the asset probes of verifySession are checked on their own
        mediaSeen.total += 1;
        if (![200, 206, 304].includes(r.status())) mediaSeen.failed += 1;
      }
    });
    const landed = await page.goto("/app/pilote");
    check(landed?.status() === 200 && new URL(page.url()).pathname === "/app/pilote", "signed-in pilot page opens");
    for (const grade of GRADES) {
      const exp = expected.find((e) => e.grade === grade);
      const child = fx.children.find((c) => c.grade === grade);
      const entry = { date: day, grade, editionId: exp.edition_id, lessonKey: exp.lesson_key, version: exp.version_no, activityCount: exp.activity_count, result: "failed" };
      report.editions.push(entry);
      mediaSeen.failed = 0;
      try {
        await playGrade(page, child, grade, exp, entry, mediaSeen);
        entry.result = "passed";
        delete entry.step;
      } catch (e) {
        entry.reason = e instanceof CheckFailed ? e.message : `unexpected ${String(e?.name ?? "error").replace(/\W/g, "")}`;
        report.failures.push({ grade, step: entry.step, reason: entry.reason });
        if (process.env.QA_DEBUG === "1") process.stderr.write(`[debug] ${grade}: ${String(e?.message ?? e).slice(0, 1500)}\n`);
      }
    }
  } finally {
    await browser.close();
  }
}

main()
  .catch((e) => report.failures.push({ grade: null, reason: e instanceof CheckFailed ? e.message : `unexpected ${String(e?.name ?? "error").replace(/\W/g, "")}` }))
  .finally(() => {
    report.result = report.failures.length === 0 && report.editions.length === 3 && report.editions.every((e) => e.result === "passed") ? "passed" : "failed";
    const text = `${JSON.stringify(report, null, 1)}\n`;
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, text);
    process.stdout.write(`${day} ${ENGINE} ${report.result} ${report.editions.map((e) => `${e.grade}:${e.result}`).join(" ")}\n`);
    process.exitCode = report.result === "passed" ? 0 : 1;
  });
