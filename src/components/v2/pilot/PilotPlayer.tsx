"use client";

/**
 * TEKA-V2-P03 child player for one immutable pilot lesson version (« Le jardin d’Oka »), in the
 * Phase 01 lesson composition: game bar (pause, progress, replay, mute), stage, Oka's bubble.
 *
 * Inputs are plain server data (lesson version, resolved media, persisted run snapshot) plus ONE
 * operation, `onTransition`, which a routed page binds to its API or a Server Action. The player
 * never decides correctness: it sends the answer and shows the stored outcome. See
 * docs/v2-phase03/PLAYER.md for props, rendering, focus, audio and keyboard semantics.
 */
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import "@/components/v2/pilot-phase01/phase01.css";
import { pilotAnswerGate, pilotAssessmentClass } from "./assessment";
import { createPilotAudioController, type PilotAudioController } from "./audio";
import { COPY } from "./copy";
import { PilotCompletion } from "./PilotCompletion";
import { PilotPlayerProvider } from "./PilotContext";
import { feedbackClipId } from "./PilotFeedback";
import { OkaContext, OkaFigure } from "./PilotFoot";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import { introClipId, PilotIntro } from "./PilotIntro";
import { helpClipId, PilotPractice, promptClipId } from "./PilotPractice";
import { isNewerSnapshot, isSnapshotCoherent, isSnapshotForLesson } from "./snapshot";
import { mediaRefKey, type MediaRef } from "@/shared/contracts/v2/media";
import type { PilotActivity, PilotAnswer } from "@/shared/contracts/v2/pilot";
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
  /** Routed actions shown on the completion screen. */
  completionActions?: ReactNode;
  /** Heading level of the lesson title (1 when the player is the page, 2 inside a page). */
  titleLevel?: 1 | 2;
  /** Injected audio channel (tests); one is created per player otherwise. */
  audio?: PilotAudioController;
  /** Same-origin picture of Oka, supplied by the routed page. Without it only the bubble is drawn. */
  mascotSrc?: string;
  /**
   * Leave the game (run kept). Adds « Quitter le jeu » to the pause dialog, and is what « Terminer »
   * of the no-sound panel does; without it the dialog only resumes and « Terminer » just pauses.
   */
  onExit?: () => void;
}

type Clip = { id: string; src: string };

