/**
 * TEKA-V2-P02-A versioned learning-calendar contracts.
 *
 * - CalendarConfig: a generic, versioned reference calendar for one academic year: an inclusive ISO
 *   civil-date range, the eligible ISO weekdays, statutory holidays, OBSERVED holidays (each naming
 *   the statutory date it observes), and preschool vacations kept SEPARATE from holidays.
 * - CalendarOverrides: a household's choices on top of a config version: the vacation policy
 *   ("recommend" keeps vacation weekdays eligible and flags them; "exclude" removes them) and dated
 *   exceptions. Exceptions never overwrite holiday provenance and never make a holiday eligible.
 * - Household time zones: IANA Area/Location names only (Africa/Kinshasa, Africa/Lubumbashi, ...).
 *   The civil date of an instant is computed for an explicit zone with a FIXED locale; the host
 *   time zone and locale never decide eligibility.
 *
 * Expansion into days lives in src/server/v2/planning/calendar.ts.
 */
import { z } from "zod";
import { academicYearId, civilDaySpan, duplicatesOf, isIsoCivilDate, isoCivilDate, isoWeekday, recordVersion, safeText, slug } from "./common";

export const CALENDAR_SCHEMA = "teka-v2-calendar/1" as const;
export const CALENDAR_OVERRIDES_SCHEMA = "teka-v2-calendar-overrides/1" as const;
/** Upper bound of a calendar range, in civil days (bounded expansion). */
export const CALENDAR_MAX_DAYS = 400;

export const VACATION_POLICIES = ["recommend", "exclude"] as const;
export type VacationPolicy = (typeof VACATION_POLICIES)[number];

/* ------------------------------------------------------------------ household time zone */

/** IANA Area/Location[/Sub] identifiers only: no abbreviations ("WAT"), offsets ("+01:00") or "UTC+1". */
const IANA_ZONE_RE = /^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+-]{1,30}(?:\/[A-Za-z0-9_+-]{1,30})?$/;

