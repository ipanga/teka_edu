/**
 * Pilot « Bibliothèque » read model (server-only, pure read, inside the request-context transaction).
 *
 * Authorisation is pilotChildView's (child:read, pilot gate, open V2 enrollment, fixture day). The library
 * lists the editions that are NOW the visible pointer of THIS child's grade and calendar version, on an
 * eligible date of the calendar version (any month, migration 0027) from the enrollment's start date through the configured fixture day: never a
 * future date, a withdrawn or a superseded edition. Fixture calendar only; the edition's source release is
 * exactly the calendar's published release; digests are re-derived in SQL and every row is re-validated.
 *
 * Media: its URLs are /api/v2/pilot/library-media/<sha256>?child=, granted by pilotLibraryMediaGrant from
 * these same editions. The daily view and the daily media grant (./media) are not widened. No migration:
 * the 0025 family-read policies already admit every visible edition of the child's route.
 */
import { sql } from "drizzle-orm";
import { libraryDomainOf, type LibraryDomainCode } from "@/components/v2/pilot-library/domains";
import type { LibraryEntry, LibraryView } from "@/components/v2/pilot-library/types";
import type { PilotMediaAssets, PilotPlayerLesson } from "@/components/v2/pilot/types";
import { calendarConfig } from "@/shared/contracts/v2/calendar";
import { mediaRefKey } from "@/shared/contracts/v2/media";
import { pilotLesson } from "@/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_ACADEMIC_YEAR, PILOT_FIXTURE_CALENDAR_PROFILE_ID, type PilotChildViewWire } from "@/shared/contracts/v2/pilot-transport";
import type { Identity } from "../../actor/actor";
import type { ContextTx } from "../../db/context";
import { canUseV2Release } from "../feature";
import { eligibleDates, expandCalendar, isVacationLearningDay, type ExpandedCalendar } from "../planning/calendar";
import { pilotChildView } from "./family";
import { loadPilotFixtureIndexes, loadPilotMediaIndex, PILOT_MEDIA_ROUTE, PilotMediaError, pilotMediaGrantFrom, pilotMediaIndexFor, releaseManifestsByEdition, resolvePilotMedia, withReleaseApprovals, type PilotMediaEditionRow, type PilotMediaGrant, type PilotMediaIndex } from "./media";

export const PILOT_LIBRARY_MEDIA_ROUTE = "/api/v2/pilot/library-media";
/** Upper bound of one school year's eligible days; 0025 allows slots 1..4. */
const MAX_DAYS = 230;
const MAX_SLOTS = 4;
const MAX_EDITIONS = MAX_DAYS * MAX_SLOTS;

type RouteRow = {
  household_id: string;
  enrollment_id: string;
  grade_code: string;
  calendar_id: string;
  version_no: number;
  start_date: string | null;
  settings: unknown;
};

type EditionRow = PilotMediaEditionRow & { id: string; lesson_key: string; version_no: number; grade_code: string; assignment_date: string };

type Eligible = { row: EditionRow; lesson: PilotPlayerLesson; domain: LibraryDomainCode; /** A visible edition of the child's CURRENT route (not an earlier class's completed one). */ route: boolean };

/**
 * TEKA-V2-P07D (review MAJOR-1, safe default until the owner decides otherwise): a completed run counts as « terminé »
 * for the parent (library, calendar, progress, history) unless activities were passed without a result (audio
 * unavailable) and NONE was assessed (summary.activitiesAssessed = 0). Such a lesson stays « commencé » and is offered
 * again; a lesson with at least one assessed activity counts as before and reports « dont N non évaluée(s) ».
 */
const COUNTED_DONE = sql`(a.state = 'completed' and not (coalesce((a.summary->>'activitiesNotAssessed')::int, 0) > 0 and coalesce((a.summary->>'activitiesAssessed')::int, 1) = 0))`;
/** Activities not assessed in the best counted completion (0 when one counted run had none). */
const NOT_ASSESSED = sql`coalesce(min(coalesce((a.summary->>'activitiesNotAssessed')::int, 0)) filter (where ${COUNTED_DONE}), 0)::int`;
/**
 * TEKA-V2-P07D.1 (owner order §3): the ASSESSED activities of that same best counted completion (the one with the fewest
 * not assessed, then the most assessed), so the two counts are always reported separately and from one run.
 */
