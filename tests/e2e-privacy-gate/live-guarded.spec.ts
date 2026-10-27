/**
 * Privacy gate, LIVE PATH GUARDED (B3-E2E-EARLY-SECRET-ASSERTION): the SAME fixture and
 * helpers as the live MFA specs (support/live `liveTest` + guarded context, support/mfa
 * readers and fillSecret, support/live `http`) against the gate's fake server, whose
 * values this worker never receives except through the answers. Every test fails on
 * purpose BEFORE any helper reads a value (early visibility/text assertions, an action
 * timeout, a test timeout, cookies, a failing request carrying a Cookie, a helper body, a
 * late answer, a typed value). The gate asserts non-zero exit, kept locations and NO value
 * in any channel. NON-SECRET random values only.
 */
import "../e2e/support/secrets";
import { expect } from "@playwright/test";
import { guardOf, http, liveTest, test } from "../e2e/support/live";
import { fillSecret } from "../e2e/support/mfa";

test.use({ screenshot: "off", trace: "off", video: "off" });

liveTest("live hidden manual key, early visibility assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator("#mfa-manual-key")).toBeVisible({ timeout: 1000 }); // LIVE-ASSERTION-LINE
});

liveTest("live hidden QR, early visibility assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator(".qr-box img")).toBeVisible({ timeout: 1000 });
});

liveTest("live recovery codes, early text assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator(".code-list")).toHaveText("aucun", { timeout: 1000 });
});

liveTest("live manual key text, early text assertion", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator("#mfa-manual-key")).toHaveText("0000", { timeout: 1000 });
});

liveTest("live action failure on the hidden key", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await page.locator("#mfa-manual-key").click({ timeout: 1000 });
});

liveTest("live test timeout while waiting on the hidden key", async ({ page }, info) => {
  info.setTimeout(6000);
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  // No action timeout: the TEST timeout ends this wait.
  await page.locator("#mfa-manual-key").click({ timeout: 0 });
});

liveTest("live Set-Cookie values in a failing assertion", async ({ page, context }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  expect(await context.cookies()).toEqual([]);
});

liveTest("live request Cookie on a request that throws", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  const cookie = await page.evaluate(() => {
    (window as unknown as { setJsCookie: () => void }).setJsCookie();
    return document.cookie;
  });
  await http("GET", "/api/v1/hangup", { cookie });
});

liveTest("live helper answer body in a failing assertion", async () => {
  const r = await http("POST", "/api/v1/mfa/enrollment/start", { json: {} });
  expect(r.text).toBe("");
});

liveTest("live late answer delivered after the guard registered it", async ({ page, context }) => {
  const late = guardOf(context).plan("/api/v1/mfa/enrollment/start", "late");
  await page.goto("/live");
  await late.fetched;
  late.release();
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  await expect(page.locator("#mfa-manual-key")).toHaveText("0000", { timeout: 1000 });
});

liveTest("live lost answer: the dropped body never reaches the browser and is registered", async ({ page, context }) => {
  const lost = guardOf(context).plan("/api/v1/mfa/enrollment/start", "after-garble");
  await page.goto("/live");
  expect(await lost.server).toBe(200);
  await expect(page.locator("body[data-ready='lost']")).toHaveCount(1);
  const again = await http("POST", "/api/v1/mfa/enrollment/start", { json: {} });
  expect(again.text).toBe("");
});

liveTest("live typed value read from the page, failing fill", async ({ page }) => {
  await page.goto("/live");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
  const typed = ((await page.locator("#typed-source").textContent()) ?? "").trim();
  await fillSecret(page, "#mfa-first", typed, "saisie");
  await expect(page.locator("#mfa-first")).toHaveValue("000000", { timeout: 1000 });
});
