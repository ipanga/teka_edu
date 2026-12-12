/**
 * TEKA-V2-P03 family pilot: the child view, the run opening and the player transitions of the
 * fixture pilot (server-only; docs/v2-phase03/FAMILY_API.md). Storage: migration 0025
 * (teka_v2_pilot, docs/v2-phase03/STORAGE.md); wire shapes: src/shared/contracts/v2/pilot-transport.ts;
 * transition semantics: src/components/v2/pilot/transitions.ts (the pure reference, reused here).
 *
 * Only the route src/app/api/v2/pilot/children/[childId]/route.ts imports this module, and only AFTER
 * canUseV2Foundations() is true. Every function runs inside the ONE request-context transaction of
 * withActor, as teka_app, with NO privileged role: the row-level security of 0025 (household zone FORCE
 * RLS, teka_rls_can_read_child / teka_rls_can_record_child, the pilot gate family_open(), the sidecar's
 * own policies) is the authority on every statement. The explicit predicates here (household, child,
 * enrollment, route) are a second, independent filter: the editorial family-read policies of 0025 are
 * scoped to ANY open enrollment the adult can see, not to the path's child, so every editorial read
 * below is additionally pinned to THIS child's open enrollment route.
 *
 * Authorisation (V1 decisions on current facts, services/learning.ts):
 *   - view: child:read (owner, caregiver with a read or record grant); unknown / other household /
 *     no grant / revoked grant: the same 404; archived: 409 child_archived;
 *   - open / transition: child:record (owner, caregiver with a RECORD grant; read grant: 403).
 * Gate: canUseV2Foundations() (route), then the database gate teka_v2_pilot.family_open(read | write)
 * (toggles family_read / family_progress AND a fictional_fixture database: canonical and production
 * databases are always closed) plus the Phase 02 published_read toggle.
 *
 * Date: pilotClock() (../release/clock). Canonical requests: the real civil day in the invited household's DRC
 * zone. Fixture requests: pilotFixtureDay() (./fixture-day; default "2026-09-03", the packaged
 * plannedDate of content/v2/pilot/*.json). Never derived from a client value. An invalid
 * configured day opens nothing (the view is not enabled; writes are refused). Plans are the visible editions routed to (the child's open V2 enrollment's
 * calendar profile version, its grade, that day), provided the published calendar config of that
 * version makes the day an eligible learning day on or after the enrollment's start date.
 *
 * Runs: one teka_v2_pilot.lesson_attempt row per run; a replay is a NEW row bound to the completed run it
 * starts from (replayFromKey), the completed row is never written again. snapshot.key = the attempt id; snapshot.revision =
 * the row's revision (compare-and-set, +1 per write, the guard's rule); snapshot.sequence / stage /
 * lastResult / transition live in progress.snapshot; cursor = activityIndex (monotonic, completed =
 * activity count). The client's revision, sequence, cursor and answer are never trusted: the stored
 * snapshot is loaded under a row lock and the pure applyPilotTransition re-checks everything (the
 * answer with checkPilotAnswer). An identical resend is recognised by the SQL digest
 * public.teka_jsonb_sha256 of the request (= last_mutation_sha256), never by comparing client JSON.
 * No answer content is stored (only its digest): progress and summary carry no score, no mastery.
 *
 * TEKA-V2-P07D not-assessed rule: a "skip" transition (reason audio_unavailable: the instruction's sound could not be
 * heard on the child's device) passes an activity WITHOUT a result. The server cannot observe the device, so it never
 * upgrades anything on that claim: it only accepts the skip where applyPilotTransition allows it (practice of an
 * AUDIO-DEPENDENT activity, ../../../components/v2/pilot/assessment.ts, never a solved one), stores no lastResult and
 * leaves it out of the summary's activitiesCompleted (activitiesNotAssessed counts it). An answer is still judged only
 * from the stored lesson with checkPilotAnswer; the player never sends one while the sound is unavailable.
 *
 * TEKA-V2-P07D.1 storage (TD-32, migration 0031): progress keeps EXACTLY the 07-C document shape, which the 07-C reader
 * parses strictly ({ schema, run, snapshot { sequence, activityIndex, stage, lastResult, transition } }): a skip is
 * written there as the stage move it causes (transition "advance", lastResult null) and the fact « not assessed » goes to
 * the side table teka_v2_pilot.attempt_not_assessed (one row per activity, bound by its guard to the attempt revision and
 * sequence written in the same transaction). The reader merges the two: an activity is not assessed when it has a side
 * row, and the shown transition is "skip" when a side row carries the snapshot's sequence. Runs written by 07-D itself
 * (progress.notAssessed / transition "skip", the "legacy 07-D shape") stay readable and keep that shape until they end
 * (they are never rewritten; scripts/v2/rollback-preflight.ts counts them). The reader ignores unknown progress keys and
 * maps an unknown transition name to null (forward compatibility: a later version that stores more is still readable
 * here; such a version must keep its own facts outside progress, as 0031 does).
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import { applyPilotTransition, initialPilotSnapshot } from "@/components/v2/pilot/transitions";
import type { PilotPlayerLesson, PilotRunSnapshot } from "@/components/v2/pilot/types";
import type { Identity } from "../../actor/actor";
import { decideChildAction } from "../../authz/policy";
import type { ContextTx } from "../../db/context";
import { problemBody, PRIVATE_HEADERS } from "../../http/problem";
import { normalizeUuid } from "../../services/ids";
import { authorizeRead, iso, pgError, recordFactsNow, refuse, requireLiveContext } from "../../services/learning";
import { v2CatalogReadable } from "../application/lookup";
import { calendarDayOn, expandCalendar, isVacationLearningDay } from "../planning/calendar";
import { canUseV2Foundations, canUseV2Release } from "../feature";
import { pilotClock, type PilotClock } from "../release/clock";
import { programmeLessonDate, programmeWindowDates, routeProgramme, type PilotProgrammeDay } from "../release/programme";
import { loadPilotMediaIndex, PilotMediaError, releaseManifestsByEdition, resolvePilotMedia, type PilotMediaIndex } from "./media";
import { calendarConfig, type CalendarConfig } from "@/shared/contracts/v2/calendar";
import { PILOT_RESULTS, pilotLesson, type PilotLesson } from "@/shared/contracts/v2/pilot";
import {
  PILOT_FIXTURE_ACADEMIC_YEAR,
  PILOT_FIXTURE_CALENDAR_PROFILE_ID,
  PILOT_FIXTURE_DAY,
  PILOT_GRADES,
  PILOT_MAX_PLANS,
  PILOT_STAGES,
  PILOT_TRANSITION_TYPES,
  PILOT_TRANSPORT_VERSION,
  type PilotAction,
  type PilotChildViewWire,
  type PilotEnrollmentOfferWire,
  type PilotGrade,
  type PilotHistoryEntryWire,
  type PilotMediaWire,
  type PilotPlacementWire,
  type PilotPlanWire,
  type PilotSessionWire,
  type PilotTransitionRequestWire,
} from "@/shared/contracts/v2/pilot-transport";
import type { FieldError, ProblemCode } from "@/shared/contracts/problem";

/* ------------------------------------------------------------------ constants */

const PROGRESS_SCHEMA = "teka-v2-pilot-progress/1" as const;
const SUMMARY_SCHEMA = "teka-v2-pilot-summary/1" as const;
const HISTORY_MAX = 50;

/* ------------------------------------------------------------------ refusals */

type RefusalStatus = 403 | 404 | 409 | 422;

/** A pilot refusal decided on current facts, THROWN so that the request transaction rolls back (nothing kept). */
export class PilotRefusal extends Error {
  constructor(
    readonly status: RefusalStatus,
    readonly code: ProblemCode,
    readonly errors: FieldError[] = [],
  ) {
    super(`v2 pilot refused: ${code}`);
    this.name = "PilotRefusal";
  }
}

function deny(status: RefusalStatus, code: ProblemCode, errors: FieldError[] = []): never {
  throw new PilotRefusal(status, code, errors);
}

/** Maps a thrown PilotRefusal to its no-store problem response (null: not ours). */
export function pilotAbort(e: unknown, requestId: string): Response | null {
  if (!(e instanceof PilotRefusal)) return null;
  return pilotProblem(e.status, e.code, e.errors, requestId);
}

export function pilotProblem(status: number, code: ProblemCode, errors: FieldError[], requestId: string): Response {
  const body = problemBody(status, code, { requestId, ...(errors.length > 0 ? { errors } : {}) });
  const headers = new Headers(PRIVATE_HEADERS);
  headers.set("Content-Type", "application/problem+json; charset=utf-8");
  headers.set("X-Request-Id", requestId);
  return new Response(JSON.stringify(body), { status, headers });
}

