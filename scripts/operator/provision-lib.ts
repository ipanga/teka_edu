/**
 * Controlled LOCAL operator provisioning of the initial Superadmin grant (Phase 3A).
 *
 * - Runs with the migrator (object owner) connection, never through a web route.
 * - Targets an EXISTING, active, e-mail-verified, fictional adult (.test address only).
 * - Requires an explicit reason, an operator label, --execute and a confirmation that
 *   repeats the e-mail address. Without --execute it is a dry run that changes nothing.
 * - In one transaction: locks the shared staff_guard row, re-reads the adult, creates at
 *   most ONE grant in the unusable state 'pending_mfa_enrollment' (database CHECK), revokes
 *   every existing session of that adult and writes an audit event.
 * - Replays are idempotent: an existing active grant is reported, nothing is duplicated.
 * - Only the 'superadmin' role can be provisioned here; it never implies the
 *   editorial-owner capability. Staff MFA does not exist yet, so the grant unlocks nothing.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertLocalDatabaseUrl, describeDatabaseUrl, LocalGuardError } from "../../src/server/config/local-guards";
import * as schema from "../../src/server/db/schema";

export type ProvisionInput = {
  migratorUrl: string;
  email: string;
  role: string;
  reason: string;
  operator: string;
  execute: boolean;
  confirm?: string;
};

export type ProvisionOutcome =
  | { status: "dry_run"; wouldGrant: "superadmin"; userId: string }
  | { status: "granted"; grantId: string; userId: string; sessionsRevoked: number }
  | { status: "already_granted"; grantId: string; userId: string };

export class ProvisionRefused extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "ProvisionRefused";
  }
}

export async function provisionStaff(input: ProvisionInput): Promise<ProvisionOutcome> {
  assertLocalDatabaseUrl(input.migratorUrl, "DATABASE_MIGRATOR_URL");
  if (describeDatabaseUrl(input.migratorUrl).user !== "teka_migrator") {
    throw new LocalGuardError("Provisioning runs as the local teka_migrator role only");
  }
  if (process.env.NODE_ENV === "production") throw new LocalGuardError("Provisioning is local-only in Phase 3A");

  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.test$/.test(email)) throw new ProvisionRefused("not_fictional", "Only fictional .test addresses may be provisioned in Phase 3A");
  if (input.role !== "superadmin") throw new ProvisionRefused("role_not_provisionable", "Phase 3A provisions only the initial superadmin grant");
  const reason = input.reason.trim();
  const operator = input.operator.trim();
  if (reason.length < 1 || reason.length > 300) throw new ProvisionRefused("reason_required", "A reason of 1 to 300 characters is required");
  if (operator.length < 1 || operator.length > 120) throw new ProvisionRefused("operator_required", "An operator label of 1 to 120 characters is required");
  if (input.execute && (input.confirm ?? "").trim().toLowerCase() !== email) {
    throw new ProvisionRefused("confirmation_mismatch", "--confirm must repeat the target e-mail address exactly");
  }

  const client = new pg.Client({ connectionString: input.migratorUrl, application_name: "teka-operator" });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    return await db.transaction(async (tx) => {
      await tx.select().from(schema.staffGuard).where(eq(schema.staffGuard.id, 1)).for("update");
      const users = await tx
        .select({ id: schema.authUser.id, status: schema.authUser.status, emailVerified: schema.authUser.emailVerified })
        .from(schema.authUser)
        .where(eq(schema.authUser.email, email))
        .for("update");
      const user = users[0];
      if (!user) throw new ProvisionRefused("adult_not_found", "No existing adult account has this address");
      if (user.status !== "active") throw new ProvisionRefused("adult_not_active", "The adult account is not active");
      if (!user.emailVerified) throw new ProvisionRefused("adult_not_verified", "The adult's e-mail address is not verified");

      const existing = await tx
        .select({ id: schema.staffRoleGrant.id })
        .from(schema.staffRoleGrant)
        .where(and(eq(schema.staffRoleGrant.userId, user.id), eq(schema.staffRoleGrant.role, "superadmin"), isNull(schema.staffRoleGrant.revokedAt)))
        .limit(1);
      if (existing[0]) return { status: "already_granted", grantId: existing[0].id, userId: user.id } as const;
      if (!input.execute) return { status: "dry_run", wouldGrant: "superadmin", userId: user.id } as const;

      // Phase 3B.3: sessions are revoked BEFORE the grant insert so that the count reported
      // is the real one (the grant's security-epoch trigger, migration 0008, would otherwise
      // delete them first); the trigger still bumps the epoch, so every pending proof of the
      // adult is permanently invalid, and the adult must enrol a factor at the next sign-in.
      const revoked = await tx.delete(schema.authSession).where(eq(schema.authSession.userId, user.id)).returning({ id: schema.authSession.id });
      const [grant] = await tx
        .insert(schema.staffRoleGrant)
        .values({ userId: user.id, role: "superadmin", grantedByOperator: operator, reason })
        .returning({ id: schema.staffRoleGrant.id });
      if (!grant) throw new Error("grant insert returned no row");
      await tx.insert(schema.auditEvent).values({
        actorType: "operator",
        actorLabel: operator,
        action: "staff.role.provisioned",
        outcome: "success",
        targetType: "adult",
        targetId: user.id,
        reason,
        metadata: { role: "superadmin", activation: "pending_mfa_enrollment", sessionsRevoked: revoked.length },
      });
      await tx.update(schema.staffGuard).set({ updatedAt: sql`now()` }).where(eq(schema.staffGuard.id, 1));
      return { status: "granted", grantId: grant.id, userId: user.id, sessionsRevoked: revoked.length } as const;
    });
  } finally {
    await client.end();
  }
}
