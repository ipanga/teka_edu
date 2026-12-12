/**
 * TEKA V2 Phase 05-B release storage (migration 0026): schema `teka_v2_release` holds the canonical switches, the
 * invited households and the edition approvals. Mirror only: functions, triggers, RLS policies and grants are in the
 * reviewed SQL (src/server/db/migrations/0026_v2_release.sql).
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, pgSchema, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { household } from "./household";
import { v2PilotLessonEdition } from "./v2-pilot";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const tekaV2Release = pgSchema("teka_v2_release");

/** Release switches (one row, id 1): migrator-controlled, closed by default. */
export const v2ReleaseRuntimeToggle = tekaV2Release.table(
  "runtime_toggle",
  {
    id: smallint("id").primaryKey().default(1),
    familyRead: boolean("family_read").notNull().default(false),
    familyProgress: boolean("family_progress").notNull().default(false),
  },
  (t) => [check("release_toggle_singleton", sql`${t.id} = 1`)],
);

/** Invited households (at most five current ones, by trigger). */
export const v2ReleasePilotHousehold = tekaV2Release.table(
  "pilot_household",
  {
    householdId: uuid("household_id").primaryKey(),
    timeZone: text("time_zone").notNull(),
    invitedAt: ts("invited_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [
    foreignKey({ name: "pilot_household_household_id_fkey", columns: [t.householdId], foreignColumns: [household.id] }).onDelete("cascade"),
    check("pilot_household_zone_check", sql`${t.timeZone} in ('Africa/Kinshasa', 'Africa/Lubumbashi')`),
  ],
);

/** The immutable approval of exactly one edition's content and media manifest. */
export const v2ReleaseEditionApproval = tekaV2Release.table(
  "edition_approval",
  {
    editionId: uuid("edition_id").primaryKey(),
    contentSha256: text("content_sha256").notNull(),
    mediaManifestSha256: text("media_manifest_sha256").notNull(),
    approvedBy: text("approved_by").notNull(),
    approvalReference: text("approval_reference").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "edition_approval_edition_id_fkey", columns: [t.editionId], foreignColumns: [v2PilotLessonEdition.id] }).onDelete("restrict"),
    check("edition_approval_content_check", sql`${t.contentSha256} ~ '^[0-9a-f]{64}$'`),
    check("edition_approval_media_check", sql`${t.mediaManifestSha256} ~ '^[0-9a-f]{64}$'`),
    check("edition_approval_by_check", sql`char_length(btrim(${t.approvedBy})) between 1 and 120`),
    check("edition_approval_reference_check", sql`char_length(btrim(${t.approvalReference})) between 1 and 300`),
  ],
);

/**
 * TEKA-V2-P09A (migration 0032): the date-independent pilot programme (one row, id 1; no row = the real calendar).
 * Operator-written (migrator); teka_app reads it. src/server/v2/release/programme.ts maps a household's pilot day to a
 * lesson date of [first_lesson_date, last_lesson_date].
 * TEKA-V2-P10A (migration 0033): the window may cover one school year (at most 366 days, was 62), so the programme can
 * follow monthly publications up to the end of 2026-2027 without a new release (docs/v2-phase10a/PROGRAMME-EXTENSION.md).
 */
export const v2ReleasePilotProgramme = tekaV2Release.table(
  "pilot_programme",
  {
    id: smallint("id").primaryKey().default(1),
    firstLessonDate: date("first_lesson_date", { mode: "string" }).notNull(),
    lastLessonDate: date("last_lesson_date", { mode: "string" }).notNull(),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    recordedBy: text("recorded_by").notNull(),
    reference: text("reference").notNull(),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    check("pilot_programme_singleton", sql`${t.id} = 1`),
    check("pilot_programme_window_check", sql`${t.firstLessonDate} <= ${t.lastLessonDate} and ${t.lastLessonDate} - ${t.firstLessonDate} <= 366`),
    check("pilot_programme_by_check", sql`char_length(btrim(${t.recordedBy})) between 1 and 120`),
    check("pilot_programme_reference_check", sql`char_length(btrim(${t.reference})) between 1 and 300`),
  ],
);

/** Every teka_v2_release table, in creation order. */
export const V2_RELEASE_TABLES = [v2ReleaseRuntimeToggle, v2ReleasePilotHousehold, v2ReleaseEditionApproval, v2ReleasePilotProgramme] as const;
