/**
 * Guards that keep Phase 3A strictly local. They reject production-looking or
 * non-loopback destinations for the application database, the SMTP relay and the
 * public origin, and they protect destructive test routines.
 *
 * These checks are plain string/URL checks on configuration, shared by the app,
 * the tooling scripts and the test harness. They never print secret values.
 */

/** Hostnames accepted for local databases and SMTP (loopback or Compose service names). */
export const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db"]);
export const LOCAL_SMTP_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "mailpit"]);
export const LOOPBACK_ORIGIN_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Database names this project may connect to locally. */
const LOCAL_DB_NAME = /^teka_(dev|ci|test_[a-z0-9_]{6,48}|e2e_[a-z0-9_]{6,48})$/;
/** Database names a destructive routine (drop / reset) may touch. Never the dev database. */
const DISPOSABLE_DB_NAME = /^teka_(test|e2e)_[a-z0-9_]{6,48}$/;

export class LocalGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalGuardError";
  }
}

function parseUrl(value: string, what: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new LocalGuardError(`${what} is not a valid URL`);
  }
}

export type DatabaseTarget = { host: string; port: string; database: string; user: string };

/** Role names: plain lower-case identifiers, as created by scripts/db/roles.ts and CI. */
const DB_USER = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Strict parse of a local PostgreSQL URL. The pg driver lets query parameters
 * (`?host=`, `?port=`, `?user=`, `?options=`, `?sslmode=`...) override the
 * authority and path, so a URL whose hostname looks local could still reach another
 * server. Local URLs therefore carry no query string and no fragment at all; the
 * destination is exactly scheme://user[:password]@host[:port]/database.
 */
function parseLocalPgUrl(value: string, what: string): DatabaseTarget {
  // pg re-encodes inputs containing spaces or malformed escapes before parsing:
  // refuse them so both parsers see the same string.
  if (/\s/.test(value) || Array.from(value).some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) {
    throw new LocalGuardError(`${what} contains whitespace or control characters`);
  }
  const url = parseUrl(value, what);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new LocalGuardError(`${what} must use the postgres protocol`);
  }
  if (value.includes("?") || value.includes("#") || url.search || url.hash) {
    throw new LocalGuardError(`${what} must not carry query parameters or a fragment (they can override the destination)`);
  }
  if (!LOCAL_DB_HOSTS.has(url.hostname)) {
    throw new LocalGuardError(`${what} host is not a local database host (Phase 3A is local only)`);
  }
  if (url.port && !(/^\d{1,5}$/.test(url.port) && Number(url.port) >= 1 && Number(url.port) <= 65535)) {
    throw new LocalGuardError(`${what} port is invalid`);
  }
  const rawPath = url.pathname.replace(/^\//, "");
  if (rawPath.includes("%") || rawPath.includes("/")) {
    throw new LocalGuardError(`${what} database name must be a plain identifier`);
  }
  const user = decodeURIComponent(url.username);
  if (!DB_USER.test(user)) throw new LocalGuardError(`${what} user must be a plain local role name`);
  return { host: url.hostname, port: url.port || "5432", database: rawPath, user };
}

export function describeDatabaseUrl(value: string): DatabaseTarget {
  return parseLocalPgUrl(value, "Database URL");
}

/** Rejects any database URL that is not a local Teka database. */
export function assertLocalDatabaseUrl(value: string, what = "DATABASE_URL"): DatabaseTarget {
  const target = parseLocalPgUrl(value, what);
  if (!LOCAL_DB_NAME.test(target.database)) {
    throw new LocalGuardError(`${what} database name is not an allowed local Teka database`);
  }
  return target;
}

/** Destructive routines (create/drop test databases) only target disposable test databases. */
export function assertDisposableDatabaseName(name: string): void {
  if (!DISPOSABLE_DB_NAME.test(name)) {
    throw new LocalGuardError("Refusing a destructive operation on a database that is not a disposable test database");
  }
}

/** The admin URL used by tooling must point to the local server's maintenance database. */
export function assertLocalAdminUrl(value: string): DatabaseTarget {
  const target = parseLocalPgUrl(value, "DATABASE_ADMIN_URL");
  if (target.database !== "postgres") {
    throw new LocalGuardError("DATABASE_ADMIN_URL must target the local maintenance database 'postgres'");
  }
  return target;
}

/** SMTP must be the local test inbox (Mailpit); no external relay in Phase 3A. */
export function assertLocalSmtp(host: string, port: number): void {
  if (!LOCAL_SMTP_HOSTS.has(host)) {
    throw new LocalGuardError("SMTP host is not the local test inbox (Phase 3A sends no external mail)");
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new LocalGuardError("SMTP port is invalid");
  }
}

/**
 * The public origin: exact, no path, no wildcard. HTTP is only accepted on loopback;
 * any other host must be HTTPS (and is refused anyway while TEKA_ENV is local/test/ci).
 */
export function assertAppOrigin(value: string, tekaEnv: string): URL {
  const url = parseUrl(value, "APP_ORIGIN");
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new LocalGuardError("APP_ORIGIN must be a bare origin (scheme, host, optional port)");
  }
  if (value.includes("*")) throw new LocalGuardError("APP_ORIGIN must not contain a wildcard");
  if (url.protocol === "http:" && !LOOPBACK_ORIGIN_HOSTS.has(url.hostname)) {
    throw new LocalGuardError("Plain HTTP is only allowed on a loopback origin");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new LocalGuardError("APP_ORIGIN must be http or https");
  }
  if (tekaEnv !== "production" && !LOOPBACK_ORIGIN_HOSTS.has(url.hostname)) {
    throw new LocalGuardError("Phase 3A runs on a loopback origin only");
  }
  return url;
}
