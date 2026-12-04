"use client";

/**
 * TEKA-V2-P03 illustrated introduction of one activity (Phase 01 « intro » composition): title,
 * centred worked-example illustration, one green action, and Oka's bubble with the French text.
 * The sound is replayed from the game bar. Nothing plays by itself on a fresh page load.
 */
import { useId, type ReactNode } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { OkaFigure, PilotAudioHint, useOkaClass } from "./PilotFoot";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import styles from "./pilot.module.css";

export interface PilotIntroProps {
  activity: PilotActivity;
  /** True while the start is being saved. */
  busy: boolean;
  onStart: () => void;
  /** Visible lesson title shown above the illustration. */
  title?: ReactNode;
}

export const introClipId = (activityKey: string) => `intro:${activityKey}`;

/** The decorative frame of the original cover pictures, around a picture that no longer carries it. */
export function CoverFrame({ children }: { children: ReactNode }) {
  return (
    <span className={styles.coverFrame}>
      <svg className={styles.coverArt} viewBox="0 0 400 300" aria-hidden="true" focusable="false">
        <rect className={styles.coverFill} x="6" y="6" width="388" height="288" rx="36" stroke="#4A3426" strokeWidth="5" />
      </svg>
      <span className={styles.coverInner}>{children}</span>
    </span>
  );
}

export function PilotIntro({ activity, busy, onStart, title }: PilotIntroProps) {
  const headingId = useId();
  const okaClass = useOkaClass("wave");
  return (
    <>
      <section className="stage" aria-labelledby={headingId}>
        <div className="step step--intro">
          <h2 id={headingId} className="sr-only" tabIndex={-1} data-pilot-focus="">
            {COPY.introHeading}
          </h2>
          {title}
          <div className="intro-art">
            <div className={`visual visual--image ${styles.introFrame}`}>
              <CoverFrame>
                <PilotImage image={activity.introIllustration} fallbackFr={activity.introFr} />
              </CoverFrame>
            </div>
          </div>
          <button type="button" className="btn btn--primary btn--xl btn--start" aria-disabled={busy ? true : undefined} aria-busy={busy || undefined} onClick={() => !busy && onStart()}>
            <PilotIcon name="play" className="icon icon--lg" />
            <span>{COPY.start}</span>
          </button>
          <PilotAudioHint clipId={introClipId(activity.key)} audio={activity.introAudio} />
        </div>
      </section>
      <footer className="player-foot">
        <figure className={[okaClass, styles.okaFigureBlock].join(" ")}>
          <OkaFigure />
          <figcaption className="bubble">{activity.introFr}</figcaption>
        </figure>
      </footer>
    </>
  );
}
