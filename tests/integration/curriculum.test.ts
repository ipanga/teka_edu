/**
 * Phase 3C.1 curriculum projection on real PostgreSQL 17 (disposable teka_test_* databases):
 * - the canonical import (as the migrate service / CI / harness run it) reproduces the
 *   accepted counts, dates, exclusions and relationships, and the accepted files can be
 *   rebuilt from the database by the RESTRICTED RUNTIME ROLE (CSV byte for byte);
 * - idempotent re-runs re-verify everything and write nothing; concurrent imports produce
 *   one revision;
 * - the runtime role reads only; every role, the table owner included, is refused any
 *   UPDATE/DELETE/TRUNCATE and any insert into a sealed revision; an unsealed revision
 *   cannot commit; sealing re-validates the projection in SQL (tested with deliberately
 *   inconsistent rows that bypass the JavaScript checks);
 * - a failure at any step rolls everything back; a tampered stored projection (arranged
 *   through the labelled PRIVILEGED FIXTURE on a disposable database only) is detected and
 *   nothing is written; a different revision for the year is refused;
 * - planning is not content: no lesson, package, decision or publication row is created
 *   (Phase 3C.2: those tables now exist; the canonical count is asserted to be zero);
 * - the test-only write hooks (build override, direct insertion) work on disposable
 *   databases only and are refused on the canonical database, which stays unchanged.
 */
import { createHash } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendarCsvFromRows, matrixCsvFromRows, type CalendarDayRow, type LessonSlotRow, type LessonSlotTagRow } from "@/server/curriculum/build";
import { CURRICULUM_SOURCES } from "@/server/curriculum/source";
import { LocalGuardError, assertLocalDatabaseUrl } from "@/server/config/local-guards";
import { buildFromSources, CurriculumImportError, importCurriculum, readAcceptedSources, testOnlyInsertUnsealedRevision, type Built } from "../../scripts/curriculum/import-lib";
import { MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../scripts/db/roles";
import { createTestDb, requireEnv, type TestDb } from "./helpers/test-db";

const TABLES = ["curriculum_revision", "calendar_day", "competency", "competency_prerequisite", "shared_rule", "competency_shared_rule", "lesson_slot", "lesson_slot_tag"];
const accepted = buildFromSources(readAcceptedSources());
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const pin = (p: string) => CURRICULUM_SOURCES.find((s) => s.path === p)!.sha256;

async function counts(c: pg.Client): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of TABLES) out[t] = (await c.query<{ n: number }>(`select count(*)::int as n from public.${t}`)).rows[0]!.n;
  return out;
}

async function sqlState(c: pg.Client, statement: string, params: unknown[] = []): Promise<string> {
  await c.query("begin");
  try {
    await c.query(statement, params);
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    return (e as { code?: string }).code ?? "error";
  }
  throw new Error(`statement unexpectedly succeeded: ${statement.slice(0, 60)}`);
}

async function importError(url: string, built?: Built): Promise<CurriculumImportError> {
  try {
    await importCurriculum(url, built ? { built } : {});
  } catch (e) {
    if (e instanceof CurriculumImportError) return e;
    throw e;
  }
  throw new Error("import unexpectedly succeeded");
}

/** A structurally cloned build whose projection can be corrupted by a test. */
function cloneBuilt(): Built {
  return structuredClone(accepted);
}

const ZERO = Object.fromEntries(TABLES.map((t) => [t, 0]));
const FULL = {
  curriculum_revision: 1,
  calendar_day: 305,
  competency: 446,
  competency_prerequisite: 623,
  shared_rule: 18,
  competency_shared_rule: accepted.projection.expectedCounts.competency_shared_rules,
  lesson_slot: 426,
  lesson_slot_tag: 2110,
};

