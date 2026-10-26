/**
 * Household services. Pages and /api/v1 handlers call these functions with the actor
 * resolved for the current request and the request-context transaction (ContextTx);
 * no business rule lives in a page or a handler. Every query also names the actor
 * explicitly (application authorisation first; row-level security is the second layer).
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import { contextUser, type ContextTx } from "../db/context";
import { authSession, authUser, household, householdMembership, staffRoleGrant } from "../db/schema";
import { recordAudit } from "./audit";
import { findRecord, fingerprint, storeRecord, type Scope } from "./idempotency";
import { expectWritten, guardedWrite, writtenRows, type Refusal } from "./mutation";
import type { CreateHouseholdBody, HouseholdCreated, HouseholdView } from "@/shared/contracts/households";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CREATE_INITIAL_HOUSEHOLD = "household.create_initial";

function toView(row: { id: string; displayName: string | null; createdAt: Date; version: number; role: "owner" | "caregiver" }): HouseholdView {
  return { id: row.id, displayName: row.displayName, createdAt: row.createdAt.toISOString(), myRole: row.role, version: row.version };
}

/** Households where the actor has an active membership (own data only). */
export async function listMyHouseholds(db: ContextTx, actor: Identity): Promise<HouseholdView[]> {
  const rows = await db
    .select({ id: household.id, displayName: household.displayName, createdAt: household.createdAt, version: household.version, role: householdMembership.role })
    .from(householdMembership)
    .innerJoin(household, eq(household.id, householdMembership.householdId))
    .where(and(eq(householdMembership.userId, actor.userId), eq(householdMembership.status, "active"), eq(household.status, "active")))
    .orderBy(asc(household.createdAt));
  return rows.map(toView);
}

/**
 * One household, resolved from the database for this actor. Unknown ids, malformed ids,
 * other adults' households and inactive memberships are indistinguishable (null -> 404).
 */
export async function getHouseholdForActor(db: ContextTx, actor: Identity, householdId: string): Promise<HouseholdView | null> {
  if (!UUID.test(householdId)) return null;
  const rows = await db
    .select({ id: household.id, displayName: household.displayName, createdAt: household.createdAt, version: household.version, role: householdMembership.role })
    .from(household)
    .innerJoin(householdMembership, eq(householdMembership.householdId, household.id))
    .where(
      and(
        eq(household.id, householdId),
        eq(household.status, "active"),
        eq(householdMembership.userId, actor.userId),
        eq(householdMembership.status, "active"),
      ),
    )
    .limit(1);
  return rows[0] ? toView(rows[0]) : null;
}

/** Number of active adults of a household the actor is an active member of (else null). */
export async function countActiveMembers(db: ContextTx, actor: Identity, householdId: string): Promise<number | null> {
  if (!(await getHouseholdForActor(db, actor, householdId))) return null;
  const r = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(householdMembership)
    .where(and(eq(householdMembership.householdId, householdId), eq(householdMembership.status, "active")));
  return r[0]?.n ?? 0;
}

export type CreateResult =
  | { kind: "created"; status: 201; body: HouseholdCreated }
  | { kind: "replayed"; status: number; body: unknown }
  | { kind: "conflict"; code: "idempotency_key_reused" | "initial_household_exists" }
  | { kind: "denied"; code: "unauthenticated" | "email_unverified" | "account_suspended" | "staff_access_disabled" };

/**
 * Initial household provisioning, atomically: household + active owner membership +
 * audit + idempotency record, in the request-context transaction `tx`.
 *
 * Concurrency: the actor's user row is locked FOR UPDATE first, so every creation by the
 * same adult (any key, any device) is serialised; eligibility (status, verification,
 * existing owned household) is then re-read inside the transaction. Same key + same body
 * replays the stored response; same key + different body is 409.
 *
 * Row-level security: the household id is generated here and the insert has no
 * RETURNING (the new household is not yet visible to its creator: visibility comes with
 * the owner membership, which the bootstrap policy allows only for an empty household
 * created by the context adult).
 */
