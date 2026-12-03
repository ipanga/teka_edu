/**
 * TEKA-V2-P02-A lesson PLAN, assignment and schedule contracts.
 *
 * - LessonPlan is REUSABLE and DATELESS: an immutable (lessonId, version) scoped to one curriculum
 *   release and one grade, made of typed template activities (templates.ts). It has no date field
 *   (strict object): the same plan can be scheduled on any eligible date, in any year.
 * - LearningSchedule is DATE-SPECIFIC and separate: it binds pinned lesson versions to
 *   (date, slot) pairs of one calendar version under one vacation policy for one household zone.
 *
 * Cross-record rules (objectives in the same release and grade, evidence mode served by the
 * template, media resolved/kind/scope/review, dates eligible) live in
 * src/server/v2/planning/lessons.ts and schedule.ts.
 */
import { z } from "zod";
import { duplicatesOf, isoCivilDate, recordVersion, safeText, slug } from "./common";
import { calendarRef, householdTimeZone, VACATION_POLICIES } from "./calendar";
import { objectiveId, releaseId } from "./curriculum";
import { gradeCode } from "./grades";
import { GUIDED_PRACTICE, LISTEN_AND_CHOOSE, OFFSCREEN_OBSERVATION, type TemplateDefinition } from "./templates";

export const LESSON_PLAN_SCHEMA = "teka-v2-lesson/1" as const;
export const LEARNING_SCHEDULE_SCHEMA = "teka-v2-schedule/1" as const;
export const MAX_SLOTS_PER_DAY = 4;

/** "LSN2-<GRADE>-<NNNN>", e.g. "LSN2-PS-0001". The grade segment must equal the plan's grade. */
export const LESSON_ID_RE = /^LSN2-([A-Z][A-Z0-9]{0,7})-(\d{4})$/;
export const lessonId = z.string().max(20).regex(LESSON_ID_RE, { message: "invalid_lesson_id" });

function activitySchema<const Id extends string, P extends z.ZodType>(def: TemplateDefinition<Id, P>) {
  return z.strictObject({
    index: z.number().int().min(1).max(8),
    template: z.literal(def.id),
    /** Objectives this activity serves (each also listed by the plan). */
    objectiveIds: z.array(objectiveId).min(1).max(4),
    params: def.params,
  });
}

export const lessonActivity = z.discriminatedUnion("template", [activitySchema(LISTEN_AND_CHOOSE), activitySchema(GUIDED_PRACTICE), activitySchema(OFFSCREEN_OBSERVATION)]);
export type LessonActivity = z.infer<typeof lessonActivity>;

export const LESSON_REVIEW_STATUSES = ["draft", "in_review", "approved", "rejected"] as const;

export const lessonPlan = z
  .strictObject({
    schema: z.literal(LESSON_PLAN_SCHEMA),
    lessonId,
    version: recordVersion,
    releaseId,
    grade: gradeCode,
    /** test_fixture: tests only. canonical: authored content (none in this phase). */
    contentOrigin: z.enum(["test_fixture", "canonical"]),
    titleFr: safeText(120),
    objectiveIds: z.array(objectiveId).min(1).max(6),
    activities: z.array(lessonActivity).min(1).max(6),
    review: z.strictObject({ status: z.enum(LESSON_REVIEW_STATUSES), note: safeText(300).nullable() }),
  })
  .superRefine((l, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const m = LESSON_ID_RE.exec(l.lessonId);
    if (m && m[1] !== l.grade) issue(["lessonId"], "lesson_id_grade_mismatch");
    for (const d of duplicatesOf(l.objectiveIds)) issue(["objectiveIds"], `duplicate_objective:${d}`);
    const listed = new Set(l.objectiveIds);
    const served = new Set<string>();
    l.activities.forEach((a, i) => {
      if (a.index !== i + 1) issue(["activities", i, "index"], "activity_index_not_sequential");
      for (const d of duplicatesOf(a.objectiveIds)) issue(["activities", i, "objectiveIds"], `duplicate_objective:${d}`);
      for (const o of a.objectiveIds) {
        served.add(o);
        if (!listed.has(o)) issue(["activities", i, "objectiveIds"], `objective_not_in_lesson:${o}`);
      }
    });
    for (const o of l.objectiveIds) if (!served.has(o)) issue(["objectiveIds"], `objective_not_served:${o}`);
  });
export type LessonPlan = z.infer<typeof lessonPlan>;

export const lessonRef = z.strictObject({ lessonId, version: recordVersion });
export type LessonRef = z.infer<typeof lessonRef>;
export const lessonRefKey = (r: LessonRef) => `${r.lessonId}@${r.version}`;

/** One dated use of a pinned lesson plan version. */
export const lessonAssignment = z.strictObject({
  date: isoCivilDate,
  slot: z.number().int().min(1).max(MAX_SLOTS_PER_DAY),
  lesson: lessonRef,
});
export type LessonAssignment = z.infer<typeof lessonAssignment>;

export const learningSchedule = z
  .strictObject({
    schema: z.literal(LEARNING_SCHEDULE_SCHEMA),
    scheduleId: slug(64),
    calendar: calendarRef,
    vacationPolicy: z.enum(VACATION_POLICIES),
    timeZone: householdTimeZone,
    releaseId,
    grade: gradeCode,
    slotsPerDay: z.number().int().min(1).max(MAX_SLOTS_PER_DAY),
    assignments: z.array(lessonAssignment).max(1500),
  })
  .superRefine((s, ctx) => {
    for (const k of duplicatesOf(s.assignments.map((a) => `${a.date}#${a.slot}`))) ctx.addIssue({ code: "custom", path: ["assignments"], message: `duplicate_slot:${k}` });
    s.assignments.forEach((a, i) => {
      if (a.slot > s.slotsPerDay) ctx.addIssue({ code: "custom", path: ["assignments", i, "slot"], message: "slot_out_of_range" });
      const prev = s.assignments[i - 1];
      if (prev && (a.date < prev.date || (a.date === prev.date && a.slot < prev.slot))) ctx.addIssue({ code: "custom", path: ["assignments", i], message: "assignments_not_ordered" });
    });
  });
export type LearningSchedule = z.infer<typeof learningSchedule>;
