/**
 * OVH production readiness: owner-run production database operations, one per invocation, in the one-shot
 * `production-migrator` image on the private egress network (deploy/ovh/compose.migrator.yaml). Never started by the
 * Web service. Usage (inside the container):
 *   run.ts verify                         read-only identity + role-model audit (no write)
 *   run.ts migrate --fresh                first migration of an EMPTY database (no journal, no public table)
 *   run.ts migrate --backup-sha256=<hex>  later migrations: only with the owner-recorded digest of a verified
 *                                         encrypted pre-migration dump (recorded in the output, never checked remotely)
 *   run.ts curriculum                     import or idempotently re-verify the accepted curriculum
 * Every operation first proves the target identity (production-db.ts). Output: codes and counts only.
 */
import { importCurriculumOnClient } from "../../curriculum/import-lib";
import { countApplied, runMigrationsOnClient } from "../migrate-lib";
import { assertDedicatedTarget, connectMigrator, ProductionDbError, readMigratorSettings } from "./production-db";

const HEX64 = /^[0-9a-f]{64}$/;

async function main(argv: string[]): Promise<void> {
  const [op, ...rest] = argv;
  if (op !== "verify" && op !== "migrate" && op !== "curriculum") throw new ProductionDbError("usage", ["operation must be verify, migrate or curriculum"]);
  const fresh = rest.includes("--fresh");
  const backup = rest.find((a) => a.startsWith("--backup-sha256="))?.slice("--backup-sha256=".length);
  if (rest.some((a) => a !== "--fresh" && !a.startsWith("--backup-sha256="))) throw new ProductionDbError("usage", ["unknown argument"]);
  if (op !== "migrate" && (fresh || backup !== undefined)) throw new ProductionDbError("usage", ["--fresh and --backup-sha256 apply to migrate only"]);
  if (op === "migrate" && fresh === (backup !== undefined)) throw new ProductionDbError("usage", ["migrate needs exactly one of --fresh or --backup-sha256=<64 hex>"]);
  if (backup !== undefined && !HEX64.test(backup)) throw new ProductionDbError("usage", ["--backup-sha256 must be 64 lower-case hex characters"]);

  const settings = readMigratorSettings(process.env);
  const client = await connectMigrator(settings);
  try {
    const facts = await assertDedicatedTarget(client, settings.expectedSystemIdentifier);
    console.info(`[production-db] target ok: ${facts.database} as ${facts.currentUser}, ${facts.tlsVersion}, PostgreSQL ${facts.serverVersionNum}, system ${facts.systemIdentifier}`);
    if (op === "verify") {
      const n = await countApplied(client);
      console.info(`[production-db] verify ok: ${n} migration(s) recorded`);
      return;
    }
    if (op === "migrate") {
      const before = await countApplied(client);
      if (fresh) {
        const t = await client.query<{ n: string }>("select count(*)::text as n from pg_catalog.pg_tables where schemaname = 'public'");
        if (before !== 0 || t.rows[0]?.n !== "0") throw new ProductionDbError("not_fresh", ["--fresh is refused: the database already holds migrations or tables"]);
      } else if (before === 0) {
        throw new ProductionDbError("usage", ["an empty database is migrated with --fresh"]);
      } else {
        console.info(`[production-db] pre-migration backup digest recorded by the owner: ${backup}`);
      }
      const r = await runMigrationsOnClient(client);
      console.info(`[production-db] migrate ok: applied ${r.applied}, ${r.total} recorded`);
      return;
    }
    const r = await importCurriculumOnClient(client);
    console.info(`[production-db] curriculum ${r.status}: ${r.revisionId}, manifest ${r.manifestSha256.slice(0, 12)}, projection ${r.projectionSha256.slice(0, 12)}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

main(process.argv.slice(2)).catch((e: unknown) => {
  // ProductionDbError carries names and rules only. Other errors (a migration's own RAISE, a curriculum refusal) keep
  // their bounded message, as the local db:migrate does; never a DETAIL, query, parameter or connection field.
  if (e instanceof ProductionDbError) console.error(`[production-db] refused: ${e.message}`);
  else console.error(`[production-db] failed: ${e instanceof Error ? `${e.name}: ${e.message.slice(0, 300)}` : "unknown error"}`);
  process.exit(1);
});
