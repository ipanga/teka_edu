/**
 * TEKA-V2-P02-A calendar expansion (pure, string dates, UTC arithmetic only: the host time zone
 * and locale never affect a result).
 *
 * Rules, per civil day of the configured range:
 * - a weekday outside `eligibleWeekdays` is excluded ("weekend" for ISO 6/7, otherwise
 *   "weekday_not_eligible"), unless a household "include" exception lifts it;
 * - a statutory holiday and an observed holiday are ALWAYS excluded (an exception cannot lift them);
 * - a vacation day is excluded only under the "exclude" policy (and an "include" exception lifts
 *   that); under the default "recommend" policy it stays eligible and is flagged;
 * - an "exclude" exception removes the day with reason "exception".
 * Holiday keys, observed-for dates and the vacation key are always reported, whatever the outcome
 * (provenance is never overwritten by an exception).
 */
import { addCivilDays, civilDateFromDayNumber, civilDayNumber, isIsoCivilDate, isoWeekdayOf, yearMonthOf, type IsoWeekday } from "@/shared/contracts/v2/common";
import { civilDateInTimeZone, type CalendarConfig, type CalendarOverrides, type CalendarRef, type VacationPolicy } from "@/shared/contracts/v2/calendar";

/** Fixed order in which reasons are reported (matches the reference table). */
export const EXCLUSION_REASONS = ["weekend", "weekday_not_eligible", "statutory_holiday", "observed_holiday", "vacation", "exception"] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

export type CalendarDay = {
  date: string;
  isoWeekday: IsoWeekday;
  statutoryHolidays: string[];
  observedHolidays: { key: string; observes: string }[];
  vacation: string | null;
  exception: { action: "include" | "exclude"; noteFr: string } | null;
  eligible: boolean;
  exclusionReasons: ExclusionReason[];
  /** Eligible day inside a vacation: offered as a lighter, recommended day (policy "recommend"). */
  duringVacation: boolean;
};

export type ExpandedCalendar = { calendar: CalendarRef; vacationPolicy: VacationPolicy; days: CalendarDay[] };

export class CalendarError extends Error {
  constructor(readonly issues: string[]) {
    super(`calendar_invalid: ${issues.join("; ")}`);
    this.name = "CalendarError";
  }
}

/** Issues of household overrides against one calendar config version (empty = applicable). */
export function overridesIssues(config: CalendarConfig, overrides: CalendarOverrides): string[] {
  const issues: string[] = [];
  if (overrides.calendar.id !== config.id || overrides.calendar.version !== config.version) issues.push("calendar_ref_mismatch");
  const holidayDates = new Set(config.holidays.map((h) => h.date));
  for (const e of overrides.exceptions) {
    if (e.date < config.range.start || e.date > config.range.end) issues.push(`exception_outside_range:${e.date}`);
    if (e.action === "include" && holidayDates.has(e.date)) issues.push(`exception_cannot_include_holiday:${e.date}`);
  }
  return issues;
}

export function expandCalendar(config: CalendarConfig, overrides: CalendarOverrides | null = null): ExpandedCalendar {
  if (overrides) {
    const issues = overridesIssues(config, overrides);
    if (issues.length > 0) throw new CalendarError(issues);
  }
  const policy = overrides?.vacationPolicy ?? config.defaultVacationPolicy;
  const weekdays = new Set<number>(config.eligibleWeekdays);
  const exceptions = new Map((overrides?.exceptions ?? []).map((e) => [e.date, e]));
  const statutory = new Map<string, string[]>();
  const observed = new Map<string, { key: string; observes: string }[]>();
  for (const h of config.holidays) {
    if (h.kind === "statutory") statutory.set(h.date, [...(statutory.get(h.date) ?? []), h.key]);
    else observed.set(h.date, [...(observed.get(h.date) ?? []), { key: h.key, observes: h.observes }]);
  }

  const days: CalendarDay[] = [];
  const last = civilDayNumber(config.range.end);
  for (let n = civilDayNumber(config.range.start); n <= last; n++) {
    const date = civilDateFromDayNumber(n);
    const wd = isoWeekdayOf(date);
    const exception = exceptions.get(date) ?? null;
    const include = exception?.action === "include";
    const vacation = config.vacations.find((v) => date >= v.start && date <= v.end)?.key ?? null;
    const st = statutory.get(date) ?? [];
    const ob = observed.get(date) ?? [];

    const reasons: ExclusionReason[] = [];
    if (!weekdays.has(wd) && !include) reasons.push(wd >= 6 ? "weekend" : "weekday_not_eligible");
    if (st.length > 0) reasons.push("statutory_holiday");
    if (ob.length > 0) reasons.push("observed_holiday");
    if (vacation !== null && policy === "exclude" && !include) reasons.push("vacation");
    if (exception?.action === "exclude") reasons.push("exception");
    const eligible = reasons.length === 0;

    days.push({
      date,
      isoWeekday: wd,
      statutoryHolidays: st,
      observedHolidays: ob,
      vacation,
      exception: exception ? { action: exception.action, noteFr: exception.noteFr } : null,
      eligible,
      exclusionReasons: reasons,
      duringVacation: eligible && vacation !== null,
    });
  }
  return { calendar: { id: config.id, version: config.version }, vacationPolicy: policy, days };
}

