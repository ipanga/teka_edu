/**
 * Household zone, Phase 3B.1: academic years (global reference data), child profiles,
 * enrollments and per-child caregiver grants.
 *
 * A child is never an account and never identified by a name or a level: every row has a
 * stable server-generated uuid, two siblings with the same name or level are two rows.
 * Collected: a private preferred name, the level through the enrollment, the academic
 * year and an optional start date (and later an optional English-support step). Never:
 * surname, birthdate, photo, school, address.
 *
 * Database invariants claimed here (tested in tests/integration/rls and children):
 * - every composite tenant foreign key column is NOT NULL (no MATCH SIMPLE escape);
 * - an enrollment belongs to a child of the SAME household, and to an existing academic
 *   year with the SAME bounds (composite FKs), its start date within those bounds;
 * - at most one open enrollment per child (partial UNIQUE);
 * - a grant targets a CAREGIVER membership of the SAME household (composite FK to
 *   (id, household_id, role)) and a child of the SAME household;
 * - at most one unrevoked grant per (membership, child) (partial UNIQUE).
 * Immutability triggers, row-level security and grants are in the reviewed SQL
 * migration 0004.
 */
import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { authUser } from "./auth";
import { household, householdMembership } from "./household";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });

export const SCHOOL_LEVELS = ["PS", "GS"] as const;
export type SchoolLevel = (typeof SCHOOL_LEVELS)[number];
export const ENGLISH_SUPPORT_STEPS = ["S1", "S2", "S3", "S4"] as const;
export type EnglishSupportStep = (typeof ENGLISH_SUPPORT_STEPS)[number];
export const ENROLLMENT_CLOSE_REASONS = ["level_change", "year_change"] as const;
export const CHILD_GRANT_PERMISSIONS = ["read", "record"] as const;
export type ChildGrantPermission = (typeof CHILD_GRANT_PERMISSIONS)[number];

/** Global reference data (no tenant): seeded by migration 0004 from the accepted calendar. */
export const academicYear = pgTable(
  "academic_year",
  {
    id: text("id").primaryKey(),
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("academic_year_bounds_key").on(t.id, t.startDate, t.endDate),
    check("academic_year_id_format", sql`${t.id} ~ '^[0-9]{4}-[0-9]{4}$'`),
    check("academic_year_bounds_check", sql`${t.startDate} < ${t.endDate}`),
  ],
);

export const childProfile = pgTable(
  "child_profile",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    preferredName: text("preferred_name").notNull(),
    englishSupportStep: text("english_support_step", { enum: ENGLISH_SUPPORT_STEPS }),
    archivedAt: ts("archived_at"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique("child_profile_id_household_key").on(t.id, t.householdId),
    // Private preferred name: 1-40 code points, trimmed, no "@", no run of two or more
    // digits (dates, years, phone numbers), no control character. The request contract
    // applies the same rule plus "contains a letter" (src/shared/contracts/children.ts).
    check(
      "child_profile_preferred_name_check",
      sql`char_length(${t.preferredName}) between 1 and 40 and ${t.preferredName} = btrim(${t.preferredName}) and position('@' in ${t.preferredName}) = 0 and ${t.preferredName} !~ '[0-9]{2}' and ${t.preferredName} !~ '[[:cntrl:]]'`,
    ),
    check("child_profile_english_step_check", sql`${t.englishSupportStep} is null or ${t.englishSupportStep} in ('S1', 'S2', 'S3', 'S4')`),
    check("child_profile_version_positive", sql`${t.version} >= 1`),
    index("child_profile_household_idx").on(t.householdId, t.archivedAt),
  ],
);

export const childEnrollment = pgTable(
  "child_enrollment",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    childId: uuid("child_id").notNull(),
    academicYearId: text("academic_year_id").notNull(),
    yearStart: day("year_start").notNull(),
    yearEnd: day("year_end").notNull(),
    level: text("level", { enum: SCHOOL_LEVELS }).notNull(),
    startDate: day("start_date"),
    openedAt: ts("opened_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    closeReason: text("close_reason", { enum: ENROLLMENT_CLOSE_REASONS }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
  },
  (t) => [
    foreignKey({ name: "child_enrollment_child_household_fk", columns: [t.childId, t.householdId], foreignColumns: [childProfile.id, childProfile.householdId] }).onDelete(
      "cascade",
    ),
    foreignKey({
      name: "child_enrollment_academic_year_fk",
      columns: [t.academicYearId, t.yearStart, t.yearEnd],
      foreignColumns: [academicYear.id, academicYear.startDate, academicYear.endDate],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    unique("child_enrollment_id_child_household_key").on(t.id, t.childId, t.householdId),
    // Phase 3C.2: target of the learning-session FK (a session has its enrollment's level and year).
    unique("child_enrollment_level_key").on(t.id, t.childId, t.householdId, t.level, t.academicYearId),
    check("child_enrollment_level_check", sql`${t.level} in ('PS', 'GS')`),
    check("child_enrollment_start_within_year", sql`${t.startDate} is null or (${t.startDate} >= ${t.yearStart} and ${t.startDate} <= ${t.yearEnd})`),
    check("child_enrollment_close_consistency", sql`(${t.closedAt} is null) = (${t.closeReason} is null)`),
    check("child_enrollment_close_reason_check", sql`${t.closeReason} is null or ${t.closeReason} in ('level_change', 'year_change')`),
    check("child_enrollment_close_after_open", sql`${t.closedAt} is null or ${t.closedAt} >= ${t.openedAt}`),
    // (child_id, household_id) rather than child_id alone: equivalent (the composite FK pins
    // household_id to the child's own household), but an insert that names another
    // household's child can never collide with that child's row: the answer is always the
    // foreign-key refusal, never an existence oracle.
    uniqueIndex("child_enrollment_one_open_uq")
      .on(t.childId, t.householdId)
      .where(sql`${t.closedAt} is null`),
    index("child_enrollment_household_child_idx").on(t.householdId, t.childId),
  ],
);

export const childGrant = pgTable(
  "child_grant",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    householdId: uuid("household_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    membershipRole: text("membership_role").notNull().default("caregiver"),
    childId: uuid("child_id").notNull(),
    permission: text("permission", { enum: CHILD_GRANT_PERMISSIONS }).notNull(),
    grantedAt: ts("granted_at").notNull().defaultNow(),
    grantedByUserId: uuid("granted_by_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    revokedAt: ts("revoked_at"),
    revokedByUserId: uuid("revoked_by_user_id").references(() => authUser.id, { onDelete: "restrict" }),
  },
  (t) => [
    foreignKey({
      name: "child_grant_caregiver_membership_fk",
      columns: [t.membershipId, t.householdId, t.membershipRole],
      foreignColumns: [householdMembership.id, householdMembership.householdId, householdMembership.role],
    }).onDelete("cascade"),
    foreignKey({ name: "child_grant_child_household_fk", columns: [t.childId, t.householdId], foreignColumns: [childProfile.id, childProfile.householdId] }).onDelete("cascade"),
    check("child_grant_membership_role_check", sql`${t.membershipRole} = 'caregiver'`),
    check("child_grant_permission_check", sql`${t.permission} in ('read', 'record')`),
    check("child_grant_revocation_consistency", sql`(${t.revokedAt} is null) = (${t.revokedByUserId} is null)`),
    uniqueIndex("child_grant_active_uq")
      .on(t.membershipId, t.childId)
      .where(sql`${t.revokedAt} is null`),
    index("child_grant_household_child_idx").on(t.householdId, t.childId),
  ],
);
