/**
 * Review R-03/R-04: the editorial edition list's query parameters (strict validation) and its bound (one look-ahead row,
 * newest rows kept, ascending presentation). A stubbed transaction returns the rows; the generated SQL is inspected.
 */
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { ContextTx } from "@/server/db/context";
import { listPilotEditions, NO_PILOT_EDITION_FILTERS, parsePilotEditionFilters, PILOT_EDITION_LIST_LIMIT } from "@/server/v2/pilot/editorial";

const parse = (q: string) => parsePilotEditionFilters(new URLSearchParams(q));
const errors = (q: string) => {
  const r = parse(q);
  return r.ok ? [] : r.errors.map((e) => `${e.field}:${e.code}`);
};

describe("parsePilotEditionFilters", () => {
  it("accepts the documented forms and echoes them", () => {
    expect(parse("")).toEqual({ ok: true, filters: NO_PILOT_EDITION_FILTERS });
    expect(parse("month=2026-12")).toEqual({ ok: true, filters: { ...NO_PILOT_EDITION_FILTERS, month: "2026-12" } });
    expect(parse("month=2026-12&grade=GS")).toEqual({ ok: true, filters: { ...NO_PILOT_EDITION_FILTERS, month: "2026-12", grade: "GS" } });
    expect(parse("date=2026-12-31&grade=MS")).toEqual({ ok: true, filters: { ...NO_PILOT_EDITION_FILTERS, date: "2026-12-31", grade: "MS" } });
    expect(parse("grade=PS")).toEqual({ ok: true, filters: { ...NO_PILOT_EDITION_FILTERS, grade: "PS" } });
    expect(parse("lessonKey=pilot.december.TK-L-GS-2026-12-31")).toEqual({ ok: true, filters: { ...NO_PILOT_EDITION_FILTERS, lessonKey: "pilot.december.TK-L-GS-2026-12-31" } });
  });

  it("refuses malformed, impossible, unknown, repeated and conflicting parameters", () => {
    expect(errors("month=2026-13")).toEqual(["month:invalid_year_month"]);
    expect(errors("month=2026-1")).toEqual(["month:invalid_year_month"]);
    expect(errors("month=")).toEqual(["month:invalid_year_month"]);
    expect(errors("date=2026-02-30&grade=PS")).toEqual(["date:invalid_civil_date"]);
    expect(errors("date=2026-19-39&grade=PS")).toEqual(["date:invalid_civil_date"]);
    expect(errors("date=2026-12-02")).toEqual(["grade:required_with_date"]);
    expect(errors("date=2026-12-02&grade=PS&month=2026-12")).toEqual(["date:conflicts_with_month"]);
    expect(errors("grade=ps")).toEqual(["grade:invalid_grade"]);
    expect(errors("lessonKey=a b")).toEqual(["lessonKey:invalid_lesson_key"]);
    expect(errors("lessonKey=pilot.x&grade=PS")).toEqual(["lessonKey:exclusive_parameter"]);
    expect(errors("month=2026-12&month=2026-10")).toEqual(["month:repeated_parameter"]);
    expect(errors("limit=5")).toEqual(["query:unknown_parameter"]);
  });
});

type Row = Record<string, unknown>;
const row = (i: number): Row => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  lesson_key: `pilot.k${i}`,
  version_no: 1,
  grade_code: "PS",
  calendar_profile_version_id: "c",
  profile_id: "drc",
  cal_version_no: 1,
  // Newest first, as the SQL orders them.
  assignment_date: `2026-12-${String(31 - i).padStart(2, "0")}`,
  slot: 1,
  title: null,
  content_sha256: "0".repeat(64),
  activity_count: 1,
  last_kind: "published",
  visible: true,
  created_at: "2026-12-01",
  created_by_user_id: "u",
});

function stubTx(rows: Row[]) {
  const seen: SQL[] = [];
  const tx = {
    execute: (q: SQL) => {
      seen.push(q);
      return Promise.resolve({ rows });
    },
  } as unknown as ContextTx;
  return { tx, seen };
}
const text = (q: SQL) => new PgDialect().sqlToQuery(q);

describe("listPilotEditions bound and order", () => {
  it("LIMIT + 1 rows: truncated, LIMIT kept (the newest), presented in ascending date order", async () => {
    const limit = 5;
    const { tx, seen } = stubTx(Array.from({ length: limit + 1 }, (_, i) => row(i)));
    const r = await listPilotEditions(tx, { userId: "u" }, NO_PILOT_EDITION_FILTERS, limit);
    expect(r.truncated).toBe(true);
    expect(r.editions).toHaveLength(limit);
    // Rows 0..4 are the newest (12-31 .. 12-27); row 5 (12-26, the oldest) is the hidden one.
    expect(r.editions.map((e) => e.assignmentDate)).toEqual(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]);
    const q = text(seen[0]!);
    expect(q.sql).toMatch(/order by e\.assignment_date desc, e\.grade_code desc, e\.slot desc, e\.lesson_key desc, e\.version_no asc limit \$\d+$/);
    expect(q.params.at(-1)).toBe(limit + 1);
  });

  it("exactly LIMIT rows: not truncated; the default bound is PILOT_EDITION_LIST_LIMIT + 1", async () => {
    const { tx, seen } = stubTx(Array.from({ length: 3 }, (_, i) => row(i)));
    const r = await listPilotEditions(tx, { userId: "u" }, NO_PILOT_EDITION_FILTERS, 3);
    expect([r.truncated, r.editions.length]).toEqual([false, 3]);
    await listPilotEditions(tx, { userId: "u" });
    expect(text(seen[1]!).params.at(-1)).toBe(PILOT_EDITION_LIST_LIMIT + 1);
  });

  it("filters become bound parameters, never interpolated text", async () => {
    const { tx, seen } = stubTx([]);
    await listPilotEditions(tx, { userId: "u" }, { month: "2026-12", grade: "GS", date: null, lessonKey: null });
    await listPilotEditions(tx, { userId: "u" }, { month: null, grade: "MS", date: "2026-12-31", lessonKey: null });
    await listPilotEditions(tx, { userId: "u" }, { month: null, grade: null, date: null, lessonKey: "pilot.december.x" });
    const [m, d, k] = seen.map(text);
    expect(m!.sql).toContain("e.assignment_date >= $1::date and e.assignment_date < $2::date and e.grade_code = $3");
    expect(m!.params.slice(0, 3)).toEqual(["2026-12-01", "2027-01-01", "GS"]);
    expect(d!.sql).toContain("e.assignment_date = $1::date and e.grade_code = $2");
    expect(d!.params.slice(0, 2)).toEqual(["2026-12-31", "MS"]);
    expect(k!.sql).toContain("e.lesson_key = $1");
    expect(k!.params[0]).toBe("pilot.december.x");
    for (const q of [m, d, k]) expect(q!.sql).not.toMatch(/2026|pilot\.december/);
  });
});
