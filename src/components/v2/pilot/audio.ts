/**
 * TEKA-V2-P03 single-channel audio controller for the child player. Framework-free so it can be
 * unit tested with a fake element.
 *
 * - ONE audio element for the whole player, created lazily on the first play (never during
 *   server rendering). Reusing it keeps the browser's gesture unlock across clips.
 * - Only one clip at a time: play() of any clip cancels the previous one; a late promise or
 *   event from a cancelled clip is ignored (each play has a token).
 * - play() may be refused (autoplay without a gesture: "blocked") or fail ("error"); both are
 *   states the UI shows, never exceptions.
 */

export type PilotAudioStatus = "idle" | "loading" | "playing" | "paused" | "blocked" | "error";

export interface PilotAudioState {
  /** The clip the status refers to (a caller-chosen id, e.g. "intro:<activityKey>"), or null. */
  clipId: string | null;
  status: PilotAudioStatus;
}

/** The subset of HTMLAudioElement the controller uses. */
export interface PilotAudioElement {
  src: string;
  currentTime: number;
  preload: string;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** Property signatures (not methods): every member is a bound closure, safe to pass around. */
export interface PilotAudioController {
  getState: () => PilotAudioState;
  subscribe: (listener: () => void) => () => void;
  /** Play `src` as `clipId` from the start, cancelling whatever was playing. */
  play: (clipId: string, src: string) => Promise<void>;
  /** Pause the current clip (keeps its position). */
  pause: () => void;
  /** Playing/loading `clipId` → pause; paused `clipId` → resume; anything else → play from the start. */
  toggle: (clipId: string, src: string) => Promise<void>;
  /** Stop and forget the current clip (stage change, unmount). */
  stop: () => void;
  /** Stop and release the element; the controller can still be used again afterwards. */
  dispose: () => void;
}

const IDLE: PilotAudioState = Object.freeze({ clipId: null, status: "idle" });

function defaultFactory(): PilotAudioElement | null {
  if (typeof window === "undefined" || typeof window.Audio !== "function") return null;
  return new window.Audio();
}

export function createPilotAudioController(factory: () => PilotAudioElement | null = defaultFactory): PilotAudioController {
  let el: PilotAudioElement | null = null;
  let state: PilotAudioState = IDLE;
  let token = 0;
  let currentSrc: string | null = null;
  const listeners = new Set<() => void>();

  const set = (next: PilotAudioState) => {
    if (next.clipId === state.clipId && next.status === state.status) return;
    state = next.status === "idle" && next.clipId === null ? IDLE : next;
    for (const l of listeners) l();
  };

  const onPlaying = () => {
    if (state.clipId !== null) set({ clipId: state.clipId, status: "playing" });
  };
  const onEnded = () => {
    if (state.clipId !== null) set(IDLE);
  };
  const onError = () => {
    // An error of an element without a source (after stop) is not a clip error.
    if (state.clipId !== null && currentSrc !== null) set({ clipId: state.clipId, status: "error" });
  };
  const EVENTS: [string, () => void][] = [
    ["playing", onPlaying],
    ["ended", onEnded],
    ["error", onError],
  ];

  const element = (): PilotAudioElement | null => {
    if (el) return el;
    el = factory();
    if (el) {
      el.preload = "auto";
      for (const [type, fn] of EVENTS) el.addEventListener(type, fn);
    }
    return el;
  };

  const start = async (clipId: string, src: string, fromStart: boolean): Promise<void> => {
    const mine = ++token;
    const a = element();
    if (!a) {
      set({ clipId, status: "error" });
      return;
    }
    if (currentSrc !== src) {
      a.pause();
      a.src = src;
      currentSrc = src;
      a.load();
    } else if (fromStart) {
      a.pause();
      a.currentTime = 0;
    }
    set({ clipId, status: "loading" });
    try {
      await a.play();
      if (mine === token) set({ clipId, status: "playing" });
    } catch (e) {
      if (mine !== token) return; // cancelled by a newer play/stop: not this clip's failure
      const name = typeof e === "object" && e !== null && "name" in e ? String(e.name) : "";
      set({ clipId, status: name === "NotAllowedError" ? "blocked" : "error" });
    }
  };

  const pause = () => {
    if (!el || state.clipId === null) return;
    token++;
    el.pause();
    if (state.status === "playing" || state.status === "loading") set({ clipId: state.clipId, status: "paused" });
  };

  const stop = () => {
    token++;
    if (el) {
      el.pause();
      if (currentSrc !== null) {
        currentSrc = null;
        el.removeAttribute("src");
        el.load();
      }
    }
    set(IDLE);
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    play: (clipId, src) => start(clipId, src, true),
    pause,
    toggle: (clipId, src) => {
      if (state.clipId === clipId && (state.status === "playing" || state.status === "loading")) {
        pause();
        return Promise.resolve();
      }
      const resume = state.clipId === clipId && state.status === "paused" && currentSrc === src;
      return start(clipId, src, !resume);
    },
    stop,
    dispose: () => {
      stop();
      if (el) for (const [type, fn] of EVENTS) el.removeEventListener(type, fn);
      el = null;
      currentSrc = null;
    },
  };
}
