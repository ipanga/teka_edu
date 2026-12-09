/**
 * Phase 3B.3 account settings in real Chromium against the real Next server, PostgreSQL
 * and Mailpit: profile and version conflicts, password change with rotation of the current
 * bearer, lost answers on the real server, session revocation (selected, others, all) with
 * recent authentication, adults without any household, no background polling.
 * Every context is GUARDED (support/live: bearer cookies registered before the browser
 * receives them; each test body runs inside one redacting step); cookies are compared as
 * booleans; this spec writes no failure screenshot, trace or video.
 */
import { noRegisteredSecret, sameValue } from "./support/secrets";
import { expect, type Browser, type Page } from "@playwright/test";
import { adultWithHousehold, dbQuery, login, PASSWORD, resetRateLimits, verifiedAdult } from "./support";
import { guardedContext, liveTest, test } from "./support/live";
import { holdBeforeCommit, http, loseAnswer, sessionCookieHeader } from "./support/mfa";

test.use({ screenshot: "off", trace: "off", video: "off" });
test.beforeEach(async () => {
  await resetRateLimits();
});

const FIREFOX_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const NEW_PASSWORD = "Une autre phrase locale pour la rotation";

async function signedInContext(browser: Browser, email: string, password = PASSWORD, userAgent?: string): Promise<Page> {
  const ctx = await guardedContext(browser, userAgent ? { userAgent } : {});
  const p = await ctx.newPage();
  await resetRateLimits();
  await login(p, email, password);
  await expect(p).toHaveURL(/\/app(\?|$)/);
  return p;
}

async function accountStatus(cookie: string): Promise<number> {
  return (await http("GET", "/api/v1/account", { cookie })).status;
}

