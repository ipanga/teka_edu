/**
 * Phase 3C.1 curriculum projection, pure parts: the strict RFC 4180 reader/writer, the
 * validated build of the accepted files, the pinned source identity and the refusal of
 * corrupt inputs. Expectations about the accepted data are recomputed here from the
 * source files themselves (independently of the builder), never copied from it.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { LocalGuardError } from "@/server/config/local-guards";
import { buildProjection, calendarCsvFromRows, canonicalJson, competenciesFromRows, CurriculumSourceError, matrixCsvFromRows, type SourceTexts } from "@/server/curriculum/build";
import { CsvFormatError, formatCsv, parseCsv } from "@/server/curriculum/csv";
import { CURRICULUM_PIN_MANIFEST, CURRICULUM_SOURCE_GIT_WITNESS, CURRICULUM_SOURCES, manifestText } from "@/server/curriculum/source";
import { buildFromSources, CurriculumImportError, importCurriculum, readAcceptedSources, REPO_ROOT } from "../../scripts/curriculum/import-lib";

const read = (p: string) => readFileSync(path.join(REPO_ROOT, p), "utf8");
const texts: SourceTexts = {
  competencies: read("docs/pedagogy/competencies.json"),
  calendar: read("docs/pedagogy/calendar_2026_2027.csv"),
  matrix: read("docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv"),
};
type Rec = Record<string, unknown> & { id: string; record_type: string; level: string; domain: string; shared_rule_refs: string[]; prerequisites: string[] };
const doc = JSON.parse(texts.competencies) as { records: Rec[] } & Record<string, unknown>;
const scratch: string[] = [];
afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

describe("strict RFC 4180 reader", () => {
  it("reads quoted fields with commas, doubled quotes and CRLF inside, and the writer is its exact inverse", () => {
    const text = 'a,b,c\r\n1,"x, ""y""",\r\n"multi\r\nline",,"z"\r\n';
    const t = parseCsv(text);
    expect(t).toEqual({ header: ["a", "b", "c"], rows: [["1", 'x, "y"', ""], ["multi\r\nline", "", "z"]] });
    // Minimal quoting: "z" was quoted needlessly, so the canonical form differs only there.
    expect(formatCsv(t.header, t.rows)).toBe('a,b,c\r\n1,"x, ""y""",\r\n"multi\r\nline",,z\r\n');
  });

  it.each([
    ["a byte order mark", "﻿a\r\n1\r\n"],
    ["an empty file", ""],
    ["a bare LF", "a,b\n1,2\r\n"],
    ["a bare CR", "a,b\r1,2\r\n"],
    ["a quote inside an unquoted field", 'a,b\r\n1,x"y\r\n'],
    ["text after a closing quote", 'a,b\r\n1,"x"y\r\n'],
    ["an unterminated quote", 'a,b\r\n1,"x\r\n'],
    ["a missing final CRLF", "a,b\r\n1,2"],
    ["a wrong field count", "a,b\r\n1,2,3\r\n"],
    ["a duplicate header column", "a,a\r\n1,2\r\n"],
    ["an empty record", "a\r\n\r\n"],
  ])("refuses %s", (_label, text) => {
    expect(() => parseCsv(text)).toThrow(CsvFormatError);
  });
});

describe("the accepted pedagogy files build the projection", () => {
  const p = buildProjection(texts);

  it("reproduces the accepted baseline counts", () => {
    expect(p.expectedCounts).toEqual({
      calendar_days: 305,
      eligible_days: 213,
      competencies: 446,
      targets_ps: 123,
      targets_gs: 173,
      bridges_gs: 150,
      prerequisite_entries: 623,
      prerequisite_edges: 582,
      prerequisite_entry_texts: 41,
      shared_rules: 18,
      competency_shared_rules: doc.records.reduce((n, r) => n + r.shared_rule_refs.length, 0),
      lesson_slots: 426,
      lesson_slots_ps: 213,
      lesson_slots_gs: 213,
      lesson_slot_tags: 2110,
      readiness_checks: 154,
    });
    expect(p.academicYear).toEqual({ startDate: "2026-09-01", endDate: "2027-07-02" });
  });

  it("keeps targets and readiness bridges distinct; bridges are GS review tags only", () => {
    const byKind = new Map<string, number>();
    for (const t of p.lessonSlotTag) {
      const k = `${t.level}:${t.kind}:${t.competency_record_type}`;
      byKind.set(k, (byKind.get(k) ?? 0) + 1);
    }
    expect(Object.fromEntries([...byKind].sort())).toEqual({
      "GS:focus:target": 360,
      "GS:observe:target": 352,
      "GS:review:bridge": 154,
      "GS:review:target": 335,
      "PS:focus:target": 248,
      "PS:observe:target": 248,
      "PS:review:target": 413,
    });
    expect(p.lessonSlotTag.every((t) => t.readiness_check === (t.competency_record_type === "bridge"))).toBe(true);
    expect(p.competency.filter((c) => c.record_type === "bridge").every((c) => c.level === "GS" && c.id.startsWith("TK-GSB-"))).toBe(true);
  });

  it("derives the guards from the source (Root Q1): context = context_limited OR SR-COLL, with its trace; language = domain LNG", () => {
    const coll = doc.records.filter((r) => r.shared_rule_refs.includes("SR-COLL")).map((r) => r.id);
    const limited = doc.records.filter((r) => r.context_limited === true).map((r) => r.id);
    expect(limited.sort()).toEqual(["TK-GS-ART-SPE-03", "TK-GS-PHY-EQU-02"]);
    expect(coll).toContain("TK-GSB-ART-SPE-03");
    const guarded = p.competency.filter((c) => c.context_guard).map((c) => c.id);
    expect(guarded.sort()).toEqual([...new Set([...coll, ...limited])].sort());
    for (const c of p.competency) {
      expect(c.context_guard_basis).toEqual([...(limited.includes(c.id) ? ["context_limited"] : []), ...(coll.includes(c.id) ? ["SR-COLL"] : [])]);
      expect(c.language_guard).toBe(c.domain === "LNG");
      // The raw source flag is kept unchanged (absent = null).
      expect(c.context_limited).toBe(limited.includes(c.id) ? true : null);
    }
    expect(p.competency.filter((c) => c.language_guard)).toHaveLength(doc.records.filter((r) => r.domain === "LNG").length);
  });

  it("splits prerequisites into record-id edges and verbatim ENTRY texts (an ENTRY text mentioning an id stays a text)", () => {
    const ids = new Set(doc.records.map((r) => r.id));
    const flat = doc.records.flatMap((r) => r.prerequisites.map((x, k) => ({ id: r.id, k: k + 1, x })));
    expect(p.competencyPrerequisite).toEqual(
      flat.map(({ id, k, x }) => ({ competency_id: id, position: k, prerequisite_id: ids.has(x) ? x : null, entry_text: ids.has(x) ? null : x })),
    );
    expect(p.competencyPrerequisite.filter((e) => e.entry_text && /TK-[A-Z]+-/.test(e.entry_text)).length).toBeGreaterThan(0);
  });

  it("keeps the calendar rules: no weekend or legal holiday is eligible, ordinary school breaks continue, the Sunday holiday is observed on the Saturday", () => {
    const eligible = p.calendarDay.filter((d) => d.eligible);
    expect(eligible.some((d) => d.weekday === "Saturday" || d.weekday === "Sunday" || d.legal_holiday_rule !== null)).toBe(false);
    expect(p.calendarDay.filter((d) => d.legal_holiday_rule && !["Saturday", "Sunday"].includes(d.weekday)).map((d) => d.date)).toEqual([
      "2026-12-25",
      "2027-01-01",
      "2027-01-04",
      "2027-04-06",
      "2027-05-17",
      "2027-06-30",
    ]);
    expect(eligible.filter((d) => d.school_break !== null)).toHaveLength(24);
    expect(p.calendarDay.find((d) => d.date === "2027-01-16")?.exclusion_reason).toBe("weekend; RDC legal public holiday 01-16; observance of Sunday holiday 01-17 (previous-day rule)");
    const perMonth = new Map<string, number>();
    for (const d of eligible) perMonth.set(d.month, (perMonth.get(d.month) ?? 0) + 1);
    expect([...perMonth.values()]).toEqual([22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2]);
    expect(eligible.map((d) => d.eligible_index)).toEqual(eligible.map((_, k) => k + 1));
  });

  it("is lossless: the rows rebuild both CSV files byte for byte and competencies.json semantically (every root key kept)", () => {
    expect(calendarCsvFromRows(p.calendarDay)).toBe(texts.calendar);
    expect(matrixCsvFromRows(p.lessonSlot, p.lessonSlotTag)).toBe(texts.matrix);
    expect(Object.keys(p.competenciesRoot).sort()).toEqual(Object.keys(doc).filter((k) => k !== "records").sort());
    expect(canonicalJson(competenciesFromRows(p.competenciesRoot, p.competency))).toBe(canonicalJson(doc));
  });

  it("is deterministic", () => {
    expect(canonicalJson(buildProjection(texts))).toBe(canonicalJson(p));
  });
});

describe("corrupt sources are refused (nothing is repaired)", () => {
  const swap = (src: string, from: string, to: string) => {
    expect(src.includes(from)).toBe(true);
    return src.replace(from, to);
  };
  const mutateRecords = (f: (records: Rec[], root: Record<string, unknown>) => void) => {
    const d = JSON.parse(texts.competencies) as { records: Rec[] } & Record<string, unknown>;
    f(d.records, d);
    return JSON.stringify(d);
  };
  it.each<[string, () => SourceTexts]>([
    ["a weekend made eligible", () => ({ ...texts, calendar: swap(texts.calendar, "2026-09-05,Saturday,2026-09,2026-W36,no,,weekend,", "2026-09-05,Saturday,2026-09,2026-W36,yes,4,,") })],
    ["a legal holiday made eligible", () => ({ ...texts, calendar: swap(texts.calendar, ",no,,RDC legal public holiday 06-30,06-30,", ",yes,,,06-30,") })],
    ["a planning slot on an excluded date", () => ({ ...texts, matrix: swap(texts.matrix, "PS,2026-09-01,2026-09,", "PS,2026-09-05,2026-09,") })],
    ["a matrix tag removed (schedule disagreement)", () => ({ ...texts, matrix: swap(texts.matrix, "PS,2026-09-01,2026-09,TK-PS-LNG-VOC-01,", "PS,2026-09-01,2026-09,,") })],
    ["an unknown competency id in the matrix", () => ({ ...texts, matrix: swap(texts.matrix, "PS,2026-09-01,2026-09,TK-PS-LNG-VOC-01,", "PS,2026-09-01,2026-09,TK-PS-LNG-VOC-99,") })],
    ["an unknown record key", () => ({ ...texts, competencies: mutateRecords((r) => void (r[0]!.extra = "x")) })],
    ["a missing root key", () => ({ ...texts, competencies: mutateRecords((_r, root) => void delete root.identifier_notice) })],
    ["a duplicate identifier", () => ({ ...texts, competencies: mutateRecords((r) => void (r[1]!.id = r[0]!.id)) })],
    ["a prerequisite that is neither an id nor an ENTRY text", () => ({ ...texts, competencies: mutateRecords((r) => void (r[0]!.prerequisites = ["something"])) })],
    [
      "a prerequisite cycle",
      () => ({
        ...texts,
        competencies: mutateRecords((r) => {
          const a = r.find((x) => x.id === "TK-PS-LNG-VOC-01")!;
          const b = r.find((x) => x.id === "TK-PS-LNG-VOC-02")!;
          a.prerequisites = [b.id];
          b.prerequisites = [a.id];
        }),
      }),
    ],
    ["root counts that disagree with the records", () => ({ ...texts, competencies: mutateRecords((_r, root) => void ((root.counts as Record<string, Record<string, number>>)["PS-target"]!.LNG = 28)) })],
    ["a CSV with LF line endings", () => ({ ...texts, calendar: texts.calendar.replaceAll("\r\n", "\n") })],
  ])("refuses %s", (_label, make) => {
    expect(() => buildProjection(make())).toThrow(/./);
    try {
      buildProjection(make());
    } catch (e) {
      expect(e instanceof CurriculumSourceError || e instanceof CsvFormatError).toBe(true);
    }
  });
});

describe("pinned source identity", () => {
  function copyTree(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "teka-curriculum-"));
    scratch.push(dir);
    for (const f of [...CURRICULUM_SOURCES.map((s) => s.path), CURRICULUM_PIN_MANIFEST.path]) {
      mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      copyFileSync(path.join(REPO_ROOT, f), path.join(dir, f));
    }
    return dir;
  }

  it("the identity is deterministic and pinned to the accepted witness, never to the current HEAD", () => {
    const a = readAcceptedSources();
    const built = buildFromSources(a);
    expect(a.manifestSha256).toBe("6137ecf47a6c37b59c146f61fd4b998484b607496fbf148a39ecd8986bea34e3");
    expect(built.revisionId).toBe("curriculum-2026-2027-6137ecf47a6c");
    expect(CURRICULUM_SOURCE_GIT_WITNESS).toBe("afa3cdbe74d73d2611c92bf2096393f837170354");
    expect(manifestText(CURRICULUM_SOURCES).split("\n").filter(Boolean).map((l) => l.split("  ")[1])).toEqual([
      "docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md",
      "docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv",
      "docs/pedagogy/SOURCES.md",
      "docs/pedagogy/calendar_2026_2027.csv",
      "docs/pedagogy/competencies.json",
    ]);
    expect(a.sourceFiles.map((f) => f.role)).toEqual(["projected", "projected", "projected", "provenance_witness", "provenance_witness", "pin_manifest"]);
    // Every pin equals the accepted Phase 1 baseline fixture.
    const fixture = JSON.parse(read(CURRICULUM_PIN_MANIFEST.path)) as { files: Record<string, { bytes: number; sha256: string }> };
    for (const s of CURRICULUM_SOURCES) expect(fixture.files[s.path]).toEqual({ bytes: s.bytes, sha256: s.sha256 });
  });

  it.each([
    ["a projected file", "docs/pedagogy/calendar_2026_2027.csv"],
    ["a provenance witness", "docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md"],
    ["the pin manifest", CURRICULUM_PIN_MANIFEST.path],
  ])("refuses a one-byte change in %s (source_mismatch, before any database connection)", (_label, file) => {
    const dir = copyTree();
    const bytes = readFileSync(path.join(dir, file));
    bytes[bytes.length - 3] = bytes[bytes.length - 3]! ^ 1;
    writeFileSync(path.join(dir, file), bytes);
    let err: unknown;
    try {
      readAcceptedSources(dir);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(CurriculumImportError);
    expect((err as CurriculumImportError).code).toBe("source_mismatch");
  });

  it("an intact copy is accepted", () => {
    expect(readAcceptedSources(copyTree()).manifestSha256).toBe(readAcceptedSources().manifestSha256);
  });
});

describe("the test-only build override never reaches a canonical database (C1-TEST-BUILD-OVERRIDE)", () => {
  // No database in unit tests: connect() is replaced by a sentinel refusal, so reaching it
  // proves the guard let the URL through, and not reaching it proves a refusal before any connection.
  const NO_DB = "unit test: no database connection";
  let connect: MockInstance;
  beforeEach(() => {
    connect = vi.spyOn(pg.Client.prototype, "connect").mockRejectedValue(new Error(NO_DB));
  });
  afterEach(() => {
    connect.mockRestore();
  });
  const url = (host: string, db: string) => `postgres://teka_migrator:unused@${host}:5432/${db}`;
  const forged = () => structuredClone(buildFromSources(readAcceptedSources()));

  it.each([
    ["teka_dev", url("db", "teka_dev")],
    ["teka_ci", url("localhost", "teka_ci")],
  ])("refuses an override for the canonical %s before connecting", async (_name, u) => {
    await expect(importCurriculum(u, { built: forged() })).rejects.toBeInstanceOf(LocalGuardError);
    expect(connect).not.toHaveBeenCalled();
  });

  it("the normal canonical import (verified pinned files, no override) is not affected by the guard", async () => {
    await expect(importCurriculum(url("db", "teka_dev"))).rejects.toThrow(NO_DB);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it.each(["teka_test_abc123", "teka_e2e_abc123"])("lets an override through for the disposable %s (then re-checks current_database() once connected)", async (db) => {
    await expect(importCurriculum(url("db", db), { built: forged() })).rejects.toThrow(NO_DB);
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
