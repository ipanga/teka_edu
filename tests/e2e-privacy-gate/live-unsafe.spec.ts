/**
 * Privacy gate, LIVE PATH POSITIVE CONTROL (unsafe on purpose): the same scenarios as
 * live-guarded.spec.ts with the pattern found by Root (B3-E2E-EARLY-SECRET-ASSERTION): the
 * worker redaction is installed, but values are registered only AFTER the page shows them
 * (late DOM read, never reached because the test fails first), requests are raw. Proves
 * that each channel really carries the values when the guard is absent. NON-SECRET random
 * values only; never used by a real spec.
 */
import { registerSecret, secretStep } from "../e2e/support/secrets";
import { expect, request as playwrightRequest, test } from "@playwright/test";

test.use({ screenshot: "off", trace: "off", video: "off" });

const BASE = process.env.E2E_BASE_URL ?? "";

function lateRead(text: string | null): void {
  if (text && text.length >= 6) registerSecret(text);
}

test("live hidden manual key, early visibility assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator("#mfa-manual-key")).toBeVisible({ timeout: 1000 });
  lateRead(await page.locator("#mfa-manual-key").textContent());
});

test("live hidden QR, early visibility assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator(".qr-box img")).toBeVisible({ timeout: 1000 });
});

test("live recovery codes, early text assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator(".code-list")).toHaveText("aucun", { timeout: 1000 });
});

test("live manual key text, early text assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator("#mfa-manual-key")).toHaveText("0000", { timeout: 1000 });
});

test("live action failure on the hidden key", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await page.locator("#mfa-manual-key").click({ timeout: 1000 });
});

test("live test timeout while waiting on the hidden key", async ({ page }) => {
  test.setTimeout(6000);
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  // No action timeout: the TEST timeout ends this wait.
  await page.locator("#mfa-manual-key").click({ timeout: 0 });
});

test("live Set-Cookie values in a failing assertion", async ({ page, context }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  expect(await context.cookies()).toEqual([]);
});

test("live request Cookie on a request that throws", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  const cookie = await page.evaluate(() => {
    (window as unknown as { setJsCookie: () => void }).setJsCookie();
    return document.cookie;
  });
  const api = await playwrightRequest.newContext({ baseURL: BASE });
  await api.fetch("/api/v1/hangup", { headers: { cookie } });
});

test("live helper answer body in a failing assertion", async () => {
  const api = await playwrightRequest.newContext({ baseURL: BASE });
  const r = await api.fetch("/api/v1/mfa/enrollment/start", { method: "POST", data: "{}" });
  expect(await r.text()).toBe("");
});

test("live late answer delivered after the guard registered it", async ({ page }) => {
  await page.route("**/api/v1/mfa/enrollment/start", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res });
  });
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator("#mfa-manual-key")).toHaveText("0000", { timeout: 1000 });
});

test("live lost answer: the dropped body never reaches the browser and is registered", async ({ page }) => {
  let dropped = "";
  await page.route("**/api/v1/mfa/enrollment/start", async (route) => {
    const res = await route.fetch();
    dropped = await res.text();
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"status":' });
  });
  await page.goto("/live");
  await expect(page.locator("body[data-ready='lost']")).toHaveCount(1);
  expect(dropped).toBe("");
});

test("live typed value read from the page, failing fill", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  const typed = ((await page.locator("#typed-source").textContent()) ?? "").trim();
  await secretStep("saisie", async () => {
    await page.locator("#mfa-first").fill(typed);
  });
  await expect(page.locator("#mfa-first")).toHaveValue("000000", { timeout: 1000 });
});
