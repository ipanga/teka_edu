import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3101";

/**
 * Phase 3D.3 SEPARATE editorial E2E invocation (`npm run test:e2e:editorial`, scripts/e2e/run.ts
 * --editorial): the SAME production standalone build and the same redacting runner as the
 * default suite, but its OWN disposable teka_e2e_* database, its OWN server (port 3101) started
 * with the explicit editorial fixture mode (TEKA_EDITORIAL_FEATURE=fixture, TEKA_ENV test), and
 * its OWN report / artifact names, so neither invocation overwrites the other's proof. The default
 * suite (playwright.config.ts) keeps the feature OFF and its closed /pedagogie regression.
 */
export default defineConfig({
  testDir: "tests/e2e-editorial",
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-editorial-results.json" }]],
  outputDir: "test-results/editorial-artifacts",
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
      PORT: "3101",
      HOSTNAME: "localhost",
      TEKA_ENV: "test",
      // The explicit editorial fixture mode: accepted by src/server/editorial/config.ts ONLY with
      // TEKA_ENV test / ci and the strictly disposable database below.
      TEKA_EDITORIAL_FEATURE: "fixture",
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
