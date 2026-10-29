/**
 * Phase 3D.2 editorial feature gate (Root Q6 / Q12), separate from STAFF_FUNCTIONS_AVAILABLE
 * (which stays false and keeps /admin closed).
 *
 * - DISABLED by default (TEKA_EDITORIAL_FEATURE absent, empty or "off"): /api/v1/editorial/* keeps
 *   the reserved staff-area answers of Phase 3B (401 / 403 mfa_required / 403
 *   staff_functions_unavailable / 403 forbidden). The canonical D app runs like this.
 * - "fixture": accepted ONLY with TEKA_ENV test or ci AND a DATABASE_URL naming a strictly
 *   disposable database (teka_test_* / teka_e2e_*); every request additionally re-checks
 *   public.teka_is_disposable_database() in SQL and answers as DISABLED when it is false.
 * - Any other value, or "fixture" elsewhere, is a configuration error (the app refuses to run;
 *   no value is printed).
 * There is no "canonical" mode in Phase 3D: canonical imports are refused by SQL anyway.
 */
import { describeDatabaseUrl } from "../config/local-guards";

export type EditorialMode = "disabled" | "fixture";

const DISPOSABLE = /^teka_(test|e2e)_[a-z0-9_]{6,48}$/;

export class EditorialConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditorialConfigError";
  }
}

export function parseEditorialMode(env: Record<string, string | undefined>): EditorialMode {
  const v = env.TEKA_EDITORIAL_FEATURE;
  if (v === undefined || v === "" || v === "off") return "disabled";
  if (v !== "fixture") throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE");
  if (env.TEKA_ENV !== "test" && env.TEKA_ENV !== "ci") {
    throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=fixture requires TEKA_ENV test or ci");
  }
  let database: string;
  try {
    database = describeDatabaseUrl(env.DATABASE_URL ?? "").database;
  } catch {
    throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=fixture requires a local DATABASE_URL");
  }
  if (!DISPOSABLE.test(database)) {
    throw new EditorialConfigError("Invalid environment configuration: TEKA_EDITORIAL_FEATURE=fixture requires a strictly disposable database");
  }
  return "fixture";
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
