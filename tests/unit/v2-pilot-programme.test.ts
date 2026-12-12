/**
 * TEKA-V2-P09A: the pure pilot-programme mapping (src/server/v2/release/programme.ts): pilot day N from weekdays since
 * the household's start, and the N-th eligible lesson date of the window on a real Monday-Friday calendar.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { eligibleDates, expandCalendar } from "@/server/v2/planning/calendar";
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

/* TEKA-V2-P09A.1 (owner directive 2026-12-11 §10): schedule edge cases of the real 9-day window, documented in
 * docs/v2-phase09a1/PILOT-SCHEDULE.md. */
describe("pilot schedule edge cases (09-A.1)", () => {
  const row = { ...WINDOW, startsOn: "2026-12-14" };
  const lessonOn = (invitedOn: string, today: string) => {
    const pilotDay = pilotDayNumber(row, invitedOn, today);
    return pilotDay < 1 ? null : programmeLessonDate(CAL, { ...WINDOW, notAfter: today, pilotDay });
  };

  it("the real window has 9 school days; day 9 is reached on the 9th weekday and stays the last lesson afterwards", () => {
    expect(programmeWindowDates(CAL, WINDOW)).toHaveLength(9);
    // starts_on Monday 14 December: day 9 = Thursday 24 December; Friday 25, the next weeks and January stay on 11 September.
    expect(lessonOn("2026-12-01", "2026-12-24")).toBe("2026-09-11");
    for (const d of ["2026-12-25", "2026-12-28", "2027-01-15", "2027-06-30"]) expect([d, lessonOn("2026-12-01", d)]).toEqual([d, "2026-09-11"]);
  });

  it("weekends never advance the day; real public holidays (Monday to Friday) are NOT skipped by the clock", () => {
    // Saturday 19 and Sunday 20 December keep Friday 18's day 5; Friday 25 December (a holiday) is counted as a weekday.
    expect(["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((d) => pilotDayNumber(row, "2026-12-01", d))).toEqual([5, 5, 5, 6]);
    expect(pilotDayNumber(row, "2026-12-01", "2026-12-24")).toBe(9);
    expect(pilotDayNumber(row, "2026-12-01", "2026-12-25")).toBe(10);
  });

  it("a household invited late starts at day 1 on its invitation date and then runs its own 9 school days", () => {
    // Invited Wednesday 16 December (programme started Monday 14): 16 → day 1 … Monday 28 → day 9 (Friday 25 counted).
    expect(lessonOn("2026-12-16", "2026-12-15")).toBeNull(); // before its own start: closed
    expect(lessonOn("2026-12-16", "2026-12-16")).toBe("2026-09-01");
    expect(lessonOn("2026-12-16", "2026-12-18")).toBe("2026-09-03");
    expect(lessonOn("2026-12-16", "2026-12-28")).toBe("2026-09-11");
    expect(pilotDayNumber(row, "2026-12-16", "2026-12-28")).toBe(9);
  });
});

/* TEKA-V2-P10A (docs/v2-phase10a/PROGRAMME-EXTENSION.md): a school-year window that follows the monthly publications. */
describe("school-year window clamped to the route's last published date (10-A)", () => {
  // The production calendar (DRC 2026-2027: holidays and vacations) and the production programme row (starts_on and the
  // invitation on Saturday 12 December 2026).
  const DRC = expandCalendar(calendarConfig.parse(JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8"))));
  const YEAR = { firstLessonDate: "2026-09-01", lastLessonDate: "2027-07-02" };
  const row = { ...YEAR, startsOn: "2026-12-12" };
  const lesson = (today: string, lastPublished: string | null, window = YEAR) => {
    const pilotDay = pilotDayNumber({ ...row, ...window }, "2026-12-12", today);
    return pilotDay < 1 ? null : programmeLessonDate(DRC, { ...window, notAfter: today, pilotDay, lastPublished });
  };
  const SEPT_ALL = eligibleDates(DRC, "2026-09");

  it("production calendar: 22 September dates, 213 in the year; with only 1-11 September published, day 9 (24 December) is the last new lesson", () => {
    expect(SEPT_ALL).toHaveLength(22);
    expect(eligibleDates(DRC)).toHaveLength(213);
    expect(programmeWindowDates(DRC, { ...YEAR, notAfter: "2026-12-24", lastPublished: "2026-09-11" })).toEqual(SEPT);
    expect(pilotDayNumber(row, "2026-12-12", "2026-12-24")).toBe(9);
    expect(lesson("2026-12-24", "2026-09-11")).toBe("2026-09-11");
    // Beyond the published lessons the child stays on the last published one (no empty day), as after the 09-A window.
    for (const d of ["2026-12-25", "2026-12-28", "2027-01-15"]) expect([d, lesson(d, "2026-09-11")]).toEqual([d, "2026-09-11"]);
  });

  it("widening the window changes nothing for the days already reached; publishing the rest of September continues by itself", () => {
    const old = { firstLessonDate: "2026-09-01", lastLessonDate: "2026-09-11" };
    for (const d of ["2026-12-12", "2026-12-15", "2026-12-18", "2026-12-23", "2026-12-24", "2026-12-25", "2027-01-05"]) {
      // Same answer with the 9-day window and with the school-year window while only 1-11 September is published.
      expect([d, lesson(d, "2026-09-11")]).toEqual([d, lesson(d, "2026-09-11", old)]);
    }
    // 14-30 September published by 24 December: Friday 25 December is day 10 = Monday 14 September (no day skipped).
    expect(lesson("2026-12-25", "2026-09-30")).toBe("2026-09-14");
    expect(lesson("2026-12-28", "2026-09-30")).toBe("2026-09-15");
    // The whole of September is pilot days 1..22; day 22 = 12 January 2027; October must be published before 13 January.
    expect(lesson("2027-01-12", "2026-09-30")).toBe("2026-09-30");
    expect(lesson("2027-01-13", "2026-09-30")).toBe("2026-09-30"); // October not yet published: stays on 30 September
    expect(lesson("2027-01-13", "2026-10-30")).toBe("2026-10-01");
  });

  it("a late package skips days (the clock never pauses); they stay in the library, not in the daily plan", () => {
    // Published on Monday 28 December (day 11) instead of before Friday 25 (day 10): the child goes from 11 to
    // 15 September; 14 September is skipped in the daily plan.
    expect(pilotDayNumber(row, "2026-12-12", "2026-12-28")).toBe(11);
    expect(lesson("2026-12-25", "2026-09-11")).toBe("2026-09-11");
    expect(lesson("2026-12-28", "2026-09-30")).toBe(SEPT_ALL[10]);
    expect(SEPT_ALL[10]).toBe("2026-09-15");
  });

  it("gaps before the last published date keep the calendar pacing (that day has no plan); no published date = no clamp", () => {
    // MS has no 2 September lesson: MS day 2 is still 2 September (no plan), day 3 is 3 September, as in 09-A.
    expect(lesson("2026-12-15", "2026-09-11")).toBe("2026-09-02");
    expect(lesson("2026-12-16", "2026-09-11")).toBe("2026-09-03");
    // Nothing published in the window on this route: unchanged 09-A mapping over the whole window.
    expect(lesson("2026-12-25", null)).toBe("2026-09-14");
    expect(programmeWindowDates(DRC, { ...YEAR, notAfter: "2026-12-25", lastPublished: null }).length).toBeGreaterThan(60);
  });

  it("the full 2026-2027 year (213 lesson dates) is exhausted on 6 October 2027 at the 09-A pace", () => {
    expect(pilotDayNumber(row, "2026-12-12", "2027-10-06")).toBe(213);
    expect(pilotDayNumber(row, "2026-12-12", "2027-10-05")).toBe(212);
    expect(lesson("2027-10-06", "2027-07-02")).toBe("2027-07-02");
    expect(lesson("2027-10-05", "2027-07-02")).toBe("2027-07-01");
  });
});
