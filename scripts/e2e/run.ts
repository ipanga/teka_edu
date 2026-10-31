/**
 * `npm run test:e2e` (inside the compose "tools" service):
 * 0. runs the must-pass test-artifact privacy gate (scripts/e2e/privacy-gate.ts) BEFORE
 *    building or starting anything; a gate failure aborts the run non-zero;
 * 1. creates a disposable database teka_e2e_<random>, applies the reviewed migrations and
 *    imports the accepted curriculum projection (Phase 3C.1);
 * 2. prepares the production standalone build (run `npm run build` first);
 * 3. runs Playwright, whose webServer starts the real Next server on port 3100 against
 *    that database and the local Mailpit inbox. Phase 3B.3: the child's output is PIPED
 *    (never inherited), buffered, redacted with the run's private secret registry and only
 *    then printed; PLAYWRIGHT_NO_COPY_PROMPT=1 and NO_COLOR=1 (FORCE_COLOR removed) for
 *    every run; the files of test-results/ written by THIS run are scanned afterwards,
 *    escape sequences removed (a hit is overwritten, reported by path and fails the run);
 *    the registry is deleted in `finally`;
 * 4. drops the disposable database (name-guarded), whatever the outcome.
 * The dev database and any other database are never touched.
 *
 * Phase 3D.3: `--editorial` runs the SEPARATE editorial invocation with the same build, gate and
 * redaction: playwright.editorial.config.ts (its own server on port 3101 in the explicit editorial
 * fixture mode, its own disposable database created here, its own report
 * test-results/e2e-editorial-results.json and privacy-gate summary-editorial.json). Without it,
 * nothing changes (feature OFF, the same file names as before).
 *
 * Phase 3E: `--rehearsal` runs the SEPARATE canonical-rehearsal invocation the same way
 * (playwright.rehearsal.config.ts, port 3102, test-results/e2e-rehearsal-results.json, privacy-gate
 * summary-rehearsal.json). Its disposable database is SEALED canonical_rehearsal (migration 0022,
 * scripts/operator/seal-purpose-lib.ts) right after the migrations and the curriculum import, i.e.
 * BEFORE any account or content exists, exactly as the seal requires. --editorial and --rehearsal
 * are mutually exclusive.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { assertDisposableDatabaseName } from "../../src/server/config/local-guards";
import { importCurriculum } from "../curriculum/import-lib";
import { runMigrations } from "../db/migrate-lib";
import { APP_ROLE, dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../db/roles";
import { sealDatabasePurpose } from "../operator/seal-purpose-lib";
import { runPrivacyGate } from "./privacy-gate";
import { createRegistry, deleteRegistry, emitRedacted, loadRegistry, noColorEnv, runCaptured, scanTree } from "./redaction";

async function main(): Promise<number> {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is required (run through the compose tools service)");
  const root = path.resolve(import.meta.dirname, "../..");
  const editorial = process.argv.includes("--editorial");
  const rehearsal = process.argv.includes("--rehearsal");
  if (editorial && rehearsal) throw new Error("--editorial and --rehearsal are mutually exclusive");
  const passThrough = process.argv.slice(2).filter((a) => a !== "--editorial" && a !== "--rehearsal");
  const baseUrl = rehearsal ? "http://localhost:3102" : editorial ? "http://localhost:3101" : "http://localhost:3100";
  const report = path.join(root, rehearsal ? "test-results/e2e-rehearsal-results.json" : editorial ? "test-results/e2e-editorial-results.json" : "test-results/e2e-results.json");

  const gateSummary = rehearsal ? "summary-rehearsal.json" : editorial ? "summary-editorial.json" : "summary.json";
  const gate = await runPrivacyGate(gateSummary);
  process.stdout.write(`[e2e] privacy gate: ${gate.pass ? "PASS" : "FAIL"} (test-results/privacy-gate/${gateSummary})\n`);
  if (!gate.pass) return 1;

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
  const registry = createRegistry(root, "e2e");
  try {
    const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, name);
    await runMigrations(migratorUrl);
    await importCurriculum(migratorUrl); // Phase 3C.1: the canonical projection, as the migrate service does
    if (rehearsal) {
      // Phase 3E: sealed BEFORE any account or content (the seal refuses a non-fresh database).
      const sealed = await sealDatabasePurpose({ migratorUrl, purpose: "canonical_rehearsal", execute: true });
      if (sealed.status !== "sealed") throw new Error("the rehearsal database could not be sealed");
      process.stdout.write("[e2e] rehearsal database sealed: canonical_rehearsal\n");
    }
    const env = noColorEnv({
      ...process.env,
      E2E_DATABASE_URL: roleUrl(adminUrl, APP_ROLE, passwords.app, name),
      E2E_MIGRATOR_URL: migratorUrl,
      E2E_BASE_URL: baseUrl,
      // Per-run secret for the E2E server: the developer's secret is never used here.
      E2E_AUTH_SECRET: randomBytes(48).toString("base64url"),
      TEKA_SECRET_REGISTRY: registry.file,
      PLAYWRIGHT_NO_COPY_PROMPT: "1",
    });
    const args = ["playwright", "test", ...(rehearsal ? ["-c", "playwright.rehearsal.config.ts"] : editorial ? ["-c", "playwright.editorial.config.ts"] : []), ...passThrough];
    // Run-scoped artifact scan (scanTree `since`): files older than this run are left alone.
    const startedAt = Date.now() - 1000;
    const child = await runCaptured("npx", args, { cwd: root, env });
    const values = loadRegistry(registry.file);
    emitRedacted(child, values);
    redactReport(report);
    const hits = scanTree(path.join(root, "test-results"), values, { skip: (p) => p === registry.dir, since: startedAt });
    for (const h of hits) process.stderr.write(`[e2e] registered secret found and overwritten: ${h.kind} ${h.path}\n`);
    process.stdout.write(`[e2e] artifact scan: ${values.length} registered value(s), ${hits.length} hit(s)\n`);
    if (hits.length > 0) return 1;
    return child.status;
  } finally {
    deleteRegistry(registry);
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
