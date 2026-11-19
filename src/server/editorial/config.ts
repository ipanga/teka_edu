/**
 * Phase 3D.2 editorial feature gate (Root Q6 / Q12), separate from STAFF_FUNCTIONS_AVAILABLE
 * (which stays false and keeps /admin closed). Phase 3E adds the two canonical modes.
 *
 * - DISABLED by default (TEKA_EDITORIAL_FEATURE absent, empty or "off"): /api/v1/editorial/* keeps
 *   the reserved staff-area answers of Phase 3B (401 / 403 mfa_required / 403
 *   staff_functions_unavailable / 403 forbidden). The canonical apps run like this.
 * - "fixture": accepted ONLY with TEKA_ENV test or ci AND a DATABASE_URL naming a strictly
 *   disposable database (teka_test_* / teka_e2e_*); every request additionally requires the SQL
 *   database class 'fictional_fixture' (no sealed purpose on a disposable database).
 * - "canonical_rehearsal" (Phase 3E): the same TEKA_ENV and disposable-name rule; every request
 *   requires the SQL class 'canonical_rehearsal' (a database SEALED for the rehearsal: canonical-
 *   shaped, explicitly synthetic content decided by simulated 'rehearsal_authorization's only).
 * - "canonical_local" (Phase 3E): ONLY with TEKA_ENV local, the isolated local database teka_dev
 *   and the explicit confirmation TEKA_EDITORIAL_CANONICAL_CONFIRM=local-canonical-teka_dev (a
 *   second, deliberately redundant variable: one accidental flip is not enough); every request
 *   requires the SQL class 'canonical_local', i.e. a purpose sealed by the operator on a fresh
 *   database and still bound to THIS database name and PostgreSQL system identifier.
 * - "canonical_production" (OVH production readiness, migration 0023): ONLY with TEKA_ENV
 *   production AND the explicit confirmation
 *   TEKA_EDITORIAL_CANONICAL_CONFIRM=production-canonical-teka_production. The database is not
 *   named by any variable in production (DATABASE_URL is refused there; the pool targets the
 *   database PINNED in src/server/config/production.ts, teka_production). Every request requires
 *   the SQL class 'canonical_production': a purpose sealed by teka_migrator on the fresh
 *   teka_production database and still bound to THIS name and cluster system identifier. Default
 *   DISABLED: the owner switches it on deliberately for the production editorial work.
 * Any other value, a mode outside its environment, or a confirmation that is not exactly its mode's
 * is a configuration error (the app refuses to run; no value is printed). No environment variable
 * is authoritative: the sealed SQL purpose is (src/server/editorial/service.ts purposeClass,
 * migrations 0022 / 0023).
 */
import { describeDatabaseUrl } from "../config/local-guards";

export type EditorialMode = "disabled" | "fixture" | "canonical_rehearsal" | "canonical_local" | "canonical_production";
/** The SQL database class (migrations 0022 / 0023 teka_database_purpose_class). */
export type PurposeClass = "fictional_fixture" | "canonical_rehearsal" | "canonical_local" | "canonical_production" | "closed";

const DISPOSABLE = /^teka_(test|e2e)_[a-z0-9_]{6,48}$/;
export const CANONICAL_LOCAL_DATABASE = "teka_dev";
export const CANONICAL_LOCAL_CONFIRMATION = `local-canonical-${CANONICAL_LOCAL_DATABASE}`;
/** The dedicated production database (unit-pinned equal to PRODUCTION_DATABASE.database in production.ts). */
export const CANONICAL_PRODUCTION_DATABASE = "teka_production";
export const CANONICAL_PRODUCTION_CONFIRMATION = `production-canonical-${CANONICAL_PRODUCTION_DATABASE}`;

export class EditorialConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditorialConfigError";
  }
}

function databaseName(env: Record<string, string | undefined>, mode: string): string {
  try {
    return describeDatabaseUrl(env.DATABASE_URL ?? "").database;
  } catch {
    throw new EditorialConfigError(`Invalid environment configuration: TEKA_EDITORIAL_FEATURE=${mode} requires a local DATABASE_URL`);
  }
}

export function parseEditorialMode(env: Record<string, string | undefined>): EditorialMode {
  const v = env.TEKA_EDITORIAL_FEATURE;
  const confirm = env.TEKA_EDITORIAL_CANONICAL_CONFIRM;
  if (v === undefined || v === "" || v === "off") {
    if (confirm !== undefined) throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_CANONICAL_CONFIRM without canonical_local");
    return "disabled";
  }
  // OVH production readiness: in production, the ONLY editorial mode is canonical_production (every local, test or
  // fixture mode is refused there by its own TEKA_ENV rule below, and this explicit check states it first).
  if (env.TEKA_ENV === "production" && v !== "canonical_production") {
    throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE is not a production mode");
  }
  if (v === "fixture" || v === "canonical_rehearsal") {
    if (confirm !== undefined) throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_CANONICAL_CONFIRM without canonical_local");
    if (env.TEKA_ENV !== "test" && env.TEKA_ENV !== "ci") {
      throw new EditorialConfigError(`Invalid environment configuration: TEKA_EDITORIAL_FEATURE=${v} requires TEKA_ENV test or ci`);
    }
    if (!DISPOSABLE.test(databaseName(env, v))) {
      throw new EditorialConfigError(`Invalid environment configuration: TEKA_EDITORIAL_FEATURE=${v} requires a strictly disposable database`);
    }
    return v;
  }
  if (v === "canonical_local") {
    if (env.TEKA_ENV !== "local") throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=canonical_local requires TEKA_ENV local");
    if (databaseName(env, v) !== CANONICAL_LOCAL_DATABASE) {
      throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=canonical_local requires the isolated local database");
    }
    if (confirm !== CANONICAL_LOCAL_CONFIRMATION) {
      throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=canonical_local requires TEKA_EDITORIAL_CANONICAL_CONFIRM");
    }
    return v;
  }
  if (v === "canonical_production") {
    if (env.TEKA_ENV !== "production") {
      throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=canonical_production requires TEKA_ENV production");
    }
    // The production database is pinned in reviewed source; a DATABASE_URL naming anything is refused here as well
    // (src/server/config/production.ts refuses the variable itself).
    if (env.DATABASE_URL !== undefined) {
      throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=canonical_production uses the pinned production database only");
    }
    if (confirm !== CANONICAL_PRODUCTION_CONFIRMATION) {
      throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=canonical_production requires TEKA_EDITORIAL_CANONICAL_CONFIRM");
    }
    return v;
  }
  throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE");
}

/** The only SQL class a mode may serve (anything else answers as disabled). */
export function expectedPurposeClass(mode: Exclude<EditorialMode, "disabled">): Exclude<PurposeClass, "closed"> {
  return mode === "fixture" ? "fictional_fixture" : mode;
}

let cached: EditorialMode | undefined;

export function editorialMode(): EditorialMode {
  cached ??= parseEditorialMode(process.env);
  return cached;
}

/**
 * Phase 3D.3, for the /pedagogie pages and the proxy: a configuration error closes the area
 * (deny by default; the API answers 500 for the same error and the app refuses to serve it).
 */
export function editorialPageMode(): EditorialMode {
  try {
    return editorialMode();
  } catch {
    return "disabled";
  }
}

/** Test helper: forget the cached mode. */
export function resetEditorialModeForTests(): void {
  cached = undefined;
}
