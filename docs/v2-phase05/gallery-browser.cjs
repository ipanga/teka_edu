/**
 * Phase 05 check of the served media review gallery, Chromium only.
 *
 *   node docs/v2-phase05/gallery-browser.cjs
 *
 * Every decision is synthetic and lives in an ephemeral browser context that is discarded on exit.
 * Only GET/HEAD to the loopback gallery (and the page's own blob/data URLs) are allowed.
 * Output holds check names, counts and error classes: no transcript, alt text, title or note.
 */
"use strict";
const fs = require("node:fs");

const ORIGIN = "http://127.0.0.1:4382";
const URL_ = `${ORIGIN}/media-review.html`;
const STORE = "teka-media-validator/1";
const SCHEMA = "teka-media-validation/1";
const LEGACY = "teka-media-review-opinions/1";
const PAGE = 60;

const results = [];
class Fail extends Error {}
const expect = (ok, detail) => {
  if (!ok) throw new Fail(detail);
};
// Only our own messages are printed; library errors could quote page text.
async function check(name, fn) {
  try {
    const info = await fn();
    results.push({ name, result: "pass", info: info || "" });
  } catch (error) {
    results.push({ name, result: "fail", info: error instanceof Fail ? error.message : `${error.name} (message withheld)` });
  }
}

