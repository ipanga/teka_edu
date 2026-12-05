"use client";

/**
 * « Apprendre la souris »: the Phase 01 tutorial (prototypes/v2-phase01 app/js/app.js, same
 * .teka-phase01 classes) with one added drag-and-drop step. Practice only: no request, no storage,
 * no learning history. Keyboard and touch alternatives complete every step, and the end message
 * claims mouse use only when every step was done with a mouse.
 */
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { createPilotAudioController } from "@/components/v2/pilot/audio";
import { OriginalIcon } from "@/components/v2/pilot-family/original";
import "@/components/v2/pilot-phase01/phase01.css";
import "@/components/v2/pilot-family/pilot-immersive.css";
import { BALLOON_SRC, BASKET_SRC, MOUSE_BUTTON_SRC, MOUSE_SRC, STAR_SRC } from "./art";
import { TUTORIAL_COPY as C } from "./copy";
import { clickMethod, matchingClip, nextStep, usedMouseThroughout, type ActionStep, type InputMethod, type Methods, type NarrationClip, type NarrationKey, type TutorialStep } from "./logic";
import styles from "./tutorial.module.css";

export interface MouseTutorialProps {
  /** Server-built links: the child home and the « Qui joue ? » chooser. */
  hrefs: { home: string; chooser: string };
  mascotSrc?: string | null;
  /** Clips of the private tutorial route. A missing one leaves the text and the « Son » fallback. */
  narration?: Partial<Record<NarrationKey, NarrationClip>>;
}

const ADVANCE_MS = 1200;

