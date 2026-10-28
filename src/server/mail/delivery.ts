/**
 * Phase 3D.1 delivery core: freeze once, attempt with a REAL cancellation, bounded retries.
 *
 * - freezeMail renders a logical message ONCE and fixes its payload (from, to, subject, text,
 *   html) and its opaque idempotency key. Every attempt of that message reuses the same frozen
 *   object; nothing re-renders between retries, so a key is never reused for another payload.
 * - attemptOnce gives the transport an AbortSignal that fires at min(per-attempt timeout,
 *   remaining budget). The transport must cancel its real I/O on that signal (Resend: the SDK's
 *   fetch; SMTP: the socket) and resolve; there is no Promise.race leaving a send running.
 * - deliver: at most 3 attempts inside a total budget (15 s in the background, 8 s for the
 *   awaited invitation), backoff 0.5 s / 2 s with jitter, a provider Retry-After honoured only
 *   when it fits the remaining budget (never an unbounded wait). In-memory only: used for
 *   token-bearing messages (never persisted) and, attempt by attempt, by the outbox.
 * Logs carry the kind, the outcome code and the attempt count only.
 */
import { randomUUID } from "node:crypto";
import type { MessageKind, MailMessage } from "./catalog";
import type { FinalStatus, OutcomeCode } from "./codes";
import type { MailProvider } from "./config";
import { backoffMs, decide, MAX_ATTEMPTS, MAX_IN_MEMORY_RETRY_AFTER_MS, type AttemptResult } from "./outcome";
import { renderMail, type RenderContext } from "./templates";

export type FrozenMail = Readonly<{
  dispatchId: string;
  idempotencyKey: string;
  kind: MessageKind;
  templateVersion: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}>;

export type MailTransport = {
  readonly provider: MailProvider;
  /** True only when a retry of the same frozen payload and key cannot deliver twice (Resend, 24 h). */
  readonly idempotent: boolean;
  /** Must resolve (never reject) and must stop its real I/O when `signal` aborts. */
  send(mail: FrozenMail, opts: { signal: AbortSignal }): Promise<AttemptResult>;
};

export const PER_ATTEMPT_TIMEOUT_MS = 5000;
export const BACKGROUND_BUDGET_MS = 15_000;
export const AWAITED_BUDGET_MS = 8000;
/** No attempt is started with less time than this left in the budget. */
export const MIN_ATTEMPT_MS = 500;

export const idempotencyKeyFor = (dispatchId: string) => `teka-mail/v1/${dispatchId}`;

/** Renders once and freezes the payload and its key (dispatchId: a fresh opaque UUID by default). */
export function freezeMail(message: MailMessage, ctx: RenderContext, from: string, dispatchId: string = randomUUID()): FrozenMail {
  const r = renderMail(message, ctx);
  return Object.freeze({ dispatchId, idempotencyKey: idempotencyKeyFor(dispatchId), kind: message.kind, templateVersion: r.templateVersion, from, to: message.to, subject: r.subject, text: r.text, html: r.html });
}

/** `now` is a MONOTONIC millisecond clock (durations and deadlines only; never a wall-clock date). */
export type Clock = { now: () => number; sleep: (ms: number) => Promise<void>; random: () => number };
export const realClock: Clock = { now: () => performance.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), random: Math.random };

/**
 * One attempt, cancelled for real at `timeoutMs`; a transport exception counts as uncertain. A
 * non-finite or sub-millisecond `timeoutMs` starts nothing (a definite "not attempted" refusal):
 * callers decide whether an attempt fits, this never stretches a deadline.
 */
export async function attemptOnce(transport: MailTransport, mail: FrozenMail, timeoutMs: number): Promise<AttemptResult> {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) return { class: "refused_retryable", code: "budget_exhausted" };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.floor(timeoutMs));
  try {
    const r = await transport.send(mail, { signal: ac.signal });
    return r;
  } catch {
    return { class: "uncertain", code: ac.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

export type DispatchReport = { status: FinalStatus; uncertain: boolean; attempts: number; code: OutcomeCode; providerMessageId?: string; provider: MailProvider };

/** In-memory bounded delivery of one frozen message. */
export async function deliver(transport: MailTransport, mail: FrozenMail, opts: { budgetMs: number; clock?: Clock; perAttemptMs?: number }): Promise<DispatchReport> {
  const clock = opts.clock ?? realClock;
  const perAttempt = opts.perAttemptMs ?? PER_ATTEMPT_TIMEOUT_MS;
  const deadline = clock.now() + opts.budgetMs;
  let uncertain = false;
  let attempts = 0;
  let code: OutcomeCode = "budget_exhausted";
  for (;;) {
    const remaining = deadline - clock.now();
    if (remaining < MIN_ATTEMPT_MS || attempts >= MAX_ATTEMPTS) {
      return { status: uncertain ? "abandoned_unknown" : "abandoned_not_accepted", uncertain, attempts, code, provider: transport.provider };
    }
    attempts += 1;
    const result = await attemptOnce(transport, mail, Math.min(perAttempt, remaining));
    code = result.code;
    const d = decide({
      uncertain,
      attempts,
      idempotent: transport.idempotent,
      result,
      backoffMs: backoffMs(attempts, clock.random),
      canRetry: (delay) => delay <= MAX_IN_MEMORY_RETRY_AFTER_MS && clock.now() + delay + MIN_ATTEMPT_MS <= deadline,
    });
    uncertain = d.uncertain;
    if (d.kind === "final") {
      return { status: d.status, uncertain, attempts, code, provider: transport.provider, ...(d.status === "accepted" && result.providerMessageId ? { providerMessageId: result.providerMessageId } : {}) };
    }
    await clock.sleep(d.delayMs);
  }
}

/** The only log line of a dispatch that did not end accepted (no address, subject, link or vendor text). */
export function logUnconfirmed(kind: MessageKind, report: Pick<DispatchReport, "status" | "code" | "attempts">): void {
  console.error(`[mail] ${kind} not confirmed: ${report.status} (${report.code}, ${report.attempts} attempt${report.attempts === 1 ? "" : "s"})`);
}
