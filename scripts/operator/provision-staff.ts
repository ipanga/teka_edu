/**
 * npm run operator:provision-staff -- --email <adult@exemple.test> --role superadmin \
 *   --reason "<why>" --operator "<who>" [--execute --confirm <adult@exemple.test>]
 *
 * Local-only (Phase 3A). Dry run unless --execute is given. See provision-lib.ts.
 */
import { parseArgs } from "node:util";
import { provisionStaff, ProvisionRefused } from "./provision-lib";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      role: { type: "string" },
      reason: { type: "string" },
      operator: { type: "string" },
      execute: { type: "boolean", default: false },
      confirm: { type: "string" },
    },
    strict: true,
  });
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  if (!migratorUrl) throw new Error("DATABASE_MIGRATOR_URL is required");
  if (!values.email || !values.role || !values.reason || !values.operator) {
    throw new ProvisionRefused("missing_arguments", "--email, --role, --reason and --operator are required");
  }
  const outcome = await provisionStaff({
    migratorUrl,
    email: values.email,
    role: values.role,
    reason: values.reason,
    operator: values.operator,
    execute: values.execute ?? false,
    confirm: values.confirm,
  });
  console.info(`[provision] ${JSON.stringify(outcome)}`);
  if (outcome.status === "dry_run") console.info("[provision] dry run: nothing changed. Add --execute --confirm <email> to apply.");
  console.info("[provision] note: the adult must enrol a second factor at the next sign-in (the grant stays pending_mfa_enrollment; qualification is derived); staff functions stay unavailable in Phase 3B.");
}

main().catch((e: unknown) => {
  const code = e instanceof ProvisionRefused ? e.code : "error";
  console.error(`[provision] refused (${code}): ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(2);
});
