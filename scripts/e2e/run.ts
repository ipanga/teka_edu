/**
 * `npm run test:e2e` (inside the compose "tools" service):
 * 1. creates a disposable database teka_e2e_<random> and applies the reviewed migrations;
 * 2. prepares the production standalone build (run `npm run build` first);
 * 3. runs Playwright, whose webServer starts the real Next server on port 3100 against
 *    that database and the local Mailpit inbox;
 * 4. drops the disposable database (name-guarded), whatever the outcome.
 * The dev database and any other database are never touched.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { assertDisposableDatabaseName } from "../../src/server/config/local-guards";
import { runMigrations } from "../db/migrate-lib";
import { APP_ROLE, dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../db/roles";

async function main(): Promise<number> {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is required (run through the compose tools service)");
  const root = path.resolve(import.meta.dirname, "../..");
  const standalone = path.join(root, ".next/standalone");
  if (!existsSync(path.join(standalone, "server.js"))) throw new Error("Run `npm run build` before the E2E suite");
  // A local build copies the developer .env into the standalone folder: remove it so the
  // E2E server only receives the explicit test configuration (disposable database).
  rmSync(path.join(standalone, ".env"), { force: true });
  // Plain `cp -R` (Node's cpSync hits EACCES on some macOS bind mounts).
  for (const [from, to] of [
    [".next/static", ".next/standalone/.next/static"],
    ["public", ".next/standalone/public"],
  ] as const) {
    rmSync(path.join(root, to), { recursive: true, force: true });
    const r = spawnSync("cp", ["-R", path.join(root, from), path.join(root, to)], { stdio: "inherit" });
    if (r.status !== 0) throw new Error(`could not copy ${from}`);
  }

  const passwords = readRolePasswords();
  const name = `teka_e2e_${randomBytes(5).toString("hex")}`;
  assertDisposableDatabaseName(name);
  await ensureRoles(adminUrl, passwords);
  await ensureDatabase(adminUrl, name);
  try {
    const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, name);
    await runMigrations(migratorUrl);
    const env = {
      ...process.env,
      E2E_DATABASE_URL: roleUrl(adminUrl, APP_ROLE, passwords.app, name),
      E2E_MIGRATOR_URL: migratorUrl,
      E2E_BASE_URL: "http://localhost:3100",
      // Per-run secret for the E2E server: the developer's secret is never used here.
      E2E_AUTH_SECRET: randomBytes(48).toString("base64url"),
    };
    const args = ["playwright", "test", ...process.argv.slice(2)];
    const r = spawnSync("npx", args, { cwd: root, env, stdio: "inherit" });
    redactReport(path.join(root, "test-results/e2e-results.json"));
    return r.status ?? 1;
  } finally {
    await dropDisposableDatabase(adminUrl, name);
  }
}

/** Playwright's JSON report embeds the config, including webServer.env: redact every value. */
function redactReport(file: string): void {
  if (!existsSync(file)) return;
  const report = JSON.parse(readFileSync(file, "utf8")) as { config?: { webServer?: { env?: Record<string, string> } } };
  const env = report.config?.webServer?.env;
  if (env) for (const k of Object.keys(env)) env[k] = "<redacted>";
  writeFileSync(file, JSON.stringify(report, null, 1));
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    console.error(`[e2e] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exit(1);
  });
