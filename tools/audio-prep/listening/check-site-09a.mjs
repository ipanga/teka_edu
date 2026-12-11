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
const [X, Y, Z, V] = byDur;
const W = pil.find((s) => D.files[s].durationS >= 2.5 && D.files[s].durationS <= 6 && ![X, Y, Z, V].includes(s));
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
check("no decision possible before a name and role", !(await st()).decisions[X]);
await page.fill("#listener", "Testeur"); await page.selectOption("#role", "owner"); await page.selectOption("#device", "casque");
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
let s = await st();
check("decision refused before the bytes were listened to", !s.decisions[X] && (await page.evaluate(() => window.__ecoute09a.refused.length)) >= 1);

async function listenFully(x, p = page) {
  // waits for a NEW full play pass of x by the CURRENT role slot (never an earlier pass or another role's)
  const before = await p.evaluate((x) => { const S = window.__ecoute09a.api.state(), sl = S.role === "francophone" ? "reviewer" : "owner"; return (S.listen[sl][x] || {}).lastFullPlayEndedAt || ""; }, x);
  await p.evaluate((x) => window.__ecoute09a.api.focus(x), x);
  await p.keyboard.press(" ");
  await p.waitForFunction(([x, before]) => { const S = window.__ecoute09a.api.state(), sl = S.role === "francophone" ? "reviewer" : "owner"; const l = S.listen[sl][x]; return l && l.lastFullPlayEndedAt && l.lastFullPlayEndedAt !== before && document.querySelector(`[data-psha="${x}"]`).getAttribute("aria-pressed") === "false"; }, [x, before], { timeout: (D.files[x].durationS + 15) * 1000 });
}
const lastEnded = async (x, sl = "owner") => (await st()).listen[sl][x]?.lastFullPlayEndedAt;
await listenFully(X);
s = await st();
check("bytes re-hashed in the page before playing", (await page.evaluate(() => window.__ecoute09a.hashChecks)).some((h) => h.sha256 === X && h.ok));
check("coverage recorded per sha256 (listenedS / coverage / playedToEnd / full play pass)", s.listen.owner[X].coverage >= 0.95 && s.listen.owner[X].listenedS > 0 && s.listen.owner[X].playedToEnd === true && s.listen.owner[X].lastFullPlayCoverage >= 0.95 && !!s.listen.owner[X].firstPlayAt, s.listen.owner[X]);
check("playback ending NEVER creates a decision", !s.decisions[X]);
await sleep(1700);
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", repeat: true, bubbles: true })));
check("key auto-repeat (e.repeat) ignored", !(await st()).decisions[X]);
// MAJOR-2: a full play from an earlier pass (card not current at the time) never unlocks a decision
await listenFully(Y);
await api("focus", X); await sleep(1700); await page.keyboard.press("a");
check("MAJOR-2: earlier full play (card left and re-entered) does not unlock a decision", !(await st()).decisions[X] && /maintenant, pendant que sa fiche est en cours/.test(await page.locator(`.gate[data-gsha="${X}"]`).first().textContent()));
await listenFully(X); await sleep(1700); await page.keyboard.press("a");
s = await st();
const dx = (s.decisions[X] || {}).owner;
check("decision after a full play while current: bound to sha256, stamped owner, plays + coverage + lastFullPlayEndedAt <= decision", dx && dx.decision === "accepter" && dx.role === "owner" && dx.listener === "Testeur" && dx.coverage >= 0.95 && dx.plays >= 1 && dx.lastFullPlayCoverage >= 0.95 && dx.lastFullPlayEndedAt <= dx.at && dx.firstPlayAt <= dx.lastFullPlayEndedAt && dx.imported === false && dx.burstFlag === false, dx);
const after = await api("current");
check("auto-advance to the next pending file", after && after !== X && (await api("pending", after)));
// dwell + burst flag: re-decide a longer file quickly (auto-advance off)
await page.uncheck("#auto-advance");
await listenFully(W); await sleep(1700); await page.keyboard.press("a");
await page.keyboard.press("r");
s = await st();
check("minimal dwell: an immediate second decision is refused", s.decisions[W]?.owner?.decision === "accepter");
await sleep(1700); await page.keyboard.press("r");
s = await st();
check("MAJOR-2: decision faster than the file duration after the previous one is flagged burstFlag (not silently accepted)", s.decisions[W]?.owner?.decision === "refuser" && s.decisions[W].owner.burstFlag === true && s.decisions[W].owner.decisionGapMs < D.files[W].durationS * 1000, s.decisions[W]?.owner);
await page.check("#auto-advance");
const prog = await page.locator("#progress").textContent();
const rest = Number(await page.locator("#progress").getAttribute("data-rest"));
check("remaining count and time estimate (51 s, 29 s, audio only)", rest === pil.length + 11 - 2 && /temps restant estimé/.test(prog) && /51 s/.test(prog) && /son seul/.test(prog), { rest, prog: prog.slice(0, 200) });

