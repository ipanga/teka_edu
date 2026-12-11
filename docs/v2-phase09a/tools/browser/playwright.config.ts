/** Phase 09-A app stream: the canonical pilot rig journey in three engines (LOCAL ONLY; see run-browser.sh). */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "pilot-browser.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["json", { outputFile: `${process.env.RIG_OUT ?? "."}/playwright-report.json` }]],
  outputDir: `${process.env.RIG_OUT ?? "."}/pw-output`,
  use: { baseURL: process.env.RIG_BASE, locale: "fr-FR", timezoneId: "Africa/Kinshasa", actionTimeout: 30_000, navigationTimeout: 45_000, trace: "off", video: "off", screenshot: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } } },
    // Playwright's bundled Firefox (build 1555) exits at launch on this macOS (« Could not find profile folder »); the
    // INSTALLED stock Firefox is driven over WebDriver BiDi instead (channel moz-firefox, /Applications/Firefox.app).
    { name: "firefox", use: { ...devices["Desktop Firefox"], channel: "moz-firefox", viewport: { width: 1280, height: 800 } } },
  ],
});