/** The database gate is off for this request (toggles, database class, or 0025 absent): nothing is claimed. */
function unavailable(): never {
  deny(404, "not_found", [{ field: "pilot", code: "v2_pilot_unavailable" }]);
}

/* ------------------------------------------------------------------ results */

/** A decided refusal AFTER a committed write (an attempt ended as-is): answered without rolling back. */
export type PilotCommittedRefusal = { kind: "refused"; status: 409; code: ProblemCode; errors: FieldError[] };
export type PilotOk<T> = { kind: "ok"; status: 200 | 201; body: T; replayed?: boolean };
export type PilotResult<T> = PilotOk<T> | PilotCommittedRefusal;

export type PilotOpenBody = { session: PilotSessionWire };
export type PilotTransitionBody = { outcome: { status: "applied" | "conflict"; snapshot: PilotRunSnapshot } };

/* ------------------------------------------------------------------ gate */

type Gate = { read: boolean; write: boolean; enrollmentWrite: boolean };

const CLOSED: Gate = { read: false, write: false, enrollmentWrite: false };

/**
 * TEKA-V2-P07B.1 (TD-14): the gate and the entry decision are read ONCE per transaction. A family page asks for them
 * several times in the same request transaction (decideFamilyMode, pilotGradesOf, pilotEntry of the page loader…), and
 * nothing in a request transaction changes the toggles, the catalog privileges, the database class or the household
 * admission it read. Keyed weakly by the transaction object: a new request (new transaction) reads them again.
 */
const gateMemo = new WeakMap<ContextTx, Promise<Gate>>();
const entryMemo = new WeakMap<ContextTx, Map<string, Promise<PilotClock | null>>>();

/**
 * Drop this transaction's gate/entry memo. Called before every re-read « as a new request would » after a lock wait
 * (and by diagnose): a concurrent commit (toggles, family_open, admission) becomes visible after the wait under READ
 * COMMITTED, and the memo must not hide it (07-C review M2).
 */
function forgetPilotMemos(tx: ContextTx): void {
  gateMemo.delete(tx);
  entryMemo.delete(tx);
}

async function pilotGate(tx: ContextTx): Promise<Gate> {
  let memo = gateMemo.get(tx);
  if (!memo) {
    memo = readPilotGate(tx);
    gateMemo.set(tx, memo);
    // A failed read is not remembered (the transaction is aborted anyway; nothing reuses it).
    memo.catch(() => gateMemo.delete(tx));
  }
  return memo;
}

/**
 * 0025 present and usable by this role (asked through the catalog so an absent schema is "closed",
 * never a 3F000 abort), the Phase 02 catalog readable with published_read on, then family_open().
 */
async function readPilotGate(tx: ContextTx): Promise<Gate> {
  const s = await tx.execute<{ ok: boolean }>(sql`
    select coalesce((
      select case when has_schema_privilege(n.oid, 'USAGE')
                  then to_regprocedure('teka_v2_pilot.family_open(boolean)') is not null
                       and has_function_privilege(to_regprocedure('teka_v2_pilot.family_open(boolean)'), 'EXECUTE')
                  else false end
        from pg_catalog.pg_namespace n where n.nspname = 'teka_v2_pilot'), false) as ok`);
  if (s.rows[0]?.ok !== true) return CLOSED;
  if (!(await v2CatalogReadable(tx))) return CLOSED;
  const t = await tx.execute<{ published_read: boolean; family_enrollment_write: boolean }>(sql`
    select published_read, family_enrollment_write from teka_v2.runtime_toggle where id = 1`);
  const v2 = t.rows[0];
  if (v2?.published_read !== true) return CLOSED;
  const f = await tx.execute<{ r: boolean; w: boolean; cls: string | null }>(
    sql`select teka_v2_pilot.family_open(false) as r, teka_v2_pilot.family_open(true) as w, public.teka_database_purpose_class() as cls`,
  );
  // TEKA-V2-P05B: since 0026 family_open also opens canonical databases; the fixture capability never uses one.
  if (canUseV2Foundations() && f.rows[0]?.cls !== "fictional_fixture") return CLOSED;
  const read = f.rows[0]?.r === true;
  return { read, write: read && f.rows[0]?.w === true, enrollmentWrite: v2.family_enrollment_write === true };
}

/**
 * TEKA-V2-P07D (TD-7): whether a household created NOW, by an adult who has none yet (/bienvenue), would be a V2
 * household. Fixture mode admits every household (pilotClock answers for any id without a query), so the answer is the
 * database read gate. Canonical mode admits only households with a recorded invitation, which a household that does
 * not exist yet cannot have: never. Decides navigation only; every V2 page and API still re-decides access itself.
 */
export async function pilotAdmitsNewHousehold(tx: ContextTx): Promise<boolean> {
  if (!canUseV2Foundations()) return false;
  return (await pilotGate(tx)).read;
}

/** Whether a V2 entry link may be offered: the household is admitted (pilotClock) AND the database read gate is open. */
export async function pilotEntry(tx: ContextTx, householdId: string): Promise<PilotClock | null> {
  let byHousehold = entryMemo.get(tx);
  if (!byHousehold) {
    byHousehold = new Map();
    entryMemo.set(tx, byHousehold);
  }
  let memo = byHousehold.get(householdId);
  if (!memo) {
    memo = (async () => {
      const clock = await pilotClock(tx, householdId);
      return clock && (await pilotGate(tx)).read ? clock : null;
    })();
    byHousehold.set(householdId, memo);
    memo.catch(() => byHousehold.delete(householdId));
  }
  return memo;
}

/**
 * TEKA-V2-P07B: the V2 class (open sidecar enrollment) of each readable child of an ADMITTED household, for the family
 * pages (chooser, « Mes enfants »). Empty when the household is not admitted or the read gate is closed. RLS filters the
 * rows the adult may read; the V1 level is never used as a class here (V1 knows no Moyenne section).
 */
export async function pilotGradesOf(tx: ContextTx, householdId: string): Promise<Map<string, PilotGrade>> {
  const out = new Map<string, PilotGrade>();
  if (!(await pilotEntry(tx, householdId))) return out;
  const r = await tx.execute<{ child_id: string; grade_code: string }>(sql`
    select e.child_id::text as child_id, e.grade_code
      from teka_v2.child_grade_enrollment e
     where e.household_id = ${householdId}::uuid and e.closed_at is null`);
  for (const row of r.rows) if (isPilotGrade(row.grade_code)) out.set(row.child_id, row.grade_code);
  return out;
}

/** TEKA-V2-P07B: the class offer of the add-child form (same rule as the child view's offer); null when closed. */
export async function pilotEnrollmentOffer(tx: ContextTx, householdId: string): Promise<PilotEnrollmentOfferWire | null> {
  if (!(await pilotEntry(tx, householdId))) return null;
  const g = await pilotGate(tx);
  return g.write && g.enrollmentWrite ? fixtureOffer(tx) : null;
}

/* ------------------------------------------------------------------ placement */

type Scope = { householdId: string; childId: string };

type Route = { enrollmentId: string; calendarVersionId: string; gradeCode: PilotGrade; academicYearId: string; startDate: string | null; config: CalendarConfig };

type Placement = { wire: PilotPlacementWire; route: Route | null };

const NO_PLACEMENT = (source: PilotPlacementWire["source"]): PilotPlacementWire => ({ source, gradeCode: null, academicYearId: null, calendar: null, enrollmentId: null });

function isPilotGrade(v: unknown): v is PilotGrade {
  return typeof v === "string" && (PILOT_GRADES as readonly string[]).includes(v);
}

function configOf(settings: unknown, academicYearId: string): CalendarConfig | null {
  const parsed = calendarConfig.safeParse(settings);
  return parsed.success && parsed.data.academicYear === academicYearId ? parsed.data : null;
}

type EnrollmentRow = {
  id: string;
  grade_code: string;
  calendar_profile_version_id: string;
  academic_year_id: string;
  start_date: string | null;
  profile_id: string | null;
  version_no: number | null;
  settings: unknown;
  calendar_year: string | null;
  published: boolean | null;
};

/** The child's open V2 sidecar enrollment (explicit household + child; the sidecar's RLS filters as well). */
async function openEnrollment(tx: ContextTx, scope: Scope): Promise<EnrollmentRow | null> {
  const r = await tx.execute<EnrollmentRow>(sql`
    select e.id::text as id, e.grade_code, e.calendar_profile_version_id::text as calendar_profile_version_id, e.academic_year_id,
           e.start_date::text as start_date, v.profile_id, v.version_no, v.settings, v.academic_year_id as calendar_year,
           (r.status = 'published') as published
      from teka_v2.child_grade_enrollment e
      left join teka_v2.calendar_profile_version v on v.id = e.calendar_profile_version_id
      left join teka_v2.curriculum_release r on r.id = v.release_id
     where e.household_id = ${scope.householdId}::uuid and e.child_id = ${scope.childId}::uuid and e.closed_at is null
     limit 2`);
  if (r.rows.length > 1) throw new Error("more than one open V2 enrollment is visible");
  return r.rows[0] ?? null;
}

