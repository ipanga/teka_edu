/**
 * npm run operator:revoke-staff -- --email <adult@exemple.test> --role <superadmin|pedagogical_admin|editorial_owner> \
 *   --reason "<why>" --operator "<who>" [--execute --confirm <adult@exemple.test>]
 *
 * Local-only (Phase 07-C). Dry run unless --execute is given. See revoke-staff-lib.ts.
 */
import { parseArgs } from "node:util";
import { revokeStaff, RevokeRefused } from "./revoke-staff-lib";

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
    throw new RevokeRefused("missing_arguments", "--email, --role, --reason and --operator are required");
  }
  const outcome = await revokeStaff({
    migratorUrl,
    email: values.email,
    role: values.role,
    reason: values.reason,
    operator: values.operator,
    execute: values.execute ?? false,
    confirm: values.confirm,
  });
  console.info(`[revoke] ${JSON.stringify(outcome)}`);
  if (outcome.status === "dry_run") console.info("[revoke] dry run: nothing changed. Add --execute --confirm <email> to apply.");
  if (outcome.status === "revoked") console.info("[revoke] every session of the adult has ended; the role no longer applies from the next request.");
}

main().catch((e: unknown) => {
  const code = e instanceof RevokeRefused ? e.code : "error";
  console.error(`[revoke] refused (${code}): ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(2);
});
