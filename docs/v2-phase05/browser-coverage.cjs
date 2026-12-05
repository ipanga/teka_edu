/**
 * Phase 05 browser coverage gate over the reports of docs/v2-phase04/tools/probe-batch-day.cjs.
 * Reads local files only: no server, port, network or browser.
 *
 *   node docs/v2-phase05/browser-coverage.cjs OUTDIR
 *
 * For each of chromium, webkit and firefox, every required day must have a "passed" report with PS, MS and
 * GS passed, and the passed lessons must include all 7 activity kinds. A missing, unreadable or failed
 * report fails the gate: nothing is skipped. See browser-validation.md.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ENGINES = ["chromium", "webkit", "firefox"];
const GRADES = ["PS", "MS", "GS"];
const DAYS = [
  ["2026-09-16", "3"],
  ["2026-09-17", "3"],
  ["2026-09-21", "3"],
];
const KINDS = ["listen_and_choose", "compare_quantities", "sort_by_group", "order_sequence", "build_collection", "match_equal_sets", "guided_practice"];

const outDir = process.argv[2];
if (!outDir) {
  process.stderr.write("usage: node docs/v2-phase05/browser-coverage.cjs OUTDIR\n");
  process.exit(2);
}

const summary = { result: "failed", engines: {} };
let ok = true;
for (const engine of ENGINES) {
  const entry = { browserVersions: [], kindsPassed: [], missingKinds: [], problems: [], moderateOrMinorAxe: 0 };
  const kinds = new Set();
  const versions = new Set();
  for (const [day, batch] of DAYS) {
    const name = `${day}-b${batch}${engine === "chromium" ? "" : `-${engine}`}.json`;
    let report;
    try {
      report = JSON.parse(fs.readFileSync(path.join(outDir, name), "utf8"));
    } catch {
      entry.problems.push(`${name}: not run or unreadable`);
      continue;
    }
    if (report.day !== day || report.batch !== batch || (report.engine ?? "chromium") !== engine) {
      entry.problems.push(`${name}: report is for another day, batch or engine`);
      continue;
    }
    if (report.browserVersion) versions.add(report.browserVersion);
    entry.moderateOrMinorAxe += (report.axe ?? []).filter((v) => v.impact !== "serious" && v.impact !== "critical").length;
    if (report.result !== "passed") entry.problems.push(`${name}: result is not passed`);
    for (const grade of GRADES) {
      const g = report.grades?.[grade];
      if (g?.result === "passed") for (const k of g.kinds ?? []) kinds.add(k);
      else entry.problems.push(`${name}: ${grade} not passed`);
    }
  }
  entry.browserVersions = [...versions];
  entry.kindsPassed = [...kinds].sort();
  entry.missingKinds = KINDS.filter((k) => !kinds.has(k));
  if (entry.problems.length > 0 || entry.missingKinds.length > 0) ok = false;
  summary.engines[engine] = entry;
}
summary.result = ok ? "passed" : "failed";
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
process.exitCode = ok ? 0 : 1;
