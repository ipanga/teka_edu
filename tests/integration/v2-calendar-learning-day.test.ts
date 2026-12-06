/**
 * Migration 0027: the SQL learning-day rule (teka_v2.calendar_day_refusal) equals the application's calendar expansion
 * (learningDayRefusal, src/server/v2/planning/calendar.ts) on every day of several calendar versions, and refuses
 * malformed settings. Real PostgreSQL, every reviewed migration, as the migrator (the function's only executor).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { learningDayRefusal } from "@/server/v2/planning/calendar";
import { addCivilDays } from "@/shared/contracts/v2/common";
import { calendarConfig, type CalendarConfig } from "@/shared/contracts/v2/calendar";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let mig: pg.Client;

const DRC = calendarConfig.parse(JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8")));
const VARIANTS: [string, CalendarConfig][] = [
  ["reviewed DRC 2026-2027", DRC],
  [
    "exclude policy, Saturdays eligible, one extra holiday",
    calendarConfig.parse({ ...DRC, version: 2, defaultVacationPolicy: "exclude", eligibleWeekdays: [1, 2, 3, 4, 5, 6], holidays: [...DRC.holidays, { kind: "statutory", date: "2026-12-08", key: "jour-test" }] }),
  ],
  [
    "a future academic year",
    calendarConfig.parse({
      ...DRC,
      id: "drc-preschool-2027-2028",
      academicYear: "2027-2028",
      range: { start: "2027-09-01", end: "2028-07-03" },
      holidays: [
        { kind: "statutory", date: "2027-12-25", key: "noel" },
        { kind: "statutory", date: "2028-01-04", key: "martyrs-independance" },
      ],
      vacations: [{ key: "vacances-t1", start: "2027-12-20", end: "2028-01-08" }],
    }),
  ],
];

async function sqlRefusals(settings: unknown, from: string, to: string): Promise<Map<string, string | null>> {
  const r = await mig.query<{ d: string; r: string | null }>(
    "select d::date::text as d, teka_v2.calendar_day_refusal($1::jsonb, d::date) as r from generate_series($2::date, $3::date, interval '1 day') d",
    [JSON.stringify(settings), from, to],
  );
  return new Map(r.rows.map((x) => [x.d, x.r]));
}

beforeAll(async () => {
  t = await createTestDb("v2calday");
  mig = new pg.Client({ connectionString: t.migratorUrl });
  await mig.connect();
}, 600_000);

afterAll(async () => {
  await mig?.end();
  await t?.drop();
});

describe("teka_v2.calendar_day_refusal (0027) equals learningDayRefusal day by day", () => {
  it.each(VARIANTS)("%s", async (_label, config) => {
    const from = addCivilDays(config.range.start, -5);
    const to = addCivilDays(config.range.end, 5);
    const sql = await sqlRefusals(config, from, to);
    let learningDays = 0;
    for (let d = from; d <= to; d = addCivilDays(d, 1)) {
      const ts = learningDayRefusal(config, d);
      expect([d, sql.get(d)]).toEqual([d, ts]);
      if (ts === null) learningDays++;
    }
    expect(learningDays).toBeGreaterThan(150);
  });

  it("is fail-closed on settings that are not a teka-v2-calendar/1 object", async () => {
    const day = "2026-12-02";
    const bad: unknown[] = [
      { schema: "teka-calendar-settings/1", holidays: [], vacations: [] },
      { ...DRC, schema: "teka-v2-calendar/2" },
      { ...DRC, eligibleWeekdays: undefined },
      { ...DRC, defaultVacationPolicy: "sometimes" },
      { ...DRC, range: { start: "2026-09-01", end: "pas une date" } },
      { ...DRC, holidays: [{ kind: "statutory", date: "2026-02-30", key: "x" }] },
      // Missing or non-ISO dates never pass silently (fresh-context review finding 1 / 2).
      { ...DRC, range: {} },
      { ...DRC, range: { start: "2026-09-01" } },
      { ...DRC, range: { start: "today", end: "2027-07-02" } },
      { ...DRC, range: { start: "09/01/2026", end: "2027-07-02" } },
      { ...DRC, holidays: [{ kind: "statutory", key: "sans-date" }] },
      { ...DRC, holidays: [{ kind: "public", date: "2026-12-25", key: "x" }] },
      { ...DRC, holidays: ["2026-12-25"] },
      { ...DRC, vacations: [{ key: "sans-fin", start: "2026-12-01" }] },
      { ...DRC, eligibleWeekdays: [] },
      { ...DRC, eligibleWeekdays: [1, 2, 8] },
      { ...DRC, eligibleWeekdays: ["1"] },
      [],
    ];
    for (const s of bad) expect((await sqlRefusals(s, day, day)).get(day)).toBe("calendar_settings_invalid");
    expect((await mig.query<{ r: string | null }>("select teka_v2.calendar_day_refusal(null, '2026-12-02') as r")).rows[0]!.r).toBe("calendar_settings_invalid");
    expect((await mig.query<{ r: string | null }>("select teka_v2.calendar_day_refusal($1::jsonb, null) as r", [JSON.stringify(DRC)])).rows[0]!.r).toBe("date_missing");
  });

  it("is executable by its owner only (not by the runtime role or PUBLIC); the edition trigger is the only definer", async () => {
    const r = await mig.query<{ n: string; app: boolean; pub: boolean; sd: boolean }>(
      `select p.oid::regprocedure::text as n, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app, has_function_privilege('public', p.oid, 'EXECUTE') as pub, p.prosecdef as sd
         from pg_proc p where p.oid in ('teka_v2.calendar_day_refusal(jsonb,date)'::regprocedure, 'teka_v2.assignment_learning_day()'::regprocedure, 'teka_v2_pilot.edition_learning_day()'::regprocedure) order by 1`,
    );
    expect(r.rows).toEqual([
      { n: "teka_v2.assignment_learning_day()", app: false, pub: false, sd: false },
      { n: "teka_v2.calendar_day_refusal(jsonb,date)", app: false, pub: false, sd: false },
      { n: "teka_v2_pilot.edition_learning_day()", app: false, pub: false, sd: true },
    ]);
  });
});
