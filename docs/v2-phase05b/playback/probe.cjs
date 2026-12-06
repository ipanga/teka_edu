/**
 * Phase 05-B override of docs/v2-phase04/tools/probe-batch-day.cjs (read, never written). LOCAL lab on 4393 only.
 *
 *   TEKA_P05B_SEED=/abs/seed.json node docs/v2-phase05b/playback/probe.cjs YYYY-MM-DD FIXTURE.json OUTDIR   (cwd: repo root)
 *
 * Plays only the corrected grades of that day and expects the seeded version 2 edition, pins included. It writes
 * runs. Each override must match the original exactly once, otherwise nothing runs.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const original = path.resolve(__dirname, "../../v2-phase04/tools/probe-batch-day.cjs");
let source = fs.readFileSync(original, "utf8");

function override(from, to) {
  if (source.split(from).length !== 2) throw new Error(`probe override no longer matches once: ${from.slice(0, 60)}`);
  source = source.replace(from, () => to);
}

// Kept as source text: it runs inside the original module and uses its readJson, check, day and report.
const LOAD_EXPECTED = `function loadExpected() {
  const seed = readJson(process.env.TEKA_P05B_SEED);
  check(seed.committed === true && seed.evidence === "SYNTHETIC_TEST_EVIDENCE", "a committed synthetic seed receipt");
  const bytes = fs.readFileSync("content/v2/phase05b/generated/lessons.json");
  check(crypto.createHash("sha256").update(bytes).digest("hex") === seed.lessonsSha256, "lessons.json is the seeded build");
  const own = JSON.parse(bytes).editions.filter((e) => e.plannedDate === day);
  check(own.length > 0, "a corrected lesson is planned on this exact date");
  report.expectedGrades = own.map((e) => e.grade);
  return Object.fromEntries(own.map((e) => {
    const rows = seed.lessons.filter((l) => l.date === day && l.grade === e.grade);
    check(rows.length === 1, "one seeded edition for this exact date and grade");
    check(Number.isInteger(rows[0].previousVersion) && rows[0].newVersion === rows[0].previousVersion + 1 && [2, 3].includes(rows[0].newVersion), "receipt records previous and new version (new = previous + 1)");
    return [e.grade, { lessonId: rows[0].lessonKey, editionId: rows[0].editionId, version: rows[0].newVersion, lesson: e.lesson }];
  }));
}
`;

const start = source.indexOf("function loadExpected() {");
const end = source.indexOf("/* ------------------------------------------------------------------ accepted baseline");
if (start < 0 || end <= start) throw new Error("probe override: loadExpected not found");
source = source.slice(0, start) + LOAD_EXPECTED + "\n" + source.slice(end);

override('const ORIGIN = "http://localhost:4369";', 'const ORIGIN = "http://localhost:4393";');
// Sep 3 is corrected too: no accepted-baseline branch.
override('const BASELINE_DAY = "2026-09-03";', 'const BASELINE_DAY = "none";');
override("const exact = day === BASELINE_DAY;", "const exact = true;");
override(
  'if (exact) check(isDeepStrictEqual(session.media, expected.media), "served media equals the accepted edition");',
  'check(session.lesson.version === expected.version && plan.lessonVersionId === expected.editionId, "the seeded edition at its receipt version is served");',
);
override("for (const grade of GRADES) {\n      const child", "for (const grade of Object.keys(expected)) {\n      const child");
override('GRADES.every((g) => report.grades[g]?.result === "passed")', 'report.expectedGrades?.length > 0 && report.expectedGrades.every((g) => report.grades[g]?.result === "passed")');
override("`${day}-b${batch}${SUFFIX}.json`", "`${day}-p05b${SUFFIX}.json`");

// Geometry diagnostic (2026-12-06). Numbers, tags and class names only: no text, ids, attributes, URLs or child data.
// Runs on every sort_by_group screen at each size, and on any other screen that overflows. Appended to
// report.geometry and written to DAY-p05b-geometry[-ENGINE].json next to the receipts. It never changes a verdict.
const GEOMETRY = `
async function geometry(page, grade, stage, size) {
  const data = await page.evaluate(() => {
    const W = window.innerWidth;
    const de = document.documentElement;
    const r = (b) => ({ l: +b.left.toFixed(1), r: +b.right.toFixed(1), t: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) });
    const safe = (c) => /^[A-Za-z_-]{1,40}[0-9]{0,3}$|^[a-z]+(?:[_-]{1,2}[a-z0-9]{1,20}){1,5}$/.test(c);
    const describe = (el) => {
      const cs = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(), classes: [...el.classList].filter(safe), rect: r(el.getBoundingClientRect()),
        scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
        fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing,
        margin: cs.margin, padding: cs.padding, display: cs.display, width: cs.width, minWidth: cs.minWidth, maxWidth: cs.maxWidth,
        overflowWrap: cs.overflowWrap, wordBreak: cs.wordBreak, hyphens: cs.hyphens, whiteSpace: cs.whiteSpace,
      };
    };
    const visible = (el) => { const cs = getComputedStyle(el); const b = el.getBoundingClientRect(); return cs.display !== "none" && cs.visibility !== "hidden" && b.width > 0 && b.height > 0; };
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (!visible(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.right > W + 1 || b.left < -1) out.push(el);
    }
    // Innermost offenders only: an element containing another listed element is a container, not the cause.
    const causes = out.filter((el) => !out.some((o) => o !== el && el.contains(o)));
    const media = [];
    try {
      for (const sheet of document.styleSheets) {
        let rules; try { rules = sheet.cssRules; } catch { continue; }
        for (const rule of rules) if (rule.type === CSSRule.MEDIA_RULE && window.matchMedia(rule.conditionText || rule.media.mediaText).matches) media.push(rule.conditionText || rule.media.mediaText);
      }
    } catch { /* diagnostics only */ }
    const sortCards = [...document.querySelectorAll(".step--choice button.discover-card[aria-pressed]:has(.discover-card__label)")].map((button) => {
      const label = button.querySelector(".discover-card__label");
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0).map(r);
      const tokens = label.textContent.trim().split(/\\s+/).filter(Boolean);
      return {
        button: describe(button), label: describe(label), lineCount: lines.length, tokenCount: tokens.length,
        longestTokenChars: Math.max(0, ...tokens.map((t) => t.length)), lines,
        brokenMidWord: lines.length > tokens.length, labelOverflowsX: label.scrollWidth > label.clientWidth + 1,
      };
    });
    return {
      innerWidth: W, clientWidth: de.clientWidth, scrollWidth: de.scrollWidth, bodyScrollWidth: document.body.scrollWidth,
      devicePixelRatio: window.devicePixelRatio, mediaMatched: [...new Set(media)],
      htmlFontSize: getComputedStyle(de).fontSize, overflowing: causes.slice(0, 12).map(describe), overflowingCount: out.length, sortCards,
    };
  });
  report.geometry = report.geometry ?? [];
  report.geometry.push({ grade, stage, size, ...data });
  fs.writeFileSync(path.join(outDir, day + "-p05b-geometry" + SUFFIX + ".json"), JSON.stringify(report.geometry, null, 2));
}
`;
override("async function shoot(page, grade, stage) {", GEOMETRY + "\nasync function shoot(page, grade, stage) {");
override(
  "    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no horizontal overflow at ${size} (${stage})`);",
  "    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);\n    if (stage === \"sort_by_group\" || !fits) await geometry(page, grade, stage, size).catch(() => {});\n    check(fits, `no horizontal overflow at ${size} (${stage})`);",
);

const [day, fixtureFile, outDir] = process.argv.slice(2);
// The original takes DAY BATCH FIXTURE OUTDIR; the batch number is unused here.
process.argv = [process.argv[0], original, day, "1", fixtureFile, outDir];

const probe = new Module(original, module);
probe.filename = original;
probe.paths = Module._nodeModulePaths(path.dirname(original));
probe._compile(source, original);
