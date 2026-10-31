import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3102";

/**
 * Phase 3E SEPARATE canonical-REHEARSAL E2E invocation (`npm run test:e2e:rehearsal`,
 * scripts/e2e/run.ts --rehearsal): the SAME production standalone build and redacting runner as
 * the default and editorial suites, but its OWN disposable teka_e2e_* database, SEALED
 * canonical_rehearsal by the runner BEFORE any account exists (migration 0022), its OWN server
 * (port 3102) started in the explicit canonical_rehearsal mode (TEKA_EDITORIAL_FEATURE, TEKA_ENV
 * test), and its OWN reports, so no invocation overwrites another's proof. Canonical-shaped
 * synthetic content only, decided by SIMULATED rehearsal authorisations: never an owner acceptance.
 */
export default defineConfig({
  testDir: "tests/e2e-rehearsal",
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-rehearsal-results.json" }]],
  outputDir: "test-results/rehearsal-artifacts",
  use: {
    baseURL,
    locale: "fr-FR",
    timezoneId: "Africa/Kinshasa",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: "node .next/standalone/server.js",
    url: `${baseURL}/connexion`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      NODE_ENV: "production",
      PORT: "3102",
      HOSTNAME: "localhost",
      TEKA_ENV: "test",
      // Accepted by src/server/editorial/config.ts ONLY with TEKA_ENV test / ci and the strictly
      // disposable database below; every request also requires its SQL class canonical_rehearsal.
      TEKA_EDITORIAL_FEATURE: "canonical_rehearsal",
      APP_ORIGIN: baseURL,
      BETTER_AUTH_SECRET: process.env.E2E_AUTH_SECRET ?? "",
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
      SMTP_HOST: process.env.SMTP_HOST ?? "mailpit",
      SMTP_PORT: process.env.SMTP_PORT ?? "1025",
      MAIL_FROM: "Teka Edu (e2e) <ne-pas-repondre@teka-local.test>",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
