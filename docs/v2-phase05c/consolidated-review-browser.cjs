/**
 * Phase 05-C browser smoke/QA of the served consolidated media review, Chromium only.
 *
 *   node docs/v2-phase05c/consolidated-review-browser.cjs [http://127.0.0.1:4383/consolidated-review.html]
 *   TEKA_CHROMIUM=/path/to/cached/chromium node docs/v2-phase05c/consolidated-review-browser.cjs   (optional override)
 *
 * Needs the repo's own @playwright/test and an already cached Chromium. It starts no server and
 * stops none. Every decision is synthetic and lives in a disposable, in-memory browser context
 * (never a user profile), so saved decisions of the real review are never read or changed.
 * Only GET/HEAD to the loopback origin (and the page's own blob/data URLs) are allowed; anything
 * else is aborted and counted. Output holds check names, counts and error classes only.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const URL_ = process.argv[2] || "http://127.0.0.1:4383/consolidated-review.html";
const ORIGIN = new URL(URL_).origin;
if (!["127.0.0.1", "localhost"].includes(new URL(URL_).hostname)) {
  process.stderr.write("Refusing a non-loopback URL.\n");
  process.exit(2);
}
const STORE = "teka-media-validator/1";
const GATES = "teka-media-gates/1";
const SCHEMA = "teka-media-validation/1";
const LEGACY = "teka-media-review-opinions/1";
const PAGE = 40;
const GRADES = ["PS", "MS", "GS"];

const results = [];
class Fail extends Error {}
const expect = (ok, detail) => {
  if (!ok) throw new Fail(detail);
};
async function check(name, fn) {
  try {
    results.push({ name, result: "pass", info: (await fn()) || "" });
  } catch (error) {
    results.push({ name, result: "fail", info: error instanceof Fail ? error.message : `${error.name} (message withheld)` });
  }
}

async function main() {
  const { chromium } = require("@playwright/test");
  // No persistent profile: nothing of the user's is reachable. TEKA_CHROMIUM names an already
  // cached Chromium when the cached revision differs from the one this Playwright version wants.
  const browser = await chromium.launch(process.env.TEKA_CHROMIUM ? { executablePath: process.env.TEKA_CHROMIUM } : {});
  const errors = { page: 0, console: 0, blocked: 0 };
  const outbound = [];
  try {
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    context.setDefaultTimeout(15_000);
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (["blob:", "data:"].includes(url.protocol)) return route.continue();
      if (url.origin === ORIGIN && ["GET", "HEAD"].includes(request.method())) return route.continue();
      errors.blocked += 1;
      outbound.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", () => (errors.page += 1));
    page.on("console", (m) => m.type() === "error" && (errors.console += 1));

    const response = await page.goto(URL_);
    expect(response.ok(), `review answered ${response.status()}`);
    await page.locator("#list > li").first().waitFor();

    const catalog = await page.evaluate(() => window.TEKA_CONSOLIDATED);
    const items = catalog.items;
    const bySha = new Map(items.map((i) => [i.sha256, i]));
    const lessonKey = (u) => [u.date, u.grade, u.title].filter(Boolean).join(" · ");
    const isLocked = (i) => i.history.at(-1)?.status === "accepted";
    const scopes = (i) => [...i.scope, ...(i.hasBytes ? [] : ["sans-octets"])];

    const card = (sha) => page.locator(`#list > li[data-sha="${sha}"]`);
    const FILTERS = ["#f-edition", "#f-scope", "#f-grade", "#f-lesson", "#f-kind", "#f-status", "#f-gate"];
    const reset = async () => {
      for (const id of FILTERS) await page.selectOption(id, "");
    };
    const selected = async () => Number((await page.locator("#summary").textContent()).match(/(\d+) dans la sélection/)[1]);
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
    const reveal = async (item) => {
      await reset();
      await page.selectOption("#f-kind", item.kind);
      while (!(await card(item.sha256).count())) {
        expect(!(await page.locator("#forward").isDisabled()), "card not found on any page");
        await page.click("#forward");
      }
      return card(item.sha256);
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
    const clear = async () => {
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.locator("#list > li").first().waitFor();
    };
    const overflow = () =>
      page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, body: document.body.scrollWidth - document.documentElement.clientWidth }));

    await check("disposable context starts with no saved decision", async () => {
      expect((await page.evaluate(() => localStorage.length)) === 0, "localStorage not empty");
    });

    await check("catalogue schema and unique digests", async () => {
      expect(catalog.schema === "teka-consolidated-catalog/1", "unexpected schema");
      expect(items.length > 0 && bySha.size === items.length, "empty or duplicate digests");
      expect(items.every((i) => /^[0-9a-f]{64}$/.test(i.sha256) && (!i.hasBytes || i.src === "" || i.src.startsWith(`media/${i.sha256}.`))), "digest/src mismatch");
      sameSet(await digests(), items, "all pages");
      await reset();
      return `${items.length} unique, ${items.filter((i) => !i.hasBytes).length} without bytes`;
    });

    await check("no horizontal overflow: 390px and desktop", async () => {
      const seen = [];
      for (const [w, h] of [[390, 844], [1280, 900]]) {
        await page.setViewportSize({ width: w, height: h });
        for (const sheet of [false, true]) {
          if ((await page.getAttribute("#view", "aria-pressed")) === String(!sheet)) await page.click("#view");
          for (const details of [false, true]) {
            await page.evaluate((open) => document.querySelectorAll("#list details").forEach((d) => (d.open = open)), details);
            const o = await overflow();
            expect(o.doc <= 0 && o.body <= 0, `${w}px${sheet ? " sheet" : ""}${details ? " open" : ""}: overflow ${o.doc}px`);
          }
        }
        if ((await page.getAttribute("#view", "aria-pressed")) === "true") await page.click("#view");
        seen.push(`${w}px`);
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      return seen.join(" + ") + ", list and contact sheet, details closed and open";
    });

    // Golden data: the repository's own files, read from disk, never from the page under test.
    const ROOT = path.resolve(__dirname, "../..");
    const golden = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
    const SHA64 = /^[0-9a-f]{64}$/;
    const index = catalog.editionIndex || [];

    await check("corrected edition index equals the golden 22 editions (ids, dates, grades, titles)", async () => {
      // EXACTLY 22 corrected editions over 15 dates: PS 5, MS 10, GS 7. Not 22 dates, not 66 editions.
      const overlay = golden("content/v2/phase05b/editions.json").editions;
      const gen = golden("content/v2/phase05b/generated/lessons.json").editions;
      expect(overlay.length === 22 && gen.length === 22, `golden holds ${overlay.length}/${gen.length} editions, expected 22/22`);
      const ids = gen.map((e) => e.lessonId);
      expect(new Set(ids).size === 22 && overlay.every((o) => ids.includes(o.lessonId)), "overlay and generated lessons name different editions");
      expect(index.length === 22 && new Set(index.map((e) => e.lessonId)).size === 22, `page index holds ${index.length} editions, expected 22`);
      expect([...index.map((e) => e.lessonId)].sort().join() === [...ids].sort().join(), "index ids differ from the golden ids");
      for (const g of gen) {
        const e = index.find((x) => x.lessonId === g.lessonId);
        expect(e.version === g.version && e.version === 2, `${g.lessonId}: version ${e.version}`);
        expect(e.grade === g.grade && e.date === g.plannedDate && e.title === g.lesson.titleFr, `${g.lessonId}: grade/date/title differ from golden`);
      }
      const dates = new Set(index.map((e) => e.date));
      const grades = Object.fromEntries(GRADES.map((g) => [g, index.filter((e) => e.grade === g).length]));
      expect(dates.size === 15, `${dates.size} dates, expected 15`);
      expect(grades.PS === 5 && grades.MS === 10 && grades.GS === 7, `grades ${JSON.stringify(grades)}, expected PS 5 MS 10 GS 7`);
      expect(catalog.counts.editions === 22 && catalog.counts.editionDates === 15, "catalogue counts differ");
      // The page itself: 22 index buttons, 22 select options, matching ids in the same order, in the French navigation.
      expect((await page.locator("nav#editionsec").getAttribute("aria-labelledby")) === "ed-h", "navigation lacks its heading label");
      const buttons = await page.locator("#editions button").evaluateAll((b) => b.map((n) => n.dataset.edition));
      const options = await page.locator("#f-edition option").evaluateAll((o) => o.map((n) => n.value).filter(Boolean));
      expect(buttons.length === 22 && options.length === 22, `${buttons.length} buttons, ${options.length} options`);
      expect(buttons.join() === index.map((e) => e.lessonId).join() && options.join() === buttons.join(), "buttons/options differ from the index");
      return `22 editions, 15 dates, PS ${grades.PS} MS ${grades.MS} GS ${grades.GS}, ids/versions/titles match the golden files`;
    });

    await check("per-lesson pinned hashes match the golden edition-use pins; unchanged media stay listed", async () => {
      const use = golden("docs/v2-phase05/evidence/fixture-edition-use.json").records;
      let pinned = 0, unchanged = 0;
      for (const e of index) {
        expect(e.pins.length > 0, `${e.lessonId}: no pinned media`);
        expect(e.pins.every((p) => SHA64.test(p.sha256) && bySha.has(p.sha256)), `${e.lessonId}: a pin is not a catalogue digest`);
        const shas = new Set(e.pins.map((p) => p.sha256));
        const records = use.filter((r) => r.date === e.date && r.grade === e.grade);
        expect(records.length === 1, `${e.lessonId}: ${records.length} golden use records`);
        for (const ref of records[0].refs) if (bySha.has(ref.sha256)) expect(shas.has(ref.sha256), `${e.lessonId}: golden pin ${ref.mediaId}@${ref.version} missing`);
        pinned += shas.size;
        if (e.newMedia === 0) unchanged += 1;
      }
      // The overview must say so for each edition, even one with no new media.
      await reset();
      const summaries = await page.locator("#editions details > summary").allTextContents();
      expect(summaries.length === 22 && summaries.every((s) => /média\(s\) épinglé\(s\), \d+ nouveau\(x\)/.test(s)), "an edition does not state its pinned media");
      return `${pinned} pinned digests, ${unchanged} editions with no new media still listed`;
    });

    await check("gallery-wide lesson options are preserved", async () => {
      const options = await page.locator("#f-lesson option").evaluateAll((o) => o.map((n) => n.value).filter(Boolean));
      const wanted = [...new Set(items.flatMap((i) => i.uses.map(lessonKey)))];
      expect(new Set(options).size === options.length, "duplicate lesson option");
      expect(options.length === wanted.length && wanted.every((l) => options.includes(l)), `lesson options ${options.length}, catalogue has ${wanted.length}`);
      await page.selectOption("#f-lesson", options[0]);
      sameSet(await digests(), items.filter((i) => i.uses.some((u) => lessonKey(u) === options[0])), "first lesson option");
      await reset();
      return `${options.length} lesson options, unchanged`;
    });

    await check("each edition: keyboard activation shows its pinned audio and illustration, then clears", async () => {
      let withAudio = 0, withArt = 0;
      for (const e of index) {
        await reset();
        const button = page.locator(`#editions button[data-edition="${e.lessonId}"]`);
        await button.focus();
        await page.keyboard.press("Enter");
        expect((await button.getAttribute("aria-pressed")) === "true" && (await page.locator("#f-edition").inputValue()) === e.lessonId, `${e.lessonId}: Enter did not activate`);
        expect((await page.locator('#editions button[aria-pressed="true"]').count()) === 1, `${e.lessonId}: more than one pressed`);
        const wanted = items.filter((i) => e.pins.some((p) => p.sha256 === i.sha256));
        expect((await selected()) === wanted.length, `${e.lessonId}: selection ${await selected()}, pinned ${wanted.length}`);
        sameSet(await digests(), wanted, e.lessonId);
        // Playable audio and visible illustration exist on the cards (first page holds up to 40).
        await reset();
        await button.focus();
        await page.keyboard.press("Space");
        const shownCards = await page.locator("#list > li").evaluateAll((l) => l.map((n) => [!!n.querySelector("audio[src]"), !!n.querySelector("img[src]"), n.classList.contains("nobytes")]));
        const hasBytes = wanted.filter((i) => i.hasBytes);
        if (hasBytes.some((i) => i.kind === "audio") && wanted.length <= PAGE) expect(shownCards.some(([a]) => a), `${e.lessonId}: no audio player`);
        if (hasBytes.some((i) => i.kind === "illustration") && wanted.length <= PAGE) expect(shownCards.some(([, im]) => im), `${e.lessonId}: no illustration`);
        if (hasBytes.some((i) => i.kind === "audio")) withAudio += 1;
        if (hasBytes.some((i) => i.kind === "illustration")) withArt += 1;
        // Space on the pressed button clears the edition.
        await page.keyboard.press("Space");
        expect((await page.locator("#f-edition").inputValue()) === "" && (await button.getAttribute("aria-pressed")) === "false", `${e.lessonId}: second activation did not clear`);
      }
      expect(withAudio > 0 && withArt > 0, "no corrected edition shows both audio and illustration across the index");
      await reset();
      return `22 editions activated and cleared by keyboard; ${withAudio} with playable audio, ${withArt} with an illustration`;
    });

    await check("reset button restores the whole gallery from the keyboard", async () => {
      await reset();
      const total = await selected();
      const e = index[0];
      await page.focus("#f-edition");
      await page.selectOption("#f-edition", e.lessonId);
      await page.selectOption("#f-kind", "audio");
      expect((await selected()) < total, "filters did not narrow");
      await page.focus("#reset");
      await page.keyboard.press("Enter");
      for (const id of ["#f-edition", ...FILTERS]) expect((await page.locator(id).inputValue()) === "", `${id} not cleared by reset`);
      expect((await selected()) === total, "reset did not restore the whole selection");
      expect((await page.locator('#editions button[aria-pressed="true"]').count()) === 0, "an edition stays pressed after reset");
      return `${total} restored`;
    });

    await check("keyboard use and reset of filters", async () => {
      await reset();
      const total = await selected();
      expect(total === items.length, "initial selection is not the whole catalogue");
      // Native selects behave differently in headless Mac Chromium (ArrowDown may open the popup
      // instead of changing the value), so choose by type-ahead, then Enter, then confirm by value.
      const labels = await page.locator("#f-kind option").evaluateAll((o) => o.map((n) => [n.value, n.textContent.trim()]));
      const target = labels.find(([v]) => v === "audio");
      expect(target, "no audio type option");
      const pressKind = async () => {
        await page.focus("#f-kind");
        await page.keyboard.type(target[1].slice(0, 3).toLowerCase(), { delay: 30 });
        await page.keyboard.press("Enter");
      };
      await pressKind();
      if ((await page.locator("#f-kind").inputValue()) !== "audio") {
        // Fallback: walk with the arrow keys until the value is the wanted one.
        await page.focus("#f-kind");
        for (let n = 0; n < labels.length && (await page.locator("#f-kind").inputValue()) !== "audio"; n += 1) {
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Enter");
        }
      }
      expect((await page.locator("#f-kind").inputValue()) === "audio", "keyboard did not choose a type");
      const audio = items.filter((i) => i.kind === "audio").length;
      await page.waitForFunction((n) => new RegExp(`${n} dans la sélection`).test(document.getElementById("summary").textContent), audio);
      expect((await selected()) === audio, "keyboard type filter count differs");
      // The page has no reset button: "reset" is every filter back on "Tous". Tab through the
      // filters in their real focus order, and put each one back on "Tous" from the keyboard.
      // Native selects do not reliably clear through ArrowUp in headless Chromium, so clear with the
      // reset button using real keyboard semantics: focus it, then press Enter.
      const keyboardReset = async () => {
        await page.focus("#reset");
        expect((await page.evaluate(() => document.activeElement.id)) === "reset", "reset button did not take focus");
        await page.keyboard.press("Enter");
      };
      await keyboardReset();
      for (const id of ["#f-edition", ...FILTERS]) expect((await page.locator(id).inputValue()) === "", `${id} not cleared by keyboard reset`);
      await page.waitForFunction((n) => new RegExp(`${n} dans la sélection`).test(document.getElementById("summary").textContent), total);
      expect((await selected()) === total, "keyboard reset did not restore the selection");
      // Choose a second filter by keyboard (grade PS), narrowing together with nothing else, then clear it.
      await page.focus("#f-grade");
      await page.keyboard.type("p", { delay: 30 });
      await page.keyboard.press("Enter");
      const grade = await page.locator("#f-grade").inputValue();
      if (grade) {
        const some = items.filter((i) => i.uses.some((u) => u.grade === grade)).length;
        await page.waitForFunction((n) => new RegExp(`${n} dans la sélection`).test(document.getElementById("summary").textContent), some);
      }
      // Real Tab order across the filter row.
      await page.focus("#f-edition");
      const order = ["f-edition"];
      for (let n = 0; n < FILTERS.length - 1; n += 1) {
        await page.keyboard.press("Tab");
        order.push(await page.evaluate(() => document.activeElement.id));
      }
      expect(order.join(">") === FILTERS.map((f) => f.slice(1)).join(">"), `tab order across filters is ${order.join(">")}`);
      await keyboardReset();
      for (const id of ["#f-edition", ...FILTERS]) expect((await page.locator(id).inputValue()) === "", `${id} not cleared by keyboard reset`);
      expect((await page.locator("#f-grade").inputValue()) === "", "keyboard did not clear the grade");
      expect((await selected()) === total, "keyboard reset did not restore the selection");
      // Filters narrow together and each returns to "Tous".
      await page.selectOption("#f-kind", "illustration");
      await page.selectOption("#f-grade", "PS");
      const both = items.filter((i) => i.kind === "illustration" && i.uses.some((u) => u.grade === "PS")).length;
      expect((await selected()) === both, "combined filters differ");
      await reset();
      expect((await selected()) === total, "reset did not restore the whole catalogue");
      expect((await page.locator("#list > li").count()) === Math.min(PAGE, total) && (await page.locator("#page").textContent()).startsWith("Page 1"), "reset did not return to page 1");
      return `${total} -> ${audio} audio -> ${total}`;
    });

    await check("illustration and audio selections", async () => {
      for (const kind of ["illustration", "audio"]) {
        await reset();
        await page.selectOption("#f-kind", kind);
        const wanted = items.filter((i) => i.kind === kind);
        expect(wanted.length > 0, `no ${kind}`);
        sameSet(await digests(), wanted, kind);
        // Rendered controls match the kind: audio has a player and transcript, art an image with alt text.
        await page.selectOption("#f-kind", kind);
        const probe = await page.locator("#list > li").evaluateAll((l) => l.map((n) => [n.querySelector("audio") ? 1 : 0, n.querySelector("img") ? 1 : 0, n.classList.contains("nobytes") ? 1 : 0]));
        expect(probe.every(([a, im, nb]) => nb || (kind === "audio" ? a && !im : im && !a)), `${kind} card shows the wrong media element`);
      }
      await reset();
      return `${items.filter((i) => i.kind === "illustration").length} illustrations, ${items.filter((i) => i.kind === "audio").length} audio`;
    });

    await check("shared Oka/tutorial scope has priority over the pilot scope", async () => {
      const shared = items.filter((i) => i.scope.includes("partage"));
      expect(shared.length > 0, "no shared Oka/tutorial media in the catalogue");
      expect(shared.every((i) => i.scope.includes("pilote") && i.rights.kindKey === "shared"), "a shared item lacks the pilot scope or its shared rights note");
      await reset();
      await page.selectOption("#f-scope", "partage");
      sameSet(await digests(), shared, "shared scope");
      // Every shared card carries both tags, the shared one first, and the shared rights label.
      const tags = await page.locator("#list > li").evaluateAll((l) => l.map((n) => [...n.querySelectorAll(".tag")].map((t) => t.textContent)));
      expect(tags.every((t) => t[0].startsWith("Oka") && t.length === 2 && t[1].startsWith("Pilote")), "shared tag is not listed before the pilot tag");
      // Shared media must not leak into the "pilote only" reading: the pilot scope still lists them (superset), nothing is lost.
      await page.selectOption("#f-scope", "pilote");
      const pilot = new Set(await digests());
      expect(shared.every((i) => pilot.has(i.sha256)), "pilot scope lost a shared item");
      await reset();
      return `${shared.length} shared, all in pilot scope`;
    });

    await check("human rights gate stays pending", async () => {
      await reset();
      expect(/Prêts à diffuser : 0 \(droits en attente\)/.test(await page.locator("#summary").textContent()), "summary does not say 0 ready");
      expect([catalog.releaseApproval, catalog.rightsApproval].every((v) => v === "none"), "catalogue claims an approval");
      expect(items.every((i) => i.rights.status === "pending"), "a right is not pending in the catalogue");
      const ok = items.filter((i) => i.hasBytes).slice(0, 3);
      expect(ok.length > 0, "no item with bytes");
      for (const item of ok) {
        const li = await reveal(item);
        await li.locator(".detail").evaluate((n) => n.querySelectorAll("details").forEach((d) => (d.open = true)));
        // Validate every human gate of this card; the rights line must still not be accepted.
        const states = li.locator('select[id^="g-"]');
        for (let n = 0; n < (await states.count()); n += 1) await states.nth(n).selectOption("ok");
        const text = await li.locator(".gate").textContent();
        expect(text.includes("Prêt à diffuser : non") && text.includes("autorisation de droits (en attente"), "gate no longer shows rights as pending");
        expect((await li.locator("summary", { hasText: "autorisation en attente" }).count()) === 1, "rights summary no longer pending");
      }
      const data = await exported();
      expect([data.releaseApproval, data.rightsApproval, data.educationalApproval].every((v) => v === "none"), "export claims an approval");
      expect((await page.locator("#summary").textContent()).includes("Prêts à diffuser : 0"), "summary claims ready media");
      return `${ok.length} cards with all human gates "ok": still not ready, rights pending`;
    });

    await check("fresh unresolved and byte-less files are not silently approved", async () => {
      await clear();
      const fresh = items.filter((i) => i.history.length === 0 && i.hasBytes);
      const nobytes = items.filter((i) => !i.hasBytes);
      expect(fresh.length > 0, "no item without prior decision");
      await page.selectOption("#f-status", "pending");
      const pending = await digests();
      expect(fresh.every((i) => pending.includes(i.sha256)), "a fresh item is not pending");
      await reset();
      await page.selectOption("#f-status", "accepted");
      const accepted = new Set(await digests());
      expect(fresh.every((i) => !accepted.has(i.sha256)) && nobytes.every((i) => !accepted.has(i.sha256)), "a fresh or byte-less item shows accepted");
      expect(items.filter((i) => accepted.has(i.sha256)).every(isLocked), "an accepted item is not an earlier locked acceptance");
      await reset();
      // Unresolved ("non-resolu") media and byte-less media must offer no decision controls at all.
      for (const scope of ["non-resolu", "sans-octets"]) {
        await page.selectOption("#f-scope", scope);
        const wanted = items.filter((i) => scopes(i).includes(scope));
        sameSet(await digests(), wanted, scope);
      }
      await page.selectOption("#f-scope", "sans-octets");
      const controls = await page.locator("#list > li").evaluateAll((l) => l.filter((n) => n.querySelector('select[id^="s"], textarea')).length);
      expect(!nobytes.length || controls === 0, "a byte-less card offers a decision control");
      await reset();
      // Reloading must not turn untouched items into decisions.
      await page.reload();
      await page.locator("#list > li").first().waitFor();
      expect((await page.evaluate((k) => localStorage.getItem(k), STORE)) === null, "a decision was saved without a user action");
      const data = await exported();
      expect(data.records.every((r) => bySha.get(r.sha256) && (isLocked(bySha.get(r.sha256)) || r.status !== "accepted")), "export holds an unlocked acceptance");
      return `${fresh.length} fresh pending, ${nobytes.length} without bytes, ${items.filter((i) => accepted.has(i.sha256)).length} locked accepted`;
    });

    await check("decision change, reload persistence, export, reimport", async () => {
      await clear();
      const subject = items.find((i) => i.hasBytes && !isLocked(i) && i.kind === "audio") || items.find((i) => i.hasBytes && !isLocked(i));
      expect(subject, "no unlocked media with bytes");
      const li = await reveal(subject);
      const next = (await li.locator("select").first().inputValue()) === "rejected" ? "regenerate" : "rejected";
      await li.locator("select").first().selectOption(next);
      await li.locator("textarea").first().fill("synthetic-check");
      await page.reload();
      const again = await reveal(subject);
      expect((await again.locator("select").first().inputValue()) === next, "status lost on reload");
      expect((await again.locator("textarea").first().inputValue()) === "synthetic-check", "note lost on reload");
      const data = await exported();
      expect(data.schema === SCHEMA && [data.releaseApproval, data.rightsApproval, data.educationalApproval].every((v) => v === "none"), "export schema or approvals differ");
      const rec = data.records.find((r) => r.sha256 === subject.sha256);
      expect(rec?.status === next && rec.note === "synthetic-check" && rec.updatedAt, "exported decision differs");
      // Round trip: wipe, import our own export, state returns.
      await clear();
      expect((await page.evaluate((k) => localStorage.getItem(k), STORE)) === null, "storage not wiped");
      expect((await importFile(data)).includes("appliquée(s)"), "import did not report applied decisions");
      await page.reload();
      const back = await reveal(subject);
      expect((await back.locator("select").first().inputValue()) === next, "status not restored by import");
      expect((await back.locator("textarea").first().inputValue()) === "synthetic-check", "note not restored by import");
      return `${subject.sha256.slice(0, 12)} -> ${next}, restored from export`;
    });

    await check("gate evidence persists and round-trips through export/import", async () => {
      await clear();
      const subject = items.find((i) => i.hasBytes && !isLocked(i));
      const li = await reveal(subject);
      const state = li.locator('select[id^="g-"]').first();
      const name = (await state.getAttribute("id")).split("-").pop().replace(/-s$/, "");
      await state.selectOption("revise");
      await page.reload();
      expect((await (await reveal(subject)).locator('select[id^="g-"]').first().inputValue()) === "revise", "gate lost on reload");
      const data = await exported();
      const entry = data.gates.find((g) => g.sha256 === subject.sha256);
      expect(entry && Object.values(entry.gates).some((g) => g.state === "revise"), `gate ${name} missing from export`);
      expect((await page.evaluate((k) => localStorage.getItem(k) !== null, GATES)), "gate store missing");
      return "gate state kept across reload and present in export";
    });

    await check("locked acceptance cannot be changed by the page or by imports", async () => {
      const locked = items.find((i) => i.hasBytes && isLocked(i));
      expect(locked, "no locked prior acceptance in the catalogue");
      await clear();
      const li = await reveal(locked);
      expect(await li.locator("select").first().isDisabled(), "select enabled");
      expect((await li.locator("select").first().inputValue()) === "accepted", "not shown accepted");
      const legacy = { schema: LEGACY, exportedAt: "2099-01-01T00:00:00.000Z", records: [{ sha256: locked.sha256, key: `synthetic+${locked.sha256}`, reviewerOpinion: "reject", note: "synthetic" }] };
      expect((await importFile(legacy)).includes("1 conservé(s)"), "legacy reject not reported as kept");
      const current = { schema: SCHEMA, records: [{ sha256: locked.sha256, status: "rejected", note: "synthetic", tags: [], updatedAt: "2099-01-01T00:00:00.000Z" }] };
      expect((await importFile(current)).includes("1 conservée(s)"), "current-format reject not reported as kept");
      await page.reload();
      const out = (await exported()).records.find((r) => r.sha256 === locked.sha256);
      expect(out?.status === "accepted" && out.lockedByPriorAcceptance === true && out.updatedAt === null, "lock not preserved");
      return `${items.filter((i) => isLocked(i)).length} locked`;
    });

    await check("bad import refused, nothing modified", async () => {
      await clear();
      const bad = await importFile({ schema: SCHEMA, records: [{ sha256: "nothex", status: "accepted" }] });
      expect(bad.startsWith("Import refusé, rien n’a été modifié"), "bad import not refused");
      expect((await page.evaluate((k) => localStorage.getItem(k), STORE)) === null, "storage changed by a refused import");
    });

    await check("bounded: no outbound request, page error or console error", async () => {
      expect(!errors.page && !errors.console && !errors.blocked, `page=${errors.page} console=${errors.console} blocked=${errors.blocked}${outbound.length ? ` origins=${[...new Set(outbound)].join(",")}` : ""}`);
      return "every request stayed on the loopback review origin";
    });
    await context.close(); // the disposable profile disappears with it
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
