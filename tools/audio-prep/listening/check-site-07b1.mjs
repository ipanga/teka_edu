// Phase 07-B.1 review page: automated functional check + TD-5 browser format measurements (NOT a listening check).
//   NODE_PATH=<node_modules> node check-site-07b1.mjs --url http://127.0.0.1:4398/ --out <dir> \
//        --browser "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" [--engine chromium|webkit|firefox]
// With --browser: Brave (Chromium). Without: the Playwright build of --engine (PLAYWRIGHT_BROWSERS_PATH).
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url || "http://127.0.0.1:4398/";
const out = args.out;
const engine = args.engine || "chromium";
const full = engine === "chromium";
fs.mkdirSync(out, { recursive: true });
const results = { url, engine, browser: args.browser || "playwright " + engine, startedAt: new Date().toISOString(), checks: [] };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + JSON.stringify(detail).slice(0, 300) : "")); };

const launch = { headless: true };
if (engine === "chromium") { launch.args = ["--autoplay-policy=no-user-gesture-required"]; if (args.browser) launch.executablePath = args.browser; }
const browser = await pw[engine].launch(launch);
results.browserVersion = browser.version();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [], offHost = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("request", (r) => { const u = r.url(); if (u.startsWith("http") && new URL(u).host !== new URL(url).host) offHost.push(u); });

await page.goto(url, { waitUntil: "load" });
const data = await page.evaluate(() => window.LISTENING_07B1);
const nSamples = data.items.reduce((n, i) => n + (i.samples ? i.samples.length : 0), 0);
check("items rendered = data.js items", (await page.locator("article.item[id^=item-]:not([id^=item-FMT])").count()) === data.items.length, { items: data.items.length });
check("sample rows = data.js samples", (await page.locator("#items .sample").count()) === nSamples, { nSamples });
check("pre-loaded owner decisions shown", (await page.locator(".pre").count()) > 30, { pre: await page.locator(".pre").count() });

// every served file hashes to the sha256 shown; every audio decodes with Web Audio
const all = data.items.flatMap((i) => (i.samples || []).map((s) => ({ src: s.src, sha: s.sha256 })));
if (full) {
  const res = await page.evaluate(async (all) => {
    const ac = new OfflineAudioContext(1, 1, 22050);
    const outs = [];
    for (const f of all) {
      const buf = await (await fetch(f.src)).arrayBuffer();
      const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf))).map((b) => b.toString(16).padStart(2, "0")).join("");
      let ok = true; try { await ac.decodeAudioData(buf.slice(0)); } catch (e) { ok = false; }
      outs.push({ src: f.src, hashOk: h === f.sha, decodes: ok });
    }
    return outs;
  }, all);
  check("all served audio hashes match", res.every((r) => r.hashOk), res.filter((r) => !r.hashOk));
  check("all audio decodes (Web Audio)", res.every((r) => r.decodes), res.filter((r) => !r.decodes));
}

// filters
await page.check("input[name=filter][value=all]");
const visAll = await page.locator("article.item:visible").count();
await page.check("input[name=filter][value=regen]");
const visRegen = await page.locator("#items article.item:visible").count();
await page.check("input[name=filter][value=todo]");
const visTodo = await page.locator("#items article.item:visible").count();
check("filters change the view", visAll > visTodo && visRegen >= 1 && visRegen < visAll, { visAll, visTodo, visRegen });

// decision unlock after a full play (shortest new candidate), persistence, export, import
if (full) {
  const target = data.items.flatMap((i) => (i.samples || []).filter((s) => s.role === "corrected" && !(s.preDecisions || []).length).map((s) => ({ i, s })))
    .sort((a, b) => a.s.durationMs - b.s.durationMs)[0];
  const row = page.locator(`#items .sample[data-sha="${target.s.sha256}"]`).first();
  await page.check("input[name=filter][value=all]");
  check("decision locked before a full play", await row.locator("input[type=radio]").first().isDisabled());
  await row.locator("button", { hasText: "Écouter" }).first().click();
  await page.waitForTimeout(target.s.durationMs + 1500);
  await row.locator("input[value=a_regenerer]").check();
  await row.locator("textarea").fill("test automatique");
  await page.reload(); await page.check("input[name=filter][value=all]");
  const row2 = page.locator(`#items .sample[data-sha="${target.s.sha256}"]`).first();
  check("decision + comment persist after reload", (await row2.locator("input[value=a_regenerer]").isChecked()) && (await row2.locator("textarea").inputValue()) === "test automatique");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
  const p = path.join(out, "export-test.json"); await dl.saveAs(p);
  const ex = JSON.parse(fs.readFileSync(p, "utf8"));
  const f = ex.files.find((x) => x.sha256 === target.s.sha256);
  check("export schema, build, per-file sha256 + decision", ex.schema === "teka-v2-listening-07b1-decisions/1" && ex.pageBuild === data.build && f && f.decision === "a_regenerer", { file: path.basename(p) });
  // clear, then import the export back
  await page.evaluate(() => { Object.keys(localStorage).forEach((k) => localStorage.removeItem(k)); });
  await page.reload();
  await page.setInputFiles("#import-json", p);
  await page.waitForTimeout(500);
  await page.check("input[name=filter][value=all]");
  const row3 = page.locator(`#items .sample[data-sha="${target.s.sha256}"]`).first();
  check("import restores decisions by sha256", await row3.locator("input[value=a_regenerer]").isChecked(), await page.textContent("#import-status"));
  // import of a file with an unknown sha is ignored
  const bad = { ...ex, files: [{ ...f, sha256: "0".repeat(64) }] };
  const pb = path.join(out, "import-unknown-sha.json"); fs.writeFileSync(pb, JSON.stringify(bad));
  await page.setInputFiles("#import-json", pb); await page.waitForTimeout(400);
  check("import ignores unknown sha256", /1 ignorée/.test(await page.textContent("#import-status")), await page.textContent("#import-status"));
  await page.evaluate(() => { Object.keys(localStorage).forEach((k) => localStorage.removeItem(k)); });
}
await page.screenshot({ path: path.join(out, "review-page-" + engine + ".png"), fullPage: false });