const ASSESSED = sql`coalesce((array_agg(coalesce((a.summary->>'activitiesAssessed')::int, 0) order by coalesce((a.summary->>'activitiesNotAssessed')::int, 0), coalesce((a.summary->>'activitiesAssessed')::int, 0) desc) filter (where ${COUNTED_DONE}))[1], 0)::int`;
/**
 * Activities passed without a result in an in-progress run: the 0031 side rows (07-D.1) or, for a run still in the legacy
 * 07-D shape, progress.notAssessed.
 */
const IN_PROGRESS_SKIPPED = sql`((case when jsonb_typeof(a.progress->'notAssessed') = 'array' then jsonb_array_length(a.progress->'notAssessed') else 0 end)
  + (select count(*)::int from teka_v2_pilot.attempt_not_assessed n where n.attempt_id = a.id))`;

type Scope = { childId: string; householdId: string; enrollmentId: string; editions: Eligible[]; vacation: (date: string) => boolean; expanded: ExpandedCalendar; startDate: string | null };

/**
 * The eligible editions of an enabled child view; null (nothing at all) whenever the route does not check out.
 *
 * `pin` (media grant only) narrows to editions whose content text contains that digest, BEFORE the SQL content hash
 * and the validation. It only removes rows: every row pilotMediaGrantFrom could take a ref from has the digest as a
 * JSON string value of `content`, and jsonb text output writes hex characters literally, so no pinning edition (or
 * alias ref) is lost. Every other predicate, RLS and the per-row re-validation are unchanged.
 */
async function eligibleEditions(tx: ContextTx, view: PilotChildViewWire, pin: string | null = null): Promise<Scope | null> {
  const { gradeCode, calendar, source } = view.placement;
  // The view is enabled only for an admitted request; its date is that request's server-decided day.
  // TEKA-V2-P09A: a programme day is canonical too (its day is the lesson date of the household's pilot day).
  const canonical = view.date.source !== "fixture";
  const programme = view.date.source === "programme" ? (view.date.programme ?? null) : null;
  const selected = view.date.day;
  if (!view.enabled || source !== "v2_enrollment" || gradeCode === null || calendar === null) return null;

  const r = await tx.execute<RouteRow>(sql`
    select n.household_id::text as household_id, n.id::text as enrollment_id, n.grade_code, c.id::text as calendar_id, c.version_no,
           n.start_date::text as start_date, c.settings
      from teka_v2.child_grade_enrollment n
      join teka_v2.calendar_profile_version c on c.id = n.calendar_profile_version_id and c.academic_year_id = n.academic_year_id
      join teka_v2.curriculum_release r on r.id = c.release_id and r.status = 'published'
     where n.child_id = ${view.childId}::uuid and n.closed_at is null
       and c.profile_id = ${PILOT_FIXTURE_CALENDAR_PROFILE_ID} and c.academic_year_id = ${PILOT_FIXTURE_ACADEMIC_YEAR}
       and public.teka_jsonb_sha256(c.settings) = c.settings_sha256
     limit 2`);
  const route = r.rows.length === 1 ? r.rows[0]! : null;
  if (!route || route.grade_code !== gradeCode || calendar.profileId !== PILOT_FIXTURE_CALENDAR_PROFILE_ID || route.version_no !== calendar.versionNo) return null;
  const config = calendarConfig.safeParse(route.settings);
  if (!config.success || config.data.academicYear !== PILOT_FIXTURE_ACADEMIC_YEAR) return null;

  const expanded = expandCalendar(config.data);
  // Canonical: every eligible day of the school year up to today, including before a late enrollment (optional
  // catch-up in the library; nothing is recorded or marked completed for it). Fixture: every eligible day of the calendar
  // version (no month list) from the start date.
  const days = programme
    ? // Programme: only the window's days up to the pilot day's lesson date (never outside the window, never later).
      eligibleDates(expanded).filter((day) => day >= programme.firstLessonDate && day <= selected && day <= programme.lastLessonDate)
    : canonical
    ? eligibleDates(expanded).filter((day) => day <= selected)
    : eligibleDates(expanded).filter((day) => day <= selected && (route.start_date === null || day >= route.start_date));
  const scope: Scope = { childId: view.childId, householdId: route.household_id, enrollmentId: route.enrollment_id, editions: [], vacation: (date) => isVacationLearningDay(expanded, date), expanded, startDate: programme ? null : route.start_date };

  const columns = sql`e.id::text as id, e.lesson_key, e.version_no, e.grade_code, e.assignment_date::text as assignment_date, e.content, e.activity_count,
           (public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok`;
  const pinned = pin === null ? sql`true` : sql`strpos(e.content::text, ${pin}) > 0`;
  const listed = days.length === 0 ? [] : (await tx.execute<EditionRow>(sql`
    select ${columns}
      from teka_v2_pilot.visible_edition v
      join teka_v2_pilot.lesson_edition e
        on e.id = v.edition_id and e.calendar_profile_version_id = v.calendar_profile_version_id and e.grade_code = v.grade_code
       and e.assignment_date = v.assignment_date and e.slot = v.slot
      join teka_v2.calendar_profile_version c on c.id = e.calendar_profile_version_id and c.release_id = e.source_release_id
      join teka_v2.curriculum_release r on r.id = c.release_id and r.status = 'published'
     where v.calendar_profile_version_id = ${route.calendar_id}::uuid and v.grade_code = ${gradeCode}
       and v.assignment_date in (${sql.join(
         days.slice(-MAX_DAYS).map((d) => sql`${d}::date`),
         sql`, `,
       )})
       and v.slot between 1 and ${MAX_SLOTS}
       and e.content_origin = ${canonical ? "canonical" : "fictional_fixture"}
       and ${pinned}
     order by v.assignment_date, v.slot
     limit ${MAX_EDITIONS}`)).rows;

  // Canonical history: editions this child completed outside the current route (an earlier grade) stay listed.
  const past = !canonical ? [] : (await tx.execute<EditionRow>(sql`
    select ${columns}
      from (select h.* from teka_v2_pilot.lesson_edition h
             where h.content_origin = 'canonical'
               and h.id in (select a.edition_id from teka_v2_pilot.lesson_attempt a
                             where a.household_id = ${route.household_id}::uuid and a.child_id = ${view.childId}::uuid and a.state = 'completed')
             order by h.assignment_date, h.slot
             limit ${MAX_EDITIONS}) e
     where ${pinned}
     order by e.assignment_date, e.slot`)).rows;
  const known = new Set(listed.map((row) => row.id));

  for (const row of [...listed, ...past.filter((p) => !known.has(p.id))]) {
    const route = known.has(row.id);
    if (row.digest_ok !== true || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(row.lesson_key)) continue;
    const parsed = pilotLesson.safeParse(row.content);
    if (!parsed.success || parsed.data.activities.length !== row.activity_count) continue;
    const domain = libraryDomainOf(parsed.data.objectiveIds, row.grade_code);
    if (!domain) continue;
    scope.editions.push({ row, lesson: { lessonId: row.lesson_key, version: row.version_no, content: parsed.data }, domain, route });
  }
  return scope;
}

