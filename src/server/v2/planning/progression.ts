/**
 * TEKA-V2-P02-A grade-specific stage progression (pure). Each objective contributes one planned
 * exposure per stage (introduce, practice, consolidate, revise) in its stated month; stages may
 * share a month (source monthPolicy) and remain distinct entries. Nothing here is date-specific:
 * months become dates only when a schedule binds plans to an expanded calendar.
 */
import { STAGES, type CurriculumObjective, type EvidenceMode, type Stage } from "@/shared/contracts/v2/curriculum";

export type ProgressionEntry = { objectiveId: string; family: string; stage: Stage; evidenceMode: EvidenceMode; provisional: boolean };
export type MonthProgression = { month: string; entries: ProgressionEntry[] };
export type GradeProgression = { grade: string; months: MonthProgression[] };

const stageRank = new Map<Stage, number>(STAGES.map((s, i) => [s, i]));

export function gradeStageProgression(objectives: readonly CurriculumObjective[], grade: string): GradeProgression {
  const byMonth = new Map<string, ProgressionEntry[]>();
  for (const o of objectives) {
    if (o.grade !== grade) continue;
    for (const stage of STAGES) {
      const month = o.progression[stage];
      const list = byMonth.get(month) ?? [];
      list.push({ objectiveId: o.id, family: o.family, stage, evidenceMode: o.evidence.mode, provisional: o.review.status === "provisional_educator_pending" });
      byMonth.set(month, list);
    }
  }
  const months = [...byMonth.keys()].sort().map((month) => ({
    month,
    entries: byMonth.get(month)!.sort((a, b) => stageRank.get(a.stage)! - stageRank.get(b.stage)! || (a.objectiveId < b.objectiveId ? -1 : a.objectiveId > b.objectiveId ? 1 : 0)),
  }));
  return { grade, months };
}

export function stageEntriesInMonth(progression: GradeProgression, month: string): ProgressionEntry[] {
  return progression.months.find((m) => m.month === month)?.entries ?? [];
}
