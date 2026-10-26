/**
 * Platform zone, Phase 3A subset: staff role grants (provisioning foundation only),
 * the shared staff guard row, the append-only audit log and the idempotency records
 * used by household onboarding.
 *
 * Staff functionality is DISABLED in Phase 3A: staff MFA is not implemented, so a
 * grant can only exist in the unusable state 'pending_mfa_enrollment' (database CHECK).
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const STAFF_ROLES = ["superadmin", "pedagogical_admin", "editorial_owner"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const staffRoleGrant = pgTable(
  "staff_role_grant",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    role: text("role", { enum: STAFF_ROLES }).notNull(),
    activation: text("activation").notNull().default("pending_mfa_enrollment"),
    grantedAt: ts("granted_at").notNull().defaultNow(),
    grantedByOperator: text("granted_by_operator").notNull(),
    reason: text("reason").notNull(),
    revokedAt: ts("revoked_at"),
    revokedByOperator: text("revoked_by_operator"),
    revokeReason: text("revoke_reason"),
  },
  (t) => [
    check("staff_role_grant_role_check", sql`${t.role} in ('superadmin', 'pedagogical_admin', 'editorial_owner')`),
    // Phase 3A: no grant can be usable until staff MFA exists.
    check("staff_role_grant_activation_check", sql`${t.activation} = 'pending_mfa_enrollment'`),
    check("staff_role_grant_operator_check", sql`char_length(btrim(${t.grantedByOperator})) between 1 and 120`),
    check("staff_role_grant_reason_check", sql`char_length(btrim(${t.reason})) between 1 and 300`),
    check(
      "staff_role_grant_revocation_consistency",
      sql`(${t.revokedAt} is null) = (${t.revokedByOperator} is null) and (${t.revokedAt} is null) = (${t.revokeReason} is null)`,
    ),
    uniqueIndex("staff_role_grant_active_uq")
      .on(t.userId, t.role)
      .where(sql`${t.revokedAt} is null`),
  ],
);

/** Singleton row (id = 1) locked by every path that changes staff qualification. */
export const staffGuard = pgTable(
  "staff_guard",
  {
    id: smallint("id").primaryKey(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [check("staff_guard_singleton", sql`${t.id} = 1`)],
);

export const AUDIT_ACTOR_TYPES = ["adult", "operator", "system"] as const;
export const AUDIT_OUTCOMES = ["success", "denied", "failure"] as const;

/** Append-only (UPDATE/DELETE/TRUNCATE are rejected by triggers; the runtime role may only INSERT). */
export const auditEvent = pgTable(
  "audit_event",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: ts("occurred_at").notNull().defaultNow(),
    actorType: text("actor_type", { enum: AUDIT_ACTOR_TYPES }).notNull(),
    actorUserId: uuid("actor_user_id"),
    actorLabel: text("actor_label"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    outcome: text("outcome", { enum: AUDIT_OUTCOMES }).notNull(),
    reason: text("reason"),
    requestId: text("request_id"),
    metadata: jsonb("metadata").$type<Record<string, string | number | boolean | null>>(),
  },
  (t) => [
    check("audit_event_actor_type_check", sql`${t.actorType} in ('adult', 'operator', 'system')`),
    check("audit_event_outcome_check", sql`${t.outcome} in ('success', 'denied', 'failure')`),
    check("audit_event_action_format", sql`${t.action} ~ '^[a-z][a-z_]*(\\.[a-z][a-z_]*)+$'`),
    check("audit_event_reason_length", sql`${t.reason} is null or char_length(${t.reason}) <= 300`),
    check("audit_event_label_length", sql`${t.actorLabel} is null or char_length(${t.actorLabel}) <= 120`),
    check("audit_event_metadata_size", sql`${t.metadata} is null or pg_column_size(${t.metadata}) <= 2048`),
    index("audit_event_occurred_at_idx").on(t.occurredAt),
    index("audit_event_target_idx").on(t.targetType, t.targetId),
  ],
);

/**
 * Narrow idempotency store for creation POSTs (Phase 3A: household onboarding).
 * Scope = (actor, household, operation, resource, key); same key + same fingerprint
 * replays the stored response, same key + different fingerprint is a 409.
 */
export const idempotencyRecord = pgTable(
  "idempotency_record",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    householdId: uuid("household_id"),
    operation: text("operation").notNull(),
    resourceKey: text("resource_key").notNull().default(""),
    idempotencyKey: uuid("idempotency_key").notNull(),
    requestFingerprint: text("request_fingerprint").notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
  },
  (t) => [
    unique("idempotency_record_scope_key")
      .on(t.actorUserId, t.householdId, t.operation, t.resourceKey, t.idempotencyKey)
      .nullsNotDistinct(),
    check("idempotency_record_fingerprint_check", sql`${t.requestFingerprint} ~ '^[0-9a-f]{64}$'`),
    check("idempotency_record_status_check", sql`${t.responseStatus} between 200 and 599`),
    check("idempotency_record_expiry_check", sql`${t.expiresAt} > ${t.createdAt}`),
    index("idempotency_record_expires_at_idx").on(t.expiresAt),
  ],
);