/** The lesson's media with library URLs; an unusable fixture or an unresolved lesson gives none (French text only). */
async function libraryMedia(lesson: PilotPlayerLesson, childId: string, index: PilotMediaIndex | null): Promise<PilotMediaAssets> {
  const none: PilotMediaAssets = { illustrations: {}, audio: {} };
  if (!index) return none;
  const relink = <T extends { src: string }>(assets: Readonly<Record<string, T>>): Record<string, T> =>
    Object.fromEntries(Object.entries(assets).map(([k, a]) => [k, { ...a, src: a.src.replace(PILOT_MEDIA_ROUTE, PILOT_LIBRARY_MEDIA_ROUTE) }]));
  try {
    const m = await resolvePilotMedia(lesson.content, childId, index);
    return { illustrations: relink(m.illustrations), audio: relink(m.audio) };
  } catch (e) {
    if (e instanceof PilotMediaError && e.code === "unresolved") return none;
    throw e;
  }
}

/** Refusals are pilotChildView's own (404 unknown / not granted, 409 child_archived). Writes nothing. */
export async function pilotLibraryView(tx: ContextTx, actor: Identity, childId: string): Promise<LibraryView> {
  const view = await pilotChildView(tx, actor, childId, null);
  const gradeCode = view.placement.gradeCode;
  const canPlay = view.enabled && view.access.canWrite;
  const scope = await eligibleEditions(tx, view);
  if (!scope || scope.editions.length === 0) return { enabled: view.enabled, gradeCode, canPlay, entries: [] };

  // One query for this child's history of all listed editions.
  // TEKA-V2-P07C (owner decision 6): the status is the CURRENT enrollment's (class); a completion recorded in an
  // earlier enrollment is the separate, uncounted marker doneEarlier (same rule as the calendar and the progress page).
  const h = await tx.execute<{ edition_id: string; completed: boolean; started: boolean; done_earlier: boolean; not_assessed: number; assessed: number }>(sql`
    select a.edition_id::text as edition_id,
           bool_or(${COUNTED_DONE} and a.enrollment_id = ${scope.enrollmentId}::uuid) as completed,
           bool_or(a.enrollment_id = ${scope.enrollmentId}::uuid) as started,
           bool_or(${COUNTED_DONE} and a.enrollment_id <> ${scope.enrollmentId}::uuid) as done_earlier,
           coalesce(min(coalesce((a.summary->>'activitiesNotAssessed')::int, 0)) filter (where ${COUNTED_DONE} and a.enrollment_id = ${scope.enrollmentId}::uuid), 0)::int as not_assessed,
           coalesce((array_agg(coalesce((a.summary->>'activitiesAssessed')::int, 0) order by coalesce((a.summary->>'activitiesNotAssessed')::int, 0), coalesce((a.summary->>'activitiesAssessed')::int, 0) desc)
             filter (where ${COUNTED_DONE} and a.enrollment_id = ${scope.enrollmentId}::uuid))[1], 0)::int as assessed
      from teka_v2_pilot.lesson_attempt a
     where a.household_id = ${scope.householdId}::uuid and a.child_id = ${scope.childId}::uuid
       and a.edition_id in (${sql.join(
         scope.editions.map((e) => sql`${e.row.id}::uuid`),
         sql`, `,
       )})
     group by a.edition_id`);
  const history = new Map(h.rows.map((row) => [row.edition_id, row]));

  // Each manifest is loaded once for the whole list. Canonical: every edition uses the manifest of its own approval.
  const release = canUseV2Release();
  const approvals = release ? await releaseManifestsByEdition(tx, scope.editions.map((e) => e.row.id)) : new Map<string, string>();
  const indexes = new Map<string | undefined, PilotMediaIndex | null>();
  const indexOf = async (editionId: string): Promise<PilotMediaIndex | null> => {
    const approved = approvals.get(editionId);
    if (release && approved === undefined) return null;
    let index = indexes.get(approved);
    if (index === undefined) {
      const loaded = await loadPilotMediaIndex(process.env, approved);
      index = loaded.ok ? loaded.index : null;
      indexes.set(approved, index);
    }
    return index;
  };
  // Fixture store (local multi-month preview, media.ts header): each lesson uses the manifest that
  // resolves it entirely; a store that does not load gives no media at all. null: the paths above, unchanged.
  const store = release ? null : await loadPilotFixtureIndexes();
  const entries: LibraryEntry[] = [];
  for (const { row, lesson, domain } of scope.editions) {
    const first = lesson.content.activities[0];
    if (!first) continue;
    const index = store === null ? await indexOf(row.id) : store.ok ? pilotMediaIndexFor(lesson.content, store.indexes) : null;
    const media = await libraryMedia(lesson, scope.childId, index);
    const cover = media.illustrations[mediaRefKey(first.introIllustration)];
    const run = history.get(row.id);
    entries.push({
      lessonVersionId: row.id,
      date: row.assignment_date,
      duringVacation: scope.vacation(row.assignment_date),
      titleFr: lesson.content.titleFr,
      domain,
      status: run?.completed ? "completed" : run?.started ? "in-progress" : "new",
      doneEarlier: run?.completed !== true && run?.done_earlier === true,
      ...(run?.completed && run.not_assessed > 0 ? { notAssessed: run.not_assessed, assessed: run.assessed } : {}),
      cover: cover ? { src: cover.src, widthPx: cover.widthPx, heightPx: cover.heightPx } : null,
      intro: media.audio[mediaRefKey(first.introAudio)] ?? null,
      play: canPlay ? { lesson, media } : null,
    });
  }
  return { enabled: true, gradeCode, canPlay, entries };
}

