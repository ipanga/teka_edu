/**
 * TEKA-V2-P02-C4: the owner's V2 grade / calendar enrollment of an EXISTING V1 child (server-only;
 * docs/v2-phase02/ENROLLMENT.md).
 *
 * Only the V2 enrollment route imports this module, and only AFTER canUseV2Foundations() is true
 * (src/server/v2/feature.ts). It runs inside the ONE request-context transaction of withActor, as
 * teka_app: the row-level security of migration 0024 (sidecar policies: owner insert / update,
 * toggle family_enrollment_write, active grade, visible calendar version, non-archived child of
 * the same household) applies to every statement, and the explicit checks here are a second,
 * independent filter that turns each refusal into a precise answer.
 *
 * Scope: writes ONLY teka_v2.child_grade_enrollment. No V1 row is written or changed: not
 * child_profile (locked FOR NO KEY UPDATE, never updated; its version is unchanged), not
 * child_enrollment (the legacy PS / GS level and its closed history stay as they are), not any
 * learning, legal, idempotency or audit row. No lesson, assignment or other content is created:
 * the enrollment only POINTS at an existing published calendar profile version and grade.
 *
 * Order (every refusal is THROWN, so the request transaction rolls back and nothing is kept):
 *  1. the request's own context, live (revoked / expired session: 401, never a domain answer);
 *  2. V1 child:read on current facts (unknown, other-household, non-granted, revoked grant: the
 *     same 404), then child:enrollment_change (caregiver even with a read / record grant: 403;
 *     archived: 409 child_archived);
 *  3. V2 availability: the teka_v2 schema and tables readable by this role AND the migrator
 *     toggles published_read and family_enrollment_write both on; otherwise 404 not_found with the
 *     field code v2_enrollment_unavailable (no success is ever reported while the DB gate is off);
 *  4. the child row locked FOR NO KEY UPDATE (serialises concurrent V2 enrolments of the same
 *     child, and V1 archive / enrollment changes, which hold it FOR UPDATE), then step 1-2 again on
 *     fresh statements (archived or ownership lost while waiting);
 *  5. validation against the CURRENT catalog: an active registry grade; the calendar profile
 *     version (profileId, versionNo) in a PUBLISHED release, the newest published version of its
 *     profile, its academic year holding a published release pointer, its settings passing the V2
 *     calendar contract for the same academic year; academicYear equal to the calendar's; startDate
 *     inside the academic year;
 *  6. the child's open sidecar row (FOR UPDATE) and the deterministic decision:
 *       no replaceEnrollmentId: none open -> INSERT (201 created); the same entry already open ->
 *         200 unchanged (a retry; nothing written); another entry open -> 409 version_conflict;
 *       replaceEnrollmentId = the open entry: identical -> 422 same_level; otherwise close it
 *         (closed_at = clock_timestamp()) and INSERT the new one (201 replaced);
 *       replaceEnrollmentId = an entry closed no later than the open one was opened, the open one
 *         identical to the request -> 200 unchanged (a retry of a committed replacement);
 *       anything else -> 409 version_conflict (currentEnrollmentId = the open id, or null).
 * The partial unique index child_grade_enrollment_one_open_uq makes a second open entry
 * impossible whatever happens; a lost race on it (or a predecessor closed meanwhile) is re-decided
 * on current facts: identical -> 200 unchanged, otherwise 409.
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Identity } from "../../actor/actor";
import { decideChildAction } from "../../authz/policy";
import type { ContextTx } from "../../db/context";
import { problemBody, PRIVATE_HEADERS } from "../../http/problem";
import { normalizeUuid } from "../../services/ids";
import { authorizeRead, iso, pgError, requireLiveContext } from "../../services/learning";
import { canUseV2Release } from "../feature";
import { pilotClock } from "../release/clock";
import { v2CatalogReadable } from "./lookup";
import { calendarConfig } from "@/shared/contracts/v2/calendar";
import { academicYearId, isoCivilDate, recordVersion } from "@/shared/contracts/v2/common";
import { gradeCode } from "@/shared/contracts/v2/grades";
import type { FieldError, ProblemCode } from "@/shared/contracts/problem";

/** Version of the enrollment payload (POST /api/v2/foundation/children/{childId}/enrollment). */
export const V2_CHILD_ENROLLMENT_VERSION = 1;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Stable calendar profile id: the teka_v2.calendar_profile.id format of migration 0024. */
const PROFILE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/;

