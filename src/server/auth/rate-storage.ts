/**
 * Rate-limit storage of the native (Better Auth 1.7.13) endpoints: the library's
 * documented `rateLimit.customStorage.consume(key, rule)` extension, on the existing
 * auth_rate_limit table (B3-NATIVE-RATE-KEY-SECRET, B3-NATIVE-RATE-CLEANUP).
 *
 * The library still resolves the key ("<client ip>|<path>"), the rule (window, max) and
 * answers 429 with X-Retry-After; this module only performs the atomic step. It replaces
 * the library's database storage, which:
 * - stored the raw key, so GET /reset-password/:token wrote the reset bearer token in
 *   clear into auth_rate_limit.key;
 * - after a window reset, deleted EVERY row of the table older than its longest native
 *   window (300 s) inside the auth request: the 600 s "teka:" domain counters were
 *   silently erased, and two requests of different families could each wait on the
 *   other's row (deadlock, one 500).
 *
 * Here:
 * - The stored key is "native:v1:" + SHA-256 of a domain tag and the ENTIRE library key
 *   (hex). Distinct library keys stay distinct, the same key maps to the same row in every
 *   process. This is a one-way digest for confidentiality of the column and of SQL
 *   parameters, not encryption and not a password hash. The raw key never reaches SQL.
 * - One statement touches ONLY the target row (INSERT ... ON CONFLICT DO UPDATE): no other
 *   row is read, updated or deleted, so "teka:" domain rows and other native buckets are
 *   never pruned and no cross-row lock can be taken. A concurrent first use of a key
 *   cannot fail 23505 (the conflict arbiter serialises it on the row).
 * - Library semantics are kept (decideConsume of the pinned rate limiter): a missing row
 *   or a window elapsed since the last ACCEPTED request (now - last >= window) starts at
 *   1; below max, count + 1; an accepted request sets last_request = now; a refused one
 *   leaves the row unchanged and gets retryAfter = ceil((last + window - now) / 1000).
 *   `now` is the JS clock, like the library's (and the controlled test clocks), read
 *   after the wrapper's L0 bucket lock was granted.
 *
 * Runs on whatever `db` the instance was built on: the request transaction (wrapper; its
 * L0 family lock is already held, so the row lock is never contended by another wrapped
 * request) or the pool (the process-wide instance, one autocommit statement). No pool
 * connection is ever taken inside a request transaction, nothing is kept in memory.
 *
 * Retention (R31, pre-production): rows are a digest, a count and a timestamp. They are
 * not purged by requests any more; a later purge job, outside any auth request, may delete
 * only "native:v1:" rows whose last_request is older than the longest native window.
 * Legacy rows written under raw keys by the previous storage are never read, rewritten or
 * imported (inert); none is purged without review.
 */
import { createHash } from "node:crypto";
import type { BetterAuthRateLimitStorage } from "better-auth";
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client";

export const NATIVE_RATE_KEY_PREFIX = "native:v1:";
const NATIVE_RATE_KEY_TAG = "teka.auth-rate.native.v1\n";

/** Opaque stored key of a library rate-limit key (never the key itself). */
export function nativeRateKey(libraryKey: string): string {
  return NATIVE_RATE_KEY_PREFIX + createHash("sha256").update(NATIVE_RATE_KEY_TAG + libraryKey, "utf8").digest("hex");
}

export function nativeRateStorage(db: Db | Tx): BetterAuthRateLimitStorage {
  return {
    consume: async (libraryKey, rule) => {
      if (!Number.isInteger(rule.max) || rule.max < 1 || !Number.isFinite(rule.window) || rule.window <= 0) throw new Error("invalid rate-limit rule");
      const key = nativeRateKey(libraryKey);
      const windowMs = Math.round(rule.window * 1000);
      const now = Date.now();
      // The WHERE of DO UPDATE is evaluated on the locked, latest row version; a refused
      // request returns no row and writes nothing.
      const step = await db.execute<{ count: number }>(sql`
        insert into auth_rate_limit as r (key, count, last_request)
        values (${key}, 1, ${now})
        on conflict (key) do update set
          count = case when ${now}::bigint - r.last_request >= ${windowMs} then 1 else r.count + 1 end,
          last_request = ${now}
        where ${now}::bigint - r.last_request >= ${windowMs} or r.count < ${rule.max}
        returning r.count`);
      if (step.rows.length === 1) return { allowed: true, retryAfter: null };
      const row = await db.execute<{ last_request: string }>(sql`select last_request::text from auth_rate_limit where key = ${key}`);
      const last = Number(row.rows[0]?.last_request ?? now);
      return { allowed: false, retryAfter: Math.max(1, Math.ceil((last + windowMs - now) / 1000)) };
    },
  };
}
