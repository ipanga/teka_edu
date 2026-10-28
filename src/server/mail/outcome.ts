/**
 * Phase 3D.1 attempt outcomes and the retry decision (pure).
 *
 * One ATTEMPT is classified conservatively by its transport:
 * - accepted          the provider accepted the request (a validated Resend id / SMTP 250);
 * - rejected          a definite permanent refusal: this attempt was NOT accepted;
 * - refused_retryable a definite temporary refusal (429, SMTP 4xx, connection never opened);
 * - uncertain         it MAY have been accepted (timeout, transport loss, 5xx, a concurrent
 *                     request with the same idempotency key, a malformed success);
 * - conflict          the provider saw this idempotency key with another payload (which the
 *                     frozen payload makes impossible): the earlier state is unknown.
 * Uncertainty is STICKY for the logical message: only a later validated acceptance of the
 * same frozen intent (same payload, same key) settles it; running out of attempts, time or
 * window never turns it into "not sent". A non-idempotent transport (SMTP) is never retried
 * after an uncertain attempt (it could deliver twice).
 */
import type { FinalStatus, OutcomeCode } from "./codes";

export type AttemptClass = "accepted" | "rejected" | "refused_retryable" | "uncertain" | "conflict";
export type AttemptResult = { class: AttemptClass; code: OutcomeCode; providerMessageId?: string; retryAfterMs?: number };

export const MAX_ATTEMPTS = 3;
/** Never wait longer than this for a provider's Retry-After inside one dispatch (in memory). */
export const MAX_IN_MEMORY_RETRY_AFTER_MS = 10_000;
/** A durable outbox job is rescheduled at most this far ahead (guard trigger: 10 minutes). */
export const MAX_OUTBOX_DELAY_MS = 10 * 60_000;

export type Decision = { kind: "final"; status: FinalStatus; uncertain: boolean } | { kind: "retry"; uncertain: boolean; delayMs: number };

/**
 * After one attempt: stop with a final status, or retry after delayMs. `canRetry` says whether
 * another attempt is still allowed at all (attempt cap, window, budget for that delay).
 */
export function decide(input: { uncertain: boolean; attempts: number; idempotent: boolean; result: AttemptResult; backoffMs: number; canRetry: (delayMs: number) => boolean }): Decision {
  const { result } = input;
  const below = input.attempts < MAX_ATTEMPTS;
  const delayMs = result.retryAfterMs ?? input.backoffMs;
  switch (result.class) {
    case "accepted":
      return { kind: "final", status: "accepted", uncertain: input.uncertain };
    case "rejected":
      return input.uncertain ? { kind: "final", status: "abandoned_unknown", uncertain: true } : { kind: "final", status: "rejected", uncertain: false };
    case "conflict":
      return { kind: "final", status: "abandoned_unknown", uncertain: true };
    case "refused_retryable":
      if (below && input.canRetry(delayMs)) return { kind: "retry", uncertain: input.uncertain, delayMs };
      return input.uncertain ? { kind: "final", status: "abandoned_unknown", uncertain: true } : { kind: "final", status: "abandoned_not_accepted", uncertain: false };
    case "uncertain":
      if (input.idempotent && below && input.canRetry(delayMs)) return { kind: "retry", uncertain: true, delayMs };
      return { kind: "final", status: "abandoned_unknown", uncertain: true };
  }
}

/** Bounded exponential backoff with jitter: about 0.5 s, then 2 s (equal jitter, never 0). */
export function backoffMs(attemptsSoFar: number, random: () => number = Math.random): number {
  const base = attemptsSoFar <= 1 ? 500 : 2000;
  const r = random();
  const unit = Number.isFinite(r) && r >= 0 && r <= 1 ? r : 0.5;
  return Math.round(base / 2 + (unit * base) / 2);
}

/** The largest Retry-After kept: longer than every budget and the window, so it can only stop or defer. */
export const RETRY_AFTER_CAP_MS = 86_400_000;

/**
 * Retry-After from an UNTRUSTED header value: delta-seconds (digits only) or an HTTP-date.
 * - A VALID delta-seconds of any length is honoured as at least what it says: values above one
 *   day (including digit strings far beyond a safe integer) are capped at one day, never
 *   dropped, so a huge interval STOPS / defers the dispatch and can never fall back to the
 *   caller's short backoff, i.e. retry earlier than the provider asked. Parsing is bounded: no
 *   number is built from more than 6 significant digits.
 * - An HTTP-date in the past is 0; in the future it is capped the same way.
 * - Anything else (negative, fractional, exponent, non-string, unparsable) is malformed and
 *   ignored (undefined): the caller falls back to its own bounded backoff.
 */
export function parseRetryAfter(value: unknown, nowMs: number): number | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (/^\d+$/.test(v)) {
    const significant = v.replace(/^0+(?=\d)/, "");
    // 7 or more significant digits = at least 1 000 000 s, far beyond one day.
    return significant.length > 6 ? RETRY_AFTER_CAP_MS : Math.min(Number(significant) * 1000, RETRY_AFTER_CAP_MS);
  }
  if (v.length === 0 || v.length > 64) return undefined;
  const DAY = RETRY_AFTER_CAP_MS;
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(v)) return undefined;
  const at = Date.parse(v);
  if (!Number.isFinite(at)) return undefined;
  return Math.min(Math.max(0, at - nowMs), DAY);
}
