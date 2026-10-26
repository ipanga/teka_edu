import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "../config/env";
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

/** Runtime database (restricted role teka_app). Lazily created, one pool per process. */
export function getDbHandle(): DbHandle {
  const g = globalThis as GlobalWithDb;
  if (!g[globalKey]) g[globalKey] = createDbHandle(getEnv().databaseUrl);
  return g[globalKey];
}

export function getDb(): Db {
  return getDbHandle().db;
}
