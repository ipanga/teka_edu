"use client";

/**
 * TEKA-V2-P03 player context: resolved media, the single audio channel and the status announcer,
 * shared by the stage and mechanic components. Building blocks can also be used outside
 * <PilotPlayer> by wrapping them in <PilotPlayerProvider>.
 */
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { mediaRefKey, type MediaRef } from "@/shared/contracts/v2/media";
import { createPilotAudioController, type PilotAudioController, type PilotAudioState } from "./audio";
import type { PilotAudioAsset, PilotIllustrationAsset, PilotMediaAssets } from "./types";

export interface PilotPlayerContextValue {
  media: PilotMediaAssets;
  audio: PilotAudioController;
  /** Polite status message for assistive technologies (repeating the same text re-announces it). */
  announce: (message: string) => void;
}

const PilotPlayerContext = createContext<PilotPlayerContextValue | null>(null);

export function PilotPlayerProvider({
  media,
  announce,
  audio,
  children,
}: {
  media: PilotMediaAssets;
  announce: (message: string) => void;
  /** Injected for tests or a shared channel; one is created per provider otherwise. */
  audio?: PilotAudioController;
  children: ReactNode;
}) {
  const [own] = useState(() => audio ?? createPilotAudioController());
  // Stop the sound when the player leaves the page; the controller stays usable (Strict Mode remount).
  useEffect(() => () => own.dispose(), [own]);
  return <PilotPlayerContext value={{ media, audio: own, announce }}>{children}</PilotPlayerContext>;
}

export function usePilotPlayer(): PilotPlayerContextValue {
  const value = useContext(PilotPlayerContext);
  if (!value) throw new Error("PilotPlayerProvider missing");
  return value;
}

const IDLE_STATE: PilotAudioState = { clipId: null, status: "idle" };

/** Live audio state (idle on the server: nothing ever plays before hydration). */
export function usePilotAudioState(): PilotAudioState {
  const { audio } = usePilotPlayer();
  return useSyncExternalStore(audio.subscribe, audio.getState, () => IDLE_STATE);
}

export function useIllustration(ref: MediaRef): PilotIllustrationAsset | null {
  return usePilotPlayer().media.illustrations[mediaRefKey(ref)] ?? null;
}

export function useAudioAsset(ref: MediaRef): PilotAudioAsset | null {
  return usePilotPlayer().media.audio[mediaRefKey(ref)] ?? null;
}
