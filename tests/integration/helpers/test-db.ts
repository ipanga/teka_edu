/**
 * Disposable PostgreSQL databases for integration tests (real PostgreSQL 17, real
 * roles, real reviewed migrations). Name-guarded: only teka_test_<random> databases are
 * created and dropped; the dev database is never touched.
 */
import { randomBytes } from "node:crypto";
import { assertDisposableDatabaseName, assertLocalAdminUrl } from "@/server/config/local-guards";
import { createDbHandle } from "@/server/db/client";
import { importCurriculum } from "../../../scripts/curriculum/import-lib";
import { runMigrations } from "../../../scripts/db/migrate-lib";
import { APP_ROLE, dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../../scripts/db/roles";

export type TestDb = {
  name: string;
  appUrl: string;
  migratorUrl: string;
  adminUrl: string;
  /** Superuser URL of THIS disposable database (privileged fixture; see fixtureHandle). */
  fixtureUrl: string;
  handle: ReturnType<typeof createDbHandle>;
  /** Separate pools for role-permission tests. */
  migratorHandle: () => ReturnType<typeof createDbHandle>;
  /**
   * PRIVILEGED TEST FIXTURE (Phase 3B.1, decision D8): the local superuser teka_admin on
   * this disposable teka_test_* database only. Under FORCE ROW LEVEL SECURITY the
   * migrator (table owner) sees no household-zone row, so fixtures that must ARRANGE a
   * state no 3B.1 service can reach yet (e.g. a caregiver membership/grant before the
   * 3B.2 invitations) or READ ground truth (counts proving nothing was written) use this
   * connection. It bypasses RLS by definition and is NEVER used for an authorisation
   * assertion: every RLS assertion runs as the restricted runtime role teka_app.
   */
  fixtureHandle: () => ReturnType<typeof createDbHandle>;
  drop: () => Promise<void>;
};

/** Superuser URL of a disposable test database (name-guarded; local admin URL only). */
export function disposableFixtureUrl(adminUrl: string, dbName: string): string {
  assertDisposableDatabaseName(dbName);
  assertLocalAdminUrl(adminUrl);
  const u = new URL(adminUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required for integration tests (run them through the compose "tools" service)`);
  return v;
}

/**
 * `migrate` (default true) applies every reviewed migration; `curriculum` (default: same as
 * `migrate`) then imports the accepted curriculum projection exactly as the migrate service
 * and CI do (Phase 3C.1), so every test database holds the canonical sealed revision and
 * zero lessons.
 */
export async function createTestDb(label: string, opts: { migrate?: boolean; curriculum?: boolean } = {}): Promise<TestDb> {
  const adminUrl = requireEnv("DATABASE_ADMIN_URL");
  const passwords = readRolePasswords();
  const name = `teka_test_${label.replace(/[^a-z0-9_]/g, "").slice(0, 16)}_${randomBytes(4).toString("hex")}`;
  assertDisposableDatabaseName(name);
  await ensureRoles(adminUrl, passwords);
  await ensureDatabase(adminUrl, name);
  const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, name);
  const appUrl = roleUrl(adminUrl, APP_ROLE, passwords.app, name);
  if (opts.migrate !== false) await runMigrations(migratorUrl);
  if (opts.curriculum ?? opts.migrate !== false) await importCurriculum(migratorUrl);
  const handle = createDbHandle(appUrl, 8);
  const extra: ReturnType<typeof createDbHandle>[] = [];
  const fixtureUrl = disposableFixtureUrl(adminUrl, name);
  let fixture: ReturnType<typeof createDbHandle> | null = null;
  return {
    name,
    appUrl,
    migratorUrl,
    adminUrl,
    fixtureUrl,
    handle,
    migratorHandle: () => {
      const h = createDbHandle(migratorUrl, 2);
      extra.push(h);
      return h;
    },
    fixtureHandle: () => {
      if (!fixture) {
        fixture = createDbHandle(fixtureUrl, 2);
        extra.push(fixture);
      }
      return fixture;
    },
    drop: async () => {
      await handle.pool.end();
      for (const h of extra) await h.pool.end();
      await dropDisposableDatabase(adminUrl, name);
    },
  };
}
