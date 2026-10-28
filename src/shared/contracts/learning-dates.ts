/**
 * Learning date validation BEFORE any SQL cast (Phase 3C.3 correction
 * C3-CURSOR-CALENDAR-VALIDATION). A value accepted here is one PostgreSQL casts without error:
 * a real calendar day of year 0001-9999 (JavaScript accepts year 0000, PostgreSQL `date` does
 * not: there is no year zero), and a UTC timestamp whose hour, minute and second fields are in
 * range, with its six microsecond digits kept as text (never round-tripped through a JS Date,
 * which keeps only milliseconds and would make a keyset cursor skip records).
 */
import { isCalendarDay } from "./children";

const MIN_DAY = "0001-01-01";

/** "YYYY-MM-DD", a real calendar day PostgreSQL accepts as a `date` (year 0001-9999). */
export function isLearningDay(value: string): boolean {
  return isCalendarDay(value) && value >= MIN_DAY;
}

const UTC_MICROS = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})\.\d{6}Z$/;

/** "YYYY-MM-DDTHH:MM:SS.ffffffZ" (UTC, exactly six fractional digits) with every field in range. */
export function isLearningUtcMicros(value: string): boolean {
  const m = UTC_MICROS.exec(value);
  if (!m) return false;
  return isLearningDay(m[1]!) && Number(m[2]) <= 23 && Number(m[3]) <= 59 && Number(m[4]) <= 59;
}

const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/;

/**
 * An RFC 3339 instant of a learning ANSWER (Phase 3C.4 correction C4-RUNTIME-INVALID-INSTANT),
 * checked before any formatter sees it: the API's UTC milliseconds ("…:00.123Z") and the
 * allowed microsecond and offset forms, every field in range — a real calendar day of year
 * 0001-9999, hour 00-23, minute and second 00-59 (no leap second: a JavaScript Date refuses
 * it), offset hour 00-23 and minute 00-59 — and an instant the JavaScript Date parses.
 */
export function isLearningInstant(value: string): boolean {
  const m = INSTANT.exec(value);
  if (!m) return false;
  const inRange = isLearningDay(m[1]!) && Number(m[2]) <= 23 && Number(m[3]) <= 59 && Number(m[4]) <= 59;
  const offsetOk = m[5] === undefined || (Number(m[5]) <= 23 && Number(m[6]) <= 59);
  return inRange && offsetOk && Number.isFinite(Date.parse(value));
}
