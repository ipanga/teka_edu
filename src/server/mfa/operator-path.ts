/**
 * Phase 4 Stage 4.0, Root C1 (owner A2 decision 2026-11-08, all-factor-loss policy): the
 * operator-only MFA paths (an operator authorisation row turning a sign-in challenge into a
 * `replacement` challenge, with a LEGACY recovery code or with no code at all) exist ONLY for
 * fictional fixtures. They are open only when BOTH server-derived facts hold:
 *   - the SQL class of THIS database (migration 0022 public.teka_database_purpose_class(),
 *     EXECUTE granted to teka_app; re-read for every request, never cached) is exactly
 *     'fictional_fixture' (an unsealed, strictly disposable database). Never
 *     'canonical_rehearsal', 'canonical_local' or 'closed';
 *   - the adult's stored address, read under the per-adult lock, is a fictional `.test` one.
 * No request field, header, cookie, environment variable or role chooses this: a raw
 * authorisation row is never enough on a canonical-shaped database or for a genuine address.
 * A schema without the 0022 class helper is closed (no legacy fallback here).
 *
 * This is an APPLICATION control. A trusted database superuser or migrator can always alter
 * the database (R94); nothing here claims that power is technically absent.
 */
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client";

export type MfaPurposeClass = "fictional_fixture" | "canonical_rehearsal" | "canonical_local" | "closed";

/** The same fictional-address rule as the local operator commands (lowercase, `.test`). */
const FICTIONAL_ADDRESS = /^[^\s@]+@[^\s@]+\.test$/;

/** Pure predicate: the fictional-fixture class AND a fictional address. */
export function operatorPathPermitted(purposeClass: string | null | undefined, email: string | null | undefined): boolean {
  return purposeClass === "fictional_fixture" && typeof email === "string" && FICTIONAL_ADDRESS.test(email);
}

/**
 * The SQL class of this database for this request. The catalog is read first so that no
 * undefined function is ever called; a missing helper or purpose table is "closed". Plain
 * reads only (no row lock, no clock decision).
 */
export async function mfaPurposeClass(tx: Tx): Promise<MfaPurposeClass> {
  const facts = await tx.execute<{ c: boolean; t: boolean }>(sql`
    select to_regprocedure('public.teka_database_purpose_class()') is not null as c,
           to_regclass('public.database_purpose') is not null as t`);
  const f = facts.rows[0];
  if (f?.c !== true || f.t !== true) return "closed";
  const r = await tx.execute<{ c: string | null }>(sql`select public.teka_database_purpose_class() as c`);
  const c = r.rows[0]?.c;
  return c === "fictional_fixture" || c === "canonical_rehearsal" || c === "canonical_local" ? c : "closed";
}

/** Whether the fixture-only operator path is open for this adult on this database. */
export async function operatorPathOpen(tx: Tx, email: string): Promise<boolean> {
  if (!FICTIONAL_ADDRESS.test(email)) return false;
  return operatorPathPermitted(await mfaPurposeClass(tx), email);
}
