/**
 * Phase 3B.3 staff MFA in real Chromium against the real Next server, PostgreSQL and
 * Mailpit, with LIVE MFA material (fictional accounts on the disposable database only).
 * Privacy (note §10.1, privacy gate incl. its live-path variants): support/secrets is
 * imported FIRST; every context is GUARDED (support/live): keys, QR, recovery codes and
 * cookies are registered BEFORE the browser receives them, and every test body runs inside
 * one redacting step (liveTest). Values are compared as booleans only; no screenshot, trace
 * or video in this spec; no assertion on the QR image or any raw value.
 * "pagehide"/"pageshow" below are SIMULATED events (Playwright's Chromium does not keep
 * pages in the back/forward cache); a real navigation away and back is covered separately.
 */
import { noRegisteredSecret, redact, sameValue, secretStep } from "./support/secrets";
import { expect, type Browser, type Page, type Request } from "@playwright/test";
import { auditNoMedia, VIEWPORTS } from "./audit";
import { adultWithHousehold, dbQuery, invitationMail, login, PASSWORD, resetRateLimits } from "./support";
import { guardedPage, liveTest, test } from "./support/live";
import {
  enrolThroughUi,
  fillSecret,
  fixtureAge,
  hasCookie,
  holdBeforeCommit,
  http,
  lateAnswer,
  loseAnswer,
  MFA_COOKIE,
  mfaLogin,
  operatorAuthorizesReplacement,
  readRecoveryCodes,
  readSetupKey,
  registeredCookies,
  revokeGrants,
  SESSION_COOKIE,
  sessionCookieHeader,
  staffAdult,
  type Totp,
} from "./support/mfa";

test.use({ screenshot: "off", trace: "off", video: "off" });
test.describe.configure({ timeout: 300_000 });
const LIVE_REPORT = "mfa-live-a11y-results.json";
test.beforeEach(async () => {
  await resetRateLimits();
});

async function fresh(browser: Browser): Promise<Page> {
  return guardedPage(browser);
}

async function storageEmpty(page: Page): Promise<boolean> {
  return page.evaluate(async () => Object.keys(localStorage).length === 0 && Object.keys(sessionStorage).length === 0 && (await indexedDB.databases()).length === 0);
}

/**
 * What the page holds in its DOM outside scripts: every text node (hidden ones included)
 * and every attribute value outside script/style, plus the URL. (Not page.content():
 * Next's script payloads and chunk hashes are long digit/hex runs where one of the hundreds
 * of short registered values of a long worker, a 6-digit TOTP code above all, can appear
 * by chance.)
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

async function pageHasNoSecret(page: Page): Promise<boolean> {
  const text = await renderedText(page);
  if (noRegisteredSecret(text)) return true;
  // Diagnosis without exposure: REDACTED context around each match.
  const shown = redact(text);
  const at: string[] = [];
  for (let i = shown.indexOf("[secret]"); i >= 0 && at.length < 5; i = shown.indexOf("[secret]", i + 1)) at.push(shown.slice(Math.max(0, i - 40), i + 48));
  throw new Error(`registered value rendered: ${at.join(" … ")}`);
}

/** SIMULATED back/forward-cache transition: pagehide, then optionally pageshow (persisted). */
async function hideAndShow(page: Page, show = true): Promise<void> {
  await page.evaluate((s) => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    if (s) window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  }, show);
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Se déconnecter" }).first().click();
  await expect(page).toHaveURL(/\/connexion\?etat=deconnecte$/);
}

async function factorCount(userId: string): Promise<number> {
  return (await dbQuery("select 1 from auth_two_factor where user_id = $1 and verified", [userId])).length;
}

