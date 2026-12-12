/**
 * OVH production readiness: owner-run production database operations, one per invocation, in the one-shot
 * `production-migrator` image on the private egress network (deploy/ovh/compose.migrator.yaml). Never started by the
 * Web service. Usage (inside the container):
 *   run.ts verify                         read-only identity + role-model audit (no write)
 *   run.ts migrate --fresh --expect-final-tag <tag>
 *                                         first migration of an EMPTY database (no journal, no public table)
 *   run.ts migrate --backup-sha256=<hex> --expect-final-tag <tag>
 *                                         later migrations: only with the owner-recorded digest of a verified
 *                                         encrypted pre-migration dump (an AUDIT REFERENCE recorded in the output; this
 *                                         command does not and cannot verify it: the owner runbook gates it)
 *   --expect-final-tag (required, review R-02): the last migration the authorized release may apply, e.g.
 *   0026_v2_release. Refused BEFORE any change when the repository journal ends elsewhere (a tree carrying 0027 cannot
 *   apply it under a 0026 authorization), when the database records a migration unknown to the journal, or when an
 *   applied migration recorded another digest than this tree's file (second review R1/R2). The database head is
 *   verified after the run (created_at and digest).
 *   --accept-changed-applied=<tag,...> (optional, owner-reviewed): accepts applied files changed since they were
 *   applied; the list must equal the mismatched tags exactly, and never covers the database head when nothing is pending.
 *   run.ts curriculum                     import or idempotently re-verify the accepted curriculum
 *   run.ts seal [--execute]               S3 (0023): the one-time canonical_production purpose seal of the FRESH database
 *                                         (dry run by default; --execute needs TEKA_EXPECTED_SYSTEM_IDENTIFIER)
 *   run.ts provision-role --role <r> --reason <text> --operator <label> [--execute]
 *                                         S3: the audited first-role procedure (TTY only; the address is typed masked)
 *   run.ts pilot-programme record --starts-on <date> [--last-lesson-date <date>] --recorded-by <label> --reference <text>
 *                                [--allow-missing GRADE:YYYY-MM-DD[,…]]… [--allow-shrink] [--execute]
 *   run.ts pilot-programme extend --last-lesson-date <date> --recorded-by <label> --reference <text> [--allow-missing GRADE:YYYY-MM-DD[,…]]… [--execute]
 *   run.ts pilot-programme remove [--execute] | pilot-programme verify
 *                                         Phase 09-A: the pilot programme row (programme-lib.ts; dry run by default);
 *                                         Phase 10-A: extend (later last lesson date only; allowed with switches on)
 * Every operation first proves the target identity (production-db.ts). Parsing and failure output: run-lib.ts.
 */
import { importCurriculumOnClient } from "../../curriculum/import-lib";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { countApplied, MIGRATIONS_FOLDER, runMigrationsOnClient } from "../migrate-lib";
import { EditorialProvisionRefused, PARTICIPATION_STATEMENT } from "../../operator/provision-editorial-lib";
import { askAll } from "../../operator/tty";
import { assertDedicatedTarget, connectMigrator, ProductionDbError, readMigratorSettings, readTargetFacts } from "./production-db";
import { pilotProgramme } from "./programme-lib";
import { productionProvisionRole, productionSeal } from "./purpose-lib";
import { assertMigrationHead, failureLine, parseCommand, planMigrationTarget, type AppliedMigration, type JournalMigration } from "./run-lib";

