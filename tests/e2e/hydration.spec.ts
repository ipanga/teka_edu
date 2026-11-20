import { registerPrivate, registerSecret, secretStep } from "./support/secrets";
/**
 * Phase 3D readiness correction: client controls are usable only once their handlers exist.
 *
 * The first source CI of the D3 commit failed twice in the default invocation (invitations.spec.ts:441
 * and the register() helper, support.ts:217). The bounded private diagnosis reproduced both by
 * acting into server-rendered HTML before React had hydrated it: a household choice was lost while
 * the page stayed on the other household; a typed e-mail was lost and a misleading error shown.
 * A private probe on that build also observed the native fallback: Enter in the password field
 * started a GET carrying the field in the URL query (aborted in the browser before the server).
 * The correction (src/components/forms/ClientForm.tsx, the household switcher) keeps those
 * controls natively disabled until hydration and makes the native fallback an explicit POST.
 *
 * These cases hold the JavaScript of the page with a controlled release barrier (or slow the CPU
 * 8x), check that the controls are disabled while no handler exists, then release and run the
 * original flows: the original oracles (invitations.spec.ts lines 436-443, support.ts register())
 * are kept as they are. The original tests stay unchanged in their own specs.
 *
 * Privacy: fictional .test addresses and the disposable database only; household ids are
 * registered as private values and every body runs inside a redacting step; the native-fallback
 * value is a random NON-CREDENTIAL sentinel, registered before any page exists, never an account
 * password, and every native submission is aborted in the browser before any request is sent.
 * No screenshot, trace or video.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { addChild, adultWithHousehold, BASE, fictionalEmail, invitationMail, linkFromInbox, PASSWORD, register, resetRateLimits } from "./support";
import { chunkBarrier, nativeSubmissions } from "./support/readiness";

test.use({ screenshot: "off", trace: "off", video: "off" });

// Random per run: a source literal would be copied into the error context of any failure nearby.
const SENTINEL = registerSecret(`sentinelle-${randomBytes(9).toString("hex")}`);

test.beforeEach(async () => {
  await resetRateLimits();
});

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Navigation principale", exact: true });

async function householdOf(page: Page): Promise<string> {
  const me = (await (await page.request.get("/api/v1/me")).json()) as { memberships: { householdId: string; role: string }[] };
  const hid = me.memberships.find((m) => m.role === "owner")!.householdId;
  registerPrivate(hid);
  return hid;
}

/** A verified adult signed in on its own household (owner), in a fresh browser context. */
async function owner(browser: Browser, request: APIRequestContext, label: string, name: string) {
  await resetRateLimits();
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = await adultWithHousehold(page, request, label, name);
  return { context, page, email, hid: await householdOf(page) };
}

