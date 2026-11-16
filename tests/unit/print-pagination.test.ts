/**
 * PRINT-PAGINATION-01 (September 2026 revision n°1, genuine A4 exports): near-empty pages holding only a competency tail
 * (GS 09-03, GS 09-07) or only the illustration provenance (PS 09-08), because every editorial card was kept whole.
 * Checked here statically, as phase3e-print.test.ts does: the lesson-body print rules, their scope and the markup they
 * select. Chromium applies them in the editorial E2E (computed print styles of the lesson preview and of the revision
 * page); the paired A4 PDFs of the 44 lessons come from the private print-remediation harness.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityGuide } from "@/components/learning/LessonGuide";
import { syntheticLesson } from "../fixtures/editorial/package";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const CSS = read("src/app/globals.css");
const PAGE = read("src/app/pedagogie/revision/[revisionId]/lecon/[level]/[date]/page.tsx");

/** The complete text of one top-level at-rule block. */
function block(css: string, head: string): string {
  const start = css.indexOf(head);
  if (start < 0 || css.indexOf(head, start + 1) >= 0) throw new Error(`expected exactly one ${head}`);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error(`unterminated ${head}`);
}
const PRINT = block(CSS, "@media print {");

/** The lesson-body rules, as accepted after Codex QA. */
const LESSON_RULES = [
  ".ed-lesson .card { break-inside: auto; box-decoration-break: clone; -webkit-box-decoration-break: clone; }",
  ".ed-lesson :is(h2, h3, h4) + * { break-before: avoid; }",
  ".ed-lesson .ed-activity > .stack:last-child, .ed-lesson .list-dots.small, .ed-lesson .kv-table, .ed-lesson .budget { break-inside: avoid; }",
  ".ed-lesson .budget { break-after: avoid; }",
  ".ed-lesson .list-dots.small { break-before: avoid; }",
  ".ed-lesson .ed-activity > h3 + p + .stack, .ed-lesson .ed-activity > h3 + p + .stack > .steps:first-child { break-before: avoid; }",
  ".ed-lesson p, .ed-lesson li, .ed-lesson dd { orphans: 3; widows: 3; }",
];

describe("PRINT-PAGINATION-01: lesson-body print rules", () => {
  it("are print-only, scoped to the lesson body, and come after the accepted whole-card rule they refine", () => {
    const keep = PRINT.indexOf("  .ed-main .card, .ed-main .say, .ed-main .notice, .ed-main .banner { background: transparent; break-inside: avoid; }\n");
    expect(keep).toBeGreaterThan(0);
    for (const r of LESSON_RULES) {
      expect(PRINT.indexOf(`\n  ${r}\n`), r).toBeGreaterThan(keep);
      expect(CSS.split(r).length - 1, r).toBe(1);
    }
    // No new .ed-main rule (package, revision and dashboard prints): the 8 accepted ones of c61fde5 only. No forced break.
    expect(PRINT.match(/^ {2}\.ed-main [^\n]*\{/gm)).toHaveLength(8);
    expect(PRINT).not.toMatch(/break-(before|after|inside):\s*(page|always|left|right|recto|verso|column)|page-break-/);
  });

  it("select the actual markup: the lesson body wrapper, and an activity that opens with title, duration line, then its guide starting with the steps", () => {
    expect(PAGE).toContain('<div className="stack-lg ed-lesson">');
    expect(PAGE).toMatch(/className="card stack ed-activity"[^>]*>\s*<h3 [^>]*>[\s\S]*?<\/h3>\s*<p className="small muted">[\s\S]*?<\/p>\s*<ActivityGuide /);
    expect(PAGE).toMatch(/<div className="stack">\s*<h4>Compétences servies<\/h4>[\s\S]*?<\/div>\s*<\/article>/);
    const lesson = syntheticLesson("PS", "2026-09-03", [{ kind: "focus", competencyId: "TK-PS-LNG-ORA-01", readinessCheck: false }]);
    const html = renderToStaticMarkup(createElement(ActivityGuide, { activity: lesson.activities[0]! }));
    expect(html).toMatch(/^<div class="stack"><ol class="steps"><li>/);
  });
});