/** The repository journal as drizzle reads it: tag, folderMillis (`when`) and the sha256 of the whole SQL file. */
function readJournal(folder: string = MIGRATIONS_FOLDER): JournalMigration[] {
  const j = JSON.parse(readFileSync(path.join(folder, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  return j.entries.map((e) => ({ tag: e.tag, when: e.when, hash: createHash("sha256").update(readFileSync(path.join(folder, `${e.tag}.sql`), "utf8")).digest("hex") }));
}

async function readApplied(client: pg.Client): Promise<AppliedMigration[]> {
  if ((await countApplied(client)) === 0) return [];
  const r = await client.query<{ hash: string; created_at: string }>("select hash, created_at::text as created_at from drizzle.__drizzle_migrations");
  return r.rows.map((x) => ({ hash: x.hash, createdAt: Number(x.created_at) }));
}

async function main(argv: string[]): Promise<void> {
  const cmd = parseCommand(argv);
  let typed: { email: string; confirm?: string; participation?: string } = { email: "" };
  if (cmd.op === "provision-role") {
    // Before any connection: TTY only; the address is typed masked, never argv, never printed.
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new EditorialProvisionRefused("tty_required", "interactive terminal required");
    const [email = "", confirm] = await askAll([
      { text: "Adresse du compte existant choisi par la personne (la saisie reste masquée) : ", hidden: true },
      ...(cmd.execute ? [{ text: "Retapez la même adresse (saisie masquée) : ", hidden: true }] : []),
    ]);
    let participation: string | undefined;
    if (cmd.execute) {
      process.stdout.write(`\nRecopiez exactement la déclaration suivante, uniquement si la personne est présente et a choisi ce compte :\n  ${PARTICIPATION_STATEMENT}\n`);
      [participation] = await askAll([{ text: "> ", hidden: false }]);
    }
    typed = { email, confirm, participation };
  }

  const settings = readMigratorSettings(process.env);
  const client = await connectMigrator(settings);
  try {
    // Explicit expectation: no extra schema = the V1 state; any extra schema must be EXACTLY a reviewed V2 set (post-0026, or post-0030 with teka_superadmin)
    // (partial, unknown, wrong-owner or over-granted schemas stay refused). Not a blanket allowance.
    const present = (await readTargetFacts(client)).extraSchemas.length;
    const facts = await assertDedicatedTarget(client, settings.expectedSystemIdentifier, present === 0 ? "v1" : "v2-final");
    console.info(`[production-db] target ok: ${facts.database} as ${facts.currentUser}, ${facts.tlsVersion}, PostgreSQL ${facts.serverVersionNum}, system ${facts.systemIdentifier}`);
    switch (cmd.op) {
      case "verify": {
        const n = await countApplied(client);
        console.info(`[production-db] verify ok: ${n} migration(s) recorded`);
        return;
      }
      case "migrate": {
        // Target pin (review R-02), before any change: the journal must end at the authorized tag.
        const journal = readJournal();
        const target = planMigrationTarget(journal, await readApplied(client), cmd.expectFinalTag, cmd.acceptChangedApplied);
        console.info(`[production-db] target ${target.head}: ${target.pending.length} pending (${target.pending.join(", ") || "none"})`);
        if (target.digestMismatches.length) console.info(`[production-db] accepted by --accept-changed-applied: ${target.digestMismatches.join(", ")}`);
        const before = await countApplied(client);
        if (cmd.fresh) {
          const t = await client.query<{ n: string }>("select count(*)::text as n from pg_catalog.pg_tables where schemaname = 'public'");
          if (before !== 0 || t.rows[0]?.n !== "0") throw new ProductionDbError("not_fresh", ["--fresh is refused: the database already holds migrations or tables"]);
        } else if (before === 0) {
          throw new ProductionDbError("usage", ["an empty database is migrated with --fresh"]);
        } else {
          console.info(`[production-db] owner-recorded pre-migration backup reference (audit only, not verified here): ${cmd.backup}`);
        }
        const r = await runMigrationsOnClient(client);
        assertMigrationHead(journal, await readApplied(client), cmd.expectFinalTag);
        console.info(`[production-db] migrate ok: applied ${r.applied}, ${r.total} recorded`);
        return;
      }
      case "curriculum": {
        const r = await importCurriculumOnClient(client);
        console.info(`[production-db] curriculum ${r.status}: ${r.revisionId}, manifest ${r.manifestSha256.slice(0, 12)}, projection ${r.projectionSha256.slice(0, 12)}`);
        return;
      }
      case "seal": {
        const out = await productionSeal(client, { execute: cmd.execute, expectedSystemIdentifier: settings.expectedSystemIdentifier });
        console.info(`[production-db] seal ${JSON.stringify(out)}`);
        if (out.status === "dry_run") console.info("[production-db] dry run: nothing changed.");
        return;
      }
      case "pilot-programme": {
        const out = await pilotProgramme(client, cmd.programme);
        console.info(`[production-db] pilot-programme ${JSON.stringify(out)}`);
        if (out.status === "dry_run") console.info("[production-db] dry run: nothing changed.");
        return;
      }
      case "provision-role": {
        const out = await productionProvisionRole(client, { ...typed, role: cmd.role, reason: cmd.reason, operator: cmd.operator, execute: cmd.execute });
        // Pseudonymous ids, role, counts only: never the address.
        console.info(`[production-db] provision-role ${JSON.stringify(out)}`);
        if (out.status === "dry_run") console.info("[production-db] dry run: nothing changed.");
        if (out.status === "granted") {
          console.info(
            "[production-db] next, by the person only: sign in with their own password, enrol their authenticator (TOTP) and keep the recovery codes; the role stays unusable until then.",
          );
        }
        return;
      }
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(failureLine(e));
  process.exit(1);
});
