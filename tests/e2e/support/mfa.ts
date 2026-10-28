/**
 * Phase 3B.3 E2E helpers for live MFA material. Import "./secrets" FIRST in every spec that
 * uses this module (it installs the worker-side redaction) and take `test`/`liveTest` from
 * "./live": every key, QR, recovery code and bearer cookie reaching the browser is
 * REGISTERED by the guard BEFORE delivery, and every helper here refuses an unguarded
 * context. Values are only ever compared as booleans (noRegisteredSecret, sameValue).
 *
 * Fixtures: fictional staff adults through the operator command (superadmin) or a labelled
 * migrator insert (the other roles, which no 3B command grants), operator authorisation of
 * a factor replacement through the reviewed command, all on the DISPOSABLE e2e database.
 */
import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { authorizeMfaReplacement } from "../../../scripts/operator/authorize-mfa-lib";
import { provisionStaff } from "../../../scripts/operator/provision-lib";
import { currentTotpSlot, totpCodeAt } from "../../../src/server/mfa/totp";
import { dbQuery, fictionalEmail, fixtureHoldLock, fixtureQuery, fixtureTransaction, linkFromInbox, login, register, resetRateLimits } from "../support";
import { assertGuarded, base32ToSecret, guardOf, registerCookieValue, registerManualKey } from "./live";
import { registerSecret, secretStep } from "./secrets";

export { http } from "./live";

export const SESSION_COOKIE = "teka3d.session_token";
export const MFA_COOKIE = "teka3d.mfa";

function migratorUrl(): string {
  const url = process.env.E2E_MIGRATOR_URL;
  if (!url || !/\/teka_e2e_[a-z0-9]{6,}$/.test(url)) throw new Error("E2E_MIGRATOR_URL must target a disposable teka_e2e_ database");
  return url;
}

/** Every cookie of the context, registered BEFORE the caller can use or assert on it. */
export async function registeredCookies(context: BrowserContext): Promise<{ name: string; value: string; path: string }[]> {
  const all = await context.cookies();
  for (const c of all) registerCookieValue(c.value);
  return all.map((c) => ({ name: c.name, value: c.value, path: c.path }));
}

/** The session cookie as a Cookie header ("" when absent), registered. */
export async function sessionCookieHeader(context: BrowserContext): Promise<string> {
  const c = (await registeredCookies(context)).find((x) => x.name === SESSION_COOKIE);
  return c ? `${SESSION_COOKIE}=${c.value}` : "";
}

export async function hasCookie(context: BrowserContext, name: string): Promise<boolean> {
  return (await registeredCookies(context)).some((c) => c.name === name && c.value !== "");
}

export type StaffRole = "superadmin" | "pedagogical_admin" | "editorial_owner";

/** A verified fictional adult holding a global role (no session left; enrolment due). */
export async function staffAdult(page: Page, request: APIRequestContext, label: string, role: StaffRole = "superadmin"): Promise<{ email: string; userId: string }> {
  assertGuarded(page);
  await resetRateLimits();
  const email = fictionalEmail(label);
  await register(page, email);
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  const [u] = await dbQuery<{ id: string }>("select id from auth_user where email = $1", [email]);
  if (!u) throw new Error("adult not created");
  if (role === "superadmin") {
    await provisionStaff({ migratorUrl: migratorUrl(), email, role, reason: "Phase 3B.3 E2E", operator: "local-e2e-operator", execute: true, confirm: email });
  } else {
    // LABELLED MIGRATOR FIXTURE: Phase 3B has no command granting these roles.
    await dbQuery("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, $2, 'local-e2e-operator', 'Phase 3B.3 E2E (fixture)')", [u.id, role]);
  }
  return { email, userId: u.id };
}

