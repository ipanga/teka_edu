/**
 * TEKA-V2-P07D (TD-29): recovery state machine of the player's audio channel (src/components/v2/pilot/audio.ts):
 * stall / error detection, bounded reloads with backoff on the SAME url, resume position, final "error" (never an
 * endless « loading »), a fresh budget for the adult's « Réessayer le son ». Fake element and a manual clock: no
 * browser, network or real timer.
 */
import { describe, expect, it } from "vitest";
import { createPilotAudioController, type PilotAudioElement, type PilotAudioTimers } from "@/components/v2/pilot/audio";

class Clock implements PilotAudioTimers {
  now = 0;
  private seq = 0;
  private tasks = new Map<number, { at: number; fn: () => void }>();
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.seq;
    this.tasks.set(id, { at: this.now + ms, fn });
    return id;
  };
  clearTimeout = (h: unknown) => {
    this.tasks.delete(h as number);
  };
  /** Run every task due within `ms`, in time order. */
  advance(ms: number) {
    const end = this.now + ms;
    for (;;) {
      const next = [...this.tasks.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      this.tasks.delete(next[0]);
      this.now = next[1].at;
      next[1].fn();
    }
    this.now = end;
  }
  pending() {
    return this.tasks.size;
  }
}

class FakeAudio implements PilotAudioElement {
  src = "";
  currentTime = 0;
  preload = "";
  paused = true;
  srcSets: string[] = [];
  error: { code: number } | null = null;
  loads = 0;
  plays: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  private listeners = new Map<string, Set<() => void>>();
  constructor() {
    // Record every assignment of src (a reload re-assigns the same url).
    let v = "";
    Object.defineProperty(this, "src", {
      get: () => v,
      set: (x: string) => {
        v = x;
        this.srcSets.push(x);
      },
    });
  }
  play() {
    this.paused = false;
    return new Promise<void>((resolve, reject) => this.plays.push({ resolve, reject }));
  }
  pause() {
    this.paused = true;
  }
  load() {
    this.loads++;
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
}

const domError = (name: string) => Object.assign(new Error(name), { name });
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const OPTIONS = { stallMs: 6_000, startDeadlineMs: 15_000, maxRetries: 2, backoffMs: [500, 2_000] } as const;

function setup() {
  const el = new FakeAudio();
  const clock = new Clock();
  const audio = createPilotAudioController(() => el, { ...OPTIONS, timers: clock });
  return { el, clock, audio };
}

describe("audio recovery (TD-29)", () => {
  it("an error while loading reloads the SAME url after the backoff, then plays (retry shown meanwhile)", async () => {
    const { el, clock, audio } = setup();
    const p = audio.play("prompt:a", "/api/v2/pilot/media/abc?child=1");
    el.emit("error");
    el.plays[0]!.reject(domError("NotSupportedError")); // the same failed load: counted once
    await p;
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading", retry: 1 });
    expect(el.srcSets).toEqual(["/api/v2/pilot/media/abc?child=1"]);
    clock.advance(499);
    expect(el.srcSets).toHaveLength(1);
    clock.advance(1);
    expect(el.srcSets).toEqual(["/api/v2/pilot/media/abc?child=1", "/api/v2/pilot/media/abc?child=1"]); // no cache-busting query
    expect(el.loads).toBe(2);
    el.plays[1]!.resolve();
    await flush();
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
    el.emit("ended");
    // TEKA-V2-P07D.1: the idle state after a clip played to its end names that clip (heard).
    expect(audio.getState()).toEqual({ clipId: null, status: "idle", ended: "prompt:a" });
    expect(clock.pending()).toBe(0);
  });

  it("no progress for stallMs while loading is a stall; progress events postpone it", () => {
    const { el, clock, audio } = setup();
    void audio.play("intro:a", "/intro");
    clock.advance(5_000);
    el.emit("progress");
    clock.advance(5_000);
    expect(audio.getState().status).toBe("loading");
    expect(audio.getState().retry).toBeUndefined();
    clock.advance(1_000); // 6 s since the last progress
    expect(audio.getState()).toEqual({ clipId: "intro:a", status: "loading", retry: 1 });
    clock.advance(500);
    expect(el.loads).toBe(2);
  });

  it("a stall during playback reloads and resumes at the position reached", async () => {
    const { el, clock, audio } = setup();
    const p = audio.play("prompt:a", "/prompt");
    el.plays[0]!.resolve();
    await p;
    el.emit("playing");
    for (const t of [0.5, 1, 1.5, 2.25]) {
      el.currentTime = t;
      el.emit("timeupdate");
      clock.advance(400);
    }
    el.emit("waiting"); // the download stopped: no more timeupdate
    clock.advance(6_000);
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading", retry: 1 });
    clock.advance(500);
    expect(el.loads).toBe(2);
    expect(el.currentTime).toBe(2.25);
    el.plays[1]!.resolve();
    await flush();
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
  });

  it("retries are bounded: after maxRetries the state is a final error, the element paused, no timer left", () => {
    const { el, clock, audio } = setup();
    void audio.play("prompt:a", "/prompt");
    el.emit("error");
    clock.advance(500);
    el.emit("error");
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading", retry: 2 });
    clock.advance(2_000);
    expect(el.loads).toBe(3);
    el.emit("error");
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "error" });
    expect(el.paused).toBe(true);
    expect(clock.pending()).toBe(0);
    clock.advance(60_000);
    expect(el.loads).toBe(3);
    expect(audio.getState().status).toBe("error");
  });

