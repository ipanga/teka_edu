/**
 * Household zone, Phase 3B.2: caregiver invitations and the exact child grants they
 * propose.
 *
 * An invitation is bound to ONE household, ONE canonical (trimmed, lower-case) e-mail
 * address and ONE random 32-byte token of which only the SHA-256 is stored. It creates at
 * most one CAREGIVER membership (never an owner) with exactly its proposed grants.
 * "Expired" is derived from expires_at (set by the database, 7 days); a creation for the
 * same address retires an expired pending row (status 'expired') before inserting the new
 * one, so the one-pending-per-address rule never blocks a resend.
 *
 * Database invariants claimed here (tested in tests/integration/invitations-db.test.ts):
 * - every composite tenant foreign key column is NOT NULL, except the accepted membership,
 *   which is NULL exactly while the invitation is not accepted (CHECK);
 * - the inviter is an OWNER membership of the SAME household, the accepted membership a
 *   CAREGIVER membership of the SAME household (composite FKs to (id, household_id, role));
 * - a proposed grant targets a child of the SAME household (composite FK);
 * - status and its timestamps/actors are consistent (CHECKs); at most one pending
 *   invitation per (household, address) (partial UNIQUE); a token hash is unique.
 * Transitions, immutability, row-level security and grants are in the reviewed SQL
 * migration 0006.
 */
import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { authUser } from "./auth";
import { childProfile, CHILD_GRANT_PERMISSIONS } from "./children";
import { household, householdMembership } from "./household";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const INVITATION_STATUSES = ["pending", "accepted", "revoked", "expired"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];
export const INVITATION_PURPOSE = "household_invitation";

export const householdInvitation = pgTable(
  "household_invitation",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    invitedEmail: text("invited_email").notNull(),
    tokenHash: text("token_hash").notNull(),
    purpose: text("purpose").notNull().default(INVITATION_PURPOSE),
    inviterMembershipId: uuid("inviter_membership_id").notNull(),
    inviterRole: text("inviter_role").notNull().default("owner"),
    grantedRole: text("granted_role").notNull().default("caregiver"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    status: text("status", { enum: INVITATION_STATUSES }).notNull().default("pending"),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at")
      .notNull()
      .default(sql`now() + interval '7 days'`),
    acceptedByUserId: uuid("accepted_by_user_id").references(() => authUser.id, { onDelete: "restrict" }),
    acceptedMembershipId: uuid("accepted_membership_id"),
    acceptedAt: ts("accepted_at"),
    revokedAt: ts("revoked_at"),
    revokedByUserId: uuid("revoked_by_user_id").references(() => authUser.id, { onDelete: "restrict" }),
    retiredAt: ts("retired_at"),
  },
  (t) => [
    unique("household_invitation_id_household_key").on(t.id, t.householdId),
    unique("household_invitation_token_hash_key").on(t.tokenHash),
    foreignKey({
      name: "household_invitation_inviter_fk",
      columns: [t.inviterMembershipId, t.householdId, t.inviterRole],
      foreignColumns: [householdMembership.id, householdMembership.householdId, householdMembership.role],
    }).onDelete("cascade"),
    foreignKey({
      name: "household_invitation_accepted_membership_fk",
      columns: [t.acceptedMembershipId, t.householdId, t.grantedRole],
      foreignColumns: [householdMembership.id, householdMembership.householdId, householdMembership.role],
    }).onDelete("cascade"),
    check("household_invitation_purpose_check", sql`${t.purpose} = 'household_invitation'`),
    check("household_invitation_inviter_role_check", sql`${t.inviterRole} = 'owner'`),
    check("household_invitation_granted_role_check", sql`${t.grantedRole} = 'caregiver'`),
    check("household_invitation_status_check", sql`${t.status} in ('pending', 'accepted', 'revoked', 'expired')`),
    // Canonical address: the same form as the authentication library's (trim + lower case).
    check(
      "household_invitation_email_check",
      sql`${t.invitedEmail} = lower(btrim(${t.invitedEmail})) and char_length(${t.invitedEmail}) between 3 and 254 and position('@' in ${t.invitedEmail}) > 1`,
    ),
    check("household_invitation_token_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("household_invitation_expiry_check", sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      "household_invitation_accepted_consistency",
      sql`(${t.status} = 'accepted' and ${t.acceptedByUserId} is not null and ${t.acceptedMembershipId} is not null and ${t.acceptedAt} is not null) or (${t.status} <> 'accepted' and ${t.acceptedByUserId} is null and ${t.acceptedMembershipId} is null and ${t.acceptedAt} is null)`,
    ),
    check(
      "household_invitation_revoked_consistency",
      sql`(${t.status} = 'revoked' and ${t.revokedAt} is not null and ${t.revokedByUserId} is not null) or (${t.status} <> 'revoked' and ${t.revokedAt} is null and ${t.revokedByUserId} is null)`,
    ),
    check("household_invitation_retired_consistency", sql`(${t.status} = 'expired') = (${t.retiredAt} is not null)`),
    // At most one PENDING invitation per (household, address). Expired pending rows are
    // retired by the creation transaction first (services/invitations.ts).
    uniqueIndex("household_invitation_one_pending_uq")
      .on(t.householdId, t.invitedEmail)
      .where(sql`${t.status} = 'pending'`),
    index("household_invitation_household_created_idx").on(t.householdId, t.createdAt),
  ],
);

export const invitationChildGrant = pgTable(
  "invitation_child_grant",
  {
    invitationId: uuid("invitation_id").notNull(),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    permission: text("permission", { enum: CHILD_GRANT_PERMISSIONS }).notNull(),
  },
  (t) => [
    primaryKey({ name: "invitation_child_grant_pkey", columns: [t.invitationId, t.childId] }),
    foreignKey({
      name: "invitation_child_grant_invitation_fk",
      columns: [t.invitationId, t.householdId],
      foreignColumns: [householdInvitation.id, householdInvitation.householdId],
    }).onDelete("cascade"),
    foreignKey({ name: "invitation_child_grant_child_fk", columns: [t.childId, t.householdId], foreignColumns: [childProfile.id, childProfile.householdId] }).onDelete(
      "cascade",
    ),
    check("invitation_child_grant_permission_check", sql`${t.permission} in ('read', 'record')`),
    index("invitation_child_grant_household_child_idx").on(t.householdId, t.childId),
  ],
);