/** LABELLED MIGRATOR FIXTURE: removes the adult's grants (a FORMER staff member keeps the factor). */
export async function revokeGrants(userId: string): Promise<void> {
  await dbQuery("update staff_role_grant set revoked_at = now(), revoked_by_operator = 'local-e2e-operator', revoke_reason = 'Phase 3B.3 E2E' where user_id = $1 and revoked_at is null", [userId]);
}

/** The reviewed operator command (after an out-of-band identity check, simulated here). */
export async function operatorAuthorizesReplacement(email: string): Promise<void> {
  const r = await authorizeMfaReplacement({ migratorUrl: migratorUrl(), email, reason: "Phase 3B.3 E2E lost factor", operator: "local-e2e-operator", execute: true, confirm: email, hours: 1 });
  if (r.status !== "authorized") throw new Error("authorisation not created");
}

/**
 * Codes of a factor in REAL time. The server accepts slots s-1..s+1 and each accepted slot
 * must be above the last one claimed for the ACCOUNT (the maximum carries over a factor
 * replacement: `carryOver` BEFORE the new factor's first code). `next()` picks the lowest
 * usable slot and waits (at most one 30 s period) when it is still in the future.
 */
export class Totp {
  private last = Number.NEGATIVE_INFINITY;
  constructor(readonly secret: string) {}

  /**
   * A code that is certainly refused: from a slot far in the past, and different from the
   * codes of every slot the server could accept around now (s-2..s+3, a 6-digit collision
   * is possible), retried with an older slot otherwise.
   */
  async wrong(): Promise<string> {
    const now = currentTotpSlot();
    const near = new Set<string>();
    for (let s = now - 2; s <= now + 3; s++) near.add(await totpCodeAt(this.secret, s));
    for (let back = 20; back < 200; back++) {
      const c = await totpCodeAt(this.secret, now - back);
      if (!near.has(c)) return registerSecret(c);
    }
    throw new Error("no refused code found");
  }

  /** The code of the slot used last (replay). */
  async replay(): Promise<string> {
    return registerSecret(await totpCodeAt(this.secret, this.last));
  }

  /** The account-global counter: a new factor's codes must be above the old factor's last slot. */
  carryOver(previous: Totp): void {
    this.last = Math.max(this.last, previous.last);
  }

  async next(): Promise<string> {
    const slot = Math.max(this.last + 1, currentTotpSlot());
    // Wait until the slot is acceptable (the server takes up to the current one + 1).
    while (slot > currentTotpSlot() + 1) {
      await new Promise((r) => setTimeout(r, 500));
    }
    this.last = slot;
    return registerSecret(await totpCodeAt(this.secret, slot));
  }
}

/**
 * Reads the shown manual key (already registered by the guard before delivery; registered
 * again here as a defence) and returns a code generator. `previous`: the factor being
 * replaced, whose last slot the new factor's FIRST code must exceed.
 */
export async function readSetupKey(page: Page, previous?: Totp): Promise<Totp> {
  assertGuarded(page);
  return secretStep("lire la clé affichée", async () => {
    const shown = ((await page.locator("#mfa-manual-key").textContent()) ?? "").trim();
    registerManualKey(shown.replace(/\s+/g, ""));
    const totp = new Totp(registerSecret(base32ToSecret(shown)));
    if (previous) totp.carryOver(previous);
    return totp;
  });
}

/** Reads the one-time recovery codes shown (already registered by the guard). */
export async function readRecoveryCodes(page: Page): Promise<string[]> {
  assertGuarded(page);
  return secretStep("lire les codes de récupération", async () => {
    const codes = (await page.locator(".code-list li").allTextContents()).map((c) => c.trim());
    for (const c of codes) registerSecret(c);
    return codes;
  });
}

/** Registers, then types a secret (a value or a producer), inside one named secret step. */
export async function fillSecret(page: Page, selector: string, value: string | (() => Promise<string>), title: string): Promise<void> {
  assertGuarded(page);
  await secretStep(title, async () => {
    const v = typeof value === "string" ? value : await value();
    registerSecret(v);
    await page.locator(selector).fill(v);
  });
}

