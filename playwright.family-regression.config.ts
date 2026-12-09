import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * TEKA-V2-P07B.1 (TD-15) family regression suite: tests/e2e-pilot/family-regression.spec.ts.
 *
 * Against EXISTING local apps on a disposable fictional database (docs/v2-phase07b1/qa/tools/run-e2e.sh starts them):
 *   TEKA_QA_REGRESSION=fixture        explicit opt-in;
 *   TEKA_QA_V2_ORIGIN                 the app with the V2 fixture gate on (default http://localhost:4601);
 *   TEKA_QA_V1_ORIGIN                 the same database served with V2 and editorial OFF (default http://localhost:4641);
 *   TEKA_QA_DAY                       the fixture day both apps run with (TEKA_V2_PILOT_FIXTURE_DAY), YYYY-MM-DD;
 *   TEKA_QA_MAILPIT                   the local Mailpit API (default http://127.0.0.1:8029; read-only search);
 *   TEKA_QA_FIXTURE                   absolute path of a private chmod-600 JSON OUTSIDE the repository:
 *     { email, password, children: [{ id, grade, name }], other: { householdId, childId } }.
 *   TEKA_QA_DB_URL                    (07-D, optional) loopback URL of the disposable clone teka_test_p07b1_qa, for the
 *                                     corrected-edition fixture and the stored-progress checks (tests/e2e-pilot/support/clone-db.ts);
 *                                     without it those tests skip or drop the database checks.
 *   TEKA_QA_SHOTS, TEKA_QA_SHOT_LABEL (07-D, optional) directory OUTSIDE the repository and label of the sound-recovery screenshots.
 * Every origin must be a bare http loopback origin. No retries, traces, screenshots or videos.
 */
const REPO = path.dirname(fileURLToPath(import.meta.url));
function refuse(m: string): never {
  throw new Error(`playwright.family-regression.config: ${m}`);
}
if (process.env.TEKA_QA_REGRESSION !== "fixture") refuse("TEKA_QA_REGRESSION=fixture is required");
for (const [k, d] of [
  ["TEKA_QA_V2_ORIGIN", "http://localhost:4601"],
  ["TEKA_QA_V1_ORIGIN", "http://localhost:4641"],
  ["TEKA_QA_MAILPIT", "http://127.0.0.1:8029"],
] as const) {
  const raw = process.env[k] ?? d;
  const u = new URL(raw);
  if (u.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(u.hostname) || u.port === "" || raw !== u.origin) refuse(`${k} must be a bare http loopback origin`);
  process.env[k] = raw;
}
if (!/^20\d\d-\d\d-\d\d$/.test(process.env.TEKA_QA_DAY ?? "")) refuse("TEKA_QA_DAY=YYYY-MM-DD is required");
const fx = process.env.TEKA_QA_FIXTURE ?? "";
if (!path.isAbsolute(fx)) refuse("TEKA_QA_FIXTURE must be an absolute path");
const real = realpathSync(fx);
const rel = path.relative(realpathSync(REPO), real);
if (!rel.startsWith("..") && !path.isAbsolute(rel)) refuse("TEKA_QA_FIXTURE must live outside the repository");
const st = lstatSync(real);
if (!st.isFile() || (st.mode & 0o077) !== 0) refuse("TEKA_QA_FIXTURE must be a regular chmod-600 file");
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

const OUT = "test-results/v2-family-regression";
const browser = process.env.TEKA_QA_BROWSER ?? "chromium";
const KNOWN = { chromium: devices["Desktop Chrome"], webkit: devices["Desktop Safari"], firefox: devices["Desktop Firefox"] } as const;
if (!(browser in KNOWN)) refuse("TEKA_QA_BROWSER accepts chromium, webkit, firefox");

export default defineConfig({
  testDir: "tests/e2e-pilot",
  // TEKA-V2-P07D: the corrected-edition resume fixture and the sound-recovery specs run after the regression spec (file order).
  testMatch: ["family-regression.spec.ts", "family-resume-corrected.spec.ts", "family-sound-recovery.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 480_000, // room for a sign-in that waits out the 60 s rate-limit window
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: `${OUT}/report.json` }]],
  outputDir: `${OUT}/artifacts`,
  use: { locale: "fr-FR", timezoneId: "Africa/Kinshasa", trace: "off", screenshot: "off", video: "off", viewport: { width: 1280, height: 800 } },
  projects: [{ name: browser, use: { ...KNOWN[browser as keyof typeof KNOWN], viewport: { width: 1280, height: 800 } } }],
});
