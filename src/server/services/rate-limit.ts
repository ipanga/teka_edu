/**
 * Teka domain rate limits (Phase 3B.2), stored in the existing auth_rate_limit table under
 * a "teka:" key namespace that the authentication library never uses (its keys are
 * "<ip><path>"). No new infrastructure. One atomic statement per hit (fixed window, the
 * database clock): concurrent hits are serialised by the row's unique key.
 *
 * Runs on the pool, OUTSIDE the request transaction: a request refused later (and rolled
 * back) still counts as an attempt.
 */
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export async function hitRateLimit(db: Db, key: string, windowSeconds: number, max: number): Promise<RateDecision> {
  if (!/^teka:[a-z_-]+:[0-9a-f-]{36}$/.test(key)) throw new Error("unexpected rate-limit key");
  const windowMs = windowSeconds * 1000;
  const r = await db.execute<{ count: number; window_start: string; now_ms: string }>(sql`
    with now_ms as (select (extract(epoch from clock_timestamp()) * 1000)::bigint as v)
    insert into auth_rate_limit (key, count, last_request)
    select ${key}, 1, v from now_ms
    on conflict (key) do update set
      count = case when auth_rate_limit.last_request <= (select v from now_ms) - ${windowMs} then 1 else auth_rate_limit.count + 1 end,
      last_request = case when auth_rate_limit.last_request <= (select v from now_ms) - ${windowMs} then (select v from now_ms) else auth_rate_limit.last_request end
    returning count, last_request::text as window_start, (select v from now_ms)::text as now_ms`);
  const row = r.rows[0];
  if (!row) throw new Error("rate limit not recorded");
  if (row.count <= max) return { allowed: true };
  const retry = Math.ceil((Number(row.window_start) + windowMs - Number(row.now_ms)) / 1000);
  return { allowed: false, retryAfterSeconds: Math.max(1, retry) };
}

/** Preview and acceptance attempts per adult (tokens are 256-bit; this bounds probing and load). */
export const INVITATION_ACCESS_LIMIT = { windowSeconds: 10 * 60, max: 30 };
export const invitationAccessKey = (userId: string) => `teka:invitation-access:${userId}`;
