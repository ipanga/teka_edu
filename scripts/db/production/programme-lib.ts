/**
 * Phase 09-A (review #14 N1, #15 MAJOR-1): the pilot programme row (teka_v2_release.pilot_programme, migration 0032) through
 * the reviewed production path: `teka-dbops.sh --root $ROOT migrator <sha> --confirm=db-<12 hex> -- pilot-programme …`, i.e.
 * the verified production-migrator image of the release, its secret file teka_migrator_database_url and the Teka CA
 * (verify-full TLS, target identity proven by production-db.ts before this runs). Nothing is copied to the DB host and no
 * secret is ever on a command line.
 *
 *   pilot-programme record --starts-on YYYY-MM-DD [--last-lesson-date YYYY-MM-DD] --recorded-by <label> --reference <text>
 *                          [--allow-missing GRADE:YYYY-MM-DD[,…]]… [--allow-shrink] [--execute]
 *   pilot-programme extend --last-lesson-date YYYY-MM-DD --recorded-by <label> --reference <text>
 *                          [--allow-missing GRADE:YYYY-MM-DD[,…]]… [--execute]
 *   pilot-programme remove [--execute]
 *   pilot-programme verify                       (read only)
 *
 * Dry run by default (the transaction is rolled back). ONE transaction: the session must be teka_migrator and NOT a
 * superuser session that switched role (current_user AND session_user checked); 0032 applied; the three runtime_toggle
 * rows are locked FOR SHARE and every V2 switch must be off for record / remove (no switch can turn on until commit);
 * every column is written (recorded_at = now()); the verification is read inside the same transaction. It never writes a
 * switch. The window starts at 2026-09-01 (PILOT-ACCESS.md). record's last lesson date defaults to the RECORDED one
 * (2026-09-11 without a row); it never shrinks the window without --allow-shrink, and a date after 2026-09-11 / the
 * recorded one needs the published continuity of extend (or the exact --allow-missing list). Every record / extend outcome prints
 * the previous row (to copy into the production log) and the proposed row (also on a dry run).
 *
 * Phase 10-A (docs/v2-phase10a/PROGRAMME-EXTENSION.md): `extend` only moves the window's LAST lesson date later, up to the
 * end of the 2026-2027 school year (2027-07-02; more than 62 days after the first date needs migration 0033). It keeps
 * first_lesson_date and starts_on, so no household's pilot day and no date already reached changes; it is therefore
 * allowed while the pilot runs (switches on). It locks the row FOR UPDATE, refuses without a row, refuses to shorten,
 * rewrites last_lesson_date + recorded_by + reference + recorded_at, and reads the row back in the same transaction.
 * It refuses an unchanged date, and a date range with an unpublished lesson day on an ENROLLED route unless that exact
 * day is listed (TD-88, below); the outcome prints the previous row (its provenance) and the coverage for the operator log.
 *
 * TD-88 (owner decision 2026-12-12): the continuity guard is computed over the ACTUAL enrolled routes, i.e. the distinct
 * (calendar version, grade) of the OPEN child_grade_enrollment rows of ADMITTED pilot households (invitation not
 * revoked) whose calendar version belongs to a PUBLISHED curriculum release (the routes the family code can serve). The
 * missing set is every (grade, date) such that the date is an eligible date of that route's calendar after the current
 * last lesson date (or 2026-09-11) up to the requested date and the route has no visible edition that day. The operator
 * lists the accepted pairs with --allow-missing; the missing set must EQUAL that list: an unlisted missing pair refuses,
 * and a listed pair that is not missing (published since, outside the range, not an eligible date, grade not enrolled)
 * refuses too, so a stale list is caught. Routes with no enrollment are ignored; no enrolled route at all refuses. The
 * whole-range --allow-unpublished switch is withdrawn: it is refused with a message naming --allow-missing.
 * The listed dates are bounded by an owner decision (ALLOWANCE_DECISIONS): 2026-09-30 by default (decision 2026-12-12);
 * a later bound only when --reference cites a recorded decision as owner-decision:YYYY-MM-DD (decision 2026-12-20).
 * The enrollment table is under FORCE RLS; teka_migrator reads it only inside teka_superadmin.begin_read() … end_read()
 * (the existing 0030 gate, same transaction), and only the distinct route keys: no child, household or user id.
 */
