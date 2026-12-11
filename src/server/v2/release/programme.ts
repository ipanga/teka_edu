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
 * The lesson date then replaces "today" everywhere the family code uses it (daily plan, library, calendar, progress,
 * writes, media grants): an edition dated after it, or outside the window, is never offered. Visibility, approval
 * (edition_approval, publication guard of 0026), RLS and revocation are unchanged. The enrollment's optional start
 * date is not applied in programme mode (the programme decides the days).
 */
import { eligibleDates, type ExpandedCalendar } from "../planning/calendar";

export type PilotProgrammeRow = { firstLessonDate: string; lastLessonDate: string; startsOn: string };
/**
 * What pilotClock hands to the family code: the household's pilot day (0 = not started), the programme window and the
 * household's real civil date (`notAfter`: no window date after it is ever served).
 */
export type PilotProgrammeDay = { pilotDay: number; firstLessonDate: string; lastLessonDate: string; notAfter: string };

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

/** The eligible dates of the route calendar inside the programme window and not after the household's real today, in order. */
export function programmeWindowDates(cal: ExpandedCalendar, p: Pick<PilotProgrammeDay, "firstLessonDate" | "lastLessonDate" | "notAfter">): string[] {
  return eligibleDates(cal).filter((d) => d >= p.firstLessonDate && d <= p.lastLessonDate && d <= p.notAfter);
}

/** The lesson date of the household's pilot day on this route (null: not started, or no servable window date). */
export function programmeLessonDate(cal: ExpandedCalendar, p: PilotProgrammeDay): string | null {
  const dates = programmeWindowDates(cal, p);
  if (dates.length === 0 || !Number.isInteger(p.pilotDay) || p.pilotDay < 1) return null;
  return dates[Math.min(p.pilotDay, dates.length) - 1]!;
}
