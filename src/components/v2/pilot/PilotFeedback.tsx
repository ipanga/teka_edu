"use client";

/**
 * TEKA-V2-P03 feedback after an answer. Visual (colour + icon + motion, motion removed with
 * prefers-reduced-motion) AND acoustic (the activity's French feedback clip, replayable). Never a
 * score, a cross or a red error: a retry is a gentle invitation.
 *
 *   correct → « Bravo ! », positive text and audio, « Continuer » (or « Terminer » on the last one)
 *   retry   → « On essaie encore », retry text and audio, « Réessayer » (focus back to the activity)
 *   invalid → neutral text, « Réessayer »
 */
import { useId } from "react";
import type { PilotActivity, PilotResult } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { PilotAudioButton } from "./PilotAudioButton";
import { PilotIcon } from "./PilotIcon";
import styles from "./pilot.module.css";

export const feedbackClipId = (activityKey: string, result: PilotResult) => `feedback:${result}:${activityKey}`;

export interface PilotFeedbackProps {
  activity: PilotActivity;
  result: PilotResult;
  /** Last activity of the lesson: the positive action reads « Terminer ». */
  isLast: boolean;
  busy: boolean;
  /** correct: advance; retry / invalid: close the message and return to the activity. */
  onAction: () => void;
}

export function PilotFeedback({ activity, result, isLast, busy, onAction }: PilotFeedbackProps) {
  const headingId = useId();
  const positive = result === "correct";
  const heading = positive ? COPY.feedbackPositiveHeading : result === "retry" ? COPY.feedbackRetryHeading : COPY.feedbackInvalidHeading;
  const text = positive ? activity.positiveFr : result === "retry" ? activity.retryFr : COPY.invalidFr;

  return (
    <section
      className={[styles.feedback, positive ? styles.feedbackPositive : styles.feedbackRetry].join(" ")}
      aria-labelledby={headingId}
      data-result={result}
    >
      <span className={styles.feedbackBadge} aria-hidden="true">
        <PilotIcon name={positive ? "check" : "retry"} />
      </span>
      <div className={styles.feedbackBody}>
        <h2 id={headingId} className={styles.feedbackHeading} tabIndex={-1} data-pilot-focus="">
          {heading}
        </h2>
        <p className={styles.text}>{text}</p>
      </div>
      <div className={styles.actionRow}>
        {result !== "invalid" ? (
          <PilotAudioButton clipId={feedbackClipId(activity.key, result)} audio={positive ? activity.positiveAudio : activity.retryAudio} idleLabel={COPY.listenAgain} />
        ) : null}
        <button
          type="button"
          className={[styles.action, positive ? styles.actionPrimary : styles.actionSoft].join(" ")}
          aria-disabled={busy ? true : undefined}
          aria-busy={busy || undefined}
          onClick={() => !busy && onAction()}
        >
          <PilotIcon name={positive ? (isLast ? "check" : "next") : "retry"} className={styles.actionIcon} />
          <span className={styles.actionCaption}>{positive ? (isLast ? COPY.finish : COPY.next) : COPY.tryAgain}</span>
        </button>
      </div>
    </section>
  );
}
