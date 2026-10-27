/**
 * Visual / accessibility self-check used by the Phase 3B E2E specs: the same checks as the
 * Phase 3A visual suite (no horizontal overflow, one h1 / one main / lang fr, named
 * controls, 24 px targets, image alt, axe-core WCAG 2.x A/AA tags). Screenshots go to the
 * git-ignored docs/phase3b/evidence/local; only a curated subset is ever committed.
 * Claude self-checks, not a WCAG certification and not Codex's browser review.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const VIEWPORTS = [
  { w: 360, h: 800 },
  { w: 390, h: 844 },
  { w: 768, h: 1024 },
  { w: 1440, h: 900 },
];
export const OUT_3B = path.resolve("docs/phase3b/evidence/local");
const reports = new Map<string, Record<string, unknown>[]>();

/** `report`: the JSON file (in test-results/) collecting this spec's audits. */
export async function audit(page: Page, name: string, vp: { w: number; h: number }, report = "children-a11y-results.json") {
  const results = reports.get(report) ?? [];
  reports.set(report, results);
  mkdirSync(OUT_3B, { recursive: true });
  await page.setViewportSize({ width: vp.w, height: vp.h });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const structure = await page.evaluate(() => ({
    h1: document.querySelectorAll("h1").length,
    main: document.querySelectorAll("main").length,
    lang: document.documentElement.lang,
    unnamedControls: [...document.querySelectorAll("button, a[href], input, select, textarea")].filter((el) => {
      const e = el as HTMLElement;
      const label = e.getAttribute("aria-label") || e.textContent?.trim() || (e as HTMLInputElement).labels?.[0]?.textContent?.trim();
      return !label && e.getAttribute("type") !== "hidden";
    }).length,
    smallTargets: [...document.querySelectorAll("button, .btn, .nav a, .tabbar a, .kid-nav a, .kid-chooser button")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.width < 24 || r.height < 24);
    }).length,
    imagesWithoutAlt: [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).length,
  }));
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const file = `${name}_${vp.w}x${vp.h}.png`;
  await page.screenshot({ path: path.join(OUT_3B, file), fullPage: false });
  results.push({ name, viewport: `${vp.w}x${vp.h}`, overflow, ...structure, axeViolations: axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), screenshot: file });
  writeFileSync(path.resolve("test-results", report), JSON.stringify(results, null, 1));
  expect(overflow, `${name} ${vp.w} horizontal overflow`).toBeLessThanOrEqual(0);
  expect(structure, `${name} ${vp.w} structure`).toMatchObject({ h1: 1, main: 1, lang: "fr", unnamedControls: 0, smallTargets: 0, imagesWithoutAlt: 0 });
  expect(axe.violations, `${name} ${vp.w} axe`).toEqual([]);
}

/**
 * Phase 3B.3: the same layout / accessibility checks for screens that SHOW one-time MFA
 * material (manual key + QR, recovery codes), with NO media: no screenshot, and only
 * numbers, booleans and axe rule ids/impacts/node COUNTS are kept or asserted (never node
 * HTML, targets or text). `secret` lists selectors of the secret elements, each of which
 * must fit its box and the viewport. Run it inside a guarded liveTest only.
 */
export async function auditNoMedia(page: Page, name: string, vp: { w: number; h: number }, secret: string[], report: string) {
  const results = reports.get(report) ?? [];
  reports.set(report, results);
  await page.setViewportSize({ width: vp.w, height: vp.h });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const structure = await page.evaluate(() => ({
    h1: document.querySelectorAll("h1").length,
    main: document.querySelectorAll("main").length,
    lang: document.documentElement.lang === "fr",
    unnamedControls: [...document.querySelectorAll("button, a[href], input, select, textarea")].filter((el) => {
      const e = el as HTMLElement;
      const label = e.getAttribute("aria-label") || e.textContent?.trim() || (e as HTMLInputElement).labels?.[0]?.textContent?.trim();
      return !label && e.getAttribute("type") !== "hidden";
    }).length,
    smallTargets: [...document.querySelectorAll("button, .btn")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.width < 24 || r.height < 24);
    }).length,
    imagesWithoutAlt: [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).length,
  }));
  // Each secret element: present, not clipped inside its own box, inside the viewport.
  const fit = await page.evaluate((sels) => {
    return sels.map((s) => {
      const els = [...document.querySelectorAll(s)] as HTMLElement[];
      return {
        present: els.length > 0,
        clipped: els.filter((e) => e.scrollWidth > e.clientWidth + 1).length,
        outside: els.filter((e) => {
          const r = e.getBoundingClientRect();
          return r.left < 0 || r.right > window.innerWidth + 0.5;
        }).length,
      };
    });
  }, secret);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const axeIds = axe.violations.map((v) => ({ id: v.id, impact: v.impact ?? null, nodes: v.nodes.length }));
  results.push({ name, viewport: `${vp.w}x${vp.h}`, overflow, ...structure, secretFit: fit, axeViolations: axeIds, screenshot: null });
  writeFileSync(path.resolve("test-results", report), JSON.stringify(results, null, 1));
  expect(overflow <= 0, `${name} ${vp.w} horizontal overflow`).toBe(true);
  expect(structure.h1 === 1 && structure.main === 1 && structure.lang && structure.unnamedControls === 0 && structure.smallTargets === 0 && structure.imagesWithoutAlt === 0, `${name} ${vp.w} structure`).toBe(true);
  expect(fit.every((f) => f.present && f.clipped === 0 && f.outside === 0), `${name} ${vp.w} secret elements fit`).toBe(true);
  expect(axeIds.map((v) => v.id), `${name} ${vp.w} axe rule ids`).toEqual([]);
}
