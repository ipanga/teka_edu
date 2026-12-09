/**
 * Focus after success states (mobile viewport, keyboard) and sign-out failure handling.
 * Real server, real database, real Mailpit inbox. The ONLY mocked responses are the two
 * labelled sign-out failures (HTTP 500 and 429), intercepted in the browser; the normal
 * sign-out that follows is real.
 */
import { expect, test, type Page } from "@playwright/test";
import { BASE, dbQuery, fictionalEmail, linkFromInbox, login, PASSWORD, resetRateLimits } from "./support";

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async () => {
  await resetRateLimits();
});

const active = (page: Page) =>
  page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim() ?? "" }));

async function inViewport(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight;
  });
}

test("registration success: focus moves to the confirmation heading at the top, then the keyboard continues from there", async ({ page }) => {
  const email = fictionalEmail("focusreg");
  await page.goto("/inscription");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox", { name: /Je suis un adulte/ }).press("Space");
  await page.getByRole("checkbox", { name: /J’ai lu la politique de confidentialité/ }).press("Space");
  const submit = page.getByRole("button", { name: "Créer mon compte" });
  await submit.focus();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0); // the form is scrolled on mobile
  await page.keyboard.press("Enter");

  const heading = page.getByRole("heading", { level: 1, name: "Vérifiez votre boîte mail" });
  await expect(heading).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await inViewport(page, "h1")).toBe(true);
  // No implementation-facing enumeration explanation; a useful next step instead.
  await expect(page.getByText(/on ne révèle pas/)).toHaveCount(0);

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Se connecter" }).last()).toBeFocused();

  // An unrelated re-render (resend + its 1 s countdown) never pulls focus back to the heading.
  await page.keyboard.press("Tab");
  expect((await active(page)).text).toContain("Renvoyer");
  await page.keyboard.press("Enter");
  await expect(page.getByText("un nouveau lien vient d’être envoyé")).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await active(page)).tag).not.toBe("H1");
});

test("household success: focus moves to the confirmation heading, visible on mobile, then to the next action", async ({ page, request }) => {
  const email = fictionalEmail("focushh");
  await page.goto("/inscription");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await login(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);

  await page.getByLabel("Nom du foyer (facultatif)").fill("Foyer Focus");
  await page.getByLabel("Nom du foyer (facultatif)").press("Enter");
  const heading = page.getByRole("heading", { name: "Votre foyer est prêt" });
  await expect(heading).toBeFocused();
  expect(await inViewport(page, "h2[tabindex='-1']")).toBe(true);
  // Phase 07-B: the next action is the first child; « Mes enfants » stays reachable right after it.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Ajouter mon premier enfant" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Aller à Mes enfants" })).toBeFocused();
});

test("e-mail request confirmation receives focus after it is rendered", async ({ page }) => {
  await page.goto("/mot-de-passe-oublie");
  await page.getByLabel("Adresse e-mail").fill(fictionalEmail("focusreq"));
  await page.getByLabel("Adresse e-mail").press("Enter");
  await expect(page.getByText("Si un compte existe pour cette adresse")).toBeVisible();
  const focused = await active(page);
  expect(focused.tag).toBe("DIV");
  expect(focused.text).toContain("Si un compte existe pour cette adresse");
});

test("sign-out: HTTP 500 and 429 keep the page and say the session may still be open; the real sign-out then closes it", async ({ page, request, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); // sidebar sign-out button
  const email = fictionalEmail("logoutfail");
  await page.goto("/inscription");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await login(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);
  const sessions = async () =>
    (await dbQuery<{ n: number }>("select count(*)::int as n from auth_session s join auth_user u on u.id = s.user_id where u.email = $1", [email]))[0]!.n;
  expect(await sessions()).toBe(1);
  const cookiesBefore = await page.context().cookies();

  const failures = [
    { status: 500, code: "internal_error", text: "La déconnexion n’a pas abouti" },
    { status: 429, code: "rate_limited", text: "Trop de tentatives de déconnexion" },
  ];
  for (const f of failures) {
    // MOCK (labelled): only this failure response is intercepted; nothing reaches the server.
    await page.route("**/api/v1/auth/sign-out", (route) =>
      route.fulfill({ status: f.status, contentType: "application/problem+json", body: JSON.stringify({ status: f.status, code: f.code, title: "mock" }) }),
    );
    const button = page.getByRole("button", { name: "Se déconnecter" }).first();
    await button.click();
    await expect(page.getByRole("alert").filter({ hasText: f.text })).toBeVisible();
    await expect(page).toHaveURL(/\/bienvenue$/);
    await expect(page.getByRole("heading", { name: "Vous êtes déconnecté·e" })).toHaveCount(0);
    await expect(button).toBeEnabled();
    await expect(button).not.toHaveAttribute("aria-busy", "true");
    expect(await sessions()).toBe(1);
    await page.unroute("**/api/v1/auth/sign-out");
  }

  // Real sign-out (no interception).
  await page.getByRole("button", { name: "Se déconnecter" }).first().click();
  await expect(page.getByRole("heading", { name: "Vous êtes déconnecté·e" })).toBeVisible();
  expect(await sessions()).toBe(0);

  // The old cookie, replayed in a fresh context, is refused.
  const replay = await browser.newContext({ baseURL: BASE });
  await replay.addCookies(cookiesBefore);
  const p = await replay.newPage();
  await p.goto("/app");
  await expect(p).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await replay.close();
});
