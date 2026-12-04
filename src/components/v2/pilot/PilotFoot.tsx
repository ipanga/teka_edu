"use client";

/**
 * TEKA-V2-P03 Oka and the written notices of a Phase 01 player screen. Oka is drawn only when the
 * routed page supplies `mascotSrc`; the speech bubble beside it is always there, so the lesson
 * stays usable without any media.
 */
import { createContext, useContext } from "react";
import type { MediaRef } from "@/shared/contracts/v2/media";
import { COPY } from "./copy";
import { useAudioAsset, usePilotAudioState } from "./PilotContext";
import styles from "./pilot.module.css";

export type OkaPose = "neutral" | "wave" | "cheer" | "think" | "rest";

export const OkaContext = createContext<{ src?: string | undefined; speaking: boolean }>({ speaking: false });

export function OkaFigure() {
  const { src } = useContext(OkaContext);
  if (!src) return null;
  return (
    <div className="mascot__figure" aria-hidden="true">
      <img className={["mascot__base", styles.okaImage].join(" ")} src={src} alt="" draggable={false} />
    </div>
  );
}

export function useOkaClass(pose: OkaPose): string {
  const { speaking } = useContext(OkaContext);
  return ["mascot", "mascot--md", speaking && pose === "neutral" ? "is-speaking" : "", styles.oka].join(" ");
}

/** Written notice when the passage has no sound, or the browser waits for a tap to play it. */
export function PilotAudioHint({ clipId, audio }: { clipId: string; audio: MediaRef }) {
  const asset = useAudioAsset(audio);
  const state = usePilotAudioState();
  const message = asset === null ? COPY.audioMissing : state.clipId === clipId && state.status === "blocked" ? COPY.audioBlocked : null;
  return message ? <p className={["muted", styles.hint].join(" ")}>{message}</p> : null;
}
