/** Fixture pilot window of the editorial route (src/server/v2/pilot/editorial.ts). Pure: no database. */
import { describe, expect, it } from "vitest";
import { inPilotWindow, PILOT_WINDOW_MONTHS } from "@/server/v2/pilot/editorial";

describe("inPilotWindow", () => {
  it("is September and December only", () => {
    expect([...PILOT_WINDOW_MONTHS]).toEqual(["09", "12"]);
  });

  it.each(["2026-09-01", "2026-09-30", "2026-12-01", "2026-12-31"])("accepts %s", (day) => {
    expect(inPilotWindow(day)).toBe(true);
  });

  it.each(["2026-10-01", "2026-11-30", "2027-01-04", "2027-03-01", "2027-06-30", "2026-08-31"])("refuses %s", (day) => {
    expect(inPilotWindow(day)).toBe(false);
  });
});