liveTest("staff enrolment: no session from the password, key shown once, wrong first code keeps it, activation shows codes once, then a FRESH MFA sign-in; safe staff areas", async ({ page, request, context }) => {
  const sa = await staffAdult(page, request, "mfa.enrol");
  await login(page, sa.email);
  await expect(page).toHaveURL(/\/connexion\/deux-etapes$/);
  // Password only: a limited challenge cookie, NO session; no family/account/admin context.
  expect(await hasCookie(context, SESSION_COOKIE)).toBe(false);
  const challenge = (await registeredCookies(context)).find((c) => c.name === MFA_COOKIE);
  expect(challenge?.path).toBe("/api/v1/mfa");
  for (const path of ["/app", "/app/compte", "/admin"]) {
    const p = await context.newPage();
    await p.goto(path);
    await expect(p).toHaveURL(/\/connexion\?etat=connexion-requise$/);
    await p.close();
  }

  await expect(page.getByRole("heading", { level: 1, name: "Activer la vérification en deux étapes" })).toBeVisible();
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  // Registered by the guard before delivery: these early assertions cannot expose it.
  await expect(page.getByRole("img", { name: "QR code de configuration de l’application d’authentification" })).toBeVisible();
  const totp = await readSetupKey(page);
  expect(page.url().includes("otpauth")).toBe(false);
  // 4-width layout/axe of the ACTUAL key + QR view, without any media (numbers/ids only).
  for (const vp of VIEWPORTS) await auditNoMedia(page, "mfa-key-view", vp, ["#mfa-manual-key", ".qr-box img", "#mfa-first"], LIVE_REPORT);

  // Switching to the authenticator app (visibility only) keeps the key on the page.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("#mfa-manual-key")).toBeVisible();

  // A wrong first code: refused, input cleared, the key stays for an ordinary retry.
  await fillSecret(page, "#mfa-first", () => totp.wrong(), "mauvais premier code");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.locator("#mfa-first-err")).toContainText("Code incorrect, expiré ou déjà utilisé");
  await expect(page.locator("#mfa-first")).toHaveValue("");
  await expect(page.locator("#mfa-manual-key")).toBeVisible();

  await fillSecret(page, "#mfa-first", () => totp.next(), "premier code");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification en deux étapes activée" })).toBeVisible();
  // The key and QR are gone; the codes are shown once.
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  await expect(page.locator(".qr-box")).toHaveCount(0);
  const codes = await readRecoveryCodes(page);
  expect(codes.length).toBe(10);
  for (const vp of VIEWPORTS) await auditNoMedia(page, "mfa-codes-view", vp, [".code-list", ".code-list li"], LIVE_REPORT);
  // Phase 4 Stage 4.0: the codes are A2 (five groups of five); staff guidance tells the truth:
  // one code plus the password re-registers an application; losing everything is final.
  expect(codes.every((c) => /^[a-z0-9]{5}(?:-[a-z0-9]{5}){4}$/.test(c))).toBe(true);
  await expect(page.locator("#mfa-codes-title").locator("..")).toContainText("il ne vous connecte pas");
  await expect(page.locator("#mfa-codes-title").locator("..")).toContainText("l’un de ces codes suffit, avec votre mot de passe");
  await expect(page.locator("#mfa-codes-title").locator("..")).toContainText("l’accès ne pourra pas être rétabli depuis ce site");
  // Still no session after activation (by design).
  expect(await hasCookie(context, SESSION_COOKIE)).toBe(false);
  await page.getByRole("button", { name: "Terminer et me reconnecter" }).click();
  await expect(page.locator("#mfa-codes-kept-err")).toBeVisible();
  await page.locator("label.choice", { hasText: "J’ai conservé ces codes en lieu sûr" }).click();
  await page.getByRole("button", { name: "Terminer et me reconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion\?etat=deux-etapes-activee$/);
  await expect(page.getByText("La vérification en deux étapes est activée et vos sessions ont été fermées.")).toBeVisible();
  expect(await secretStep("aucun secret affiché après la fin", () => pageHasNoSecret(page))).toBe(true);
  expect(await storageEmpty(page)).toBe(true);

  // Fresh sign-in: password, then a NEW code. Staff lands on the account page.
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  await expect(page.locator("#sec-secu")).toContainText("Activée");
  await expect(page.locator("#sec-secu")).toContainText("Ouverte avec le mot de passe et un code de l’application.");
  await expect(page.locator("#sec-secu")).toContainText("8 heures après la connexion");
  await expect(page.locator("#sec-secu")).toContainText("Superadmin (administration de la plateforme)");
  await expect(page.locator("#sec-secu")).toContainText("10 restants");
  await expect(page.locator("#sec-secu")).toContainText("un code de récupération actuel (25 caractères)");
  await expect(page.locator("#sec-secu")).toContainText("l’accès ne peut pas être rétabli depuis ce site");
  expect(await hasCookie(context, MFA_COOKIE)).toBe(false);

  // Safe staff states only; the Superadmin role does not cover the editorial area.
  const admin = await page.goto("/admin");
  expect(admin?.status()).toBe(403);
  await expect(page.getByRole("heading", { level: 1, name: "Espace en préparation" })).toBeVisible();
  await expect(page.getByText("aucune donnée ni aucune action n’est accessible ici")).toBeVisible();
  const ped = await page.goto("/pedagogie");
  expect(ped?.status()).toBe(403);
  await expect(page.getByText("Votre rôle ne donne pas accès à l’administration pédagogique.")).toBeVisible();
  const cookie = await sessionCookieHeader(context);
  for (const path of ["/api/v1/admin/users", "/api/v1/editorial/packages"]) {
    const r = await http("GET", path, { cookie });
    expect(r.status, path).toBe(403);
  }
});

liveTest("set-up key restarts: at most 3 keys per challenge; a hidden page drops the key; a replaced key no longer works, the latest one activates", async ({ page, request }) => {
  const sa = await staffAdult(page, request, "mfa.restart");
  await login(page, sa.email);
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  await readSetupKey(page);
  await expect(page.getByText("encore 2 possibles")).toBeVisible();
  // SIMULATED pagehide (navigation / back-forward cache): the key and QR leave the page.
  await hideAndShow(page, false);
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  await expect(page.locator(".qr-box")).toHaveCount(0);
  expect(await secretStep("clé retirée de la page", () => pageHasNoSecret(page))).toBe(true);
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  const first = await readSetupKey(page);
  await expect(page.getByText("encore 1 possible")).toBeVisible();
  await page.getByRole("button", { name: "Afficher une nouvelle clé" }).click();
  await expect(page.locator("#mfa-manual-key")).toBeVisible();
  // Limit reached: no further restart offered.
  await expect(page.getByRole("button", { name: "Afficher une nouvelle clé" })).toHaveCount(0);
  const latest = await readSetupKey(page);
  expect(sameValue(first.secret, latest.secret)).toBe(false);
  await fillSecret(page, "#mfa-first", () => first.next(), "code d’une clé remplacée");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.locator("#mfa-first-err")).toContainText("Code incorrect");
  latest.carryOver(first);
  await fillSecret(page, "#mfa-first", () => latest.next(), "code de la dernière clé");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification en deux étapes activée" })).toBeVisible();
  await readRecoveryCodes(page);
  // The codes view is an ALREADY ACTIVATED state: clearing it never says « cancelled ».
  await hideAndShow(page);
  await expect(page.getByRole("heading", { level: 1, name: "Vérification en deux étapes activée" })).toBeVisible();
  await expect(page.getByText("Vos codes de récupération ne sont plus affichés")).toBeVisible();
  await expect(page.locator(".code-list")).toHaveCount(0);
  await expect(page.getByText(/abandonn|Rien n’a été activé/)).toHaveCount(0);
  expect(await secretStep("codes retirés après pagehide", () => pageHasNoSecret(page))).toBe(true);
});

