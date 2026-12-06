/**
 * TEKA-V2-P02-C1: the inactive V2 foundations boundary (server-only; nothing under src/app or src/components may import
 * this module except the V2 route handlers).
 *
 * canUseV2Foundations(env) is the ONLY switch for V2 code paths. It is pure (no I/O, no logging, no cache) and fails
 * closed: it returns true only when ALL of the following hold, and false for anything else (absent, empty, padded or
 * differently-cased values, a non-object env, a getter that throws):
 *   - TEKA_V2_FOUNDATION is exactly "fixture";
 *   - TEKA_ENV is exactly "test" or "ci" (production, local, anything else: false; no production enable exists);
 *   - DATABASE_URL passes the existing local guards of src/server/config/local-guards.ts: assertLocalDatabaseUrl
 *     (strict parse, local host, no query/fragment, allowed Teka name) AND assertDisposableDatabaseName (teka_test_* /
 *     teka_e2e_* only; never teka_dev).
 * It never throws and never prints or returns a configuration value. V1 configuration validation (src/server/config/
 * env.ts) is unchanged: TEKA_V2_FOUNDATION is not read there, so setting it has no effect on V1.
 */
import { assertDisposableDatabaseName, assertLocalDatabaseUrl } from "../config/local-guards";

/** The only accepted flag value. */
export const V2_FOUNDATION_FIXTURE = "fixture";

/** Version of the capability probe payload (GET /api/v2/foundation). */
export const V2_FOUNDATION_PROBE_VERSION = 1;

type EnvLike = Readonly<Record<string, string | undefined>>;

export function canUseV2Foundations(env: EnvLike = process.env): boolean {
  try {
    if (env === null || typeof env !== "object") return false;
    // Explicitly first: production is never enabled, whatever else is set.
    const tekaEnv = env.TEKA_ENV;
    if (tekaEnv === "production") return false;
    if (env.TEKA_V2_FOUNDATION !== V2_FOUNDATION_FIXTURE) return false;
    if (tekaEnv !== "test" && tekaEnv !== "ci") return false;
    const url = env.DATABASE_URL;
    if (typeof url !== "string" || url === "") return false;
    const target = assertLocalDatabaseUrl(url);
    assertDisposableDatabaseName(target.database);
    return true;
  } catch {
    // Guard errors carry no value, but none is surfaced anyway: fail closed, silently.
    return false;
  }
}

/* TEKA-V2-P05B: the canonical release capability. Closed by default; both values exact, or nothing. */
export const V2_RELEASE_FLAG = "canonical_pilot";
export const V2_RELEASE_CONFIRM = "invited_households_only";

/**
 * True only with TEKA_V2_RELEASE and TEKA_V2_RELEASE_CONFIRM both exact, the fixture flag absent, and TEKA_ENV
 * "production" (the database purpose, switches and invitations of migration 0026 then decide) or test / ci on a
 * disposable local database. Never throws.
 */
export function canUseV2Release(env: EnvLike = process.env): boolean {
  try {
    if (env.TEKA_V2_RELEASE !== V2_RELEASE_FLAG || env.TEKA_V2_RELEASE_CONFIRM !== V2_RELEASE_CONFIRM) return false;
    if (env.TEKA_V2_FOUNDATION !== undefined) return false;
    if (env.TEKA_ENV === "production") return true;
    if (env.TEKA_ENV !== "test" && env.TEKA_ENV !== "ci") return false;
    assertDisposableDatabaseName(assertLocalDatabaseUrl(env.DATABASE_URL ?? "").database);
    return true;
  } catch {
    return false;
  }
}

/** The family pilot code paths exist (fixture or canonical). Admission is still decided per household. */
export function canUseV2(env: EnvLike = process.env): boolean {
  return canUseV2Foundations(env) || canUseV2Release(env);
}

/** Capability probe body. Readiness metadata only: no actor, child, grade, date or lesson data. */
export type V2FoundationProbe = {
  capability: "v2_foundation";
  probeVersion: typeof V2_FOUNDATION_PROBE_VERSION;
  mode: typeof V2_FOUNDATION_FIXTURE;
  catalog: { version: string | null; ready: boolean };
};

/**
 * Builds the probe body from a catalog readiness value. The enabled route passes the real read
 * (v2CatalogReadiness of src/server/v2/application/lookup.ts, inside withActor's request transaction); the default is
 * the fail-closed "not ready, no version". Only `version` and `ready` are copied, so nothing else a caller passes can
 * leak into the body. This module stays pure: it does not import the lookup (or any database) module.
 */
export function v2FoundationProbe(catalog: V2FoundationProbe["catalog"] = { version: null, ready: false }): V2FoundationProbe {
  const version = typeof catalog.version === "string" ? catalog.version : null;
  const ready = catalog.ready === true && version !== null;
  return { capability: "v2_foundation", probeVersion: V2_FOUNDATION_PROBE_VERSION, mode: V2_FOUNDATION_FIXTURE, catalog: { version, ready } };
}
