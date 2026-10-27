/**
 * `npm run db:log-privacy` (Phase 3C.2): PostgreSQL server error logs keep the error
 * category and SQLSTATE but never the failing statement, its bind parameters or the
 * DETAIL / CONTEXT lines (which carry row values of private learning data, e.g. a
 * duplicate key "Key (child_id, actual_local_date)=(...)").
 *
 * - CI (ephemeral service container): applies the settings with ALTER SYSTEM + reload,
 *   then verifies them on fresh connections. The isolated C stack passes the same
 *   settings as server flags in compose.phase3c.yaml; there this script runs with
 *   --verify only (no write).
 * - Genuine errors are not hidden: log_min_messages is unchanged (ERROR lines with their
 *   SQLSTATE are still logged), and clients/test runners still receive the full error.
 *
 * Requires DATABASE_ADMIN_URL (local maintenance database, guarded). Prints setting
 * names and values only (no connection detail).
 */
import pg from "pg";
import { assertLocalAdminUrl } from "@/server/config/local-guards";

export const LOG_PRIVACY_SETTINGS: Readonly<Record<string, string>> = {
  log_min_error_statement: "panic",
  log_error_verbosity: "terse",
  log_parameter_max_length: "0",
  log_parameter_max_length_on_error: "0",
  log_line_prefix: "%m [%p] %e ",
};

async function readSettings(adminUrl: string): Promise<Record<string, string>> {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try {
    const r = await c.query<{ name: string; setting: string }>("select name, setting from pg_settings where name = any($1::text[])", [Object.keys(LOG_PRIVACY_SETTINGS)]);
    return Object.fromEntries(r.rows.map((x) => [x.name, x.setting]));
  } finally {
    await c.end();
  }
}

async function main(): Promise<number> {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is required");
  assertLocalAdminUrl(adminUrl);
  const args = process.argv.slice(2);
  if (args.some((a) => a !== "--verify")) throw new Error("unknown argument (only --verify is accepted)");
  const verifyOnly = args.includes("--verify");
  if (!verifyOnly) {
    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      // Setting names are the constants above; values are escaped literals.
      for (const [name, value] of Object.entries(LOG_PRIVACY_SETTINGS)) await c.query(`alter system set ${name} = ${c.escapeLiteral(value)}`);
      await c.query("select pg_reload_conf()");
    } finally {
      await c.end();
    }
  }
  // A reload is asynchronous: new backends see the new values once the postmaster has
  // re-read the configuration (bounded wait, fresh connection each time).
  const deadline = performance.now() + 10_000;
  let actual = await readSettings(adminUrl);
  const matches = () => Object.entries(LOG_PRIVACY_SETTINGS).every(([k, v]) => actual[k] === v);
  while (!verifyOnly && !matches() && performance.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    actual = await readSettings(adminUrl);
  }
  const ok = matches();
  console.info(`[log-privacy] ${verifyOnly ? "verified" : "applied"}: ${JSON.stringify({ ok, settings: actual })}`);
  return ok ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    console.error(`[log-privacy] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exit(1);
  });
