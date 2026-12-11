// Phase 09-A.1 site (critique.html + corrections.html): automated FUNCTIONAL check (NOT a listening check; no agent
// listens, nothing is decided for real: a throw-away browser profile is used and discarded).
//   PLAYWRIGHT_BROWSERS_PATH=… node tools/audio-prep/listening/check-site-09a1.mjs --url http://127.0.0.1:4451/ \
//     --out <dir> --engine chromium|webkit --state <acceptance-state.json> --repo <worktree>
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url, engine = args.engine || "chromium", repo = args.repo;
fs.mkdirSync(args.out, { recursive: true });
const results = { url, engine, startedAt: new Date().toISOString(), checks: [],
  notice: "Contrôle fonctionnel automatique des pages ; aucune écoute humaine, aucune décision réelle, aucune validation." };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail !== undefined ? " " + JSON.stringify(detail).slice(0, 300) : "")); };
const launch = { headless: true };
if (engine === "chromium") launch.args = ["--autoplay-policy=no-user-gesture-required"];
const browser = await pw[engine].launch(launch);
results.browserVersion = browser.version();
const errors = [], offHost = [];
const host = new URL(url).host;
function watch(page) {
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => { const u = r.url(); if (/^(https?|wss?):/.test(u) && new URL(u).host !== host) offHost.push(u); });
}
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATE = JSON.parse(fs.readFileSync(args.state, "utf8"));
const stateOf = Object.fromEntries(STATE.files.map((f) => [f.sha256, f.state]));
const humanAccepted = new Set(STATE.files.filter((f) => f.state === "HUMAN_ACCEPTED").map((f) => f.sha256));

