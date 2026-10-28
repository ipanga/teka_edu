/**
 * `npm run db:bootstrap` - idempotent local bootstrap of the Teka roles and database.
 * Requires DATABASE_ADMIN_URL (local maintenance DB), TEKA_DB_NAME and the two role
 * passwords from the git-ignored .env. Prints no secret.
 */
import { ensureDatabase, ensureRoles, readRolePasswords } from "./roles";

async function main(): Promise<void> {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const dbName = process.env.TEKA_DB_NAME ?? "teka_dev";
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is required");
  await ensureRoles(adminUrl, readRolePasswords());
  const { created } = await ensureDatabase(adminUrl, dbName);
  console.info(`[bootstrap] roles teka_migrator/teka_app/teka_authz/teka_editor asserted; database ${dbName} ${created ? "created" : "already present"}`);
}

main().catch((e: unknown) => {
  console.error(`[bootstrap] failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
});