import type pg from "pg";
import { calendarConfig } from "../../../src/shared/contracts/v2/calendar";
import { eligibleDates, expandCalendar } from "../../../src/server/v2/planning/calendar";
import { ProductionDbError } from "./production-db";

/**
 * first: the programme's first lesson date (fixed); last: record's default last lesson date (the first pilot);
 * schoolYearLast: the last eligible date of the 2026-2027 calendar (content/v2/foundations/calendar-drc-2026-2027.json).
 */
export const PROGRAMME_WINDOW = { first: "2026-09-01", last: "2026-09-11", schoolYearLast: "2027-07-02" } as const;
/** The window bound of migration 0032 (days); a longer window needs 0033 (366). */
const WINDOW_DAYS_0032 = 62;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export type ProgrammeCommand =
  | { action: "record"; execute: boolean; startsOn: string; lastLessonDate?: string; recordedBy: string; reference: string; allowMissing?: readonly string[]; allowShrink?: boolean }
  | { action: "extend"; execute: boolean; lastLessonDate: string; recordedBy: string; reference: string; allowMissing?: readonly string[] }
  | { action: "remove"; execute: boolean }
  | { action: "verify"; execute: false };

function isoDay(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const bad = (issue: string) => new ProductionDbError("usage", [issue]);
function text(v: string, name: string, max: number): string {
  const t = v.trim();
  if (t.length < 1 || t.length > max || CONTROL.test(v)) throw bad(`${name} must be 1..${max} printable characters`);
  return t;
}
function lastDate(last: string): string {
  if (!isoDay(last)) throw bad("--last-lesson-date must be a calendar date YYYY-MM-DD");
  if (last < PROGRAMME_WINDOW.last || last > PROGRAMME_WINDOW.schoolYearLast) throw bad("--last-lesson-date must be within 2026-09-11 … 2027-07-02");
  return last;
}

/** TD-88: the pilot grades an allowance may name. */
const ALLOW_GRADES = ["PS", "MS", "GS"] as const;
/** At most every eligible date of the school year for each pilot grade (213 × 3). */
const MAX_ALLOWANCES = 640;
const PAIR = /^(PS|MS|GS):(\d{4}-\d{2}-\d{2})$/;
/**
 * Owner decision 2026-12-12: unpublished-day exceptions are approved ONLY for the current September extension (owner's
 * household), never as a standing mechanism. This stays the DEFAULT bound: a --reference that cites no owner decision
 * gets it (ALLOWANCE_DECISIONS for a later bound).
 */
export const ALLOWANCE_LAST = "2026-09-30";
const DEFAULT_DECISION = "2026-12-12";

/**
 * The owner decisions that bound the --allow-missing dates (append-only; every entry is a reviewed code change). A run
 * gets a later bound ONLY when its --reference cites the decision as `owner-decision:YYYY-MM-DD` (exactly one citation;
 * the reference is written to the programme row, so the row and the production log name the decision). No bound is
 * after the calendar's last school day (2027-07-02). The exact-equality rule (requireCoverage) is unchanged.
 *   2026-12-12: the September 2026 extension only (= ALLOWANCE_LAST, the default).
 *   2026-12-20: owner (chat): "I approve preparing the programme extension beyond September 30 as eligible content becomes
 *               available … Use the existing exact missing grade/date allowance mechanism. Provide the verified list of
 *               missing assignments before the actual extension. Never expose unpublished or blocked lessons."
 *               Bound: the end of the 2026-2027 school year.
 */
export const ALLOWANCE_DECISIONS: Readonly<Record<string, string>> = Object.freeze({
  [DEFAULT_DECISION]: ALLOWANCE_LAST,
  "2026-12-20": PROGRAMME_WINDOW.schoolYearLast,
});
export type AllowanceBound = { decision: string; last: string };
const DEFAULT_BOUND: AllowanceBound = { decision: DEFAULT_DECISION, last: ALLOWANCE_LAST };
/** A citation is a whole token: not preceded by a word character or "-", not followed by a digit. */
const DECISION_CITE = /(?<![\w-])owner-decision:(\d{4}-\d{2}-\d{2})(?!\d)/g;

/**
 * The --allow-missing date bound of a --reference: the bound of the ONE owner decision it cites (`owner-decision:DATE`),
 * or the default (2026-12-12 → ALLOWANCE_LAST) when it cites none. Refused: a cited date with no recorded decision, more
 * than one distinct citation. Values are never echoed (only the recorded decision dates of this file).
 */
export function allowanceBound(reference: string): AllowanceBound {
  const cited = [...new Set([...reference.matchAll(DECISION_CITE)].map((m) => m[1]!))];
  if (cited.length === 0) return DEFAULT_BOUND;
  if (cited.length > 1) throw bad("--reference cites more than one owner decision (owner-decision:YYYY-MM-DD); cite exactly one");
  const decision = cited[0]!;
  const last = Object.hasOwn(ALLOWANCE_DECISIONS, decision) ? ALLOWANCE_DECISIONS[decision] : undefined;
  if (last === undefined) throw bad(`--reference cites an owner decision that is not recorded (recorded: ${Object.keys(ALLOWANCE_DECISIONS).join(", ")}); nothing changed`);
  if (!isoDay(last) || last > PROGRAMME_WINDOW.schoolYearLast) throw bad("an owner-decision bound is not a date within the school year"); // table invariant
  return { decision, last };
}

/**
 * TD-88: the --allow-missing values (each GRADE:YYYY-MM-DD or a comma-separated list of them) as a sorted, distinct list.
 * Refused: a malformed pair, a date that is not a calendar date or not within 2026-09-12 … 2027-07-02 (the 09-A window is
 * grandfathered, never re-checked), a date after the owner-decision bound (default ALLOWANCE_LAST; allowanceBound), a
 * duplicate, more than 640 pairs. Values are never echoed.
 */
export function parseAllowances(values: readonly string[], bound: AllowanceBound = DEFAULT_BOUND): string[] {
  const out = new Set<string>();
  for (const v of values) {
    for (const raw of v.split(",")) {
      const m = PAIR.exec(raw);
      if (!m || !isoDay(m[2]!)) throw bad("--allow-missing takes GRADE:YYYY-MM-DD pairs (GRADE = PS, MS or GS), comma-separated or repeated");
      if (m[2]! <= PROGRAMME_WINDOW.last || m[2]! > PROGRAMME_WINDOW.schoolYearLast) throw bad("--allow-missing dates must be within 2026-09-12 … 2027-07-02");
      if (m[2]! > bound.last) {
        throw bad(
          bound.decision === DEFAULT_DECISION
            ? "--allow-missing is approved for the September 2026 extension only (owner decision 2026-12-12); a later date needs a later owner decision cited in --reference as owner-decision:YYYY-MM-DD"
            : `--allow-missing date after ${bound.last}, the bound of owner decision ${bound.decision}`,
        );
      }
      if (out.has(raw)) throw bad("--allow-missing names a pair more than once");
      out.add(raw);
    }
  }
  if (out.size > MAX_ALLOWANCES) throw bad(`--allow-missing names more than ${MAX_ALLOWANCES} pairs`);
  return [...out].sort(comparePairs);
}
/** Pairs sorted by date, then grade (PS, MS, GS): the order of the household's timeline. */
function comparePairs(a: string, b: string): number {
  const [ga, da] = a.split(":") as [string, string];
  const [gb, db] = b.split(":") as [string, string];
  return da < db ? -1 : da > db ? 1 : ALLOW_GRADES.indexOf(ga as (typeof ALLOW_GRADES)[number]) - ALLOW_GRADES.indexOf(gb as (typeof ALLOW_GRADES)[number]);
}

/** Pure validation (unit-tested); values are never echoed in a refusal. */
export function validateProgramme(c: { startsOn: string; lastLessonDate?: string; recordedBy: string; reference: string; allowMissing?: readonly string[]; allowShrink?: boolean }): {
  startsOn: string;
  /** Absent: keep the recorded last date (2026-09-11 when there is no row); fix check 10-A MAJOR-1. */
  lastLessonDate?: string;
  recordedBy: string;
  reference: string;
  allowMissing: string[];
  allowShrink: boolean;
} {
  if (!isoDay(c.startsOn)) throw bad("--starts-on must be a calendar date YYYY-MM-DD");
  // The programme starts after the first pilot window (unchanged rule); a longer window may continue past starts_on
  // (Phase 10-A): the application never serves a date after the household's real today.
  if (c.startsOn <= PROGRAMME_WINDOW.last) throw bad("--starts-on must be after the first pilot window (2026-09-11)");
  if (c.startsOn > "2027-06-30") throw bad("--starts-on must be within the 2026-2027 school year");
  const reference = text(c.reference, "--reference", 300);
  return {
    startsOn: c.startsOn,
    ...(c.lastLessonDate === undefined ? {} : { lastLessonDate: lastDate(c.lastLessonDate) }),
    recordedBy: text(c.recordedBy, "--recorded-by", 120),
    reference,
    allowMissing: parseAllowances(c.allowMissing ?? [], allowanceBound(reference)),
    allowShrink: c.allowShrink === true,
  };
}

/** Pure validation of `extend` (unit-tested). */
export function validateExtension(c: { lastLessonDate: string; recordedBy: string; reference: string; allowMissing?: readonly string[] }): {
  lastLessonDate: string;
  recordedBy: string;
  reference: string;
  allowMissing: string[];
} {
  const reference = text(c.reference, "--reference", 300);
  return {
    lastLessonDate: lastDate(c.lastLessonDate),
    recordedBy: text(c.recordedBy, "--recorded-by", 120),
    reference,
    allowMissing: parseAllowances(c.allowMissing ?? [], allowanceBound(reference)),
  };
}

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const SWITCHES_ON = `select
  (select count(*) from (select 1 from teka_v2.runtime_toggle where published_read or staff_draft_read or family_enrollment_write for share) a)
+ (select count(*) from (select 1 from teka_v2_pilot.runtime_toggle where staff_editorial or family_read or family_progress for share) b)
+ (select count(*) from (select 1 from teka_v2_release.runtime_toggle where family_read or family_progress for share) c) as n`;
const LOCK_SWITCH_ROWS = `select 1 from teka_v2.runtime_toggle for share; select 1 from teka_v2_pilot.runtime_toggle for share; select 1 from teka_v2_release.runtime_toggle for share`;
const READ = `select id, first_lesson_date::text as first_lesson_date, last_lesson_date::text as last_lesson_date, starts_on::text as starts_on,
  recorded_by, reference, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as recorded_at
  from teka_v2_release.pilot_programme`;

/**
 * TD-88: the published continuity of every ENROLLED pilot route over (from, to] (header). A route is the distinct
 * (calendar version, grade) of an open enrollment of an admitted household on a published release's calendar; for each,
 * every ELIGIBLE date of its own calendar after `from` (the current last lesson date, or 2026-09-11: gaps inside the 09-A
 * window, such as the excluded MS 09-02, are grandfathered) up to `to` with no visible edition is a missing (grade, date)
 * pair. Returns the enrolled route count, the sorted distinct missing pairs "GRADE:YYYY-MM-DD" and the earliest of the
 * routes' latest visible dates (informational; null when a route has nothing visible).
 */
export type Coverage = { routes: number; grades: string[]; missing: string[]; publishedThrough: string | null };
export async function publishedCoverage(client: pg.Client, from: string, to: string): Promise<Coverage> {
  const gate = await client.query<{ ok: boolean }>(
    `select pg_catalog.to_regprocedure('teka_superadmin.begin_read()') is not null and pg_catalog.to_regprocedure('teka_superadmin.end_read()') is not null as ok`,
  );
  if (gate.rows[0]?.ok !== true) throw new ProductionDbError("programme_routes", ["the enrolled routes cannot be read (migration 0030 teka_superadmin gate absent); nothing changed"]);
  await client.query("select teka_superadmin.begin_read()");
  let routes: pg.QueryResult<{ cv: string; grade: string; settings: unknown; dates: string[] | null; last: string | null }>;
  let failed = false;
  try {
    routes = await client.query(
      `with enrolled as (
         select distinct e.calendar_profile_version_id as cv, e.grade_code as grade
           from teka_v2.child_grade_enrollment e
           join teka_v2_release.pilot_household h on h.household_id = e.household_id and h.revoked_at is null
          where e.closed_at is null)
       select r.cv::text as cv, r.grade, c.settings,
              (select array_agg(distinct v.assignment_date::text) from teka_v2_pilot.visible_edition v
                where v.calendar_profile_version_id = r.cv and v.grade_code = r.grade
                  and v.assignment_date > $1::date and v.assignment_date <= $2::date) as dates,
              (select max(v.assignment_date)::text from teka_v2_pilot.visible_edition v
                where v.calendar_profile_version_id = r.cv and v.grade_code = r.grade
                  and v.assignment_date between $3::date and $4::date) as last
         from enrolled r
         join teka_v2.calendar_profile_version c on c.id = r.cv
         join teka_v2.curriculum_release cr on cr.id = c.release_id and cr.status = 'published'
        order by 1, 2`,
      [from, to, PROGRAMME_WINDOW.first, PROGRAMME_WINDOW.schoolYearLast],
    );
  } catch (e) {
    failed = true; // review MINOR-A1: the aborted transaction is rolled back by the caller; keep the original error
    throw e;
  } finally {
    if (!failed) await client.query("select teka_superadmin.end_read()");
  }
  const missing = new Set<string>();
  const grades = new Set<string>();
  let publishedThrough: string | null = null;
  let anyUnpublished = false;
  for (const rt of routes.rows) {
    const cfg = calendarConfig.safeParse(rt.settings);
    if (!cfg.success) throw new ProductionDbError("programme_calendar", ["an enrolled route's published calendar does not parse; nothing changed"]);
    grades.add(rt.grade);
    const have = new Set(rt.dates ?? []);
    for (const d of eligibleDates(expandCalendar(cfg.data))) {
      if (d <= from || d > to || have.has(d)) continue;
      missing.add(`${rt.grade}:${d}`);
    }
    if (rt.last === null) anyUnpublished = true;
    else if (publishedThrough === null || rt.last < publishedThrough) publishedThrough = rt.last;
  }
  return { routes: routes.rows.length, grades: [...grades].sort(), missing: [...missing].sort(comparePairs), publishedThrough: anyUnpublished ? null : publishedThrough };
}

/**
 * TD-88: the missing set must EQUAL the allowed set (header). The refusal names the pairs (grade and date only), so the
 * operator can compare them with the package before deciding; nothing is changed.
 */
export function requireCoverage(c: Coverage, allowed: readonly string[]): void {
  if (c.routes === 0) {
    throw new ProductionDbError("programme_no_routes", ["no open enrollment of an admitted pilot household on a published calendar: nothing to check; nothing changed"]);
  }
  const allow = new Set(allowed);
  const have = new Set(c.missing);
  const unlisted = c.missing.filter((p) => !allow.has(p));
  const stale = allowed.filter((p) => !have.has(p));
  if (unlisted.length === 0 && stale.length === 0) return;
  const issues: string[] = [];
  if (unlisted.length > 0) issues.push(`${unlisted.length} unpublished lesson day(s) of the enrolled routes are not listed in --allow-missing: ${unlisted.join(",")}`);
  if (stale.length > 0) issues.push(`${stale.length} --allow-missing pair(s) are not missing (published, outside the range, not a lesson day, or no enrolled route): ${stale.join(",")}`);
  issues.push(`enrolled routes ${c.routes}, grades ${c.grades.join(",")}; the --allow-missing list must equal the missing set exactly; nothing changed`);
  throw new ProductionDbError("programme_unpublished", issues);
}

export type ProgrammeOutcome = {
  status: "dry_run" | "recorded" | "extended" | "removed" | "read";
  action: string;
  programme: Record<string, unknown> | null;
  switchesOn: number;
  /** record / extend: the row before the change (its provenance MUST be copied to the production log) and the coverage. */
  previous?: Record<string, unknown> | null;
  /** record / extend: the row this command writes (a dry run shows it without writing). */
  proposed?: Record<string, unknown>;
  publishedThrough?: string | null;
  /**
   * TD-88, record / extend when the last date moves later: the enrolled routes checked, their grades, the missing
   * (grade, date) pairs (equal to the accepted --allow-missing list on success; copy it to the production log).
   */
  coverage?: { from: string; to: string; routes: number; grades: string[]; missing: string[] };
};

/** Whether the database window rule is the 0033 one (366 days); false on a 0032 database (62 days). */
async function schoolYearRule(client: pg.Client): Promise<boolean> {
  const r = await client.query<{ def: string | null }>(
    `select pg_catalog.pg_get_constraintdef(c.oid) as def from pg_catalog.pg_constraint c
      where c.conrelid = 'teka_v2_release.pilot_programme'::regclass and c.conname = 'pilot_programme_window_check'`,
  );
  return /<= 366\)/.test(r.rows[0]?.def ?? "");
}
function needsSchoolYearRule(last: string): boolean {
  return dayDiff(PROGRAMME_WINDOW.first, last) > WINDOW_DAYS_0032;
}

