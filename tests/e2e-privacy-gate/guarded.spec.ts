/**
 * Privacy gate, GUARDED: the project's own safeguards (tests/e2e/support/secrets.ts,
 * imported first exactly as MFA specs do) applied to the SAME deliberate failures with a
 * random NON-SECRET sentinel. Both tests fail on purpose; the gate asserts that the child
 * still exits non-zero, that the failure keeps its assertion location (box: false), and
 * that no channel carries the sentinel.
 */
import { noRegisteredSecret, registerSecret, secretStep } from "../e2e/support/secrets";
import { expect, test } from "@playwright/test";

const S = registerSecret(process.env.TEKA_PRIVACY_SENTINEL ?? "");
const box = process.env.PRIVACY_GATE_BOX === "1";

test.use({ screenshot: "off", trace: "off", video: "off" });

test("guarded expected failure", async ({ page }) => {
  await page.setContent(`<main><p>Clé manuelle : <code>${S}</code></p><label>Code <input id="c" aria-label="Code"></label></main>`);
  console.info(`debug ${S}`); // simulated accidental log: redacted before capture
  await secretStep(
    "saisir le code",
    async () => {
      await page.fill("#c", S);
      await expect(page.locator("#c")).toHaveValue("000000", { timeout: 500 }); // GATE-ASSERTION-LINE
    },
    { box },
  );
});

test("guarded plain failure with visible value", async ({ page }) => {
  await page.setContent(`<main><p>Clé manuelle : <code>${S}</code></p></main>`);
  expect(noRegisteredSecret("étape sans secret"), "étape sans secret").toBe(true);
  expect(1, "étape sans secret").toBe(2);
});

// B3-PW-WORKER-ANSI: the registered value split by colour codes in worker output, the step
// title and the assertion error; redaction must remove the codes before matching.
const A = registerSecret(process.env.TEKA_PRIVACY_ANSI_SENTINEL ?? "");
const ESC = String.fromCharCode(27);
const split = `${A.slice(0, 9)}${ESC}[31m${A.slice(9, 17)}${ESC}[39m${A.slice(17)}`;

test("guarded ANSI-split failure", async () => {
  console.info(`debug ${split}`);
  process.stdout.write(`brut ${split}\n`);
  await secretStep(
    `étape ${split}`,
    () => {
      expect(split, "comparaison").toBe("000000"); // GATE-ANSI-LINE
      return Promise.resolve();
    },
    { box },
  );
});
