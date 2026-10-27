/**
 * Pedagogical observations and their corrections (Phase 3C.3; contract: ADMIN_API_CONTRACTS.md
 * §6, deltas in docs/phase3c/BATCH_3C3.md). Append-only: a correction is a NEW record that
 * supersedes an earlier one; nothing is ever updated or deleted.
 *
 * A write runs in the ONE request-context transaction, in the order of the learning writes
 * (src/server/services/learning.ts):
 *  1. advisory lock "teka.idem.v1:<actor>:<operation>:<child>:<key>" (same adult, same request);
 *  2. after that wait, the request's own context FIRST (401), child:record on CURRENT facts,
 *     the locks (caregiver membership, then grant, FOR SHARE; then the child row FOR SHARE
 *     through teka_learning_lock_child), and the facts re-read and re-decided (R1): an
 *     archived child is 409 child_archived, corrections included, until it is restored;
 *  3. the stored replay (same key) only then;
 *  4. dates: observed_on is not in the future and at most 14 days back, inclusive (STATS
 *     §1.6). This is NOT the session rule: no enrollment opened_at bound (a genuine
 *     observation from before joining Teka inside the window is accepted) and no spacing gate
 *     (same-day and next-day observations are ordinary);
 *  5. the competency: a NEW observation is about a competency of the level of the child's OPEN
 *     enrollment in the sealed curriculum revision of its academic year; a CORRECTION keeps its
 *     target's revision and competency (and so its level) and is NOT checked against the
 *     current enrollment, so a PS observation stays correctable after a move to GS;
 *  6. a correction: the target must be readable as THIS child's record (otherwise 422
 *     correction_other_child, the same answer whether the id exists elsewhere or not), of the
 *     same competency (422 correction_other_competency); then the chain lock
 *     "teka.obs.v1:<household>:<child>:<revision>:<competency>" serialises every correction
 *     of that chain and, after that wait, context and facts are re-checked BEFORE the target's
 *     state is read: already superseded by the same adult's identical correction = 200 replay
 *     (nothing written), by anything else = 409 correction_target_already_superseded;
 *  7. the pedagogical guards on the four INDEPENDENT dimensions (at least one observed; a
 *     language objective is demonstrated only with a French answer, words or sentence; a
 *     context-limited objective only with authentic evidence). The concept is never lowered
 *     or derived from the production value;
 *  8. the insert (id and recorded_at issued by the database), the success audit (ids only,
 *     never the note) and the idempotency record.
 * Every refusal is a LearningRefusal thrown out of the transaction: nothing is kept.
 * PostgreSQL re-checks the same rules (migrations 0013/0014): reference policies first
 * (C3-R41), then CHECKs, the scoped no-fork key, composite foreign keys and the definer
 * re-validation; a database refusal is mapped to the same answer.
 *
 * Ending or completing a lesson never creates an observation (owner item 24): this module is
 * the only writer and is reached only through POST /children/{cid}/observations.
 */
import { sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import { type ContextTx } from "../db/context";
import { recordAudit } from "./audit";
import { fingerprint, storeRecordReplacingExpired, type Scope } from "./idempotency";
import { normalizeUuid } from "./ids";
import {
  addDays,
  authorizeRead,
  authorizeRecord,
  diagnose,
  idempotencyLock,
  iso,
  learningToday,
  pgError,
  recordFactsNow,
  refuse,
  storedReplay,
  type Authorized,
  type LearningResult,
  type RefusalStatus,
} from "./learning";
import type { ObservationHistory, ObservationRecorded, ObservationView, RecordObservationBody } from "@/shared/contracts/observation";
import { OBSERVATION_PAGE_MAX } from "@/shared/contracts/observation";
import { isLearningDay, isLearningUtcMicros } from "@/shared/contracts/learning-dates";
import type { ProblemCode } from "@/shared/contracts/problem";

export const OP_OBSERVE = "learning.observation.record";
/** STATS §1.6: an observation is recorded at most 14 days after the day it describes (inclusive). */
export const OBSERVATION_WINDOW_DAYS = 14;

type Competency = { revisionId: string; id: string; level: "PS" | "GS"; languageGuard: boolean; contextGuard: boolean };

const CONSTRAINT_REFUSALS: Record<string, [RefusalStatus, ProblemCode]> = {
  observation_household_active: [404, "not_found"],
  observation_child_active: [409, "child_archived"],
  observation_observed_on_future: [422, "observed_on_in_future"],
  observation_observed_on_window: [422, "observed_on_out_of_window"],
  observation_enrollment_open: [409, "enrollment_closed"],
  observation_competency_level: [422, "competency_not_available"],
  observation_some_dimension_observed: [422, "all_not_observed"],
  observation_language_guard: [422, "language_objective_needs_french_answer"],
  observation_context_guard: [422, "context_limited_needs_authentic_setting"],
  observation_one_correction_uq: [409, "correction_target_already_superseded"],
};

/** One write in a savepoint; a known database rule is answered like the service check it backs, a policy refusal is diagnosed (context first). */
async function guarded<T>(tx: ContextTx, actor: Identity, childId: string, write: (sp: ContextTx) => Promise<T>): Promise<T> {
  try {
    return await tx.transaction(async (sp) => write(sp as ContextTx));
  } catch (e) {
    const pg = pgError(e);
    if (!pg) throw e;
    const mapped = pg.constraint ? CONSTRAINT_REFUSALS[pg.constraint] : undefined;
    if (mapped) refuse(mapped[0], mapped[1]);
    if (pg.code === "42501") await diagnose(tx, actor, childId);
    throw e;
  }
}

/** The competency of a NEW observation: the open enrollment's level, in the sealed revision of its year. */
async function competencyForNew(tx: ContextTx, f: Authorized, competencyId: string): Promise<Competency> {
  const enr = f.enrollment ?? refuse(409, "enrollment_closed");
  const r = await tx.execute<{ rev: string; id: string; level: "PS" | "GS"; language_guard: boolean; context_guard: boolean }>(sql`
    select c.curriculum_revision_id as rev, c.id, c.level, c.language_guard, c.context_guard
      from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed
     where r.academic_year_id = ${enr.academicYearId} and c.id = ${competencyId} and c.level = ${enr.level}`);
  const x = r.rows[0] ?? refuse(422, "competency_not_available");
  return { revisionId: x.rev, id: x.id, level: x.level, languageGuard: x.language_guard, contextGuard: x.context_guard };
}

type TargetRow = {
  id: string;
  child_id: string;
  household_id: string;
  rev: string;
  competency_id: string;
  level: "PS" | "GS";
  language_guard: boolean;
  context_guard: boolean;
};

/** A correction target readable as THIS child's record (row visibility of the caller); else 422 correction_other_child. */
async function targetOf(tx: ContextTx, f: Authorized, childId: string, targetId: string): Promise<TargetRow> {
  const tid = normalizeUuid(targetId) ?? refuse(422, "correction_other_child");
  const r = await tx.execute<TargetRow>(sql`
    select o.id::text as id, o.child_id::text as child_id, o.household_id::text as household_id, o.curriculum_revision_id as rev,
           o.competency_id, o.competency_level as level, o.language_guard, o.context_guard
      from observation o where o.id = ${tid}::uuid`);
  const t = r.rows[0];
  if (!t || t.child_id !== childId || t.household_id !== f.householdId) refuse(422, "correction_other_child");
  return t;
}

type ExistingCorrection = {
  id: string;
  recorded_by: string;
  kind: string;
  session_id: string | null;
  observed_on: string;
  concept: string;
  comprehension: string;
  production: string;
  help: string;
  evidence_scope: string;
  note: string | null;
  recorded_at: string | Date;
};

async function correctionOf(tx: ContextTx, t: TargetRow): Promise<ExistingCorrection | null> {
  const r = await tx.execute<ExistingCorrection>(sql`
    select c.id::text as id, c.recorded_by_user_id::text as recorded_by, c.kind, c.session_id::text as session_id, c.observed_on::text as observed_on,
           c.concept, c.comprehension, c.production, c.help, c.evidence_scope, c.note, c.recorded_at
      from observation c
     where c.household_id = ${t.household_id}::uuid and c.child_id = ${t.child_id}::uuid and c.curriculum_revision_id = ${t.rev}
       and c.competency_id = ${t.competency_id} and c.supersedes_observation_id = ${t.id}::uuid`);
  return r.rows[0] ?? null;
}

const sameCorrection = (c: ExistingCorrection, actor: Identity, input: RecordObservationBody): boolean =>
  c.recorded_by === actor.userId &&
  c.kind === input.kind &&
  c.session_id === (input.sessionId ? normalizeUuid(input.sessionId) : null) &&
  c.observed_on === input.observedOn &&
  c.concept === input.concept &&
  c.comprehension === input.comprehension &&
  c.production === input.production &&
  c.help === input.help &&
  c.evidence_scope === input.evidenceScope &&
  c.note === (input.note ?? null);

/** The optional session: this child's, in this household, at the competency's level, for a lesson observation only. */
async function checkSession(tx: ContextTx, f: Authorized, childId: string, level: "PS" | "GS", input: RecordObservationBody): Promise<string | null> {
  if (input.sessionId === undefined || input.sessionId === null) return null;
  if (input.kind !== "lesson") refuse(422, "observation_session_invalid");
  const sid = normalizeUuid(input.sessionId) ?? refuse(422, "observation_session_invalid");
  const r = await tx.execute(sql`
    select 1 from learning_session s
     where s.id = ${sid}::uuid and s.child_id = ${childId}::uuid and s.household_id = ${f.householdId}::uuid and s.level = ${level}`);
  if (r.rows.length !== 1) refuse(422, "observation_session_invalid");
  return sid;
}

/** The pedagogical guards (DAILY §6, SR-OBS); the four dimensions stay independent. */
function checkGuards(c: Competency, input: RecordObservationBody): void {
  if (input.concept === "not_observed" && input.comprehension === "not_observed" && input.production === "not_observed" && input.help === "not_observed") {
    refuse(422, "all_not_observed");
  }
  if (c.languageGuard && input.concept === "demonstrated" && input.production !== "words" && input.production !== "sentence") refuse(422, "language_objective_needs_french_answer");
  if (c.contextGuard && input.concept === "demonstrated" && input.evidenceScope !== "authentic") refuse(422, "context_limited_needs_authentic_setting");
}

export async function recordObservation(
  tx: ContextTx,
  actor: Identity,
  childId: string,
  input: RecordObservationBody,
  key: string,
  requestId: string,
): Promise<LearningResult<ObservationRecorded>> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  await idempotencyLock(tx, actor, OP_OBSERVE, cid, key);
  const f = await authorizeRecord(tx, actor, cid);
  const scope: Scope = { actorUserId: actor.userId, householdId: f.householdId, operation: OP_OBSERVE, resourceKey: cid, key };
  const fp = fingerprint(OP_OBSERVE, input);
  const replay = await storedReplay(tx, scope, fp);
  if (replay) return replay;

  const today = await learningToday(tx);
  if (input.observedOn > today) refuse(422, "observed_on_in_future");
  if (input.observedOn < addDays(today, -OBSERVATION_WINDOW_DAYS)) refuse(422, "observed_on_out_of_window");

  let comp: Competency;
  let target: TargetRow | null = null;
  if (input.supersedesObservationId) {
    target = await targetOf(tx, f, cid, input.supersedesObservationId);
    if (target.competency_id !== input.competencyId) refuse(422, "correction_other_competency");
    comp = { revisionId: target.rev, id: target.competency_id, level: target.level, languageGuard: target.language_guard, contextGuard: target.context_guard };
    // One correction at a time per chain; after the wait: context and facts again (R1).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`teka.obs.v1:${f.householdId}:${cid}:${comp.revisionId}:${comp.id}`}, 0))`);
    const now = await recordFactsNow(tx, actor, cid);
    if (now.householdId !== f.householdId) refuse(404, "not_found");
    const existing = await correctionOf(tx, target);
    if (existing) {
      if (!sameCorrection(existing, actor, input)) refuse(409, "correction_target_already_superseded");
      // The same adult's identical correction under another key: nothing is written.
      return {
        kind: "ok",
        status: 200,
        body: {
          observationId: existing.id,
          childId: cid,
          competencyId: comp.id,
          curriculumRevisionId: comp.revisionId,
          observedOn: existing.observed_on,
          recordedAt: iso(existing.recorded_at),
          supersedesObservationId: target.id,
          replayed: true,
        },
      };
    }
  } else {
    comp = await competencyForNew(tx, f, input.competencyId);
  }
  const sessionId = await checkSession(tx, f, cid, comp.level, input);
  checkGuards(comp, input);

  const ins = await guarded(tx, actor, cid, (sp) =>
    sp.execute<{ id: string; recorded_at: string | Date }>(sql`
      insert into observation (household_id, child_id, curriculum_revision_id, competency_id, competency_level, language_guard, context_guard, kind, session_id,
                               observed_on, concept, comprehension, production, help, evidence_scope, note, supersedes_observation_id, recorded_by_user_id)
      values (${f.householdId}::uuid, ${cid}::uuid, ${comp.revisionId}, ${comp.id}, ${comp.level}, ${comp.languageGuard}, ${comp.contextGuard}, ${input.kind},
              ${sessionId}::uuid, ${input.observedOn}::date, ${input.concept}, ${input.comprehension}, ${input.production}, ${input.help}, ${input.evidenceScope},
              ${input.note ?? null}, ${target?.id ?? null}::uuid, ${actor.userId}::uuid)
      returning id::text as id, recorded_at`),
  );
  const row = ins.rows[0] ?? (await diagnose(tx, actor, cid));
  const body: ObservationRecorded = {
    observationId: row.id,
    childId: cid,
    competencyId: comp.id,
    curriculumRevisionId: comp.revisionId,
    observedOn: input.observedOn,
    recordedAt: iso(row.recorded_at),
    supersedesObservationId: target?.id ?? null,
  };
  await guarded(tx, actor, cid, (sp) =>
    recordAudit(sp, {
      actorType: "adult",
      actorUserId: actor.userId,
      action: target ? "learning.observation_corrected" : "learning.observation_recorded",
      outcome: "success",
      targetType: "observation",
      targetId: row.id,
      requestId,
      metadata: { householdId: f.householdId, childId: cid, supersedesObservationId: target?.id ?? null },
    }),
  );
  const n = await guarded(tx, actor, cid, (sp) => storeRecordReplacingExpired(sp, scope, fp, { status: 201, body }));
  if (n !== 1) await diagnose(tx, actor, cid);
  return { kind: "ok", status: 201, body };
}

