/**
 * E2E helpers: real Mailpit inbox (HTTP API on the compose network), disposable-database
 * maintenance (rate-limit windows only), and fictional test identities.
 */
import { registerSecret } from "./support/secrets";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import pg from "pg";

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const MAILPIT = process.env.MAILPIT_API ?? "http://mailpit:8025";
export const PASSWORD = "Une phrase locale assez longue pour les essais";

export const fictionalEmail = (label: string) => `e2e.${label}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@exemple.test`;

/** Rate-limit windows are isolated per test in the DISPOSABLE e2e database only. */
export async function resetRateLimits(): Promise<void> {
  const url = process.env.E2E_MIGRATOR_URL;
  if (!url || !/\/teka_e2e_[a-z0-9]{6,}$/.test(url)) throw new Error("E2E_MIGRATOR_URL must target a disposable teka_e2e_ database");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("delete from auth_rate_limit");
  } finally {
    await c.end();
  }
}

export async function dbQuery<T extends pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const url = process.env.E2E_MIGRATOR_URL;
  if (!url || !/\/teka_e2e_[a-z0-9]{6,}$/.test(url)) throw new Error("E2E_MIGRATOR_URL must target a disposable teka_e2e_ database");
  return query<T>(url, text, params);
}

/**
 * PRIVILEGED E2E FIXTURE (Phase 3B.1, decision D8): the local superuser on the DISPOSABLE
 * teka_e2e_* database of this run only. Under FORCE ROW LEVEL SECURITY the migrator sees
 * no household-zone row, so ground-truth reads of household data and the arrangement of
 * states no 3B.1 route can reach yet (caregiver memberships and grants, before the 3B.2
 * invitations) use this connection. Never used to decide an authorisation assertion: the
 * assertions are made over real HTTP against the real server.
 */
export async function fixtureQuery<T extends pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  return query<T>(fixtureUrl(), text, params);
}

/** PRIVILEGED E2E FIXTURE URL (Phase 3C.4 learning fixtures: fictional lessons, fixed clock) of this run's disposable database. */
export function e2eFixtureUrl(): string {
  return fixtureUrl();
}

function fixtureUrl(): string {
  const migrator = process.env.E2E_MIGRATOR_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  const db = migrator?.match(/\/(teka_e2e_[a-z0-9]{6,})$/)?.[1];
  if (!db || !admin) throw new Error("the e2e fixture needs a disposable teka_e2e_ database and the local admin URL");
  const u = new URL(admin);
  if (u.pathname !== "/postgres") throw new Error("unexpected admin URL");
  u.pathname = `/${db}`;
  return u.toString();
}

/**
 * PRIVILEGED E2E FIXTURE: holds a row lock in an open transaction on the disposable
 * database (concurrency regressions), until `release` commits it.
 */
export async function fixtureHoldLock(statement: string, params: unknown[]): Promise<{ release: () => Promise<void> }> {
  const c = new pg.Client({ connectionString: fixtureUrl() });
  await c.connect();
  await c.query("begin");
  const r = await c.query(statement, params);
  if (r.rowCount !== 1) {
    await c.end();
    throw new Error("the fixture lock matched no row");
  }
  return {
    release: async () => {
      await c.query("commit");
      await c.end();
    },
  };
}

/** PRIVILEGED E2E FIXTURE: one superuser transaction on the disposable database (committed). */
export async function fixtureTransaction<T>(run: (q: (text: string, params?: unknown[]) => Promise<pg.QueryResult>) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: fixtureUrl() });
  await c.connect();
  try {
    await c.query("begin");
    const out = await run((text, params = []) => c.query(text, params));
    await c.query("commit");
    return out;
  } finally {
    await c.end();
  }
}

/** PRIVILEGED E2E FIXTURE: an active caregiver membership + grants (pre-3B.2). */
export async function fixtureCaregiverGrant(email: string, householdId: string, grants: { childId: string; permission: "read" | "record" }[]): Promise<void> {
  const [u] = await fixtureQuery<{ id: string }>("select id from auth_user where email = $1", [email]);
  const [owner] = await fixtureQuery<{ user_id: string }>("select user_id from household_membership where household_id = $1 and role = 'owner'", [householdId]);
  const [m] = await fixtureQuery<{ id: string }>("insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver') returning id", [householdId, u!.id]);
  for (const g of grants) {
    await fixtureQuery("insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, $4, $5)", [householdId, m!.id, g.childId, g.permission, owner!.user_id]);
  }
}

async function query<T extends pg.QueryResultRow>(url: string, text: string, params: unknown[]): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query<T>(text, params)).rows;
  } finally {
    await c.end();
  }
}

type MailpitSummary = { ID: string; Subject: string; Created: string };

