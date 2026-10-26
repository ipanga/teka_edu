/**
 * Child profiles and enrollments (Phase 3B.1). Pages and /api/v1 handlers call these
 * functions with the actor of the current request and the request-context transaction.
 *
 * Authorisation, in order:
 * 1. Application (primary): every query names the actor's own ACTIVE membership of the
 *    child's ACTIVE household (and, for caregivers, an unrevoked grant on that child);
 *    the decision itself is decideChildAction / decideChildCreate (src/server/authz).
 *    The household always comes from the child row, never from the client.
 * 2. PostgreSQL row-level security (defence in depth): the same scope, re-validated on
 *    every statement against the live session (migration 0004).
 *
 * Concurrency: creations lock the actor's user row (idempotency scope is per adult);
 * changes lock the child row FOR UPDATE and compare `expectedVersion` (optimistic
 * concurrency: a stale version is a 409 with the current version, nothing overwritten).
 * The database enforces one open enrollment per child and immutable closed history.
 *
 * Writes: every INSERT/UPDATE must write exactly the expected row (RETURNING / row
 * count). A session revoked, an adult suspended or a household changed while the request
 * runs makes row-level security refuse the next write; that refusal is diagnosed and
 * THROWN (MutationAborted, ./mutation.ts) so the whole request transaction rolls back:
 * no partial enrollment history, no success audit, no idempotency record, no invented
 * version. The versions and timestamps returned are the ones PostgreSQL wrote.
 *
 * Audit: pseudonymous ids only (child, enrollment, household), never a preferred name.
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import { childAccess, decideChildAction, decideChildCreate, type ChildAction, type ChildFacts, type Decision } from "../authz/policy";
import { contextUser, type ContextTx } from "../db/context";
import { authUser, childEnrollment, childGrant, childProfile, household, householdMembership } from "../db/schema";
import { recordAudit } from "./audit";
import { findRecord, fingerprint, storeRecord, type Scope } from "./idempotency";
import { expectWritten, guardedWrite, writtenRows, type Diagnose, type Refusal } from "./mutation";
import {
  dayWithinYear,
  yearById,
  type ChangeEnrollmentBody,
  type ChildCreated,
  type ChildDetail,
  type ChildSummary,
  type CreateChildBody,
  type EnrollmentView,
  type UpdateChildBody,
} from "@/shared/contracts/children";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CREATE_CHILD = "child.create";

type Denial = Extract<Decision, { allow: false }>;
export type MutationResult<T> =
  | { kind: "ok"; status: number; body: T }
  | { kind: "replayed"; status: number; body: unknown }
  | { kind: "denied"; status: Denial["status"]; code: Denial["code"] }
  | { kind: "conflict"; code: "version_conflict"; currentVersion: number }
  | { kind: "conflict"; code: "idempotency_key_reused" | "child_archived" | "child_not_archived" }
  | { kind: "invalid"; code: "date_outside_year" | "same_level" };

const enrollmentCols = {
  id: childEnrollment.id,
  childId: childEnrollment.childId,
  level: childEnrollment.level,
  academicYearId: childEnrollment.academicYearId,
  startDate: childEnrollment.startDate,
  openedAt: childEnrollment.openedAt,
  closedAt: childEnrollment.closedAt,
  closeReason: childEnrollment.closeReason,
};
type EnrollmentRow = { id: string; childId: string; level: "PS" | "GS"; academicYearId: string; startDate: string | null; openedAt: Date; closedAt: Date | null; closeReason: "level_change" | "year_change" | null };

function toEnrollmentView(e: EnrollmentRow): EnrollmentView {
  return {
    id: e.id,
    level: e.level,
    academicYear: e.academicYearId,
    startDate: e.startDate,
    openedAt: e.openedAt.toISOString(),
    closedAt: e.closedAt ? e.closedAt.toISOString() : null,
    closeReason: e.closeReason,
  };
}

/* ------------------------------------------------------------------------- facts */
type ChildRow = {
  id: string;
  householdId: string;
  preferredName: string;
  englishSupportStep: "S1" | "S2" | "S3" | "S4" | null;
  archivedAt: Date | null;
  version: number;
};

/**
 * The child (if this adult can see it at all) and the adult's own active membership of
 * the child's active household and unrevoked grant on the child.
 */
