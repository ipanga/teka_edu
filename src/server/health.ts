import type { Pool } from "pg";
import { getEnv } from "./config/env";
import { PRODUCTION_DATABASE } from "./config/production";
import { getDbHandle } from "./db/client";

const SHA = /^[0-9a-f]{40}$/;

/** The release commit baked into the image (Dockerfile ARG TEKA_RELEASE_SHA); "unknown" when absent or malformed. */
export function releaseSha(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const v = env.TEKA_RELEASE_SHA;
  return v && SHA.test(v) ? v : "unknown";
}

/**
 * The schema level this code expects (migration 0023 public.teka_schema_release(); unit-pinned to the 0023 journal
 * tag and SQL constant). This is the LEGACY schema marker: V2 Phase 02 migration 0024 is additive and only introduces
 * the separate V2 schema, so it neither redefines the SQL constant nor changes this value (pinned in
 * tests/unit/production-purpose.test.ts). A later migration that changes the legacy schema replaces the SQL constant
 * and this value together.
 */
export const EXPECTED_SCHEMA_RELEASE = "0023_production_purpose";

/** Client-side bound of one probe; the SQL statement_timeout below bounds the server side. */
export const READINESS_TIMEOUT_MS = 2_000;
const READINESS_STATEMENT_TIMEOUT_MS = 1_500;
/** A completed result is reused for this long: a burst of probes costs at most one database round trip. */
export const READINESS_REUSE_MS = 1_000;

export type ReadinessFacts = {
  database: string | null;
  currentUser: string | null;
  sessionUser: string | null;
  privileged: boolean | null;
  purposeClass: string | null;
  schemaRelease: string | null;
  /** How many of V2_REQUIRED_OBJECTS the catalog shows (null when the probe could not tell). */
  v2Objects: number | null;
};

/**
 * Phase 08 (gate R05): the V2 migrations 0024-0032 never change the LEGACY marker above, so the marker alone cannot see a
 * database where they are missing. This build's code needs them (ROLLBACK.md: never run 07-D.1+ code on a database
 * without 0031), so a production readiness probe also requires ONE characteristic object of EACH of those migrations,
 * read from the catalog only (pg_class / pg_proc + pg_namespace: readable by any role, no USAGE needed, no table read).
 * It is a PRESENCE check (an additive later migration keeps this build ready, as V1 stays ready on 0031); the exact
 * journal digests stay the migrator's `verify` (scripts/db/production/production-db.ts). Unit-pinned: one entry per
 * journal migration after 0023, each object created by that migration's SQL. The exact V1 image is unaffected (its own
 * code checks only the legacy marker), so the V1 rollback semantics do not change.
 */
export const V2_REQUIRED_OBJECTS = [
  { migration: "0024_v2_foundations", kind: "table", schema: "teka_v2", name: "child_grade_enrollment" },
  { migration: "0025_v2_pilot", kind: "table", schema: "teka_v2_pilot", name: "lesson_attempt" },
  { migration: "0026_v2_release", kind: "table", schema: "teka_v2_release", name: "pilot_household" },
  { migration: "0027_v2_calendar_learning_days", kind: "function", schema: "teka_v2_pilot", name: "edition_learning_day" },
  { migration: "0028_v2_resume_and_history", kind: "function", schema: "teka_v2_pilot", name: "edition_resumable" },
  { migration: "0029_v2_security_admin", kind: "function", schema: "teka_v2_pilot", name: "edition_event_step_up" },
  { migration: "0030_v2_superadmin_console", kind: "table", schema: "teka_superadmin", name: "media_review_event" },
  { migration: "0031_v2_not_assessed", kind: "table", schema: "teka_v2_pilot", name: "attempt_not_assessed" },
  { migration: "0032_v2_pilot_programme", kind: "table", schema: "teka_v2_release", name: "pilot_programme" },
] as const;
/**
 * TEKA-V2-P10A (decision recorded, unit-pinned with the journal): V2 migrations that create no catalog object of their
 * own, so they have no presence check here. 0033 only relaxes the pilot programme window rule (62 -> 366 days); this build
 * runs on a database at 0032 or 0033 alike (a window longer than 62 days simply cannot be recorded at 0032). Its exact
 * identity is the migrator's `verify` (production-db.ts V2_PROGRAMME_SCHOOL_YEAR_MIGRATION).
 */
export const V2_MIGRATIONS_WITHOUT_OBJECT = ["0033_v2_programme_school_year"] as const;

const SQL_IDENT = /^[a-z][a-z0-9_]{0,62}$/;
/** The catalog count of V2_REQUIRED_OBJECTS, as one constant SQL expression (identifiers checked; no parameter). */
function v2ObjectsSql(): string {
  const rows = V2_REQUIRED_OBJECTS.map((o) => {
    if (!SQL_IDENT.test(o.schema) || !SQL_IDENT.test(o.name)) throw new Error("readiness: invalid V2 object identifier");
    return `('${o.kind === "table" ? "r" : "f"}', '${o.schema}', '${o.name}')`;
  }).join(", ");
  return `(select count(*)::int from (values ${rows}) as v(k, s, n) where
    (v.k = 'r' and exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace ns on ns.oid = c.relnamespace
                           where ns.nspname = v.s and c.relname = v.n and c.relkind in ('r', 'p')))
    or (v.k = 'f' and exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace ns on ns.oid = p.pronamespace
                              where ns.nspname = v.s and p.proname = v.n)))`;
}
/** The catalog-only subquery of PRODUCTION_PROBE that counts V2_REQUIRED_OBJECTS (exported for its tests). */
export const V2_OBJECTS_SQL = v2ObjectsSql();