/* --------------------------------------------------------------------------- reads */
export type HistoryQuery = { from: string | null; to: string | null; competencyId: string | null; cursor: string | null; limit: number };

type Cursor = { o: string; r: string; i: string };

/** Opaque keyset cursor (observed_on, recorded_at with microseconds, id); private (it carries an id). */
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

type HistoryRow = {
  id: string;
  competency_id: string;
  rev: string;
  level: "PS" | "GS";
  language_guard: boolean;
  context_guard: boolean;
  kind: ObservationView["kind"];
  session_id: string | null;
  observed_on: string;
  recorded_at: string | Date;
  recorded_key: string;
  concept: ObservationView["concept"];
  comprehension: ObservationView["comprehension"];
  production: ObservationView["production"];
  help: ObservationView["help"];
  evidence_scope: ObservationView["evidenceScope"];
  note: string | null;
  sup_id: string | null;
  sup_on: string | null;
  sup_at: string | Date | null;
  by_id: string | null;
  by_on: string | null;
  by_at: string | Date | null;
};

/**
 * The complete immutable history of a child's observations (closed enrollments and archived
 * profiles included, for its readers), newest observation date first, keyset-paginated
 * (never silently truncated: totalRecords counts every page). Each record carries its links:
 * the record it corrects (« Correction de l'observation du … ») and the record that corrects
 * it (« Remplacée par la correction du … »).
 */
