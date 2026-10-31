/**
 * Phase 3B.3 database-level properties (migrations 0007/0008) on real PostgreSQL 17 with
 * the REAL roles: catalog privileges, the monotonic security state and its triggers
 * (R1: created by the runtime role's own registration), session stamping/clamping,
 * proof-table invariants, the assurance-aware teka_ctx_user(), and the R3 Superadmin
 * qualification backstop (early guard + recount under staff_guard), including combined
 * removals in one transaction and concurrent removals by two adults/paths.
 * Direct statements run as teka_app (restricted) or teka_migrator (owner/operator); the
 * superuser fixture is used only to arrange rows and read ground truth (labelled).
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, GOOD_PASSWORD, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, signIn, signUp, verifyFromMail } from "./helpers/flows";
import { enrol, staffAdult } from "./helpers/mfa";
import { ctxUser, failsWith, fictional, inTx, rawAdult, rawSession, type Ids } from "./helpers/rls";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
let app: pg.Client;
let migrator: pg.Client;
let fx: pg.Client;

beforeAll(async () => {
  t = await createTestDb("mfaschema");
  h = createHarness(t);
  app = new pg.Client({ connectionString: t.appUrl });
  migrator = new pg.Client({ connectionString: t.migratorUrl });
  fx = new pg.Client({ connectionString: t.fixtureUrl }); // LABELLED SUPERUSER FIXTURE (arrange / ground truth only)
  await Promise.all([app.connect(), migrator.connect(), fx.connect()]);
});
afterAll(async () => {
  await Promise.all([app?.end(), migrator?.end(), fx?.end()]);
  await t?.drop();
});

const state = async (userId: string) =>
  (await fx.query<{ cv: string; ep: string }>("select credential_version::text as cv, security_epoch::text as ep from auth_security_state where user_id = $1", [userId])).rows.map((r) => [Number(r.cv), Number(r.ep)])[0];
const sessionsOf = async (userId: string) => (await fx.query<{ n: number }>("select count(*)::int as n from auth_session where user_id = $1", [userId])).rows[0]!.n;

describe("runtime privileges (catalog) — least privilege, teka_authz read-only", () => {
  it("exact runtime table privileges on the MFA/security tables; no DELETE on factors or security state; nothing on staff_guard; no write on grants", async () => {
    const r = await app.query<{ t: string; p: string }>(
      `select c.relname as t, p.p from pg_class c join pg_namespace n on n.oid = c.relnamespace
         cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(p)
        where n.nspname = 'public' and c.relname in ('auth_two_factor', 'auth_security_state', 'auth_mfa_state', 'auth_mfa_challenge', 'auth_mfa_pending_factor',
          'auth_session_permit', 'auth_step_up', 'auth_mfa_operator_authorization', 'staff_guard', 'staff_role_grant')
          and has_table_privilege('teka_app', c.oid, p.p) order by 1, 2`,
    );
    expect(r.rows.map((x) => `${x.t}:${x.p}`)).toEqual([
      "auth_mfa_challenge:DELETE",
      "auth_mfa_challenge:INSERT",
      "auth_mfa_challenge:SELECT",
      "auth_mfa_operator_authorization:SELECT",
      "auth_mfa_pending_factor:DELETE",
      "auth_mfa_pending_factor:INSERT",
      "auth_mfa_pending_factor:SELECT",
      "auth_mfa_state:INSERT",
      "auth_mfa_state:SELECT",
      "auth_security_state:INSERT",
      "auth_security_state:SELECT",
      "auth_session_permit:DELETE",
      "auth_session_permit:INSERT",
      "auth_session_permit:SELECT",
      "auth_step_up:DELETE",
      "auth_step_up:INSERT",
      "auth_step_up:SELECT",
      "auth_two_factor:INSERT",
      "auth_two_factor:SELECT",
      "staff_role_grant:SELECT",
    ]);
    const cols = await app.query<{ c: string }>(
      `select c.relname || '.' || a.attname as c from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in ('auth_two_factor', 'auth_security_state', 'auth_mfa_state', 'auth_mfa_challenge', 'auth_mfa_pending_factor',
          'auth_session_permit', 'auth_step_up', 'auth_mfa_operator_authorization', 'staff_guard', 'staff_role_grant', 'auth_user')
          and a.attnum > 0 and not a.attisdropped and has_column_privilege('teka_app', c.oid, a.attnum, 'UPDATE') order by 1`,
    );
    expect(cols.rows.map((x) => x.c)).toEqual([
      "auth_mfa_challenge.attempts",
      "auth_mfa_challenge.consumed_at",
      "auth_mfa_operator_authorization.consumed_at",
      "auth_mfa_pending_factor.last_totp_counter",
      "auth_mfa_pending_factor.secret_ciphertext",
      "auth_mfa_pending_factor.starts",
      "auth_mfa_state.failed_count",
      "auth_mfa_state.last_totp_counter",
      "auth_mfa_state.locked_until",
      "auth_mfa_state.updated_at",
      "auth_security_state.changed_at",
      "auth_security_state.credential_version",
      "auth_security_state.security_epoch",
      "auth_step_up.consumed_at",
      "auth_two_factor.backup_codes",
      "auth_two_factor.failed_verification_count",
      "auth_two_factor.locked_until",
      "auth_two_factor.secret",
      "auth_user.display_name",
      "auth_user.email",
      "auth_user.email_verified",
      "auth_user.image",
      "auth_user.name",
      "auth_user.profile_version",
      "auth_user.two_factor_enabled",
      "auth_user.updated_at",
    ]);
    const authz = await app.query<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
         cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(p)
        where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('teka_authz', c.oid, p.p)`,
    );
    expect(authz.rows[0]!.n).toBe(0);
  });

  it("the runtime role cannot lock, update, delete or truncate staff_guard, write grants, delete a factor or the security state, nor create an operator authorisation", async () => {
    const a = await rawAdult(app, fictional("priv"));
    for (const stmt of [
      "select id from staff_guard where id = 1 for update",
      "update staff_guard set updated_at = now()",
      "delete from staff_guard",
      "truncate staff_guard",
      `insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ('${a.userId}', 'superadmin', 'self', 'self-promotion')`,
      `update staff_role_grant set revoked_at = now() where user_id = '${a.userId}'`,
      `delete from auth_two_factor where user_id = '${a.userId}'`,
      `delete from auth_security_state where user_id = '${a.userId}'`,
      `insert into auth_mfa_operator_authorization (user_id, kind, security_epoch, operator_label, reason, expires_at) values ('${a.userId}', 'factor_replacement', 1, 'self', 'self', now() + interval '1 hour')`,
      `update auth_user set status = 'active' where id = '${a.userId}'`,
      "truncate auth_two_factor",
    ]) {
      expect(await failsWith(app, null, stmt), stmt).toBe("42501");
    }
  });

  it("no trigger reacts to backup_codes; the factor, grant, account and user triggers are exactly the reviewed set", async () => {
    const r = await fx.query<{ t: string; g: string; def: string }>(
      `select c.relname as t, tg.tgname as g, pg_get_triggerdef(tg.oid) as def from pg_trigger tg join pg_class c on c.oid = tg.tgrelid
        where not tg.tgisinternal and c.relname in ('auth_two_factor', 'auth_account', 'staff_role_grant', 'auth_user', 'auth_session', 'auth_security_state') order by 1, 2`,
    );
    expect(r.rows.some((x) => /backup_codes/.test(x.def))).toBe(false);
    expect(r.rows.map((x) => `${x.t}.${x.g}`)).toEqual([
      "auth_account.auth_account_security_epoch",
      "auth_security_state.auth_security_state_guard",
      "auth_security_state.auth_security_state_no_truncate",
      "auth_session.auth_session_insert_guard",
      "auth_session.auth_session_update_guard",
      "auth_two_factor.auth_two_factor_enabled_consistent",
      "auth_two_factor.auth_two_factor_guard",
      "auth_two_factor.auth_two_factor_no_truncate",
      "auth_two_factor.auth_two_factor_qualification_guard",
      "auth_two_factor.auth_two_factor_security_epoch",
      "auth_user.auth_user_immutable_columns",
      "auth_user.auth_user_profile_guard",
      "auth_user.auth_user_qualification_guard",
      "auth_user.auth_user_runtime_insert_guard",
      "auth_user.auth_user_security_epoch",
      "auth_user.auth_user_security_state_create",
      "auth_user.auth_user_two_factor_enabled_consistent",
      "staff_role_grant.staff_role_grant_guard",
      "staff_role_grant.staff_role_grant_no_truncate",
      "staff_role_grant.staff_role_grant_qualification_guard",
      "staff_role_grant.staff_role_grant_security_epoch",
    ]);
    // Only Teka's consumption and regeneration functions write backup_codes (static check).
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const path = await import("node:path");
    const writers: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir)) {
        const p = path.join(dir, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(p) && /update auth_two_factor set[^`]*backup_codes/s.test(readFileSync(p, "utf8"))) writers.push(path.relative(process.cwd(), p));
      }
    };
    walk(path.resolve("src"));
    expect(writers.sort()).toEqual(["src/server/account/service.ts", "src/server/mfa/service.ts"]);
  });
});

describe("security state (R1: created by the runtime role's own registration) and its monotonic guard", () => {
  it("a real registration as teka_app creates the state; verification and password reset bump it with their own privileges", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("state.reg");
    expect((await signUp(h, email)).status).toBe(200);
    const uid = (await fx.query<{ id: string }>("select id from auth_user where email = $1", [email])).rows[0]!.id;
    expect(await state(uid)).toEqual([2, 2]); // (1,1) at user insert, +1/+1 by the credential account insert
    expect((await verifyFromMail(h, email)).status).toBe(302);
    expect(await state(uid)).toEqual([2, 3]); // e-mail verification: epoch only
    expect((await signIn(h, email)).res.status).toBe(200);
    await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
    const landing = await h.call("GET", new URL(h.mailer.last("reset", email)?.url ?? "").pathname);
    const token = new URL(landing.headers.get("location") ?? "").searchParams.get("token") ?? "";
    expect((await h.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword: "Une phrase de reinitialisation complete" } })).status).toBe(200);
    expect(await state(uid)).toEqual([3, 4]);
    expect(await sessionsOf(uid)).toBe(0);
  });

  it("the guard only lets values stay or grow by exactly one (runtime and migrator alike); a credential change is always an epoch change", async () => {
    const a = await rawAdult(app, fictional("guard"));
    for (const c of [app, migrator]) {
      for (const stmt of [
        "update auth_security_state set security_epoch = security_epoch + 2 where user_id = $1",
        "update auth_security_state set security_epoch = security_epoch - 1 where user_id = $1",
        "update auth_security_state set credential_version = credential_version + 1 where user_id = $1",
        "update auth_security_state set credential_version = credential_version - 1, security_epoch = security_epoch + 1 where user_id = $1",
      ]) {
        expect(await failsWith(c, null, stmt, [a.userId]), stmt).toBe("23514");
      }
    }
    expect(await failsWith(app, null, "insert into auth_security_state (user_id, credential_version, security_epoch) values ($1, 5, 5)", [a.userId])).toBe("23514");
  });

  it("each security event bumps exactly once with its session deletion; no-op updates and one-code consumption do not bump", async () => {
    const a = await rawAdult(app, fictional("events"));
    const [cv0, ep0] = (await state(a.userId))!;
    await migrator.query("update auth_user set status = status where id = $1", [a.userId]);
    await migrator.query("update auth_account set password = password where user_id = $1", [a.userId]).catch(() => undefined);
    expect(await state(a.userId)).toEqual([cv0, ep0]);
    expect(await sessionsOf(a.userId)).toBe(1);
    await migrator.query("update auth_user set email_verified = false where id = $1", [a.userId]);
    expect(await state(a.userId)).toEqual([cv0, ep0! + 1]);
    expect(await sessionsOf(a.userId)).toBe(0);
    await migrator.query("update auth_user set email_verified = true where id = $1", [a.userId]);
    expect(await state(a.userId)).toEqual([cv0, ep0! + 2]);
    await migrator.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'pedagogical_admin', 'test', 'event test')", [a.userId]);
    expect(await state(a.userId)).toEqual([cv0, ep0! + 3]);
    await migrator.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'event' where user_id = $1", [a.userId]);
    expect(await state(a.userId)).toEqual([cv0, ep0! + 4]);
    await migrator.query("insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('x', 'y', $1, true)", [a.userId]).catch(() => undefined);
    // The deferred flag check refuses a factor without the enabled flag in one transaction:
    await inTx(migrator, null, async () => {
      await migrator.query("insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('x', 'y', $1, true)", [a.userId]);
      await migrator.query("update auth_user set two_factor_enabled = true where id = $1", [a.userId]);
    });
    expect(await state(a.userId)).toEqual([cv0, ep0! + 5]);
    await migrator.query("update auth_two_factor set backup_codes = 'z' where user_id = $1", [a.userId]);
    expect(await state(a.userId)).toEqual([cv0, ep0! + 5]); // one-code consumption / codes write: no bump
    await migrator.query("update auth_two_factor set secret = 'x2' where user_id = $1", [a.userId]);
    expect(await state(a.userId)).toEqual([cv0, ep0! + 6]);
  });
});

describe("factor table and the enabled flag", () => {
  it("verified is NOT NULL without default and only true; one factor per adult; the flag must match at commit", async () => {
    const a = await rawAdult(app, fictional("factor"));
    expect(await failsWith(app, null, "insert into auth_two_factor (secret, backup_codes, user_id) values ('s', 'c', $1)", [a.userId])).toBe("23502");
    expect(await failsWith(app, null, "insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('s', 'c', $1, false)", [a.userId])).toBe("23514");
    expect(await failsWith(app, null, "insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('s', 'c', $1, true)", [a.userId])).toBe("23514"); // flag not set: deferred check
    expect(await failsWith(app, null, "update auth_user set two_factor_enabled = true where id = $1", [a.userId])).toBe("23514");
    await inTx(app, null, async () => {
      await app.query("insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('s', 'c', $1, true)", [a.userId]);
      await app.query("update auth_user set two_factor_enabled = true where id = $1", [a.userId]);
    });
    expect(await failsWith(app, null, "insert into auth_two_factor (secret, backup_codes, user_id, verified) values ('s2', 'c2', $1, true)", [a.userId])).toBe("23505");
    expect(await failsWith(app, null, "update auth_two_factor set verified = false where user_id = $1", [a.userId])).toBe("42501"); // no column privilege
    expect(await failsWith(migrator, null, "update auth_two_factor set verified = false where user_id = $1", [a.userId])).toBe("23514");
  });
});

describe("session stamping, proof check (TK001), clamp and immutability", () => {
  it("a stale proof epoch or a future authentication time is refused (TK001); the credential version is stamped from the state, never the caller", async () => {
    const a = await rawAdult(app, fictional("stamp"));
    const [cv, ep] = (await state(a.userId))!;
    const ins = (epoch: number, authAt = "statement_timestamp()") =>
      `insert into auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version, teka_proof_security_epoch)
       values (md5(random()::text), '${a.userId}', now() + interval '1 day', 'password', 'parent_sliding', ${authAt}, now(), 999, ${epoch})`;
    expect(await failsWith(app, null, ins(ep! - 1))).toBe("TK001");
    expect(await failsWith(app, null, ins(ep! + 1))).toBe("TK001");
    expect(await failsWith(app, null, ins(ep!, "statement_timestamp() + interval '1 minute'"))).toBe("TK001");
    await app.query(ins(ep!));
    const stamped = await fx.query<{ v: string }>("select teka_credential_version::text as v from auth_session where user_id = $1 and teka_credential_version <> 999", [a.userId]);
    expect(stamped.rows.map((r) => Number(r.v))).toContain(cv);
    // Assurance/lifetime/authentication/versions are immutable; activity only moves forward.
    for (const set of ["teka_assurance = 'password_totp'", "teka_lifetime = 'staff_absolute'", "teka_authenticated_at = now() - interval '1 hour'", "teka_proof_security_epoch = 1", "user_id = gen_random_uuid()"]) {
      expect(await failsWith(app, null, `update auth_session set ${set} where user_id = $1`, [a.userId]), set).toBe("23514");
    }
  });

  it("a staff_absolute session can never end later than authentication + 8 h (insert clamp and refresh clamp)", async () => {
    const a = await rawAdult(app, fictional("clamp"));
    const ep = (await state(a.userId))![1];
    await app.query(
      `insert into auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version, teka_proof_security_epoch)
       values (md5(random()::text), $1, now() + interval '14 days', 'password_totp', 'staff_absolute', statement_timestamp() - interval '1 hour', now(), 1, $2)`,
      [a.userId, ep],
    );
    await app.query("update auth_session set expires_at = now() + interval '14 days' where user_id = $1 and teka_lifetime = 'staff_absolute'", [a.userId]);
    const r = await fx.query<{ ok: boolean }>("select expires_at <= teka_authenticated_at + interval '8 hours' as ok from auth_session where user_id = $1 and teka_lifetime = 'staff_absolute'", [a.userId]);
    expect(r.rows).toEqual([{ ok: true }]);
  });
});

describe("assurance-aware teka_ctx_user()", () => {
  async function staffSession(userId: string, authAgo: string, idleAgo: string): Promise<Ids> {
    const sid = await rawSession(app, userId, "9 hours", { assurance: "password_totp", lifetime: "staff_absolute" });
    await fx.query("set session_replication_role = replica"); // LABELLED FIXTURE: age the row past its guards
    try {
      await fx.query("update auth_session set teka_authenticated_at = statement_timestamp() - $2::interval, teka_last_activity_at = statement_timestamp() - $3::interval, expires_at = statement_timestamp() + interval '1 hour' where id = $1", [sid, authAgo, idleAgo]);
    } finally {
      await fx.query("set session_replication_role = origin");
    }
    return { userId, sessionId: sid };
  }

  it("branches: factor holder with a password session, staff without factor, stale credential version, 8 h and 30 min boundaries (database clock)", async () => {
    const a = await staffAdult(h, t, "ctx.staff");
    const { secret: _s } = await enrol(h, a);
    expect(await inTx(app, { userId: a.userId, sessionId: await rawSession(app, a.userId) }, () => ctxUser(app))).toBeNull(); // password session of a factor holder
    expect(await inTx(app, await staffSession(a.userId, "7 hours 59 minutes", "29 minutes 59 seconds"), () => ctxUser(app))).toBe(a.userId);
    expect(await inTx(app, await staffSession(a.userId, "8 hours", "1 minute"), () => ctxUser(app))).toBeNull();
    expect(await inTx(app, await staffSession(a.userId, "1 hour", "30 minutes 1 second"), () => ctxUser(app))).toBeNull();
    const parentLifetime = await rawSession(app, a.userId, "1 hour", { assurance: "password_totp", lifetime: "parent_sliding" });
    expect(await inTx(app, { userId: a.userId, sessionId: parentLifetime }, () => ctxUser(app))).toBeNull(); // staff needs staff_absolute
    const noFactor = await staffAdult(h, t, "ctx.nofactor");
    const nf = await rawSession(app, noFactor.userId, "1 hour", { assurance: "password_totp", lifetime: "staff_absolute" });
    expect(await inTx(app, { userId: noFactor.userId, sessionId: nf }, () => ctxUser(app))).toBeNull();
    // Stale credential version (labelled fixture: the version moved without the trigger's deletion).
    const p = await rawAdult(app, fictional("ctx.version"));
    expect(await inTx(app, p, () => ctxUser(app))).toBe(p.userId);
    await fx.query("set session_replication_role = replica");
    try {
      await fx.query("update auth_security_state set credential_version = credential_version + 1, security_epoch = security_epoch + 1 where user_id = $1", [p.userId]);
    } finally {
      await fx.query("set session_replication_role = origin");
    }
    expect(await inTx(app, p, () => ctxUser(app))).toBeNull();
  });
});

describe("R3 qualification backstop: early guard, recount under staff_guard", () => {
  /** A qualified Superadmin built through the real routes (provisioning + enrolment). */
  const qualifiedSA = async (label: string) => {
    const a = await staffAdult(h, t, label);
    await enrol(h, a);
    return a;
  };
  const isQualified = async (id: string) => (await fx.query<{ q: boolean }>("select $1::uuid in (select teka_qualified_superadmin_ids()) as q", [id])).rows[0]!.q;
  const allQualified = async () => (await fx.query<{ id: string }>("select teka_qualified_superadmin_ids() as id")).rows.map((r) => r.id);
  /** Every qualified Superadmin except `keep` loses its grant (operator path, migrator). */
  async function onlyQualified(keep: string[]): Promise<void> {
    for (const id of await allQualified()) {
      if (!keep.includes(id)) await migrator.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'isolate' where user_id = $1 and revoked_at is null", [id]);
    }
  }

  it("the runtime role never removes a qualification (42501), even through a column it may update", async () => {
    const a = await qualifiedSA("q.runtime");
    expect(await failsWith(app, null, "update auth_user set email_verified = false where id = $1", [a.userId])).toBe("42501");
    expect(await failsWith(app, null, "delete from auth_two_factor where user_id = $1", [a.userId])).toBe("42501");
    expect(await isQualified(a.userId)).toBe(true);
  });

  it("the last qualified Superadmin cannot lose it through ANY path; an unqualified (pending) Superadmin can be revoked", async () => {
    const a = await qualifiedSA("q.last");
    await onlyQualified([a.userId]);
    for (const stmt of [
      "update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'r' where user_id = $1 and revoked_at is null",
      "update auth_user set status = 'suspended' where id = $1",
      "update auth_user set email_verified = false where id = $1",
      "delete from auth_two_factor where user_id = $1",
    ]) {
      expect(await failsWith(migrator, null, stmt, [a.userId]), stmt).toBe("23514");
    }
    const pending = await staffAdult(h, t, "q.pending");
    await migrator.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'pending' where user_id = $1 and revoked_at is null", [pending.userId]);
    expect(await isQualified(a.userId)).toBe(true);
  });

  it("ONE transaction removing two conditions (suspend then revoke; or two adults) is caught at its first removal, not reconstructed from the final state", async () => {
    const a = await qualifiedSA("q.combo.a");
    const b = await qualifiedSA("q.combo.b");
    await onlyQualified([a.userId, b.userId]);
    // Same adult, two conditions, while another qualified Superadmin exists: allowed.
    // Two adults in one transaction: the second removal sees the first one (own changes).
    const twoAdults = async () =>
      inTx(migrator, null, async () => {
        await migrator.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'r' where user_id = $1 and revoked_at is null", [a.userId]);
        await migrator.query("update auth_user set status = 'suspended' where id = $1", [b.userId]);
      });
    await expect(twoAdults()).rejects.toMatchObject({ code: "23514" });
    expect([await isQualified(a.userId), await isQualified(b.userId)]).toEqual([true, true]);
    await onlyQualified([a.userId]);
    const oneAdultTwoConditions = async () =>
      inTx(migrator, null, async () => {
        await migrator.query("update auth_user set status = 'suspended' where id = $1", [a.userId]);
        await migrator.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'r' where user_id = $1 and revoked_at is null", [a.userId]);
      });
    await expect(oneAdultTwoConditions()).rejects.toMatchObject({ code: "23514" });
    expect(await isQualified(a.userId)).toBe(true);
  });

  it("two concurrent removals of the two remaining qualified Superadmins through DIFFERENT paths: exactly one succeeds (serialised on staff_guard, fresh recount)", async () => {
    const a = await qualifiedSA("q.conc.a");
    const b = await qualifiedSA("q.conc.b");
    await onlyQualified([a.userId, b.userId]);
    const c1 = new pg.Client({ connectionString: t.migratorUrl });
    const c2 = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([c1.connect(), c2.connect()]);
    try {
      await c1.query("begin");
      await c2.query("begin");
      // Removal arrangement: staff_guard (L1) first. These two removal paths lock no adult row (Phase 3E:
      // operator PROVISIONING takes the adult row first, then staff_guard, as the 0008 trigger does).
      await c1.query("select id from staff_guard where id = 1 for update");
      await c1.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'conc' where user_id = $1 and revoked_at is null", [a.userId]);
      const second = (async () => {
        try {
          await c2.query("select id from staff_guard where id = 1 for update");
          await c2.query("delete from auth_two_factor where user_id = $1", [b.userId]);
          await c2.query("commit");
          return "committed";
        } catch (e) {
          await c2.query("rollback").catch(() => undefined);
          return (e as { code?: string }).code ?? "error";
        }
      })();
      await new Promise((r) => setTimeout(r, 200));
      await c1.query("commit");
      expect(await second).toBe("23514");
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
    expect([await isQualified(a.userId), await isQualified(b.userId)]).toEqual([false, true]);
  });

  it("a raw migrator removal that did not take staff_guard first still serialises through the trigger's own guard lock", async () => {
    const a = await qualifiedSA("q.raw.a");
    const b = await qualifiedSA("q.raw.b");
    await onlyQualified([a.userId, b.userId]);
    const c1 = new pg.Client({ connectionString: t.migratorUrl });
    const c2 = new pg.Client({ connectionString: t.migratorUrl });
    await Promise.all([c1.connect(), c2.connect()]);
    try {
      await c1.query("begin");
      await c1.query("update auth_user set status = 'suspended' where id = $1", [a.userId]);
      const second = (async () => {
        try {
          await c2.query("begin");
          await c2.query("update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'raw' where user_id = $1 and revoked_at is null", [b.userId]);
          await c2.query("commit");
          return "committed";
        } catch (e) {
          await c2.query("rollback").catch(() => undefined);
          return (e as { code?: string }).code ?? "error";
        }
      })();
      await new Promise((r) => setTimeout(r, 200));
      await c1.query("commit");
      expect(await second).toBe("23514");
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
    expect([await isQualified(a.userId), await isQualified(b.userId)]).toEqual([false, true]);
  });

  it("factor replacement keeps the qualification (verified stays true) and needs no guard", async () => {
    const a = await qualifiedSA("q.replace");
    await onlyQualified([a.userId]);
    await migrator.query("update auth_two_factor set secret = 'rotated' where user_id = $1", [a.userId]);
    expect(await isQualified(a.userId)).toBe(true);
  });
});

