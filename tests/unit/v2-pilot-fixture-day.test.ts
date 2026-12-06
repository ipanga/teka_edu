/** The pilot's fixture day resolver (src/server/v2/pilot/fixture-day.ts). Pure: no database. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PILOT_FIXTURE_DAY_ENV, pilotFixtureDay } from "@/server/v2/pilot/fixture-day";
import { calendarDayOn, expandCalendar } from "@/server/v2/planning/calendar";
import { calendarConfig } from "@/shared/contracts/v2/calendar";

const ENABLED = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1" };
const resolve = (value: string | undefined, env: Record<string, string> = ENABLED) => pilotFixtureDay({ ...env, [PILOT_FIXTURE_DAY_ENV]: value });
const SEPTEMBER = Array.from({ length: 30 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`);
const DECEMBER = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

describe("pilotFixtureDay", () => {
  it("defaults to 2026-09-03 when the variable is absent", () => {
    expect(pilotFixtureDay(ENABLED)).toBe("2026-09-03");
    expect(resolve(undefined)).toBe("2026-09-03");
  });

  it("accepts every date of September 2026", () => {
    for (const day of SEPTEMBER) expect(resolve(day)).toBe(day);
  });

  it("accepts every date of December 2026 (local December fixture probe)", () => {
    for (const day of DECEMBER) expect(resolve(day)).toBe(day);
  });

  it("accepts any civil date of the 2026-2027 fixture academic year (no month list since migration 0027)", () => {
    for (const day of ["2026-10-01", "2026-11-30", "2027-01-04", "2027-03-15", "2027-07-02", "2027-08-31"]) expect(resolve(day)).toBe(day);
  });

  it.each(["", " 2026-09-04", "2026-09-04 ", "2026-9-4", "2026-09-00", "2026-09-31", "2026-09-04T00:00:00Z", "04/09/2026", "2026-07-15", "2026-08-31", "2026-12-00", "2026-12-32", " 2026-12-01", "2026-12-1", "2027-02-29", "2027-09-01", "2025-12-01", "2027-12-01", "today"])(
    "is closed, never the default, for %j",
    (value) => {
      expect(resolve(value)).toBeNull();
    },
  );

  it("does not read the variable while V2 is off or in production", () => {
    for (const env of [{}, { ...ENABLED, TEKA_V2_FOUNDATION: "on" }, { ...ENABLED, TEKA_ENV: "production" }]) {
      for (const value of ["2026-09-04", "2026-07-15", "2026-12-01"]) expect(resolve(value, env)).toBe("2026-09-03");
    }
  });

  it("leaves eligibility to the calendar: weekends, holidays and days past the range stay closed", () => {
    const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8")) as unknown;
    const calendar = expandCalendar(calendarConfig.parse(raw));
    for (const day of ["2026-09-05", "2026-09-06", "2026-12-25", "2027-01-01", "2027-01-04"]) expect(calendarDayOn(calendar, resolve(day)!)?.eligible).toBe(false);
    expect(calendarDayOn(calendar, resolve("2027-08-02")!)).toBeNull();
    for (const day of ["2026-09-04", "2026-10-01", "2026-12-24", "2027-03-15"]) expect(calendarDayOn(calendar, resolve(day)!)?.eligible).toBe(true);
  });
});