// ---- continuous playback: plays the current pending card, waits for the decision, then plays the next one
await api("focus", Z);
const p0 = await page.evaluate(() => window.__ecoute09a.plays.length);
await page.keyboard.press("l");
await page.waitForFunction((z) => !!window.__ecoute09a.api.state().listen.owner[z]?.lastFullPlayEndedAt, Z, { timeout: (D.files[Z].durationS + 15) * 1000 });
await sleep(400);
check("continuous playback: after the end of a pending card it stays there and creates no decision", (await api("current")) === Z && !(await st()).decisions[Z]);
await sleep(1500); await page.keyboard.press("a");
await page.waitForFunction((p0) => window.__ecoute09a.plays.length >= p0 + 2, p0, { timeout: 10000 });
const curAfter = await api("current");
s = await st();
check("continuous playback: the decision (after the in-page play) moves on and plays the next pending file", s.decisions[Z]?.owner?.decision === "accepter" && curAfter !== Z && (await page.evaluate(() => window.__ecoute09a.plays.slice(-1)[0])) === curAfter && !s.decisions[curAfter], { curAfter });
await page.keyboard.press("l");
await page.waitForFunction(() => [...document.querySelectorAll("[data-psha]")].every((b) => b.getAttribute("aria-pressed") === "false"), null, { timeout: 5000 });
await sleep(500);

// ---- NOTE-11: changing the name keeps the current card
await api("focus", V);
await page.fill("#listener", "Testeur"); await page.locator("#listener").press("Tab");
check("NOTE-11: a name change does not reset the current card", (await api("current")) === V);

// ---- persistence across restart (reload) and rebuild (unknown sha256 moved apart, never lost)
const restNow = Number(await page.locator("#progress").getAttribute("data-rest"));
await page.evaluate(() => { const k = window.__ecoute09a.api.key, v = JSON.parse(localStorage.getItem(k)); v.decisions["f".repeat(64)] = { owner: { decision: "accepter", listener: "Old", role: "owner", at: "2026-12-10T00:00:00Z", coverage: 1 } }; v.builds.push("ancienne-construction"); localStorage.setItem(k, JSON.stringify(v)); });
await page.reload({ waitUntil: "load" });
s = await st();
check("decisions persist across a restart", s.decisions[X]?.owner?.decision === "accepter" && s.decisions[W]?.owner?.decision === "refuser" && Number(await page.locator("#progress").getAttribute("data-rest")) === restNow);
check("rebuild: decisions whose sha256 still exists kept; others moved to orphans (kept, exported)", !s.decisions["f".repeat(64)] && s.orphans.decisions["f".repeat(64)] && (await api("exportDoc")).files.some((f) => f.orphaned && f.sha256 === "f".repeat(64)));
check("after a restart, a persisted full play never unlocks a new decision", await (async () => { await api("focus", Y); await sleep(1700); await page.keyboard.press("a"); return !(await st()).decisions[Y]; })());

// ---- owner and qualified reviewer attributed separately; neither overwrites the other
await page.fill("#listener", "Relectrice"); await page.selectOption("#role", "francophone");
check("for the reviewer, the owner-decided file is pending again", await api("pending", X));
await api("focus", X); await sleep(1700); await page.keyboard.press("r");
check("reviewer cannot decide without her own full listening", !(await st()).decisions[X].reviewer);
await listenFully(X); await sleep(1700); await page.keyboard.press("r");
s = await st();
check("reviewer decision stored apart; owner record unchanged", s.decisions[X].reviewer?.decision === "refuser" && s.decisions[X].reviewer.role === "francophone" && s.decisions[X].owner.decision === "accepter" && s.decisions[X].owner.listener === "Testeur", s.decisions[X]);

