// Phase 08 site (07-D.1 kept + « Contrôle automatique »): automated functional check (NOT a listening check).
//   PLAYWRIGHT_BROWSERS_PATH=<…/teka_edu-local-pg/playwright-browsers> node tools/audio-prep/listening/check-site-08.mjs \
//     --url http://127.0.0.1:4811/ --out <dir> --import07d1 <a 07-D.1-schema export> \
//     --sums07d1 <EV>/phase07d1/audio/SITE-SHA256SUMS [--engine chromium|webkit] [--browser <Brave executable>]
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
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, innerWidth: window.innerWidth,
    widest: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(e).position !== "absolute" && e.getClientRects().length)
      .slice(0, 5).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)) }));
}

// ---- layout: phone 390 px and desktop 1280 px, every page of the 08 site
for (const [label, vp] of [["phone-390", { width: 390, height: 844 }], ["desktop-1280", { width: 1280, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); watch(page);
  for (const p of ["controle.html", "index.html", "index-07d1.html", "activites.html"]) {
    await page.goto(new URL(p, url).href, { waitUntil: "load" });
    if (p.startsWith("index")) { await page.locator("input[name=filter][value=all]").check(); await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); }
    const o = await overflow(page);
    check(`no horizontal overflow ${label} ${p}`, o.scrollWidth <= o.innerWidth && o.bodyScrollWidth <= o.innerWidth && o.widest.length === 0, o);
    await page.screenshot({ path: `${args.out}/${tag}-${label}-${p}.png`, fullPage: false });  // viewport only: the real control page (~3000 cards) exceeds full-page capture limits
  }
  await ctx.close();
}

const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); watch(page);

// ---- 07-D.1 pages kept: bytes identical to the 07-D.1 build (except index.html: + one banner line), and they still work
const sums = fs.readFileSync(args.sums07d1, "utf8").trim().split("\n").map((l) => [l.slice(0, 64), l.slice(66)]);
const diff = [];
for (const [h, rel] of sums) {
  const body = await (await page.request.get(new URL(rel.split("/").map(encodeURIComponent).join("/"), url).href)).body();
  if (sha(body) !== h) diff.push(rel);
}
const idx07 = await (await page.request.get(new URL("index-07d1.html", url).href)).body();
const h07index = sums.find((s) => s[1] === "index.html")[0];
check("07-D.1 files served byte-identical (only index.html differs; index-07d1.html = original)", JSON.stringify(diff) === '["index.html"]' && sha(idx07) === h07index, { files: sums.length, diff });
const idx08 = (await (await page.request.get(new URL("index.html", url).href)).body()).toString("utf8");
const idxOrig = idx07.toString("utf8");
const extra = idx08.split("\n").filter((l) => !idxOrig.split("\n").includes(l));
check("index.html = 07-D.1 index + exactly one inserted banner line linking controle.html", extra.length === 1 && /href="controle.html"/.test(extra[0]) && idx08.split("\n").length === idxOrig.split("\n").length + 1, { extra });
for (const p of ["index.html", "index-07d1.html"]) {
  await page.goto(new URL(p, url).href, { waitUntil: "load" });
  await page.locator("input[name=filter][value=all]").check();
  const st = await page.evaluate(() => ({ build: window.LISTENING_07D1 && window.LISTENING_07D1.build, screens: document.querySelectorAll(".step-cmp").length, link: !!document.querySelector('a[href="controle.html"]') }));
  check(`07-D.1 page ${p} loads and renders`, st.build && st.screens > 0 && st.link === (p === "index.html"), st);
}
await page.goto(new URL("activites.html", url).href, { waitUntil: "load" });
const nAct = await page.locator("section.act").count();
check("07-D.1 activites.html loads and renders", nAct > 0, { nAct });

