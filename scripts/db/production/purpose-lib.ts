/**
 * OVH production readiness S3 (migration 0023): the owner-run production PURPOSE seal and the audited FIRST ROLE
 * procedure, on a client already connected through production-db.ts (pinned endpoint, Teka-CA TLS, teka_migrator) and
 * whose target identity assertDedicatedTarget has ALREADY proven (database teka_production, role model, cluster).
 *
 * SEAL (`run.ts seal [--execute]`): the one-time row (id 1, 'canonical_production'). The 0023 SQL seal guard refuses
 * any supplied binding, DERIVES the database name and the cluster system identifier, refuses unless the session AND
 * current role are teka_migrator and the database is FRESH (sealed accepted curriculum, staff_guard singleton, zero
 * accounts, sessions, grants, content, decisions, mail, audit). This command additionally requires, for --execute, the
 * OWNER-RECORDED cluster system identifier (TEKA_EXPECTED_SYSTEM_IDENTIFIER) and compares it with the identifier the
 * guard stored, in the same transaction, before COMMIT. An existing seal is reported only when the class SQL computes
 * NOW is canonical_production; a seal row that reads closed (restored under another name or onto another cluster) is
 * refused and never repaired, re-bound or re-sealed: recovery onto a new cluster is a FRESH database (migrate --fresh,
 * curriculum, seal, owner re-registration and re-acceptance), never a copy of the old seal, accounts or decisions.
 *
 * FIRST ROLE (`run.ts provision-role --role <r> --reason <...> --operator <...> [--execute]`): grants editorial_owner,
 * pedagogical_admin or superadmin to an EXISTING, active, e-mail-verified account the person registered themselves,
 * ONLY on a database whose class is canonical_production, never to a fictional .test address. TTY-only: the address is
 * typed masked (never argv, never printed), re-typed for --execute, and the operator types the participation statement
 * while the person is present. Creates no account, password, factor, session, code or token, resets no factor, and
 * impersonates nobody: the grant starts 'pending_mfa_enrollment', every session of the adult is revoked and the 0008
 * trigger bumps the security epoch, so the role is usable only after the person's own TOTP enrolment and a
 * password_totp staff session (editorial decisions additionally need a fresh step-up, 0018 / 0023). Bounded
 * Superadmin: STAFF_FUNCTIONS_AVAILABLE stays false (src/server/authz/policy.ts), so an MFA-qualified Superadmin reaches
 * the reserved /admin answer only: no household, child or editorial capability (Superadmin never implies editorial
 * powers). The audit event names the adult by id only.
 */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";
import * as schema from "../../../src/server/db/schema";
import { EditorialProvisionRefused, grantStaffRoleOnTx, PARTICIPATION_STATEMENT, type GrantResult } from "../../operator/provision-editorial-lib";
import { ELIGIBILITY_SQL, sealBlockers } from "../../operator/seal-purpose-lib";
import { PRODUCTION_DATABASE } from "../../../src/server/config/production";
import { ProductionDbError } from "./production-db";

export const PRODUCTION_PURPOSE = "canonical_production";

export type ProductionSealOutcome =
  | { status: "dry_run"; currentClass: string; eligibleNow: boolean; blockers: string[]; systemIdentifierRecorded: boolean }
  | { status: "sealed"; currentClass: typeof PRODUCTION_PURPOSE }
  | { status: "already_sealed"; currentClass: typeof PRODUCTION_PURPOSE };

type Client = Pick<pg.Client, "query">;

