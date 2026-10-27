/**
 * Phase 3C.2 learning routes: response mapping and the typed-refusal mapper given to
 * withActor (`abort`). A LearningRefusal is thrown inside the request transaction, which has
 * therefore rolled back entirely when it is answered here (no partial session, binding,
 * event, version, idempotency record or audit).
 */
import { json, problem } from "../http/problem";
import { LearningRefusal, type LearningResult } from "../services/learning";
import { isCalendarDay } from "@/shared/contracts/children";

export function learningAbort(e: unknown, requestId: string): Response | null {
  if (!(e instanceof LearningRefusal)) return null;
  return problem(e.status, e.code, { requestId, ...e.extra });
}

export function learningResponse<T>(r: LearningResult<T>): Response {
  return r.kind === "ok" ? json(r.status, r.body) : json(r.status, r.body, { "Idempotent-Replay": "true" });
}

/** Optional `from` / `to` business-day query parameters; null = absent, undefined = invalid. */
export function dayParam(url: URL, name: string): string | null | undefined {
  const v = url.searchParams.get(name);
  if (v === null) return null;
  return isCalendarDay(v) ? v : undefined;
}