describe("canonical import (createTestDb runs it exactly as the migrate service and CI do)", () => {
  let t: TestDb;
  let app: pg.Client;
  let owner: pg.Client;
  beforeAll(async () => {
    t = await createTestDb("curr");
    app = new pg.Client({ connectionString: t.appUrl });
    owner = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([app.connect(), owner.connect()]);
  });
  afterAll(async () => {
    await app?.end();
    await owner?.end();
    await t?.drop();
  });

  it("stores one sealed revision pinned to the accepted sources and the constant Git witness", async () => {
    const r = await app.query("select id, academic_year_id, source_manifest_sha256, source_git_witness, importer_version, sealed, sealed_at is not null as stamped from curriculum_revision");
    expect(r.rows).toEqual([
      {
        id: "curriculum-2026-2027-6137ecf47a6c",
        academic_year_id: "2026-2027",
        source_manifest_sha256: accepted.manifestSha256,
        source_git_witness: "afa3cdbe74d73d2611c92bf2096393f837170354",
        importer_version: "teka-curriculum-import/1",
        sealed: true,
        stamped: true,
      },
    ]);
    const d = await owner.query<{ ok: boolean }>("select projection_sha256 = teka_curriculum_projection_sha256(id) as ok from curriculum_revision");
    expect(d.rows).toEqual([{ ok: true }]);
    expect(await counts(app)).toEqual(FULL);
    // The academic year row is the existing one (reused, never re-created).
    expect((await app.query("select id, start_date::text as s, end_date::text as e from academic_year")).rows).toEqual([{ id: "2026-2027", s: "2026-09-01", e: "2027-07-02" }]);
  });

  it("stores the complete competencies.json root (sources, age bands, scope, shared rules, identifier notice, source inventory...) without the records", async () => {
    const r = await app.query<{ k: string[] }>("select array(select jsonb_object_keys(competencies_root) order by 1) as k from curriculum_revision");
    expect(r.rows[0]!.k).toEqual(
      ["age_bands", "counts", "domains", "evidence_scope_rule", "generated_on", "identifier_notice", "qa_attribution", "schema_version", "scope", "shared_rules", "source_row_inventory", "sources", "status"].sort(),
    );
    const files = await app.query<{ f: { path: string; role: string; sha256: string }[] }>("select source_files as f from curriculum_revision");
    expect(files.rows[0]!.f.map((f) => `${f.role}:${f.path}`)).toEqual([
      "projected:docs/pedagogy/competencies.json",
      "projected:docs/pedagogy/calendar_2026_2027.csv",
      "projected:docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv",
      "provenance_witness:docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md",
      "provenance_witness:docs/pedagogy/SOURCES.md",
      "pin_manifest:tools/pedagogy/fixtures/accepted_phase1_baseline.json",
    ]);
  });

  it("the runtime role rebuilds both accepted CSV files byte for byte from the database", async () => {
    const cal = (await app.query<{ r: CalendarDayRow[] }>("select jsonb_agg(to_jsonb(t) - 'curriculum_revision_id' order by date) as r from calendar_day t")).rows[0]!.r;
    const slots = (await app.query<{ r: LessonSlotRow[] }>("select jsonb_agg(to_jsonb(t) - 'curriculum_revision_id' order by source_row) as r from lesson_slot t")).rows[0]!.r;
    const tags = (await app.query<{ r: LessonSlotTagRow[] }>("select jsonb_agg(to_jsonb(t) - 'curriculum_revision_id') as r from lesson_slot_tag t")).rows[0]!.r;
    expect(sha(calendarCsvFromRows(cal))).toBe(pin("docs/pedagogy/calendar_2026_2027.csv"));
    expect(sha(matrixCsvFromRows(slots, tags))).toBe(pin("docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv"));
  });

  it("reproduces the calendar: 305 days, 213 eligible (22,22,21,22,19,20,23,21,20,21,2), no weekend or legal holiday, 24 eligible days in ordinary school breaks", async () => {
    const m = await app.query<{ month: string; n: number }>("select month, count(*)::int as n from calendar_day where eligible group by month order by month");
    expect(m.rows.map((x) => x.n)).toEqual([22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2]);
    expect((await app.query("select count(*)::int as n from calendar_day where eligible and (extract(isodow from date) > 5 or legal_holiday_rule is not null)")).rows[0]).toEqual({ n: 0 });
    const holidays = await app.query<{ d: string }>("select date::text as d from calendar_day where legal_holiday_rule is not null and extract(isodow from date) <= 5 order by 1");
    expect(holidays.rows.map((x) => x.d)).toEqual(["2026-12-25", "2027-01-01", "2027-01-04", "2027-04-06", "2027-05-17", "2027-06-30"]);
    expect((await app.query("select count(*)::int as n from calendar_day where eligible and school_break is not null and teka_continues_during_break = 'yes'")).rows[0]).toEqual({ n: 24 });
    expect((await app.query("select eligible, exclusion_reason from calendar_day where date = '2027-01-16'")).rows[0]).toEqual({
      eligible: false,
      exclusion_reason: "weekend; RDC legal public holiday 01-16; observance of Sunday holiday 01-17 (previous-day rule)",
    });
    expect((await app.query("select min(eligible_index)::int as a, max(eligible_index)::int as b, count(distinct timezone)::int as tz from calendar_day")).rows[0]).toEqual({ a: 1, b: 213, tz: 1 });
  });

  it("reproduces the planning slots: one per level and eligible date, none on an excluded date, tags by kind/level/type", async () => {
    expect((await app.query("select level, count(*)::int as n from lesson_slot group by level order by level")).rows).toEqual([
      { level: "GS", n: 213 },
      { level: "PS", n: 213 },
    ]);
    expect((await app.query("select count(*)::int as n from lesson_slot s join calendar_day d using (curriculum_revision_id, date) where not d.eligible")).rows[0]).toEqual({ n: 0 });
    const tags = await app.query<{ k: string; n: number }>(
      "select level || ':' || kind || ':' || competency_record_type as k, count(*)::int as n from lesson_slot_tag group by 1 order by 1",
    );
    expect(tags.rows).toEqual([
      { k: "GS:focus:target", n: 360 },
      { k: "GS:observe:target", n: 352 },
      { k: "GS:review:bridge", n: 154 },
      { k: "GS:review:target", n: 335 },
      { k: "PS:focus:target", n: 248 },
      { k: "PS:observe:target", n: 248 },
      { k: "PS:review:target", n: 413 },
    ]);
  });

  it("reproduces the competencies, guards and relationships", async () => {
    expect((await app.query("select record_type, level, count(*)::int as n from competency group by 1, 2 order by 1, 2")).rows).toEqual([
      { record_type: "bridge", level: "GS", n: 150 },
      { record_type: "target", level: "GS", n: 173 },
      { record_type: "target", level: "PS", n: 123 },
    ]);
    expect((await app.query("select count(prerequisite_id)::int as edges, count(entry_text)::int as texts from competency_prerequisite")).rows[0]).toEqual({ edges: 582, texts: 41 });
    const guard = await app.query(
      "select id, context_limited, context_guard, context_guard_basis[1] as first_basis, cardinality(context_guard_basis) as n from competency where id in ('TK-GS-ART-SPE-03', 'TK-GSB-ART-SPE-03', 'TK-PS-LNG-VOC-01') order by id",
    );
    expect(guard.rows).toEqual([
      { id: "TK-GS-ART-SPE-03", context_limited: true, context_guard: true, first_basis: "context_limited", n: accepted.projection.competency.find((c) => c.id === "TK-GS-ART-SPE-03")!.context_guard_basis.length },
      { id: "TK-GSB-ART-SPE-03", context_limited: null, context_guard: true, first_basis: "SR-COLL", n: 1 },
      { id: "TK-PS-LNG-VOC-01", context_limited: null, context_guard: false, first_basis: null, n: 0 },
    ]);
    expect((await app.query("select count(*)::int as n from competency where language_guard <> (domain = 'LNG')")).rows[0]).toEqual({ n: 0 });
    // EVAR records cite PDF pages only (printed folio NULL), exactly as the source.
    expect((await app.query("select source_id, count(*)::int as n from competency where source_printed_page is null group by 1")).rows).toEqual([{ source_id: "SRC-EVAR-2025", n: 29 }]);
  });

  it("planning is not content: the publication tables exist (Phase 3C.2) and the canonical import writes ZERO packages, lessons, decisions or publications", async () => {
    // Phase 3C.1 asserted that no lesson table existed; since 3C.2 they exist, so the claim is
    // now the actual canonical row count, read by the runtime role (SELECT only).
    const r = await app.query<{ t: string; n: number }>(
      `select t, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', t), false, true, '')))[1]::text::int as n
         from unnest(array['monthly_package', 'package_revision', 'lesson_revision', 'lesson_activity', 'lesson_activity_competency', 'owner_decision', 'published_lesson']) as t order by 1`,
    );
    expect(r.rows.map((x) => [x.t, x.n])).toEqual([
      ["lesson_activity", 0],
      ["lesson_activity_competency", 0],
      ["lesson_revision", 0],
      ["monthly_package", 0],
      ["owner_decision", 0],
      ["package_revision", 0],
      ["published_lesson", 0],
    ]);
  });

  it("an idempotent re-run re-verifies everything and writes nothing", async () => {
    const before = (await owner.query<{ imported_at: Date; sealed_at: Date; projection_sha256: string }>("select imported_at, sealed_at, projection_sha256 from curriculum_revision")).rows;
    const r = await importCurriculum(t.migratorUrl);
    expect(r).toMatchObject({ status: "unchanged", revisionId: accepted.revisionId, projectionSha256: before[0]!.projection_sha256 });
    expect((await owner.query("select imported_at, sealed_at, projection_sha256 from curriculum_revision")).rows).toEqual(before);
    expect(await counts(app)).toEqual(FULL);
  });

  it("the runtime role may only SELECT: every write is refused (42501) and nothing changes", async () => {
    for (const stmt of [
      "insert into curriculum_revision (id, academic_year_id, source_manifest_sha256, source_git_witness, source_files, competencies_root, importer_version, expected_counts) values ('x', '2026-2027', repeat('a', 64), repeat('a', 40), '[]', '{}', 'x', '{}')",
      "update calendar_day set period = 'P2'",
      "delete from lesson_slot_tag",
      "truncate competency cascade",
      "update curriculum_revision set sealed = false",
      "delete from competency_prerequisite",
      "insert into shared_rule (curriculum_revision_id, code, position, text) values ('curriculum-2026-2027-6137ecf47a6c', 'SR-X', 99, 'x')",
      "update lesson_slot set planning_note = 'x'",
      "delete from competency_shared_rule",
    ]) {
      expect([stmt.slice(0, 40), await sqlState(app, stmt)]).toEqual([stmt.slice(0, 40), "42501"]);
    }
    expect(await counts(app)).toEqual(FULL);
    const priv = await app.query<{ t: string; p: string }>(
      `select t, p from unnest($1::text[]) t cross join unnest(array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where has_table_privilege('teka_app', 'public.' || t, p)`,
      [TABLES],
    );
    expect(priv.rows).toEqual([]);
  });

  it("the table owner (migrator) cannot change, delete, truncate or extend the sealed projection", async () => {
    for (const stmt of [
      "update competency set objective_fr = 'x' where id = 'TK-PS-LNG-VOC-01'",
      "delete from lesson_slot_tag where position = 1",
      // Phase 3C.2: lesson_activity_competency references lesson_slot_tag, so a plain
      // TRUNCATE is now refused by PostgreSQL itself (0A000, below) before the trigger; with
      // the referencing table included, the 0010 truncate guard still answers 42501.
      "truncate lesson_slot_tag, lesson_activity_competency",
      "update curriculum_revision set importer_version = 'x'",
      "update curriculum_revision set sealed = false, projection_sha256 = null, sealed_at = null",
      "delete from curriculum_revision",
      "truncate curriculum_revision cascade",
      "insert into shared_rule (curriculum_revision_id, code, position, text) values ('curriculum-2026-2027-6137ecf47a6c', 'SR-X', 99, 'x')",
    ]) {
      expect([stmt.slice(0, 40), await sqlState(owner, stmt)]).toEqual([stmt.slice(0, 40), "42501"]);
    }
    expect(await sqlState(owner, "truncate lesson_slot_tag")).toBe("0A000");
    expect(await counts(app)).toEqual(FULL);
  });

  it("a second revision for the year is refused (revision_conflict) and nothing is written", async () => {
    const other = cloneBuilt();
    other.manifestSha256 = "f".repeat(64);
    other.revisionId = `curriculum-2026-2027-${"f".repeat(12)}`;
    expect((await importError(t.migratorUrl, other)).code).toBe("revision_conflict");
    expect(await counts(app)).toEqual(FULL);
  });
});

