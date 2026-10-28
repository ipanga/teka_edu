/**
 * Phase 3D.1 Resend transport over an INJECTED client. This module never imports the SDK and
 * never builds a client: the real one comes only from resend-client.ts (validated production
 * configuration); tests inject fakes or the real SDK class over a fake fetch.
 *
 * - The provider payload is built ONCE per frozen message and the very same object, with the
 *   same idempotency key, is sent on every attempt (Resend: same key + same payload is
 *   de-duplicated for 24 hours; a different payload under the key is a 409 conflict).
 * - The attempt's AbortSignal is passed to the SDK, which hands it to fetch: the request is
 *   really cancelled at the deadline (the SDK then answers application_error / statusCode null,
 *   classified uncertain).
 * - Everything the SDK returns is UNTRUSTED: shapes are validated, error names are mapped
 *   through an allowlist cross-checked with the status code, a success needs a UUID-shaped id,
 *   only the Retry-After header value is read. The provider's message and headers are never
 *   logged, stored or returned.
 */
import type { FrozenMail, MailTransport } from "../delivery";
import { parseRetryAfter, type AttemptResult } from "../outcome";

export type ResendSendPayload = Readonly<{ from: string; to: readonly string[]; subject: string; html: string; text: string }>;
export type ResendSendOptions = { idempotencyKey: string; signal: AbortSignal };
/** The only surface the transport uses (the SDK's `emails.send`). */
export type ResendLikeClient = { emails: { send(payload: ResendSendPayload, options: ResendSendOptions): Promise<unknown> } };

const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Allowlisted SDK error names -> class, with the status codes each may legitimately carry. */
const ERRORS: Record<string, { result: Pick<AttemptResult, "class" | "code">; status: readonly (number | null)[] }> = {
  validation_error: { result: { class: "rejected", code: "validation" }, status: [400, 422] },
  missing_required_field: { result: { class: "rejected", code: "validation" }, status: [400, 422] },
  invalid_parameter: { result: { class: "rejected", code: "validation" }, status: [400, 422] },
  invalid_attachment: { result: { class: "rejected", code: "validation" }, status: [400, 422] },
  invalid_from_address: { result: { class: "rejected", code: "validation" }, status: [400, 403, 422] },
  invalid_idempotency_key: { result: { class: "rejected", code: "validation" }, status: [400] },
  invalid_region: { result: { class: "rejected", code: "validation" }, status: [400, 422] },
  not_found: { result: { class: "rejected", code: "validation" }, status: [404] },
  method_not_allowed: { result: { class: "rejected", code: "validation" }, status: [405] },
  missing_api_key: { result: { class: "rejected", code: "auth" }, status: [401] },
  invalid_api_key: { result: { class: "rejected", code: "auth" }, status: [403] },
  restricted_api_key: { result: { class: "rejected", code: "auth" }, status: [401] },
  invalid_access: { result: { class: "rejected", code: "auth" }, status: [403] },
  security_error: { result: { class: "rejected", code: "auth" }, status: [403, 451] },
  daily_quota_exceeded: { result: { class: "rejected", code: "quota" }, status: [429] },
  monthly_quota_exceeded: { result: { class: "rejected", code: "quota" }, status: [429] },
  rate_limit_exceeded: { result: { class: "refused_retryable", code: "rate_limited" }, status: [429] },
  invalid_idempotent_request: { result: { class: "conflict", code: "idempotency_conflict" }, status: [409] },
  concurrent_idempotent_requests: { result: { class: "uncertain", code: "concurrent_request" }, status: [409] },
  internal_server_error: { result: { class: "uncertain", code: "server_error" }, status: [500, 502, 503, 504] },
};

const own = (o: object, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? (o as Record<string, unknown>)[k] : undefined);

function retryAfterOf(headers: unknown, nowMs: number): number | undefined {
  if (typeof headers !== "object" || headers === null || Array.isArray(headers)) return undefined;
  return parseRetryAfter(own(headers, "retry-after"), nowMs);
}

/** Maps an untrusted SDK result to an attempt outcome (never throws, never reads `message`). */
export function classifyResendResult(raw: unknown, ctx: { aborted: boolean; nowMs: number }): AttemptResult {
  if (typeof raw !== "object" || raw === null) return { class: "uncertain", code: "malformed_response" };
  const data = own(raw, "data");
  const error = own(raw, "error");
  const retryAfterMs = retryAfterOf(own(raw, "headers"), ctx.nowMs);
  const withRetry = (r: Pick<AttemptResult, "class" | "code">): AttemptResult => (retryAfterMs !== undefined && r.class !== "accepted" ? { ...r, retryAfterMs } : { ...r });
  if (error === null || error === undefined) {
    if (typeof data === "object" && data !== null) {
      const id = own(data, "id");
      if (typeof id === "string" && ID_SHAPE.test(id)) return { class: "accepted", code: "accepted", providerMessageId: id };
    }
    // A success without a valid id: the request may have been accepted.
    return { class: "uncertain", code: "malformed_response" };
  }
  if (typeof error !== "object" || (data !== null && data !== undefined)) return withRetry({ class: "uncertain", code: "malformed_response" });
  const name = own(error, "name");
  const rawStatus = own(error, "statusCode");
  const status = rawStatus === null ? null : typeof rawStatus === "number" && Number.isInteger(rawStatus) ? rawStatus : undefined;
  if (status === undefined) return withRetry({ class: "uncertain", code: "malformed_response" });
  // Transport failure or abort inside the SDK (it catches fetch errors): may have been accepted.
  if (name === "application_error") {
    if (status === null) return { class: "uncertain", code: ctx.aborted ? "timeout" : "network" };
    return withRetry({ class: "uncertain", code: status >= 500 ? "server_error" : "malformed_response" });
  }
  const known = typeof name === "string" && Object.prototype.hasOwnProperty.call(ERRORS, name) ? ERRORS[name] : undefined;
  if (known) return known.status.includes(status) ? withRetry(known.result) : withRetry({ class: "uncertain", code: "malformed_response" });
  // Unknown name: decided only by an unambiguous status; everything else stays uncertain.
  if (status === 429) return withRetry({ class: "refused_retryable", code: "rate_limited" });
  if (status !== null && [400, 401, 403, 404, 405, 422].includes(status)) return withRetry({ class: "rejected", code: status === 401 || status === 403 ? "auth" : "validation" });
  return withRetry({ class: "uncertain", code: status !== null && status >= 500 ? "server_error" : "malformed_response" });
}

const payloads = new WeakMap<FrozenMail, ResendSendPayload>();

/** The provider payload of a frozen message: built once, then always the same object. */
export function resendPayloadOf(mail: FrozenMail): ResendSendPayload {
  let p = payloads.get(mail);
  if (!p) {
    p = Object.freeze({ from: mail.from, to: Object.freeze([mail.to]), subject: mail.subject, html: mail.html, text: mail.text });
    payloads.set(mail, p);
  }
  return p;
}

export function createResendTransport(client: ResendLikeClient, clock: { now: () => number } = { now: () => Date.now() }): MailTransport {
  return {
    provider: "resend",
    idempotent: true,
    async send(mail, { signal }) {
      let raw: unknown;
      try {
        raw = await client.emails.send(resendPayloadOf(mail), { idempotencyKey: mail.idempotencyKey, signal });
      } catch {
        // The SDK normally catches; anything thrown is treated as a lost transport.
        return { class: "uncertain", code: signal.aborted ? "timeout" : "network" };
      }
      return classifyResendResult(raw, { aborted: signal.aborted, nowMs: clock.now() });
    },
  };
}
