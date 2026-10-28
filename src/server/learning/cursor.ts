/**
 * Opaque keyset cursors of the learning history reads (Phase 3C.3 observations, Phase 3C.4
 * sessions, R68): [business day, UTC timestamp with six microsecond digits, record id].
 * Private (it carries an id; registered by name as `nextCursor`). The timestamp stays text
 * end to end, never a JS Date (which keeps milliseconds only and would make a page skip or
 * repeat records tied below the millisecond). Every field is validated as a value
 * PostgreSQL casts without error BEFORE any SQL (C3-CURSOR-CALENDAR-VALIDATION).
 */
import { normalizeUuid } from "../services/ids";
import { isLearningDay, isLearningUtcMicros } from "@/shared/contracts/learning-dates";

export type Cursor = { o: string; r: string; i: string };

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify([c.o, c.r, c.i]), "utf8").toString("base64url");
}

export function decodeCursor(s: string): Cursor | null {
  try {
    const v = JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === "string")) return null;
    const [o, r, i] = v as [string, string, string];
    // Real PostgreSQL date / timestamp fields BEFORE any cast (2026-02-30, month 13, hour 25 or
    // year 0000 are 422 invalid_cursor, never a 500); the six microsecond digits stay text.
    if (!isLearningDay(o) || !isLearningUtcMicros(r) || !normalizeUuid(i)) return null;
    return { o, r, i: normalizeUuid(i)! };
  } catch {
    return null;
  }
}

/** SQL text of a timestamptz as the cursor's UTC microsecond form. */
export const MICROS_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';

/** `limit` query parameter of a history page: absent = max; 1..max; anything else invalid (NaN). */
export function pageLimit(raw: string | null, max: number): number {
  if (raw === null) return max;
  return /^\d{1,3}$/.test(raw) ? Number(raw) : Number.NaN;
}
