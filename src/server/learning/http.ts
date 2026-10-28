/**
 * Phase 3C.2 learning routes: response mapping and the typed-refusal mapper given to
 * withActor (`abort`). A LearningRefusal is thrown inside the request transaction, which has
 * therefore rolled back entirely when it is answered here (no partial session, binding,
 * event, version, idempotency record or audit).
 */
import { json, problem } from "../http/problem";
import { LearningRefusal, type LearningResult } from "../services/learning";
import { isLearningDay } from "@/shared/contracts/learning-dates";

export function learningAbort(e: unknown, requestId: string): Response | null {
  if (!(e instanceof LearningRefusal)) return null;
  return problem(e.status, e.code, { requestId, ...e.extra });
}

export function learningResponse<T>(r: LearningResult<T>): Response {
  return r.kind === "ok" ? json(r.status, r.body) : json(r.status, r.body, { "Idempotent-Replay": "true" });
}

/** Optional `from` / `to` business-day query parameters; null = absent, undefined = invalid (incl. year 0000, which PostgreSQL rejects). */
export function dayParam(url: URL, name: string): string | null | undefined {
  const v = url.searchParams.get(name);
  if (v === null) return null;
  return isLearningDay(v) ? v : undefined;
}

/**
 * The `from` / `to` pair of a history read, validated before any SQL: 422 validation_failed
 * (invalid_date, or invalid_range when from > to); otherwise the bounds.
 */
export function dayRange(url: URL, requestId: string): { from: string | null; to: string | null } | Response {
  const from = dayParam(url, "from");
  const to = dayParam(url, "to");
  const invalid = (field: string, code: string) => problem(422, "validation_failed", { requestId, errors: [{ field, code }] });
  if (from === undefined) return invalid("from", "invalid_date");
  if (to === undefined) return invalid("to", "invalid_date");
  if (from !== null && to !== null && from > to) return invalid("to", "invalid_range");
  return { from, to };
}

/** "YYYY-MM" of a real month PostgreSQL accepts (year 0001-9999). */
export function isLearningMonth(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) && isLearningDay(`${v}-01`);
}

/**
 * The statistics period (Phase 3C.4): `from` / `to` as dayRange, OR one calendar `month`
 * (never both: 422 conflicting_period, rather than silently preferring one).
 */
export function statsPeriod(url: URL, requestId: string): { from: string | null; to: string | null; month: string | null } | Response {
  const month = url.searchParams.get("month");
  const invalid = (field: string, code: string) => problem(422, "validation_failed", { requestId, errors: [{ field, code }] });
  if (month !== null) {
    if (!isLearningMonth(month)) return invalid("month", "invalid_month");
    if (url.searchParams.has("from") || url.searchParams.has("to")) return invalid("month", "conflicting_period");
    return { from: null, to: null, month };
  }
  const range = dayRange(url, requestId);
  return range instanceof Response ? range : { ...range, month: null };
}
