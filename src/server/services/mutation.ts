/**
 * Protected writes of the household zone (Phase 3B.1 correction B1-MUTATION-REVOCATION-01).
 *
 * Under READ COMMITTED every statement takes a new snapshot, and row-level security
 * re-validates the request context on every statement (migration 0004). A session
 * revoked, an adult suspended or a household/membership changed by a transaction that
 * commits WHILE a request runs (e.g. while it waits for a row lock) is therefore seen by
 * the request's next statement: an UPDATE then silently matches 0 rows, an INSERT fails
 * its WITH CHECK (SQLSTATE 42501). Neither may be reported as a success.
 *
 * Rules applied by every service write:
 * - each UPDATE states how many rows it must write (RETURNING) and expectWritten() checks
 *   it; each INSERT runs through guardedWrite() (a savepoint, so a policy refusal can be
 *   diagnosed in the still-usable request transaction);
 * - a mismatch is diagnosed on CURRENT facts (a new statement: context first, then the
 *   same decision a fresh request would get) and THROWN as MutationAborted. The throw
 *   leaves the request transaction, which rolls back EVERY write of the request (other
 *   rows, history, audit, idempotency record): nothing partial is ever committed;
 * - only MutationAborted is mapped to a refusal at the transaction boundary
 *   (src/server/http/route.ts). A mismatch without a diagnosable cause, and any other SQL
 *   error, stays a 500: an unrelated failure is never presented as an authorisation one.
 */
import type { ContextTx } from "../db/context";

/** A refusal decided on current facts (same shapes as the services' result values). */
export type Refusal =
  | { kind: "denied"; status: 401 | 403 | 404; code: "unauthenticated" | "forbidden" | "not_found" }
  | { kind: "conflict"; code: "version_conflict"; currentVersion: number }
  | { kind: "conflict"; code: "child_archived" | "child_not_archived" };

/**
 * Phase 3B.2 (invitations, members, grants): the same rules apply to every new write;
 * these services may also refuse with the invitation and membership codes.
 */
export type HouseholdRefusal =
  | Refusal
  | { kind: "denied"; status: 403; code: "invitation_wrong_account" }
  | { kind: "denied"; status: 404; code: "invitation_invalid" }
  | { kind: "denied"; status: 410; code: "invitation_expired" | "invitation_revoked" | "invitation_used" }
  | {
      kind: "conflict";
      code: "already_member" | "invitation_pending" | "invitation_not_pending" | "invitation_grants_stale" | "last_owner" | "not_caregiver" | "member_not_active";
    };

/** Diagnoses an unexpected write outcome; null = no known cause (the write stays a 500). */
export type Diagnose<R extends HouseholdRefusal = Refusal> = () => Promise<R | null>;

export class MutationAborted extends Error {
  constructor(readonly refusal: HouseholdRefusal) {
    super(`protected write aborted: ${refusal.code}`);
    this.name = "MutationAborted";
  }
}

/** Throws (rolling the whole request back) unless exactly `expected` rows were written. */
export async function expectWritten<R extends HouseholdRefusal>(written: number, expected: number, diagnose: Diagnose<R>): Promise<void> {
  if (written === expected) return;
  const refusal = await diagnose();
  if (refusal) throw new MutationAborted(refusal);
  throw new Error(`protected write affected ${written} row(s), expected ${expected}`);
}

/** SQLSTATE 42501: a row-level-security WITH CHECK refusal (or a missing privilege). */
function isPolicyRefusal(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 4; cur = (cur as { cause?: unknown }).cause, depth++) {
    if ((cur as { code?: unknown }).code === "42501") return true;
  }
  return false;
}

/**
 * Runs an INSERT in a savepoint. A 42501 refusal is diagnosed in the request transaction
 * (usable again after the savepoint rollback) and thrown as MutationAborted; with no
 * diagnosable cause (e.g. a missing grant, a code defect) the original error is rethrown.
 * Any other error is rethrown untouched. Either way the request transaction rolls back.
 */
export async function guardedWrite<T, R extends HouseholdRefusal = Refusal>(tx: ContextTx, write: (sp: ContextTx) => Promise<T>, diagnose: Diagnose<R>): Promise<T> {
  try {
    return await tx.transaction(async (sp) => write(sp as ContextTx));
  } catch (e) {
    if (!isPolicyRefusal(e)) throw e;
    const refusal = await diagnose();
    if (refusal) throw new MutationAborted(refusal);
    throw e;
  }
}

/**
 * A guarded write (savepoint, policy refusal diagnosed) that must affect exactly
 * `expected` rows (RETURNING array or driver row count); otherwise the diagnosed refusal is
 * thrown, or a plain error (500). Returns the write's result (e.g. the RETURNING rows).
 */
export async function writeExactly<T>(tx: ContextTx, expected: number, diagnose: Diagnose<HouseholdRefusal>, write: (sp: ContextTx) => Promise<T>): Promise<T> {
  const result = await guardedWrite(tx, write, diagnose);
  await expectWritten(writtenRows(result), expected, diagnose);
  return result;
}

/** Number of rows of an INSERT/UPDATE result (count, RETURNING array or driver result). */
export function writtenRows(result: unknown): number {
  if (typeof result === "number") return result;
  if (Array.isArray(result)) return result.length;
  const n = (result as { rowCount?: number | null } | null)?.rowCount;
  return typeof n === "number" ? n : 0;
}
