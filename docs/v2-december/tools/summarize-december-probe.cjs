/**
 * Summarizes the per-day reports of probe-december-day.cjs (one engine) into a small evidence JSON and a text table.
 *   node docs/v2-december/tools/summarize-december-probe.cjs REPORT_DIR OUT.json OUT.txt
 * Reads only <REPORT_DIR>/2026-12-DD.json (or 2026-10-DD.json, October probe reports, Phase 06). Writes public lesson data and counts only.
 * ONE month per summary (review R-05): TEKA_V2_PROBE_MONTH=december (default), october or november (Phase 06-B) or january
 * (Phase 06-C, reports 2027-01-DD.json), the same variable as
 * probe-december-day.cjs; reports of any other month in REPORT_DIR are ignored (and counted in the text output).
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const [dir, outJson, outTxt] = process.argv.slice(2);
if (!dir || !outJson || !outTxt) throw new Error("usage: REPORT_DIR OUT.json OUT.txt");
const MONTHS = { december: { prefix: "2026-12", label: "December" }, october: { prefix: "2026-10", label: "October" }, november: { prefix: "2026-11", label: "November" }, january: { prefix: "2027-01", label: "January" } };
const MONTH = process.env.TEKA_V2_PROBE_MONTH ?? "december";
if (!Object.hasOwn(MONTHS, MONTH)) throw new Error("TEKA_V2_PROBE_MONTH must be december, october, november or january");
const { prefix, label } = MONTHS[MONTH];
const all = fs.readdirSync(dir).filter((f) => /^(2026-(10|11|12)|2027-01)-\d\d\.json$/.test(f)).sort();
const files = all.filter((f) => f.startsWith(`${prefix}-`));
const otherMonthReports = all.length - files.length;
const days = [];
const rows = [];
for (const f of files) {
  let r;
  try {
    r = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  } catch {
    days.push({ day: f.slice(0, 10), result: "no_report" });
    continue;
  }
  if (typeof r.day !== "string" || !r.day.startsWith(`${prefix}-`)) throw new Error(`${f}: report day is not in ${prefix}`);
  days.push({ day: r.day, batch: r.batch, result: r.result, checks: r.checks, failures: r.failures, axe: r.axe.length, defects: r.defects ?? [], engine: r.engine ?? "chromium", browserVersion: r.browserVersion });
  for (const g of ["PS", "MS", "GS"]) {
    const e = r.grades[g] ?? { result: "not_run" };
    rows.push({
      day: r.day,
      batch: r.batch,
      grade: g,
      result: e.result,
      title: e.title ?? null,
      kinds: e.kinds ?? [],
      mixedKinds: e.mixedKinds ?? null,
      sortGroups: e.sortGroups ?? [],
      retriesChecked: e.retries ?? 0,
      groupsChecked: e.groupsChecked ?? 0,
      picturesChecked: e.picturesChecked ?? 0,
      illustrations: e.media?.illustrations ?? 0,
      widePictures768x512: e.media?.wide ?? 0,
      audioClips: e.media?.audio ?? 0,
      maxAudioSeconds: e.media?.maxAudioSeconds ?? 0,
      playerMediaRequests: e.playerMedia?.requests ?? 0,
      defects: [...new Set((r.defects ?? []).filter((d) => d.grade === g).map((d) => d.kind))],
      failure: (r.failures ?? []).filter((x) => x.grade === g).map((x) => `${x.step}: ${x.reason}`)[0] ?? null,
    });
  }
}
const count = (pred) => rows.filter(pred).length;
const totals = {
  days: days.length,
  daysPassed: days.filter((d) => d.result === "passed").length,
  assignments: rows.length,
  assignmentsPassed: count((r) => r.result === "passed"),
  perGrade: Object.fromEntries(["PS", "MS", "GS"].map((g) => [g, `${count((r) => r.grade === g && r.result === "passed")}/${count((r) => r.grade === g)}`])),
  checks: days.reduce((n, d) => n + (d.checks ?? 0), 0),
  axeFindings: days.reduce((n, d) => n + (d.axe ?? 0), 0),
  retriesChecked: rows.reduce((n, r) => n + r.retriesChecked, 0),
  groupsChecked: rows.reduce((n, r) => n + r.groupsChecked, 0),
  picturesChecked: rows.reduce((n, r) => n + r.picturesChecked, 0),
  mixedKindLessons: count((r) => r.mixedKinds),
  mixedKindLessonsPassed: count((r) => r.mixedKinds && r.result === "passed"),
  sortWith3Groups: count((r) => r.sortGroups.includes(3)),
  sortWith3GroupsPassed: count((r) => r.sortGroups.includes(3) && r.result === "passed"),
  lessonsWithWidePictures: count((r) => r.widePictures768x512 > 0),
  maxAudioSeconds: Math.max(0, ...rows.map((r) => r.maxAudioSeconds)),
  lessonsWithAudioOver15s: count((r) => r.maxAudioSeconds > 15),
  kinds: [...new Set(rows.flatMap((r) => r.kinds))].sort(),
  appDefectObservations: Object.fromEntries(
    [...new Set(rows.flatMap((r) => r.defects))].sort().map((k) => [k, rows.filter((r) => r.defects.includes(k)).map((r) => `${r.day}/${r.grade}`)]),
  ),
};
fs.writeFileSync(outJson, `${JSON.stringify({ tool: "teka-v2-december-probe-summary/1", month: prefix, otherMonthReportsIgnored: otherMonthReports, scope: "local fictional fixture only; media not human-approved; release: none", totals, days, assignments: rows }, null, 2)}\n`);
const pad = (s, n) => String(s).padEnd(n);
const lines = [
  `${label} ${prefix.slice(0, 4)} local fixture browser probe (${days[0]?.engine ?? "?"} ${days[0]?.browserVersion ?? ""})${otherMonthReports ? `; ${otherMonthReports} report(s) of another month ignored` : ""}`,
  `days passed ${totals.daysPassed}/${totals.days}; assignments passed ${totals.assignmentsPassed}/${totals.assignments} (PS ${totals.perGrade.PS}, MS ${totals.perGrade.MS}, GS ${totals.perGrade.GS}); checks ${totals.checks}; axe findings ${totals.axeFindings}`,
  `wrong answers -> retry checked ${totals.retriesChecked}; quantity groups drawn checked ${totals.groupsChecked}; pictures-on-screen checked ${totals.picturesChecked}`,
  `app layout defect observations (lesson still played): ${JSON.stringify(totals.appDefectObservations)}`,
  `mixed-kind lessons ${totals.mixedKindLessonsPassed}/${totals.mixedKindLessons}; sort_by_group with 3 groups ${totals.sortWith3GroupsPassed}/${totals.sortWith3Groups}; lessons with 768x512 pictures ${totals.lessonsWithWidePictures}; max audio ${totals.maxAudioSeconds} s (${totals.lessonsWithAudioOver15s} lessons > 15 s)`,
  "",
  `${pad("day", 11)}${pad("b", 2)}${pad("gr", 3)}${pad("result", 7)}${pad("retry", 6)}${pad("max s", 7)}kinds`,
  ...rows.map((r) => `${pad(r.day, 11)}${pad(r.batch, 2)}${pad(r.grade, 3)}${pad(r.result, 7)}${pad(r.retriesChecked, 6)}${pad(r.maxAudioSeconds, 7)}${r.kinds.join(",")}${r.defects.length ? `  DEFECT ${r.defects.join(",")}` : ""}${r.failure ? `  FAIL ${r.failure}` : ""}`),
];
fs.writeFileSync(outTxt, `${lines.join("\n")}\n`);
process.stdout.write(`${lines.slice(0, 5).join("\n")}\n`);
