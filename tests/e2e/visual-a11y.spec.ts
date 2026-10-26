/**
 * Automated visual / accessibility checks at the four required viewports. Screenshots
 * go to docs/phase3a/evidence/local (git-ignored); a curated subset is copied into the
 * committed evidence folder by scripts/e2e/curate-evidence.ts. These are Claude
 * self-checks with axe-core, not a WCAG certification and not Codex's browser review.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { adultWithHousehold, fictionalEmail, linkFromInbox, login, register, resetRateLimits } from "./support";

const VIEWPORTS = [
  { w: 360, h: 800 },
  { w: 390, h: 844 },
  { w: 768, h: 1024 },
  { w: 1440, h: 900 },
];
const OUT = path.resolve("docs/phase3a/evidence/local");
const results: Record<string, unknown>[] = [];

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(() => {
  writeFileSync(path.resolve("test-results/visual-a11y-results.json"), JSON.stringify(results, null, 1));
});

async function audit(page: Page, name: string, vp: { w: number; h: number }) {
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
    smallTargets: [...document.querySelectorAll("button, .btn, .nav a, .tabbar a")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.width < 24 || r.height < 24);
    }).length,
    imagesWithoutAlt: [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).length,
  }));
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const file = `${name}_${vp.w}x${vp.h}.png`;
  await page.screenshot({ path: path.join(OUT, file), fullPage: false });
  results.push({ name, viewport: `${vp.w}x${vp.h}`, overflow, ...structure, axeViolations: axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), screenshot: file });
  expect(overflow, `${name} ${vp.w} horizontal overflow`).toBeLessThanOrEqual(0);
  expect(structure).toMatchObject({ h1: 1, main: 1, lang: "fr", unnamedControls: 0, smallTargets: 0, imagesWithoutAlt: 0 });
  expect(axe.violations, `${name} ${vp.w} axe`).toEqual([]);
}

test.describe("public pages", () => {
  for (const [name, url] of [
    ["landing", "/"],
    ["register", "/inscription"],
    ["login", "/connexion"],
    ["forgot", "/mot-de-passe-oublie"],
    ["verification-waiting", "/verification"],
    ["privacy-draft", "/confidentialite"],
  ] as const) {
    test(`${name} at 4 viewports`, async ({ page }) => {
      await page.goto(url);
      for (const vp of VIEWPORTS) await audit(page, name, vp);
    });
  }
});

test("parent shell (empty children, household, account, onboarding) at 4 viewports", async ({ page, request }) => {
  await resetRateLimits();
  await adultWithHousehold(page, request, "visual", "Foyer Visuel");
  for (const [name, url] of [
    ["parent-children-empty", "/app"],
    ["parent-household", "/app/foyer"],
    ["parent-account", "/app/compte"],
  ] as const) {
    await page.goto(url);
    for (const vp of VIEWPORTS) await audit(page, name, vp);
  }
});

test("onboarding form at 4 viewports", async ({ page, request }) => {
  await resetRateLimits();
  const email = fictionalEmail("onb");
  await register(page, email);
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await login(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);
  for (const vp of VIEWPORTS) await audit(page, "onboarding", vp);
});

test("keyboard: skip link first, visible focus, error summary focused and linked", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/inscription");
  await page.keyboard.press("Tab");
  const first = await page.evaluate(() => ({ text: document.activeElement?.textContent?.trim(), cls: document.activeElement?.className }));
  expect(first).toEqual({ text: "Aller au contenu", cls: "skip-link" });
  await expect(page.locator(".skip-link")).toBeInViewport();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("main");

  // Submitting the empty form focuses one summary listing every problem.
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  const summary = page.locator("#reg-sum");
  await expect(summary).toBeFocused();
  await expect(summary.getByRole("link")).toHaveCount(4);
  await expect(page.locator("#reg-email")).toHaveAttribute("aria-invalid", "true");
  const describedBy = await page.locator("#reg-email").getAttribute("aria-describedby");
  expect(describedBy).toContain("reg-email-err");
  await page.screenshot({ path: path.join(OUT, "register-errors_390x844.png") });
  await summary.getByRole("link").first().click();
  await expect(page.locator("#reg-email")).toBeFocused();
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).toBe("solid");

  // Show / hide password toggle is a pressed-state button controlling the field.
  const toggle = page.getByRole("button", { name: /Afficher le mot de passe/ });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(page.locator("#reg-pw")).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: /Masquer le mot de passe/ })).toHaveAttribute("aria-pressed", "true");

  // The draft privacy notice opens in a modal dialog before consent and returns focus.
  await page.getByRole("button", { name: "Lire la politique de confidentialité (projet)" }).click();
  const dialog = page.getByRole("dialog", { name: "Politique de confidentialité (projet)" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Projet de texte, non validé juridiquement.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Lire la politique de confidentialité (projet)" })).toBeFocused();
});

test("loading state: the submit button is disabled and busy while the request runs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/mot-de-passe-oublie");
  await page.route("**/api/v1/auth/request-password-reset", async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.getByLabel("Adresse e-mail").fill("e2e.loading@exemple.test");
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  const busy = page.getByRole("button", { name: "Envoi…" });
  await expect(busy).toBeDisabled();
  await expect(busy).toHaveAttribute("aria-busy", "true");
  await page.screenshot({ path: path.join(OUT, "forgot-loading_390x844.png") });
  await expect(page.getByText("Si un compte existe pour cette adresse")).toBeVisible();
});

test("reduced motion removes the page transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const anim = await page.evaluate(() => getComputedStyle(document.querySelector("main")!).animationName);
  expect(anim).toBe("none");
});

test("mobile navigation: bottom tab bar with the current section marked", async ({ page, request }) => {
  await resetRateLimits();
  await adultWithHousehold(page, request, "nav", "Foyer Nav");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/foyer");
  const tabbar = page.getByRole("navigation", { name: "Navigation principale (mobile)" });
  await expect(tabbar).toBeVisible();
  await expect(tabbar.getByRole("link", { name: "Foyer" })).toHaveAttribute("aria-current", "page");
  await tabbar.getByRole("link", { name: "Compte" }).click();
  // Phase 3B.2 (correction R44): family links name the displayed household (?foyer=).
  const me = (await (await page.request.get("/api/v1/me")).json()) as { memberships: { householdId: string }[] };
  await expect(page).toHaveURL(new RegExp(`/app/compte\\?foyer=${me.memberships[0]!.householdId}$`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("navigation", { name: "Navigation principale", exact: true })).toBeVisible();
  await expect(tabbar).toBeHidden();
});
