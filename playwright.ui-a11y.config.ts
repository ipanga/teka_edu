import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * TEKA-V2-P07D: UI consistency + targeted accessibility suite (tests/e2e-pilot/ui-a11y.spec.ts), including the local
 * Superadmin console and the TD-7 onboarding navigation.
 *
 * Against EXISTING local apps on a disposable fictional database (started outside this repository):
 *   TEKA_QA_UI_A11Y=fixture      explicit opt-in;
 *   TEKA_QA_V2_ORIGIN            V2 fixture gate on + TEKA_SUPERADMIN_CONSOLE=fixture (default http://localhost:4732);
 *   TEKA_QA_V1_ORIGIN            the same database with V2 and editorial OFF (default http://localhost:4733);
 *   TEKA_QA_MAILPIT              local Mailpit API (default http://127.0.0.1:8029; search only);
 *   TEKA_QA_UI_FIXTURE           absolute path of a private chmod-600 JSON OUTSIDE the repository:
 *     { parent: { email, password }, admin: { email, password, totpKeyUtf8 }, editor: { email, password, totpKeyUtf8 } }
 *     (fictional preview accounts only);
 *   TEKA_QA_BROWSER              chromium (default) or webkit.
 * Every origin must be a bare http loopback origin. No retries, traces, screenshots or videos.
 */
const REPO = path.dirname(fileURLToPath(import.meta.url));
function refuse(m: string): never {
  throw new Error(`playwright.ui-a11y.config: ${m}`);
}
if (process.env.TEKA_QA_UI_A11Y !== "fixture") refuse("TEKA_QA_UI_A11Y=fixture is required");
for (const [k, d] of [
  ["TEKA_QA_V2_ORIGIN", "http://localhost:4732"],
  ["TEKA_QA_V1_ORIGIN", "http://localhost:4733"],
  ["TEKA_QA_MAILPIT", "http://127.0.0.1:8029"],
] as const) {
  const raw = process.env[k] ?? d;
  const u = new URL(raw);
  if (u.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(u.hostname) || u.port === "" || raw !== u.origin) refuse(`${k} must be a bare http loopback origin`);
  process.env[k] = raw;
}
const fx = process.env.TEKA_QA_UI_FIXTURE ?? "";
if (!path.isAbsolute(fx)) refuse("TEKA_QA_UI_FIXTURE must be an absolute path");
const real = realpathSync(fx);
const rel = path.relative(realpathSync(REPO), real);
if (!rel.startsWith("..") && !path.isAbsolute(rel)) refuse("TEKA_QA_UI_FIXTURE must live outside the repository");
const st = lstatSync(real);
if (!st.isFile() || (st.mode & 0o077) !== 0) refuse("TEKA_QA_UI_FIXTURE must be a regular chmod-600 file");
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

const browser = process.env.TEKA_QA_BROWSER ?? "chromium";
const KNOWN = { chromium: devices["Desktop Chrome"], webkit: devices["Desktop Safari"] } as const;
if (!(browser in KNOWN)) refuse("TEKA_QA_BROWSER accepts chromium, webkit");
const OUT = `test-results/v2-ui-a11y-${browser}`;

export default defineConfig({
  testDir: "tests/e2e-pilot",
  testMatch: ["ui-a11y.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 600_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: `${OUT}/report.json` }]],
  outputDir: `${OUT}/artifacts`,
  use: { locale: "fr-FR", timezoneId: "Africa/Kinshasa", trace: "off", screenshot: "off", video: "off" },
  projects: [{ name: browser, use: { ...KNOWN[browser as keyof typeof KNOWN] } }],
});
