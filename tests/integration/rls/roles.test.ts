/**
 * Mandatory negative 11 (SQL role restrictions remain effective) - catalog inventory and
 * direct statements on real PostgreSQL 17. These are DATABASE-LEVEL properties (roles,
 * ownership, ACLs, policies, function definitions); they are not API tests.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { failsWith, fictional, inTx, rawAdult, rows } from "../helpers/rls";
import { createTestDb, type TestDb } from "../helpers/test-db";

let t: TestDb;
let app: pg.Client;
let migrator: pg.Client;

// Phase 3B.2 adds household_invitation and invitation_child_grant to the household zone.
const ZONE = [
  "household",
  "household_membership",
  "child_profile",
  "child_enrollment",
  "child_grant",
  "idempotency_record",
  "household_invitation",
  "invitation_child_grant",
  // Phase 3C.2: the private learning tables.
  "learning_session",
  "session_day_binding",
  "activity_event",
  // Phase 3C.3.
  "observation",
];

beforeAll(async () => {
  t = await createTestDb("roles");
  app = new pg.Client({ connectionString: t.appUrl });
  migrator = new pg.Client({ connectionString: t.migratorUrl });
  await Promise.all([app.connect(), migrator.connect()]);
});
afterAll(async () => {
  await Promise.all([app?.end(), migrator?.end()]);
  await t?.drop();
});

describe("role attributes", () => {
  it("teka_app, teka_migrator, teka_authz and teka_editor: no superuser, no BYPASSRLS, no CREATEROLE/CREATEDB/replication; teka_authz and teka_editor cannot log in", async () => {
    const r = await app.query<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolreplication: boolean; rolcanlogin: boolean; rolinherit: boolean }>(
      "select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolcanlogin, rolinherit from pg_roles where rolname in ('teka_app', 'teka_migrator', 'teka_authz', 'teka_editor') order by rolname",
    );
    expect(r.rows).toEqual([
      { rolname: "teka_app", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolcanlogin: true, rolinherit: false },
      { rolname: "teka_authz", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolcanlogin: false, rolinherit: false },
      // Phase 3D.2 (scripts/db/roles.ts, migration 0018): owner of the editorial definers only.
      { rolname: "teka_editor", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolcanlogin: false, rolinherit: false },
      { rolname: "teka_migrator", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolcanlogin: true, rolinherit: true },
    ]);
  });

  it("memberships: the runtime role belongs to no role; the migrator may SET ROLE teka_authz / teka_editor but inherits and administers neither; teka_editor is a member of nothing", async () => {
    const m = await app.query<{ role: string; member: string; admin_option: boolean; inherit_option: boolean; set_option: boolean }>(
      `select r.rolname as role, u.rolname as member, am.admin_option, am.inherit_option, am.set_option
         from pg_auth_members am join pg_roles r on r.oid = am.roleid join pg_roles u on u.oid = am.member
        where r.rolname like 'teka%' or u.rolname like 'teka%' order by 1, 2`,
    );
    expect(m.rows).toEqual([
      { role: "teka_authz", member: "teka_migrator", admin_option: false, inherit_option: false, set_option: true },
      { role: "teka_editor", member: "teka_migrator", admin_option: false, inherit_option: false, set_option: true },
    ]);
    const has = await app.query<{ a: boolean; m: boolean; p: boolean; e: boolean; pe: boolean }>(
      `select pg_has_role('teka_app', 'teka_authz', 'MEMBER') as a, pg_has_role('teka_app', 'teka_migrator', 'MEMBER') as m, pg_has_role('teka_migrator', 'teka_authz', 'USAGE') as p,
              pg_has_role('teka_app', 'teka_editor', 'MEMBER') as e, pg_has_role('teka_migrator', 'teka_editor', 'USAGE') as pe`,
    );
    expect(has.rows[0]).toEqual({ a: false, m: false, p: false, e: false, pe: false });
  });

  it("the runtime role cannot SET ROLE to the helper owner, the editorial function owner, the migrator or the superuser", async () => {
    for (const role of ["teka_authz", "teka_editor", "teka_migrator", "teka_admin"]) {
      expect(await failsWith(app, null, `set role ${role}`), role).toBe("42501");
    }
    expect(await failsWith(app, null, "set session authorization teka_admin")).toBe("42501");
  });
});

describe("ownership, row-level security flags and privileges", () => {
  it("every table is owned by the migrator; RLS is ENABLED and FORCED on every household-zone table", async () => {
    const r = await app.query<{ relname: string; owner: string; rls: boolean; force: boolean }>(
      `select c.relname, pg_get_userbyid(c.relowner) as owner, c.relrowsecurity as rls, c.relforcerowsecurity as force
         from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    );
    expect(new Set(r.rows.map((x) => x.owner))).toEqual(new Set(["teka_migrator"]));
    const zone = r.rows.filter((x) => ZONE.includes(x.relname));
    expect(zone.map((x) => x.relname).sort()).toEqual([...ZONE].sort());
    for (const z of zone) expect([z.relname, z.rls, z.force]).toEqual([z.relname, true, true]);
    // Identity, audit and reference tables are not household data (no RLS).
    expect(r.rows.filter((x) => !ZONE.includes(x.relname) && x.rls).map((x) => x.relname)).toEqual([]);
  });

  it("the runtime role owns nothing and has no TRUNCATE, REFERENCES, TRIGGER or child-zone DELETE privilege", async () => {
    const owned = await app.query("select count(*)::int as n from pg_class c where pg_get_userbyid(c.relowner) in ('teka_app', 'teka_authz', 'teka_editor')");
    expect(owned.rows[0]).toEqual({ n: 0 });
    const priv = await app.query<{ relname: string; p: string }>(
      `select c.relname, p.p from pg_class c join pg_namespace n on n.oid = c.relnamespace
         cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(p)
        where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('teka_app', c.oid, p.p)`,
    );
    expect(priv.rows).toEqual([]);
    for (const table of ["household", "household_membership", "child_profile", "child_enrollment", "child_grant", "academic_year", "household_invitation", "invitation_child_grant"]) {
      const d = await app.query<{ d: boolean }>("select has_table_privilege('teka_app', $1, 'DELETE') as d", [`public.${table}`]);
      expect([table, d.rows[0]!.d]).toEqual([table, false]);
    }
    // Table-level grants on the child zone and the Phase 3B.2 invitation tables are exactly
    // these (UPDATE only column-level; household_invitation SELECT only column-level).
    const g = await app.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
        where grantee = 'teka_app' and table_schema = 'public' and table_name in ('academic_year', 'child_profile', 'child_enrollment', 'child_grant', 'household_invitation', 'invitation_child_grant') order by 1, 2`,
    );
    expect(g.rows.map((x) => `${x.table_name}:${x.privilege_type}`)).toEqual([
      "academic_year:SELECT",
      "child_enrollment:INSERT",
      "child_enrollment:SELECT",
      "child_grant:INSERT",
      "child_grant:SELECT",
      "child_profile:INSERT",
      "child_profile:SELECT",
      "household_invitation:INSERT",
      "invitation_child_grant:INSERT",
      "invitation_child_grant:SELECT",
    ]);
    const cols = await app.query<{ c: string }>(
      `select table_name || '.' || column_name as c from information_schema.column_privileges
        where grantee = 'teka_app' and privilege_type = 'UPDATE'
          and table_schema = 'public' and table_name in ('child_profile', 'child_enrollment', 'child_grant', 'household_membership', 'household_invitation', 'invitation_child_grant') order by 1`,
    );
    expect(cols.rows.map((x) => x.c)).toEqual([
      "child_enrollment.close_reason",
      "child_enrollment.closed_at",
      "child_enrollment.start_date",
      "child_grant.revoked_at",
      "child_grant.revoked_by_user_id",
      "child_profile.archived_at",
      "child_profile.english_support_step",
      "child_profile.preferred_name",
      "child_profile.updated_at",
      "child_profile.version",
      "household_invitation.accepted_at",
      "household_invitation.accepted_by_user_id",
      "household_invitation.accepted_membership_id",
      "household_invitation.retired_at",
      "household_invitation.revoked_at",
      "household_invitation.revoked_by_user_id",
      "household_invitation.status",
      "household_membership.ended_at",
      "household_membership.status",
      "household_membership.version",
    ]);
    // Never a role, an adult, a household, an invitation link, a token hash, an address or an
    // expiry: those columns are not updatable by the runtime role at all.
    for (const [table, column] of [
      ["household_membership", "role"],
      ["household_membership", "user_id"],
      ["household_membership", "household_id"],
      ["household_membership", "invitation_id"],
      ["household_invitation", "token_hash"],
      ["household_invitation", "invited_email"],
      ["household_invitation", "expires_at"],
      ["household_invitation", "household_id"],
      ["child_grant", "permission"],
      ["child_grant", "membership_id"],
    ]) {
      const u = await app.query<{ u: boolean }>("select has_column_privilege('teka_app', $1, $2, 'UPDATE') as u", [`public.${table}`, column]);
      expect([table, column, u.rows[0]!.u]).toEqual([table, column, false]);
    }
    // The runtime role reads every invitation column except the token hash.
    // Phase 3C.2 learning tables: SELECT + INSERT; UPDATE only of the session's state columns;
    // no UPDATE or DELETE at all on day bindings, events and observations (append-only).
    // Phase 3C.3 (C3-R41, migrations 0014/0015): the INSERT on sessions, events and
    // observations is column-level and never includes "id" (database-issued private ids).
    const lg = await app.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
        where grantee = 'teka_app' and table_schema = 'public' and table_name in ('learning_session', 'session_day_binding', 'activity_event', 'observation') order by 1, 2`,
    );
    expect(lg.rows.map((x) => `${x.table_name}:${x.privilege_type}`)).toEqual([
      "activity_event:SELECT",
      "learning_session:SELECT",
      "observation:SELECT",
      "session_day_binding:INSERT",
      "session_day_binding:SELECT",
    ]);
    const ids = await app.query<{ t: string; id_insert: boolean; other_insert: boolean }>(
      `select t, has_column_privilege('teka_app', 'public.' || t, 'id', 'INSERT') as id_insert, has_column_privilege('teka_app', 'public.' || t, 'child_id', 'INSERT') as other_insert
         from unnest(array['activity_event', 'learning_session', 'observation']) as t order by 1`,
    );
    expect(ids.rows).toEqual([
      { t: "activity_event", id_insert: false, other_insert: true },
      { t: "learning_session", id_insert: false, other_insert: true },
      { t: "observation", id_insert: false, other_insert: true },
    ]);
    expect((await app.query("select has_column_privilege('teka_app', 'public.observation', 'recorded_at', 'INSERT') as r")).rows).toEqual([{ r: false }]);
    const lu = await app.query<{ c: string }>(
      `select table_name || '.' || column_name as c from information_schema.column_privileges
        where grantee = 'teka_app' and privilege_type = 'UPDATE' and table_schema = 'public' and table_name in ('learning_session', 'session_day_binding', 'activity_event', 'observation') order by 1`,
    );
    expect(lu.rows.map((x) => x.c)).toEqual([
      "learning_session.closed_local_date",
      "learning_session.self_reported_minutes",
      "learning_session.status",
      "learning_session.updated_at",
      "learning_session.version",
    ]);
    const inv = await app.query<{ c: string; s: boolean }>(
      `select a.attname as c, has_column_privilege('teka_app', c.oid, a.attnum, 'SELECT') as s from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'household_invitation' and a.attnum > 0 and not a.attisdropped order by 1`,
    );
    expect(inv.rows.filter((x) => !x.s).map((x) => x.c)).toEqual(["token_hash"]);
    expect(inv.rows.length).toBe(18);
  });

  it("the helper owner can only read the few columns its helpers need: never a session token, password or account data; the address, child names and token HASH only for the purpose-bound invitation helpers (Phase 3B.2)", async () => {
    const writes = await app.query<{ relname: string; p: string }>(
      `select c.relname, p.p from pg_class c join pg_namespace n on n.oid = c.relnamespace
         cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(p)
        where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('teka_authz', c.oid, p.p)`,
    );
    expect(writes.rows).toEqual([]);
    // has_column_privilege (information_schema hides other roles' grants from the caller).
    const cols = await app.query<{ c: string }>(
      `select c.relname || '.' || a.attname as c from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
          and has_column_privilege('teka_authz', c.oid, a.attnum, 'SELECT') order by 1`,
    );
    expect(cols.rows.map((x) => x.c).sort()).toEqual(
      [
        // Phase 3B.3 (migration 0008): the assurance-aware teka_ctx_user() reads the
        // session's assurance/lifetime/times/credential version, the adult's current
        // credential version and whether a VERIFIED factor exists (never a secret or code).
        "auth_security_state.credential_version",
        "auth_security_state.user_id",
        "auth_session.teka_assurance",
        "auth_session.teka_authenticated_at",
        "auth_session.teka_credential_version",
        "auth_session.teka_last_activity_at",
        "auth_session.teka_lifetime",
        "auth_two_factor.user_id",
        "auth_two_factor.verified",
        "auth_session.expires_at",
        "auth_session.id",
        "auth_session.user_id",
        "auth_user.email", // 3B.2: teka_ctx_email() (the context adult's own address)
        "auth_user.email_verified",
        "auth_user.id",
        "auth_user.status",
        "child_grant.child_id",
        "child_grant.household_id",
        "child_grant.membership_id",
        "child_grant.permission",
        "child_grant.revoked_at",
        "child_profile.archived_at",
        "child_profile.household_id",
        "child_profile.id",
        "child_profile.preferred_name", // 3B.2: teka_invitation_preview() only
        "household.created_by_user_id",
        "household.id",
        "household.status",
        "household_invitation.created_at",
        "household_invitation.created_by_user_id",
        "household_invitation.expires_at",
        "household_invitation.household_id",
        "household_invitation.id",
        "household_invitation.invited_email",
        "household_invitation.status",
        "household_invitation.token_hash",
        "household_membership.household_id",
        "household_membership.id",
        "household_membership.invitation_id",
        "household_membership.role",
        "household_membership.status",
        "household_membership.user_id",
        "invitation_child_grant.child_id",
        "invitation_child_grant.household_id",
        "invitation_child_grant.invitation_id",
        "invitation_child_grant.permission",
        "staff_role_grant.revoked_at",
        "staff_role_grant.user_id",
        // Phase 3C.2 (migration 0012): the learning definer helpers read dates, states, keys and
        // the hash-bound content they verify; never a child name, a note or an adult's account.
        "learning_test_clock.id",
        "learning_test_clock.today",
        "child_enrollment.id",
        "child_enrollment.household_id",
        "child_enrollment.child_id",
        "child_enrollment.opened_at",
        "child_enrollment.closed_at",
        "child_enrollment.year_start",
        "child_enrollment.year_end",
        "curriculum_revision.id",
        "curriculum_revision.academic_year_id",
        "curriculum_revision.sealed",
        "package_revision.id",
        "package_revision.package_id",
        "package_revision.revision_no",
        "package_revision.manifest",
        "package_revision.manifest_sha256",
        "lesson_revision.id",
        "lesson_revision.package_revision_id",
        "lesson_revision.curriculum_revision_id",
        "lesson_revision.academic_year_id",
        "lesson_revision.level",
        "lesson_revision.lesson_date",
        "lesson_revision.content_origin",
        "lesson_revision.content",
        "lesson_revision.content_sha256",
        "lesson_activity.lesson_revision_id",
        "lesson_activity.activity_index",
        "lesson_activity.optional",
        "lesson_activity.minutes",
        "lesson_activity_competency.lesson_revision_id",
        "lesson_activity_competency.activity_index",
        "lesson_activity_competency.tag_kind",
        "lesson_activity_competency.competency_id",
        "owner_decision.id",
        "owner_decision.package_revision_id",
        "owner_decision.decision_kind",
        "owner_decision.decision",
        "owner_decision.accepted_scope",
        "owner_decision.bound_manifest_sha256",
        "owner_decision.visibility_scope",
        "published_lesson.academic_year_id",
        "published_lesson.level",
        "published_lesson.lesson_date",
        "published_lesson.lesson_revision_id",
        "learning_session.id",
        "learning_session.household_id",
        "learning_session.child_id",
        "learning_session.enrollment_id",
        "learning_session.level",
        "learning_session.academic_year_id",
        "learning_session.planned_lesson_revision_id",
        "learning_session.planned_date",
        "learning_session.started_on",
        "learning_session.status",
        "activity_event.session_id",
        "activity_event.kind",
        "activity_event.activity_index",
        "activity_event.actual_local_date",
        // Phase 3C.3 (migration 0014): the open enrollment's level and year (new-observation
        // check) and the keys of a correction target (reference helper); never a dimension,
        // a note or an adult.
        "child_enrollment.level",
        "child_enrollment.academic_year_id",
        "observation.id",
        "observation.household_id",
        "observation.child_id",
        "observation.curriculum_revision_id",
        "observation.competency_id",
        "observation.recorded_at",
        // Phase 3D.2 (migration 0018): the extended availability helper, run inside the learning
        // definer triggers, reads the visibility change and the withdrawn / restored events.
        "owner_visibility_change.owner_decision_id",
        "owner_visibility_change.package_revision_id",
        "owner_visibility_change.to_scope",
        "editorial_publication_event.id",
        "editorial_publication_event.kind",
        "editorial_publication_event.lesson_revision_id",
        // Phase 3E (migration 0022): the availability helper reads the database class through the
        // invoker teka_database_purpose_class(): the four non-secret purpose columns (never sealed_by
        // or sealed_at), read-only.
        "database_purpose.id",
        "database_purpose.purpose",
        "database_purpose.database_name",
        "database_purpose.system_identifier",
      ].sort(),
    );
    // Phase 3C.2 (R65): the ONLY write-shaped privilege of the helper owner is one column of
    // child_profile, needed by teka_learning_lock_child() to take SELECT ... FOR SHARE; the
    // purpose-specific policy below makes every actual UPDATE fail (WITH CHECK false).
    const authzUpdate = await app.query<{ c: string }>(
      `select c.relname || '.' || a.attname as c from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
          and (has_column_privilege('teka_authz', c.oid, a.attnum, 'UPDATE') or has_column_privilege('teka_authz', c.oid, a.attnum, 'INSERT')) order by 1`,
    );
    expect(authzUpdate.rows.map((x) => x.c)).toEqual(["child_profile.updated_at"]);
    // Never a session token, a password, a name or status of an account, an audit row.
    for (const [table, column] of [
      ["auth_session", "token"],
      ["auth_account", "password"],
      ["auth_user", "name"],
      ["audit_event", "metadata"],
      ["auth_two_factor", "secret"],
      ["auth_two_factor", "backup_codes"],
      ["auth_mfa_pending_factor", "secret_ciphertext"],
      ["auth_mfa_challenge", "token_hash"],
    ]) {
      const s = await app.query<{ s: boolean }>("select has_column_privilege('teka_authz', $1, $2, 'SELECT') as s", [`public.${table}`, column]);
      expect([table, column, s.rows[0]!.s]).toEqual([table, column, false]);
    }
    const schemaCreate = await app.query<{ a: boolean; r: boolean }>("select has_schema_privilege('teka_authz', 'public', 'CREATE') as a, has_schema_privilege('teka_app', 'public', 'CREATE') as r");
    expect(schemaCreate.rows[0]).toEqual({ a: false, r: false });
  });

  it("the runtime role cannot disable or bypass RLS, create policies, functions or tables, or truncate", async () => {
    const owner = await rawAdult(app, fictional("roles.ddl"));
    for (const stmt of [
      "alter table household disable row level security",
      "alter table child_profile no force row level security",
      "create policy p_all on child_profile for select to teka_app using (true)",
      "drop policy child_profile_read on child_profile",
      "create function public.x() returns int language sql as 'select 1'",
      "create table public.y (id int)",
      "truncate child_profile",
      "truncate household cascade",
      "alter function public.teka_ctx_user() owner to teka_app",
    ]) {
      expect(await failsWith(app, owner, stmt), stmt).toBe("42501");
    }
    // A non-owner GRANT is a PostgreSQL warning-level no-op: assert it granted nothing.
    await inTx(app, owner, () => app.query("grant select on child_profile to public"));
    const pub = await app.query<{ s: boolean; e: boolean }>(
      "select has_table_privilege('public', 'child_profile', 'SELECT') as s, has_function_privilege('public', 'public.teka_ctx_user()', 'EXECUTE') as e",
    );
    expect(pub.rows[0]).toEqual({ s: false, e: false });
  });
});

describe("SECURITY DEFINER inventory and policies", () => {
  it("every SECURITY DEFINER function is a reviewed helper: owner teka_authz, pinned search_path, no PUBLIC execute, no user-id argument", async () => {
    const all = await app.query<{ sig: string; owner: string; config: string[] | null; vol: string; public_exec: boolean; app_exec: boolean; args: string }>(
      `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, pg_get_userbyid(p.proowner) as owner,
              p.proconfig as config, p.provolatile as vol, has_function_privilege('public', p.oid, 'EXECUTE') as public_exec,
              has_function_privilege('teka_app', p.oid, 'EXECUTE') as app_exec, pg_get_function_identity_arguments(p.oid) as args
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef order by 1`,
    );
    // Phase 3D.2: the only other definer owner is teka_editor (its exact inventory: next test). Phase 07-C (0029): the
    // migrator owns exactly the three Superadmin security definers (pinned here: search_path, no PUBLIC execute, EXECUTE
    // for teka_app; behaviour in security-admin.test.ts). Their actor helper teka_admin_actor() is invoker-rights and
    // owner-only (asserted by the 0029 self-check and security-admin.test.ts).
    expect(new Set(all.rows.map((x) => x.owner))).toEqual(new Set(["teka_authz", "teka_editor", "teka_migrator"]));
    const migratorDefiners = all.rows.filter((x) => x.owner === "teka_migrator");
    expect(migratorDefiners.map((x) => [x.sig, x.config, x.public_exec, x.app_exec])).toEqual([
      [
        "teka_admin_audit_page(p_before bigint, p_limit integer, p_action_prefix text, p_outcome text, p_since timestamp with time zone, p_until timestamp with time zone, p_request_id text)",
        ["search_path=pg_catalog, pg_temp"],
        false,
        true,
      ],
      ["teka_admin_revoke_staff_grant(p_grant uuid, p_reason text, p_request_id text)", ["search_path=pg_catalog, pg_temp"], false, true],
      ["teka_admin_staff_grants(p_include_revoked boolean)", ["search_path=pg_catalog, pg_temp"], false, true],
    ]);
    const r = { rows: all.rows.filter((x) => x.owner === "teka_authz") };
    expect(r.rows.map((x) => x.sig).sort()).toEqual(
      [
        "teka_ctx_user()",
        "teka_enrollment_requires_active_child()",
        "teka_household_requires_owner()",
        "teka_rls_can_read_child(hid uuid, cid uuid)",
        "teka_rls_can_record_child(hid uuid, cid uuid)",
        "teka_rls_household_is_bootstrappable(hid uuid)",
        "teka_rls_is_active_member(hid uuid)",
        "teka_rls_is_my_active_membership(mid uuid)",
        "teka_rls_is_owner(hid uuid)",
        // Phase 3B.2 (migration 0006): invitation context and predicates.
        "teka_ctx_email()",
        "teka_ctx_invitation_hash()",
        "teka_invitation_accept_exact()",
        "teka_invitation_lookup()",
        "teka_invitation_preview()",
        "teka_rls_invitation_acceptable(iid uuid, hid uuid)",
        "teka_rls_invitation_grant_fillable(iid uuid, hid uuid, cid uuid)",
        "teka_rls_invitation_grant_matches(hid uuid, mid uuid, cid uuid, perm text, gby uuid)",
        "teka_rls_invitation_is_mine(iid uuid)",
        "teka_rls_invitation_membership_matches(mid uuid, iid uuid, hid uuid)",
        "teka_rls_owner_can_grant(hid uuid, mid uuid, cid uuid)",
        // Phase 3C.2 (migration 0012): learning clock, child row lock, dated-write re-validation triggers.
        "teka_learning_today()",
        "teka_learning_clock_is_fixed()",
        "teka_learning_lock_child(hid uuid, cid uuid)",
        "teka_learning_session_after()",
        "teka_learning_binding_after()",
        "teka_learning_event_after()",
        // Phase 3C.3 (migrations 0014/0015): observation re-validation trigger and the C3-R41
        // reference helpers of the learning INSERT policies.
        "teka_observation_after()",
        "teka_rls_observation_session_ref(sid uuid, hid uuid, cid uuid, lvl text)",
        "teka_rls_observation_target_ref(obs uuid, hid uuid, cid uuid, crev text, comp text)",
        "teka_rls_learning_enrollment_ref(eid uuid, hid uuid, cid uuid, lvl text, yr text)",
        "teka_rls_learning_session_ref(sid uuid, hid uuid, cid uuid, rev uuid)",
      ].sort(),
    );
    for (const f of r.rows) {
      expect([f.sig, f.owner]).toEqual([f.sig, "teka_authz"]);
      expect([f.sig, f.config]).toEqual([f.sig, ["search_path=pg_catalog, pg_temp"]]);
      expect([f.sig, f.public_exec]).toEqual([f.sig, false]);
      // Arguments are row keys of the row being checked (household, child, membership,
      // invitation, the row's permission and its granter): never "which adult may" - every
      // helper answers for the CURRENT validated context only.
      // Phase 3C.3: the reference helpers also take the referenced row's keys (session,
      // enrollment, observation) and the scope columns of the row being checked (level,
      // year, lesson revision, curriculum revision, competency) - still never an adult.
      const names = f.args ? f.args.split(", ").map((x) => x.split(" ")[0]) : [];
      for (const n of names) expect([f.sig, n]).toEqual([f.sig, expect.stringMatching(/^(hid|cid|mid|iid|perm|gby|sid|eid|obs|lvl|yr|rev|crev|comp)$/)]);
    }
    // Policy predicates and the two invitee functions are executable by the runtime role;
    // the trigger functions and the token/e-mail context helpers are not.
    const exec = Object.fromEntries(r.rows.map((x): [string, boolean] => [x.sig.split("(")[0]!, x.app_exec]));
    expect(exec).toEqual({
      teka_ctx_user: true,
      teka_rls_is_owner: true,
      teka_rls_is_active_member: true,
      teka_rls_is_my_active_membership: true,
      teka_rls_can_read_child: true,
      teka_rls_can_record_child: true,
      teka_rls_household_is_bootstrappable: true,
      teka_household_requires_owner: false,
      teka_enrollment_requires_active_child: false,
      teka_ctx_email: false,
      teka_ctx_invitation_hash: false,
      teka_invitation_accept_exact: false,
      teka_invitation_lookup: true,
      teka_invitation_preview: true,
      teka_rls_invitation_acceptable: true,
      teka_rls_invitation_grant_fillable: true,
      teka_rls_invitation_grant_matches: true,
      teka_rls_invitation_is_mine: true,
      teka_rls_invitation_membership_matches: true,
      teka_rls_owner_can_grant: true,
      teka_learning_today: true,
      teka_learning_clock_is_fixed: true,
      teka_learning_lock_child: true,
      teka_learning_session_after: false,
      teka_learning_binding_after: false,
      teka_learning_event_after: false,
      teka_observation_after: false,
      teka_rls_observation_session_ref: true,
      teka_rls_observation_target_ref: true,
      teka_rls_learning_enrollment_ref: true,
      teka_rls_learning_session_ref: true,
    });
    // The predicates are STABLE; the trigger functions VOLATILE (they see earlier rows of the same transaction).
    expect(Object.fromEntries(r.rows.map((x) => [x.sig.split("(")[0], x.vol]))).toMatchObject({
      teka_rls_learning_session_ref: "s",
      teka_rls_observation_target_ref: "s",
      teka_ctx_user: "s",
      teka_rls_can_read_child: "s",
      teka_household_requires_owner: "v",
      teka_ctx_invitation_hash: "s",
      teka_invitation_preview: "s",
      teka_rls_invitation_acceptable: "s",
      teka_invitation_accept_exact: "v",
      teka_learning_today: "s",
      teka_learning_lock_child: "v",
      teka_learning_event_after: "v",
    });
  });

  it("Phase 3D.2: teka_editor owns exactly the thirteen reviewed editorial definers (pinned search_path, no PUBLIC execute, teka_app EXECUTE, VOLATILE, no actor / role / proof argument) and no other object", async () => {
    const r = await app.query<{ sig: string; definer: boolean; config: string[] | null; vol: string; public_exec: boolean; app_exec: boolean; args: string }>(
      `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, p.prosecdef as definer, p.proconfig as config, p.provolatile as vol,
              has_function_privilege('public', p.oid, 'EXECUTE') as public_exec, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app_exec,
              pg_get_function_identity_arguments(p.oid) as args
         from pg_proc p where pg_get_userbyid(p.proowner) = 'teka_editor' order by 1`,
    );
    expect(r.rows.map((x) => x.sig.split("(")[0]).sort()).toEqual(
      [
        "teka_editorial_roles",
        "teka_editorial_authorize",
        "teka_editorial_create_package",
        "teka_editorial_import_revision",
        "teka_editorial_transition",
        "teka_editorial_record_finding",
        "teka_editorial_resolve_finding",
        "teka_editorial_declare_gate",
        "teka_editorial_present",
        "teka_editorial_decide",
        "teka_editorial_make_visible",
        "teka_editorial_withdraw",
        "teka_editorial_restore",
      ].sort(),
    );
    expect(r.rows).toHaveLength(13);
    for (const f of r.rows) {
      expect([f.sig, f.definer, f.config, f.vol, f.public_exec, f.app_exec]).toEqual([f.sig, true, ["search_path=pg_catalog, pg_temp"], "v", false, true]);
      // The actor, its role, session and proof are re-derived by SQL: never an argument.
      expect([f.sig, /\b(p_)?(user|actor|role|session|proof|step_up|epoch)\w*\s/.test(f.args)]).toEqual([f.sig, false]);
    }
    const owned = await app.query("select count(*)::int as n from pg_class c where pg_get_userbyid(c.relowner) = 'teka_editor'");
    expect(owned.rows[0]).toEqual({ n: 0 });
    // Internal helpers: executable by the function owner only, never by the runtime role.
    const helpers = await app.query<{ n: string; app: boolean; editor: boolean; pub: boolean }>(
      `select p.proname as n, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app, has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor,
              has_function_privilege('public', p.oid, 'EXECUTE') as pub
         from pg_proc p join pg_namespace s on s.oid = p.pronamespace
        where s.nspname = 'public' and p.proname like 'teka\\_editorial\\_%' and not p.prosecdef and p.prorettype <> 'trigger'::regtype order by 1`,
    );
    expect(helpers.rows.length).toBeGreaterThanOrEqual(15);
    for (const h of helpers.rows) expect([h.n, h.app, h.editor, h.pub]).toEqual([h.n, false, true, false]);
    // The corrected-source helpers (lock order, capability map, finding lineage) are among them.
    for (const n of ["teka_editorial_lock_actor", "teka_editorial_lock_media", "teka_editorial_operation_roles", "teka_editorial_lineage_findings", "teka_editorial_review_evidence"]) {
      expect([n, helpers.rows.some((h) => h.n === n)]).toEqual([n, true]);
    }
  });

  it("Phase 3D.2: teka_editor reads only identity FACTS (never a token, password, secret, code, address or name), locks its own adult and session rows, consumes a proof, appends content; never deletes; no household zone", async () => {
    const cols = async (priv: string) =>
      (
        await app.query<{ c: string }>(
          `select c.relname || '.' || a.attname as c from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and has_column_privilege('teka_editor', c.oid, a.attnum, $1) order by 1`,
          [priv],
        )
      ).rows.map((x) => x.c);
    const updates = await cols("UPDATE");
    expect(updates.sort()).toEqual(
      [
        "auth_session.teka_last_activity_at", // lock-only (SELECT ... FOR UPDATE)
        "auth_step_up.consumed_at",
        "auth_user.updated_at", // lock-only (the per-adult SELECT ... FOR NO KEY UPDATE, lock order step 1)
        "published_lesson.content_origin",
        "published_lesson.lesson_revision_id",
        "published_lesson.owner_decision_id",
        "published_lesson.package_revision_id",
        "published_lesson.published_at",
      ].sort(),
    );
    const selects = new Set(await cols("SELECT"));
    for (const secret of ["auth_session.token", "auth_account.password", "auth_two_factor.secret", "auth_two_factor.backup_codes", "auth_user.email", "auth_user.name", "auth_mfa_challenge.token_hash"]) {
      expect([secret, selects.has(secret)]).toEqual([secret, false]);
    }
    for (const fact of ["auth_session.teka_assurance", "auth_user.status", "auth_security_state.security_epoch", "auth_two_factor.verified", "staff_role_grant.role", "auth_step_up.verified_at"]) {
      expect([fact, selects.has(fact)]).toEqual([fact, true]);
    }
    const zone = [...ZONE, "audit_event", "mail_outbox", "learning_test_clock", "staff_guard"];
    for (const tbl of zone) {
      const any = await app.query<{ s: boolean; i: boolean; u: boolean }>(
        "select has_any_column_privilege('teka_editor', $1, 'SELECT') as s, has_any_column_privilege('teka_editor', $1, 'INSERT') as i, has_any_column_privilege('teka_editor', $1, 'UPDATE') as u",
        [`public.${tbl}`],
      );
      expect([tbl, any.rows[0]]).toEqual([tbl, { s: false, i: false, u: false }]);
    }
    const destructive = await app.query<{ relname: string; p: string }>(
      `select c.relname, p.p from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join (values ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(p)
        where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('teka_editor', c.oid, p.p)`,
    );
    expect(destructive.rows).toEqual([]);
    const schema = await app.query<{ c: boolean; u: boolean }>("select has_schema_privilege('teka_editor', 'public', 'CREATE') as c, has_schema_privilege('teka_editor', 'public', 'USAGE') as u");
    expect(schema.rows[0]).toEqual({ c: false, u: true });
  });

  it("no policy expression reads a table directly (no recursion): only columns and the reviewed helpers", async () => {
    const r = await app.query<{ tablename: string; policyname: string; roles: string[]; cmd: string; permissive: string; qual: string | null; with_check: string | null }>(
      "select tablename, policyname, roles::text[] as roles, cmd, permissive, qual, with_check from pg_policies where schemaname = 'public' order by tablename, policyname",
    );
    expect(new Set(r.rows.map((p) => p.tablename))).toEqual(new Set(ZONE));
    for (const p of r.rows) {
      const expr = `${p.qual ?? ""} ${p.with_check ?? ""}`.toLowerCase();
      expect([p.policyname, /\bselect\b|\bfrom\b|\bjoin\b/.test(expr)]).toEqual([p.policyname, false]);
      const calls = [...expr.matchAll(/([a-z_][a-z0-9_]*)\(/g)].map((m) => m[1]);
      for (const c of calls) expect([p.policyname, c]).toEqual([p.policyname, expect.stringMatching(/^teka_(ctx_user|rls_[a-z_]+)$/)]);
      expect(["{teka_app}", "{teka_authz}"]).toContain(`{${p.roles.join(",")}}`);
    }
    // One RESTRICTIVE "context required" policy per table, for the runtime role, on ALL commands.
    const restrictive = r.rows.filter((p) => p.permissive === "RESTRICTIVE");
    expect(restrictive.map((p) => p.tablename).sort()).toEqual([...ZONE].sort());
    for (const p of restrictive) expect([p.cmd, p.roles]).toEqual(["ALL", ["teka_app"]]);
    // The helper owner only ever gets SELECT USING (true), except ONE purpose-specific lock
    // policy (Phase 3C.2, R65): UPDATE on child_profile whose WITH CHECK is false, so the
    // helper can lock (FOR SHARE) a child the CURRENT context may record for and never write it.
    const authzPolicies = r.rows.filter((x) => x.roles.includes("teka_authz"));
    for (const p of authzPolicies.filter((x) => x.policyname !== "child_profile_authz_learning_lock")) expect([p.policyname, p.cmd, p.qual, p.with_check]).toEqual([p.policyname, "SELECT", "true", null]);
    expect(authzPolicies.filter((x) => x.policyname === "child_profile_authz_learning_lock").map((p) => [p.tablename, p.cmd, p.qual, p.with_check])).toEqual([
      ["child_profile", "UPDATE", "teka_rls_can_record_child(household_id, id)", "false"],
    ]);
    // No DELETE policy anywhere in the household zone except the actor's own idempotency records.
    expect(r.rows.filter((p) => p.tablename !== "idempotency_record" && p.cmd === "DELETE")).toEqual([]);
    // Phase 3B.2: grants are written by the owner or by the invitee's acceptance and only
    // ever revoked (UPDATE); proposals are never updated; no runtime UPDATE of an owner row.
    const perms = (table: string) =>
      r.rows.filter((p) => p.tablename === table && p.roles.includes("teka_app") && p.permissive === "PERMISSIVE").map((p) => `${p.policyname}:${p.cmd}`);
    expect(perms("child_grant")).toEqual(["child_grant_invitation_insert:INSERT", "child_grant_owner_insert:INSERT", "child_grant_read:SELECT", "child_grant_revoke:UPDATE"]);
    expect(perms("invitation_child_grant")).toEqual(["invitation_child_grant_invitee_select:SELECT", "invitation_child_grant_owner_insert:INSERT", "invitation_child_grant_owner_select:SELECT"]);
    expect(perms("household_invitation")).toEqual([
      "household_invitation_invitee_select:SELECT",
      "household_invitation_invitee_update:UPDATE",
      "household_invitation_owner_insert:INSERT",
      "household_invitation_owner_select:SELECT",
      "household_invitation_owner_update:UPDATE",
    ]);
    expect(perms("household_membership")).toEqual([
      "household_membership_bootstrap_insert:INSERT",
      "household_membership_invitation_insert:INSERT",
      "household_membership_member_select:SELECT",
      "household_membership_owner_update:UPDATE",
      "household_membership_self_leave:UPDATE",
    ]);
    // Every membership UPDATE policy is limited to caregiver rows (USING and WITH CHECK).
    for (const p of r.rows.filter((x) => x.tablename === "household_membership" && x.cmd === "UPDATE")) {
      expect([p.policyname, p.qual, p.with_check]).toEqual([p.policyname, expect.stringContaining("'caregiver'"), expect.stringContaining("'caregiver'")]);
    }
  });

  it("the helpers answer only for the CURRENT validated context (no context = false everywhere)", async () => {
    const ids = await rawAdult(app, fictional("roles.helpers"));
    const noCtx = await rows<Record<string, unknown>>(
      app,
      null,
      "select teka_ctx_user() as u, teka_rls_is_owner(gen_random_uuid()) as o, teka_rls_can_read_child(gen_random_uuid(), gen_random_uuid()) as r, teka_rls_household_is_bootstrappable(gen_random_uuid()) as b",
    );
    expect(noCtx).toEqual([{ u: null, o: false, r: false, b: false }]);
    // Phase 3B.2 helpers: nothing without a context (and without a bound token).
    const noCtxInv = await rows<Record<string, unknown>>(
      app,
      null,
      `select teka_rls_invitation_is_mine(gen_random_uuid()) as m, teka_rls_invitation_acceptable(gen_random_uuid(), gen_random_uuid()) as a,
              teka_rls_owner_can_grant(gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) as g,
              (select count(*)::int from teka_invitation_lookup()) as l, (select count(*)::int from teka_invitation_preview()) as p`,
    );
    expect(noCtxInv).toEqual([{ m: false, a: false, g: false, l: 0, p: 0 }]);
    expect(await failsWith(app, ids, "select teka_ctx_invitation_hash()")).toBe("42501");
    expect(await failsWith(app, ids, "select teka_ctx_email()")).toBe("42501");
    const withCtx = await inTx(app, ids, async () => (await app.query<{ u: string | null }>("select teka_ctx_user()::text as u")).rows[0]);
    expect(withCtx).toEqual({ u: ids.userId });
  });

  it("migrator ownership of the household zone gives it no row under FORCE RLS (separation of migration and data access)", async () => {
    const a = await rawAdult(app, fictional("roles.sep"));
    const hid = crypto.randomUUID();
    await inTx(app, a, async () => {
      await app.query("insert into household (id, created_by_user_id) values ($1, $2)", [hid, a.userId]);
      await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, a.userId]);
    });
    expect((await migrator.query("select count(*)::int as n from household")).rows[0]).toEqual({ n: 0 });
    expect((await migrator.query("select count(*)::int as n from household_membership")).rows[0]).toEqual({ n: 0 });
    // Even with a forged context: the policies are for teka_app only.
    await migrator.query("begin");
    try {
      await migrator.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [a.sessionId, a.userId]);
      expect((await migrator.query("select count(*)::int as n from household")).rows[0]).toEqual({ n: 0 });
    } finally {
      await migrator.query("rollback");
    }
    // Positive control: the runtime role with the owner's context sees it.
    expect((await rows<{ id: string }>(app, a, "select id from household")).map((r) => r.id)).toEqual([hid]);
  });
});
