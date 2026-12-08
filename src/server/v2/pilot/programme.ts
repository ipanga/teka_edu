/**
 * TEKA-V2-P07B: read-only programme overview for the pedagogical staff (/pedagogie/pilote/tableau).
 *
 * Only data the editorial pilot page already reads (lesson editions, the visible pointer, the published fixture
 * calendar) plus the media manifests the server already loads for playback. No new grant, no write, no child or
 * household data. Called inside withEditorialPage after the pilot gate (pilotPageState) is "ok".
 */
import { sql } from "drizzle-orm";
import type { ContextTx } from "../../db/context";
import { calendarConfig } from "@/shared/contracts/v2/calendar";
import { PILOT_FIXTURE_ACADEMIC_YEAR, PILOT_FIXTURE_CALENDAR_PROFILE_ID } from "@/shared/contracts/v2/pilot-transport";
import { eligibleDates, expandCalendar } from "../planning/calendar";
import { loadPilotFixtureIndexes } from "./media";

export type ProgrammeCell = { editions: number; visibleDays: number; superseded: number };
export type ProgrammeMonth = { month: string; eligibleDays: number; vacationDays: number; grades: Record<string, ProgrammeCell> };
export type MediaSummary = { manifests: number; illustrations: number; audio: number; byEligibility: Record<string, number> } | null;
export type ProgrammeView = { calendar: { profileId: string; versionNo: number } | null; months: ProgrammeMonth[]; media: MediaSummary };

export async function pilotProgrammeView(tx: ContextTx): Promise<ProgrammeView> {
  const c = await tx.execute<{ id: string; version_no: number; settings: unknown }>(sql`
    select v.id::text as id, v.version_no, v.settings
      from teka_v2.calendar_profile_version v
      join teka_v2.curriculum_release r on r.id = v.release_id and r.status = 'published'
     where v.profile_id = ${PILOT_FIXTURE_CALENDAR_PROFILE_ID} and v.academic_year_id = ${PILOT_FIXTURE_ACADEMIC_YEAR}
     order by v.version_no desc limit 1`);
  const cal = c.rows[0];
  const parsed = cal ? calendarConfig.safeParse(cal.settings) : null;
  const expanded = parsed?.success ? expandCalendar(parsed.data) : null;

  const e = await tx.execute<{ month: string; grade_code: string; editions: number; visible_days: number }>(sql`
    select to_char(e.assignment_date, 'YYYY-MM') as month, e.grade_code, count(*)::int as editions,
           count(distinct v.assignment_date)::int as visible_days
      from teka_v2_pilot.lesson_edition e
      left join teka_v2_pilot.visible_edition v on v.edition_id = e.id and v.calendar_profile_version_id = e.calendar_profile_version_id
     -- TEKA-V2-P07B review MINOR-5: both sides on the SAME calendar version as the eligible days.
     where e.calendar_profile_version_id = ${cal?.id ?? null}::uuid
     group by 1, 2 order by 1, 2`);
  const months = new Map<string, ProgrammeMonth>();
  const monthOf = (m: string): ProgrammeMonth => {
    let x = months.get(m);
    if (!x) {
      const days = expanded ? expanded.days.filter((d) => d.date.startsWith(m)) : [];
      x = { month: m, eligibleDays: expanded ? eligibleDates(expanded, m).length : 0, vacationDays: days.filter((d) => d.eligible && d.duringVacation).length, grades: {} };
      months.set(m, x);
    }
    return x;
  };
  for (const r of e.rows) {
    monthOf(r.month).grades[r.grade_code] = { editions: Number(r.editions), visibleDays: Number(r.visible_days), superseded: Number(r.editions) - Number(r.visible_days) };
  }

  let media: MediaSummary = null;
  const store = await loadPilotFixtureIndexes();
  if (store && store.ok) {
    const seen = new Set<string>();
    const byEligibility: Record<string, number> = {};
    let illustrations = 0;
    let audio = 0;
    for (const idx of store.indexes) {
      for (const entry of idx.bySha.values()) {
        if (seen.has(entry.sha256)) continue;
        seen.add(entry.sha256);
        if (entry.kind === "illustration") illustrations++;
        else audio++;
        const k = (entry as { releaseEligibility?: string }).releaseEligibility ?? "unknown";
        byEligibility[k] = (byEligibility[k] ?? 0) + 1;
      }
    }
    media = { manifests: store.indexes.length, illustrations, audio, byEligibility };
  }
  return { calendar: cal ? { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: cal.version_no } : null, months: [...months.values()], media };
}
