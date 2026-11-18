import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { getEnv } from "../config/env";
import type { ProductionPgConfig } from "../config/production";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
/** A Drizzle transaction handle (same query API as Db). */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

type DbHandle = { pool: Pool; db: Db };

const globalKey = Symbol.for("teka.db");
type GlobalWithDb = typeof globalThis & { [globalKey]?: DbHandle };

export function createDbHandle(connectionString: string, max = 10): DbHandle {
  const pool = new Pool({ connectionString, max, idleTimeoutMillis: 30_000, application_name: "teka-web" });
  // Never print connection details or query parameters.
  pool.on("error", () => console.error("[db] idle client error"));
  return { pool, db: drizzle(pool, { schema }) };
}

/**
 * Production pool (OVH): an explicit config object from the validated, pinned production configuration (never a
 * connection string, so no DSN parameter can override host, TLS or options). Small pool for the shared DB VPS; the
 * server-side role settings (statement / idle-in-transaction timeouts, connection limit) are set at provisioning.
 */
export const PRODUCTION_POOL_MAX = 8;

export function productionPoolConfig(cfg: ProductionPgConfig, applicationName = "teka-web"): PoolConfig {
  return {
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: { ...cfg.ssl },
    max: PRODUCTION_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: applicationName,
    // pg falls back to PG* environment variables (PGOPTIONS, PGCLIENTENCODING...) for fields not given here: the
    // production configuration refuses every PG* variable, which is what keeps those fallbacks empty.
  };
}

export function createProductionDbHandle(cfg: ProductionPgConfig): DbHandle {
  const pool = new Pool(productionPoolConfig(cfg));
  pool.on("error", () => console.error("[db] idle client error"));
  return { pool, db: drizzle(pool, { schema }) };
}

/** Runtime database (restricted role teka_app). Lazily created, one pool per process. */
export function getDbHandle(): DbHandle {
  const g = globalThis as GlobalWithDb;
  if (!g[globalKey]) {
    const env = getEnv();
    g[globalKey] = env.production ? createProductionDbHandle(env.production.database) : createDbHandle(env.databaseUrl);
  }
  return g[globalKey];
}

export function getDb(): Db {
  return getDbHandle().db;
}
