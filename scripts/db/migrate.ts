/** `npm run db:migrate` - apply reviewed SQL migrations to the local database. */
import { runMigrations } from "./migrate-lib";

async function main(): Promise<void> {
  const url = process.env.DATABASE_MIGRATOR_URL;
  if (!url) throw new Error("DATABASE_MIGRATOR_URL is required");
  const { applied, total } = await runMigrations(url);
  console.info(`[migrate] applied ${applied} new migration(s); ${total} recorded in total`);
}

main().catch((e: unknown) => {
  console.error(`[migrate] failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
});