export async function createInitialHousehold(
  tx: ContextTx,
  actor: Identity,
  input: CreateHouseholdBody,
  idempotencyKey: string,
  requestId: string,
): Promise<CreateResult> {
  const scope: Scope = { actorUserId: actor.userId, householdId: null, operation: CREATE_INITIAL_HOUSEHOLD, resourceKey: "", key: idempotencyKey };
  const fp = fingerprint(CREATE_INITIAL_HOUSEHOLD, input);

  const locked = await tx
    .select({ status: authUser.status, emailVerified: authUser.emailVerified })
    .from(authUser)
    .where(eq(authUser.id, actor.userId))
    .for("update");
  const me = locked[0];
  if (!me) return { kind: "denied", code: "unauthenticated" } as const;
  if (me.status !== "active") return { kind: "denied", code: "account_suspended" } as const;
  if (!me.emailVerified) return { kind: "denied", code: "email_unverified" } as const;
  // The actor was resolved before this transaction. Staff provisioning locks the same
  // adult row, inserts the grant and deletes the adult's sessions in one transaction,
  // so after the lock both are re-read: a grant or a revoked session committed in
  // between stops the creation.
  const session = await tx.select({ id: authSession.id }).from(authSession).where(and(eq(authSession.id, actor.sessionId), eq(authSession.userId, actor.userId))).limit(1);
  if (session.length === 0) return { kind: "denied", code: "unauthenticated" } as const;
  const grants = await tx.select({ id: staffRoleGrant.id }).from(staffRoleGrant).where(and(eq(staffRoleGrant.userId, actor.userId), isNull(staffRoleGrant.revokedAt))).limit(1);
  if (grants.length > 0) return { kind: "denied", code: "staff_access_disabled" } as const;

  const existing = await findRecord(tx, scope);
  if (existing) {
    if (existing.fingerprint !== fp) return { kind: "conflict", code: "idempotency_key_reused" } as const;
    return { kind: "replayed", status: existing.response.status, body: existing.response.body } as const;
  }

  const owned = await tx
    .select({ id: householdMembership.id })
    .from(householdMembership)
    .where(and(eq(householdMembership.userId, actor.userId), eq(householdMembership.role, "owner"), eq(householdMembership.status, "active")))
    .limit(1);
  // Same rule as decideInitialHousehold, re-evaluated on locked, current rows.
  if (owned.length > 0) {
    await recordAudit(tx, { actorType: "adult", actorUserId: actor.userId, action: "household.create_initial", outcome: "denied", reason: "initial_household_exists", requestId });
    return { kind: "conflict", code: "initial_household_exists" } as const;
  }

  const h = { id: randomUUID(), version: 1 };
  // Every write must happen; a context revoked while the request runs makes row-level
  // security refuse the next insert, thrown as 401 (src/server/services/mutation.ts):
  // nothing of the request is kept.
  const diagnose = async (): Promise<Refusal | null> => ((await contextUser(tx)) ? null : { kind: "denied", status: 401, code: "unauthenticated" });
  const insertOne = async (write: (sp: ContextTx) => Promise<unknown>) => expectWritten(writtenRows(await guardedWrite(tx, write, diagnose)), 1, diagnose);
  await insertOne((sp) => sp.insert(household).values({ id: h.id, displayName: input.displayName, createdByUserId: actor.userId }));
  await insertOne((sp) => sp.insert(householdMembership).values({ householdId: h.id, userId: actor.userId, role: "owner", status: "active" }));
  await recordAudit(tx, {
    actorType: "adult",
    actorUserId: actor.userId,
    action: "household.create_initial",
    outcome: "success",
    targetType: "household",
    targetId: h.id,
    requestId,
  });
  const body: HouseholdCreated = { id: h.id, role: "owner", version: h.version };
  await insertOne((sp) => storeRecord(sp, scope, fp, { status: 201, body }));
  // Deferred constraint trigger (exactly one active owner) is checked here, inside the
  // request transaction (it runs as teka_authz and sees the rows whatever RLS shows).
  await tx.execute(sql`set constraints all immediate`);
  return { kind: "created", status: 201, body } as const;
}
