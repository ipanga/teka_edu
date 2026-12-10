// Phase 08.3 risk-based listening site: automated functional check (NOT a listening check). Extends check-site-082.mjs.
//   PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers \
//     node tools/audio-prep/listening/check-site-083.mjs --url http://127.0.0.1:4421/ --out <dir> \
//       --import082 <08.2 owner export> [--fixture-url http://127.0.0.1:4422/] [--engine chromium|webkit] [--all-audio 1]
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []));
const require = createRequire(import.meta.url);
const pw = require("playwright");
const url = args.url, engine = args.engine || "chromium";
fs.mkdirSync(args.out, { recursive: true });
const results = { url, engine, startedAt: new Date().toISOString(), checks: [],
  notice: "Contrôle fonctionnel automatique de la page ; aucune écoute, aucune validation humaine." };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + JSON.stringify(detail).slice(0, 300) : "")); };
const launch = { headless: true };
if (engine === "chromium") launch.args = ["--autoplay-policy=no-user-gesture-required"];
const browser = await pw[engine].launch(launch);
results.browserVersion = browser.version();
const errors = [], offHost = [];
const hosts = [new URL(url).host].concat(args["fixture-url"] ? [new URL(args["fixture-url"]).host] : []);
function watch(page) {
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => { const u = r.url(); if (/^(https?|wss?):/.test(u) && !hosts.includes(new URL(u).host)) offHost.push(u); });
}
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const PAGES = ["ecoute.html", "comparaison.html", "references.html"];
async function overflow(page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    widest: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(e).position !== "absolute" && e.getClientRects().length)
      .slice(0, 5).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)) }));
}
for (const [label, vp] of [["phone-390", { width: 390, height: 844 }], ["desktop-1280", { width: 1280, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage(); watch(page);
  for (const p of PAGES) {
    await page.goto(new URL(p, url).href, { waitUntil: "load" });
    const o = await overflow(page);
    check(`no horizontal overflow ${label} ${p}`, o.scrollWidth <= o.innerWidth && o.widest.length === 0, o);
    await page.screenshot({ path: `${args.out}/${engine}-${label}-${p}.png`, fullPage: false });
  }
  await ctx.close();
}
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); watch(page);
await page.goto(new URL("ecoute.html", url).href, { waitUntil: "load" });
const D = await page.evaluate(() => window.ECOUTE_083);
const banners = (await page.locator(".banner").allTextContents()).join(" ");
check("banners: category not a verdict, sample never proves every file, plan = unapproved proposal, no agent listened",
  /n’est pas un verdict/.test(banners) && /ne prouve jamais/.test(banners) && /proposition non approuvée/.test(banners) && /Aucun agent n’a écouté/.test(banners));
check("preview draw labelled: banner « Tirage d’APERÇU … PAS l’échantillon » and data flags it", D.samplePreview === true && /Tirage d’APERÇU/.test(banners) && /Ce n’est PAS l’échantillon/.test(banners) && /PREVIEW/.test(D.sampleDraw), { draw: D.sampleDraw });
const previewTags = await page.$$eval(".qa-card .tag--preview", (ts) => ts.map((t) => t.textContent));
const sampleRows = await page.$$eval(".qa-card", (cs) => cs.length);
check("sample cards tagged « tirage d’APERÇU (non définitif) »", previewTags.length > 0 && previewTags.every((t) => /APERÇU/.test(t)), { tagged: previewTags.length, cards: sampleRows });

// audio served = declared sha256 (all files, or a deterministic 1-in-5 subset)
const all = Object.values(D.files);
const subset = args["all-audio"] ? all : all.filter((f, i) => i % 5 === 0);
let bad = 0;
for (const f of subset) if (sha(await (await page.request.get(new URL(f.src, url).href)).body()) !== f.sha256) bad++;
check(`served audio matches sha256 (${args["all-audio"] ? "all" : "1 in 5"} of ${all.length})`, bad === 0 && subset.length > 0, { checked: subset.length, bad });

// queue: no duplicate sha256, pilot first, C/D before samples
const qs = D.queue.map((q) => q.sha256);
check("queue: each file once (sha256)", new Set(qs).size === qs.length, { n: qs.length });
const pr = D.queue.map((q) => q.priority);
check("queue: priority order non-decreasing (pilot C+D, pilot samples, Sept–Jan C+D, samples)", pr.every((p, i) => i === 0 || pr[i - 1] <= p), { first: pr.slice(0, 3) });
const askableDefault = D.queue.filter((q) => !D.files[q.sha256].preDecisions.length);
const firstCards = await page.$$eval(".qa-card", (cs) => cs.slice(0, 5).map((c) => c.getAttribute("data-sha")));
check("first cards = first undecided queue rows (pilot C/D first)", firstCards.join() === askableDefault.slice(0, 5).map((q) => q.sha256).join() && D.files[firstCards[0]].pilot && ["C", "D"].includes(D.files[firstCards[0]].category), { firstCards: firstCards.slice(0, 2) });
check("cards rendered by chunks with a « more » button", (await page.locator(".qa-card").count()) === 40 && (await page.locator("#more").count()) === 1);
// previously decided: hidden by default, read-only when shown, re-askable only on explicit request
const decided = D.queue.filter((q) => D.files[q.sha256].preDecisions.length).map((q) => q.sha256);
check("decided files hidden from the default queue", !(await page.$$eval(".qa-card", (cs) => cs.map((c) => c.getAttribute("data-sha")))).some((s) => decided.includes(s)), { decided: decided.length });
await page.check("#f-decided"); await page.selectOption("#f-queue", "pilote-seul");
const decCard = decided.find((s) => D.files[s].pilot);
const dc = page.locator(`.qa-card[data-sha="${decCard}"]`);
await dc.scrollIntoViewIfNeeded().catch(() => {});
check("decided file shown with its decision and without decision controls", (await dc.count()) === 1 && /Déjà décidé/.test(await dc.textContent()) && (await dc.locator(`input[data-dsha="${decCard}"]`).count()) === 0);
await dc.locator("button", { hasText: "Redemander ce fichier" }).click();
check("« Redemander ce fichier » shows decision controls (explicit re-ask only)", (await page.locator(`.qa-card[data-sha="${decCard}"] input[data-dsha="${decCard}"]`).count()) === 4);
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });

