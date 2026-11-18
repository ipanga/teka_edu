/**
 * Test-runner audit review (CI visibility step; NOT the production gate).
 *
 * The mandatory production gate stays `npm audit --omit=dev --audit-level=high` on the ROOT lockfile, unchanged.
 * This script audits the SEPARATE tools/test-runner lockfile (vitest, vite and their tooling; never installed in
 * the application or its runtime image) and makes every finding visible:
 *   - every advisory is printed and emitted as a GitHub annotation, and the step summary states the totals
 *     (it never reports the test runner as clean while findings exist);
 *   - a CRITICAL finding fails the step;
 *   - a HIGH finding that is not one of the documented, reviewed residuals below fails the step, so that new
 *     exposure gets an explicit security review instead of silent acceptance;
 *   - a documented residual that no longer appears is reported, so the record can be retired.
 * Documented residuals are listed in docs/RISKS.md (R-PICOMATCH-RUNNER). Adding an id here requires a reviewed
 * docs/RISKS.md entry; this list never applies to the production gate.
 *
 * Usage (repository root): node tools/test-runner/audit-review.mjs
 */
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const DOCUMENTED_HIGH = new Map([
  ["GHSA-fc5q-39xc-vjpf", "picomatch ReDoS (no patched release; repository-defined globs only; docs/RISKS.md)"],
]);

const res = spawnSync("npm", ["audit", "--json"], { cwd: import.meta.dirname, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
let report;
try {
  report = JSON.parse(res.stdout);
} catch {
  console.error(`::error title=Test-runner audit::npm audit did not return JSON (exit ${res.status}); failing closed`);
  process.stderr.write(res.stderr ?? "");
  process.exit(1);
}
if (report.error) {
  console.error(`::error title=Test-runner audit::npm audit error ${JSON.stringify(report.error)}; failing closed`);
  process.exit(1);
}

const advisories = new Map();
for (const [pkg, v] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of v.via ?? []) {
    if (typeof via !== "object") continue;
    const id = (via.url ?? "").split("/").pop() || `source-${via.source}`;
    const a = advisories.get(id) ?? { id, severity: via.severity, title: via.title, url: via.url, range: via.range, packages: new Set() };
    a.packages.add(`${pkg}${v.nodes?.length ? ` (${v.nodes.join(", ")})` : ""}`);
    advisories.set(id, a);
  }
}

const meta = report.metadata?.vulnerabilities ?? {};
const counts = ["critical", "high", "moderate", "low", "info"].map((s) => `${meta[s] ?? 0} ${s}`).join(", ");
const failures = [];
const lines = [];
for (const a of [...advisories.values()].sort((x, y) => x.id.localeCompare(y.id))) {
  const documented = a.severity === "high" && DOCUMENTED_HIGH.has(a.id);
  const status = a.severity === "critical" ? "CRITICAL: security review required"
    : a.severity === "high" ? (documented ? "documented residual (test tooling only)" : "NEW HIGH: security review required")
    : "informational";
  if (a.severity === "critical" || (a.severity === "high" && !documented)) failures.push(a.id);
  const pk = [...a.packages].join("; ");
  lines.push(`| ${a.id} | ${a.severity} | ${a.title} | ${pk} | ${status} |`);
  const level = failures.includes(a.id) ? "error" : "warning";
  console.log(`::${level} title=Test-runner audit (not production) ${a.severity} ${a.id}::${a.title} via ${pk}. ${status}. ${a.url ?? ""}`);
}
for (const id of DOCUMENTED_HIGH.keys()) {
  if (!advisories.has(id)) console.log(`::notice title=Test-runner audit::documented residual ${id} no longer reported; retire it in docs/RISKS.md and here`);
}

const verdict = failures.length ? `FAIL (${failures.join(", ")})` : advisories.size ? "NOT CLEAN: documented residuals only" : "no findings";
const summary = [
  "### Test-runner audit (tools/test-runner lockfile; not the production gate)",
  "",
  `Totals: ${counts} (${meta.total ?? 0} vulnerable packages). Distinct advisories: ${advisories.size}. Verdict: **${verdict}**.`,
  "",
  "| Advisory | Severity | Title | Packages | Status |",
  "|---|---|---|---|---|",
  ...lines,
  "",
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
process.exit(failures.length ? 1 : 0);
