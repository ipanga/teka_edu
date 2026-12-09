/**
 * Phase 08 gate R44 (QAQC Q8 launch budget): time and bytes from the click on « Jouer » to the first screen of the
 * lesson, under Chromium CDP network throttling (default 10 Mbps down / 10 Mbps up, 100 ms latency), on a LOCAL app
 * (loopback only) running one fixture day (TEKA_V2_PILOT_FIXTURE_DAY). Fictional account only.
 *
 *   node launch-budget.cjs ORIGIN DAY FIXTURE.json OUT.json [reps=3]
 *
 * FIXTURE.json (private, chmod 600): { cookie, children: [{ grade, id }] }.
 * Per grade (PS, MS, GS) and per repetition, two conditions:
 *   cold  a NEW browser context, CDP Network.clearBrowserCache + clearBrowserCookies (then the session cookie again),
 *         throttling on, open the child's page, click « Jouer »;
 *   warm  the same context right after the cold sample: reload the child's page (HTTP cache populated by the cold
 *         sample), click « Jouer » again.
 * T0 = the click on « Jouer ». T_intro = the lesson's introduction is shown and usable (title + « Commencer » enabled).
 * The script then clicks « Commencer » at once (no think time) and T_first = the FIRST ACTIVITY is usable: the practice
 * step (.step--choice) is visible, its answers are not locked (data-answers-locked absent) and its first answer button
 * is enabled. Q8 metric: msToFirst = T_first - T0. Bytes = CDP encodedDataLength of every response that FINISHED loading
 * between T0 and T_first (`bytesToFirst`), and between T0 and T_first + 1.5 s of network quiet (`bytesSettled`: the
 * first activity's prompt audio and anything the player fetches right after; Q8 counts "through first playable step,
 * including prompt audio"). Each response is recorded by URL class for the top-contributor analysis.
 * Separately: T_visible = the practice step is visible; T_promptPlaying = the first HTMLMediaElement `playing` event after
 * the click (the instruction clip). For an audio_dependent activity the answers open only once that clip has been HEARD
 * TO ITS END (PilotPlayer.tsx assessment policy), so msToFirst = network + rendering + the clip's own duration;
 * msToPromptPlaying is the network/render part alone. Both are reported; Q8's "first usable" is msToFirst.
 * Before every sample the child's runs of the day are deleted on the DISPOSABLE database (R44_RESET_DB, superuser,
 * replica mode: test arrangement only), so every sample is a fresh run that starts at the introduction.
 */
"use strict";
const fs = require("node:fs");

const [origin, day, fixtureFile, outFile, repsArg] = process.argv.slice(2);
const REPS = Number(repsArg ?? 3);
const DOWN = Number(process.env.R44_DOWN_MBPS ?? 10);
const UP = Number(process.env.R44_UP_MBPS ?? 10);
const LAT = Number(process.env.R44_LATENCY_MS ?? 100);
const SESSION_COOKIE = "teka3e.session_token";
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(origin ?? "") || !/^20\d\d-\d\d-\d\d$/.test(day ?? "") || !outFile) {
  console.error("usage: launch-budget.cjs ORIGIN DAY FIXTURE.json OUT.json [reps]");
  process.exit(2);
}
const real = fs.realpathSync(fixtureFile);
if ((fs.statSync(real).mode & 0o077) !== 0) throw new Error("fixture must be chmod 600");
const fx = JSON.parse(fs.readFileSync(real, "utf8"));
const { execFileSync } = require("node:child_process");
if (!/^postgres(ql)?:\/\/[^@]+@127\.0\.0\.1:\d+\/teka_test_p08relfix_perf$/.test(process.env.R44_RESET_DB ?? "")) throw new Error("R44_RESET_DB must be the disposable perf database");
/** Deletes the child's runs of DAY (disposable DB only; the URL stays in the environment, never in argv). */
function resetRuns(childId) {
  if (!/^[0-9a-f-]{36}$/i.test(childId)) throw new Error("bad child id");
  const sql = `begin; set local session_replication_role = replica;
    delete from teka_v2_pilot.attempt_not_assessed where attempt_id in (select id from teka_v2_pilot.lesson_attempt where child_id = '${childId}' and assignment_date = '${day}');
    delete from teka_v2_pilot.attempt_event where attempt_id in (select id from teka_v2_pilot.lesson_attempt where child_id = '${childId}' and assignment_date = '${day}');
    delete from teka_v2_pilot.lesson_attempt where child_id = '${childId}' and assignment_date = '${day}'; commit;`;
  execFileSync("bash", ["-c", '/opt/homebrew/bin/psql -X -q -v ON_ERROR_STOP=1 "$R44_RESET_DB" -c "$R44_SQL"'], { env: { ...process.env, R44_SQL: sql }, stdio: ["ignore", "ignore", "inherit"] });
}

const classOf = (u) => {
  const p = new URL(u).pathname;
  if (p.startsWith("/_next/static/")) return "next-static";
  if (p.startsWith("/api/v2/pilot/media/") || p.startsWith("/api/v2/pilot/library-media/")) return "media";
  if (p.startsWith("/api/")) return "api";
  if (/\.(png|svg|webp|jpg|jpeg|woff2?|mp3|opus|ogg|m4a)$/i.test(p)) return "static-asset";
  return "document-or-rsc";
};

