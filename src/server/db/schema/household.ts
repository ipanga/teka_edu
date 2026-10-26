/**
 * Household zone: the household (tenant) and its memberships (Phase 3A). Child profiles,
 * enrollments and grants are in ./children.ts (Phase 3B.1); invitations in
 * ./invitations.ts (Phase 3B.2); learning records are a later workstream. Row-level
 * security (Phase 3B.1 migration 0004, Phase 3B.2 migration 0006) applies to every
 * household-zone table.
 *
 * Database invariants claimed here (and tested in tests/integration/db-constraints):
 * - at most one active owner per household (partial UNIQUE);
 * - at least one active owner per existing household at commit (deferred constraint
 *   trigger, added in the SQL migration);
 * - one active membership per (household, adult) (partial UNIQUE);
 * - (id, household_id) is a candidate key so future child rows can use composite FKs.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { authUser } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const HOUSEHOLD_STATUSES = ["active", "deletion_scheduled"] as const;
export const MEMBERSHIP_ROLES = ["owner", "caregiver"] as const;
export const MEMBERSHIP_STATUSES = ["active", "removed", "left"] as const;

export const household = pgTable(
  "household",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    displayName: text("display_name"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    status: text("status", { enum: HOUSEHOLD_STATUSES }).notNull().default("active"),
    deletionScheduledAt: ts("deletion_scheduled_at"),
    deletionEffectiveAfter: ts("deletion_effective_after"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    check("household_status_check", sql`${t.status} in ('active', 'deletion_scheduled')`),
    check(
      "household_deletion_consistency",
      sql`(${t.status} = 'deletion_scheduled') = (${t.deletionScheduledAt} is not null and ${t.deletionEffectiveAfter} is not null)`,
    ),
    check(
      "household_display_name_check",
      sql`${t.displayName} is null or (char_length(${t.displayName}) between 1 and 40 and ${t.displayName} = btrim(${t.displayName}))`,
    ),
    check("household_version_positive", sql`${t.version} >= 1`),
    index("household_created_by_idx").on(t.createdByUserId),
  ],
);

export const householdMembership = pgTable(
  "household_membership",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    role: text("role", { enum: MEMBERSHIP_ROLES }).notNull(),
    status: text("status", { enum: MEMBERSHIP_STATUSES }).notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
    endedAt: ts("ended_at"),
    // Phase 3B.2: the invitation a caregiver membership was created from (NULL for the
    // owner bootstrap and for pre-3B.2 fixture rows). The composite foreign key
    // (invitation_id, household_id) -> household_invitation(id, household_id) is declared
    // in the reviewed migration 0006 (a Drizzle reference here would be circular).
    invitationId: uuid("invitation_id"),
    // Phase 3B.2: optimistic concurrency for grant replacement and removal; every UPDATE
    // advances it by exactly one (trigger in 0006).
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique("household_membership_id_household_key").on(t.id, t.householdId),
    // Phase 3B.1: lets a child grant require a CAREGIVER membership of the same household
    // through a composite foreign key (id, household_id, role).
    unique("household_membership_id_household_role_key").on(t.id, t.householdId, t.role),
    check("household_membership_role_check", sql`${t.role} in ('owner', 'caregiver')`),
    check("household_membership_status_check", sql`${t.status} in ('active', 'removed', 'left')`),
    check("household_membership_ended_consistency", sql`(${t.status} = 'active') = (${t.endedAt} is null)`),
    // An owner membership never comes from an invitation (invitations create caregivers only).
    check("household_membership_invitation_role", sql`${t.invitationId} is null or ${t.role} = 'caregiver'`),
    check("household_membership_version_positive", sql`${t.version} >= 1`),
    // One membership per invitation, ever (a replay can never create a second one).
    uniqueIndex("household_membership_invitation_uq")
      .on(t.invitationId)
      .where(sql`${t.invitationId} is not null`),
    uniqueIndex("household_membership_active_member_uq")
      .on(t.householdId, t.userId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex("household_membership_one_active_owner_uq")
      .on(t.householdId)
      .where(sql`${t.role} = 'owner' and ${t.status} = 'active'`),
    index("household_membership_user_active_idx")
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
  ],
);
