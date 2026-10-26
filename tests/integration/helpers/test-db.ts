/**
 * Disposable PostgreSQL databases for integration tests (real PostgreSQL 17, real
 * roles, real reviewed migrations). Name-guarded: only teka_test_<random> databases are
 * created and dropped; the dev database is never touched.
 */
import { randomBytes } from "node:crypto";
import { assertDisposableDatabaseName } from "@/server/config/local-guards";
import { createDbHandle } from "@/server/db/client";
import { runMigrations } from "../../../scripts/db/migrate-lib";
import { APP_ROLE, dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../../scripts/db/roles";

export type TestDb = {
  name: string;
  appUrl: string;
  migratorUrl: string;
  adminUrl: string;
  handle: ReturnType<typeof createDbHandle>;
  /** Separate pools for role-permission tests. */
  migratorHandle: () => ReturnType<typeof createDbHandle>;
  drop: () => Promise<void>;
};

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required for integration tests (run them through the compose "tools" service)`);
  return v;
}

export async function createTestDb(label: string): Promise<TestDb> {
  const adminUrl = requireEnv("DATABASE_ADMIN_URL");
  const passwords = readRolePasswords();
  const name = `teka_test_${label.replace(/[^a-z0-9]/g, "").slice(0, 16)}_${randomBytes(4).toString("hex")}`;
  assertDisposableDatabaseName(name);
  await ensureRoles(adminUrl, passwords);
  await ensureDatabase(adminUrl, name);
  const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, name);
  const appUrl = roleUrl(adminUrl, APP_ROLE, passwords.app, name);
  await runMigrations(migratorUrl);
  const handle = createDbHandle(appUrl, 8);
  const extra: ReturnType<typeof createDbHandle>[] = [];
  return {
    name,
    appUrl,
    migratorUrl,
    adminUrl,
    handle,
    migratorHandle: () => {
      const h = createDbHandle(migratorUrl, 2);
      extra.push(h);
      return h;
    },
    drop: async () => {
      await handle.pool.end();
      for (const h of extra) await h.pool.end();
      await dropDisposableDatabase(adminUrl, name);
    },
  };
}