/**
 * TEKA-V2-P10B (owner decision 2026-12-12, empty day): the revision offered when the day has no plan. It is the most recent
 * lesson of the child's CURRENT route that this library lists (same rules: visible pointer, published release, approval,
 * digest, contract, domain) with a date BEFORE the view's day; null when the view is not enabled, has a plan, or nothing
 * earlier is listed. Pure read: the library plays it as an in-memory revision (nothing is recorded or counted), and the
 * daily plan, the writes and the media grants are unchanged.
 */
export async function pilotRevisionSuggestion(tx: ContextTx, view: PilotChildViewWire): Promise<PilotChildViewWire["revision"]> {
  if (!view.enabled || view.plans.length > 0 || view.placement.source !== "v2_enrollment") return null;
  const scope = await eligibleEditions(tx, view);
  let best: Eligible | null = null;
  for (const e of scope?.editions ?? []) {
    if (!e.route || e.row.assignment_date >= view.date.day) continue;
    // The route's editions are listed by (date, slot): the first one of the latest date is its first slot.
    if (!best || e.row.assignment_date > best.row.assignment_date) best = e;
  }
  return best ? { lessonVersionId: best.row.id, date: best.row.assignment_date, titleFr: best.lesson.content.titleFr } : null;
}

/** The child view with the empty-day revision (GET /api/v2/pilot/children/{childId}); the view itself is unchanged. */
export async function pilotChildViewWithRevision(tx: ContextTx, actor: Identity, childId: string, lessonVersionId: string | null): Promise<PilotChildViewWire> {
  const view = await pilotChildView(tx, actor, childId, lessonVersionId);
  // The suggestion is optional: it runs in its own savepoint, and any failure there (timeout, a bad row) rolls back to the
  // savepoint and leaves the plain empty day, instead of failing the whole child home (P10B review MINOR-3).
  let revision: PilotChildViewWire["revision"] = null;
  if (view.enabled && view.plans.length === 0) {
    try {
      revision = await tx.transaction(async (sp) => pilotRevisionSuggestion(sp as ContextTx, view));
    } catch {
      revision = null;
    }
  }
  return revision ? { ...view, revision } : view;
}