async function loadFacts(tx: ContextTx, actor: Identity, childId: string, pathHouseholdId?: string): Promise<{ facts: ChildFacts; row: ChildRow | null }> {
  if (!UUID.test(childId)) return { facts: { child: null, membership: null, grant: null, pathHouseholdId }, row: null };
  const rows = await tx
    .select({
      id: childProfile.id,
      householdId: childProfile.householdId,
      preferredName: childProfile.preferredName,
      englishSupportStep: childProfile.englishSupportStep,
      archivedAt: childProfile.archivedAt,
      version: childProfile.version,
      membershipId: householdMembership.id,
      role: householdMembership.role,
      permission: childGrant.permission,
    })
    .from(childProfile)
    .leftJoin(household, and(eq(household.id, childProfile.householdId), eq(household.status, "active")))
    .leftJoin(
      householdMembership,
      and(eq(householdMembership.householdId, household.id), eq(householdMembership.userId, actor.userId), eq(householdMembership.status, "active")),
    )
    .leftJoin(childGrant, and(eq(childGrant.childId, childProfile.id), eq(childGrant.membershipId, householdMembership.id), isNull(childGrant.revokedAt)))
    .where(eq(childProfile.id, childId.toLowerCase()))
    .limit(1);
  const r = rows[0];
  if (!r) return { facts: { child: null, membership: null, grant: null, pathHouseholdId }, row: null };
  const facts: ChildFacts = {
    child: { householdId: r.householdId, archived: r.archivedAt !== null },
    membership: r.membershipId && r.role ? { role: r.role } : null,
    grant: r.role === "caregiver" && r.permission ? { permission: r.permission } : null,
    pathHouseholdId,
  };
  return { facts, row: r };
}

/** Enrollments of children of ONE household (tenant predicate explicit, as every query). */
async function enrollmentsOf(tx: ContextTx, householdId: string, childIds: string[]): Promise<EnrollmentRow[]> {
  if (childIds.length === 0) return [];
  return tx
    .select(enrollmentCols)
    .from(childEnrollment)
    .where(
      and(
        eq(childEnrollment.householdId, householdId.toLowerCase()),
        sql`${childEnrollment.childId} in (${sql.join(
          childIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`,
      ),
    )
    .orderBy(desc(childEnrollment.openedAt));
}

function summary(row: ChildRow, access: ChildSummary["access"], enrollments: EnrollmentRow[]): ChildSummary {
  const open = enrollments.find((e) => e.childId === row.id && e.closedAt === null) ?? null;
  return {
    id: row.id,
    householdId: row.householdId,
    preferredName: row.preferredName,
    englishSupportStep: row.englishSupportStep,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    version: row.version,
    activeEnrollment: open ? toEnrollmentView(open) : null,
    access,
  };
}