export async function observationHistory(tx: ContextTx, actor: Identity, childId: string, q: HistoryQuery): Promise<ObservationHistory> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  const cur = q.cursor ? decodeCursor(q.cursor) : null;
  const limit = Math.min(Math.max(q.limit, 1), OBSERVATION_PAGE_MAX);
  const filter = sql`o.child_id = ${cid}::uuid and o.household_id = ${f.householdId}::uuid
    and (${q.from}::date is null or o.observed_on >= ${q.from}::date) and (${q.to}::date is null or o.observed_on <= ${q.to}::date)
    and (${q.competencyId}::text is null or o.competency_id = ${q.competencyId}::text)`;
  const after = cur ? sql`and (o.observed_on, o.recorded_at, o.id) < (${cur.o}::date, ${cur.r}::timestamptz, ${cur.i}::uuid)` : sql``;
  const r = await tx.execute<HistoryRow>(sql`
    select o.id::text as id, o.competency_id, o.curriculum_revision_id as rev, o.competency_level as level, o.language_guard, o.context_guard, o.kind,
           o.session_id::text as session_id, o.observed_on::text as observed_on, o.recorded_at,
           to_char(o.recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as recorded_key,
           o.concept, o.comprehension, o.production, o.help, o.evidence_scope, o.note,
           t.id::text as sup_id, t.observed_on::text as sup_on, t.recorded_at as sup_at,
           c.id::text as by_id, c.observed_on::text as by_on, c.recorded_at as by_at
      from observation o
      left join observation t on t.id = o.supersedes_observation_id and t.household_id = o.household_id and t.child_id = o.child_id
      left join observation c on c.supersedes_observation_id = o.id and c.household_id = o.household_id and c.child_id = o.child_id
                             and c.curriculum_revision_id = o.curriculum_revision_id and c.competency_id = o.competency_id
     where ${filter} ${after}
     order by o.observed_on desc, o.recorded_at desc, o.id desc
     limit ${limit + 1}`);
  const total = await tx.execute<{ n: number }>(sql`select count(*)::int as n from observation o where ${filter}`);
  const page = r.rows.slice(0, limit);
  const last = page.at(-1);
  return {
    childId: cid,
    observations: page.map(
      (x): ObservationView => ({
        observationId: x.id,
        competencyId: x.competency_id,
        curriculumRevisionId: x.rev,
        competencyLevel: x.level,
        guards: { language: x.language_guard, context: x.context_guard },
        kind: x.kind,
        sessionId: x.session_id,
        observedOn: x.observed_on,
        recordedAt: iso(x.recorded_at),
        concept: x.concept,
        comprehension: x.comprehension,
        production: x.production,
        help: x.help,
        evidenceScope: x.evidence_scope,
        note: x.note,
        supersedes: x.sup_id && x.sup_on && x.sup_at ? { supersedesObservationId: x.sup_id, observedOn: x.sup_on, recordedAt: iso(x.sup_at) } : null,
        supersededBy: x.by_id && x.by_on && x.by_at ? { supersededByObservationId: x.by_id, observedOn: x.by_on, recordedAt: iso(x.by_at) } : null,
        current: x.by_id === null,
      }),
    ),
    nextCursor: r.rows.length > limit && last ? encodeCursor({ o: last.observed_on, r: last.recorded_key, i: last.id }) : null,
    totalRecords: total.rows[0]!.n,
  };
}

