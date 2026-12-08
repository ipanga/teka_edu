/**
 * Learning sessions, day bindings and activity events (Phase 3C.2; contract:
 * docs/phase3c/LEARNING_CONTRACT_REVIEW.md §4-§6, ADMIN_API_CONTRACTS.md §5).
 *
 * Every DATED write (start, event, pause, resume, complete) runs in the ONE request-context
 * transaction, in this order:
 *  1. transaction-scoped advisory lock "teka.idem.v1:<actor>:<operation>:<resource>:<key>"
 *     (serialises the same adult's same request; it decides nothing);
 *  2. after that wait, the request's own context FIRST (revoked: 401, never a domain answer),
 *     then authorisation on CURRENT facts (child:record: active household, membership, unrevoked
 *     'record' grant for a caregiver, child not archived), then the locks, in the order of
 *     src/server/services/members.ts (caregiver: own membership FOR SHARE, then own grant
 *     FOR SHARE, so a concurrent removal/revocation is waited for), then the child row FOR
 *     SHARE through teka_learning_lock_child() (owner archive / enrollment change hold it
 *     FOR UPDATE), then the facts are RE-READ on a fresh statement and re-decided (R1);
 *  3. only then the stored-replay check (read-only: an expired record is neither returned
 *     nor deleted here; a stored START also requires its session's ORIGINAL enrollment to be
 *     still open) and, for a session, the session row FOR UPDATE, after which context and
 *     facts are re-checked again before anything is compared or answered;
 *  4. validation of the dates and versions, and for activity_done the SEMANTIC slot check
 *     BEFORE any binding: same slot + same date + same source (the source PINNED on the
 *     existing event, not the current publication) = 200 replay with ZERO mutation (even on a
 *     closed session); another date or source = 409, nothing written. Only a NEW catch-up
 *     resolves the current publication of its source;
 *  5. the day binding (INSERT ... ON CONFLICT DO NOTHING, re-read: another session's day is
 *     409 day_already_bound), the event, the session update (version + 1), the success
 *     audit (ids only) and, last, the idempotency record (expired record of exactly this
 *     scope replaced).
 * Every refusal is a LearningRefusal THROWN out of the transaction: nothing of the request
 * (session, binding, event, version, idempotency record, audit) is ever kept. Learning
 * refusals are not audited (Root Q6). PostgreSQL re-checks the same rules (migration 0012
 * triggers, policies, keys); a database refusal is mapped to the same answer.
 *
 * Reads (today, calendar, lesson, sessions, session detail) authorise child:read on current
 * facts and never write.
 */
import { sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import { decideChildAction, type ChildAction, type ChildFacts } from "../authz/policy";
import { contextUser, type ContextTx } from "../db/context";
import { encodeCursor, MICROS_FORMAT, type Cursor } from "../learning/cursor";
import { recordAudit } from "./audit";
import { findLiveRecord, fingerprint, storeRecordReplacingExpired, type Scope } from "./idempotency";
import { normalizeUuid } from "./ids";
import type {
  CalendarDayView,
  CalendarFacet,
  CalendarView,
  CompleteSessionBody,
  ContentOrigin,
  EventRecorded,
  LessonIllustration,
  LessonView,
  RecordEventBody,
  ResumeSessionBody,
  SessionClosed,
  SessionDetail,
  SessionEventView,
  SessionList,
  SessionResumed,
  SessionStarted,
  SessionStatus,
  SessionSummary,
  StartSessionBody,
  TodayView,
} from "@/shared/contracts/learning";
import { SESSION_PAGE_MAX } from "@/shared/contracts/learning";
import { isLearningDay } from "@/shared/contracts/learning-dates";
import type { ProblemCode } from "@/shared/contracts/problem";
import { isRehearsalTitle } from "@/shared/contracts/provenance";
import { childV2Class, v1LevelSuperseded, type V2Grade } from "./child-class";

export const OP_START = "learning.session.start";
export const OP_EVENT = "learning.session.event";
export const OP_RESUME = "learning.session.resume";
export const OP_COMPLETE = "learning.session.complete";

export type RefusalStatus = 401 | 403 | 404 | 409 | 422;
type RefusalExtra = { existingSessionId?: string; existingEventId?: string; currentVersion?: number };

/** A refusal decided on current facts, thrown so that the request transaction rolls back. */
export class LearningRefusal extends Error {
  constructor(
    readonly status: RefusalStatus,
    readonly code: ProblemCode,
    readonly extra: RefusalExtra = {},
  ) {
    super(`learning request refused: ${code}`);
    this.name = "LearningRefusal";
  }
}

export function refuse(status: RefusalStatus, code: ProblemCode, extra?: RefusalExtra): never {
  throw new LearningRefusal(status, code, extra);
}

export type LearningResult<T> = { kind: "ok"; status: 200 | 201; body: T } | { kind: "replayed"; status: number; body: unknown };

/* --------------------------------------------------------------------------- clock */
const FIXED_CLOCK_ENVS = new Set(["test", "ci"]);

/**
 * The business date (Africa/Kinshasa) from PostgreSQL. A fixed test date exists only in a
 * strictly disposable database (migration 0012) AND is accepted only when TEKA_ENV is test
 * or ci: a fixed clock seen anywhere else stops the request (500), it is never used.
 */
export async function learningToday(tx: ContextTx): Promise<string> {
  const r = await tx.execute<{ today: string; fixed: boolean }>(sql`select public.teka_learning_today()::text as today, public.teka_learning_clock_is_fixed() as fixed`);
  const row = r.rows[0]!;
  if (row.fixed && !FIXED_CLOCK_ENVS.has(process.env.TEKA_ENV ?? "")) throw new Error("a fixed learning clock is refused outside TEKA_ENV test/ci");
  return row.today;
}

/** RFC 3339 UTC from a driver value ("2026-10-27 13:35:34.123456+00" text or a Date). */
export function iso(v: string | Date): string {
  if (v instanceof Date) return v.toISOString();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d+))?([+-]\d{2})(?::?(\d{2}))?$/.exec(v);
  const d = m ? new Date(`${m[1]}T${m[2]}.${(m[3] ?? "0").padEnd(3, "0").slice(0, 3)}${m[4]}:${m[5] ?? "00"}`) : new Date(Number.NaN);
  if (Number.isNaN(d.getTime())) throw new Error("unexpected timestamp format from the database");
  return d.toISOString();
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* --------------------------------------------------------------------------- facts */
export type Enrollment = { id: string; level: "PS" | "GS"; academicYearId: string; yearStart: string; yearEnd: string; lowerBound: string };
export type Facts = ChildFacts & {
  childId: string;
  householdId: string | null;
  archived: boolean;
  membershipId: string | null;
  grantId: string | null;
  enrollment: Enrollment | null;
  /** TEKA-V2-P07B1 (TD-1): the child's open V2 class (canonical when present), null when none is readable. */
  v2Class: V2Grade | null;
};

