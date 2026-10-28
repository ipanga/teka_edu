/**
 * Privacy gate, LEARNING GUARDED (Phase 3C.4): the SAME fixture and helpers as the live
 * learning specs (support/live `liveTest` + guarded context, `http`) against the gate's fake
 * learning server, whose PRIVATE fictional values (a multi-line accented French note with
 * narrow no-break spaces, a non-Latin child name, a NAMED observation id, a correction-link
 * id, an opaque history cursor, a child id in API paths) this worker never receives except
 * through the answers. Every test fails on purpose BEFORE any helper reads a value. The gate
 * asserts non-zero exit, kept locations and NO piece of any value in any channel, under the
 * default and the GitHub reporters. NON-SECRET random values only, plus one fixed fictional
 * name imported from learning-source-private.ts (the source code-frame control, fix 04).
 */
import { registerPrivate } from "../e2e/support/secrets";
import { expect, type Page } from "@playwright/test";
import { http, liveTest, test } from "../e2e/support/live";
import { GATE_SOURCE_NAME } from "./learning-source-private";

test.use({ screenshot: "off", trace: "off", video: "off" });

const ready = async (page: Page) => {
  await page.goto("/learn");
  await expect(page.locator("body[data-ready='1']")).toHaveCount(1);
};

const apiUrls = (page: Page) => page.evaluate(() => performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname + new URL(e.name).search));

liveTest("learning note, early text assertion", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#note")).toHaveText("aucune note", { timeout: 1000 }); // LEARN-ASSERTION-LINE
});

liveTest("learning child name, early text assertion", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#name")).toHaveText("Personne", { timeout: 1000 });
});

liveTest("learning observation id attribute", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#obs")).toHaveAttribute("data-id", "aucun", { timeout: 1000 });
});

liveTest("learning correction link", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#link")).toHaveAttribute("href", "#aucun", { timeout: 1000 });
});

liveTest("learning cursor and child id in request URLs", async ({ page }) => {
  await ready(page);
  expect(await apiUrls(page)).toEqual([]);
});

liveTest("learning helper answer body in a deep equality", async ({ page }) => {
  await ready(page);
  const first = (await apiUrls(page))[0] ?? "/";
  const r = await http("GET", first);
  expect(JSON.parse(r.text)).toEqual({ observations: [] });
});

liveTest("learning note typed into a form, failing value", async ({ page }) => {
  await ready(page);
  const note = (await page.locator("#note").textContent()) ?? "";
  await page.locator("#typed").fill(note);
  await expect(page.locator("#typed")).toHaveValue("vide", { timeout: 1000 });
});

liveTest("learning note line in a locator, action failure", async ({ page }) => {
  await ready(page);
  const line = ((await page.locator("#note").textContent()) ?? "").split("\n")[0] ?? "";
  await page.getByText(line, { exact: true }).nth(3).click({ timeout: 1000 });
});

liveTest("learning observation id in the page URL", async ({ page }) => {
  await ready(page);
  const id = (await page.locator("#obs").getAttribute("data-id")) ?? "";
  await page.goto(`/learn#${id}`);
  await expect(page).toHaveURL(/aucun$/, { timeout: 1000 });
});

liveTest("learning history read transformed after the real read", async ({ page, guard }) => {
  // The guard's "after-transform" mode: the real answer is registered, THEN a changed copy is delivered.
  guard.plan(/^\/api\/v1\/children\/[^/]+\/observations$/, "after-transform", { method: "GET", transform: (b) => b.replace(/"recordedAt":"[^"]*"/, '"recordedAt":"2026-13-01T10:00:00.000Z"') });
  await ready(page);
  await expect(page.locator("#note")).toHaveText("aucune note", { timeout: 1000 });
});

liveTest("learning private value used next to the failing line, kept in a data module", async ({ page }) => {
  // C4-SOURCE-CODEFRAME-PRIVATE: registered, and used by the next lines only through its constant.
  registerPrivate(GATE_SOURCE_NAME);
  await ready(page);
  await expect(page.locator("#name")).toHaveText("Personne", { timeout: 1000 });
  await expect(page.getByRole("heading", { name: `Progression de ${GATE_SOURCE_NAME}` })).toBeVisible();
});