/**
 * Complete enrolment through the real pages (password -> challenge -> key -> FIRST code ->
 * one-time codes acknowledged) ending on the sign-in page with no session.
 */
export async function enrolThroughUi(page: Page, email: string): Promise<{ totp: Totp; codes: string[] }> {
  assertGuarded(page);
  await resetRateLimits();
  await login(page, email);
  await expect(page).toHaveURL(/\/connexion\/deux-etapes$/);
  await expect(page.getByRole("heading", { level: 1, name: "Activer la vérification en deux étapes" })).toBeVisible();
  await page.getByRole("button", { name: "Afficher la clé de configuration" }).click();
  // The key was registered by the guard before the page received it.
  await secretStep("clé affichée", () => expect(page.locator("#mfa-manual-key")).toBeVisible());
  const totp = await readSetupKey(page);
  await fillSecret(page, "#mfa-first", () => totp.next(), "premier code");
  await page.getByRole("button", { name: "Vérifier et activer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vérification en deux étapes activée" })).toBeVisible();
  const codes = await readRecoveryCodes(page);
  await page.locator("label.choice", { hasText: "J’ai conservé ces codes en lieu sûr" }).click();
  await page.getByRole("button", { name: "Terminer et me reconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion\?etat=deux-etapes-activee/);
  return { totp, codes };
}

/** Password then a fresh code; ends wherever the flow navigates. */
export async function mfaLogin(page: Page, email: string, totp: Totp, password?: string): Promise<void> {
  assertGuarded(page);
  await resetRateLimits();
  await login(page, email, password);
  await expect(page).toHaveURL(/\/connexion\/deux-etapes/);
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
  await fillSecret(page, "#mfa-code", () => totp.next(), "code de connexion");
  await page.getByRole("button", { name: "Valider" }).click();
}

/**
 * Real lost-answer injection for the NEXT request of `path` in this page's context,
 * through the context guard (registration before anything reaches the browser). See
 * `PlanMode` in ./live.
 */
export function loseAnswer(page: Page, path: string, mode: "after-abort" | "after-garble" | "before") {
  return guardOf(page.context()).plan(path, mode);
}

/**
 * Lost answer BEFORE commit: the adult's row is locked (privileged fixture on the
 * disposable database), the browser request is delivered to the real server, which waits
 * on that lock; once the wait is OBSERVED the browser's connection is reset. `release()`
 * lets the server request continue (it may then commit) and `server` gives its status.
 */
export async function holdBeforeCommit(page: Page, path: string, userId: string) {
  const lock = await fixtureHoldLock("select 1 from auth_user where id = $1 for update", [userId]);
  const plan = guardOf(page.context()).plan(path, "held", { whenPending: () => waitForLockWait() });
  return {
    server: plan.server,
    fetched: plan.fetched,
    release: () => lock.release(),
  };
}

/** Waits until a server request is observed waiting on a row lock (privileged read). */
async function waitForLockWait(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const [r] = await fixtureQuery<{ n: number }>("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and usename = 'teka_app'");
    if ((r?.n ?? 0) > 0) return;
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error("the server request was not observed waiting on the held lock");
}

/**
 * A response kept from the browser until `release()` (it is fetched and registered at
 * once): to deliver an answer AFTER the page was hidden or shown again.
 */
export function lateAnswer(page: Page, path: string) {
  return guardOf(page.context()).plan(path, "late");
}

/**
 * PRIVILEGED E2E FIXTURE (controlled clock): ages the adult's rows on the DISPOSABLE
 * database (superuser, this transaction only, guard triggers bypassed for the shift).
 */
export async function fixtureAge(statement: string, params: unknown[]): Promise<number> {
  return fixtureTransaction(async (q) => {
    await q("set local session_replication_role = replica");
    return (await q(statement, params)).rowCount ?? 0;
  });
}