/**
 * Where the child is placed: the open V2 enrollment (its calendar must be a published version whose config
 * passes the contract for the same year, and a pilot grade), else the V1 level (shown, but no run can be
 * stored without a V2 enrollment: lesson_attempt.enrollment_id references the sidecar), else none.
 */
async function placementOf(tx: ContextTx, scope: Scope, v1: { level: string; academicYearId: string } | null, mayEnroll: boolean): Promise<Placement> {
  const e = await openEnrollment(tx, scope);
  if (e) {
    const config = e.published === true && e.calendar_year === e.academic_year_id ? configOf(e.settings, e.academic_year_id) : null;
    if (!config || !isPilotGrade(e.grade_code) || e.profile_id === null || e.version_no === null) return { wire: NO_PLACEMENT("unavailable"), route: null };
    return {
      wire: {
        source: "v2_enrollment",
        gradeCode: e.grade_code,
        academicYearId: e.academic_year_id,
        calendar: { profileId: e.profile_id, versionNo: e.version_no },
        enrollmentId: mayEnroll ? e.id : null,
      },
      route: { enrollmentId: e.id, calendarVersionId: e.calendar_profile_version_id, gradeCode: e.grade_code, academicYearId: e.academic_year_id, startDate: e.start_date, config },
    };
  }
  if (v1 && isPilotGrade(v1.level)) {
    return { wire: { source: "v1_level_mapping", gradeCode: v1.level, academicYearId: v1.academicYearId, calendar: null, enrollmentId: null }, route: null };
  }
  return { wire: NO_PLACEMENT("none"), route: null };
}

/**
 * What the owner may submit to the Phase 02 enrollment route: the NEWEST published version of the configured
 * fixture calendar profile for the fixture year (its year holding a published release pointer, its config
 * valid), and the active pilot grades. null when any of it is missing.
 */
async function fixtureOffer(tx: ContextTx): Promise<PilotEnrollmentOfferWire | null> {
  const c = await tx.execute<{ version_no: number; settings: unknown; academic_year_id: string }>(sql`
    select v.version_no, v.settings, v.academic_year_id
      from teka_v2.calendar_profile_version v
      join teka_v2.curriculum_release r on r.id = v.release_id and r.status = 'published'
     where v.profile_id = ${PILOT_FIXTURE_CALENDAR_PROFILE_ID} and v.academic_year_id = ${PILOT_FIXTURE_ACADEMIC_YEAR}
       and exists (select 1 from teka_v2.published_release p
                     join teka_v2.curriculum_release pr on pr.id = p.release_id and pr.academic_year_id = p.academic_year_id and pr.status = 'published'
                    where p.academic_year_id = v.academic_year_id)
     order by v.version_no desc
     limit 1`);
  const cal = c.rows[0];
  if (!cal || !configOf(cal.settings, cal.academic_year_id)) return null;
  const g = await tx.execute<{ code: string }>(sql`
    select code from teka_v2.grade where active and code in (${sql.join(
      PILOT_GRADES.map((x) => sql`${x}`),
      sql`, `,
    )}) order by sort_order, code`);
  const gradeCodes = g.rows.map((r) => r.code).filter(isPilotGrade);
  if (gradeCodes.length === 0) return null;
  return { academicYear: cal.academic_year_id, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: cal.version_no }, gradeCodes };
}

/* ------------------------------------------------------------------ the fixture day */

/**
 * The request's lesson day on this route. Programme (TEKA-V2-P09A, canonical with a 0032 programme row): the lesson date
 * of the household's pilot day in the programme window (../release/programme; the enrollment start date does not apply).
 * Otherwise the clock's day, when the route's published calendar makes it an eligible day on or after the start date.
 */
async function pilotDayFor(tx: ContextTx, route: Route, clock: PilotClock | null): Promise<{ day: string | null; programme: PilotProgrammeDay | null }> {
  if (clock?.mode === "canonical" && clock.programme) {
    // TEKA-V2-P10A: narrowed to this route's last published date (../release/programme routeProgramme), as media.ts.
    const programme = await routeProgramme(tx, route, clock.programme);
    return { day: programmeLessonDate(expandCalendar(route.config), programme), programme };
  }
  const day = clock?.day ?? null;
  if (day === null) return { day: null, programme: null };
  if (route.startDate !== null && day < route.startDate) return { day: null, programme: null };
  const d = calendarDayOn(expandCalendar(route.config), day);
  return { day: d && d.eligible ? day : null, programme: null };
}

/* ------------------------------------------------------------------ stored rows */

type EditionRow = {
  id: string;
  lesson_key: string;
  version_no: number;
  grade_code: string;
  calendar_profile_version_id: string;
  assignment_date: string;
  slot: number;
  content: unknown;
  activity_count: number;
  digest_ok: boolean;
  visible: boolean;
};

/** Editions by id, as RLS lets this adult see them (visible, or one of their children's attempts). Digest re-derived in SQL. */
async function editionsById(tx: ContextTx, ids: readonly string[]): Promise<Map<string, EditionRow>> {
  if (ids.length === 0) return new Map();
  const r = await tx.execute<EditionRow>(sql`
    select e.id::text as id, e.lesson_key, e.version_no, e.grade_code, e.calendar_profile_version_id::text as calendar_profile_version_id,
           e.assignment_date::text as assignment_date, e.slot, e.content, e.activity_count,
           (public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok,
           exists (select 1 from teka_v2_pilot.visible_edition v where v.edition_id = e.id) as visible
      from teka_v2_pilot.lesson_edition e
     where e.id in (${sql.join(
       ids.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})`);
  return new Map(r.rows.map((row) => [row.id, row]));
}

/** The pinned player lesson of an edition, or null if it is not a valid, digest-bound pilot descriptor. */
function playerLessonOf(e: EditionRow): PilotPlayerLesson | null {
  if (e.digest_ok !== true) return null;
  const parsed = pilotLesson.safeParse(e.content);
  if (!parsed.success || parsed.data.activities.length !== e.activity_count) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(e.lesson_key)) return null;
  return { lessonId: e.lesson_key, version: e.version_no, content: parsed.data };
}

type AttemptRow = {
  id: string;
  enrollment_id: string;
  edition_id: string;
  assignment_date: string;
  slot: number;
  revision: number;
  state: "in_progress" | "completed" | "ended";
  cursor: number;
  progress: unknown;
  summary: unknown;
  started_at: string | Date;
  finished_at: string | Date | null;
  last_mutation_sha256: string;
  /** TEKA-V2-P07D.1 (0031): this run's side rows (activity key, index, run sequence of the skip), by activity index. */
  not_assessed: unknown;
};

const attemptCols = sql`a.id::text as id, a.enrollment_id::text as enrollment_id, a.edition_id::text as edition_id, a.assignment_date::text as assignment_date, a.slot, a.revision, a.state,
  a.cursor, a.progress, a.summary, a.started_at, a.finished_at, a.last_mutation_sha256,
  (select coalesce(jsonb_agg(jsonb_build_object('k', n.activity_key, 'i', n.activity_index, 's', n.sequence) order by n.activity_index), '[]'::jsonb)
     from teka_v2_pilot.attempt_not_assessed n where n.attempt_id = a.id) as not_assessed`;

/** This child's attempts (explicit household + child; FORCE RLS filters as well), newest first. */
async function attemptsOf(tx: ContextTx, scope: Scope, filter: { editionId?: string; enrollmentId?: string } = {}): Promise<AttemptRow[]> {
  const r = await tx.execute<AttemptRow>(sql`
    select ${attemptCols}
      from teka_v2_pilot.lesson_attempt a
     where a.household_id = ${scope.householdId}::uuid and a.child_id = ${scope.childId}::uuid
       ${filter.editionId ? sql`and a.edition_id = ${filter.editionId}::uuid` : sql``}
       ${filter.enrollmentId ? sql`and a.enrollment_id = ${filter.enrollmentId}::uuid` : sql``}
     order by a.started_at desc, a.id desc`);
  return r.rows;
}

/* ------------------------------------------------------------------ progress / summary */

