/**
 * 07-B.1 visual regression (Brave phone pass, 2026-12-08): the Oka sidebar-column tint must not be drawn below 900px,
 * where the sidebar is hidden (globals.css drops the column background there; a more specific Oka rule outside a
 * desktop media query painted a 236px band and a vertical line across phone pages).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(import.meta.dirname, "../../src/app/styles/oka-theme.css"), "utf8");

describe("oka-theme.css sidebar column on phones", () => {
  it("every .app column gradient sits inside a min-width: 900px media block", () => {
    const lines = css.split("\n");
    const hits = lines.map((l, i) => [l, i] as const).filter(([l]) => /\.app\s*\{[^}]*linear-gradient\([^)]*--sidebar-w/.test(l));
    expect(hits.length).toBeGreaterThan(0);
    for (const [l] of hits) expect(l).toMatch(/^@media \(min-width: 900px\) \{/);
  });
});
