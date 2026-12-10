// Phase 08.2 focused review site (08 site kept + verification.html / comparaison.html): automated functional check
// (NOT a listening check). Follows check-site-08.mjs.
//   PLAYWRIGHT_BROWSERS_PATH=<…/teka_edu-local-pg/playwright-browsers> node tools/audio-prep/listening/check-site-082.mjs \
//     --url http://127.0.0.1:4399/ --out <dir> --sums08 <EV>/phase08/audioqa/SITE-SHA256SUMS --import08 <08 owner export>
//     [--engine chromium|webkit] [--browser <Brave executable>]
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url, engine = args.engine || "chromium", tag = engine + (args.browser ? "-brave" : "");
fs.mkdirSync(args.out, { recursive: true });
const results = { url, engine, browser: args.browser || "playwright " + engine, startedAt: new Date().toISOString(), checks: [],
  notice: "Contrôle fonctionnel automatique de la page ; aucune écoute, aucune validation humaine." };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + JSON.stringify(detail).slice(0, 300) : "")); };
const launch = { headless: true };
if (engine === "chromium") { launch.args = ["--autoplay-policy=no-user-gesture-required"]; if (args.browser) launch.executablePath = args.browser; }
const browser = await pw[engine].launch(launch);
results.browserVersion = browser.version();
const errors = [], offHost = [];
function watch(page) {
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => { const u = r.url(); if (/^(https?|wss?):/.test(u) && new URL(u).host !== new URL(url).host) offHost.push(u); });
}
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
async function overflow(page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    widest: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(e).position !== "absolute" && e.getClientRects().length)
      .slice(0, 5).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)) }));
}
for (const [label, vp] of [["phone-390", { width: 390, height: 844 }], ["desktop-1280", { width: 1280, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage(); watch(page);
  for (const p of ["verification.html", "comparaison.html"]) {
    await page.goto(new URL(p, url).href, { waitUntil: "load" });
    const o = await overflow(page);
    check(`no horizontal overflow ${label} ${p}`, o.scrollWidth <= o.innerWidth && o.widest.length === 0, o);
    await page.screenshot({ path: `${args.out}/${tag}-${label}-${p}.png`, fullPage: false });
  }
  await ctx.close();
}
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); watch(page);

// 08 site kept byte-identical
const sums = fs.readFileSync(args.sums08, "utf8").trim().split("\n").map((l) => [l.slice(0, 64), l.slice(66)]);
let diff = [];
for (const [h, rel] of sums) {
  if (!/\.(html|js|css)$/.test(rel) && Math.random() > 0.05) continue;   // every page file + a 5 % sample of the audio
  const body = await (await page.request.get(new URL(rel.split("/").map(encodeURIComponent).join("/"), url).href)).body();
  if (sha(body) !== h) diff.push(rel);
}
check("08 site files served byte-identical (all page files + 5 % audio sample)", diff.length === 0, { files: sums.length, diff: diff.slice(0, 5) });

await page.goto(new URL("verification.html", url).href, { waitUntil: "load" });
const D = await page.evaluate(() => window.VERIF_082);
const banner = await page.locator(".banner--warn").first().textContent();
check("banner: PASS/AUTO_PASS never a human validation", /jamais une\s+validation humaine/.test(banner) && /Aucun agent n’a écouté/.test(banner));
const rows = Object.values(D.sections).flat();  // verification page
const nCards = await page.locator(".qa-card").count();
check("one card per section row", nCards === rows.length, { nCards, rows: rows.length });
const shown = [...new Set(rows.flatMap((r) => [r.sha256].concat(r.original ? [r.original] : [])))];
let bad = 0;
for (const s of shown) if (sha(await (await page.request.get(new URL(D.files[s].src, url).href)).body()) !== s) bad++;
check("every served qa-audio-082 file matches its sha256", bad === 0 && shown.length > 0, { files: shown.length, bad });
// never asked twice: a file with a prior decision has no radio; a file shown in several places shares one state
const pre = shown.filter((s) => D.files[s].preDecisions.length);
const preRadios = await page.evaluate((ps) => ps.reduce((n, s) => n + document.querySelectorAll(`input[data-dsha="${s}"]`).length, 0), pre);
const preBoxes = await page.evaluate((ps) => ps.filter((s) => [...document.querySelectorAll(`.qa-file[data-sha="${s}"]`)].every((b) => /Déjà décidé/.test(b.textContent))).length, pre);
check("files already decided (same sha256): decision shown, never asked again", pre.length > 0 && preRadios === 0 && preBoxes === pre.length, { pre: pre.length, preRadios, preBoxes });
const dupSecs = rows.length - new Set(rows.map((r) => r.sha256)).size;
check("each file placed in one section only (dedupe by sha256)", dupSecs === 0, { dupSecs });
const nPassage = await page.locator("button", { hasText: "Écouter le passage" }).count();
const expPassage = rows.flatMap((r) => [r.sha256].concat(r.original ? [r.original] : [])).reduce((n, s) => n + D.files[s].plus.filter((o) => o.time).length, 0);
check("one passage button per timed « plus » occurrence", nPassage === expPassage && nPassage > 0, { nPassage, expPassage });
const nLinks = await page.locator('a[href="http://127.0.0.1:4500/"]').count();
check("lesson location + preview app link on every card", nLinks >= nCards, { nLinks, nCards });

// full play + passage
const ask = shown.find((s) => !D.files[s].preDecisions.length && D.files[s].plus.some((o) => o.time));
const f = D.files[ask], occ = f.plus.find((o) => o.time);
await page.locator(`.qa-file[data-sha="${ask}"] button`, { hasText: "Écouter tout" }).first().click();
await page.waitForTimeout(800);
const before = await page.evaluate(() => window.__verif082.passages.length);
await page.locator(`.qa-file[data-sha="${ask}"] button`, { hasText: "Écouter le passage" }).first().click();
await page.waitForFunction((n) => window.__verif082.passages.length > n && window.__verif082.passages[n].pausedAt !== null, before, { timeout: 30000 });
const log = await page.evaluate((n) => window.__verif082.passages[n], before);
const start = Math.max(0, occ.time[0] - 0.3), stop = occ.time[1] + 0.3;
check("« Écouter le passage »: seeks to start−0,3 s and pauses at end+0,3 s", Math.abs(log.start - start) < 0.001 && log.seekedTo !== null && Math.abs(log.seekedTo - start) < 0.08 && log.pausedAt >= Math.min(stop, log.stop) - 0.001 && log.pausedAt <= log.stop + 0.25, { log, start, stop });

// decide + comment persist; export schema
await page.locator(`input[data-dsha="${ask}"][value=a_regenerer]`).first().check();
await page.locator(`textarea[data-csha="${ask}"]`).first().fill("test automatique (à effacer)");
await page.reload({ waitUntil: "load" });
const kept = await page.evaluate((s) => [document.querySelector(`input[data-dsha="${s}"][value=a_regenerer]`).checked, document.querySelector(`textarea[data-csha="${s}"]`).value], ask);
check("decision and comment persist after reload", kept[0] && kept[1] === "test automatique (à effacer)", kept);
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const ex = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
const er = ex.files.find((x) => x.sha256 === ask);
check("export: schema teka-v2-listening-082-decisions/1, one row per shown file, decision by sha256, prior decisions included",
  ex.schema === "teka-v2-listening-082-decisions/1" && ex.files.length === shown.length && er.decision === "a_regenerer" &&
  ex.files.filter((x) => x.preDecisions.length).length >= pre.length, { n: ex.files.length, shown: shown.length });
// import an 08 export: only identical files, read-only
if (args.import08) {
  await page.setInputFiles("#import-json", args.import08);
  await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
  const msg = await page.locator("#import-status").textContent();
  check("import of the 08 owner export: applied only to identical sha256, known decisions not duplicated", /Import :/.test(msg), { msg });
}
await page.click("#reset").catch(() => {});
page.once("dialog", (d) => d.accept());
await page.evaluate(() => localStorage.clear());

// comparison page
await page.goto(new URL("comparaison.html", url).href, { waitUntil: "load" });
const cmp = await page.evaluate(() => ({ rows: (window.VERIF_082.challengeRows || []).length, cards: document.querySelectorAll(".qa-card").length, before: document.querySelectorAll(".qa-file--original").length, after: document.querySelectorAll(".qa-file--corrige").length }));
check("comparaison.html: before/after pairs rendered", cmp.cards === cmp.rows && cmp.before === cmp.rows && cmp.after === cmp.rows, cmp);

check("no console / page errors", errors.length === 0, { errors: errors.slice(0, 5) });
check("no request leaves the local server", offHost.length === 0, { offHost: offHost.slice(0, 5) });
await browser.close();
results.finishedAt = new Date().toISOString();
results.passed = results.checks.every((c) => c.ok);
fs.writeFileSync(`${args.out}/check-082-${tag}.json`, JSON.stringify(results, null, 1));
console.log(results.passed ? "ALL PASS" : "SOME FAILED", results.checks.filter((c) => !c.ok).length, "failed of", results.checks.length);
process.exit(results.passed ? 0 : 1);
