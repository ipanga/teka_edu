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
 * Any other value, a mode outside its environment, or the confirmation without its mode is a
 * configuration error (the app refuses to run; no value is printed). There is no production
 * TEKA_ENV at all (src/server/config/env.ts), and no environment variable is authoritative: the
 * sealed SQL purpose is (src/server/editorial/service.ts purposeClass, migration 0022).
 */
import { describeDatabaseUrl } from "../config/local-guards";

export type EditorialMode = "disabled" | "fixture" | "canonical_rehearsal" | "canonical_local";
/** The SQL database class (migration 0022 teka_database_purpose_class). */
export type PurposeClass = "fictional_fixture" | "canonical_rehearsal" | "canonical_local" | "closed";

const DISPOSABLE = /^teka_(test|e2e)_[a-z0-9_]{6,48}$/;
export const CANONICAL_LOCAL_DATABASE = "teka_dev";
export const CANONICAL_LOCAL_CONFIRMATION = `local-canonical-${CANONICAL_LOCAL_DATABASE}`;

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