liveTest("an adult without any household reaches the account page (no household creation forced); deferred controls are not operational", async ({ page, request }) => {
  await verifiedAdult(page, request, "acc.nohh");
  await page.goto("/app/compte");
  await expect(page).toHaveURL(/\/app\/compte$/);
  await expect(page.getByRole("heading", { level: 1, name: "Mon compte" })).toBeVisible();
  await expect(page.locator("#sec-profil")).toContainText("vérifiée");
  await expect(page.locator(".hh-pill")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Appareils et sessions" })).toBeVisible();
  await expect(page.locator("#sec-dev .device-row")).toHaveCount(1);
  await expect(page.locator("#sec-dev")).toContainText("Cet appareil");
  // Deferred: explained, never a dead operational button.
  await expect(page.locator("#sec-data")).toContainText("arriveront plus");
  await expect(page.getByRole("button", { name: /Exporter|Supprimer|Changer d’adresse/ })).toHaveCount(0);
  await expect(page.locator("#sec-secu")).toContainText("Pas encore proposée pour les comptes parents.");
  // A profile change works without a household too.
  await page.locator("#acc-name").fill("Ama");
  await page.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Nom enregistré." })).toBeVisible();
  // Nothing in web storage; no raw user agent, address or token in the page.
  const text = (await page.locator("main").textContent()) ?? "";
  expect(/Mozilla\/5\.0|HeadlessChrome|127\.0\.0\.1|::1/.test(text)).toBe(false);
  const storage = await page.evaluate(() => ({ local: Object.keys(localStorage).length, session: Object.keys(sessionStorage).length }));
  expect(storage).toEqual({ local: 0, session: 0 });
});

liveTest("display name: validation with focused summary, save, clear, and a version conflict across two tabs (nothing overwritten)", async ({ page, request, context }) => {
  await adultWithHousehold(page, request, "acc.profile", "Foyer Profil");
  await page.goto("/app/compte");
  await page.locator("#acc-name").fill("a".repeat(41));
  await page.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(page.locator("#acc-name-sum")).toBeFocused();
  await expect(page.locator("#acc-name")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#acc-name-sum").getByRole("link").click();
  await expect(page.locator("#acc-name")).toBeFocused();

  const other = await context.newPage();
  await other.goto("/app/compte");
  await expect(other.locator("#acc-name")).toBeVisible();
  await page.locator("#acc-name").fill("Ama");
  await page.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Nom enregistré." })).toBeVisible();
  await expect(page.locator("#sec-profil dd").nth(1)).toHaveText("Ama");

  // The other tab still holds the old version: refused, nothing overwritten.
  await other.locator("#acc-name").fill("Kofi");
  await other.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(other.getByRole("status").filter({ hasText: "Rien n’a été écrasé" })).toBeVisible();
  await expect(other.getByRole("button", { name: "Enregistrer le nom" })).toBeDisabled();
  await other.getByRole("button", { name: "Recharger le profil" }).click();
  await expect(other.locator("#acc-name")).toHaveValue("Ama");
  await other.locator("#acc-name").fill("Kofi");
  await other.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(other.getByRole("status").filter({ hasText: "Nom enregistré." })).toBeVisible();
  await other.getByRole("button", { name: "Retirer le nom" }).click();
  await expect(other.getByRole("status").filter({ hasText: "Nom retiré." })).toBeVisible();
  await expect(other.locator("#sec-profil dd").nth(1)).toHaveText("Aucun");
});

liveTest("password change: the OLD current bearer (captured and proven valid before) dies, ONE rotated session is kept, every other session is closed", async ({ browser, request }) => {
  const a = await guardedContext(browser);
  const pa = await a.newPage();
  const email = await adultWithHousehold(pa, request, "acc.rotate", "Foyer Rotation");
  const pb = await signedInContext(browser, email, PASSWORD, FIREFOX_WINDOWS);

  const oldA = await sessionCookieHeader(a);
  const oldB = await sessionCookieHeader(pb.context());
  expect(oldA !== "" && oldB !== "").toBe(true);
  // Positive control BEFORE the change: both bearers work.
  expect(await accountStatus(oldA)).toBe(200);
  expect(await accountStatus(oldB)).toBe(200);

  await pa.goto("/app/compte");
  await expect(pa.locator("#sec-dev .device-row")).toHaveCount(2);
  // Wrong current password: refused, nothing changed.
  await pa.locator("#cpw-cur").fill("Pas le bon mot de passe du tout ici");
  await pa.locator("#cpw-new").fill(NEW_PASSWORD);
  await pa.getByRole("button", { name: "Changer le mot de passe" }).click();
  await expect(pa.locator("#cpw-cur-err")).toContainText("Le mot de passe actuel est incorrect");
  await expect(pa.locator("#cpw-cur")).toHaveValue("");
  await expect(pa.locator("#cpw-new")).toHaveValue("");
  expect(await accountStatus(oldB)).toBe(200);

  await pa.locator("#cpw-cur").fill(PASSWORD);
  await pa.locator("#cpw-new").fill(NEW_PASSWORD);
  await pa.getByRole("button", { name: "Changer le mot de passe" }).click();
  await expect(pa.getByRole("status").filter({ hasText: "Mot de passe modifié." })).toBeVisible();
  await expect(pa.locator("#sec-dev .device-row")).toHaveCount(1);

  const newA = await sessionCookieHeader(a);
  expect(newA !== "" && !sameValue(newA, oldA)).toBe(true);
  expect(await accountStatus(newA)).toBe(200);
  expect(await accountStatus(oldA)).toBe(401);
  expect(await accountStatus(oldB)).toBe(401);
  await pb.goto("/app");
  await expect(pb).toHaveURL(/\/connexion\?etat=connexion-requise$/);

  // The old password is refused, the new one works.
  await resetRateLimits();
  await login(pb, email, PASSWORD);
  await expect(pb.locator("#login-email-err")).toContainText("Adresse ou mot de passe incorrect");
  await login(pb, email, NEW_PASSWORD);
  await expect(pb).toHaveURL(/\/app$/);
  await a.close();
  await pb.context().close();
});

liveTest("password change with a LOST answer on the real server: no false success, no false rollback", async ({ browser, request }) => {
  const a = await guardedContext(browser);
  const pa = await a.newPage();
  const email = await adultWithHousehold(pa, request, "acc.lost", "Foyer Perdu");
  await pa.goto("/app/compte");
  await expect(pa.locator("#cpw-cur")).toBeVisible();

  // 1. Control: the request never reaches the server. Nothing changed, the page says it
  // cannot confirm, the session is still there, the old password still works.
  const before = loseAnswer(pa, "/api/v1/auth/change-password", "before");
  await pa.locator("#cpw-cur").fill(PASSWORD);
  await pa.locator("#cpw-new").fill(NEW_PASSWORD);
  await pa.getByRole("button", { name: "Changer le mot de passe" }).click();
  expect(await before.server).toBeNull();
  await expect(pa.getByRole("alert").filter({ hasText: "Le changement du mot de passe n’a pas pu être confirmé. Il a peut-être été effectué, et la connexion de cet appareil peut avoir changé" })).toBeVisible();
  await expect(pa.getByText("Mot de passe modifié.")).toHaveCount(0);
  await expect(pa.locator("#cpw-cur")).toHaveValue("");
  const check = await signedInContext(browser, email, PASSWORD);
  await check.context().close();

  // 2. Delivered and COMMITTED by the real server, answer (and its new cookie) lost.
  const old = await sessionCookieHeader(a);
  expect(await accountStatus(old)).toBe(200);
  const after = loseAnswer(pa, "/api/v1/auth/change-password", "after-garble");
  await pa.locator("#cpw-cur").fill(PASSWORD);
  await pa.locator("#cpw-new").fill(NEW_PASSWORD);
  await pa.getByRole("button", { name: "Changer le mot de passe" }).click();
  expect(await after.server).toBe(200);
  const note = pa.getByRole("alert").filter({ hasText: "cet appareil n’est plus connecté : le mot de passe a peut-être été modifié" });
  await expect(note).toBeVisible();
  await expect(note.getByRole("link", { name: "Se reconnecter" })).toBeVisible();
  await expect(pa.getByText(/Rien n’a été modifié|probablement/)).toHaveCount(0);
  // Real state: the change happened; the old bearer is dead; new password only.
  expect(await accountStatus(old)).toBe(401);
  const p = await (await guardedContext(browser)).newPage();
  await resetRateLimits();
  await login(p, email, PASSWORD);
  await expect(p.locator("#login-email-err")).toContainText("Adresse ou mot de passe incorrect");
  await login(p, email, NEW_PASSWORD);
  await expect(p).toHaveURL(/\/app$/);
  await a.close();
  await p.context().close();
});

liveTest("password change answer lost BEFORE commit (the server request really held): unknown, then committed on release", async ({ browser, request }) => {
  const a = await guardedContext(browser);
  const pa = await a.newPage();
  const email = await adultWithHousehold(pa, request, "acc.held", "Foyer Retenu");
  const [u] = await dbQuery<{ id: string }>("select id from auth_user where email = $1", [email]);
  await pa.goto("/app/compte");
  const old = await sessionCookieHeader(a);
  expect(await accountStatus(old)).toBe(200);
  const held = await holdBeforeCommit(pa, "/api/v1/auth/change-password", u!.id);
  await pa.locator("#cpw-cur").fill(PASSWORD);
  await pa.locator("#cpw-new").fill(NEW_PASSWORD);
  await pa.getByRole("button", { name: "Changer le mot de passe" }).click();
  await held.fetched;
  // While the request is pending on the server, this device still reads as signed in: the
  // page says the change may have happened, never that nothing changed.
  await expect(pa.getByRole("alert").filter({ hasText: "Le changement du mot de passe n’a pas pu être confirmé. Il a peut-être été effectué, et la connexion de cet appareil peut avoir changé" })).toBeVisible();
  await expect(pa.getByText(/Mot de passe modifié\.|Rien n’a été modifié/)).toHaveCount(0);
  await held.release();
  expect(await held.server).toBe(200);
  // Committed after release: the old bearer is dead, the new password works.
  expect(await accountStatus(old)).toBe(401);
  const p = await (await guardedContext(browser)).newPage();
  await resetRateLimits();
  await login(p, email, NEW_PASSWORD);
  await expect(p).toHaveURL(/\/app$/);
  await a.close();
  await p.context().close();
});

liveTest("sessions: coarse labels; selected, others and all revocation with recent authentication bound to THIS session", async ({ browser, request }) => {
  const a = await guardedContext(browser);
  const pa = await a.newPage();
  const email = await adultWithHousehold(pa, request, "acc.sessions", "Foyer Sessions");
  const pb = await signedInContext(browser, email, PASSWORD, FIREFOX_WINDOWS);
  const pc = await signedInContext(browser, email, PASSWORD, SAFARI_IPHONE);

  await pa.goto("/app/compte");
  const rows = pa.locator("#sec-dev .device-row");
  await expect(rows).toHaveCount(3);
  await expect(pa.locator("#sec-dev")).toContainText("Firefox · Windows");
  await expect(pa.locator("#sec-dev")).toContainText("Safari · iOS");
  await expect(rows.filter({ hasText: "Cet appareil" })).toHaveCount(1);
  const devText = (await pa.locator("#sec-dev").textContent()) ?? "";
  expect(/Mozilla|Gecko|AppleWebKit|127\.0\.0\.1/.test(devText)).toBe(false);
  expect(noRegisteredSecret(devText)).toBe(true);

  // A proof of ANOTHER session does not count here: C has none, revoke-others is refused.
  const cookieC = await sessionCookieHeader(pc.context());
  const refused = await http("POST", "/api/v1/account/sessions/revoke-others", { cookie: cookieC, json: {} });
  expect([refused.status, refused.code]).toEqual([403, "step_up_required"]);

  // Selected session (B): the dialog asks for the password; empty, then wrong, then right.
  await pa.setViewportSize({ width: 360, height: 800 });
  // TEKA-V2-P07D1: this device first; the two others behind « Voir les autres appareils (2) » (native disclosure).
  await expect(rows.first()).toContainText("Cet appareil");
  const othersToggle = pa.locator("#sec-dev summary", { hasText: "Voir les autres appareils (2)" });
  await expect(othersToggle).toBeVisible();
  await expect(pa.getByRole("button", { name: "Déconnecter Firefox · Windows" })).toBeHidden();
  await othersToggle.click();
  const opener = pa.getByRole("button", { name: "Déconnecter Firefox · Windows" });
  await opener.click();
  const dialog = pa.getByRole("dialog", { name: "Déconnecter Firefox · Windows ?" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box !== null && box.x >= 16 && box.x + box.width <= 360 - 16 && box.y >= 16).toBe(true);
  await dialog.getByRole("button", { name: "Déconnecter" }).click();
  await expect(dialog.locator(".error-summary")).toBeFocused();
  await dialog.getByLabel("Mot de passe actuel").fill("Pas le bon mot de passe du tout ici");
  await dialog.getByRole("button", { name: "Déconnecter" }).click();
  await expect(dialog.locator(".error-summary")).toContainText("Mot de passe ou code incorrect. Rien n’a été modifié.");
  await expect(dialog.locator("p.field-error").first()).toContainText("Mot de passe ou code incorrect");
  await expect(dialog.getByLabel("Mot de passe actuel")).toHaveValue("");
  // Escape cancels, clears the typed password and returns focus to the opener.
  await dialog.getByLabel("Mot de passe actuel").fill("texte tapé puis abandonné");
  await pa.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(dialog.getByLabel("Mot de passe actuel")).toHaveValue("");
  await dialog.getByLabel("Mot de passe actuel").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Déconnecter" }).click();
  await expect(dialog).toBeHidden();
  await expect(pa.getByRole("status").filter({ hasText: "1 session fermée." })).toBeVisible();
  await expect(rows).toHaveCount(2);
  await pb.goto("/app");
  await expect(pb).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await pa.setViewportSize({ width: 1440, height: 900 });

  // The proof was consumed: the next action asks again. Others: C closed, A kept.
  await pa.getByRole("button", { name: "Déconnecter les autres appareils" }).click();
  const others = pa.getByRole("dialog", { name: "Déconnecter les autres appareils ?" });
  await others.getByLabel("Mot de passe actuel").fill(PASSWORD);
  await others.getByRole("button", { name: "Déconnecter les autres" }).click();
  await expect(pa.getByRole("status").filter({ hasText: "1 session fermée." })).toBeVisible();
  await expect(rows).toHaveCount(1);
  expect(await accountStatus(cookieC)).toBe(401);
  await pc.goto("/app");
  await expect(pc).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await pa.goto("/app/compte");
  await expect(pa.getByRole("heading", { level: 1, name: "Mon compte" })).toBeVisible();

  // All, including this one: the page leaves for the sign-in page; D is closed too.
  const pd = await signedInContext(browser, email);
  const cookieD = await sessionCookieHeader(pd.context());
  await pa.reload();
  await pa.getByRole("button", { name: "Déconnecter tous les appareils, y compris celui-ci" }).click();
  const all = pa.getByRole("dialog", { name: "Déconnecter tous les appareils ?" });
  await all.getByLabel("Mot de passe actuel").fill(PASSWORD);
  await all.getByRole("button", { name: "Tout déconnecter" }).click();
  await expect(pa).toHaveURL(/\/connexion\?etat=sessions-fermees$/);
  await expect(pa.getByText("Vos sessions ont été fermées, y compris sur cet appareil.")).toBeVisible();
  expect(await accountStatus(cookieD)).toBe(401);
  await pa.goto("/app/compte");
  await expect(pa).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  for (const p of [pb, pc, pd]) await p.context().close();
  await a.close();
});

liveTest("a revocation whose answer is lost is reconciled by re-reading the list (never re-sent)", async ({ browser, request }) => {
  const a = await guardedContext(browser);
  const pa = await a.newPage();
  const email = await adultWithHousehold(pa, request, "acc.revlost", "Foyer Liste");
  const pb = await signedInContext(browser, email, PASSWORD, FIREFOX_WINDOWS);
  await pa.goto("/app/compte");
  await expect(pa.locator("#sec-dev .device-row")).toHaveCount(2);
  const lost = loseAnswer(pa, "/api/v1/account/sessions/revoke-others", "after-abort");
  await pa.getByRole("button", { name: "Déconnecter les autres appareils" }).click();
  const dialog = pa.getByRole("dialog", { name: "Déconnecter les autres appareils ?" });
  await dialog.getByLabel("Mot de passe actuel").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Déconnecter les autres" }).click();
  expect(await lost.server).toBe(200);
  await expect(pa.getByRole("status").filter({ hasText: "La liste ci-dessous vient d’être relue" })).toBeVisible();
  await expect(pa.locator("#sec-dev .device-row")).toHaveCount(1);
  await pb.goto("/app");
  await expect(pb).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await pb.context().close();
  await a.close();
});

liveTest("no background polling: an idle account page sends no request", async ({ page, request }) => {
  await adultWithHousehold(page, request, "acc.idle", "Foyer Calme");
  await page.goto("/app/compte");
  await expect(page.locator("#sec-dev .device-row")).toHaveCount(1);
  await page.waitForLoadState("networkidle");
  let calls = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) calls++;
  });
  await page.waitForTimeout(6_000);
  expect(calls).toBe(0);
});