/** Waits for the newest message to `to` with a subject containing `subject`, returns its first app link. */
export async function linkFromInbox(request: APIRequestContext, to: string, subject: string, after = 0): Promise<string> {
  let found: string | null = null;
  await expect
    .poll(
      async () => {
        const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=20`);
        const body = (await res.json()) as { messages: MailpitSummary[] };
        const msg = body.messages
          .filter((m) => m.Subject.includes(subject) && new Date(m.Created).getTime() >= after)
          .sort((a, b) => b.Created.localeCompare(a.Created))[0];
        if (!msg) return null;
        const full = (await (await request.get(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
        found = full.Text.match(new RegExp(`${BASE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/api/v1/auth/[^\\s]+`))?.[0] ?? null;
        if (found) registerMailLink(found);
        return found !== null;
      },
      { timeout: 20_000, intervals: [250, 500, 1000] },
    )
    .toBe(true);
  return found!;
}

/**
 * A mailed link and its bearer parts (token query value, fragment value), registered with
 * the private registry BEFORE any navigation or assertion can expose them.
 */
export function registerMailLink(link: string): void {
  registerSecret(link);
  const u = new URL(link);
  for (const [k, v] of u.searchParams) if (/token|jeton/i.test(k) && v.length >= 6) registerSecret(v);
  const path = /\/(?:reset-password|verify-email)\/([^/?#]{6,})/.exec(u.pathname)?.[1];
  if (path) registerSecret(path);
  const frag = u.hash.replace(/^#/, "");
  if (frag.length >= 6) registerSecret(frag);
  const eq = frag.indexOf("=");
  if (eq >= 0 && frag.length - eq - 1 >= 6) registerSecret(frag.slice(eq + 1));
}

/**
 * Phase 3B.2: the newest invitation e-mail to `to` in the real Mailpit inbox, after
 * `after` (ms). Returns the link (token in its fragment - kept in test memory only, never
 * printed or put in an assertion message) and the message text/html for leak checks.
 */
export async function invitationMail(request: APIRequestContext, to: string, after = 0): Promise<{ link: string; text: string; html: string; subject: string }> {
  let found: { link: string; text: string; html: string; subject: string } | null = null;
  const pattern = new RegExp(`${BASE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/invitation/ouvrir#jeton=[A-Za-z0-9_-]{43}`);
  await expect
    .poll(
      async () => {
        const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=20`);
        const body = (await res.json()) as { messages: MailpitSummary[] };
        const msg = body.messages
          .filter((m) => m.Subject.includes("Invitation") && new Date(m.Created).getTime() >= after)
          .sort((a, b) => b.Created.localeCompare(a.Created))[0];
        if (!msg) return false;
        const full = (await (await request.get(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { Text: string; HTML: string; Subject: string };
        const link = pattern.exec(full.Text)?.[0];
        if (!link) return false;
        // Registered BEFORE the caller can navigate to it or assert anything (B3-E2E).
        registerMailLink(link);
        found = { link, text: full.Text, html: full.HTML, subject: full.Subject };
        return true;
      },
      { timeout: 20_000, intervals: [250, 500, 1000] },
    )
    .toBe(true);
  return found!;
}

/** PRIVILEGED E2E FIXTURE (controlled clock): moves an invitation 8 days into the past. */
export async function fixtureAgeInvitation(id: string): Promise<void> {
  const c = new pg.Client({ connectionString: fixtureUrl() });
  await c.connect();
  try {
    await c.query("begin");
    // Superuser-only, this transaction only: the immutability guard would refuse the shift.
    await c.query("set local session_replication_role = replica");
    const r = await c.query("update household_invitation set created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days' where id = $1", [id]);
    if (r.rowCount !== 1) throw new Error("no such invitation");
    await c.query("commit");
  } finally {
    await c.end();
  }
}

export async function countInbox(request: APIRequestContext, to: string): Promise<number> {
  const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=50`);
  return ((await res.json()) as { messages_count: number }).messages_count;
}

export async function register(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto("/inscription");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.locator("label.choice", { hasText: "Je suis un adulte" }).click();
  await page.locator("label.choice", { hasText: "J’ai lu la politique de confidentialité" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
}

export async function login(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
}

/** A verified adult WITHOUT a household (signed in, on /bienvenue). */
export async function verifiedAdult(page: Page, request: APIRequestContext, label: string): Promise<string> {
  const email = fictionalEmail(label);
  await register(page, email);
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  await login(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);
  return email;
}

/** Adds a child through the real form; returns the new child id (from the success link). */
export async function addChild(page: Page, name: string, level: "Petite Section" | "Grande Section", startDate?: string): Promise<string> {
  await page.goto("/app/enfants/ajouter");
  await page.getByLabel("Prénom d’usage ou surnom").fill(name);
  await page.locator("label.choice", { hasText: level }).click();
  if (startDate) await page.getByLabel("Date de début avec Teka (facultatif)").fill(startDate);
  await page.getByRole("button", { name: "Créer le profil" }).click();
  await expect(page.getByRole("heading", { name: `Profil de ${name} créé` })).toBeFocused();
  const href = await page.getByRole("link", { name: "Voir le profil" }).getAttribute("href");
  // Phase 3B.2 (R44): the link also names the displayed household (?foyer=<uuid>).
  const id = href?.match(/\/app\/enfants\/([0-9a-f-]{36})(\?foyer=[0-9a-f-]{36})?$/)?.[1];
  if (!id) throw new Error("no child id in the success link");
  return id;
}

/** Full real journey up to a verified, signed-in adult with a household. */
export async function adultWithHousehold(page: Page, request: APIRequestContext, label: string, householdName: string): Promise<string> {
  const email = fictionalEmail(label);
  await register(page, email);
  await page.goto(await linkFromInbox(request, email, "Confirmez"));
  await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible();
  await login(page, email);
  await expect(page).toHaveURL(/\/bienvenue$/);
  await page.getByLabel("Nom du foyer (facultatif)").fill(householdName);
  await page.getByRole("button", { name: "Créer mon foyer" }).click();
  await expect(page.getByRole("heading", { name: "Votre foyer est prêt" })).toBeVisible();
  return email;
}
