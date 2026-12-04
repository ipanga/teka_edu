/**
 * TEKA-V2-P03-B `tsx scripts/v2/pilot.ts [check|prepare|identity|publish-check] [--manifest <content/v2/pilot/*.json>] [--baseline <content/v2/pilot/*.json>]`
 *
 * Offline only: reads content/v2/foundations and content/v2/pilot, never a database, the network or an environment
 * variable, and writes nothing (results go to stdout, diagnostics to stderr).
 *
 *   check (default)  validates the package as an editable draft and prints one line per version, the package digest
 *                    and the publication blockers. Without --manifest it checks the REFERENCE package and requires
 *                    EXACTLY three versions (PS / MS / GS) planned in September 2026.
 *   prepare          same validation; prints JSON { identity, policy, revision, previews } for editorial review.
 *   identity         same validation; prints only the identity report (usable later as a --baseline).
 *   publish-check    validates in publish mode (pinned refs, exact approved media index, non-provisional) and reports.
 *                    It never seeds, publishes, approves or activates anything.
 *
 * --baseline <path> freezes the versions of an earlier identity report: a changed frozen version must take the next
 * version number. Seeding and publication are NOT commands here: they wait for the coordinator-settled storage SQL.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadFoundations } from "../../src/server/v2/planning/foundations";
import {
  checkPilotPackage,
  PILOT_AUTHORING_POLICY,
  PILOT_REFERENCE_MANIFEST,
  pilotContentPath,
  pilotContextFromFoundations,
  pilotIdentityReport,
  pilotPreviews,
  pilotReferenceIssues,
  pilotRevisionIssues,
  readPilotFile,
  readPilotSources,
  type PilotRevisionChange,
} from "../../src/server/v2/pilot/authoring";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COMMANDS = ["check", "prepare", "identity", "publish-check"] as const;
type Command = (typeof COMMANDS)[number];
type Args = { command: Command; manifest: string | null; baseline: string | null };

const TAG = "[v2-pilot]";

function parseArgs(argv: string[]): Args {
  const out: Args = { command: "check", manifest: null, baseline: null };
  argv.forEach((a, i) => {
    if (i > 0 && (argv[i - 1] === "--manifest" || argv[i - 1] === "--baseline")) return;
    if (a === "--manifest" || a === "--baseline") {
      const v = argv[i + 1];
      if (!v || !pilotContentPath.safeParse(v).success) throw new Error(`${a} needs a content/v2/pilot/<kebab-name>.json path`);
      out[a === "--manifest" ? "manifest" : "baseline"] = v;
    } else if (i === 0 && (a === "seed" || a === "publish")) {
      throw new Error(`'${a}' is not available: the pilot storage SQL is not settled; seeding and publication are coordinator-owned (docs/v2-phase03/AUTHORING.md). Use publish-check for a read-only readiness report.`);
    } else if (i === 0 && (COMMANDS as readonly string[]).includes(a)) out.command = a as Command;
    else throw new Error(`unknown argument ${a.slice(0, 40)}`);
  });
  return out;
}

function report(title: string, issues: readonly string[]): void {
  console.error(`${TAG} ${title} (${issues.length}):`);
  for (const i of issues.slice(0, 60)) console.error(`  - ${i}`);
  if (issues.length > 60) console.error(`  ... ${issues.length - 60} more`);
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  const ctx = pilotContextFromFoundations(loadFoundations(ROOT));
  const manifest = args.manifest ? readPilotFile(ROOT, args.manifest).json : structuredClone(PILOT_REFERENCE_MANIFEST);
  const sources = readPilotSources(ROOT, manifest);
  const mode = args.command === "publish-check" ? "publish" : "draft";
  const result = checkPilotPackage(sources, ctx, { mode });
  if (!result.ok) {
    report(mode === "publish" ? "not publishable" : "invalid package", result.issues);
    return 1;
  }
  const c = result.candidate;
  const reference = args.manifest ? [] : pilotReferenceIssues(c);
  if (reference.length > 0) {
    report("reference package expectations not met", reference);
    return 1;
  }
  let changes: PilotRevisionChange[] | null = null;
  if (args.baseline) {
    const parsed = pilotIdentityReport.safeParse(readPilotFile(ROOT, args.baseline).json);
    if (!parsed.success) {
      report("baseline is not a teka-v2-pilot-identity/1 report", parsed.error.issues.map((i) => `${i.path.map(String).join(".")}:${i.message}`));
      return 1;
    }
    const rev = pilotRevisionIssues(parsed.data, c.identity);
    if (rev.issues.length > 0) {
      report("frozen versions changed", rev.issues);
      return 1;
    }
    changes = rev.changes;
  }

  const digest = c.identity.packageSha256;
  switch (args.command) {
    case "prepare":
      process.stdout.write(`${JSON.stringify({ identity: c.identity, policy: PILOT_AUTHORING_POLICY, revision: changes, previews: pilotPreviews(c) }, null, 2)}\n`);
      return 0;
    case "identity":
      process.stdout.write(`${JSON.stringify(c.identity, null, 2)}\n`);
      return 0;
    case "publish-check":
      console.info(`${TAG} publishable package ${digest.slice(0, 12)} (${c.versions.length} versions); still inactive: nothing was written`);
      return 0;
    case "check": {
      const label = args.manifest ?? "reference package";
      console.info(`${TAG} valid draft ${label}, release ${c.manifest.releaseId}, calendar ${c.manifest.calendar.id}@${c.manifest.calendar.version}, package ${digest}`);
      for (const v of c.versions) {
        const kinds = [...new Set(v.lesson.activities.map((a) => a.kind))].join("+");
        console.info(
          `${TAG}   ${v.grade} ${v.key} ${v.plannedDate} "${v.lesson.titleFr}": ${v.lesson.activities.length} activities (${kinds}), ` +
            `objectives ${v.lesson.objectiveIds.join(",")}, ${new Set(v.mediaUses.map((u) => `${u.mediaId}@${u.version}`)).size} media (${v.pinning}), content ${v.identity.contentSha256.slice(0, 12)}`,
        );
      }
      if (changes) console.info(`${TAG} against baseline: ${changes.map((ch) => `${ch.key} ${ch.change}`).join(", ")}`);
      const pub = checkPilotPackage(sources, ctx, { mode: "publish" });
      if (pub.ok) console.info(`${TAG} publish-check: no blocker`);
      else console.info(`${TAG} publish-check: blocked (${pub.issues.length}): ${pub.issues.slice(0, 8).join("; ")}${pub.issues.length > 8 ? "; ..." : ""}`);
      return 0;
    }
  }
}

try {
  process.exitCode = main();
} catch (e: unknown) {
  console.error(`${TAG} failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exitCode = 1;
}
