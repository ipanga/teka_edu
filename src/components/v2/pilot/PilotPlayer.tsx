"use client";

/**
 * TEKA-V2-P03 child player for one immutable pilot lesson version (« Le jardin d’Oka »).
 *
 * Inputs are plain server data (lesson version, resolved media, persisted run snapshot) plus ONE
 * operation, `onTransition`, which a routed page binds to its API or a Server Action. The player
 * never decides correctness: it sends the answer and shows the stored outcome. See
 * docs/v2-phase03/PLAYER.md for props, rendering, focus, audio and keyboard semantics.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPilotAudioController, type PilotAudioController } from "./audio";
import { COPY } from "./copy";
import { PilotCompletion } from "./PilotCompletion";
import { PilotPlayerProvider } from "./PilotContext";
import { feedbackClipId } from "./PilotFeedback";
import { PilotIcon } from "./PilotIcon";
import { introClipId, PilotIntro } from "./PilotIntro";
import { PilotPractice, promptClipId } from "./PilotPractice";
import { isNewerSnapshot, isSnapshotCoherent, isSnapshotForLesson } from "./snapshot";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import type { PilotAnswer } from "@/shared/contracts/v2/pilot";
import type {
  PilotMediaAssets,
  PilotPlayerLesson,
  PilotRunSnapshot,
  PilotTransition,
  PilotTransitionHandler,
  PilotTransitionOutcome,
  PilotTransitionRequest,
} from "./types";
import styles from "./pilot.module.css";

export interface PilotPlayerProps {
  /** The immutable lesson version the run is pinned to (server-validated descriptor). */
  lesson: PilotPlayerLesson;
  /** The persisted run as the server last stored it. A newer one (higher revision) is adopted. */
  snapshot: PilotRunSnapshot;
  /** Every media use of the lesson, resolved by the server (keyed by mediaRefKey). */
  media: PilotMediaAssets;
  /** Stores one transition and returns the stored snapshot (API call or Server Action). */
  onTransition: PilotTransitionHandler;
  /** Told about every snapshot the player adopts (e.g. to refresh a routed parent view). */
  onSnapshotChange?: (snapshot: PilotRunSnapshot) => void;
  /** Routed actions shown in the parent part of the completion screen. */
  completionActions?: ReactNode;
  /** Heading level of the lesson title (1 when the player is the page, 2 inside a page). */
  titleLevel?: 1 | 2;
  /** Injected audio channel (tests); one is created per player otherwise. */
  audio?: PilotAudioController;
}