describe("transactional life cycle on an empty projection (createTestDb without the import)", () => {
  let t: TestDb;
  let owner: pg.Client;
  beforeAll(async () => {
    t = await createTestDb("currlife", { curriculum: false });
    owner = new pg.Client({ connectionString: t.migratorUrl });
    await owner.connect();
  });
  afterAll(async () => {
    await owner?.end();
    await t?.drop();
  });

  it("an unsealed revision cannot be committed (deferred check), even with every row inserted", async () => {
    await owner.query("begin");
    await testOnlyInsertUnsealedRevision(owner, accepted);
    await expect(owner.query("commit")).rejects.toMatchObject({ code: "23514" });
    expect(await counts(owner)).toEqual(ZERO);
  });

  it("a revision cannot be inserted already sealed", async () => {
    expect(
      await sqlState(
        owner,
        "insert into curriculum_revision (id, academic_year_id, source_manifest_sha256, source_git_witness, source_files, competencies_root, importer_version, expected_counts, sealed, projection_sha256, sealed_at) values ('curriculum-2026-2027-aaaaaaaaaaaa', '2026-2027', repeat('a', 64), repeat('a', 40), '[]', '{}', 'x', '{}', true, repeat('a', 64), now())",
      ),
    ).toBe("42501");
  });

  it("sealing with a wrong digest is refused (23514); nothing remains", async () => {
    await owner.query("begin");
    await testOnlyInsertUnsealedRevision(owner, accepted);
    await expect(owner.query("update curriculum_revision set sealed = true, projection_sha256 = repeat('0', 64)")).rejects.toMatchObject({ code: "23514" });
    await owner.query("rollback");
    expect(await counts(owner)).toEqual(ZERO);
  });

  it.each<[string, (b: Built) => void, RegExp]>([
    [
      "a slot tag missing from the per-record schedule (counts adjusted)",
      (b) => {
        b.projection.lessonSlotTag = b.projection.lessonSlotTag.filter((x) => !(x.level === "PS" && x.date === "2026-09-01" && x.kind === "focus"));
        b.projection.expectedCounts.lesson_slot_tags = b.projection.lessonSlotTag.length;
      },
      /slot tags differ from the per-record schedules/,
    ],
    [
      "a prerequisite row that is not in the source record",
      (b) => {
        b.projection.competencyPrerequisite.push({ competency_id: "TK-PS-LNG-VOC-01", position: 9, prerequisite_id: null, entry_text: "ENTRY: invented" });
        b.projection.expectedCounts.prerequisite_entries++;
        b.projection.expectedCounts.prerequisite_entry_texts++;
      },
      /prerequisites differ from the source records/,
    ],
    [
      "a prerequisite cycle (records and rows changed consistently)",
      (b) => {
        const a = b.projection.competency.find((c) => c.id === "TK-PS-LNG-VOC-01")!;
        const z = b.projection.competency.find((c) => c.id === "TK-PS-LNG-VOC-02")!;
        const zPrereqs = z.record.prerequisites as string[];
        expect(zPrereqs).toContain("TK-PS-LNG-VOC-01");
        a.record = { ...a.record, prerequisites: ["TK-PS-LNG-VOC-02"] };
        b.projection.competencyPrerequisite = b.projection.competencyPrerequisite.filter((p) => p.competency_id !== a.id);
        b.projection.competencyPrerequisite.push({ competency_id: a.id, position: 1, prerequisite_id: "TK-PS-LNG-VOC-02", entry_text: null });
        b.projection.expectedCounts.prerequisite_entries = b.projection.competencyPrerequisite.length;
        b.projection.expectedCounts.prerequisite_edges = b.projection.competencyPrerequisite.filter((p) => p.prerequisite_id).length;
        b.projection.expectedCounts.prerequisite_entry_texts = b.projection.competencyPrerequisite.filter((p) => p.entry_text).length;
      },
      /the prerequisite graph has a cycle/,
    ],
    [
      "expected counts that do not match the rows",
      (b) => {
        b.projection.expectedCounts.competencies = 445;
      },
      /curriculum counts differ/,
    ],
  ])("the SQL seal validator refuses %s (rows inserted directly, JavaScript checks bypassed)", async (_label, corrupt, message) => {
    const b = cloneBuilt();
    corrupt(b);
    await owner.query("begin");
    try {
      await testOnlyInsertUnsealedRevision(owner, b);
      const refused = await owner.query("update curriculum_revision set sealed = true, projection_sha256 = teka_curriculum_projection_sha256(id)").then(
        () => null,
        (e: unknown) => e as { code?: string; message?: string },
      );
      expect(refused?.code).toBe("23514");
      expect(refused?.message).toMatch(message);
    } finally {
      await owner.query("rollback");
    }
    expect(await counts(owner)).toEqual(ZERO);
  });

  it.each<[string, (b: Built) => void]>([
    ["a calendar row contradicting the weekday rule (database CHECK)", (b) => void (b.projection.calendarDay[4]!.weekday = "Friday")],
    ["a PS slot tagging a GS record (composite FK)", (b) => void (b.projection.lessonSlotTag.find((x) => x.level === "PS")!.competency_id = "TK-GS-LNG-VOC-01")],
    ["a slot on an excluded date (composite FK)", (b) => void (b.projection.lessonSlot[0]!.date = "2026-09-05")],
    ["a typed column drifting from its source record (CHECK)", (b) => void (b.projection.competency[0]!.objective_fr = "autre chose")],
  ])("a mid-import refusal rolls EVERYTHING back: %s", async (_label, corrupt) => {
    const b = cloneBuilt();
    corrupt(b);
    expect((await importError(t.migratorUrl, b)).code).toBe("import_failed");
    expect(await counts(owner)).toEqual(ZERO);
  });

  it("a build whose rows no longer rebuild the accepted files is refused before sealing (projection_tampered); nothing remains", async () => {
    const b = cloneBuilt();
    b.projection.lessonSlot[0]!.planning_note = `${b.projection.lessonSlot[0]!.planning_note} (modifié)`;
    expect((await importError(t.migratorUrl, b)).code).toBe("projection_tampered");
    expect(await counts(owner)).toEqual(ZERO);
  });

  it("two concurrent imports produce exactly one revision (one imported, one verified no-op)", async () => {
    const results = await Promise.all([importCurriculum(t.migratorUrl), importCurriculum(t.migratorUrl), importCurriculum(t.migratorUrl)]);
    expect(results.map((r) => r.status).sort()).toEqual(["imported", "unchanged", "unchanged"]);
    expect(new Set(results.map((r) => r.projectionSha256)).size).toBe(1);
    expect(await counts(owner)).toEqual(FULL);
  });
});

