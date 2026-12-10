/**
 * TEKA-V2-P09A: the pure pilot-programme mapping (src/server/v2/release/programme.ts): pilot day N from weekdays since
 * the household's start, and the N-th eligible lesson date of the window on a real Monday-Friday calendar.
 */
import { describe, expect, it } from "vitest";
import { expandCalendar } from "@/server/v2/planning/calendar";
import { pilotDayNumber, programmeLessonDate, programmeWindowDates, weekdaysBetween } from "@/server/v2/release/programme";
import { calendarConfig } from "@/shared/contracts/v2/calendar";

const CAL = expandCalendar(
  calendarConfig.parse({
    schema: "teka-v2-calendar/1",
    id: "fx-programme-unit",
    version: 1,
    jurisdiction: "CD",
    academicYear: "2026-2027",
    range: { start: "2026-09-01", end: "2027-07-02" },
    eligibleWeekdays: [1, 2, 3, 4, 5],
    defaultVacationPolicy: "recommend",
    jurisdictionTimeZones: ["Africa/Kinshasa"],
    provenance: { referenceTable: "content/v2/foundations/fixture-calendar.csv", note: "FICTIF : calendrier de test." },
    holidays: [],
    vacations: [],
  }),
);
const WINDOW = { firstLessonDate: "2026-09-01", lastLessonDate: "2026-09-11", notAfter: "2026-12-11" };
const SEPT = ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04", "2026-09-07", "2026-09-08", "2026-09-09", "2026-09-10", "2026-09-11"];

describe("weekdaysBetween", () => {
  it("counts Monday to Friday, both ends included", () => {
    expect(weekdaysBetween("2026-12-14", "2026-12-14")).toBe(1); // Monday
    expect(weekdaysBetween("2026-12-14", "2026-12-18")).toBe(5);
    expect(weekdaysBetween("2026-12-14", "2026-12-20")).toBe(5); // through Sunday
    expect(weekdaysBetween("2026-12-14", "2026-12-21")).toBe(6);
    expect(weekdaysBetween("2026-12-12", "2026-12-13")).toBe(0); // a weekend only
    expect(weekdaysBetween("2026-12-11", "2026-12-10")).toBe(0); // reversed
    expect(weekdaysBetween("2026-12-01", "2027-01-31")).toBe(44);
    expect(weekdaysBetween("x", "2026-12-10")).toBe(0);
  });
});

describe("pilotDayNumber", () => {
  const row = { ...WINDOW, startsOn: "2026-12-14" };
  it("is 0 (not open) before starts_on; then starts at 1; Saturday and Sunday keep Friday's day", () => {
    expect(pilotDayNumber(row, "2026-12-10", "2026-12-11")).toBe(0); // before the start (review 11 m3)
    expect(pilotDayNumber(row, "2026-12-10", "2026-12-13")).toBe(0); // the Sunday before
    expect(pilotDayNumber(row, "2026-12-10", "2026-12-14")).toBe(1);
    expect(pilotDayNumber(row, "2026-12-10", "2026-12-18")).toBe(5);
    expect(pilotDayNumber(row, "2026-12-10", "2026-12-19")).toBe(5);
    expect(pilotDayNumber(row, "2026-12-10", "2026-12-21")).toBe(6);
  });
  it("uses the later of the programme start and the invitation date", () => {
    expect(pilotDayNumber(row, "2026-12-21", "2026-12-21")).toBe(1);
    expect(pilotDayNumber(row, "2026-12-21", "2026-12-23")).toBe(3);
    // A weekend start: Saturday, Sunday and Monday are day 1, Tuesday day 2.
    const weekend = { ...row, startsOn: "2026-12-12" };
    expect(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"].map((d) => pilotDayNumber(weekend, "2026-12-01", d))).toEqual([1, 1, 1, 2]);
  });
});

describe("programmeLessonDate", () => {
  it("maps day N to the N-th eligible window date of a Monday-Friday calendar, clamped to the last", () => {
    expect(programmeWindowDates(CAL, WINDOW)).toEqual(SEPT);
    for (let n = 1; n <= SEPT.length; n++) expect([n, programmeLessonDate(CAL, { ...WINDOW, pilotDay: n })]).toEqual([n, SEPT[n - 1]]);
    expect(programmeLessonDate(CAL, { ...WINDOW, pilotDay: 10 })).toBe("2026-09-11");
    expect(programmeLessonDate(CAL, { ...WINDOW, pilotDay: 400 })).toBe("2026-09-11");
  });
  it("refuses an invalid day and an empty window", () => {
    expect(programmeLessonDate(CAL, { ...WINDOW, pilotDay: 0 })).toBeNull();
    expect(programmeLessonDate(CAL, { ...WINDOW, pilotDay: 1.5 })).toBeNull();
    expect(programmeLessonDate(CAL, { firstLessonDate: "2026-09-05", lastLessonDate: "2026-09-06", notAfter: "2026-12-11", pilotDay: 1 })).toBeNull(); // a weekend
    expect(programmeLessonDate(CAL, { firstLessonDate: "2026-08-01", lastLessonDate: "2026-08-20", notAfter: "2026-12-11", pilotDay: 1 })).toBeNull(); // outside the year
  });
  it("never serves a window date after the household's real today (review 11 m5)", () => {
    const future = { firstLessonDate: "2027-01-04", lastLessonDate: "2027-01-15", notAfter: "2026-12-11" };
    expect(programmeWindowDates(CAL, future)).toEqual([]);
    expect(programmeLessonDate(CAL, { ...future, pilotDay: 5 })).toBeNull();
    // A window straddling today: only the dates up to today, the day clamped to the last of them.
    const straddle = { firstLessonDate: "2026-12-07", lastLessonDate: "2026-12-18", notAfter: "2026-12-09" };
    expect(programmeWindowDates(CAL, straddle)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(programmeLessonDate(CAL, { ...straddle, pilotDay: 6 })).toBe("2026-12-09");
  });
});