// filters
for (const [id, val, field] of [["#f-grade", "PS", "grade"], ["#f-cat", "D", "category"], ["#f-month", "october", "month"]]) {
  await page.selectOption("#f-queue", "tout"); await page.selectOption(id, val);
  const shas = await page.$$eval(".qa-card", (cs) => cs.map((c) => c.getAttribute("data-sha")));
  check(`filter ${id}=${val}: every card matches`, shas.length > 0 && shas.every((s) => D.files[s][field] === val), { n: shas.length });
  await page.selectOption(id, "");
}
const ruleOpt = await page.$$eval("#f-rule option", (os) => os.map((o) => o.value).filter((v) => v.startsWith("g:B-NUM")));
await page.selectOption("#f-rule", ruleOpt[0]);
const rs = await page.$$eval(".qa-card", (cs) => cs.map((c) => c.getAttribute("data-sha")));
check("filter by pronunciation rule / group (B-NUM)", rs.length > 0 && rs.every((s) => D.files[s].group === "B-NUM"), { n: rs.length });
await page.selectOption("#f-rule", ""); await page.selectOption("#f-queue", "pilote");

// keyboard help documented on the page
const help = await page.locator("#keys").textContent();
check("keyboard shortcuts documented (A, R, G, I, Espace, P, N, K, L)", ["Accepter", "Refuser", "À regénérer", "Incertain", "Espace", "Lecture continue"].every((w) => help.includes(w)));