// ---- « Contrôle automatique »
await page.goto(new URL("controle.html", url).href, { waitUntil: "load" });
const D = await page.evaluate(() => window.AUDIOQA_08);
const banner = await page.locator("#banner").textContent();
check("banner: AUTO_PASS n’est pas une validation humaine ; l’écoute reste obligatoire", /AUTO_PASS n’est pas une validation humaine/.test(banner) && /écoute reste obligatoire/.test(banner));
const tiles = await page.locator(".tile").evaluateAll((ts) => ts.map((t) => [t.getAttribute("data-key"), t.querySelector(".tile-n").textContent]));
const keys = ["analysed", "AUTO_PASS", "AUTO_FAIL", "correctedCandidates", "HUMAN_REVIEW_REQUIRED", "UNVERIFIED"];
check("totals tiles match data (6 tiles)", tiles.length === 6 && keys.every((k) => tiles.some(([tk, v]) => tk === k && v === String(D.totals[k]))), { tiles, totals: D.totals });
const anomalies = D.items.filter((i) => i.status !== "AUTO_PASS"), sample = D.items.filter((i) => i.status === "AUTO_PASS");
const nA = await page.locator("#list-anomalies .qa-card").count(), nS = await page.locator("#list-sample .qa-card").count();
check("cards: every flagged item in « anomalies », sampled AUTO_PASS in « Échantillon AUTO_PASS »", nA === anomalies.length && nS === sample.length && sample.every((i) => i.sampled), { nA, nS });
const nCand = D.items.reduce((n, i) => n + i.corrected.length, 0);
check("original and corrected candidate side by side", (await page.locator(".qa-cmp--two .qa-file--corrige").count()) === nCand && nCand > 0, { nCand });
const timed = D.items.flatMap((i) => [i, ...i.corrected].flatMap((f) => f.findings.filter((x) => x.time))).length;
check("one « Écouter le passage » button per timed finding", (await page.locator("button", { hasText: "Écouter le passage" }).count()) === timed, { timed });

// served audio = sha256
let bad = 0, nFiles = 0;
for (const f of D.items.flatMap((i) => [i, ...i.corrected])) { nFiles++; if (sha(await (await page.request.get(new URL(f.src, url).href)).body()) !== f.sha256) bad++; }
check("every served qa-audio file matches its sha256", bad === 0 && nFiles > 0, { nFiles, bad });

// filters
const cats = (i) => [...new Set([i, ...i.corrected].flatMap((f) => f.findings.map((x) => x.category)))];
const match = { month: (i, v) => i.month === v, grade: (i, v) => i.grade === v, kind: (i, v) => i.activityKinds.includes(v), category: (i, v) => cats(i).includes(v), status: (i, v) => i.status === v };
const fres = [];
for (const [f, fn] of Object.entries(match)) {
  const sel = page.locator(`select[data-filter=${f}]`);
  const vals = (await sel.locator("option").evaluateAll((os) => os.map((o) => o.value))).filter(Boolean);
  for (const v of vals) {
    await sel.selectOption(v);
    const got = await page.locator(".qa-card:not([hidden])").count();
    const exp = D.items.filter((i) => fn(i, v)).length;
    fres.push({ f, v, got, exp });
  }
  await sel.selectOption("");
}
await page.locator("select[data-filter=grade]").selectOption("GS");
await page.locator("select[data-filter=status]").selectOption("AUTO_FAIL");
const comb = await page.locator(".qa-card:not([hidden])").count();
await page.locator("select[data-filter=grade]").selectOption(""); await page.locator("select[data-filter=status]").selectOption("");
const combExp = D.items.filter((i) => i.grade === "GS" && i.status === "AUTO_FAIL").length;
check("filters month / class / activity kind / category / status (each value + one combination)", fres.length >= 10 && fres.every((r) => r.got === r.exp && r.exp > 0) && comb === combExp, { n: fres.length, bad: fres.filter((r) => r.got !== r.exp), comb, combExp });

