/**
 * `npm run test:privacy-gate:integration` (B3-PRIVACY-ADAPTED-SPECS): the integration-suite
 * counterpart of scripts/e2e/privacy-gate.ts. A random NON-SECRET sentinel is handed to the
 * deliberate-failure specs of tests/privacy-sentinel/, whose values reach the tests through
 * the SHARED harness registration (registerResponseSecrets, cookieJar). The gate never
 * registers the sentinel itself.
 *
 *   guarded  the real parent runner (scripts/test/run-redacted.ts, TEKA_PRIVACY_SENTINEL_RUN=1)
 *   control  the same specs run by Vitest directly, NO registry and NO redaction
 *
 * Asserted: both children exit non-zero; the guarded emission (what run-redacted.ts prints)
 * contains no sentinel, keeps the failure locations, shows the expected failed/passed
 * counts and the redaction mark; no registry file is left; an artifact a spec writes
 * during the run is reported and redacted, a stale artifact planted before the run is left
 * untouched (run-scoped scan), and no other file of test-results/ holds the sentinel; the
 * control's raw output DOES contain the sentinel (the specs really leak). The planted and
 * written artifacts are deleted at the end.
 * Child output is captured, never printed; only booleans and counts are.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { noColorEnv, runCaptured, stripAnsi } from "../e2e/redaction";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SPEC = "tests/privacy-sentinel/adapted-spec.sentinel.ts";
const EXPECTED_FAILED = 5;
const EXPECTED_PASSED = 2;
const SENTINEL_OUT = path.join(ROOT, "test-results/privacy-sentinel");

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else out.push(p);
  }
  return out;
}

async function main(): Promise<number> {
  const sentinel = `TEKAINTG${randomBytes(10).toString("hex")}`;
  const base: NodeJS.ProcessEnv = noColorEnv({ ...process.env, TEKA_PRIVACY_SENTINEL: sentinel, CI: "1" });
  delete base.TEKA_SECRET_REGISTRY;

  // A stale artifact (older than the run) holding the sentinel: the run-scoped scan must
  // leave it untouched; an artifact the specs write DURING the run must be found.
  rmSync(SENTINEL_OUT, { recursive: true, force: true });
  mkdirSync(SENTINEL_OUT, { recursive: true });
  const stale = path.join(SENTINEL_OUT, "stale-artifact.txt");
  writeFileSync(stale, `${sentinel}\n`);
  const past = new Date(Date.now() - 3600_000);
  utimesSync(stale, past, past);
  const inRun = path.join(SENTINEL_OUT, "in-run-artifact.txt");

  const guarded = await runCaptured("npx", ["tsx", "scripts/test/run-redacted.ts"], { cwd: ROOT, env: { ...base, TEKA_PRIVACY_SENTINEL_RUN: "1" } });
  const emitted = guarded.stdout + guarded.stderr;
  // Compared on the text without escape sequences too (a split value would show there).
  const plain = stripAnsi(emitted);
  const privateDir = path.join(ROOT, "test-results/.private");
  const leftovers = files(privateDir).filter((f) => path.basename(f).startsWith("integration-secrets-"));
  const artifactHits = files(path.join(ROOT, "test-results")).filter((f) => f !== stale && !/\.(png|jpe?g|webm|zip)$/i.test(f) && readFileSync(f, "utf8").includes(sentinel));
  const inRunWritten = existsSync(inRun);
  const inRunRedacted = inRunWritten && readFileSync(inRun, "utf8").includes("[secret]");
  const staleUntouched = existsSync(stale) && readFileSync(stale, "utf8") === `${sentinel}\n`;
  const locations = new Set([...plain.matchAll(new RegExp(`${SPEC.replace(/[.]/g, "\\.")}:(\\d+):\\d+`, "g"))].map((m) => m[1]));

  const control = await runCaptured("npx", ["vitest", "run", "--config", "tests/privacy-sentinel/vitest.config.ts"], { cwd: ROOT, env: base });
  const raw = stripAnsi(control.stdout + control.stderr);

  const checks = {
    guarded_child_failed_nonzero: guarded.status !== 0,
    guarded_emission_has_no_sentinel: !emitted.includes(sentinel) && !plain.includes(sentinel),
    guarded_emission_has_no_escape_codes: plain === emitted,
    guarded_failed_count_expected: new RegExp(`${EXPECTED_FAILED} failed`).test(plain),
    guarded_passed_count_expected: new RegExp(`${EXPECTED_PASSED} passed`).test(plain),
    guarded_failure_locations_kept: locations.size >= EXPECTED_FAILED,
    guarded_redaction_mark_present: emitted.includes("[secret]"),
    guarded_registry_reported_values: /output redaction: [1-9]\d* registered value/.test(plain),
    registry_deleted: leftovers.length === 0,
    artifacts_have_no_sentinel: artifactHits.length === 0,
    in_run_artifact_found_and_redacted: inRunRedacted && /registered secret found and overwritten: content privacy-sentinel\/in-run-artifact\.txt/.test(plain),
    stale_artifact_untouched: staleUntouched,
    control_child_failed_nonzero: control.status !== 0,
    control_raw_output_leaks_sentinel: raw.includes(sentinel),
  };
  rmSync(SENTINEL_OUT, { recursive: true, force: true });
  const ok = Object.values(checks).every(Boolean);
  process.stdout.write(`${JSON.stringify({ gate: "integration-privacy", ok, checks, counts: { guardedStatus: guarded.status, controlStatus: control.status, failureLocations: locations.size } }, null, 2)}\n`);
  return ok ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    console.error(`[integration-privacy-gate] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exit(1);
  });