liveTest("late one-time answers: a key or codes arriving after pagehide/pageshow are never shown; the in-lifetime control shows them", async ({ page, request }) => {
  const sa = await staffAdult(page, request, "mfa.late");
  await login(page, sa.email);
  await expect(page.getByRole("button", { name: "Afficher la clé de configuration" })).toBeVisible();

  // 1. Key answer held while the page is hidden AND shown again, delivered afterwards.
  const lateKey = lateAnswer(page, "/api/v1/mfa/enrollment/start");
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  await lateKey.fetched;
  expect(await lateKey.server).toBe(200);
  await hideAndShow(page);
  lateKey.release();
  await expect(page.getByText("La clé demandée n’a pas été affichée")).toBeVisible();
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  await expect(page.locator(".qr-box")).toHaveCount(0);
  expect(await secretStep("clé tardive jamais affichée", () => pageHasNoSecret(page))).toBe(true);

  // In-lifetime control: a key requested now is shown.
  await page.getByRole("button", { name: /^Afficher (la clé de configuration|une nouvelle clé)$/ }).click();
  await expect(page.locator("#mfa-manual-key")).toBeVisible();
  const totp = await readSetupKey(page);

  // 2. Activation answer (with the codes) held across a pagehide: activated, codes never shown.
  const lateCodes = lateAnswer(page, "/api/v1/mfa/enrollment/verify");
  await fillSecret(page, "#mfa-first", () => totp.next(), "premier code, réponse tardive");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await lateCodes.fetched;
  expect(await lateCodes.server).toBe(200);
  await hideAndShow(page);
  lateCodes.release();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification en deux étapes activée" })).toBeVisible();
  await expect(page.getByText("Vos codes de récupération n’ont pas été affichés")).toBeVisible();
  await expect(page.locator(".code-list")).toHaveCount(0);
  expect(await secretStep("codes tardifs jamais affichés", () => pageHasNoSecret(page))).toBe(true);
  expect(await factorCount(sa.userId)).toBe(1);

  // 3. Regeneration in the account page: a late answer after pagehide/pageshow is never shown.
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  const openRegen = async () => {
    await page.getByRole("button", { name: "Générer de nouveaux codes de récupération" }).click();
    await page.locator("#rc-pw").fill(PASSWORD);
    await fillSecret(page, "#rc-code", () => totp.next(), "code de confirmation");
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByText("étape 2 sur 2")).toBeVisible();
  };
  await openRegen();
  const lateRegen = lateAnswer(page, "/api/v1/account/mfa/recovery-codes");
  await fillSecret(page, "#rc-new", () => totp.next(), "code frais, réponse tardive");
  await page.getByRole("button", { name: "Générer les codes" }).click();
  await lateRegen.fetched;
  expect(await lateRegen.server).toBe(200);
  await hideAndShow(page);
  lateRegen.release();
  await expect(page.getByText("ils n’ont pas été affichés")).toBeVisible();
  await expect(page.locator(".code-list")).toHaveCount(0);
  expect(await secretStep("codes régénérés tardifs jamais affichés", () => pageHasNoSecret(page))).toBe(true);
  await page.getByRole("button", { name: "Compris", exact: true }).click();

  // In-lifetime control: codes regenerated now are shown once.
  await openRegen();
  await fillSecret(page, "#rc-new", () => totp.next(), "code frais");
  await page.getByRole("button", { name: "Générer les codes" }).click();
  await expect(page.getByRole("heading", { name: "Vos nouveaux codes de récupération" })).toBeVisible();
  expect((await readRecoveryCodes(page)).length).toBe(10);
  for (const vp of VIEWPORTS) await auditNoMedia(page, "account-regenerated-codes-view", vp, [".code-list", ".code-list li"], LIVE_REPORT);
  // Displayed codes cleared by a later pagehide: removed, and the notice says what is true.
  await hideAndShow(page);
  await expect(page.locator(".code-list")).toHaveCount(0);
  await expect(page.getByText("Ce sont eux qui fonctionnent désormais")).toBeVisible();
  expect(await secretStep("codes affichés puis retirés", () => pageHasNoSecret(page))).toBe(true);

  // A REAL navigation away and back reloads the page: nothing one-time comes back.
  await page.goto("/app");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Mon compte" })).toBeVisible();
  await expect(page.locator(".code-list")).toHaveCount(0);
});

liveTest("pedagogical administration role: /pedagogie safe state, /admin refused", async ({ page, request }) => {
  const pa = await staffAdult(page, request, "mfa.peda", "pedagogical_admin");
  const { totp } = await enrolThroughUi(page, pa.email);
  await mfaLogin(page, pa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  await expect(page.locator("#sec-secu")).toContainText("Administration pédagogique");
  await page.goto("/pedagogie/paquet/2026-09");
  await expect(page.getByRole("heading", { level: 1, name: "Espace en préparation" })).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByText("Votre rôle ne donne pas accès à l’administration de la plateforme.")).toBeVisible();
});

liveTest("codes: wrong, expired and replayed refused; 5 attempts burn a challenge; 10 failures lock the account; an expired challenge is refused", async ({ page, request, browser }) => {
  const sa = await staffAdult(page, request, "mfa.codes");
  const { totp } = await enrolThroughUi(page, sa.email);

  // A good sign-in, then the SAME code again (replay).
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  await signOut(page);
  await login(page, sa.email);
  await fillSecret(page, "#mfa-code", () => totp.replay(), "code rejoué");
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.locator("#mfa-code-err")).toContainText("Code incorrect, expiré ou déjà utilisé");
  await expect(page.locator("#mfa-code")).toHaveValue("");
  // Malformed: checked in the page, nothing sent as a code.
  await page.locator("#mfa-code").fill("12ab");
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.locator("#mfa-sum")).toBeFocused();
  // Expired codes (far outside the ±1 window, never equal to an acceptable code): 4 more
  // attempts burn this challenge.
  for (let i = 0; i < 3; i++) {
    await fillSecret(page, "#mfa-code", () => totp.wrong(), "code expiré");
    await page.getByRole("button", { name: "Valider" }).click();
    await expect(page.locator("#mfa-code-err")).toBeVisible();
  }
  await fillSecret(page, "#mfa-code", () => totp.wrong(), "cinquième essai");
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification expirée" })).toBeVisible();
  expect(await hasCookie(page.context(), SESSION_COOKIE)).toBe(false);

  // An expired challenge (controlled clock) is refused, the good code is not consumed.
  await resetRateLimits();
  await login(page, sa.email);
  await expect(page.locator("#mfa-code")).toBeVisible();
  expect(await fixtureAge("update auth_mfa_challenge set created_at = created_at - interval '20 minutes', expires_at = expires_at - interval '20 minutes' where user_id = $1 and consumed_at is null", [sa.userId])).toBe(1);
  await fillSecret(page, "#mfa-code", () => totp.next(), "code sur défi expiré");
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification expirée" })).toBeVisible();

  // Lock-out: 10 consecutive failures (the replay + 5 above count; 4 + 1 more here).
  await resetRateLimits();
  await login(page, sa.email);
  for (let i = 0; i < 5; i++) {
    await fillSecret(page, "#mfa-code", () => totp.wrong(), "échec vers le blocage");
    await page.getByRole("button", { name: "Valider" }).click();
    if (i < 4) await expect(page.locator("#mfa-code-err")).toBeVisible();
  }
  await expect(page.getByRole("heading", { level: 1, name: /Vérification (bloquée|expirée)/ })).toBeVisible();
  // While locked, even a correct code gets no session.
  const p = await fresh(browser);
  await resetRateLimits();
  await login(p, sa.email);
  await fillSecret(p, "#mfa-code", () => totp.next(), "bon code pendant le blocage");
  await p.getByRole("button", { name: "Valider" }).click();
  await expect(p.getByRole("heading", { level: 1, name: "Vérification bloquée" })).toBeVisible();
  expect(await hasCookie(p.context(), SESSION_COOKIE)).toBe(false);
  await p.context().close();
});

