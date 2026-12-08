/** Server-side presentation of child views for the family pages (French, formatted here). */
import type { ChildCardData } from "@/components/children/ChildCards";
import { LEVEL_LABEL, type ChildSummary, type EnrollmentView } from "@/shared/contracts/children";
import { classLabel, type ChildClasses } from "../services/child-class";
import { formatDateFr, formatDayFr } from "./family";

export const START_NOT_SET = "Non choisi";

export function startLabel(e: EnrollmentView | null): string {
  return e?.startDate ? formatDayFr(e.startDate) : START_NOT_SET;
}

/** TEKA-V2-P07B1 (TD-1): the class shown is the canonical one (open V2 class first, never a V1 placeholder). */
export function toCard(c: ChildSummary, classes: ChildClasses): ChildCardData {
  const e = c.activeEnrollment;
  return {
    id: c.id,
    name: c.preferredName,
    level: e?.level ?? null,
    levelLabel: classLabel(classes, { id: c.id, archived: c.archivedAt !== null, v1Level: e?.level ?? null }),
    yearLabel: e?.academicYear ?? "—",
    startLabel: startLabel(e),
    archivedLabel: c.archivedAt ? formatDateFr(c.archivedAt) : null,
  };
}

/** Two or more readable children at the same (canonical) class (the Phase 2B reassurance note). */
export function hasSameLevelSiblings(children: ChildSummary[], classes?: ChildClasses): boolean {
  const seen = new Set<string>();
  for (const c of children) {
    const lv = classes?.byChild.get(c.id)?.grade ?? c.activeEnrollment?.level;
    if (!lv) continue;
    if (seen.has(lv)) return true;
    seen.add(lv);
  }
  return false;
}

export function enrollmentLine(e: EnrollmentView): string {
  return `${LEVEL_LABEL[e.level]} · ${e.academicYear}`;
}
