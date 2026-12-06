/**
 * The pilot's fixture day (server-only): the ONE resolver used by family.ts and media.ts.
 *
 * TEKA_V2_PILOT_FIXTURE_DAY is read at call time, and only when canUseV2Foundations(env) holds:
 *   - flag off (including production): the variable is not read; the packaged PILOT_FIXTURE_DAY;
 *   - variable absent: PILOT_FIXTURE_DAY ("2026-09-03");
 *   - exactly "2026-09-01" .. "2026-09-30" or "2026-12-01" .. "2026-12-31" (the authored months): that day;
 *   - anything else, including empty or padded: null, meaning no day is open. Never a silent default.
 * It says nothing about eligibility: each caller still applies the route's published calendar and the
 * enrollment start date (weekends and other excluded days stay closed).
 *
 * Switching the server's day: runs are never rewritten. A run of another day stays in progress, is not
 * listed in that day's plans, and neither hides them nor is ended by the new day's opens. It stays
 * reachable by its lessonVersionId (history view), and transitions on it are still accepted while the
 * configured day is eligible and the database attempt guard allows them. A new or replay run is only
 * started for the configured day. Choosing a date in the UI is deferred.
 */
import { PILOT_FIXTURE_DAY } from "@/shared/contracts/v2/pilot-transport";
import { isIsoCivilDate } from "@/shared/contracts/v2/common";
import { canUseV2Foundations } from "../feature";

export const PILOT_FIXTURE_DAY_ENV = "TEKA_V2_PILOT_FIXTURE_DAY";
/** Months a test/CI fixture server may be set to: September (pilot) and December 2026 (local December probe). */
const FIXTURE_MONTHS = ["2026-09-", "2026-12-"] as const;

export function pilotFixtureDay(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  if (!canUseV2Foundations(env)) return PILOT_FIXTURE_DAY;
  const value = env[PILOT_FIXTURE_DAY_ENV];
  if (value === undefined) return PILOT_FIXTURE_DAY;
  return FIXTURE_MONTHS.some((m) => value.startsWith(m)) && isIsoCivilDate(value) ? value : null;
}
