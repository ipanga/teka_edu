/**
 * PURE helpers of scripts/db/production/run.ts (unit-tested): strict argument parsing (every option at most once,
 * unknown / duplicate / conflicting options refused before any connection, values never echoed) and the single
 * failure line (a fixed code, the error class name and an allow-listed SQLSTATE / constraint name; never a driver
 * message, which can carry query text or parameters, nor a typed address).
 */
import { EDITORIAL_PROVISION_MESSAGES, EditorialProvisionRefused } from "../../operator/provision-editorial-lib";
import { sqlStateOf } from "../../operator/safe-output";
import { InputCancelled } from "../../operator/tty";
import { ProductionDbError } from "./production-db";
import { validateExtension, validateProgramme, type ProgrammeCommand } from "./programme-lib";

const HEX64 = /^[0-9a-f]{64}$/;
/** A migration tag of the drizzle journal, e.g. 0026_v2_release. */
const MIGRATION_TAG = /^[0-9]{4}_[a-z0-9_]{1,60}$/;

export type ParsedCommand =
  | { op: "verify" }
  | { op: "curriculum" }
  | { op: "migrate"; fresh: true; expectFinalTag: string; acceptChangedApplied: string[] }
  | { op: "migrate"; fresh: false; backup: string; expectFinalTag: string; acceptChangedApplied: string[] }
  | { op: "seal"; execute: boolean }
  | { op: "provision-role"; execute: boolean; role: string; reason: string; operator: string }
  | { op: "pilot-programme"; programme: ProgrammeCommand };

const usage = (issue: string) => new ProductionDbError("usage", [issue]);