/* ------------------------------------------------------------------------- reads */
/** The actor's active membership of an active household (null = not a member -> 404). */
export async function myMembership(tx: ContextTx, actor: Identity, householdId: string): Promise<{ id: string; role: "owner" | "caregiver" } | null> {
  if (!UUID.test(householdId)) return null;
  const rows = await tx
    .select({ id: householdMembership.id, role: householdMembership.role })
    .from(householdMembership)
    .innerJoin(household, eq(household.id, householdMembership.householdId))
    .where(
      and(
        eq(householdMembership.householdId, householdId.toLowerCase()),
        eq(householdMembership.userId, actor.userId),
        eq(householdMembership.status, "active"),
        eq(household.status, "active"),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Children of one household that THIS adult may read: all of them for the owner, only
 * the granted ones for a caregiver (no count of the others is revealed). Ordered by
 * creation. null = not a member of that household (404).
 */
export async function listChildren(tx: ContextTx, actor: Identity, householdId: string): Promise<{ role: "owner" | "caregiver"; children: ChildSummary[] } | null> {
  const membership = await myMembership(tx, actor, householdId);
  if (!membership) return null;
  const base = tx
    .select({
      id: childProfile.id,
      householdId: childProfile.householdId,
      preferredName: childProfile.preferredName,
      englishSupportStep: childProfile.englishSupportStep,
      archivedAt: childProfile.archivedAt,
      version: childProfile.version,
      permission: childGrant.permission,
    })
    .from(childProfile)
    .leftJoin(childGrant, and(eq(childGrant.childId, childProfile.id), eq(childGrant.membershipId, membership.id), isNull(childGrant.revokedAt)));
  const rows =
    membership.role === "owner"
      ? await base.where(eq(childProfile.householdId, householdId.toLowerCase())).orderBy(asc(childProfile.createdAt), asc(childProfile.id))
      : await base
          .where(and(eq(childProfile.householdId, householdId.toLowerCase()), sql`${childGrant.id} is not null`))
          .orderBy(asc(childProfile.createdAt), asc(childProfile.id));
  const enrollments = await enrollmentsOf(
    tx,
    householdId,
    rows.map((r) => r.id),
  );
  return {
    role: membership.role,
    children: rows.map((r) => summary(r, membership.role === "owner" ? "owner" : (r.permission ?? "read"), enrollments)),
  };
}

export type ReadResult = { kind: "ok"; child: ChildDetail } | { kind: "denied"; status: Denial["status"]; code: Denial["code"] };

/** One child, its household derived from the row. Unreadable = the same 404 as unknown. */
export async function getChild(tx: ContextTx, actor: Identity, childId: string, pathHouseholdId?: string): Promise<ReadResult> {
  const { facts, row } = await loadFacts(tx, actor, childId, pathHouseholdId);
  const d = decideChildAction("child:read", facts);
  if (!d.allow) return { kind: "denied", status: d.status, code: d.code };
  const access = childAccess(facts);
  if (!row || !access) return { kind: "denied", status: 404, code: "not_found" };
  const enrollments = await enrollmentsOf(tx, row.householdId, [row.id]);
  return {
    kind: "ok",
    child: {
      ...summary(row, access, enrollments),
      previousEnrollments: enrollments.filter((e) => e.closedAt !== null).map(toEnrollmentView),
    },
  };
}

/* --------------------------------------------------------------------- mutations */
async function lockActor(tx: ContextTx, actor: Identity): Promise<boolean> {
  const me = await tx.select({ status: authUser.status, emailVerified: authUser.emailVerified }).from(authUser).where(eq(authUser.id, actor.userId)).for("update");
  return me[0]?.status === "active" && me[0].emailVerified === true;
}

/** Re-reads the child under a row lock (owner path only: the lock needs the UPDATE policy). */
async function lockChild(tx: ContextTx, childId: string): Promise<{ version: number; archivedAt: Date | null; householdId: string } | null> {
  const rows = await tx
    .select({ version: childProfile.version, archivedAt: childProfile.archivedAt, householdId: childProfile.householdId })
    .from(childProfile)
    .where(eq(childProfile.id, childId.toLowerCase()))
    .for("update");
  return rows[0] ?? null;
}

async function openEnrollment(tx: ContextTx, householdId: string, childId: string): Promise<EnrollmentRow & { yearStart: string; yearEnd: string } | null> {
  const rows = await tx
    .select({ ...enrollmentCols, yearStart: childEnrollment.yearStart, yearEnd: childEnrollment.yearEnd })
    .from(childEnrollment)
    .where(and(eq(childEnrollment.householdId, householdId.toLowerCase()), eq(childEnrollment.childId, childId.toLowerCase()), isNull(childEnrollment.closedAt)))
    .limit(1);
  return rows[0] ?? null;
}

const UNAUTHENTICATED: Refusal = { kind: "denied", status: 401, code: "unauthenticated" };

function refusalOf(d: Denial): Refusal | null {
  if (d.code === "child_archived" || d.code === "child_not_archived") return { kind: "conflict", code: d.code };
  if (d.code === "not_found") return { kind: "denied", status: 404, code: "not_found" };
  if (d.code === "forbidden") return { kind: "denied", status: 403, code: "forbidden" };
  if (d.code === "unauthenticated") return UNAUTHENTICATED;
  return null;
}

/**
 * Why a write on an existing child did not happen, on CURRENT facts (new statements of
 * the request transaction): the context first (revoked/expired session, suspended
 * adult: 401), then exactly the decision a fresh request would get (hidden child: the
 * same 404 as an unknown id; read-only caregiver: 403; archive state: 409), then the
 * version. null = no known cause (500). Not audited: the throw rolls the request back.
 */
function childDiagnosis(tx: ContextTx, actor: Identity, childId: string, action: ChildAction, expectedVersion: number): Diagnose {
  return async () => {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    const { facts, row } = await loadFacts(tx, actor, childId);
    const d = decideChildAction(action, facts);
    if (!d.allow) return refusalOf(d);
    if (row && row.version !== expectedVersion) return { kind: "conflict", code: "version_conflict", currentVersion: row.version };
    return null;
  };
}

/** Same for a creation in a household: context, then the owner membership. */
function createDiagnosis(tx: ContextTx, actor: Identity, householdId: string): Diagnose {
  return async () => {
    if (!(await contextUser(tx))) return UNAUTHENTICATED;
    const d = decideChildCreate(await myMembership(tx, actor, householdId));
    return d.allow ? null : refusalOf(d);
  };
}

/** One guarded UPDATE ... RETURNING that must write exactly one row; returns that row. */
async function updateOne<T>(tx: ContextTx, diagnose: Diagnose, write: (sp: ContextTx) => Promise<T[]>): Promise<T> {
  const rows = await guardedWrite(tx, write, diagnose);
  await expectWritten(rows.length, 1, diagnose);
  return rows[0]!;
}

/** One guarded INSERT that must write exactly one row. */
async function insertOne(tx: ContextTx, diagnose: Diagnose, write: (sp: ContextTx) => Promise<unknown>): Promise<void> {
  const result = await guardedWrite(tx, write, diagnose);
  await expectWritten(writtenRows(result), 1, diagnose);
}

/**
 * Shared guard of every change: decision on current facts, then the row lock, then the
 * optimistic version and archive state re-read under that lock. Passing it does NOT
 * authorise the writes that follow: the context may change while the request waits for
 * the lock or between statements, so every write is still checked (./mutation.ts).
 */
async function guardChange(
  tx: ContextTx,
  actor: Identity,
  childId: string,
  action: ChildAction,
  expectedVersion: number,
  requestId: string,
): Promise<{ ok: true; householdId: string; childId: string } | { ok: false; result: MutationResult<never> }> {
  const { facts } = await loadFacts(tx, actor, childId);
  const d = decideChildAction(action, facts);
  if (!d.allow) {
    // A readable child refused to this adult (read-only caregiver) is worth an audit
    // event; unreadable ids are not (they could be probes of other households).
    if (d.status === 403) {
      await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action: auditActionFor(action), outcome: "denied", targetType: "child", targetId: childId.toLowerCase(), reason: "forbidden", requestId });
    }
    if (d.code === "child_archived" || d.code === "child_not_archived") return { ok: false, result: { kind: "conflict", code: d.code } };
    return { ok: false, result: { kind: "denied", status: d.status, code: d.code } };
  }
  const locked = await lockChild(tx, childId);
  if (!locked) return { ok: false, result: (await childDiagnosis(tx, actor, childId, action, expectedVersion)()) ?? { kind: "denied", status: 404, code: "not_found" } };
  if (locked.version !== expectedVersion) return { ok: false, result: { kind: "conflict", code: "version_conflict", currentVersion: locked.version } };
  // Re-decided on the locked row (it may have been archived/restored meanwhile).
  const again = decideChildAction(action, { ...facts, child: { householdId: locked.householdId, archived: locked.archivedAt !== null } });
  if (!again.allow) {
    if (again.code === "child_archived" || again.code === "child_not_archived") return { ok: false, result: { kind: "conflict", code: again.code } };
    return { ok: false, result: { kind: "denied", status: again.status, code: again.code } };
  }
  return { ok: true, householdId: locked.householdId, childId: childId.toLowerCase() };
}

function auditActionFor(action: ChildAction): string {
  switch (action) {
    case "child:update":
      return "child.updated";
    case "child:enrollment_change":
      return "child.enrollment_changed";
    case "child:archive":
      return "child.archived";
    case "child:restore":
      return "child.restored";
    default:
      return "child.read";
  }
}

/**
 * Creates a child profile and its first (open) enrollment, atomically, with audit and
 * idempotency record. Owner only. Same key + same body replays; same key + other body 409.
 * Every refusal returned as a value happens BEFORE the first write; after it, a refusal
 * is thrown (MutationAborted) and nothing of the request is kept.
 */
export async function createChild(
  tx: ContextTx,
  actor: Identity,
  householdId: string,
  input: CreateChildBody,
  idempotencyKey: string,
  requestId: string,
): Promise<MutationResult<ChildCreated>> {
  if (!(await lockActor(tx, actor))) return { kind: "denied", status: 401, code: "unauthenticated" };
  const membership = await myMembership(tx, actor, householdId);
  const d = decideChildCreate(membership);
  if (!d.allow) {
    if (d.status === 403) await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action: "child.created", outcome: "denied", targetType: "household", targetId: householdId.toLowerCase(), reason: "forbidden", requestId });
    return { kind: "denied", status: d.status, code: d.code };
  }
  const hid = householdId.toLowerCase();
  const scope: Scope = { actorUserId: actor.userId, householdId: hid, operation: CREATE_CHILD, resourceKey: "", key: idempotencyKey };
  const fp = fingerprint(CREATE_CHILD, input);
  const existing = await findRecord(tx, scope);
  if (existing) {
    if (existing.fingerprint !== fp) return { kind: "conflict", code: "idempotency_key_reused" };
    return { kind: "replayed", status: existing.response.status, body: existing.response.body };
  }
  const year = yearById(input.academicYear);
  if (!year) return { kind: "invalid", code: "date_outside_year" };
  const childId = randomUUID();
  const enrollmentId = randomUUID();
  const diagnose = createDiagnosis(tx, actor, hid);
  // Server-generated ids, no RETURNING needed (visibility of new rows is the owner's).
  await insertOne(tx, diagnose, (sp) => sp.insert(childProfile).values({ id: childId, householdId: hid, preferredName: input.preferredName, createdByUserId: actor.userId }));
  await insertOne(tx, diagnose, (sp) =>
    sp.insert(childEnrollment).values({
      id: enrollmentId,
      householdId: hid,
      childId,
      academicYearId: year.id,
      yearStart: year.start,
      yearEnd: year.end,
      level: input.level,
      startDate: input.startDate,
      createdByUserId: actor.userId,
    }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "child.created",
    outcome: "success",
    targetType: "child",
    targetId: childId,
    requestId,
    metadata: { householdId: hid, enrollmentId, level: input.level, academicYear: year.id },
  });
  const body: ChildCreated = { child: { id: childId, version: 1 }, enrollment: { id: enrollmentId, level: input.level } };
  // Last write of the request: a context revoked meanwhile refuses it (and so everything).
  await insertOne(tx, diagnose, (sp) => storeRecord(sp, scope, fp, { status: 201, body }));
  return { kind: "ok", status: 201, body };
}

