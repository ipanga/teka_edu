/**
 * Phase 3E (Workstream C, Root gate 05 item 5): controlled LOCAL provisioning of an EDITORIAL role
 * (editorial_owner, or pedagogical_admin when operationally needed) on an EXISTING, active,
 * e-mail-verified account that the participating person chose themselves.
 *
 * - Runs with the migrator connection only (never a web route, never a public endpoint), refused in
 *   production, and ONLY on a database whose SQL class is canonical_local or canonical_rehearsal
 *   (migration 0022 teka_database_purpose_class): never on a fixture, closed or unsealed database.
 *   canonical_rehearsal accepts fictional .test accounts ONLY; canonical_local refuses them.
 * - Creates NO account, password, factor, session, code or token; impersonates nobody; records no
 *   decision. The grant starts in the existing unusable state 'pending_mfa_enrollment'; the 0008
 *   triggers bump the adult's security epoch (every earlier proof becomes invalid); every session of
 *   the adult is revoked here, so the next sign-in requires the existing verified TOTP enrolment and
 *   a password_totp staff session (decisions additionally need a fresh step-up, 0018).
 * - Dry run by default. --execute requires the re-typed address AND the exact participation
 *   statement typed by the operator while the person is present (PARTICIPATION_STATEMENT): an
 *   operator attestation of the person's participation, not an automated identity proof. The audit
 *   event names the adult by id only, the role, the database purpose and the counts (never the
 *   address, a name, a secret or a code); its participation is "attested_by_operator" in
 *   canonical_local only and "synthetic_simulation" in a rehearsal (Native05b).
 * - ONE transaction, ADULT FIRST: the adult's row FOR UPDATE (L2), then the shared staff_guard
 *   (L1, the order of the 0008 qualification trigger); the existing grants are read AFTER both waits.
 *   Idempotent: an existing active grant of the role is reported, nothing is duplicated or written.
 * - Multi-role grants follow the accepted RBAC (no mutual exclusion is invented); Superadmin is
 *   never provisioned here (scripts/operator/provision-lib.ts keeps that fictional-only scope) and a
 *   Superadmin grant alone never carries an editorial capability (SQL derives capabilities).
 */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertLocalDatabaseUrl, describeDatabaseUrl, LocalGuardError } from "../../src/server/config/local-guards";
import * as schema from "../../src/server/db/schema";
import { COMMON_MESSAGES, type FailureMessages } from "./safe-output";
import { InputCancelled } from "./tty";

export const EDITORIAL_PROVISIONABLE_ROLES = ["editorial_owner", "pedagogical_admin"] as const;
export type EditorialProvisionableRole = (typeof EDITORIAL_PROVISIONABLE_ROLES)[number];

/** Typed by the operator, verbatim, while the person who chose the account is present. */
export const PARTICIPATION_STATEMENT = "La personne titulaire de ce compte participe maintenant et a choisi elle-même ce compte.";

export type EditorialProvisionInput = {
  migratorUrl: string;
  /** Read from the terminal by the CLI (never argv); tests pass a fictional .test address. */
  email: string;
  role: string;
  reason: string;
  operator: string;
  execute: boolean;
  /** The re-typed address (required with execute). */
  confirm?: string;
  /** PARTICIPATION_STATEMENT, typed (required with execute). */
  participation?: string;
};

export type CanonicalPurpose = "canonical_local" | "canonical_rehearsal";

export type EditorialProvisionOutcome =
  | { status: "dry_run"; userId: string; role: EditorialProvisionableRole; purpose: CanonicalPurpose; wouldRevokeSessions: number; heldRoles: string[] }
  | { status: "granted"; grantId: string; userId: string; role: EditorialProvisionableRole; purpose: CanonicalPurpose; sessionsRevoked: number; heldRoles: string[] }
  | { status: "already_granted"; grantId: string; userId: string; role: EditorialProvisionableRole; purpose: CanonicalPurpose; heldRoles: string[] };

export class EditorialProvisionRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "EditorialProvisionRefused";
  }
}

/**
 * Native05b gate item 6: the STATIC text of every refusal the command prints (safe-output.ts). Each
 * code thrown by this library or its CLI has an entry (unit-pinned); nothing else is ever printed.
 */