/** Strict request body (unknown keys: 422 unknown_field). Stable ids only: no database uuid of a calendar version. */
export const v2EnrollmentBody = z.strictObject({
  gradeCode,
  academicYear: academicYearId,
  calendar: z.strictObject({
    profileId: z.string().max(96).regex(PROFILE_ID_RE, { message: "invalid_calendar_profile" }),
    versionNo: recordVersion,
  }),
  startDate: isoCivilDate.nullable().optional(),
  /** The CURRENT open V2 enrollment id the owner explicitly replaces (absent: create only). */
  replaceEnrollmentId: z.string().max(36).regex(UUID_RE, { message: "invalid_id" }).optional(),
});
export type V2EnrollmentBody = z.output<typeof v2EnrollmentBody>;

export type V2EnrollmentView = {
  id: string;
  childId: string;
  gradeCode: string;
  academicYearId: string;
  calendar: { profileId: string; versionNo: number; releaseId: string };
  startDate: string | null;
  openedAt: string;
};

export type V2EnrollmentOutcome = "created" | "replaced" | "unchanged";

export type V2EnrollmentResult = {
  enrollment: "v2_child_enrollment";
  enrollmentVersion: typeof V2_CHILD_ENROLLMENT_VERSION;
  outcome: V2EnrollmentOutcome;
  /** 201 for created / replaced (something was written); 200 for unchanged (nothing was written). */
  status: 200 | 201;
  current: V2EnrollmentView;
  replacedEnrollmentId: string | null;
};

/* ------------------------------------------------------------------ refusals */

type RefusalStatus = 403 | 404 | 409 | 422;

/** A V2 enrollment refusal decided on current facts, thrown so that the request transaction rolls back. */
export class V2EnrollmentRefusal extends Error {
  constructor(
    readonly status: RefusalStatus,
    readonly code: ProblemCode,
    readonly errors: FieldError[] = [],
    /** 409 version_conflict only: the open V2 enrollment id now (null: none open). */
    readonly currentEnrollmentId?: string | null,
  ) {
    super(`v2 enrollment refused: ${code}`);
    this.name = "V2EnrollmentRefusal";
  }
}

function deny(status: RefusalStatus, code: ProblemCode, errors: FieldError[] = [], currentEnrollmentId?: string | null): never {
  throw new V2EnrollmentRefusal(status, code, errors, currentEnrollmentId);
}

/** The DB gate (schema / grants / toggles) is off: no success is claimed, nothing is written. */
function unavailable(): never {
  deny(404, "not_found", [{ field: "enrollment", code: "v2_enrollment_unavailable" }]);
}

/** The open entry is not the one the request expects (or none is open): nothing is overwritten. */
function conflict(currentEnrollmentId: string | null): never {
  deny(409, "version_conflict", [{ field: "replaceEnrollmentId", code: currentEnrollmentId ? "v2_enrollment_open" : "v2_enrollment_not_open" }], currentEnrollmentId);
}

/** Maps a thrown V2EnrollmentRefusal to its no-store problem response (null: not ours). */
export function v2EnrollmentAbort(e: unknown, requestId: string): Response | null {
  if (!(e instanceof V2EnrollmentRefusal)) return null;
  const body: Record<string, unknown> = { ...problemBody(e.status, e.code, { requestId, ...(e.errors.length > 0 ? { errors: e.errors } : {}) }) };
  if (e.currentEnrollmentId !== undefined) body.currentEnrollmentId = e.currentEnrollmentId;
  const headers = new Headers(PRIVATE_HEADERS);
  headers.set("Content-Type", "application/problem+json; charset=utf-8");
  headers.set("X-Request-Id", requestId);
  return new Response(JSON.stringify(body), { status: e.status, headers });
}

/* ------------------------------------------------------------------ authorisation */

/** Context first, then child:read (404 family), then the owner-only enrollment change (403 / 409). Returns the household. */
async function authorizeOwner(tx: ContextTx, actor: Identity, childId: string): Promise<string> {
  await requireLiveContext(tx);
  const f = await authorizeRead(tx, actor, childId);
  const d = decideChildAction("child:enrollment_change", f);
  if (!d.allow) {
    if (d.code === "child_archived") deny(409, "child_archived");
    if (d.code === "forbidden") deny(403, "forbidden");
    // Another denial here means the facts moved between two statements: diagnose afresh.
    await requireLiveContext(tx);
    deny(404, "not_found");
  }
  return f.householdId;
}

