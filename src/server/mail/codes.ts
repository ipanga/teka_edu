/**
 * Phase 3D.1 closed vocabularies shared by the delivery code, the Drizzle schema and the SQL
 * CHECK constraints of migration 0016 (pure data).
 *
 * Dispatch statuses (a logical message, not a delivery):
 * - pending / claimed: an outbox job waiting, or held by one worker under a lease;
 * - accepted: a provider ACCEPTED the request (Resend id / SMTP 250). Never "delivered":
 *   delivery, bounces and complaints are only known from verified webhook events (deferred);
 * - rejected: a definite permanent refusal and no earlier attempt may have been accepted;
 * - abandoned_not_accepted: stopped; every attempt was a definite refusal (none accepted);
 * - abandoned_unknown: stopped; at least one attempt MAY have been accepted (timeout, network,
 *   5xx, lost lease, concurrent idempotent request): nobody can assert it was not sent;
 * - abandoned_changed: the recipient, sender, origin or template can no longer reproduce the
 *   exact payload bound at staging, so nothing is (re)sent under that key.
 *
 * Outcome codes are the ONLY vendor-derived facts ever logged or stored: never a provider
 * message, header, address, subject, body, link or token.
 */
export const DISPATCH_STATUSES = ["pending", "claimed", "accepted", "rejected", "abandoned_not_accepted", "abandoned_unknown", "abandoned_changed"] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];
export const FINAL_STATUSES = ["accepted", "rejected", "abandoned_not_accepted", "abandoned_unknown", "abandoned_changed"] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];

export const OUTCOME_CODES = [
  "accepted",
  "validation",
  "auth",
  "quota",
  "rate_limited",
  "server_error",
  "timeout",
  "network",
  "concurrent_request",
  "idempotency_conflict",
  "malformed_response",
  "connect_failed",
  "smtp_refused",
  "smtp_rejected",
  "lease_expired",
  "payload_changed",
  "recipient_missing",
  "window_expired",
  "budget_exhausted",
] as const;
export type OutcomeCode = (typeof OUTCOME_CODES)[number];

export const OUTBOX_RECORD_KINDS = ["outbox", "ledger"] as const;
