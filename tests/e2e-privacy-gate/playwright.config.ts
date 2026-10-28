/**
 * Privacy gate (Phase 3B.3, note §10.1): deliberate failures carrying random NON-SECRET
 * sentinels, run by scripts/e2e/privacy-gate.ts BEFORE any spec that handles live MFA
 * material. PRIVACY_GATE_MODE selects the spec, PRIVACY_GATE_OUT the output folder of the
 * variant. baseline/guarded: no application, database or network (page content set in
 * memory). live-guarded/live-unsafe (B3-E2E-EARLY-SECRET-ASSERTION): the live helper path
 * against the gate's own fake server (E2E_BASE_URL, started by the gate), never the app.
 * learning-guarded/learning-unsafe (Phase 3C.4): the same live path against the gate's fake
 * LEARNING server (private fictional notes, names, ids, cursor), before any live learning
 * browser spec. PRIVACY_GATE_REPORTER=github adds Playwright's GitHub annotation reporter
 * (the gate also sets GITHUB_ACTIONS=true for that run).
 * Failure-artifact defaults mirror the project config (screenshot only on failure, trace
 * and video off); the guarded specs turn every media off themselves, as MFA specs do.
 */
import { defineConfig, type ReporterDescription } from "@playwright/test";

const MODES = ["baseline", "guarded", "live-guarded", "live-unsafe", "learning-guarded", "learning-unsafe"] as const;
const mode = MODES.find((m) => m === process.env.PRIVACY_GATE_MODE) ?? "baseline";
const out = process.env.PRIVACY_GATE_OUT ?? "test-results/privacy-gate/unnamed";
const live = mode.startsWith("live-") || mode.startsWith("learning-");
const reporter: ReporterDescription[] = [["list"], ...(process.env.PRIVACY_GATE_REPORTER === "github" ? [["github"] as ReporterDescription] : []), ["json", { outputFile: `${out}/report.json` }]];

export default defineConfig({
  testDir: ".",
  testMatch: new RegExp(`(^|/)${mode}\\.spec\\.ts$`),
  outputDir: `${out}/artifacts`,
  reporter,
  workers: 1,
  retries: 0,
  timeout: 20_000,
  use: {
    headless: true,
    trace: "off",
    screenshot: "only-on-failure",
    video: "off",
    ...(live ? { baseURL: process.env.E2E_BASE_URL, actionTimeout: 3000 } : {}),
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
