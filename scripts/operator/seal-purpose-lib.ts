/**
 * Phase 3E (Root gate 05 item 1): the ONE-TIME seal of a database purpose (migration 0022
 * public.database_purpose). The trusted local operator (the migrator connection) inserts the single
 * row naming ONLY (id, purpose); the SQL seal guard refuses any supplied binding value, then DERIVES
 * the database name and the cluster's actual pg_control_system().system_identifier itself, checks the
 * purpose / name pairing (canonical_local: teka_dev only; canonical_rehearsal: a strictly disposable
 * teka_test_* / teka_e2e_* name only) and that the database is FRESH (sealed accepted curriculum, the
 * staff_guard singleton, zero accounts, sessions, grants, content, decisions, editorial rows, mail,
 * audit and test clock). The row can never be updated, deleted or truncated (any role; a superuser
 * with session_replication_role = replica, or the owner disabling triggers, is outside this model, as
 * for every immutable table).
 *
 * Nothing is accepted from the caller except the purpose: no name, identifier, GUC or marker. A dry
 * run (default) reports what SQL sees NOW (Native05b gate item 7: the COMPLETE current eligibility of
 * the seal guard, with the name of every failing precondition) and changes nothing; it reserves
 * nothing either (a later write can still make the seal refuse). An existing seal is reported as
 * success only when the database class SQL computes now IS the requested purpose; a present seal that
 * reads closed (copied, renamed or restored elsewhere) is refused, never repaired or re-sealed. This
 * file performs no enablement by itself: sealing canonical_local is a separate, Root-authorised
 * operator step AFTER the disposable rehearsal suites pass (docs/phase3e/OPERATOR_COMMANDS.md).
 */
import pg from "pg";
import { assertLocalDatabaseUrl, describeDatabaseUrl, LocalGuardError } from "../../src/server/config/local-guards";
import { COMMON_MESSAGES, type FailureMessages } from "./safe-output";
import { InputCancelled } from "./tty";

export const SEALABLE_PURPOSES = ["canonical_local", "canonical_rehearsal"] as const;
export type SealablePurpose = (typeof SEALABLE_PURPOSES)[number];

/**
 * Every table the 0022 seal guard requires EMPTY, in its order (unit-pinned against the SQL): the
 * dry run checks exactly these, plus the sealed curriculum and the staff_guard singleton.
 */
export const SEAL_EMPTY_TABLES = [
  "auth_user",
  "auth_session",
  "staff_role_grant",
  "monthly_package",
  "package_revision",
  "lesson_revision",
  "owner_decision",
  "published_lesson",
  "editorial_media",
  "editorial_asset_descriptor",
  "editorial_workflow_event",
  "mail_outbox",
  "audit_event",
  "learning_test_clock",
] as const;

export type SealOutcome =
  | {
      status: "dry_run";
      purpose: SealablePurpose;
      database: string;
      currentClass: string;
      /** The seal guard's preconditions as observed NOW; a dry run reserves nothing. */
      eligibleNow: boolean;
      /** Every failing precondition: "sealed_curriculum", "staff_guard_singleton" or a non-empty table name. */
      blockers: string[];
    }
  | { status: "sealed"; purpose: SealablePurpose; database: string; currentClass: string }
  | { status: "already_sealed"; purpose: SealablePurpose; database: string; currentClass: SealablePurpose };

export class SealRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SealRefused";
  }
}

/** Native05b gate item 6: the STATIC text of every refusal the seal command prints (safe-output.ts). */
export const SEAL_MESSAGES: FailureMessages = {
  ...COMMON_MESSAGES,
  missing_arguments: "--purpose is required.",
  purpose_invalid: "The purpose is canonical_local or canonical_rehearsal.",
  name_mismatch: "canonical_local is sealed on the isolated local database teka_dev only; canonical_rehearsal on a strictly disposable database only.",
  confirmation_mismatch: "The typed database name does not match the target database.",
  already_sealed_other: "This database is already sealed with another purpose (immutable).",
  sealed_but_closed: "A seal row is present but the database class is CLOSED (copied, renamed or restored elsewhere): it is never repaired or re-sealed.",
  seal_not_effective: "The new seal did not make the database class equal to its purpose: nothing was kept.",
  database_purpose_seal: "The SQL seal guard refused the purpose / database name pairing.",
  database_purpose_seal_binding: "The SQL seal guard refused a supplied or copied binding value (only id and purpose may be inserted).",
  database_purpose_fresh: "The SQL seal guard refused: the database is not fresh (see the dry run's blockers).",
};

const SEAL_CONSTRAINTS = new Set(["database_purpose_seal", "database_purpose_seal_binding", "database_purpose_fresh"]);

