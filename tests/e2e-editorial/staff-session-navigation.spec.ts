import { registerPrivate } from "../e2e/support/secrets";
/**
 * Workstream A (owner directive 2026-11-17, « l’administration me redemande de m’authentifier ») : staff session
 * persistence during NORMAL navigation, in the SEPARATE editorial invocation (playwright.editorial.config.ts) on this
 * run's own disposable teka_e2e_* database. Real everything: registration through Mailpit, labelled fixture grants (the
 * canonical owner holds BOTH editorial roles, so this fictional adult does too), REAL MFA enrolment and sign-in, real
 * server, Chromium. Controlled clocks: the session row's own timestamps are moved back through the PRIVILEGED fixture
 * connection of the disposable database (never a forged cookie, never a longer policy).
 *
 * Scenarios (owner directive §8): 1 MFA sign-in · 2 ≥ 10 distinct protected pages without a new sign-in · 3 reload,
 * back / forward · 5 29 min idle still valid, 31 min idle rejected · 6 8 h absolute rejected · 7 logout and server-side
 * revocation · 8 invalid / absent cookie · 9 role revocation · 12 concurrent navigations and requests; plus the
 * reproduction candidates: the sign-in page reached BACK through history with a valid session, the loopback host alias
 * (127.0.0.1 instead of the APP_ORIGIN host name), the French reason and the return to the interrupted page after a
 * genuine expiry, and unsafe return targets refused.
 *
 * Soft assertions: every scenario runs and is recorded (test-results/admin-auth/<AA_LABEL>.json, booleans, paths and
 * counts only: no cookie, code, e-mail or account id) so the SAME spec documents the base behaviour and the fix.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { dbQuery, fixtureQuery, PASSWORD, resetRateLimits } from "../e2e/support";
import { guardedPage, http, liveTest, test } from "../e2e/support/live";
import { enrolThroughUi, fillSecret, fixtureAge, mfaLogin, staffAdult, type Totp } from "../e2e/support/mfa";
import { monthFile } from "./support/package";

// Bounded operations (Workstream A handoff §3a): a locator that can never succeed fails in 15 s, not 30 min.
test.use({ screenshot: "off", trace: "off", video: "off", actionTimeout: 15_000, navigationTimeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 300_000 });

/** Recorded paths never carry a revision id (privacy note): UUIDs become <id>. */
const safe = (s: string | null | undefined) => (s ?? "").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>").replace(/%2F/gi, "/");

const PKG = "TK-PKG-2026-09-FICTIF";
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3101";
const LABEL = (process.env.AA_LABEL ?? "run").replace(/[^a-z0-9_-]/gi, "");
const OBS: Record<string, unknown> = { label: LABEL, base: BASE };
const note = (k: string, v: unknown) => {
  OBS[k] = v;
};
/**
 * Recorded checks (no soft assertion: the accepted privacy gate forbids them; a hard failure in this serial file would
 * skip the later scenarios). The final test A9 asserts that none failed.
 */
