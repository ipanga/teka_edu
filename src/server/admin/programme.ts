/**
 * TEKA-V2-P07C Superadmin « Programme et calendrier » and « Préparation de la publication »: pure computations over
 * the reference rows the console's SQL functions return (calendar versions, lesson inventory). No database access.
 */
import { calendarConfig } from "@/shared/contracts/v2/calendar";
import { expandCalendar, summarizeCalendar } from "../v2/planning/calendar";
import type { CalendarVersionRow, LessonInventoryRow } from "./service";

export const GRADES = [
  ["PS", "Petite section"],
  ["MS", "Moyenne section"],
  ["GS", "Grande section"],
] as const;

export type CalendarView = {
  profileId: string;
  versionNo: number;
  academicYearId: string;
  effectiveFrom: string;
  releaseStatus: string;
  settingsSha256: string;
  valid: boolean;
  eligible: number;
  eligibleDuringVacation: number;
  holidays: number;
  eligibleByMonth: Record<string, number>;
};

export function calendarViews(rows: readonly CalendarVersionRow[]): CalendarView[] {
  return rows.map((r) => {
    const parsed = calendarConfig.safeParse(r.settings);
    const s = parsed.success ? summarizeCalendar(expandCalendar(parsed.data)) : null;
    return {
      profileId: r.profileId,
      versionNo: r.versionNo,
      academicYearId: r.academicYearId,
      effectiveFrom: r.effectiveFrom,
      releaseStatus: r.releaseStatus,
      settingsSha256: r.settingsSha256,
      valid: s !== null,
      eligible: s?.eligible ?? 0,
      eligibleDuringVacation: s?.eligibleDuringVacation ?? 0,
      holidays: s?.holidayDates.length ?? 0,
      eligibleByMonth: s?.eligibleByMonth ?? {},
    };
  });
}

/** The calendar a release would follow: the newest version of a PUBLISHED release (null when none). */
export function publishedCalendar(views: readonly CalendarView[]): CalendarView | null {
  const pub = views.filter((v) => v.releaseStatus === "published" && v.valid);
  return pub.length ? pub.reduce((a, b) => (b.academicYearId > a.academicYearId || (b.academicYearId === a.academicYearId && b.versionNo > a.versionNo) ? b : a)) : null;
}

export type ReadinessState = "complete" | "partial" | "empty" | "no_school_day";
export type ReadinessCell = { schoolDays: number; visibleDays: number; editions: number; corrections: number; withdrawn: number; state: ReadinessState };
export type ReadinessMonth = { month: string; grades: Record<string, ReadinessCell> };

export function readinessState(schoolDays: number, visibleDays: number): ReadinessState {
  if (schoolDays === 0) return "no_school_day";
  if (visibleDays === 0) return "empty";
  return visibleDays >= schoolDays ? "complete" : "partial";
}

/** Per month of the published calendar (and any month that has editions), per class: school days vs visible days. */
export function readiness(calendar: CalendarView | null, inventory: readonly LessonInventoryRow[]): ReadinessMonth[] {
  const months = new Set<string>([...Object.keys(calendar?.eligibleByMonth ?? {}), ...inventory.map((r) => r.month)]);
  return [...months].sort().map((month) => {
    const grades: Record<string, ReadinessCell> = {};
    for (const [g] of GRADES) {
      const row = inventory.find((r) => r.month === month && r.gradeCode === g);
      const schoolDays = calendar?.eligibleByMonth[month] ?? 0;
      const visibleDays = row?.visibleDays ?? 0;
      grades[g] = { schoolDays, visibleDays, editions: row?.editions ?? 0, corrections: row?.corrections ?? 0, withdrawn: row?.withdrawn ?? 0, state: readinessState(schoolDays, visibleDays) };
    }
    return { month, grades };
  });
}

/**
 * Human gates before any production use (ids and wording of docs/v2-phase06/OPEN-GATES.md; all OPEN on 2026-12-08).
 * This console never closes a gate: only the owner, an educator, a qualified listener or a rights holder can.
 */
export const OPEN_GATES: readonly { id: string; label: string }[] = [
  { id: "G4", label: "Droits : images, voix, sons, crédits (questionnaire du propriétaire)" },
  { id: "G5a", label: "Revue pédagogique par une enseignante ou un enseignant" },
  { id: "G5b", label: "Écoute française qualifiée de l’audio" },
  { id: "G5c", label: "Sons réels et phonèmes enregistrés (source à choisir)" },
  { id: "G5d", label: "Revue des illustrations" },
  { id: "G5e", label: "Essais encadrés avec des enfants (5 au plus)" },
  { id: "G5f", label: "Appareils réels et accessibilité (Safari, lecteur d’écran)" },
  { id: "G5g", label: "Acceptation visuelle du propriétaire" },
  { id: "G6", label: "Surveillance de 14 jours" },
  { id: "G9", label: "Autorisation du pilote contrôlé (5 foyers au plus)" },
  { id: "G10", label: "Essais personnels du propriétaire" },
  { id: "G11", label: "Choix de la voix (B retenue provisoirement, non approuvée)" },
];
