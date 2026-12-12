/**
 * Phase 10-A TD-87 (LOCAL ONLY): the production database runner's operations (scripts/db/production/run.ts) on a disposable
 * teka_test_p09a2_* database of the local test cluster, with the code of a CHOSEN release worktree (LP_ROOT): the
 * 91922b75 worktree for the published state, this worktree for the 10-A release. Never production.
 *
 *   LP_ROOT=<abs worktree> DATABASE_MIGRATOR_URL=<local teka_migrator url> tsx local-prod.ts <run.ts argv…>
 *     e.g. migrate --backup-sha256=<hex> --expect-final-tag 0033_v2_programme_school_year
 *          pilot-programme record --starts-on 2026-11-26 --recorded-by … --reference … --execute
 *          pilot-programme extend --last-lesson-date 2026-09-30 --recorded-by … --reference … [--allow-missing GRADE:DATE,…] [--execute]
 *          verify
 *
 * Same code path as run.ts AFTER the connection: parseCommand, then for migrate planMigrationTarget (target pin, before
 * any change) -> runMigrationsOnClient -> assertMigrationHead; for pilot-programme the release's pilotProgramme. What is
 * NOT exercised (production-only, unchanged since 91922b75 apart from the 0033 identity): readMigratorSettings (secret
 * file, CA, TLS pin) and assertDedicatedTarget (the production cluster identity). Output: the runner's own lines.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const root = process.env.LP_ROOT ?? "";
const url = process.env.DATABASE_MIGRATOR_URL ?? "";
if (!path.isAbsolute(root) || !/\/teka_test_p09a2_[a-z0-9_]+$/.test(url)) {
  console.error("[local-prod] refused: LP_ROOT must be absolute and DATABASE_MIGRATOR_URL a local teka_test_p09a2_* database");
  process.exit(2);
}
type RunLib = typeof import("../../../../scripts/db/production/run-lib");
type MigrateLib = typeof import("../../../../scripts/db/migrate-lib");
type ProgrammeLib = typeof import("../../../../scripts/db/production/programme-lib");

async function main(argv: string[]): Promise<void> {
  const runLib = (await import(path.join(root, "scripts/db/production/run-lib.ts"))) as RunLib;
  const mig = (await import(path.join(root, "scripts/db/migrate-lib.ts"))) as MigrateLib;
  const prog = (await import(path.join(root, "scripts/db/production/programme-lib.ts"))) as ProgrammeLib;
  const cmd = runLib.parseCommand(argv);
  const client = new pg.Client({ connectionString: url, application_name: "teka-local-prod-rehearsal" });
  await client.connect();
  try {
    const head = await client.query<{ db: string; cu: string }>("select current_database() as db, current_user::text as cu");
    console.info(`[local-prod] target ${head.rows[0]!.db} as ${head.rows[0]!.cu}, release root ${root}`);
    if (cmd.op === "verify") {
      console.info(`[local-prod] verify ok: ${await mig.countApplied(client)} migration(s) recorded`);
      return;
    }
    if (cmd.op === "migrate") {
      const folder = mig.MIGRATIONS_FOLDER;
      const j = JSON.parse(readFileSync(path.join(folder, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
      const journal = j.entries.map((e) => ({ tag: e.tag, when: e.when, hash: createHash("sha256").update(readFileSync(path.join(folder, `${e.tag}.sql`), "utf8")).digest("hex") }));
      const applied =
        (await mig.countApplied(client)) === 0
          ? []
          : (await client.query<{ hash: string; created_at: string }>("select hash, created_at::text as created_at from drizzle.__drizzle_migrations")).rows.map((x) => ({ hash: x.hash, createdAt: Number(x.created_at) }));
      const target = runLib.planMigrationTarget(journal, applied, cmd.expectFinalTag, cmd.acceptChangedApplied);
      console.info(`[local-prod] target ${target.head}: ${target.pending.length} pending (${target.pending.join(", ") || "none"})`);
      if (!cmd.fresh) console.info(`[local-prod] owner-recorded pre-migration backup reference (audit only): ${cmd.backup}`);
      const r = await mig.runMigrationsOnClient(client);
      const after = (await client.query<{ hash: string; created_at: string }>("select hash, created_at::text as created_at from drizzle.__drizzle_migrations")).rows.map((x) => ({ hash: x.hash, createdAt: Number(x.created_at) }));
      runLib.assertMigrationHead(journal, after, cmd.expectFinalTag);
      console.info(`[local-prod] migrate ok: applied ${r.applied}, ${r.total} recorded`);
      return;
    }
    if (cmd.op === "pilot-programme") {
      const out = await prog.pilotProgramme(client, cmd.programme);
      console.info(`[local-prod] pilot-programme ${JSON.stringify(out)}`);
      if (out.status === "dry_run") console.info("[local-prod] dry run: nothing changed.");
      return;
    }
    throw new Error(`op ${cmd.op} is not rehearsed here`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

main(process.argv.slice(2)).catch(async (e: unknown) => {
  try {
    const runLib = (await import(path.join(root, "scripts/db/production/run-lib.ts"))) as RunLib;
    console.error(runLib.failureLine(e));
  } catch {
    console.error(`[local-prod] failed: ${e instanceof Error ? e.name : "error"}`);
  }
  process.exit(1);
});
