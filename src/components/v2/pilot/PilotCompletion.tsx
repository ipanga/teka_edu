"use client";

/**
 * TEKA-V2-P03 end of the lesson (Phase 01 « complete » composition): a short celebration for the
 * child, the routed actions, then the parent note. It states that the activities were done, never
 * that anything is mastered, acquired or scored.
 */
import { useId, type ReactNode } from "react";
import type { PilotLesson } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { OkaFigure, useOkaClass } from "./PilotFoot";
import { PilotIcon } from "./PilotIcon";
import styles from "./pilot.module.css";

export interface PilotCompletionProps {
  lesson: Pick<PilotLesson, "titleFr" | "parentSummaryFr" | "activities">;
  /** Routed actions (back to the child's day, replay…), shown above the parent note. */
  actions?: ReactNode;
  /** Decorative picture shown as the finished sticker. */
  art?: ReactNode;
  /** TEKA-V2-P07D: activities passed without a result in this session (the instruction's sound could not be played). */
  notAssessed?: readonly string[];
  /** TEKA-V2-P07D.1: judged activities answered in this run (shown next to the not-assessed count when there is one). */
  assessedCount?: number;
}

export function PilotCompletion({ lesson, actions, art, notAssessed = [], assessedCount = 0 }: PilotCompletionProps) {
  const headingId = useId();
  const okaClass = useOkaClass("cheer");
  return (
    <>
      <section className="stage" aria-labelledby={headingId}>
        <div className={["step", "step--complete", styles.complete].join(" ")}>
          <h2 id={headingId} className="step-title" tabIndex={-1} data-pilot-focus="">
            {COPY.completeHeading}
          </h2>
          {art ? (
            <div className="complete-art" aria-hidden="true">
              <div className={["sticker", styles.sticker].join(" ")}>{art}</div>
            </div>
          ) : null}
          {actions ? <div className={["step-actions", "step-actions--wrap", styles.completionActions].join(" ")}>{actions}</div> : null}
          <details className="parent-note" open>
            <summary>{COPY.completeParent}</summary>
            <p>{COPY.completeLead}</p>
            <h3 className={styles.noteHeading}>{COPY.completeSummaryHeading}</h3>
            <p>{lesson.parentSummaryFr}</p>
            <h3 className={styles.noteHeading}>{COPY.completeActivitiesHeading}</h3>
            <ol className={styles.noteList}>
              {lesson.activities.map((a) => (
                <li key={a.key}>
                  <PilotIcon name="check" className="icon" />
                  <span>
                    {a.promptFr}
                    {notAssessed.includes(a.key) ? <em className="muted"> ({COPY.notAssessedMark})</em> : null}
                  </span>
                </li>
              ))}
            </ol>
            {notAssessed.length > 0 ? (
              // TEKA-V2-P07D.1 (owner order §3): assessed and not assessed, reported separately; nothing assessed = to redo.
              <p data-assessment-counts="">
                {COPY.completeAssessed(assessedCount, notAssessed.length)}
                {assessedCount === 0 ? ` ${COPY.completeNothingAssessed}` : null}
              </p>
            ) : null}
            <p className="muted">{COPY.completeNote}</p>
          </details>
        </div>
      </section>
      <footer className="player-foot">
        <div className={okaClass}>
          <OkaFigure />
          <p className="bubble">{COPY.completeChildMessage}</p>
        </div>
      </footer>
    </>
  );
}
