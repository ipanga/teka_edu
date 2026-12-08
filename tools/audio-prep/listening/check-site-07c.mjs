// Phase 07-C review site: automated functional check (NOT a listening check).
//   node check-site-07c.mjs --url http://127.0.0.1:4399/ --out <dir> --export07b1 <owner 07-B.1 export>
//        [--engine chromium|webkit] [--browser <Brave executable>]
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url;
const engine = args.engine || "chromium";
fs.mkdirSync(args.out, { recursive: true });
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
await page.locator("input[name=filter][value=all]").check();
const data = await page.evaluate(() => window.LISTENING_07C);
const nSamples = data.items.reduce((n, i) => n + (i.samples ? i.samples.length : 0), 0);
check("items rendered", (await page.locator("#items article.item").count()) === data.items.length, { items: data.items.length });
check("sample rows", (await page.locator("#items .sample").count()) === nSamples, { nSamples });
const pre07b1 = await page.locator(".pre p", { hasText: "07-B.1, export" }).count();
check("13 owner 07-B.1 decisions shown as « Déjà décidé »", pre07b1 === 13, { pre07b1 });
check("DSP files labelled placeholder", (await page.locator(".badge", { hasText: "placeholder d’évaluation locale" }).count()) >= 5);
check("real animal candidates with licence blocks", (await page.locator(".sample.role-real dl.lic").count()) >= 10,
  { n: await page.locator(".sample.role-real dl.lic").count() });
check("round-1 format result table", (await page.locator("table.reveal tr").count()) === 7);
check("round-2 blind items", (await page.locator("article[id^=item-FMT2-]").count()) === data.formats.length && data.formats.length >= 2);

// served bytes = sha256 shown (pages, activities)
const acts = await (await page.request.get(new URL("data-activities.js", url).href)).text();
const A = JSON.parse(acts.split("=").slice(1).join("=").trim().replace(/;$/, ""));
const files = data.items.flatMap((i) => (i.samples || []).map((s) => [s.src, s.sha256]))
  .concat(A.activities.flatMap((a) => a.steps.flatMap((s) => s.audio.map((c) => [c.src, c.sha256]))));
let bad = 0;
for (const [src, sha] of files) {
  const b = await (await page.request.get(new URL(src, url).href)).body();
  if (crypto.createHash("sha256").update(b).digest("hex") !== sha) bad++;
}
check("every served audio file matches its sha256", bad === 0, { files: files.length, bad });

// decision flow: a new candidate needs a full play, then a decision; export carries it with the sha256
const card = page.locator("#item-I-PS-POS-OQLF .sample.role-corrected");
await card.locator("button", { hasText: "Écouter" }).first().click();
await page.waitForFunction(() => !document.querySelector("#item-I-PS-POS-OQLF .sample.role-corrected input[type=radio]").disabled, null, { timeout: 30000 });
await card.locator("input[value=accepter]").check();
await page.fill("#listener", "TEST automatique");
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const exp = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
fs.writeFileSync(args.out + "/export-" + engine + ".json", JSON.stringify(exp, null, 1));
const row = exp.files.find((f) => f.sampleId === "I-PS-POS-OQLF-07c");
check("export schema 07-C with the decision on the exact sha256", exp.schema === "teka-v2-listening-07c-decisions/1" && row && row.decision === "accepter" && row.sha256.length === 64);

// import of the owner's 07-B.1 export: everything already pre-loaded, nothing re-applied
await page.locator("#import-json").setInputFiles(args.export07b1);
await page.waitForFunction(() => /Import/.test(document.getElementById("import-status").textContent), null, { timeout: 10000 });
const status = await page.locator("#import-status").textContent();
check("07-B.1 export import: 0 new, decisions already pre-loaded", /Import : 0 décision/.test(status), { status });

// activities page: « Tout écouter » plays the sequence in child order
await page.goto(new URL("activites.html", url).href, { waitUntil: "load" });
check("activities page lists PS, MS, GS", (await page.locator("section.act").count()) === A.activities.length && new Set(A.activities.map((a) => a.grade)).size === 3);
const first = page.locator("section.act").first();
await first.locator("button", { hasText: "Tout écouter" }).click();
const seen = new Set();
const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  const idx = await first.locator(".step").evaluateAll((els) => els.findIndex((e) => e.classList.contains("current")));
  if (idx >= 0) seen.add(idx);
  const now = await page.locator("#now").textContent();
  if (/Activité terminée/.test(now)) break;
  await page.waitForTimeout(250);
}
check("sequence played every step to the end", seen.size === A.activities[0].steps.length && /terminée/.test(await page.locator("#now").textContent()), { seen: [...seen], steps: A.activities[0].steps.length });
check("no console errors", errors.length === 0, errors.slice(0, 5));
check("no off-host requests", offHost.length === 0, offHost.slice(0, 5));
results.finishedAt = new Date().toISOString();
results.pass = results.checks.every((c) => c.ok);
fs.writeFileSync(args.out + "/check-07c-" + engine + ".json", JSON.stringify(results, null, 1) + "\n");
await browser.close();
process.exit(results.pass ? 0 : 1);
