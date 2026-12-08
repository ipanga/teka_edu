// Phase 07-B listening page: automated functional check (NOT a listening check).
//   NODE_PATH=<node_modules> node check-site.mjs --url http://127.0.0.1:4397/ --out <dir> \
//        --browser "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
// Verifies: page loads without console errors or off-host requests; card and audio counts match data.js; every
// <audio> loads metadata and its bytes decode with Web Audio (duration matches the WAV header); fetched bytes hash to
// the sha256 shown on the page; play to the end enables the decision; decision + comment persist after reload; the
// JSON export downloads and carries the page build and sample sha256; the phonetic plan opens; screenshot.
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url || "http://127.0.0.1:4397/";
const out = args.out;
fs.mkdirSync(out, { recursive: true });
const results = { url, browser: args.browser, startedAt: new Date().toISOString(), checks: [] };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + JSON.stringify(detail).slice(0, 400) : "")); };

const browser = await pw.chromium.launch({ executablePath: args.browser, headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"] });
results.browserVersion = browser.version();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [], offHost = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("request", (r) => { const u = r.url(); if (u.startsWith("http") && new URL(u).host !== new URL(url).host) offHost.push(u); });

await page.goto(url, { waitUntil: "load" });
const data = await page.evaluate(() => window.LISTENING_07B);
const expectedAudio = data.items.reduce((n, i) => n + (i.samples ? i.samples.length : 0), 0);
const expectedCards = data.items.length;
check("cards rendered = items in data.js", (await page.locator("section.item").count()) === expectedCards, { expectedCards });
check("audio elements = samples in data.js", (await page.locator("audio").count()) === expectedAudio, { expectedAudio });
check("needs_recording cards have no audio", (await page.locator("section.card-rec audio").count()) === 0);

const decode = await page.evaluate(async () => {
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
  const res = [];
  for (const a of document.querySelectorAll("audio")) {
    const meta = await new Promise((resolve) => {
      if (a.readyState >= 1) return resolve(a.duration);
      const t = setTimeout(() => resolve(-1), 15000);
      a.addEventListener("loadedmetadata", () => { clearTimeout(t); resolve(a.duration); }, { once: true });
      a.addEventListener("error", () => { clearTimeout(t); resolve(-2); }, { once: true });
      a.load();
    });
    const buf = await (await fetch(a.getAttribute("src"))).arrayBuffer();
    const sha = hex(await crypto.subtle.digest("SHA-256", buf));
    const dv = new DataView(buf);
    const headerSec = dv.getUint32(40, true) / dv.getUint32(28, true);
    let decoded = -1;
    try { decoded = (await ac.decodeAudioData(buf.slice(0))).duration; } catch (e) { decoded = -3; }
    res.push({ sample: a.dataset.sample, expectedSha: a.dataset.sha, sha, meta, decoded, headerSec });
  }
  return res;
});
const bad = decode.filter((d) => !(d.meta > 0.3 && d.decoded > 0.3 && Math.abs(d.decoded - d.headerSec) < 0.05 && Math.abs(d.meta - d.headerSec) < 0.06));
check("every audio loads metadata and decodes (duration = WAV header ±50 ms)", bad.length === 0, { n: decode.length, bad });
const shaBad = decode.filter((d) => d.sha !== d.expectedSha);
check("every served file hashes to the sha256 shown on the page", shaBad.length === 0, { shaBad });
fs.writeFileSync(path.join(out, "decode.json"), JSON.stringify(decode, null, 1));

// play one sample to the end: decision radios get enabled; decide + comment; reload persists
const first = page.locator(".sample").first();
const sid = await first.getAttribute("data-sample");
check("decision disabled before listening", await first.locator("input[type=radio]").first().isDisabled());
await first.locator("button.play").click();
await page.waitForFunction((s) => { const a = document.querySelector(`audio[data-sample="${s}"]`); return a && a.ended; }, sid, { timeout: 30000 });
await page.waitForTimeout(200);
check("decision enabled after playing to the end", !(await first.locator("input[type=radio]").first().isDisabled()));
check("button offers « Réécouter » after play", (await first.locator("button.play").textContent()).includes("Réécouter"));
await first.locator("input[value=a_corriger]").check();
await first.locator("textarea.comment").fill("test automatique : pas une décision d'écoute");
await page.locator("#listener").fill("Contrôle automatique");
await page.reload({ waitUntil: "load" });
const f2 = page.locator(".sample").first();
check("decision and comment persist after reload", (await f2.locator("input[value=a_corriger]").isChecked())
  && (await f2.locator("textarea.comment").inputValue()).startsWith("test automatique"));
await f2.locator("details.plan summary").click();
check("phonetic plan opens", await f2.locator("details.plan").evaluate((d) => d.open));

const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#export-json").click()]);
const p = path.join(out, dl.suggestedFilename());
await dl.saveAs(p);
const exp = JSON.parse(fs.readFileSync(p, "utf8"));
const s0 = exp.items.flatMap((i) => i.samples || []).find((s) => s.sampleId === sid);
check("JSON export has build, listener and per-sample sha256 + decision", exp.pageBuild === data.build && exp.listener === "Contrôle automatique"
  && s0 && s0.decision === "a_corriger" && /^[0-9a-f]{64}$/.test(s0.sha256), { file: path.basename(p) });

await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.locator("#sec-A").scrollIntoViewIfNeeded();
await page.screenshot({ path: path.join(out, "listening-page-brave.png"), fullPage: false });
await page.locator("#item-A-U07").scrollIntoViewIfNeeded();
await page.locator("#item-A-U07 details.plan").last().evaluate((d) => { d.open = true; });
await page.locator("#item-A-U07").screenshot({ path: path.join(out, "card-A-U07-brave.png") });
const missing = (await ctx.request.get(new URL("/store/index.jsonl", url).href)).status();
check("files outside the site folder are not served", missing === 404, { status: missing });
check("no console error", errors.length === 0, { errors });
check("no off-host request", offHost.length === 0, { offHost });
results.finishedAt = new Date().toISOString();
results.ok = results.checks.every((c) => c.ok);
fs.writeFileSync(path.join(out, "check-results.json"), JSON.stringify(results, null, 1));
await browser.close();
console.log(results.ok ? "ALL PASS" : "SOME CHECKS FAILED");
process.exit(results.ok ? 0 : 1);
