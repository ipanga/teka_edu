/**
 * One ephemeral revision run, held in memory only. It reuses the pure reference transitions: no
 * request, no storage, no daily record. Leaving or reloading the page forgets it.
 */
import { applyPilotTransition, initialPilotSnapshot } from "@/components/v2/pilot/transitions";
import type { PilotPlayerLesson, PilotRunSnapshot, PilotTransitionHandler, PilotTransitionRequest } from "@/components/v2/pilot/types";

export function createRevisionRun(lesson: PilotPlayerLesson, key: string): { snapshot: PilotRunSnapshot; onTransition: PilotTransitionHandler } {
  const snapshot = initialPilotSnapshot(key, lesson);
  let current = snapshot;
  let previous: PilotTransitionRequest | null = null;
  return {
    snapshot,
    // The executor keeps a thrown transition error a rejection, never a synchronous throw.
    onTransition: (request) =>
      new Promise((resolve) => {
        const outcome = applyPilotTransition(lesson, current, request, previous);
        if (outcome.status === "applied") {
          current = outcome.snapshot;
          previous = request;
        }
        resolve(outcome);
      }),
  };
}