const FAILED: string[] = [];
function check(label: string, ok: boolean): boolean {
  if (!ok) FAILED.push(label);
  return ok;
}
test.afterAll(() => {
  OBS.failed_checks = FAILED;
  const dir = path.join("test-results", "admin-auth");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${LABEL}.json`), JSON.stringify(OBS, null, 1));
});

type Staff = { email: string; userId: string; totp: Totp };
let S: Staff;
let REV = "";

/** Sign-in pages reached by the MAIN frame (path + query only). */
function signInPrompts(page: Page): string[] {
  const hits: string[] = [];
  page.on("framenavigated", (f) => {
    if (f !== page.mainFrame()) return;
    const u = new URL(f.url());
    if (u.pathname.startsWith("/connexion")) hits.push(`${u.host}${u.pathname}${u.search}`);
  });
  return hits;
}

/**
 * One browser Back / Forward step. Next's client router may take over a history traversal (soft navigation), which
 * Playwright reports as an aborted load: the step is then settled by waiting for the document and the route to rest.
 */
async function traverse(page: Page, dir: "back" | "forward"): Promise<void> {
  try {
    await (dir === "back" ? page.goBack({ waitUntil: "commit" }) : page.goForward({ waitUntil: "commit" }));
  } catch {
    /* traversal handled by the client router */
  }
  await page.waitForLoadState("domcontentloaded");
  await page.waitForTimeout(750);
}

const rel = (page: Page) => {
  const u = new URL(page.url());
  return `${u.pathname}${u.search}`;
};

async function sessionRows(userId: string): Promise<number> {
  return (await fixtureQuery<{ n: number }>("select count(*)::int as n from auth_session where user_id = $1", [userId]))[0]!.n;
}

/** The idle anchor of THIS adult's single live session, as an opaque epoch-ms string (null: no row). */
async function lastActivity(userId: string): Promise<string | null> {
  const rows = await fixtureQuery<{ t: string }>("select (extract(epoch from teka_last_activity_at) * 1000)::bigint::text as t from auth_session where user_id = $1", [userId]);
  return rows.length === 1 ? rows[0]!.t : null;
}

/** CONTROLLED CLOCK (privileged fixture, disposable DB): moves THIS adult's live session timestamps back. */
async function backdate(page: Page, userId: string, what: { idleMinutes?: number; ageMinutes?: number }): Promise<void> {
  // Next prefetches the page's links after load; each prefetch render runs the page guard, which is session activity.
  // Settle them first (as the accepted mfa.spec does), or a late prefetch would overwrite the controlled clock.
  await page.waitForLoadState("networkidle");
  // Integration fix: the 0008 session guard keeps the activity time forward-only and the authentication time immutable,
  // so a plain UPDATE was silently ignored (idle) or refused (age). Age through the accepted labelled fixture
  // (fixtureAge: superuser, this transaction only, session_replication_role = replica), as mfa.spec does, and require
  // that a row really moved.
  if (what.idleMinutes !== undefined) {
    const n = await fixtureAge("update auth_session set teka_last_activity_at = now() - make_interval(mins => $2::int) where user_id = $1", [userId, what.idleMinutes]);
    expect(n, "controlled clock: idle backdate applied").toBeGreaterThan(0);
  }
  if (what.ageMinutes !== undefined) {
    // The 8 h anchor (and created_at, as the accepted mfa.spec does) moves; expires_at is left as issued, so the 8 h
    // rejection is Teka's own check, not the library's expiry (Workstream A late spec, adopted). Activity is fresh.
    const n = await fixtureAge(
      "update auth_session set teka_authenticated_at = now() - make_interval(mins => $2::int), created_at = now() - make_interval(mins => $2::int), teka_last_activity_at = now() where user_id = $1",
      [userId, what.ageMinutes],
    );
    expect(n, "controlled clock: age backdate applied").toBeGreaterThan(0);
  }
}

/** The MFA step from wherever the sign-in form already is (keeps the page's own query: the return target). */
async function signInHere(page: Page, s: Staff): Promise<void> {
  await resetRateLimits();
  await expect(page.getByLabel("Adresse e-mail"), `sign-in form expected on ${new URL(page.url()).pathname}`).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Adresse e-mail").fill(s.email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/connexion\/deux-etapes/);
  await fillSecret(page, "#mfa-code", () => s.totp.next(), "code de connexion");
  await page.getByRole("button", { name: "Valider" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/connexion"));
}

/** An editorial page rendered for the signed-in adult (its h1 and the role list), never the sign-in form. */
async function onEditorial(page: Page, label: string): Promise<boolean> {
  const ok = !new URL(page.url()).pathname.startsWith("/connexion") && (await page.getByRole("list", { name: "Rôle de votre session" }).count()) === 1;
  check(label, ok);
  return ok;
}

liveTest("A1 · MFA sign-in, ≥ 10 distinct protected pages, reload, back / forward and concurrent navigation without any new sign-in", async ({ page, request }) => {
  const s = await staffAdult(page, request, "aa.owner", "pedagogical_admin");
  registerPrivate(s.userId);
  await dbQuery("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'editorial_owner', 'local-e2e-operator', 'admin-auth E2E (fixture)')", [s.userId]);
  const { totp } = await enrolThroughUi(page, s.email);
  await mfaLogin(page, s.email, totp);
  await expect(page).toHaveURL(/\/app\/compte$/);
  S = { ...s, totp };

  // Content to navigate: the fictional month. This file shares the editorial invocation's ONE disposable database with
  // editorial.spec.ts (which runs first, file order, workers 1, and creates the month itself): reuse its package and
  // latest revision when present; otherwise (this file alone) create and import it through the real pages.
  await page.goto("/pedagogie");
  const create = page.getByRole("button", { name: "Créer le paquet de septembre 2026 (PS et GS)" });
  if ((await create.count()) > 0) {
    await create.click();
    await expect(page).toHaveURL(new RegExp(`/pedagogie/paquet/${PKG}$`));
    await page.locator("#import-file").setInputFiles({ name: "paquet.json", mimeType: "application/json", buffer: Buffer.from(await monthFile("2026-09")) });
    await page.getByRole("button", { name: "Importer comme révision n°1" }).click();
    await expect(page).toHaveURL(/\/pedagogie\/revision\/[0-9a-f-]{36}$/);
    REV = new URL(page.url()).pathname;
  } else {
    const latest = page.locator("#mois-2026-09").getByRole("link", { name: /^Ouvrir la révision n°\d+$/ });
    REV = (await latest.getAttribute("href")) ?? "";
    note("A1_reused_existing_package", true);
  }
  expect(REV).toMatch(/^\/pedagogie\/revision\/[0-9a-f-]{36}$/);

  const prompts = signInPrompts(page);
  const visited: string[] = [];
  // In-app links first (client navigations through the proxy and the RSC page guard).
  await page.goto("/pedagogie");
  visited.push(rel(page));
  await page.getByRole("link", { name: `Ouvrir le paquet ${PKG}` }).click();
  await expect(page).toHaveURL(new RegExp(`/pedagogie/paquet/${PKG}$`));
  visited.push(rel(page));
  await page.locator(`a[href="${REV}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`${REV}$`));
  visited.push(rel(page));
  for (const l of ["PS/2026-09-03", "GS/2026-09-03"]) {
    await page.locator(`a[href$='/lecon/${l}']`).first().click();
    await expect(page).toHaveURL(new RegExp(`/lecon/${l}$`));
    await onEditorial(page, l);
    visited.push(rel(page));
    await traverse(page, "back");
  }
  await page.getByRole("link", { name: "Mon compte et sécurité" }).click();
  await expect(page).toHaveURL(/\/app\/compte/);
  visited.push(rel(page));
  // Direct openings (typed address / bookmark / new tab behaviour).
  for (const l of ["PS/2026-09-04", "GS/2026-09-04", "PS/2026-09-07", "GS/2026-09-07", "PS/2026-09-08", "GS/2026-09-08"]) {
    const res = await page.goto(`${REV}/lecon/${l}`);
    check(l, Object.is(res?.status(), 200));
    await onEditorial(page, l);
    visited.push(rel(page));
  }
  for (const p of [`/pedagogie/paquet/${PKG}`, REV, "/pedagogie"]) {
    await page.goto(p);
    await onEditorial(page, safe(p)); // the label lands in failed_checks (written to test-results): no revision id
  }
  const distinct = new Set(visited).size;
  check("distinct protected pages >= 10", distinct >= 10);

  // Reload, back and forward over the history just built.
  let historyOk = 0;
  for (let i = 0; i < 6; i++) {
    await traverse(page, "back");
    if (!new URL(page.url()).pathname.startsWith("/connexion")) historyOk++;
  }
  for (let i = 0; i < 3; i++) {
    await traverse(page, "forward");
    if (!new URL(page.url()).pathname.startsWith("/connexion")) historyOk++;
  }
  await page.reload();
  await onEditorial(page, "reload");

  // Concurrency: six tabs of the same browser profile open six pages at once, plus 24 parallel page requests.
  const ctx = page.context();
  const tabs = await Promise.all(Array.from({ length: 6 }, () => ctx.newPage()));
  const tabTargets = ["/pedagogie", `/pedagogie/paquet/${PKG}`, REV, `${REV}/lecon/PS/2026-09-10`, `${REV}/lecon/GS/2026-09-10`, `${REV}/lecon/PS/2026-09-11`];
  const tabStatus = await Promise.all(tabs.map(async (t, i) => (await t.goto(tabTargets[i]!))?.status()));
  const tabSignIn = tabs.filter((t) => new URL(t.url()).pathname.startsWith("/connexion")).length;
  await Promise.all(tabs.map((t) => t.close()));
  const burst = await Promise.all(
    Array.from({ length: 24 }, (_, i) => ctx.request.get(i % 3 === 0 ? "/pedagogie" : i % 3 === 1 ? REV : `${REV}/lecon/GS/2026-09-11`, { maxRedirects: 0 }).then((r) => r.status())),
  );
  check("tabStatus.every((x) => x === 200)", Object.is(tabStatus.every((x) => x === 200), true));
  check("tabSignIn", Object.is(tabSignIn, 0));
  check("burst.every((x) => x === 200)", Object.is(burst.every((x) => x === 200), true));
  check("prompts", JSON.stringify(prompts) === JSON.stringify([]));
  check("await sessionRows(S.userId)", Object.is(await sessionRows(S.userId), 1));
  note("A1", {
    distinct_protected_pages: distinct,
    sign_in_prompts_during_valid_session: prompts.length,
    history_steps_without_sign_in: `${historyOk}/9`,
    concurrent_tabs_status_200: tabStatus.filter((x) => x === 200).length,
    concurrent_tabs_on_sign_in: tabSignIn,
    burst_requests_200: `${burst.filter((x) => x === 200).length}/${burst.length}`,
    session_rows_after: await sessionRows(S.userId),
  });
});

liveTest("A2 · reproduction candidates: sign-in page through history with a valid session, loopback host alias, expiry reason and return", async ({ page }) => {
  // One live session only (handoff §3b: backdate ages every row, the server deletes only the one it evaluates).
  await fixtureQuery("delete from auth_session where user_id = $1", [S.userId]);
  // The adult signs in again in THIS fresh context, as after opening the browser.
  await mfaLogin(page, S.email, S.totp);
  await page.waitForURL((u) => !u.pathname.startsWith("/connexion"));
  const landing = safe(rel(page));
  await page.goto(REV);
  await onEditorial(page, "rev after sign-in");
  // Only THIS context's session remains (A1's context left an older row of the same adult).
  await page.waitForLoadState("networkidle");
  await fixtureQuery("delete from auth_session where user_id = $1 and teka_last_activity_at < (select max(teka_last_activity_at) from auth_session where user_id = $1)", [S.userId]);

  // (a) BACK through history to the sign-in pages while the session is valid.
  const backSeen: string[] = [];
  for (let i = 0; i < 3; i++) {
    await traverse(page, "back");
    backSeen.push(safe(new URL(page.url()).pathname));
    if (new URL(page.url()).pathname === "/connexion") break;
  }
  const onSignIn = new URL(page.url()).pathname === "/connexion";
  const loginFormShown = onSignIn && (await page.getByRole("button", { name: "Se connecter" }).count()) > 0;
  // Integration review: the public sign-in page performs no session lookup itself; its public shell reads the header
  // status in "public_status" mode only. Reaching it (Back, typed, or Next's RSC prefetch) never counts as staff
  // activity and never ends the session on the idle clock; a protected page opened next needs no new sign-in.
  await backdate(page, S.userId, { idleMinutes: 10 });
  const before = await lastActivity(S.userId);
  const steps: Record<string, boolean> = {};
  await page.goto("/connexion");
  await page.waitForLoadState("networkidle");
  steps.after_connexion_unchanged = (await lastActivity(S.userId)) === before;
  await page.goto("/connexion/deux-etapes");
  await page.waitForLoadState("networkidle");
  steps.after_mfa_step_unchanged = (await lastActivity(S.userId)) === before;
  const pf = await page.context().request.get("/connexion", { headers: { RSC: "1", "Next-Router-Prefetch": "1" }, maxRedirects: 0 });
  const after = await lastActivity(S.userId);
  steps.after_prefetch_unchanged = after === before;
  note("A2a_public_view_steps", { ...steps, prefetch_status: pf.status(), prefetch_location: safe(pf.headers()["location"] ?? null) });
  check("public sign-in view / prefetch is not a staff activity touch", before !== null && before === after);
  await page.goto(REV);
  const forwardOk = await onEditorial(page, "protected page after the public sign-in view, same valid session");
  note("A2a_history_back_to_sign_in", { landing_after_sign_in: landing, back_path: backSeen, login_form_shown: loginFormShown, sign_in_prefetch_status: pf.status(), activity_unchanged_by_public_view: before === after, protected_page_next_without_sign_in: forwardOk, session_rows: await sessionRows(S.userId) });

  // (b) The SAME app opened under the loopback alias host (cookies are per host name, not port).
  const alias = new URL(BASE);
  alias.hostname = alias.hostname === "localhost" ? "127.0.0.1" : "localhost";
  // The fixture server listens on the APP_ORIGIN host name only, so the alias is exercised at HTTP level: the request
  // the browser sends on the alias host (its Host header, and NO cookie: host-only cookies are invisible there).
  // 303 = sent to the sign-in form; 307 = sent to the same page on APP_ORIGIN (where the valid session lives).
  const aliasHost = { host: alias.host };
  const aliasPage = await http("GET", `/pedagogie/paquet/${PKG}`, { headers: aliasHost });
  const aliasFamily = await http("GET", "/app/compte", { headers: aliasHost });
  const aliasSignIn = await http("GET", "/connexion", { headers: aliasHost });
  const appHostAnon = await http("GET", `/pedagogie/paquet/${PKG}`);
  check("alias host: editorial page sent to APP_ORIGIN (307)", aliasPage.status === 307);
  check("alias host: family page sent to APP_ORIGIN (307)", aliasFamily.status === 307);
  check("alias host: /connexion untouched (healthcheck path)", aliasSignIn.status === 200);
  check("APP_ORIGIN host without cookie still goes to sign-in (303)", appHostAnon.status === 303);
  note("A2b_loopback_alias", { alias_editorial_status: aliasPage.status, alias_family_status: aliasFamily.status, alias_connexion_status: aliasSignIn.status, app_host_anonymous_status: appHostAnon.status });

  // (c) Genuine 30 min idle expiry while reading, then the next page: French reason, sign-in, return there.
  await page.goto(REV);
  const rowsBefore = await sessionRows(S.userId);
  await backdate(page, S.userId, { idleMinutes: 31 });
  // A public sign-in view of the now idle-expired session ("public_status" header read only): the row is neither
  // revived nor touched (the library expires_at is still in the future, so no library cleanup applies here).
  const expiredAnchor = await lastActivity(S.userId);
  await page.goto("/connexion");
  check("public view leaves the expired row untouched (no resurrection)", expiredAnchor !== null && (await lastActivity(S.userId)) === expiredAnchor);
  const target = `${REV}/lecon/PS/2026-09-14`;
  const res = await page.goto(target);
  const expiredUrl = new URL(page.url());
  const expiredReason = (await page.getByText("Votre session a expiré").count()) > 0;
  const generic = (await page.getByText("Connectez-vous pour accéder à cet espace.").count()) > 0;
  const rowsAfterExpiry = await sessionRows(S.userId);
  const c: Record<string, unknown> = {
    rows_before: rowsBefore, status: res?.status() ?? null, landed_path: safe(expiredUrl.pathname), etat: expiredUrl.searchParams.get("etat"),
    retour_present: expiredUrl.searchParams.has("retour"), french_expiry_reason_shown: expiredReason, generic_notice_shown: generic, session_rows_after_expiry: rowsAfterExpiry,
  };
  note("A2c_idle_expiry_then_return", c);
  check("expiry: on the sign-in page", expiredUrl.pathname === "/connexion");
  check("expiry: etat session-expiree", expiredUrl.searchParams.get("etat") === "session-expiree");
  check("expiry: French reason shown", expiredReason);
  check("expiry: the expired session row is deleted", rowsAfterExpiry === 0);
  if (expiredUrl.pathname !== "/connexion") await page.goto("/connexion");
  await signInHere(page, S);
  const returnedTo = rel(page);
  c.landed_after_sign_in = safe(returnedTo);
  c.returned_to_interrupted_page = returnedTo === target;
  check("returned to the interrupted page", returnedTo === target);
});

liveTest("A3 · policy boundaries stay enforced: 29/31 min idle, 8 h absolute, logout, revocation, bad cookies, role revocation, unsafe return targets", async ({ page, browser }) => {
  await fixtureQuery("delete from auth_session where user_id = $1", [S.userId]); // one live session only (§3b)
  await mfaLogin(page, S.email, S.totp);
  await page.waitForURL((u) => !u.pathname.startsWith("/connexion"));
  const r: Record<string, unknown> = {};

  // 29 min idle: still valid (and the request is genuine activity, so the idle clock restarts).
  await backdate(page, S.userId,{ idleMinutes: 29 });
  await page.goto(REV);
  r.idle_29_valid = await onEditorial(page, "29 min");
  // 31 min idle: rejected, row deleted.
  await backdate(page, S.userId,{ idleMinutes: 31 });
  await page.goto("/pedagogie");
  r.idle_31_rejected = new URL(page.url()).pathname === "/connexion";
  r.idle_31_rows = await sessionRows(S.userId);
  check("r.idle_31_rejected", Object.is(r.idle_31_rejected, true));
  check("r.idle_31_rows", Object.is(r.idle_31_rows, 0));

  // 8 h absolute: 7 h 59 valid, 8 h 01 rejected even right after activity.
  await signInHere(page, S);
  await backdate(page, S.userId,{ ageMinutes: 7 * 60 + 59 });
  await page.goto(REV);
  r.age_7h59_valid = await onEditorial(page, "7h59");
  await backdate(page, S.userId,{ ageMinutes: 8 * 60 + 1 });
  await page.goto(REV);
  r.age_8h01_rejected = new URL(page.url()).pathname === "/connexion";
  r.age_8h01_rows = await sessionRows(S.userId);
  check("r.age_8h01_rejected", Object.is(r.age_8h01_rejected, true));
  check("r.age_8h01_rows", Object.is(r.age_8h01_rows, 0));

  // Explicit logout.
  await signInHere(page, S);
  await page.goto("/pedagogie");
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion\?etat=deconnecte/);
  await page.goto(REV);
  r.after_logout_rejected = new URL(page.url()).pathname === "/connexion";
  r.after_logout_rows = await sessionRows(S.userId);
  check("r.after_logout_rejected", Object.is(r.after_logout_rejected, true));

  // Server-side revocation of the live session row.
  await page.goto("/connexion");
  await signInHere(page, S);
  await fixtureQuery("delete from auth_session where user_id = $1", [S.userId]);
  await page.goto(REV);
  r.after_revocation_rejected = new URL(page.url()).pathname === "/connexion";
  check("r.after_revocation_rejected", Object.is(r.after_revocation_rejected, true));

  // Invalid and absent cookies (separate guarded context).
  const other = await guardedPage(browser);
  await other.context().addCookies([{ name: "teka3e.session_token", value: "invalide.invalide", url: BASE }]);
  await other.goto(REV);
  r.invalid_cookie_rejected = new URL(other.url()).pathname === "/connexion";
  await other.context().clearCookies();
  await other.goto("/pedagogie");
  r.absent_cookie_rejected = new URL(other.url()).pathname === "/connexion";
  check("r.invalid_cookie_rejected", Object.is(r.invalid_cookie_rejected, true));
  check("r.absent_cookie_rejected", Object.is(r.absent_cookie_rejected, true));

  await other.context().close();

  // Unsafe return targets (and any query string) are never carried: the REAL password step navigates to the MFA step
  // URL it computed, read here before any code (fresh context, no session; the challenge simply lapses).
  const anon = await guardedPage(browser);
  const unsafe = [
    "//exemple.test/x", "https://exemple.test/", "/\\exemple.test", "/api/v1/me", "/connexion", "javascript:alert(1)", "/pedagogie/../api/v1/me",
    "/pedagogie/%2e%2e/api", `${REV}?etat=deconnecte`, "/pedagogie?retour=%2F%2Fexemple.test",
  ];
  const carried: string[] = [];
  const mfaStep = async (retour: string): Promise<string> => {
    await resetRateLimits();
    await anon.goto(`/connexion?retour=${encodeURIComponent(retour)}`);
    await anon.getByLabel("Adresse e-mail").fill(S.email);
    await anon.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
    await anon.getByRole("button", { name: "Se connecter" }).click();
    await anon.waitForURL(/\/connexion\/deux-etapes/);
    return rel(anon);
  };
  for (const u of unsafe) carried.push(await mfaStep(u));
  const allDropped = carried.every((h) => h === "/connexion/deux-etapes");
  r.unsafe_return_targets = { tried: unsafe.length, mfa_step_urls: [...new Set(carried.map(safe))], all_dropped: allDropped };
  check("unsafe return targets and queries dropped", allDropped);
  // A safe editorial PATH is carried, encoded, to the MFA step.
  r.safe_return_carried = (await mfaStep(`${REV}/lecon/GS/2026-09-14`)) === `/connexion/deux-etapes?retour=${encodeURIComponent(`${REV}/lecon/GS/2026-09-14`)}`;
  check("r.safe_return_carried", Object.is(r.safe_return_carried, true));
  await anon.context().close();
  await page.goto("/connexion");
  await signInHere(page, S);

  // Role revocation during an active session: the accepted 0008 security-epoch trigger deletes EVERY session of the
  // adult (stricter than closing the area), so the next page is the sign-in form and nothing editorial is shown.
  await page.goto("/pedagogie");
  await onEditorial(page, "before role revocation");
  await dbQuery("update staff_role_grant set revoked_at = now(), revoked_by_operator = 'local-e2e-operator', revoke_reason = 'admin-auth E2E' where user_id = $1 and revoked_at is null", [S.userId]);
  r.role_revoked_rows = await sessionRows(S.userId);
  await page.goto("/pedagogie");
  r.role_revoked_on_sign_in = new URL(page.url()).pathname === "/connexion";
  r.role_revoked_no_editorial_view = (await page.getByRole("heading", { name: "Paquets mensuels" }).count()) === 0;
  check("role revocation: every session deleted", r.role_revoked_rows === 0);
  check("role revocation: sent to sign-in", r.role_revoked_on_sign_in === true);
  check("r.role_revoked_no_editorial_view", Object.is(r.role_revoked_no_editorial_view, true));
  note("A3_policy", r);
});

liveTest("A9 · verdict: every recorded check passed", () => {
  expect(FAILED).toEqual([]);
  return Promise.resolve();
});
