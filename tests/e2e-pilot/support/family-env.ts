/**
 * TEKA-V2-P07D: browser context and sign-in shared by the family suite specs (family-regression, family-resume-corrected,
 * family-sound-recovery), moved unchanged from family-regression.spec.ts (07-B.1). Config:
 * playwright.family-regression.config.ts.
 */
import { readFileSync } from "node:fs";
import { test, type Browser, type BrowserContext, type Page } from "@playwright/test";

export type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/** A fresh context on `origin` (only loopback requests leave it) and its page; page errors are collected. */
export async function context(browser: Browser, origin: string, state?: StorageState): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ baseURL: origin, storageState: state, locale: "fr-FR", timezoneId: "Africa/Kinshasa", serviceWorkers: "block" });
  // Nothing leaves the local apps.
  // A request the page cancelled meanwhile (e.g. a media element reloading its source) may already be handled: ignored.
  await ctx.route("**/*", (r) => (new URL(r.request().url()).hostname.match(/^(localhost|127\.0\.0\.1)$/) ? r.continue() : r.abort()).catch((e: unknown) => {
    if (!String(e).includes("already handled")) throw e;
  }));
  const page = await ctx.newPage();
  const errors: string[] = [];
  // WebKit raises a page error for every Next.js RSC prefetch that a navigation cancels (« Fetch API cannot load
  // <same-origin url>?_rsc=… due to access control checks. », split by WebKit between name and message). It is a
  // cancelled background fetch, not an application error (diagnosed 2026-12-08, 07-B.1): exactly that pattern on this
  // origin is set aside and counted; every other page error still fails the test.
  const host = new URL(origin).host.replace(/[.]/g, "\\.");
  const prefetchUrl = new RegExp(`^/{0,2}${host}/[^ ]*[?&]_rsc=[^ ]* due to access control checks\\.$`);
  page.on("pageerror", (e) => {
    if (/^Fetch API cannot load https?$/.test(e.name) && prefetchUrl.test(e.message)) {
      test.info().annotations.push({ type: "webkit cancelled prefetch", description: e.message.slice(0, 160) });
      return;
    }
    errors.push(`pageerror ${e.name}: ${e.message.slice(0, 200)}`);
  });
  return { ctx, page, errors };
}

/** The app allows 5 sign-ins per minute and client address (auth.ts « /sign-in/email »: window 60, max 5). The suite
 * signs in more often than that, so a refused attempt waits out the window and tries again (the limit is respected,
 * never reset or raised from the test). */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    await page.goto("/connexion");
    await page.getByLabel(/adresse e-mail/i).fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole("button", { name: /se connecter/i }).last().click();
    try {
      await page.waitForURL((u) => u.pathname.startsWith("/app") || u.pathname.startsWith("/bienvenue") || u.pathname.startsWith("/invitation"), { timeout: 15_000 });
      return;
    } catch (e) {
      if (attempt >= 2) throw e;
      test.info().annotations.push({ type: "sign-in rate limit", description: `attempt ${attempt + 1} not accepted; waiting out the 60 s window` });
      await page.waitForTimeout(62_000);
    }
  }
}

/* ------------------------------------------------------------------ fixture (TEKA_QA_FIXTURE, run-e2e.sh) */

export type Grade = "PS" | "MS" | "GS";
export type Kid = { id: string; grade: Grade; name: string };
export type FamilyFixture = { email: string; password: string; householdId: string; children: Kid[]; other: { householdId: string; childId: string; name: string } };

/** The private fixture file written by run-e2e.sh (validated by the config: absolute, outside the repo, chmod 600). */
export function familyFixture(): FamilyFixture {
  return JSON.parse(readFileSync(process.env.TEKA_QA_FIXTURE!, "utf8")) as FamilyFixture;
}