/**
 * Edits permitted fields (and the open enrollment's start date). Owner only. Returns the
 * version PostgreSQL actually wrote; nothing is reported that was not written.
 */
export async function updateChild(tx: ContextTx, actor: Identity, childId: string, input: UpdateChildBody, requestId: string): Promise<MutationResult<{ version: number }>> {
  const g = await guardChange(tx, actor, childId, "child:update", input.expectedVersion, requestId);
  if (!g.ok) return g.result;
  const changed: string[] = [];
  // Every refusal returned as a value is decided before the first write.
  const diagnose = childDiagnosis(tx, actor, g.childId, "child:update", input.expectedVersion);
  const startDate = input.startDate;
  const open = startDate !== undefined ? await openEnrollment(tx, g.householdId, g.childId) : null;
  if (startDate !== undefined) {
    // No visible open enrollment after the lock: a context changed meanwhile hides it
    // too, so the cause is diagnosed (never an invented conflict).
    if (!open) return (await diagnose()) ?? { kind: "conflict", code: "version_conflict", currentVersion: input.expectedVersion };
    if (startDate !== null && !dayWithinYear(startDate, { start: open.yearStart, end: open.yearEnd })) return { kind: "invalid", code: "date_outside_year" };
  }
  if (open && startDate !== undefined) {
    await updateOne(tx, diagnose, (sp) =>
      sp
        .update(childEnrollment)
        .set({ startDate })
        .where(and(eq(childEnrollment.id, open.id), eq(childEnrollment.childId, g.childId), eq(childEnrollment.householdId, g.householdId), isNull(childEnrollment.closedAt)))
        .returning({ id: childEnrollment.id }),
    );
    changed.push("start_date");
  }
  const set: Partial<typeof childProfile.$inferInsert> = {};
  if (input.preferredName !== undefined) {
    set.preferredName = input.preferredName;
    changed.push("preferred_name");
  }
  if (input.englishSupportStep !== undefined) {
    set.englishSupportStep = input.englishSupportStep;
    changed.push("english_support_step");
  }
  const written = await updateOne(tx, diagnose, (sp) =>
    sp
      .update(childProfile)
      .set({ ...set, version: input.expectedVersion + 1 })
      .where(and(eq(childProfile.id, g.childId), eq(childProfile.householdId, g.householdId), eq(childProfile.version, input.expectedVersion)))
      .returning({ version: childProfile.version }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "child.updated",
    outcome: "success",
    targetType: "child",
    targetId: g.childId,
    requestId,
    metadata: { householdId: g.householdId, changed: changed.join(",") },
  });
  return { kind: "ok", status: 200, body: { version: written.version } };
}

