/**
 * Real PostgreSQL 17: clean-database migrations, re-run, role model and the database
 * invariants claimed in docs/phase3a/DATABASE.md. Each statement that must fail is run
 * as the role whose privilege is being tested.
 */
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../../scripts/db/migrate-lib";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let app: pg.Client;
let owner: pg.Client;

beforeAll(async () => {
  t = await createTestDb("db");
  app = new pg.Client({ connectionString: t.appUrl });
  owner = new pg.Client({ connectionString: t.migratorUrl });
  await app.connect();
  await owner.connect();
});
afterAll(async () => {
  await app?.end();
  await owner?.end();
  await t?.drop();
});

async function fails(client: pg.Client, statement: string, params: unknown[] = []): Promise<string> {
  await client.query("begin");
  try {
    await client.query(statement, params);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    return (e as { code?: string }).code ?? "error";
  }
  throw new Error(`statement unexpectedly succeeded: ${statement}`);
}

async function newUser(client: pg.Client, email: string): Promise<string> {
  const r = await client.query<{ id: string }>("insert into auth_user (name, email) values ('Parent', $1) returning id", [email]);
  return r.rows[0]!.id;
}

describe("migrations", () => {
  it("apply on a clean database and are a no-op when re-run", async () => {
    const applied = await owner.query<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations");
    expect(applied.rows[0]!.n).toBe(3);
    const again = await runMigrations(t.migratorUrl);
    expect(again).toEqual({ applied: 0, total: 3 });
    const tables = await owner.query<{ tablename: string; tableowner: string }>("select tablename, tableowner from pg_tables where schemaname = 'public' order by 1");
    expect(tables.rows.map((r) => r.tablename)).toEqual([
      "audit_event",
      "auth_account",
      "auth_email_verification_use",
      "auth_rate_limit",
      "auth_session",
      "auth_user",
      "auth_verification",
      "household",
      "household_membership",
      "idempotency_record",
      "staff_guard",
      "staff_role_grant",
    ]);
    expect(new Set(tables.rows.map((r) => r.tableowner))).toEqual(new Set(["teka_migrator"]));
  });
});

describe("role model", () => {
  it("runtime role: no superuser, CREATEROLE, CREATEDB, BYPASSRLS, replication; owns nothing", async () => {
    const r = await app.query("select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication from pg_roles where rolname = current_user");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false, rolreplication: false });
    const owned = await app.query("select count(*)::int as n from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = 'teka_app'");
    expect(owned.rows[0]).toEqual({ n: 0 });
    const m = await owner.query("select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = current_user");
    expect(m.rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false });
  });

  it("runtime role cannot create objects, read migration history or touch the staff guard", async () => {
    expect(await fails(app, "create table x (id int)")).toBe("42501");
    expect(await fails(app, "select * from drizzle.__drizzle_migrations")).toBe("42501");
    expect(await fails(app, "select * from staff_guard")).toBe("42501");
    expect(await fails(app, "update staff_guard set updated_at = now()")).toBe("42501");
  });

  it("runtime role cannot grant staff roles", async () => {
    const uid = await newUser(app, "grant.target@exemple.test");
    expect(await fails(app, "insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'x', 'y')", [uid])).toBe("42501");
    expect(await fails(app, "update staff_role_grant set revoked_at = now()")).toBe("42501");
    expect(await fails(app, "delete from staff_role_grant")).toBe("42501");
  });

  it("audit log: runtime may only insert; nobody can update, delete or truncate", async () => {
    await app.query("insert into audit_event (actor_type, action, outcome) values ('system', 'test.audit.insert', 'success')");
    expect(await fails(app, "select * from audit_event")).toBe("42501");
    expect(await fails(app, "update audit_event set outcome = 'failure'")).toBe("42501");
    expect(await fails(app, "delete from audit_event")).toBe("42501");
    // Even the owner is refused by the append-only triggers.
    expect(await fails(owner, "update audit_event set outcome = 'failure'")).toBe("42501");
    expect(await fails(owner, "delete from audit_event")).toBe("42501");
    expect(await fails(owner, "truncate audit_event")).toBe("42501");
  });

  it("runtime role cannot set or change protected account columns", async () => {
    expect(await fails(app, "insert into auth_user (name, email, registration_origin) values ('Parent', 'o1@exemple.test', 'staff_provisioning')")).toBe("42501");
    expect(await fails(app, "insert into auth_user (name, email, status) values ('Parent', 'o2@exemple.test', 'suspended')")).toBe("42501");
    expect(await fails(app, "insert into auth_user (name, email, email_verified) values ('Parent', 'o3@exemple.test', true)")).toBe("42501");
    const uid = await newUser(app, "protected.cols@exemple.test");
    expect(await fails(app, "update auth_user set status = 'active' where id = $1", [uid])).toBe("42501");
    expect(await fails(app, "update auth_user set registration_origin = 'staff_provisioning' where id = $1", [uid])).toBe("42501");
    expect(await fails(app, "update auth_user set version = 9 where id = $1", [uid])).toBe("42501");
    // Allowed: what the authentication library needs.
    await app.query("update auth_user set email_verified = true, updated_at = now() where id = $1", [uid]);
    // registration_origin is immutable even for the owner.
    expect(await fails(owner, "update auth_user set registration_origin = 'invitation_signup' where id = $1", [uid])).toBe("23514");
  });

  it("enforces lowercase unique e-mail addresses and the credential-only account provider", async () => {
    expect(await fails(app, "insert into auth_user (name, email) values ('Parent', 'Upper@Exemple.test')")).toBe("23514");
    await newUser(app, "dup@exemple.test");
    expect(await fails(app, "insert into auth_user (name, email) values ('Parent', 'dup@exemple.test')")).toBe("23505");
    const uid = await newUser(app, "provider@exemple.test");
    expect(await fails(app, "insert into auth_account (account_id, provider_id, user_id) values ($1::text, 'google', $2::uuid)", [uid, uid])).toBe("23514");
  });
});