/**
 * The library's own media grant: current child:read (pilotChildView's refusals) and the refs pinning `sha256` in
 * the editions the library lists for THIS child now. null: nothing pins it. No file I/O, no write.
 */
export async function pilotLibraryMediaGrant(tx: ContextTx, actor: Identity, childId: string, sha256: string): Promise<PilotMediaGrant | null> {
  const scope = await eligibleEditions(tx, await pilotChildView(tx, actor, childId, null), sha256);
  if (!scope) return null;
  const rows = scope.editions.map((e) => e.row);
  return withReleaseApprovals(tx, pilotMediaGrantFrom(rows, sha256), rows);
}

/* ------------------------------------------------------------------ TEKA-V2-P07B calendar and progress */

export type PilotCalendarDayKind = "lesson" | "vacation_lesson" | "weekend" | "holiday" | "vacation" | "no_school";
export type PilotCalendarDay = {
  date: string;
  kind: PilotCalendarDayKind;
  /** Before today (the request's school day), today, or after: a future lesson is announced without its content. */
  when: "past" | "today" | "future";
  /** Before the child's start date: never late, nothing to catch up. */
  beforeStart: boolean;
  /**
   * `status` is the CURRENT enrollment's (class). TEKA-V2-P07C (owner decision 6): `doneEarlier` marks a lesson completed
   * in an earlier enrollment only; it is shown neutrally (« fait dans une classe précédente ») and never counts as done.
   */
  lessons: { lessonVersionId: string; titleFr: string; domain: LibraryDomainCode; status: "new" | "in-progress" | "completed"; doneEarlier: boolean; notAssessed: number; assessed: number }[];
};
export type PilotCalendarView = {
  enabled: boolean;
  gradeCode: "PS" | "MS" | "GS" | null;
  today: string;
  days: PilotCalendarDay[];
  /** TEKA-V2-P09A: the pilot programme's day N of M when `today` is a programme lesson date (else absent). */
  programme?: { pilotDay: number; pilotDays: number };
};

type RunRow = { edition_id: string; runs: number; completed: boolean; started: boolean; best_done: number; not_assessed: number; assessed: number; activity_count: number; last_at: string | null; first_done_at: string | null };

async function runsOf(tx: ContextTx, scope: Scope, currentEnrollmentOnly = false): Promise<Map<string, RunRow>> {
  if (scope.editions.length === 0) return new Map();
  const h = await tx.execute<RunRow>(sql`
    select a.edition_id::text as edition_id, count(*)::int as runs, bool_or(${COUNTED_DONE}) as completed, ${NOT_ASSESSED} as not_assessed, ${ASSESSED} as assessed,
           bool_or(a.enrollment_id = ${scope.enrollmentId}::uuid) as started,
           -- TEKA-V2-P07D: activities passed without a result (audio unavailable) are not « done ».
           coalesce(max((a.summary->>'activitiesCompleted')::int), max(case when a.state = 'in_progress' then greatest(a.cursor - ${IN_PROGRESS_SKIPPED}, 0) end), 0)::int as best_done,
           max(e.activity_count)::int as activity_count,
           max(a.updated_at)::text as last_at,
           min(a.finished_at) filter (where ${COUNTED_DONE})::text as first_done_at
      from teka_v2_pilot.lesson_attempt a
      join teka_v2_pilot.lesson_edition e on e.id = a.edition_id
     where a.household_id = ${scope.householdId}::uuid and a.child_id = ${scope.childId}::uuid
       -- TEKA-V2-P07C (owner decision 6): statuses (calendar, library, progress) come from the current enrollment only;
       -- the unfiltered read only feeds the separate « fait dans une classe précédente » marker. RLS does not filter by
       -- enrollment.
       and ${currentEnrollmentOnly ? sql`a.enrollment_id = ${scope.enrollmentId}::uuid` : sql`true`}
       and a.edition_id in (${sql.join(
         scope.editions.map((e) => sql`${e.row.id}::uuid`),
         sql`, `,
       )})
     group by a.edition_id`);
  return new Map(h.rows.map((row) => [row.edition_id, row]));
}

