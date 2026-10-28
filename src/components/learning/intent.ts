"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ZodType } from "zod";
import { postJson } from "@/components/forms/api";
import { learningProblemShape, type LearningProblem } from "@/shared/contracts/learning-responses";

/**
 * The outcome of one learning recording request, decided ONLY from validated answers:
 * - ok: a success whose body matches the expected runtime shape;
 * - refused: a 4xx problem of a known code and agreeing status (learningProblemShape);
 * - expired: 401 (the session ended: nothing was recorded, the page goes to sign-in);
 * - uncertain: everything else (network failure, lost or unreadable answer, 204 or a 2xx with
 *   an empty, malformed or wrong-shaped body, 5xx, an unreadable or unknown problem): the
 *   request may have committed.
 */
export type IntentResult<T> = { kind: "ok"; data: T } | { kind: "refused"; problem: LearningProblem } | { kind: "expired" } | { kind: "uncertain" };

/** One frozen recording intent: the key, path and exact body sent the first time. */
export type Pending = { key: string; path: string; body: string };

/** Sends one frozen request and classifies the answer (never throws). */
export async function deliverIntent<T>(p: Pending, shape: ZodType<T>): Promise<IntentResult<T>> {
  const r = await postJson<T>(p.path, JSON.parse(p.body) as unknown, { "Idempotency-Key": p.key }, shape);
  if (r.ok) return { kind: "ok", data: r.data };
  if (r.status === 401) return { kind: "expired" };
  if (r.network || r.unusable || r.status >= 500) return { kind: "uncertain" };
  const problem = learningProblemShape.safeParse(r.problem);
  if (!problem.success || problem.data.status !== r.status) return { kind: "uncertain" };
  return { kind: "refused", problem: problem.data };
}

/**
 * Frozen intents by action id (Phase 3C.4, C4-UNSHAPED-MUTATION-SUCCESS and
 * C4-UNKNOWN-OBSERVATION-KEY-DISCARD). The first send of an id FREEZES its Idempotency-Key,
 * path and body; while its outcome is unknown, every later send of that id delivers exactly
 * that frozen request again, whatever arguments it is given, so a retry can never create a
 * second record nor reuse the key with another body (the server answers the stored result if
 * the first attempt committed). Only a definitive answer (validated success or refusal, or 401)
 * releases it; nothing else does (a history check does not). Plain object: no browser storage.
 */
export class FrozenIntents {
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly deliver: <T>(p: Pending, shape: ZodType<T>) => Promise<IntentResult<T>> = deliverIntent) {}

  async send<T>(id: string, path: string, body: unknown, shape: ZodType<T>): Promise<IntentResult<T>> {
    const p = this.pending.get(id) ?? { key: crypto.randomUUID(), path, body: JSON.stringify(body) };
    this.pending.set(id, p);
    const r = await this.deliver(p, shape);
    if (r.kind !== "uncertain" && this.pending.get(id) === p) this.pending.delete(id);
    return r;
  }

  /** True while `id` has an unconfirmed (frozen) request. */
  unknown(id: string): boolean {
    return this.pending.has(id);
  }

  /** The frozen request of `id` (tests and diagnostics; never logged). */
  frozen(id: string): Pending | null {
    return this.pending.get(id) ?? null;
  }
}

/**
 * One recording INTENT per component (a form, a start button): FrozenIntents with one id. A
 * child switch remounts the owner (keyed by child): its intent goes with it.
 */
export function useIntent<T>(shape: ZodType<T>) {
  const store = useRef<FrozenIntents | null>(null);
  store.current ??= new FrozenIntents();
  const [unknown, setUnknown] = useState(false);
  const send = useCallback(
    async (path: string, body: unknown): Promise<IntentResult<T>> => {
      const s = store.current!;
      const r = await s.send("intent", path, body, shape);
      setUnknown(s.unknown("intent"));
      return r;
    },
    [shape],
  );
  return { send, unknown };
}

/**
 * Several distinct intents on one screen (one per action: « activité 2 faite », « pause »,
 * « terminer »): each action id keeps its own frozen request, so retrying one action never
 * reuses the key of another, and re-clicking an action whose outcome is unknown re-sends its
 * frozen request (never a new one).
 */
export function useKeyedIntents() {
  const store = useRef<FrozenIntents | null>(null);
  store.current ??= new FrozenIntents();
  const [, setVersion] = useState(0);
  const send = useCallback(async <T>(id: string, path: string, body: unknown, shape: ZodType<T>): Promise<IntentResult<T>> => {
    const r = await store.current!.send(id, path, body, shape);
    setVersion((v) => v + 1);
    return r;
  }, []);
  const unknown = useCallback((id: string) => store.current!.unknown(id), []);
  return { send, unknown };
}

/** False once the component is unmounted: a late answer (after a child switch) is ignored. */
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}