/** The allow-listed code of a known refusal of the seal command (null: an unexpected error, printed without details). */
export function sealRefusalCode(e: unknown): string | null {
  if (e instanceof SealRefused || e instanceof InputCancelled) return e.code;
  if (e instanceof LocalGuardError) return "local_guard";
  const x = e as { code?: unknown; constraint?: unknown } | null;
  if (x && x.code === "23514" && typeof x.constraint === "string" && SEAL_CONSTRAINTS.has(x.constraint)) return x.constraint;
  return null;
}

const REHEARSAL_NAME = /^teka_(test|e2e)_[a-z0-9_]{6,48}$/;

/** Pure pre-check of the target (unit-tested): the same pairing the SQL guard enforces. */
export function checkSealTarget(purpose: string, database: string): SealablePurpose {
  if (!(SEALABLE_PURPOSES as readonly string[]).includes(purpose)) throw new SealRefused("purpose_invalid", "The purpose is canonical_local or canonical_rehearsal");
  if (purpose === "canonical_local" && database !== "teka_dev") throw new SealRefused("name_mismatch", "canonical_local is sealed on the isolated local database teka_dev only");
  if (purpose === "canonical_rehearsal" && !REHEARSAL_NAME.test(database)) throw new SealRefused("name_mismatch", "canonical_rehearsal is sealed on a strictly disposable database only");
  return purpose as SealablePurpose;
}

/** The seal guard's freshness preconditions, read now (constant identifiers only; no caller input). */
export const ELIGIBILITY_SQL = `select (select r.id from public.curriculum_revision r where r.sealed order by r.imported_at desc limit 1) is not null as sealed_curriculum,
       (select count(g.id) from public.staff_guard g) = 1 as staff_guard_singleton,
       ${SEAL_EMPTY_TABLES.map((t) => `exists (select 1 from public.${t}) as ${t}`).join(",\n       ")}`;

/** PURE (unit-tested): the failing preconditions of an eligibility row. */
export function sealBlockers(row: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (row.sealed_curriculum !== true) out.push("sealed_curriculum");
  if (row.staff_guard_singleton !== true) out.push("staff_guard_singleton");
  for (const t of SEAL_EMPTY_TABLES) if (row[t] !== false) out.push(t);
  return out;
}

export async function sealDatabasePurpose(input: { migratorUrl: string; purpose: string; execute: boolean }): Promise<SealOutcome> {
  assertLocalDatabaseUrl(input.migratorUrl, "DATABASE_MIGRATOR_URL");
  const target = describeDatabaseUrl(input.migratorUrl);
  if (target.user !== "teka_migrator") throw new LocalGuardError("The seal runs as the local teka_migrator role only");
  if (process.env.NODE_ENV === "production") throw new LocalGuardError("The seal is local-only");
  const purpose = checkSealTarget(input.purpose, target.database);
  const client = new pg.Client({ connectionString: input.migratorUrl, application_name: "teka-operator" });
  await client.connect();
  try {
    await client.query("begin");
    const cls = (await client.query<{ c: string }>("select public.teka_database_purpose_class() as c")).rows[0]!.c;
    const row = (await client.query<{ purpose: string }>("select purpose from public.database_purpose")).rows[0];
    if (row) {
      await client.query("rollback");
      if (row.purpose !== purpose) throw new SealRefused("already_sealed_other", "This database is already sealed with another purpose (immutable)");
      // Idempotent success ONLY when the authoritative class is the requested purpose NOW.
      if (cls !== purpose) throw new SealRefused("sealed_but_closed", "A seal row is present but the database class is closed; it is never repaired or re-sealed");
      return { status: "already_sealed", purpose, database: target.database, currentClass: purpose };
    }
    if (!input.execute) {
      const blockers = sealBlockers((await client.query<Record<string, unknown>>(ELIGIBILITY_SQL)).rows[0] ?? {});
      await client.query("rollback");
      return { status: "dry_run", purpose, database: target.database, currentClass: cls, eligibleNow: blockers.length === 0, blockers };
    }
    // Only the purpose is given: the BEFORE INSERT seal guard refuses any binding value, then fills
    // every binding column (NOT NULL and CHECK constraints are evaluated after it).
    await client.query("insert into public.database_purpose (id, purpose) values (1, $1)", [purpose]);
    const after = (await client.query<{ c: string }>("select public.teka_database_purpose_class() as c")).rows[0]!.c;
    if (after !== purpose) throw new SealRefused("seal_not_effective", "The sealed purpose is not the database class (closed): nothing was kept");
    await client.query("commit");
    return { status: "sealed", purpose, database: target.database, currentClass: after };
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
}
