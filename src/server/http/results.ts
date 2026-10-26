import type { MutationResult, ReadResult } from "../services/children";
import type { HouseholdRefusal } from "../services/mutation";
import { json, PRIVATE_HEADERS, problem } from "./problem";

/**
 * A refusal as problem+json. Used for refusals returned as values and for refusals
 * thrown after a write (MutationAborted, rolled back): both give the same answer, so a
 * refused write never tells more than a fresh request would (a hidden child is the same
 * 404 as an unknown id).
 */
export function refusalResponse(r: HouseholdRefusal | Extract<MutationResult<never>, { kind: "denied" | "conflict" }>, requestId: string): Response {
  if (r.kind === "denied") return problem(r.status, r.code, { requestId });
  return r.code === "version_conflict" ? problem(409, "version_conflict", { requestId, currentVersion: r.currentVersion }) : problem(409, r.code, { requestId });
}

/** Maps a child-service result onto the /api/v1 contract (problem+json for refusals). */
export function mutationResponse<T>(r: MutationResult<T>, requestId: string, okHeaders?: HeadersInit): Response {
  switch (r.kind) {
    case "ok":
      return json(r.status, r.body, okHeaders);
    case "replayed":
      return json(r.status, r.body, { "Idempotent-Replay": "true" });
    case "denied":
    case "conflict":
      return refusalResponse(r, requestId);
    case "invalid":
      return problem(422, r.code, { requestId, errors: [{ field: r.code === "same_level" ? "level" : "startDate", code: r.code }] });
  }
}

export function readResponse(r: ReadResult, requestId: string): Response {
  return r.kind === "ok" ? json(200, r.child) : problem(r.status, r.code, { requestId });
}

/**
 * Result of the Phase 3B.2 household services (invitations, members, grants): success,
 * idempotent replay, a refusal (same shapes as thrown refusals), a validation error or a
 * rate limit.
 */
export type ServiceResult<T> =
  | { kind: "ok"; status: 200 | 201 | 204; body: T }
  | { kind: "replayed"; status: number; body: unknown }
  | HouseholdRefusal
  | { kind: "conflict"; code: "idempotency_key_reused" }
  | { kind: "invalid"; code: "self_invitation" | "validation_failed"; errors: { field: string; code: string }[] }
  | { kind: "rate_limited"; retryAfterSeconds: number };

export function serviceResponse<T>(r: ServiceResult<T>, requestId: string, headers?: HeadersInit): Response {
  switch (r.kind) {
    case "ok":
      return r.status === 204 ? noContent(headers) : json(r.status, r.body, headers);
    case "replayed":
      return json(r.status, r.body, { ...Object.fromEntries(new Headers(headers)), "Idempotent-Replay": "true" });
    case "invalid":
      return problem(422, r.code, { requestId, errors: r.errors, headers });
    case "rate_limited":
      return problem(429, "rate_limited", { requestId, retryAfterSeconds: r.retryAfterSeconds, headers });
    case "conflict":
      if (r.code === "idempotency_key_reused") return problem(409, r.code, { requestId, headers });
      return withHeaders(refusalResponse(r, requestId), headers);
    case "denied":
      return withHeaders(refusalResponse(r, requestId), headers);
  }
}

function noContent(headers?: HeadersInit): Response {
  const h = new Headers(PRIVATE_HEADERS);
  new Headers(headers).forEach((v, k) => h.append(k, v));
  return new Response(null, { status: 204, headers: h });
}

export function withHeaders(res: Response, headers?: HeadersInit): Response {
  new Headers(headers).forEach((v, k) => res.headers.append(k, v));
  return res;
}
