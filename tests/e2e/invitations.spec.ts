/**
 * Phase 3B.2 end to end: caregiver invitations, members and grants, and multi-household
 * display (correction R44), on the REAL production Next server, a disposable PostgreSQL
 * database under FORCE row-level security, the REAL Mailpit inbox and Chromium.
 *
 * Everything is created through the real UI and /api/v1 (no caregiver fixture any more):
 * owners invite, the invitation e-mail is read from Mailpit, the invitee opens the link in
 * a browser (token in the fragment -> private HttpOnly cookie), signs up / verifies / signs
 * in, previews and accepts. The privileged E2E fixture is used only for ground truth, the
 * controlled clock (expiry) and lock holding. Tokens stay in test memory: never printed,
 * never in an assertion message; Playwright traces and videos are off (playwright.config).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Cookie, type Locator, type Page, type Route } from "@playwright/test";
import { audit, VIEWPORTS } from "./audit";
import { addChild, adultWithHousehold, BASE, fictionalEmail, fixtureAgeInvitation, fixtureHoldLock, fixtureQuery, invitationMail, linkFromInbox, login, PASSWORD, resetRateLimits, verifiedAdult } from "./support";

const REPORT = "invitations-a11y-results.json";

test.beforeEach(async () => {
  await resetRateLimits();
});

async function householdOf(page: Page): Promise<string> {
  const me = (await (await page.request.get("/api/v1/me")).json()) as { memberships: { householdId: string; role: string }[] };
  return me.memberships.find((m) => m.role === "owner")!.householdId;
}
async function cookieOf(context: BrowserContext, name: string) {
  return (await context.cookies()).find((c) => c.name === name);
}
const mainNav = (page: Page) => page.getByRole("navigation", { name: "Navigation principale", exact: true });

/**
 * B2-DIALOG-POSITION: an open modal sits centred with the designed 16 px viewport gap on
 * every side (not flush top-left), and its action stays reachable inside it.
 */
async function expectCentredDialog(dialog: Locator, vp: { w: number; h: number }, action: string) {
  const box = (await dialog.boundingBox())!;
  const gaps = { left: box.x, right: vp.w - (box.x + box.width), top: box.y, bottom: vp.h - (box.y + box.height) };
  for (const [side, gap] of Object.entries(gaps)) expect(gap, `dialog ${vp.w} ${side} gap`).toBeGreaterThanOrEqual(15.5);
  expect(Math.abs(gaps.left - gaps.right), `dialog ${vp.w} horizontally centred`).toBeLessThanOrEqual(1);
  expect(Math.abs(gaps.top - gaps.bottom), `dialog ${vp.w} vertically centred`).toBeLessThanOrEqual(1);
  const button = dialog.getByRole("button", { name: action, exact: true });
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport();
}

/** Owner invites through the real API (same-origin, Idempotency-Key). */
async function inviteViaApi(owner: Page, hid: string, email: string, grants: { childId: string; permission: "read" | "record" }[]): Promise<string> {
  const r = await owner.request.post(`/api/v1/households/${hid}/invitations`, { headers: { origin: BASE, "idempotency-key": randomUUID() }, data: { email, grants } });
  expect(r.status()).toBe(201);
  const b = (await r.json()) as { invitation: { id: string }; emailDelivery: string };
  expect(b.emailDelivery).toBe("sent");
  return b.invitation.id;
}

