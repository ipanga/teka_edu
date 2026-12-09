/**
 * TEKA-V2-P03 reference semantics of the player's run transitions. Pure: no I/O, no clock, no
 * randomness. A server implementation may call it on its stored snapshot (after authorising the
 * caller and loading the pinned lesson version) or re-implement the same table; local previews
 * and the unit tests use it directly. The answer is ALWAYS re-checked here with checkPilotAnswer.
 *
 *   stage     transition            next
 *   intro     start(a)              practice(a), lastResult null
 *   practice  answer(a) correct     solved(a),   lastResult "correct"
 *   practice  answer(a) retry       practice(a), lastResult "retry"
 *   practice  answer(a) invalid     practice(a), lastResult "invalid"
 *   solved    advance(a)            intro(a+1), or complete when a was the last activity
 *   practice  skip(a) [audio-dep.]   intro(a+1) / complete, lastResult null: NOT assessed (TEKA-V2-P07D, 07-D.1)
 *   anything else                   conflict (the current snapshot, unchanged)
 *
 * skip: the instruction's sound could not be played (reason "audio_unavailable"), so the activity is passed without
 * any judgement; the server stores it as not assessed. Only an AUDIO-DEPENDENT activity (assessment.ts) in practice may
 * be skipped (07-D.1: a visual activity is assessable without sound, so it is never passed without a result;
 * guided_practice is never judged and is acknowledged with its own « J'ai fini »; a solved activity was already answered).
 */
import { checkPilotAnswer, type PilotLesson } from "@/shared/contracts/v2/pilot";
import { pilotAssessmentClass } from "./assessment";
import { isSnapshotCoherent, isSnapshotForLesson } from "./snapshot";
import type { PilotPlayerLesson, PilotRunSnapshot, PilotTransitionOutcome, PilotTransitionRequest } from "./types";

/** A fresh run of one lesson version (revision 1, nothing done yet). */
export function initialPilotSnapshot(key: string, lesson: Pick<PilotPlayerLesson, "lessonId" | "version">): PilotRunSnapshot {
  return {
    key,
    lessonId: lesson.lessonId,
    lessonVersion: lesson.version,
    revision: 1,
    sequence: 0,
    activityIndex: 0,
    stage: "intro",
    lastResult: null,
    transition: null,
  };
}

/**
 * Apply one request to the current snapshot. `previous` is the request that produced `current`
 * (if the store kept it): an identical resend is answered "applied" with `current`, unchanged.
 */
export function applyPilotTransition(
  playerLesson: PilotPlayerLesson,
  current: PilotRunSnapshot,
  request: PilotTransitionRequest,
  previous?: PilotTransitionRequest | null,
): PilotTransitionOutcome {
  const lesson: PilotLesson = playerLesson.content;
  const conflict: PilotTransitionOutcome = { status: "conflict", snapshot: current };
  if (request.key !== current.key || !isSnapshotForLesson(playerLesson, current)) return conflict;

  if (previous && sameRequest(previous, request) && current.sequence === request.sequence) {
    return { status: "applied", snapshot: current };
  }
  if (request.revision !== current.revision || request.sequence !== current.sequence + 1) return conflict;
  if (!isSnapshotCoherent(lesson, current) || current.stage === "complete") return conflict;

  const activity = lesson.activities[current.activityIndex];
  const t = request.transition;
  if (!activity || t.activityKey !== activity.key) return conflict;

  const next = (patch: Pick<PilotRunSnapshot, "activityIndex" | "stage" | "lastResult">): PilotTransitionOutcome => ({
    status: "applied",
    snapshot: { ...current, ...patch, revision: current.revision + 1, sequence: request.sequence, transition: t.type },
  });

  switch (t.type) {
    case "start":
      if (current.stage !== "intro") return conflict;
      return next({ activityIndex: current.activityIndex, stage: "practice", lastResult: null });
    case "answer": {
      if (current.stage !== "practice") return conflict;
      const result = checkPilotAnswer(activity, t.answer);
      return next({ activityIndex: current.activityIndex, stage: result === "correct" ? "solved" : "practice", lastResult: result });
    }
    case "advance": {
      if (current.stage !== "solved") return conflict;
      const index = current.activityIndex + 1;
      return index >= lesson.activities.length
        ? next({ activityIndex: lesson.activities.length, stage: "complete", lastResult: null })
        : next({ activityIndex: index, stage: "intro", lastResult: null });
    }
    case "skip": {
      if (current.stage !== "practice" || pilotAssessmentClass(activity) !== "audio_dependent" || t.reason !== "audio_unavailable") return conflict;
      const index = current.activityIndex + 1;
      const done = index >= lesson.activities.length;
      const out = next({ activityIndex: done ? lesson.activities.length : index, stage: done ? "complete" : "intro", lastResult: null });
      return out.status === "applied" ? { status: "applied", snapshot: { ...out.snapshot, notAssessed: [...(current.notAssessed ?? []), activity.key] } } : out;
    }
    default:
      return conflict;
  }
}

function sameRequest(a: PilotTransitionRequest, b: PilotTransitionRequest): boolean {
  return a.key === b.key && a.revision === b.revision && a.sequence === b.sequence && JSON.stringify(a.transition) === JSON.stringify(b.transition);
}