/** The child row, locked (owner UPDATE policy); null if not lockable now. */
async function lockChild(tx: ContextTx, householdId: string, childId: string): Promise<{ archived: boolean } | null> {
  const r = await tx.execute<{ archived: boolean }>(sql`
    select archived_at is not null as archived
      from public.child_profile
     where id = ${childId}::uuid and household_id = ${householdId}::uuid
       for no key update`);
  return r.rows[0] ?? null;
}

/* ------------------------------------------------------------------ availability + catalog */

/** Schema / grants readable AND both migrator toggles on (a missing schema reads as "off", never a 500). */
async function writesEnabled(tx: ContextTx): Promise<boolean> {
  if (!(await v2CatalogReadable(tx))) return false;
  const r = await tx.execute<{ published_read: boolean; family_enrollment_write: boolean }>(sql`
    select published_read, family_enrollment_write from teka_v2.runtime_toggle where id = 1`);
  const row = r.rows[0];
  return row?.published_read === true && row.family_enrollment_write === true;
}

type CalendarRow = {
  id: string;
  profile_id: string;
  version_no: number;
  release_id: string;
  academic_year_id: string;
  year_start: string;
  year_end: string;
  settings: unknown;
  newer_published: boolean;
};

/**
 * The calendar profile version (profileId, versionNo) if it belongs to a PUBLISHED release whose academic
 * year has a published release pointer. A draft or unknown version is the same "absent" (the runtime role
 * cannot even see a draft row; the explicit status predicate makes that independent of the toggles).
 */
async function publishedCalendar(tx: ContextTx, profileId: string, versionNo: number): Promise<CalendarRow | null> {
  const r = await tx.execute<CalendarRow>(sql`
    select v.id::text as id, v.profile_id, v.version_no, v.release_id, v.academic_year_id,
           v.year_start::text as year_start, v.year_end::text as year_end, v.settings,
           exists (select 1 from teka_v2.calendar_profile_version n
                     join teka_v2.curriculum_release nr on nr.id = n.release_id and nr.status = 'published'
                    where n.profile_id = v.profile_id and n.version_no > v.version_no) as newer_published
      from teka_v2.calendar_profile_version v
      join teka_v2.curriculum_release r on r.id = v.release_id and r.status = 'published'
      join teka_v2.published_release p on p.academic_year_id = v.academic_year_id
      join teka_v2.curriculum_release pr on pr.id = p.release_id and pr.academic_year_id = p.academic_year_id and pr.status = 'published'
     where v.profile_id = ${profileId} and v.version_no = ${versionNo}
     limit 1`);
  return r.rows[0] ?? null;
}

async function activeGrade(tx: ContextTx, code: string): Promise<boolean> {
  const r = await tx.execute<{ active: boolean }>(sql`select active from teka_v2.grade where code = ${code}`);
  return r.rows[0]?.active === true;
}

type Target = { gradeCode: string; calendar: CalendarRow; startDate: string | null };

/** Every catalog / date rule, in a fixed order (422 field errors; nothing is written yet). */
async function validateTarget(tx: ContextTx, input: V2EnrollmentBody): Promise<Target> {
  if (!(await activeGrade(tx, input.gradeCode))) deny(422, "validation_failed", [{ field: "gradeCode", code: "grade_unavailable" }]);
  const cal = await publishedCalendar(tx, input.calendar.profileId, input.calendar.versionNo);
  if (!cal) deny(422, "validation_failed", [{ field: "calendar", code: "calendar_unavailable" }]);
  if (cal.newer_published) deny(422, "validation_failed", [{ field: "calendar", code: "calendar_superseded" }]);
  const config = calendarConfig.safeParse(cal.settings);
  if (!config.success || config.data.academicYear !== cal.academic_year_id) deny(422, "validation_failed", [{ field: "calendar", code: "calendar_unavailable" }]);
  if (input.academicYear !== cal.academic_year_id) deny(422, "validation_failed", [{ field: "academicYear", code: "academic_year_mismatch" }]);
  const startDate = input.startDate ?? null;
  if (startDate !== null && (startDate < cal.year_start || startDate > cal.year_end)) deny(422, "date_outside_year", [{ field: "startDate", code: "date_outside_year" }]);
  return { gradeCode: input.gradeCode, calendar: cal, startDate };
}

/* ------------------------------------------------------------------ sidecar rows */

type OpenRow = { id: string; grade_code: string; calendar_profile_version_id: string; start_date: string | null; opened_at: string | Date };

const openCols = sql`id::text as id, grade_code, calendar_profile_version_id::text as calendar_profile_version_id, start_date::text as start_date, opened_at`;

