/**
 * TEKA-V2-P03 single-channel audio controller for the child player. Framework-free so it can be
 * unit tested with a fake element and fake timers.
 *
 * - ONE audio element for the whole player, created lazily on the first play (never during
 *   server rendering). Reusing it keeps the browser's gesture unlock across clips.
 * - Only one clip at a time: play() of any clip cancels the previous one; a late promise or
 *   event from a cancelled clip is ignored (each play has a token, each load an attempt number).
 * - play() may be refused (autoplay without a gesture: "blocked") or fail ("error"); both are
 *   states the UI shows, never exceptions.
 *
 * TEKA-V2-P07D (TD-29) recovery from interrupted or stalled downloads. While a clip is loading or
 * playing, a watchdog waits for progress (`progress`, `loadeddata`, `canplay`, `playing`, a
 * `timeupdate` that moves the position). A failure is:
 *   - an `error` event or a rejected play() other than NotAllowedError / AbortError (network cut,
 *     refused request); both signals of the same load count once;
 *   - no progress for `stallMs` (a stalled or silently dropped download). `stalled`, `waiting` and
 *     `abort` only make sure the watchdog is armed: browsers also send them on healthy loads;
 *   - no `playing` within `startDeadlineMs` of a (re)load, even with a trickle of bytes.
 * A failure reloads the SAME url after a backoff (`backoffMs`, at most `maxRetries` times per
 * play) and resumes at the position reached. No cache-busting: the pilot media URLs are
 * content-addressed and served `no-store` (nothing cached to bust), and the media route answers 404
 * to any extra query parameter. When the retries are spent the state is a final "error" (never an
 * endless « loading »); a new play() — the adult's « Réessayer le son » — has a fresh budget.
 */

export type PilotAudioStatus = "idle" | "loading" | "playing" | "paused" | "blocked" | "error";

export interface PilotAudioState {
  /** The clip the status refers to (a caller-chosen id, e.g. "intro:<activityKey>"), or null. */
  clipId: string | null;
  status: PilotAudioStatus;
  /** Present (1..maxRetries) while an automatic reload of this clip is pending or loading. */
  retry?: number;
  /**
   * TEKA-V2-P07D.1: the clip that has just played TO ITS END (the media `ended` event), on the idle state that follows it;
   * cleared by the next play / stop. A stop, a pause, an error or a cancelled clip never sets it. The player uses it to
   * know that an audio-dependent instruction was really heard (assessment.ts).
   */
  ended?: string;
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
  /** The element's MediaError, if it holds one (HTMLMediaElement.error). */
  readonly error?: unknown;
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

export interface PilotAudioTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export interface PilotAudioRecoveryOptions {
  /** No progress for this long while loading or playing = a stall. */
  stallMs: number;
  /** No `playing` this long after a (re)load = a stall, even if bytes trickle in. */
  startDeadlineMs: number;
  /** Automatic reloads per play() before the final "error". */
  maxRetries: number;
  /** Wait before reload n (the last value repeats). */
  backoffMs: readonly number[];
  timers: PilotAudioTimers;
}

/** Defaults: a stalled clip is detected in 6 s; worst case to the final error ≈ 6 + 0.5 + 6 + 2 + 6 = 20.5 s. */
export const PILOT_AUDIO_RECOVERY: Readonly<Omit<PilotAudioRecoveryOptions, "timers">> = Object.freeze({
  stallMs: 6_000,
  startDeadlineMs: 15_000,
  maxRetries: 2,
  backoffMs: Object.freeze([500, 2_000]),
});

const IDLE: PilotAudioState = Object.freeze({ clipId: null, status: "idle" });

function defaultFactory(): PilotAudioElement | null {
  if (typeof window === "undefined" || typeof window.Audio !== "function") return null;
  return new window.Audio();
}

const GLOBAL_TIMERS: PilotAudioTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof globalThis.setTimeout>),
};