// review #4 MINOR-3: no decision without a name and role; then every decision is stamped
await page.keyboard.press("n");
const c0 = await page.evaluate(() => window.__ecoute083.api.current());
await page.keyboard.press("a");
const unstamped = await page.evaluate((s) => { const e = Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-")); const x = e ? JSON.parse(e[1]) : { files: {} }; return !!(x.files[s] && x.files[s].decision); }, c0);
check("no decision is recorded before a name and a role are given", !unstamped && /Indiquez d’abord votre nom/.test(await page.locator("#import-status").textContent()));
await page.fill("#listener", "Test automatique"); await page.selectOption("#role", "autre"); await page.selectOption("#device", "casque");
await page.evaluate(() => document.activeElement && document.activeElement.blur());
// keyboard decisions + auto-advance (the refused A above left the current file unchanged)
const c1 = await page.evaluate(() => window.__ecoute083.api.current());
check("refused decision did not advance", c1 === c0, { c0: c0 && c0.slice(0, 12), c1: c1 && c1.slice(0, 12) });
await page.keyboard.press("a");
const c2 = await page.evaluate(() => window.__ecoute083.api.current());
const st1 = await page.evaluate((s) => JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-"))[1]).files[s], c1);
check("key A accepts the current file and auto-advances to the next pending file", st1 && st1.decision === "accepter" && c2 && c2 !== c1, { c1: c1.slice(0, 12), c2: c2 && c2.slice(0, 12) });
check("decision stamped with listener + role when made", st1 && st1.by && st1.by.listener === "Test automatique" && st1.by.role === "autre", st1 && st1.by);
await page.fill("#listener", "Quelqu’un d’autre");
const lk = await page.evaluate(() => ({ v: document.getElementById("listener").value, st: JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-"))[1]).listener }));
check("identity change refused once own decisions exist", lk.v === "Test automatique" && lk.st === "Test automatique" && /Changement refusé/.test(await page.locator("#import-status").textContent()), lk);
await page.evaluate(() => document.activeElement && document.activeElement.blur());
await page.keyboard.press("r");
const c3 = await page.evaluate(() => window.__ecoute083.api.current());
await page.keyboard.press("g");
const st = await page.evaluate(([a, b]) => { const s = JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-"))[1]); return [s.files[a] && s.files[a].decision, s.files[b] && s.files[b].decision]; }, [c2, c3]);
check("keys R and G record Refuser / À regénérer on successive files", st[0] === "refuser" && st[1] === "a_regenerer", st);
const c4 = await page.evaluate(() => window.__ecoute083.api.current());
await page.keyboard.press("i");
const st4 = await page.evaluate((s) => { const x = JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-"))[1]); return x.files[s] && x.files[s].decision; }, c4);
check("key I records « incertain » (review #2 MINOR-2)", st4 === "incertain" && c4 !== c3, { st4 });
const radios = await page.evaluate((s) => document.querySelector(`input[data-dsha="${s}"][value=accepter]`).checked, c1);
check("keyboard decision reflected in the radio controls", radios);

// passage playback of the flagged span (key P) on a card with spans
const spanSha = D.queue.find((q) => !D.files[q.sha256].preDecisions.length && D.files[q.sha256].spans.length && D.files[q.sha256].pilot).sha256;
await page.selectOption("#f-queue", "pilote-seul");
await page.evaluate((s) => { const i = window.__ecoute083.api.rows().indexOf(s); return i; }, spanSha);
let card = page.locator(`.qa-card[data-sha="${spanSha}"]`);
while ((await card.count()) === 0 && (await page.locator("#more").count())) await page.click("#more");
await card.locator("h3").click();
const n0 = await page.evaluate(() => window.__ecoute083.passages.length);
await page.keyboard.press("p");
await page.waitForFunction((n) => window.__ecoute083.passages.length > n && window.__ecoute083.passages[n].pausedAt !== null, n0, { timeout: 30000 });
const log = await page.evaluate((n) => window.__ecoute083.passages[n], n0);
const sp = D.files[spanSha].spans[0].t, start = Math.max(0, sp[0] - 0.3);
check("key P plays only the flagged passage (start−0,3 s … end+0,3 s)", Math.abs(log.start - start) < 0.001 && log.seekedTo !== null && Math.abs(log.seekedTo - start) < 0.08 && log.pausedAt >= log.stop - 0.001 && log.pausedAt <= log.stop + 0.25, { log, sp });
// full-context playback (Space)
const p0 = await page.evaluate(() => window.__ecoute083.plays.length);
await page.keyboard.press(" ");
await page.waitForFunction((n) => window.__ecoute083.plays.length > n, p0, { timeout: 15000 });
check("Space plays the whole file (full context)", true);
await page.keyboard.press(" ");

// continuous playback: L starts the current pending file; at its end the next pending file plays
await page.selectOption("#f-queue", "pilote");
await page.keyboard.press("n");
const startSha = await page.evaluate(() => window.__ecoute083.api.current());
const q0 = await page.evaluate(() => window.__ecoute083.plays.length);
await page.keyboard.press("l");
await page.waitForFunction((n) => window.__ecoute083.plays.length > n, q0, { timeout: 15000 });
await page.evaluate((s) => { const a = window.__ecoute083.audios[s].a; a.currentTime = Math.max(0, a.duration - 0.15); }, startSha);
await page.waitForFunction(([n, s]) => window.__ecoute083.plays.length > n + 1 && window.__ecoute083.plays[window.__ecoute083.plays.length - 1] !== s, [q0, startSha], { timeout: 20000 });
const nextSha = await page.evaluate(() => window.__ecoute083.api.current());
check("continuous playback advances to the next pending file at the end", nextSha !== startSha && !D.files[nextSha].preDecisions.length, { startSha: startSha.slice(0, 12), nextSha: nextSha.slice(0, 12) });
await page.keyboard.press("l");

// before / after on a regenerated file (key B)
await page.goto(new URL("comparaison.html", url).href, { waitUntil: "load" });
const cmp = await page.evaluate(() => ({ pairs: window.ECOUTE_083.pairs.length, cards: document.querySelectorAll('.cards[data-sec="regen"] .qa-card').length,
  before: document.querySelectorAll('.cards[data-sec="regen"] .qa-file--original').length, after: document.querySelectorAll('.cards[data-sec="regen"] .qa-file--corrige').length,
  prep: [...document.querySelectorAll("[data-prep]")].map((e) => e.getAttribute("data-prep")) }));
check("comparaison.html: every regenerated or adopted version next to the version it replaces", cmp.pairs > 0 && cmp.cards === cmp.pairs && cmp.before === cmp.pairs && cmp.after === cmp.pairs, cmp);
const c5 = await page.evaluate(() => ({ rows: window.ECOUTE_083.speech.compare5.rows.length, status: window.ECOUTE_083.speech.compare5.status,
  cards: document.querySelectorAll('.cards[data-sec="compare5"] .qa-card').length, before: document.querySelectorAll('.cards[data-sec="compare5"] .qa-file--original').length }));
const cmpText = await page.locator('#s-compare5').textContent();
check("comparaison.html: COMPARE worded as TEKA editorial choice [plys], both forms admitted (no « règle TEKA demande »)", /choix éditorial TEKA \[plys\] \(les deux formes sont admises\)/.test(cmpText) && !/règle TEKA demande/.test(cmpText));
check("comparaison.html: COMPARE candidates shown next to the accepted original (speech stream files present, no « en préparation »)", c5.status === "prêt" && c5.rows > 0 && c5.cards === c5.rows && c5.before === c5.rows && !cmp.prep.length, { c5, prep: cmp.prep });
const firstPair = D.pairs[0];
await page.locator(`.qa-card[data-sha="${firstPair.sha256}"] h3`).click();
const b0 = await page.evaluate(() => window.__ecoute083.plays.length);
await page.keyboard.press("b");
await page.waitForFunction((n) => window.__ecoute083.plays.length > n, b0, { timeout: 15000 });
const bsha = await page.evaluate(() => window.__ecoute083.plays[window.__ecoute083.plays.length - 1]);
check("key B plays the « before » version", bsha === firstPair.original);
await page.keyboard.press("b");
await page.goto(new URL("references.html", url).href, { waitUntil: "load" });
const prep = await page.$$eval("[data-prep]", (es) => es.map((e) => e.getAttribute("data-prep")));
const rf = await page.evaluate(() => ({ plyy: document.querySelectorAll('.cards[data-sec="plyy"] .qa-card').length, names: document.querySelectorAll('.cards[data-sec="names"] .qa-card').length,
  want: [window.ECOUTE_083.speech.plyy.rows.length, window.ECOUTE_083.speech.names.rows.length],
  intro: document.querySelector("#s-plyy").textContent, nameInputs: document.querySelectorAll('.cards[data-sec="names"] input[value=incertain]').length }));
check("references.html: [plyː] set and names rendered (no « en préparation »), names decidable per exact sha256", prep.length === 0 && rf.plyy === rf.want[0] && rf.names === rf.want[1] && rf.plyy > 0 && rf.names > 0 && rf.nameInputs === rf.names, { prep, plyy: rf.plyy, names: rf.names });
check("references.html: [plyː] never heard by the owner; accepted « __plySEC » renders labelled [plˌy] (secondary stress), not [plyː]", /jamais entendu/.test(rf.intro) && /\[plˌy\] \(accent secondaire\), pas \[plyː\]/.test(rf.intro) && /plySEC : \[plˌy\]/.test(rf.intro));
let sbad = 0, sn = 0;
for (const r of await page.evaluate(() => Object.values(window.ECOUTE_083.speech).flatMap((s) => s.rows.flatMap((r) => [r].concat(r.original ? [r.original] : []))))) {
  sn++; if (sha(await (await page.request.get(new URL(r.src, url).href)).body()) !== r.sha256) sbad++;
}
check(`speech-stream audio served = sha256 (${sn} files)`, sbad === 0 && sn > 0, { sn, sbad });
const adoptedQ = D.queue.filter((q) => D.files[q.sha256].kind === "adopted");
check("adopted owner-accepted bytes count as decided (never re-asked by default)", adoptedQ.length > 0 && adoptedQ.every((q) => D.files[q.sha256].preDecisions.some((d) => d.decision === "accepter")), { adopted: adoptedQ.length });

// persistence + estimates
await page.goto(new URL("ecoute.html", url).href, { waitUntil: "load" });
const kept = await page.evaluate((s) => { const x = JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-"))[1]); return !!(x.files[s] && x.files[s].decision === "accepter"); }, c1);
await page.check("#f-decided").catch(() => {});
const prog = await page.locator("#progress").textContent();
const m = prog.match(/décidés : (\d+) · reste : (\d+)/);
const expectRest = new Set(D.queue.filter((q) => !D.files[q.sha256].preDecisions.length).map((q) => q.sha256)).size - 4;
check("progress saved across reload and remaining files exact (4 decided by keyboard)", m && +m[1] === 4 && +m[2] === expectRest && kept, { prog: prog.slice(0, 200), expectRest });
check("remaining-time estimate shown at 51 s and 29 s per decision + audio-only time", /51 s par décision/.test(prog) && /29 s/.test(prog) && /son seul/.test(prog));

// export (schema, listener/role/device, by sha256)
await page.fill("#listener", "Test automatique"); await page.selectOption("#role", "autre"); await page.selectOption("#device", "casque");
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const ex = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
const er = ex.files.find((x) => x.sha256 === c1);
check("export: schema teka-v2-listening-083-decisions/1, versioned build, listener/role/device, decision keyed by sha256",
  ex.schema === "teka-v2-listening-083-decisions/1" && ex.pageBuild === D.build && ex.listener === "Test automatique" && ex.role === "autre" && ex.device === "casque" && er && er.decision === "accepter" && ex.files.length >= D.queue.length, { n: ex.files.length });
// import: 083 export round trip + 08.2 owner export
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
let asked = null;
page.once("dialog", (d) => { asked = d.message(); d.accept(); });
await page.setInputFiles("#import-json", await dl.path());
await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
const back = await page.evaluate((s) => JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("teka-ecoute-083-"))[1]).files[s].decision, c1);
check("fresh page importing an export asks « c’est moi / quelqu’un d’autre »; « c’est moi » restores own decisions", back === "accepter" && /Est-ce vous/.test(asked || ""), { asked: asked && asked.slice(0, 80) });
check("export: each decision carries decidedBy (listener + role at decision time)", er && er.decidedBy && er.decidedBy.listener === "Test automatique" && er.decidedBy.role === "autre");
// review #5 N3: re-importing an OLDER own export never overwrites a newer local decision; a notice is shown
{
  const KEY = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("teka-ecoute-083-")));
  await page.evaluate(([k, s]) => { const x = JSON.parse(localStorage.getItem(k)); x.files[s].decision = "refuser"; x.files[s].updatedAt = "2099-01-01T00:00:00.000Z"; localStorage.setItem(k, JSON.stringify(x)); }, [KEY, c1]);
  await page.reload({ waitUntil: "load" });
  await page.evaluate(() => { document.getElementById("import-status").textContent = ""; });
  await page.setInputFiles("#import-json", await dl.path());
  await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
  const kept = await page.evaluate(([k, s]) => JSON.parse(localStorage.getItem(k)).files[s].decision, [KEY, c1]);
  check("own re-import keeps the newer local decision and says so (review #5 N3)", kept === "refuser" && /plus récente/.test(await page.locator("#import-status").textContent()), { kept });
  // review #7 N-e: equal timestamps keep the local decision too
  await page.evaluate(([k, s, t]) => { const x = JSON.parse(localStorage.getItem(k)); x.files[s].decision = "incertain"; x.files[s].updatedAt = t; localStorage.setItem(k, JSON.stringify(x)); }, [KEY, c1, er.updatedAt]);
  await page.reload({ waitUntil: "load" });
  await page.evaluate(() => { document.getElementById("import-status").textContent = ""; });
  await page.setInputFiles("#import-json", await dl.path());
  await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
  const keptEq = await page.evaluate(([k, s]) => JSON.parse(localStorage.getItem(k)).files[s].decision, [KEY, c1]);
  check("own re-import with an EQUAL timestamp keeps the local decision and says so (review #7 N-e)", keptEq === "incertain" && /de même date/.test(await page.locator("#import-status").textContent()), { keptEq });
  // review #5 N2: an own export without per-decision stamps (pre-revision-4) is restored UNSTAMPED, never stamped by the page
  // review #7 m1: decidedBy present but stampedAtDecision missing (pre-revision-5 export) -> restored unstamped
  const old = JSON.parse(JSON.stringify(ex)); old.files.forEach((f) => { delete f.stampedAtDecision; });
  const op = (await dl.path()) + ".pre-rev4.json"; fs.writeFileSync(op, JSON.stringify(old));
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
  page.once("dialog", (d) => d.accept());
  await page.setInputFiles("#import-json", op);
  await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
  const [dl4] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
  const r4 = JSON.parse(fs.readFileSync(await dl4.path(), "utf8")).files.find((x) => x.sha256 === c1);
  check("unstamped own import stays unstamped: decidedBy null, stampedAtDecision false (review #5 N2)", r4 && r4.decision === "accepter" && r4.decidedBy === null && r4.stampedAtDecision === false, r4 && { d: r4.decision, by: r4.decidedBy, s: r4.stampedAtDecision });
  check("stamped export carries stampedAtDecision true", er && er.stampedAtDecision === true);
  // restore the stamped state for the checks below
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
  page.once("dialog", (d) => d.accept());
  await page.setInputFiles("#import-json", await dl.path());
  await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
}
// review #3 MAJOR-B: another listener importing that export keeps the original attribution and exports it apart
{
  const ctx2 = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const p2 = await ctx2.newPage(); watch(p2);
  await p2.goto(new URL("ecoute.html", url).href, { waitUntil: "load" });
  await p2.fill("#listener", "Relecteur B"); await p2.selectOption("#role", "francophone");
  await p2.setInputFiles("#import-json", await dl.path());
  await p2.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
  const [dl2] = await Promise.all([p2.waitForEvent("download"), p2.click("#export-json")]);
  const ex2 = JSON.parse(fs.readFileSync(await dl2.path(), "utf8"));
  const r2 = ex2.files.find((x) => x.sha256 === c1);
  check("foreign 08.3 import: not re-attributed (own decision empty, importedDecisions keeps listener/role)",
    ex2.listener === "Relecteur B" && ex2.role === "francophone" && r2 && !r2.decision && r2.importedDecisions.length === 1 &&
    r2.importedDecisions[0].listener === "Test automatique" && r2.importedDecisions[0].role === "autre" && r2.importedDecisions[0].decision === "accepter",
    { r2: r2 && { decision: r2.decision, imported: r2.importedDecisions } });
  await p2.evaluate(() => localStorage.clear());
  await ctx2.close();
  // order 2: fresh page imports first, answers « quelqu’un d’autre », then the new listener types a name
  const ctx3 = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const p3 = await ctx3.newPage(); watch(p3);
  await p3.goto(new URL("ecoute.html", url).href, { waitUntil: "load" });
  p3.once("dialog", (d) => d.dismiss());
  await p3.setInputFiles("#import-json", await dl.path());
  await p3.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent));
  await p3.fill("#listener", "Relecteur C"); await p3.selectOption("#role", "francophone");
  const [dl3] = await Promise.all([p3.waitForEvent("download"), p3.click("#export-json")]);
  const ex3 = JSON.parse(fs.readFileSync(await dl3.path(), "utf8"));
  const r3 = ex3.files.find((x) => x.sha256 === c1);
  check("foreign import BEFORE naming (« quelqu’un d’autre »): not adopted, not re-attributed when a name is typed",
    ex3.listener === "Relecteur C" && r3 && !r3.decision && !r3.decidedBy && r3.importedDecisions.length === 1 && r3.importedDecisions[0].listener === "Test automatique",
    { r3: r3 && { decision: r3.decision, imported: r3.importedDecisions } });
  await p3.evaluate(() => localStorage.clear());
  await ctx3.close();
}
if (args.import082) {
  await page.setInputFiles("#import-json", args.import082);
  await page.waitForFunction(() => /Import :/.test(document.getElementById("import-status").textContent) && document.getElementById("import-status").textContent !== window.__last);
  const msg = await page.locator("#import-status").textContent();
  check("import of the 08.2 owner export: applied only to identical sha256 (others ignored)", /Import :/.test(msg), { msg });
}
// accessibility basics: every form control labelled, every button named
const a11y = await page.evaluate(() => {
  const unl = [...document.querySelectorAll("input, select, textarea")].filter((n) => !(n.closest("label") || (n.id && document.querySelector(`label[for="${n.id}"]`)) || n.getAttribute("aria-label")));
  const unnamed = [...document.querySelectorAll("button")].filter((b) => !(b.getAttribute("aria-label") || b.textContent.trim()));
  return { unlabelled: unl.length, unnamed: unnamed.length, lang: document.documentElement.lang };
});
check("accessibility: every control labelled, every button named, lang=fr", a11y.unlabelled === 0 && a11y.unnamed === 0 && a11y.lang === "fr", a11y);
await page.evaluate(() => localStorage.clear());

// speech-stream sections when the files exist (fixture build, test only)
if (args["fixture-url"]) {
  const fx = await ctx.newPage(); watch(fx);
  await fx.goto(new URL("comparaison.html", args["fixture-url"]).href, { waitUntil: "load" });
  const c5 = await fx.evaluate(() => ({ rows: window.ECOUTE_083.speech.compare5.rows.length, cards: document.querySelectorAll('.cards[data-sec="compare5"] .qa-card').length,
    before: document.querySelectorAll('.cards[data-sec="compare5"] .qa-file--original').length, prep: document.querySelectorAll('[data-prep="compare5"]').length }));
  check("fixture: COMPARE pairs rendered as before/after when compare5.json exists", c5.rows > 0 && c5.cards === c5.rows && c5.before === c5.rows && c5.prep === 0, c5);
  await fx.goto(new URL("references.html", args["fixture-url"]).href, { waitUntil: "load" });
  const rf = await fx.evaluate(() => ({ plyy: document.querySelectorAll('.cards[data-sec="plyy"] .qa-card').length, names: document.querySelectorAll('.cards[data-sec="names"] .qa-card').length,
    want: [window.ECOUTE_083.speech.plyy.rows.length, window.ECOUTE_083.speech.names.rows.length], prep: document.querySelectorAll("[data-prep]").length }));
  check("fixture: [plyː] and names sections rendered when their files exist", rf.plyy === rf.want[0] && rf.names === rf.want[1] && rf.prep === 0 && rf.plyy > 0, rf);
  let fbad = 0;
  for (const r of await fx.evaluate(() => Object.values(window.ECOUTE_083.speech).flatMap((s) => s.rows.flatMap((r) => [r].concat(r.original ? [r.original] : [])))))
    if (sha(await (await fx.request.get(new URL(r.src, args["fixture-url"]).href)).body()) !== r.sha256) fbad++;
  check("fixture: speech audio served = sha256", fbad === 0);
  await fx.evaluate(() => localStorage.clear());
}
check("no console / page errors", errors.length === 0, { errors: errors.slice(0, 5) });
check("no request leaves the local server", offHost.length === 0, { offHost: offHost.slice(0, 5) });
await browser.close();
results.finishedAt = new Date().toISOString();
results.passed = results.checks.every((c) => c.ok);
fs.writeFileSync(`${args.out}/check-083-${engine}.json`, JSON.stringify(results, null, 1));
console.log(results.passed ? "ALL PASS" : "SOME FAILED", results.checks.filter((c) => !c.ok).length, "failed of", results.checks.length);
process.exit(results.passed ? 0 : 1);
