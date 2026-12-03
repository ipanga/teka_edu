/**
 * TEKA-V2-P02-A pure contracts and verified planning inputs.
 *
 * Expectations about the data are stated independently (counts, dates, the authoritative CSV read
 * row by row) and never copied from the code under test. Lesson and media records below are TEST
 * FIXTURES only (contentOrigin "test_fixture"); no production content, file storage or database.
 */
import path from "node:path";
import type { ZodType } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import {
  calendarConfig,
  calendarOverrides,
  civilDateInTimeZone,
  curriculumObjective,
  findGrade,
  gradeCode,
  gradeRegistry,
  householdTimeZone,
  isHouseholdTimeZone,
  learningSchedule,
  lessonPlan,
  mediaMetadata,
  prerequisiteSet,
  safeTextIssue,
  sourceCitation,
  TEMPLATE_IDS,
  TEMPLATE_REGISTRY,
  templateParamsIssues,
  type CurriculumObjective,
  type LessonPlan,
  type MediaMetadata,
  type PrerequisiteEdge,
} from "@/shared/contracts/v2";
import {
  buildSlotGrid,
  CalendarError,
  calendarDayAt,
  calendarDayOn,
  checkCurriculumIntegrity,
  compareWithCalendarTable,
  edgeSubstantiationIssue,
  eligibleDates,
  entryNoteNamesFamily,
  expandCalendar,
  findPrerequisiteCycle,
  FoundationsError,
  gradeStageProgression,
  lessonPlanIssues,
  objectivesFromSource,
  objectivesSourceDocument,
  overridesIssues,
  parseCalendarTable,
  parseFoundations,
  readFoundationTexts,
  releaseCitationIssues,
  scheduleIssues,
  stageEntriesInMonth,
  summarizeCalendar,
  templateUsage,
  topologicalObjectiveOrder,
  type SourceObjectiveRecord,
} from "@/server/v2/planning";

const ROOT = path.resolve(import.meta.dirname, "../..");
const texts = readFoundationTexts(ROOT);
const F = parseFoundations(texts);
const byId = new Map(F.objectives.map((o) => [o.id, o]));
const obj = (id: string): CurriculumObjective => {
  const o = byId.get(id);
  if (!o) throw new Error(`fixture objective ${id} missing`);
  return o;
};
type RawRecord = { id: string; grade: string; objective: string; entryPrerequisites: string; applicability: string; anchor: string; review: string; evidence: string; months: Record<string, string> };
const rawDoc = JSON.parse(texts.objectives) as { version: string; sources: Record<string, Record<string, string>>; objectives: RawRecord[] };
const sourceDoc = objectivesSourceDocument.parse(JSON.parse(texts.objectives));

