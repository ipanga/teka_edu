/**
 * TD-88 (LOCAL, read-only, no database): derives the `pilot-programme extend --allow-missing` list from a FINAL canonical
 * package, so the owner-approved exceptions are named (grade, date) pairs taken from the package that is actually
 * published, never a whole-range switch.
 *
 *   tsx scripts/db/production/allow-missing-from-package.ts --package <…/release/package.json>
 *       [--after 2026-09-11] [--to YYYY-MM-DD] [--grades PS,MS,GS] [--owner-decision YYYY-MM-DD]
 *
 * --after: the programme's CURRENT last lesson date (default 2026-09-11, the published 09-A window); --to: the requested
 * last lesson date (default: the package's latest date); --grades: the enrolled grades (default all three; the dry run
 * of `extend` prints the enrolled grades and refuses a pair of a grade with no enrolled route, so a wrong guess is caught);
 * --owner-decision: the recorded owner decision whose allowance bound applies (programme-lib ALLOWANCE_DECISIONS; default
 * 2026-12-12 = September 2026 only); the extend command must then cite it in --reference as owner-decision:YYYY-MM-DD.
 * The missing pairs are every eligible date of the repository calendar (content/v2/foundations/calendar-drc-2026-2027.json,
 * the published calendar version 1) in (after, to] for which the package has no edition of that grade. It assumes that
 * nothing after `after` was published before this package (true for the September extension); the production dry run is
 * the verification: it computes the same set from the database and refuses unless it is EQUAL to the list.
 * Output: the pairs (one per line, for the production log) and the --allow-missing argument.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { calendarConfig } from "../../../src/shared/contracts/v2/calendar";
import { eligibleDates, expandCalendar } from "../../../src/server/v2/planning/calendar";
import { allowanceBound, type AllowanceBound, parseAllowances, PROGRAMME_WINDOW } from "./programme-lib";

const isoDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const GRADES = ["PS", "MS", "GS"] as const;
type Grade = (typeof GRADES)[number];

export type PackageLike = { calendar?: { profileId?: unknown; versionNo?: unknown }; editions?: { grade?: unknown; date?: unknown }[] };

/** Pure (unit-tested): the sorted missing pairs of `grades` over (after, to] given the package's editions. */
export function missingPairs(eligible: readonly string[], pkg: PackageLike, opts: { after: string; to: string; grades: readonly Grade[]; bound?: AllowanceBound }): string[] {
  const have = new Set<string>();
  for (const e of pkg.editions ?? []) {
    if (typeof e.grade !== "string" || typeof e.date !== "string") throw new Error("package edition without grade/date");
    if (e.date <= opts.after || e.date > opts.to) throw new Error(`package edition ${e.grade}:${e.date} is outside (${opts.after}, ${opts.to}]`);
    if (!eligible.includes(e.date)) throw new Error(`package edition ${e.grade}:${e.date} is not an eligible date of the calendar`);
    have.add(`${e.grade}:${e.date}`);
  }
  const out: string[] = [];
  for (const d of eligible) {
    if (d <= opts.after || d > opts.to) continue;
    for (const g of opts.grades) if (!have.has(`${g}:${d}`)) out.push(`${g}:${d}`);
  }
  return out.length === 0 ? [] : parseAllowances([out.join(",")], opts.bound);
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv: string[]): void {
  const file = arg(argv, "--package");
  if (!file) throw new Error("usage: --package <package.json> [--after YYYY-MM-DD] [--to YYYY-MM-DD] [--grades PS,MS,GS]");
  const root = path.resolve(import.meta.dirname, "../../..");
  const cfg = calendarConfig.parse(JSON.parse(readFileSync(path.join(root, "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8")));
  const pkg = JSON.parse(readFileSync(file, "utf8")) as PackageLike;
  if (pkg.calendar?.profileId !== cfg.id || pkg.calendar?.versionNo !== cfg.version) throw new Error("the package's calendar is not the repository calendar (profile/version)");
  const dates = (pkg.editions ?? []).map((e) => String(e.date)).sort();
  const after = arg(argv, "--after") ?? PROGRAMME_WINDOW.last;
  const to = arg(argv, "--to") ?? dates.at(-1);
  if (!to) throw new Error("the package has no edition");
  if (!isoDay(after) || !isoDay(to) || to <= after) throw new Error("--after and --to must be calendar dates YYYY-MM-DD with --after < --to");
  const grades = (arg(argv, "--grades") ?? GRADES.join(",")).split(",") as Grade[];
  if (grades.length === 0 || grades.some((g) => !GRADES.includes(g)) || new Set(grades).size !== grades.length) throw new Error("--grades must list distinct PS, MS, GS");
  const decision = arg(argv, "--owner-decision");
  const bound = decision === undefined ? undefined : allowanceBound(`owner-decision:${decision}`);
  const pairs = missingPairs(eligibleDates(expandCalendar(cfg)), pkg, { after, to, grades, bound });
  if (bound) console.info(`# allowance bound ${bound.last} (owner decision ${bound.decision}): cite owner-decision:${bound.decision} in --reference`);
  console.info(`# package ${file}: ${pkg.editions?.length ?? 0} edition(s), dates ${dates[0]} … ${dates.at(-1)}`);
  console.info(`# range (${after}, ${to}], grades ${grades.join(",")}: ${pairs.length} missing pair(s)`);
  for (const p of pairs) console.info(p);
  console.info(`--last-lesson-date ${to}${pairs.length > 0 ? ` --allow-missing ${pairs.join(",")}` : ""}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`[allow-missing] refused: ${e instanceof Error ? e.message : "error"}`);
    process.exit(1);
  }
}