liveTest("lost factor: a staff member self-recovers with a CURRENT (A2) recovery code and no operator, replaces the factor, and signs in with the NEW one; the fixture-only « lost » path still needs the operator authorisation", async ({ page, request, browser, guard }) => {
  const sa = await staffAdult(page, request, "mfa.lost");
  const { totp: oldTotp, codes } = await enrolThroughUi(page, sa.email);

  // ---- UI-ONLY RENDERING CHECK (Root U1). NOT backend proof, NOT canonical proof. ----------
  // The genuine-context screens (server-derived operatorPath = false) cannot occur on this
  // fictional_fixture database. They are only RENDERED here, on this fictional .test account's
  // own page, through two labelled ONE-SHOT guard plans (each consumed by exactly one request,
  // every real value registered by the guard first): (1) the REAL /mfa/state answer with ONE
  // field rewritten, operatorPath -> false; (2) a test-authored 409 problem body delivered
  // INSTEAD of the real answer to a NONSECRET legacy-shaped recovery input (the server's real
  // answer, asserted below, is a counted 401: nothing here is a server 409). The backend proof
  // that the operator path is closed on canonical-shaped databases is the SEALED
  // canonical_rehearsal real-PG suite (tests/integration/mfa-a2-recovery.test.ts). No app or
  // account bypass is added. Both plans are consumed before the real A2 / fixture journeys.
  const NONSECRET_LEGACY_SHAPED = "NoSec-Ui409";
  const replacementStarts: string[] = [];
  const onRequest = (r: Request) => {
    if (new URL(r.url()).pathname === "/api/v1/mfa/replacement/start") replacementStarts.push(r.method());
  };
  page.on("request", onRequest);
  const uiState = guard.plan("/api/v1/mfa/state", "after-transform", {
    method: "POST",
    transform: (real) => JSON.stringify({ ...(JSON.parse(real) as Record<string, unknown>), operatorPath: false }),
  });
  await login(page, sa.email);
  expect([await uiState.server, await uiState.delivered]).toEqual([200, true]);
  const main = page.locator("main");
  // Genuine LostStep: the intentional lockout, no replacement button, no operator / human-verification promise.
  await page.getByRole("button", { name: "Je n’ai plus mon application ni mes codes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Application et codes perdus" })).toBeVisible();
  await expect(main).toContainText("ne peut pas être rétabli depuis ce site");
  await expect(main).toContainText("Ce blocage est volontaire");
  await expect(page.getByRole("button", { name: "Remplacer mon application" })).toHaveCount(0);
  await expect(main).not.toContainText(/Environnement de test fictif|opérateur|responsable du projet|vérification d’identité|autoris/i);
  for (const vp of VIEWPORTS) await auditNoMedia(page, "mfa-lost-genuine-ui-only", vp, ["main h1", "main .list-dots"], LIVE_REPORT);
  expect(await secretStep("aucun secret sur l’écran de blocage", () => pageHasNoSecret(page))).toBe(true);
  // Genuine needs_authorization (a staff LEGACY code refused): same state, the synthetic 409.
  await page.getByRole("button", { name: "Retour" }).click();
  await page.getByText("Utiliser un code de récupération").click();
  const ui409 = guard.plan("/api/v1/mfa/recovery", "after-replace", {
    method: "POST",
    reply: { status: 409, body: JSON.stringify({ status: 409, code: "mfa_replacement_requires_authorization" }) },
  });
  await page.locator("#mfa-rec").fill(NONSECRET_LEGACY_SHAPED);
  await page.getByRole("button", { name: "Utiliser ce code" }).click();
  expect([await ui409.server, await ui409.delivered]).toEqual([401, true]);
  await expect(page.getByRole("heading", { level: 1, name: "Remplacement impossible ainsi" })).toBeVisible();
  await expect(main).toContainText("code de récupération actuel (25 caractères)");
  await expect(main).toContainText("Ce blocage est volontaire");
  await expect(page.getByRole("button", { name: "Remplacer mon application" })).toHaveCount(0);
  await expect(main).not.toContainText(/Environnement de test fictif|opérateur|responsable du projet|vérification d’identité|Autorisation nécessaire/i);
  for (const vp of VIEWPORTS) await auditNoMedia(page, "mfa-needs-authorization-genuine-ui-only", vp, ["main h1", "main .list-dots"], LIVE_REPORT);
  expect(await secretStep("aucun secret sur l’écran de refus", () => pageHasNoSecret(page))).toBe(true);
  // No replacement request was ever sent from these genuine-context screens.
  page.off("request", onRequest);
  expect(replacementStarts).toEqual([]);
  await page.getByRole("link", { name: "Se reconnecter" }).click();
  // ---- END OF THE UI-ONLY SECTION: both one-shot plans consumed; nothing is rewritten below. ----

  // The « lost » path (no code) exists only on this fictional_fixture database for a .test
  // address (server-derived operatorPath): labelled as such, and refused without an authorisation.
  // (Real /mfa/state again: the fixture texts below prove the UI-only rewrite is gone.)
  await resetRateLimits();
  await login(page, sa.email);
  await page.getByRole("button", { name: "Je n’ai plus mon application ni mes codes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Application et codes perdus" })).toBeVisible();
  await expect(page.getByText(/Environnement de test fictif/)).toBeVisible();
  await page.getByRole("button", { name: "Remplacer mon application" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Autorisation nécessaire" })).toBeVisible();
  await expect(page.getByText(/alerte/)).toHaveCount(0);
  await page.getByRole("link", { name: "Se reconnecter" }).click();

  // A2 self-recovery, no operator: an upper-case, hyphenless typed variant of a code
  // (registered by fillSecret before it is typed) gives a recovery challenge, never a session.
  await resetRateLimits();
  await login(page, sa.email);
  await page.getByText("Utiliser un code de récupération").click();
  await expect(page.locator("#mfa-rec").locator("xpath=ancestor::form")).toContainText("seul un code de récupération actuel (25 caractères)");
  await fillSecret(page, "#mfa-rec", codes[0]!.replace(/-/g, "").toUpperCase(), "code de récupération actuel, saisi en majuscules sans tirets");
  await page.getByRole("button", { name: "Utiliser ce code" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Enregistrer une nouvelle application" })).toBeVisible();
  await expect(page.getByText("il vous en reste 9")).toBeVisible();
  expect(await hasCookie(page.context(), SESSION_COOKIE)).toBe(false);
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  // The account-wide counter carries over: the new factor's FIRST code is above the old one's last slot.
  const newTotp = await readSetupKey(page, oldTotp);
  await fillSecret(page, "#mfa-first", () => newTotp.next(), "premier code du nouveau facteur");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Nouvelle application enregistrée" })).toBeVisible();
  const newCodes = await readRecoveryCodes(page);
  expect(newCodes.some((c) => codes.some((o) => sameValue(c, o)))).toBe(false);
  expect(newCodes.every((c) => /^[a-z0-9]{5}(?:-[a-z0-9]{5}){4}$/.test(c))).toBe(true);
  await page.locator("label.choice", { hasText: "J’ai conservé ces codes en lieu sûr" }).click();
  await page.getByRole("button", { name: "Terminer et me reconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion\?etat=deux-etapes-remplacee$/);

  // The OLD factor and the old codes no longer work; the new factor does.
  const p = await fresh(browser);
  await resetRateLimits();
  await login(p, sa.email);
  await fillSecret(p, "#mfa-code", () => oldTotp.next(), "code de l’ancien facteur");
  await p.getByRole("button", { name: "Valider" }).click();
  await expect(p.locator("#mfa-code-err")).toContainText("Code incorrect");
  await p.getByText("Utiliser un code de récupération").click();
  await fillSecret(p, "#mfa-rec", codes[1]!, "ancien code après le remplacement");
  await p.getByRole("button", { name: "Utiliser ce code" }).click();
  await expect(p.locator("#mfa-rec-err")).toContainText("Code incorrect");
  await p.context().close();
  await mfaLogin(page, sa.email, newTotp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  await signOut(page);

  // The fixture-only operator path still works WITH an authorisation (the « lost » path).
  await operatorAuthorizesReplacement(sa.email);
  await resetRateLimits();
  await login(page, sa.email);
  await page.getByRole("button", { name: "Je n’ai plus mon application ni mes codes" }).click();
  await page.getByRole("button", { name: "Remplacer mon application" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Remplacer votre application d’authentification" })).toBeVisible();
  // Abandon: the page forgets everything (no claim about the account or a session).
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  await readSetupKey(page);
  await page.getByRole("button", { name: "Annuler : rien ne sera activé" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification abandonnée" })).toBeVisible();
  await expect(page.getByText(/n’êtes pas connecté/)).toHaveCount(0);
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  expect(await secretStep("aucun secret après abandon", () => pageHasNoSecret(page))).toBe(true);
  await mfaLogin(page, sa.email, newTotp);
  await expect(page).toHaveURL(/\/app\/compte$/);
});

liveTest("former staff keeps the family MFA sign-in; recovery without operator; regenerated codes invalidate the old ones; lost regeneration answers (after commit AND before commit) stay unknown", async ({ page, request, browser }) => {
  const st = await staffAdult(page, request, "mfa.former", "pedagogical_admin");
  const { totp, codes } = await enrolThroughUi(page, st.email);
  await revokeGrants(st.userId);
  const [{ n } = { n: 0 }] = await dbQuery<{ n: number }>("select count(*)::int as n from household_membership m join auth_user u on u.id = m.user_id where u.email = $1", [st.email]);
  expect(n).toBe(0);

  // Former staff with a verified factor: still password + code; lands on the family space.
  await mfaLogin(page, st.email, totp);
  await expect(page).toHaveURL(/\/(app|bienvenue)$/);
  await page.goto("/app/compte");
  await expect(page.locator("#sec-secu")).toContainText("Elle est demandée à chaque connexion de ce compte.");
  await expect(page.locator("#sec-secu")).not.toContainText("Rôle");
  await expect(page.locator("#sec-secu")).toContainText("Il n’ouvre pas de session à lui seul.");

  const openRegen = async (title: string) => {
    await page.getByRole("button", { name: "Générer de nouveaux codes de récupération" }).click();
    await page.locator("#rc-pw").fill(PASSWORD);
    await fillSecret(page, "#rc-code", () => totp.next(), title);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByText("étape 2 sur 2")).toBeVisible();
  };

  // Regeneration: step-up (password + code), then a FRESH code, then the codes once.
  await openRegen("code de confirmation");
  await fillSecret(page, "#rc-new", () => totp.next(), "code frais pour la régénération");
  await page.getByRole("button", { name: "Générer les codes" }).click();
  await expect(page.getByRole("heading", { name: "Vos nouveaux codes de récupération" })).toBeVisible();
  await expect(page.getByText(/alerte/)).toHaveCount(0);
  const regenerated = await readRecoveryCodes(page);
  await page.locator("label.choice", { hasText: "J’ai conservé ces codes en lieu sûr" }).click();
  await page.getByRole("button", { name: "Terminer" }).click();
  await expect(page.locator(".code-list")).toHaveCount(0);
  expect(await secretStep("codes retirés de la page", () => pageHasNoSecret(page))).toBe(true);

  // Lost answer AFTER commit: the page claims neither success nor rollback.
  await openRegen("code de confirmation 2");
  const lost = loseAnswer(page, "/api/v1/account/mfa/recovery-codes", "after-abort");
  await fillSecret(page, "#rc-new", () => totp.next(), "code frais 2");
  await page.getByRole("button", { name: "Générer les codes" }).click();
  expect(await lost.server).toBe(200);
  await expect(page.getByRole("alert").filter({ hasText: "de nouveaux codes ont peut-être été créés" })).toBeVisible();
  await expect(page.locator(".code-list")).toHaveCount(0);
  await page.getByRole("button", { name: "Compris", exact: true }).click();

  // Lost answer BEFORE commit (the server request is really held on the adult's row): the
  // page says the same unknown outcome; released afterwards, the server commits it.
  // (Step-up-limited calls so far: 5 = the limit per 10 min; disposable-database reset.)
  await resetRateLimits();
  await openRegen("code de confirmation 3");
  const held = await holdBeforeCommit(page, "/api/v1/account/mfa/recovery-codes", st.userId);
  await fillSecret(page, "#rc-new", () => totp.next(), "code frais 3");
  await page.getByRole("button", { name: "Générer les codes" }).click();
  await held.fetched;
  await expect(page.getByRole("alert").filter({ hasText: "de nouveaux codes ont peut-être été créés" })).toBeVisible();
  await expect(page.locator(".code-list")).toHaveCount(0);
  await held.release();
  expect(await held.server).toBe(200);
  await expect(page.getByText(/aucun code n’a été créé|rien n’a été modifié/i)).toHaveCount(0);

  // Real state: the original code and the shown regenerated code are BOTH invalid now; a
  // former staff member recovers without operator with a valid code only.
  const p = await fresh(browser);
  for (const old of [codes[0]!, regenerated[0]!]) {
    await resetRateLimits();
    await login(p, st.email);
    await p.getByText("Utiliser un code de récupération").click();
    await expect(p.locator("#mfa-rec").locator("xpath=ancestor::form")).not.toContainText("compte de l’équipe Teka");
    await fillSecret(p, "#mfa-rec", old, "ancien code de récupération");
    await p.getByRole("button", { name: "Utiliser ce code" }).click();
    await expect(p.locator("#mfa-rec-err")).toContainText("Code incorrect");
    await p.getByRole("button", { name: "Annuler et revenir à la connexion" }).click();
    await expect(p.getByRole("heading", { level: 1, name: "Vérification abandonnée" })).toBeVisible();
  }
  await p.context().close();
});

liveTest("recovery with a lost answer: held BEFORE commit, then committed; and after commit with an unusable body; never « not used »", async ({ page, request, browser }) => {
  const st = await staffAdult(page, request, "mfa.reclost", "pedagogical_admin");
  const { totp, codes } = await enrolThroughUi(page, st.email);
  await revokeGrants(st.userId);

  // 1. BEFORE commit: the recovery request waits on the adult's row while the page
  // reconciles; the page's state read sees the sign-in challenge still there, which proves
  // nothing. The page keeps the outcome unknown and does not invite to resend this code.
  await resetRateLimits();
  await login(page, st.email);
  await page.getByText("Utiliser un code de récupération").click();
  const held = await holdBeforeCommit(page, "/api/v1/mfa/recovery", st.userId);
  await fillSecret(page, "#mfa-rec", codes[0]!, "code de récupération, réponse perdue avant validation");
  await page.getByRole("button", { name: "Utiliser ce code" }).click();
  await held.fetched;
  await expect(page.getByRole("heading", { level: 1, name: "Code de récupération non confirmé" })).toBeVisible();
  await expect(page.getByText("nous ne savons pas si ce code de récupération a été accepté")).toBeVisible();
  await expect(page.getByText(/n’a pas été utilisé|vous pouvez réessayer/)).toHaveCount(0);
  await expect(page.locator("#mfa-rec")).toHaveCount(0);
  // Still pending on the server at this point: released, it commits (the code is consumed).
  await held.release();
  expect(await held.server).toBe(200);
  const reused = await fresh(browser);
  await resetRateLimits();
  await login(reused, st.email);
  await reused.getByText("Utiliser un code de récupération").click();
  await fillSecret(reused, "#mfa-rec", codes[0]!, "même code après validation");
  await reused.getByRole("button", { name: "Utiliser ce code" }).click();
  await expect(reused.locator("#mfa-rec-err")).toContainText("Code incorrect");
  await reused.context().close();

  // 2. AFTER commit, unusable body (the new challenge cookie lost with it): unknown again.
  await resetRateLimits();
  await login(page, st.email);
  await page.getByText("Utiliser un code de récupération").click();
  const garbled = loseAnswer(page, "/api/v1/mfa/recovery", "after-garble");
  await fillSecret(page, "#mfa-rec", codes[1]!, "code de récupération, réponse illisible");
  await page.getByRole("button", { name: "Utiliser ce code" }).click();
  expect(await garbled.server).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Code de récupération non confirmé" })).toBeVisible();
  await expect(page.getByText(/n’a pas été utilisé/)).toHaveCount(0);

  // Positive control: a delivered recovery continues to the new application.
  await resetRateLimits();
  await login(page, st.email);
  await page.getByText("Utiliser un code de récupération").click();
  await fillSecret(page, "#mfa-rec", codes[2]!, "code de récupération livré");
  await page.getByRole("button", { name: "Utiliser ce code" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Enregistrer une nouvelle application" })).toBeVisible();
  const next = await (async () => {
    await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
    return readSetupKey(page, totp);
  })();
  await fillSecret(page, "#mfa-first", () => next.next(), "premier code après récupération");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Nouvelle application enregistrée" })).toBeVisible();
  await readRecoveryCodes(page);
});

liveTest("activation with a lost answer: not delivered, held BEFORE commit, and after commit: the outcome stays unknown; the real state decides at the next sign-in", async ({ page, request }) => {
  const sa = await staffAdult(page, request, "mfa.actlost");
  await login(page, sa.email);
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  let totp: Totp = await readSetupKey(page);

  // 1. Not delivered at all: nothing can be inferred by the page, which says so.
  const before = loseAnswer(page, "/api/v1/mfa/enrollment/verify", "before");
  await fillSecret(page, "#mfa-first", () => totp.next(), "premier code non livré");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  expect(await before.server).toBeNull();
  await expect(page.getByRole("heading", { level: 1, name: "Activation non confirmée" })).toBeVisible();
  await expect(page.getByText("nous ne savons pas si l’activation a abouti")).toBeVisible();
  await expect(page.getByText(/rien n’a été activé|probablement/i)).toHaveCount(0);
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  expect(await factorCount(sa.userId)).toBe(0);
  // The next sign-in shows the truth: enrolment is still due.
  await resetRateLimits();
  await login(page, sa.email);
  await expect(page.getByRole("heading", { level: 1, name: "Activer la vérification en deux étapes" })).toBeVisible();
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  const second = await readSetupKey(page, totp);
  totp = second;

  // 2. BEFORE commit: the verify request waits on the adult's row; the page is told nothing
  // usable and keeps the outcome unknown; released, the server activates.
  const held = await holdBeforeCommit(page, "/api/v1/mfa/enrollment/verify", sa.userId);
  await fillSecret(page, "#mfa-first", () => totp.next(), "premier code retenu");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await held.fetched;
  await expect(page.getByRole("heading", { level: 1, name: "Activation non confirmée" })).toBeVisible();
  await expect(page.getByText(/rien n’a été activé/i)).toHaveCount(0);
  expect(await factorCount(sa.userId)).toBe(0);
  await held.release();
  expect(await held.server).toBe(200);
  expect(await factorCount(sa.userId)).toBe(1);
  // The adult signs in with the next code: MFA sign-in, not a new enrolment.
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
});

liveTest("activation answer lost AFTER commit: unknown on the page; really active on the server", async ({ page, request }) => {
  const sa = await staffAdult(page, request, "mfa.actafter");
  await login(page, sa.email);
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  const totp = await readSetupKey(page);
  const after = loseAnswer(page, "/api/v1/mfa/enrollment/verify", "after-abort");
  await fillSecret(page, "#mfa-first", () => totp.next(), "premier code livré");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  expect(await after.server).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Activation non confirmée" })).toBeVisible();
  await expect(page.locator("#mfa-manual-key")).toHaveCount(0);
  await expect(page.locator(".code-list")).toHaveCount(0);
  expect(await factorCount(sa.userId)).toBe(1);
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
});

liveTest("MFA sign-in with a lost answer while ANOTHER adult's session exists in this browser: nothing claimed, never continues into that session; fresh sign-in only", async ({ page, request, context }) => {
  const sa = await staffAdult(page, request, "mfa.signlost");
  const { totp } = await enrolThroughUi(page, sa.email);
  // Adult A (an ordinary parent) is signed in in THIS browser.
  const parentEmail = await adultWithHousehold(page, request, "mfa.signlost.parent", "Foyer Voisin");
  const parentCookie = await sessionCookieHeader(context);
  expect(parentCookie !== "").toBe(true);
  // Adult B (staff) signs in in the same browser; the second step's answer is lost.
  await resetRateLimits();
  await login(page, sa.email);
  await expect(page).toHaveURL(/\/connexion\/deux-etapes$/);
  const lost = loseAnswer(page, "/api/v1/mfa/totp", "after-abort");
  await fillSecret(page, "#mfa-code", () => totp.next(), "code dont la réponse est perdue");
  await page.getByRole("button", { name: "Valider" }).click();
  expect(await lost.server).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Connexion non confirmée" })).toBeVisible();
  await expect(page.getByText("nous ne savons pas si la connexion a abouti")).toBeVisible();
  // No way to « continue » into whatever session the browser holds (here: A's).
  await expect(page.getByRole("button", { name: "Continuer" })).toHaveCount(0);
  await expect(page.getByText(/vous n’êtes pas connecté|aucune session/i)).toHaveCount(0);
  await page.getByRole("link", { name: "Se reconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
  // A's session was never touched by B's lost answer; the page did not claim otherwise.
  const a = await http("GET", "/api/v1/account", { cookie: parentCookie });
  expect(a.status).toBe(200);
  expect(a.text.includes(parentEmail)).toBe(true);
  // A fresh B sign-in with the next code works.
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  await expect(page.locator("#sec-profil")).toContainText(sa.email);
});

liveTest("purpose and cookie confusion; no library 2FA endpoint; no client-chosen method, device trust or assurance", async ({ page, request, context }) => {
  const sa = await staffAdult(page, request, "mfa.confuse");
  await login(page, sa.email);
  // Wait for the password step's answer (it sets the challenge cookie) before reading it.
  await expect(page).toHaveURL(/\/connexion\/deux-etapes$/);
  const mfa = (await registeredCookies(context)).find((c) => c.name === MFA_COOKIE)!;
  // An enrolment challenge is not a session, and cannot complete a sign-in.
  expect((await http("GET", "/api/v1/account", { cookie: `${SESSION_COOKIE}=${mfa.value}` })).status).toBe(401);
  const wrongPurpose = await http("POST", "/api/v1/mfa/totp", { cookie: `${MFA_COOKIE}=${mfa.value}`, json: { code: "123456" } });
  expect(wrongPurpose.status).toBe(410);
  // The challenge was consumed by the mismatch: the page says so.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification expirée" })).toBeVisible();

  const { totp } = await enrolThroughUi(page, sa.email);
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  const session = (await registeredCookies(context)).find((c) => c.name === SESSION_COOKIE)!;
  // A session cookie is not a challenge.
  expect((await http("POST", "/api/v1/mfa/state", { cookie: `${MFA_COOKIE}=${session.value}`, json: {} })).status).toBe(410);
  // Strict bodies: no method / trustDevice / assurance chosen by the client.
  const cookie = `${SESSION_COOKIE}=${session.value}`;
  for (const [path, body] of [
    ["/api/v1/account/step-up", { password: PASSWORD, method: "password" }],
    ["/api/v1/account/step-up", { password: PASSWORD, assurance: "password" }],
    ["/api/v1/mfa/totp", { code: "123456", trustDevice: true }],
  ] as const) {
    const r = await http("POST", path, { cookie, json: body });
    expect(r.status, path).toBe(422);
  }
  // The method is inferred from the actor: password alone is not enough for staff.
  const pwOnly = await http("POST", "/api/v1/account/step-up", { cookie, json: { password: PASSWORD } });
  expect(pwOnly.status).toBe(422);
  for (const path of ["/api/v1/auth/two-factor/enable", "/api/v1/auth/two-factor/verify-totp", "/api/v1/auth/two-factor/verify-backup-code", "/api/v1/auth/two-factor/disable", "/api/v1/auth/two-factor/get-totp-uri"]) {
    const r = await http("POST", path, { cookie, json: {} });
    expect(r.status, path).toBe(404);
  }
});

liveTest("invitation return through MFA: the fixed return target survives the second step; no token in any URL", async ({ browser, request }) => {
  const owner = await guardedPage(browser);
  await adultWithHousehold(owner, request, "mfa.inviter", "Foyer Invitant");
  const staffPage = await fresh(browser);
  const sa = await staffAdult(staffPage, request, "mfa.invited");
  const { totp } = await enrolThroughUi(staffPage, sa.email);

  const sentAt = Date.now() - 1000;
  await owner.goto("/app/foyer");
  await owner.getByLabel("Adresse e-mail de la personne").fill(sa.email);
  await owner.getByRole("button", { name: "Envoyer l’invitation" }).click();
  await expect(owner.getByRole("status").filter({ hasText: "Invitation envoyée" })).toBeVisible();
  // The link and its fragment are registered by the helper before it returns.
  const mail = await invitationMail(request, sa.email, sentAt);

  const urls: string[] = [];
  staffPage.on("framenavigated", (f) => {
    if (f === staffPage.mainFrame()) urls.push(f.url());
  });
  await secretStep("ouvrir le lien d’invitation", async () => {
    await staffPage.goto(mail.link);
  });
  await expect(staffPage.getByRole("heading", { name: "Vous avez reçu une invitation" })).toBeVisible();
  await staffPage.locator("#main").getByRole("link", { name: "Se connecter" }).click();
  await expect(staffPage).toHaveURL(/\/connexion\?suite=invitation$/);
  await resetRateLimits();
  await staffPage.getByLabel("Adresse e-mail").fill(sa.email);
  await staffPage.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await staffPage.getByRole("button", { name: "Se connecter" }).click();
  await expect(staffPage).toHaveURL(/\/connexion\/deux-etapes\?suite=invitation$/);
  await fillSecret(staffPage, "#mfa-code", () => totp.next(), "code de connexion invité");
  await staffPage.getByRole("button", { name: "Valider" }).click();
  await expect(staffPage).toHaveURL(/\/invitation$/);
  await expect(staffPage.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  await staffPage.getByRole("button", { name: "Accepter l’invitation" }).click();
  await expect(staffPage.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeVisible();
  // No URL after the opener page carried a token (Chromium reports the opener URL, with its
  // fragment, more than once before the page removes it: those leading entries are skipped).
  // The message lists the URLs REDACTED (every registered value replaced), never a raw one.
  let first = 0;
  while (first < urls.length && sameValue(urls[first]!, mail.link)) first++;
  expect(first >= 1).toBe(true);
  const after = urls.slice(first).map((u) => redact(u));
  expect(after.every((u) => !/jeton|token/i.test(u) && !u.includes("[secret]")), after.join(" | ")).toBe(true);
  await owner.context().close();
  await staffPage.context().close();
});

liveTest("staff session limits: idle and suspended sessions lose access at once; no keep-alive", async ({ page, request }) => {
  const sa = await staffAdult(page, request, "mfa.idle");
  const { totp } = await enrolThroughUi(page, sa.email);
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  await page.waitForLoadState("networkidle");
  let calls = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) calls++;
  });
  await page.waitForTimeout(5_000);
  expect(calls).toBe(0);

  // 31 minutes without activity (controlled clock): the next request ends the session.
  expect(await fixtureAge("update auth_session set teka_last_activity_at = now() - interval '31 minutes' where user_id = $1", [sa.userId])).toBe(1);
  await page.goto("/app/compte");
  await expect(page).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/connexion\?etat=connexion-requise$/);

  // 8 h absolute from the ORIGINAL authentication, even when active.
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  expect(await fixtureAge("update auth_session set teka_authenticated_at = now() - interval '8 hours 1 minute', created_at = now() - interval '8 hours 1 minute' where user_id = $1", [sa.userId])).toBe(1);
  await page.goto("/app/compte");
  await expect(page).toHaveURL(/\/connexion\?etat=connexion-requise$/);

  // Suspension takes effect on the next request.
  await mfaLogin(page, sa.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  const cookie = await sessionCookieHeader(page.context());
  await dbQuery("update auth_user set status = 'suspended' where id = $1", [sa.userId]);
  await page.goto("/app/compte");
  // The session may already be deleted by the status change (then: sign-in required).
  await expect(page).toHaveURL(/\/connexion\?etat=(suspendu|connexion-requise)$/);
  expect([401, 403]).toContain((await http("GET", "/api/v1/account", { cookie })).status);
});
