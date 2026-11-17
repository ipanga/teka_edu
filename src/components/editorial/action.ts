"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { ZodType } from "zod";
import type { StepUpOutcome } from "@/components/account/StepUp";
import { useAlive } from "@/components/learning/intent";
import { useSecretLifetime } from "@/components/mfa/secret-lifetime";
import { signInPath } from "@/shared/return-to";
import { useEditorialActor } from "./actor";

import { deliverEditorial, type EditorialPending, type EditorialResult } from "./deliver";

/** Workstream A: an editorial action that found the session ended returns to THIS page (its path only) after the new sign-in. */
function expiredSignIn(): string {
  return signInPath("session-expiree", window.location.pathname);
}

/**
 * Phase 3D.3 editorial mutations: the accepted 3C.4 frozen-intent rule (components/learning/
 * intent.ts), with an EDITORIAL-specific reading of refusals (Root finding
 * D3-UNKNOWN-THEN-AUTH-REFUSAL; the accepted learning / MFA classes are unchanged).
 * - The FIRST send of an action freezes its Idempotency-Key, path and EXACT body text (memory
 *   only: no storage, URL or log). While its outcome is unknown, every send delivers exactly that
 *   frozen request again, whatever the form now holds; the form stays locked.
 * - A validated success releases it. A refusal or a 401 of a FIRST attempt releases it too (that
 *   attempt was refused before anything was written).
 * - A refusal or a 401 AFTER an unknown outcome proves only that THIS replay was refused: the server
 *   checks the session, the MFA staff session and the roles (and SQL the fresh capability) BEFORE
 *   it can answer the stored result of a committed first send. The outcome stays UNRESOLVED: the
 *   exact key and body are kept while this page lives, no new request and no new identity
 *   confirmation are made, and the page never claims that the first send was not recorded.
 * - A retry never creates a new key nor a new step-up proof: if the first attempt committed, the
 *   server answers the stored result (a replay consumes no proof); if it did not, its proof is
 *   still unconsumed (or the server refuses step_up_required for this replay).
 * - The server keeps the stored result of a key for 24 h only (server/services/idempotency.ts);
 *   after that the same key could perform a NEW operation. A frozen request is therefore re-sent
 *   only within EDITORIAL_RETRY_WINDOW_MS of its FIRST send (Root finding
 *   D3-RETRY-PAST-IDEMPOTENCY-RETENTION). The deadline is fixed by that first send: replays and
 *   refusals never extend it. At or past it, or when elapsed time cannot be trusted (a clock that
 *   went back), nothing is sent any more: the request stays frozen and unresolved ("closed"), no
 *   new key or confirmation is made, and the human checks the current state and history.
 * - The server scopes a stored result to the ACTOR as well as the key: the same key sent by another
 *   adult would be a new operation of that adult. The frozen request therefore also holds the adult
 *   the page was rendered for (Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH), and every send, first
 *   or replay, names that adult; the server refuses it (editorial_actor_mismatch) when another
 *   account is signed in now. After an unknown outcome, that refusal leaves the request unresolved
 *   like any other replay refusal; only the ORIGINAL adult, signed in again, can resolve it.
 * After a success the server-rendered page is refreshed: the screen shows current canonical state.
 */
export type EditorialOutcome<T> =
  | EditorialResult<T>
  | { kind: "unresolved"; replay: Extract<EditorialResult<T>, { kind: "refused" | "expired" }> }
  /** The retry window of the frozen request has closed: nothing was sent by this attempt. */
  | { kind: "closed" };

/** Conservative, well below the server's 24 h idempotency retention (IDEMPOTENCY_TTL_MS). */
export const EDITORIAL_RETRY_WINDOW_MS = 12 * 60 * 60 * 1000;

/** Wall clock and monotonic clock, in milliseconds. */
export type RetryClock = () => { wall: number; mono: number };
const browserClock: RetryClock = () => ({ wall: Date.now(), mono: performance.now() });

/** One frozen editorial intent (plain object, no browser storage). */
export class EditorialIntent {
  private pending: EditorialPending | null = null;
  private priorUnknown = false;
  private firstSent: { wall: number; mono: number } | null = null;
  private windowClosed = false;

  constructor(
    private readonly deliver: <T>(p: EditorialPending, shape: ZodType<T>) => Promise<EditorialResult<T>> = deliverEditorial,
    private readonly clock: RetryClock = browserClock,
  ) {}

  /** The frozen request (null when none): its path, body and adult are what any send delivers. */
  get frozen(): EditorialPending | null {
    return this.pending;
  }

  /**
   * Whether the frozen request may still be re-sent. The LONGER of the wall-clock and monotonic
   * elapsed times counts (a monotonic clock may pause while the device sleeps; a wall clock may
   * be changed); a clock that went back, or a non-finite reading, closes the window. Once closed
   * it stays closed for this intent.
   */
  get retryOpen(): boolean {
    if (!this.pending || !this.firstSent) return true;
    if (this.windowClosed) return false;
    const now = this.clock();
    const wall = now.wall - this.firstSent.wall;
    const mono = now.mono - this.firstSent.mono;
    const trusted = Number.isFinite(wall) && Number.isFinite(mono) && wall >= 0 && mono >= 0;
    if (!trusted || Math.max(wall, mono) >= EDITORIAL_RETRY_WINDOW_MS) this.windowClosed = true;
    return !this.windowClosed;
  }

