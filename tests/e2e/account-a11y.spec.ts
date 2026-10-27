/**
 * Phase 3B.3 layout / accessibility self-checks at 360, 390, 768 and 1440 px (tests/e2e/
 * audit.ts: no horizontal overflow, one h1/main, lang, named controls, 24 px targets,
 * image alt, axe WCAG 2.x A/AA) for the account page (parent with and without a household,
 * staff) and the SAFE MFA screens: code entry before typing, set-up before any key is
 * shown, expired, lost factor, authorisation needed, after completion, staff areas.
 * Explicit screenshots (docs/phase3b/evidence/local, git-ignored) are taken ONLY on those
 * screens, never while a key, QR code, TOTP code, recovery code or password is displayed:
 * enrolment itself runs in a separate context that is never captured. No failure
 * screenshot, trace or video (live MFA material exists in this spec's memory).
 */
import { noRegisteredSecret } from "./support/secrets";
import { expect, type Page } from "@playwright/test";
import { audit, VIEWPORTS } from "./audit";
import { adultWithHousehold, login, PASSWORD, resetRateLimits, verifiedAdult } from "./support";
import { guardedPage, guardOf, liveTest, test } from "./support/live";
import { enrolThroughUi, fillSecret, staffAdult } from "./support/mfa";

test.use({ screenshot: "off", trace: "off", video: "off" });
test.describe.configure({ timeout: 300_000 });
const REPORT = "account-a11y-results.json";

/**
 * The page's DOM outside scripts (every text node, hidden ones included, and attribute
 * value) plus the URL: not page.content(), whose script payloads and chunk hashes can
 * contain one of the many short registered values (6-digit codes) by chance.
 */
async function renderedText(page: Page): Promise<string> {
  const rendered = await page.evaluate(() => {
    const parts: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const tag = n.parentElement?.tagName;
      if (tag !== "SCRIPT" && tag !== "STYLE") parts.push(n.textContent ?? "");
    }
    for (const el of document.querySelectorAll("body *:not(script):not(style)")) for (const a of el.attributes) parts.push(a.value);
    return parts.join("\n");
  });
  return `${rendered}\n${page.url()}`;
}

async function safeAudit(page: Page, name: string) {
  // Guard: nothing registered is on the page when it is captured.
  expect(noRegisteredSecret(await renderedText(page))).toBe(true);
  for (const vp of VIEWPORTS) await audit(page, name, vp, REPORT);
}

test.beforeEach(async () => {
  await resetRateLimits();
});

