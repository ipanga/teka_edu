import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices, type Project } from "@playwright/test";

/**
 * TEKA-V2-P03 browser regression suite of the family pilot (docs/v2-phase03/BROWSER.md).
 *
 * Runs ONLY against an EXISTING local app (no webServer here: the app is started separately with
 * the V2 fixture gate, TEKA_V2_FOUNDATION=fixture + TEKA_ENV test/ci + a disposable database). It is
 * its own invocation (`npx playwright test -c playwright.pilot.config.ts`) with its own report and
 * artifact directory, so it never overwrites another suite's proof.
 *
 * Fail-closed configuration (every refusal names the variable, never its value):
 * - TEKA_V2_PILOT_BROWSER must be exactly "fixture" (explicit opt-in);
 * - TEKA_V2_PILOT_BASE_URL (default http://localhost:4363) must be a bare http loopback origin
 *   (localhost / 127.0.0.1 / [::1], explicit port, no credentials, path, query or fragment);
 * - TEKA_V2_FAMILY_FIXTURE (or TEKA_V2_FAMILY_FIXTURE_<PROJECT> per browser project) must be an
 *   absolute path to a plain *.json file OUTSIDE this repository, not readable by group/others;
 * - TEKA_V2_PILOT_BROWSERS selects projects (default "chromium" = the bundled Chromium; "firefox"
 *   and "webkit" only when requested); TEKA_V2_PILOT_VIEWPORT (default 1280x800) sets the viewport.
 *
 * Privacy: no trace, screenshot or video; PLAYWRIGHT_NO_COPY_PROMPT=1 (no page snapshot in
 * error-context.md); the spec redacts every fixture value (tests/e2e/support/secrets.ts) and writes
 * only counts. No retries: a failure is reported once, never re-run until it passes.
 */

const GATE_ENV = "TEKA_V2_PILOT_BROWSER";
const ORIGIN_ENV = "TEKA_V2_PILOT_BASE_URL";
const FIXTURE_ENV = "TEKA_V2_FAMILY_FIXTURE";
const BROWSERS_ENV = "TEKA_V2_PILOT_BROWSERS";
const VIEWPORT_ENV = "TEKA_V2_PILOT_VIEWPORT";
const EXPECTED_ORIGIN = "http://localhost:4363";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const REPO = path.dirname(fileURLToPath(import.meta.url));
const OUT = "test-results/v2-pilot-browser";

function refuse(message: string): never {
  throw new Error(`playwright.pilot.config: ${message}`);
}

if (process.env[GATE_ENV] !== "fixture") refuse(`${GATE_ENV}=fixture is required (explicit opt-in to the V2 pilot fixture browser suite)`);

function loopbackOrigin(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    refuse(`${ORIGIN_ENV} is not a URL`);
  }
  if (u.protocol !== "http:") refuse(`${ORIGIN_ENV} must use http on loopback`);
  if (!LOOPBACK_HOSTS.has(u.hostname)) refuse(`${ORIGIN_ENV} must be a loopback host (localhost, 127.0.0.1, [::1])`);
  if (u.port === "") refuse(`${ORIGIN_ENV} must name an explicit port`);
  if (u.username !== "" || u.password !== "") refuse(`${ORIGIN_ENV} must not carry credentials`);
  if (raw !== u.origin) refuse(`${ORIGIN_ENV} must be a bare origin (no path, query, fragment or trailing slash)`);
  return u.origin;
}

/** Same rules as privateFixturePath() in tests/e2e-pilot/pilot.spec.ts. The path itself is never printed. */
function checkPrivateFixture(name: string): void {
  const raw = process.env[name];
  if (raw === undefined || raw === "") refuse(`${name} is required (absolute path of the private family fixture JSON)`);
  if (!path.isAbsolute(raw)) refuse(`${name} must be an absolute path`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.json$/.test(path.basename(raw))) refuse(`${name} must name a plain *.json file`);
  let real: string;
  try {
    real = realpathSync(raw);
  } catch {
    refuse(`${name}: file not found or not readable`);
  }
  const rel = path.relative(realpathSync(REPO), real);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) refuse(`${name}: the fixture must live outside the repository`);
  const st = lstatSync(real);
  if (!st.isFile()) refuse(`${name}: not a regular file`);
  if (st.size === 0 || st.size > 64 * 1024) refuse(`${name}: unexpected file size`);
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) refuse(`${name}: the fixture must not be readable by group or others (chmod 600)`);
}

function viewport(): { width: number; height: number } {
  const raw = process.env[VIEWPORT_ENV] ?? "1280x800";
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(raw);
  if (!m) refuse(`${VIEWPORT_ENV} must look like 1280x800`);
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || width > 3840 || height < 480 || height > 2160) refuse(`${VIEWPORT_ENV} out of range (320-3840 x 480-2160)`);
  return { width, height };
}

const KNOWN = {
  chromium: devices["Desktop Chrome"], // bundled Chromium (no channel)
  firefox: devices["Desktop Firefox"],
  webkit: devices["Desktop Safari"],
} as const;
type BrowserProject = keyof typeof KNOWN;

function browsers(): BrowserProject[] {
  const wanted = (process.env[BROWSERS_ENV] ?? "chromium")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (wanted.length === 0) refuse(`${BROWSERS_ENV} is empty`);
  const out: BrowserProject[] = [];
  for (const w of wanted) {
    if (!(w in KNOWN)) refuse(`${BROWSERS_ENV} accepts chromium, firefox, webkit only`);
    if (!out.includes(w as BrowserProject)) out.push(w as BrowserProject);
  }
  return out;
}

const baseURL = loopbackOrigin(process.env[ORIGIN_ENV] ?? EXPECTED_ORIGIN);
const vp = viewport();
const selected = browsers();
for (const name of selected) {
  const specific = `${FIXTURE_ENV}_${name.toUpperCase()}`;
  checkPrivateFixture(process.env[specific] ? specific : FIXTURE_ENV);
}

// Read by the runner when a test fails: no aria snapshot of the page in error-context.md.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

const projects: Project[] = selected.map((name) => ({
  name,
  use: {
    ...KNOWN[name],
    viewport: vp,
    // Firefox on macOS only Tab-focuses form fields by default; the keyboard paths need every control.
    ...(name === "firefox" ? { launchOptions: { firefoxUserPrefs: { "accessibility.tabfocus": 7 } } } : {}),
  },
}));

export default defineConfig({
  testDir: "tests/e2e-pilot",
  testMatch: ["pilot.spec.ts", "phase04-features.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: `${OUT}/report.json` }]],
  outputDir: `${OUT}/artifacts`,
  use: {
    baseURL,
    locale: "fr-FR",
    timezoneId: "Africa/Kinshasa",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects,
});
