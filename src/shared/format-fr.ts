/**
 * French date formatting for the learning screens (Phase 3C.4), usable on the server and in
 * the browser. Business days "YYYY-MM-DD" are formatted as calendar days (UTC, no shift);
 * instants (ingestion, recording) in Africa/Kinshasa, the Phase 1 date convention.
 */
const DAY = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const INSTANT = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kinshasa" });

const asDay = (day: string) => new Date(`${day}T00:00:00Z`);

/** « 23 octobre 2026 » */
export function dayFr(day: string): string {
  return DAY.format(asDay(day));
}
/** « jeudi 23 octobre 2026 » */
export function weekdayFr(day: string): string {
  return WEEKDAY.format(asDay(day));
}
/** « 23 oct. » */
export function shortDayFr(day: string): string {
  return SHORT.format(asDay(day));
}
/** « octobre 2026 » from "2026-10" */
export function monthFr(month: string): string {
  return MONTH.format(asDay(`${month}-01`));
}
/** « 27 octobre 2026 à 11:00 » (Africa/Kinshasa) from an RFC 3339 instant. */
export function instantFr(iso: string): string {
  return INSTANT.format(new Date(iso));
}
/** The Kinshasa business day of an instant (to compare an ingestion with an actual date). */
export function kinshasaDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kinshasa", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export function addDaysIso(day: string, n: number): string {
  const d = asDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "YYYY-MM" +/- n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Plural helper: « 1 séance », « 3 séances », « 0 séance ». */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n <= 1 ? one : many}`;
}
