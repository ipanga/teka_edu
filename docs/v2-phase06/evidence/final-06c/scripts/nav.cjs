// Phase 06-B: cross-month calendar day + library check on ONE served fixture day (local fictional fixture only).
// Usage (cwd: repo root): node nav.cjs DAY FAMILY.json OUT.json      env TEKA_P06B_ORIGIN (default http://localhost:4430)
// Per grade: the API view of the served day names exactly the matrix lesson of that day (Sep/Oct/Nov/Dec matrices);
// the « Bibliothèque » page lists lesson cards, mapped to their month by title (titles are unique across the months);
// per month: cards listed, covers loaded (naturalWidth > 0) / broken, library media responses by status; one card of
// each listed month is opened (revision player: no write) and its intro title must show.
"use strict";
const fs = require("node:fs");
const [day, famFile, out] = process.argv.slice(2);
const ORIGIN = process.env.TEKA_P06B_ORIGIN ?? "http://localhost:4430";
if (!/^(2026-(09|1[0-2])|2027-01)-\d\d$/.test(day ?? "") || !famFile || !out || !/^http:\/\/localhost:\d{4,5}$/.test(ORIGIN)) throw new Error("usage");
const fx = JSON.parse(fs.readFileSync(famFile, "utf8"));
const MATRICES = { "2026-09": "docs/v2-phase04/SEPTEMBER-COVERAGE.tsv", "2026-10": "docs/v2-october/COVERAGE.tsv", "2026-11": "docs/v2-november/COVERAGE.tsv", "2026-12": "docs/v2-december/COVERAGE.tsv", "2027-01": "docs/v2-january/COVERAGE.tsv" };
const rows = Object.entries(MATRICES).flatMap(([m, f]) => {
  const [h, ...ls] = fs.readFileSync(f, "utf8").trim().split(/\r?\n/);
  const n = h.split("\t");
  return ls.map((l) => ({ month: m, ...Object.fromEntries(l.split("\t").map((v, i) => [n[i], v])) }));
});
const monthOfTitle = new Map();
for (const r of rows) monthOfTitle.set(`${r.grade}|${r.title}`, [...(monthOfTitle.get(`${r.grade}|${r.title}`) ?? []), r.month]);
const report = { day, result: "failed", grades: {} };

(async () => {
  const { chromium } = require("node:module").createRequire(process.cwd() + "/package.json")("@playwright/test");
  const browser = await chromium.launch();
  report.browserVersion = browser.version();
  try {
    const ctx = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await ctx.route("**/*", (r) => (new URL(r.request().url()).origin === ORIGIN ? r.continue() : r.abort()));
    const v = fx.cookie.split("teka3e.session_token=").pop().split(";")[0];
    await ctx.addCookies([{ name: "teka3e.session_token", value: v, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const page = await ctx.newPage();
    for (const c of fx.children) {
      const g = (report.grades[c.grade] = { result: "failed" });
      try {
        const id = c.id.toLowerCase();
        const view = await (await page.request.get(`/api/v2/pilot/children/${id}`)).json();
        const want = rows.filter((r) => r.date === day && r.grade === c.grade).map((r) => r.title);
        g.dayView = { day: view.date?.day, plans: view.plans?.length ?? 0, titleMatches: view.plans?.length === 1 && want.length === 1 && view.plans[0].titleFr === want[0] };
        const media = [];
        const onRes = (r) => { const p = new URL(r.url()).pathname; if (p.startsWith("/api/v2/pilot/library-media/")) media.push(r.status()); };
        page.on("response", onRes);
        const res = await page.goto(`/app/pilote/${id}/bibliotheque`, { waitUntil: "networkidle" });
        g.libraryStatus = res?.status();
        const cards = await page.$$eval("button.act-card", (bs) => bs.map((b) => { const i = b.querySelector("img"); return { title: b.querySelector(".act-card__title")?.textContent?.trim() ?? "", cover: Boolean(i), loaded: i ? i.complete && i.naturalWidth > 0 : null, playable: !b.disabled }; }));
        page.off("response", onRes);
        const by = {};
        for (const k of cards) {
          const ms = monthOfTitle.get(`${c.grade}|${k.title}`) ?? ["unknown"];
          const m = ms.length === 1 ? ms[0] : `ambiguous:${ms.join("+")}`;
          const b = (by[m] ??= { listed: 0, coversLoaded: 0, coversBroken: 0, noCover: 0, playable: 0, sample: null });
          b.listed += 1;
          if (k.cover === false) b.noCover += 1; else if (k.loaded) b.coversLoaded += 1; else b.coversBroken += 1;
          if (k.playable) b.playable += 1;
          if (!b.sample && k.playable) b.sample = k.title;
        }
        g.library = by;
        g.libraryMediaStatuses = media.reduce((o, s) => ((o[s] = (o[s] ?? 0) + 1), o), {});
        // Open one card per listed month: the revision player must show the lesson's title (nothing is written).
        g.opened = {};
        for (const [m, b] of Object.entries(by)) {
          if (!b.sample) continue;
          let writes = 0;
          const w = (r) => { if (r.request().method() === "POST") writes += 1; };
          page.on("request", w);
          await page.locator("button.act-card").filter({ has: page.getByText(b.sample, { exact: true }) }).first().click();
          const t = await page.locator(".step-title").first().innerText({ timeout: 15_000 }).catch(() => null);
          const nosound = await page.locator(".nosound").count();
          page.off("request", w);
          g.opened[m] = { titleShown: t?.trim() === b.sample, posts: writes, noSoundPanel: nosound > 0 };
          await page.goto(`/app/pilote/${id}/bibliotheque`, { waitUntil: "networkidle" });
        }
        g.result = g.dayView.titleMatches && g.libraryStatus === 200 && Object.values(g.opened).every((o) => o.titleShown && o.posts === 0) ? "passed" : "failed";
      } catch (e) {
        g.failure = String(e?.message ?? e).split("\n")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>").slice(0, 200);
      }
    }
  } finally {
    await browser.close();
  }
  report.result = Object.values(report.grades).every((g) => g.result === "passed") ? "passed" : "failed";
})()
  .catch((e) => { report.fatal = String(e?.message ?? e).split("\n")[0].slice(0, 200); })
  .finally(() => {
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ day, result: report.result })}\n`);
    process.exitCode = report.result === "passed" ? 0 : 1;
  });
