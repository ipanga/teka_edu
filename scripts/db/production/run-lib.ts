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

const HEX64 = /^[0-9a-f]{64}$/;

export type ParsedCommand =
  | { op: "verify" }
  | { op: "curriculum" }
  | { op: "migrate"; fresh: true }
  | { op: "migrate"; fresh: false; backup: string }
  | { op: "seal"; execute: boolean }
  | { op: "provision-role"; execute: boolean; role: string; reason: string; operator: string };

const usage = (issue: string) => new ProductionDbError("usage", [issue]);

export function parseCommand(argv: readonly string[]): ParsedCommand {
  const [op, ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    let name: string;
    let value: string | true;
    if (a.startsWith("--backup-sha256=")) {
      name = "--backup-sha256";
      value = a.slice("--backup-sha256=".length);
    } else if (a === "--fresh" || a === "--execute") {
      name = a;
      value = true;
    } else if (a === "--role" || a === "--reason" || a === "--operator") {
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
  };
  switch (op) {
    case "verify":
    case "curriculum":
      allow([]);
      return { op };
    case "migrate": {
      allow(["--fresh", "--backup-sha256"]);
      const fresh = flags.has("--fresh");
      const backup = flags.get("--backup-sha256");
      if (fresh === (backup !== undefined)) throw usage("migrate needs exactly one of --fresh or --backup-sha256=<64 hex>");
      if (fresh) return { op, fresh: true };
      if (typeof backup !== "string" || !HEX64.test(backup)) throw usage("--backup-sha256 must be 64 lower-case hex characters");
      return { op, fresh: false, backup };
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
    default:
      throw usage("operation must be verify, migrate, curriculum, seal or provision-role");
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