/** The child, the adult's own active membership of its ACTIVE household and unrevoked grant, and the open enrollment. */
async function loadFacts(tx: ContextTx, actor: Identity, childId: string): Promise<Facts> {
  const r = await tx.execute<{ household_id: string; archived: boolean; membership_id: string | null; role: "owner" | "caregiver" | null; grant_id: string | null; permission: "read" | "record" | null }>(sql`
    select c.household_id::text as household_id, c.archived_at is not null as archived, m.id::text as membership_id, m.role, g.id::text as grant_id, g.permission
      from child_profile c
      left join household h on h.id = c.household_id and h.status = 'active'
      left join household_membership m on m.household_id = h.id and m.user_id = ${actor.userId}::uuid and m.status = 'active'
      left join child_grant g on g.child_id = c.id and g.membership_id = m.id and g.revoked_at is null
     where c.id = ${childId}::uuid
     limit 1`);
  const row = r.rows[0];
  if (!row) return { child: null, membership: null, grant: null, childId, householdId: null, archived: false, membershipId: null, grantId: null, enrollment: null, v2Class: null };
  const facts: Facts = {
    child: { householdId: row.household_id, archived: row.archived },
    membership: row.membership_id && row.role ? { role: row.role } : null,
    grant: row.role === "caregiver" && row.permission ? { permission: row.permission } : null,
    childId,
    householdId: row.household_id,
    archived: row.archived,
    membershipId: row.membership_id,
    grantId: row.role === "caregiver" ? row.grant_id : null,
    enrollment: null,
    v2Class: null,
  };
  if (facts.membership) {
    const e = await tx.execute<{ id: string; level: "PS" | "GS"; academic_year_id: string; year_start: string; year_end: string; lower_bound: string }>(sql`
      select id::text as id, level, academic_year_id, year_start::text as year_start, year_end::text as year_end,
             greatest((opened_at at time zone 'Africa/Kinshasa')::date, year_start)::text as lower_bound
        from child_enrollment
       where child_id = ${childId}::uuid and household_id = ${row.household_id}::uuid and closed_at is null`);
    const x = e.rows[0];
    if (x) facts.enrollment = { id: x.id, level: x.level, academicYearId: x.academic_year_id, yearStart: x.year_start, yearEnd: x.year_end, lowerBound: x.lower_bound };
    // TEKA-V2-P07B1 (TD-1): a child whose open V2 class differs from its V1 level (a V2 Moyenne Section child holds a V1
    // placeholder « PS »; a class changed in V2 leaves the V1 row as it was) has no usable V1 enrollment: V1 never serves
    // the lessons of the wrong class, whether or not V2 is on (fallback / rollback). The screens say why (child-class.ts).
    const v2 = await childV2Class(tx, row.household_id, childId);
    facts.v2Class = v2?.grade ?? null;
    if (facts.enrollment && v1LevelSuperseded(v2, facts.enrollment.level)) facts.enrollment = null;
  }
  return facts;
}

function decideOrThrow(action: ChildAction, f: Facts): void {
  const d = decideChildAction(action, f);
  if (d.allow) return;
  if (d.code === "child_archived") refuse(409, "child_archived");
  if (d.code === "forbidden") refuse(403, "forbidden");
  if (d.code === "unauthenticated") refuse(401, "unauthenticated");
  refuse(404, "not_found");
}

/** The request's own authentication session, live on a fresh statement; else 401 (R1). */
export async function requireLiveContext(tx: ContextTx): Promise<void> {
  if (!(await contextUser(tx))) refuse(401, "unauthenticated");
}

/** Why a write did not happen, on current facts (context first). Never returns. */
export async function diagnose(tx: ContextTx, actor: Identity, childId: string): Promise<never> {
  await requireLiveContext(tx);
  decideOrThrow("child:record", await loadFacts(tx, actor, childId));
  throw new Error("learning write refused without a diagnosable cause");
}

export type Authorized = Facts & { householdId: string };

/** child:record decided on facts read NOW, context first: a revoked request is 401, never a domain answer. */
export async function recordFactsNow(tx: ContextTx, actor: Identity, childId: string): Promise<Authorized> {
  await requireLiveContext(tx);
  const f = await loadFacts(tx, actor, childId);
  if (!decideChildAction("child:record", f).allow) {
    // A context revoked between the two statements also reads as "no membership": 401 first.
    await requireLiveContext(tx);
    decideOrThrow("child:record", f);
  }
  return f as Authorized;
}

export async function authorizeRead(tx: ContextTx, actor: Identity, childId: string): Promise<Authorized> {
  const f = await loadFacts(tx, actor, childId);
  decideOrThrow("child:read", f);
  return f as Authorized;
}

/**
 * child:record on current facts, the locks (membership -> grant -> child), then the facts
 * re-read and re-decided AFTER any wait. Returns the fresh facts.
 */
export async function authorizeRecord(tx: ContextTx, actor: Identity, childId: string): Promise<Authorized> {
  const first = await recordFactsNow(tx, actor, childId);
  const hid = first.householdId;
  if (first.membership?.role === "caregiver") {
    // Same order as a removal/revocation (members.ts): membership, then grant. A concurrent
    // revocation is waited for; the re-evaluated WHERE then drops the row.
    const m = await tx.execute(sql`select 1 from household_membership where id = ${first.membershipId}::uuid and user_id = ${actor.userId}::uuid and status = 'active' for share`);
    if (m.rows.length !== 1) await diagnose(tx, actor, childId);
    const g = await tx.execute(sql`select 1 from child_grant where id = ${first.grantId}::uuid and child_id = ${childId}::uuid and revoked_at is null and permission = 'record' for share`);
    if (g.rows.length !== 1) await diagnose(tx, actor, childId);
  }
  const lock = await tx.execute<{ state: string | null }>(sql`select public.teka_learning_lock_child(${hid}::uuid, ${childId}::uuid) as state`);
  // Fresh statements after every wait (R1): context, then the same decision as a new request.
  const fresh = await recordFactsNow(tx, actor, childId);
  const state = lock.rows[0]?.state ?? null;
  if (state === null) await diagnose(tx, actor, childId);
  if (state === "archived") refuse(409, "child_archived");
  return fresh;
}

/* --------------------------------------------------------------------- SQL plumbing */
type PgError = { code?: string; constraint?: string };
export function pgError(e: unknown): PgError | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const c = cur as PgError;
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) return c;
  }
  return null;
}

const CONSTRAINT_REFUSALS: Record<string, [RefusalStatus, ProblemCode]> = {
  learning_household_active: [404, "not_found"],
  learning_child_active: [409, "child_archived"],
  learning_enrollment_open: [409, "enrollment_closed"],
  learning_actual_date_window: [422, "actual_date_out_of_window"],
  learning_session_open: [409, "session_closed"],
  learning_session_lesson_available: [409, "lesson_not_available"],
  learning_event_skip_optional: [422, "activity_not_optional"],
  learning_event_catch_up_policy: [422, "catch_up_invalid"],
  activity_event_one_catch_up_per_day_uq: [409, "catch_up_already_used"],
};

/**
 * Runs one write in a savepoint. A database refusal of a known rule is answered like the
 * service check it backs; a policy refusal (42501) is diagnosed on current facts; anything
 * else stays an error (500). `onUnique` handles a lost race on a unique key.
 */
