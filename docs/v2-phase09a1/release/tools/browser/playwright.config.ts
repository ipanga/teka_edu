/** Phase 09-A.2 RELEASE stream: gated pilot rehearsal journey (LOCAL ONLY; see ../rehearse.sh). Chromium + WebKit. */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "rehearsal.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["json", { outputFile: `${process.env.RIG_OUT ?? "."}/playwright-${process.env.RIG_PHASE ?? "x"}-${process.env.RIG_PROJECT ?? "x"}.json` }]],
  outputDir: `${process.env.RIG_OUT ?? "."}/pw-output-${process.env.RIG_PHASE ?? "x"}-${process.env.RIG_PROJECT ?? "x"}`,
  use: { baseURL: process.env.RIG_BASE, locale: "fr-FR", timezoneId: "Africa/Kinshasa", actionTimeout: 30_000, navigationTimeout: 45_000, trace: "off", video: "off", screenshot: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } } },
  ],
});
