// Phase 07-D.1 comparison site: automated functional check (NOT a listening check).
//   node check-site-07d1.mjs --url http://127.0.0.1:4398/ --out <dir> --export07c <owner 07-C export>
//        --export07d <a 07-D-schema export> --data07d <phase07d/audio/site/data.js>
//        [--engine chromium|webkit] [--browser <Brave executable>]
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url;
const engine = args.engine || "chromium";
const tag = engine + (args.browser ? "-brave" : "");
fs.mkdirSync(args.out, { recursive: true });
const results = { url, engine, browser: args.browser || "playwright " + engine, startedAt: new Date().toISOString(), checks: [] };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + JSON.stringify(detail).slice(0, 300) : "")); };
const launch = { headless: true };
if (engine === "chromium") { launch.args = ["--autoplay-policy=no-user-gesture-required"]; if (args.browser) launch.executablePath = args.browser; }
const browser = await pw[engine].launch(launch);
results.browserVersion = browser.version();
const errors = [], offHost = [];
function watch(page) {
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => { const u = r.url(); if (u.startsWith("http") && new URL(u).host !== new URL(url).host) offHost.push(u); });
}
async function overflow(page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    widest: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(e).position !== "absolute")
      .slice(0, 5).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)) }));
}

// ---- layout: phone 390 px and desktop, both pages, everything expanded
for (const [label, vp] of [["phone-390", { width: 390, height: 844 }], ["desktop-1280", { width: 1280, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); watch(page);
  for (const p of ["index.html", "activites.html"]) {
    await page.goto(new URL(p, url).href, { waitUntil: "load" });
    if (p === "index.html") { await page.locator("input[name=filter][value=all]").check(); await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); }
    const o = await overflow(page);
    check(`no horizontal overflow ${label} ${p}`, o.scrollWidth <= o.innerWidth, o);
    await page.screenshot({ path: `${args.out}/${tag}-${label}-${p}.png`, fullPage: false });
  }
  await ctx.close();
}

const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); watch(page);
await page.goto(url, { waitUntil: "load" });
await page.locator("input[name=filter][value=all]").check();
const D = await page.evaluate(() => window.LISTENING_07D1);
// 07-D kept: every before/corrected/real file of the 07-D page is in this page with the same sha256
const D7 = JSON.parse(fs.readFileSync(args.data07d, "utf8").split("=").slice(1).join("=").trim().replace(/;$/, ""));
const shas = (P) => { const o = []; for (const a of P.activities) for (const s of a.steps) { for (const b of s.before || []) if (b.sha256) o.push(s.id + ":b:" + b.sha256); if (s.after) o.push(s.id + ":a:" + s.after.sha256); if (s.real) o.push(s.id + ":r:" + s.real.sha256); } for (const c of P.realSounds) for (const x of c.samples) if (!x.new07d1) o.push(c.sound + ":" + x.sha256); return o.sort(); };
check("07-D page kept: same activities, screens and files (sha256) as the 07-D build", JSON.stringify(shas(D)) === JSON.stringify(shas(D7)) && D.build07d === D7.build, { n: shas(D).length, build07d: D.build07d });
check("no screen re-rendered (rule change does not alter any synthesis request)", Array.isArray(D.screensChanged) && D.screensChanged.length === 0 && D.screensCompared === 70, { compared: D.screensCompared });
const pre7 = (P) => P.activities.flatMap((a) => a.steps.flatMap((s) => [s.after, ...(s.before || [])].filter(Boolean).map((f) => f.sha256 + JSON.stringify(f.preDecisions || [])))).sort();
check("previous decisions pre-loaded by sha256 exactly as in 07-D", JSON.stringify(pre7(D)) === JSON.stringify(pre7(D7)));
const newc = D.realSounds.flatMap((c) => c.samples.filter((x) => x.new07d1).map((x) => ({ c: c.sound, id: x.sampleId, lic: x.license, rv: !!x.realVsImitation, src: x.sourcePage })));
check("new 07-D.1 real-sound candidates with licence, source and real-vs-imitation evidence", newc.length === 7 && newc.every((x) => x.lic && x.rv && x.src) && ["chien", "chevre", "serpent"].every((k) => newc.some((x) => x.c === k)), newc);
const shownNew = await page.locator("#real .clip .label", { hasText: "nouveau 07-D.1" }).count();
check("new candidates shown and marked « nouveau 07-D.1 »", shownNew === 7, { shownNew });
const rvShown = await page.locator("#real dt", { hasText: "Vrai animal ?" }).count();
check("real-vs-imitation evidence shown on each new candidate", rvShown >= 7, { rvShown });
const grades = new Set(D.activities.map((a) => a.grade));
check("activities for PS, MS and GS", grades.size === 3 && D.activities.length >= 9, { n: D.activities.length, grades: [...grades] });
const nSteps = D.activities.reduce((n, a) => n + a.steps.filter((s) => s.after).length, 0);
check("every narrated screen has before and corrected columns", (await page.locator(".step-cmp .cmp").count()) === nSteps, { nSteps });
const before = await page.locator(".col:not(.col--after) .clip").count();
check("before column has the lesson clip (or says it is missing)", before >= nSteps, { before });