/**
 * PURE (unit-tested): whether the facts of the runtime connection prove a READY production deployment: the pinned
 * database, the runtime role in both session and current position, no superuser / BYPASSRLS, a VALID production purpose
 * seal (class canonical_production: a missing, copied, renamed or restored seal reads 'closed'), exactly the legacy schema
 * level this code expects (an incomplete or newer legacy state is not ready), and every V2 migration object this build
 * needs (V2_REQUIRED_OBJECTS: a database not yet migrated to 0031 is not ready).
 */
export function productionReady(f: ReadinessFacts): boolean {
  return (
    f.database === PRODUCTION_DATABASE.database &&
    f.currentUser === PRODUCTION_DATABASE.runtimeRole &&
    f.sessionUser === PRODUCTION_DATABASE.runtimeRole &&
    f.privileged === false &&
    f.purposeClass === "canonical_production" &&
    f.schemaRelease === EXPECTED_SCHEMA_RELEASE &&
    f.v2Objects === V2_REQUIRED_OBJECTS.length
  );
}

/**
 * The production probe: one read-only transaction with a LOCAL statement timeout (the server cancels a slow statement
 * itself; a client-side race alone would leave it running). Catalog-guarded so that an older schema answers "not
 * ready" without calling an undefined function. Constant SQL, no parameter.
 */
export const PRODUCTION_PROBE = `select current_database() as database, current_user as cur_user, session_user as ses_user,
  (select r.rolsuper or r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user) as privileged,
  case when to_regprocedure('public.teka_database_purpose_class()') is not null then public.teka_database_purpose_class() end as purpose_class,
  case when to_regprocedure('public.teka_schema_release()') is not null then public.teka_schema_release() end as schema_release,
  ${V2_OBJECTS_SQL} as v2_objects`;

async function probe(pool: Pool, production: boolean): Promise<boolean> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin read only");
    await client.query(`set local statement_timeout = ${READINESS_STATEMENT_TIMEOUT_MS}`);
    let ok: boolean;
    if (production) {
      const r = await client.query<{
        database: string;
        cur_user: string;
        ses_user: string;
        privileged: boolean | null;
        purpose_class: string | null;
        schema_release: string | null;
        v2_objects: number | null;
      }>(PRODUCTION_PROBE);
      const x = r.rows[0];
      ok =
        x !== undefined &&
        productionReady({
          database: x.database,
          currentUser: x.cur_user,
          sessionUser: x.ses_user,
          privileged: x.privileged,
          purposeClass: x.purpose_class,
          schemaRelease: x.schema_release,
          v2Objects: x.v2_objects,
        });
    } else {
      const r = await client.query<{ ok: number }>("select 1 as ok");
      ok = r.rows[0]?.ok === 1;
    }
    await client.query("commit");
    return ok;
  } catch {
    broken = true;
    return false;
  } finally {
    // A failed probe's connection is discarded (never returned to the pool mid-transaction).
    client.release(broken);
  }
}

/** The answer shared by concurrent callers (cleared when the answer is known, possibly by the timeout). */
let inFlight: Promise<boolean> | null = null;
/** The database work itself (cleared only when the probe really ends: a timed-out probe still blocks new ones). */
let running: Promise<boolean> | null = null;
let last: { at: number; ok: boolean } | null = null;

/**
 * True when the configuration validates and the bounded probe succeeds. In production the probe proves the pinned
 * database, the runtime role, the production purpose seal and the expected schema level (productionReady); elsewhere
 * it is the Phase S1 reachability probe (`select 1`). Bounded database work: concurrent callers share ONE answer; a
 * finished result is reused for READINESS_REUSE_MS; while an earlier probe is still running after its answer timed out,
 * callers get "not ready" at once without a new checkout. So a burst never queues more than one pool checkout. Never
 * throws, never logs details.
 */
export async function checkReadiness(timeoutMs = READINESS_TIMEOUT_MS, now: () => number = Date.now): Promise<boolean> {
  if (last && now() - last.at < READINESS_REUSE_MS) return last.ok;
  if (inFlight) return inFlight;
  if (running) return false;
  inFlight = (async () => {
    let ok: boolean;
    try {
      const env = getEnv();
      const { pool } = getDbHandle();
      const work = probe(pool, env.tekaEnv === "production").catch(() => false);
      running = work;
      void work.finally(() => {
        if (running === work) running = null;
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      });
      // The race only bounds the ANSWER; the statement is bounded server-side by statement_timeout and the pool
      // checkout by connectionTimeoutMillis.
      ok = await Promise.race([work, timeout]);
      if (timer) clearTimeout(timer);
    } catch {
      ok = false;
    }
    last = { at: now(), ok };
    return ok;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Test helper: forget the coalesced state. */
export function resetReadinessForTests(): void {
  inFlight = null;
  running = null;
  last = null;
}
