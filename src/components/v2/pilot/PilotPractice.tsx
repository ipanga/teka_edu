"use client";

/**
 * TEKA-V2-P03 practice stage of one activity (Phase 01 « choice » composition): help on request
 * (never a penalty), the mechanic, and Oka's bubble with the written prompt or the feedback of the
 * last answer. The mechanic stays mounted from practice to solved, so the child still sees what
 * they chose next to « Bravo ! ».
 */
import { useId, useRef, useState, type ReactNode } from "react";
import type { PilotActivity, PilotAnswer, PilotResult } from "@/shared/contracts/v2/pilot";
import { BuildCollection } from "./BuildCollection";
import { CompareQuantities } from "./CompareQuantities";
import { COPY } from "./copy";
import { GuidedPractice } from "./GuidedPractice";
import { ListenAndChoose } from "./ListenAndChoose";
import { MatchEqualSets } from "./MatchEqualSets";
import type { PilotMechanicProps } from "./mechanics";
import { OrderSequence } from "./OrderSequence";
import { usePilotPlayer } from "./PilotContext";
import { PilotFeedback } from "./PilotFeedback";
import { OkaFigure, PilotAudioHint, useOkaClass } from "./PilotFoot";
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
  /** The help panel opened or closed. The owner of the sound decides what to play. */
  onHelpToggle?: (open: boolean) => void;
  /**
   * TEKA-V2-P07D: the instruction's sound could not be played. The answers are not offered (inert, aria-disabled):
   * nothing is sent, so nothing can be judged; the player shows the adult's written instruction and « Passer sans
   * évaluer ».
   */
  locked?: boolean;
}

export function PilotPractice({ activity, lastResult, feedbackKey, solved, isLast, busy, onAnswer, onAdvance, onHelpToggle, locked = false }: PilotPracticeProps) {
  const { audio } = usePilotPlayer();
  const headingId = useId();
  const helpId = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const mechanicRef = useRef<HTMLDivElement>(null);

  const showRetry = !solved && (lastResult === "retry" || lastResult === "invalid") && dismissed !== feedbackKey;
  const disabled = busy || solved || locked;
  const okaClass = useOkaClass(solved && activity.kind !== "guided_practice" ? "cheer" : showRetry ? "think" : "neutral");

  const toggleHelp = () => {
    const open = !helpOpen;
    setHelpOpen(open);
    // The panel's text is reachable right after the button (aria-expanded); no announcement over the audio.
    onHelpToggle?.(open);
  };

  const backToActivity = () => {
    setDismissed(feedbackKey);
    audio.stop();
    mechanicRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  const mechanic = { disabled, lastResult, onAnswer };
  const prompt = <p className={styles.bubbleText}>{activity.promptFr}</p>;

  return (
    <>
      <section className="stage" aria-labelledby={headingId}>
        <div className="step step--choice">
          <h2 id={headingId} className="sr-only" tabIndex={-1} data-pilot-focus={solved || showRetry ? undefined : ""}>
            {COPY.practiceHeading}
          </h2>

          <button type="button" className="link-btn describe-btn" aria-expanded={helpOpen} aria-controls={helpId} onClick={toggleHelp}>
            <PilotIcon name="help" className="icon" />
            <span>{COPY.help}</span>
          </button>
          <div id={helpId} className={["support", styles.support].join(" ")} hidden={!helpOpen}>
            <h3 className="sr-only">{COPY.helpHeading}</h3>
            <p className={styles.bubbleText}>{activity.helpFr}</p>
          </div>
          <PilotAudioHint clipId={promptClipId(activity.key)} audio={activity.promptAudio} />

          <div ref={mechanicRef} className={styles.mechanic} data-answers-locked={locked || undefined}>
            {renderMechanic(activity, mechanic)}
          </div>
        </div>
      </section>
      <footer className={["player-foot", styles.foot].join(" ")}>
        <div className={okaClass}>
          <OkaFigure />
          {solved || showRetry ? null : <div className="bubble">{prompt}</div>}
        </div>
        {solved ? (
          <PilotFeedback activity={activity} result="correct" isLast={isLast} busy={busy} onAction={onAdvance} />
        ) : showRetry && lastResult ? (
          <PilotFeedback activity={activity} result={lastResult} isLast={isLast} busy={false} onAction={backToActivity}>
            {prompt}
          </PilotFeedback>
        ) : null}
      </footer>
    </>
  );
}

/** Exhaustive: a new kind without a component is a type error. */
function renderMechanic(activity: PilotActivity, props: Omit<PilotMechanicProps, "activity">): ReactNode {
  switch (activity.kind) {
    case "listen_and_choose":
      return <ListenAndChoose activity={activity} {...props} />;
    case "sort_by_group":
      return <SortByGroup activity={activity} {...props} />;
    case "compare_quantities":
      return <CompareQuantities activity={activity} {...props} />;
    case "order_sequence":
      return <OrderSequence activity={activity} {...props} />;
    case "build_collection":
      return <BuildCollection activity={activity} {...props} />;
    case "match_equal_sets":
      return <MatchEqualSets activity={activity} {...props} />;
    case "guided_practice":
      return <GuidedPractice activity={activity} {...props} />;
    default:
      return activity satisfies never;
  }
}