function statusOf(run: RunRow | undefined): "new" | "in-progress" | "completed" {
  return run?.completed ? "completed" : run?.started ? "in-progress" : "new";
}

/**
 * The child's school-year calendar (pure read; the library's authorisation and edition rules). Past and today's
 * lessons carry their title and the child's status; a future school day is announced without its lesson (no content is
 * exposed before its date). The day is the request's server-decided school day (pilotClock), as everywhere else.
 */
export async function pilotCalendarView(tx: ContextTx, actor: Identity, childId: string): Promise<PilotCalendarView> {
  const view = await pilotChildView(tx, actor, childId, null);
  const today = view.date.day;
  const scope = view.enabled ? await eligibleEditions(tx, view) : null;
  if (!scope) return { enabled: view.enabled, gradeCode: view.placement.gradeCode, today, days: [] };
  const runs = await runsOf(tx, scope, true);
  const ever = await runsOf(tx, scope);
  const byDate = new Map<string, PilotCalendarDay["lessons"]>();
  for (const { row, lesson, domain } of scope.editions) {
    const list = byDate.get(row.assignment_date) ?? [];
    const status = statusOf(runs.get(row.id));
    const notAssessed = status === "completed" ? (runs.get(row.id)?.not_assessed ?? 0) : 0;
    const assessed = notAssessed > 0 ? (runs.get(row.id)?.assessed ?? 0) : 0;
    list.push({ lessonVersionId: row.id, titleFr: lesson.content.titleFr, domain, status, doneEarlier: status !== "completed" && ever.get(row.id)?.completed === true, notAssessed, assessed });
    byDate.set(row.assignment_date, list);
  }
  const days: PilotCalendarDay[] = scope.expanded.days.map((d) => {
    const reasons = d.exclusionReasons;
    const kind: PilotCalendarDayKind = d.eligible
      ? d.duringVacation
        ? "vacation_lesson"
        : "lesson"
      : reasons.includes("weekend")
        ? "weekend"
        : reasons.includes("statutory_holiday") || reasons.includes("observed_holiday")
          ? "holiday"
          : reasons.includes("vacation")
            ? "vacation"
            : "no_school";
    return {
      date: d.date,
      kind,
      when: d.date < today ? "past" : d.date === today ? "today" : "future",
      beforeStart: scope.startDate !== null && d.date < scope.startDate,
      lessons: d.date <= today ? (byDate.get(d.date) ?? []) : [],
    };
  });
  const p = view.date.programme;
  return { enabled: true, gradeCode: view.placement.gradeCode, today, days, ...(p ? { programme: { pilotDay: p.pilotDay, pilotDays: p.pilotDays } } : {}) };
}

export type PilotProgressLesson = {
  lessonVersionId: string;
  date: string;
  titleFr: string;
  domain: LibraryDomainCode;
  /** In the CURRENT enrollment (class), as the progress page counts it. */
  status: "new" | "in-progress" | "completed";
  /**
   * TEKA-V2-P07B1 (TD-6) / 07-C (decision 6): this very lesson was completed in an EARLIER enrollment of the child and not
   * in the current one. Never counted in the current class's figures; calendar, library and progress all show the same
   * neutral marker « fait dans une classe précédente ».
   */
  doneEarlier: boolean;
  /** TEKA-V2-P07D: in the counted completion, activities passed without a result; 0 otherwise. */
  notAssessed: number;
  /** TEKA-V2-P07D.1: judged activities answered in that same completion (shown with notAssessed when it is > 0). */
  assessed: number;
  /** Times the lesson was opened (each « Recommencer » is a new opening). */
  runs: number;
  activitiesDone: number;
  activityCount: number;
  lastAt: string | null;
};