export function parseCommand(argv: readonly string[]): ParsedCommand {
  const [op, ...rest0] = argv;
  // pilot-programme takes its action as the first word: record | extend | remove | verify (Phase 09-A review #15 MAJOR-1; extend: Phase 10-A).
  const action = op === "pilot-programme" ? rest0[0] : undefined;
  const rest = op === "pilot-programme" ? rest0.slice(1) : rest0;
  const flags = new Map<string, string | true>();
  // TD-88: --allow-missing is the one repeatable option (each value GRADE:YYYY-MM-DD or a comma-separated list).
  const allowMissing: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    let name: string;
    let value: string | true;
    if (a.startsWith("--backup-sha256=")) {
      name = "--backup-sha256";
      value = a.slice("--backup-sha256=".length);
    } else if (a.startsWith("--accept-changed-applied=")) {
      name = "--accept-changed-applied";
      value = a.slice("--accept-changed-applied=".length);
    } else if (a.startsWith("--expect-final-tag=")) {
      name = "--expect-final-tag";
      value = a.slice("--expect-final-tag=".length);
    } else if (a === "--allow-unpublished") {
      // TD-88 (owner decision 2026-12-12): the whole-range switch is withdrawn; refused with the replacement named, so an
      // operator copying an earlier runbook line gets a clear answer instead of « unknown argument ».
      throw usage("--allow-unpublished is withdrawn (TD-88): list each accepted unpublished lesson day with --allow-missing GRADE:YYYY-MM-DD (repeatable or comma-separated); the list must equal the missing set");
    } else if (a === "--allow-missing") {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith("--")) throw usage(`${a} needs a value`);
      allowMissing.push(next);
      i++;
      continue;
    } else if (a === "--fresh" || a === "--execute" || a === "--allow-shrink") {
      name = a;
      value = true;
    } else if (
      a === "--role" || a === "--reason" || a === "--operator" || a === "--expect-final-tag" || a === "--accept-changed-applied" ||
      a === "--starts-on" || a === "--recorded-by" || a === "--reference" || a === "--last-lesson-date"
    ) {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith("--")) throw usage(`${a} needs a value`);
      name = a;
      value = next;
      i++;
    } else {
      throw usage("unknown argument");
    }
    if (flags.has(name)) throw usage(`${name} is given more than once`);
    flags.set(name, value);
  }
  const allow = (names: readonly string[]) => {
    for (const k of flags.keys()) if (!names.includes(k)) throw usage(`${k} does not apply to this operation`);
    if (allowMissing.length > 0 && !names.includes("--allow-missing")) throw usage("--allow-missing does not apply to this operation");
  };
  switch (op) {
    case "verify":
    case "curriculum":
      allow([]);
      return { op };
    case "migrate": {
      allow(["--fresh", "--backup-sha256", "--expect-final-tag", "--accept-changed-applied"]);
      const fresh = flags.has("--fresh");
      const backup = flags.get("--backup-sha256");
      const expectFinalTag = flags.get("--expect-final-tag");
      if (fresh === (backup !== undefined)) throw usage("migrate needs exactly one of --fresh or --backup-sha256=<64 hex>");
      // Review R-02: the target is pinned; a tree carrying a later migration is refused before any change.
      if (typeof expectFinalTag !== "string" || !MIGRATION_TAG.test(expectFinalTag)) throw usage("migrate needs --expect-final-tag <NNNN_name> (the last migration this release may apply)");
      // Second review R1: the exact list of applied tags whose recorded digest may differ from this tree's file.
      const accept = flags.get("--accept-changed-applied");
      let acceptChangedApplied: string[] = [];
      if (accept !== undefined) {
        acceptChangedApplied = typeof accept === "string" ? accept.split(",") : [];
        if (acceptChangedApplied.length === 0 || acceptChangedApplied.some((t) => !MIGRATION_TAG.test(t)) || new Set(acceptChangedApplied).size !== acceptChangedApplied.length) {
          throw usage("--accept-changed-applied must list distinct NNNN_name tags, comma-separated");
        }
        if (fresh) throw usage("--accept-changed-applied does not apply to --fresh (nothing is applied yet)");
      }
      if (fresh) return { op, fresh: true, expectFinalTag, acceptChangedApplied };
      if (typeof backup !== "string" || !HEX64.test(backup)) throw usage("--backup-sha256 must be 64 lower-case hex characters");
      return { op, fresh: false, backup, expectFinalTag, acceptChangedApplied };
    }
    case "seal":
      allow(["--execute"]);
      return { op, execute: flags.has("--execute") };
    case "provision-role": {
      allow(["--execute", "--role", "--reason", "--operator"]);
      const role = flags.get("--role");
      const reason = flags.get("--reason");
      const operator = flags.get("--operator");
      if (typeof role !== "string" || typeof reason !== "string" || typeof operator !== "string") throw usage("provision-role needs --role, --reason and --operator");
      return { op, execute: flags.has("--execute"), role, reason, operator };
    }
    case "pilot-programme": {
      if (action === "verify") {
        allow([]);
        return { op, programme: { action, execute: false } };
      }
      if (action === "remove") {
        allow(["--execute"]);
        return { op, programme: { action, execute: flags.has("--execute") } };
      }
      if (action === "record") {
        allow(["--execute", "--starts-on", "--last-lesson-date", "--recorded-by", "--reference", "--allow-missing", "--allow-shrink"]);
        const startsOn = flags.get("--starts-on");
        const last = flags.get("--last-lesson-date");
        const recordedBy = flags.get("--recorded-by");
        const reference = flags.get("--reference");
        if (typeof startsOn !== "string" || typeof recordedBy !== "string" || typeof reference !== "string") throw usage("pilot-programme record needs --starts-on, --recorded-by and --reference");
        const lastLessonDate = typeof last === "string" ? last : undefined;
        return { op, programme: { action, execute: flags.has("--execute"), ...validateProgramme({ startsOn, lastLessonDate, recordedBy, reference, allowMissing, allowShrink: flags.has("--allow-shrink") }) } };
      }
      if (action === "extend") {
        // Phase 10-A: only the last lesson date moves (later); allowed while the pilot runs (programme-lib.ts).
        allow(["--execute", "--last-lesson-date", "--recorded-by", "--reference", "--allow-missing"]);
        const last = flags.get("--last-lesson-date");
        const recordedBy = flags.get("--recorded-by");
        const reference = flags.get("--reference");
        if (typeof last !== "string" || typeof recordedBy !== "string" || typeof reference !== "string") throw usage("pilot-programme extend needs --last-lesson-date, --recorded-by and --reference");
        return { op, programme: { action, execute: flags.has("--execute"), ...validateExtension({ lastLessonDate: last, recordedBy, reference, allowMissing }) } };
      }
      throw usage("pilot-programme needs record, extend, remove or verify");
    }
    default:
      throw usage("operation must be verify, migrate, curriculum, seal, provision-role or pilot-programme");
  }
}

export type JournalMigration = { tag: string; when: number; hash: string };
export type AppliedMigration = { hash: string; createdAt: number };

