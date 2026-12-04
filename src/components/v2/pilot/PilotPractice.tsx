"use client";

/**
 * TEKA-V2-P03 practice stage of one activity: the French prompt (large speaker + text), help on
 * request (never a penalty), the mechanic, and the feedback of the last answer. The same element
 * stays mounted from practice to solved, so the child still sees what they chose next to « Bravo ! ».
 */
import { useId, useRef, useState } from "react";
import type { PilotActivity, PilotAnswer, PilotResult } from "@/shared/contracts/v2/pilot";
import { CompareQuantities } from "./CompareQuantities";
import { COPY } from "./copy";
import { ListenAndChoose } from "./ListenAndChoose";
import { useAudioAsset, usePilotPlayer } from "./PilotContext";
import { PilotAudioButton } from "./PilotAudioButton";
import { PilotFeedback } from "./PilotFeedback";
import { PilotIcon } from "./PilotIcon";
import { SortByGroup } from "./SortByGroup";
import styles from "./pilot.module.css";

export const promptClipId = (activityKey: string) => `prompt:${activityKey}`;
export const helpClipId = (activityKey: string) => `help:${activityKey}`;

export interface PilotPracticeProps {
  activity: PilotActivity;
  /** null on the first try; "correct" once solved. */
  lastResult: PilotResult | null;
  /** Changes with every stored answer (e.g. the snapshot sequence): a new retry message reopens. */
  feedbackKey: number;
  solved: boolean;
  isLast: boolean;
  busy: boolean;
  onAnswer: (answer: PilotAnswer) => void;
  onAdvance: () => void;
}

export function PilotPractice({ activity, lastResult, feedbackKey, solved, isLast, busy, onAnswer, onAdvance }: PilotPracticeProps) {
  const { audio } = usePilotPlayer();
  const helpAsset = useAudioAsset(activity.helpAudio);
  const headingId = useId();
  const helpId = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const mechanicRef = useRef<HTMLDivElement>(null);

  const showRetry = !solved && (lastResult === "retry" || lastResult === "invalid") && dismissed !== feedbackKey;
  const disabled = busy || solved;

  const toggleHelp = () => {
    const open = !helpOpen;
    setHelpOpen(open);
    // The panel's text is reachable right after the button (aria-expanded); no announcement over the audio.
    if (open) {
      if (helpAsset) void audio.play(helpClipId(activity.key), helpAsset.src);
    } else if (audio.getState().clipId === helpClipId(activity.key)) {
      audio.stop();
    }
  };

  const backToActivity = () => {
    setDismissed(feedbackKey);
    audio.stop();
    mechanicRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  const mechanic = { disabled, lastResult, onAnswer };

  return (
    <section className={styles.stage} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.stageHeading} tabIndex={-1} data-pilot-focus={solved || showRetry ? undefined : ""}>
        {COPY.practiceHeading}
      </h2>

      <div className={styles.prompt}>
        <PilotAudioButton clipId={promptClipId(activity.key)} audio={activity.promptAudio} size="large" />
        <p className={[styles.text, styles.promptText].join(" ")}>{activity.promptFr}</p>
        <button type="button" className={styles.helpButton} aria-expanded={helpOpen} aria-controls={helpId} onClick={toggleHelp}>
          <PilotIcon name="help" className={styles.actionIcon} />
          <span className={styles.actionCaption}>{COPY.help}</span>
        </button>
      </div>

      <div id={helpId} className={styles.helpPanel} hidden={!helpOpen}>
        <h3 className={styles.helpHeading}>{COPY.helpHeading}</h3>
        <p className={styles.text}>{activity.helpFr}</p>
        <PilotAudioButton clipId={helpClipId(activity.key)} audio={activity.helpAudio} idleLabel={COPY.listenAgain} />
      </div>

      {showRetry && lastResult ? <PilotFeedback activity={activity} result={lastResult} isLast={isLast} busy={false} onAction={backToActivity} /> : null}

      <div ref={mechanicRef} className={styles.mechanic}>
        {activity.kind === "listen_and_choose" ? (
          <ListenAndChoose activity={activity} {...mechanic} />
        ) : activity.kind === "sort_by_group" ? (
          <SortByGroup activity={activity} {...mechanic} />
        ) : (
          <CompareQuantities activity={activity} {...mechanic} />
        )}
      </div>

      {solved ? <PilotFeedback activity={activity} result="correct" isLast={isLast} busy={busy} onAction={onAdvance} /> : null}
    </section>
  );
}
