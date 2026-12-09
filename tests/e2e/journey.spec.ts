import { expect, test } from "@playwright/test";
import { adultWithHousehold, dbQuery, fictionalEmail, fixtureQuery, linkFromInbox, login, PASSWORD, register, resetRateLimits } from "./support";

test.beforeEach(async () => {
  await resetRateLimits();
});

test("registration → verification (real inbox) → login → household → empty children → reload → logout", async ({ page, request }) => {
  const email = await adultWithHousehold(page, request, "journey", "Foyer Essai");

  await page.getByRole("link", { name: "Aller à Mes enfants" }).click();
  // Phase 07-D (TD-7): the link carries the new household (familyHref), so the page opens on that household.
  await expect(page).toHaveURL(/\/app\?foyer=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Mes enfants" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Aucun profil d’enfant pour l’instant" })).toBeVisible();
  // Phase 3B.1: the only child operation offered is the REAL add form (database-backed,
  // tests/e2e/children.spec.ts); still no fictional progress or statistics.
  await expect(page.getByRole("button", { name: /ajouter/i })).toHaveCount(0);
  // Phase 3B.2 (correction R44): family links name the displayed household (?foyer=).
  const me = (await (await page.request.get("/api/v1/me")).json()) as { memberships: { householdId: string }[] };
  for (const link of await page.getByRole("link", { name: /ajouter un enfant/i }).all()) {
    await expect(link).toHaveAttribute("href", `/app/enfants/ajouter?foyer=${me.memberships[0]!.householdId}`);
  }
  // Phase 3C.4: the explanatory copy may now NAME sessions and observations (« seules les séances
  // faites … sont comptées »), but an empty household still shows no figure, no history, no tile
  // and no child link: nothing is invented before a child and its records exist.
  await expect(page.locator(".stat, .stat-grid, .history, .data-table, .act-dots, .obs-row")).toHaveCount(0);
  await expect(page.getByText(/\d+\s*(séances?|minutes?|min\b|activités?|observations?|journées?|compétences?)/i)).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^(Séance du jour|Progression|Voir le profil) de / })).toHaveCount(0);
  await expect(page.getByText(/statistique|pourcentage|score/i)).toHaveCount(0);

  // Reload keeps the database-backed state.
  await page.reload();
  await expect(page.getByText("Foyer Essai").first()).toBeVisible();
  await page.goto("/bienvenue");
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("link", { name: "Mon foyer" }).first().click();
  await expect(page.locator("dd", { hasText: "Propriétaire" })).toBeVisible();

  // PRIVILEGED FIXTURE READ (ground truth): FORCE RLS hides household rows from the migrator.
  const rows = await fixtureQuery<{ n: number }>(
    "select count(*)::int as n from household_membership m join auth_user u on u.id = m.user_id where u.email = $1 and m.role = 'owner' and m.status = 'active'",
    [email],
  );
  expect(rows[0]!.n).toBe(1);

  // Real logout: the session row is deleted and protected pages redirect.
  await page.getByRole("button", { name: "Se déconnecter" }).first().click();
  await expect(page.getByRole("heading", { name: "Vous êtes déconnecté·e" })).toBeVisible();
  const sessions = await dbQuery<{ n: number }>("select count(*)::int as n from auth_session s join auth_user u on u.id = s.user_id where u.email = $1", [email]);
  expect(sessions[0]!.n).toBe(0);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await expect(page.getByText("Connectez-vous pour accéder à cet espace.")).toBeVisible();
});

test("an unverified adult cannot sign in and can resend the link", async ({ page }) => {
  const email = fictionalEmail("unverified");
  await register(page, email);
  await login(page, email);
  await expect(page.getByText("Confirmez d’abord votre adresse e-mail")).toBeVisible();
  await expect(page.getByRole("button", { name: /Renvoyer le lien de confirmation/ })).toBeVisible();
  await expect(page).toHaveURL(/\/connexion$/);
});

test("used and invalid verification links show safe states and never sign in", async ({ page, request, context }) => {
  const email = fictionalEmail("links");
  await register(page, email);
  const link = await linkFromInbox(request, email, "Confirmez");
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Ce lien a déjà servi" })).toBeVisible();
  expect((await context.cookies()).filter((c) => c.name.includes("session_token"))).toHaveLength(0);
  await page.goto(link.replace(/token=[^&]+/, "token=abc.def.ghijklmnopqrstuvwxyz"));
  await expect(page.getByRole("heading", { name: "Lien non valable" })).toBeVisible();
  await page.goto("/verification?error=TOKEN_EXPIRED");
  await expect(page.getByRole("heading", { name: "Ce lien a expiré" })).toBeVisible();
  // The landing pages never carry a token in the address bar.
  expect(page.url()).not.toContain("token=");
});

test("password recovery through the real inbox: token removed from the address bar, sessions revoked, old password refused", async ({ page, request, browser }) => {
  const email = await adultWithHousehold(page, request, "reset", "Foyer Reset");
  // A second device with its own session.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await resetRateLimits();
  await login(otherPage, email);
  await expect(otherPage).toHaveURL(/\/app$/);

  const fresh = await browser.newContext();
  const p = await fresh.newPage();
  await p.goto("/mot-de-passe-oublie");
  await p.getByLabel("Adresse e-mail").fill(email);
  const since = Date.now() - 1000;
  await p.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(p.getByText("Si un compte existe pour cette adresse")).toBeVisible();
  const link = await linkFromInbox(request, email, "Réinitialiser", since);
  await p.goto(link);
  await expect(p.getByRole("heading", { name: "Choisir un nouveau mot de passe" })).toBeVisible();
  expect(p.url()).toBe("http://localhost:3100/reinitialisation");
  const newPassword = "Une toute nouvelle phrase pour le soir";
  await p.getByLabel("Nouveau mot de passe").fill(newPassword);
  await p.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(p.getByRole("heading", { name: "Mot de passe modifié" })).toBeVisible();

  // Every previous session is closed.
  await otherPage.goto("/app");
  await expect(otherPage).toHaveURL(/\/connexion\?etat=connexion-requise$/);
  await page.goto("/app/compte");
  await expect(page).toHaveURL(/\/connexion\?etat=connexion-requise$/);

  await resetRateLimits();
  await login(p, email, PASSWORD);
  await expect(p.locator("#login-sum")).toBeFocused();
  await expect(p.locator("#login-email-err")).toContainText("Adresse ou mot de passe incorrect");
  await login(p, email, newPassword);
  await expect(p).toHaveURL(/\/app$/);

  // The used link cannot be replayed.
  await p.goto(link);
  await expect(p.getByRole("heading", { name: "Ce lien n’est plus valable" })).toBeVisible();
  await other.close();
  await fresh.close();
});