async function sample(page, cdp, childPath, condition) {
  const done = []; // { at, bytes, cls, url }
  const reqUrl = new Map();
  const onResp = (e) => reqUrl.set(e.requestId, e.response.url);
  const onFin = (e) => done.push({ at: performance.now(), bytes: e.encodedDataLength, url: reqUrl.get(e.requestId) ?? "" });
  await page.goto(childPath, { waitUntil: "load" });
  await page.evaluate(() => { window.__r44 = []; });
  const play = page.locator("button.play-btn");
  await play.waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500); // let the child page settle (its own prefetches are not part of the launch)
  cdp.on("Network.responseReceived", onResp);
  cdp.on("Network.loadingFinished", onFin);
  const t0 = performance.now();
  const w0 = Date.now();
  await play.click();
  const start = page.locator("button.btn--start");
  await start.waitFor({ state: "visible", timeout: 60_000 });
  await page.locator("h2.step-title").waitFor({ state: "visible", timeout: 60_000 });
  for (let i = 0; i < 600 && !(await start.isEnabled()); i += 1) await page.waitForTimeout(10);
  const tIntro = performance.now();
  await start.click();
  const stage = page.locator(".step--choice");
  await stage.waitFor({ state: "visible", timeout: 60_000 });
  const tVisible = performance.now();
  const answers = stage.locator("button:not(.describe-btn):not(.link-btn)");
  for (let i = 0; i < 3000; i += 1) {
    if ((await stage.locator("[data-answers-locked]").count()) === 0 && (await answers.count()) > 0 && (await answers.first().isEnabled())) break;
    await page.waitForTimeout(10);
  }
  const tFirst = performance.now();
  // Settle: wait until no response finishes for 1.5 s (max 20 s).
  let last = performance.now();
  const stopAt = performance.now() + 20_000;
  let seen = done.length;
  while (performance.now() < stopAt) {
    await page.waitForTimeout(250);
    if (done.length !== seen) {
      seen = done.length;
      last = performance.now();
    } else if (performance.now() - last >= 1500) break;
  }
  cdp.off("Network.responseReceived", onResp);
  cdp.off("Network.loadingFinished", onFin);
  const inWin = (x, end) => x.at >= t0 && x.at <= end;
  const first = done.filter((x) => inWin(x, tFirst));
  const settled = done.filter((x) => inWin(x, Infinity));
  const byClass = (xs) => xs.reduce((m, x) => ((m[classOf(x.url || origin)] = (m[classOf(x.url || origin)] ?? 0) + x.bytes), m), {});
  const top = settled
    .map((x) => ({ path: new URL(x.url || origin).pathname.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>"), bytes: x.bytes, afterFirst: x.at > tFirst }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 8);
  return {
    condition,
    msToIntro: Math.round(tIntro - t0),
    msToVisible: Math.round(tVisible - t0),
    msToPromptPlaying: await page.evaluate((w) => { const x = (window.__r44 || []).find((e) => e.at >= w); return x ? x.at - w : null; }, w0),
    msToFirst: Math.round(tFirst - t0),
    bytesToFirst: first.reduce((s, x) => s + x.bytes, 0),
    requestsToFirst: first.length,
    bytesSettled: settled.reduce((s, x) => s + x.bytes, 0),
    requestsSettled: settled.length,
    classesToFirst: byClass(first),
    classesSettled: byClass(settled),
    top,
  };
}

async function main() {
  const playwright = require("@playwright/test");
  const browser = await playwright.chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const out = { day, origin, browserVersion: browser.version(), profile: { downMbps: DOWN, upMbps: UP, latencyMs: LAT }, reps: REPS, samples: [], failures: [] };
  try {
    for (let rep = 0; rep < REPS; rep += 1) {
      for (const grade of ["PS", "MS", "GS"]) {
        const child = fx.children.find((c) => c.grade === grade);
        if (!child) {
          out.failures.push({ grade, reason: "no child" });
          continue;
        }
        const childPath = `/app/pilote/${child.id.toLowerCase()}`;
        const context = await browser.newContext({ baseURL: origin, locale: "fr-FR", timezoneId: "Africa/Kinshasa", viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", serviceWorkers: "block" });
        try {
          await context.route("**/*", (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
          await context.addInitScript(() => {
            window.__r44 = [];
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function (...a) {
              this.addEventListener("playing", () => window.__r44.push({ at: Date.now(), d: this.duration }), { once: true });
              return play.apply(this, a);
            };
          });
          const page = await context.newPage();
          const cdp = await context.newCDPSession(page);
          await cdp.send("Network.enable");
          await cdp.send("Network.clearBrowserCache");
          await cdp.send("Network.clearBrowserCookies");
          await context.addCookies([{ name: SESSION_COOKIE, value: fx.cookie, url: origin, httpOnly: true, sameSite: "Lax" }]);
          await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
          await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: LAT, downloadThroughput: (DOWN * 1e6) / 8, uploadThroughput: (UP * 1e6) / 8 });
          for (const condition of ["cold", "warm"]) {
            try {
              resetRuns(child.id);
              const s = await sample(page, cdp, childPath, condition);
              out.samples.push({ day, grade, rep, ...s });
              process.stdout.write(`${day} ${grade} ${rep} ${condition} ${s.msToFirst} ms ${s.bytesToFirst} B (settled ${s.bytesSettled} B)\n`);
            } catch (e) {
              out.failures.push({ day, grade, rep, condition, reason: String(e?.message ?? e).split("\n")[0].slice(0, 200) });
            }
          }
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`);
  }
}

main().catch((e) => {
  console.error(String(e?.message ?? e).slice(0, 300));
  process.exit(1);
});