// TEKA-V2-P07D.1 forward compatibility: unknown keys are ignored (z.object strips them) and an unknown transition name reads
// as null; the values the player needs (sequence, index, stage, result) stay strictly validated.
const storedSnapshot = z.object({
  sequence: z.number().int().min(0),
  activityIndex: z.number().int().min(0),
  stage: z.enum(PILOT_STAGES),
  lastResult: z.enum(PILOT_RESULTS).nullable(),
  transition: z.union([z.enum(PILOT_TRANSITION_TYPES), z.string().min(1).max(64).transform(() => null)]).nullable(),
});

const storedProgress = z.object({
  schema: z.literal(PROGRESS_SCHEMA),
  /** 1 for the first run of this (enrollment, edition), n + 1 for the replay successor of completed run n. */
  run: z.number().int().min(1).max(1000),
  snapshot: storedSnapshot,
  /** Legacy 07-D shape only (never written since 07-D.1): activity keys passed without a result, in order. */
  notAssessed: z.array(z.string().min(1).max(32)).max(32).optional(),
});

const sideRows = z.array(z.object({ k: z.string().min(1).max(32), i: z.number().int().min(0).max(31), s: z.number().int().min(1) })).max(32);

/** A run's progress as the player needs it: the 07-C document merged with the 0031 side rows (or a legacy 07-D document). */
type StoredProgress = {
  run: number;
  snapshot: z.output<typeof storedSnapshot>;
  /** Activity keys passed without a result, in activity order. */
  notAssessed: string[];
  /** Written by 07-D (progress.notAssessed / transition "skip"): kept in that shape until the run ends. */
  legacy: boolean;
};

function progressOf(a: AttemptRow): StoredProgress {
  const p = storedProgress.safeParse(a.progress);
  if (!p.success) throw new Error("a stored pilot attempt has an unreadable progress document");
  const side = sideRows.safeParse(a.not_assessed ?? []);
  if (!side.success) throw new Error("a stored pilot attempt has unreadable not-assessed records");
  const legacy = p.data.notAssessed !== undefined || p.data.snapshot.transition === "skip";
  const keys = [...(p.data.notAssessed ?? [])];
  for (const r of side.data) if (!keys.includes(r.k)) keys.push(r.k);
  const skipNow = side.data.some((r) => r.s === p.data.snapshot.sequence);
  return { run: p.data.run, snapshot: skipNow ? { ...p.data.snapshot, transition: "skip" } : p.data.snapshot, notAssessed: keys, legacy };
}

/**
 * The stored progress document of a snapshot. Always the 07-C shape (a skip is written as the move it causes:
 * "advance"), except for a run already in the legacy 07-D shape, which keeps it (07-D.1 never converts a stored run).
 */
function progressDoc(run: number, s: PilotRunSnapshot, legacy: boolean): Record<string, unknown> {
  const notAssessed = s.notAssessed ?? [];
  const transition = !legacy && s.transition === "skip" ? "advance" : s.transition;
  return {
    schema: PROGRESS_SCHEMA,
    run,
    snapshot: { sequence: s.sequence, activityIndex: s.activityIndex, stage: s.stage, lastResult: s.lastResult, transition },
    ...(legacy && notAssessed.length > 0 ? { notAssessed: [...notAssessed] } : {}),
  };
}

/**
 * De-identified parent summary of a finished run, derived from the completed actions only: how many
 * activities were completed out of how many, the lesson's objectives, the run number. No score, no
 * mastery, no retry count, no timing, no adult. TEKA-V2-P07D: an activity passed without a result (audio
 * unavailable) is not « completed »; activitiesNotAssessed (present only when > 0) counts them.
 */
function summaryDoc(outcome: "completed" | "ended", run: number, lesson: PilotLesson, passed: number, notAssessed = 0) {
  // Judged activities actually answered (guided practice is never judged): 0 with skips = nothing was assessed, and the
  // lesson is then not counted as « terminé » for the parent (library.ts COUNTED_DONE, review 07-D MAJOR-1).
  const judgedPassed = lesson.activities.slice(0, passed).filter((a) => a.kind !== "guided_practice").length;
  return {
    schema: SUMMARY_SCHEMA,
    outcome,
    run,
    replay: run > 1,
    activityCount: lesson.activities.length,
    activitiesCompleted: Math.max(passed - notAssessed, 0),
    ...(notAssessed > 0 ? { activitiesNotAssessed: notAssessed, activitiesAssessed: Math.max(judgedPassed - notAssessed, 0) } : {}),
    objectiveIds: [...lesson.objectiveIds],
  };
}

/** The player's snapshot of a stored attempt (key = attempt id, revision = row revision). */
function snapshotOf(a: AttemptRow, lesson: Pick<PilotPlayerLesson, "lessonId" | "version">): PilotRunSnapshot {
  const p = progressOf(a);
  if (p.snapshot.activityIndex !== a.cursor) throw new Error("a stored pilot attempt's cursor and snapshot disagree");
  const skipped = p.notAssessed;
  return { key: a.id, lessonId: lesson.lessonId, lessonVersion: lesson.version, revision: a.revision, ...p.snapshot, ...(skipped.length > 0 ? { notAssessed: [...skipped] } : {}) };
}

/**
 * TEKA-V2-P07D (review MAJOR-1): the wire fields of a run with activities passed without a result. `unassessed`: it
 * reached the end and no judged activity was answered (same rule as library.ts COUNTED_DONE).
 */
function assessmentOf(p: StoredProgress, lesson: PilotLesson): { notAssessed?: number; assessed?: number; unassessed?: true } {
  const skipped = p.notAssessed.length;
  if (skipped === 0) return {};
  const judged = lesson.activities.slice(0, p.snapshot.activityIndex).filter((x) => x.kind !== "guided_practice").length;
  const assessed = Math.max(judged - skipped, 0);
  return { notAssessed: skipped, assessed, ...(p.snapshot.stage === "complete" && assessed === 0 ? { unassessed: true as const } : {}) };
}

function historyEntry(a: AttemptRow, lesson: PilotLesson): PilotHistoryEntryWire {
  const p = progressOf(a);
  return {
    startedAt: iso(a.started_at),
    completedAt: a.state === "completed" && a.finished_at !== null ? iso(a.finished_at) : null,
    stage: p.snapshot.stage,
    activityIndex: p.snapshot.activityIndex,
    replay: p.run > 1,
    ...assessmentOf(p, lesson),
  };
}

/* ------------------------------------------------------------------ media */

const NO_MEDIA = (): PilotMediaWire => ({ illustrations: {}, audio: {} });

/**
 * PilotMediaError codes meaning "this fixture has no usable media for this lesson" (documented fallback:
 * the player shows the French text of every prompt; an absent entry never breaks it):
 *   disabled / root_unset / root_invalid / manifest_* : no fixture media root or manifest is usable
 *     (e.g. a synthetic test without a manifest);
 *   unresolved : the manifest does not hold every pinned ref with the pinned digest, kind and transcript
 *     (all-or-nothing: a partial map is never sent).
 * lesson_invalid / child_invalid / src_invalid cannot happen for a re-validated edition and a normalised
 * child id: they are server faults and are rethrown, like any non-PilotMediaError (generic 500 by the route).
 */
const MEDIA_FALLBACK_CODES: ReadonlySet<PilotMediaError["code"]> = new Set([
  "disabled",
  "root_unset",
  "root_invalid",
  "manifest_unreadable",
  "manifest_too_large",
  "manifest_invalid",
  "unresolved",
]);

/**
 * Media of a session: resolvePilotMedia (./media) over the pinned, re-validated lesson content for THIS child.
 * Shape (docs/v2-phase03/FAMILY_API.md "Media"): { illustrations: { "<mediaRefKey>": { src, altFr, widthPx,
 * heightPx } }, audio: { "<mediaRefKey>": { src, transcriptFr } } } with every src exactly
 * /api/v2/pilot/media/<sha256>?child=<childId>; the bytes are authorised and verified by that route on each fetch.
 * Never returns a filesystem path, file name or issue list; a fallback carries no reason on the wire.
 * Reads only the bounded manifest (no media bytes). Canonical: the manifest of THIS edition's approval, never
 * whichever was published last.
 */
async function mediaFor(tx: ContextTx, editionId: string, lesson: PilotLesson, childId: string): Promise<PilotMediaWire> {
  try {
    let index: PilotMediaIndex | undefined;
    if (canUseV2Release()) {
      const approved = (await releaseManifestsByEdition(tx, [editionId])).get(editionId);
      if (approved === undefined) return NO_MEDIA();
      const loaded = await loadPilotMediaIndex(process.env, approved);
      if (!loaded.ok) return NO_MEDIA();
      index = loaded.index;
    }
    const m = await resolvePilotMedia(lesson, childId, index);
    return { illustrations: { ...m.illustrations }, audio: { ...m.audio } };
  } catch (e) {
    if (e instanceof PilotMediaError && MEDIA_FALLBACK_CODES.has(e.code)) return NO_MEDIA();
    throw e;
  }
}