export function createPilotAudioController(
  factory: () => PilotAudioElement | null = defaultFactory,
  options: Partial<PilotAudioRecoveryOptions> = {},
): PilotAudioController {
  const opt: PilotAudioRecoveryOptions = { ...PILOT_AUDIO_RECOVERY, timers: GLOBAL_TIMERS, ...options };
  let el: PilotAudioElement | null = null;
  let state: PilotAudioState = IDLE;
  let token = 0;
  let currentSrc: string | null = null;
  const listeners = new Set<() => void>();

  // Recovery bookkeeping of the current play: the live load attempt, the one already counted as failed, reloads used.
  let attempt = 0;
  let failedAttempt = -1;
  let retriesUsed = 0;
  let lastPosition = 0;
  let stallTimer: unknown = null;
  let startTimer: unknown = null;
  let retryTimer: unknown = null;

  const set = (next: PilotAudioState) => {
    if (next.clipId === state.clipId && next.status === state.status && next.retry === state.retry && next.ended === state.ended) return;
    state = next.status === "idle" && next.clipId === null && next.ended === undefined ? IDLE : next;
    for (const l of listeners) l();
  };

  const clear = (h: unknown) => {
    if (h !== null) opt.timers.clearTimeout(h);
  };
  const disarm = () => {
    clear(stallTimer);
    clear(startTimer);
    clear(retryTimer);
    stallTimer = startTimer = retryTimer = null;
  };
  /** A load is live and watched: loading or playing, and no reload pending. */
  const watching = () => state.clipId !== null && (state.status === "loading" || state.status === "playing") && retryTimer === null;

  /** (Re)start the no-progress clock of the live attempt. */
  const armStall = () => {
    clear(stallTimer);
    stallTimer = null;
    if (!watching()) return;
    const at = attempt;
    stallTimer = opt.timers.setTimeout(() => {
      stallTimer = null;
      if (at === attempt && watching()) fail(at);
    }, opt.stallMs);
  };
  const armStart = () => {
    clear(startTimer);
    const at = attempt;
    startTimer = opt.timers.setTimeout(() => {
      startTimer = null;
      if (at === attempt && state.status === "loading" && retryTimer === null) fail(at);
    }, opt.startDeadlineMs);
  };

  /** One failure of load attempt `at`: a reload after the backoff, or the final error when the budget is spent. */
  const fail = (at: number) => {
    if (at !== attempt || failedAttempt === at || state.clipId === null || currentSrc === null) return;
    if (state.status !== "loading" && state.status !== "playing") return; // paused / blocked / error: not a live load
    failedAttempt = at;
    clear(stallTimer);
    clear(startTimer);
    stallTimer = startTimer = null;
    const clipId = state.clipId;
    if (retriesUsed >= opt.maxRetries) {
      el?.pause();
      set({ clipId, status: "error" });
      return;
    }
    const wait = opt.backoffMs[Math.min(retriesUsed, opt.backoffMs.length - 1)] ?? 0;
    retriesUsed++;
    set({ clipId, status: "loading", retry: retriesUsed });
    const mine = token;
    retryTimer = opt.timers.setTimeout(() => {
      retryTimer = null;
      if (mine === token) void reload(clipId, mine);
    }, wait);
  };

  /** Reload the same url (a new load attempt) and resume where the clip was. */
  const reload = async (clipId: string, mine: number) => {
    const a = el;
    const src = currentSrc;
    if (!a || src === null) return;
    const at = ++attempt;
    a.pause();
    a.src = src; // assigning src runs the media load algorithm again, even with the same url
    a.load();
    if (lastPosition > 0) a.currentTime = lastPosition;
    armStart();
    armStall();
    await playAttempt(a, clipId, mine, at);
  };

  const playAttempt = async (a: PilotAudioElement, clipId: string, mine: number, at: number) => {
    try {
      await a.play();
      if (mine === token && at === attempt && state.clipId === clipId && state.status === "loading") {
        clear(startTimer);
        startTimer = null;
        set({ clipId, status: "playing" });
        armStall();
      }
    } catch (e) {
      if (mine !== token || at !== attempt) return; // cancelled by a newer play/stop/reload: not this load's failure
      const name = typeof e === "object" && e !== null && "name" in e ? String(e.name) : "";
      if (name === "NotAllowedError") {
        disarm();
        set({ clipId, status: "blocked" });
      } else if (name !== "AbortError") {
        fail(at);
      }
      // AbortError: the load was interrupted (by the browser); the error event or the watchdog decides.
    }
  };

  const onProgress = () => {
    if (watching()) armStall();
  };
  const onTimeUpdate = () => {
    if (!el) return;
    const t = el.currentTime;
    if (Number.isFinite(t) && t !== lastPosition) {
      if (t > 0) lastPosition = t;
      onProgress();
    }
  };
  const onPlaying = () => {
    if (state.clipId === null || retryTimer !== null || state.status === "paused" || state.status === "error") return;
    clear(startTimer);
    startTimer = null;
    set({ clipId: state.clipId, status: "playing" });
    armStall();
  };
  const onEnded = () => {
    if (state.clipId === null) return;
    const clipId = state.clipId;
    const heard = state.status === "playing";
    disarm();
    set(heard ? { clipId: null, status: "idle", ended: clipId } : IDLE);
  };
  const onError = () => {
    // An error of an element without a source (after stop) is not a clip error.
    if (state.clipId !== null && currentSrc !== null) fail(attempt);
  };
  /** stalled / waiting / abort: not failures by themselves; the watchdog decides (armed if it was not). */
  const onHint = () => {
    if (watching() && stallTimer === null) armStall();
  };
  const EVENTS: [string, () => void][] = [
    ["playing", onPlaying],
    ["ended", onEnded],
    ["error", onError],
    ["progress", onProgress],
    ["loadeddata", onProgress],
    ["canplay", onProgress],
    ["timeupdate", onTimeUpdate],
    ["stalled", onHint],
    ["waiting", onHint],
    ["abort", onHint],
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
    const at = ++attempt;
    disarm();
    retriesUsed = 0;
    const a = element();
    if (!a) {
      set({ clipId, status: "error" });
      return;
    }
    // A source that failed (final error of this controller, or a MediaError the element still holds) is loaded again;
    // only resetting currentTime would leave the element on its failed load (07-D review MINOR-3).
    const failed = state.status === "error" || (a.error !== undefined && a.error !== null);
    if (currentSrc !== src || failed) {
      a.pause();
      a.src = src;
      currentSrc = src;
      lastPosition = 0;
      a.load();
    } else if (fromStart) {
      a.pause();
      a.currentTime = 0;
      lastPosition = 0;
    }
    set({ clipId, status: "loading" });
    armStart();
    armStall();
    await playAttempt(a, clipId, mine, at);
  };

  const pause = () => {
    if (!el || state.clipId === null) return;
    token++;
    disarm();
    el.pause();
    if (state.status === "playing" || state.status === "loading") set({ clipId: state.clipId, status: "paused" });
  };

  const stop = () => {
    token++;
    attempt++;
    disarm();
    retriesUsed = 0;
    lastPosition = 0;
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