export function PilotPlayer({ lesson, snapshot, media, onTransition, onSnapshotChange, completionActions, titleLevel = 1, audio: injectedAudio }: PilotPlayerProps) {
  const [audio] = useState(() => injectedAudio ?? createPilotAudioController());
  const [shown, setShown] = useState(snapshot);
  const [received, setReceived] = useState(snapshot);
  const [pending, setPending] = useState<PilotTransitionRequest | null>(null);
  const [failed, setFailed] = useState<PilotTransitionRequest | null>(null);
  const [live, setLive] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const focusAfterRender = useRef(false);
  const latestRequest = useRef(0);
  const mounted = useRef(false);

  // A newer server snapshot passed as a prop (router refresh) replaces the one shown.
  if (snapshot !== received) {
    setReceived(snapshot);
    if (isNewerSnapshot(snapshot, shown)) setShown(snapshot);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Focus follows the child: after a stored transition, the new stage's [data-pilot-focus] target.
  // Never on the first render (a fresh page load keeps the browser's own focus).
  useEffect(() => {
    if (!focusAfterRender.current) return;
    focusAfterRender.current = false;
    stageRef.current?.querySelector<HTMLElement>("[data-pilot-focus]")?.focus();
  }, [shown]);

  const announce = useCallback((text: string) => {
    // A no-break space toggles so that the same sentence twice is announced twice.
    setLive((prev) => (prev === text ? `${text} ` : text));
  }, []);

  const content = lesson.content;
  const activity = shown.stage === "complete" ? undefined : content.activities[shown.activityIndex];

  /** Clip that follows a stored transition (the child's tap is the gesture that allows it). */
  const autoPlay = (next: PilotRunSnapshot) => {
    const a = next.stage === "complete" ? undefined : content.activities[next.activityIndex];
    if (!a) return;
    const ref =
      next.stage === "intro"
        ? { id: introClipId(a.key), audio: a.introAudio }
        : next.stage === "solved"
          ? { id: feedbackClipId(a.key, "correct"), audio: a.positiveAudio }
          : next.lastResult === "retry"
            ? { id: feedbackClipId(a.key, "retry"), audio: a.retryAudio }
            : next.lastResult === null
              ? { id: promptClipId(a.key), audio: a.promptAudio }
              : null;
    const asset = ref ? media.audio[mediaRefKey(ref.audio)] : undefined;
    if (ref && asset) void audio.play(ref.id, asset.src);
  };

  const send = async (request: PilotTransitionRequest) => {
    const id = ++latestRequest.current;
    audio.stop(); // a stale clip never talks over the next stage
    setFailed(null);
    setPending(request); // aria-busy on the player; no spoken "saving" for a sub-second write
    let outcome: PilotTransitionOutcome;
    try {
      outcome = await onTransition(request);
    } catch {
      outcome = { status: "unavailable" };
    }
    if (!mounted.current || id !== latestRequest.current) return; // unmounted or superseded
    setPending(null);
    if (outcome.status === "unavailable") {
      setFailed(request);
      announce(COPY.unavailable);
      return;
    }
    const next = outcome.snapshot;
    focusAfterRender.current = true;
    setShown((cur) => (isNewerSnapshot(next, cur) || next.revision === cur.revision ? next : cur));
    onSnapshotChange?.(next);
    if (outcome.status === "conflict") {
      announce(COPY.conflict);
      return;
    }
    if (isSnapshotForLesson(lesson, next) && isSnapshotCoherent(content, next)) autoPlay(next);
  };

  const transition = (t: PilotTransition) => {
    if (pending) return;
    void send({ key: shown.key, revision: shown.revision, sequence: shown.sequence + 1, transition: t });
  };

  const Title = titleLevel === 1 ? "h1" : "h2";
  const total = content.activities.length;
  const current = Math.min(shown.activityIndex + 1, total);

  let body: ReactNode;
  if (!isSnapshotForLesson(lesson, shown)) {
    body = <StateNotice text={COPY.mismatch} />;
  } else if (!isSnapshotCoherent(content, shown)) {
    body = <StateNotice text={COPY.incoherent} />;
  } else if (shown.stage === "complete" || !activity) {
    body = <PilotCompletion lesson={content} actions={completionActions} />;
  } else if (shown.stage === "intro") {
    body = <PilotIntro key={`intro:${activity.key}`} activity={activity} busy={pending !== null} onStart={() => transition({ type: "start", activityKey: activity.key })} />;
  } else {
    body = (
      <PilotPractice
        key={`practice:${activity.key}`}
        activity={activity}
        lastResult={shown.lastResult}
        feedbackKey={shown.sequence}
        solved={shown.stage === "solved"}
        isLast={shown.activityIndex === total - 1}
        busy={pending !== null}
        onAnswer={(answer: PilotAnswer) => transition({ type: "answer", activityKey: activity.key, answer })}
        onAdvance={() => transition({ type: "advance", activityKey: activity.key })}
      />
    );
  }

  return (
    <PilotPlayerProvider media={media} announce={announce} audio={audio}>
      <div className={styles.player} role="region" aria-label={COPY.playerRegion} aria-busy={pending !== null || undefined}>
        <header className={styles.header}>
          <p className={styles.brand}>
            <PilotIcon name="sprout" className={styles.brandIcon} />
            {COPY.brand}
          </p>
          <Title className={styles.title}>{content.titleFr}</Title>
          {shown.stage !== "complete" ? (
            <div className={styles.progress}>
              <span className={styles.srOnly}>{COPY.progress(current, total)}</span>
              <ol className={styles.progressDots} aria-hidden="true">
                {content.activities.map((a, i) => (
                  <li
                    key={a.key}
                    className={[styles.progressDot, i < shown.activityIndex ? styles.progressDotDone : "", i === shown.activityIndex ? styles.progressDotCurrent : ""].join(" ")}
                  />
                ))}
              </ol>
            </div>
          ) : null}
        </header>

        {failed ? (
          <div className={styles.notice}>
            <PilotIcon name="alert" className={styles.inlineIcon} />
            <p>{COPY.unavailable}</p>
            <button type="button" className={[styles.action, styles.actionSoft, styles.actionCompact].join(" ")} onClick={() => void send(failed)}>
              <PilotIcon name="retry" className={styles.actionIcon} />
              <span className={styles.actionCaption}>{COPY.resend}</span>
            </button>
          </div>
        ) : null}

        <div ref={stageRef} className={styles.stageWrap}>
          {body}
        </div>

        <p className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
          {live}
        </p>
      </div>
    </PilotPlayerProvider>
  );
}

function StateNotice({ text }: { text: string }) {
  return (
    <div className={styles.notice} role="alert">
      <PilotIcon name="alert" className={styles.inlineIcon} />
      <p>{text}</p>
    </div>
  );
}