// passage: plays only [start-0.3, end+0.3]
async function passage(item, file, kind) {
  const x = file.findings.find((y) => y.time);
  const before = await page.evaluate(() => window.__controle08.passages.length);
  await page.locator(`.qa-card[data-id="${item.id}"] ${kind === "original" ? ".findings" : `.qa-file--corrige[data-sha="${file.sha256}"] .findings`} button`, { hasText: "Écouter le passage" }).first().click({ timeout: 15000 });
  await page.waitForFunction((n) => window.__controle08.passages.length > n && window.__controle08.passages[n].pausedAt !== null, before, { timeout: 30000 });
  const log = await page.evaluate((n) => window.__controle08.passages[n], before);
  const start = Math.max(0, x.time[0] - 0.3), stop = x.time[1] + 0.3;
  return { log, start, stop, ok: Math.abs(log.start - start) < 0.001 && Math.abs(log.stop - stop) < 0.001 && log.seekedTo !== null && Math.abs(log.seekedTo - start) < 0.08 && log.pausedAt >= stop - 0.001 && log.pausedAt <= stop + 0.25 };
}
const itP = anomalies.find((i) => i.findings.some((x) => x.time) && !i.corrected.length) || anomalies.find((i) => i.findings.some((x) => x.time));
const p1 = await passage(itP, itP, "original");
check("« Écouter le passage » (original): seeks to start−0,3 s and pauses at end+0,3 s", p1.ok, p1);
const itC = anomalies.find((i) => i.corrected.some((c) => c.findings.some((x) => x.time)));
if (itC) {
  const p2 = await passage(itC, itC.corrected.find((c) => c.findings.some((x) => x.time)), "corrige").catch((e) => ({ ok: false, error: String(e).slice(0, 300), id: itC.id }));
  check("« Écouter le passage » (corrected candidate)", p2.ok, p2);
}

// decision + comment persist after reload (keyed by sha256)
const tSha = itP.sha256;
const blk = () => page.locator(`#list-anomalies .qa-card[data-id="${itP.id}"] .qa-file--original[data-sha="${tSha}"]`);
await blk().locator("input[value=a_regenerer]").check();
await blk().locator("textarea").fill("TEST automatique : commentaire");
await page.fill("#listener", "TEST automatique");
await page.selectOption("#role", "autre"); await page.selectOption("#device", "autre");
await page.reload({ waitUntil: "load" });
const persisted = { checked: await blk().locator("input[value=a_regenerer]").isChecked(), comment: await blk().locator("textarea").inputValue(), listener: await page.inputValue("#listener"), progress: await page.locator("#progress").textContent() };
check("decision + comment persist after reload", persisted.checked && persisted.comment === "TEST automatique : commentaire" && persisted.listener === "TEST automatique" && /décidés : 1 /.test(persisted.progress), persisted);
await page.locator("select[data-filter=todo]").selectOption("done");
const doneShown = await page.locator(".qa-card:not([hidden])").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-id")));
await page.locator("select[data-filter=todo]").selectOption("");
const doneExp = D.items.filter((i) => [i, ...i.corrected].every((f) => f.sha256 === tSha)).map((i) => i.id);
check("filter « Décidées » shows only fully decided cards (all files of the card decided)", JSON.stringify(doneShown) === JSON.stringify(doneExp), { doneShown, doneExp });

// export
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const exp = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
fs.writeFileSync(`${args.out}/export-${tag}.json`, JSON.stringify(exp, null, 1));
const allSha = [...new Set(D.items.flatMap((i) => [i, ...i.corrected]).map((f) => f.sha256))].sort();
const row = exp.files.find((f) => f.sha256 === tSha && f.where.endsWith(":original"));
check("export: schema 08, envelope (listener, role, device, notice, build), every file keyed by sha256",
  exp.schema === "teka-v2-listening-08-decisions/1" && exp.pageBuild === D.build && exp.listener === "TEST automatique" && exp.role === "autre" && exp.device === "autre" && /humaines/.test(exp.notice)
  && JSON.stringify([...new Set(exp.files.map((f) => f.sha256))].sort()) === JSON.stringify(allSha) && exp.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))
  && row && row.decision === "a_regenerer" && row.comment === "TEST automatique : commentaire", { files: exp.files.length, unique: allSha.length });