export async function pilotProgramme(client: pg.Client, cmd: ProgrammeCommand): Promise<ProgrammeOutcome> {
  if (cmd.action === "extend") return extendProgramme(client, cmd);
  const values = cmd.action === "record" ? validateProgramme(cmd) : null;
  await client.query(cmd.action === "verify" || !cmd.execute ? "begin read only" : "begin");
  try {
    const who = await client.query<{ cu: string; su: string; sup: boolean; has: boolean }>(
      `select current_user::text as cu, session_user::text as su,
              coalesce((select r.rolsuper from pg_catalog.pg_roles r where r.rolname = session_user), true) as sup,
              pg_catalog.to_regclass('teka_v2_release.pilot_programme') is not null as has`,
    );
    const w = who.rows[0]!;
    if (w.cu !== "teka_migrator" || w.su !== "teka_migrator" || w.sup) throw new ProductionDbError("programme_role", ["pilot-programme runs as teka_migrator only (no superuser session, no SET ROLE)"]);
    if (!w.has) throw new ProductionDbError("programme_missing", ["migration 0032 (teka_v2_release.pilot_programme) is not applied"]);
    if (cmd.action !== "verify" && cmd.execute) await client.query(LOCK_SWITCH_ROWS);
    // Fix check 10-A MAJOR-1: record never silently shrinks a window (default = the recorded last date), shrinks only with
    // --allow-shrink, and a longer window needs the same published continuity as extend (TD-88: the exact --allow-missing list).
    const previous = (await client.query<Record<string, unknown>>(`${READ} ${cmd.action === "record" && cmd.execute ? "for update" : ""}`)).rows[0] ?? null;
    let target: string | null = null;
    let coverage: Coverage | null = null;
    let base: string | null = null;
    if (values) {
      const recorded = typeof previous?.last_lesson_date === "string" ? previous.last_lesson_date : null;
      target = values.lastLessonDate ?? recorded ?? PROGRAMME_WINDOW.last;
      if (recorded !== null && target < recorded && !values.allowShrink) {
        throw new ProductionDbError("programme_shorten", ["record would move the last lesson date earlier than the recorded one (pass --allow-shrink deliberately); nothing changed"]);
      }
      if (needsSchoolYearRule(target) && !(await schoolYearRule(client))) {
        throw new ProductionDbError("programme_window", ["a window longer than 62 days needs migration 0033 (0033_v2_programme_school_year); nothing changed"]);
      }
      base = recorded !== null && recorded > PROGRAMME_WINDOW.last ? recorded : PROGRAMME_WINDOW.last;
      if (target > base) {
        coverage = await publishedCoverage(client, base, target);
        requireCoverage(coverage, values.allowMissing);
      } else if (values.allowMissing.length > 0) {
        throw new ProductionDbError("programme_unpublished", ["--allow-missing is given but the last lesson date does not move later: nothing is checked; nothing changed"]);
      }
    }
    const on = Number((await client.query<{ n: string }>(cmd.action !== "verify" && cmd.execute ? SWITCHES_ON : SWITCHES_ON.replaceAll(" for share", ""))).rows[0]!.n);
    if (cmd.action !== "verify" && on !== 0) {
      throw new ProductionDbError("switches_on", ["a V2 switch is on: record the programme before stage 1, remove it only after `switches --state off`; nothing changed"]);
    }
    let status: ProgrammeOutcome["status"] = cmd.action === "verify" ? "read" : "dry_run";
    if (cmd.action === "record" && cmd.execute && values) {
      await client.query(
        `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference, recorded_at)
         values (1, $1::date, $2::date, $3::date, $4, $5, now())
         on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
           starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = excluded.recorded_at`,
        [PROGRAMME_WINDOW.first, target, values.startsOn, values.recordedBy, values.reference],
      );
      status = "recorded";
    } else if (cmd.action === "remove" && cmd.execute) {
      await client.query("delete from teka_v2_release.pilot_programme");
      status = "removed";
    }
    const row = (await client.query<Record<string, unknown>>(READ)).rows[0] ?? null;
    if (status === "recorded" && (row?.starts_on !== values!.startsOn || row?.first_lesson_date !== PROGRAMME_WINDOW.first || row?.last_lesson_date !== target)) {
      throw new ProductionDbError("programme_verify", ["the recorded row does not read back as written; rolled back"]);
    }
    if (status === "removed" && row) throw new ProductionDbError("programme_verify", ["the row is still present; rolled back"]);
    await client.query(status === "recorded" || status === "removed" ? "commit" : "rollback");
    if (!values) return { status, action: cmd.action, programme: row, switchesOn: on };
    const proposed = { first_lesson_date: PROGRAMME_WINDOW.first, last_lesson_date: target, starts_on: values.startsOn, recorded_by: values.recordedBy, reference: values.reference };
    return { status, action: cmd.action, programme: row, switchesOn: on, previous, proposed, publishedThrough: coverage?.publishedThrough ?? null, ...coverageOut(coverage, base, target) };
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}

function coverageOut(c: Coverage | null, from: string | null, to: string | null): Pick<ProgrammeOutcome, "coverage"> {
  return c && from && to ? { coverage: { from, to, routes: c.routes, grades: c.grades, missing: c.missing } } : {};
}

/**
 * Phase 10-A: `extend` (see the header). Allowed with the V2 switches on: it only appends dates after the current last
 * lesson date and keeps first_lesson_date and starts_on, so every household keeps its pilot day and every date it already
 * reached. The row lock serialises concurrent operator runs; family reads keep reading the committed row.
 */
async function extendProgramme(client: pg.Client, cmd: Extract<ProgrammeCommand, { action: "extend" }>): Promise<ProgrammeOutcome> {
  const values = validateExtension(cmd);
  await client.query(cmd.execute ? "begin" : "begin read only");
  try {
    const who = await client.query<{ cu: string; su: string; sup: boolean; has: boolean }>(
      `select current_user::text as cu, session_user::text as su,
              coalesce((select r.rolsuper from pg_catalog.pg_roles r where r.rolname = session_user), true) as sup,
              pg_catalog.to_regclass('teka_v2_release.pilot_programme') is not null as has`,
    );
    const w = who.rows[0]!;
    if (w.cu !== "teka_migrator" || w.su !== "teka_migrator" || w.sup) throw new ProductionDbError("programme_role", ["pilot-programme runs as teka_migrator only (no superuser session, no SET ROLE)"]);
    if (!w.has) throw new ProductionDbError("programme_missing", ["migration 0032 (teka_v2_release.pilot_programme) is not applied"]);
    if (needsSchoolYearRule(values.lastLessonDate) && !(await schoolYearRule(client))) {
      throw new ProductionDbError("programme_window", ["a window longer than 62 days needs migration 0033 (0033_v2_programme_school_year); nothing changed"]);
    }
    const on = Number((await client.query<{ n: string }>(SWITCHES_ON.replaceAll(" for share", ""))).rows[0]!.n);
    const current = (await client.query<{ first_lesson_date: string; last_lesson_date: string; starts_on: string }>(
      `select first_lesson_date::text as first_lesson_date, last_lesson_date::text as last_lesson_date, starts_on::text as starts_on
         from teka_v2_release.pilot_programme where id = 1 ${cmd.execute ? "for update" : ""}`,
    )).rows[0];
    if (!current) throw new ProductionDbError("programme_absent", ["no programme row: record it first (switches off); nothing changed"]);
    if (current.first_lesson_date !== PROGRAMME_WINDOW.first) throw new ProductionDbError("programme_unexpected", ["the recorded first lesson date is not 2026-09-01; nothing changed"]);
    if (values.lastLessonDate < current.last_lesson_date) {
      throw new ProductionDbError("programme_shorten", ["extend never moves the last lesson date earlier (households could lose a day already reached); nothing changed"]);
    }
    if (values.lastLessonDate === current.last_lesson_date) {
      throw new ProductionDbError("programme_unchanged", ["the last lesson date is already that date; nothing changed"]);
    }
    // Review 10-A finding 1 + fix check MINOR-2 + TD-88: the window never goes beyond what every ENROLLED route has
    // published CONTINUOUSLY (every eligible date after the current last lesson date), except the exact (grade, date)
    // pairs the owner accepted with --allow-missing (shown as an empty day with the library open by the 10-A application).
    const base = current.last_lesson_date > PROGRAMME_WINDOW.last ? current.last_lesson_date : PROGRAMME_WINDOW.last;
    const coverage = await publishedCoverage(client, base, values.lastLessonDate);
    const publishedThrough = coverage.publishedThrough;
    requireCoverage(coverage, values.allowMissing);
    const previous = (await client.query<Record<string, unknown>>(READ)).rows[0] ?? null;
    let status: ProgrammeOutcome["status"] = "dry_run";
    if (cmd.execute) {
      const u = await client.query(
        `update teka_v2_release.pilot_programme set last_lesson_date = $1::date, recorded_by = $2, reference = $3, recorded_at = now()
          where id = 1 and first_lesson_date = $4::date and starts_on = $5::date`,
        [values.lastLessonDate, values.recordedBy, values.reference, current.first_lesson_date, current.starts_on],
      );
      if (u.rowCount !== 1) throw new ProductionDbError("programme_verify", ["the programme row changed during the operation; rolled back"]);
      status = "extended";
    }
    const row = (await client.query<Record<string, unknown>>(READ)).rows[0] ?? null;
    if (
      status === "extended" &&
      (row?.last_lesson_date !== values.lastLessonDate || row?.first_lesson_date !== current.first_lesson_date || row?.starts_on !== current.starts_on || row?.recorded_by !== values.recordedBy || row?.reference !== values.reference)
    ) {
      throw new ProductionDbError("programme_verify", ["the extended row does not read back as written; rolled back"]);
    }
    await client.query(status === "extended" ? "commit" : "rollback");
    const proposed = { first_lesson_date: current.first_lesson_date, last_lesson_date: values.lastLessonDate, starts_on: current.starts_on, recorded_by: values.recordedBy, reference: values.reference };
    return { status, action: cmd.action, programme: row, switchesOn: on, previous, proposed, publishedThrough, ...coverageOut(coverage, base, values.lastLessonDate) };
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}