const PENDING = "provisional; preschool educator review pending";
const failures = (schema: ZodType, value: unknown): string[] => {
  const r = schema.safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

/* ================================================================== grades */

describe("dynamic grade registry", () => {
  it("seeds PS, MS and GS as string codes in progression order", () => {
    expect(F.grades.grades.map((g) => [g.code, g.ordinal, g.developmentalBand])).toEqual([
      ["PS", 1, "before-four"],
      ["MS", 2, "from-four"],
      ["GS", 3, "from-five"],
    ]);
  });

  it("accepts a future grade as data, and the curriculum checks resolve it only through the registry", () => {
    const future = gradeRegistry.parse({
      ...F.grades,
      version: 2,
      grades: [...F.grades.grades, { code: "CP", labelFr: "Cours préparatoire", cycle: "cycle-2", ordinal: 4, developmentalBand: "from-six", status: "planned" }],
    });
    expect(findGrade(future, "CP")?.ordinal).toBe(4);
    const cp = curriculumObjective.parse({ ...obj("MAT.CARD.GS.01"), id: "MAT.CARD.CP.01", grade: "CP", developmentalBand: "from-six", prerequisiteIds: [] });
    const release = { ...F.release, gradeCodes: [...F.release.gradeCodes, "CP"] };
    const prerequisites = { ...F.prerequisites, edges: [] };
    expect(checkCurriculumIntegrity({ grades: future, release, objectives: [cp], prerequisites })).toEqual([]);
    expect(codes(checkCurriculumIntegrity({ grades: F.grades, release, objectives: [cp], prerequisites }))).toContain("unknown_grade");
  });

  it("refuses duplicate codes or ordinals and malformed codes", () => {
    const [ps] = F.grades.grades;
    expect(failures(gradeRegistry, { ...F.grades, grades: [...F.grades.grades, { ...ps!, ordinal: 9 }] })).toContain("duplicate_grade_code:PS");
    expect(failures(gradeRegistry, { ...F.grades, grades: [...F.grades.grades, { ...ps!, code: "CP" }] })).toContain("duplicate_grade_ordinal:1");
    for (const bad of ["ps", "", "P S", "1A", "ABCDEFGHI", "PS;"]) expect(gradeCode.safeParse(bad).success, bad).toBe(false);
  });
});

/* ================================================================== release and sources */

describe("curriculum release and versioned source citations", () => {
  it("cites exactly the primary sources the objectives document states", () => {
    expect(F.release.releaseVersion).toBe(rawDoc.version);
    expect(F.release.sources.map((s) => s.key).sort()).toEqual(Object.keys(rawDoc.sources).sort());
    for (const c of F.release.sources) {
      const s = rawDoc.sources[c.key]!;
      expect({ url: c.url, pagination: c.pagination, anchor: c.anchor, sha256: c.sha256 }).toEqual({ url: s.url, pagination: s.pagination, anchor: s.anchor, sha256: s.sha256 });
      expect(c.citationVersion).toBe(1);
    }
    expect(F.release.sources.find((s) => s.key === "C1")?.sha256).toBe("15f244ef5937eaead0a4eb85cb11fceb34cb8a0ac0453ec0a6df5b12006bee8a");
    expect(F.release.sources.find((s) => s.key === "EVAR")?.url).toBe("https://www.education.gouv.fr/bo/2025/Hebdo6/MENE2503064A");
    expect(releaseCitationIssues(sourceDoc, F.release)).toEqual([]);
  });

  it("detects a drifted citation or release version", () => {
    const drifted = { ...F.release, releaseVersion: "other", sources: F.release.sources.map((s) => (s.key === "C1" ? { ...s, url: `${s.url}?v=2` } : s)) };
    expect(releaseCitationIssues(sourceDoc, drifted)).toEqual(expect.arrayContaining(["release_version_mismatch", "citation_field_mismatch:C1.url"]));
  });

  it("refuses unsafe or incomplete citations", () => {
    const base = { key: "C1", citationVersion: 1, url: "https://example.gouv.fr/a.pdf", pagination: "p. 1" };
    expect(sourceCitation.safeParse(base).success).toBe(true);
    for (const url of ["http://example.gouv.fr/a.pdf", "javascript:alert(1)", "https://user:pw@example.gouv.fr/a.pdf", "data:text/html,x"]) {
      expect(failures(sourceCitation, { ...base, url }), url).toContain("invalid_citation_url");
    }
    expect(failures(sourceCitation, { key: "C1", citationVersion: 1, url: base.url })).toContain("citation_needs_pagination_or_anchor");
  });
});

/* ================================================================== objectives */

describe("objectives from the preplaced provisional records", () => {
  it("converts all 230 records with the expected grade and evidence distribution", () => {
    expect(F.objectives).toHaveLength(230);
    const count = (f: (o: CurriculumObjective) => boolean) => F.objectives.filter(f).length;
    expect([count((o) => o.grade === "PS"), count((o) => o.grade === "MS"), count((o) => o.grade === "GS")]).toEqual([71, 79, 80]);
    expect([count((o) => o.evidence.mode === "O"), count((o) => o.evidence.mode === "P"), count((o) => o.evidence.mode === "X")]).toEqual([72, 65, 93]);
  });

  it("preserves provenance verbatim: provisional review, applicability, anchors, entry notes and months", () => {
    expect(rawDoc.objectives).toHaveLength(F.objectives.length);
    for (const r of rawDoc.objectives) {
      const o = obj(r.id);
      expect(o.review).toEqual({ status: "provisional_educator_pending", note: PENDING });
      expect(r.review).toBe(PENDING);
      expect(o.statement).toBe(r.objective);
      expect(o.entryNote).toBe(r.entryPrerequisites);
      expect(o.applicability.note).toBe(r.applicability);
      expect(o.citation.anchor).toBe(r.anchor);
      expect(o.evidence.mode).toBe(r.evidence);
      expect(o.progression).toEqual(r.months);
    }
    const preparatory = F.objectives.filter((o) => o.applicability.kind === "preparatory");
    expect(preparatory).toHaveLength(4);
    expect(obj("LAN.LET.PS.01").applicability).toEqual({ kind: "preparatory", note: "preparatory exposure; earlier-band interpretation to confirm" });
    expect(obj("EVAR.REL.GS.01").citation).toEqual({ sourceKey: "EVAR", citationVersion: 1, anchor: "Annexe, maternelle, from-five across body/emotions, relationships, and social equality as applicable" });
  });

  it("is consistent across registry, release, objectives and prerequisites", () => {
    expect(checkCurriculumIntegrity({ grades: F.grades, release: F.release, objectives: F.objectives, prerequisites: F.prerequisites })).toEqual([]);
  });

  it("refuses unknown review or applicability wording, unknown sources and invalid records", () => {
    const tamper = (id: string, patch: Partial<SourceObjectiveRecord>) => ({ ...sourceDoc, objectives: sourceDoc.objectives.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
    const issuesOf = (doc: typeof sourceDoc) => objectivesFromSource(doc, F.release).issues;
    expect(issuesOf(tamper("LAN.VOC.PS.01", { review: "approved" }))).toEqual(["unknown_review_wording:LAN.VOC.PS.01"]);
    expect(issuesOf(tamper("LAN.VOC.PS.01", { applicability: "everyone" }))).toEqual(["unknown_applicability:LAN.VOC.PS.01"]);
    expect(issuesOf(tamper("LAN.VOC.PS.01", { source: "WIKI" }))).toEqual(["unknown_source:LAN.VOC.PS.01:WIKI"]);
    expect(issuesOf(tamper("LAN.VOC.PS.01", { evidence: "Z" })).join()).toContain("invalid_objective:LAN.VOC.PS.01:evidence.mode");
    expect(issuesOf(tamper("LAN.VOC.PS.01", { months: { introduce: "2026-10", practice: "2026-09", consolidate: "2026-11", revise: "2026-12" } })).join()).toContain("stage_month_regresses");
    expect(issuesOf(tamper("LAN.VOC.PS.01", { id: "LAN.VOC.MS.07" })).join()).toContain("id_family_grade_mismatch");
    expect(issuesOf(tamper("LAN.VOC.PS.01", { objective: "<script>alert(1)</script>" })).join()).toContain("unsafe_text:markup");
  });

  it("reports duplicate ids, release, band, citation-version and window violations", () => {
    const o = obj("LAN.VOC.PS.01");
    const run = (objectives: CurriculumObjective[]) => codes(checkCurriculumIntegrity({ grades: F.grades, release: F.release, objectives, prerequisites: { ...F.prerequisites, edges: [] } }));
    expect(run([o, o])).toContain("duplicate_objective_id");
    expect(run([{ ...o, releaseId: "other-release" }])).toContain("release_mismatch");
    expect(run([{ ...o, developmentalBand: "from-five" }])).toContain("band_mismatch");
    expect(run([{ ...o, citation: { ...o.citation, citationVersion: 2 } }])).toContain("citation_version_mismatch");
    expect(run([{ ...o, citation: { ...o.citation, sourceKey: "WIKI" } }])).toContain("unknown_source");
    expect(run([{ ...o, progression: { ...o.progression, revise: "2027-08" } }])).toContain("month_outside_window");
  });
});

/* ================================================================== prerequisites */

describe("explicit prerequisite edges", () => {
  const educatorEdge = (prerequisiteId: string, dependentId: string): PrerequisiteEdge => ({
    prerequisiteId,
    dependentId,
    basis: "educator_assertion",
    entryNote: obj(dependentId).entryNote,
    review: { status: "provisional_educator_pending", note: PENDING },
  });
  const withEdges = (edges: PrerequisiteEdge[]) => ({ ...F.prerequisites, edges: [...F.prerequisites.edges, ...edges] });
  const integrity = (edges: PrerequisiteEdge[]) => codes(checkCurriculumIntegrity({ grades: F.grades, release: F.release, objectives: F.objectives, prerequisites: withEdges(edges) }));

  it("seeds 23 substantiated, provisional edges and keeps entry notes as notes", () => {
    expect(F.prerequisites.edges).toHaveLength(23);
    for (const e of F.prerequisites.edges) {
      expect(edgeSubstantiationIssue(e, byId), `${e.prerequisiteId}->${e.dependentId}`).toBeNull();
      expect(e.review.status).toBe("provisional_educator_pending");
    }
    // Example edge: LAN.VOC.PS.01 -> LAN.PHON.PS.01, substantiated by the verbatim note "LAN.VOC; accessible sound".
    const phon = obj("LAN.PHON.PS.01");
    expect(phon.prerequisiteIds).toEqual(["LAN.VOC.PS.01"]);
    expect(phon.entryNote).toBe("LAN.VOC; accessible sound");
    expect(obj("LAN.VOC.PS.01").progression.introduce < phon.progression.introduce).toBe(true);
    expect(obj("LAN.WRITE.PS.01").prerequisiteIds).toEqual(["LAN.DISC.PS.01", "LAN.STORY.PS.01"]);
    // Ids are never parsed from notes: LAN.SYN names LAN.VOC but the placement does not substantiate an edge (deferred).
    expect(obj("LAN.SYN.PS.01").entryNote).toBe("LAN.VOC for key words");
    expect(obj("LAN.SYN.PS.01").prerequisiteIds).toEqual([]);
    expect(F.prerequisites.deferred.map((d) => `${d.prerequisiteFamily}->${d.dependentFamily}`)).toEqual(["LAN.VOC->LAN.SYN", "LAN.PHON->LAN.LET"]);
    expect(F.objectives.filter((o) => o.prerequisiteIds.length > 0)).toHaveLength(20);
  });

  it("orders all objectives topologically", () => {
    const order = topologicalObjectiveOrder(F.objectives.map((o) => o.id), F.prerequisites.edges);
    expect(order).not.toBeNull();
    expect(order).toHaveLength(230);
    const at = new Map(order!.map((id, i) => [id, i]));
    for (const e of F.prerequisites.edges) expect(at.get(e.prerequisiteId)!).toBeLessThan(at.get(e.dependentId)!);
  });

  it("detects cycles, self-edges and duplicates", () => {
    const e = (a: string, b: string) => ({ prerequisiteId: a, dependentId: b });
    expect(findPrerequisiteCycle([e("A", "B"), e("B", "C"), e("C", "A")])).toEqual(["A", "B", "C", "A"]);
    expect(findPrerequisiteCycle([e("A", "A")])).toEqual(["A", "A"]);
    expect(findPrerequisiteCycle([e("A", "B"), e("A", "C"), e("B", "C")])).toBeNull();
    expect(topologicalObjectiveOrder(["A", "B"], [e("A", "B"), e("B", "A")])).toBeNull();
    expect(integrity([educatorEdge("LAN.PHON.PS.01", "LAN.VOC.PS.01")])).toContain("prerequisite_cycle");
    const dup = F.prerequisites.edges[0]!;
    expect(failures(prerequisiteSet, withEdges([dup]))).toContain(`duplicate_edge:${dup.prerequisiteId}->${dup.dependentId}`);
    expect(failures(prerequisiteSet, withEdges([educatorEdge("LAN.VOC.PS.01", "LAN.VOC.PS.01")]))).toContain("self_edge:LAN.VOC.PS.01");
    expect(() => parseFoundations({ ...texts, prerequisites: JSON.stringify(withEdges([educatorEdge("LAN.PHON.PS.01", "LAN.VOC.PS.01")])) })).toThrow(FoundationsError);
  });

  it("refuses unknown references, later-grade prerequisites and unsubstantiated edges", () => {
    expect(integrity([{ ...educatorEdge("LAN.VOC.PS.01", "LAN.PHON.PS.01"), prerequisiteId: "LAN.VOC.PS.09" }])).toContain("unknown_prerequisite");
    expect(integrity([{ ...educatorEdge("LAN.VOC.PS.01", "LAN.PHON.PS.01"), dependentId: "LAN.PHON.PS.09" }])).toContain("unknown_dependent");
    expect(integrity([educatorEdge("LAN.VOC.GS.01", "LAN.PHON.PS.02")])).toContain("prerequisite_in_later_grade");
    const noted = (a: string, b: string, entryNote = obj(b).entryNote): PrerequisiteEdge => ({ ...educatorEdge(a, b), basis: "entry_note_family_reference", entryNote });
    expect(integrity([noted("MAT.CARD.PS.01", "LAN.PHON.PS.02")])).toContain("unsubstantiated_edge:entry_note_does_not_name_family");
    expect(integrity([noted("LAN.VOC.PS.01", "LAN.SYN.PS.01")])).toContain("unsubstantiated_edge:prerequisite_not_introduced_earlier");
    expect(integrity([noted("LAN.VOC.MS.01", "LAN.PHON.GS.02")])).toContain("unsubstantiated_edge:cross_grade_entry_note_edge");
    expect(integrity([noted("LAN.VOC.PS.01", "LAN.PHON.PS.02", "LAN.VOC")])).toContain("unsubstantiated_edge:entry_note_not_verbatim");
    // An id "parsed" from a note without an edge is refused.
    const parsedFromNote = F.objectives.map((o) => (o.id === "LAN.SYN.PS.01" ? { ...o, prerequisiteIds: ["LAN.VOC.PS.01"] } : o));
    expect(codes(checkCurriculumIntegrity({ grades: F.grades, release: F.release, objectives: parsedFromNote, prerequisites: F.prerequisites }))).toContain("prerequisite_ids_not_from_edges");
  });

  it("matches family codes in notes as whole tokens only", () => {
    expect(entryNoteNamesFamily("LAN.VOC; accessible sound", "LAN.VOC")).toBe(true);
    expect(entryNoteNamesFamily("LAN.STORY and LAN.DISC", "LAN.DISC")).toBe(true);
    expect(entryNoteNamesFamily("LAN.VOCX words", "LAN.VOC")).toBe(false);
    expect(entryNoteNamesFamily("XLAN.VOC", "LAN.VOC")).toBe(false);
    expect(entryNoteNamesFamily("Familiar pictures and replay", "LAN.VOC")).toBe(false);
  });
});

/* ================================================================== progression */

describe("grade-specific stage progression", () => {
  const dflt = expandCalendar(F.calendar);

  it.each<[string, number]>([
    ["PS", 71],
    ["MS", 79],
    ["GS", 80],
  ])("%s: four ordered, provisional exposures per objective inside the release window", (grade, n) => {
    const p = gradeStageProgression(F.objectives, grade);
    const entries = p.months.flatMap((m) => m.entries);
    expect(entries).toHaveLength(n * 4);
    expect(entries.every((e) => e.provisional)).toBe(true);
    const months = p.months.map((m) => m.month);
    expect(months).toEqual([...months].sort());
    expect(months[0]! >= F.release.window.start && months[months.length - 1]! <= F.release.window.end).toBe(true);
    for (const m of months) expect(eligibleDates(dflt, m).length, `${grade} ${m}`).toBeGreaterThan(0);
    for (const o of F.objectives.filter((x) => x.grade === grade)) {
      expect(entries.filter((e) => e.objectiveId === o.id).map((e) => e.stage)).toEqual(["introduce", "practice", "consolidate", "revise"]);
    }
  });

  it("keeps distinct exposures when stages share a month", () => {
    const june = stageEntriesInMonth(gradeStageProgression(F.objectives, "PS"), "2027-06").filter((e) => e.objectiveId === "EVAR.REL.PS.02");
    expect(june.map((e) => e.stage)).toEqual(["practice", "consolidate"]);
    const sept = stageEntriesInMonth(gradeStageProgression(F.objectives, "PS"), "2026-09");
    expect(sept).toContainEqual({ objectiveId: "LAN.VOC.PS.01", family: "LAN.VOC", stage: "introduce", evidenceMode: "O", provisional: true });
    expect(sept.every((e) => e.objectiveId.includes(".PS."))).toBe(true);
  });
});

/* ================================================================== calendar */

describe("DRC 2026-2027 calendar config reproduces the authoritative table", () => {
  const excludeOverrides = calendarOverrides.parse({ schema: "teka-v2-calendar-overrides/1", calendar: { id: F.calendar.id, version: F.calendar.version }, vacationPolicy: "exclude", exceptions: [] });
  const dflt = expandCalendar(F.calendar);
  const optional = expandCalendar(F.calendar, excludeOverrides);
  const rows = parseCalendarTable(texts.calendarTable);
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("covers 305 civil days, 213 default and 189 optional eligible days", () => {
    expect(dflt.days).toHaveLength(305);
    expect(dflt.days[0]!.date).toBe("2026-09-01");
    expect(dflt.days[304]!.date).toBe("2027-07-02");
    expect(dflt.vacationPolicy).toBe("recommend");
    expect(F.calendar.eligibleWeekdays).toEqual([1, 2, 3, 4, 5]);
    const s = summarizeCalendar(dflt);
    expect([s.days, s.eligible, s.eligibleDuringVacation]).toEqual([305, 213, 24]);
    expect(Object.values(s.eligibleByMonth)).toEqual([22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2]);
    const o = summarizeCalendar(optional);
    expect([o.days, o.eligible, o.eligibleDuringVacation]).toEqual([305, 189, 0]);
    expect(Object.values(o.eligibleByMonth)).toEqual([22, 22, 19, 16, 15, 18, 15, 19, 20, 21, 2]);
  });

  it("lists exactly nine holiday dates, with Sunday 17 January observed on Saturday 16 January", () => {
    expect(summarizeCalendar(dflt).holidayDates).toEqual(["2026-12-25", "2027-01-01", "2027-01-04", "2027-01-16", "2027-01-17", "2027-04-06", "2027-05-01", "2027-05-17", "2027-06-30"]);
    const jan16 = calendarDayOn(dflt, "2027-01-16")!;
    expect(jan16.statutoryHolidays).toEqual(["laurent-desire-kabila"]);
    expect(jan16.observedHolidays).toEqual([{ key: "patrice-emery-lumumba", observes: "2027-01-17" }]);
    expect(jan16.exclusionReasons).toEqual(["weekend", "statutory_holiday", "observed_holiday"]);
    expect(calendarDayOn(dflt, "2027-01-17")!.isoWeekday).toBe(7);
    expect(calendarDayOn(dflt, "2027-01-17")!.statutoryHolidays).toEqual(["patrice-emery-lumumba"]);
  });

  it("applies the four inclusive vacations separately from holidays", () => {
    const vac = (d: string) => calendarDayOn(dflt, d)!.vacation;
    expect([vac("2026-11-04"), vac("2026-11-05"), vac("2026-11-07"), vac("2026-11-08")]).toEqual([null, "detente-t1", "detente-t1", null]);
    expect([vac("2026-12-22"), vac("2026-12-23"), vac("2027-01-09"), vac("2027-01-10")]).toEqual([null, "vacances-t1", "vacances-t1", null]);
    expect([vac("2027-02-17"), vac("2027-02-18"), vac("2027-02-20"), vac("2027-02-21")]).toEqual([null, "detente-t2", "detente-t2", null]);
    expect([vac("2027-03-21"), vac("2027-03-22"), vac("2027-04-03"), vac("2027-04-04")]).toEqual([null, "vacances-t2", "vacances-t2", null]);
    expect(dflt.days.filter((d) => d.vacation !== null)).toHaveLength(3 + 18 + 3 + 13);
    // A vacation weekday is recommended by default and excluded only by the optional policy; a holiday inside a vacation is always excluded.
    expect(calendarDayOn(dflt, "2026-11-05")).toMatchObject({ eligible: true, duringVacation: true, exclusionReasons: [] });
    expect(calendarDayOn(optional, "2026-11-05")).toMatchObject({ eligible: false, exclusionReasons: ["vacation"] });
    expect(calendarDayOn(dflt, "2026-12-25")).toMatchObject({ eligible: false, vacation: "vacances-t1", exclusionReasons: ["statutory_holiday"] });
  });

  it("matches EVERY row of the CSV under both policies, including overlaps", () => {
    expect(rows).toHaveLength(305);
    expect(rows.filter((r) => r.eligibleDefault)).toHaveLength(213);
    expect(rows.filter((r) => r.eligibleExcludingVacation)).toHaveLength(189);
    // The table itself contains the overlaps the comparison must reproduce.
    expect(rows.find((r) => r.date === "2026-12-25")).toMatchObject({ statutoryHoliday: "noel", vacation: "vacances-t1", optionalReasons: "statutory_holiday|vacation" });
    expect(rows.find((r) => r.date === "2027-01-16")).toMatchObject({ statutoryHoliday: "laurent-desire-kabila", observedHoliday: "patrice-emery-lumumba" });
    expect(compareWithCalendarTable(dflt, optional, rows)).toEqual([]);
    // The comparison is sensitive: one moved vacation boundary is reported.
    const moved = expandCalendar({ ...F.calendar, vacations: F.calendar.vacations.map((v) => (v.key === "detente-t1" ? { ...v, end: "2026-11-06" } : v)) });
    expect(compareWithCalendarTable(moved, optional, rows)).toContain("2026-11-07:preschool_vacation:!=detente-t1");
  });

  it("offers 22 eligible September dates and a 22 x 3 grade slot grid", () => {
    const sept = eligibleDates(dflt, "2026-09");
    expect(sept).toHaveLength(22);
    const grid = buildSlotGrid(dflt, ["PS", "MS", "GS"], { month: "2026-09" });
    expect(grid).toHaveLength(66);
    expect(new Set(grid.map((s) => s.key)).size).toBe(66);
    for (const d of sept) expect(grid.filter((s) => s.date === d).map((s) => s.grade)).toEqual(["PS", "MS", "GS"]);
    expect(buildSlotGrid(optional, ["PS", "MS", "GS"], { month: "2026-09" })).toHaveLength(66);
  });

  it("supports optional vacation exclusion and dated exceptions without overwriting holiday provenance", () => {
    const overrides = (vacationPolicy: "recommend" | "exclude", exceptions: { date: string; action: "include" | "exclude"; noteFr: string }[], version = F.calendar.version) =>
      calendarOverrides.parse({ schema: "teka-v2-calendar-overrides/1", calendar: { id: F.calendar.id, version }, vacationPolicy, exceptions });
    const cal = expandCalendar(
      F.calendar,
      overrides("exclude", [
        { date: "2026-09-02", action: "exclude", noteFr: "Visite médicale" },
        { date: "2026-09-05", action: "include", noteFr: "Samedi de rattrapage" },
        { date: "2026-11-06", action: "include", noteFr: "Séance pendant la détente" },
        { date: "2027-01-16", action: "exclude", noteFr: "Déjà férié" },
      ]),
    );
    expect(calendarDayOn(cal, "2026-09-02")).toMatchObject({ eligible: false, exclusionReasons: ["exception"] });
    expect(calendarDayOn(cal, "2026-09-05")).toMatchObject({ eligible: true, exclusionReasons: [] });
    expect(calendarDayOn(cal, "2026-11-06")).toMatchObject({ eligible: true, vacation: "detente-t1", duringVacation: true });
    expect(calendarDayOn(cal, "2027-01-16")).toMatchObject({
      eligible: false,
      statutoryHolidays: ["laurent-desire-kabila"],
      observedHolidays: [{ key: "patrice-emery-lumumba", observes: "2027-01-17" }],
      exclusionReasons: ["weekend", "statutory_holiday", "observed_holiday", "exception"],
    });
    // Holidays are always excluded: an include exception on a holiday is refused.
    const onHoliday = overrides("recommend", [{ date: "2026-12-25", action: "include", noteFr: "Essai" }]);
    expect(overridesIssues(F.calendar, onHoliday)).toEqual(["exception_cannot_include_holiday:2026-12-25"]);
    expect(() => expandCalendar(F.calendar, onHoliday)).toThrow(CalendarError);
    expect(overridesIssues(F.calendar, overrides("recommend", [], 2))).toEqual(["calendar_ref_mismatch"]);
    expect(overridesIssues(F.calendar, overrides("recommend", [{ date: "2027-08-02", action: "exclude", noteFr: "Hors année" }]))).toEqual(["exception_outside_range:2027-08-02"]);
    expect(failures(calendarOverrides, { ...onHoliday, exceptions: [onHoliday.exceptions[0], onHoliday.exceptions[0]] })).toContain("duplicate_exception:2026-12-25");
  });

  it("is generic over years, weekday sets and policies", () => {
    const generic = calendarConfig.parse({
      schema: "teka-v2-calendar/1",
      id: "example-2027-2028",
      version: 1,
      jurisdiction: "CD",
      academicYear: "2027-2028",
      range: { start: "2027-09-06", end: "2027-09-12" },
      eligibleWeekdays: [1, 2, 3, 4],
      defaultVacationPolicy: "exclude",
      jurisdictionTimeZones: ["Africa/Lubumbashi"],
      provenance: { referenceTable: "content/v2/foundations/example.csv", note: "Synthetic test calendar." },
      holidays: [],
      vacations: [{ key: "pause", start: "2027-09-08", end: "2027-09-08" }],
    });
    expect(expandCalendar(generic).days.map((d) => [d.isoWeekday, d.exclusionReasons.join("|")])).toEqual([
      [1, ""],
      [2, ""],
      [3, "vacation"],
      [4, ""],
      [5, "weekday_not_eligible"],
      [6, "weekend"],
      [7, "weekend"],
    ]);
  });

  it("refuses invalid configurations", () => {
    const bad = (patch: Record<string, unknown>) => failures(calendarConfig, { ...F.calendar, ...patch });
    expect(bad({ range: { start: "2026-09-01", end: "2027-02-29" } })).toContain("invalid_civil_date");
    expect(bad({ range: { start: "2026-09-01", end: "2026-08-31" } })).toContain("range_end_before_start");
    expect(bad({ range: { start: "2026-09-01", end: "2027-12-31" } })).toContain("range_too_long");
    expect(bad({ academicYear: "2027-2028" })).toContain("academic_year_mismatch");
    expect(bad({ academicYear: "2026-2028" })).toContain("invalid_academic_year");
    expect(bad({ eligibleWeekdays: [1, 1] })).toContain("duplicate_weekday:1");
    expect(bad({ eligibleWeekdays: [0] }).length).toBeGreaterThan(0);
    expect(bad({ eligibleWeekdays: [8] }).length).toBeGreaterThan(0);
    expect(bad({ holidays: [{ kind: "statutory", date: "2027-08-01", key: "parents" }] })).toContain("holiday_outside_range");
    expect(bad({ holidays: [{ kind: "observed", date: "2027-01-16", key: "patrice-emery-lumumba", observes: "2027-01-17" }] })).toContain("observed_without_statutory");
    expect(bad({ vacations: [...F.calendar.vacations, { key: "overlap", start: "2026-11-06", end: "2026-11-10" }] })).toContain("vacations_overlap:detente-t1:overlap");
    expect(bad({ vacations: [{ key: "backwards", start: "2026-11-10", end: "2026-11-06" }] })).toContain("vacation_end_before_start");
    expect(bad({ jurisdictionTimeZones: ["WAT"] })).toContain("invalid_time_zone");
    expect(calendarConfig.safeParse({ ...F.calendar, html: "<b>x</b>" }).success).toBe(false);
  });

  it("does not depend on the host time zone", () => {
    process.env.TZ = "Pacific/Kiritimati";
    const east = expandCalendar(F.calendar);
    process.env.TZ = "America/Adak";
    const west = expandCalendar(F.calendar);
    expect(east).toEqual(dflt);
    expect(west).toEqual(dflt);
  });
});

/* ================================================================== household time zones */

describe("household time zones", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("accepts IANA location zones including Africa/Kinshasa and Africa/Lubumbashi", () => {
    for (const z of ["Africa/Kinshasa", "Africa/Lubumbashi", "Europe/Paris", "Etc/UTC", "America/Argentina/Buenos_Aires"]) {
      expect(isHouseholdTimeZone(z), z).toBe(true);
      expect(householdTimeZone.safeParse(z).success).toBe(true);
    }
  });

  it("refuses abbreviations, offsets, unknown or malformed zones", () => {
    for (const z of ["", "WAT", "UTC", "+01:00", "UTC+1", "Africa/Nowhere", "africa/kinshasa", "Africa/../etc", "Africa/Kinshasa ", "Mars/Olympus"]) {
      expect(isHouseholdTimeZone(z), JSON.stringify(z)).toBe(false);
    }
    expect(() => civilDateInTimeZone(0, "WAT")).toThrow(RangeError);
  });

  it("computes the household civil date in its own zone, whatever the host zone", () => {
    const at = Date.UTC(2026, 11, 31, 22, 30); // 2026-12-31T22:30Z
    for (const host of ["America/Adak", "Pacific/Kiritimati", "Asia/Tokyo"]) {
      process.env.TZ = host;
      expect(civilDateInTimeZone(at, "Africa/Kinshasa")).toBe("2026-12-31"); // UTC+1
      expect(civilDateInTimeZone(at, "Africa/Lubumbashi")).toBe("2027-01-01"); // UTC+2
    }
  });

  it("decides eligibility on the household's date: Sunday night in Kinshasa is Monday in Lubumbashi", () => {
    const cal = expandCalendar(F.calendar);
    const at = Date.UTC(2026, 8, 6, 22, 30); // 2026-09-06T22:30Z
    expect(calendarDayAt(cal, at, "Africa/Kinshasa")).toMatchObject({ date: "2026-09-06", eligible: false, exclusionReasons: ["weekend"] });
    expect(calendarDayAt(cal, at, "Africa/Lubumbashi")).toMatchObject({ date: "2026-09-07", eligible: true });
  });
});

/* ================================================================== plain text */

describe("plain-text rule of UI strings", () => {
  it("allows ordinary French typography", () => {
    expect(safeTextIssue("Écoute : quel animal fait « meuh » ?")).toBeNull();
    expect(safeTextIssue("L'enfant montre le chat, puis le chien.")).toBeNull();
    expect(safeTextIssue("Ligne un\nLigne deux", { multiline: true })).toBeNull();
  });

  it.each<[string, string]>([
    ["<b>Choisis</b>", "markup"],
    ["<script>alert(1)</script>", "markup"],
    ["Voir <!-- x -->", "markup"],
    ["&lt;b&gt;", "markup"],
    ["javascript:alert(1)", "url"],
    ["Voir https://exemple.org/page", "url"],
    ["Voir www.exemple.org", "url"],
    ["data:text/html;base64,AAAA", "url"],
    ["Bonjour {{nom}}", "template_syntax"],
    ["Bonjour ${nom}", "template_syntax"],
    ["Choisis​", "control_character"],
    ["Ligne un\nLigne deux", "control_character"],
    [" Choisis", "edge_whitespace"],
    ["", "empty"],
    ["école", "not_nfc"],
  ])("refuses %j (%s)", (text, issue) => {
    expect(safeTextIssue(text)).toBe(issue);
  });
});

/* ================================================================== media */

const RELEASE = "fr-cycle1-2026-2027";
const sha = (c: string) => c.repeat(64);
const rights = { basis: "owner_created", holder: "Teka Edu (test)", licence: "Usage interne de test", attributionFr: null };
const approvedLineage = (digest: string) => [{ version: 1, sha256: digest, status: "approved", role: "owner", decidedOn: "2026-11-20", note: null }];
const illustration = (id: string, c: string, grades: string[] = ["PS"], status = "approved") => ({
  schema: "teka-v2-media/1",
  kind: "illustration",
  mediaId: id,
  version: 1,
  sha256: sha(c),
  path: `media/v2/illustrations/${sha(c)}.webp`,
  bytes: 48_000,
  mime: "image/webp",
  widthPx: 800,
  heightPx: 600,
  altFr: `Illustration de test ${id}`,
  scope: { releaseId: RELEASE, grades },
  rights,
  supersedes: null,
  review: { status, lineage: approvedLineage(sha(c)).map((e) => ({ ...e, status, role: status === "approved" ? "owner" : "editor" })) },
});
const audio = (id: string, c: string, transcriptFr: string) => ({
  schema: "teka-v2-media/1",
  kind: "audio",
  mediaId: id,
  version: 1,
  sha256: sha(c),
  path: `media/v2/audio/${sha(c)}.ogg`,
  bytes: 30_000,
  mime: "audio/ogg",
  language: "fr",
  durationMs: 2400,
  transcriptFr,
  scope: { releaseId: RELEASE, grades: ["PS"] },
  rights,
  supersedes: null,
  review: { status: "approved", lineage: approvedLineage(sha(c)) },
});

const RAW_MEDIA = {
  promptChat: audio("MED2-PROMPT-CHAT", "1", "Montre-moi le chat."),
  chat: illustration("MED2-CHAT", "2"),
  chien: illustration("MED2-CHIEN", "3"),
  vache: illustration("MED2-VACHE", "4"),
  promptRouge: audio("MED2-PROMPT-ROUGE", "5", "Montre-moi la balle rouge."),
  balleRouge: illustration("MED2-BALLE-ROUGE", "6"),
  balleBleue: illustration("MED2-BALLE-BLEUE", "7"),
  msOnly: illustration("MED2-MS-ONLY", "8", ["MS"]),
  rejected: illustration("MED2-REJETEE", "9", ["PS"], "rejected"),
  inReview: illustration("MED2-EN-REVUE", "a", ["PS"], "in_review"),
};
const MEDIA: MediaMetadata[] = Object.values(RAW_MEDIA).map((m) => mediaMetadata.parse(m));
const ref = (m: { mediaId: string; version: number; sha256: string }) => ({ mediaId: m.mediaId, version: m.version, sha256: m.sha256 });

describe("media metadata", () => {
  it("accepts illustrations with French alt text and dimensions, and French audio with a transcript", () => {
    expect(MEDIA).toHaveLength(10);
    expect(MEDIA.find((m) => m.mediaId === "MED2-PROMPT-CHAT")).toMatchObject({ kind: "audio", language: "fr", transcriptFr: "Montre-moi le chat." });
  });

  it("accepts a second immutable version that supersedes the first, with its lineage", () => {
    const v2 = {
      ...RAW_MEDIA.chat,
      version: 2,
      sha256: sha("b"),
      path: `media/v2/illustrations/${sha("b")}.webp`,
      supersedes: { version: 1, sha256: sha("2") },
      review: {
        status: "approved",
        lineage: [
          { version: 1, sha256: sha("2"), status: "approved", role: "owner", decidedOn: "2026-11-20", note: null },
          { version: 2, sha256: sha("b"), status: "in_review", role: "editor", decidedOn: "2026-11-25", note: "Couleurs corrigées" },
          { version: 2, sha256: sha("b"), status: "approved", role: "educator", decidedOn: "2026-11-26", note: null },
        ],
      },
    };
    expect(mediaMetadata.safeParse(v2).success).toBe(true);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["empty alt text", { altFr: "" }, "unsafe_text:empty"],
    ["HTML alt text", { altFr: '<img src=x onerror="alert(1)">' }, "unsafe_text:markup"],
    ["URL alt text", { altFr: "Voir https://cdn.exemple.org" }, "unsafe_text:url"],
    ["absolute path", { path: "/etc/passwd" }, "uncontrolled_media_path"],
    ["external URL path", { path: `https://cdn.exemple.org/${sha("2")}.webp` }, "uncontrolled_media_path"],
    ["traversal path", { path: "media/v2/illustrations/../secret.webp" }, "uncontrolled_media_path"],
    ["digest differs from path", { path: `media/v2/illustrations/${sha("f")}.webp` }, "path_digest_mismatch"],
    ["audio directory for an illustration", { path: `media/v2/audio/${sha("2")}.webp` }, "path_kind_mismatch"],
    ["png mime with webp extension", { mime: "image/png" }, "path_mime_mismatch"],
    ["too large", { bytes: 3 * 1024 * 1024 }, "too_large"],
    ["version 1 that supersedes", { supersedes: { version: 1, sha256: sha("0") } }, "first_version_supersedes"],
    ["version 2 without supersedes", { version: 2 }, "missing_supersedes"],
    ["lineage not ending at the current status", { review: { status: "in_review", lineage: approvedLineage(sha("2")) } }, "lineage_does_not_end_at_current"],
    ["lineage digest mismatch", { review: { status: "approved", lineage: approvedLineage(sha("0")) } }, "lineage_digest_mismatch"],
    ["approval by an author", { review: { status: "approved", lineage: approvedLineage(sha("2")).map((e) => ({ ...e, role: "author" })) } }, "approval_requires_owner_or_educator"],
  ])("refuses an illustration with %s", (_label, patch, message) => {
    expect(failures(mediaMetadata, { ...RAW_MEDIA.chat, ...patch })).toContain(message);
  });

  it("refuses out-of-range dimensions, non-French or untranscribed audio and unknown fields", () => {
    expect(mediaMetadata.safeParse({ ...RAW_MEDIA.chat, widthPx: 0 }).success).toBe(false);
    expect(mediaMetadata.safeParse({ ...RAW_MEDIA.chat, heightPx: 10_000 }).success).toBe(false);
    expect(mediaMetadata.safeParse({ ...RAW_MEDIA.promptChat, language: "en" }).success).toBe(false);
    const { transcriptFr: _omit, ...untranscribed } = RAW_MEDIA.promptChat;
    expect(mediaMetadata.safeParse(untranscribed).success).toBe(false);
    expect(failures(mediaMetadata, { ...RAW_MEDIA.promptChat, transcriptFr: "Écoute <script>x</script>" })).toContain("unsafe_text:markup");
    expect(mediaMetadata.safeParse({ ...RAW_MEDIA.chat, url: "https://cdn.exemple.org/x.webp" }).success).toBe(false);
    // An empty lineage is an issue, never an exception from a refinement.
    expect(mediaMetadata.safeParse({ ...RAW_MEDIA.chat, review: { status: "approved", lineage: [] } }).success).toBe(false);
  });
});

/* ================================================================== templates and lessons */

const listenParams = (prompt: typeof RAW_MEDIA.promptChat, choices: [string, { mediaId: string; version: number; sha256: string }][], correctIndex = 0) => ({
  promptFr: prompt.transcriptFr,
  promptAudio: ref(prompt),
  choices: choices.map(([labelFr, m]) => ({ labelFr, illustration: ref(m) })),
  correctIndex,
});

const RAW_LESSON_A = {
  schema: "teka-v2-lesson/1",
  lessonId: "LSN2-PS-0001",
  version: 1,
  releaseId: RELEASE,
  grade: "PS",
  contentOrigin: "test_fixture",
  titleFr: "Le chat, le chien et la vache",
  objectiveIds: ["LAN.VOC.PS.01"],
  activities: [
    {
      index: 1,
      template: "listen_and_choose@1",
      objectiveIds: ["LAN.VOC.PS.01"],
      params: listenParams(RAW_MEDIA.promptChat, [
        ["le chat", RAW_MEDIA.chat],
        ["le chien", RAW_MEDIA.chien],
        ["la vache", RAW_MEDIA.vache],
      ]),
    },
  ],
  review: { status: "draft", note: null },
};

const RAW_LESSON_B = {
  ...RAW_LESSON_A,
  lessonId: "LSN2-PS-0002",
  titleFr: "Les couleurs de la balle",
  objectiveIds: ["LAN.VOC.PS.02", "LAN.VOC.PS.03", "LAN.LET.PS.01"],
  activities: [
    {
      index: 1,
      template: "listen_and_choose@1",
      objectiveIds: ["LAN.VOC.PS.02"],
      params: listenParams(
        RAW_MEDIA.promptRouge,
        [
          ["la balle bleue", RAW_MEDIA.balleBleue],
          ["la balle rouge", RAW_MEDIA.balleRouge],
        ],
        1,
      ),
    },
    {
      index: 2,
      template: "guided_practice@1",
      objectiveIds: ["LAN.LET.PS.01"],
      params: { modelFr: "L'adulte montre la première lettre du prénom.", steps: ["Regarder la lettre.", "La tracer du doigt dans l'air."], adultPromptFr: "Où est ta lettre ?", illustration: null },
    },
    {
      index: 3,
      template: "offscreen_observation@1",
      objectiveIds: ["LAN.VOC.PS.03"],
      params: { situationFr: "Pendant le jeu libre, avec de vrais objets.", watchForFr: ["L'enfant réutilise « rouge » ou « bleu »."], safetyFr: "Petits objets hors de portée." },
    },
  ],
};

const LESSON_A = lessonPlan.parse(RAW_LESSON_A);
const LESSON_B = lessonPlan.parse(RAW_LESSON_B);
const CTX = { release: F.release, grades: F.grades, objectives: byId, media: MEDIA };

describe("typed template registry", () => {
  it("registers versioned built-in templates with typed params", () => {
    expect(TEMPLATE_IDS.length).toBeGreaterThanOrEqual(2);
    expect(TEMPLATE_IDS).toEqual(expect.arrayContaining(["listen_and_choose@1", "guided_practice@1", "offscreen_observation@1"]));
    for (const id of TEMPLATE_IDS) expect(id).toBe(`${TEMPLATE_REGISTRY[id].key}@${TEMPLATE_REGISTRY[id].version}`);
    expect(TEMPLATE_REGISTRY["listen_and_choose@1"].evidenceModes).toEqual(["O"]);
    expect(TEMPLATE_REGISTRY["offscreen_observation@1"].evidenceModes).toEqual(["X"]);
    expect(templateParamsIssues("listen_and_choose@1", RAW_LESSON_A.activities[0]!.params)).toEqual([]);
    expect(templateParamsIssues("quiz@1", {})).toEqual(["unknown_template:quiz@1"]);
  });

  it("refuses raw HTML, scripts, URLs, unknown fields and inconsistent answers in params", () => {
    const p = RAW_LESSON_A.activities[0]!.params;
    const issues = (params: unknown) => templateParamsIssues("listen_and_choose@1", params).join();
    expect(issues({ ...p, promptFr: "<b>Montre</b> le chat" })).toContain("unsafe_text:markup");
    expect(issues({ ...p, promptFr: "<script>fetch('x')</script>" })).toContain("unsafe_text:markup");
    expect(issues({ ...p, promptFr: "javascript:alert(1)" })).toContain("unsafe_text:url");
    expect(issues({ ...p, promptFr: "Voir https://exemple.org" })).toContain("unsafe_text:url");
    expect(issues({ ...p, html: "<p>x</p>" })).not.toBe("");
    expect(issues({ ...p, correctIndex: 3 })).toContain("correct_index_out_of_range");
    expect(issues({ ...p, choices: [p.choices[0], p.choices[0]] })).toContain("duplicate_choice_media");
    expect(issues({ ...p, choices: [p.choices[0]] })).not.toBe("");
  });
});

describe("reusable lesson plans", () => {
  it("validates two distinct lessons that reuse the same template", () => {
    expect(lessonPlanIssues(LESSON_A, CTX)).toEqual([]);
    expect(lessonPlanIssues(LESSON_B, CTX)).toEqual([]);
    expect(templateUsage([LESSON_A, LESSON_B]).get("listen_and_choose@1")).toEqual(["LSN2-PS-0001", "LSN2-PS-0002"]);
  });

  it("is dateless: a plan carries no date and refuses one", () => {
    expect(Object.keys(LESSON_A)).not.toContain("date");
    expect(lessonPlan.safeParse({ ...RAW_LESSON_A, date: "2026-09-01" }).success).toBe(false);
  });

  it("keeps objective references inside the plan's release and grade", () => {
    const withObjective = (id: string) => lessonPlan.parse({ ...RAW_LESSON_A, objectiveIds: [id], activities: [{ ...RAW_LESSON_A.activities[0]!, objectiveIds: [id] }] });
    expect(lessonPlanIssues(withObjective("LAN.VOC.MS.01"), CTX)).toContain("objective_other_grade:LAN.VOC.MS.01");
    expect(lessonPlanIssues(withObjective("LAN.VOC.PS.09"), CTX)).toContain("unknown_objective:LAN.VOC.PS.09");
    const foreign = new Map(byId).set("LAN.VOC.PS.01", { ...obj("LAN.VOC.PS.01"), releaseId: "fr-cycle1-2027-2028" });
    expect(lessonPlanIssues(LESSON_A, { ...CTX, objectives: foreign })).toContain("objective_other_release:LAN.VOC.PS.01");
    expect(lessonPlanIssues(lessonPlan.parse({ ...RAW_LESSON_A, releaseId: "fr-cycle1-2027-2028" }), CTX)).toContain("release_mismatch");
  });

  it("refuses a template that cannot serve the objective's evidence mode", () => {
    const xWithListen = lessonPlan.parse({ ...RAW_LESSON_A, objectiveIds: ["LAN.VOC.PS.03"], activities: [{ ...RAW_LESSON_A.activities[0]!, objectiveIds: ["LAN.VOC.PS.03"] }] });
    expect(lessonPlanIssues(xWithListen, CTX)).toContain("template_cannot_serve_evidence:1:LAN.VOC.PS.03:X");
  });

  it("resolves media by pinned version and digest, kind, release/grade scope and review state", () => {
    const withChoices = (choices: [string, { mediaId: string; version: number; sha256: string }][], extra: Record<string, unknown> = {}) =>
      lessonPlan.parse({ ...RAW_LESSON_A, ...extra, activities: [{ ...RAW_LESSON_A.activities[0]!, params: listenParams(RAW_MEDIA.promptChat, choices) }] });
    const issues = (l: LessonPlan) => lessonPlanIssues(l, CTX).join();
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["inconnu", { mediaId: "MED2-ABSENT", version: 1, sha256: sha("c") }]]))).toContain("unknown_media:1:choice_1:MED2-ABSENT@1");
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["faux", { ...ref(RAW_MEDIA.chien), sha256: sha("d") }]]))).toContain("media_digest_mismatch");
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["audio", RAW_MEDIA.promptRouge]]))).toContain("media_kind_mismatch");
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["moyenne", RAW_MEDIA.msOnly]]))).toContain("media_other_grade");
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["rejetée", RAW_MEDIA.rejected]]))).toContain("media_not_usable");
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["en revue", RAW_MEDIA.inReview]]))).toBe("");
    expect(issues(withChoices([["le chat", RAW_MEDIA.chat], ["en revue", RAW_MEDIA.inReview]], { contentOrigin: "canonical" }))).toContain("media_not_approved");
  });

  it("refuses unsafe or inconsistent plans at the contract level", () => {
    const bad = (patch: Record<string, unknown>) => failures(lessonPlan, { ...RAW_LESSON_A, ...patch });
    expect(bad({ titleFr: "<script>alert(1)</script>" })).toContain("unsafe_text:markup");
    expect(bad({ lessonId: "LSN2-MS-0001" })).toContain("lesson_id_grade_mismatch");
    expect(bad({ objectiveIds: ["LAN.VOC.PS.01", "LAN.VOC.PS.02"] })).toContain("objective_not_served:LAN.VOC.PS.02");
    expect(bad({ activities: [{ ...RAW_LESSON_A.activities[0]!, objectiveIds: ["LAN.VOC.PS.02"] }] })).toContain("objective_not_in_lesson:LAN.VOC.PS.02");
    expect(bad({ activities: [{ ...RAW_LESSON_A.activities[0]!, index: 2 }] })).toContain("activity_index_not_sequential");
    expect(lessonPlan.safeParse({ ...RAW_LESSON_A, activities: [{ ...RAW_LESSON_A.activities[0]!, template: "quiz@1" }] }).success).toBe(false);
    expect(lessonPlan.safeParse({ ...RAW_LESSON_A, activities: [{ ...RAW_LESSON_A.activities[0]!, html: "<div onclick=x>" }] }).success).toBe(false);
    expect(lessonPlan.safeParse({ ...RAW_LESSON_A, scriptUrl: "https://exemple.org/x.js" }).success).toBe(false);
  });
});

