/**
 * Phase 3C.4 pure parts of the statistics and history contracts: approved domain labels
 * (verbatim from the accepted source), period and cursor validation before SQL, the
 * effective-as-of rule shared by the UI and the SQL, French labels for every dimension value,
 * and the privacy registration of the new response shapes (named private fields only).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, pageLimit } from "@/server/learning/cursor";
import { isLearningMonth } from "@/server/learning/http";
import { monthEnd } from "@/server/services/statistics";
import { COMPREHENSION_VALUES, CONCEPT_VALUES, EVIDENCE_SCOPES, HELP_VALUES, isEffectiveAsOf, PRODUCTION_VALUES } from "@/shared/contracts/observation";
import { DOMAIN_LABEL_FR, isStatDomain, STAT_DOMAINS, type ChildStats } from "@/shared/contracts/statistics";
import { addMonths, kinshasaDay, plural } from "@/shared/format-fr";
import { COMPREHENSION_LABEL, CONCEPT_LABEL, EVIDENCE_LABEL, HELP_LABEL, legalHolidayFr, PRODUCTION_LABEL, schoolBreakFr } from "@/shared/i18n/learning-fr";
import { privateJsonValues } from "../../scripts/e2e/redaction";

describe("approved domains", () => {
  it("are exactly the accepted source's domains with their verbatim French labels", () => {
    const src = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../docs/pedagogy/competencies.json"), "utf8")) as { domains: Record<string, { fr: string }> };
    expect([...STAT_DOMAINS].sort()).toEqual(Object.keys(src.domains).sort());
    for (const d of STAT_DOMAINS) expect([d, DOMAIN_LABEL_FR[d]]).toEqual([d, src.domains[d]!.fr]);
    expect([isStatDomain("LNG"), isStatDomain("lng"), isStatDomain("XYZ"), isStatDomain("")]).toEqual([true, false, false, false]);
  });
});

describe("periods and pages, validated before any SQL", () => {
  it("months: real months of year 0001-9999 only; month ends are calendar-true (leap years)", () => {
    expect(["2026-10", "2027-02", "0001-01", "9999-12"].map(isLearningMonth)).toEqual([true, true, true, true]);
    expect(["0000-01", "2026-13", "2026-00", "2026-1", "2026-10-01", "x"].map(isLearningMonth)).toEqual([false, false, false, false, false, false]);
    expect([monthEnd("2026-10"), monthEnd("2027-02"), monthEnd("2028-02"), monthEnd("2026-11")]).toEqual(["2026-10-31", "2027-02-28", "2028-02-29", "2026-11-30"]);
    expect([addMonths("2026-12", 1), addMonths("2026-01", -1), addMonths("2026-09", 10)]).toEqual(["2027-01", "2025-12", "2027-07"]);
  });

  it("cursors keep six microsecond digits as text and refuse impossible days and times; limits are 1..max", () => {
    const c = { o: "2026-10-23", r: "2026-10-27T10:00:00.123456Z", i: "5e5e5e5e-0000-4000-8000-000000000002" };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    for (const bad of [
      { ...c, o: "2026-02-30" },
      { ...c, o: "0000-01-01" },
      { ...c, r: "2026-10-27T25:00:00.123456Z" },
      { ...c, r: "2026-10-27T10:00:00.123Z" },
      { ...c, r: "2026-13-27T10:00:00.123456Z" },
      { ...c, i: "not-a-uuid" },
    ])
      expect(decodeCursor(encodeCursor(bad))).toBeNull();
    expect([decodeCursor("%%%"), decodeCursor(Buffer.from("[1,2,3]").toString("base64url"))]).toEqual([null, null]);
    expect([pageLimit(null, 50), pageLimit("1", 50), pageLimit("50", 50), pageLimit("abc", 50), pageLimit("1000", 50)]).toEqual([50, 1, 50, Number.NaN, Number.NaN]);
  });
});

describe("effective as of a day (the rule of the statistics SQL)", () => {
  const rec = (observedOn: string, by: string | null) => ({ observedOn, supersededBy: by ? { supersededByObservationId: "x", observedOn: by, recordedAt: "2026-10-27T10:00:00.000Z" } : null });
  it("before / on the correction day, future-dated and back-dated corrections, records after the day", () => {
    expect(isEffectiveAsOf(rec("2026-10-21", "2026-10-22"), "2026-10-21")).toBe(true); // correction dated later: still effective
    expect(isEffectiveAsOf(rec("2026-10-21", "2026-10-22"), "2026-10-22")).toBe(false); // on the correction day
    expect(isEffectiveAsOf(rec("2026-10-21", "2026-10-19"), "2026-10-21")).toBe(false); // back-dated correction
    expect(isEffectiveAsOf(rec("2026-10-23", null), "2026-10-22")).toBe(false); // observed after the day
    expect(isEffectiveAsOf(rec("2026-10-20", null), "2026-10-22")).toBe(true);
  });
});

describe("French labels", () => {
  it("every dimension value has a label; unobserved is never a value", () => {
    for (const [values, labels] of [
      [CONCEPT_VALUES, CONCEPT_LABEL],
      [COMPREHENSION_VALUES, COMPREHENSION_LABEL],
      [PRODUCTION_VALUES, PRODUCTION_LABEL],
      [HELP_VALUES, HELP_LABEL],
      [EVIDENCE_SCOPES, EVIDENCE_LABEL],
    ] as const)
      for (const v of values) expect((labels as Record<string, string>)[v]?.length ?? 0).toBeGreaterThan(3);
    expect(CONCEPT_LABEL.not_observed).toBe("Non observé");
    expect([schoolBreakFr("RDC school break (Christmas / New Year)"), legalHolidayFr("12-25")]).toEqual(["Vacances scolaires : Noël et Nouvel An", "Jour férié en RDC (25/12)"]);
    expect([plural(0, "séance", "séances"), plural(1, "séance", "séances"), plural(3, "séance", "séances")]).toEqual(["0 séance", "1 séance", "3 séances"]);
    expect(kinshasaDay("2026-10-22T23:30:00.000Z")).toBe("2026-10-23");
  });
});

describe("privacy registration of the statistics DTO", () => {
  it("registers child, session and observation ids by name; competency, curriculum and lesson revision ids stay public", () => {
    const ids = { child: "c1c1c1c1-0000-4000-8000-000000000001", session: "5e5e5e5e-0000-4000-8000-000000000002", obs: "0b0b0b0b-0000-4000-8000-000000000003", rev: "1e551e55-0000-4000-8000-000000000006" };
    const exposure = { date: "2026-10-21", sessionId: ids.session, activityIndex: 1, lessonRevisionId: ids.rev, lessonActivityIndex: 2, lessonDate: "2026-10-13", catchUp: true };
    const ref = { competencyId: "TK-PS-MTH-QTY-03", curriculumRevisionId: "TK-CUR-2026-2027-r1", level: "PS" as const, domain: "MTH", objectiveFr: "Objectif" };
    const s: ChildStats = {
      childId: ids.child,
      today: "2026-10-23",
      timeZone: "Africa/Kinshasa",
      period: { from: null, to: null, month: null, asOf: "2026-10-23", domain: null },
      sessions: { domainApplies: false, learningDays: { count: 1, dates: ["2026-10-21"] }, completedSessions: 0, openSessions: 1, endedPartialSessions: 0, activitiesDone: 1, declaredTime: { minutes: null, sessionsWithTime: 0, sessionsClosed: 0 }, months: [] },
      competencies: { domainApplies: false, introduced: [{ ...ref, firstDate: "2026-10-21", firstExposure: exposure }], revisited: [{ ...ref, firstDate: "2026-10-13", revisitDates: ["2026-10-21"], exposures: [exposure] }], workedCount: 1 },
      observations: {
        domainApplies: false,
        asOf: "2026-10-23",
        byCompetency: [{ ...ref, effectiveCount: 1, concept: { value: "developing", observedOn: "2026-10-22", recordedAt: "2026-10-27T10:00:00.000Z", observationId: ids.obs, observedCount: 1 }, comprehension: null, production: null }],
        help: { independent: 0, prompted: 1, modelled: 0 },
      },
      observationRecords: { domainApplies: false, totalInPeriod: 1, effectiveInPeriod: 1, replacedInPeriod: 0 },
    };
    const got = new Set(privateJsonValues(s));
    expect([got.has(ids.child), got.has(ids.session), got.has(ids.obs)]).toEqual([true, true, true]);
    expect([got.has(ids.rev), got.has("TK-PS-MTH-QTY-03"), got.has("TK-CUR-2026-2027-r1")]).toEqual([false, false, false]);
  });
});