describe("proof-table invariants (database-set times, single consumption)", () => {
  it("challenges: database TTL, attempts +1 only, consumed once, keys immutable; step-ups and authorisations consumed once; permits never updated", async () => {
    const a = await rawAdult(app, fictional("proofs"));
    const ep = (await state(a.userId))![1];
    const ch = await app.query<{ id: string; ttl: string }>(
      "insert into auth_mfa_challenge (user_id, purpose, token_hash, security_epoch, expires_at) values ($1, 'sign_in', repeat('a', 64), $2, now() + interval '1 year') returning id, (expires_at - created_at)::text as ttl",
      [a.userId, ep],
    );
    expect(ch.rows[0]!.ttl).toBe("00:10:00");
    const id = ch.rows[0]!.id;
    expect(await failsWith(app, null, "update auth_mfa_challenge set attempts = attempts + 2 where id = $1", [id])).toBe("23514");
    expect(await failsWith(app, null, "update auth_mfa_challenge set expires_at = now() + interval '1 day' where id = $1", [id])).toBe("42501");
    await app.query("update auth_mfa_challenge set consumed_at = now() where id = $1", [id]);
    expect(await failsWith(app, null, "update auth_mfa_challenge set attempts = attempts + 1 where id = $1", [id])).toBe("23514");
    const su = await app.query<{ id: string }>("insert into auth_step_up (session_id, user_id, method, security_epoch, verified_at) values ($1, $2, 'password', $3, now() - interval '1 day') returning id", [a.sessionId, a.userId, ep]);
    const fresh = await fx.query<{ ok: boolean }>("select verified_at > now() - interval '1 minute' as ok from auth_step_up where id = $1", [su.rows[0]!.id]);
    expect(fresh.rows).toEqual([{ ok: true }]); // the database sets verified_at
    await app.query("update auth_step_up set consumed_at = now() where id = $1", [su.rows[0]!.id]);
    expect(await failsWith(app, null, "update auth_step_up set consumed_at = now() where id = $1", [su.rows[0]!.id])).toBe("23514");
    const auth = await migrator.query<{ id: string }>(
      "insert into auth_mfa_operator_authorization (user_id, kind, security_epoch, operator_label, reason, expires_at) values ($1, 'factor_replacement', $2, 'op', 'test', statement_timestamp() + interval '1 hour') returning id",
      [a.userId, ep],
    );
    expect(await failsWith(migrator, null, "insert into auth_mfa_operator_authorization (user_id, kind, security_epoch, operator_label, reason, expires_at) values ($1, 'factor_replacement', 1, 'op', 'test', now() + interval '25 hours')", [a.userId])).toBe("23514");
    await app.query("update auth_mfa_operator_authorization set consumed_at = now() where id = $1", [auth.rows[0]!.id]);
    expect(await failsWith(app, null, "update auth_mfa_operator_authorization set consumed_at = now() where id = $1", [auth.rows[0]!.id])).toBe("23514");
    const ch2 = await app.query<{ id: string }>("insert into auth_mfa_challenge (user_id, purpose, token_hash, security_epoch, expires_at) values ($1, 'sign_in', repeat('b', 64), $2, now()) returning id", [a.userId, ep]);
    const permit = await app.query<{ id: string; ttl: string }>(
      "insert into auth_session_permit (user_id, purpose, source_challenge_id, assurance, lifetime, authenticated_at, security_epoch, expires_at) values ($1, 'mfa_sign_in', $2, 'password_totp', 'parent_sliding', now(), $3, now() + interval '1 day') returning id, (expires_at - created_at)::text as ttl",
      [a.userId, ch2.rows[0]!.id, ep],
    );
    expect(permit.rows[0]!.ttl).toBe("00:01:00");
    expect(await failsWith(migrator, null, "update auth_session_permit set security_epoch = 999 where id = $1", [permit.rows[0]!.id])).toBe("42501");
    // R2: the rotation permit's source session is NOT a cascading foreign key.
    const fk = await fx.query<{ n: number }>("select count(*)::int as n from pg_constraint where conrelid = 'auth_session_permit'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%source_session_id%'");
    expect(fk.rows[0]!.n).toBe(0);
  });
});

export { GOOD_PASSWORD };