/* ------------------------------------------------------------------ plans */

type Plan = { edition: EditionRow; lesson: PilotPlayerLesson; slot: number; date: string; duringVacation: boolean; latest: AttemptRow | null };

/**
 * TEKA-V2-P07B1 (TD-3): the subset of `ids` whose in-progress runs may continue, by migration 0028's
 * teka_v2_pilot.edition_resumable (one boolean per edition, the 0025 attempt guard's rule; edition_event stays
 * staff-only). Asked through the catalog first: on a database without 0028 (or without EXECUTE) every edition is
 * assumed resumable, which is exactly the 07-B behaviour (the guard decides on the next write and the run is ended
 * as-is with a child-friendly message). A NULL answer (family gate closed) is treated the same way.
 */
async function resumableEditions(tx: ContextTx, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const c = await tx.execute<{ ok: boolean }>(sql`
    select coalesce(to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') is not null
                    and has_function_privilege(to_regprocedure('teka_v2_pilot.edition_resumable(uuid)'), 'EXECUTE'), false) as ok`);
  if (c.rows[0]?.ok !== true) return new Set(ids);
  const r = await tx.execute<{ id: string; resumable: boolean | null }>(sql`
    select x.id::text as id, teka_v2_pilot.edition_resumable(x.id) as resumable
      from unnest(array[${sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      )}]) as x(id)`);
  return new Set(r.rows.filter((row) => row.resumable !== false).map((row) => row.id));
}

/**
 * The child's plans for the fixture day on its route: per slot, an IN-PROGRESS run of this enrollment on
 * a no-longer-visible edition that may still be resumed (withdrawn / superseded with resume policy
 * « resume_allowed », 0028 edition_resumable) or else the route's visible edition. Invalid descriptors, digest
 * mismatches and slots beyond PILOT_MAX_PLANS are not offered.
 */
async function plansFor(tx: ContextTx, scope: Scope, route: Route, day: string): Promise<Plan[]> {
  const visible = await tx.execute<{ edition_id: string; slot: number }>(sql`
    select v.edition_id::text as edition_id, v.slot
      from teka_v2_pilot.visible_edition v
     where v.calendar_profile_version_id = ${route.calendarVersionId}::uuid and v.grade_code = ${route.gradeCode}
       and v.assignment_date = ${day}::date
     order by v.slot`);
  const attempts = await attemptsOf(tx, scope, { enrollmentId: route.enrollmentId });
  const bySlot = new Map<number, string>();
  for (const v of visible.rows) bySlot.set(v.slot, v.edition_id);
  // Continuation of a run on a route edition that is no longer the visible one, ONLY when that edition may still be
  // resumed (TEKA-V2-P07B1, TD-3): a closed one (withdrawn / superseded with resume policy « closed ») is not offered
  // as « Reprendre »; the slot keeps its visible edition, whose start ends the old run as-is (endOtherRuns).
  const stale = attempts.filter((a) => a.state === "in_progress" && a.assignment_date === day && bySlot.get(a.slot) !== a.edition_id);
  const resumable = await resumableEditions(tx, [...new Set(stale.map((a) => a.edition_id))]);
  for (const a of stale) {
    // A slot with NO visible edition (withdrawn, no successor that day) keeps offering its run even when closed: the
    // next write hits the attempt guard, which ends it as-is with the friendly « corrected / ended » message
    // (07-B behaviour). Otherwise nothing would ever end it (07-B.1 review MINOR-1).
    if ((resumable.has(a.edition_id) || !bySlot.has(a.slot)) && bySlot.get(a.slot) !== a.edition_id) bySlot.set(a.slot, a.edition_id);
  }
  const editions = await editionsById(tx, [...new Set(bySlot.values())]);
  const vacation = isVacationLearningDay(expandCalendar(route.config), day);
  const plans: Plan[] = [];
  for (const [slot, editionId] of [...bySlot.entries()].sort((x, y) => x[0] - y[0])) {
    const e = editions.get(editionId);
    if (!e || slot > PILOT_MAX_PLANS || e.slot !== slot) continue;
    // Pinned to THIS child's route (the editorial family-read policies are not child-scoped).
    if (e.calendar_profile_version_id !== route.calendarVersionId || e.grade_code !== route.gradeCode || e.assignment_date !== day) continue;
    const lesson = playerLessonOf(e);
    if (!lesson) continue;
    plans.push({ edition: e, lesson, slot, date: day, duringVacation: vacation, latest: attempts.find((a) => a.edition_id === editionId) ?? null });
  }
  return plans;
}

function planWire(p: Plan, gradeCode: PilotGrade): PilotPlanWire {
  const stored = p.latest ? progressOf(p.latest) : null;
  const run = stored?.snapshot ?? null;
  return {
    lessonVersionId: p.edition.id,
    slot: p.slot,
    gradeCode,
    date: p.date,
    titleFr: p.lesson.content.titleFr,
    summaryFr: p.lesson.content.parentSummaryFr,
    activityCount: p.lesson.content.activities.length,
    duringVacation: p.duringVacation,
    // key: the latest run's key, i.e. the replayFromKey of a « Recommencer » from the plans.
    run: run && p.latest && stored ? { key: p.latest.id, stage: run.stage, activityIndex: run.activityIndex, ...assessmentOf(stored, p.lesson.content) } : null,
  };
}

/**
 * One lesson's session: the pinned lesson, its media, a run's snapshot (`focus`, else the latest run), and every
 * run of this child (newest first). `focus` is the successor answered to a resent replay intent, which may no
 * longer be the latest run once a later replay exists.
 */
async function sessionOf(tx: ContextTx, scope: Scope, edition: EditionRow, lesson: PilotPlayerLesson, focus: AttemptRow | null = null, enrollmentId?: string): Promise<PilotSessionWire> {
  // TEKA-V2-P07C (owner decision 6): a lesson offered to the CURRENT class shows only that enrollment's runs; a run of an
  // earlier class never becomes its snapshot (it stays under « Classes précédentes »).
  const runs = await attemptsOf(tx, scope, { editionId: edition.id, ...(enrollmentId ? { enrollmentId } : {}) });
  if (focus !== null && focus.edition_id !== edition.id) throw new Error("a focused pilot run belongs to another edition");
  const shown = focus ?? runs[0] ?? null;
  return {
    lessonVersionId: edition.id,
    lesson: { lessonId: lesson.lessonId, version: lesson.version, content: lesson.content },
    media: await mediaFor(tx, edition.id, lesson.content, scope.childId),
    snapshot: shown ? snapshotOf(shown, lesson) : null,
    history: runs.slice(0, HISTORY_MAX).map((a) => historyEntry(a, lesson.content)),
  };
}

/* ------------------------------------------------------------------ GET view */

/** One optional `lessonVersionId` query value: null = absent; undefined = invalid or repeated. */
export function lessonVersionParam(url: URL): string | null | undefined {
  const all = url.searchParams.getAll("lessonVersionId");
  if (all.length === 0) return null;
  if (all.length !== 1) return undefined;
  const v = all[0]!;
  return v.length <= 96 && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(v) ? v : undefined;
}

/**
 * GET /api/v2/pilot/children/{childId}[?lessonVersionId=…]: a pure read (nothing is created).
 * `session` is the named lesson when it is one of `plans`, or (history) an edition this child already
 * has a run on and that RLS still lets the adult read; otherwise null.
 */