  /**
   * Sends the frozen request, or freezes (path, bodyText, actor) with a NEW key when nothing is
   * frozen. A frozen request keeps ITS adult: a later `actor` (the page re-rendered for another
   * account) never replaces it.
   */
  async send<T>(path: string, bodyText: string, shape: ZodType<T>, actor: string): Promise<EditorialOutcome<T>> {
    if (this.pending && !this.retryOpen) return { kind: "closed" };
    const p = this.pending ?? { key: crypto.randomUUID(), path, body: bodyText, actor };
    if (!this.pending) {
      // The deadline is measured from the FIRST send of this request, taken before it leaves.
      this.firstSent = this.clock();
      this.windowClosed = false;
    }
    this.pending = p;
    const r = await this.deliver(p, shape);
    if (this.pending !== p) return r;
    if (r.kind === "ok") {
      this.pending = null;
      this.priorUnknown = false;
      return r;
    }
    if (r.kind === "uncertain") {
      this.priorUnknown = true;
      return r;
    }
    // A refusal: definitive for a first attempt only.
    if (this.priorUnknown) return { kind: "unresolved", replay: r };
    this.pending = null;
    return r;
  }
}

export type ActionState<T> =
  | { kind: "idle" }
  | { kind: "confirming" }
  | { kind: "sending" }
  | { kind: "confirm_failed"; message: string }
  /** The page was hidden or left while the identity confirmation was pending: nothing was sent. */
  | { kind: "interrupted" }
  | EditorialOutcome<T>;

type Busy = { kind: "busy" };

/**
 * One editorial action of one form. `send(path, body, confirm?)` runs the WHOLE flow as one
 * guarded attempt (Root finding D3-STEPUP-FLOW-LOCK-AND-LIFETIME):
 * - a synchronous in-flight guard: a second submit (double click, Enter) before the first attempt
 *   resolves does nothing, so it never creates another confirmation nor another request;
 * - the body is frozen (serialised) BEFORE the identity confirmation starts, and the form is
 *   locked (`locked`) with a visible progress state during the confirmation AND the send;
 * - a confirmation answer that arrives after the page was hidden (pagehide, back/forward cache) or
 *   the form unmounted is ignored BEFORE any editorial request is sent (the accepted MFA lifetime
 *   pattern, components/mfa/secret-lifetime.ts). A mutation already sent is never "cancelled":
 *   its outcome is handled as usual;
 * - a frozen (unknown or unresolved) request is re-sent exactly, WITHOUT a new confirmation;
 * - a NEW request is prepared for the adult this page was rendered for (EditorialShell), read at
 *   send time; a frozen one keeps its own.
 */
export function useEditorialAction<T>(shape: ZodType<T>, opts: { refreshOnSuccess?: boolean } = {}) {
  const router = useRouter();
  const actor = useEditorialActor();
  const store = useRef<EditorialIntent | null>(null);
  store.current ??= new EditorialIntent();
  const [state, setState] = useState<ActionState<T>>({ kind: "idle" });
  const [frozen, setFrozen] = useState(false);
  const inFlight = useRef(false);
  const alive = useAlive();
  // Nothing to clear here (the step-up fields clear themselves): only the lifetime token is used.
  const lifetime = useSecretLifetime(noop);
  const refresh = opts.refreshOnSuccess !== false;

  const send = useCallback(
    async (path: string, body: unknown, confirm?: () => Promise<StepUpOutcome>): Promise<ActionState<T> | Busy> => {
      if (inFlight.current) return { kind: "busy" };
      inFlight.current = true;
      try {
        const s = store.current!;
        const exact = s.frozen;
        // Frozen now: later edits of the form (locked anyway) can never change this attempt.
        const text = exact ? exact.body : JSON.stringify(body);
        const target = exact ? exact.path : path;
        if (!exact && confirm) {
          setState({ kind: "confirming" });
          const token = lifetime.begin();
          const c = await confirm();
          if (!alive.current) return { kind: "interrupted" };
          if (!lifetime.current(token)) {
            setState({ kind: "interrupted" });
            return { kind: "interrupted" };
          }
          if (!c.ok) {
            const failed: ActionState<T> = { kind: "confirm_failed", message: c.message };
            setState(failed);
            // Nothing was sent: the session ended during the confirmation itself.
            if (c.signedOut) router.push(expiredSignIn());
            return failed;
          }
        }
        setState({ kind: "sending" });
        const r = await s.send(target, text, shape, actor);
        if (!alive.current) return r;
        setFrozen(s.frozen !== null);
        setState(r);
        if (r.kind === "ok" && refresh) router.refresh();
        // A FIRST attempt refused for an ended session: nothing was written, sign in again.
        if (r.kind === "expired") router.push(expiredSignIn());
        return r;
      } finally {
        inFlight.current = false;
      }
    },
    [shape, router, refresh, alive, lifetime, actor],
  );

  /** Re-sends EXACTLY the frozen request (same key, path and body; no confirmation). */
  const retry = useCallback(async (): Promise<ActionState<T> | Busy> => {
    if (!store.current!.frozen) return { kind: "idle" };
    return send("", null);
  }, [send]);

  /** The frozen request's body (to show the human EXACTLY what is pending); null when none. */
  const pendingBody = useCallback((): unknown => {
    const p = store.current!.frozen;
    return p ? (JSON.parse(p.body) as unknown) : null;
  }, []);

  const reset = useCallback(() => {
    if (!store.current!.frozen) setState({ kind: "idle" });
  }, []);

  const busy = state.kind === "sending" || state.kind === "confirming";
  return { state, frozen, send, retry, pendingBody, reset, sending: busy, locked: busy || frozen };
}

function noop(): void {}