// import of a 07-D.1-schema export: shown read-only « Déjà décidé » on the identical sha256 only
const e7 = JSON.parse(fs.readFileSync(args.import07d1, "utf8"));
await page.locator("#import-json").setInputFiles(args.import07d1);
await page.waitForFunction(() => /Import/.test(document.getElementById("import-status").textContent), null, { timeout: 10000 });
const st1 = await page.locator("#import-status").textContent();
const nMatch = e7.files.filter((f) => allSha.includes(f.sha256) && (f.decision || f.comment)).length, nIgn = e7.files.filter((f) => !allSha.includes(f.sha256)).length;
const preEl = page.locator(`.qa-file[data-sha="${tSha}"] .pre`).first();
const pre = (await preEl.count()) ? await preEl.textContent() : "";
const ownKept = await blk().locator("input[value=a_regenerer]").isChecked();
if (!e7.files.some((f) => f.sha256 === tSha)) check("07-D.1 import fixture covers the decided file", false, { tSha });
check("07-D.1 export imported: pre-decisions shown read-only on matching sha256, own decision untouched",
  e7.schema === "teka-v2-listening-07d1-decisions/1" && new RegExp(`Import : ${nMatch} décision.*${nIgn} ignorée`).test(st1) && /Déjà décidé/.test(pre) && /import 07-D\.1/.test(pre) && ownKept, { st1, pre, nMatch, nIgn });
await page.locator("#import-json").setInputFiles(args.import07d1);
await page.waitForFunction((p) => document.getElementById("import-status").textContent !== p, st1, { timeout: 10000 }).catch(() => {});
const st2 = await page.locator("#import-status").textContent();
check("re-import of the same export: nothing applied twice", new RegExp(`Import : 0 décision.*${nMatch} déjà chargée`).test(st2), { st2 });

// import of the 08 export into a fresh browser profile restores the decision
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page2 = await ctx2.newPage(); watch(page2);
await page2.goto(new URL("controle.html", url).href, { waitUntil: "load" });
await page2.locator("#import-json").setInputFiles(`${args.out}/export-${tag}.json`);
await page2.waitForFunction(() => /Import/.test(document.getElementById("import-status").textContent), null, { timeout: 10000 });
const restored = await page2.locator(`.qa-file--original[data-sha="${tSha}"] input[value=a_regenerer]`).first().isChecked();
check("08 export re-imported in a fresh profile restores the decision", restored, { status: await page2.locator("#import-status").textContent() });
await ctx2.close();

// accessibility basics
const a11y = await page.evaluate(() => {
  const unlabeled = [...document.querySelectorAll("input, select, textarea")].filter((e) => e.type !== "hidden" && !(e.labels && e.labels.length) && !e.getAttribute("aria-label")).map((e) => e.outerHTML.slice(0, 80));
  const nameless = [...document.querySelectorAll("button")].filter((b) => !(b.getAttribute("aria-label") || b.textContent.trim())).length;
  const nonNative = [...document.querySelectorAll("[onclick], div[role=button], span[role=button]")].length;
  return { unlabeled, nameless, nonNative, lang: document.documentElement.lang };
});
check("form controls labelled, buttons named, native controls, lang=fr", a11y.unlabeled.length === 0 && a11y.nameless === 0 && a11y.nonNative === 0 && a11y.lang === "fr", a11y);
// start keyboard navigation from the top of the document (a blurred element keeps WebKit's sequential-focus point)
await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0);
  const t = document.createElement("span"); t.tabIndex = -1; t.id = "__kb_start"; document.body.prepend(t); t.focus(); });
let reached = false;
for (let i = 0; i < 80 && !reached; i++) { await page.keyboard.press("Tab"); reached = await page.evaluate(() => document.activeElement && document.activeElement.id === "f-category"); }
check("keyboard: Tab reaches the filters", reached);

check("no console errors", errors.length === 0, errors.slice(0, 5));
check("no off-host requests", offHost.length === 0, offHost.slice(0, 5));
results.dataBuild = D.build;
results.finishedAt = new Date().toISOString();
results.pass = results.checks.every((c) => c.ok);
fs.writeFileSync(`${args.out}/check-08-${tag}.json`, JSON.stringify(results, null, 1) + "\n");
await browser.close();
process.exit(results.pass ? 0 : 1);