/* ================================================================== schedules */

describe("date-specific schedules over reusable plans", () => {
  const dflt = expandCalendar(F.calendar);
  const sept = eligibleDates(dflt, "2026-09");
  const schedule = (assignments: { date: string; slot: number; lesson: { lessonId: string; version: number } }[], extra: Record<string, unknown> = {}) =>
    learningSchedule.parse({
      schema: "teka-v2-schedule/1",
      scheduleId: "test-ps-september",
      calendar: { id: F.calendar.id, version: F.calendar.version },
      vacationPolicy: "recommend",
      timeZone: "Africa/Lubumbashi",
      releaseId: RELEASE,
      grade: "PS",
      slotsPerDay: 1,
      assignments,
      ...extra,
    });
  const at = (date: string, lesson: LessonPlan = LESSON_A) => ({ date, slot: 1, lesson: { lessonId: lesson.lessonId, version: lesson.version } });
  const ctx = { calendar: dflt, lessons: [LESSON_A, LESSON_B] };

  it("binds 22 September dates to two reusable plans", () => {
    const s = schedule(sept.map((d, i) => at(d, i % 2 === 0 ? LESSON_A : LESSON_B)));
    expect(s.assignments).toHaveLength(22);
    expect(scheduleIssues(s, ctx)).toEqual([]);
    expect(new Set(s.assignments.map((a) => a.lesson.lessonId))).toEqual(new Set(["LSN2-PS-0001", "LSN2-PS-0002"]));
  });

  it("refuses ineligible or foreign dates, mismatched calendars and foreign plans", () => {
    expect(scheduleIssues(schedule([at("2026-09-05")]), ctx)).toEqual(["date_not_eligible:2026-09-05#1:weekend"]);
    expect(scheduleIssues(schedule([at("2026-12-25")]), ctx)).toEqual(["date_not_eligible:2026-12-25#1:statutory_holiday"]);
    expect(scheduleIssues(schedule([at("2027-08-02")]), ctx)).toEqual(["date_outside_calendar:2027-08-02#1"]);
    expect(scheduleIssues(schedule([at("2026-11-05")]), ctx)).toEqual([]);
    expect(scheduleIssues(schedule([at("2026-11-05")], { vacationPolicy: "exclude" }), { ...ctx, calendar: expandCalendar(F.calendar, calendarOverrides.parse({ schema: "teka-v2-calendar-overrides/1", calendar: { id: F.calendar.id, version: 1 }, vacationPolicy: "exclude", exceptions: [] })) })).toEqual(["date_not_eligible:2026-11-05#1:vacation"]);
    expect(scheduleIssues(schedule([at("2026-09-01")], { vacationPolicy: "exclude" }), ctx)).toEqual(["vacation_policy_mismatch"]);
    expect(scheduleIssues(schedule([at("2026-09-01")], { calendar: { id: F.calendar.id, version: 2 } }), ctx)).toEqual(["calendar_ref_mismatch"]);
    expect(scheduleIssues(schedule([{ ...at("2026-09-01"), lesson: { lessonId: "LSN2-PS-0001", version: 9 } }]), ctx)).toEqual(["unknown_lesson:2026-09-01#1:LSN2-PS-0001@9"]);
    const ms = lessonPlan.parse({ ...RAW_LESSON_A, lessonId: "LSN2-MS-0001", grade: "MS", objectiveIds: ["LAN.VOC.MS.01"], activities: [{ ...RAW_LESSON_A.activities[0]!, objectiveIds: ["LAN.VOC.MS.01"] }] });
    expect(scheduleIssues(schedule([at("2026-09-01", ms)]), { ...ctx, lessons: [ms] })).toEqual(["lesson_other_grade:2026-09-01#1"]);
  });

  it("refuses duplicate, out-of-range or unordered slots and an invalid household zone", () => {
    const raw = (assignments: unknown[], extra: Record<string, unknown> = {}) => ({ schema: "teka-v2-schedule/1", scheduleId: "x", calendar: { id: F.calendar.id, version: 1 }, vacationPolicy: "recommend", timeZone: "Africa/Kinshasa", releaseId: RELEASE, grade: "PS", slotsPerDay: 1, assignments, ...extra });
    expect(failures(learningSchedule, raw([at("2026-09-01"), at("2026-09-01")]))).toContain("duplicate_slot:2026-09-01#1");
    expect(failures(learningSchedule, raw([{ ...at("2026-09-01"), slot: 2 }]))).toContain("slot_out_of_range");
    expect(failures(learningSchedule, raw([at("2026-09-02"), at("2026-09-01")]))).toContain("assignments_not_ordered");
    expect(failures(learningSchedule, raw([], { timeZone: "WAT" }))).toContain("invalid_time_zone");
  });
});