/** TEKA-V2-P07B1 (TD-6): one lesson of an earlier (closed) enrollment, read-only history. */
export type PilotHistoryLesson = {
  /** The edition id: unique per row of an enrollment (React key; two editions may share a date and a title). */
  editionId: string;
  date: string;
  /** null when the edition is no longer readable (it is then listed by date only). */
  titleFr: string | null;
  status: "started" | "completed";
  /** TEKA-V2-P07D: activities passed without a result in the counted completion; 0 otherwise. */
  notAssessed: number;
  /** TEKA-V2-P07D.1: judged activities answered in that same completion. */
  assessed: number;
  runs: number;
  activitiesDone: number;
  activityCount: number | null;
  lastAt: string | null;
};
/** TEKA-V2-P07B1 (TD-6): an earlier V2 enrollment (class and school year) of the child with what was done in it. */
export type PilotHistoryEnrollment = {
  enrollmentId: string;
  gradeCode: "PS" | "MS" | "GS" | null;
  academicYearId: string;
  startDate: string | null;
  openedAt: string;
  closedAt: string;
  lessons: PilotHistoryLesson[];
};

export type PilotProgressView = {
  enabled: boolean;
  gradeCode: "PS" | "MS" | "GS" | null;
  today: string;
  /** School days offered so far (since the start date), vacation days apart (optional). */
  offered: { school: number; vacation: number };
  lessons: PilotProgressLesson[];
  /** Earlier enrollments, newest first (read-only). Every learning record is kept; none is ever deleted by a class change. */
  history: PilotHistoryEnrollment[];
};

const HISTORY_ENROLLMENTS_MAX = 20;
const HISTORY_LESSONS_MAX = 400;

function gradeOf(v: string): "PS" | "MS" | "GS" | null {
  return v === "PS" || v === "MS" || v === "GS" ? v : null;
}

