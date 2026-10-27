/**
 * Privacy gate, POSITIVE CONTROL (no safeguard): proves that the scan sees every channel
 * of the pinned Playwright (child stdout, JSON errors/steps/stdout, error-context.md,
 * failure screenshot). Both tests fail on purpose. The value is a random NON-SECRET
 * sentinel chosen by scripts/e2e/privacy-gate.ts; no MFA material exists here.
 */
import { expect, test } from "@playwright/test";

const S = process.env.TEKA_PRIVACY_SENTINEL ?? "";

test("baseline expected failure", async ({ page }) => {
  await page.setContent(`<main><p>Clé manuelle : <code>${S}</code></p><label>Code <input id="c" aria-label="Code"></label></main>`);
  console.info(`debug ${S}`);
  await test.step("saisir le code", async () => {
    await page.fill("#c", S);
    await expect(page.locator("#c")).toHaveValue("000000", { timeout: 500 });
  });
});

test("baseline plain failure with visible value", async ({ page }) => {
  await page.setContent(`<main><p>Clé manuelle : <code>${S}</code></p></main>`);
  expect(1, "étape sans secret").toBe(2);
});

// B3-PW-WORKER-ANSI shape: a second NON-SECRET sentinel split by colour codes (as a diff
// highlight would) in worker output, a step title and an assertion error.
const A = process.env.TEKA_PRIVACY_ANSI_SENTINEL ?? "";
const ESC = String.fromCharCode(27);
const split = `${A.slice(0, 9)}${ESC}[31m${A.slice(9, 17)}${ESC}[39m${A.slice(17)}`;

test("baseline ANSI-split failure", async () => {
  console.info(`debug ${split}`);
  process.stdout.write(`brut ${split}\n`);
  await test.step(`étape ${split}`, () => {
    expect(split, "comparaison").toBe("000000");
  });
});
