/**
 * TEKA-V2-P02-A shared primitives of the V2 contracts: bounded identifiers, ISO civil dates and
 * year-months computed with UTC arithmetic only (never the host time zone or locale), and the
 * plain-text rule every human-readable V2 field obeys (no markup, no URL, no template syntax, no
 * control or invisible format character, NFC). Pure: no I/O, no database, no app wiring.
 */
import { z } from "zod";

/* ------------------------------------------------------------------ civil dates */

/** Civil years accepted by every V2 contract (bounded; wide enough for any future academic year). */
export const CIVIL_YEAR_MIN = 1970;
export const CIVIL_YEAR_MAX = 2999;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY_MS = 86_400_000;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** "YYYY-MM-DD", a real proleptic-Gregorian day of year 1970..2999 (refuses 2027-02-29). */
export function isIsoCivilDate(value: string): boolean {
  const m = ISO_DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < CIVIL_YEAR_MIN || y > CIVIL_YEAR_MAX || mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

/** "YYYY-MM" of year 1970..2999. */
export function isYearMonth(value: string): boolean {
  const m = YEAR_MONTH_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  return y >= CIVIL_YEAR_MIN && y <= CIVIL_YEAR_MAX;
}

/** Days since 1970-01-01 of a valid civil date (UTC arithmetic; the host zone never matters). */
export function civilDayNumber(date: string): number {
  const m = ISO_DATE_RE.exec(date);
  if (!m || !isIsoCivilDate(date)) throw new RangeError("invalid_civil_date");
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS;
}

export function civilDateFromDayNumber(dayNumber: number): string {
  if (!Number.isInteger(dayNumber)) throw new RangeError("invalid_day_number");
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

export function addCivilDays(date: string, days: number): string {
  return civilDateFromDayNumber(civilDayNumber(date) + days);
}

/** Inclusive count of civil days from start to end (0 when end < start). */
export function civilDaySpan(start: string, end: string): number {
  return Math.max(0, civilDayNumber(end) - civilDayNumber(start) + 1);
}

/** ISO 8601 weekday: 1 = Monday .. 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export function isoWeekdayOf(date: string): IsoWeekday {
  const w = new Date(civilDayNumber(date) * DAY_MS).getUTCDay();
  return (w === 0 ? 7 : w) as IsoWeekday;
}

export function yearMonthOf(date: string): string {
  return date.slice(0, 7);
}

export const isoCivilDate = z.string().max(10).refine(isIsoCivilDate, { message: "invalid_civil_date" });
export const yearMonth = z.string().max(7).refine(isYearMonth, { message: "invalid_year_month" });
export const isoWeekday = z.number().int().min(1).max(7);

/** "YYYY-YYYY" with consecutive years (generic: any academic year, not only 2026-2027). */
export function isAcademicYearId(value: string): boolean {
  const m = /^(\d{4})-(\d{4})$/.exec(value);
  if (!m) return false;
  const a = Number(m[1]);
  return Number(m[2]) === a + 1 && a >= CIVIL_YEAR_MIN && a < CIVIL_YEAR_MAX;
}
export const academicYearId = z.string().max(9).refine(isAcademicYearId, { message: "invalid_academic_year" });

/* ------------------------------------------------------------------ identifiers */

export const SHA256_RE = /^[0-9a-f]{64}$/;
export const sha256Hex = z.string().regex(SHA256_RE, { message: "invalid_sha256" });

/** Positive, bounded integer version of an immutable record. */
export const recordVersion = z.number().int().min(1).max(1_000_000);

/** Lower-case kebab slug (release ids, calendar ids, holiday and vacation keys). */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const slug = (max = 64) => z.string().min(1).max(max).regex(SLUG_RE, { message: "invalid_slug" });

/* ------------------------------------------------------------------ plain text */

export type SafeTextIssue = "empty" | "edge_whitespace" | "not_nfc" | "control_character" | "markup" | "url" | "template_syntax";

/** An HTML/XML tag opener, comment, processing instruction or a character/entity reference. */
const MARKUP = /<\s*[A-Za-z!/?]|&#?[A-Za-z0-9]+;/;
/** Any scheme://, any script-capable or inline-data scheme, or a bare www. host. */
const URL_LIKE = /[A-Za-z][A-Za-z0-9+.-]*:\/\/|\b(?:javascript|vbscript|data|file|blob|about):|\bwww\.\S/i;
const TEMPLATE_SYNTAX = /\{\{|\}\}|\$\{|\{%|%\}/;
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/**
 * The one plain-text rule of V2 UI strings. Text is RENDERED AS TEXT, never as HTML, so markup,
 * links and template syntax have no legitimate use; refusing them keeps authored content from
 * smuggling a script, an external URL or an injection payload through any later renderer.
 * `multiline` allows LF (transcripts, longer notes); never CR, tabs or invisible format characters.
 */
export function safeTextIssue(value: string, opts: { multiline?: boolean } = {}): SafeTextIssue | null {
  if (value.trim().length === 0) return "empty";
  if (value !== value.trim()) return "edge_whitespace";
  if (value !== value.normalize("NFC")) return "not_nfc";
  const body = opts.multiline ? value.replace(/\n/g, "") : value;
  if (CONTROL_OR_FORMAT.test(body)) return "control_character";
  if (MARKUP.test(value)) return "markup";
  if (URL_LIKE.test(value)) return "url";
  if (TEMPLATE_SYNTAX.test(value)) return "template_syntax";
  return null;
}

export function safeText(max: number, opts: { multiline?: boolean } = {}) {
  return z
    .string()
    .max(max)
    .superRefine((v, ctx) => {
      const issue = safeTextIssue(v, opts);
      if (issue) ctx.addIssue({ code: "custom", message: `unsafe_text:${issue}` });
    });
}

/** Duplicate members of a list (first repeated value each), for uniqueness refinements. */
export function duplicatesOf<T>(values: readonly T[]): T[] {
  const seen = new Set<T>();
  const dup = new Set<T>();
  for (const v of values) (seen.has(v) ? dup : seen).add(v);
  return [...dup];
}