export async function pilotChildView(tx: ContextTx, actor: Identity, childId: string, lessonVersionId: string | null): Promise<PilotChildViewWire> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  if (f.archived) refuse(409, "child_archived");
  const scope: Scope = { householdId: f.householdId, childId: cid };
  const clock = await pilotClock(tx, f.householdId);
  const configured = clock?.day ?? null;
  const gate = clock ? await pilotGate(tx) : CLOSED;

  const base = {
    pilot: "v2_pilot_child" as const,
    pilotVersion: PILOT_TRANSPORT_VERSION,
    childId: cid,
    // The wire requires a date: a closed request reports the packaged day on a view that is not enabled.
    date: { day: configured ?? PILOT_FIXTURE_DAY, source: clock?.mode === "canonical" ? "calendar" : "fixture" } as PilotChildViewWire["date"],
  };
  if (!gate.read || configured === null) {
    return { ...base, enabled: false, access: { canWrite: false, canEnroll: false }, placement: NO_PLACEMENT("unavailable"), enrollmentOffer: null, plans: [], session: null };
  }

  const canWrite = gate.write && decideChildAction("child:record", f).allow;
  const offer = canWrite && gate.enrollmentWrite && decideChildAction("child:enrollment_change", f).allow ? await fixtureOffer(tx) : null;
  const canEnroll = offer !== null;
  const placement = await placementOf(tx, scope, f.enrollment ? { level: f.enrollment.level, academicYearId: f.enrollment.academicYearId } : null, canEnroll);

  const route = placement.route;
  const routed = route ? await pilotDayFor(tx, route, clock) : null;
  const day = routed?.day ?? null;
  // Programme (TEKA-V2-P09A): the wire date is the route's lesson date, so the library, calendar and progress views (which
  // read view.date) apply the same day; the pilot day and window are reported for the parent's « jour N sur M ».
  // TEKA-V2-P10A: the route's programme (window narrowed to its last published date), so M counts published days only.
  const programme = clock?.mode === "canonical" && clock.programme ? (routed?.programme ?? clock.programme) : null;
  if (programme && route && !day) {
    // Review 11 m1/m3/m5: a programme with no servable lesson date for this route (not started yet, empty window, window
    // entirely after today) is CLOSED, never the real calendar: nothing to play, read in the library or record.
    return {
      ...base,
      date: { day: configured, source: "programme" },
      enabled: false,
      access: { canWrite: false, canEnroll: false },
      placement: placement.wire,
      enrollmentOffer: null,
      plans: [],
      session: null,
    };
  }
  if (programme && route && day) {
    const days = programmeWindowDates(expandCalendar(route.config), programme).length;
    base.date = {
      day,
      source: "programme",
      programme: { pilotDay: Math.min(programme.pilotDay, days), pilotDays: days, firstLessonDate: programme.firstLessonDate, lastLessonDate: programme.lastLessonDate },
    };
  }
  const plans = route && day ? await plansFor(tx, scope, route, day) : [];

  let session: PilotSessionWire | null = null;
  if (lessonVersionId !== null) {
    const plan = plans.find((p) => p.edition.id === lessonVersionId);
    if (plan) session = await sessionOf(tx, scope, plan.edition, plan.lesson, null, route?.enrollmentId);
    else {
      const editionId = normalizeUuid(lessonVersionId);
      // History: an edition this child has a run on (RLS decides whether it is still readable).
      if (editionId && (await attemptsOf(tx, scope, { editionId })).length > 0) {
        const e = (await editionsById(tx, [editionId])).get(editionId);
        const lesson = e ? playerLessonOf(e) : null;
        if (e && lesson) session = await sessionOf(tx, scope, e, lesson);
      }
    }
  }

  return {
    ...base,
    enabled: true,
    access: { canWrite, canEnroll },
    placement: placement.wire,
    enrollmentOffer: offer,
    plans: route ? plans.map((p) => planWire(p, route.gradeCode)) : [],
    session,
  };
}

/* ------------------------------------------------------------------ writes: shared */

type WriteScope = Scope & { route: Route; day: string; userId: string };

/** child:record on current facts (context first), the write gate, the open V2 enrollment route and the fixture day. */
async function writeScope(tx: ContextTx, actor: Identity, cid: string, fresh = false): Promise<WriteScope> {
  if (fresh) forgetPilotMemos(tx);
  const f = await recordFactsNow(tx, actor, cid);
  if (f.archived) refuse(409, "child_archived");
  const clock = await pilotClock(tx, f.householdId);
  if (!clock || clock.day === null) unavailable();
  const gate = await pilotGate(tx);
  if (!gate.write) unavailable();
  const scope: Scope = { householdId: f.householdId, childId: cid };
  const placement = await placementOf(tx, scope, null, false);
  if (!placement.route) deny(409, "enrollment_closed", [{ field: "placement", code: "v2_enrollment_required" }]);
  const { day } = await pilotDayFor(tx, placement.route, clock);
  if (!day) deny(404, "not_found", [{ field: "lessonVersionId", code: "lesson_not_offered" }]);
  return { ...scope, route: placement.route, day, userId: actor.userId };
}

/** Why a pilot write did not happen, on current facts (fresh statements). Never returns. */
async function diagnose(tx: ContextTx, actor: Identity, cid: string): Promise<never> {
  await requireLiveContext(tx);
  await writeScope(tx, actor, cid, true);
  throw new Error("v2 pilot write refused without a diagnosable cause");
}

/** The authoritative digest of a JSON payload (public.teka_jsonb_sha256: canonical jsonb, key order irrelevant). */
async function digestOf(tx: ContextTx, payload: unknown): Promise<string> {
  const r = await tx.execute<{ sha: string }>(sql`select public.teka_jsonb_sha256(${JSON.stringify(payload)}::jsonb) as sha`);
  const sha = r.rows[0]?.sha;
  if (typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) throw new Error("teka_jsonb_sha256 returned no digest");
  return sha;
}

/**
 * A deterministic mutation / start key ([A-Za-z0-9_-]{16,80}) from a prefix, a counter and the request digest.
 * o: first run of (enrollment, edition); r: the replay successor of one completed run; t: transition; e: end as-is.
 */
function keyOf(prefix: "o" | "r" | "t" | "e", n: number, sha: string): string {
  return `${prefix}${n}-${sha.slice(0, 40)}`;
}

/** One write in a savepoint; the PostgreSQL error (code, constraint) when it is refused, else the value. */
async function savepoint<T>(tx: ContextTx, write: (sp: ContextTx) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; code: string; constraint: string | null }> {
  try {
    return { ok: true, value: await tx.transaction(async (sp) => write(sp as ContextTx)) };
  } catch (e) {
    const pg = pgError(e);
    if (!pg) throw e;
    return { ok: false, code: pg.code ?? "", constraint: pg.constraint ?? null };
  }
}

/**
 * Ends an in-progress attempt AS-IS (state 'ended', cursor and progress unchanged; the only change the
 * attempt guard accepts on a closed edition). Compare-and-set on the revision.
 */
async function endAsIs(tx: ContextTx, ws: WriteScope, a: AttemptRow, lesson: PilotLesson | null): Promise<boolean> {
  const p = progressOf(a);
  const sha = await digestOf(tx, { op: "end", attempt: a.id, revision: a.revision });
  const skipped = p.notAssessed.length;
  const summary = lesson
    ? summaryDoc("ended", p.run, lesson, a.cursor, skipped)
    : { schema: SUMMARY_SCHEMA, outcome: "ended", run: p.run, replay: p.run > 1, activitiesCompleted: Math.max(a.cursor - skipped, 0), ...(skipped > 0 ? { activitiesNotAssessed: skipped } : {}) };
  const r = await savepoint(tx, (sp) =>
    sp.execute(sql`
      update teka_v2_pilot.lesson_attempt
         set revision = revision + 1, state = 'ended', summary = ${JSON.stringify(summary)}::jsonb,
             last_mutation_key = ${keyOf("e", a.revision + 1, sha)}, last_mutation_sha256 = ${sha}, last_updated_by_user_id = ${ws.userId}::uuid
       where id = ${a.id}::uuid and household_id = ${ws.householdId}::uuid and child_id = ${ws.childId}::uuid
         and revision = ${a.revision} and state = 'in_progress'
      returning id`),
  );
  return r.ok && r.value.rows.length === 1;
}

async function lockAttempt(tx: ContextTx, ws: Scope, id: string): Promise<AttemptRow | null> {
  const r = await tx.execute<AttemptRow>(sql`
    select ${attemptCols}
      from teka_v2_pilot.lesson_attempt a
     where a.id = ${id}::uuid and a.household_id = ${ws.householdId}::uuid and a.child_id = ${ws.childId}::uuid
       for update`);
  return r.rows[0] ?? null;
}

/* ------------------------------------------------------------------ POST open */

/** This child's attempt by id (explicit household + child; FORCE RLS filters as well). */
async function attemptById(tx: ContextTx, scope: Scope, id: string): Promise<AttemptRow | null> {
  const r = await tx.execute<AttemptRow>(sql`
    select ${attemptCols}
      from teka_v2_pilot.lesson_attempt a
     where a.id = ${id}::uuid and a.household_id = ${scope.householdId}::uuid and a.child_id = ${scope.childId}::uuid`);
  return r.rows[0] ?? null;
}

/** The attempt holding an idempotent start key of this enrollment (0025 lesson_attempt_idempotency_key), if any. */
async function attemptByStartKey(tx: ContextTx, scope: Scope, enrollmentId: string, startKey: string): Promise<AttemptRow | null> {
  const r = await tx.execute<AttemptRow>(sql`
    select ${attemptCols}
      from teka_v2_pilot.lesson_attempt a
     where a.enrollment_id = ${enrollmentId}::uuid and a.start_key = ${startKey}
       and a.household_id = ${scope.householdId}::uuid and a.child_id = ${scope.childId}::uuid`);
  return r.rows[0] ?? null;
}

