"use client";

/**
 * TEKA-V2-P03 feedback after an answer, said in Oka's bubble with its action beside it. Never a
 * score, a cross or a red error: a retry is a gentle invitation. The sound is replayed from the
 * game bar.
 *
 *   correct → « Bravo ! », positive text, « Continuer » (or « Terminer » on the last one)
 *   retry   → « On essaie encore », retry text, « Réessayer » (focus back to the activity)
 *   invalid → neutral text, « Réessayer »
 * guided_practice replaces « Bravo ! » by the neutral « C’est fait ».
 */
import { useId, type ReactNode } from "react";
import type { PilotActivity, PilotResult } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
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
  /** Extra bubble content (the prompt, repeated under a retry message). */
  children?: ReactNode;
}

export function PilotFeedback({ activity, result, isLast, busy, onAction, children }: PilotFeedbackProps) {
  const headingId = useId();
  const positive = result === "correct";
  // Guided practice is acknowledged, never praised as right.
  const done = activity.kind === "guided_practice" ? COPY.guidedDoneHeading : COPY.feedbackPositiveHeading;
  const heading = positive ? done : result === "retry" ? COPY.feedbackRetryHeading : COPY.feedbackInvalidHeading;
  const text = positive ? activity.positiveFr : result === "retry" ? activity.retryFr : COPY.invalidFr;

  return (
    <>
      <section className={["bubble", styles.feedback].join(" ")} aria-labelledby={headingId} data-result={result}>
        <h2 id={headingId} className={styles.feedbackHeading} tabIndex={-1} data-pilot-focus="">
          {heading}
        </h2>
        <p className={styles.bubbleText}>{text}</p>
        {children}
      </section>
      <button
        type="button"
        className={["btn", positive ? "btn--primary btn--next is-ready" : "btn--quiet"].join(" ")}
        aria-disabled={busy ? true : undefined}
        aria-busy={busy || undefined}
        onClick={() => !busy && onAction()}
      >
        <span>{positive ? (isLast ? COPY.finish : COPY.next) : COPY.tryAgain}</span>
        <PilotIcon name={positive ? (isLast ? "check" : "next") : "retry"} className="icon icon--lg" />
      </button>
    </>
  );
}
