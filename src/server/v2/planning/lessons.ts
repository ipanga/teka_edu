/**
 * TEKA-V2-P02-A lesson-plan cross-record rules (pure). A plan parsed by `lessonPlan` is checked
 * against its release, grade registry, objectives and media catalog:
 * - release and grade exist; every objective belongs to the SAME release and grade;
 * - each activity's template serves the evidence mode of every objective it names;
 * - every media reference resolves to the pinned version and digest, has the kind the template
 *   slot needs, is scoped to the plan's release and grade, and is not rejected or withdrawn;
 *   a canonical plan additionally needs approved media.
 */
import type { CurriculumObjective, CurriculumRelease } from "@/shared/contracts/v2/curriculum";
import { findGrade, type GradeRegistry } from "@/shared/contracts/v2/grades";
import type { LessonActivity, LessonPlan } from "@/shared/contracts/v2/lessons";
import { mediaRefKey, type MediaMetadata } from "@/shared/contracts/v2/media";
import { GUIDED_PRACTICE, LISTEN_AND_CHOOSE, OFFSCREEN_OBSERVATION, TEMPLATE_REGISTRY, type TemplateId, type TemplateMediaUse } from "@/shared/contracts/v2/templates";

export type LessonContext = {
  release: CurriculumRelease;
  grades: GradeRegistry;
  objectives: ReadonlyMap<string, CurriculumObjective>;
  media: readonly MediaMetadata[];
};

/** The media an activity uses, typed by its template (exhaustive over the registry). */
export function activityMediaUses(a: LessonActivity): TemplateMediaUse[] {
  switch (a.template) {
    case "listen_and_choose@1":
      return LISTEN_AND_CHOOSE.mediaUses(a.params);
    case "guided_practice@1":
      return GUIDED_PRACTICE.mediaUses(a.params);
    case "offscreen_observation@1":
      return OFFSCREEN_OBSERVATION.mediaUses(a.params);
  }
}

export function lessonPlanIssues(lesson: LessonPlan, ctx: LessonContext): string[] {
  const issues: string[] = [];
  if (lesson.releaseId !== ctx.release.releaseId) issues.push("release_mismatch");
  if (!findGrade(ctx.grades, lesson.grade)) issues.push(`unknown_grade:${lesson.grade}`);
  if (!ctx.release.gradeCodes.includes(lesson.grade)) issues.push(`grade_not_in_release:${lesson.grade}`);

  for (const id of lesson.objectiveIds) {
    const o = ctx.objectives.get(id);
    if (!o) issues.push(`unknown_objective:${id}`);
    else {
      if (o.releaseId !== lesson.releaseId) issues.push(`objective_other_release:${id}`);
      if (o.grade !== lesson.grade) issues.push(`objective_other_grade:${id}`);
    }
  }

  const media = new Map(ctx.media.map((m) => [mediaRefKey(m), m]));
  lesson.activities.forEach((a, i) => {
    const template = TEMPLATE_REGISTRY[a.template];
    for (const id of a.objectiveIds) {
      const o = ctx.objectives.get(id);
      if (o && !template.evidenceModes.includes(o.evidence.mode)) issues.push(`template_cannot_serve_evidence:${i + 1}:${id}:${o.evidence.mode}`);
    }
    for (const use of activityMediaUses(a)) {
      const ref = `${i + 1}:${use.role}:${mediaRefKey(use.ref)}`;
      const m = media.get(mediaRefKey(use.ref));
      if (!m) {
        issues.push(`unknown_media:${ref}`);
        continue;
      }
      if (m.sha256 !== use.ref.sha256) issues.push(`media_digest_mismatch:${ref}`);
      if (m.kind !== use.kind) issues.push(`media_kind_mismatch:${ref}`);
      if (m.scope.releaseId !== lesson.releaseId) issues.push(`media_other_release:${ref}`);
      if (!m.scope.grades.includes(lesson.grade)) issues.push(`media_other_grade:${ref}`);
      if (m.review.status === "rejected" || m.review.status === "withdrawn") issues.push(`media_not_usable:${ref}`);
      else if (lesson.contentOrigin === "canonical" && m.review.status !== "approved") issues.push(`media_not_approved:${ref}`);
    }
  });
  return issues;
}

/** Which lesson ids use each template id (reuse evidence). */
export function templateUsage(lessons: readonly LessonPlan[]): Map<TemplateId, string[]> {
  const out = new Map<TemplateId, string[]>();
  for (const l of lessons) {
    for (const a of l.activities) {
      const list = out.get(a.template) ?? [];
      if (!list.includes(l.lessonId)) list.push(l.lessonId);
      out.set(a.template, list);
    }
  }
  return out;
}
