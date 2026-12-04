"use client";

/**
 * TEKA-V2-P03 end of the lesson. A short celebration for the child, then a calm part for the
 * parent: the lesson's own summary and the activities done. It states that the activities were
 * done, never that anything is mastered, acquired or scored.
 */
import { useId, type ReactNode } from "react";
import type { PilotLesson } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { PilotIcon } from "./PilotIcon";
import styles from "./pilot.module.css";

export interface PilotCompletionProps {
  lesson: Pick<PilotLesson, "titleFr" | "parentSummaryFr" | "activities">;
  /** Routed actions (back to the child's day, replay…), rendered after the parent note. */
  actions?: ReactNode;
}

export function PilotCompletion({ lesson, actions }: PilotCompletionProps) {
  const headingId = useId();
  const parentId = useId();
  return (
    <section className={[styles.stage, styles.completion].join(" ")} aria-labelledby={headingId}>
      <div className={styles.completionChild}>
        <span className={styles.completionBadge} aria-hidden="true">
          <PilotIcon name="sprout" />
        </span>
        <h2 id={headingId} className={styles.completionHeading} tabIndex={-1} data-pilot-focus="">
          {COPY.completeHeading}
        </h2>
        <p className={styles.completionChildMessage}>{COPY.completeChildMessage}</p>
      </div>

      <div className={styles.completionParent} aria-labelledby={parentId} role="group">
        <p id={parentId} className={styles.completionLead}>
          {COPY.completeLead}
        </p>
        <h3 className={styles.completionSubheading}>{COPY.completeSummaryHeading}</h3>
        <p>{lesson.parentSummaryFr}</p>
        <h3 className={styles.completionSubheading}>{COPY.completeActivitiesHeading}</h3>
        <ol className={styles.completionList}>
          {lesson.activities.map((a) => (
            <li key={a.key}>
              <PilotIcon name="check" className={styles.inlineIcon} />
              <span>{a.promptFr}</span>
            </li>
          ))}
        </ol>
        <p className={styles.completionNote}>{COPY.completeNote}</p>
        {actions ? <div className={styles.completionActions}>{actions}</div> : null}
      </div>
    </section>
  );
}
