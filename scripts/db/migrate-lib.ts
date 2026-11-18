import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { assertLocalDatabaseUrl, describeDatabaseUrl, LocalGuardError } from "../../src/server/config/local-guards";

export const MIGRATIONS_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/server/db/migrations");

/**
 * Applies the reviewed SQL migrations as the migrator role (object owner). Every pending
 * migration is applied in ONE transaction (drizzle-orm migrator): a failure leaves the
 * database exactly as it was. `folder` exists for the migration-safety tests only
 * (partial or deliberately broken copies in a temporary directory).
 */
export async function runMigrations(migratorUrl: string, folder: string = MIGRATIONS_FOLDER): Promise<{ applied: number; total: number }> {
  assertLocalDatabaseUrl(migratorUrl, "DATABASE_MIGRATOR_URL");
  if (describeDatabaseUrl(migratorUrl).user !== "teka_migrator") {
    throw new LocalGuardError("Migrations must run as the teka_migrator role");
  }
  const client = new pg.Client({ connectionString: migratorUrl, application_name: "teka-migrate" });
  await client.connect();
  try {
    return await runMigrationsOnClient(client, folder);
  } finally {
    await client.end();
  }
}

/**
 * The migration core on an already connected migrator client (OVH production readiness: the production CLI connects
 * through the pinned, TLS-verified configuration and checks the target's identity first, scripts/db/production/).
 * Callers own the guard: the local entry point above keeps its local-only URL checks.
 */
export async function runMigrationsOnClient(client: pg.Client, folder: string = MIGRATIONS_FOLDER): Promise<{ applied: number; total: number }> {
  const db = drizzle(client);
  const before = await countApplied(client);
  await migrate(db, { migrationsFolder: folder, migrationsSchema: "drizzle", migrationsTable: "__drizzle_migrations" });
  const after = await countApplied(client);
  return { applied: after - before, total: after };
}

export async function countApplied(client: pg.Client): Promise<number> {
  const exists = await client.query<{ t: string | null }>("select to_regclass('drizzle.__drizzle_migrations')::text as t");
  if (!exists.rows[0]?.t) return 0;
  const r = await client.query<{ n: string }>("select count(*)::text as n from drizzle.__drizzle_migrations");
  return Number(r.rows[0]?.n ?? 0);
}
