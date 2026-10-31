/**
 * npm run operator:provision-editorial -- --role editorial_owner --reason "<why>" --operator "<who>" [--execute]
 *
 * Phase 3E local editorial provisioning (see provision-editorial-lib.ts). Interactive and TTY-ONLY:
 * the account address is typed in the terminal (never an argument, so never in the shell history or
 * the process list) WITHOUT being echoed (Native05b: masked entry, also for the confirmation), re-typed
 * for --execute, and the operator types the participation statement while the person who chose the
 * account is present. Ctrl+C cancels before any database work. Dry run unless --execute. Prints the
 * outcome with the adult's pseudonymous id only. A failure prints only an allow-listed refusal code
 * with a static message, or "unexpected_error" (scripts/operator/safe-output.ts): never an error's
 * message, cause, detail, stack, query, parameters or URL, which can contain the typed address.
 */
import { parseArgs } from "node:util";
import { EDITORIAL_PROVISION_MESSAGES, EditorialProvisionRefused, PARTICIPATION_STATEMENT, provisionEditorialRole, provisionRefusalCode } from "./provision-editorial-lib";
import { safeFailureLine } from "./safe-output";
import { askAll } from "./tty";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      role: { type: "string" },
      reason: { type: "string" },
      operator: { type: "string" },
      execute: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new EditorialProvisionRefused("tty_required", "interactive terminal required");
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  if (!migratorUrl) throw new EditorialProvisionRefused("migrator_url_required", "DATABASE_MIGRATOR_URL is required");
  if (!values.role || !values.reason || !values.operator) throw new EditorialProvisionRefused("missing_arguments", "arguments required");
  const execute = values.execute ?? false;
  const [email = "", confirm] = await askAll([
    { text: "Adresse du compte existant choisi par la personne (la saisie reste masquée) : ", hidden: true },
    ...(execute ? [{ text: "Retapez la même adresse (saisie masquée) : ", hidden: true }] : []),
  ]);
  let participation: string | undefined;
  if (execute) {
    process.stdout.write(`\nRecopiez exactement la déclaration suivante, uniquement si la personne est présente et a choisi ce compte :\n  ${PARTICIPATION_STATEMENT}\n`);
    [participation] = await askAll([{ text: "> ", hidden: false }]);
  }
  const outcome = await provisionEditorialRole({ migratorUrl, email, confirm, participation, role: values.role, reason: values.reason, operator: values.operator, execute });
  console.info(`[provision-editorial] ${JSON.stringify(outcome)}`);
  if (outcome.status === "dry_run") console.info("[provision-editorial] dry run: nothing changed. Re-run with --execute to apply.");
  if (outcome.status === "granted") {
    console.info(
      "[provision-editorial] next, by the person only: sign in with their own password, enrol their authenticator (TOTP) and keep the recovery codes; the role stays unusable until then.",
    );
  }
}

main().catch((e: unknown) => {
  console.error(safeFailureLine("provision-editorial", e, provisionRefusalCode, EDITORIAL_PROVISION_MESSAGES));
  process.exit(2);
});
