/**
 * TEKA-V2-P03 snapshot checks used by the client player. No runtime import of the contract module
 * (keeps zod out of the child bundle); the server-side reference lives in transitions.ts.
 */
import type { PilotLesson } from "@/shared/contracts/v2/pilot";
import type { PilotPlayerLesson, PilotRunSnapshot } from "./types";

/** True when the snapshot is internally consistent with the lesson (index and stage agree). */
export function isSnapshotCoherent(lesson: Pick<PilotLesson, "activities">, s: PilotRunSnapshot): boolean {
  const n = lesson.activities.length;
  if (!Number.isInteger(s.activityIndex) || s.activityIndex < 0) return false;
  if (s.stage === "complete") return s.activityIndex === n;
  if (s.activityIndex >= n) return false;
  if (s.stage === "solved") return s.lastResult === "correct";
  if (s.stage === "intro") return s.lastResult === null;
  return s.lastResult !== "correct";
}

/** True when the snapshot is pinned to exactly this lesson version. */
export function isSnapshotForLesson(lesson: Pick<PilotPlayerLesson, "lessonId" | "version">, s: PilotRunSnapshot): boolean {
  return s.lessonId === lesson.lessonId && s.lessonVersion === lesson.version;
}

/** Should a snapshot received from the server (props or a response) replace the one shown? */
export function isNewerSnapshot(next: PilotRunSnapshot, shown: PilotRunSnapshot): boolean {
  if (next.key !== shown.key) return true;
  return next.revision > shown.revision;
}