/** The seal (dry run by default). The caller has proven the target; `expectedSystemIdentifier` is the owner's record. */
export async function productionSeal(client: Client, opts: { execute: boolean; expectedSystemIdentifier: string | null }): Promise<ProductionSealOutcome> {
  if (opts.execute && opts.expectedSystemIdentifier === null) {
    throw new ProductionDbError("system_identifier_required", ["seal --execute needs the owner-recorded TEKA_EXPECTED_SYSTEM_IDENTIFIER"]);
  }
  await client.query("begin");
  try {
    const cls = (await client.query<{ c: string | null }>("select public.teka_database_purpose_class() as c")).rows[0]?.c ?? "closed";
    const row = (await client.query<{ purpose: string; database_name: string; system_identifier: string }>("select purpose, database_name, system_identifier from public.database_purpose"))
      .rows[0];
    if (row) {
      await client.query("rollback");
      if (row.purpose !== PRODUCTION_PURPOSE) throw new ProductionDbError("already_sealed_other", ["this database carries another purpose (immutable)"]);
      if (cls !== PRODUCTION_PURPOSE) throw new ProductionDbError("sealed_but_closed", ["a seal row is present but the class is closed (restored or copied elsewhere): never repaired or re-sealed"]);
      if (opts.expectedSystemIdentifier !== null && row.system_identifier !== opts.expectedSystemIdentifier) {
        throw new ProductionDbError("sealed_but_closed", ["the stored seal is not bound to the owner-recorded cluster"]);
      }
      return { status: "already_sealed", currentClass: PRODUCTION_PURPOSE };
    }
    if (!opts.execute) {
      const blockers = sealBlockers((await client.query<Record<string, unknown>>(ELIGIBILITY_SQL)).rows[0] ?? {});
      await client.query("rollback");
      return { status: "dry_run", currentClass: cls, eligibleNow: blockers.length === 0, blockers, systemIdentifierRecorded: opts.expectedSystemIdentifier !== null };
    }
    // Only (id, purpose): the 0023 BEFORE INSERT guard refuses any binding value and derives every binding column.
    await client.query("insert into public.database_purpose (id, purpose) values (1, 'canonical_production')");
    const after = (await client.query<{ c: string | null }>("select public.teka_database_purpose_class() as c")).rows[0]?.c;
    const sealed = (await client.query<{ database_name: string; system_identifier: string; sealed_by: string }>(
      "select database_name, system_identifier, sealed_by from public.database_purpose",
    )).rows[0];
    if (
      after !== PRODUCTION_PURPOSE ||
      sealed?.database_name !== PRODUCTION_DATABASE.database ||
      sealed.system_identifier !== opts.expectedSystemIdentifier ||
      sealed.sealed_by !== PRODUCTION_DATABASE.migratorRole
    ) {
      throw new ProductionDbError("seal_not_effective", ["the new seal is not bound to the dedicated database, the owner-recorded cluster and teka_migrator: nothing was kept"]);
    }
    await client.query("commit");
    return { status: "sealed", currentClass: PRODUCTION_PURPOSE };
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}

export const PRODUCTION_ROLES = ["editorial_owner", "pedagogical_admin", "superadmin"] as const;
export type ProductionRole = (typeof PRODUCTION_ROLES)[number];

const ADDRESS = /^[^\s@]{1,64}@[^\s@]{1,253}$/;
const FICTIONAL = /^[^\s@]+@[^\s@]+\.test$/;

export type ProductionRoleInput = {
  /** Typed masked at the terminal (never argv). */
  email: string;
  role: string;
  reason: string;
  operator: string;
  execute: boolean;
  confirm?: string;
  participation?: string;
};

/** PURE (unit-tested): the validated arguments; refusal codes only (EditorialProvisionRefused, static messages). */
export function validateProductionRoleInput(i: ProductionRoleInput): { email: string; role: ProductionRole; reason: string; operator: string } {
  const email = i.email.trim().toLowerCase();
  if (!ADDRESS.test(email)) throw new EditorialProvisionRefused("invalid_address", "The address is not a single e-mail address");
  if (FICTIONAL.test(email)) throw new EditorialProvisionRefused("fictional_in_canonical", "A fictional .test account cannot hold a production role");
  if (!(PRODUCTION_ROLES as readonly string[]).includes(i.role)) throw new EditorialProvisionRefused("role_not_provisionable", "Only editorial_owner, pedagogical_admin or superadmin");
  const reason = i.reason.trim();
  const operator = i.operator.trim();
  if (reason.length < 1 || reason.length > 300) throw new EditorialProvisionRefused("reason_required", "A reason of 1 to 300 characters is required");
  if (operator.length < 1 || operator.length > 120) throw new EditorialProvisionRefused("operator_required", "An operator label of 1 to 120 characters is required");
  if (i.execute) {
    if ((i.confirm ?? "").trim().toLowerCase() !== email) throw new EditorialProvisionRefused("confirmation_mismatch", "The re-typed address does not match");
    if (i.participation !== PARTICIPATION_STATEMENT) throw new EditorialProvisionRefused("participation_not_attested", "The participation statement was not typed exactly");
  }
  return { email, role: i.role as ProductionRole, reason, operator };
}

/** The first-role procedure on the proven production target (one transaction; the shared grant routine). */
export async function productionProvisionRole(client: pg.Client, input: ProductionRoleInput): Promise<GrantResult & { purpose: typeof PRODUCTION_PURPOSE }> {
  const v = validateProductionRoleInput(input);
  const db = drizzle(client, { schema });
  return db.transaction(async (tx) => {
    const cls = (await tx.execute<{ c: string | null }>(sql`select public.teka_database_purpose_class() as c`)).rows[0]?.c;
    if (cls !== PRODUCTION_PURPOSE) throw new EditorialProvisionRefused("purpose_not_production", "This database is not sealed canonical_production");
    const out = await grantStaffRoleOnTx(tx, {
      ...v,
      execute: input.execute,
      action: v.role === "superadmin" ? "staff.role.provisioned" : "staff.editorial_role.provisioned",
      metadata: { purpose: PRODUCTION_PURPOSE, participation: "attested_by_operator", procedure: "production_first_role" },
    });
    return { ...out, purpose: PRODUCTION_PURPOSE };
  });
}