function asIso(v: string | Date | null): string | null {
  if (v === null) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

/**
 * TEKA-V2-P07B1 (TD-6): the child's CLOSED V2 enrollments and the runs recorded in each (pure read). The sidecar's own RLS
 * (readable, non-archived child) and lesson_attempt's FORCE RLS (teka_rls_can_read_child) decide what is returned; the
 * explicit child / household predicates are a second filter. Titles come from the edition when this adult may still read
 * it (canonical: 0026 lesson_edition_release_history; fixture: 0028 lesson_edition_family_history) and its digest and
 * descriptor re-validate; otherwise the lesson is listed by date only. Nothing is written.
 */
export async function pilotEnrollmentHistory(tx: ContextTx, householdId: string, childId: string): Promise<PilotHistoryEnrollment[]> {
  const enr = await tx.execute<{ id: string; grade_code: string; academic_year_id: string; start_date: string | null; opened_at: string | Date; closed_at: string | Date }>(sql`
    select e.id::text as id, e.grade_code, e.academic_year_id, e.start_date::text as start_date, e.opened_at, e.closed_at
      from teka_v2.child_grade_enrollment e
     where e.household_id = ${householdId}::uuid and e.child_id = ${childId}::uuid and e.closed_at is not null
     order by e.closed_at desc, e.opened_at desc
     limit ${HISTORY_ENROLLMENTS_MAX}`);
  if (enr.rows.length === 0) return [];
  const runs = await tx.execute<{
    enrollment_id: string;
    edition_id: string;
    assignment_date: string;
    runs: number;
    completed: boolean;
    not_assessed: number;
    assessed: number;
    best_done: number;
    summary_count: number | null;
    last_at: string | Date | null;
    content: unknown;
    activity_count: number | null;
    digest_ok: boolean | null;
    lesson_key: string | null;
  }>(sql`
    select a.enrollment_id::text as enrollment_id, a.edition_id::text as edition_id, a.assignment_date::text as assignment_date,
           count(*)::int as runs, bool_or(${COUNTED_DONE}) as completed, ${NOT_ASSESSED} as not_assessed, ${ASSESSED} as assessed,
           coalesce(max((a.summary->>'activitiesCompleted')::int), max(greatest(a.cursor - ${IN_PROGRESS_SKIPPED}, 0)), 0)::int as best_done,
           max((a.summary->>'activityCount')::int) as summary_count,
           max(a.updated_at) as last_at,
           (array_agg(e.content))[1] as content, max(e.activity_count)::int as activity_count,
           bool_and(public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok, max(e.lesson_key) as lesson_key
      from teka_v2_pilot.lesson_attempt a
      left join teka_v2_pilot.lesson_edition e on e.id = a.edition_id
     where a.household_id = ${householdId}::uuid and a.child_id = ${childId}::uuid
       and a.enrollment_id in (${sql.join(
         enr.rows.map((r) => sql`${r.id}::uuid`),
         sql`, `,
       )})
     group by a.enrollment_id, a.edition_id, a.assignment_date
     order by a.assignment_date desc
     limit ${HISTORY_LESSONS_MAX}`);
  const byEnrollment = new Map<string, PilotHistoryLesson[]>();
  for (const r of runs.rows) {
    const parsed = r.content !== null && r.digest_ok === true ? pilotLesson.safeParse(r.content) : null;
    const valid = parsed?.success === true && parsed.data.activities.length === r.activity_count ? parsed.data : null;
    const count = valid ? valid.activities.length : (r.summary_count ?? null);
    const list = byEnrollment.get(r.enrollment_id) ?? [];
    list.push({
      editionId: r.edition_id,
      date: r.assignment_date,
      titleFr: valid ? valid.titleFr : null,
      status: r.completed ? "completed" : "started",
      notAssessed: r.completed ? r.not_assessed : 0,
      assessed: r.completed && r.not_assessed > 0 ? r.assessed : 0,
      runs: r.runs,
      activitiesDone: count === null ? r.best_done : Math.min(r.best_done, count),
      activityCount: count,
      lastAt: asIso(r.last_at),
    });
    byEnrollment.set(r.enrollment_id, list);
  }
  return enr.rows.map((e) => ({
    enrollmentId: e.id,
    gradeCode: gradeOf(e.grade_code),
    academicYearId: e.academic_year_id,
    startDate: e.start_date,
    openedAt: asIso(e.opened_at)!,
    closedAt: asIso(e.closed_at)!,
    lessons: byEnrollment.get(e.id) ?? [],
  }));
}

/**
 * What the child DID, from the V2 activity records only: lessons offered, opened, completed, activities completed,
 * reopenings, per domain. It never claims mastery: completing an activity is not an independently demonstrated skill.
 * TEKA-V2-P07B1 (TD-6): the current class (current enrollment) is kept apart from the read-only history of earlier
 * enrollments (`history`), so a class change, a repeated class or a new school year never hides or mixes records.
 */
export async function pilotProgressView(tx: ContextTx, actor: Identity, childId: string): Promise<PilotProgressView> {
  const view = await pilotChildView(tx, actor, childId, null);
  const today = view.date.day;
  const scope = view.enabled ? await eligibleEditions(tx, view) : null;
  const householdId = view.enabled ? await householdOf(tx, view.childId) : null;
  const history = householdId ? await pilotEnrollmentHistory(tx, householdId, view.childId) : [];
  if (!scope) return { enabled: view.enabled, gradeCode: view.placement.gradeCode, today, offered: { school: 0, vacation: 0 }, lessons: [], history };
  const runs = await runsOf(tx, scope, true);
  const ever = await runsOf(tx, scope);
  // TEKA-V2-P07B review MINOR-3: « jours proposés » counts DISTINCT days of the child's current class from its start
  // date (not editions: a day may hold several slots); optional catch-up days before the start date and the canonical
  // history of an earlier class are neither offered nor listed here (the calendar and library still show them).
  const own = scope.editions.filter(({ row }) => row.grade_code === view.placement.gradeCode && (scope.startDate === null || row.assignment_date >= scope.startDate));
  const schoolDays = new Set<string>();
  const vacationDays = new Set<string>();
  const lessons: PilotProgressLesson[] = [];
  for (const { row, lesson, domain } of own) {
    (scope.vacation(row.assignment_date) ? vacationDays : schoolDays).add(row.assignment_date);
    const r = runs.get(row.id);
    const status = statusOf(r);
    lessons.push({
      lessonVersionId: row.id,
      date: row.assignment_date,
      titleFr: lesson.content.titleFr,
      domain,
      status,
      doneEarlier: status !== "completed" && ever.get(row.id)?.completed === true,
      notAssessed: status === "completed" ? (r?.not_assessed ?? 0) : 0,
      assessed: status === "completed" && (r?.not_assessed ?? 0) > 0 ? (r?.assessed ?? 0) : 0,
      runs: r?.runs ?? 0,
      activitiesDone: Math.min(r?.best_done ?? 0, row.activity_count),
      activityCount: row.activity_count,
      lastAt: r?.last_at ?? null,
    });
  }
  return { enabled: true, gradeCode: view.placement.gradeCode, today, offered: { school: schoolDays.size, vacation: vacationDays.size }, lessons, history };
}

/** The household of a readable child (child_profile RLS), for the history read. */
async function householdOf(tx: ContextTx, childId: string): Promise<string | null> {
  const r = await tx.execute<{ household_id: string }>(sql`select c.household_id::text as household_id from public.child_profile c where c.id = ${childId}::uuid`);
  return r.rows[0]?.household_id ?? null;
}