/** The child's open V2 enrollment, locked (owner UPDATE policy). */
async function openEnrollment(tx: ContextTx, householdId: string, childId: string): Promise<OpenRow | null> {
  const r = await tx.execute<OpenRow>(sql`
    select ${openCols} from teka_v2.child_grade_enrollment
     where household_id = ${householdId}::uuid and child_id = ${childId}::uuid and closed_at is null
       for update`);
  if (r.rows.length > 1) throw new Error("more than one open V2 enrollment is visible");
  return r.rows[0] ?? null;
}

/** A closed entry of THIS child, closed no later than the open entry `openId` was opened (compared in SQL, microseconds). */
async function closedBefore(tx: ContextTx, householdId: string, childId: string, id: string, openId: string): Promise<boolean> {
  const r = await tx.execute<{ ok: boolean }>(sql`
    select true as ok from teka_v2.child_grade_enrollment c
     where c.id = ${id}::uuid and c.household_id = ${householdId}::uuid and c.child_id = ${childId}::uuid and c.closed_at is not null
       and c.closed_at <= (select o.opened_at from teka_v2.child_grade_enrollment o
                            where o.id = ${openId}::uuid and o.household_id = c.household_id and o.child_id = c.child_id and o.closed_at is null)`);
  return r.rows.length === 1;
}

function sameAs(open: OpenRow, t: Target): boolean {
  return open.grade_code === t.gradeCode && open.calendar_profile_version_id === t.calendar.id && (open.start_date ?? null) === t.startDate;
}

function view(childId: string, row: { id: string; opened_at: string | Date }, t: Target): V2EnrollmentView {
  return {
    id: row.id,
    childId,
    gradeCode: t.gradeCode,
    academicYearId: t.calendar.academic_year_id,
    calendar: { profileId: t.calendar.profile_id, versionNo: t.calendar.version_no, releaseId: t.calendar.release_id },
    startDate: t.startDate,
    openedAt: iso(row.opened_at),
  };
}

/**
 * Why a sidecar write did not happen, on CURRENT facts (fresh statements): context (401), child
 * decision (404 / 403 / 409 archived), DB gate off (404 unavailable), catalog moved (422). Never returns.
 */
async function diagnose(tx: ContextTx, actor: Identity, childId: string, input: V2EnrollmentBody): Promise<never> {
  await authorizeOwner(tx, actor, childId);
  if (!(await writesEnabled(tx))) unavailable();
  await validateTarget(tx, input);
  throw new Error("V2 enrollment write refused without a diagnosable cause");
}

/** One sidecar statement in a savepoint; SQL refusals become decided answers, anything else stays a 500. */
async function guarded<T, R>(
  tx: ContextTx,
  actor: Identity,
  childId: string,
  input: V2EnrollmentBody,
  write: (sp: ContextTx) => Promise<T>,
  onRace: () => Promise<R>,
): Promise<T | R> {
  try {
    return await tx.transaction(async (sp) => write(sp as ContextTx));
  } catch (e) {
    const pg = pgError(e);
    if (!pg) throw e;
    if (pg.code === "42501") return diagnose(tx, actor, childId, input);
    // Lost race on the one-open index, or a predecessor closed meanwhile (lifecycle guard): re-decided.
    if ((pg.code === "23505" && pg.constraint === "child_grade_enrollment_one_open_uq") || (pg.code === "23514" && pg.constraint === "child_grade_enrollment_lifecycle")) {
      return onRace();
    }
    // The child (cascade) or a catalog row vanished: the current facts answer.
    if (pg.code === "23503") return diagnose(tx, actor, childId, input);
    throw e;
  }
}

async function insertOpen(sp: ContextTx, householdId: string, childId: string, t: Target, userId: string): Promise<{ id: string; opened_at: string | Date }> {
  // Raw SQL on purpose: teka_app holds INSERT on these nine columns only (id / opened_at / closed_at are server defaults).
  const r = await sp.execute<{ id: string; opened_at: string | Date }>(sql`
    insert into teka_v2.child_grade_enrollment
           (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, start_date, created_by_user_id)
    values (${householdId}::uuid, ${childId}::uuid, ${t.gradeCode}, ${t.calendar.id}::uuid, ${t.calendar.academic_year_id},
            ${t.calendar.year_start}::date, ${t.calendar.year_end}::date, ${t.startDate}::date, ${userId}::uuid)
    returning id::text as id, opened_at`);
  const row = r.rows.length === 1 ? r.rows[0] : undefined;
  if (!row) throw new Error("the V2 enrollment insert did not write exactly one row");
  return row;
}

