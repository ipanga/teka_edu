/**
 * TEKA-V2-P05B: the ONE source of "today" and of household admission for V2 family code (server-only).
 *
 *   - fixture mode (canUseV2Foundations): the packaged September fixture day, unchanged, no query;
 *   - canonical mode (canUseV2Release): only for a database whose canonical_db() holds AND a household with a
 *     current (not revoked) invitation. The day is the real civil date in that household's DRC IANA zone.
 * Anything else is null: closed. There is no fallback date and no environment clock override; `nowMs` is a
 * function argument for tests only. The database policies of migration 0026 decide independently.
 *
 * TEKA-V2-P09A: when the operator has recorded a pilot programme (migration 0032, ./programme.ts), a canonical clock also
 * carries the household's pilot day; the family code then maps it to a lesson date of the programme window instead of
 * using `day`. A database without 0032 has no programme (calendar behaviour); a programme table this role cannot read
 * is closed (null), never silently ignored.
 */
import { sql } from "drizzle-orm";
import { civilDateInTimeZone } from "@/shared/contracts/v2/calendar";
import type { ContextTx } from "../../db/context";
import { canUseV2Foundations, canUseV2Release } from "../feature";
import { pilotFixtureDay } from "../pilot/fixture-day";
import { pilotDayNumber, type PilotProgrammeDay } from "./programme";

export type PilotClock =
  | { mode: "fixture"; day: string | null; timeZone: null }
  | { mode: "canonical"; day: string; timeZone: string; programme: PilotProgrammeDay | null };

export async function pilotClock(
  tx: ContextTx,
  householdId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  nowMs: number = Date.now(),
  /** Canonical only: also require family_progress (enrollment writes). Reads need family_read alone. */
  write: boolean = false,
): Promise<PilotClock | null> {
  if (canUseV2Foundations(env)) return { mode: "fixture", day: pilotFixtureDay(env), timeZone: null };
  if (!canUseV2Release(env)) return null;
  // Asked through the catalog first: a database without 0026 is closed, never an aborted transaction.
  // to_regclass on a schema without USAGE raises (PG17), so it is only evaluated once USAGE is known (review 11 m2): a role
  // without USAGE gets a clean closed clock (V1 family pages), never an error.
  const present = await tx.execute<{ ok: boolean; programme: "absent" | "readable" | "unreadable" }>(sql`
    select s.ok,
           case when not s.ok then 'absent'
                when pg_catalog.to_regclass('teka_v2_release.pilot_programme') is null then 'absent'
                when pg_catalog.has_table_privilege(pg_catalog.to_regclass('teka_v2_release.pilot_programme'), 'SELECT') then 'readable'
                else 'unreadable' end as programme
      from (select coalesce((select has_schema_privilege(n.oid, 'USAGE') from pg_catalog.pg_namespace n where n.nspname = 'teka_v2_release'), false) as ok) s`);
  if (present.rows[0]?.ok !== true) return null;
  const programmeTable = present.rows[0].programme;
  if (programmeTable === "unreadable") return null;
  const r = await tx.execute<{ time_zone: string; invited_at: string | Date }>(sql`
    select h.time_zone, h.invited_at from teka_v2_release.pilot_household h
     where h.household_id = ${householdId}::uuid and h.revoked_at is null and teka_v2_release.canonical_db()
       and teka_v2_pilot.family_open(${write})`);
  const timeZone = r.rows[0]?.time_zone;
  if (!timeZone) return null;
  const day = civilDateInTimeZone(nowMs, timeZone);
  let programme: PilotProgrammeDay | null = null;
  if (programmeTable === "readable") {
    const p = await tx.execute<{ first_lesson_date: string; last_lesson_date: string; starts_on: string }>(sql`
      select first_lesson_date::text as first_lesson_date, last_lesson_date::text as last_lesson_date, starts_on::text as starts_on
        from teka_v2_release.pilot_programme where id = 1`);
    const row = p.rows[0];
    if (row) {
      const invitedOn = civilDateInTimeZone(new Date(r.rows[0]!.invited_at).getTime(), timeZone);
      const pilotDay = pilotDayNumber({ firstLessonDate: row.first_lesson_date, lastLessonDate: row.last_lesson_date, startsOn: row.starts_on }, invitedOn, day);
      programme = { pilotDay, firstLessonDate: row.first_lesson_date, lastLessonDate: row.last_lesson_date, notAfter: day };
    }
  }
  return { mode: "canonical", day, timeZone, programme };
}
