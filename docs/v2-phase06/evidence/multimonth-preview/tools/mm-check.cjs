// Multi-month preview check (LOCAL fictional fixture only). Usage (cwd: worktree):
//   node mm-check.cjs ORIGIN FAMILY.json OUT.json [SHOTDIR LABEL]
// Per grade: API view of the served day (plans, duringVacation); « Bibliothèque » at 1440 px: cards per month (by the
// card's data-lesson-date, or by the API when the old build has no date line), covers loaded / broken / absent; every
// library-media URL of the page (covers, intro sounds and the whole play payload) fetched: status and SHA-256 of the
// body against the digest in the URL. Optional screenshots (home + library, 1440 and 390 px).
"use strict";
const fs = require("node:fs");
const crypto = require("node:crypto");
const [ORIGIN, famFile, out, shots, label] = process.argv.slice(2);
if (!/^http:\/\/localhost:441\d$/.test(ORIGIN ?? "") || !famFile || !out) throw new Error("usage");
const fx = JSON.parse(fs.readFileSync(famFile, "utf8"));
const report = { origin: ORIGIN, result: "failed", grades: {} };

(async () => {
  const pw = require("node:module").createRequire(process.cwd() + "/package.json")("@playwright/test");
  const browser = await pw[process.env.MM_ENGINE ?? "webkit"].launch();
  report.engine = process.env.MM_ENGINE ?? "webkit";
  report.browserVersion = browser.version();
  try {
    const ctx = await browser.newContext({ baseURL: ORIGIN, locale: "fr-FR", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await ctx.route("**/*", (r) => (new URL(r.request().url()).origin === ORIGIN ? r.continue() : r.abort()));
    const v = fx.cookie.split("teka3e.session_token=").pop().split(";")[0];
    await ctx.addCookies([{ name: "teka3e.session_token", value: v, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
    const page = await ctx.newPage();
    let allOk = true;
    for (const c of fx.children) {
      const id = c.id.toLowerCase();
      const g = (report.grades[c.grade] = {});
      const view = await (await page.request.get(`/api/v2/pilot/children/${id}`)).json();
      g.day = view.date?.day;
      g.plans = (view.plans ?? []).map((p) => ({ title: p.titleFr, date: p.date, duringVacation: p.duringVacation ?? "(absent)" }));
      const statuses = {};
      const onRes = (r) => {
        const p = new URL(r.url()).pathname;
        if (p.startsWith("/api/v2/pilot/library-media/")) statuses[r.status()] = (statuses[r.status()] ?? 0) + 1;
      };
      page.on("response", onRes);
      const res = await page.goto(`/app/pilote/${id}/bibliotheque`, { waitUntil: "networkidle" });
      // Lazy images: scroll through the page so every cover is requested.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 40));
        }
      });
      await page.waitForLoadState("networkidle");
      page.off("response", onRes);
      g.libraryStatus = res?.status();
      const cards = await page.$$eval("button.act-card", (bs) =>
        bs.map((b) => {
          const i = b.querySelector(".act-card__art img");
          return {
            title: b.querySelector(".act-card__title")?.textContent?.trim() ?? "",
            date: b.querySelector("[data-lesson-date]")?.getAttribute("data-lesson-date") ?? null,
            dateText: b.querySelector("[data-lesson-date]")?.textContent?.trim() ?? null,
            cover: Boolean(i),
            loaded: i ? i.complete && i.naturalWidth > 0 : null,
            playable: !b.disabled,
          };
        }),
      );
      const by = {};
      for (const k of cards) {
        const m = k.date ? k.date.slice(0, 7) : "undated";
        const b = (by[m] ??= { listed: 0, coversLoaded: 0, coversBroken: 0, noCover: 0, playable: 0 });
        b.listed += 1;
        if (!k.cover) b.noCover += 1;
        else if (k.loaded) b.coversLoaded += 1;
        else b.coversBroken += 1;
        if (k.playable) b.playable += 1;
      }
      g.libraryCards = cards.length;
      g.libraryByMonth = by;
      g.libraryMediaResponses = statuses;
      const dup = {};
      for (const k of cards) (dup[k.title] ??= []).push(k.dateText ?? "(no date line)");
      g.sharedTitles = Object.fromEntries(Object.entries(dup).filter(([, d]) => d.length > 1));
      g.vacationCards = cards.filter((k) => (k.dateText ?? "").includes("vacances")).length;
      // Every library-media URL the page carries (RSC payload + DOM), fetched and digest-checked.
      const html = await page.content();
      const urls = [...new Set([...html.matchAll(/\/api\/v2\/pilot\/library-media\/([0-9a-f]{64})\?child=([0-9a-f-]{36})/g)].map((m) => m[0]))];
      const fetched = { urls: urls.length, ok200: 0, digestOk: 0, other: {} };
      for (const u of process.env.MM_SKIP_FETCH ? [] : urls) {
        const r = await page.request.get(u);
        const body = await r.body();
        if (r.status() === 200) fetched.ok200 += 1;
        else fetched.other[r.status()] = (fetched.other[r.status()] ?? 0) + 1;
        if (r.status() === 200 && crypto.createHash("sha256").update(body).digest("hex") === u.split("/").pop().split("?")[0]) fetched.digestOk += 1;
      }
      g.libraryMediaFetched = fetched;
      if (shots) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `${shots}/${label}-library-${c.grade}-1440.png`, fullPage: false });
      }
      const ok =
        g.libraryStatus === 200 &&
        cards.length > 0 &&
        Object.values(by).every((b) => b.noCover === 0 && b.coversBroken === 0) &&
        (process.env.MM_SKIP_FETCH ? true : fetched.ok200 === urls.length && fetched.digestOk === urls.length);
      if (process.env.MM_SKIP_FETCH) fetched.skipped = true;
      g.result = ok ? "passed" : "failed";
      if (!ok) allOk = false;
    }
    if (shots) {
      const ps = fx.children.find((c) => c.grade === "PS").id.toLowerCase();
      for (const [w, h] of [[1440, 900], [390, 844]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.goto(`/app/pilote/${ps}`, { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${shots}/${label}-home-PS-${w}.png`, fullPage: true });
        await page.goto(`/app/pilote/${ps}/bibliotheque`, { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${shots}/${label}-library-PS-${w}-top.png`, fullPage: false });
        // The two « Les couleurs du marché » cards, if listed.
        const card = page.locator("button.act-card", { hasText: "Les couleurs du marché" }).first();
        if (await card.count()) {
          await card.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${shots}/${label}-library-PS-${w}-couleurs.png`, fullPage: false });
        }
        // Parent zone (vacation note), when the home offers it.
        const parent = page.locator("a,button", { hasText: "Pour les parents" }).first();
        await page.goto(`/app/pilote/${ps}`, { waitUntil: "networkidle" });
        if (await parent.count()) {
          await parent.click();
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${shots}/${label}-parent-PS-${w}.png`, fullPage: true });
        }
      }
    }
    report.result = allOk ? "passed" : "failed";
  } catch (e) {
    report.error = String(e?.message ?? e).slice(0, 300);
  } finally {
    await browser.close();
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report, null, 1).slice(0, 4000));
  }
})();