async function main() {
  const { chromium } = require("@playwright/test");
  const browser = await chromium.launch();
  const errors = { page: 0, console: 0, blocked: 0 };
  try {
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
    context.setDefaultTimeout(15_000);
    await context.route("**/*", (route) => {
      const request = route.request();
      if (new URL(request.url()).origin === ORIGIN && ["GET", "HEAD"].includes(request.method())) return route.continue();
      errors.blocked += 1;
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", () => (errors.page += 1));
    page.on("console", (m) => m.type() === "error" && (errors.console += 1));

    const response = await page.goto(URL_);
    expect(response.ok(), `gallery answered ${response.status()}`);
    await page.locator("#list > li").first().waitFor();

    const items = await page.evaluate(() => window.TEKA_CATALOG.items);
    const bySha = new Map(items.map((i) => [i.sha256, i]));
    const lessonKey = (u) => [u.date, u.grade, u.title].filter(Boolean).join(" · ");
    const isLocked = (i) => i.history.at(-1)?.status === "accepted";
    const status = (i) => (isLocked(i) ? "accepted" : i.history.at(-1)?.status || "pending");

    const card = (sha) => page.locator(`#list > li[data-sha="${sha}"]`);
    const reset = async () => {
      for (const id of ["#f-grade", "#f-lesson", "#f-kind", "#f-status"]) await page.selectOption(id, "");
    };
    const selected = async () => Number((await page.locator("#summary").textContent()).match(/(\d+) dans la sélection/)[1]);
    // All digests of the current selection, across pages.
    const digests = async () => {
      const found = [];
      for (;;) {
        found.push(...(await page.locator("#list > li").evaluateAll((l) => l.map((n) => n.dataset.sha))));
        if (await page.locator("#forward").isDisabled()) return found;
        await page.click("#forward");
      }
    };
    const sameSet = (found, wanted, label) => {
      expect(new Set(found).size === found.length, `${label}: duplicate digest shown`);
      expect(found.length === wanted.length, `${label}: shown ${found.length}, expected ${wanted.length}`);
      const set = new Set(found);
      expect(wanted.every((i) => set.has(i.sha256)), `${label}: digest set differs`);
    };
    // Narrow to the item's page without changing its decision.
    const reveal = async (item) => {
      await reset();
      await page.selectOption("#f-kind", item.kind);
      while (!(await card(item.sha256).count())) {
        expect(!(await page.locator("#forward").isDisabled()), "card not found on any page");
        await page.click("#forward");
      }
      const li = card(item.sha256);
      return li;
    };
    const exported = async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#export")]);
      const data = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
      await download.delete();
      return data;
    };
    const importFile = async (data) => {
      await page.evaluate(() => (document.getElementById("message").textContent = ""));
      await page.setInputFiles("#import", { name: "synthetic.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
      await page.waitForFunction(() => document.getElementById("message").textContent !== "");
      return page.locator("#message").textContent();
    };
    const record = async (sha) => (await exported()).records.find((r) => r.sha256 === sha);

    await check("ephemeral context starts with no saved decision", async () => {
      expect((await page.evaluate(() => localStorage.length)) === 0, "localStorage not empty");
    });

    await check("unique exact digests", async () => {
      expect(items.length > 0, "empty catalogue");
      expect(bySha.size === items.length, `${items.length - bySha.size} duplicate digests in catalogue`);
      expect(items.every((i) => /^[0-9a-f]{64}$/.test(i.sha256) && i.src.startsWith(`media/${i.sha256}.`)), "digest/src mismatch");
      sameSet(await digests(), items, "all pages");
      await reset();
      return `${items.length} unique`;
    });

    await check("served bytes match every digest", async () => {
      // The page CSP refuses fetch(), so bytes are read through the context's request API.
      const { createHash } = require("node:crypto");
      let wrong = 0;
      for (const { sha256: sha, src } of items) {
        const r = await context.request.get(`${ORIGIN}/${src}`, { maxRedirects: 0 });
        if (!r.ok() || createHash("sha256").update(await r.body()).digest("hex") !== sha) wrong += 1;
      }
      expect(wrong === 0, `${wrong} files missing or different`);
      return `${items.length} files hashed`;
    });

    await check("lesson trace", async () => {
      const lessons = [...new Set(items.flatMap((i) => i.uses.map(lessonKey)))];
      expect(lessons.length > 0, "no lesson use");
      const options = await page.locator("#f-lesson option").evaluateAll((o) => o.map((n) => n.value).filter(Boolean));
      expect(options.length === lessons.length && lessons.every((l) => options.includes(l)), "lesson options differ from catalogue uses");
      for (const lesson of [lessons[0], lessons.at(-1)]) {
        await page.selectOption("#f-lesson", lesson);
        const wanted = items.filter((i) => i.uses.some((u) => lessonKey(u) === lesson));
        sameSet(await digests(), wanted, "lesson filter");
        await page.selectOption("#f-lesson", "");
        await page.selectOption("#f-lesson", lesson);
        const first = page.locator("#list > li").first();
        const item = bySha.get(await first.getAttribute("data-sha"));
        const lines = await first.locator("details").first().locator("p").allTextContents();
        expect(lines.length === item.uses.length && item.uses.every((u) => lines.includes(`${lessonKey(u)} — ${u.role}`)), "card use trace differs");
        await page.selectOption("#f-lesson", "");
      }
      const catalog = await page.evaluate(() => ({ w: window.TEKA_CATALOG.warnings.length, u: window.TEKA_CATALOG.unresolved.length }));
      return `${lessons.length} lessons, ${items.filter((i) => !i.uses.length).length} media without use, ${catalog.u} unresolved, ${catalog.w} warnings`;
    });

    await check("grade and type filters", async () => {
      const grades = [...new Set(items.flatMap((i) => i.uses.map((u) => u.grade)).filter(Boolean))].sort();
      expect(["PS", "MS", "GS"].every((g) => grades.includes(g)), `grades present: ${grades.length}`);
      const counts = [];
      for (const grade of ["", ...grades]) {
        for (const kind of ["", "audio", "illustration"]) {
          if (!grade && !kind) continue;
          await reset();
          await page.selectOption("#f-grade", grade);
          await page.selectOption("#f-kind", kind);
          const wanted = items.filter((i) => (!grade || i.uses.some((u) => u.grade === grade)) && (!kind || i.kind === kind));
          expect((await selected()) === wanted.length, `${grade || "all"}/${kind || "all"}: count differs`);
          sameSet(await digests(), wanted, `${grade || "all"}/${kind || "all"}`);
          counts.push(`${grade || "all"}/${kind || "all"}=${wanted.length}`);
        }
      }
      await reset();
      return counts.join(" ");
    });

    await check("transcripts shown on audio cards", async () => {
      await reset();
      await page.selectOption("#f-kind", "audio");
      let seen = 0;
      for (;;) {
        const shown = await page.locator("#list > li").evaluateAll((l) =>
          l.map((n) => [n.dataset.sha, n.querySelector(".transcript")?.textContent]));
        for (const [sha, text] of shown) {
          expect(text === (bySha.get(sha).transcripts.join("\n") || "(transcription absente)"), "transcript differs from catalogue");
          seen += 1;
        }
        if (await page.locator("#forward").isDisabled()) break;
        await page.click("#forward");
      }
      await reset();
      const missing = items.filter((i) => i.kind === "audio" && !i.transcripts.length).length;
      expect(missing === 0, `${missing} of ${seen} audio without transcript`);
      return `${seen} audio`;
    });

    await check("contact sheet", async () => {
      await reset();
      await page.selectOption("#f-kind", "illustration");
      await page.click("#view");
      expect((await page.getAttribute("#view", "aria-pressed")) === "true", "not pressed");
      expect((await page.locator("#list > li .detail:visible").count()) === 0, "detail still visible");
      const images = page.locator("#list > li img");
      const count = await images.count();
      expect(count === Math.min(PAGE, items.filter((i) => i.kind === "illustration").length), "image count differs");
      let broken = 0;
      for (let n = 0; n < count; n += 1) {
        await images.nth(n).scrollIntoViewIfNeeded();
        const ok = await images.nth(n).evaluate((img) => img.decode().then(() => img.naturalWidth > 0, () => false));
        if (!ok) broken += 1;
      }
      expect(broken === 0, `${broken} of ${count} images unreadable`);
      await page.click("#view");
      expect((await page.locator("#list > li .detail:visible").count()) === count, "detail not restored");
      return `${count} images decoded on page 1`;
    });

    await check("audio queue", async () => {
      await reset();
      await page.selectOption("#f-kind", "audio");
      const total = items.filter((i) => i.kind === "audio").length;
      expect(total >= 2, "fewer than two audio");
      const playing = async (n) => {
        await page.waitForFunction((p) => document.getElementById("now").textContent.startsWith(p), `${n} / ${total} : `);
        expect((await page.locator("#list > li.playing").count()) === 1, "no single highlighted card");
        return page.locator("#list > li.playing").getAttribute("data-sha");
      };
      await page.click("#play");
      const first = await playing(1);
      await page.click("#next");
      expect((await playing(2)) !== first, "next did not advance");
      await page.waitForTimeout(500);
      expect(!(await page.locator("#now").textContent()).startsWith("Lecture impossible"), "playback refused");
      await page.click("#stop");
      expect((await page.locator("#list > li.playing").count()) === 0, "highlight kept after stop");
      expect((await page.locator("#next").isDisabled()) && (await page.locator("#stop").isDisabled()), "buttons still enabled");
      await reset();
      return `queue of ${total}; ordering and highlight only, audibility not judged`;
    });

    const open = items.filter((i) => !isLocked(i));
    const subject = open.find((i) => i.kind === "audio") || open[0];
    const note = "synthetic-check";
    let current;

    await check("status change, reload persistence, export", async () => {
      expect(subject, "no unlocked media");
      const li = await reveal(subject);
      const next = status(subject) === "rejected" ? "regenerate" : "rejected";
      await li.locator("select").selectOption(next);
      await li.locator("textarea").fill(note);
      await page.reload();
      const again = await reveal(subject);
      expect((await again.locator("select").inputValue()) === next, "status lost on reload");
      expect((await again.locator("textarea").inputValue()) === note, "note lost on reload");
      const data = await exported();
      expect(data.schema === SCHEMA, "export schema differs");
      expect([data.releaseApproval, data.rightsApproval, data.educationalApproval].every((v) => v === "none"), "export claims an approval");
      current = data.records.find((r) => r.sha256 === subject.sha256);
      expect(current?.status === next && current.note === note && current.updatedAt, "exported digest/decision differs");
      expect(new Set(data.records.map((r) => r.sha256)).size === data.records.length, "duplicate exported digest");
      return `${subject.sha256.slice(0, 12)} -> ${next}`;
    });

    // Legacy imports: each opinion on its own clean storage, dated after any prior decision.
    const legacyFile = (sha, opinion, extra = {}) => ({
      schema: LEGACY,
      exportedAt: "2099-01-01T00:00:00.000Z",
      records: [{ sha256: sha, key: `synthetic+${sha}`, reviewerOpinion: opinion, note, ...extra }],
    });
    const clear = async () => {
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.locator("#list > li").first().waitFor();
    };
    for (const [opinion, wanted] of [["reviewed", "legacy-reviewed"], ["reject", "rejected"], ["correction", "regenerate"]]) {
      await check(`legacy import: ${opinion}`, async () => {
        expect(subject, "no unlocked media");
        await clear();
        const message = await importFile(legacyFile(subject.sha256, opinion));
        expect(message.includes("1 appliqué(s)"), "not applied (prior decision undated or newer, or refused)");
        await page.reload();
        const li = await reveal(subject);
        expect((await li.locator("select").inputValue()) === wanted, "mapped status differs after reload");
        const out = await record(subject.sha256);
        expect(out?.status === wanted && out.legacyReceipts.length === 1, "export status/receipt differs");
        expect(out.legacyReceipts[0].records[0].reviewerOpinion === opinion, "receipt opinion differs");
        return `-> ${wanted}`;
      });
    }

    const locked = items.find(isLocked);
    await check("locked review: control disabled", async () => {
      expect(locked, "no locked acceptance in catalogue");
      await clear();
      const li = await reveal(locked);
      expect(await li.locator("select").isDisabled(), "select enabled");
      expect((await li.locator("select").inputValue()) === "accepted", "not shown accepted");
      return `${items.filter(isLocked).length} locked`;
    });
    await check("locked review: legacy reject kept accepted", async () => {
      expect(locked, "no locked acceptance in catalogue");
      await clear();
      expect((await importFile(legacyFile(locked.sha256, "reject"))).includes("1 conservé(s)"), "not reported as kept");
      await page.reload();
      const out = await record(locked.sha256);
      expect(out?.status === "accepted" && out.lockedByPriorAcceptance === true && out.updatedAt === null, "lock not preserved");
    });
    await check("locked review: current-format reject kept accepted", async () => {
      expect(locked, "no locked acceptance in catalogue");
      await clear();
      const message = await importFile({ schema: SCHEMA, records: [{ sha256: locked.sha256, status: "rejected", note, tags: [], updatedAt: "2099-01-01T00:00:00.000Z" }] });
      expect(message.includes("1 conservée(s)"), "not reported as kept");
      const out = await record(locked.sha256);
      expect(out?.status === "accepted" && out.lockedByPriorAcceptance === true, "lock not preserved");
    });

    await check("no page error, console error or blocked request", async () => {
      expect(!errors.page && !errors.console && !errors.blocked, `page=${errors.page} console=${errors.console} blocked=${errors.blocked}`);
    });
    await context.close();
  } finally {
    await browser.close();
  }
}

main()
  .catch((error) => results.push({ name: "setup", result: "fail", info: error instanceof Fail ? error.message : `${error.name} (message withheld)` }))
  .finally(() => {
    for (const r of results) process.stdout.write(`${r.result.toUpperCase()} ${r.name}${r.info ? ` — ${r.info}` : ""}\n`);
    const failed = results.filter((r) => r.result === "fail").length;
    process.stdout.write(`${results.length - failed} passed, ${failed} failed\n`);
    process.exitCode = failed || !results.length ? 1 : 0;
  });
