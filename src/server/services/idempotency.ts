/**
 * Narrow idempotency support for creation POSTs (Phase 3A: initial household).
 * All functions run inside the caller's transaction, after the actor row lock.
 */
import { createHash } from "node:crypto";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import { idempotencyRecord } from "../db/schema";

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseIdempotencyKey(header: string | null): string | null {
  if (!header) return null;
  const v = header.trim().toLowerCase();
  return UUID.test(v) ? v : null;
}

/** Stable fingerprint of the operation and its validated, normalised input. */
export function fingerprint(operation: string, input: unknown): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical((value as Record<string, unknown>)[k])]));
    }
    return value;
  };
  return createHash("sha256").update(JSON.stringify([operation, canonical(input)])).digest("hex");
}

export type Scope = { actorUserId: string; householdId: string | null; operation: string; resourceKey: string; key: string };

export type StoredResponse = { status: number; body: unknown };

/** Finds a live record for the scope. Expired records are removed first. */
export async function findRecord(tx: Tx, s: Scope): Promise<{ fingerprint: string; response: StoredResponse } | null> {
  const where = and(
    eq(idempotencyRecord.actorUserId, s.actorUserId),
    s.householdId === null ? isNull(idempotencyRecord.householdId) : eq(idempotencyRecord.householdId, s.householdId),
    eq(idempotencyRecord.operation, s.operation),
    eq(idempotencyRecord.resourceKey, s.resourceKey),
    eq(idempotencyRecord.idempotencyKey, s.key),
  );
  await tx.delete(idempotencyRecord).where(and(where, lte(idempotencyRecord.expiresAt, sql`now()`)));
  const rows = await tx.select().from(idempotencyRecord).where(where).limit(1);
  const row = rows[0];
  if (!row) return null;
  return { fingerprint: row.requestFingerprint, response: { status: row.responseStatus, body: row.responseBody } };
}

/**
 * Phase 3C.2 (learning writes): READ-ONLY lookup of a LIVE record of exactly this scope.
 * Unlike findRecord it never deletes: a replay, a refusal or any other path that writes
 * nothing leaves the database byte-identical (expired rows are neither returned nor
 * removed here; see storeRecordReplacingExpired).
 */
export async function findLiveRecord(tx: Tx, s: Scope): Promise<{ fingerprint: string; response: StoredResponse } | null> {
  const rows = await tx
    .select()
    .from(idempotencyRecord)
    .where(and(scopeWhere(s), sql`${idempotencyRecord.expiresAt} > now()`))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { fingerprint: row.requestFingerprint, response: { status: row.responseStatus, body: row.responseBody } };
}

/**
 * Phase 3C.2: stores the response of a genuinely NEW successful write. Only an EXPIRED record
 * of exactly this scope (same actor, household, operation, resource and key) is removed
 * first, inside the caller's successful transaction (never a table-wide purge); a refusal
 * thrown later rolls the removal back with everything else. Returns the rows written (1).
 */
export async function storeRecordReplacingExpired(tx: Tx, s: Scope, fp: string, response: StoredResponse): Promise<number> {
  await tx.delete(idempotencyRecord).where(and(scopeWhere(s), lte(idempotencyRecord.expiresAt, sql`now()`)));
  return storeRecord(tx, s, fp, response);
}

function scopeWhere(s: Scope) {
  return and(
    eq(idempotencyRecord.actorUserId, s.actorUserId),
    s.householdId === null ? isNull(idempotencyRecord.householdId) : eq(idempotencyRecord.householdId, s.householdId),
    eq(idempotencyRecord.operation, s.operation),
    eq(idempotencyRecord.resourceKey, s.resourceKey),
    eq(idempotencyRecord.idempotencyKey, s.key),
  );
}

/** Stores the response of a completed creation; returns the number of rows written (1). */
export async function storeRecord(tx: Tx, s: Scope, fp: string, response: StoredResponse): Promise<number> {
  const r = await tx.insert(idempotencyRecord).values({
    actorUserId: s.actorUserId,
    householdId: s.householdId,
    operation: s.operation,
    resourceKey: s.resourceKey,
    idempotencyKey: s.key,
    requestFingerprint: fp,
    responseStatus: response.status,
    responseBody: response.body,
    // Database clock for both created_at and expires_at (the CHECK compares them).
    expiresAt: sql`now() + make_interval(secs => ${IDEMPOTENCY_TTL_MS / 1000})`,
  });
  return r.rowCount ?? 0;
}
