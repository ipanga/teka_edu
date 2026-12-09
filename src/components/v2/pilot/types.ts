/**
 * TEKA-V2-P03 child player: the stable, serialisable interface between a (later) routed page and
 * the player components. Types only: no I/O, no database, no fetch. See docs/v2-phase03/PLAYER.md.
 *
 * The lesson descriptor, answers and results come from the shared contract
 * (src/shared/contracts/v2/pilot.ts). The run snapshot and transition shapes below are the
 * player's side of the persistence seam: a server implementation maps them onto its own records.
 */
import type { MediaRef } from "@/shared/contracts/v2/media";
import type { PilotAnswer, PilotLesson, PilotResult } from "@/shared/contracts/v2/pilot";

/** One immutable, server-validated lesson version (the descriptor never carries its own id). */
export interface PilotPlayerLesson {
  lessonId: string;
  version: number;
  content: PilotLesson;
}

/* ------------------------------------------------------------------ media */

/** A resolved, reviewed illustration: same-origin URL (CSP img-src 'self'), French alt text. */
export interface PilotIllustrationAsset {
  src: string;
  altFr: string;
  widthPx: number;
  heightPx: number;
}

/** A resolved, reviewed French audio clip: same-origin URL and its exact transcript. */
export interface PilotAudioAsset {
  src: string;
  transcriptFr: string;
}

/**
 * Every media use of the lesson, resolved by the server and keyed by `mediaRefKey(ref)`
 * ("MED2-…@<version>"). Plain data so a Server Component can pass it to the client player.
 * A missing entry never breaks the player: it falls back to the French text.
 */
export interface PilotMediaAssets {
  illustrations: Readonly<Record<string, PilotIllustrationAsset>>;
  audio: Readonly<Record<string, PilotAudioAsset>>;
}

export type { MediaRef };

/* ------------------------------------------------------------------ run snapshot */

/**
 * Where the child is in the lesson.
 * - intro:    introduction / demonstration of `activityIndex`.
 * - practice: the activity is open; `lastResult` is null (first try) or "retry" / "invalid".
 * - solved:   the last answer was correct; positive feedback is shown until "advance".
 * - complete: every activity is solved; `activityIndex` equals the number of activities.
 */
export type PilotStage = "intro" | "practice" | "solved" | "complete";

export type PilotTransitionType = "start" | "answer" | "advance" | "skip";

/**
 * TEKA-V2-P07D: why an activity is passed without an answer. Only "audio_unavailable": the instruction's sound could
 * not be played, so nothing the child does there is judged (never "correct" / "retry"); the run moves on and the
 * activity is stored as not assessed.
 */
export type PilotSkipReason = "audio_unavailable";

/** The persisted state of one child's run of one lesson version. Plain JSON. */
export interface PilotRunSnapshot {
  /** Opaque run key chosen by the server (never a child id or a name). */
  key: string;
  /** The lesson version this run is pinned to. The player refuses a mismatch. */
  lessonId: string;
  lessonVersion: number;
  /** Server write version of the run record (optimistic concurrency). Any write increments it. */
  revision: number;
  /** Count of child transitions applied so far (idempotency of a resent request). */
  sequence: number;
  activityIndex: number;
  stage: PilotStage;
  /** Outcome of the last answer to the current activity, or null. "correct" only when solved. */
  lastResult: PilotResult | null;
  /** The transition that produced this snapshot, or null for a fresh run. */
  transition: PilotTransitionType | null;
  /**
   * TEKA-V2-P07D: keys of the activities of this run passed WITHOUT a result (skip / audio_unavailable), in order.
   * Absent when there are none. Carried by every later snapshot so the « non évaluée » marks survive a reload.
   */
  notAssessed?: readonly string[];
}

/* ------------------------------------------------------------------ transitions */

export type PilotTransition =
  | { type: "start"; activityKey: string }
  | { type: "answer"; activityKey: string; answer: PilotAnswer }
  | { type: "advance"; activityKey: string }
  | { type: "skip"; activityKey: string; reason: PilotSkipReason };

/**
 * One request to move the run forward. `revision` is the snapshot's revision as the client saw
 * it; `sequence` is `snapshot.sequence + 1`. A resent request (same key, revision, sequence and
 * transition) must be answered with the same outcome, never applied twice.
 */
export interface PilotTransitionRequest {
  key: string;
  revision: number;
  sequence: number;
  transition: PilotTransition;
}

/**
 * - applied:     the transition was applied (or was an idempotent resend); the new snapshot.
 * - conflict:    stale revision/sequence or a transition not allowed now; the current snapshot,
 *                which the player adopts as is.
 * - unavailable: nothing was stored (network, server); the player offers to resend the same request.
 */
export type PilotTransitionOutcome =
  | { status: "applied"; snapshot: PilotRunSnapshot }
  | { status: "conflict"; snapshot: PilotRunSnapshot }
  | { status: "unavailable" };

/** The only operation the player needs. A Server Action fits (it is serialisable as a prop). */
export type PilotTransitionHandler = (request: PilotTransitionRequest) => Promise<PilotTransitionOutcome>;