// ---- layout
for (const [label, vp] of [["phone-390", { width: 390, height: 844 }], ["desktop-1280", { width: 1280, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage(); watch(page);
  for (const p of ["index.html", "critique.html", "corrections.html"]) {
    await page.goto(new URL(p, url).href, { waitUntil: "load" });
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    check(`no horizontal overflow ${label} ${p}`, o.sw <= o.iw, o);
    await page.screenshot({ path: `${args.out}/${engine}-${label}-${p}.png`, fullPage: false });
  }
  await ctx.close();
}

// ---- index
{
  const ctx = await browser.newContext(); const page = await ctx.newPage(); watch(page);
  await page.goto(new URL("index.html", url).href, { waitUntil: "load" });
  const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  const txt = await page.locator("main").textContent();
  check("index links critique, corrections and the 09-A pages", ["critique.html", "corrections.html", "09a/pilote.html", "09a/comparaison.html", "09a/references.html"].every((h) => hrefs.includes(h)), hrefs);
  check("index explains the policy (auto-accepted ≠ validation pédagogique; only critical exceptions listened)", /acceptés automatiquement/.test(txt) && /n’est pas une validation pédagogique/.test(txt) && /exceptions critiques/.test(txt));
  const st = [];
  for (const h of ["critique.html", "corrections.html", "09a/pilote.html"]) st.push((await fetch(new URL(h, url))).status);
  check("linked pages answer (09-A pages mounted read-only under /09a/)", st.every((s) => s === 200), st);
  await ctx.close();
}

// ---- critique
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); watch(page);
await page.goto(new URL("critique.html", url).href, { waitUntil: "load" });
const D = await page.evaluate(() => window.ECOUTE_09A);
const api = (fn, ...a) => page.evaluate(([fn, a]) => window.__ecoute09a.api[fn](...a), [fn, a]);
const st = () => api("state");
const rows = await api("rows");
const cardShas = await page.locator("#sections .qa-card[data-sha]").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-sha")));
const fileShas = Object.keys(D.files);
check("critique: only queue items, every one HUMAN_REVIEW_REQUIRED in the acceptance state", rows.length === fileShas.length && cardShas.length === fileShas.length && cardShas.every((s) => stateOf[s] === "HUMAN_REVIEW_REQUIRED"), { rows: rows.length, cards: cardShas.length });
check("critique: no HUMAN_ACCEPTED file is presented", cardShas.every((s) => !humanAccepted.has(s)), { humanAccepted: humanAccepted.size });
check("critique: queue accounted for (presented + excluded = queue items)", D.critiqueTotals.presented + D.critiqueTotals.excluded === D.critiqueTotals.queueItems, D.critiqueTotals);
const reasonsOk = await page.locator("#sections .qa-card[data-sha]").evaluateAll((cs, F) => cs.filter((c) => {
  const li = [...c.querySelectorAll(".crit-reasons li")].map((x) => x.textContent); const want = F[c.getAttribute("data-sha")].reasonsFr;
  return !(li.length > 0 && li.length === want.length && li.every((t, i) => t === want[i]));
}).length, D.files);
check("critique: every card shows its exact French reason(s)", reasonsOk === 0, { cardsWithoutExactReasons: reasonsOk });
const firstSec = await page.locator("#sections section").first().getAttribute("data-section");
const pilotFirst = rows.findIndex((s) => !D.files[s].pilot);
check("critique: pilot first", firstSec === "pilote" && rows.slice(0, pilotFirst < 0 ? rows.length : pilotFirst).every((s) => D.files[s].pilot) && rows.slice(pilotFirst).every((s) => !D.files[s].pilot), { pilot: D.critiqueTotals.pilot });
const prog = await page.locator("#progress").textContent();
check("critique: counts and remaining time at 51 s and 29 s", /51 s/.test(prog) && /29 s/.test(prog) && /file critique : \d+ fichiers présentés/.test(prog) && Number(await page.locator("#progress").getAttribute("data-rest")) === rows.length, prog.slice(0, 260));
check("critique: separate storage key in the 09-A family", D.storageKey === "teka-ecoute-09a1/v1");
let bad = 0, n = 0;
for (const f of Object.values(D.files)) { const b = Buffer.from(await (await fetch(new URL(f.src, url))).arrayBuffer()); n++; if (sha(b) !== f.sha256) bad++; }
check("critique: every served audio file hashes to its declared sha256", bad === 0, { files: n, bad });

const byDur = rows.slice().sort((a, b) => (D.files[a].durationS || 99) - (D.files[b].durationS || 99));
const X = byDur[0], Y = byDur[1];
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
check("gate: no decision before a name and role", !(await st()).decisions[X]);
await page.fill("#listener", "Testeur automatique"); await page.selectOption("#role", "owner"); await page.selectOption("#device", "casque");
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
check("gate: decision refused before a full in-page play", !(await st()).decisions[X] && (await page.evaluate(() => window.__ecoute09a.refused.length)) >= 1);
async function listenFully(x) {
  const before = await page.evaluate((x) => ((window.__ecoute09a.api.state().listen.owner[x]) || {}).lastFullPlayEndedAt || "", x);
  await api("focus", x);
  await page.keyboard.press(" ");
  await page.waitForFunction(([x, before]) => { const l = window.__ecoute09a.api.state().listen.owner[x]; return l && l.lastFullPlayEndedAt && l.lastFullPlayEndedAt !== before && document.querySelector(`[data-psha="${x}"]`).getAttribute("aria-pressed") === "false"; }, [x, before], { timeout: (D.files[x].durationS + 15) * 1000 });
}
await listenFully(X);
check("gate: bytes re-hashed in the page before playing", (await page.evaluate(() => window.__ecoute09a.hashChecks)).some((h) => h.sha256 === X && h.ok));
check("gate: playback ending never creates a decision", !(await st()).decisions[X]);
await sleep(1700);
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", repeat: true, bubbles: true })));
check("gate: held key (e.repeat) ignored", !(await st()).decisions[X]);
await listenFully(Y);
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
check("gate: an earlier full play (card left and re-entered) does not unlock a decision", !(await st()).decisions[X]);
await listenFully(X); await sleep(1700); await page.keyboard.press("a");
const dx = ((await st()).decisions[X] || {}).owner;
check("gate: decision accepted after a full play while current (owner slot, coverage, lastFullPlayEndedAt <= at)", dx && dx.decision === "accepter" && dx.role === "owner" && dx.coverage >= 0.95 && dx.lastFullPlayCoverage >= 0.95 && dx.lastFullPlayEndedAt <= dx.at && dx.imported === false, dx);
const dl = page.waitForEvent("download");
await page.click("#export-json");
const exportPath = path.join(args.out, `${engine}-critique-export.json`);
await (await dl).saveAs(exportPath);
const ex = JSON.parse(fs.readFileSync(exportPath, "utf8"));
const row = ex.files.find((f) => f.sha256 === X);
check("critique export carries the 09-A schema and row fields", ex.schema === "teka-v2-listening-09a-decisions/1" && row && row.decision === "accepter" && row.roleSlot === "owner" && row.stampedAtDecision === true && row.lastFullPlayEndedAt && ex.acceptanceStateSha256 === D.acceptanceStateSha256, { schema: ex.schema, rows: ex.files.length });
let pyOut = null;
try {
  pyOut = JSON.parse(execFileSync("python3", ["-I", "-c", `import json,sys; sys.path.insert(0, sys.argv[1]); from teka_audio import playback as P
d = json.load(open(sys.argv[2])); r = [x for x in d["files"] if x["sha256"] == sys.argv[3]][0]
ok, why, ev = P.played(r, d.get("exportedAt"), schema=d["schema"]); print(json.dumps({"played": ok, "why": why}))`, path.join(repo, "tools/audio-prep"), exportPath, X]).toString());
} catch (e) { pyOut = { error: String(e).slice(0, 300) }; }
check("shared played() rule (tools/audio-prep/teka_audio/playback.py) reads the export row as played", pyOut && pyOut.played === true, pyOut);
await ctx.close();

// ---- corrections
const c2 = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const p2 = await c2.newPage(); watch(p2);
await p2.goto(new URL("corrections.html", url).href, { waitUntil: "load" });
const C = await p2.evaluate(() => window.CORRECTIONS_09A1);
const capi = (fn, ...a) => p2.evaluate(([fn, a]) => window.__corrections09a1.api[fn](...a), [fn, a]);
const opts = await p2.locator("#lesson-select option[value]:not([value=''])").count();
const shippingN = STATE.files.filter((f) => f.shipping).length;
check("corrections: every lesson listed, pilot first; every shipping file reportable", opts === C.lessons.length && C.lessons[0].pilot && C.lessons.findIndex((l) => !l.pilot) === C.lessons.filter((l) => l.pilot).length && Object.keys(C.files).length === shippingN, { lessons: opts, pilot: C.lessons.filter((l) => l.pilot).length, files: Object.keys(C.files).length, shipping: shippingN });
const first = p2.locator("#lesson .corr-file").first();
const fsha = await first.getAttribute("data-sha"), fref = await first.getAttribute("data-ref");
const fileTxt = await first.textContent();
check("corrections: file shows ref mediaId@version, sha256 short, text and state in French", /@\d+/.test(fileTxt) && fileTxt.includes(fsha.slice(0, 12)) && fileTxt.includes(C.files[fsha].text) && fileTxt.includes(C.files[fsha].stateFr));
await first.locator("[data-report-open]").click();
await first.locator("select[name=category]").selectOption("prononciation");
await first.locator("textarea[name=comment]").fill("test automatique : prononciation");
await first.locator("button[type=submit]").click();
check("corrections: no report without a listener name", (await capi("state")).reports.length === 0 && /votre nom/.test(await first.locator(".gate").textContent()));
await p2.fill("#listener", "Testeur automatique");
await first.locator("input[name=atSeconds]").fill("1.2");
await first.locator("button[type=submit]").click();
let cs = await capi("state");
const plays = await p2.evaluate(() => window.__corrections09a1.plays.length);
check("corrections: report recorded WITHOUT any playback", cs.reports.length === 1 && plays === 0 && cs.reports[0].sha256 === fsha && cs.reports[0].ref === fref && cs.reports[0].status === "open" && cs.reports[0].atSeconds === 1.2 && cs.reports[0].category === "prononciation", cs.reports[0]);
// a HUMAN_ACCEPTED file can still be reported
const ha = Object.keys(C.files).find((s) => C.files[s].state === "HUMAN_ACCEPTED");
const haLesson = C.lessons.find((l) => l.activities.some((a) => a.files.some((f) => f.sha256 === ha)));
await capi("openLesson", haLesson.slot, ha);
const hb = p2.locator(`#lesson .corr-file[data-sha="${ha}"]`).first();
await hb.locator("[data-report-open]").click();
await hb.locator("select[name=category]").selectOption("volume_ou_coupure");
await hb.locator("button[type=submit]").click();
cs = await capi("state");
check("corrections: a HUMAN_ACCEPTED file can still be reported", cs.reports.length === 2 && cs.reports[1].sha256 === ha && cs.reports[1].stateAtReport === "HUMAN_ACCEPTED", { ha: ha && ha.slice(0, 12) });
// optional playback: exact bytes only
await hb.locator("[data-play-sha]").click();
await p2.waitForFunction((s) => window.__corrections09a1.hashChecks.some((h) => h.sha256 === s), ha, { timeout: 15000 });
check("corrections: optional playback re-hashes the bytes (served from the original file through the allowlist)", (await p2.evaluate(() => window.__corrections09a1.hashChecks)).every((h) => h.ok));
await p2.evaluate(() => document.querySelectorAll("audio").forEach((a) => a.pause()));
// withdraw keeps history
await p2.locator(`#rep-table tr[data-report^="${fsha}"] [data-withdraw]`).click();
cs = await capi("state");
const wd = cs.reports.find((r) => r.sha256 === fsha);
check("corrections: withdraw keeps the report with status withdrawn (history kept)", cs.reports.length === 2 && wd.status === "withdrawn" && !!wd.withdrawnAt && (await p2.locator('#rep-table tr[data-status="withdrawn"]').count()) === 1 && (await p2.locator('#rep-table tr[data-status="open"]').count()) === 1);
await p2.reload({ waitUntil: "load" });
cs = await capi("state");
check("corrections: reports persist across a reload", cs.reports.length === 2 && cs.reports.filter((r) => r.status === "open").length === 1);
const dl2 = p2.waitForEvent("download");
await p2.click("#export-json");
const cpath = path.join(args.out, `${engine}-corrections-export.json`);
await (await dl2).saveAs(cpath);
const ce = JSON.parse(fs.readFileSync(cpath, "utf8"));
const keys = ["sha256", "ref", "lessonSlot", "category", "comment", "atSeconds", "reportedAt", "listener", "status"];
check("corrections export: schema teka-v2-audio-corrections/1 with the required fields", ce.schema === "teka-v2-audio-corrections/1" && ce.exportedAt && ce.listener === "Testeur automatique" && ce.pageBuild === C.build && ce.acceptanceStateSha256 === C.acceptanceStateSha256 && ce.reports.length === 2 && ce.reports.every((r) => keys.every((k) => k in r)), { reports: ce.reports.length });
let led = null;
try {
  const lo = path.join(args.out, `${engine}-ledger`);
  fs.rmSync(lo, { recursive: true, force: true });
  execFileSync("python3", ["-I", path.join(repo, "tools/audio-qa/scripts/corrections_09a1.py"), "import", cpath, "--out", lo, "--state", args.state]);
  const L = JSON.parse(fs.readFileSync(path.join(lo, "corrections-ledger.json"), "utf8")), P = JSON.parse(fs.readFileSync(path.join(lo, "correction-plan.json"), "utf8"));
  led = { schema: L.schema, reports: L.reports.length, open: L.reports.filter((r) => r.status === "open").length, plan: P.openReports, action: P.items[0] && P.items[0].suggestedAction };
} catch (e) { led = { error: String(e).slice(0, 300) }; }
check("corrections_09a1.py imports the page export (ledger 2 reports, 1 open, plan 1 targeted regeneration)", led && led.schema === "teka-v2-audio-corrections-ledger/1" && led.reports === 2 && led.open === 1 && led.plan === 1 && led.action === "targeted_regeneration", led);
const nf = await fetch(new URL("src-audio/" + "0".repeat(64) + ".wav", url));
check("server: a sha256 outside the allowlist is not served", nf.status === 404, nf.status);
await c2.close();

check("no console errors", errors.length === 0, errors.slice(0, 5));
check("no off-host request", offHost.length === 0, offHost.slice(0, 5));
await browser.close();
results.finishedAt = new Date().toISOString();
results.passed = results.checks.filter((c) => c.ok).length; results.failed = results.checks.filter((c) => !c.ok).length;
fs.writeFileSync(`${args.out}/${engine}-results.json`, JSON.stringify(results, null, 1));
console.log(`${engine}: ${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