export const EDITORIAL_PROVISION_MESSAGES: FailureMessages = {
  ...COMMON_MESSAGES,
  missing_arguments: "--role, --reason and --operator are required.",
  invalid_address: "The typed text is not a single e-mail address.",
  role_not_provisionable: "Only editorial_owner or pedagogical_admin can be provisioned by this command.",
  reason_required: "A reason of 1 to 300 characters is required.",
  operator_required: "An operator label of 1 to 120 characters is required.",
  confirmation_mismatch: "The re-typed address does not match the first one.",
  participation_not_attested: "The participation statement was not typed exactly.",
  purpose_not_canonical: "This database is not sealed for canonical editorial work (canonical_local or canonical_rehearsal).",
  rehearsal_fictional_only: "A rehearsal database accepts fictional .test accounts only.",
  fictional_in_canonical: "A fictional .test account cannot hold a genuine editorial role.",
  adult_not_found: "No existing adult account has this address (the person creates and verifies it first).",
  adult_not_active: "The adult account is not active.",
  adult_not_verified: "The adult's e-mail address is not verified.",
};

/** The allow-listed code of a known refusal of this command (null: an unexpected error, printed without details). */
export function provisionRefusalCode(e: unknown): string | null {
  if (e instanceof EditorialProvisionRefused || e instanceof InputCancelled) return e.code;
  if (e instanceof LocalGuardError) return "local_guard";
  return null;
}

const FICTIONAL = /^[^\s@]+@[^\s@]+\.test$/;
const ADDRESS = /^[^\s@]{1,64}@[^\s@]{1,253}$/;

/** Pure argument validation (unit-tested); returns the normalised address and role. */
export function validateEditorialProvisionInput(input: EditorialProvisionInput): { email: string; role: EditorialProvisionableRole; reason: string; operator: string } {
  const email = input.email.trim().toLowerCase();
  if (!ADDRESS.test(email)) throw new EditorialProvisionRefused("invalid_address", "The address is not a single e-mail address");
  if (!(EDITORIAL_PROVISIONABLE_ROLES as readonly string[]).includes(input.role)) {
    throw new EditorialProvisionRefused("role_not_provisionable", "Only editorial_owner or pedagogical_admin can be provisioned by this command");
  }
  const reason = input.reason.trim();
  const operator = input.operator.trim();
  if (reason.length < 1 || reason.length > 300) throw new EditorialProvisionRefused("reason_required", "A reason of 1 to 300 characters is required");
  if (operator.length < 1 || operator.length > 120) throw new EditorialProvisionRefused("operator_required", "An operator label of 1 to 120 characters is required");
  if (input.execute) {
    if ((input.confirm ?? "").trim().toLowerCase() !== email) throw new EditorialProvisionRefused("confirmation_mismatch", "The re-typed address does not match");
    if (input.participation !== PARTICIPATION_STATEMENT) {
      throw new EditorialProvisionRefused("participation_not_attested", "The participation statement was not typed exactly");
    }
  }
  return { email, role: input.role as EditorialProvisionableRole, reason, operator };
}

export async function provisionEditorialRole(input: EditorialProvisionInput): Promise<EditorialProvisionOutcome> {
  assertLocalDatabaseUrl(input.migratorUrl, "DATABASE_MIGRATOR_URL");
  if (describeDatabaseUrl(input.migratorUrl).user !== "teka_migrator") throw new LocalGuardError("Provisioning runs as the local teka_migrator role only");
  if (process.env.NODE_ENV === "production") throw new LocalGuardError("Editorial provisioning is local-only");
  const { email, role, reason, operator } = validateEditorialProvisionInput(input);

  const client = new pg.Client({ connectionString: input.migratorUrl, application_name: "teka-operator" });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    return await db.transaction(async (tx) => {
      // The database purpose (immutable once sealed): canonical classes only.
      const cls = await tx.execute<{ c: string | null }>(sql`select public.teka_database_purpose_class() as c`);
      const purpose = cls.rows[0]?.c;
      if (purpose !== "canonical_local" && purpose !== "canonical_rehearsal") {
        throw new EditorialProvisionRefused("purpose_not_canonical", "This database is not sealed for canonical editorial work (canonical_local or canonical_rehearsal)");
      }
      if (purpose === "canonical_rehearsal" && !FICTIONAL.test(email)) throw new EditorialProvisionRefused("rehearsal_fictional_only", "A rehearsal database accepts fictional .test accounts only");
      if (purpose === "canonical_local" && FICTIONAL.test(email)) throw new EditorialProvisionRefused("fictional_in_canonical", "A fictional .test account cannot hold a genuine editorial role");
      // Native05b gate item 7: only a genuine canonical_local grant records the real operator's
      // self-attestation of the person's participation; a rehearsal grant (fictional .test
      // account, typed statement simulated by tests) is a synthetic simulation, never a claim
      // that a human was present.
      const out = await grantStaffRoleOnTx(tx, {
        email,
        role,
        reason,
        operator,
        execute: input.execute,
        action: "staff.editorial_role.provisioned",
        metadata: {
          purpose,
          participation: purpose === "canonical_local" ? "attested_by_operator" : "synthetic_simulation",
        },
      });
      return { ...out, purpose } as EditorialProvisionOutcome;
    });
  } finally {
    await client.end();
  }
}

