/**
 * Owner decisions 2026-12-07 (TEKA-V2-P06C UI items):
 *   (a) vacation learning days (calendar policy "recommend") are OPTIONAL: the family pages label them « Jour de
 *       vacances : activité facultative » and no text implies an obligation, lateness or a catch-up;
 *   (b) lessons that share a title (« Les couleurs du marché », September and December PS) are distinguished in the
 *       library by their date, without any change to lesson content.
 * Pure: the packaged DRC 2026-2027 calendar, the transport contract and the French copy. No database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FAMILY_COPY, libraryCardDateNameFr, libraryCardNameFr, libraryDateFr, pilotShortDayFr } from "@/components/v2/pilot-family/copy";
import { expandCalendar, isVacationLearningDay } from "@/server/v2/planning/calendar";
import { calendarConfig } from "@/shared/contracts/v2/calendar";
import { pilotPlanWire } from "@/shared/contracts/v2/pilot-transport";

const ROOT = process.cwd();
const config = calendarConfig.parse(JSON.parse(readFileSync(path.join(ROOT, "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8")));
const cal = expandCalendar(config);
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

describe("vacation learning days (calendar policy « recommend »)", () => {
  it("are exactly the eligible weekdays inside a vacation: Nov 5-6, Dec 23-31 (not Christmas), Jan 5-8", () => {
    expect(cal.vacationPolicy).toBe("recommend");
    const vacation = cal.days.filter((d) => d.date >= "2026-09-01" && d.date <= "2027-01-31" && isVacationLearningDay(cal, d.date)).map((d) => d.date);
    expect(vacation).toEqual([
      "2026-11-05",
      "2026-11-06",
      "2026-12-23",
      "2026-12-24",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-05",
      "2027-01-06",
      "2027-01-07",
      "2027-01-08",
    ]);
  });

  it("is false for ordinary school days, holidays, weekends and dates outside the calendar", () => {
    for (const d of ["2026-09-09", "2026-11-04", "2026-11-09", "2026-12-22", "2026-12-25", "2027-01-01", "2027-01-04", "2026-11-07", "2027-01-11", "2031-01-01", "not-a-date"]) {
      expect(isVacationLearningDay(cal, d)).toBe(false);
    }
  });
});

describe("transport: plan.duringVacation", () => {
  const plan = { lessonVersionId: "11111111-1111-4111-8111-111111111111", slot: 1, gradeCode: "PS", date: "2026-12-23", titleFr: "Un titre", summaryFr: "Un résumé.", activityCount: 3, run: null };

  it("is carried when sent and defaults to false (an older answer never shows a vacation label)", () => {
    expect(pilotPlanWire.parse({ ...plan, duringVacation: true }).duringVacation).toBe(true);
    expect(pilotPlanWire.parse(plan).duringVacation).toBe(false);
    expect(pilotPlanWire.safeParse({ ...plan, duringVacation: "yes" }).success).toBe(false);
  });
});

describe("French copy: optional, never late", () => {
  it("labels the day gently and states that nothing is mandatory, late or to be caught up", () => {
    expect(FAMILY_COPY.vacationLabel).toBe("Jour de vacances : activité facultative");
    expect(FAMILY_COPY.vacationNote).toContain("facultatives");
    expect(FAMILY_COPY.vacationNote).toContain("aucun retard");
    expect(FAMILY_COPY.greetingVacation("Ama")).toContain("Si tu en as envie");
    expect(FAMILY_COPY.planMeta("Petite section", "mercredi 23 décembre 2026", 3, true)).toBe("Petite section · mercredi 23 décembre 2026 · 3 activités · facultative (vacances)");
    expect(FAMILY_COPY.planMeta("Petite section", "mercredi 9 septembre 2026", 1)).toBe("Petite section · mercredi 9 septembre 2026 · 1 activité");
  });

  it("no family or library text says « en retard », « obligatoire » or asks for a catch-up (except the negating note)", () => {
    const texts = [read("src/components/v2/pilot-family/copy.ts"), read("src/components/v2/pilot-family/PilotFamilyChild.tsx"), read("src/components/v2/pilot-library/PilotLibrary.tsx")]
      .join("\n")
      .replace(FAMILY_COPY.vacationNote, "");
    expect(texts).not.toMatch(/en retard|obligatoire|rattrap/i);
    expect(FAMILY_COPY.vacationNote).toMatch(/rien n’est obligatoire, aucun retard n’est compté et il n’y a rien à rattraper\.$/);
  });

  it("the child home and the parent zone show the label only for vacation plans", () => {
    const page = read("src/components/v2/pilot-family/PilotFamilyChild.tsx");
    expect(page).toContain("const vacation = v.plans.some((p) => p.duringVacation);");
    expect(page).toMatch(/\{vacation \? \(\s*<p className="badge" data-vacation="">\s*\{C\.vacationLabel\}/);
    expect(page).toMatch(/v\.plans\.some\(\(p\) => p\.duringVacation\) \? \(\s*<Notice tone="sage" icon="calendar" role="note">/);
  });
});

describe("library: lessons sharing a title are told apart by their date", () => {
  it("formats a short French date, with the vacation mention on vacation days", () => {
    expect(pilotShortDayFr("2026-09-09")).toBe("9 sept.");
    expect(pilotShortDayFr("2026-12-01")).toBe("1 déc.");
    expect(libraryDateFr({ date: "2026-09-09" })).toBe("9 sept.");
    expect(libraryDateFr({ date: "2026-12-23", duringVacation: true })).toBe("23 déc. · vacances · activité facultative");
    // The accessible name reads the full date (no abbreviation) and the status.
    expect(libraryCardNameFr({ titleFr: "Les couleurs du marché", date: "2026-12-07" }, "Nouveau")).toBe("Les couleurs du marché, lundi 7 décembre 2026, Nouveau");
    expect(libraryCardNameFr({ titleFr: "Au revoir décembre", date: "2026-12-23", duringVacation: true }, "Fini")).toBe("Au revoir décembre, mercredi 23 décembre 2026, jour de vacances\u202f: activité facultative, Fini");
    expect(libraryCardNameFr({ titleFr: "Sans date" }, "Nouveau")).toBe("Sans date, Nouveau");
    expect(libraryDateFr({})).toBe("");
    // Same title, two dates: two different visible lines.
    expect(libraryDateFr({ date: "2026-09-09" })).not.toBe(libraryDateFr({ date: "2026-12-09" }));
  });

  it("the card shows the date line and the server sends date + duringVacation (no content change)", () => {
    const card = read("src/components/v2/pilot-library/PilotLibrary.tsx");
    expect(card).toMatch(/<span className="muted" data-lesson-date=\{e\.date\} aria-hidden="true">\s*\{libraryDateFr\(e\)\}/);
    // TEKA-V2-P07B: no aria-label on the card (axe label-content-name-mismatch); the full date is screen-reader text.
    expect(card).toContain('<span className="sr-only">{libraryCardDateNameFr(e)}</span>');
    expect(card).not.toContain("aria-label={libraryCardNameFr");
    expect(libraryCardDateNameFr({ date: "2026-12-07" })).toBe(", lundi 7 décembre 2026, ");
    expect(libraryCardDateNameFr({ date: "2026-12-23", duringVacation: true })).toBe(", mercredi 23 décembre 2026, jour de vacances\u202f: activité facultative, ");
    const server = read("src/server/v2/pilot/library.ts");
    expect(server).toContain("date: row.assignment_date,");
    expect(server).toContain("duringVacation: scope.vacation(row.assignment_date),");
    expect(server).toContain("titleFr: lesson.content.titleFr,");
  });
});
