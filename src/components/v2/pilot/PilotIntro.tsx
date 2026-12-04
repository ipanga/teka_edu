"use client";

/**
 * TEKA-V2-P03 illustrated introduction / demonstration of one activity: the worked-example
 * illustration (with its French alt text), the French text, a large speaker for the French audio
 * and a large « Commencer » control. Nothing plays by itself on a fresh page load.
 */
import { useId } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { PilotAudioButton } from "./PilotAudioButton";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import styles from "./pilot.module.css";

export interface PilotIntroProps {
  activity: PilotActivity;
  /** True while the start is being saved. */
  busy: boolean;
  onStart: () => void;
}

export const introClipId = (activityKey: string) => `intro:${activityKey}`;

export function PilotIntro({ activity, busy, onStart }: PilotIntroProps) {
  const headingId = useId();
  return (
    <section className={styles.stage} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.stageHeading} tabIndex={-1} data-pilot-focus="">
        {COPY.introHeading}
      </h2>
      <figure className={styles.figure}>
        <PilotImage image={activity.introIllustration} fallbackFr={activity.introFr} className={styles.figureImage} />
        <figcaption className={styles.text}>{activity.introFr}</figcaption>
      </figure>
      <div className={styles.actionRow}>
        <PilotAudioButton clipId={introClipId(activity.key)} audio={activity.introAudio} size="large" />
        <button type="button" className={[styles.action, styles.actionPrimary].join(" ")} aria-disabled={busy ? true : undefined} aria-busy={busy || undefined} onClick={() => !busy && onStart()}>
          <PilotIcon name="next" className={styles.actionIcon} />
          <span className={styles.actionCaption}>{COPY.start}</span>
        </button>
      </div>
    </section>
  );
}
