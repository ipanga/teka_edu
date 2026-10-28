/**
 * Privacy gate, LEARNING POSITIVE CONTROL (unsafe on purpose): the same scenarios as
 * learning-guarded.spec.ts with Playwright's own `test`, no guarded context and raw requests:
 * the worker output wrapper is installed but no answer is registered. Proves that each
 * channel really carries the private learning values (note, its lines, name, ids, cursor)
 * when the guard is absent. NON-SECRET random fictional values only; never used by a real spec.
 * Fix 04 (C4-SOURCE-CODEFRAME-PRIVATE): the last test writes the gate's FIXED fictional name
 * (learning-source-private.ts) literally next to its failing line, registered and inside a
 * redacting secretStep, as learning.spec.ts did: Playwright's code frames still copy it.
 */
import { registerPrivate, secretStep } from "../e2e/support/secrets";
import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";

test.use({ screenshot: "off", trace: "off", video: "off" });

const BASE = process.env.E2E_BASE_URL ?? "";

const ready = async (page: Page) => {
  await page.goto("/learn");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
};

const apiUrls = (page: Page) => page.evaluate(() => performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname + new URL(e.name).search));

test("learning note, early text assertion", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#note")).toHaveText("aucune note", { timeout: 1000 });
});

test("learning child name, early text assertion", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#name")).toHaveText("Personne", { timeout: 1000 });
});

test("learning observation id attribute", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#obs")).toHaveAttribute("data-id", "aucun", { timeout: 1000 });
});

test("learning correction link", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#link")).toHaveAttribute("href", "#aucun", { timeout: 1000 });
});

test("learning cursor and child id in request URLs", async ({ page }) => {
  await ready(page);
  expect(await apiUrls(page)).toEqual([]);
});

test("learning helper answer body in a deep equality", async ({ page }) => {
  await ready(page);
  const first = (await apiUrls(page))[0] ?? "/";
  const api = await playwrightRequest.newContext({ baseURL: BASE });
  const r = await api.fetch(first);
  expect(JSON.parse(await r.text())).toEqual({ observations: [] });
});

test("learning note typed into a form, failing value", async ({ page }) => {
  await ready(page);
  const note = (await page.locator("#note").textContent()) ?? "";
  await page.locator("#typed").fill(note);
  await expect(page.locator("#typed")).toHaveValue("vide", { timeout: 1000 });
});

test("learning note line in a locator, action failure", async ({ page }) => {
  await ready(page);
  const line = ((await page.locator("#note").textContent()) ?? "").split("\n")[0] ?? "";
  await page.getByText(line, { exact: true }).nth(3).click({ timeout: 1000 });
});

test("learning observation id in the page URL", async ({ page }) => {
  await ready(page);
  const id = (await page.locator("#obs").getAttribute("data-id")) ?? "";
  await page.goto(`/learn#${id}`);
  await expect(page).toHaveURL(/aucun$/, { timeout: 1000 });
});

test("learning history read transformed after the real read", async ({ page }) => {
  // The same transformed read WITHOUT the guard: nothing is registered.
  let first = true;
  await page.route(/\/api\/v1\/children\/[^/]+\/observations$/, async (route) => {
    if (!first) return route.continue();
    first = false;
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/"recordedAt":"[^"]*"/, '"recordedAt":"2026-13-01T10:00:00.000Z"') });
  });
  await ready(page);
  await expect(page.locator("#note")).toHaveText("aucune note", { timeout: 1000 });
});

test("learning private value used next to the failing line, written in the spec source", async ({ page }) => {
  await secretStep("source literal", async () => {
    registerPrivate("Ondine-Wémba Kitenge Lusamba");
    await ready(page);
    await expect(page.locator("#name")).toHaveText("Personne", { timeout: 1000 });
    await expect(page.getByRole("heading", { name: "Progression de Ondine-Wémba Kitenge Lusamba" })).toBeVisible();
  });
});