/**
 * The database rule of migration 0027 (teka_v2.calendar_day_refusal), in TypeScript: null when `date` is a learning
 * day of the calendar version under its DEFAULT vacation policy (no household overrides), otherwise the first exclusion
 * reason in EXCLUSION_REASONS order, or "outside_calendar" outside the configured range. Lesson editions and Phase 02
 * daily assignments are refused by PostgreSQL exactly when this is non-null (parity: tests/integration/v2-calendar-learning-day.test.ts).
 */
export function learningDayRefusal(config: CalendarConfig, date: string): ExclusionReason | "outside_calendar" | null {
  const day = calendarDayOn(expandCalendar(config), date);
  if (!day || day.date !== date) return "outside_calendar";
  return day.eligible ? null : (day.exclusionReasons[0] ?? "exception");
}

export function eligibleDates(cal: ExpandedCalendar, month?: string): string[] {
  return cal.days.filter((d) => d.eligible && (month === undefined || yearMonthOf(d.date) === month)).map((d) => d.date);
}

/**
 * True when `date` is an eligible learning day INSIDE a preschool vacation (policy "recommend"). Such a day only offers
 * an optional activity: the family pages say so and nothing makes it mandatory, late or a catch-up.
 */
export function isVacationLearningDay(cal: ExpandedCalendar, date: string): boolean {
  if (!isIsoCivilDate(date)) return false; // never throws
  const day = calendarDayOn(cal, date);
  return day !== null && day.date === date && day.duringVacation;
}

export function calendarDayOn(cal: ExpandedCalendar, date: string): CalendarDay | null {
  const first = cal.days[0];
  if (!first) return null;
  const i = civilDayNumber(date) - civilDayNumber(first.date);
  return cal.days[i] ?? null;
}

/** The household's day at an instant (its own IANA zone decides the civil date). */
export function calendarDayAt(cal: ExpandedCalendar, epochMs: number, timeZone: string): CalendarDay | null {
  return calendarDayOn(cal, civilDateInTimeZone(epochMs, timeZone));
}

/** The next eligible civil date on or after `date`, or null past the range. */
export function nextEligibleDate(cal: ExpandedCalendar, date: string): string | null {
  let d = date;
  let day = calendarDayOn(cal, d);
  while (day) {
    if (day.eligible) return d;
    d = addCivilDays(d, 1);
    day = calendarDayOn(cal, d);
  }
  return null;
}

export type CalendarSummary = {
  days: number;
  eligible: number;
  holidayDates: string[];
  eligibleDuringVacation: number;
  eligibleByMonth: Record<string, number>;
};

export function summarizeCalendar(cal: ExpandedCalendar): CalendarSummary {
  const eligibleByMonth: Record<string, number> = {};
  for (const d of cal.days) {
    const m = yearMonthOf(d.date);
    eligibleByMonth[m] = (eligibleByMonth[m] ?? 0) + (d.eligible ? 1 : 0);
  }
  return {
    days: cal.days.length,
    eligible: cal.days.filter((d) => d.eligible).length,
    holidayDates: cal.days.filter((d) => d.statutoryHolidays.length > 0 || d.observedHolidays.length > 0).map((d) => d.date),
    eligibleDuringVacation: cal.days.filter((d) => d.duringVacation).length,
    eligibleByMonth,
  };
}

/** One (date, grade, slot) cell a schedule may fill. */
export type ScheduleSlot = { date: string; grade: string; slot: number; key: string };

/** Slot grid over eligible dates: every grade gets `slotsPerDay` slots on each eligible date. */
export function buildSlotGrid(cal: ExpandedCalendar, grades: readonly string[], opts: { slotsPerDay?: number; month?: string } = {}): ScheduleSlot[] {
  const per = opts.slotsPerDay ?? 1;
  if (!Number.isInteger(per) || per < 1 || per > 4) throw new RangeError("invalid_slots_per_day");
  const out: ScheduleSlot[] = [];
  for (const date of eligibleDates(cal, opts.month)) {
    for (const grade of grades) for (let slot = 1; slot <= per; slot++) out.push({ date, grade, slot, key: `${date}#${grade}#${slot}` });
  }
  return out;
}