// ---- export (download) / import of the real file (provenance)
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-json")]);
const expPath = `${args.out}/${engine}-export.json`;
fs.copyFileSync(await dl.path(), expPath);
const exp = JSON.parse(fs.readFileSync(expPath, "utf-8"));
const expSha = sha(fs.readFileSync(expPath));
const xr = exp.files.filter((f) => f.sha256 === X);
check("export: schema, one row per role slot, sha256 + coverage + plays + lastFullPlayEndedAt + stamp", exp.schema === "teka-v2-listening-09a-decisions/1" && xr.length === 2 && xr.every((f) => f.coverage >= 0.95 && f.plays >= 1 && f.stampedAtDecision === true && f.lastFullPlayCoverage >= 0.95 && f.lastFullPlayEndedAt <= f.updatedAt && f.imported === false) && new Set(xr.map((f) => f.roleSlot)).size === 2, xr.map((f) => [f.roleSlot, f.decision, f.coverage]));
check("export carries the burst flag for human attention", exp.files.some((f) => f.sha256 === W && f.burstFlag === true));
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
await page.setInputFiles("#import-json", expPath);
await page.waitForFunction(() => /Import de/.test(document.getElementById("import-status").textContent), null, { timeout: 10000 });
s = await st();
check("MAJOR-1: imported rows restored, tagged imported + source file name + its sha256", s.decisions[X]?.owner?.decision === "accepter" && s.decisions[X]?.reviewer?.decision === "refuser" && s.decisions[X].owner.imported === true && s.decisions[X].owner.importSource.sha256 === expSha && s.decisions[X].owner.importSource.file.endsWith(".json"), s.decisions[X]?.owner?.importSource);
check("MAJOR-1: imported listening records are display-only (never in the gate's listen map)", !s.listen.owner[X] && !!s.importedListen.owner[X]);
await page.fill("#listener", "Testeur"); await page.selectOption("#role", "owner");
await api("focus", X); await sleep(1700); await page.keyboard.press("r");
check("MAJOR-1: an imported record never allows a new decision without in-page playback", (await st()).decisions[X].owner.decision === "accepter");
const old = JSON.parse(JSON.stringify(exp)); old.files.forEach((f) => { f.decision = "incertain"; f.updatedAt = "2026-12-01T00:00:00Z"; f.firstPlayAt = "2026-12-01T00:00:00Z"; f.lastFullPlayEndedAt = "2026-12-01T00:00:00Z"; });
const imp2 = await api("importDoc", old, { file: "old.json", sha256: "0".repeat(64) });
s = await st();
check("an older export never overwrites a newer record", s.decisions[X].owner.decision === "accepter" && imp2.kept >= 2, imp2);
// review #12 NEW-3: a newer imported record replaces a local one only visibly (history + conflicts)
{
  const newer = JSON.parse(JSON.stringify(exp)); newer.exportedAt = new Date().toISOString();
  newer.files = newer.files.filter((f) => f.sha256 === X && f.roleSlot === "owner").map((f) => Object.assign(f, { decision: "incertain", updatedAt: new Date().toISOString() }));
  const rn = await api("importDoc", newer, { file: "newer.json", sha256: "2".repeat(64) });
  s = await st();
  const ox = s.decisions[X].owner;
  check("NEW-3: a newer imported decision never silently replaces the local one (old kept in history + conflicts)", rn.replaced === 1 && ox.decision === "incertain" && ox.history.some((h) => h.decision === "accepter" && h.replacedByImportFrom === "newer.json") && s.conflicts.some((c) => c.reason === "import_replaced_local_record" && c.sha256 === X), { rn, replaced: ox.replaced });
  const hs = D.heardAccepted[0].sha256;
  const onHeard = JSON.parse(JSON.stringify(newer)); onHeard.files = [Object.assign({}, newer.files[0], { sha256: hs, decision: "refuser" })];
  const rh = await api("importDoc", onHeard, { file: "onheard.json", sha256: "3".repeat(64) });
  s = await st();
  check("NEW-3: an import onto bytes already accepted with playback by the same role is a conflict, not applied", rh.conflicts === 1 && rh.applied === 0 && !s.decisions[hs] && s.conflicts.some((c) => c.reason === "import_on_bytes_already_accepted_with_playback"), rh);
}
// forged rows
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
await page.fill("#listener", "Testeur"); await page.selectOption("#role", "owner");
const forged = JSON.parse(JSON.stringify(exp));
const fx = forged.files.find((f) => f.sha256 === X && f.roleSlot === "owner");
forged.files = [
  Object.assign({}, fx, { updatedAt: "2099-01-01T00:00:00Z" }),
  Object.assign({}, fx, { sha256: Y, coverage: 1, plays: 0 }),
  Object.assign({}, fx, { sha256: Z, lastFullPlayEndedAt: "2099-01-01T00:00:00Z" }),
  Object.assign({}, fx, { sha256: V, firstPlayAt: new Date(Date.parse(fx.updatedAt) + 60000).toISOString() }),
  Object.assign({}, fx, { sha256: W, lastFullPlayEndedAt: null }),
  Object.assign({}, fx, { sha256: byDur[6], roleSlot: "owner", decidedBy: { listener: "R", role: "francophone" } }),
  Object.assign({}, fx, { sha256: byDur[7], roleSlot: "foo", decidedBy: { listener: "R", role: "inconnu" } })];
