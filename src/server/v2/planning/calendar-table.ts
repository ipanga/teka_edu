/**
 * TEKA-V2-P02-A reader of the authoritative DRC calendar reference table
 * (content/v2/foundations/drc-calendar-2026-27.csv) and a row-by-row comparison against an
 * expanded calendar under BOTH vacation policies. The table is a verification witness: the
 * calendar config (JSON) is the data; the expansion must reproduce every row of the table.
 */
import { isIsoCivilDate } from "@/shared/contracts/v2/common";
import type { ExpandedCalendar } from "./calendar";

export const CALENDAR_TABLE_HEADER = [
  "date",
  "iso_weekday",
  "statutory_holiday",
  "observed_holiday",
  "preschool_vacation",
  "eligible_default",
  "eligible_excluding_vacation",
  "default_exclusion_reasons",
  "optional_exclusion_reasons",
] as const;

export type CalendarTableRow = {
  date: string;
  isoWeekday: number;
  statutoryHoliday: string;
  observedHoliday: string;
  vacation: string;
  eligibleDefault: boolean;
  eligibleExcludingVacation: boolean;
  defaultReasons: string;
  optionalReasons: string;
};

export class CalendarTableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarTableError";
  }
}

const FIELD = /^[a-z0-9|_-]*$/;

/** Strict reader: exact header, 9 unquoted fields per row, LF or CRLF, one trailing newline at most. */
export function parseCalendarTable(text: string): CalendarTableRow[] {
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  if (lines.length < 2) throw new CalendarTableError("empty_table");
  if (lines[0] !== CALENDAR_TABLE_HEADER.join(",")) throw new CalendarTableError("unexpected_header");
  if (lines.length > 401) throw new CalendarTableError("too_many_rows");
  return lines.slice(1).map((line, i) => {
    const f = line.split(",");
    if (f.length !== CALENDAR_TABLE_HEADER.length || !f.every((x) => FIELD.test(x))) throw new CalendarTableError(`bad_row:${i + 2}`);
    const [date, wd, st, ob, vac, ed, ex, dr, or] = f as [string, string, string, string, string, string, string, string, string];
    const flag = (v: string) => {
      if (v !== "0" && v !== "1") throw new CalendarTableError(`bad_flag:${i + 2}`);
      return v === "1";
    };
    if (!isIsoCivilDate(date) || !/^[1-7]$/.test(wd)) throw new CalendarTableError(`bad_row:${i + 2}`);
    return { date, isoWeekday: Number(wd), statutoryHoliday: st, observedHoliday: ob, vacation: vac, eligibleDefault: flag(ed), eligibleExcludingVacation: flag(ex), defaultReasons: dr, optionalReasons: or };
  });
}

/**
 * Every disagreement between the table and the two expansions (recommend = default policy,
 * exclude = optional vacation exclusion). Empty = every row reproduced, including overlaps
 * (holiday inside a vacation, weekend inside a vacation, statutory + observed on one date).
 */
export function compareWithCalendarTable(byDefault: ExpandedCalendar, excludingVacation: ExpandedCalendar, rows: readonly CalendarTableRow[]): string[] {
  const out: string[] = [];
  if (byDefault.vacationPolicy !== "recommend") out.push("default_expansion_policy_not_recommend");
  if (excludingVacation.vacationPolicy !== "exclude") out.push("optional_expansion_policy_not_exclude");
  if (byDefault.days.length !== rows.length) out.push(`day_count:${byDefault.days.length}!=${rows.length}`);
  if (excludingVacation.days.length !== rows.length) out.push(`day_count_optional:${excludingVacation.days.length}!=${rows.length}`);
  rows.forEach((r, i) => {
    const d = byDefault.days[i];
    const x = excludingVacation.days[i];
    if (!d || !x) return;
    const diff = (field: string, got: string | number | boolean, want: string | number | boolean) => {
      if (got !== want) out.push(`${r.date}:${field}:${String(got)}!=${String(want)}`);
    };
    diff("date", d.date, r.date);
    diff("date_optional", x.date, r.date);
    diff("iso_weekday", d.isoWeekday, r.isoWeekday);
    diff("statutory_holiday", d.statutoryHolidays.join("|"), r.statutoryHoliday);
    diff("observed_holiday", d.observedHolidays.map((o) => o.key).join("|"), r.observedHoliday);
    diff("preschool_vacation", d.vacation ?? "", r.vacation);
    diff("eligible_default", d.eligible, r.eligibleDefault);
    diff("eligible_excluding_vacation", x.eligible, r.eligibleExcludingVacation);
    diff("default_exclusion_reasons", d.exclusionReasons.join("|"), r.defaultReasons);
    diff("optional_exclusion_reasons", x.exclusionReasons.join("|"), r.optionalReasons);
  });
  return out;
}