/**
 * School-level (or year) transition: closes the open enrollment and opens a new one in
 * one transaction. The closed enrollment stays as immutable history. Owner only. If any
 * of the three writes is refused, none of them is kept (and nothing is audited).
 */
export async function changeEnrollment(
  tx: ContextTx,
  actor: Identity,
  childId: string,
  input: ChangeEnrollmentBody,
  requestId: string,
): Promise<MutationResult<{ version: number; enrollment: { id: string; level: "PS" | "GS" }; closedEnrollmentId: string | null }>> {
  const g = await guardChange(tx, actor, childId, "child:enrollment_change", input.expectedVersion, requestId);
  if (!g.ok) return g.result;
  const year = yearById(input.academicYear);
  if (!year) return { kind: "invalid", code: "date_outside_year" };
  const diagnose = childDiagnosis(tx, actor, g.childId, "child:enrollment_change", input.expectedVersion);
  const open = await openEnrollment(tx, g.householdId, g.childId);
  if (!open) {
    // Hidden by a context changed meanwhile? Then refuse now, before any write.
    const refusal = await diagnose();
    if (refusal) return refusal;
  }
  if (open && open.level === input.level && open.academicYearId === year.id) return { kind: "invalid", code: "same_level" };
  if (open) {
    await updateOne(tx, diagnose, (sp) =>
      sp
        .update(childEnrollment)
        .set({ closedAt: sql`now()`, closeReason: open.academicYearId === year.id ? "level_change" : "year_change" })
        .where(and(eq(childEnrollment.id, open.id), eq(childEnrollment.childId, g.childId), eq(childEnrollment.householdId, g.householdId), isNull(childEnrollment.closedAt)))
        .returning({ id: childEnrollment.id }),
    );
  }
  const enrollmentId = randomUUID();
  await insertOne(tx, diagnose, (sp) =>
    sp.insert(childEnrollment).values({
      id: enrollmentId,
      householdId: g.householdId,
      childId: g.childId,
      academicYearId: year.id,
      yearStart: year.start,
      yearEnd: year.end,
      level: input.level,
      startDate: input.startDate,
      createdByUserId: actor.userId,
    }),
  );
  const written = await updateOne(tx, diagnose, (sp) =>
    sp
      .update(childProfile)
      .set({ version: input.expectedVersion + 1 })
      .where(and(eq(childProfile.id, g.childId), eq(childProfile.householdId, g.householdId), eq(childProfile.version, input.expectedVersion)))
      .returning({ version: childProfile.version }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "child.enrollment_changed",
    outcome: "success",
    targetType: "child",
    targetId: g.childId,
    requestId,
    metadata: { householdId: g.householdId, closedEnrollmentId: open?.id ?? null, enrollmentId, level: input.level, academicYear: year.id },
  });
  return { kind: "ok", status: 201, body: { version: written.version, enrollment: { id: enrollmentId, level: input.level }, closedEnrollmentId: open?.id ?? null } };
}