test("household switcher: disabled until the new document is hydrated, then the last double switch of R44 works (controlled script release)", async ({ browser, request }) => {
  await secretStep("R44 readiness", async () => {
    const b = await owner(browser, request, "hyd.r44.b", "Foyer B");
    const milaB = await addChild(b.page, "Mila", "Petite Section");
    registerPrivate(milaB);
    const x = await owner(browser, request, "hyd.r44.x", "Foyer A");
    const t0 = Date.now();
    const r = await b.page.request.post(`/api/v1/households/${b.hid}/invitations`, {
      headers: { origin: BASE, "idempotency-key": randomUUID() },
      data: { email: x.email, grants: [{ childId: milaB, permission: "read" }] },
    });
    expect(r.status()).toBe(201);
    await x.page.goto((await invitationMail(request, x.email, t0)).link);
    await expect(x.page).toHaveURL(/\/invitation$/);
    await x.page.getByRole("button", { name: "Accepter l’invitation" }).click();
    await expect(x.page.getByRole("heading", { name: "Vous avez rejoint le foyer" })).toBeVisible();
    const px = x.page;
    const scripts = await chunkBarrier(px);

    // invitations.spec.ts lines 436-443, with the scripts of B's new document held after line 438.
    await px.goto(`/app/foyer?foyer=${x.hid}`);
    await px.getByLabel("Adresse e-mail de la personne").fill("brouillon@exemple.test");
    scripts.arm();
    await px.getByLabel("Foyer affiché").selectOption(b.hid);
    await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${b.hid}$`));
    await expect.poll(() => scripts.held()).toBeGreaterThan(0);
    // B's server HTML, no handler yet: the switcher cannot be used (a choice would be lost).
    await expect(px.getByLabel("Foyer affiché")).toBeDisabled();
    // The adult's choice waits for the live control; the scripts are released meanwhile.
    const choosing = px.getByLabel("Foyer affiché").selectOption(x.hid);
    scripts.release();
    await choosing;
    await expect(px).toHaveURL(new RegExp(`/app\\?foyer=${x.hid}$`));
    await mainNav(px).getByRole("link", { name: "Mon foyer" }).click();
    await expect(px.getByLabel("Adresse e-mail de la personne")).toHaveValue("");
    for (const ctx of [b.context, x.context]) await ctx.close();
  });
});

test("registration: every control disabled until hydrated, then the typed address reaches the real confirmation e-mail (controlled script release)", async ({ page, request }) => {
  await secretStep("registration readiness", async () => {
    const scripts = await chunkBarrier(page);
    const email = fictionalEmail("hyd.reg");
    scripts.arm();
    await page.goto("/inscription", { waitUntil: "commit" });
    const controls = [
      page.getByLabel("Adresse e-mail"),
      page.getByLabel("Mot de passe", { exact: true }),
      page.getByRole("checkbox", { name: /Je suis un adulte/ }),
      page.getByRole("checkbox", { name: /J’ai lu la politique de confidentialité/ }),
      page.getByRole("button", { name: "Créer mon compte" }),
    ];
    for (const c of controls) await expect(c).toBeDisabled();
    await expect.poll(() => scripts.held()).toBeGreaterThan(0);
    // Typing starts now and waits for the live field; the scripts are released meanwhile.
    const typing = page.getByLabel("Adresse e-mail").fill(email);
    scripts.release();
    await typing;
    // support.ts register() from its first fill on, unchanged.
    await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
    await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
    await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
    await page.getByRole("button", { name: "Créer mon compte" }).click();
    await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
    // Nothing typed was lost: the real confirmation e-mail went to exactly that address.
    await page.goto(await linkFromInbox(request, email, "Confirmez"));
    await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  });
});

test("registration on an 8x slower CPU: the unchanged register() helper, then the real confirmation e-mail", async ({ page, request }) => {
  await secretStep("registration slow CPU", async () => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });
    const email = fictionalEmail("hyd.cpu");
    await register(page, email);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await page.goto(await linkFromInbox(request, email, "Confirmez"));
    await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  });
});

for (const form of [
  { name: "registration", path: "/inscription", field: "#reg-pw" },
  { name: "sign-in", path: "/connexion", field: "#login-pw" },
]) {
  test(`${form.name}: before hydration a password field takes no keys and no native submission starts; the fallback is POST (non-credential sentinel, aborted in the browser)`, async ({ page }) => {
    await secretStep(`${form.name} native fallback`, async () => {
      const scripts = await chunkBarrier(page);
      const submissions = await nativeSubmissions(page, SENTINEL);
      scripts.arm();
      await page.goto(form.path, { waitUntil: "commit" });
      const field = page.locator(form.field);
      await expect(field).toBeDisabled();
      // What a person can do before the handlers exist: focus the field, type, press Enter.
      await field.focus();
      await page.keyboard.type(SENTINEL);
      await page.keyboard.press("Enter");
      await expect(page.locator("form")).toHaveAttribute("method", "post");
      scripts.release();
      await expect(field).toBeEnabled();
      await expect(field).toHaveValue("");
      expect(submissions.list()).toEqual([]);
    });
  });
}
