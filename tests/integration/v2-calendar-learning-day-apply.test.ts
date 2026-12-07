/**
 * Migration 0027 apply-time refusal (review R-09): on a database at 0026 that already holds a Phase 02 daily assignment
 * on a day that is not a learning day of its calendar version (here a Saturday), applying 0027 is refused (23514) and
 * the database stays exactly at 0026 (journal length, no 0027 object, the 0026 month CHECK still present).
 * Real PostgreSQL, the repository runner, as the migrator; the database is created and dropped by the helper.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countApplied, MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { createTestDb, type TestDb } from "./helpers/test-db";

type Journal = { entries: { tag: string; when: number }[] };
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as Journal;
const AT_0026 = journal.entries.findIndex((e) => e.tag === "0026_v2_release") + 1;
const scratch: string[] = [];

function folderWith(count: number): string {
  const dir = mkdtempSync(path.join(tmpdir(), "teka-p06-0027-apply-"));
  scratch.push(dir);
  mkdirSync(path.join(dir, "meta"));
  const entries = journal.entries.slice(0, count);
  for (const e of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), path.join(dir, `${e.tag}.sql`));
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  return dir;
}

const CALENDAR = JSON.stringify({
  schema: "teka-v2-calendar/1",
  id: "drc-apply",
  version: 1,
  jurisdiction: "CD",
  academicYear: "2026-2027",
  range: { start: "2026-09-01", end: "2027-07-02" },
  eligibleWeekdays: [1, 2, 3, 4, 5],
  defaultVacationPolicy: "recommend",
  jurisdictionTimeZones: ["Africa/Kinshasa"],
  provenance: { referenceTable: "content/v2/foundations/fixture-calendar.csv", note: "FICTIF : calendrier de test, aucune donnée réelle." },
  holidays: [{ kind: "statutory", date: "2026-12-25", key: "noel" }],
  vacations: [],
});
const LESSON = JSON.stringify({ schema: "teka-lesson/2", title: "[FICTIF] Samedi", activities: [{ kind: "observe", prompt: "[FICTIF] Activité" }] });

let t: TestDb;
let mig: pg.Client;

const state = async () => {
  const r = await mig.query<{ fn: string | null; win: boolean; trg: string }>(
    `select pg_catalog.to_regprocedure('teka_v2.calendar_day_refusal(jsonb,date)')::text as fn,
            exists (select 1 from pg_catalog.pg_constraint where conrelid = 'teka_v2_pilot.lesson_edition'::regclass and conname = 'lesson_edition_pilot_window') as win,
            (select count(*)::text from pg_catalog.pg_trigger where tgname in ('lesson_edition_learning_day', 'daily_assignment_learning_day')) as trg`,
  );
  return { journal: await countApplied(mig), ...r.rows[0]! };
};

beforeAll(async () => {
  expect(AT_0026).toBe(27);
  t = await createTestDb("p06apply", { migrate: false });
  expect(await runMigrations(t.migratorUrl, folderWith(AT_0026))).toEqual({ applied: AT_0026, total: AT_0026 });
  mig = new pg.Client({ connectionString: t.migratorUrl });
  await mig.connect();
  await mig.query("begin");
  await mig.query("select teka_v2.create_draft_release('apply-r1', '2026-2027', 'Essai 0027')");
  await mig.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ('drc-apply', '2026-2027', 'Calendrier essai')");
  const cal = await mig.query<{ id: string }>(
    "insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256) select 'drc-apply', 1, r.id, r.academic_year_id, r.year_start, r.year_end, r.year_start, $1::jsonb, public.teka_jsonb_sha256($1::jsonb) from teka_v2.curriculum_release r where r.id = 'apply-r1' returning id::text",
    [CALENDAR],
  );
  await mig.query("insert into teka_v2.lesson (id, grade_code) values ('TK-L-PS-APPLY', 'PS')");
  const lesson = await mig.query<{ id: string }>(
    "insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256) values ('TK-L-PS-APPLY', 'PS', 1, 'apply-r1', 'teka-lesson-template/1', 'teka-lesson/2', $1::jsonb, public.teka_jsonb_sha256($1::jsonb)) returning id::text",
    [LESSON],
  );
  // 2026-09-12 is a Saturday: accepted at 0026 (no calendar rule yet), not a learning day for 0027.
  await mig.query(
    "insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, lesson_version_id) select 'apply-r1', c.id, c.academic_year_id, c.year_start, c.year_end, 'PS', '2026-09-12', $2::uuid from teka_v2.calendar_profile_version c where c.id = $1::uuid",
    [cal.rows[0]!.id, lesson.rows[0]!.id],
  );
  await mig.query("commit");
}, 600_000);

afterAll(async () => {
  await mig?.end();
  await t?.drop();
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

describe("migration 0027 refuses to apply over a stored non-learning-day row (review R-09)", () => {
  it("refused with 23514; the database stays exactly at 0026", async () => {
    const before = await state();
    expect(before).toEqual({ journal: 27, fn: null, win: true, trg: "0" });
    let code: unknown;
    try {
      await runMigrations(t.migratorUrl);
    } catch (e) {
      code = (e as { code?: unknown; cause?: { code?: unknown } }).code ?? (e as { cause?: { code?: unknown } }).cause?.code;
    }
    expect(code).toBe("23514");
    expect(await state()).toEqual(before);
  });
});