/** Archive (reversible; nothing is deleted) or restore. Owner only. */
export async function setArchived(
  tx: ContextTx,
  actor: Identity,
  childId: string,
  archived: boolean,
  expectedVersion: number,
  requestId: string,
): Promise<MutationResult<{ version: number; archivedAt: string | null }>> {
  const action: ChildAction = archived ? "child:archive" : "child:restore";
  const g = await guardChange(tx, actor, childId, action, expectedVersion, requestId);
  if (!g.ok) return g.result;
  const written = await updateOne(tx, childDiagnosis(tx, actor, g.childId, action, expectedVersion), (sp) =>
    sp
      .update(childProfile)
      .set({ archivedAt: archived ? sql`now()` : null, version: expectedVersion + 1 })
      .where(and(eq(childProfile.id, g.childId), eq(childProfile.householdId, g.householdId), eq(childProfile.version, expectedVersion)))
      .returning({ version: childProfile.version, archivedAt: childProfile.archivedAt }),
  );
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: archived ? "child.archived" : "child.restored",
    outcome: "success",
    targetType: "child",
    targetId: g.childId,
    requestId,
    metadata: { householdId: g.householdId },
  });
  return { kind: "ok", status: 200, body: { version: written.version, archivedAt: written.archivedAt ? written.archivedAt.toISOString() : null } };
}