// served bytes = sha256 shown
const files = [];
for (const a of D.activities) for (const s of a.steps) { for (const b of s.before || []) if (b.src) files.push([b.src, b.sha256]); if (s.after) files.push([s.after.src, s.after.sha256]); if (s.real) files.push([s.real.src, s.real.sha256]); }
for (const c of D.realSounds) for (const s of c.samples) files.push([s.src, s.sha256]);
let bad = 0;
for (const [src, sha] of files) {
  const b = await (await page.request.get(new URL(src, url).href)).body();
  if (crypto.createHash("sha256").update(b).digest("hex") !== sha) bad++;
}
check("every served audio file matches its sha256", bad === 0, { files: files.length, bad });

// owner 07-C decisions on real sounds shown by sha256, not re-asked
const owner07c = await page.locator("#real .pre p", { hasText: "07-C" }).count();
check("owner 07-C real-sound decisions shown « Déjà décidé » (4 accepted + 5 refused)", owner07c === 9, { owner07c });
const realBadges = await page.locator("#real .badge", { hasText: "Enregistrement réel" }).count();
check("real recordings labelled as real", realBadges >= 9, { realBadges });
const imit = await page.locator(".badge", { hasText: "Imitation par la voix" }).count();
check("voice imitations labelled as imitations", imit >= 3, { imit });
const ph = await page.locator(".badge", { hasText: "candidat de test local" }).count();
check("/s/ /ʃ/ /m/ placeholders labelled « candidat de test local »", ph >= 5, { ph });
check("format results shown (rounds 1 and 2)", (await page.locator("#formats table.reveal").count()) === 2);

// decision flow on a corrected file: full play unlocks, export carries the exact sha256
const tsha = await page.locator(".col--after .clip", { has: page.locator("input[type=radio][disabled]") }).first().getAttribute("data-sha");
const target = page.locator(`.col--after .clip[data-sha="${tsha}"]`).first(); // pinned: the filtered locator would move on once unlocked
await target.locator("button", { hasText: "Écouter" }).first().click();
await page.waitForFunction((sha) => !document.querySelector(`.col--after .clip[data-sha="${sha}"] input[type=radio]`).disabled, tsha, { timeout: 60000 });
await target.locator("input[value=accepter]").check();
await page.fill("#listener", "TEST automatique");
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const exp = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
fs.writeFileSync(`${args.out}/export-${tag}.json`, JSON.stringify(exp, null, 1));
const row = exp.files.find((f) => f.sha256 === tsha && f.decision === "accepter");
check("export 07-D.1 carries the decision on the exact sha256 + rule/lexicon versions", exp.schema === "teka-v2-listening-07d1-decisions/1" && row && exp.rulesVersion && exp.lexiconVersion, { tsha });

// import of the owner's 07-C export: nothing re-applied (already pre-loaded by sha256)
await page.locator("#import-json").setInputFiles(args.export07c);
await page.waitForFunction(() => /Import/.test(document.getElementById("import-status").textContent), null, { timeout: 10000 });
const status = await page.locator("#import-status").textContent();
check("owner 07-C export import: 0 new, decisions already loaded", /Import : 0 décision/.test(status), { status });

// import of a 07-D export (schema teka-v2-listening-07d-decisions/1): applied only to identical sha256
await page.locator("#import-json").setInputFiles(args.export07d);
await page.waitForFunction((prev) => document.getElementById("import-status").textContent !== prev, status, { timeout: 10000 });
const st7d = await page.locator("#import-status").textContent();
const e7 = JSON.parse(fs.readFileSync(args.export07d, "utf8"));
const n7 = e7.files.filter((f) => f.decision || f.comment).length;
check("07-D export accepted and applied by sha256", e7.schema === "teka-v2-listening-07d-decisions/1" && new RegExp("Import : " + n7 + " décision").test(st7d) && (await page.locator(".pre p", { hasText: "import 07-D" }).count()) >= 1, { st7d, n7 });

// activities page: sequence in child order, corrected mode, to the end
await page.goto(new URL("activites.html", url).href, { waitUntil: "load" });
const idx = D.activities.findIndex((a) => a.steps.some((s) => s.real));
const act = page.locator("section.act").nth(idx);
await act.locator("button", { hasText: "Tout écouter" }).click();
const seen = new Set();
const t0 = Date.now();
while (Date.now() - t0 < 180000) {
  const i = await act.locator(".step").evaluateAll((els) => els.findIndex((e) => e.classList.contains("current")));
  if (i >= 0) seen.add(i);
  if (/Activité terminée/.test(await page.locator("#now").textContent())) break;
  await page.waitForTimeout(200);
}
const expected = D.activities[idx].steps.filter((s) => (s.after && s.after.src) || s.real).length;
check("activity with a real sound played every step to the end (corrected mode)", seen.size === expected && /terminée/.test(await page.locator("#now").textContent()), { activity: D.activities[idx].id, seen: [...seen], expected });
check("no console errors", errors.length === 0, errors.slice(0, 5));
check("no off-host requests", offHost.length === 0, offHost.slice(0, 5));
results.finishedAt = new Date().toISOString();
results.pass = results.checks.every((c) => c.ok);
fs.writeFileSync(`${args.out}/check-07d1-${tag}.json`, JSON.stringify(results, null, 1) + "\n");
await browser.close();
process.exit(results.pass ? 0 : 1);