describe("defensive tamper detection (PRIVILEGED FIXTURE, disposable database only)", () => {
  /**
   * A fresh disposable database holding the canonical projection, corrupted by the
   * superuser fixture with triggers disabled for one transaction (possible only outside
   * every reviewed path), then handed to `check`.
   */
  async function withCorrupted(statement: string, check: (t: TestDb, fx: pg.Client) => Promise<void>, opts: { curriculum?: boolean } = {}): Promise<void> {
    const t = await createTestDb("currtamper", opts);
    expect(t.name).toMatch(/^teka_test_/);
    const fx = new pg.Client({ connectionString: t.fixtureUrl });
    await fx.connect();
    try {
      await fx.query("begin");
      await fx.query("set local session_replication_role = replica");
      await fx.query(statement);
      await fx.query("commit");
      await check(t, fx);
    } finally {
      await fx.end();
      await t.drop();
    }
  }

  it.each([
    ["one space added to a planning note", "update lesson_slot set planning_note = planning_note || ' ' where source_row = 7"],
    ["a non-typed field of a record body", "update competency set record = record || '{\"limits\": \"x\"}' where id = 'TK-PS-MTH-QTY-01'"],
    ["a deleted slot tag", "delete from lesson_slot_tag where ctid = (select ctid from lesson_slot_tag where level = 'GS' order by date limit 1)"],
    ["a re-ordered calendar source row", "update calendar_day set source_row = 999 where date = '2026-09-01'"],
    ["the stored digest", "update curriculum_revision set projection_sha256 = repeat('0', 64)"],
  ])("a re-run detects %s changed behind the guards (projection_tampered) and writes nothing", async (_label, statement) => {
    await withCorrupted(statement, async (t, fx) => {
      const before = await counts(fx);
      const digest = async () =>
        (await fx.query<{ h: string }>("select md5(string_agg(t::text, '' order by t::text)) || md5(string_agg(r::text, '')) as h from lesson_slot_tag t, curriculum_revision r")).rows[0]!.h;
      const snapshot = await digest();
      expect((await importError(t.migratorUrl)).code).toBe("projection_tampered");
      expect(await counts(fx)).toEqual(before);
      expect(await digest()).toBe(snapshot);
    });
  });

  it("an academic_year row whose bounds differ from the accepted calendar is refused (academic_year_mismatch); nothing is written", async () => {
    await withCorrupted(
      "update academic_year set end_date = '2027-07-01' where id = '2026-2027'",
      async (t, fx) => {
        expect((await importError(t.migratorUrl)).code).toBe("academic_year_mismatch");
        expect(await counts(fx)).toEqual(ZERO);
      },
      { curriculum: false },
    );
  });
});