/**
 * Review R-02: the target pin of `run.ts migrate`, decided BEFORE any change (pure; unit-tested).
 * drizzle applies every journal entry whose `when` is later than the database's newest `created_at`, so after the run
 * the database head is the journal's last entry. Refused when:
 *   - the repository journal's last tag is not the expected one (this tree would apply more, or less, than authorized),
 *     or its last entry is not the one with the greatest `when` (second review R6);
 *   - an applied migration (by created_at) is unknown to this journal, which includes a database head past the tag;
 *   - an applied migration recorded another digest than this tree's file (second review R1), unless the operator lists
 *     EXACTLY those tags in `acceptChangedApplied` (--accept-changed-applied=<tag,...>; any other list is refused);
 *   - nothing is pending and the database head itself has another digest (second review R2: the post-run head check
 *     could never pass, so it is refused here, before any change, whatever the override).
 * Returns the tags that would be applied (possibly none) and the accepted digest mismatches.
 */
export function planMigrationTarget(
  journal: readonly JournalMigration[],
  applied: readonly AppliedMigration[],
  expectFinalTag: string,
  acceptChangedApplied: readonly string[] = [],
): { pending: string[]; head: string; digestMismatches: string[] } {
  const last = journal[journal.length - 1];
  if (!last) throw new ProductionDbError("target_mismatch", ["the repository journal is empty"]);
  if (last.tag !== expectFinalTag) throw new ProductionDbError("target_mismatch", [`the repository journal ends at ${last.tag}, not at the expected ${expectFinalTag}; nothing was changed`]);
  if (journal.some((j) => j.when >= last.when && j !== last)) throw new ProductionDbError("target_mismatch", ["the repository journal's last entry does not have the greatest timestamp; nothing was changed"]);
  const digestMismatches: string[] = [];
  for (const a of applied) {
    const j = journal.find((x) => x.when === a.createdAt);
    if (!j) throw new ProductionDbError("target_mismatch", ["the database records a migration this journal does not contain (it may be past the expected tag); nothing was changed"]);
    if (j.hash !== a.hash) digestMismatches.push(j.tag);
  }
  const dbHead = applied.reduce((m, a) => Math.max(m, a.createdAt), 0);
  const pending = journal.filter((j) => j.when > dbHead).map((j) => j.tag);
  if (pending.length === 0 && digestMismatches.includes(last.tag)) {
    throw new ProductionDbError("digest_mismatch", [`the database head ${last.tag} was applied from another file than this tree's; nothing was changed`]);
  }
  const sorted = (x: readonly string[]) => [...x].sort().join(",");
  if (sorted(digestMismatches) !== sorted(acceptChangedApplied)) {
    throw new ProductionDbError("digest_mismatch", [
      digestMismatches.length
        ? `applied file(s) changed since they were applied: ${[...digestMismatches].sort().join(", ")}; review the change, then list exactly these tags in --accept-changed-applied; nothing was changed`
        : "--accept-changed-applied lists tags whose recorded digest matches this tree; nothing was changed",
    ]);
  }
  return { pending, head: last.tag, digestMismatches };
}

/** Verified after the run: the database head must be exactly the expected tag (its created_at and digest). */
export function assertMigrationHead(journal: readonly JournalMigration[], applied: readonly AppliedMigration[], expectFinalTag: string): void {
  const want = journal.find((j) => j.tag === expectFinalTag);
  const head = [...applied].sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!want || !head || head.createdAt !== want.when || head.hash !== want.hash) {
    throw new ProductionDbError("target_mismatch", [`after migration the database head is not ${expectFinalTag}; stop and follow the runbook`]);
  }
}

/** Static texts of the production first-role refusals (the shared local table plus the production-only codes). */
export const PRODUCTION_ROLE_MESSAGES: Readonly<Record<string, string>> = {
  ...EDITORIAL_PROVISION_MESSAGES,
  role_not_provisionable: "Only editorial_owner, pedagogical_admin or superadmin can be provisioned by this command.",
  fictional_in_canonical: "A fictional .test account cannot hold a production role.",
  purpose_not_production: "This database is not sealed canonical_production (run seal first, on the fresh database).",
};

const SAFE_NAME = /^[a-z][a-z0-9_]{0,62}$/;

export function failureLine(e: unknown): string {
  if (e instanceof ProductionDbError) return `[production-db] refused: ${e.message}`;
  if (e instanceof EditorialProvisionRefused || e instanceof InputCancelled) {
    const msg = Object.hasOwn(PRODUCTION_ROLE_MESSAGES, e.code) ? PRODUCTION_ROLE_MESSAGES[e.code] : "refused";
    return `[production-db] refused (${e.code}): ${msg}`;
  }
  const state = sqlStateOf(e);
  const constraint = (e as { constraint?: unknown } | null)?.constraint;
  const name = e instanceof Error && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : "Error";
  return `[production-db] failed (${name}${state ? `, sqlstate ${state}` : ""}${typeof constraint === "string" && SAFE_NAME.test(constraint) ? `, constraint ${constraint}` : ""}): details withheld`;
}