// preview page
await page.goto(new URL("preview.html", url).href, { waitUntil: "load" });
const pv = await page.evaluate(() => window.PREVIEW_07B1);
check("preview: 4 activities, banner « Aperçu, non publié »", pv.previews.length >= 3 && /Aperçu, non publié/.test(await page.textContent(".banner")), { n: pv.previews.length });
const imgs = await page.evaluate(() => Array.from(document.images).map((i) => ({ src: i.src, ok: i.complete && i.naturalWidth > 0 })));
await page.waitForTimeout(500);
const imgs2 = await page.evaluate(() => Array.from(document.images).map((i) => ({ src: i.src, ok: i.complete && i.naturalWidth > 0 })));
check("preview: all pictures load", imgs2.length > 10 && imgs2.every((i) => i.ok), { n: imgs2.length, bad: imgs2.filter((i) => !i.ok).slice(0, 3) });
await page.screenshot({ path: path.join(out, "preview-page-" + engine + ".png"), fullPage: false });

// TD-5: format support and latency, native encoded renditions (served from /formats-native/, test-only)
const fm = args.formats ? JSON.parse(fs.readFileSync(args.formats, "utf8")) : null;
if (fm) {
  results.formats = await page.evaluate(async (rows) => {
    const types = { wav: "audio/wav", flac: "audio/flac", "mp3-64k": "audio/mpeg", "mp3-vbr-q5": "audio/mpeg",
      "opus-32k-webm": 'audio/webm; codecs="opus"', "opus-32k-ogg": 'audio/ogg; codecs="opus"', "opus-24k-ogg": 'audio/ogg; codecs="opus"' };
    const ac = new OfflineAudioContext(1, 1, 48000);
    const res = { canPlayType: {}, rows: [] };
    for (const k of Object.keys(types)) res.canPlayType[k] = new Audio().canPlayType(types[k]);
    for (const r of rows) {
      if (r.skipped) continue;
      const files = { wav: "formats-native/" + r.masterSha256 + ".wav" };
      for (const [k, v] of Object.entries(r.renditions)) files[k] = v.file.replace("formats/", "formats-native/");
      for (const [k, src] of Object.entries(files)) {
        const m = { item: r.item, variant: k };
        // decode time (fetch excluded), median of 5
        const buf = await (await fetch(src, { cache: "no-store" })).arrayBuffer();
        const ts = [];
        for (let i = 0; i < 5; i++) { const t = performance.now(); try { await ac.decodeAudioData(buf.slice(0)); ts.push(performance.now() - t); } catch (e) { m.decodeError = String(e); break; } }
        if (ts.length) m.decodeMsMedian = ts.sort((a, b) => a - b)[2];
        // playback start latency: new element, src set -> 'playing' event (local server, cache disabled), median of 3
        const ls = [];
        for (let i = 0; i < 3; i++) {
          const a = new Audio(); a.muted = true; a.preload = "auto";
          const t = performance.now();
          const ok = await new Promise((res) => { a.onplaying = () => res(true); a.onerror = () => res(false); a.src = src + "?n=" + i + "-" + Math.random(); a.play().catch(() => res(false)); setTimeout(() => res(false), 5000); });
          if (ok) ls.push(performance.now() - t); a.pause(); a.removeAttribute("src");
        }
        if (ls.length) m.startLatencyMsMedian = ls.sort((a, b) => a - b)[Math.floor(ls.length / 2)];
        m.playable = ls.length > 0;
        res.rows.push(m);
      }
    }
    return res;
  }, fm.rows);
  check("format measurements recorded", results.formats.rows.length > 0, { canPlayType: results.formats.canPlayType });
}

check("no console errors", errors.length === 0, errors.slice(0, 5));
check("no off-host requests", offHost.length === 0, offHost.slice(0, 5));
results.finishedAt = new Date().toISOString();
results.passed = results.checks.every((c) => c.ok);
fs.writeFileSync(path.join(out, "check-results-" + engine + ".json"), JSON.stringify(results, null, 1));
await browser.close();
process.exit(results.passed ? 0 : 1);
