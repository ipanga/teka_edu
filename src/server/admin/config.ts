/**
 * TEKA-V2-P07C Superadmin console gate (owner order 2026-12-08: a real, secure LOCAL Superadmin interface).
 *
 * STAFF_FUNCTIONS_AVAILABLE (src/server/authz/policy.ts) stays `false`: it is the release-wide constant and no build
 * changes it. The console is opened ONLY by this separate, explicit LOCAL mode, exactly like the editorial fixture mode
 * (src/server/editorial/config.ts):
 *
 * - DISABLED by default (TEKA_SUPERADMIN_CONSOLE absent, empty or "off"): /admin and /api/v1/admin/* keep the reserved
 *   staff-area answers of Phase 3B (401 / 403 mfa_required / 403 staff_functions_unavailable / 403 forbidden). Every
 *   release and production build runs like this: nothing in deploy/ sets the variable (unit-pinned).
 * - "fixture": accepted ONLY with TEKA_ENV test or ci AND a DATABASE_URL naming a strictly disposable database
 *   (teka_test_* / teka_e2e_*). Every request additionally requires, in SQL, the database class 'fictional_fixture'
 *   (teka_superadmin.actor, migration 0030): a copied, sealed or production database stays closed even if the variable
 *   leaks.
 * - With TEKA_ENV production, ANY value other than absent / "off" is a configuration error: the app refuses to start
 *   (validated with the rest of the environment by src/server/config/env.ts). Any other value or a mode outside its
 *   environment is also a configuration error (no value is printed).
 */
import { describeDatabaseUrl } from "../config/local-guards";

export type AdminConsoleMode = "disabled" | "fixture";

export const ADMIN_CONSOLE_ENV = "TEKA_SUPERADMIN_CONSOLE";
const DISPOSABLE = /^teka_(test|e2e)_[a-z0-9_]{6,48}$/;

export class AdminConsoleConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminConsoleConfigError";
  }
}

export function parseAdminConsoleMode(env: Readonly<Record<string, string | undefined>>): AdminConsoleMode {
  const v = env[ADMIN_CONSOLE_ENV];
  if (v === undefined || v === "" || v === "off") return "disabled";
  if (env.TEKA_ENV === "production") throw new AdminConsoleConfigError(`Invalid environment configuration: ${ADMIN_CONSOLE_ENV} is not available in production`);
  if (v !== "fixture") throw new AdminConsoleConfigError(`Invalid environment configuration: ${ADMIN_CONSOLE_ENV}`);
  if (env.TEKA_ENV !== "test" && env.TEKA_ENV !== "ci") {
    throw new AdminConsoleConfigError(`Invalid environment configuration: ${ADMIN_CONSOLE_ENV}=fixture requires TEKA_ENV test or ci`);
  }
  let name: string;
  try {
    name = describeDatabaseUrl(env.DATABASE_URL ?? "").database;
  } catch {
    throw new AdminConsoleConfigError(`Invalid environment configuration: ${ADMIN_CONSOLE_ENV}=fixture requires a local DATABASE_URL`);
  }
  if (!DISPOSABLE.test(name)) throw new AdminConsoleConfigError(`Invalid environment configuration: ${ADMIN_CONSOLE_ENV}=fixture requires a strictly disposable database`);
  return "fixture";
}

let cached: AdminConsoleMode | undefined;

export function adminConsoleMode(): AdminConsoleMode {
  cached ??= parseAdminConsoleMode(process.env);
  return cached;
}

/** Pages, proxy and API: a configuration error closes the console (deny by default). */
export function adminConsoleModeOrClosed(): AdminConsoleMode {
  try {
    return adminConsoleMode();
  } catch {
    return "disabled";
  }
}

/** Test helper: forget the cached mode. */
export function resetAdminConsoleModeForTests(): void {
  cached = undefined;
}
