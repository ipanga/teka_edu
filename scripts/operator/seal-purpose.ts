/**
 * npm run operator:seal-purpose -- --purpose canonical_rehearsal|canonical_local [--execute]
 *
 * Phase 3E one-time database purpose seal (see seal-purpose-lib.ts). Dry run unless --execute (the
 * dry run lists every failing precondition of the seal guard as observed now; it reserves nothing).
 * canonical_local additionally requires an interactive terminal and the database name typed by the
 * operator (an accidental flag or script cannot seal the genuine local database); Ctrl+C cancels.
 * Prints the database name, the purpose and the SQL class only. A failure prints only an
 * allow-listed refusal code with a static message, or "unexpected_error" (safe-output.ts).
 */
import { parseArgs } from "node:util";
import { describeDatabaseUrl } from "../../src/server/config/local-guards";
import { SEAL_MESSAGES, sealDatabasePurpose, SealRefused, sealRefusalCode } from "./seal-purpose-lib";
import { safeFailureLine } from "./safe-output";
import { askAll } from "./tty";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { purpose: { type: "string" }, execute: { type: "boolean", default: false } },
    strict: true,
    allowPositionals: false,
  });
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  if (!migratorUrl) throw new SealRefused("migrator_url_required", "DATABASE_MIGRATOR_URL is required");
  if (!values.purpose) throw new SealRefused("missing_arguments", "--purpose is required");
  if (values.execute && values.purpose === "canonical_local") {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new SealRefused("tty_required", "Sealing canonical_local requires an interactive terminal");
    const [typed = ""] = await askAll([{ text: "Tapez le nom de la base à sceller définitivement pour le contenu réel local : ", hidden: false }]);
    if (typed.trim() !== describeDatabaseUrl(migratorUrl).database) throw new SealRefused("confirmation_mismatch", "The typed database name does not match");
  }
  const outcome = await sealDatabasePurpose({ migratorUrl, purpose: values.purpose, execute: values.execute ?? false });
  console.info(`[seal-purpose] ${JSON.stringify(outcome)}`);
  if (outcome.status === "dry_run") {
    console.info("[seal-purpose] dry run: nothing changed and nothing is reserved (a later write can still make the seal refuse). The seal is permanent; re-run with --execute only when authorised.");
  }
}

main().catch((e: unknown) => {
  console.error(safeFailureLine("seal-purpose", e, sealRefusalCode, SEAL_MESSAGES));
  process.exit(2);
});
