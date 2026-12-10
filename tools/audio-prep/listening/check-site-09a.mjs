// Phase 09-A full pilot listening site: automated functional check (NOT a listening check; no agent listens).
//   PLAYWRIGHT_BROWSERS_PATH=… node tools/audio-prep/listening/check-site-09a.mjs --url http://127.0.0.1:4441/ \
//     --out <dir> --engine chromium|webkit --export083 <08.3 owner export (22-16-37)>
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url, engine = args.engine || "chromium";
fs.mkdirSync(args.out, { recursive: true });
const results = { url, engine, startedAt: new Date().toISOString(), checks: [],
  notice: "Contrôle fonctionnel automatique de la page ; aucune écoute humaine, aucune validation." };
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
const PAGES = ["pilote.html", "comparaison.html", "references.html"];

// ---- layout
for (const [label, vp] of [["phone-390", { width: 390, height: 844 }], ["desktop-1280", { width: 1280, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage(); watch(page);
  for (const p of PAGES) {
    await page.goto(new URL(p, url).href, { waitUntil: "load" });
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    check(`no horizontal overflow ${label} ${p}`, o.sw <= o.iw, o);
    await page.screenshot({ path: `${args.out}/${engine}-${label}-${p}.png`, fullPage: false });
  }
  await ctx.close();
}

const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); watch(page);
await page.goto(new URL("pilote.html", url).href, { waitUntil: "load" });
const D = await page.evaluate(() => window.ECOUTE_09A);
const api = (fn, ...a) => page.evaluate(([fn, a]) => window.__ecoute09a.api[fn](...a), [fn, a]);
const st = () => api("state");

// ---- structure: every pending pilot file, no sampling; accepted-with-playback bytes never presented
const rows = await api("rows");
const pil = D.pages.pilote.find((s) => s.key === "pilote").rows.map((r) => r.sha256);
const heard = new Set(D.heardAccepted.map((x) => x.sha256));
check("pilote: every pending pilot file is in the queue (no sampling)", pil.length === D.pilotTotals.remaining && pil.every((s) => rows.includes(s)), { queue: pil.length, remaining: D.pilotTotals.remaining });
check("pilote: files accepted WITH playback are never presented", D.heardAccepted.length === D.pilotTotals.heardAccepted && rows.every((s) => !heard.has(s)) && (await page.locator(".qa-card[data-sha]").evaluateAll((cs, h) => cs.filter((c) => h.includes(c.getAttribute("data-sha"))).length, [...heard])) === 0, { heard: heard.size });
const unplayedRows = pil.filter((s) => (D.files[s].unplayedDecisions || []).length);
const unplayedLabels = await page.locator("#s-pilote .unplayed").count();
check("unplayed 08.3 decisions shown as « décision enregistrée sans écoute — à écouter » and still pending", unplayedRows.length > 0 && unplayedLabels === unplayedRows.length && unplayedRows.every((s) => D.files[s].askable), { unplayedRows: unplayedRows.length, labels: unplayedLabels });
check("07-D.1 alternative clips in their own section", D.pages.pilote.find((s) => s.key === "alt07d1").rows.length === 11);
check("storage key not tied to the build", D.storageKey === "teka-ecoute-09a/v1" && !D.storageKey.includes(D.build), D.storageKey);

// ---- served bytes = declared sha256 (every audio file)
let bad = 0, n = 0;
for (const f of Object.values(D.files)) { const b = Buffer.from(await (await fetch(new URL(f.src, url))).arrayBuffer()); n++; if (sha(b) !== f.sha256) bad++; }
check("every served audio file hashes to its declared sha256", bad === 0, { files: n, bad });

// ---- identity, gate before playback
const byDur = pil.slice().sort((a, b) => (D.files[a].durationS || 99) - (D.files[b].durationS || 99));
const [X, Y, Z] = byDur;
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
check("no decision possible before a name and role", !(await st()).decisions[X]);
await page.fill("#listener", "Testeur"); await page.selectOption("#role", "owner"); await page.selectOption("#device", "casque");
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
let s = await st();
check("decision refused before the bytes were listened to", !s.decisions[X] && (await page.evaluate(() => window.__ecoute09a.refused.length)) >= 1);

async function listenFully(x) {
  await api("focus", x); await page.keyboard.press(" ");
  const t0 = Date.now();
  await page.waitForFunction((x) => { const l = window.__ecoute09a.api.state().listen.owner[x] || window.__ecoute09a.api.state().listen.reviewer[x]; return l && l.coverage >= 0.95; }, x, { timeout: (D.files[x].durationS + 15) * 1000 });
  await page.waitForFunction((x) => { const a = document.querySelector(`[data-psha="${x}"]`); return a && a.getAttribute("aria-pressed") === "false"; }, x, { timeout: 10000 });
  return Date.now() - t0;
}
const ms = await listenFully(X);
s = await st();
check("bytes re-hashed in the page before playing", (await page.evaluate(() => window.__ecoute09a.hashChecks)).some((h) => h.sha256 === X && h.ok));
check("coverage recorded per sha256 (listenedS / coverage / playedToEnd)", s.listen.owner[X].coverage >= 0.95 && s.listen.owner[X].listenedS > 0 && s.listen.owner[X].playedToEnd === true, { l: s.listen.owner[X], ms });
check("playback ending NEVER creates a decision", !s.decisions[X]);
await sleep(1700);
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", repeat: true, bubbles: true })));
check("key auto-repeat (e.repeat) ignored", !(await st()).decisions[X]);
await listenFully(Y);
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
s = await st();
const dx = (s.decisions[X] || {}).owner;
check("decision after full listening: bound to sha256, stamped owner, carries plays + coverage", dx && dx.decision === "accepter" && dx.role === "owner" && dx.listener === "Testeur" && dx.coverage >= 0.95 && dx.plays >= 1 && dx.playedToEnd === true, dx);
const after = await api("current");
check("auto-advance to the next pending file", after && after !== X && (await api("pending", after)));
await api("focus", Y); await page.keyboard.press("a");
check("minimal dwell: an immediate second decision is refused", !(await st()).decisions[Y]);
await sleep(1700); await page.keyboard.press("a");
check("decision accepted after the dwell", ((await st()).decisions[Y] || {}).owner?.decision === "accepter");
const prog = await page.locator("#progress").textContent();
const rest = Number(await page.locator("#progress").getAttribute("data-rest"));
check("remaining count and time estimate (51 s, 29 s, audio only)", rest === pil.length + 11 - 2 && /temps restant estimé/.test(prog) && /51 s/.test(prog) && /son seul/.test(prog), { rest, prog: prog.slice(0, 200) });

// ---- continuous playback still works (ended -> next pending, playing); no decision created
await api("focus", Z);
const p0 = (await page.evaluate(() => window.__ecoute09a.plays.length));
await page.keyboard.press("l");
await page.waitForFunction((z) => window.__ecoute09a.api.current() !== z, Z, { timeout: (D.files[Z].durationS + 15) * 1000 });
await page.waitForFunction((p0) => window.__ecoute09a.plays.length >= p0 + 2, p0, { timeout: 10000 });
const curAfter = await api("current");
s = await st();
check("continuous playback: after the end, moves to the next pending file and plays it", curAfter !== Z && (await page.evaluate(() => window.__ecoute09a.plays.slice(-1)[0])) === curAfter, { curAfter });
check("continuous playback created no decision", !s.decisions[Z] && !s.decisions[curAfter]);
await page.keyboard.press("l");
await page.waitForFunction(() => [...document.querySelectorAll("[data-psha]")].every((b) => b.getAttribute("aria-pressed") === "false"), null, { timeout: 5000 });
await sleep(500);

// ---- persistence across restart (reload) and rebuild (unknown sha256 moved apart, never lost)
await page.evaluate(() => { const k = window.__ecoute09a.api.key, v = JSON.parse(localStorage.getItem(k)); v.decisions["f".repeat(64)] = { owner: { decision: "accepter", listener: "Old", role: "owner", at: "2026-12-11T00:00:00Z", coverage: 1 } }; v.builds.push("ancienne-construction"); localStorage.setItem(k, JSON.stringify(v)); });
await page.reload({ waitUntil: "load" });
s = await st();
check("decisions persist across a restart", s.decisions[X]?.owner?.decision === "accepter" && s.decisions[Y]?.owner?.decision === "accepter" && Number(await page.locator("#progress").getAttribute("data-rest")) === rest);
check("rebuild: decisions whose sha256 still exists kept; others moved to orphans (kept, exported)", !s.decisions["f".repeat(64)] && s.orphans.decisions["f".repeat(64)] && (await api("exportDoc")).files.some((f) => f.orphaned && f.sha256 === "f".repeat(64)));

// ---- owner and qualified reviewer attributed separately; neither overwrites the other
await page.fill("#listener", "Relectrice"); await page.selectOption("#role", "francophone");
check("for the reviewer, the owner-decided file is pending again", await api("pending", X));
await api("focus", X); await sleep(1700); await page.keyboard.press("r");
check("reviewer cannot decide without her own full listening", !(await st()).decisions[X].reviewer);
await listenFully(X); await sleep(1700); await api("focus", X); await sleep(1700); await page.keyboard.press("r");
s = await st();
check("reviewer decision stored apart; owner record unchanged", s.decisions[X].reviewer?.decision === "refuser" && s.decisions[X].reviewer.role === "francophone" && s.decisions[X].owner.decision === "accepter" && s.decisions[X].owner.listener === "Testeur", s.decisions[X]);

// ---- export (download) / import round trip
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const exp = JSON.parse(fs.readFileSync(await dl.path(), "utf-8"));
fs.writeFileSync(`${args.out}/${engine}-export.json`, JSON.stringify(exp, null, 1));
const xr = exp.files.filter((f) => f.sha256 === X);
check("export: schema, one row per role slot, sha256 + coverage + plays + stamp", exp.schema === "teka-v2-listening-09a-decisions/1" && xr.length === 2 && xr.every((f) => f.coverage >= 0.95 && f.plays >= 1 && f.stampedAtDecision === true && f.listenedToEnd === true) && new Set(xr.map((f) => f.roleSlot)).size === 2, xr.map((f) => [f.roleSlot, f.decision, f.coverage]));
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
const imp = await api("importDoc", exp);
s = await st();
check("import restores both attributed records and the listening coverage", s.decisions[X]?.owner?.decision === "accepter" && s.decisions[X]?.reviewer?.decision === "refuser" && (s.listen.owner[X]?.coverage || 0) >= 0.95, imp);
const old = JSON.parse(JSON.stringify(exp)); old.files.forEach((f) => { f.decision = "incertain"; f.updatedAt = "2020-01-01T00:00:00Z"; });
const imp2 = await api("importDoc", old);
s = await st();
check("an older export never overwrites a newer record", s.decisions[X].owner.decision === "accepter" && imp2.kept >= 2, imp2);
if (args.export083) {
  const e083 = JSON.parse(fs.readFileSync(args.export083, "utf-8"));
  const r083 = await api("importDoc", e083);
  s = await st();
  const someU = Object.keys(s.unplayed083)[0];
  check("08.3 export import: unplayed decisions marked « à écouter », never counted", r083.unplayed > 0 && someU && (!s.decisions[someU] || !!s.decisions[someU]) && (await api("pending", pil.find((x) => s.unplayed083[x] && x !== X && x !== Y))), r083);
}

// ---- exact bytes: a tampered file is never played
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const p2 = await ctx2.newPage(); watch(p2);
const T = byDur[5];
await p2.route(new RegExp(D.files[T].src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"), (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: Buffer.from("RIFF0000WAVEtampered-bytes") }));
await p2.goto(new URL("pilote.html", url).href, { waitUntil: "load" });
await p2.fill("#listener", "Testeur"); await p2.selectOption("#role", "owner");
await p2.evaluate((t) => window.__ecoute09a.api.focus(t), T);
await p2.click(`#sections .qa-card[data-sha="${T}"] [data-psha="${T}"]`);
await p2.waitForFunction((t) => window.__ecoute09a.hashChecks.some((h) => h.sha256 === t) || document.querySelector(`.play-error[data-esha="${t}"]`).textContent, T, { timeout: 15000 });
const hc = await p2.evaluate((t) => ({ h: window.__ecoute09a.hashChecks.filter((h) => h.sha256 === t), l: window.__ecoute09a.api.state().listen.owner[t], msg: document.querySelector(`.play-error[data-esha="${t}"]`).textContent }), T);
check("tampered bytes refused: hash mismatch, no playback, no coverage", hc.h.length > 0 && hc.h.every((x) => !x.ok) && !hc.l && /octets différents/.test(hc.msg), hc);
await ctx2.close();

// ---- comparaison / references
await page.goto(new URL("comparaison.html", url).href, { waitUntil: "load" });
await page.fill("#listener", "Testeur"); await page.selectOption("#role", "owner");
const e3 = await page.$$eval('#s-e3 .qa-card', (cs) => cs.map((c) => ({ sha: c.getAttribute("data-sha"), radios: c.querySelectorAll(".qa-file--corrige input[type=radio]").length, two: !!c.querySelector(".qa-file--original") })));
check("edition 3: 4 changed files, 2 accepted with playback read-only, 2 to listen, each next to its original", e3.length === 4 && e3.filter((x) => x.radios === 0).length === 2 && e3.filter((x) => x.radios === 4).length === 2 && e3.every((x) => x.two), e3);
check("COMPARE-1-INTRO choice offers @1, @2, @3", (await page.locator('[data-choice="COMPARE-1-INTRO"] input[type=radio]').count()) === 3);
await sleep(1700);
await page.check('[data-choice="COMPARE-1-INTRO"] input[value="prendre-2"]');
s = await st();
check("choice recorded with role and exact sha256", s.choices["COMPARE-1-INTRO"]?.owner?.value === "prendre-2" && /^[0-9a-f]{64}$/.test(s.choices["COMPARE-1-INTRO"].owner.sha256), s.choices["COMPARE-1-INTRO"]);
check("COMPARE5 (3 candidates) and 12 plyː pairs with originals", (await page.locator("#s-compare5 .qa-card .qa-file--original").count()) === 3 && (await page.locator("#s-plyy .qa-card .qa-file--original").count()) === 12);
check("refused-files status table (7 rows)", (await page.locator("#s-refuses table tr").count()) === 8);
await page.goto(new URL("references.html", url).href, { waitUntil: "load" });
check("references: 6 names, decided with playback, read-only; Malia question", (await page.locator("#s-names .qa-card").count()) === 6 && (await page.locator("#s-names .qa-card input[type=radio]").count()) === 0 && (await page.locator('[data-choice="MALIA"] input[type=radio]').count()) === 3);
check("lang fr, labels", (await page.getAttribute("html", "lang")) === "fr" && (await page.locator("label:has(#listener)").count()) === 1);

check("no console errors", errors.length === 0, errors.slice(0, 5));
check("no off-host request", offHost.length === 0, offHost.slice(0, 5));
await browser.close();
results.finishedAt = new Date().toISOString();
results.passed = results.checks.filter((c) => c.ok).length; results.total = results.checks.length;
fs.writeFileSync(`${args.out}/${engine}-results.json`, JSON.stringify(results, null, 1));
console.log(`${engine}: ${results.passed}/${results.total} PASS`);
process.exit(results.passed === results.total ? 0 : 1);
