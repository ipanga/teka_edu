/**
 * Local PostgreSQL bootstrap: cluster roles and an application database.
 * Used by scripts/db/bootstrap.ts (dev database) and by the test harness
 * (disposable test databases). Runs as the local admin role; never on a non-local host.
 */
import pg from "pg";
import { assertLocalAdminUrl, LocalGuardError } from "../../src/server/config/local-guards";

export const MIGRATOR_ROLE = "teka_migrator";
export const APP_ROLE = "teka_app";
/** NOLOGIN owner of the reviewed SECURITY DEFINER helpers (Phase 3B.1, migration 0004). */
export const AUTHZ_ROLE = "teka_authz";
/**
 * NOLOGIN owner of the authoritative editorial SECURITY DEFINER functions (Phase 3D.2, migration
 * 0018): no BYPASSRLS, member of no role, the runtime role never a member of it.
 */
export const EDITOR_ROLE = "teka_editor";
const DB_NAME = /^teka_(dev|ci|test_[a-z0-9_]{6,48}|e2e_[a-z0-9_]{6,48})$/;

export type RolePasswords = { migrator: string; app: string };

function assertPassword(value: string | undefined, what: string): string {
  if (!value || value.length < 24) throw new LocalGuardError(`${what} must be set (at least 24 characters)`);
  return value;
}

export function readRolePasswords(env: NodeJS.ProcessEnv = process.env): RolePasswords {
  return {
    migrator: assertPassword(env.TEKA_DB_MIGRATOR_PASSWORD, "TEKA_DB_MIGRATOR_PASSWORD"),
    app: assertPassword(env.TEKA_DB_APP_PASSWORD, "TEKA_DB_APP_PASSWORD"),
  };
}

async function withAdmin<T>(adminUrl: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  assertLocalAdminUrl(adminUrl);
  const client = new pg.Client({ connectionString: adminUrl, application_name: "teka-bootstrap" });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Creates or realigns the four Teka roles. Attributes are always (re)asserted.
 * - teka_migrator, teka_app: LOGIN roles (Phase 3A, unchanged attributes).
 * - teka_authz: NOLOGIN, cannot bypass RLS, owns only the reviewed helper functions. The
 *   migrator may SET ROLE to it (needed to hand those functions over in a migration) but
 *   does NOT inherit its privileges; the runtime role is never a member of it.
 * - teka_editor (Phase 3D.2): the same shape as teka_authz, owner of the editorial definer
 *   functions only (migration 0018). It is a member of NO role (0018 refuses otherwise).
 */
export async function ensureRoles(adminUrl: string, passwords: RolePasswords): Promise<void> {
  await withAdmin(adminUrl, async (c) => {
    const attrs = "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS";
    for (const [role, password, extra] of [
      [MIGRATOR_ROLE, passwords.migrator, "INHERIT"],
      [APP_ROLE, passwords.app, "NOINHERIT CONNECTION LIMIT 40"],
    ] as const) {
      const exists = await c.query("select 1 from pg_roles where rolname = $1", [role]);
      const verb = exists.rowCount ? "ALTER" : "CREATE";
      await c.query(`${verb} ROLE ${role} WITH ${attrs} ${extra} PASSWORD ${c.escapeLiteral(password)}`);
    }
    for (const role of [AUTHZ_ROLE, EDITOR_ROLE]) {
      const exists = await c.query("select 1 from pg_roles where rolname = $1", [role]);
      await c.query(
        `${exists.rowCount ? "ALTER" : "CREATE"} ROLE ${role} WITH NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD NULL`,
      );
      await c.query(`GRANT ${role} TO ${MIGRATOR_ROLE} WITH INHERIT FALSE, SET TRUE, ADMIN FALSE`);
    }
    // Defensive realignment: the runtime role is never a member of a privileged role.
    for (const role of [AUTHZ_ROLE, EDITOR_ROLE, MIGRATOR_ROLE]) {
      const m = await c.query("select 1 from pg_auth_members am join pg_roles r on r.oid = am.roleid join pg_roles u on u.oid = am.member where r.rolname = $1 and u.rolname = $2", [
        role,
        APP_ROLE,
      ]);
      if (m.rowCount) await c.query(`REVOKE ${role} FROM ${APP_ROLE}`);
    }
  });
}

/** Creates the database (owned by the migrator) if needed and restricts CONNECT. */
export async function ensureDatabase(adminUrl: string, dbName: string): Promise<{ created: boolean }> {
  if (!DB_NAME.test(dbName)) throw new LocalGuardError("Refusing an unexpected database name");
  return withAdmin(adminUrl, async (c) => {
    const exists = await c.query("select 1 from pg_database where datname = $1", [dbName]);
    let created = false;
    if (!exists.rowCount) {
      await c.query(`CREATE DATABASE ${dbName} OWNER ${MIGRATOR_ROLE} ENCODING 'UTF8' TEMPLATE template0`);
      created = true;
    }
    await c.query(`REVOKE ALL ON DATABASE ${dbName} FROM PUBLIC`);
    await c.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${dbName} TO ${MIGRATOR_ROLE}`);
    await c.query(`GRANT CONNECT ON DATABASE ${dbName} TO ${APP_ROLE}`);
    return { created };
  });
}

/** Drops a disposable test database (name-guarded; never the dev database). */
export async function dropDisposableDatabase(adminUrl: string, dbName: string): Promise<void> {
  if (!/^teka_(test|e2e)_[a-z0-9_]{6,48}$/.test(dbName)) {
    throw new LocalGuardError("Refusing to drop a database that is not a disposable test database");
  }
  await withAdmin(adminUrl, async (c) => {
    await c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  });
}

/** Builds a role-specific URL from the admin URL (same local host and port). */
export function roleUrl(adminUrl: string, role: string, password: string, dbName: string): string {
  assertLocalAdminUrl(adminUrl);
  const u = new URL(adminUrl);
  u.username = role;
  u.password = password;
  u.pathname = `/${dbName}`;
  return u.toString();
}
