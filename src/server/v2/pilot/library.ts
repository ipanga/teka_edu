/**
 * Pilot « Bibliothèque » read model (server-only, pure read, inside the request-context transaction).
 *
 * Authorisation is pilotChildView's (child:read, pilot gate, open V2 enrollment, fixture day). The library
 * lists the editions that are NOW the visible pointer of THIS child's grade and calendar version, on an
 * eligible September date from the enrollment's start date through the configured fixture day: never a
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
import { calendarDayOn, expandCalendar } from "../planning/calendar";
import { pilotChildView } from "./family";
import { pilotFixtureDay } from "./fixture-day";
import { loadPilotMediaIndex, PILOT_MEDIA_ROUTE, PilotMediaError, pilotMediaGrantFrom, resolvePilotMedia, type PilotMediaEditionRow, type PilotMediaGrant, type PilotMediaIndex } from "./media";

export const PILOT_LIBRARY_MEDIA_ROUTE = "/api/v2/pilot/library-media";
/** September 2026 has 22 weekdays; 0025 allows slots 1..4. */
const MAX_DAYS = 22;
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

type EditionRow = PilotMediaEditionRow & { id: string; lesson_key: string; version_no: number; assignment_date: string };

type Eligible = { row: EditionRow; lesson: PilotPlayerLesson; domain: LibraryDomainCode };

type Scope = { childId: string; householdId: string; enrollmentId: string; editions: Eligible[] };

/** The eligible editions of an enabled child view; null (nothing at all) whenever the route does not check out. */
async function eligibleEditions(tx: ContextTx, view: PilotChildViewWire): Promise<Scope | null> {
  const { gradeCode, calendar, source } = view.placement;
  const selected = pilotFixtureDay();
  if (!view.enabled || source !== "v2_enrollment" || gradeCode === null || calendar === null || selected === null) return null;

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
  const days: string[] = [];
  for (let n = 1; n <= 30; n++) {
    const day = `2026-09-${String(n).padStart(2, "0")}`;
    if (day > selected || (route.start_date !== null && day < route.start_date)) continue;
    if (calendarDayOn(expanded, day)?.eligible) days.push(day);
  }
  const scope: Scope = { childId: view.childId, householdId: route.household_id, enrollmentId: route.enrollment_id, editions: [] };
  if (days.length === 0) return scope;

  const found = await tx.execute<EditionRow>(sql`
    select e.id::text as id, e.lesson_key, e.version_no, e.assignment_date::text as assignment_date, e.content, e.activity_count,
           (public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok
      from teka_v2_pilot.visible_edition v
      join teka_v2_pilot.lesson_edition e
        on e.id = v.edition_id and e.calendar_profile_version_id = v.calendar_profile_version_id and e.grade_code = v.grade_code
       and e.assignment_date = v.assignment_date and e.slot = v.slot
      join teka_v2.calendar_profile_version c on c.id = e.calendar_profile_version_id and c.release_id = e.source_release_id
      join teka_v2.curriculum_release r on r.id = c.release_id and r.status = 'published'
     where v.calendar_profile_version_id = ${route.calendar_id}::uuid and v.grade_code = ${gradeCode}
       and v.assignment_date in (${sql.join(
         days.slice(0, MAX_DAYS).map((d) => sql`${d}::date`),
         sql`, `,
       )})
       and v.slot between 1 and ${MAX_SLOTS}
       and e.content_origin = 'fictional_fixture'
     order by v.assignment_date, v.slot
     limit ${MAX_EDITIONS}`);

  for (const row of found.rows) {
    if (row.digest_ok !== true || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(row.lesson_key)) continue;
    const parsed = pilotLesson.safeParse(row.content);
    if (!parsed.success || parsed.data.activities.length !== row.activity_count) continue;
    const domain = libraryDomainOf(parsed.data.objectiveIds, gradeCode);
    if (!domain) continue;
    scope.editions.push({ row, lesson: { lessonId: row.lesson_key, version: row.version_no, content: parsed.data }, domain });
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
  const h = await tx.execute<{ edition_id: string; completed: boolean; started: boolean }>(sql`
    select a.edition_id::text as edition_id, bool_or(a.state = 'completed') as completed,
           bool_or(a.enrollment_id = ${scope.enrollmentId}::uuid) as started
      from teka_v2_pilot.lesson_attempt a
     where a.household_id = ${scope.householdId}::uuid and a.child_id = ${scope.childId}::uuid
       and a.edition_id in (${sql.join(
         scope.editions.map((e) => sql`${e.row.id}::uuid`),
         sql`, `,
       )})
     group by a.edition_id`);
  const history = new Map(h.rows.map((row) => [row.edition_id, row]));

  // The manifest is loaded once for the whole list.
  const loaded = await loadPilotMediaIndex();
  const index = loaded.ok ? loaded.index : null;
  const entries: LibraryEntry[] = [];
  for (const { row, lesson, domain } of scope.editions) {
    const first = lesson.content.activities[0];
    if (!first) continue;
    const media = await libraryMedia(lesson, scope.childId, index);
    const cover = media.illustrations[mediaRefKey(first.introIllustration)];
    const run = history.get(row.id);
    entries.push({
      lessonVersionId: row.id,
      date: row.assignment_date,
      titleFr: lesson.content.titleFr,
      domain,
      status: run?.completed ? "completed" : run?.started ? "in-progress" : "new",
      cover: cover ? { src: cover.src, widthPx: cover.widthPx, heightPx: cover.heightPx } : null,
      intro: media.audio[mediaRefKey(first.introAudio)] ?? null,
      play: canPlay ? { lesson, media } : null,
    });
  }
  return { enabled: true, gradeCode, canPlay, entries };
}

/**
 * The library's own media grant: current child:read (pilotChildView's refusals) and the refs pinning `sha256` in
 * the editions the library lists for THIS child now. null: nothing pins it. No file I/O, no write.
 */
export async function pilotLibraryMediaGrant(tx: ContextTx, actor: Identity, childId: string, sha256: string): Promise<PilotMediaGrant | null> {
  const scope = await eligibleEditions(tx, await pilotChildView(tx, actor, childId, null));
  return scope ? pilotMediaGrantFrom(scope.editions.map((e) => e.row), sha256) : null;
}
