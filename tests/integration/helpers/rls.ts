/**
 * Direct-SQL helpers for the row-level-security suites. Every assertion made with these
 * helpers runs on a connection of the RESTRICTED RUNTIME ROLE teka_app (pg.Client /
 * pool client opened with TestDb.appUrl), with real policies and real sessions.
 */
import { randomBytes } from "node:crypto";
import type pg from "pg";

export type Ids = { userId: string; sessionId: string };
type Queryable = pg.Client | pg.PoolClient;

/**
 * A verified adult with a live session row, created through the runtime role's own
 * privileges (insert adult, verify the address, insert a session), as the
 * authentication library does. Returns ids only.
 */
export async function rawAdult(app: Queryable, email: string, opts: { sessionTtl?: string } = {}): Promise<Ids> {
  const u = await app.query<{ id: string }>("insert into auth_user (name, email) values ('Parent', $1) returning id", [email]);
  const userId = u.rows[0]!.id;
  await app.query("update auth_user set email_verified = true, updated_at = now() where id = $1", [userId]);
  const sessionId = await rawSession(app, userId, opts.sessionTtl ?? "1 hour");
  return { userId, sessionId };
}

/**
 * Phase 3B.3: a session row carries its assurance (NOT NULL, no default) and must present
 * the adult's CURRENT security epoch (BEFORE INSERT trigger, migration 0008); the
 * credential version is stamped by the trigger. A parent password session by default.
 */
export async function rawSession(
  app: Queryable,
  userId: string,
  ttl = "1 hour",
  opts: { assurance?: "password" | "password_totp"; lifetime?: "parent_sliding" | "staff_absolute" } = {},
): Promise<string> {
  // Databases at an older migration (upgrade tests: 0002, 0004, 0006) have no security
  // state and no assurance columns yet: the session is then inserted exactly as before.
  const modern = (await app.query<{ t: string | null }>("select to_regclass('public.auth_security_state')::text as t")).rows[0]?.t;
  if (!modern) {
    const legacy = await app.query<{ id: string }>("insert into auth_session (token, user_id, expires_at) values ($1, $2, now() + $3::interval) returning id", [
      randomBytes(24).toString("base64url"),
      userId,
      ttl,
    ]);
    return legacy.rows[0]!.id;
  }
  const s = await app.query<{ id: string }>(
    `insert into auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version, teka_proof_security_epoch)
     select $1, $2, now() + $3::interval, $4, $5, statement_timestamp(), statement_timestamp(), st.credential_version, st.security_epoch
     from auth_security_state st where st.user_id = $2
     returning id`,
    [randomBytes(24).toString("base64url"), userId, ttl, opts.assurance ?? "password", opts.lifetime ?? "parent_sliding"],
  );
  const id = s.rows[0]?.id;
  if (!id) throw new Error("no security state for this adult");
  return id;
}

/** The same three transaction-local settings src/server/db/context.ts installs. */
export async function setContext(c: Queryable, ids: Ids): Promise<void> {
  await c.query(
    "select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)",
    [ids.sessionId, ids.userId],
  );
}

/**
 * Runs `fn` in one transaction, with the context of `ids` (or none), then commits; any
 * error rolls back and is rethrown.
 */
export async function inTx<T>(c: Queryable, ids: Ids | null, fn: () => Promise<T>): Promise<T> {
  await c.query("begin");
  try {
    if (ids) await setContext(c, ids);
    const out = await fn();
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  }
}

/** SQLSTATE of a statement that must fail (its own transaction, rolled back). */
export async function failsWith(c: Queryable, ids: Ids | null, statement: string, params: unknown[] = []): Promise<string> {
  try {
    await inTx(c, ids, () => c.query(statement, params));
  } catch (e) {
    return (e as { code?: string }).code ?? "error";
  }
  throw new Error(`statement unexpectedly succeeded: ${statement}`);
}

/** Row count of a statement (its own transaction, committed). */
export async function rowCount(c: Queryable, ids: Ids | null, statement: string, params: unknown[] = []): Promise<number> {
  return inTx(c, ids, async () => (await c.query(statement, params)).rowCount ?? 0);
}

export async function rows<T extends pg.QueryResultRow>(c: Queryable, ids: Ids | null, statement: string, params: unknown[] = []): Promise<T[]> {
  return inTx(c, ids, async () => (await c.query<T>(statement, params)).rows);
}

export async function ctxUser(c: Queryable): Promise<string | null> {
  return (await c.query<{ u: string | null }>("select public.teka_ctx_user()::text as u")).rows[0]!.u;
}

export const fictional = (label: string) => `${label}.${randomBytes(3).toString("hex")}@exemple.test`;