export function isHouseholdTimeZone(value: string): boolean {
  if (value.length > 64 || !IANA_ZONE_RE.test(value)) return false;
  try {
    // Throws RangeError for a zone the runtime's tz database does not know.
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const householdTimeZone = z.string().max(64).refine(isHouseholdTimeZone, { message: "invalid_time_zone" });

/**
 * The household's civil date ("YYYY-MM-DD") at an instant, in an explicit IANA zone. Uses a fixed
 * "en-US" locale with the Gregorian calendar and Latin digits, read through formatToParts, so the
 * host locale and host time zone cannot change the answer.
 */
export function civilDateInTimeZone(epochMs: number, timeZone: string): string {
  if (!Number.isFinite(epochMs)) throw new RangeError("invalid_instant");
  if (!isHouseholdTimeZone(timeZone)) throw new RangeError("invalid_time_zone");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(epochMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const date = `${get("year").padStart(4, "0")}-${get("month")}-${get("day")}`;
  if (!isIsoCivilDate(date)) throw new RangeError("unrepresentable_civil_date");
  return date;
}

/* ------------------------------------------------------------------ config */

const holidayKey = slug(64);

export const statutoryHoliday = z.strictObject({ kind: z.literal("statutory"), date: isoCivilDate, key: holidayKey });
/** A holiday observed on `date` in place of the statutory `observes` date (e.g. a Sunday holiday moved to Saturday). */
export const observedHoliday = z.strictObject({ kind: z.literal("observed"), date: isoCivilDate, key: holidayKey, observes: isoCivilDate });
export const calendarHoliday = z.discriminatedUnion("kind", [statutoryHoliday, observedHoliday]);
export type CalendarHoliday = z.infer<typeof calendarHoliday>;

export const calendarVacation = z.strictObject({ key: slug(64), start: isoCivilDate, end: isoCivilDate });
export type CalendarVacation = z.infer<typeof calendarVacation>;

export const calendarRef = z.strictObject({ id: slug(64), version: recordVersion });
export type CalendarRef = z.infer<typeof calendarRef>;

export const calendarConfig = z
  .strictObject({
    schema: z.literal(CALENDAR_SCHEMA),
    id: slug(64),
    version: recordVersion,
    /** ISO 3166-1 alpha-2 jurisdiction, e.g. "CD". */
    jurisdiction: z.string().regex(/^[A-Z]{2}$/, { message: "invalid_jurisdiction" }),
    academicYear: academicYearId,
    range: z.strictObject({ start: isoCivilDate, end: isoCivilDate }),
    eligibleWeekdays: z.array(isoWeekday).min(1).max(7),
    defaultVacationPolicy: z.enum(VACATION_POLICIES),
    /** Zones households of this jurisdiction commonly use (hints; each household states its own). */
    jurisdictionTimeZones: z.array(householdTimeZone).min(1).max(8),
    provenance: z.strictObject({ referenceTable: z.string().max(160).regex(/^content\/v2\/[a-z0-9/_.-]+\.csv$/), note: safeText(400) }),
    holidays: z.array(calendarHoliday).max(64),
    vacations: z.array(calendarVacation).max(32),
  })
  .superRefine((c, ctx) => {
    const { start, end } = c.range;
    if (!isIsoCivilDate(start) || !isIsoCivilDate(end)) return;
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (end < start) {
      issue(["range"], "range_end_before_start");
      return;
    }
    if (civilDaySpan(start, end) > CALENDAR_MAX_DAYS) issue(["range"], "range_too_long");
    if (start.slice(0, 4) !== c.academicYear.slice(0, 4)) issue(["academicYear"], "academic_year_mismatch");
    for (const d of duplicatesOf(c.eligibleWeekdays)) issue(["eligibleWeekdays"], `duplicate_weekday:${d}`);
    const inRange = (d: string) => d >= start && d <= end;
    const statutory = new Set<string>();
    c.holidays.forEach((h, i) => {
      if (!inRange(h.date)) issue(["holidays", i], "holiday_outside_range");
      if (h.kind === "statutory") statutory.add(`${h.date}|${h.key}`);
    });
    for (const k of duplicatesOf(c.holidays.map((h) => `${h.kind}|${h.date}|${h.key}`))) issue(["holidays"], `duplicate_holiday:${k}`);
    c.holidays.forEach((h, i) => {
      if (h.kind !== "observed") return;
      if (!statutory.has(`${h.observes}|${h.key}`)) issue(["holidays", i], "observed_without_statutory");
      if (h.observes === h.date) issue(["holidays", i], "observed_on_same_date");
    });
    const sorted = [...c.vacations].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    c.vacations.forEach((v, i) => {
      if (v.end < v.start) issue(["vacations", i], "vacation_end_before_start");
      if (!inRange(v.start) || !inRange(v.end)) issue(["vacations", i], "vacation_outside_range");
    });
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.start <= sorted[i - 1]!.end) issue(["vacations"], `vacations_overlap:${sorted[i - 1]!.key}:${sorted[i]!.key}`);
    for (const k of duplicatesOf(c.vacations.map((v) => v.key))) issue(["vacations"], `duplicate_vacation:${k}`);
  });
export type CalendarConfig = z.infer<typeof calendarConfig>;

/* ------------------------------------------------------------------ household overrides */

export const calendarException = z.strictObject({
  date: isoCivilDate,
  /** include: lift a weekday or vacation exclusion (never a holiday). exclude: remove an eligible day. */
  action: z.enum(["include", "exclude"]),
  noteFr: safeText(200),
});
export type CalendarException = z.infer<typeof calendarException>;

export const calendarOverrides = z
  .strictObject({
    schema: z.literal(CALENDAR_OVERRIDES_SCHEMA),
    calendar: calendarRef,
    vacationPolicy: z.enum(VACATION_POLICIES),
    exceptions: z.array(calendarException).max(120),
  })
  .superRefine((o, ctx) => {
    for (const d of duplicatesOf(o.exceptions.map((e) => e.date))) ctx.addIssue({ code: "custom", path: ["exceptions"], message: `duplicate_exception:${d}` });
  });
export type CalendarOverrides = z.infer<typeof calendarOverrides>;
