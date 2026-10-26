/**
 * E2E helpers: real Mailpit inbox (HTTP API on the compose network), disposable-database
 * maintenance (rate-limit windows only), and fictional test identities.
 */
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
        return found;
      },
      { timeout: 20_000, intervals: [250, 500, 1000] },
    )
    .not.toBeNull();
  return found!;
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
  await page.locator("label.choice", { hasText: "J’ai lu le projet de politique" }).click();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
}

export async function login(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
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