type GrantTx = Parameters<Parameters<ReturnType<typeof drizzle<typeof schema>>["transaction"]>[0]>[0];

export type GrantResult =
  | { status: "dry_run"; userId: string; role: string; wouldRevokeSessions: number; heldRoles: string[] }
  | { status: "granted"; grantId: string; userId: string; role: string; sessionsRevoked: number; heldRoles: string[] }
  | { status: "already_granted"; grantId: string; userId: string; role: string; heldRoles: string[] };

/**
 * The grant itself, inside the caller's transaction (shared by the local command above and the production operator
 * path, scripts/db/production/purpose-lib.ts; the CALLER has already checked the database purpose and the address
 * rule). ADULT FIRST: the adult's row FOR UPDATE (L2), then the shared staff_guard (L1, the 0008 order); grants read
 * after both waits; idempotent; sessions revoked BEFORE the insert (the real count), the 0008 trigger bumps the
 * security epoch; the grant starts 'pending_mfa_enrollment'; one audit event naming the adult by id only.
 */
export async function grantStaffRoleOnTx(
  tx: GrantTx,
  a: { email: string; role: string; reason: string; operator: string; execute: boolean; action: string; metadata: Record<string, string> },
): Promise<GrantResult> {
  const { email } = a;
  // L2 first: the adult's row (this locking statement decides nothing).
  const u = await tx.execute<{ id: string; status: string; email_verified: boolean }>(sql`
    select id, status, email_verified from auth_user where email = ${email} for update`);
  const user = u.rows[0];
  if (!user) throw new EditorialProvisionRefused("adult_not_found", "No existing adult account has this address (the person creates and verifies it first)");
  if (user.status !== "active") throw new EditorialProvisionRefused("adult_not_active", "The adult account is not active");
  if (!user.email_verified) throw new EditorialProvisionRefused("adult_not_verified", "The adult's e-mail address is not verified");
  // Then L1, the shared staff guard; everything below is read after both waits.
  await tx.execute(sql`select id from staff_guard where id = 1 for update`);
  const held = await tx.execute<{ id: string; role: string }>(sql`
    select id::text as id, role from staff_role_grant where user_id = ${user.id}::uuid and revoked_at is null order by role`);
  const heldRoles = held.rows.map((r) => r.role);
  const existing = held.rows.find((r) => r.role === a.role);
  if (existing) return { status: "already_granted", grantId: existing.id, userId: user.id, role: a.role, heldRoles };
  const live = await tx.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${user.id}::uuid`);
  if (!a.execute) return { status: "dry_run", userId: user.id, role: a.role, wouldRevokeSessions: live.rows[0]?.n ?? 0, heldRoles };
  // Sessions first (the real count), then the grant: its 0008 trigger bumps the security epoch.
  const revoked = await tx.execute(sql`delete from auth_session where user_id = ${user.id}::uuid returning id`);
  const g = await tx.execute<{ id: string }>(sql`
    insert into staff_role_grant (user_id, role, granted_by_operator, reason) values (${user.id}::uuid, ${a.role}, ${a.operator}, ${a.reason}) returning id::text as id`);
  const grantId = g.rows[0]?.id;
  if (!grantId) throw new Error("grant insert returned no row");
  await tx.insert(schema.auditEvent).values({
    actorType: "operator",
    actorLabel: a.operator,
    action: a.action,
    outcome: "success",
    targetType: "adult",
    targetId: user.id,
    reason: a.reason,
    metadata: { role: a.role, ...a.metadata, activation: "pending_mfa_enrollment", sessionsRevoked: revoked.rows.length },
  });
  await tx.execute(sql`update staff_guard set updated_at = now() where id = 1`);
  return { status: "granted", grantId, userId: user.id, role: a.role, sessionsRevoked: revoked.rows.length, heldRoles: [...heldRoles, a.role].sort() };
}