/**
 * Serialises every open of one (enrollment, fixture day, slot), i.e. one route: the double start, the replay
 * and a concurrent end-as-is of an older edition's run all queue here. Transaction-scoped.
 */
async function lockRoute(tx: ContextTx, enrollmentId: string, day: string, slot: number): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`teka.v2pilot.family:${enrollmentId}/${day}/${slot}`}, 0))`);
}

/** Another in-progress run of this enrollment on the plan's route (an older edition): ended as-is before a new start. */
async function endOtherRuns(tx: ContextTx, ws: WriteScope, plan: Plan): Promise<void> {
  const others = (await attemptsOf(tx, ws, { enrollmentId: ws.route.enrollmentId })).filter((a) => a.state === "in_progress" && a.assignment_date === plan.date && a.slot === plan.slot && a.edition_id !== plan.edition.id);
  for (const o of others) {
    const locked = await lockAttempt(tx, ws, o.id);
    if (locked && locked.state === "in_progress" && !(await endAsIs(tx, ws, locked, null))) deny(409, "version_conflict", [{ field: "lessonVersionId", code: "route_busy" }]);
  }
}

/** Inserts run `run` of the plan's edition, keyed by `startKey` (the guard requires last_mutation_key = start_key). */
async function insertRun(tx: ContextTx, ws: WriteScope, plan: Plan, run: number, startKey: string, startSha: string) {
  const progress = progressDoc(run, initialPilotSnapshot("pending", plan.lesson), false);
  return savepoint(tx, (sp) =>
    sp.execute<{ id: string }>(sql`
      insert into teka_v2_pilot.lesson_attempt
             (household_id, child_id, enrollment_id, edition_id, grade_code, calendar_profile_version_id, assignment_date, slot,
              start_key, progress, last_mutation_key, last_mutation_sha256, created_by_user_id, last_updated_by_user_id)
      values (${ws.householdId}::uuid, ${ws.childId}::uuid, ${ws.route.enrollmentId}::uuid, ${plan.edition.id}::uuid, ${plan.edition.grade_code},
              ${plan.edition.calendar_profile_version_id}::uuid, ${plan.edition.assignment_date}::date, ${plan.edition.slot},
              ${startKey}, ${JSON.stringify(progress)}::jsonb, ${startKey}, ${startSha}, ${ws.userId}::uuid, ${ws.userId}::uuid)
      returning id::text as id`),
  );
}

type InsertRefusal = { ok: false; code: string; constraint: string | null };

/** The decided refusals of a start insert other than the idempotency key (handled by each caller). Never returns. */
async function insertRefused(tx: ContextTx, actor: Identity, cid: string, ins: InsertRefusal): Promise<never> {
  if (ins.code === "23505" && ins.constraint === "lesson_attempt_one_open_uq") deny(409, "version_conflict", [{ field: "lessonVersionId", code: "route_busy" }]);
  if (ins.code === "23514" && ins.constraint === "teka_v2_pilot_edition_not_startable") deny(409, "lesson_not_available", [{ field: "lessonVersionId", code: "edition_not_startable" }]);
  if (ins.code === "42501" || ins.code === "23503") return diagnose(tx, actor, cid);
  throw new Error(`pilot attempt insert refused (${ins.code}${ins.constraint ? ` ${ins.constraint}` : ""})`);
}

/**
 * { type: "open", lessonVersionId } — start or resume (unchanged by replay):
 *   the latest run of (enrollment, edition) is answered as-is (resume, or the finished run: 200); none: run 1 is
 *   inserted (201) under the deterministic start key o1-<digest(enrollment, edition)>, so a double start or a lost
 *   race meets lesson_attempt_idempotency_key and answers the existing run (200). Another in-progress run on the
 *   same route (an older edition) is ended as-is first.
 * { type: "open", lessonVersionId, replay: true, replayFromKey } — see replayPilotRun.
 * Serialised per (enrollment, route) by a transaction advisory lock; the unique keys of 0025 are the backstop.
 */
export async function openPilotRun(tx: ContextTx, actor: Identity, childId: string, action: Extract<PilotAction, { type: "open" }>): Promise<PilotResult<PilotOpenBody>> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const first = await writeScope(tx, actor, cid);
  if (action.replay === true || action.replayFromKey !== undefined) return replayPilotRun(tx, actor, cid, first, action);
  const notOffered = () => deny(404, "not_found", [{ field: "lessonVersionId", code: "lesson_not_offered" }]);
  const firstPlan = (await plansFor(tx, first, first.route, first.day)).find((p) => p.edition.id === action.lessonVersionId) ?? notOffered();

  await lockRoute(tx, first.route.enrollmentId, first.day, firstPlan.slot);
  // Fresh statements after the wait: facts, gate, enrollment and plans as a new request would see them.
  const ws = await writeScope(tx, actor, cid, true);
  if (ws.route.enrollmentId !== first.route.enrollmentId) deny(409, "enrollment_closed", [{ field: "placement", code: "v2_enrollment_changed" }]);
  const plan = (await plansFor(tx, ws, ws.route, ws.day)).find((p) => p.edition.id === action.lessonVersionId) ?? notOffered();

  const answer = async (status: 200 | 201): Promise<PilotOk<PilotOpenBody>> => ({ kind: "ok", status, body: { session: await sessionOf(tx, ws, plan.edition, plan.lesson, null, ws.route.enrollmentId) } });
  const latest = (await attemptsOf(tx, ws, { editionId: plan.edition.id, enrollmentId: ws.route.enrollmentId }))[0] ?? null;
  if (latest) return answer(200);

  await endOtherRuns(tx, ws, plan);
  const startSha = await digestOf(tx, { op: "open", enrollment: ws.route.enrollmentId, edition: plan.edition.id, run: 1 });
  const ins = await insertRun(tx, ws, plan, 1, keyOf("o", 1, startSha), startSha);
  if (ins.ok) {
    if (ins.value.rows.length !== 1) throw new Error("the pilot attempt insert did not write exactly one row");
    return answer(201);
  }
  if (ins.code === "23505" && ins.constraint === "lesson_attempt_idempotency_key") return answer(200); // the same run 1 exists (lost race)
  return insertRefused(tx, actor, cid, ins);
}

/**
 * { type: "open", lessonVersionId, replay: true, replayFromKey }: ONE fresh run after the completed run P named by
 * replayFromKey (its snapshot / plan run key = its attempt id). The intent is bound to P, not to the request:
 *   start key = r<n+1>-<digest(enrollment, edition, P)>, unique per enrollment (0025 lesson_attempt_idempotency_key),
 *   so P has at most one successor S, ever.
 * Under the route lock, with fresh statements:
 *   1. S exists (a concurrent or delayed resend, whether S is in progress, completed or ended, even once its edition
 *      is no longer the visible one): 200 with S's snapshot, Idempotent-Replay, nothing written;
 *   2. otherwise P must be completed (409 replay_requires_complete) and still the latest run of (enrollment,
 *      edition) (409 replay_stale: a replay is asked from the run the client last saw), the edition must be offered
 *      (404 lesson_not_offered), then S (run n + 1) is INSERTED as a new row (201). P is never written: its row,
 *      summary and history stay as completed.
 * P unknown to this child: 404 run_not_found; P of another edition or enrollment: 409 replay_run_mismatch.
 */
async function replayPilotRun(
  tx: ContextTx,
  actor: Identity,
  cid: string,
  first: WriteScope,
  action: Extract<PilotAction, { type: "open" }>,
): Promise<PilotResult<PilotOpenBody>> {
  // The wire schema already pairs them; a direct caller is held to the same rule.
  if (action.replay !== true || action.replayFromKey === undefined) deny(422, "validation_failed", [{ field: "replayFromKey", code: "replay_from_key_required" }]);
  const notOffered = (): never => deny(404, "not_found", [{ field: "lessonVersionId", code: "lesson_not_offered" }]);
  const runNotFound = (): never => deny(404, "not_found", [{ field: "replayFromKey", code: "run_not_found" }]);
  const mismatch = (): never => deny(409, "version_conflict", [{ field: "replayFromKey", code: "replay_run_mismatch" }]);
  const editionId = normalizeUuid(action.lessonVersionId) ?? notOffered();
  const fromId = normalizeUuid(action.replayFromKey) ?? runNotFound();

  const p0 = (await attemptById(tx, first, fromId)) ?? runNotFound();
  if (p0.edition_id !== editionId || p0.enrollment_id !== first.route.enrollmentId) mismatch();
  await lockRoute(tx, first.route.enrollmentId, first.day, p0.slot);
  // Fresh statements after the wait.
  const ws = await writeScope(tx, actor, cid, true);
  if (ws.route.enrollmentId !== first.route.enrollmentId) deny(409, "enrollment_closed", [{ field: "placement", code: "v2_enrollment_changed" }]);
  const pred = (await attemptById(tx, ws, fromId)) ?? runNotFound();
  if (pred.edition_id !== editionId || pred.enrollment_id !== ws.route.enrollmentId) mismatch();

  const run = progressOf(pred).run + 1;
  const startSha = await digestOf(tx, { op: "replay", enrollment: pred.enrollment_id, edition: pred.edition_id, from: pred.id });
  const startKey = keyOf("r", run, startSha);

  /** The one successor of P, answered as-is (200, nothing written). */
  const successorAnswer = async (s: AttemptRow): Promise<PilotOk<PilotOpenBody>> => {
    if (s.edition_id !== pred.edition_id || s.enrollment_id !== pred.enrollment_id) throw new Error("a pilot replay start key names another edition");
    const e = (await editionsById(tx, [s.edition_id])).get(s.edition_id);
    const lesson = e ? playerLessonOf(e) : null;
    if (!e || !lesson) return notOffered();
    return { kind: "ok", status: 200, body: { session: await sessionOf(tx, ws, e, lesson, s, ws.route.enrollmentId) }, replayed: true };
  };

  const existing = await attemptByStartKey(tx, ws, ws.route.enrollmentId, startKey);
  if (existing) return successorAnswer(existing);

  if (pred.state !== "completed") deny(409, "version_conflict", [{ field: "replay", code: "replay_requires_complete" }]);
  const latest = (await attemptsOf(tx, ws, { editionId: pred.edition_id, enrollmentId: ws.route.enrollmentId }))[0] ?? null;
  if (latest?.id !== pred.id) deny(409, "version_conflict", [{ field: "replayFromKey", code: "replay_stale" }]);
  if (run > 1000) deny(409, "version_conflict", [{ field: "replay", code: "replay_limit" }]);
  const plan = (await plansFor(tx, ws, ws.route, ws.day)).find((p) => p.edition.id === editionId) ?? notOffered();

  await endOtherRuns(tx, ws, plan);
  const ins = await insertRun(tx, ws, plan, run, startKey, startSha);
  if (ins.ok) {
    const id = ins.value.rows[0]?.id;
    if (ins.value.rows.length !== 1 || !id) throw new Error("the pilot attempt insert did not write exactly one row");
    const created = (await attemptById(tx, ws, id)) ?? null;
    if (!created) throw new Error("a just-inserted pilot attempt is not readable");
    return { kind: "ok", status: 201, body: { session: await sessionOf(tx, ws, plan.edition, plan.lesson, created, ws.route.enrollmentId) } };
  }
  if (ins.code === "23505" && ins.constraint === "lesson_attempt_idempotency_key") {
    // Backstop (the route lock already serialises): the successor committed meanwhile; it is the answer.
    const s = await attemptByStartKey(tx, ws, ws.route.enrollmentId, startKey);
    if (s) return successorAnswer(s);
    throw new Error("a pilot replay start key conflicts without a readable successor");
  }
  return insertRefused(tx, actor, cid, ins);
}

/* ------------------------------------------------------------------ POST transition */

/**
 * { type: "transition", request }: one player transition on the run named by request.key.
 * The run row is locked FOR UPDATE; an identical resend (same SQL request digest as the last mutation and
 * the same sequence) is "applied" with the current snapshot and writes nothing; anything else is decided by
 * applyPilotTransition on the STORED snapshot ("conflict" = 200 with the current snapshot, nothing written).
 * An applied snapshot is written with compare-and-set on the revision (the trigger appends the history row).
 * On a closed edition (withdrawn / superseded with resume policy "closed") the attempt is ended as-is and
 * the answer is 409 lesson_not_available, committed.
 */
export async function pilotTransition(tx: ContextTx, actor: Identity, childId: string, request: PilotTransitionRequestWire): Promise<PilotResult<PilotTransitionBody>> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const runNotFound = (): never => deny(404, "not_found", [{ field: "key", code: "run_not_found" }]);
  const attemptId = normalizeUuid(request.key) ?? runNotFound();
  const scope0 = await writeScope(tx, actor, cid);
  const locked = (await lockAttempt(tx, scope0, attemptId)) ?? runNotFound();
  // Fresh statements after the lock wait.
  const ws = await writeScope(tx, actor, cid, true);
  if (locked.enrollment_id !== ws.route.enrollmentId) deny(409, "enrollment_closed", [{ field: "key", code: "run_of_closed_enrollment" }]);

  const edition = (await editionsById(tx, [locked.edition_id])).get(locked.edition_id) ?? runNotFound();
  const lesson = playerLessonOf(edition);
  if (!lesson) throw new Error("a started pilot edition is no longer a valid descriptor");
  const current = snapshotOf(locked, lesson);
  const sha = await digestOf(tx, { op: "transition", key: request.key.toLowerCase(), revision: request.revision, sequence: request.sequence, transition: request.transition });

  // Optimistic retry of the very last mutation: same answer, nothing written.
  if (sha === locked.last_mutation_sha256 && request.sequence === current.sequence) {
    return { kind: "ok", status: 200, body: { outcome: { status: "applied", snapshot: current } }, replayed: true };
  }
  if (locked.state === "ended") deny(409, "lesson_not_available", [{ field: "key", code: "run_ended" }]);

  const outcome = applyPilotTransition(lesson, current, { ...request, key: current.key }, null);
  if (outcome.status !== "applied") return { kind: "ok", status: 200, body: { outcome: { status: "conflict", snapshot: current } } };

  const next = outcome.snapshot;
  const p = progressOf(locked);
  const complete = next.stage === "complete";
  // Not assessed (TEKA-V2-P07D): the skipped activity is recorded by key, never as a result.
  // (applyPilotTransition carries the stored list forward and appends the skipped activity's key.)
  const notAssessed = next.notAssessed ?? [];
  const summary = complete ? summaryDoc("completed", p.run, lesson.content, next.activityIndex, notAssessed.length) : null;
  const skip = next.transition === "skip" ? lesson.content.activities[current.activityIndex] : undefined;
  const upd = await savepoint(tx, async (sp) => {
    const u = await sp.execute<{ revision: number }>(sql`
      update teka_v2_pilot.lesson_attempt
         set revision = ${next.revision}, state = ${complete ? "completed" : "in_progress"}, cursor = ${next.activityIndex},
             progress = ${JSON.stringify(progressDoc(p.run, next, p.legacy))}::jsonb, summary = ${summary === null ? null : JSON.stringify(summary)}::jsonb,
             last_mutation_key = ${keyOf("t", next.revision, sha)}, last_mutation_sha256 = ${sha}, last_updated_by_user_id = ${ws.userId}::uuid
       where id = ${locked.id}::uuid and household_id = ${ws.householdId}::uuid and child_id = ${ws.childId}::uuid
         and revision = ${current.revision} and state = 'in_progress'
      returning revision`);
    // TEKA-V2-P07D.1 (0031): the not-assessed fact of a skip, outside progress (the 07-C shape), same transaction.
    if (skip && !p.legacy && u.rows.length === 1) {
      await sp.execute(sql`
        insert into teka_v2_pilot.attempt_not_assessed (attempt_id, household_id, child_id, activity_index, activity_key, sequence, revision, reason, recorded_by_user_id)
        values (${locked.id}::uuid, ${ws.householdId}::uuid, ${ws.childId}::uuid, ${current.activityIndex}, ${skip.key}, ${next.sequence}, ${next.revision}, 'audio_unavailable', ${ws.userId}::uuid)`);
    }
    return u;
  });
  if (upd.ok) {
    if (upd.value.rows.length !== 1 || upd.value.rows[0]!.revision !== next.revision) throw new Error("the pilot attempt compare-and-set did not hold under the row lock");
    return { kind: "ok", status: 200, body: { outcome: { status: "applied", snapshot: next } } };
  }
  if (upd.code === "23514" && upd.constraint === "teka_v2_pilot_edition_closed") {
    if (!(await endAsIs(tx, ws, locked, lesson.content))) throw new Error("a closed pilot attempt could not be ended as-is");
    return { kind: "refused", status: 409, code: "lesson_not_available", errors: [{ field: "key", code: "edition_closed" }] };
  }
  if (upd.code === "42501" || upd.code === "23503") return diagnose(tx, actor, cid);
  throw new Error(`pilot attempt update refused (${upd.code}${upd.constraint ? ` ${upd.constraint}` : ""})`);
}
