/**
 * Controlled LOCAL operator revocation of ONE staff role grant (Phase 07-C security stream; mirror of provision-lib.ts).
 *
 * - Runs with the migrator (object owner) connection, never through a web route (the web path is the Superadmin API,
 *   src/server/admin/security.ts, which needs MFA + a fresh step-up inside SQL).
 * - Targets an EXISTING adult with a fictional .test address only, and an UNREVOKED grant of the named role.
 * - Requires an explicit reason, an operator label, --execute and a confirmation that repeats the e-mail address.
 *   Without --execute it is a dry run that changes nothing.
 * - One transaction, the provisioning lock order: the adult's row (L2, FOR UPDATE), the shared staff_guard row (L1),
 *   then the grant FOR UPDATE, all re-read after the waits. Refuses to remove the LAST qualified Superadmin (checked
 *   here precisely; the 0008 qualification trigger enforces it anyway: constraint last_superadmin).
 * - The write is the one the grant guard allows (revoked_at, revoked_by_operator, revoke_reason). The 0008 triggers then
 *   bump the adult's security epoch and DELETE EVERY SESSION of the adult: the revoked role stops working at the
 *   adult's next request (it is unauthenticated; a new sign-in re-reads the grants). Audit event
 *   'staff.role.revoked' (actor_type operator) in the same transaction.
 * - Replays are idempotent: no unrevoked grant of that role -> "not_granted", nothing written.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertLocalDatabaseUrl, describeDatabaseUrl, LocalGuardError } from "../../src/server/config/local-guards";
import * as schema from "../../src/server/db/schema";

export const REVOCABLE_ROLES = ["superadmin", "pedagogical_admin", "editorial_owner"] as const;
export type RevocableRole = (typeof REVOCABLE_ROLES)[number];

export type RevokeInput = { migratorUrl: string; email: string; role: string; reason: string; operator: string; execute: boolean; confirm?: string };

export type RevokeOutcome =
  | { status: "dry_run"; wouldRevoke: RevocableRole; grantId: string; userId: string; sessionsToEnd: number }
  | { status: "revoked"; grantId: string; userId: string; role: RevocableRole; sessionsEnded: number }
  | { status: "not_granted"; userId: string; role: RevocableRole };

export class RevokeRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RevokeRefused";
  }
}

export async function revokeStaff(input: RevokeInput): Promise<RevokeOutcome> {
  assertLocalDatabaseUrl(input.migratorUrl, "DATABASE_MIGRATOR_URL");
  if (describeDatabaseUrl(input.migratorUrl).user !== "teka_migrator") throw new LocalGuardError("Revocation runs as the local teka_migrator role only");
  if (process.env.NODE_ENV === "production") throw new LocalGuardError("Revocation is local-only in Phase 07-C");

  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.test$/.test(email)) throw new RevokeRefused("not_fictional", "Only fictional .test addresses may be changed in Phase 07-C");
  if (!(REVOCABLE_ROLES as readonly string[]).includes(input.role)) throw new RevokeRefused("unknown_role", "--role must be superadmin, pedagogical_admin or editorial_owner");
  const role = input.role as RevocableRole;
  const reason = input.reason.trim();
  const operator = input.operator.trim();
  // eslint-disable-next-line no-control-regex
  if (reason.length < 1 || reason.length > 300 || /[\u0000-\u001f\u007f]/.test(reason)) throw new RevokeRefused("reason_required", "A reason of 1 to 300 printable characters is required");
  if (operator.length < 1 || operator.length > 120) throw new RevokeRefused("operator_required", "An operator label of 1 to 120 characters is required");
  if (input.execute && (input.confirm ?? "").trim().toLowerCase() !== email) throw new RevokeRefused("confirmation_mismatch", "--confirm must repeat the target e-mail address exactly");

  const client = new pg.Client({ connectionString: input.migratorUrl, application_name: "teka-operator" });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    return await db.transaction(async (tx) => {
      const users = await tx.select({ id: schema.authUser.id }).from(schema.authUser).where(eq(schema.authUser.email, email)).for("update");
      const user = users[0];
      if (!user) throw new RevokeRefused("adult_not_found", "No existing adult account has this address");
      await tx.select().from(schema.staffGuard).where(eq(schema.staffGuard.id, 1)).for("update");
      const grants = await tx
        .select({ id: schema.staffRoleGrant.id })
        .from(schema.staffRoleGrant)
        .where(and(eq(schema.staffRoleGrant.userId, user.id), eq(schema.staffRoleGrant.role, role), isNull(schema.staffRoleGrant.revokedAt)))
        .for("update");
      const grant = grants[0];
      if (!grant) return { status: "not_granted", userId: user.id, role } as const;
      if (role === "superadmin") {
        const q = await tx.execute<{ target: boolean; others: number }>(sql`
          select ${user.id}::uuid in (select public.teka_qualified_superadmin_ids()) as target,
                 (select count(*)::int from public.teka_qualified_superadmin_ids() q where q <> ${user.id}::uuid) as others`);
        if (q.rows[0]!.target && q.rows[0]!.others === 0) throw new RevokeRefused("last_superadmin", "The last qualified Superadmin cannot lose the role");
      }
      const sessions = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${user.id}`)).rows[0]!.n;
      if (!input.execute) return { status: "dry_run", wouldRevoke: role, grantId: grant.id, userId: user.id, sessionsToEnd: sessions } as const;
      const done = await tx
        .update(schema.staffRoleGrant)
        .set({ revokedAt: sql`statement_timestamp()`, revokedByOperator: operator, revokeReason: reason })
        .where(and(eq(schema.staffRoleGrant.id, grant.id), isNull(schema.staffRoleGrant.revokedAt)))
        .returning({ id: schema.staffRoleGrant.id });
      if (done.length !== 1) throw new Error("grant update returned no row");
      await tx.insert(schema.auditEvent).values({
        actorType: "operator",
        actorLabel: operator,
        action: "staff.role.revoked",
        outcome: "success",
        targetType: "adult",
        targetId: user.id,
        reason,
        metadata: { grantId: grant.id, role, sessionsEnded: sessions },
      });
      await tx.update(schema.staffGuard).set({ updatedAt: sql`now()` }).where(eq(schema.staffGuard.id, 1));
      return { status: "revoked", grantId: grant.id, userId: user.id, role, sessionsEnded: sessions } as const;
    });
  } finally {
    await client.end();
  }
}
