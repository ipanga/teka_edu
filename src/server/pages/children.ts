/** Server-side presentation of child views for the family pages (French, formatted here). */
import type { ChildCardData } from "@/components/children/ChildCards";
import { LEVEL_LABEL, type ChildSummary, type EnrollmentView } from "@/shared/contracts/children";
import { formatDateFr, formatDayFr } from "./family";

export const START_NOT_SET = "Non choisi";

export function startLabel(e: EnrollmentView | null): string {
  return e?.startDate ? formatDayFr(e.startDate) : START_NOT_SET;
}

export function toCard(c: ChildSummary): ChildCardData {
  const e = c.activeEnrollment;
  return {
    id: c.id,
    name: c.preferredName,
    level: e?.level ?? null,
    levelLabel: e ? LEVEL_LABEL[e.level] : "Sans inscription",
    yearLabel: e?.academicYear ?? "—",
    startLabel: startLabel(e),
    archivedLabel: c.archivedAt ? formatDateFr(c.archivedAt) : null,
  };
}

/** Two or more readable children at the same level (the Phase 2B reassurance note). */
export function hasSameLevelSiblings(children: ChildSummary[]): boolean {
  const seen = new Set<string>();
  for (const c of children) {
    const lv = c.activeEnrollment?.level;
    if (!lv) continue;
    if (seen.has(lv)) return true;
    seen.add(lv);
  }
  return false;
}

export function enrollmentLine(e: EnrollmentView): string {
  return `${LEVEL_LABEL[e.level]} · ${e.academicYear}`;
}