liveTest("account page: parent with a household, then the revocation dialog (centred, 16 px gaps, focus back)", async ({ page, request }) => {
  // A long unbroken local part (60 of the 64 characters allowed): it must wrap inside the
  // profile card at 360 px, shown in full, without widening the page.
  const email = await adultWithHousehold(page, request, "a11yaccountparentwithalongunbrokenlocalpart", "Foyer Accessible");
  expect(email.split("@")[0]!.length).toBeLessThanOrEqual(64);
  await page.goto("/app/compte");
  await expect(page.locator("#sec-dev .device-row")).toHaveCount(1);
  await expect(page.locator("#sec-profil dd").first()).toContainText(email);
  await safeAudit(page, "account-parent");
  // Validation state with the focused summary.
  await page.locator("#cpw-new").fill("court");
  await page.getByRole("button", { name: "Changer le mot de passe" }).click();
  await expect(page.locator("#cpw-sum")).toBeFocused();
  for (const vp of [VIEWPORTS[0]!, VIEWPORTS[3]!]) await audit(page, "account-parent-password-errors", vp, REPORT);
  const opener = page.getByRole("button", { name: "Déconnecter tous les appareils, y compris celui-ci" });
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Déconnecter tous les appareils ?" });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x >= 16 && vp.w - (box.x + box.width) >= 16 && box.y >= 16 && vp.h - (box.y + box.height) >= 16).toBe(true);
    expect(Math.abs(box.x - (vp.w - box.x - box.width)) <= 2).toBe(true);
    await audit(page, "account-revoke-dialog", vp, REPORT);
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

liveTest("account page: parent WITHOUT a household", async ({ page, request }) => {
  await verifiedAdult(page, request, "a11y.nohh");
  await page.goto("/app/compte");
  await expect(page.getByRole("heading", { level: 1, name: "Mon compte" })).toBeVisible();
  await expect(page.locator("#sec-dev .device-row")).toHaveCount(1);
  await safeAudit(page, "account-no-household");
});

liveTest("MFA safe screens and staff account at 4 widths (no secret ever on a captured screen)", async ({ browser, request }) => {
  const setup = await guardedPage(browser);
  const sa = await staffAdult(setup, request, "a11y.staff");

  // Set-up BEFORE any key is shown (a fresh challenge in its own context).
  const start = await guardedPage(browser);
  await login(start, sa.email);
  await expect(start.getByRole("button", { name: "Afficher la clé de configuration" })).toBeVisible();
  await safeAudit(start, "mfa-setup-start");
  await start.getByRole("button", { name: "Annuler : rien ne sera activé" }).click();
  await expect(start.getByRole("heading", { level: 1, name: "Vérification abandonnée" })).toBeVisible();
  await safeAudit(start, "mfa-cancelled");
  await start.reload();
  await expect(start.getByRole("heading", { level: 1, name: "Vérification expirée" })).toBeVisible();
  await safeAudit(start, "mfa-expired");
  await start.context().close();

  // « Activation non confirmée » (a lost answer; here never delivered, the input is a
  // placeholder): captured only after the page dropped the key.
  const unk = await guardedPage(browser);
  await resetRateLimits();
  await login(unk, sa.email);
  await unk.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  await expect(unk.locator("#mfa-first")).toBeVisible();
  guardOf(unk.context()).plan("/api/v1/mfa/enrollment/verify", "before");
  await unk.locator("#mfa-first").fill("000000");
  await unk.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(unk.getByRole("heading", { level: 1, name: "Activation non confirmée" })).toBeVisible();
  await expect(unk.locator("#mfa-manual-key")).toHaveCount(0);
  await safeAudit(unk, "mfa-activation-unknown");
  await unk.context().close();

  // Enrolment in a context that is NEVER captured.
  const { totp } = await enrolThroughUi(setup, sa.email);
  await setup.context().close();
  const after = await guardedPage(browser);
  await after.goto("/connexion?etat=deux-etapes-activee");
  await safeAudit(after, "mfa-after-activation-signin");
  await after.context().close();

  // Code entry before typing, lost factor, authorisation needed.
  const code = await guardedPage(browser);
  await resetRateLimits();
  await login(code, sa.email);
  await expect(code.locator("#mfa-code")).toBeVisible();
  await safeAudit(code, "mfa-code-entry");
  await code.getByText("Utiliser un code de récupération").click();
  for (const vp of [VIEWPORTS[0]!, VIEWPORTS[3]!]) await audit(code, "mfa-code-entry-recovery-open", vp, REPORT);
  await code.getByRole("button", { name: "Je n’ai plus mon application ni mes codes" }).click();
  await safeAudit(code, "mfa-lost-factor");
  await code.getByRole("button", { name: "Remplacer mon application" }).click();
  await expect(code.getByRole("heading", { level: 1, name: "Autorisation nécessaire" })).toBeVisible();
  await safeAudit(code, "mfa-needs-authorization");

  // « Code de récupération non confirmé » (never delivered; a placeholder, not a real code).
  await resetRateLimits();
  await login(code, sa.email);
  await code.getByText("Utiliser un code de récupération").click();
  guardOf(code.context()).plan("/api/v1/mfa/recovery", "before");
  await code.locator("#mfa-rec").fill("abcde-12345");
  await code.getByRole("button", { name: "Utiliser ce code" }).click();
  await expect(code.getByRole("heading", { level: 1, name: "Code de récupération non confirmé" })).toBeVisible();
  await safeAudit(code, "mfa-recovery-unknown");

  // Keyboard: the code field is reachable, focus is visible, the error summary is focused.
  await resetRateLimits();
  await login(code, sa.email);
  await code.locator("#mfa-code").focus();
  expect(await code.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe("solid");
  await code.keyboard.press("Enter");
  await expect(code.locator("#mfa-sum")).toBeFocused();
  // Staff account and the safe staff area, after a real MFA sign-in (nothing secret shown).
  await fillSecret(code, "#mfa-code", () => totp.next(), "code de connexion");
  await code.getByRole("button", { name: "Valider" }).click();
  await expect(code).toHaveURL(/\/app\/compte$/);
  await expect(code.locator("#sec-dev .device-row")).toHaveCount(1);
  await safeAudit(code, "account-staff");
  await code.goto("/admin");
  await expect(code.getByRole("heading", { level: 1, name: "Espace en préparation" })).toBeVisible();
  await safeAudit(code, "staff-admin-safe-state");
  await code.goto("/pedagogie");
  await safeAudit(code, "staff-pedagogie-refused");
  // Recent authentication fields for staff ask for a code too (actor-inferred).
  await code.goto("/app/compte");
  await code.getByRole("button", { name: "Déconnecter tous les appareils, y compris celui-ci" }).click();
  const dialog = code.getByRole("dialog", { name: "Déconnecter tous les appareils ?" });
  await expect(dialog.getByLabel("Mot de passe actuel")).toBeVisible();
  await expect(dialog.getByLabel("Code de l’application d’authentification")).toBeVisible();
  await dialog.getByLabel("Mot de passe actuel").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await code.context().close();
});
