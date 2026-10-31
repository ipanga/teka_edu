/**
 * npm run operator:prepare-rehearsal-db [-- --execute]
 *
 * Phase 3E B (Root gate 05 item 4): prepares the ONE labelled rehearsal database of the E stack,
 * teka_e2e_editorial_rehearsal (a strictly disposable name), for the separate rehearsal-app
 * (compose.phase3e.yaml, profile "rehearsal", 127.0.0.1:3007). AUTHORED ONLY in this gate: the
 * actual creation is a later, Root-authorised step (docs/phase3e/OPERATOR_COMMANDS.md).
 *
 * In order, refusing at the first problem: the database is created if it does not exist (owner
 * teka_migrator, CONNECT for the runtime role only), the reviewed migrations are applied, the
 * accepted curriculum is imported, then the database is SEALED canonical_rehearsal (the seal
 * itself refuses a database that already holds an account, content, mail or audit, and any name
 * other than a strictly disposable one). It never touches teka_dev, another database, an account,
 * a grant or content; it prints names, counts and the SQL class only. Dry run unless --execute. A
 * failure prints only an allow-listed refusal code with a static message, or "unexpected_error"
 * (safe-output.ts, Native05b): never an error message, which can carry a role password or a URL.
 */
import { parseArgs } from "node:util";
import { assertDisposableDatabaseName } from "../../src/server/config/local-guards";
import { importCurriculum } from "../curriculum/import-lib";
import { runMigrations } from "../db/migrate-lib";
import { ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../db/roles";
import { safeFailureLine } from "./safe-output";
import { SEAL_MESSAGES, sealDatabasePurpose, SealRefused, sealRefusalCode } from "./seal-purpose-lib";

export const REHEARSAL_DATABASE = "teka_e2e_editorial_rehearsal";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { execute: { type: "boolean", default: false } }, strict: true, allowPositionals: false });
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) throw new SealRefused("admin_url_required", "DATABASE_ADMIN_URL is required");
  assertDisposableDatabaseName(REHEARSAL_DATABASE);
  if (!values.execute) {
    console.info(`[prepare-rehearsal-db] dry run: would create (if missing), migrate, import the curriculum into and seal ${REHEARSAL_DATABASE} as canonical_rehearsal. Nothing changed.`);
    return;
  }
  const passwords = readRolePasswords();
  await ensureRoles(adminUrl, passwords);
  const { created } = await ensureDatabase(adminUrl, REHEARSAL_DATABASE);
  const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, REHEARSAL_DATABASE);
  const m = await runMigrations(migratorUrl);
  await importCurriculum(migratorUrl);
  const sealed = await sealDatabasePurpose({ migratorUrl, purpose: "canonical_rehearsal", execute: true });
  console.info(`[prepare-rehearsal-db] ${JSON.stringify({ database: REHEARSAL_DATABASE, created, migrations: m, seal: sealed.status, class: sealed.currentClass })}`);
}

main().catch((e: unknown) => {
  console.error(safeFailureLine("prepare-rehearsal-db", e, sealRefusalCode, SEAL_MESSAGES));
  process.exit(2);
});