forged.listen = { owner: { [V]: { coverage: 1, listenedS: 99, lastFullPlayEndedMs: Date.now() + 1e9, lastFullPlayEndedAt: "2099-01-01T00:00:00Z", lastFullPlayCoverage: 1, plays: 9 } }, reviewer: {} };
const rf = await api("importDoc", forged, { file: "forged.json", sha256: "f".repeat(64) });
s = await st();
check("MAJOR-1: inconsistent rows rejected (future time, coverage without plays, play after decision, decision before first play, no full play)", rf.applied === 0 && rf.rejected === 5 && Object.keys(s.decisions).length === 0 && s.rejectedImports.length === 5, rf);
check("MINOR-4: roleSlot contradicting decidedBy.role and unknown role kept as conflicts, exported", rf.conflicts === 2 && (await api("exportDoc")).conflicts.length === 2);
await api("focus", V); await sleep(1700); await page.keyboard.press("a");
check("MAJOR-1: a forged imported listen map never unlocks the gate", !(await st()).decisions[V] && !(await st()).listen.owner[V]);
if (args.export083) {
  const e083 = JSON.parse(fs.readFileSync(args.export083, "utf-8"));
  const r083 = await api("importDoc", e083, { file: "e083.json", sha256: "1".repeat(64) });
  s = await st();
  const u = pil.find((x) => s.unplayed083[x]);
  check("08.3 export import: unplayed decisions marked « à écouter », never counted", r083.unplayed > 0 && u && !s.decisions[u] && (await api("pending", u)), r083);
}

// ---- MINOR-3: muted / volume 0 earns no coverage
{
  const c3 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p3 = await c3.newPage(); watch(p3);
  await p3.goto(new URL("pilote.html", url).href, { waitUntil: "load" });
  await p3.fill("#listener", "Testeur"); await p3.selectOption("#role", "owner");
  await p3.evaluate(() => window.__ecoute09a.api.volume(0));
  await p3.evaluate((v) => window.__ecoute09a.api.focus(v), V);
  await p3.keyboard.press(" ");
  await p3.waitForFunction((v) => window.__ecoute09a.plays.includes(v), V, { timeout: 10000 });
  await sleep((D.files[V].durationS + 1.5) * 1000);
  const l3 = await p3.evaluate((v) => ({ l: window.__ecoute09a.api.state().listen.owner[v], skips: window.__ecoute09a.silentSkips }), V);
  await sleep(1700); await p3.keyboard.press("a");
  const d3 = await p3.evaluate((v) => window.__ecoute09a.api.state().decisions[v], V);
  check("MINOR-3: playback at volume 0 earns no coverage and unlocks nothing", l3.skips > 0 && (l3.l.coverage || 0) === 0 && !l3.l.lastFullPlayEndedAt && !d3, l3);
  await c3.close();
}