describe("household invariants", () => {
  it("at most one active owner per household (partial unique index)", async () => {
    const a = await newUser(app, "own.a@exemple.test");
    const b = await newUser(app, "own.b@exemple.test");
    await app.query("begin");
    const h = await app.query<{ id: string }>("insert into household (created_by_user_id) values ($1) returning id", [a]);
    await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [h.rows[0]!.id, a]);
    await app.query("commit");
    expect(await fails(app, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [h.rows[0]!.id, b])).toBe("23505");
    expect(await fails(app, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver')", [h.rows[0]!.id, a])).toBe("23505");
  });

  it("at least one active owner at commit (deferred constraint trigger)", async () => {
    const a = await newUser(app, "noowner@exemple.test");
    expect(await fails(app, "insert into household (created_by_user_id) values ($1)", [a])).toBe("23514");
    const none = await app.query("select count(*)::int as n from household where created_by_user_id = $1", [a]);
    expect(none.rows[0]).toEqual({ n: 0 });
  });

  it("refuses ending the only owner membership (checked by the owner role, which can update)", async () => {
    const a = await newUser(app, "endowner@exemple.test");
    await app.query("begin");
    const h = await app.query<{ id: string }>("insert into household (created_by_user_id) values ($1) returning id", [a]);
    await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [h.rows[0]!.id, a]);
    await app.query("commit");
    expect(await fails(owner, "update household_membership set status = 'left', ended_at = now() where household_id = $1", [h.rows[0]!.id])).toBe("23514");
    expect(await fails(owner, "delete from household_membership where household_id = $1", [h.rows[0]!.id])).toBe("23514");
    expect(await fails(owner, "update household_membership set household_id = gen_random_uuid() where household_id = $1", [h.rows[0]!.id])).toBe("23514");
    // A purge that deletes the household row itself is consistent.
    await owner.query("delete from household where id = $1", [h.rows[0]!.id]);
  });

  it("runtime role cannot update or delete households and memberships in Phase 3A", async () => {
    expect(await fails(app, "update household set display_name = 'x'")).toBe("42501");
    expect(await fails(app, "delete from household_membership")).toBe("42501");
  });

  it("checks household names and status consistency", async () => {
    const a = await newUser(app, "names@exemple.test");
    expect(await fails(app, "insert into household (created_by_user_id, display_name) values ($1, $2)", [a, "x".repeat(41)])).toBe("23514");
    expect(await fails(app, "insert into household (created_by_user_id, display_name) values ($1, ' padded ')", [a])).toBe("23514");
    expect(await fails(app, "insert into household (created_by_user_id, status) values ($1, 'deletion_scheduled')", [a])).toBe("23514");
  });
});

describe("staff grants", () => {
  it("can only exist in the unusable pending state and are never deleted", async () => {
    const uid = await newUser(owner, "staff.state@exemple.test");
    expect(await fails(owner, "insert into staff_role_grant (user_id, role, activation, granted_by_operator, reason) values ($1, 'superadmin', 'active', 'op', 'r')", [uid])).toBe("23514");
    await owner.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'op', 'r')", [uid]);
    expect(await fails(owner, "insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, 'superadmin', 'op', 'r')", [uid])).toBe("23505");
    expect(await fails(owner, "delete from staff_role_grant where user_id = $1", [uid])).toBe("42501");
    expect(await fails(owner, "update staff_role_grant set role = 'editorial_owner' where user_id = $1", [uid])).toBe("23514");
    const guard = await owner.query("select count(*)::int as n from staff_guard");
    expect(guard.rows[0]).toEqual({ n: 1 });
  });
});

describe("pooled connections", () => {
  it("a rolled-back transaction leaves no partial row and the pool stays usable", async () => {
    const before = await t.handle.db.execute(sql`select count(*)::int as n from household`);
    await expect(
      t.handle.db.transaction(async (tx) => {
        await tx.execute(sql`insert into audit_event (actor_type, action, outcome) values ('system', 'test.rollback', 'success')`);
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    const after = await t.handle.db.execute(sql`select count(*)::int as n from household`);
    expect(after.rows[0]).toEqual(before.rows[0]);
    const audit = await owner.query("select count(*)::int as n from audit_event where action = 'test.rollback'");
    expect(audit.rows[0]).toEqual({ n: 0 });
  });
});
