/**
 * TEKA-V2-P02-C3 `tsx scripts/v2/foundations.ts [--release <path>] [--grades <path>] [--calendar <path>] [--check]`
 *
 * Imports (or idempotently re-verifies) the preplaced V2 foundations package as a DRAFT release: provisional
 * objectives with their official source references, explicit prerequisite edges, grade progression roles, the grade
 * registry and the reference DRC calendar. No lesson, no media, no approval, no assignment, no publication: this path
 * has no publish option at all.
 *
 * Runs ONLY with TEKA_ENV=test|ci, TEKA_V2_FOUNDATION=fixture and DATABASE_MIGRATOR_URL naming a local disposable
 * teka_test_* / teka_e2e_* database as teka_migrator (src/server/v2/application/importer.ts checks all of it, then the
 * actual connection). `--check` validates the sources and prints the counts without connecting to any database.
 * Prints identifiers and counts only (no URL, secret or row value).
 */
import { calendarWitness, packageDigest, readFoundationsPackage, V2_FOUNDATIONS_REFERENCE, V2ImportError, importV2Package, type V2ImportPackage } from "../../src/server/v2/application/importer";

type Args = { release?: string; grades?: string; calendar?: string; check: boolean };

function parseArgs(argv: string[]): Args {
  const out: Args = { check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--check") out.check = true;
    else if (a === "--release" || a === "--grades" || a === "--calendar") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) throw new Error(`${a} needs a content/v2 path`);
      out[a.slice(2) as "release" | "grades" | "calendar"] = v;
    } else throw new Error(`unknown argument ${a.slice(0, 40)}`);
  }
  return out;
}

/** The preplaced sources must reproduce the reference counts (230 objectives, 305 / 213 / 189 days, 66 slots). */
function assertReference(pkg: V2ImportPackage): ReturnType<typeof calendarWitness> {
  const w = calendarWitness(pkg.calendar!.config, pkg.release.gradeCodes);
  const got = { objectives: pkg.objectives.length, calendarDays: w.days, eligibleDefault: w.eligibleDefault, eligibleExcludingVacation: w.eligibleExcludingVacation, firstMonthSlotCapacity: w.firstMonthSlotCapacity };
  const bad = (Object.keys(V2_FOUNDATIONS_REFERENCE) as (keyof typeof V2_FOUNDATIONS_REFERENCE)[]).filter((k) => got[k] !== V2_FOUNDATIONS_REFERENCE[k]);
  if (bad.length > 0) throw new V2ImportError("validation_failed", `reference counts differ: ${bad.map((k) => `${k} ${got[k]}!=${V2_FOUNDATIONS_REFERENCE[k]}`).join(", ")}`);
  return w;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const pkg = readFoundationsPackage(undefined, { release: args.release, grades: args.grades, calendar: args.calendar });
  const w = assertReference(pkg);
  const summary =
    `${pkg.objectives.length} provisional objectives, ${pkg.prerequisites.edges.length} prerequisite edges, grades ${pkg.release.gradeCodes.join("/")}, ` +
    `calendar ${pkg.calendar!.config.id}@${pkg.calendar!.config.version}: ${w.days} days, ${w.eligibleDefault} eligible (${w.eligibleExcludingVacation} excluding vacations), ` +
    `${w.firstMonthSlotCapacity} ${w.firstMonth} grade/date slots of capacity; 0 lessons`;
  if (args.check) {
    console.info(`[v2-foundations] valid release ${pkg.release.releaseId}, package ${packageDigest(pkg).slice(0, 12)}: ${summary}`);
    return;
  }
  const url = process.env.DATABASE_MIGRATOR_URL;
  if (!url) throw new Error("DATABASE_MIGRATOR_URL is required");
  const r = await importV2Package(url, pkg, { env: process.env });
  console.info(
    `[v2-foundations] ${r.status} ${r.releaseId} (${r.releaseStatus}), package ${r.packageSha256.slice(0, 12)}: ${summary}; ` +
      `${r.counts.progressionSteps} progression steps, ${r.counts.sourceReferences} source references` +
      (r.insertedGrades.length > 0 ? `; new grades ${r.insertedGrades.join("/")}` : ""),
  );
}

main().catch((e: unknown) => {
  console.error(`[v2-foundations] failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
});