function NextArrow({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d="M5 12h12M12 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MouseTutorial({ hrefs, mascotSrc = null, narration }: MouseTutorialProps) {
  const [step, setStep] = useState<TutorialStep>("move");
  const [methods, setMethods] = useState<Methods>({});
  /** Restarts the step elements on « Recommencer ». */
  const [round, setRound] = useState(0);
  const [picked, setPicked] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [soundAsked, setSoundAsked] = useState(false);
  const [audio] = useState(() => createPilotAudioController());
  const heard = useSyncExternalStore(audio.subscribe, audio.getState, audio.getState);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const targetRef = useRef<HTMLButtonElement>(null);
  const sourceRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLAnchorElement>(null);
  const pointer = useRef<string | null>(null);
  const keyboard = useRef(false);
  const dragging = useRef(false);

  const succeeded = step !== "done" && methods[step] !== undefined;
  // The end has two sentences and two clips: only a real mouse run is told it can use the mouse.
  const key: NarrationKey = step !== "done" ? step : usedMouseThroughout(methods) ? "doneMouse" : "doneOther";
  const guide = C.guide[key];
  const clip = matchingClip(narration?.[key], guide);
  const clipSrc = clip?.src ?? null;
  const speaking = heard.status === "loading" || heard.status === "playing";
  const failed = heard.status === "error" || heard.status === "blocked";

  // Focus the heading first (focusing the star would « reach » it), then each step's own target.
  useEffect(() => {
    const el = step === "click" ? targetRef.current : step === "drag" ? sourceRef.current : step === "done" ? doneRef.current : headingRef.current;
    el?.focus({ preventScroll: true });
  }, [step, round]);

  useEffect(() => {
    if (clipSrc) void audio.play(step, clipSrc);
    return () => audio.stop();
  }, [audio, step, round, clipSrc]);

  useEffect(() => () => audio.dispose(), [audio]);

  useEffect(() => {
    if (!succeeded) return;
    const timer = window.setTimeout(() => {
      setStep(nextStep(step));
      setHint(null);
      setSoundAsked(false);
    }, ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [succeeded, step]);

  const succeed = (at: ActionStep, method: InputMethod) => {
    setPicked(false);
    setHint(null);
    setMethods((m) => (m[at] ? m : { ...m, [at]: method }));
  };

  const restart = () => {
    keyboard.current = false;
    pointer.current = null;
    setMethods({});
    setPicked(false);
    setHint(null);
    setSoundAsked(false);
    setStep("move");
    setRound((r) => r + 1);
  };

  const onSound = () => {
    if (speaking) audio.stop();
    else if (clipSrc) {
      audio.stop();
      void audio.play(step, clipSrc);
    } else setSoundAsked(true);
  };

  const onPointerDown = (e: PointerEvent) => {
    pointer.current = e.pointerType;
  };
  const methodOf = (e: MouseEvent) => {
    const method = clickMethod(e.detail, pointer.current);
    pointer.current = null;
    return method;
  };

  /* drag and drop: native for the mouse; « choose the star, then the basket » for touch and keyboard. */
  const pick = () => {
    if (succeeded) return;
    setPicked(true);
    setHint(C.picked);
  };
  const onSourceKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    pointer.current = null;
    pick();
  };
  const onDragStart = (e: DragEvent) => {
    dragging.current = true;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", C.star);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    // Only the star of this step: files or text dragged from elsewhere do nothing.
    if (!dragging.current) return;
    dragging.current = false;
    succeed("drag", "mouse");
  };
  const onBasket = (e: MouseEvent) => {
    const method = methodOf(e);
    if (succeeded) return;
    if (!picked) setHint(C.pickFirst);
    // Two separate clicks are not a mouse drag: recorded as the selection alternative.
    else succeed("drag", method === "keyboard" ? "keyboard" : "touch");
  };

  const bubble = succeeded ? C.success : (hint ?? guide);
  const arrow = (
    <span className="tuto-arrow" aria-hidden="true">
      <NextArrow className="icon icon--xl" />
    </span>
  );

  return (
    <div
      className="teka-phase01"
      data-pilot-immersive=""
      onKeyDown={(e) => {
        if (e.key === "Tab") keyboard.current = true;
      }}
    >
      <div className="screen screen--tutorial grade-ps" data-tuto-step={step}>
        <header className="child-bar">
          <Link className="btn btn--soft" href={hrefs.home}>
            <NextArrow className="icon" />
            <span>{C.skip}</span>
          </Link>
          <div className="bar-actions">
            <button type="button" className="ctl" aria-label={speaking ? C.soundStop : C.soundListen} onClick={onSound}>
              <OriginalIcon name={speaking ? "mute" : "sound"} className="icon icon--lg" />
              <span className="ctl__label">{C.sound}</span>
            </button>
            <Link className="btn btn--parent" href={hrefs.chooser} aria-label={C.home}>
              <OriginalIcon name="people" />
              <span>{C.home}</span>
            </Link>
          </div>
        </header>
        <h1 className="sr-only" tabIndex={-1} ref={headingRef}>
          {C.title}
        </h1>
        {failed || soundAsked ? (
          <div className="nosound" role="region" aria-label={C.soundRegion}>
            <span className="nosound__icon" aria-hidden="true">
              <OriginalIcon name="mute" className="icon icon--xl" />
            </span>
            <p className="nosound__text" role="status">
              {failed ? C.soundFailed : C.soundMissing} {guide}
            </p>
            {failed && clipSrc ? (
              <div className="nosound__actions">
                <button type="button" className="btn btn--primary" onClick={onSound}>
                  <OriginalIcon name="sound" className="icon icon--lg" />
                  <span>{C.soundRetry}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="tuto-stage" key={`${round}:${step}`}>
          {step === "move" ? (
            <>
              <div className="tuto-model">
                <img src={MOUSE_SRC} alt={C.mouseAlt} />
                {arrow}
              </div>
              <button
                ref={targetRef}
                type="button"
                className={`tuto-target tuto-target--star${succeeded ? " is-hit" : ""}`}
                aria-label={C.star}
                onPointerDown={onPointerDown}
                onPointerEnter={(e) => succeed("move", e.pointerType === "mouse" ? "mouse" : "touch")}
                onClick={(e) => succeed("move", methodOf(e))}
                // As in the original: reaching the star with Tab counts.
                onFocus={() => {
                  if (keyboard.current) succeed("move", "keyboard");
                }}
              >
                <img src={STAR_SRC} alt="" />
              </button>
            </>
          ) : null}

          {step === "click" ? (
            <>
              <div className="tuto-model">
                <img src={MOUSE_BUTTON_SRC} alt={C.mouseButtonAlt} />
                <span className="tuto-click" aria-hidden="true">
                  {C.clickWord}
                </span>
              </div>
              <button
                ref={targetRef}
                type="button"
                className={`tuto-target tuto-target--balloon${succeeded ? " is-popped" : ""}`}
                aria-label={C.balloon}
                // aria-disabled, not disabled: focus stays on the balloon until the next step.
                aria-disabled={succeeded}
                onPointerDown={onPointerDown}
                onClick={(e) => succeed("click", methodOf(e))}
              >
                <img src={BALLOON_SRC} alt="" />
              </button>
            </>
          ) : null}

          {step === "drag" ? (
            <>
              {/* A div: draggable <button> elements do not drag in every browser. */}
              <div
                ref={sourceRef}
                role="button"
                tabIndex={0}
                className={`tuto-target tuto-target--star${picked ? " is-hit" : ""}`}
                aria-label={C.star}
                aria-pressed={picked}
                draggable={!succeeded}
                onDragStart={onDragStart}
                onDragEnd={() => {
                  dragging.current = false;
                }}
                onPointerDown={onPointerDown}
                onClick={pick}
                onKeyDown={onSourceKey}
              >
                {succeeded ? null : <img src={STAR_SRC} alt="" draggable={false} />}
              </div>
              {arrow}
              <button
                type="button"
                className={`tuto-target${succeeded ? " is-hit" : ""}`}
                aria-label={C.basket}
                onDragOver={(e) => e.preventDefault()}
                onDrop={onDrop}
                onPointerDown={onPointerDown}
                onClick={onBasket}
              >
                <img src={succeeded ? STAR_SRC : BASKET_SRC} alt="" draggable={false} />
              </button>
            </>
          ) : null}

          {step === "done" ? (
            <div className="tuto-done">
              {mascotSrc ? (
                <div className="visual" aria-hidden="true">
                  <img src={mascotSrc} alt="" draggable={false} />
                </div>
              ) : null}
              <Link ref={doneRef} className="btn btn--primary btn--xl" href={hrefs.home}>
                <OriginalIcon name="play" className="icon icon--lg" />
                <span>{C.play}</span>
              </Link>
              <button type="button" className="btn btn--soft" onClick={restart}>
                <OriginalIcon name="restart" />
                <span>{C.replay}</span>
              </button>
            </div>
          ) : null}
        </div>

        <footer className={`player-foot ${styles.foot}`}>
          <div className="mascot">
            <div className="mascot__figure" aria-hidden="true">
              {mascotSrc ? <img className="mascot__base" src={mascotSrc} alt="" draggable={false} /> : null}
            </div>
            <p className="bubble" role="status">
              {bubble}
            </p>
          </div>
          {step === "done" ? null : <p className={`muted ${styles.alternative}`}>{C.alternative}</p>}
        </footer>
      </div>
    </div>
  );
}
