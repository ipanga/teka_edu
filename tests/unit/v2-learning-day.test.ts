/**
 * learningDayRefusal (src/server/v2/planning/calendar.ts): the TypeScript side of the migration 0027 rule
 * teka_v2.calendar_day_refusal. Pure: no database. SQL parity is checked day by day in
 * tests/integration/v2-calendar-learning-day.test.ts.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calendarDayOn, eligibleDates, expandCalendar, learningDayRefusal } from "@/server/v2/planning/calendar";
import { calendarConfig, type CalendarConfig } from "@/shared/contracts/v2/calendar";

const DRC = calendarConfig.parse(JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8")));

describe("learningDayRefusal on the reviewed DRC 2026-2027 calendar", () => {
  it.each([
    ["2026-09-01", null],
    ["2026-10-05", null],
    ["2026-12-01", null],
    ["2026-12-24", null], // vacances-t1 weekday: eligible under the default "recommend" policy
    ["2027-02-18", null], // detente-t2 weekday
    ["2027-07-02", null],
    ["2026-12-25", "statutory_holiday"],
    ["2027-01-01", "statutory_holiday"],
    ["2027-01-04", "statutory_holiday"],
    ["2027-05-17", "statutory_holiday"],
    ["2026-12-26", "weekend"],
    ["2026-12-27", "weekend"],
    ["2027-01-16", "weekend"], // a Saturday that is also a statutory and an observed holiday: the first reason
    ["2026-08-31", "outside_calendar"],
    ["2027-07-05", "outside_calendar"],
  ] as const)("%s -> %s", (date, expected) => {
    expect(learningDayRefusal(DRC, date)).toBe(expected);
  });

  it("agrees with the expanded calendar on every day of the range, December included", () => {
    const expanded = expandCalendar(DRC);
    for (const day of expanded.days) expect([day.date, learningDayRefusal(DRC, day.date) === null]).toEqual([day.date, day.eligible]);
    // 22 learning days in December 2026 (the 66 December lessons are 22 days x PS / MS / GS).
    expect(eligibleDates(expanded, "2026-12")).toHaveLength(22);
    expect(calendarDayOn(expanded, "2026-12-25")?.eligible).toBe(false);
  });
});

describe("learningDayRefusal is driven by the calendar version, not by a month list", () => {
  const variant = (patch: Partial<CalendarConfig>): CalendarConfig => calendarConfig.parse({ ...DRC, version: 2, ...patch });

  it("another version's extra holiday refuses that day only in that version", () => {
    const v2 = variant({ holidays: [...DRC.holidays, { kind: "statutory", date: "2026-12-08", key: "jour-test" }] });
    expect(learningDayRefusal(DRC, "2026-12-08")).toBeNull();
    expect(learningDayRefusal(v2, "2026-12-08")).toBe("statutory_holiday");
  });

  it("the vacation policy and the eligible weekdays come from the version", () => {
    expect(learningDayRefusal(variant({ defaultVacationPolicy: "exclude" }), "2026-12-24")).toBe("vacation");
    expect(learningDayRefusal(variant({ eligibleWeekdays: [1, 2, 3, 4, 5, 6] }), "2026-12-26")).toBeNull();
    expect(learningDayRefusal(variant({ eligibleWeekdays: [1, 2, 4, 5] }), "2026-12-02")).toBe("weekday_not_eligible");
  });

  it("a future academic year needs only its own reviewed calendar configuration", () => {
    const next = calendarConfig.parse({ ...DRC, id: "drc-preschool-2027-2028", academicYear: "2027-2028", range: { start: "2027-09-01", end: "2028-07-01" }, holidays: [{ kind: "statutory", date: "2027-12-25", key: "noel" }], vacations: [] });
    expect(learningDayRefusal(next, "2027-09-01")).toBeNull();
    expect(learningDayRefusal(next, "2027-12-25")).toBe("weekend");
    expect(learningDayRefusal(next, "2027-12-24")).toBeNull();
    expect(learningDayRefusal(next, "2026-12-01")).toBe("outside_calendar");
  });
});

describe("docs/v2-phase06/rollback-0027.sql identifies 0027 by its digest (review R-13)", () => {
  it("the hash literal of the down script is the SHA-256 of the reviewed 0027 file", () => {
    const root = path.resolve(import.meta.dirname, "../..");
    const sql = readFileSync(path.join(root, "src/server/db/migrations/0027_v2_calendar_learning_days.sql"), "utf8");
    const down = readFileSync(path.join(root, "docs/v2-phase06/rollback-0027.sql"), "utf8");
    const want = createHash("sha256").update(sql).digest("hex");
    expect(down.match(/'([0-9a-f]{64})'/g)).toEqual([`'${want}'`]);
    expect(down).toContain("WHERE created_at = 1797100000000)\n     IS DISTINCT FROM");
  });
});
