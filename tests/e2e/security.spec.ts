import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";
import { adultWithHousehold, BASE, resetRateLimits } from "./support";

test.beforeEach(async () => {
  await resetRateLimits();
});

async function cookieHeader(context: BrowserContext): Promise<string> {
  return (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
}

async function getJson(request: APIRequestContext, path: string, cookie: string) {
  const res = await request.get(path, { headers: { cookie } });
  return { status: res.status(), body: (await res.json()) as Record<string, unknown>, headers: res.headers() };
}

test("two unrelated adults: separate households; identifiers of the other household answer 404", async ({ browser, request }) => {
  const ca = await browser.newContext();
  const cb = await browser.newContext();
  await adultWithHousehold(await ca.newPage(), request, "idor.a", "Foyer A");
  await resetRateLimits();
  await adultWithHousehold(await cb.newPage(), request, "idor.b", "Foyer B");
  const cookieA = await cookieHeader(ca);
  const cookieB = await cookieHeader(cb);

  const meA = await getJson(request, "/api/v1/me", cookieA);
  const meB = await getJson(request, "/api/v1/me", cookieB);
  expect(meA.status).toBe(200);
  const hidA = (meA.body.memberships as { householdId: string }[])[0]!.householdId;
  const hidB = (meB.body.memberships as { householdId: string }[])[0]!.householdId;
  expect(hidA).not.toBe(hidB);
  expect(meA.headers["cache-control"]).toContain("no-store");
  // /me never exposes a cookie, a session token or a hash.
  expect(JSON.stringify(meA.body)).not.toMatch(/token|password|hash/i);

  expect((await getJson(request, `/api/v1/households/${hidA}`, cookieA)).status).toBe(200);
  const cross = await getJson(request, `/api/v1/households/${hidB}`, cookieA);
  const unknown = await getJson(request, `/api/v1/households/${randomUUID()}`, cookieA);
  const malformed = await getJson(request, "/api/v1/households/not-a-uuid", cookieA);
  for (const r of [cross, unknown, malformed]) {
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("not_found");
  }
  // Same body shape for "exists elsewhere" and "does not exist".
  expect(Object.keys(cross.body).sort()).toEqual(Object.keys(unknown.body).sort());
  const listA = await getJson(request, "/api/v1/households", cookieA);
  expect((listA.body.items as { id: string }[]).map((i) => i.id)).toEqual([hidA]);

  // A client-supplied identifier in the body cannot choose the owner or the household.
  const forged = await request.post("/api/v1/households", {
    headers: { cookie: cookieA, origin: BASE, "content-type": "application/json", "idempotency-key": randomUUID() },
    data: { displayName: "Pirate", ownerId: hidB, householdId: hidB },
  });
  expect(forged.status()).toBe(422);
  expect(((await forged.json()) as { code: string }).code).toBe("unknown_field");
  // A second initial household is refused.
  const second = await request.post("/api/v1/households", {
    headers: { cookie: cookieA, origin: BASE, "content-type": "application/json", "idempotency-key": randomUUID() },
    data: { displayName: "Deuxième" },
  });
  expect(second.status()).toBe(409);
  await ca.close();
  await cb.close();
});

test("household creation requires an Idempotency-Key, the exact Origin and JSON", async ({ browser, request }) => {
  const c = await browser.newContext();
  await adultWithHousehold(await c.newPage(), request, "idemkey", "Foyer K");
  const cookie = await cookieHeader(c);
  const noKey = await request.post("/api/v1/households", { headers: { cookie, origin: BASE, "content-type": "application/json" }, data: {} });
  expect(noKey.status()).toBe(400);
  const evil = await request.post("/api/v1/households", { headers: { cookie, origin: "https://evil.example", "content-type": "application/json", "idempotency-key": randomUUID() }, data: {} });
  expect(evil.status()).toBe(403);
  const noOrigin = await request.post("/api/v1/households", { headers: { cookie, "content-type": "application/json", "idempotency-key": randomUUID() }, data: {} });
  expect(noOrigin.status()).toBe(403);
  const form = await request.post("/api/v1/households", { headers: { cookie, origin: BASE, "content-type": "application/x-www-form-urlencoded", "idempotency-key": randomUUID() }, data: "displayName=x" });
  expect(form.status()).toBe(415);
  await c.close();
});

test("staff areas: anonymous 401 / redirect, parents 403, nothing rendered", async ({ browser, request, page }) => {
  // Anonymous.
  expect((await request.get("/api/v1/admin/users")).status()).toBe(401);
  expect((await request.get("/api/v1/editorial/packages")).status()).toBe(401);
  const anon = await request.get("/admin", { maxRedirects: 0 });
  expect(anon.status()).toBe(303);
  // Same-origin destination (Next may send it relative or absolute depending on the
  // listening host name; both resolve to the same URL).
  expect(new URL(anon.headers().location ?? "", BASE).href).toBe(`${BASE}/connexion?etat=connexion-requise`);
  // Parent.
  const c = await browser.newContext();
  await adultWithHousehold(await c.newPage(), request, "admin.parent", "Foyer P");
  const cookie = await cookieHeader(c);
  for (const path of ["/api/v1/admin", "/api/v1/admin/users", "/api/v1/editorial/packages/2026-09"]) {
    const r = await getJson(request, path, cookie);
    expect(r.status, path).toBe(403);
    expect(r.body.code).toBe("forbidden");
  }
  const parentPage = await c.newPage();
  const res = await parentPage.goto("/admin");
  expect(res?.status()).toBe(403);
  await expect(parentPage.getByRole("heading", { name: "Accès réservé à l’équipe Teka" })).toBeVisible();
  const res2 = await parentPage.goto("/pedagogie/paquet/2026-09");
  expect(res2?.status()).toBe(403);
  await expect(parentPage.getByText("administration pédagogique")).toBeVisible();
  // Phase 3D.3 (D3-DOUBLE-DECODE-ROUTE-PARAM): a malformed identifier (a literal « % ») never
  // reaches a 500; the default (feature OFF) closed state is unchanged for parents and anonymous.
  const res3 = await parentPage.goto("/pedagogie/paquet/%25");
  expect(res3?.status()).toBe(403);
  await expect(parentPage.getByText("administration pédagogique")).toBeVisible();
  const anonMalformed = await request.get("/pedagogie/paquet/%25", { maxRedirects: 0 });
  expect(anonMalformed.status()).toBe(303);
  await c.close();
  await page.close();
});

test("native auth endpoints outside the allowlist are 404 over HTTP", async ({ request }) => {
  for (const [method, path] of [
    ["GET", "/api/v1/auth/get-session"],
    ["POST", "/api/v1/auth/delete-user"],
    ["POST", "/api/v1/auth/update-user"],
    ["POST", "/api/v1/auth/change-email"],
    ["POST", "/api/v1/auth/set-password"],
    ["GET", "/api/v1/auth/list-sessions"],
    ["POST", "/api/v1/auth/revoke-sessions"],
    ["POST", "/api/v1/auth/sign-in/social"],
    ["GET", "/api/v1/auth/callback/google"],
    ["GET", "/api/v1/auth/ok"],
    ["POST", "/api/v1/auth/admin/set-role"],
    ["POST", "/api/v1/auth/organization/create"],
    ["POST", "/api/v1/auth/sign-in/magic-link"],
  ] as const) {
    const r = method === "GET" ? await request.get(path) : await request.post(path, { headers: { origin: BASE, "content-type": "application/json" }, data: {} });
    expect(r.status(), `${method} ${path}`).toBe(404);
  }
  // Phase 3B.3: change-password is a WRAPPED route (account page): a session is required.
  const cp = await request.post("/api/v1/auth/change-password", {
    headers: { origin: BASE, "content-type": "application/json" },
    data: { currentPassword: "Une phrase locale assez longue pour les essais", newPassword: "Une autre phrase locale assez longue ici" },
  });
  expect(cp.status()).toBe(401);
});

test("sign-in over HTTP: minimal JSON, HttpOnly SameSite=Lax host-only cookie, no-store; nothing in web storage", async ({ page, request, context }) => {
  const email = await adultWithHousehold(page, request, "cookies", "Foyer C");
  await resetRateLimits();
  const res = await request.post("/api/v1/auth/sign-in/email", {
    headers: { origin: BASE, "content-type": "application/json" },
    data: { email, password: "Une phrase locale assez longue pour les essais" },
  });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "signed_in" });
  expect(res.headers()["cache-control"]).toContain("no-store");
  const setCookie = res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => h.value);
  // Phase 3E cookie namespace "teka3e." (the 3D stack keeps "teka3d.") (never the accepted 3A "teka.", 3B "teka3b." or 3C "teka3c." stacks'): same attributes.
  expect(setCookie.some((v) => v.startsWith("teka.session_token="))).toBe(false);
  const session = setCookie.find((v) => v.startsWith("teka3e.session_token="));
  expect(session).toMatch(/HttpOnly/i);
  expect(session).toMatch(/SameSite=Lax/i);
  expect(session).not.toMatch(/Domain=/i);

  const browserCookie = (await context.cookies()).find((c) => c.name === "teka3e.session_token");
  expect(browserCookie?.httpOnly).toBe(true);
  expect(browserCookie?.sameSite).toBe("Lax");
  await page.goto("/app");
  const storage = await page.evaluate(async () => ({
    local: Object.keys(localStorage).length,
    session: Object.keys(sessionStorage).length,
    idb: (await indexedDB.databases()).length,
    sw: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    cookieVisibleToJs: document.cookie.includes("session_token"),
  }));
  expect(storage).toEqual({ local: 0, session: 0, idb: 0, sw: 0, cookieVisibleToJs: false });

  const app = await request.get("/app", { headers: { cookie: await cookieHeader(context) } });
  expect(app.headers()["cache-control"]).toContain("no-store");
  expect(app.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(app.headers()["referrer-policy"]).toBe("no-referrer");
});

test("unknown API paths answer JSON 404", async ({ request }) => {
  const r = await request.get("/api/v1/does-not-exist");
  expect(r.status()).toBe(404);
  expect(((await r.json()) as { code: string }).code).toBe("not_found");
});
