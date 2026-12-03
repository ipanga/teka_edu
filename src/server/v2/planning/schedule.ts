/**
 * TEKA-V2-P02-A date-specific schedule rules (pure). A schedule pins reusable lesson plan versions
 * to (date, slot) cells of ONE expanded calendar (same calendar id/version and vacation policy).
 * Every date must exist and be eligible; every plan must exist and match the schedule's release
 * and grade. Plans are never copied or re-dated: the schedule only references them.
 */
import { lessonRefKey, type LearningSchedule, type LessonPlan } from "@/shared/contracts/v2/lessons";
import { calendarDayOn, type ExpandedCalendar } from "./calendar";

export type ScheduleContext = { calendar: ExpandedCalendar; lessons: readonly LessonPlan[] };

export function scheduleIssues(schedule: LearningSchedule, ctx: ScheduleContext): string[] {
  const issues: string[] = [];
  const cal = ctx.calendar;
  if (schedule.calendar.id !== cal.calendar.id || schedule.calendar.version !== cal.calendar.version) issues.push("calendar_ref_mismatch");
  if (schedule.vacationPolicy !== cal.vacationPolicy) issues.push("vacation_policy_mismatch");
  const lessons = new Map(ctx.lessons.map((l) => [lessonRefKey(l), l]));
  for (const a of schedule.assignments) {
    const at = `${a.date}#${a.slot}`;
    const day = calendarDayOn(cal, a.date);
    if (!day) issues.push(`date_outside_calendar:${at}`);
    else if (!day.eligible) issues.push(`date_not_eligible:${at}:${day.exclusionReasons.join("|")}`);
    const l = lessons.get(lessonRefKey(a.lesson));
    if (!l) issues.push(`unknown_lesson:${at}:${lessonRefKey(a.lesson)}`);
    else {
      if (l.grade !== schedule.grade) issues.push(`lesson_other_grade:${at}`);
      if (l.releaseId !== schedule.releaseId) issues.push(`lesson_other_release:${at}`);
      if (l.review.status === "rejected") issues.push(`lesson_rejected:${at}`);
    }
  }
  return issues;
}