describe("test-only write hooks are refused on the canonical database (C1-TEST-BUILD-OVERRIDE)", () => {
  // The stack's canonical database (teka_dev on the C stack, teka_ci in CI), imported by the
  // migrate service / CI step. Opened as the migrator; nothing is committed.
  const canonicalUrl = () => roleUrl(requireEnv("DATABASE_ADMIN_URL"), MIGRATOR_ROLE, readRolePasswords().migrator, requireEnv("TEKA_DB_NAME"));
  let c: pg.Client;
  beforeAll(async () => {
    const target = assertLocalDatabaseUrl(canonicalUrl(), "canonical database");
    expect(target.database).toMatch(/^teka_(dev|ci)$/);
    c = new pg.Client({ connectionString: canonicalUrl() });
    await c.connect();
  });
  afterAll(async () => {
    await c?.end();
  });

  const fingerprint = async () => {
    const out: Record<string, string> = {};
    for (const t of TABLES) out[t] = (await c.query<{ h: string }>(`select count(*) || ':' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h from public.${t} t`)).rows[0]!.h;
    return out;
  };

  it("testOnlyInsertUnsealedRevision checks current_database() and refuses before any INSERT; every curriculum table is unchanged", async () => {
    const before = await fingerprint();
    const forged = cloneBuilt();
    forged.revisionId = `curriculum-2026-2027-${"e".repeat(12)}`;
    await c.query("begin");
    try {
      await expect(testOnlyInsertUnsealedRevision(c, forged)).rejects.toBeInstanceOf(LocalGuardError);
      // Still a live transaction (a JavaScript refusal, not a PostgreSQL error): no row was even attempted.
      const ins = await c.query<{ n: number }>("select coalesce(sum(n_tup_ins), 0)::int as n from pg_stat_xact_user_tables where schemaname = 'public' and relname = any($1)", [TABLES]);
      expect(ins.rows[0]!.n).toBe(0);
    } finally {
      await c.query("rollback");
    }
    expect(await fingerprint()).toEqual(before);
  });

  it("importCurriculum refuses a build override for the canonical database and every curriculum table is unchanged", async () => {
    const before = await fingerprint();
    await expect(importCurriculum(canonicalUrl(), { built: cloneBuilt() })).rejects.toBeInstanceOf(LocalGuardError);
    expect(await fingerprint()).toEqual(before);
  });
});