async function closeOpen(sp: ContextTx, householdId: string, childId: string, id: string): Promise<number> {
  const r = await sp.execute(sql`
    update teka_v2.child_grade_enrollment set closed_at = clock_timestamp()
     where id = ${id}::uuid and household_id = ${householdId}::uuid and child_id = ${childId}::uuid and closed_at is null
    returning id`);
  return r.rows.length;
}

/** A lost race resolved as an identical, already open entry (carried out of `guarded` as a value, never thrown). */
class Raced {
  constructor(readonly result: V2EnrollmentResult) {}
}

async function raced(decide: () => Promise<V2EnrollmentResult>): Promise<Raced> {
  return new Raced(await decide());
}

/* ------------------------------------------------------------------ entry point */

/**
 * POST /api/v2/foundation/children/{childId}/enrollment for the actor of the request context.
 * Throws V2EnrollmentRefusal (403 / 404 / 409 / 422) or LearningRefusal (401 / 404 / 409 from the reused V1 decision).
 */
export async function enrollChild(tx: ContextTx, actor: Identity, childId: string, input: V2EnrollmentBody): Promise<V2EnrollmentResult> {
  const cid = normalizeUuid(childId) ?? deny(404, "not_found");
  const replaceId = input.replaceEnrollmentId === undefined ? null : (normalizeUuid(input.replaceEnrollmentId) ?? deny(422, "validation_failed", [{ field: "replaceEnrollmentId", code: "invalid_id" }]));

  const firstHid = await authorizeOwner(tx, actor, cid);
  if (!(await writesEnabled(tx))) unavailable();
  // TEKA-V2-P05B: canonical requests need a current household invitation (migration 0026 enforces it too).
  if (canUseV2Release() && !(await pilotClock(tx, firstHid, process.env, Date.now(), true))) unavailable();

  const locked = await lockChild(tx, firstHid, cid);
  if (!locked) return diagnose(tx, actor, cid, input);
  // Fresh statements after the wait: archived / ownership / context changed meanwhile.
  const hid = await authorizeOwner(tx, actor, cid);
  if (hid !== firstHid) throw new Error("a child never changes household");
  if (locked.archived) deny(409, "child_archived");

  const target = await validateTarget(tx, input);
  const ok = (outcome: V2EnrollmentOutcome, row: { id: string; opened_at: string | Date }, replaced: string | null): V2EnrollmentResult => ({
    enrollment: "v2_child_enrollment",
    enrollmentVersion: V2_CHILD_ENROLLMENT_VERSION,
    outcome,
    status: outcome === "unchanged" ? 200 : 201,
    current: view(cid, row, target),
    replacedEnrollmentId: replaced,
  });

  /**
   * Re-decided after a lost race BEFORE this request wrote anything: an identical open entry is the answer
   * (a retry; nothing of this request is kept), anything else a 409. Returns the answer, or throws the 409.
   */
  const reDecide = async (): Promise<V2EnrollmentResult> => {
    const now = await openEnrollment(tx, hid, cid);
    if (now && sameAs(now, target)) return ok("unchanged", now, replaceId);
    return conflict(now?.id ?? null);
  };
  /** After this request already closed the predecessor: never a success, the whole request rolls back (409). */
  const rollBack = async (): Promise<never> => conflict((await openEnrollment(tx, hid, cid))?.id ?? null);

  const open = await openEnrollment(tx, hid, cid);

  if (replaceId === null) {
    if (open) return sameAs(open, target) ? ok("unchanged", open, null) : conflict(open.id);
    const row = await guarded(tx, actor, cid, input, (sp) => insertOpen(sp, hid, cid, target, actor.userId), () => raced(reDecide));
    return row instanceof Raced ? row.result : ok("created", row, null);
  }

  if (open && open.id === replaceId) {
    if (sameAs(open, target)) deny(422, "same_level", [{ field: "replaceEnrollmentId", code: "same_enrollment" }]);
    const closed = await guarded(tx, actor, cid, input, (sp) => closeOpen(sp, hid, cid, open.id), () => raced(reDecide));
    if (closed instanceof Raced) return closed.result;
    if (closed !== 1) return reDecide();
    const row = await guarded(tx, actor, cid, input, (sp) => insertOpen(sp, hid, cid, target, actor.userId), rollBack);
    return ok("replaced", row, open.id);
  }

  // A retry of a replacement that already committed: the request's entry is open and the named one was its predecessor.
  if (open && sameAs(open, target) && (await closedBefore(tx, hid, cid, replaceId, open.id))) return ok("unchanged", open, replaceId);
  return conflict(open?.id ?? null);
}