export function PilotPlayer({ lesson, snapshot, media, onTransition, onSnapshotChange, completionActions, titleLevel = 1, audio: injectedAudio, mascotSrc, onExit }: PilotPlayerProps) {
  const [audio] = useState(() => injectedAudio ?? createPilotAudioController());
  const [shown, setShown] = useState(snapshot);
  const [received, setReceived] = useState(snapshot);
  const [pending, setPending] = useState<PilotTransitionRequest | null>(null);
  const [failed, setFailed] = useState<PilotTransitionRequest | null>(null);
  const [live, setLive] = useState("");
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [helpFor, setHelpFor] = useState<string | null>(null);
  const [exampleOpen, setExampleOpen] = useState(false);
  // TEKA-V2-P07D: the activity whose instruction (prompt) sound could not be played. Answers are never sent while the
  // instruction is unheard (not-assessed rule); the activities passed without a result come with the stored snapshot.
  const [unheard, setUnheard] = useState<string | null>(null);
  // TEKA-V2-P07D.1 (owner order §3): "<run key>:<activity key>" of the audio-dependent activity whose instruction was heard
  // TO ITS END in this session. Until then its answers stay closed (a reload or a new run asks to listen again).
  const [heard, setHeard] = useState<string | null>(null);
  const replayHintId = useId();
  const exampleId = useId();
  const sound = useSyncExternalStore(audio.subscribe, audio.getState, audio.getState);
  const screenRef = useRef<HTMLDivElement>(null);
  const pauseRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const focusAfterRender = useRef(false);
  const latestRequest = useRef(0);
  const mounted = useRef(false);
  // Read after an await (a transition being saved), so they are refs beside the state.
  const pausedRef = useRef(false);
  const mutedRef = useRef(false);
  const wasPaused = useRef(false);
  const lastClip = useRef<Clip | null>(null);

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
    screenRef.current?.querySelector<HTMLElement>("[data-pilot-focus]")?.focus();
  }, [shown]);

  const announce = useCallback((text: string) => {
    // A no-break space toggles so that the same sentence twice is announced twice.
    setLive((prev) => (prev === text ? `${text} ` : text));
  }, []);

  const content = lesson.content;
  const activity = shown.stage === "complete" ? undefined : content.activities[shown.activityIndex];
  const complete = shown.stage === "complete";

  // The instruction is unheard once its clip ends in a final error (automatic reloads spent), heard again once it plays.
  if (activity && sound.clipId === promptClipId(activity.key)) {
    if (sound.status === "error" && unheard !== activity.key) setUnheard(activity.key);
    else if (sound.status === "playing" && unheard === activity.key) setUnheard(null);
  }
  // Heard = the instruction clip reached its end (never a stop, a pause, an error or a mute).
  const runActivity = activity ? `${shown.key}:${activity.key}` : null;
  if (activity && runActivity !== null && sound.ended === promptClipId(activity.key) && heard !== runActivity) setHeard(runActivity);

  const clipOf = (id: string, ref: MediaRef): Clip | null => {
    const asset = media.audio[mediaRefKey(ref)];
    return asset ? { id, src: asset.src } : null;
  };

  /** Plays from the start. Stopping first reloads the source, so a clip that failed can be retried. */
  const playClip = (clip: Clip) => {
    lastClip.current = clip;
    audio.stop();
    void audio.play(clip.id, clip.src);
  };

  /** Clip that follows a stored transition (the child's tap is the gesture that allows it). */
  const autoPlay = (next: PilotRunSnapshot) => {
    const a = next.stage === "complete" ? undefined : content.activities[next.activityIndex];
    if (!a || mutedRef.current || pausedRef.current) return;
    const clip =
      next.stage === "intro"
        ? clipOf(introClipId(a.key), a.introAudio)
        : next.stage === "solved"
          ? clipOf(feedbackClipId(a.key, "correct"), a.positiveAudio)
          : next.lastResult === "retry"
            ? clipOf(feedbackClipId(a.key, "retry"), a.retryAudio)
            : next.lastResult === null
              ? clipOf(promptClipId(a.key), a.promptAudio)
              : null;
    if (clip) playClip(clip);
  };

  /** What « Réécouter » says in the current phase: introduction, praise, the open help or the prompt. */
  const phaseClip: Clip | null = !activity
    ? null
    : shown.stage === "intro"
      ? clipOf(introClipId(activity.key), activity.introAudio)
      : shown.stage === "solved"
        ? clipOf(feedbackClipId(activity.key, "correct"), activity.positiveAudio)
        : helpFor === activity.key
          ? clipOf(helpClipId(activity.key), activity.helpAudio)
          : clipOf(promptClipId(activity.key), activity.promptAudio);

  const setSound = (on: boolean) => {
    if (on) setExampleOpen(false);
    mutedRef.current = !on;
    setMuted(!on);
  };

  /** An explicit request to hear something also turns the sound back on. */
  const listen = (clip: Clip) => {
    setSound(true);
    playClip(clip);
  };

  const toggleMute = () => {
    if (!muted) {
      audio.stop();
      setSound(false);
    } else if (phaseClip) {
      listen(phaseClip);
    } else {
      setSound(true);
    }
  };

  const toggleHelp = (open: boolean) => {
    if (!activity) return;
    setHelpFor(open ? activity.key : null);
    const clip = clipOf(helpClipId(activity.key), activity.helpAudio);
    if (open) {
      if (clip && !muted) playClip(clip);
    } else if (audio.getState().clipId === helpClipId(activity.key)) {
      audio.stop();
    }
  };

  const pause = useCallback(() => {
    audio.stop();
    pausedRef.current = true;
    setPaused(true);
  }, [audio]);

  /** « Terminer » without sound: leave as the pause dialog does. The run is already stored. */
  const stopPlaying = () => {
    if (!onExit) {
      pause();
      return;
    }
    audio.stop();
    onExit();
  };

  const resume = () => {
    pausedRef.current = false;
    setPaused(false);
    if (phaseClip && !muted) playClip(phaseClip);
  };

  useEffect(() => {
    const onHidden = () => {
      if (document.hidden && !complete) pause();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [complete, pause]);

  // While paused everything behind the dialog is inert; focus returns to the control that opened it.
  useEffect(() => {
    for (const el of screenRef.current?.children ?? []) {
      if (el !== overlayRef.current) el.toggleAttribute("inert", paused);
    }
    if (paused && !wasPaused.current) overlayRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    if (!paused && wasPaused.current) pauseRef.current?.focus();
    wasPaused.current = paused;
  }, [paused, shown]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // The sorting board consumes Escape first (it puts the picked image down).
    if (e.key === "Escape" && !e.defaultPrevented && !paused && !complete) {
      e.preventDefault();
      pause();
    }
  };

  const onDialogKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      resume();
    } else if (e.key === "Tab") {
      const f = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
      const i = f.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
    }
  };

  const send = async (request: PilotTransitionRequest) => {
    const id = ++latestRequest.current;
    audio.stop(); // a stale clip never talks over the next stage
    setFailed(null);
    if (request.transition.type !== "answer") {
      setHelpFor(null);
      setExampleOpen(false);
    }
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
  const playable = isSnapshotForLesson(lesson, shown) && isSnapshotCoherent(content, shown);
  const onIntro = playable && shown.stage === "intro" && activity !== undefined;
  // Assessment policy (TEKA-V2-P07D not-assessed rule, refined by 07-D.1 §3; classes in ./assessment.ts):
  // - audio_dependent: the answers open only once the instruction clip has been heard to its end in this session. Missing
  //   clip, final playback error or a VOLUNTARY MUTE: the adult reads the written instruction, retries / restores the
  //   sound, or passes the activity without a result. While the instruction is loading or playing, the answers wait.
  // - visual: never locked by sound; a missing or failed instruction shows the written instruction for the adult.
  // - adult_guided (guided_practice): never judged; unchanged.
  const inPractice = playable && shown.stage === "practice" && activity !== undefined;
  const assessment = activity ? pilotAssessmentClass(activity) : null;
  const promptMissing = activity !== undefined && media.audio[mediaRefKey(activity.promptAudio)] === undefined;
  const promptFailed = activity !== undefined && unheard === activity.key;
  const promptBusy = activity !== undefined && sound.clipId === promptClipId(activity.key) && (sound.status === "loading" || sound.status === "playing");
  // soundUnavailable: locked and the sound cannot be heard now (written instruction, retry / restore, skip). listenFirst:
  // locked, sound available, instruction not playing (reload, refused autoplay, another clip played): « Écouter la consigne ».
  const { answersLocked, soundUnavailable, listenFirst, visualNoSound } = pilotAnswerGate({
    assessment: inPractice ? assessment : null,
    heard: heard === runActivity,
    promptMissing,
    promptFailed,
    muted,
    promptBusy,
  });
  const promptClip = activity ? clipOf(promptClipId(activity.key), activity.promptAudio) : null;
  const firstPicture = content.activities[0]?.introIllustration;

  let body: ReactNode;
  if (!isSnapshotForLesson(lesson, shown)) {
    body = <StateNotice text={COPY.mismatch} />;
  } else if (!isSnapshotCoherent(content, shown)) {
    body = <StateNotice text={COPY.incoherent} />;
  } else if (shown.stage === "complete" || !activity) {
    body = (
      <PilotCompletion
        lesson={content}
        actions={completionActions}
        notAssessed={shown.notAssessed}
        assessedCount={Math.max(content.activities.filter((a) => a.kind !== "guided_practice").length - (shown.notAssessed?.length ?? 0), 0)}
        art={
          firstPicture && media.illustrations[mediaRefKey(firstPicture)] ? (
            <span className={["visual", "visual--image", styles.block].join(" ")}>
              <PilotImage image={firstPicture} fallbackFr={content.titleFr} decorative />
            </span>
          ) : null
        }
      />
    );
  } else if (shown.stage === "intro") {
    body = (
      <PilotIntro
        key={`intro:${activity.key}`}
        activity={activity}
        busy={pending !== null}
        onStart={() => transition({ type: "start", activityKey: activity.key })}
        title={<Title className="step-title">{content.titleFr}</Title>}
      />
    );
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
        onHelpToggle={toggleHelp}
        locked={answersLocked}
      />
    );
  }

  const soundFailed = sound.status === "error";
  const silent = !complete && (muted || soundFailed || soundUnavailable || listenFirst || visualNoSound);
  // The written words the sound should have said, for the accompanying adult: the instruction when it cannot be heard
  // (an audio-dependent one even when muted on purpose: same fallback), else the failed clip's words.
  const adultText = (soundUnavailable || visualNoSound) && activity ? activity.promptFr : soundFailed ? clipText(activity, sound.clipId) : null;
  // A final error always follows a clip that was played (lastClip), so it can be tried again.
  const canRetrySound = soundFailed || ((soundUnavailable || visualNoSound) && !muted && promptClip !== null);
  const panelText = soundFailed
    ? COPY.audioError
    : promptMissing && (soundUnavailable || visualNoSound)
      ? COPY.audioMissing
      : muted
        ? soundUnavailable
          ? COPY.soundMutedListening
          : COPY.soundMuted
        : listenFirst
          ? COPY.listenFirst
          : COPY.audioError;

  return (
    <PilotPlayerProvider media={media} announce={announce} audio={audio}>
      <OkaContext value={{ src: mascotSrc, speaking: sound.status === "playing" }}>
        <div className="teka-phase01" role="region" aria-label={COPY.playerRegion} aria-busy={pending !== null || undefined}>
          {/* One grade-ps class for every level: the reference's yellow game bar. */}
          <div
            ref={screenRef}
            className="screen screen--player grade-ps"
            data-silent={silent || failed !== null}
            data-audio-unavailable={soundUnavailable || undefined}
            data-awaiting-instruction={answersLocked && !soundUnavailable ? "" : undefined}
            data-assessment={inPractice && assessment ? assessment : undefined}
            onKeyDown={onKeyDown}
          >
            <p className="sr-only">{COPY.brand}</p>
            {onIntro ? null : <Title className="sr-only">{content.titleFr}</Title>}
            <header className="player-bar">
              <button ref={pauseRef} type="button" className="ctl ctl--pause" aria-label={COPY.pauseTitle} disabled={complete || !playable} onClick={pause}>
                <PilotIcon name="pause" className="icon icon--lg" />
                <span className="ctl__label">{COPY.pauseTitle}</span>
              </button>
              <div>
                {complete ? null : <span className="sr-only">{COPY.progress(current, total)}</span>}
                <ol className="dots" aria-hidden="true">
                  {content.activities.map((a, i) => (
                    <li
                      key={a.key}
                      className={[
                        "dot",
                        complete || i < shown.activityIndex || (i === shown.activityIndex && shown.stage === "solved") ? "is-done" : "",
                        // As in the reference, nothing is current on the opening introduction.
                        !complete && i === shown.activityIndex && !(shown.stage === "intro" && i === 0) ? "is-current" : "",
                      ].join(" ")}
                    />
                  ))}
                </ol>
              </div>
              <div className="ctl-group">
                {complete || !playable ? null : (
                  <button
                    type="button"
                    className="ctl ctl--replay"
                    aria-label={COPY.listen}
                    aria-describedby={replayHintId}
                    aria-disabled={phaseClip === null ? true : undefined}
                    data-audio-status={phaseClip && sound.clipId === phaseClip.id ? sound.status : "idle"}
                    data-audio-retry={phaseClip && sound.clipId === phaseClip.id ? sound.retry : undefined}
                    onClick={() => (phaseClip ? listen(phaseClip) : announce(COPY.audioMissing))}
                  >
                    <PilotIcon name="replay" className="icon icon--lg" />
                    <span className="ctl__label">{COPY.listen}</span>
                  </button>
                )}
                <span id={replayHintId} className="sr-only">
                  {COPY.listenDescription}
                </span>
                <button type="button" className="ctl ctl--mute" aria-pressed={muted} aria-label={muted ? COPY.soundOff : COPY.muteSound} onClick={toggleMute}>
                  <PilotIcon name={muted ? "mute" : "speaker"} className="icon icon--lg" />
                  <span className="ctl__label">{muted ? COPY.soundOff : COPY.sound}</span>
                </button>
              </div>
            </header>

            {/* One panel at most: both use the reference's second grid row. */}
            {failed ? (
              <div className="nosound">
                <span className="nosound__icon" aria-hidden="true">
                  <PilotIcon name="alert" className="icon icon--lg" />
                </span>
                <p className="nosound__text">{COPY.unavailable}</p>
                <div className="nosound__actions">
                  <button type="button" className="btn btn--soft" onClick={() => void send(failed)}>
                    <PilotIcon name="retry" className="icon icon--lg" />
                    <span>{COPY.resend}</span>
                  </button>
                </div>
              </div>
            ) : silent ? (
              <div className="nosound" role="region" aria-label={COPY.noSoundRegion}>
                <span className="nosound__icon" aria-hidden="true">
                  <PilotIcon name="mute" className="icon icon--xl" />
                </span>
                <p className="nosound__text" role="status">
                  {panelText}
                </p>
                <div className="nosound__actions">
                  {listenFirst && promptClip ? (
                    // The instruction has not been heard yet (reload, refused autoplay): play it; the answers open at its end.
                    <button type="button" className="btn btn--primary" onClick={() => listen(promptClip)}>
                      <PilotIcon name="speaker" className="icon icon--lg" />
                      <span>{COPY.listenInstruction}</span>
                    </button>
                  ) : soundFailed || ((soundUnavailable || visualNoSound) && !muted) ? (
                    canRetrySound ? (
                      // « Réessayer le son »: the failed clip (or the unheard instruction) again, with a fresh retry budget.
                      <button type="button" className="btn btn--primary" onClick={() => {
                        const clip = soundFailed ? lastClip.current : promptClip;
                        if (clip) listen(clip);
                      }}>
                        <PilotIcon name="retry" className="icon icon--lg" />
                        <span>{COPY.retrySound}</span>
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => {
                        // After a mute the current phase is said again.
                        if (phaseClip) listen(phaseClip);
                        else setSound(true);
                      }}
                    >
                      <PilotIcon name="speaker" className="icon icon--lg" />
                      <span>{COPY.restoreSound}</span>
                    </button>
                  )}
                  {soundUnavailable && activity ? (
                    <button
                      type="button"
                      className="btn btn--soft"
                      aria-disabled={pending !== null || undefined}
                      onClick={() => pending === null && transition({ type: "skip", activityKey: activity.key, reason: "audio_unavailable" })}
                    >
                      <PilotIcon name="next" className="icon icon--lg" />
                      <span>{COPY.skipNotAssessed}</span>
                    </button>
                  ) : null}
                  {activity ? (
                    <button type="button" className="btn btn--soft" aria-expanded={exampleOpen} aria-controls={exampleId} onClick={() => setExampleOpen((open) => !open)}>
                      <PilotIcon name="books" className="icon icon--lg" />
                      <span>{COPY.example}</span>
                    </button>
                  ) : null}
                  <button type="button" className="btn btn--soft" aria-label={COPY.stopName} onClick={stopPlaying}>
                    <PilotIcon name="home" className="icon icon--lg" />
                    <span>{COPY.stop}</span>
                  </button>
                </div>
                {adultText ? (
                  <section className={["nosound__adult", styles.adult].join(" ")} aria-label={COPY.adultRegion} data-adult-fallback="">
                    <h3 className={styles.adultHeading}>{COPY.adultHeading}</h3>
                    <p className={styles.adultLead}>{COPY.adultRead}</p>
                    <blockquote className={styles.adultText}>
                      <p>{adultText}</p>
                    </blockquote>
                    {soundUnavailable ? <p className={styles.adultNote}>{muted ? COPY.notAssessedNoteMuted : COPY.notAssessedNote}</p> : visualNoSound ? <p className={styles.adultNote}>{COPY.visualAdultNote}</p> : null}
                  </section>
                ) : null}
                {activity ? (
                  // The activity's own worked introduction, shown again: nothing is saved or advanced.
                  <div id={exampleId} className={["nosound__example", styles.example].join(" ")} role="group" aria-label={COPY.exampleRegion} hidden={!exampleOpen}>
                    {exampleOpen ? (
                      <>
                        <div className="visual visual--image">
                          <PilotImage image={activity.introIllustration} fallbackFr={activity.introFr} />
                        </div>
                        {media.illustrations[mediaRefKey(activity.introIllustration)] ? <p className={styles.bubbleText}>{activity.introFr}</p> : null}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {body}

            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {live}
            </p>

            {paused ? (
              <div ref={overlayRef} className="overlay" role="dialog" aria-modal="true" aria-label={COPY.pauseTitle} onKeyDown={onDialogKeyDown}>
                <div className="overlay__card">
                  <OkaFigure />
                  <h2>{COPY.pauseTitle}</h2>
                  <p className="overlay__text">{COPY.pauseText}</p>
                  <div className="overlay__actions">
                    <button type="button" className="btn btn--primary btn--xl" onClick={resume}>
                      <PilotIcon name="play" className="icon icon--lg" />
                      <span>{COPY.resume}</span>
                    </button>
                    {onExit ? (
                      <button type="button" className="btn btn--quiet btn--xl" onClick={onExit}>
                        <PilotIcon name="home" className="icon icon--lg" />
                        <span>{COPY.quit}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </OkaContext>
    </PilotPlayerProvider>
  );
}

/** The written words of one clip of `activity` (null: not one of its clips). */
function clipText(activity: PilotActivity | undefined, clipId: string | null): string | null {
  if (!activity || clipId === null) return null;
  const k = activity.key;
  if (clipId === introClipId(k)) return activity.introFr;
  if (clipId === promptClipId(k)) return activity.promptFr;
  if (clipId === helpClipId(k)) return activity.helpFr;
  if (clipId === feedbackClipId(k, "correct")) return activity.positiveFr;
  if (clipId === feedbackClipId(k, "retry")) return activity.retryFr;
  return null;
}

/** A run that cannot be played: said in the stage, where the activity would be. */
function StateNotice({ text }: { text: string }) {
  return (
    <div className="stage" role="alert">
      <div className="step">
        <PilotIcon name="alert" className="icon icon--xl" />
        <p>{text}</p>
      </div>
    </div>
  );
}
