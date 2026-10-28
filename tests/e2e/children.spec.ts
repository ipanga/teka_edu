/**
 * « Mes enfants » end to end (Phase 3B.1): the REAL production Next server, a disposable
 * PostgreSQL database under FORCE row-level security, the real Mailpit inbox and Chromium.
 * Owners, households and children are created only through the real UI and /api/v1.
 * Caregiver memberships/grants are the labelled PRIVILEGED E2E FIXTURE (support.ts):
 * invitations arrive in Phase 3B.2. Every HTTP refusal has a positive control on the
 * same implemented route.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { audit, VIEWPORTS } from "./audit";
import { addChild, adultWithHousehold, BASE, fixtureCaregiverGrant, fixtureHoldLock, fixtureQuery, login, resetRateLimits, verifiedAdult } from "./support";

test.beforeEach(async () => {
  await resetRateLimits();
});

async function cookieHeader(context: BrowserContext): Promise<string> {
  return (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
}
async function householdOf(page: Page): Promise<string> {
  const me = (await (await page.request.get("/api/v1/me")).json()) as { memberships: { householdId: string; role: string }[] };
  return me.memberships.find((m) => m.role === "owner")!.householdId;
}
async function getStatus(request: APIRequestContext, path: string, cookie: string): Promise<number> {
  return (await request.get(path, { headers: { cookie } })).status();
}

test("owner: two same-level siblings (same-name notice), list and chooser, profile, edit, level change with history, archive and restore", async ({ page, request }) => {
  await adultWithHousehold(page, request, "kids.owner", "Foyer Mila");
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Aucun profil d’enfant pour l’instant" })).toBeVisible();
  const mila = await addChild(page, "Mila", "Petite Section", "2026-10-19");
  await page.getByRole("button", { name: "Ajouter un autre enfant" }).click();
  await page.getByLabel("Prénom d’usage ou surnom").fill("Mila");
  await expect(page.getByRole("status").filter({ hasText: "porte déjà ce prénom" })).toBeVisible();
  const noe = await addChild(page, "Noé", "Petite Section", "2026-10-21");
  expect(mila).not.toBe(noe);

  // List: two cards side by side on desktop, the same-class note after them.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Noé" })).toBeVisible();
  await expect(page.getByText("Deux enfants dans la même classe ?")).toBeVisible();
  // Phase 3C.4: each card links to its own day and progression (no "coming later" copy any more).
  await expect(page.getByRole("link", { name: /^Séance du jour de / })).toHaveCount(2);
  await expect(page.getByRole("link", { name: /^Progression de / })).toHaveCount(2);
  // Phones: a chooser; only the chosen child's card.
  await page.setViewportSize({ width: 390, height: 844 });
  const chooser = page.getByRole("group", { name: "Enfant affiché" });
  await expect(chooser).toBeVisible();
  await expect(chooser.getByRole("button", { name: /Mila/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { level: 2, name: "Noé" })).toBeHidden();
  await chooser.getByRole("button", { name: /Noé/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Noé" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Mila" })).toBeHidden();

  // Profile: real enrollment, honest empty history, sibling navigation.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/enfants/${mila}`);
  await expect(page.getByRole("heading", { level: 1, name: "Mila" })).toBeVisible();
  await expect(page.locator("dd", { hasText: "Petite Section" })).toBeVisible();
  await expect(page.locator("dd", { hasText: "19 octobre 2026" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Séances et suivi" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Changer d’enfant" }).getByRole("link", { name: /Mila/ })).toHaveAttribute("aria-current", "page");

  // Edit (version 1 -> 2), then level change PS -> GS (history kept).
  await page.getByRole("link", { name: "Gérer le profil" }).click();
  // Phase 3B.2 (R44): the link also names the child's household (?foyer=).
  await expect(page).toHaveURL(new RegExp(`/app/enfants/${mila}/modifier\\?foyer=${await householdOf(page)}$`));
  await page.getByLabel("Prénom d’usage ou surnom").fill("Mila-Rose");
  await page.getByLabel("Aide en anglais en ce moment (facultatif)").selectOption("S2");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Modifications enregistrées." })).toBeVisible();
  // The page re-renders from version 2 (kept internal: the header shows level and year,
  // never an id fragment or a version number).
  await expect(page.getByRole("heading", { level: 1, name: "Gérer le profil de Mila-Rose" })).toBeVisible();
  await expect(page.locator(".kid-id")).toHaveText("Petite Section · année 2026-2027 · profil privé de votre foyer");
  await expect(page.getByText(/version \d/)).toHaveCount(0);
  expect(((await (await page.request.get(`/api/v1/children/${mila}`)).json()) as { version: number }).version).toBe(2);
  await page.getByRole("button", { name: "Changer de niveau" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Niveau changé : Grande Section" })).toBeVisible();
  await expect(page.getByText(/Petite Section · 2026-2027, close le/)).toBeVisible();
  await page.goto(`/app/enfants/${mila}`);
  await expect(page.locator("dd", { hasText: "Grande Section" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Inscriptions précédentes" })).toBeVisible();
  await expect(page.locator(".history li", { hasText: "Petite Section · 2026-2027" })).toBeVisible();

  // Archive (confirmation dialog), read-only, listed separately, restore.
  await page.goto(`/app/enfants/${mila}/modifier`);
  await page.getByRole("button", { name: "Archiver" }).click();
  const dialog = page.getByRole("dialog", { name: /Archiver le profil de Mila-Rose/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Archiver" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profil de Mila-Rose archivé" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Restaurer le profil" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 2, name: "Mila-Rose" })).toHaveCount(0);
  await page.getByRole("link", { name: "Profils archivés (1)" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Mila-Rose" })).toBeVisible();
  await page.getByRole("button", { name: /Restaurer/ }).click();
  await expect(page.getByRole("heading", { name: "Aucun profil archivé" })).toBeVisible();
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 2, name: "Mila-Rose" })).toBeVisible();

  // Ground truth (PRIVILEGED FIXTURE READ): two distinct rows, history, audit without names.
  const kids = await fixtureQuery<{ id: string; version: number }>("select id, version from child_profile where id = any($1::uuid[]) order by created_at", [[mila, noe]]);
  expect(kids.map((k) => k.id)).toEqual([mila, noe]);
  const enr = await fixtureQuery<{ level: string; closed: boolean }>("select level, closed_at is not null as closed from child_enrollment where child_id = $1 order by opened_at", [mila]);
  expect(enr).toEqual([
    { level: "PS", closed: true },
    { level: "GS", closed: false },
  ]);
  const audit = await fixtureQuery<{ action: string; metadata: unknown }>("select action, metadata from audit_event where target_id = $1 order by id", [mila]);
  expect(audit.map((a) => a.action)).toEqual(["child.created", "child.updated", "child.enrollment_changed", "child.archived", "child.restored"]);
  expect(JSON.stringify(audit)).not.toMatch(/Mila/);
});

test("add form: error summary, field errors, loading state, then success with focus", async ({ page, request }) => {
  await adultWithHousehold(page, request, "kids.form", "Foyer Form");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/enfants/ajouter");
  // Concise year option (no clipping on phones); the bounds are a wrapping, linked hint.
  await expect(page.locator("#add-year option")).toHaveText(["2026-2027"]);
  await expect(page.locator("#add-year")).toHaveAttribute("aria-describedby", "add-year-hint");
  await expect(page.locator("#add-year-hint")).toHaveText("Du 1er septembre 2026 au 2 juillet 2027.");
  await page.getByRole("button", { name: "Créer le profil" }).click();
  const summary = page.locator("#add-sum");
  await expect(summary).toBeFocused();
  await expect(summary.getByRole("link")).toHaveCount(2);
  await expect(page.locator("#add-name")).toHaveAttribute("aria-invalid", "true");
  await summary.getByRole("link").first().click();
  await expect(page.locator("#add-name")).toBeFocused();
  await page.locator("#add-name").fill("Mila 2026");
  await page.locator("label.choice", { hasText: "Petite Section" }).click();
  await page.locator("#add-start").fill("2027-07-03");
  await page.getByRole("button", { name: "Créer le profil" }).click();
  await expect(page.locator("#add-name-err")).toContainText("deux chiffres ou plus");
  await expect(page.locator("#add-start-err")).toContainText("2 juillet 2027");
  // Loading: the button is busy while the (delayed) real request runs.
  await page.locator("#add-name").fill("Mila");
  await page.locator("#add-start").fill("");
  await page.route("**/api/v1/households/*/children", async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    await route.continue();
  });
  await page.getByRole("button", { name: "Créer le profil" }).click();
  const busy = page.getByRole("button", { name: "Création du profil…" });
  await expect(busy).toBeDisabled();
  await expect(busy).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("heading", { name: "Profil de Mila créé" })).toBeFocused();
  await page.unroute("**/api/v1/households/*/children");
});

test("optimistic concurrency: a second tab's stale save is refused with a conflict notice; nothing is overwritten", async ({ page, request, context }) => {
  await adultWithHousehold(page, request, "kids.conflict", "Foyer Conflit");
  const id = await addChild(page, "Noé", "Petite Section");
  const second = await context.newPage();
  await page.goto(`/app/enfants/${id}/modifier`);
  await second.goto(`/app/enfants/${id}/modifier`);
  await page.getByLabel("Prénom d’usage ou surnom").fill("Noé-Paul");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Modifications enregistrées." })).toBeVisible();
  await second.getByLabel("Prénom d’usage ou surnom").fill("Écrasé");
  await second.getByRole("button", { name: "Enregistrer" }).click();
  await expect(second.getByRole("alert").filter({ hasText: "modifié par un autre adulte ou dans un autre onglet" })).toBeVisible();
  await second.getByRole("button", { name: "Recharger la page" }).click();
  await expect(second.getByLabel("Prénom d’usage ou surnom")).toHaveValue("Noé-Paul");
  await second.close();
});

test("isolation over real HTTP: other owner and ungranted caregiver get 404; read-only caregiver sees only the granted child, no owner action, 403 on write; displayed household follows the authorised child only", async ({ browser, request }) => {
  const ca = await browser.newContext();
  const pa = await ca.newPage();
  await adultWithHousehold(pa, request, "iso.owner.a", "Foyer A");
  const hidA = await householdOf(pa);
  const mila = await addChild(pa, "Mila", "Petite Section");
  const noe = await addChild(pa, "Noé", "Petite Section");
  const cookieA = await cookieHeader(ca);

  await resetRateLimits();
  const cb = await browser.newContext();
  const pb = await cb.newPage();
  await adultWithHousehold(pb, request, "iso.owner.b", "Foyer B");
  const sami = await addChild(pb, "Sami", "Petite Section");
  const cookieB = await cookieHeader(cb);

  // Owner B: A's children answer exactly like unknown ids (API and page); positive controls.
  expect(await getStatus(request, `/api/v1/children/${sami}`, cookieB)).toBe(200);
  for (const path of [`/api/v1/children/${mila}`, `/api/v1/children/${randomUUID()}`, `/api/v1/children/not-a-uuid`, `/api/v1/households/${hidA}/children`]) {
    const r = await request.get(path, { headers: { cookie: cookieB } });
    expect([path, r.status(), ((await r.json()) as { code: string }).code]).toEqual([path, 404, "not_found"]);
  }
  const patch = await request.patch(`/api/v1/children/${mila}`, { headers: { cookie: cookieB, origin: BASE, "content-type": "application/json" }, data: { preferredName: "Pirate", expectedVersion: 1 } });
  expect(patch.status()).toBe(404);
  const forged = await request.post(`/api/v1/households/${hidA}/children`, {
    headers: { cookie: cookieB, origin: BASE, "content-type": "application/json", "idempotency-key": randomUUID() },
    data: { preferredName: "Intrus", level: "PS", academicYear: "2026-2027" },
  });
  expect(forged.status()).toBe(404);
  const page404 = await pb.goto(`/app/enfants/${mila}`);
  expect(page404?.status()).toBe(404);
  await expect(pb.getByRole("heading", { name: "Profil introuvable" })).toBeVisible();
  expect(await pb.content()).not.toContain("Mila");
  await expect(pb.locator(".hh-pill").first()).toContainText("Foyer B"); // display unchanged

  // Caregivers of A (PRIVILEGED FIXTURE grants, pre-3B.2). R reads Mila only; it also owns Foyer C.
  await resetRateLimits();
  const cr = await browser.newContext();
  const pr = await cr.newPage();
  const emailR = await adultWithHousehold(pr, request, "iso.care.read", "Foyer C");
  await fixtureCaregiverGrant(emailR, hidA, [{ childId: mila, permission: "read" }]);
  const cookieR = await cookieHeader(cr);
  expect(await getStatus(request, `/api/v1/children/${mila}`, cookieR)).toBe(200);
  expect(await getStatus(request, `/api/v1/children/${noe}`, cookieR)).toBe(404);
  const list = (await (await request.get(`/api/v1/households/${hidA}/children`, { headers: { cookie: cookieR } })).json()) as { items: { id: string; access: string }[] };
  expect(list.items.map((c) => [c.id, c.access])).toEqual([[mila, "read"]]);
  const write = await request.patch(`/api/v1/children/${mila}`, { headers: { cookie: cookieR, origin: BASE, "content-type": "application/json" }, data: { preferredName: "Changé", expectedVersion: 1 } });
  expect([write.status(), ((await write.json()) as { code: string }).code]).toEqual([403, "forbidden"]);
  const ownerWrite = await request.patch(`/api/v1/children/${mila}`, { headers: { cookie: cookieA, origin: BASE, "content-type": "application/json" }, data: { englishSupportStep: "S1", expectedVersion: 1 } });
  expect(ownerWrite.status()).toBe(200); // positive control: same route, the owner

  // R's display: its own Foyer C by default; opening Mila aligns the display to Foyer A.
  await pr.goto("/app");
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(await householdOf(pr));
  await pr.goto(`/app/enfants/${mila}`);
  await expect(pr.getByRole("status").filter({ hasText: "Foyer affiché : Foyer A, celui de ce profil." })).toBeVisible();
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(hidA);
  await expect(pr.getByRole("link", { name: "Gérer le profil" })).toHaveCount(0);
  await expect(pr.getByText("lecture seule")).toBeVisible();
  // Correction R44 (Phase 3B.2): opening a child writes NO display cookie any more (the
  // former best-effort background request is gone); the page's links name Foyer A, so
  // navigating on from the profile keeps displaying it. (Was: a poll that the background
  // request had written the cookie - the behaviour R44 removed.)
  await pr.waitForLoadState("networkidle");
  expect((await cr.cookies()).find((c) => c.name === "teka3c.display_household")).toBeUndefined();
  await pr.locator(".back-link").click();
  await expect(pr).toHaveURL(new RegExp(`/app\\?foyer=${hidA}$`));
  await expect(pr.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(hidA);
  await expect(pr.getByRole("link", { name: /Ajouter un enfant/ })).toHaveCount(0);
  await expect(pr.getByRole("heading", { level: 2, name: "Noé" })).toHaveCount(0);
  const manage = await pr.goto(`/app/enfants/${mila}/modifier`);
  expect(manage?.status()).toBe(200);
  await expect(pr.getByRole("heading", { name: "Action réservée au propriétaire du foyer" })).toBeVisible();
  await expect(pr.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  // A non-granted sibling reached from Foyer A's context: the same 404, no name, display
  // unchanged (Foyer A, named by the link).
  const denied = await pr.goto(`/app/enfants/${noe}?foyer=${hidA}`);
  expect(denied?.status()).toBe(404);
  await expect(pr.getByRole("heading", { name: "Profil introuvable" })).toBeVisible();
  expect(await pr.content()).not.toContain("Noé");
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(hidA);
  // The same id typed without any context: the same 404, the default display (R's own Foyer C).
  const deniedPlain = await pr.goto(`/app/enfants/${noe}`);
  expect(deniedPlain?.status()).toBe(404);
  expect(await pr.content()).not.toContain("Noé");
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(await householdOf(pr));
  // Forged display cookie for B's household: not a membership, so it is ignored (fallback:
  // R's own Foyer C); nothing of B is shown.
  await cr.addCookies([{ name: "teka3c.display_household", value: await householdOf(pb), url: BASE }]);
  await pr.goto("/app");
  await expect(pr.getByText("Sami")).toHaveCount(0);
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(await householdOf(pr));
  await expect(pr.getByRole("heading", { name: "Aucun profil d’enfant pour l’instant" })).toBeVisible();
  // Switching households through the switcher (validated route + full navigation).
  await pr.getByLabel("Foyer affiché").selectOption({ label: "Foyer A" });
  await expect(pr.getByRole("heading", { level: 2, name: "Mila" })).toBeVisible();
  await expect(pr.getByLabel("Foyer affiché")).toHaveValue(hidA);
  // The acknowledged switch (only) wrote the validated display cookie.
  const display = (await cr.cookies()).find((c) => c.name === "teka3c.display_household")!;
  expect([display.value, display.httpOnly, display.sameSite]).toEqual([hidA, true, "Lax"]);

  // Revoking the grant while R's session stays open: the next request is a 404.
  await fixtureQuery("update child_grant set revoked_at = now(), revoked_by_user_id = (select user_id from household_membership where household_id = $1 and role = 'owner') where child_id = $2 and revoked_at is null", [hidA, mila]);
  expect(await getStatus(request, `/api/v1/children/${mila}`, cookieR)).toBe(404);
  for (const c of [ca, cb, cr]) await c.close();
});

test("session revoked while a write waits for the child row lock (real HTTP): PATCH and archive answer 401 and write nothing; the same lock without revocation succeeds", async ({ browser, request }) => {
  // Correction B1-MUTATION-REVOCATION-01, the scenario Codex reproduced over HTTP. The
  // lock holder and the revocation are the PRIVILEGED E2E FIXTURE (disposable database);
  // the outcome is asserted on the real server's answers and on ground truth.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const email = await adultWithHousehold(page, request, "kids.race", "Foyer Course");
  const id = await addChild(page, "Lou", "Petite Section");
  const headers = async () => ({ cookie: await cookieHeader(ctx), origin: BASE, "content-type": "application/json" });
  const send = async (kind: "patch" | "archive", expectedVersion: number) =>
    kind === "patch"
      ? request.patch(`/api/v1/children/${id}`, { headers: await headers(), data: { preferredName: "Lou-Anne", expectedVersion } })
      : request.post(`/api/v1/children/${id}/archive`, { headers: await headers(), data: { expectedVersion } });
  const blocked = async () =>
    (
      await fixtureQuery<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and usename = 'teka_app' and wait_event_type = 'Lock' and query ilike '%child_profile%for update%'",
      )
    )[0]!.n;
  const race = async (kind: "patch" | "archive", expectedVersion: number, meanwhile: () => Promise<void>) => {
    const held = await fixtureHoldLock("select id from child_profile where id = $1 for update", [id]);
    const pending = send(kind, expectedVersion);
    try {
      await expect.poll(blocked, { timeout: 15_000, intervals: [20, 50, 100] }).toBeGreaterThan(0);
      await meanwhile();
    } finally {
      await held.release();
    }
    return pending;
  };
  const truth = async () =>
    (await fixtureQuery<{ version: number; name: string; archived: boolean; successes: number }>(
      "select c.version, c.preferred_name as name, c.archived_at is not null as archived, (select count(*)::int from audit_event a where a.target_id = $2 and a.outcome = 'success') as successes from child_profile c where c.id = $1::uuid",
      [id, id],
    ))[0]!;
  const revoke = async () => {
    const gone = await fixtureQuery("delete from auth_session where user_id = (select id from auth_user where email = $1) returning id", [email]);
    expect(gone).toHaveLength(1); // this fictional adult's only session
  };
  const signInAgain = async () => {
    await login(page, email);
    await expect(page).toHaveURL(/\/app$/);
  };

  // Positive control, same route and lock, no revocation: 200 with the version written.
  const ok = await race("patch", 1, () => Promise.resolve());
  expect(ok.status()).toBe(200);
  expect(((await ok.json()) as { version: number }).version).toBe(2);
  expect(await truth()).toMatchObject({ version: 2, name: "Lou-Anne", archived: false });

  for (const kind of ["patch", "archive"] as const) {
    if (kind === "archive") await signInAgain();
    const before = await truth();
    const res = await race(kind, 2, revoke);
    expect([kind, res.status(), ((await res.json()) as { code: string }).code]).toEqual([kind, 401, "unauthenticated"]);
    expect(await truth()).toEqual(before); // same version, name, archive state, no success audit
    expect((await request.get("/api/v1/me", { headers: { cookie: await cookieHeader(ctx) } })).status()).toBe(401);
  }

  // Positive control on the archive route: same lock, no revocation.
  await signInAgain();
  const archived = await race("archive", 2, () => Promise.resolve());
  expect(archived.status()).toBe(200);
  const ab = (await archived.json()) as { version: number; archivedAt: string };
  expect(ab.version).toBe(3);
  expect(await truth()).toMatchObject({ version: 3, archived: true });
  await ctx.close();
});

test("private headers on child pages and child APIs", async ({ page, request, context }) => {
  await adultWithHousehold(page, request, "kids.headers", "Foyer H");
  const id = await addChild(page, "Ama", "Grande Section");
  const cookie = await cookieHeader(context);
  for (const path of [`/app/enfants/${id}`, `/app/enfants/${id}/modifier`, "/app/enfants/archives", "/app/enfants/ajouter"]) {
    const r = await request.get(path, { headers: { cookie } });
    expect([path, r.status()]).toEqual([path, 200]);
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(r.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  }
  const api = await request.get(`/api/v1/children/${id}`, { headers: { cookie } });
  expect(api.headers()["cache-control"]).toContain("no-store");
  expect(api.headers()["content-type"]).toContain("application/json");
  const anon = await request.get(`/app/enfants/${id}`, { maxRedirects: 0 });
  expect(anon.status()).toBe(303);
  expect((await request.get(`/api/v1/children/${id}`)).status()).toBe(401);
});

test("children screens at 4 viewports (owner, caregiver read-only, not found): axe, no overflow, structure", async ({ browser, request }) => {
  const co = await browser.newContext();
  const po = await co.newPage();
  await adultWithHousehold(po, request, "kids.visual", "Foyer Visuel");
  const hid = await householdOf(po);
  const mila = await addChild(po, "Mila", "Petite Section", "2026-10-19");
  await addChild(po, "Noé", "Petite Section");
  const imani = await addChild(po, "Imani", "Grande Section");
  // One archived profile with a closed enrollment, through the real routes.
  const v = ((await (await po.request.get(`/api/v1/children/${imani}`)).json()) as { version: number }).version;
  await po.request.post(`/api/v1/children/${imani}/enrollments`, { headers: { origin: BASE }, data: { level: "PS", academicYear: "2026-2027", expectedVersion: v } });
  await po.request.post(`/api/v1/children/${imani}/archive`, { headers: { origin: BASE }, data: { expectedVersion: v + 1 } });
  for (const [name, url] of [
    ["children-list", "/app"],
    ["child-add", "/app/enfants/ajouter"],
    ["child-profile", `/app/enfants/${mila}`],
    ["child-manage", `/app/enfants/${mila}/modifier`],
    ["child-archived-manage", `/app/enfants/${imani}/modifier`],
    ["children-archived", "/app/enfants/archives"],
    ["child-not-found", `/app/enfants/${randomUUID()}`],
  ] as const) {
    await po.goto(url);
    for (const vp of VIEWPORTS) await audit(po, name, vp);
  }
  await resetRateLimits();
  const cc = await browser.newContext();
  const pc = await cc.newPage();
  const email = await verifiedAdult(pc, request, "kids.visual.care");
  await fixtureCaregiverGrant(email, hid, [{ childId: mila, permission: "read" }]);
  for (const [name, url] of [
    ["caregiver-list", "/app"],
    ["caregiver-profile", `/app/enfants/${mila}`],
    ["caregiver-manage-denied", `/app/enfants/${mila}/modifier`],
  ] as const) {
    await pc.goto(url);
    for (const vp of VIEWPORTS) await audit(pc, name, vp);
  }
  await co.close();
  await cc.close();
});
