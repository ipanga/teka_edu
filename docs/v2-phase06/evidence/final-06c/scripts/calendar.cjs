// Phase 06-C calendar check on ONE served fixture day (local fictional fixture only; never production).
// Usage (cwd: repo root): node calendar.cjs DAY FAMILY.json OUT.json   env TEKA_P06C_ORIGIN (default http://localhost:4430)
// Per grade: API day view (plans, duringVacation); child home: vacation badge « Jour de vacances : activité facultative »
// present iff vacation (when a lesson is offered); parent zone: vacation note + plan line « facultative (vacances) »;
// library: cards dated on vacation days carry « vacances · activité facultative »; NO overdue / catch-up wording anywhere
// (/retard|à rattraper|rattrapage|overdue/i) once the app's own negative note sentence is removed. Nothing is written.
"use strict";
const fs = require("node:fs");
const [day, famFile, out] = process.argv.slice(2);
const ORIGIN = process.env.TEKA_P06C_ORIGIN ?? "http://localhost:4430";
if (!/^(2026-(09|1[0-2])|2027-01)-\d\d$/.test(day ?? "") || !famFile || !out) throw new Error("usage");
const fx = JSON.parse(fs.readFileSync(famFile, "utf8"));
const NOTE = "Les leçons proposées pendant les vacances sont facultatives : rien n’est obligatoire, aucun retard n’est compté et il n’y a rien à rattraper.";
const LABEL = "Jour de vacances : activité facultative";
const BAD = /retard|à rattraper|rattrapage|overdue/i; // not bare "rattrap": the story title « Nino rattrape la chèvre » (GS 2026-11-16)
const norm = (t) => t.replace(/[\u00a0\u202f]/g, " ");
const clean = (t) => norm(t).split(NOTE).join(" ");
const report = { day, result: "failed", grades: {} };
(async () => {
  const { chromium } = require("node:module").createRequire(process.cwd() + "/package.json")("@playwright/test");
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await ctx.route("**/*", (r) => (new URL(r.request().url()).origin === ORIGIN ? r.continue() : r.abort()));
    const v = fx.cookie.split("teka3e.session_token=").pop().split(";")[0];
    await ctx.addCookies([{ name: "teka3e.session_token", value: v, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const page = await ctx.newPage();
    let posts = 0;
    page.on("request", (r) => { if (r.method() !== "GET" && r.method() !== "HEAD") posts += 1; });
    for (const c of fx.children) {
      const g = (report.grades[c.grade] = { result: "failed" });
      try {
        const id = c.id.toLowerCase();
        const view = await (await page.request.get(`/api/v2/pilot/children/${id}`)).json();
        const vac = (view.plans ?? []).map((p) => p.duringVacation);
        g.api = { day: view.date?.day, plans: vac.length, duringVacation: vac };
        const isVac = vac.length > 0 && vac.every(Boolean);
        await page.goto(`/app/pilote/${id}`, { waitUntil: "networkidle" });
        await page.locator(".hero").first().waitFor({ timeout: 15000 });
        const home = await page.locator("body").innerText();
        g.home = { badWordsMatched: (clean(home).match(BAD) ?? []).slice(0, 3), badge: await page.locator(".hero [data-vacation]").count(), playOffered: await page.locator(".play-btn").count(), badWords: (clean(home).match(BAD) ?? []).length, greeting: (await page.locator(".hero").first().innerText()).split("\n")[0].replace(/^(Bonjour|Bravo) [^!]*!/, "$1 <prénom> !").slice(0, 140) };
        await page.getByRole("button", { name: "Pour les parents" }).click();
        await page.locator("[data-pilot-parent]").waitFor({ timeout: 15000 });
        await page.waitForTimeout(500);
        const parent = norm(await page.locator("body").innerText());
        g.parent = { note: parent.includes(NOTE), labelInNote: parent.includes(`${LABEL}.`), planLineFacultative: (parent.match(/facultative \(vacances\)/g) ?? []).length, badWords: (clean(parent).match(BAD) ?? []).length };
        await page.goto(`/app/pilote/${id}/bibliotheque`, { waitUntil: "networkidle" });
        const lib = await page.locator("body").innerText();
        g.library = { cards: await page.locator("button.act-card").count(), vacationCards: (lib.match(/vacances · activité facultative/g) ?? []).length, badWords: (clean(lib).match(BAD) ?? []).length };
        const homeOk = g.home.playOffered === 0 ? true : isVac ? g.home.badge === 1 : g.home.badge === 0;
        g.isVacation = isVac;
        g.result = vac.length === 1 && homeOk && (isVac ? g.parent.note && g.parent.planLineFacultative >= 1 : !g.parent.note && g.parent.planLineFacultative === 0) && g.home.badWords === 0 && g.parent.badWords === 0 && g.library.badWords === 0 ? "passed" : "failed";
      } catch (e) {
        g.failure = String(e?.message ?? e).split("\n")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>").slice(0, 200);
      }
    }
    report.nonGetRequests = posts;
  } finally {
    await browser.close();
  }
  report.result = Object.values(report.grades).every((g) => g.result === "passed") && report.nonGetRequests === 0 ? "passed" : "failed";
})()
  .catch((e) => { report.fatal = String(e?.message ?? e).split("\n")[0].slice(0, 200); })
  .finally(() => {
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ day, result: report.result })}\n`);
    process.exitCode = report.result === "passed" ? 0 : 1;
  });