// ---- review #12 NEW-1: two tabs never lose each other's decisions (one active tab; the other is read-only)
{
  const c4 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const A = await c4.newPage(); watch(A);
  await A.goto(new URL("pilote.html", url).href, { waitUntil: "load" });
  await A.fill("#listener", "Testeur"); await A.selectOption("#role", "owner");
  const B = await c4.newPage(); watch(B);
  await B.goto(new URL("pilote.html", url).href, { waitUntil: "load" });
  await A.waitForFunction(() => window.__ecoute09a.api.readOnly(), null, { timeout: 5000 });
  const noticeA = await A.locator("#tab-notice").isVisible();
  const pA = await A.evaluate(() => window.__ecoute09a.plays.length);
  await A.evaluate((x) => window.__ecoute09a.api.focus(x), X); await A.keyboard.press(" "); await sleep(800);
  const impA = await A.evaluate(() => window.__ecoute09a.api.importDoc({ schema: "teka-v2-listening-09a-decisions/1", files: [] }, { file: "t.json" }));
  check("NEW-1: opening a second tab makes the first read-only (French notice, no playback, no import)", noticeA && (await A.evaluate(() => window.__ecoute09a.plays.length)) === pA && impA === null && /lecture seule/.test(await A.locator("#tab-notice").textContent()));
  check("NEW-1: the second tab starts from the stored state (name and role kept)", (await B.inputValue("#listener")) === "Testeur" && (await B.inputValue("#role")) === "owner");
  await listenFully(X, B); await sleep(1700); await B.keyboard.press("a");
  const tB = await B.evaluate((x) => window.__ecoute09a.api.state().decisions[x]?.owner?.at, X);
  await A.click("#tab-reclaim");
  await B.waitForFunction(() => window.__ecoute09a.api.readOnly(), null, { timeout: 5000 });
  const sA = await A.evaluate(() => window.__ecoute09a.api.state());
  check("NEW-1: reclaiming re-reads the stored state (the other tab's decision is there); the other tab becomes read-only", !!tB && sA.decisions[X]?.owner?.at === tB && !(await A.evaluate(() => window.__ecoute09a.api.readOnly())));
  await listenFully(Y, A); await sleep(1700); await A.keyboard.press("a");
  const stored = await A.evaluate((k) => JSON.parse(localStorage.getItem(k)), D.storageKey);
  check("NEW-1: both tabs' decisions are kept in storage; burst timer shared (gap measured from the other tab's decision)", stored.decisions[X]?.owner?.decision === "accepter" && stored.decisions[Y]?.owner?.decision === "accepter" && typeof stored.decisions[Y].owner.decisionGapMs === "number" && stored.decisions[Y].owner.decisionGapMs >= Date.parse(stored.decisions[Y].owner.at) - Date.parse(tB) - 50, stored.decisions[Y]?.owner?.decisionGapMs);
  const bTry = await B.evaluate((z) => { window.__ecoute09a.api.focus(z); return true; }, Z);
  await B.keyboard.press("a");
  check("NEW-1: the read-only tab cannot decide", bTry && !(await A.evaluate((k) => JSON.parse(localStorage.getItem(k)), D.storageKey)).decisions[Z]);
  await c4.close();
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
const opt2 = D.choices.find((c) => c.key === "COMPARE-1-INTRO").options.find((o) => o.value === "prendre-2").sha256;
await sleep(1700);
await page.click('[data-choice="COMPARE-1-INTRO"] input[value="prendre-2"]');
check("NOTE-8: the COMPARE-1-INTRO choice is refused without in-page playback of that version", !(await st()).choices["COMPARE-1-INTRO"]);
await page.click(`[data-choice="COMPARE-1-INTRO"] [data-psha="${opt2}"]`);
await page.waitForFunction((x) => !!window.__ecoute09a.api.state().listen.owner[x]?.lastFullPlayEndedAt && document.querySelector(`[data-choice] [data-psha="${x}"]`).getAttribute("aria-pressed") === "false", opt2, { timeout: 20000 });
await sleep(1700);
await page.click('[data-choice="COMPARE-1-INTRO"] input[value="prendre-2"]');
s = await st();
check("choice recorded after in-page playback, with role, exact sha256 and lastFullPlayEndedAt", s.choices["COMPARE-1-INTRO"]?.owner?.value === "prendre-2" && s.choices["COMPARE-1-INTRO"].owner.sha256 === opt2 && !!s.choices["COMPARE-1-INTRO"].owner.lastFullPlayEndedAt, s.choices["COMPARE-1-INTRO"]);
check("COMPARE5 (3 candidates) and 12 plyː pairs with originals", (await page.locator("#s-compare5 .qa-card .qa-file--original").count()) === 3 && (await page.locator("#s-plyy .qa-card .qa-file--original").count()) === 12);
const plyHeard = D.pages.comparaison.find((x) => x.key === "plyy").rows.filter((r) => D.files[r.sha256].disposition === "heard_accepted").length;
const plyText = await page.locator("#s-plyy").textContent();
check("MINOR-7: « plus » section text follows the real status (heard files: information, nothing to decide)", (await page.locator("#s-plyy .qa-file--corrige input[type=radio]").count()) === 4 * (12 - plyHeard) && !/jamais été entendue par vous/.test(plyText) && (plyHeard < 12 || /rien à décider/.test(plyText)), { plyHeard });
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
