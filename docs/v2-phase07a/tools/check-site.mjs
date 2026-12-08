// Phase 07-A blind comparison page: automated functional check (NOT a listening check).
//   node check-site.mjs --playwright /path/to/node_modules/playwright --url http://127.0.0.1:4396/ \
//        --out EVIDENCE/voice-comparison-07a/checks --engine chromium|webkit
// Verifies: page loads without console errors or off-host requests; every <audio> loads metadata and its bytes
// decode with Web Audio (duration > 0.3 s, matching the WAV header); play, pause and replay; the "listen to all
// before choosing" gate; preference, "pas clair" and comment persist across a reload; JSON and CSV exports download
// and contain the choices.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require(args.playwright);
const url = args.url || "http://127.0.0.1:4396/";
const engine = args.engine || "chromium";
const out = path.join(args.out, engine);
fs.mkdirSync(out, { recursive: true });
const results = { engine, url, startedAt: new Date().toISOString(), checks: [] };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + JSON.stringify(detail) : "")); };

const browser = await pw[engine].launch(engine === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {});
const ctx = await browser.newContext({ acceptDownloads: true });
const page = await ctx.newPage();
const errors = [], offHost = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("request", (r) => { const h = new URL(r.url()).host; if (r.url().startsWith("http") && h !== new URL(url).host) offHost.push(r.url()); });

await page.goto(url, { waitUntil: "load" });
const n = await page.locator("section.item").count();
check("page renders 25 utterance cards", n === 25, { cards: n });
const audioCount = await page.locator("audio").count();
check("75 audio elements", audioCount === 75, { audioCount });

// every audio element: metadata + Web Audio decode of the same bytes
const decode = await page.evaluate(async () => {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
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
    const dv = new DataView(buf);
    const headerSec = dv.getUint32(40, true) / (dv.getUint32(28, true));
    let decoded = -1;
    try {
      const ab = await new Promise((ok, ko) => { const p = ac.decodeAudioData(buf.slice(0), ok, ko); if (p && p.then) p.then(ok, ko); });
      decoded = ab.duration;
    } catch (e) { decoded = -3; }
    res.push({ sample: a.dataset.sample, meta, decoded, headerSec });
  }
  return res;
});
const bad = decode.filter((d) => !(d.meta > 0.3 && d.decoded > 0.3 && Math.abs(d.decoded - d.headerSec) < 0.05 && Math.abs(d.meta - d.headerSec) < 0.05));
check("every audio element loads metadata and decodes (duration matches WAV header)", bad.length === 0, { total: decode.length, bad });
fs.writeFileSync(path.join(out, "decode.json"), JSON.stringify(decode, null, 1));

// play / replay on the first utterance
const card = page.locator("section.item").first();
const firstId = await card.getAttribute("data-item");
const radios = card.locator("input[type=radio]");
check("preference disabled before listening", await radios.first().isDisabled());
const playOne = async (i) => {
  const row = card.locator(".sample").nth(i);
  const sid = await row.getAttribute("data-sample");
  const ended = page.evaluate((s) => new Promise((ok) => {
    const a = document.querySelector(`audio[data-sample="${s}"]`);
    let played = false;
    a.addEventListener("playing", () => { played = true; }, { once: true });
    a.addEventListener("ended", () => ok({ played, t: a.currentTime }), { once: true });
    setTimeout(() => ok({ played, timeout: true }), 30000);
  }), sid);
  await row.locator("button.play").click();
  return ended;
};
for (let i = 0; i < 3; i++) {
  const r = await playOne(i);
  check(`play Version ${i + 1} to the end`, r.played && !r.timeout, r);
}
// pause then replay from the start
const row0 = card.locator(".sample").nth(0);
const sid0 = await row0.getAttribute("data-sample");
await row0.locator("button.play").click();
await page.waitForFunction((s) => { const a = document.querySelector(`audio[data-sample="${s}"]`); return !a.paused && a.currentTime > 0.2; }, sid0, { timeout: 10000 });
await row0.locator("button.play").click();
const paused = await page.evaluate((s) => document.querySelector(`audio[data-sample="${s}"]`).paused, sid0);
check("pause works", paused);
const replay = await playOne(0);
check("replay plays again to the end", replay.played && !replay.timeout, replay);
const playsText = await row0.locator(".status").textContent();
check("replay counted (écoutée 2 fois)", /2 fois/.test(playsText), { playsText });
check("preference enabled after all three were heard", !(await radios.first().isDisabled()));

// choices
await radios.nth(1).check();
const row2 = card.locator(".sample").nth(2);
await row2.locator("input.unclear-input").check();
await row2.locator("textarea.comment").fill("test automatique : à effacer");
await page.fill("#listener", "Contrôle automatique");
await page.reload({ waitUntil: "load" });
const card2 = page.locator(`section.item[data-item="${firstId}"]`);
const persisted = {
  preferred: await card2.locator("input[type=radio]").nth(1).isChecked(),
  unclear: await card2.locator(".sample").nth(2).locator("input.unclear-input").isChecked(),
  comment: await card2.locator(".sample").nth(2).locator("textarea.comment").inputValue(),
  listener: await page.inputValue("#listener"),
  done: (await card2.getAttribute("class")).includes("done"),
};
check("choices persist after reload (localStorage)", persisted.preferred && persisted.unclear && persisted.comment.startsWith("test") && persisted.listener && persisted.done, persisted);

// exports
const [dj] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const jp = path.join(out, dj.suggestedFilename());
await dj.saveAs(jp);
const j = JSON.parse(fs.readFileSync(jp, "utf8"));
const ji = j.items.find((x) => x.utteranceId === firstId);
const prefSid = await card2.locator(".sample").nth(1).getAttribute("data-sample");
check("JSON export downloads with the choice", j.items.length === 25 && ji.preferredSampleId === prefSid && ji.samples[2].unclear === true, { file: path.basename(jp) });
const [dc] = await Promise.all([page.waitForEvent("download"), page.click("#export-csv")]);
const cp = path.join(out, dc.suggestedFilename());
await dc.saveAs(cp);
const lines = fs.readFileSync(cp, "utf8").trim().split("\n");
check("CSV export downloads (header + 75 rows)", lines.length === 76 && lines.filter((l) => l.includes(",true,")).length >= 1, { file: path.basename(cp), lines: lines.length });

// no variant name or key reaches the page
const html = await page.content();
const dataJs = await (await page.request.get(new URL("data.js", url).toString())).text();
check("page does not expose variant names or seed", !/variant|reveal|seed|siwis|upmc|jessica/i.test(dataJs + html), {});
const keyReq = await page.request.get(new URL("../key/reveal-key.json", url).toString());
check("reveal key not served by the page server", keyReq.status() === 404, { status: keyReq.status() });

check("no console errors", errors.length === 0, { errors });
check("no off-host requests", offHost.length === 0, { offHost });
// leave the browser profile clean
await page.evaluate(() => localStorage.clear());
await browser.close();
results.finishedAt = new Date().toISOString();
results.passed = results.checks.every((c) => c.ok);
fs.writeFileSync(path.join(out, "check-result.json"), JSON.stringify(results, null, 1));
console.log(results.passed ? "ALL PASSED" : "FAILURES");
process.exit(results.passed ? 0 : 1);
