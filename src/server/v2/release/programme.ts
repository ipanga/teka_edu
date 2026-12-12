/**
 * TEKA-V2-P09A: the date-independent pilot programme (server-only, pure; storage: migration 0032,
 * teka_v2_release.pilot_programme, one operator-written row).
 *
 * Without a programme row, an invited household follows the real calendar (pilotClock: today's lessons in the daily
 * plan, earlier days in the library, never a future day). The first pilot runs in December on the lessons of
 * 2026-09-01 … 2026-09-11, so the real date would offer nothing useful. With the row, an ADMITTED household (same
 * pilotClock gates: canonical database, invitation not revoked, release switches) follows the programme instead:
 *
 *   pilot day N  = the number of weekdays (Monday to Friday, household civil dates) from the household's programme
 *                  start through today, at least 1 once started. The start is the later of the programme's starts_on and
 *                  the civil date of the household's invitation (a household invited at a later stage starts at day 1).
 *                  A Saturday or Sunday keeps Friday's N (a weekend start is day 1 until Monday's day 1, Tuesday is 2).
 *                  BEFORE the start (today < starts_on in the household zone) N is 0: the programme is not open yet and
 *                  the child view is closed (review 11 m3).
 *   lesson date  = the N-th eligible date of the child's route calendar inside [first_lesson_date, last_lesson_date] AND
 *                  not after the household's real today, clamped to the last such date (after the end the last day stays
 *                  offered; earlier days stay in the library). A window date later than the real today is never served
 *                  (« never a future day », review 11 m5); a window with no such date has no lesson date.
 *   no lesson date (not started, empty window, window entirely in the future) = the child view is CLOSED (enabled
 *                  false, nothing played or recorded), never the real calendar (review 11 m1).
 *
 * TEKA-V2-P10A (follow the publications, docs/v2-phase10a/PROGRAMME-EXTENSION.md): the window may cover the whole school
 * year (migration 0033) while the lessons are published month by month. The route's servable window therefore also stops
 * at its LAST PUBLISHED date (the latest visible edition of the route inside the window, not after the real today):
 * days after it are not counted, so a child whose pilot day goes beyond the published lessons stays on the last
 * published lesson (as after the end of the window) instead of an empty day, and continues by itself when the next
 * package is published (no release, no re-record). Gaps BEFORE that date (an excluded or withdrawn lesson) keep the
 * calendar pacing: that grade has no plan that day, exactly as before. A route with no published date in the window keeps
 * the previous behaviour (no clamp). The mapping of the days already reached never changes when a later month is
 * published, so attempts, progress and history (bound to editions) are untouched.
 *
 * The lesson date then replaces "today" everywhere the family code uses it (daily plan, library, calendar, progress,
 * writes, media grants): an edition dated after it, or outside the window, is never offered. Visibility, approval
 * (edition_approval, publication guard of 0026), RLS and revocation are unchanged. The enrollment's optional start
 * date is not applied in programme mode (the programme decides the days).
 */
import { sql } from "drizzle-orm";
import type { ContextTx } from "../../db/context";
import { eligibleDates, type ExpandedCalendar } from "../planning/calendar";

export type PilotProgrammeRow = { firstLessonDate: string; lastLessonDate: string; startsOn: string };
/**
 * What pilotClock hands to the family code: the household's pilot day (0 = not started), the programme window and the
 * household's real civil date (`notAfter`: no window date after it is ever served).
 */
export type PilotProgrammeDay = {
  pilotDay: number;
  firstLessonDate: string;
  lastLessonDate: string;
  notAfter: string;
  /**
   * TEKA-V2-P10A: the route's last published date inside the window (routeProgramme); absent or null = no clamp (the
   * household-level clock, or a route with nothing published in the window).
   */
  lastPublished?: string | null;
};

const DAY_MS = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** Weekdays (Monday to Friday) from `from` through `to`, both included; 0 when `to` is before `from`. */
export function weekdaysBetween(from: string, to: string): number {
  const a = ms(from);
  const b = ms(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  const days = Math.round((b - a) / DAY_MS) + 1;
  const full = Math.floor(days / 7);
  let n = full * 5;
  const startDow = new Date(a).getUTCDay(); // 0 Sunday … 6 Saturday
  for (let i = 0; i < days % 7; i++) {
    const dow = (startDow + i) % 7;
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

/**
 * The household's pilot day: 0 before the start (the later of the programme start and the invitation date, household
 * civil dates), otherwise the weekdays from the start through today, at least 1.
 */
export function pilotDayNumber(row: PilotProgrammeRow, invitedOn: string, today: string): number {
  const start = invitedOn > row.startsOn ? invitedOn : row.startsOn;
  if (today < start) return 0;
  return Math.max(1, weekdaysBetween(start, today));
}

/**
 * The eligible dates of the route calendar inside the programme window, not after the household's real today and not
 * after the route's last published date (when known), in order.
 */
export function programmeWindowDates(cal: ExpandedCalendar, p: Pick<PilotProgrammeDay, "firstLessonDate" | "lastLessonDate" | "notAfter" | "lastPublished">): string[] {
  const published = p.lastPublished ?? null;
  return eligibleDates(cal).filter((d) => d >= p.firstLessonDate && d <= p.lastLessonDate && d <= p.notAfter && (published === null || d <= published));
}

/** The lesson date of the household's pilot day on this route (null: not started, or no servable window date). */
export function programmeLessonDate(cal: ExpandedCalendar, p: PilotProgrammeDay): string | null {
  const dates = programmeWindowDates(cal, p);
  if (dates.length === 0 || !Number.isInteger(p.pilotDay) || p.pilotDay < 1) return null;
  return dates[Math.min(p.pilotDay, dates.length) - 1]!;
}

/**
 * TEKA-V2-P10A: the household programme narrowed to one route: its last published date inside the window (the latest
 * VISIBLE edition of the route's calendar version and grade, the same source as the daily plan), never after the real
 * today. Read in the request transaction as teka_app (RLS applies as for the plan). One indexed aggregate per request.
 */
export async function routeProgramme(tx: ContextTx, route: { calendarVersionId: string; gradeCode: string }, p: PilotProgrammeDay): Promise<PilotProgrammeDay> {
  const until = p.lastLessonDate < p.notAfter ? p.lastLessonDate : p.notAfter;
  const r = await tx.execute<{ last: string | null }>(sql`
    select max(v.assignment_date)::text as last
      from teka_v2_pilot.visible_edition v
     where v.calendar_profile_version_id = ${route.calendarVersionId}::uuid and v.grade_code = ${route.gradeCode}
       and v.assignment_date between ${p.firstLessonDate}::date and ${until}::date`);
  return { ...p, lastPublished: r.rows[0]?.last ?? null };
}