  it("silence forever (a request that never answers) ends in error after the bounded retries, not an endless spinner", () => {
    const { clock, audio, el } = setup();
    void audio.play("prompt:a", "/prompt");
    clock.advance(6_000 + 500 + 6_000 + 2_000 + 6_000);
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "error" });
    expect(el.loads).toBe(3);
    expect(clock.pending()).toBe(0);
  });

  it("a trickle of bytes without playback is cut by the start deadline", () => {
    const { el, clock, audio } = setup();
    void audio.play("prompt:a", "/prompt");
    for (let t = 0; t < 15_000; t += 1_000) {
      el.emit("progress");
      clock.advance(1_000);
    }
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading", retry: 1 });
  });

  it("stalled / waiting / abort events alone are not failures; a healthy load still plays", async () => {
    const { el, clock, audio } = setup();
    const p = audio.play("prompt:a", "/prompt");
    el.emit("stalled");
    el.emit("abort");
    el.emit("waiting");
    clock.advance(1_000);
    el.emit("canplay");
    el.plays[0]!.resolve();
    await p;
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
    expect(el.loads).toBe(1);
  });

  it("the adult's new play() after a final error has a fresh budget; stop() cancels a pending reload", async () => {
    const { el, clock, audio } = setup();
    void audio.play("prompt:a", "/prompt");
    for (let i = 0; i < 3; i++) {
      el.emit("error");
      clock.advance(2_000);
    }
    expect(audio.getState().status).toBe("error");
    const again = audio.play("prompt:a", "/prompt");
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading" });
    el.emit("error");
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "loading", retry: 1 });
    audio.stop();
    const loads = el.loads;
    clock.advance(10_000);
    expect(el.loads).toBe(loads);
    expect(audio.getState()).toEqual({ clipId: null, status: "idle" });
    expect(clock.pending()).toBe(0);
    el.plays.at(-1)!.reject(domError("AbortError"));
    await again;
    expect(audio.getState().status).toBe("idle");
  });

  it("replaying the same clip after a final error (or with element.error set) reloads its source (07-D review MINOR-3)", async () => {
    const { el, clock, audio } = setup();
    void audio.play("prompt:a", "/prompt");
    for (let i = 0; i < 3; i++) {
      el.emit("error");
      clock.advance(2_000);
    }
    expect(audio.getState().status).toBe("error");
    const sets = el.srcSets.length;
    const loads = el.loads;
    const again = audio.play("prompt:a", "/prompt"); // direct play/toggle, without a stop() in between
    expect(el.srcSets).toHaveLength(sets + 1);
    expect(el.loads).toBe(loads + 1);
    el.plays.at(-1)!.resolve();
    await again;
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
    // A media error the element still holds (e.g. after a pause) also forces a reload of the same url.
    audio.pause();
    el.error = { code: 2 };
    const loads2 = el.loads;
    void audio.play("prompt:a", "/prompt");
    expect(el.loads).toBe(loads2 + 1);
  });

  it("a refused autoplay is « blocked » at once (no reload); pause disarms the watchdog", async () => {
    const { el, clock, audio } = setup();
    const p = audio.play("intro:a", "/intro");
    el.plays[0]!.reject(domError("NotAllowedError"));
    await p;
    expect(audio.getState()).toEqual({ clipId: "intro:a", status: "blocked" });
    clock.advance(60_000);
    expect(el.loads).toBe(1);
    const q = audio.play("intro:b", "/intro-b");
    el.plays[1]!.resolve();
    await q;
    audio.pause();
    clock.advance(60_000);
    expect(audio.getState()).toEqual({ clipId: "intro:b", status: "paused" });
    expect(clock.pending()).toBe(0);
  });

  it("a late failure of a cancelled clip never retries or fails the new clip", async () => {
    const { el, clock, audio } = setup();
    void audio.play("intro:a", "/intro");
    const second = audio.play("prompt:a", "/prompt");
    el.plays[0]!.reject(domError("NotSupportedError")); // the first clip's play() settles late
    el.plays[1]!.resolve();
    await second;
    expect(audio.getState()).toEqual({ clipId: "prompt:a", status: "playing" });
    clock.advance(1_000);
    expect(el.loads).toBe(2);
  });
});