async function guarded<T>(tx: ContextTx, actor: Identity, childId: string, write: (sp: ContextTx) => Promise<T>, onUnique?: (constraint: string) => Promise<never>): Promise<T> {
  try {
    return await tx.transaction(async (sp) => write(sp as ContextTx));
  } catch (e) {
    const pg = pgError(e);
    if (!pg) throw e;
    const mapped = pg.constraint ? CONSTRAINT_REFUSALS[pg.constraint] : undefined;
    if (mapped) refuse(mapped[0], mapped[1]);
    if (pg.code === "23505" && pg.constraint && onUnique) return onUnique(pg.constraint);
    if (pg.code === "42501") await diagnose(tx, actor, childId);
    throw e;
  }
}

export function rowCount(r: unknown): number {
  return (r as { rowCount?: number | null }).rowCount ?? 0;
}

export async function idempotencyLock(tx: ContextTx, actor: Identity, operation: string, resource: string, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`teka.idem.v1:${actor.userId}:${operation}:${resource}:${key}`}, 0))`);
}

export async function storedReplay(tx: ContextTx, scope: Scope, fp: string): Promise<LearningResult<never> | null> {
  const stored = await findLiveRecord(tx, scope);
  if (!stored) return null;
  if (stored.fingerprint !== fp) refuse(409, "idempotency_key_reused");
  return { kind: "replayed", status: stored.response.status, body: stored.response.body };
}

function checkWindow(actualDate: string, today: string, enr: Enrollment, notBefore?: string): void {
  const lower = [addDays(today, -14), enr.lowerBound, notBefore ?? enr.lowerBound].sort().at(-1)!;
  const upper = today < enr.yearEnd ? today : enr.yearEnd;
  if (actualDate < lower || actualDate > upper) refuse(422, "actual_date_out_of_window");
}

type CurrentLesson = { id: string; activityCount: number; contentOrigin: ContentOrigin; title: string };

/** The CURRENT valid publication of (level, date) for NEW starts and catch-up sources. */
async function currentLesson(tx: ContextTx, year: string, level: string, date: string): Promise<CurrentLesson | null> {
  const r = await tx.execute<{ id: string; activity_count: number; content_origin: ContentOrigin; title: string }>(sql`
    select l.id::text as id, l.activity_count, l.content_origin, l.content->>'title' as title
      from lesson_revision l
     where l.id = public.teka_current_lesson(${year}, ${level}, ${date}::date)`);
  const x = r.rows[0];
  return x ? { id: x.id, activityCount: x.activity_count, contentOrigin: x.content_origin, title: x.title } : null;
}

async function bindingOf(tx: ContextTx, childId: string, day: string): Promise<string | null> {
  const r = await tx.execute<{ session_id: string }>(sql`select session_id::text as session_id from session_day_binding where child_id = ${childId}::uuid and actual_local_date = ${day}::date`);
  return r.rows[0]?.session_id ?? null;
}

/** Binds (child, day) to this session (no-op if already its own); another session's day: 409. */
async function bindDay(tx: ContextTx, actor: Identity, s: { id: string; childId: string; householdId: string }, day: string): Promise<boolean> {
  const owner = await bindingOf(tx, s.childId, day);
  if (owner === s.id) return false;
  if (owner) refuse(409, "day_already_bound", { existingSessionId: owner });
  await guarded(tx, actor, s.childId, (sp) =>
    sp.execute(sql`insert into session_day_binding (child_id, actual_local_date, session_id, household_id)
                   values (${s.childId}::uuid, ${day}::date, ${s.id}::uuid, ${s.householdId}::uuid)
                   on conflict (child_id, actual_local_date) do nothing`),
  );
  // Re-read on a new statement: a concurrent start may have taken the day meanwhile.
  const now = await bindingOf(tx, s.childId, day);
  if (now !== s.id) {
    if (now) refuse(409, "day_already_bound", { existingSessionId: now });
    await diagnose(tx, actor, s.childId);
  }
  return true;
}

type EventInsert = {
  session: SessionRow;
  kind: SessionEventView["kind"];
  activityIndex: number | null;
  source: { lessonRevisionId: string; activityIndex: number } | null;
  actualDate: string;
  key: string;
};

/** Inserts one event; its id is issued by the database (C3-R41: no runtime INSERT on "id"). */
async function insertEvent(tx: ContextTx, actor: Identity, e: EventInsert, onUnique?: (constraint: string) => Promise<never>): Promise<string> {
  const r = await guarded(
    tx,
    actor,
    e.session.childId,
    (sp) =>
      sp.execute<{ id: string }>(sql`insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, activity_index,
                                                 source_lesson_revision_id, source_activity_index, actual_local_date, recorded_by_user_id, idempotency_key)
                     values (${e.session.householdId}::uuid, ${e.session.childId}::uuid, ${e.session.id}::uuid, ${e.session.lessonRevisionId}::uuid,
                             ${e.kind}, ${e.activityIndex}, ${e.source?.lessonRevisionId ?? null}::uuid, ${e.source?.activityIndex ?? null},
                             ${e.actualDate}::date, ${actor.userId}::uuid, ${e.key}::uuid)
                     returning id::text as id`),
    onUnique,
  );
  if (r.rows.length !== 1) await diagnose(tx, actor, e.session.childId);
  return r.rows[0]!.id;
}

/** Version + 1 (and the given state), exactly one row, or the diagnosed refusal. */
async function bumpSession(
  tx: ContextTx,
  actor: Identity,
  s: SessionRow,
  set: { status?: SessionStatus; closedOn?: string; minutes?: number | null },
): Promise<{ version: number; status: SessionStatus }> {
  const status = set.status ?? s.status;
  const r = await guarded(tx, actor, s.childId, (sp) =>
    sp.execute<{ version: number; status: SessionStatus }>(sql`
      update learning_session
         set version = version + 1, status = ${status},
             closed_local_date = ${set.closedOn ?? null}::date, self_reported_minutes = ${set.minutes ?? null}
       where id = ${s.id}::uuid and child_id = ${s.childId}::uuid and household_id = ${s.householdId}::uuid and version = ${s.version}
       returning version, status`),
  );
  if (r.rows.length !== 1) await diagnose(tx, actor, s.childId);
  return { version: r.rows[0]!.version, status: r.rows[0]!.status };
}

async function audit(tx: ContextTx, actor: Identity, action: string, s: { id: string; childId: string; householdId: string }, requestId: string, extra: Record<string, string | number | null> = {}): Promise<void> {
  await guarded(tx, actor, s.childId, (sp) =>
    recordAudit(sp, {
      actorType: "adult",
      actorUserId: actor.userId,
      action,
      outcome: "success",
      targetType: "learning_session",
      targetId: s.id,
      requestId,
      metadata: { householdId: s.householdId, childId: s.childId, ...extra },
    }),
  );
}

async function store(tx: ContextTx, actor: Identity, childId: string, scope: Scope, fp: string, status: number, body: unknown): Promise<void> {
  // Last write of the request: a context revoked meanwhile refuses it (and so everything).
  const n = await guarded(tx, actor, childId, (sp) => storeRecordReplacingExpired(sp, scope, fp, { status, body }));
  if (n !== 1) await diagnose(tx, actor, childId);
}

/* ------------------------------------------------------------------------- session */
type SessionRow = {
  id: string;
  householdId: string;
  childId: string;
  enrollmentId: string;
  level: "PS" | "GS";
  academicYearId: string;
  lessonRevisionId: string;
  plannedDate: string;
  startedOn: string;
  status: SessionStatus;
  version: number;
  activityCount: number;
};

async function readSession(tx: ContextTx, sessionId: string, forUpdate: boolean): Promise<SessionRow | null> {
  const lock = forUpdate ? sql` for update` : sql``;
  const r = await tx.execute<{
    id: string;
    household_id: string;
    child_id: string;
    enrollment_id: string;
    level: "PS" | "GS";
    academic_year_id: string;
    lesson_revision_id: string;
    planned_date: string;
    started_on: string;
    status: SessionStatus;
    version: number;
    activity_count: number;
  }>(sql`
    select id::text as id, household_id::text as household_id, child_id::text as child_id, enrollment_id::text as enrollment_id, level, academic_year_id,
           planned_lesson_revision_id::text as lesson_revision_id, planned_date::text as planned_date, started_on::text as started_on, status, version, activity_count
      from learning_session where id = ${sessionId}::uuid${lock}`);
  const x = r.rows[0];
  if (!x) return null;
  return {
    id: x.id,
    householdId: x.household_id,
    childId: x.child_id,
    enrollmentId: x.enrollment_id,
    level: x.level,
    academicYearId: x.academic_year_id,
    lessonRevisionId: x.lesson_revision_id,
    plannedDate: x.planned_date,
    startedOn: x.started_on,
    status: x.status,
    version: x.version,
    activityCount: x.activity_count,
  };
}

const isClosed = (s: SessionStatus) => s === "completed" || s === "ended_partial";

/**
 * Session-scoped writes: after the advisory wait the request's own context first (401), the
 * session (readable at all? else 404), child:record with the locks and the fresh re-check,
 * the session's enrollment still open, the stored replay, then the session row FOR UPDATE and,
 * after that wait too, context and facts again BEFORE any version check, semantic replay or
 * result: a request revoked while it waited answers 401 and nothing private.
 */
async function sessionWrite(
  tx: ContextTx,
  actor: Identity,
  sessionId: string,
  operation: string,
  key: string,
  body: unknown,
): Promise<{ replay: LearningResult<never> } | { replay: null; s: SessionRow; f: Authorized & { enrollment: Enrollment }; scope: Scope; fp: string }> {
  const sid = normalizeUuid(sessionId) ?? refuse(404, "not_found");
  await idempotencyLock(tx, actor, operation, sid, key);
  await requireLiveContext(tx);
  const seen = await readSession(tx, sid, false);
  if (!seen) {
    await requireLiveContext(tx);
    refuse(404, "not_found");
  }
  const f = await authorizeRecord(tx, actor, seen.childId);
  if (f.householdId !== seen.householdId) refuse(404, "not_found");
  if (!f.enrollment || f.enrollment.id !== seen.enrollmentId) refuse(409, "enrollment_closed");
  const scope: Scope = { actorUserId: actor.userId, householdId: f.householdId, operation, resourceKey: sid, key };
  const fp = fingerprint(operation, body);
  const replay = await storedReplay(tx, scope, fp);
  if (replay) return { replay };
  const s = (await readSession(tx, sid, true)) ?? (await diagnose(tx, actor, seen.childId));
  // After the session-row wait: the same checks on fresh statements (the child, membership
  // and grant locks are still held, the authentication session is deliberately not locked).
  const now = await recordFactsNow(tx, actor, s.childId);
  if (now.householdId !== s.householdId) refuse(404, "not_found");
  if (!now.enrollment || now.enrollment.id !== s.enrollmentId) refuse(409, "enrollment_closed");
  return { replay: null, s, f: now as Authorized & { enrollment: Enrollment }, scope, fp };
}

/**
 * A stored START is answered only while its session belongs to this child and household and
 * its ORIGINAL enrollment is still the child's open one: the same rule as the session-scoped
 * writes. Another open enrollment (e.g. after a PS -> GS change) does not qualify; the
 * publication is not re-checked (the session stays pinned to its revision). Read-only.
 */
async function storedStartStillOpen(tx: ContextTx, f: Authorized, childId: string, body: unknown): Promise<void> {
  const sid = (body as { sessionId?: unknown } | null)?.sessionId;
  const s = typeof sid === "string" ? await readSession(tx, sid, false) : null;
  if (!s || s.childId !== childId || s.householdId !== f.householdId) refuse(404, "not_found");
  if (!f.enrollment || f.enrollment.id !== s.enrollmentId) refuse(409, "enrollment_closed");
}

/* -------------------------------------------------------------------------- writes */
export async function startSession(tx: ContextTx, actor: Identity, childId: string, input: StartSessionBody, key: string, requestId: string): Promise<LearningResult<SessionStarted>> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  await idempotencyLock(tx, actor, OP_START, cid, key);
  const f = await authorizeRecord(tx, actor, cid);
  const scope: Scope = { actorUserId: actor.userId, householdId: f.householdId, operation: OP_START, resourceKey: cid, key };
  const fp = fingerprint(OP_START, input);
  const replay = await storedReplay(tx, scope, fp);
  if (replay) {
    await storedStartStillOpen(tx, f, cid, replay.body);
    return replay;
  }
  const enr = f.enrollment ?? refuse(409, "enrollment_closed");
  const today = await learningToday(tx);
  checkWindow(input.actualDate, today, enr);
  // Today's lesson or ONE earlier available lesson (LATE_START §2 rule 4), of the child's level.
  if (input.plannedLesson.level !== enr.level || input.plannedLesson.date > input.actualDate) refuse(409, "lesson_not_available");
  const lesson = (await currentLesson(tx, enr.academicYearId, enr.level, input.plannedLesson.date)) ?? refuse(409, "lesson_not_available");
  const owner = await bindingOf(tx, cid, input.actualDate);
  if (owner) refuse(409, "day_already_bound", { existingSessionId: owner });

  // The session id is issued by the database (C3-R41: no runtime INSERT on "id").
  const ins = await guarded(tx, actor, cid, (sp) =>
    sp.execute<{ id: string }>(sql`insert into learning_session (household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date,
                                                 content_origin, started_on, activity_count, created_by_user_id)
                   values (${f.householdId}::uuid, ${cid}::uuid, ${enr.id}::uuid, ${enr.level}, ${enr.academicYearId}, ${lesson.id}::uuid,
                           ${input.plannedLesson.date}::date, ${lesson.contentOrigin}, ${input.actualDate}::date, ${lesson.activityCount}, ${actor.userId}::uuid)
                   returning id::text as id`),
  );
  if (ins.rows.length !== 1) await diagnose(tx, actor, cid);
  const sid = ins.rows[0]!.id;
  const s = { id: sid, childId: cid, householdId: f.householdId };
  await bindDay(tx, actor, s, input.actualDate);
  const row = (await readSession(tx, sid, false)) ?? (await diagnose(tx, actor, cid));
  await insertEvent(tx, actor, { session: row, kind: "session_started", activityIndex: null, source: null, actualDate: input.actualDate, key });
  const used = await tx.execute<{ u: string | null }>(sql`select used_instead_of_date::text as u from learning_session where id = ${sid}::uuid`);
  const body: SessionStarted = {
    sessionId: sid,
    childId: cid,
    status: "in_progress",
    version: 1,
    plannedLesson: { level: enr.level, date: input.plannedLesson.date },
    startedOn: input.actualDate,
    usedInsteadOf: used.rows[0]?.u ?? null,
    contentOrigin: lesson.contentOrigin,
  };
  await audit(tx, actor, "learning.session_started", s, requestId);
  await store(tx, actor, cid, scope, fp, 201, body);
  return { kind: "ok", status: 201, body };
}

/** Raw execute() returns timestamptz as text under the node-postgres driver: always normalised with iso(). */
type DoneRow = {
  id: string;
  actual_local_date: string;
  source_lesson_revision_id: string | null;
  source_activity_index: number | null;
  source_level: "PS" | "GS" | null;
  source_date: string | null;
  ingested_at: string | Date;
};

export async function recordEvent(tx: ContextTx, actor: Identity, sessionId: string, input: RecordEventBody, key: string, requestId: string): Promise<LearningResult<EventRecorded>> {
  const w = await sessionWrite(tx, actor, sessionId, OP_EVENT, key, input);
  if (w.replay) return w.replay;
  const { s, f, scope, fp } = w;
  // Shape of the request against the PINNED revision.
  const slot = input.kind === "session_paused" ? null : (input.activityIndex ?? refuse(422, "activity_index"));
  if (input.kind === "session_paused" && input.activityIndex !== undefined) refuse(422, "activity_index");
  if (input.catchUp && input.kind !== "activity_done") refuse(422, "catch_up_invalid");
  if (slot !== null && slot > s.activityCount) refuse(422, "activity_index");
  const today = await learningToday(tx);
  checkWindow(input.actualDate, today, f.enrollment, s.startedOn);

  const cu = input.catchUp;
  if (cu && (cu.plannedLesson.level !== s.level || cu.plannedLesson.date >= s.plannedDate)) refuse(422, "catch_up_invalid");

  // Semantic slot rule (DCM §7), BEFORE any binding, independent of the request key. An
  // existing DONE is compared with the source PINNED on that event (its immutable revision's
  // level and date, and the source block), never with the current publication pointer, which
  // a later draft or revision may move: the same request keeps its meaning.
  if (slot !== null) {
    const done = await tx.execute<DoneRow>(sql`
      select e.id::text as id, e.actual_local_date::text as actual_local_date, e.source_lesson_revision_id::text as source_lesson_revision_id,
             e.source_activity_index, src.level as source_level, src.lesson_date::text as source_date, e.ingested_at
        from activity_event e left join lesson_revision src on src.id = e.source_lesson_revision_id
       where e.session_id = ${s.id}::uuid and e.activity_index = ${slot} and e.kind = 'activity_done'`);
    const existing = done.rows[0];
    if (existing) {
      if (input.kind === "activity_skipped") refuse(409, "activity_slot_conflict", { existingEventId: existing.id });
      const sameSource =
        existing.source_lesson_revision_id === null
          ? !cu
          : !!cu && existing.source_level === cu.plannedLesson.level && existing.source_date === cu.plannedLesson.date && existing.source_activity_index === cu.activityIndex;
      if (existing.actual_local_date !== input.actualDate || !sameSource) refuse(409, "activity_slot_conflict", { existingEventId: existing.id });
      // Exact semantic replay: nothing is written (no binding, event, version, record or audit).
      return {
        kind: "ok",
        status: 200,
        body: { eventId: existing.id, sessionId: s.id, kind: "activity_done", actualDate: existing.actual_local_date, ingestedAt: iso(existing.ingested_at), sessionStatus: s.status, version: s.version, replayed: true },
      };
    }
  }
  if (isClosed(s.status)) refuse(409, "session_closed");
  // A NEW catch-up: the CURRENT valid publication of the earlier lesson is its source.
  let source: { lessonRevisionId: string; activityIndex: number } | null = null;
  if (cu) {
    const src = (await currentLesson(tx, s.academicYearId, s.level, cu.plannedLesson.date)) ?? refuse(422, "catch_up_invalid");
    if (cu.activityIndex > src.activityCount) refuse(422, "catch_up_invalid");
    source = { lessonRevisionId: src.id, activityIndex: cu.activityIndex };
  }
  if (input.kind === "activity_skipped") {
    const opt = await tx.execute<{ optional: boolean }>(sql`select optional from lesson_activity where lesson_revision_id = ${s.lessonRevisionId}::uuid and activity_index = ${slot}`);
    if (!opt.rows[0]?.optional) refuse(422, "activity_not_optional");
  }
  if (source) {
    const used = await tx.execute(sql`select 1 from activity_event where child_id = ${s.childId}::uuid and actual_local_date = ${input.actualDate}::date and source_lesson_revision_id is not null`);
    if (used.rows.length > 0) refuse(409, "catch_up_already_used");
  }

  await bindDay(tx, actor, s, input.actualDate);
  const eventId = await insertEvent(tx, actor, { session: s, kind: input.kind, activityIndex: slot, source, actualDate: input.actualDate, key }, () =>
    // Backstop of the partial UNIQUE (the session row lock makes it unreachable in practice).
    Promise.reject(new LearningRefusal(409, "activity_slot_conflict")),
  );
  const v = await bumpSession(tx, actor, s, { status: input.kind === "session_paused" ? "paused" : s.status });
  const ingested = await tx.execute<{ at: string | Date }>(sql`select ingested_at as at from activity_event where id = ${eventId}::uuid`);
  const body: EventRecorded = {
    eventId,
    sessionId: s.id,
    kind: input.kind,
    actualDate: input.actualDate,
    ingestedAt: iso(ingested.rows[0]!.at),
    sessionStatus: v.status,
    version: v.version,
  };
  await audit(tx, actor, `learning.${input.kind}`, s, requestId, { eventId, activityIndex: slot });
  await store(tx, actor, s.childId, scope, fp, 201, body);
  return { kind: "ok", status: 201, body };
}

async function boundDates(tx: ContextTx, sessionId: string): Promise<string[]> {
  const r = await tx.execute<{ d: string }>(sql`select actual_local_date::text as d from session_day_binding where session_id = ${sessionId}::uuid order by actual_local_date`);
  return r.rows.map((x) => x.d);
}

export async function resumeSession(tx: ContextTx, actor: Identity, sessionId: string, input: ResumeSessionBody, key: string, requestId: string): Promise<LearningResult<SessionResumed>> {
  const w = await sessionWrite(tx, actor, sessionId, OP_RESUME, key, input);
  if (w.replay) return w.replay;
  const { s, f, scope, fp } = w;
  if (isClosed(s.status)) refuse(409, "session_closed");
  checkWindow(input.actualDate, await learningToday(tx), f.enrollment, s.startedOn);
  await bindDay(tx, actor, s, input.actualDate);
  await insertEvent(tx, actor, { session: s, kind: "session_resumed", activityIndex: null, source: null, actualDate: input.actualDate, key });
  const v = await bumpSession(tx, actor, s, { status: "in_progress" });
  const body: SessionResumed = { sessionId: s.id, status: v.status, version: v.version, boundDates: await boundDates(tx, s.id) };
  await audit(tx, actor, "learning.session_resumed", s, requestId);
  await store(tx, actor, s.childId, scope, fp, 200, body);
  return { kind: "ok", status: 200, body };
}

export async function completeSession(tx: ContextTx, actor: Identity, sessionId: string, input: CompleteSessionBody, key: string, requestId: string): Promise<LearningResult<SessionClosed>> {
  const w = await sessionWrite(tx, actor, sessionId, OP_COMPLETE, key, input);
  if (w.replay) return w.replay;
  const { s, f, scope, fp } = w;
  if (isClosed(s.status)) refuse(409, "session_closed");
  if (s.version !== input.expectedVersion) refuse(409, "version_conflict", { currentVersion: s.version });
  checkWindow(input.actualDate, await learningToday(tx), f.enrollment, s.startedOn);
  // R3: completed iff every REQUIRED block is done; optional blocks may be skipped or left undone.
  const missing = await tx.execute(sql`
    select 1 from lesson_activity a
     where a.lesson_revision_id = ${s.lessonRevisionId}::uuid and not a.optional
       and not exists (select 1 from activity_event e where e.session_id = ${s.id}::uuid and e.kind = 'activity_done' and e.activity_index = a.activity_index)`);
  const status = missing.rows.length === 0 ? "completed" : "ended_partial";
  await bindDay(tx, actor, s, input.actualDate);
  await insertEvent(tx, actor, { session: s, kind: "session_closed", activityIndex: null, source: null, actualDate: input.actualDate, key });
  const v = await bumpSession(tx, actor, s, { status, closedOn: input.actualDate, minutes: input.selfReportedMinutes });
  // Closing never creates or changes an observation (owner item 24; observations: 3C.3).
  const body: SessionClosed = { sessionId: s.id, status, version: v.version, closedOn: input.actualDate, observationsCreated: 0 };
  await audit(tx, actor, "learning.session_closed", s, requestId, { status });
  await store(tx, actor, s.childId, scope, fp, 200, body);
  return { kind: "ok", status: 200, body };
}

/* --------------------------------------------------------------------------- reads */
function calendarFacet(eligible: boolean, weekday: string): CalendarFacet {
  if (eligible) return "eligible";
  return weekday === "Saturday" || weekday === "Sunday" ? "excluded_weekend" : "excluded_legal_holiday";
}

export async function today(tx: ContextTx, actor: Identity, childId: string): Promise<TodayView> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  const day = await learningToday(tx);
  const enr = f.enrollment;
  const canRecord = decideChildAction("child:record", f).allow;
  const cal = await tx.execute<{ eligible: boolean; weekday: string }>(sql`
    select d.eligible, d.weekday from calendar_day d join curriculum_revision r on r.id = d.curriculum_revision_id and r.sealed
     where r.academic_year_id = ${enr?.academicYearId ?? "2026-2027"} and d.date = ${day}::date`);
  const c = cal.rows[0];
  const calendar = c ? calendarFacet(c.eligible, c.weekday) : null;
  let planned: TodayView["plannedLesson"] = null;
  if (enr && calendar === "eligible") {
    const lesson = await currentLesson(tx, enr.academicYearId, enr.level, day);
    planned = { level: enr.level, date: day, availability: lesson ? "available" : "not_authored", contentOrigin: lesson?.contentOrigin ?? null, title: lesson?.title ?? null };
  }
  const b = await tx.execute<{ session_id: string; status: SessionStatus }>(sql`
    select b.session_id::text as session_id, s.status from session_day_binding b join learning_session s on s.id = b.session_id
     where b.child_id = ${cid}::uuid and b.actual_local_date = ${day}::date`);
  const binding = b.rows[0] ? { sessionId: b.rows[0].session_id, status: b.rows[0].status } : null;
  const catchUp = enr
    ? (
        await tx.execute<{ date: string; content_origin: ContentOrigin; title: string }>(sql`
          select p.lesson_date::text as date, l.content_origin, l.content->>'title' as title
            from published_lesson p join lesson_revision l on l.id = p.lesson_revision_id
           where p.academic_year_id = ${enr.academicYearId} and p.level = ${enr.level} and p.lesson_date < ${day}::date
             and public.teka_lesson_revision_is_publishable(p.lesson_revision_id)
           order by p.lesson_date limit 30`)
      ).rows.map((x) => ({ level: enr.level, date: x.date, contentOrigin: x.content_origin, title: x.title }))
    : [];
  const open = await tx.execute<{ session_id: string; planned_date: string; status: SessionStatus }>(sql`
    select id::text as session_id, planned_date::text as planned_date, status from learning_session
     where child_id = ${cid}::uuid and household_id = ${f.householdId}::uuid and status in ('in_progress', 'paused') order by started_on, created_at`);
  const reason: TodayView["reason"] = !enr
    ? "no_open_enrollment"
    : f.archived
      ? "child_archived"
      : !canRecord
        ? "read_only"
        : calendar !== "eligible"
          ? "not_a_lesson_day"
          : planned?.availability !== "available"
            ? "content_not_available"
            : binding
              ? "day_already_bound"
              : null;
  return {
    childId: cid,
    enrollmentId: enr?.id ?? null,
    date: day,
    timeZone: "Africa/Kinshasa",
    calendar,
    plannedLesson: planned,
    binding,
    canRecord,
    startable: reason === null && day >= (enr?.lowerBound ?? day),
    reason,
    catchUp,
    openSessions: open.rows.map((x) => ({ sessionId: x.session_id, plannedDate: x.planned_date, status: x.status })),
  };
}

export async function calendarMonth(tx: ContextTx, actor: Identity, childId: string, month: string): Promise<CalendarView> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  const enr = f.enrollment;
  const year = enr?.academicYearId ?? "2026-2027";
  const level = enr?.level ?? null;
  const days = await tx.execute<{
    date: string;
    eligible: boolean;
    weekday: string;
    legal_holiday_rule: string | null;
    school_break: string | null;
    lesson: string | null;
    content_origin: ContentOrigin | null;
    title: string | null;
  }>(sql`
    select d.date::text as date, d.eligible, d.weekday, nullif(d.legal_holiday_rule, '') as legal_holiday_rule, nullif(d.school_break, '') as school_break,
           case when d.eligible and ${level}::text is not null then public.teka_current_lesson(${year}, ${level}::text, d.date)::text end as lesson,
           l.content_origin, l.content->>'title' as title
      from calendar_day d
      join curriculum_revision r on r.id = d.curriculum_revision_id and r.sealed and r.academic_year_id = ${year}
      left join lesson_revision l on l.id = case when d.eligible and ${level}::text is not null then public.teka_current_lesson(${year}, ${level}::text, d.date) end
     where to_char(d.date, 'YYYY-MM') = ${month}
     order by d.date`);
  const bindings = await tx.execute<{ d: string; session_id: string; status: SessionStatus; start: boolean }>(sql`
    select b.actual_local_date::text as d, b.session_id::text as session_id, s.status, b.actual_local_date = s.started_on as start
      from session_day_binding b join learning_session s on s.id = b.session_id
     where b.child_id = ${cid}::uuid and to_char(b.actual_local_date, 'YYYY-MM') = ${month}`);
  const byDay = new Map(bindings.rows.map((x) => [x.d, x]));
  return {
    childId: cid,
    level,
    month,
    timeZone: "Africa/Kinshasa",
    days: days.rows.map((x): CalendarDayView => {
      const bd = byDay.get(x.date);
      return {
        date: x.date,
        calendar: calendarFacet(x.eligible, x.weekday),
        legalHoliday: x.legal_holiday_rule,
        schoolBreak: x.school_break,
        availability: x.eligible && level ? (x.lesson ? "available" : "not_authored") : null,
        contentOrigin: x.lesson ? x.content_origin : null,
        binding: bd ? { sessionId: bd.session_id, status: bd.status, startDay: bd.start } : null,
        ...(x.lesson && x.content_origin === "canonical" && isRehearsalTitle(x.title) ? { rehearsal: true as const } : {}),
      };
    }),
  };
}

type LessonRow = { id: string; level: "PS" | "GS"; date: string; content_sha256: string; content_origin: ContentOrigin; content: Record<string, unknown> };
function lessonView(x: LessonRow, illustrations: LessonIllustration[]): LessonView {
  const notice = x.content_origin === "fictional_fixture" && typeof x.content.fixtureNotice === "string" ? x.content.fixtureNotice : null;
  return { lessonRevisionId: x.id, level: x.level, date: x.date, contentSha256: x.content_sha256, contentOrigin: x.content_origin, fixtureNotice: notice, content: x.content, illustrations };
}

type IllustrationRow = {
  lesson_revision_id: string;
  media_sha256: string;
  activity_index: number | null;
  descriptor_sha256: string;
  media_type: LessonIllustration["mediaType"];
  alt_fr: string;
  provenance_kind: LessonIllustration["provenanceKind"];
  provenance_reference: string;
  licence: string | null;
  width: number;
  height: number;
};

/**
 * Phase 3D.3: the illustrations of the given lesson revisions, each with the descriptor bound to
 * ITS OWN package revision (editorial_revision_asset of l.package_revision_id), in the lesson's
 * own order. Never a lookup by media hash alone: the same bytes may carry a corrected descriptor
 * in a later revision, and a pinned lesson keeps its historical one. Existing-schema SELECTs only.
 */
export async function lessonIllustrations(tx: ContextTx, lessonRevisionIds: readonly string[]): Promise<Map<string, LessonIllustration[]>> {
  const out = new Map<string, LessonIllustration[]>(lessonRevisionIds.map((id) => [id, []]));
  if (lessonRevisionIds.length === 0) return out;
  const r = await tx.execute<IllustrationRow>(sql`
    select l.id::text as lesson_revision_id, i.x->>'mediaSha256' as media_sha256, (i.x->>'activityIndex')::int as activity_index,
           d.descriptor_sha256, d.media_type, d.alt_fr, d.provenance_kind, d.provenance_reference, d.licence, m.width, m.height
      from lesson_revision l
      cross join lateral jsonb_array_elements(coalesce(l.content->'illustrations', '[]'::jsonb)) with ordinality as i(x, ord)
      join editorial_revision_asset a on a.package_revision_id = l.package_revision_id and a.media_sha256 = i.x->>'mediaSha256'
      join editorial_asset_descriptor d on d.id = a.descriptor_id
      join editorial_media m on m.sha256 = d.media_sha256
     where l.id in (${sql.join(
       lessonRevisionIds.map((x) => sql`${x}::uuid`),
       sql`, `,
     )})
     order by l.id, i.ord`);
  for (const x of r.rows) {
    out.get(x.lesson_revision_id)?.push({
      mediaSha256: x.media_sha256,
      activityIndex: x.activity_index,
      descriptorSha256: x.descriptor_sha256,
      mediaType: x.media_type,
      altFr: x.alt_fr,
      provenanceKind: x.provenance_kind,
      provenanceReference: x.provenance_reference,
      licence: x.licence,
      width: x.width,
      height: x.height,
    });
  }
  return out;
}

async function lessonViews(tx: ContextTx, rows: LessonRow[]): Promise<LessonView[]> {
  const ill = await lessonIllustrations(
    tx,
    rows.map((x) => x.id),
  );
  return rows.map((x) => lessonView(x, ill.get(x.id) ?? []));
}

/** GET /lessons/{level}/{date}: the CURRENT published revision only; otherwise 404 lesson_not_available. */
export async function publishedLesson(tx: ContextTx, level: string, date: string): Promise<LessonView> {
  // A real PostgreSQL calendar day before any SQL (2026-02-30 or 0000-01-01 is not a lesson, nor a cast error).
  if ((level !== "PS" && level !== "GS") || !isLearningDay(date)) refuse(404, "lesson_not_available");
  const r = await tx.execute<LessonRow>(sql`
    select l.id::text as id, l.level, l.lesson_date::text as date, l.content_sha256, l.content_origin, l.content
      from lesson_revision l where l.id = public.teka_current_lesson('2026-2027', ${level}, ${date}::date)`);
  const row = r.rows[0] ?? refuse(404, "lesson_not_available");
  return (await lessonViews(tx, [row]))[0]!;
}

const SUMMARY_COLUMNS = sql`
  s.id::text as session_id, s.enrollment_id::text as enrollment_id, s.level, s.planned_date::text as planned_date, s.started_on::text as started_on,
  s.used_instead_of_date::text as used_instead_of, s.status, s.version, s.content_origin, s.closed_local_date::text as closed_on, s.self_reported_minutes,
  s.activity_count, (select l.content->>'title' from lesson_revision l where l.id = s.planned_lesson_revision_id) as lesson_title,
  s.planned_lesson_revision_id::text as lesson_revision_id,
  coalesce((select array_agg(b.actual_local_date::text order by b.actual_local_date) from session_day_binding b where b.session_id = s.id), '{}') as actual_dates,
  coalesce((select array_agg(e.activity_index order by e.activity_index) from activity_event e where e.session_id = s.id and e.kind = 'activity_done'), '{}') as done,
  coalesce((select array_agg(distinct e.activity_index) from activity_event e where e.session_id = s.id and e.kind = 'activity_skipped'), '{}') as skipped,
  (select min(e.ingested_at) from activity_event e where e.session_id = s.id) as ingested_from,
  (select max(e.ingested_at) from activity_event e where e.session_id = s.id) as ingested_to`;

type SummaryRow = {
  session_id: string;
  enrollment_id: string;
  level: "PS" | "GS";
  planned_date: string;
  started_on: string;
  used_instead_of: string | null;
  status: SessionStatus;
  version: number;
  content_origin: ContentOrigin;
  closed_on: string | null;
  self_reported_minutes: number | null;
  activity_count: number;
  lesson_title: string | null;
  lesson_revision_id: string;
  actual_dates: string[];
  done: number[];
  skipped: number[];
  ingested_from: string | Date | null;
  ingested_to: string | Date | null;
};

function summary(x: SummaryRow): SessionSummary {
  return {
    sessionId: x.session_id,
    enrollmentId: x.enrollment_id,
    level: x.level,
    plannedDate: x.planned_date,
    startedOn: x.started_on,
    usedInsteadOf: x.used_instead_of,
    status: x.status,
    version: x.version,
    contentOrigin: x.content_origin,
    actualDates: x.actual_dates,
    done: x.done,
    skipped: [...x.skipped].sort((a, b) => a - b),
    closedOn: x.closed_on,
    selfReportedMinutes: x.self_reported_minutes,
    activityCount: x.activity_count,
    lessonTitle: x.lesson_title,
    lessonRevisionId: x.lesson_revision_id,
    ingestedFrom: x.ingested_from ? iso(x.ingested_from) : null,
    ingestedTo: x.ingested_to ? iso(x.ingested_to) : null,
  };
}

export type SessionPageQuery = { from: string | null; to: string | null; cursor: Cursor | null; limit: number };

/**
 * Sessions of a child (closed enrollments, their pinned revisions and open sessions without a
 * current day binding included), newest start first, keyset-paginated (R68: never silently
 * truncated; totalRecords counts every page). Keyset (started_on, created_at to the
 * microsecond as text, id): stable under ties, no duplicate and no gap between pages.
 */
export async function listSessions(tx: ContextTx, actor: Identity, childId: string, q: SessionPageQuery): Promise<SessionList> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  const limit = Math.min(Math.max(q.limit, 1), SESSION_PAGE_MAX);
  const filter = sql`s.child_id = ${cid}::uuid and s.household_id = ${f.householdId}::uuid
       and (${q.from}::date is null or s.started_on >= ${q.from}::date) and (${q.to}::date is null or s.started_on <= ${q.to}::date)`;
  const cur = q.cursor;
  const after = cur ? sql`and (s.started_on, s.created_at, s.id) < (${cur.o}::date, ${cur.r}::timestamptz, ${cur.i}::uuid)` : sql``;
  const r = await tx.execute<SummaryRow & { created_key: string }>(sql`
    select ${SUMMARY_COLUMNS}, to_char(s.created_at at time zone 'UTC', ${MICROS_FORMAT}) as created_key from learning_session s
     where ${filter} ${after}
     order by s.started_on desc, s.created_at desc, s.id desc limit ${limit + 1}`);
  const total = await tx.execute<{ n: number }>(sql`select count(*)::int as n from learning_session s where ${filter}`);
  const page = r.rows.slice(0, limit);
  const last = page.at(-1);
  return {
    childId: cid,
    sessions: page.map(summary),
    nextCursor: r.rows.length > limit && last ? encodeCursor({ o: last.started_on, r: last.created_key, i: last.session_id }) : null,
    totalRecords: total.rows[0]!.n,
  };
}

/** One session with its PINNED lesson revision (never the current pointer) and its events. */
export async function sessionDetail(tx: ContextTx, actor: Identity, sessionId: string): Promise<SessionDetail> {
  const sid = normalizeUuid(sessionId) ?? refuse(404, "not_found");
  const seen = (await readSession(tx, sid, false)) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, seen.childId);
  if (f.householdId !== seen.householdId) refuse(404, "not_found");
  const r = await tx.execute<SummaryRow>(sql`select ${SUMMARY_COLUMNS} from learning_session s where s.id = ${sid}::uuid`);
  const row = r.rows[0] ?? refuse(404, "not_found");
  // Read guard (R9): fixture content is served only by a strictly disposable database.
  const l = await tx.execute<LessonRow>(sql`
    select l.id::text as id, l.level, l.lesson_date::text as date, l.content_sha256, l.content_origin, l.content
      from lesson_revision l where l.id = ${seen.lessonRevisionId}::uuid and (l.content_origin = 'canonical' or public.teka_is_disposable_database())`);
  const lesson = l.rows[0] ?? refuse(404, "not_found");
  const ev = await tx.execute<{
    event_id: string;
    kind: SessionEventView["kind"];
    activity_index: number | null;
    actual_date: string;
    ingested_at: string | Date;
    source_id: string | null;
    source_index: number | null;
    source_level: "PS" | "GS" | null;
    source_date: string | null;
  }>(sql`
    select e.id::text as event_id, e.kind, e.activity_index, e.actual_local_date::text as actual_date, e.ingested_at,
           e.source_lesson_revision_id::text as source_id, e.source_activity_index as source_index, src.level as source_level, src.lesson_date::text as source_date
      from activity_event e left join lesson_revision src on src.id = e.source_lesson_revision_id
     where e.session_id = ${sid}::uuid order by e.ingested_at, e.id`);
  // Phase 3C.4 (C4-PINNED-REPLACEMENT-UI): the PINNED source revisions of this session's
  // catch-up blocks, by the ids stored on the events (never the current publication), under
  // the same fixture read guard; a revision the guard refuses is simply absent.
  const sourceIds = [...new Set(ev.rows.map((x) => x.source_id).filter((x): x is string => x !== null))];
  const sourceRows =
    sourceIds.length === 0
      ? []
      : (
          await tx.execute<LessonRow>(sql`
            select l.id::text as id, l.level, l.lesson_date::text as date, l.content_sha256, l.content_origin, l.content
              from lesson_revision l
             where l.id in (${sql.join(
               sourceIds.map((x) => sql`${x}::uuid`),
               sql`, `,
             )}) and (l.content_origin = 'canonical' or public.teka_is_disposable_database())
             order by l.lesson_date, l.id`)
        ).rows;
  // Phase 3D.3: the pinned lesson and each pinned catch-up source carry the descriptors of THEIR
  // OWN package revisions (historical alt text and provenance), never the current publication's.
  const [pinned, ...sources] = await lessonViews(tx, [lesson, ...sourceRows]);
  return {
    ...summary(row),
    childId: seen.childId,
    lesson: pinned!,
    catchUpSources: sources,
    events: ev.rows.map((x) => ({
      eventId: x.event_id,
      kind: x.kind,
      activityIndex: x.activity_index,
      actualDate: x.actual_date,
      ingestedAt: iso(x.ingested_at),
      catchUp: x.source_id && x.source_level && x.source_date && x.source_index !== null ? { lessonRevisionId: x.source_id, plannedLesson: { level: x.source_level, date: x.source_date }, activityIndex: x.source_index } : null,
    })),
  };
}
