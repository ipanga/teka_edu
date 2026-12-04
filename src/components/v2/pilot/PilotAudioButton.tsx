"use client";

/**
 * TEKA-V2-P03 speaker control: one French clip, play / pause / resume on the single audio channel.
 * Playing any other clip cancels this one. The visible caption is the accessible name. Failure
 * states are shown next to the button and announced; the French text stays on screen anyway.
 */
import { useId } from "react";
import type { MediaRef } from "@/shared/contracts/v2/media";
import { COPY } from "./copy";
import { useAudioAsset, usePilotAudioState, usePilotPlayer } from "./PilotContext";
import { PilotIcon } from "./PilotIcon";
import styles from "./pilot.module.css";

export interface PilotAudioButtonProps {
  /** Stable id of this clip within the player, e.g. "prompt:<activityKey>". */
  clipId: string;
  audio: MediaRef;
  /** "large": the main speaker of a stage; "small": secondary (help, feedback). */
  size?: "large" | "small";
  /** Caption when idle: "Écouter" (default) or "Réécouter". */
  idleLabel?: string;
}

export function PilotAudioButton({ clipId, audio, size = "small", idleLabel = COPY.listen }: PilotAudioButtonProps) {
  const { audio: channel, announce } = usePilotPlayer();
  const asset = useAudioAsset(audio);
  const state = usePilotAudioState();
  const statusId = useId();

  const mine = state.clipId === clipId;
  const status = mine ? state.status : "idle";
  const active = status === "playing" || status === "loading";
  const caption = active ? COPY.pause : status === "paused" ? COPY.resume : idleLabel;
  const message =
    asset === null ? COPY.audioMissing : status === "blocked" ? COPY.audioBlocked : status === "error" ? COPY.audioError : status === "loading" ? COPY.audioLoading : null;

  const onClick = () => {
    if (!asset) {
      announce(COPY.audioMissing);
      return;
    }
    void channel.toggle(clipId, asset.src).then(() => {
      const after = channel.getState();
      if (after.clipId === clipId && after.status === "error") announce(COPY.audioError);
    });
  };

  return (
    <div className={styles.audioControl}>
      <button
        type="button"
        className={[styles.audioButton, size === "large" ? styles.audioButtonLarge : "", active ? styles.audioButtonActive : "", status === "blocked" ? styles.audioButtonInvite : ""].join(" ")}
        onClick={onClick}
        aria-describedby={message ? statusId : undefined}
        aria-disabled={asset === null ? true : undefined}
        data-audio-status={status}
      >
        <PilotIcon name={active ? "pause" : status !== "paused" && idleLabel === COPY.listenAgain ? "replay" : "speaker"} className={styles.audioIcon} />
        {active ? (
          <span className={styles.waves} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        ) : null}
        <span className={styles.audioCaption}>{caption}</span>
      </button>
      {message ? (
        <p id={statusId} className={styles.audioStatus}>
          {message}
        </p>
      ) : null}
    </div>
  );
}
