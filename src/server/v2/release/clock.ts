/**
 * TEKA-V2-P05B: the ONE source of "today" and of household admission for V2 family code (server-only).
 *
 *   - fixture mode (canUseV2Foundations): the packaged September fixture day, unchanged, no query;
 *   - canonical mode (canUseV2Release): only for a database whose canonical_db() holds AND a household with a
 *     current (not revoked) invitation. The day is the real civil date in that household's DRC IANA zone.
 * Anything else is null: closed. There is no fallback date and no environment clock override; `nowMs` is a
 * function argument for tests only. The database policies of migration 0026 decide independently.
 */
import { sql } from "drizzle-orm";
import { civilDateInTimeZone } from "@/shared/contracts/v2/calendar";
import type { ContextTx } from "../../db/context";
import { canUseV2Foundations, canUseV2Release } from "../feature";
import { pilotFixtureDay } from "../pilot/fixture-day";

export type PilotClock =
  | { mode: "fixture"; day: string | null; timeZone: null }
  | { mode: "canonical"; day: string; timeZone: string };

export async function pilotClock(
  tx: ContextTx,
  householdId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  nowMs: number = Date.now(),
  /** Canonical only: also require family_progress (enrollment writes). Reads need family_read alone. */
  write: boolean = false,
): Promise<PilotClock | null> {
  if (canUseV2Foundations(env)) return { mode: "fixture", day: pilotFixtureDay(env), timeZone: null };
  if (!canUseV2Release(env)) return null;
  // Asked through the catalog first: a database without 0026 is closed, never an aborted transaction.
  const present = await tx.execute<{ ok: boolean }>(sql`
    select coalesce((select has_schema_privilege(n.oid, 'USAGE') from pg_catalog.pg_namespace n where n.nspname = 'teka_v2_release'), false) as ok`);
  if (present.rows[0]?.ok !== true) return null;
  const r = await tx.execute<{ time_zone: string }>(sql`
    select h.time_zone from teka_v2_release.pilot_household h
     where h.household_id = ${householdId}::uuid and h.revoked_at is null and teka_v2_release.canonical_db()
       and teka_v2_pilot.family_open(${write})`);
  const timeZone = r.rows[0]?.time_zone;
  if (!timeZone) return null;
  return { mode: "canonical", day: civilDateInTimeZone(nowMs, timeZone), timeZone };
}
