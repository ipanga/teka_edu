/**
 * TEKA-V2-P07D.1 (owner order 07-D.1 §3): what an activity needs before its answer may be ASSESSED. Pure, no I/O, no zod
 * (shared by the child player, the pure transition reference and the server, which re-checks every skip with it).
 *
 * The class is derived deterministically from the activity's own data (kind + objectiveId), never from the device:
 *   - "adult_guided"     kind guided_practice. The app never judges it (the adult and the child do it together and tap
 *                        « J'ai fini »); it never claims mastery of an action or of speech it cannot observe.
 *   - "audio_dependent"  the objective's family is a LISTENING objective: every "LAN.*" family (vocabulary, syntax, story,
 *                        discourse, phonology, letter names, other languages: the spoken model is part of what is
 *                        assessed, and the written instruction may give the answer away, e.g. « Touche la lettre E »)
 *                        and "ART.SND" (environmental sounds, music, rhythm). Assessable ONLY after the instruction
 *                        (prompt) clip has been heard to its end in this session; a missing clip, a playback failure, a
 *                        refused autoplay or a VOLUNTARY MUTE all keep the answers closed: the adult gets the written
 *                        instruction, « Réessayer le son » / « Remettre le son », and « Passer sans évaluer ».
 *   - "visual"           every other judged activity (numbers, shapes, patterns, time, space, living world…): the task is
 *                        solved on the pictures once the instruction is known, and the accompanying adult may read the
 *                        written instruction aloud. Assessable without sound (mute or a failed clip shows the written
 *                        instruction; answers stay open and are judged).
 * Families are the first two segments of the objective id (« LAN.VOC.PS.01 » → « LAN.VOC »), the curriculum's own
 * grouping (content/v2/foundations/cycle1-objectives.json). An activity whose objective id does not parse is treated as
 * audio_dependent (fail-safe: never judged without its sound).
 *
 * Curated overrides (by exact objective id), none today: add an id here, with its reason, when a non-listening objective
 * genuinely needs the sound (or the reverse); the unit test lists every override.
 */
export type PilotAssessmentClass = "visual" | "audio_dependent" | "adult_guided";

/** Objective-id overrides (exact ids). Empty on purpose: the family rule covers every 2026-2027 activity (see the README table). */
export const PILOT_ASSESSMENT_OVERRIDES: Readonly<Record<string, Exclude<PilotAssessmentClass, "adult_guided">>> = Object.freeze({});

const LISTENING_FAMILIES: ReadonlySet<string> = new Set(["ART.SND"]);

export function objectiveFamily(objectiveId: string): string | null {
  const m = /^([A-Z0-9]+)\.([A-Z0-9]+)\./.exec(objectiveId);
  return m ? `${m[1]}.${m[2]}` : null;
}

export function pilotAssessmentClass(activity: { kind: string; objectiveId: string }): PilotAssessmentClass {
  if (activity.kind === "guided_practice") return "adult_guided";
  const override = PILOT_ASSESSMENT_OVERRIDES[activity.objectiveId];
  if (override) return override;
  const family = objectiveFamily(activity.objectiveId);
  if (family === null) return "audio_dependent";
  return family.startsWith("LAN.") || LISTENING_FAMILIES.has(family) ? "audio_dependent" : "visual";
}

/** What the player knows about the current activity's instruction sound (practice stage). */
export interface PilotSoundFacts {
  /** The activity's assessment class (null: no activity in practice). */
  assessment: PilotAssessmentClass | null;
  /** The instruction clip was heard to its end in this run and session. */
  heard: boolean;
  /** No resolved instruction clip in the lesson's media. */
  promptMissing: boolean;
  /** The instruction clip ended in a final playback error (automatic reloads spent) and has not played since. */
  promptFailed: boolean;
  /** The adult turned the sound off. */
  muted: boolean;
  /** The instruction clip is loading or playing right now. */
  promptBusy: boolean;
}

export interface PilotAnswerGate {
  /** Answers are closed: nothing can be sent, so nothing can be judged. */
  answersLocked: boolean;
  /** Closed and the sound cannot be heard now: written instruction, retry / restore, « Passer sans évaluer ». */
  soundUnavailable: boolean;
  /** Closed, sound available but the instruction is not playing: « Écouter la consigne ». */
  listenFirst: boolean;
  /** A visual activity whose instruction sound is missing or failed: written instruction for the adult, answers open. */
  visualNoSound: boolean;
}

/** Pure: the answer gate of the player for one activity in practice (TEKA-V2-P07D.1 policy above). */
export function pilotAnswerGate(f: PilotSoundFacts): PilotAnswerGate {
  const needs = f.assessment === "audio_dependent" && !f.heard;
  const soundUnavailable = needs && (f.promptMissing || f.promptFailed || f.muted);
  return {
    answersLocked: needs,
    soundUnavailable,
    listenFirst: needs && !soundUnavailable && !f.promptBusy,
    visualNoSound: f.assessment === "visual" && (f.promptMissing || f.promptFailed),
  };
}
