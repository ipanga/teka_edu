/**
 * Pure rules of the « Apprendre la souris » tutorial. Nothing here is stored or sent: the input
 * method only decides what is SAID at the end, so that a keyboard or touch alternative is never
 * presented as having used a mouse.
 */
import { TUTORIAL_COPY } from "./copy";

export type TutorialStep = "move" | "click" | "drag" | "done";
export type ActionStep = Exclude<TutorialStep, "done">;
export type InputMethod = "mouse" | "touch" | "keyboard";
export type Methods = Partial<Record<ActionStep, InputMethod>>;

export const ACTION_STEPS: readonly ActionStep[] = ["move", "click", "drag"];

export function nextStep(step: TutorialStep): TutorialStep {
  return step === "move" ? "click" : step === "click" ? "drag" : "done";
}

/**
 * Method of a click. `pointerType` is the pointer that pressed the target just before, or null.
 * detail 0 is a keyboard (or assistive technology) activation. A pen counts as touch.
 */
export function clickMethod(detail: number, pointerType: string | null): InputMethod {
  if (detail === 0) return "keyboard";
  return pointerType === "mouse" ? "mouse" : "touch";
}

/** True only when every action was really done with a mouse. */
export function usedMouseThroughout(methods: Methods): boolean {
  return ACTION_STEPS.every((s) => methods[s] === "mouse");
}

export type NarrationKey = ActionStep | "doneMouse" | "doneOther";

/**
 * The only narration of the tutorial: URL slug, pinned manifest ref and the sentence it must say.
 * Shared by the page and the clip route; no caller input ever names a ref.
 */
export const TUTORIAL_CLIPS: Readonly<Record<NarrationKey, { slug: string; ref: string; textFr: string }>> = {
  move: { slug: "move", ref: "MED2-P04-TUTO-MOVE@1", textFr: TUTORIAL_COPY.guide.move },
  click: { slug: "click", ref: "MED2-P04-TUTO-CLICK@1", textFr: TUTORIAL_COPY.guide.click },
  drag: { slug: "drag", ref: "MED2-P04-TUTO-DRAG@1", textFr: TUTORIAL_COPY.guide.drag },
  doneMouse: { slug: "done-mouse", ref: "MED2-P04-TUTO-DONE-MOUSE@1", textFr: TUTORIAL_COPY.guide.doneMouse },
  doneOther: { slug: "done-other", ref: "MED2-P04-TUTO-DONE-OTHER@1", textFr: TUTORIAL_COPY.guide.doneOther },
};

export interface NarrationClip {
  /** Same-origin src of a clip served by a verified private route. */
  src: string;
  /** What the clip says. */
  transcriptFr: string;
}

/** A clip is used only when it says exactly what is written; otherwise the text stands alone. */
export function matchingClip(clip: NarrationClip | undefined, writtenFr: string): NarrationClip | null {
  return clip && clip.transcriptFr === writtenFr ? clip : null;
}