/** The invitee (signed in) opens the link and accepts in the browser. */
async function acceptInBrowser(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(page).toHaveURL(/\/invitation$/);
  await expect(page.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  await page.getByRole("button", { name: "Accepter l’invitation" }).click();
  await expect(page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeVisible();
}

/** A verified adult signed in on its own household (owner), in a fresh browser context. */
async function owner(browser: Browser, request: APIRequestContext, label: string, name: string) {
  await resetRateLimits();
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = await adultWithHousehold(page, request, label, name);
  return { context, page, email, hid: await householdOf(page) };
}

test("invitation end to end: per-child access (none by default), mail without family details, generic page before sign-in, the handoff survives sign-up / verification / sign-in, minimal preview, atomic acceptance, only the granted child", async ({ browser, request }) => {
  const o = await owner(browser, request, "inv.owner", "Foyer Lumière");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const noe = await addChild(o.page, "Noé", "Petite Section");

  // Owner: « Mon foyer » - nothing pre-selected for any child.
  await o.page.goto("/app/foyer");
  for (const name of ["Mila · Petite Section", "Noé · Petite Section"]) {
    await expect(o.page.getByRole("group", { name }).getByRole("radio", { name: "Aucun accès" })).toBeChecked();
  }
  const invitee = fictionalEmail("inv.newcomer");
  const t0 = Date.now();
  await o.page.getByLabel("Adresse e-mail de la personne").fill(invitee);
  await o.page.getByRole("group", { name: "Mila · Petite Section" }).locator("label.choice", { hasText: "Lire les progrès" }).click();
  await o.page.getByRole("button", { name: "Envoyer l’invitation" }).click();
  const sent = o.page.getByRole("status").filter({ hasText: "Invitation envoyée à" });
  await expect(sent).toBeVisible();
  await expect(o.page.locator(":focus")).toContainText("Invitation envoyée à"); // the confirmation receives focus
  const invitations = o.page.locator("section", { has: o.page.getByRole("heading", { name: "Invitations", exact: true }) });
  await expect(invitations.locator("strong", { hasText: invitee })).toBeVisible();
  await expect(invitations.getByText("En attente", { exact: true })).toBeVisible();
  await expect(invitations.getByText("Mila · lecture")).toBeVisible();

  // The e-mail: token only in the fragment; no child name, no household label, no inviter.
  const mail = await invitationMail(request, invitee, t0);
  expect(mail.subject).toBe("Invitation à rejoindre un foyer sur Teka Edu");
  for (const leak of ["Mila", "Noé", "Foyer Lumière", o.email, mila, noe]) {
    expect(mail.text.includes(leak) || mail.html.includes(leak)).toBe(false);
  }
  const token = new URL(mail.link).hash.replace("#jeton=", "");

  // The invitee, not signed in: generic page; the fragment is gone from the address bar.
  const ci = await browser.newContext();
  const pi = await ci.newPage();
  await pi.goto(mail.link);
  await expect(pi).toHaveURL(`${BASE}/invitation`);
  await expect(pi.getByRole("heading", { name: "Vous avez reçu une invitation" })).toBeVisible();
  expect(await pi.content()).not.toMatch(/Mila|Noé|Foyer Lumière|jeton/);
  const handoff = await cookieOf(ci, "teka3e.invitation");
  expect([handoff?.path, handoff?.httpOnly, handoff?.sameSite, handoff?.value === token]).toEqual(["/api/v1/invitations", true, "Lax", true]);
  expect(handoff!.expires - Date.now() / 1000).toBeLessThanOrEqual(1800);

  // Sign-up with the invited address; verification; sign-in returns to the invitation.
  await pi.locator("#main").getByRole("link", { name: "Créer un compte" }).click();
  await expect(pi).toHaveURL(/\/inscription\?suite=invitation$/);
  await pi.getByLabel("Adresse e-mail").fill(invitee);
  await pi.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await pi.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await pi.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await pi.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(pi.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
  await pi.goto(await linkFromInbox(request, invitee, "Confirmez"));
  await expect(pi.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  expect((await cookieOf(ci, "teka3e.invitation"))?.value === token).toBe(true); // kept through sign-up and verification
  await pi.getByRole("link", { name: "Connectez-vous pour l’ouvrir" }).click();
  await expect(pi).toHaveURL(/\/connexion\?suite=invitation$/);
  await pi.getByLabel("Adresse e-mail").fill(invitee);
  await pi.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await pi.getByRole("button", { name: "Se connecter" }).click();
  await expect(pi).toHaveURL(`${BASE}/invitation`);

  // Minimal preview: the granted child's preferred name and permission, nothing else.
  await expect(pi.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  await expect(pi.getByText("Mila (lecture seule)")).toBeVisible();
  expect(await pi.content()).not.toMatch(/Noé|Foyer Lumière/);
  await pi.getByRole("button", { name: "Accepter l’invitation" }).click();
  await expect(pi.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeFocused();
  expect(await cookieOf(ci, "teka3e.invitation")).toBeUndefined();
  await pi.getByRole("link", { name: "Ouvrir mon espace" }).click();
  await expect(pi).toHaveURL(new RegExp(`/app\\?foyer=${o.hid}$`));
  await expect(pi.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  await expect(pi.getByRole("heading", { level: 2, name: "Noé" })).toHaveCount(0);
  expect((await pi.goto(`/app/enfants/${noe}`))?.status()).toBe(404);
  expect((await pi.goto(`/app/enfants/${mila}`))?.status()).toBe(200);
  await expect(pi.getByText("lecture seule")).toBeVisible();

  // Ground truth: one caregiver membership linked to the invitation, exactly one grant.
  const rows = await fixtureQuery<{ role: string; permission: string; child_id: string; status: string }>(
    `select m.role, g.permission, g.child_id, i.status from household_membership m join auth_user u on u.id = m.user_id
       join household_invitation i on i.id = m.invitation_id join child_grant g on g.membership_id = m.id and g.revoked_at is null where u.email = $1`,
    [invitee],
  );
  expect(rows).toEqual([{ role: "caregiver", permission: "read", child_id: mila, status: "accepted" }]);

  // Owner's view after a reload: the member with its access, the invitation accepted.
  await o.page.reload();
  const members = o.page.locator("section", { has: o.page.getByRole("heading", { name: "Adultes du foyer" }) });
  await expect(members.locator("strong", { hasText: invitee })).toBeVisible();
  await expect(members.getByText("Mila · lecture")).toBeVisible();
  await expect(invitations.getByText("Acceptée", { exact: true })).toBeVisible();
  await o.context.close();
  await ci.close();
});

test("refused states in the browser: wrong account, revoked, expired then resent, accepted replay, unknown and missing tokens - none shows a child or household name", async ({ browser, request }) => {
  const o = await owner(browser, request, "inv.states.owner", "Foyer Étoile");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  await resetRateLimits();
  const cx = await browser.newContext();
  const px = await cx.newPage();
  const emailX = await verifiedAdult(px, request, "inv.states.x");

  // Wrong account: a stranger signed in opens X's link.
  let t0 = Date.now();
  const first = await inviteViaApi(o.page, o.hid, emailX, [{ childId: mila, permission: "read" }]);
  const firstMail = await invitationMail(request, emailX, t0);
  await resetRateLimits();
  const cs = await browser.newContext();
  const ps = await cs.newPage();
  await verifiedAdult(ps, request, "inv.states.stranger");
  await ps.goto(firstMail.link);
  await expect(ps.getByRole("heading", { name: "Cette invitation ne correspond pas à ce compte" })).toBeVisible();
  expect(await ps.content()).not.toMatch(/Mila|Foyer Étoile/);
  await expect.poll(async () => cookieOf(cs, "teka3e.invitation")).toBeUndefined();

  // Revoked by the owner in the UI (confirmation dialog), then opened by X.
  await o.page.goto("/app/foyer");
  await o.page.getByRole("button", { name: `Annuler l’invitation de ${emailX}` }).click();
  await o.page.getByRole("dialog").getByRole("button", { name: "Annuler l’invitation" }).click();
  await expect(o.page.getByRole("status").filter({ hasText: "annulée : le lien ne fonctionne plus" })).toBeVisible();
  await px.goto(firstMail.link);
  await expect(px.getByRole("heading", { name: "Invitation annulée" })).toBeVisible();
  expect(await px.content()).not.toMatch(/Mila|Foyer Étoile/);

  // Expired (controlled clock): explained without detail; the owner resends from the list.
  t0 = Date.now();
  const second = await inviteViaApi(o.page, o.hid, emailX, [{ childId: mila, permission: "read" }]);
  const secondMail = await invitationMail(request, emailX, t0);
  await fixtureAgeInvitation(second);
  await px.goto(secondMail.link);
  await expect(px.getByRole("heading", { name: "Invitation expirée" })).toBeVisible();
  expect(await px.content()).not.toMatch(/Mila|Foyer Étoile/);
  await o.page.reload();
  const list = o.page.locator("section", { has: o.page.getByRole("heading", { name: "Invitations", exact: true }) });
  await expect(list.getByText("Expirée", { exact: true })).toBeVisible();
  t0 = Date.now();
  await list.getByRole("button", { name: `Renvoyer une invitation à ${emailX}` }).click();
  await expect(o.page.getByRole("status").filter({ hasText: "Nouvelle invitation envoyée" })).toBeVisible();
  const thirdMail = await invitationMail(request, emailX, t0);
  await acceptInBrowser(px, thirdMail.link);

  // Replay of the accepted link: nothing new; the old links stay refused.
  await px.goto(thirdMail.link);
  await expect(px.getByRole("heading", { name: "Vous avez déjà rejoint ce foyer" })).toBeVisible();
  await px.goto(secondMail.link);
  await expect(px.getByRole("heading", { name: "Invitation expirée" })).toBeVisible();
  const memberships = await fixtureQuery<{ n: number }>("select count(*)::int as n from household_membership m join auth_user u on u.id = m.user_id where u.email = $1", [emailX]);
  expect(memberships[0]!.n).toBe(1); // exactly one caregiver membership (X has no household of its own here)
  const statuses = await fixtureQuery<{ id: string; status: string }>("select id, status from household_invitation where invited_email = $1", [emailX]);
  expect(statuses.find((s) => s.id === first)?.status).toBe("revoked");
  expect(statuses.find((s) => s.id === second)?.status).toBe("expired");
  expect(statuses.map((s) => s.status).sort()).toEqual(["accepted", "expired", "revoked"]);

  // Unknown and missing tokens.
  await px.goto(`/invitation/ouvrir#jeton=${randomBytes(32).toString("base64url")}`);
  await expect(px.getByRole("heading", { name: "Lien d’invitation non valable" })).toBeVisible();
  await px.goto("/invitation/ouvrir");
  await expect(px.getByRole("heading", { name: "Lien d’invitation non valable" })).toBeVisible();
  for (const c of [o.context, cx, cs]) await c.close();
});

test("owner manages access per child (read vs read+record, effective on the caregiver's next request), version conflicts, removal; a caregiver sees masked addresses and only its own access, and can leave", async ({ browser, request }) => {
  const o = await owner(browser, request, "mgr.owner", "Foyer Soleil");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const noe = await addChild(o.page, "Noé", "Petite Section");
  // Two caregivers through the real flow.
  const carers: { context: BrowserContext; page: Page; email: string }[] = [];
  for (const label of ["mgr.care.one", "mgr.care.two"]) {
    await resetRateLimits();
    const context = await browser.newContext();
    const page = await context.newPage();
    const email = await verifiedAdult(page, request, label);
    const t0 = Date.now();
    await inviteViaApi(o.page, o.hid, email, [{ childId: mila, permission: "read" }]);
    await acceptInBrowser(page, (await invitationMail(request, email, t0)).link);
    carers.push({ context, page, email });
  }
  const [one, two] = carers as [(typeof carers)[0], (typeof carers)[0]];

  // Owner: Noé "read + record" for caregiver one, through the dialog.
  await o.page.goto("/app/foyer");
  await o.page.getByRole("button", { name: `Modifier les accès de ${one.email}` }).click();
  const dlg = o.page.getByRole("dialog", { name: `Accès de ${one.email}` });
  await expect(dlg.getByRole("group", { name: "Mila · Petite Section" }).getByRole("radio", { name: "Lecture", exact: true })).toBeChecked();
  await dlg.getByRole("group", { name: "Noé · Petite Section" }).locator("label.choice", { hasText: "Lecture et saisie" }).click();
  await dlg.getByRole("button", { name: "Enregistrer les accès" }).click();
  await expect(o.page.getByRole("status").filter({ hasText: `Accès de ${one.email} mis à jour` })).toBeVisible();
  const noeAsOne = await one.page.request.get(`/api/v1/children/${noe}`);
  expect([noeAsOne.status(), ((await noeAsOne.json()) as { access: string }).access]).toEqual([200, "record"]);
  // Honest UI for "record" (Phase 3C.4: learning writes exist; the server checks each one).
  await one.page.goto(`/app/enfants/${noe}`);
  await expect(one.page.getByText("Vous pouvez enregistrer ses séances et ses observations")).toBeVisible();

  // Version conflict: a second owner tab still holds the old version.
  const tab2 = await o.context.newPage();
  await tab2.goto("/app/foyer");
  await o.page.reload();
  await o.page.getByRole("button", { name: `Modifier les accès de ${one.email}` }).click();
  await o.page.getByRole("dialog", { name: `Accès de ${one.email}` }).getByRole("group", { name: "Mila · Petite Section" }).locator("label.choice", { hasText: "Aucun accès" }).click();
  await o.page.getByRole("dialog", { name: `Accès de ${one.email}` }).getByRole("button", { name: "Enregistrer les accès" }).click();
  await expect(o.page.getByRole("status").filter({ hasText: "mis à jour" })).toBeVisible();
  // Revocation is effective on the caregiver's next request (same live session).
  expect((await one.page.request.get(`/api/v1/children/${mila}`)).status()).toBe(404);
  await tab2.getByRole("button", { name: `Modifier les accès de ${one.email}` }).click();
  await tab2.getByRole("dialog", { name: `Accès de ${one.email}` }).getByRole("button", { name: "Enregistrer les accès" }).click();
  await expect(tab2.getByRole("alert").filter({ hasText: "modifiés entre-temps" })).toBeVisible();
  expect((await one.page.request.get(`/api/v1/children/${mila}`)).status()).toBe(404); // nothing overwritten
  await tab2.close();

  // Caregiver one's « Mon foyer »: masked addresses of the others, only its own access, can leave.
  await one.page.goto(`/app/foyer?foyer=${o.hid}`);
  const members = one.page.locator("section", { has: one.page.getByRole("heading", { name: "Adultes du foyer" }) });
  const ownerRow = members.getByRole("listitem").filter({ hasText: "Propriétaire du foyer" });
  await expect(ownerRow.locator("strong")).toHaveText(`${o.email.charAt(0)}•••@exemple.test`);
  const twoRow = members.getByRole("listitem").filter({ hasNotText: "(vous)" }).filter({ hasText: "Aidant·e" });
  await expect(twoRow.locator("strong")).toHaveText(`${two.email.charAt(0)}•••@exemple.test`);
  await expect(twoRow.locator(".grant-list")).toHaveCount(0); // another caregiver's access is never shown
  expect(await one.page.content()).not.toContain(o.email);
  expect(await one.page.content()).not.toContain(two.email);
  await expect(one.page.getByText("Noé · lecture et saisie")).toBeVisible();
  await expect(one.page.getByRole("button", { name: /Modifier les accès/ })).toHaveCount(0);
  await expect(one.page.getByRole("heading", { name: "Inviter un adulte" })).toHaveCount(0);

  // Owner removes caregiver two (confirmation): its access ends at once.
  expect((await two.page.request.get(`/api/v1/children/${mila}`)).status()).toBe(200);
  await o.page.reload();
  await o.page.getByRole("button", { name: `Retirer ${two.email} du foyer` }).click();
  await o.page.getByRole("dialog").getByRole("button", { name: "Retirer" }).click();
  await expect(o.page.getByRole("status").filter({ hasText: "ne fait plus partie du foyer" })).toBeVisible();
  expect((await two.page.request.get(`/api/v1/children/${mila}`)).status()).toBe(404);
  expect((await two.page.request.get(`/api/v1/households/${o.hid}/members`)).status()).toBe(404);

  // Caregiver one leaves (confirmation): back to its own space, the household is gone.
  await one.page.getByRole("button", { name: "Quitter ce foyer" }).click();
  await one.page.getByRole("dialog").getByRole("button", { name: "Quitter le foyer" }).click();
  await expect(one.page).toHaveURL(/\/bienvenue$/);
  expect((await one.page.request.get(`/api/v1/children/${noe}`)).status()).toBe(404);
  const history = await fixtureQuery<{ status: string }>(
    "select m.status from household_membership m join auth_user u on u.id = m.user_id where u.email = any($1::text[]) order by u.email",
    [[one.email, two.email].sort()],
  );
  expect(history.map((h) => h.status).sort()).toEqual(["left", "removed"]);
  for (const c of [o.context, one.context, two.context]) await c.close();
});

test("R44 multi-household display at runtime: no background display write; a FAILED and a DELAYED switch acknowledgement never make a page drift; child B -> general navigation stays B; switch back to A; B's denied child stays 404 after the switch (positive controls on real routes)", async ({ browser, request }) => {
  // Household B (owner B): Mila (granted to X) and Noé (not granted).
  const b = await owner(browser, request, "r44.owner.b", "Foyer B");
  const milaB = await addChild(b.page, "Mila", "Petite Section");
  const noeB = await addChild(b.page, "Noé", "Petite Section");
  // Household C: unrelated.
  const c = await owner(browser, request, "r44.owner.c", "Foyer C");
  const samiC = await addChild(c.page, "Sami", "Petite Section");
  // X owns Foyer A and is invited into B through the real flow.
  const x = await owner(browser, request, "r44.x", "Foyer A");
  const ama = await addChild(x.page, "Ama", "Grande Section");
  const t0 = Date.now();
  await inviteViaApi(b.page, b.hid, x.email, [{ childId: milaB, permission: "read" }]);
  await acceptInBrowser(x.page, (await invitationMail(request, x.email, t0)).link);
  const px = x.page;

  // Every display-household request of X's browser is counted, delayed or failed on demand.
  let mode: "pass" | "delay" | "fail" = "pass";
  let calls = 0;
  let settled = 0;
  await px.route("**/api/v1/display-household", async (route) => {
    calls++;
    try {
      if (mode === "fail") {
        await route.fulfill({ status: 500, contentType: "application/problem+json", body: JSON.stringify({ status: 500, code: "internal_error" }) });
        return;
      }
      if (mode === "delay") await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    } catch {
      // The page navigated away while the request was held: it is simply dropped.
    } finally {
      settled++;
    }
  });

  // Plain entry: X's own household.
  await px.goto("/app");
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(x.hid);
  await expect(px.getByRole("heading", { level: 2, name: "Ama" })).toBeVisible();

  // Child of B opened directly while A is displayed: B displayed, aligned notice, and NO
  // display request at all (nothing best-effort left to fail or lag).
  mode = "fail";
  await px.goto(`/app/enfants/${milaB}`);
  await expect(px.getByRole("status").filter({ hasText: "Foyer affiché : Foyer B, celui de ce profil." })).toBeVisible();
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(b.hid);
  await px.waitForLoadState("networkidle");
  expect(calls).toBe(0);
  // General navigation from there keeps B: « Mon foyer », « Mes enfants », « Mon compte », the brand.
  await mainNav(px).getByRole("link", { name: "Mon foyer" }).click();
  await expect(px.getByRole("heading", { level: 1, name: "Mon foyer" })).toBeVisible();
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(b.hid);
  await expect(px.locator("dd", { hasText: "Aidant·e" })).toBeVisible();
  await mainNav(px).getByRole("link", { name: "Mes enfants" }).click();
  await expect(px.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  await expect(px.getByRole("heading", { level: 2, name: "Noé" })).toHaveCount(0);
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(b.hid);
  await mainNav(px).getByRole("link", { name: "Mon compte" }).click();
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(b.hid);
  await px.locator(".sidebar .brand").click();
  await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${b.hid}$`));
  await expect(px.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  expect(calls).toBe(0);

  // Explicit switch to A with a FAILED acknowledgement: nothing changes, and it says so.
  await px.getByLabel("Foyer affiché").selectOption(x.hid);
  await expect(px.getByRole("alert").filter({ hasText: "Le changement de foyer n’a pas abouti" })).toBeVisible();
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(b.hid);
  await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${b.hid}$`));
  await expect(px.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  expect(calls).toBe(1);

  // A DELAYED acknowledgement: the control is disabled and busy, then A is displayed.
  mode = "delay";
  await px.getByLabel("Foyer affiché").selectOption(x.hid);
  await expect(px.getByLabel("Foyer affiché")).toBeDisabled();
  await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${x.hid}$`), { timeout: 15_000 });
  await expect(px.getByRole("heading", { level: 2, name: "Ama" })).toBeVisible();
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(x.hid);

  // An OLD request still in flight when the adult navigates elsewhere never pulls the page back.
  const before = settled;
  await px.getByLabel("Foyer affiché").selectOption(b.hid); // held 2.5 s
  await mainNav(px).getByRole("link", { name: "Mon compte" }).click(); // the link names A
  await expect(px).toHaveURL(new RegExp(`/app/compte\\?foyer=${x.hid}$`));
  await expect.poll(() => settled, { timeout: 10_000 }).toBeGreaterThan(before);
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(x.hid);
  await mainNav(px).getByRole("link", { name: "Mes enfants" }).click();
  await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${x.hid}$`));
  await expect(px.getByRole("heading", { level: 2, name: "Ama" })).toBeVisible();
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(x.hid);

  // After the switch: B's ungranted child and C's child stay 404 (page and API), naming
  // nobody; B's granted child (positive control) still opens, displaying B.
  for (const path of [`/app/enfants/${noeB}?foyer=${x.hid}`, `/app/enfants/${noeB}`, `/app/enfants/${samiC}?foyer=${x.hid}`]) {
    const r = await px.goto(path);
    expect([path, r?.status()]).toEqual([path, 404]);
    await expect(px.getByRole("heading", { name: "Profil introuvable" })).toBeVisible();
    expect(await px.content()).not.toMatch(/Noé|Sami|Foyer C/);
  }
  await px.goto(`/app/enfants/${noeB}?foyer=${x.hid}`);
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(x.hid); // display unchanged by a denied child
  expect((await px.request.get(`/api/v1/children/${noeB}`)).status()).toBe(404);
  expect((await px.request.get(`/api/v1/children/${samiC}`)).status()).toBe(404);
  expect((await px.request.get(`/api/v1/children/${milaB}`)).status()).toBe(200);
  expect((await px.request.get(`/api/v1/children/${ama}`)).status()).toBe(200);
  expect((await px.goto(`/app/enfants/${milaB}`))?.status()).toBe(200);
  await expect(px.getByLabel("Foyer affiché")).toHaveValue(b.hid);
  // A display hint naming a household X does not belong to: 404, nothing of C shown.
  const foreign = await px.goto(`/app?foyer=${c.hid}`);
  expect(foreign?.status()).toBe(404);
  expect(await px.content()).not.toMatch(/Sami|Foyer C/);

  // Switching clears transient state: a half-typed invitation in A's « Mon foyer » is gone.
  mode = "pass";
  await px.goto(`/app/foyer?foyer=${x.hid}`);
  await px.getByLabel("Adresse e-mail de la personne").fill("brouillon@exemple.test");
  await px.getByLabel("Foyer affiché").selectOption(b.hid);
  await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${b.hid}$`));
  await px.getByLabel("Foyer affiché").selectOption(x.hid);
  await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${x.hid}$`));
  await mainNav(px).getByRole("link", { name: "Mon foyer" }).click();
  await expect(px.getByLabel("Adresse e-mail de la personne")).toHaveValue("");
  for (const ctx of [b.context, c.context, x.context]) await ctx.close();
});

test("invitation endpoints over real HTTP: same-origin JSON only, no GET side effect, strict bodies, no-store problem+json, generic answers, cross-household ids 404 with positive controls", async ({ browser, request }) => {
  const a = await owner(browser, request, "http.owner.a", "Foyer A");
  const mila = await addChild(a.page, "Mila", "Petite Section");
  const b = await owner(browser, request, "http.owner.b", "Foyer B");
  const email = fictionalEmail("http.target");
  const t0 = Date.now();
  const iid = await inviteViaApi(a.page, a.hid, email, [{ childId: mila, permission: "read" }]);
  const mail = await invitationMail(request, email, t0);
  const token = new URL(mail.link).hash.replace("#jeton=", "");

  // Handoff: Origin required; unknown field 422; valid: 204 + one-path HttpOnly cookie.
  expect((await request.post("/api/v1/invitations/handoff", { data: { token } })).status()).toBe(403);
  expect((await request.post("/api/v1/invitations/handoff", { headers: { origin: BASE }, data: { token, x: 1 } })).status()).toBe(422);
  const h = await request.post("/api/v1/invitations/handoff", { headers: { origin: BASE }, data: { token } });
  expect(h.status()).toBe(204);
  const setCookie = h.headersArray().filter((x) => x.name.toLowerCase() === "set-cookie").map((x) => x.value);
  expect(setCookie).toHaveLength(1);
  expect(setCookie[0]).toMatch(/^teka3e\.invitation=[A-Za-z0-9_-]{43}; Path=\/api\/v1\/invitations; Max-Age=1800; HttpOnly; SameSite=Lax$/);
  const invCookie = setCookie[0]!.split(";")[0]!;

  // Preview/accept: POST only (GET 405), Origin required, generic 401 when not signed in.
  for (const path of ["/api/v1/invitations/preview", "/api/v1/invitations/accept"]) {
    expect([path, (await request.get(path, { headers: { cookie: invCookie } })).status()]).toEqual([path, 405]);
    expect([path, (await request.post(path, { headers: { cookie: invCookie }, data: {} })).status()]).toEqual([path, 403]);
    const anon = await request.post(path, { headers: { cookie: invCookie, origin: BASE }, data: {} });
    expect([path, anon.status(), anon.headers()["cache-control"], anon.headers()["content-type"]]).toEqual([
      path,
      401,
      "no-store, max-age=0",
      "application/problem+json; charset=utf-8",
    ]);
    expect(await anon.text()).not.toMatch(/Mila|Foyer/);
  }
  // Owner B (signed in, not the addressee): wrong account, no detail.
  const bCookie = (await b.context.cookies()).map((x) => `${x.name}=${x.value}`).join("; ");
  const wrong = await request.post("/api/v1/invitations/preview", { headers: { cookie: `${bCookie}; ${invCookie}`, origin: BASE }, data: {} });
  expect([wrong.status(), ((await wrong.json()) as { code: string }).code]).toEqual([403, "invitation_wrong_account"]);

  // Cross-household ids: B on A's invitation and members: 404; A (positive control) works.
  const bPost = (path: string, data: unknown) => b.page.request.post(path, { headers: { origin: BASE }, data });
  expect((await bPost(`/api/v1/households/${a.hid}/invitations/${iid}/revoke`, {})).status()).toBe(404);
  expect((await bPost(`/api/v1/households/${b.hid}/invitations/${iid}/revoke`, {})).status()).toBe(404);
  expect((await b.page.request.get(`/api/v1/households/${a.hid}/invitations`)).status()).toBe(404);
  expect((await b.page.request.get(`/api/v1/households/${a.hid}/members`)).status()).toBe(404);
  expect((await a.page.request.get(`/api/v1/households/${a.hid}/members`)).status()).toBe(200);
  const revoke = await a.page.request.post(`/api/v1/households/${a.hid}/invitations/${iid}/revoke`, { headers: { origin: BASE }, data: {} });
  expect(revoke.status()).toBe(200);
  // No Origin on an owner mutation: 403, nothing written.
  const noOrigin = await a.page.request.post(`/api/v1/households/${a.hid}/invitations`, { headers: { "idempotency-key": randomUUID() }, data: { email: fictionalEmail("x"), grants: [] } });
  expect(noOrigin.status()).toBe(403);
  // The public invitation pages: private, no-store, strict CSP; no token in their HTML.
  for (const path of ["/invitation", "/invitation/ouvrir"]) {
    const r = await request.get(path);
    expect([path, r.status()]).toEqual([path, 200]);
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(r.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect((await r.text()).includes(token)).toBe(false);
  }
  await a.context.close();
  await b.context.close();
});

test("acceptance while the invitee's session is revoked as it waits for the invitation lock (real HTTP): 401, no membership, invitation still pending; same lock without revocation: 201", async ({ browser, request }) => {
  const o = await owner(browser, request, "race.inv.owner", "Foyer Course");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  await resetRateLimits();
  const ci = await browser.newContext();
  const pi = await ci.newPage();
  const email = await verifiedAdult(pi, request, "race.inv.invitee");
  const t0 = Date.now();
  const iid = await inviteViaApi(o.page, o.hid, email, [{ childId: mila, permission: "read" }]);
  const link = (await invitationMail(request, email, t0)).link;
  await pi.goto(link);
  await expect(pi.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  const accept = () => pi.request.post("/api/v1/invitations/accept", { headers: { origin: BASE }, data: {} });
  const waitBlocked = () =>
    expect
      .poll(async () => (await fixtureQuery<{ n: number }>("select count(*)::int as n from pg_stat_activity where usename = 'teka_app' and wait_event_type = 'Lock' and query ilike '%household_invitation%for update%'"))[0]!.n, {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);

  let lock = await fixtureHoldLock("select id from household_invitation where id = $1 for update", [iid]);
  const pending = accept();
  await waitBlocked();
  await fixtureQuery("delete from auth_session where user_id = (select id from auth_user where email = $1)", [email]);
  await lock.release();
  const r = await pending;
  expect([r.status(), ((await r.json()) as { code: string }).code]).toEqual([401, "unauthenticated"]);
  expect(await fixtureQuery("select m.id from household_membership m join auth_user u on u.id = m.user_id where u.email = $1", [email])).toEqual([]);
  expect(await fixtureQuery("select status from household_invitation where id = $1", [iid])).toEqual([{ status: "pending" }]);

  // Positive control: sign in again (the handoff cookie survived), same lock, no revocation.
  await login(pi, email);
  await expect(pi).toHaveURL(/\/app|\/bienvenue/);
  lock = await fixtureHoldLock("select id from household_invitation where id = $1 for update", [iid]);
  const ok = accept();
  await waitBlocked();
  await lock.release();
  expect((await ok).status()).toBe(201);
  await o.context.close();
  await ci.close();
});

/**
 * B2-UNCERTAIN-ACCEPT-UI. A verified invitee, signed in with the invited address in a
 * fresh browser context, on the minimal preview of a real invitation (Mila: read).
 */
async function inviteeOnPreview(browser: Browser, request: APIRequestContext, o: { page: Page; hid: string }, label: string, childId: string) {
  await resetRateLimits();
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = await verifiedAdult(page, request, label);
  const t0 = Date.now();
  const iid = await inviteViaApi(o.page, o.hid, email, [{ childId, permission: "read" }]);
  const link = (await invitationMail(request, email, t0)).link;
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  return { context, page, email, iid, link };
}

/** Ground truth (privileged fixture, read only): the invitee's memberships and grants, and the invitation's status. */
async function acceptanceTruth(email: string, iid: string) {
  const members = await fixtureQuery<{ role: string; status: string; invitation_id: string | null; permission: string | null; child_id: string | null }>(
    `select m.role, m.status, m.invitation_id, g.permission, g.child_id from household_membership m join auth_user u on u.id = m.user_id
       left join child_grant g on g.membership_id = m.id and g.revoked_at is null where u.email = $1`,
    [email],
  );
  const [inv] = await fixtureQuery<{ status: string }>("select status from household_invitation where id = $1", [iid]);
  return { members, status: inv!.status };
}

/** Claims the old « Pas maintenant » view made without knowing them. */
const UNSUPPORTED_CLAIMS = /Rien n’a été accepté|Aucun accès n’a été accordé/;

test("acceptance COMMITTED by the real server but its response lost on the way to the browser: never « nothing accepted »; the page re-reads the server state (handoff cookie retained -> confirmed joined; cookie already cleared -> honest « not confirmed » with recovery)", async ({ browser, request }) => {
  const o = await owner(browser, request, "lost.owner", "Foyer Perdu");
  const mila = await addChild(o.page, "Mila", "Petite Section");

  for (const variant of ["cookie retained", "cookie cleared"] as const) {
    const inv = await inviteeOnPreview(browser, request, o, `lost.${variant === "cookie retained" ? "kept" : "cleared"}`, mila);
    const held = (await cookieOf(inv.context, "teka3e.invitation"))!;
    expect(held).toBeDefined();
    // FAILURE INJECTION (Playwright network layer, no fake reply): the browser's accept
    // request is forwarded to the REAL server (route.fetch), which commits; the browser
    // then gets a connection reset instead of the response. route.fetch shares the
    // context's cookie jar, so the 201's clearing Set-Cookie may already be applied: the
    // jar is then put explicitly in the state of the variant (the handoff cookie as it was
    // before the request, or no handoff cookie: Set-Cookie applied, body lost).
    const upstream: number[] = [];
    await inv.page.route("**/api/v1/invitations/accept", async (route) => {
      const res = await route.fetch();
      upstream.push(res.status());
      const now = await cookieOf(inv.context, "teka3e.invitation");
      test.info().annotations.push({ type: "jar after route.fetch", description: `${variant}: handoff cookie ${now ? "still present" : "cleared by the 201"}` });
      if (variant === "cookie retained" && !now) await inv.context.addCookies([held]);
      if (variant === "cookie cleared" && now) await inv.context.clearCookies({ name: "teka3e.invitation" });
      await route.abort("connectionreset");
    });
    await inv.page.getByRole("button", { name: "Accepter l’invitation" }).click();
    await expect.poll(() => upstream.length).toBe(1);
    expect([variant, upstream[0]]).toEqual([variant, 201]);
    // The real server committed: one caregiver membership from this invitation, exactly the grant.
    expect(await acceptanceTruth(inv.email, inv.iid)).toEqual({
      members: [{ role: "caregiver", status: "active", invitation_id: inv.iid, permission: "read", child_id: mila }],
      status: "accepted",
    });

    if (variant === "cookie retained") {
      // The authoritative state is read back (preview, same private cookie): joined.
      await expect(inv.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeFocused();
      await expect(inv.page.getByText("le serveur confirme que cette invitation est acceptée avec votre compte")).toBeVisible();
      await expect.poll(async () => cookieOf(inv.context, "teka3e.invitation")).toBeUndefined();
    } else {
      // Nothing left to read the state with: neither success nor failure is claimed.
      const heading = inv.page.getByRole("heading", { name: "Acceptation non confirmée" });
      await expect(heading).toBeFocused();
      await expect(inv.page.getByText("l’invitation a peut-être été acceptée")).toBeVisible();
      await expect(inv.page.getByRole("button", { name: "Accepter l’invitation" })).toHaveCount(0);
      // A second check (still no cookie): the same honest answer, announced, the button usable again.
      await inv.page.getByRole("button", { name: "Vérifier de nouveau" }).click();
      await expect(inv.page.getByRole("status").filter({ hasText: "Toujours impossible de confirmer" })).toBeVisible();
      await expect(heading).toBeVisible();
      await expect(inv.page.getByRole("button", { name: "Vérifier de nouveau" })).toBeEnabled();
      for (const vp of VIEWPORTS) await audit(inv.page, "invitation-uncertain", vp, REPORT);
    }
    // In both variants: the accept request was sent ONCE (the check never re-accepts), no
    // « Pas maintenant », no claim that nothing was accepted; the space shows the household.
    expect(upstream).toHaveLength(1);
    await expect(inv.page.getByRole("button", { name: "Pas maintenant" })).toHaveCount(0);
    expect(await inv.page.locator("main").innerText()).not.toMatch(UNSUPPORTED_CLAIMS);
    await inv.page.unrouteAll({ behavior: "ignoreErrors" });
    await inv.page.getByRole("link", { name: "Ouvrir mon espace" }).click();
    await expect(inv.page.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
    await inv.context.close();
  }
  await o.context.close();
});

test("acceptance with an unknown outcome, controls: request dropped BEFORE the server (nothing committed) -> preview kept, says pending at the last check, a real retry joins; a gateway error AFTER a real commit -> confirmed joined, never a failure", async ({ browser, request }) => {
  const o = await owner(browser, request, "lost.ctl.owner", "Foyer Contrôle");
  const mila = await addChild(o.page, "Mila", "Petite Section");

  // FAILURE INJECTION: the request is aborted in the browser and never reaches the server.
  const a = await inviteeOnPreview(browser, request, o, "lost.ctl.before", mila);
  let dropped = 0;
  await a.page.route("**/api/v1/invitations/accept", async (route) => {
    dropped++;
    await route.abort("failed");
  });
  await a.page.getByRole("button", { name: "Accepter l’invitation" }).click();
  const pendingNote = a.page.getByRole("alert").filter({ hasText: "Au dernier contrôle, l’invitation était encore en attente" });
  await expect(pendingNote).toBeVisible();
  expect(dropped).toBe(1);
  await expect(a.page.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  await expect(a.page.getByRole("button", { name: "Accepter l’invitation" })).toBeEnabled();
  expect(await acceptanceTruth(a.email, a.iid)).toEqual({ members: [], status: "pending" });
  // Positive control: the same button, real network: 201, joined.
  await a.page.unrouteAll({ behavior: "ignoreErrors" });
  await a.page.getByRole("button", { name: "Accepter l’invitation" }).click();
  await expect(a.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeFocused();
  expect((await acceptanceTruth(a.email, a.iid)).status).toBe("accepted");
  await a.context.close();

  // FAILURE INJECTION (gateway): the REAL server commits (route.fetch -> 201), the browser
  // receives a 502 with no body in its place, as from a failing reverse proxy.
  const b = await inviteeOnPreview(browser, request, o, "lost.ctl.gateway", mila);
  const held = (await cookieOf(b.context, "teka3e.invitation"))!;
  const upstream: number[] = [];
  await b.page.route("**/api/v1/invitations/accept", async (route) => {
    const res = await route.fetch();
    upstream.push(res.status());
    if (!(await cookieOf(b.context, "teka3e.invitation"))) await b.context.addCookies([held]); // the browser never saw the 201
    await route.fulfill({ status: 502, body: "" });
  });
  await b.page.getByRole("button", { name: "Accepter l’invitation" }).click();
  await expect(b.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeFocused();
  expect(upstream).toEqual([201]);
  expect((await acceptanceTruth(b.email, b.iid)).status).toBe("accepted");
  expect(await b.page.locator("main").innerText()).not.toMatch(UNSUPPORTED_CLAIMS);
  await b.context.close();
  await o.context.close();
});

test("« Pas maintenant » after the SAME account accepted in another real browser: the local view only says what clearing this browser's handoff did, never « nothing accepted »", async ({ browser, request }) => {
  const o = await owner(browser, request, "aside.owner", "Foyer Ailleurs");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const first = await inviteeOnPreview(browser, request, o, "aside.invitee", mila);

  // Second, independent browser context of the same adult: opens the link and accepts (real).
  const second = await browser.newContext();
  const p2 = await second.newPage();
  await login(p2, first.email);
  await expect(p2).toHaveURL(/\/bienvenue$/);
  await acceptInBrowser(p2, first.link);
  expect((await acceptanceTruth(first.email, first.iid)).status).toBe("accepted");

  // The first tab still shows the stale preview; « Pas maintenant » clears ITS cookie only.
  await first.page.getByRole("button", { name: "Pas maintenant" }).click();
  await expect(first.page.getByRole("heading", { name: "Invitation laissée de côté" })).toBeFocused();
  await expect(first.page.getByText("Ce navigateur ne garde plus cette invitation")).toBeVisible();
  await expect(first.page.getByText("ne refuse pas l’invitation")).toBeVisible();
  expect(await first.page.locator("main").innerText()).not.toMatch(UNSUPPORTED_CLAIMS);
  expect(await cookieOf(first.context, "teka3e.invitation")).toBeUndefined();
  // Nothing changed by the local action: still exactly one membership, accepted elsewhere.
  expect(await acceptanceTruth(first.email, first.iid)).toEqual({
    members: [{ role: "caregiver", status: "active", invitation_id: first.iid, permission: "read", child_id: mila }],
    status: "accepted",
  });
  await first.page.getByRole("link", { name: "Ouvrir mon espace" }).click();
  await expect(first.page.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  for (const c of [o.context, first.context, second]) await c.close();
});

test("« Pas maintenant » whose clear request fails (dropped, then a gateway error): the preview stays, the error is announced, the buttons are usable again, the cookie is kept; a real clear then works (positive control)", async ({ browser, request }) => {
  const o = await owner(browser, request, "clear.owner", "Foyer Retenu");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const inv = await inviteeOnPreview(browser, request, o, "clear.invitee", mila);
  const aside = inv.page.getByRole("button", { name: "Pas maintenant" });
  // Neutral: a failed clear may still have been applied server-side with its answer lost.
  const failed = inv.page.getByRole("alert").filter({ hasText: "Impossible de confirmer que ce navigateur a oublié l’invitation" });

  // FAILURE INJECTION 1: the clear request is aborted in the browser (never reaches the server).
  // FAILURE INJECTION 2: a 503 with no body in place of the server's answer (failing proxy).
  for (const inject of ["dropped", "gateway 503"] as const) {
    let seen = 0;
    await inv.page.route("**/api/v1/invitations/handoff/clear", async (route) => {
      seen++;
      if (inject === "dropped") await route.abort("failed");
      else await route.fulfill({ status: 503, body: "" });
    });
    await aside.click();
    await expect(failed).toBeVisible();
    expect([inject, seen]).toEqual([inject, 1]);
    await expect(inv.page.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
    await expect(inv.page.getByRole("heading", { name: "Invitation laissée de côté" })).toHaveCount(0);
    await expect(aside).toBeEnabled();
    await expect(inv.page.getByRole("button", { name: "Accepter l’invitation" })).toBeEnabled();
    expect((await cookieOf(inv.context, "teka3e.invitation")) !== undefined).toBe(true);
    await inv.page.unrouteAll({ behavior: "ignoreErrors" });
  }
  for (const vp of VIEWPORTS) await audit(inv.page, "invitation-clear-error", vp, REPORT);
  // Positive control, real server: 204, cookie cleared, neutral view; the invitation is untouched.
  await aside.click();
  await expect(inv.page.getByRole("heading", { name: "Invitation laissée de côté" })).toBeFocused();
  for (const vp of VIEWPORTS) await audit(inv.page, "invitation-set-aside", vp, REPORT);
  await expect(failed).toHaveCount(0);
  expect(await cookieOf(inv.context, "teka3e.invitation")).toBeUndefined();
  expect(await acceptanceTruth(inv.email, inv.iid)).toEqual({ members: [], status: "pending" });
  await inv.context.close();
  await o.context.close();
});

/**
 * B2-UNUSABLE-SUCCESS-BODY. FAILURE INJECTION (Playwright network layer): the browser's
 * request is forwarded to the REAL server (route.fetch), whose real status is kept; only
 * the BODY handed to the page is replaced (route.fulfill) by an empty, malformed, JSON null
 * or wrong-shape body. It is a corrupted body delivered whole, NOT a transport interruption
 * in the middle of a body (Playwright cannot deliver that): a genuinely interrupted body is
 * covered on a real local HTTP server in tests/unit/api-client.test.ts.
 */
async function forwardWithBody(route: Route, body: string, keep?: { context: BrowserContext; cookie: Cookie }): Promise<number> {
  const res = await route.fetch();
  // route.fetch shares the context's cookie jar, but the answer handed to the page carries
  // no Set-Cookie: when asked, the jar is put back as the browser would have it (the
  // server's clearing of the handoff cookie on « accepted » never reached the browser).
  if (keep && !(await cookieOf(keep.context, "teka3e.invitation"))) await keep.context.addCookies([keep.cookie]);
  await route.fulfill({ status: res.status(), headers: { "content-type": "application/json", "cache-control": "no-store" }, body });
  return res.status();
}
/** Uncaught page errors (names only: a message could carry data). */
function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.name));
  return errors;
}
const webStorageSize = (page: Page) => page.evaluate(() => localStorage.length + sessionStorage.length);
/** The direct-success copy, only legitimate when a usable acceptance DTO arrived. */
const DIRECT_SUCCESS = "Votre compte fait maintenant partie de ce foyer";

test("acceptance COMMITTED by the real server, then an UNUSABLE success body reaches the browser (empty, malformed, JSON null, wrong shape): no crash, no stuck button, no success or failure invented from the body, accept never re-sent; the page re-reads the server state (cookie retained -> confirmed joined; cookie cleared -> honest « not confirmed »)", async ({ browser, request }) => {
  const o = await owner(browser, request, "unusable.owner", "Foyer Illisible");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const cases = [
    { label: "empty", body: "", jar: "retained" },
    { label: "malformed", body: '{"membershipId":', jar: "cleared" },
    { label: "null", body: "null", jar: "retained" },
    { label: "wrongshape", body: "{}", jar: "cleared" },
  ] as const;

  for (const c of cases) {
    const inv = await inviteeOnPreview(browser, request, o, `unusable.${c.label}`, mila);
    const errors = pageErrors(inv.page);
    const held = (await cookieOf(inv.context, "teka3e.invitation"))!;
    const upstream: number[] = [];
    await inv.page.route("**/api/v1/invitations/accept", async (route) => {
      // route.fetch shares the context's cookie jar: the jar is put explicitly in the state
      // of the variant (handoff cookie as before the request, or cleared by the real 201).
      const res = await route.fetch();
      upstream.push(res.status());
      const now = await cookieOf(inv.context, "teka3e.invitation");
      if (c.jar === "retained" && !now) await inv.context.addCookies([held]);
      if (c.jar === "cleared" && now) await inv.context.clearCookies({ name: "teka3e.invitation" });
      await route.fulfill({ status: res.status(), headers: { "content-type": "application/json", "cache-control": "no-store" }, body: c.body });
    });
    await inv.page.getByRole("button", { name: "Accepter l’invitation" }).click();
    await expect.poll(() => upstream.length).toBe(1);
    expect([c.label, upstream[0]]).toEqual([c.label, 201]);
    const committed = {
      members: [{ role: "caregiver", status: "active", invitation_id: inv.iid, permission: "read", child_id: mila }],
      status: "accepted",
    };
    expect(await acceptanceTruth(inv.email, inv.iid)).toEqual(committed);

    if (c.jar === "retained") {
      await expect(inv.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeFocused();
      await expect(inv.page.getByText("le serveur confirme que cette invitation est acceptée avec votre compte")).toBeVisible();
    } else {
      await expect(inv.page.getByRole("heading", { name: "Acceptation non confirmée" })).toBeFocused();
      await expect(inv.page.getByText("l’invitation a peut-être été acceptée")).toBeVisible();
      await expect(inv.page.getByRole("button", { name: "Vérifier de nouveau" })).toBeEnabled();
      await expect(inv.page.getByRole("button", { name: "Accepter l’invitation" })).toHaveCount(0);
    }
    const text = await inv.page.locator("main").innerText();
    expect([c.label, text.includes(DIRECT_SUCCESS)]).toEqual([c.label, false]);
    expect(text).not.toMatch(UNSUPPORTED_CLAIMS);
    expect(text).not.toContain("L’invitation ne peut pas être ouverte");
    expect([c.label, errors]).toEqual([c.label, []]);
    expect(upstream).toHaveLength(1); // the re-check never re-sends the acceptance
    expect(await acceptanceTruth(inv.email, inv.iid)).toEqual(committed); // still exactly once
    expect(inv.page.url()).toMatch(/\/invitation$/);
    expect(await webStorageSize(inv.page)).toBe(0);
    await inv.context.close();
  }
  await o.context.close();
});

test("initial preview whose success body is unusable or of the wrong shape (real server status kept): an announced « cannot verify » state, no endless loading, no crash, no invented preview or child name; the retry shows the real preview (positive control)", async ({ browser, request }) => {
  const o = await owner(browser, request, "unusable.pv.owner", "Foyer Muet");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const cases = [
    { label: "empty", body: "" },
    { label: "malformed", body: '{"status":"pend' },
    { label: "null", body: "null" },
    { label: "wrongshape", body: '{"status":"pending"}' },
  ] as const;

  for (const c of cases) {
    await resetRateLimits();
    const context = await browser.newContext();
    const page = await context.newPage();
    const email = await verifiedAdult(page, request, `unusable.pv.${c.label}`);
    const t0 = Date.now();
    const iid = await inviteViaApi(o.page, o.hid, email, [{ childId: mila, permission: "read" }]);
    const link = (await invitationMail(request, email, t0)).link;
    const errors = pageErrors(page);
    const upstream: number[] = [];
    await page.route("**/api/v1/invitations/preview", async (route) => {
      upstream.push(await forwardWithBody(route, c.body));
    });
    await page.goto(link);
    await expect(page).toHaveURL(/\/invitation$/);
    const heading = page.getByRole("heading", { name: "Invitation impossible à vérifier pour le moment" });
    await expect(heading).toBeFocused();
    expect([c.label, upstream]).toEqual([c.label, [200]]);
    await expect(page.getByText("Vérification de l’invitation…")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toHaveCount(0);
    expect(await page.locator("main").innerText()).not.toContain("Mila");
    expect([c.label, errors]).toEqual([c.label, []]);
    expect(await webStorageSize(page)).toBe(0);
    if (c.label === "null") for (const vp of VIEWPORTS) await audit(page, "invitation-unreadable", vp, REPORT);
    // Positive control: the real preview through the retry (same private cookie).
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.getByRole("button", { name: "Réessayer" }).click();
    await expect(page.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
    await expect(page.getByText("Mila (lecture seule)")).toBeVisible();
    expect(page.url()).toMatch(/\/invitation$/);
    expect(await acceptanceTruth(email, iid)).toEqual({ members: [], status: "pending" });
    await context.close();
  }
  await o.context.close();
});

test("uncertainty re-check (after a real commit whose answer was lost) whose preview body is unusable or of the wrong shape, or an error without a readable problem: stays « not confirmed » and announced, never joined or failed from the body, never re-accepts; the next real re-check confirms (positive control)", async ({ browser, request }) => {
  const o = await owner(browser, request, "unusable.rc.owner", "Foyer Recontrôle");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  const cases = [
    { label: "null", body: "null" },
    { label: "wrongshape", body: '{"status":"pending","grants":[]}' },
  ] as const;

  for (const c of cases) {
    const inv = await inviteeOnPreview(browser, request, o, `unusable.rc.${c.label}`, mila);
    const errors = pageErrors(inv.page);
    const held = (await cookieOf(inv.context, "teka3e.invitation"))!;
    const accepts: number[] = [];
    const previews: number[] = [];
    // FAILURE INJECTION 1: the real server commits the acceptance, the browser gets a reset
    // (handoff cookie kept, so the re-check can read the authoritative state).
    await inv.page.route("**/api/v1/invitations/accept", async (route) => {
      const res = await route.fetch();
      accepts.push(res.status());
      if (!(await cookieOf(inv.context, "teka3e.invitation"))) await inv.context.addCookies([held]);
      await route.abort("connectionreset");
    });
    // FAILURE INJECTION 2: the re-check reaches the real preview, its body is replaced (and
    // the browser keeps its cookie: the replaced answer has no Set-Cookie).
    await inv.page.route("**/api/v1/invitations/preview", async (route) => {
      previews.push(await forwardWithBody(route, c.body, { context: inv.context, cookie: held }));
    });
    await inv.page.getByRole("button", { name: "Accepter l’invitation" }).click();
    const heading = inv.page.getByRole("heading", { name: "Acceptation non confirmée" });
    await expect(heading).toBeFocused();
    expect([c.label, accepts, previews]).toEqual([c.label, [201], [200]]);
    expect((await acceptanceTruth(inv.email, inv.iid)).status).toBe("accepted");
    const check = inv.page.getByRole("button", { name: "Vérifier de nouveau" });
    await expect(check).toBeEnabled();
    // A second unusable re-check: same honest state, announced, the button usable again.
    await check.click();
    await expect(inv.page.getByRole("status").filter({ hasText: "Toujours impossible de confirmer" })).toBeVisible();
    await expect(heading).toBeVisible();
    await expect(check).toBeEnabled();
    expect(previews).toEqual([200, 200]);
    // FAILURE INJECTION 3: a proxy's HTML 404 in place of the answer (this check never
    // reaches the server): an error status without a readable problem is no decision either.
    await inv.page.unroute("**/api/v1/invitations/preview");
    let proxied = 0;
    await inv.page.route("**/api/v1/invitations/preview", async (route) => {
      proxied++;
      await route.fulfill({ status: 404, contentType: "text/html", body: "<html><body>Not Found</body></html>" });
    });
    await check.click();
    await expect.poll(() => proxied).toBe(1);
    await expect(heading).toBeVisible();
    await expect(inv.page.getByRole("status").filter({ hasText: "Toujours impossible de confirmer" })).toBeVisible();
    await expect(check).toBeEnabled();
    const text = await inv.page.locator("main").innerText();
    expect(text).not.toContain(DIRECT_SUCCESS);
    expect(text).not.toMatch(UNSUPPORTED_CLAIMS);
    expect(text).not.toContain("L’invitation ne peut pas être ouverte");
    expect([c.label, errors]).toEqual([c.label, []]);
    // Positive control: a real re-check reads « accepted with this account ».
    await inv.page.unroute("**/api/v1/invitations/preview");
    await check.click();
    await expect(inv.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeFocused();
    await expect(inv.page.getByText("le serveur confirme que cette invitation est acceptée avec votre compte")).toBeVisible();
    expect(accepts).toEqual([201]); // never re-sent
    expect((await acceptanceTruth(inv.email, inv.iid)).members).toHaveLength(1);
    expect(await webStorageSize(inv.page)).toBe(0);
    await inv.context.close();
  }
  await o.context.close();
});

test("household and invitation screens at 4 viewports: axe, no overflow, structure (owner, caregiver, invitee states)", async ({ browser, request }) => {
  const o = await owner(browser, request, "inv.visual.owner", "Foyer Visuel");
  const mila = await addChild(o.page, "Mila", "Petite Section");
  await addChild(o.page, "Noé", "Petite Section");
  // An accepted caregiver, a pending and a revoked invitation for realistic lists.
  await resetRateLimits();
  const cc = await browser.newContext();
  const pc = await cc.newPage();
  const careEmail = await verifiedAdult(pc, request, "inv.visual.care");
  let t0 = Date.now();
  await inviteViaApi(o.page, o.hid, careEmail, [{ childId: mila, permission: "read" }]);
  await acceptInBrowser(pc, (await invitationMail(request, careEmail, t0)).link);
  await inviteViaApi(o.page, o.hid, fictionalEmail("inv.visual.pending"), []);
  const revoked = await inviteViaApi(o.page, o.hid, fictionalEmail("inv.visual.revoked"), [{ childId: mila, permission: "record" }]);
  await o.page.request.post(`/api/v1/households/${o.hid}/invitations/${revoked}/revoke`, { headers: { origin: BASE }, data: {} });

  await o.page.goto("/app/foyer");
  for (const vp of VIEWPORTS) await audit(o.page, "household-owner", vp, REPORT);
  // Invite form error state (empty submit): summary focused.
  await o.page.goto("/app/foyer");
  await o.page.getByRole("button", { name: "Envoyer l’invitation" }).click();
  await expect(o.page.locator("#inv-sum")).toBeFocused();
  for (const vp of VIEWPORTS) await audit(o.page, "household-invite-error", vp, REPORT);
  // Grants dialog open (keyboard: Escape closes, focus returns to the opener).
  await o.page.goto("/app/foyer");
  const opener = o.page.getByRole("button", { name: `Modifier les accès de ${careEmail}` });
  await opener.click();
  const grantsDialog = o.page.getByRole("dialog", { name: `Accès de ${careEmail}` });
  await expect(grantsDialog).toBeVisible();
  for (const vp of VIEWPORTS) {
    await audit(o.page, "household-grants-dialog", vp, REPORT);
    // The page cannot scroll sideways under a modal: also check the dialog itself (a long
    // address in its title once widened and clipped its content at 390 px).
    expect(await grantsDialog.evaluate((d) => d.scrollWidth - d.clientWidth), `grants dialog ${vp.w} overflow`).toBeLessThanOrEqual(0);
    await expectCentredDialog(grantsDialog, vp, "Enregistrer les accès");
  }
  await o.page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  // The removal confirmation (an address in its title too): no overflow at any width.
  await o.page.getByRole("button", { name: `Retirer ${careEmail} du foyer` }).click();
  const removeDialog = o.page.getByRole("dialog", { name: `Retirer ${careEmail} du foyer ?` });
  await expect(removeDialog).toBeVisible();
  for (const vp of VIEWPORTS) {
    await audit(o.page, "household-remove-dialog", vp, REPORT);
    expect(await removeDialog.evaluate((d) => d.scrollWidth - d.clientWidth), `remove dialog ${vp.w} overflow`).toBeLessThanOrEqual(0);
    await expectCentredDialog(removeDialog, vp, "Retirer");
  }
  await removeDialog.getByRole("button", { name: "Annuler" }).click();

  await pc.goto(`/app/foyer?foyer=${o.hid}`);
  for (const vp of VIEWPORTS) await audit(pc, "household-caregiver", vp, REPORT);

  // Invitee states.
  const anonymous = await browser.newContext();
  const pa = await anonymous.newPage();
  const inviteeEmail = fictionalEmail("inv.visual.invitee");
  t0 = Date.now();
  await inviteViaApi(o.page, o.hid, inviteeEmail, [{ childId: mila, permission: "read" }]);
  const link = (await invitationMail(request, inviteeEmail, t0)).link;
  await pa.goto(link);
  await expect(pa.getByRole("heading", { name: "Vous avez reçu une invitation" })).toBeVisible();
  for (const vp of VIEWPORTS) await audit(pa, "invitation-generic", vp, REPORT);
  await pc.goto(link); // the caregiver is not the addressee
  await expect(pc.getByRole("heading", { name: "Cette invitation ne correspond pas à ce compte" })).toBeVisible();
  for (const vp of VIEWPORTS) await audit(pc, "invitation-wrong-account", vp, REPORT);
  await resetRateLimits();
  const ci = await browser.newContext();
  const pi = await ci.newPage();
  await pi.goto("/inscription");
  await pi.getByLabel("Adresse e-mail").fill(inviteeEmail);
  await pi.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await pi.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await pi.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await pi.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(pi.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
  await pi.goto(await linkFromInbox(request, inviteeEmail, "Confirmez"));
  await login(pi, inviteeEmail);
  await expect(pi).toHaveURL(/\/bienvenue$/);
  await pi.goto(link);
  await expect(pi.getByRole("heading", { name: "Invitation à rejoindre un foyer" })).toBeVisible();
  for (const vp of VIEWPORTS) await audit(pi, "invitation-preview", vp, REPORT);
  await pi.getByRole("button", { name: "Accepter l’invitation" }).click();
  await expect(pi.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeVisible();
  for (const vp of VIEWPORTS) await audit(pi, "invitation-joined", vp, REPORT);
  await pi.goto(`/invitation/ouvrir#jeton=${randomBytes(32).toString("base64url")}`);
  await expect(pi.getByRole("heading", { name: "Lien d’invitation non valable" })).toBeVisible();
  for (const vp of VIEWPORTS) await audit(pi, "invitation-invalid", vp, REPORT);
  // Expired.
  const late = fictionalEmail("inv.visual.late");
  t0 = Date.now();
  const lateId = await inviteViaApi(o.page, o.hid, late, []);
  const lateLink = (await invitationMail(request, late, t0)).link;
  await fixtureAgeInvitation(lateId);
  await resetRateLimits();
  const cl = await browser.newContext();
  const pl = await cl.newPage();
  await pl.goto("/inscription");
  await pl.getByLabel("Adresse e-mail").fill(late);
  await pl.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await pl.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await pl.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await pl.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(pl.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
  await pl.goto(await linkFromInbox(request, late, "Confirmez"));
  await login(pl, late);
  await expect(pl).toHaveURL(/\/bienvenue$/);
  await pl.goto(lateLink);
  await expect(pl.getByRole("heading", { name: "Invitation expirée" })).toBeVisible();
  for (const vp of VIEWPORTS) await audit(pl, "invitation-expired", vp, REPORT);
  for (const ctx of [o.context, cc, anonymous, ci, cl]) await ctx.close();
});