/**
 * Groundwork for the 3C.4 statistics (C10-C13; no statistics API is shipped in 3C.3): the
 * EFFECTIVE observations of a child as of `asOf` (STATS §Corrections): a record observed on or
 * before `asOf` is effective unless a correction DATED (observed_on) on or before `asOf`
 * supersedes it. This is the state as of that date, not the current global state: a correction
 * dated after `asOf` does not suppress its target in an earlier period, while a back-dated
 * correction (observed_on <= asOf, even earlier than its target's) does. The superseded
 * records are removed FIRST, and only then may a caller look at a dimension: a correction that
 * retracts a dimension to not_observed therefore never lets the superseded value resurrect.
 * observed_on is the observation day; recorded_at (ingestion) never stands in for it. Runs
 * under the caller's row visibility.
 */
export async function effectiveObservationsAsOf(tx: ContextTx, householdId: string, childId: string, asOf: string) {
  if (!isLearningDay(asOf)) throw new Error("effectiveObservationsAsOf: asOf must be a calendar day");
  const r = await tx.execute<{ id: string; competency_id: string; observed_on: string; concept: string; comprehension: string; production: string; help: string }>(sql`
    select o.id::text as id, o.competency_id, o.observed_on::text as observed_on, o.concept, o.comprehension, o.production, o.help
      from observation o
     where o.household_id = ${householdId}::uuid and o.child_id = ${childId}::uuid and o.observed_on <= ${asOf}::date
       and not exists (select 1 from observation c where c.supersedes_observation_id = o.id and c.household_id = o.household_id and c.child_id = o.child_id
                         and c.curriculum_revision_id = o.curriculum_revision_id and c.competency_id = o.competency_id
                         and c.observed_on <= ${asOf}::date)
     order by o.observed_on, o.recorded_at, o.id`);
  return r.rows;
}
