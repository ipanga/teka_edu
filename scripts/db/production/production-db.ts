/**
 * OVH production readiness: the production database operator path (owner-run, one-shot migrator container on the
 * private egress network). It NEVER runs during Web start-up, never uses db:bootstrap or DATABASE_ADMIN_URL, never
 * creates or alters roles, databases or cluster settings (those are the owner's reviewed provisioning SQL,
 * deploy/ovh/db/). It connects as teka_migrator through the SAME pinned endpoint and Teka-CA TLS verification as the
 * runtime (src/server/config/production.ts), then refuses to act unless the connected target proves to be the
 * dedicated Teka production database with the reviewed least-privilege role model.
 *
 * Output: fixed codes and counts only; never a DSN, password, host detail beyond the pinned constants, or a driver
 * error body.
 */
import pg from "pg";
import {
  parsePinnedDatabaseUrl,
  pinnedPgConfig,
  PRODUCTION_DATABASE,
  readSecretFile,
  refusedEnvironmentIssues,
  validateCaBundle,
  type SecretReader,
} from "../../../src/server/config/production";

export const MIGRATOR_SECRET_FILE = "teka_migrator_database_url";
export const CONFIRM_VARIABLE = "TEKA_CONFIRM_DATABASE";
const SYSID = /^[0-9]{1,20}$/;

export class ProductionDbError extends Error {
  constructor(readonly code: string, readonly issues: readonly string[] = []) {
    super(issues.length ? `${code}: ${issues.join("; ")}` : code);
    this.name = "ProductionDbError";
  }
}

export type MigratorSettings = { password: string; ca: string; expectedSystemIdentifier: string | null };

/** Validates the operator environment and secret files (names only in errors). */
export function readMigratorSettings(env: Readonly<Record<string, string | undefined>>, readSecret: SecretReader = readSecretFile): MigratorSettings {
  const issues: string[] = [];
  if (env.TEKA_ENV !== "production") issues.push("TEKA_ENV must be production");
  if (env[CONFIRM_VARIABLE] !== PRODUCTION_DATABASE.database) issues.push(`${CONFIRM_VARIABLE} must name the dedicated database exactly`);
  issues.push(...refusedEnvironmentIssues(env));
  const raw = readSecret(MIGRATOR_SECRET_FILE);
  const dsn = parsePinnedDatabaseUrl(raw?.replace(/\r?\n$/, ""), PRODUCTION_DATABASE.migratorRole, MIGRATOR_SECRET_FILE);
  if ("issue" in dsn) issues.push(dsn.issue);
  const ca = validateCaBundle(readSecret("teka_db_ca.pem"));
  if ("issue" in ca) issues.push(ca.issue);
  // Empty means "not recorded" (Compose passes an empty default); anything else must be the decimal identifier.
  const sysid = env.TEKA_EXPECTED_SYSTEM_IDENTIFIER === "" ? undefined : env.TEKA_EXPECTED_SYSTEM_IDENTIFIER;
  if (sysid !== undefined && !SYSID.test(sysid)) issues.push("TEKA_EXPECTED_SYSTEM_IDENTIFIER must be the cluster's decimal system identifier");
  if (issues.length || "issue" in dsn || "issue" in ca) throw new ProductionDbError("configuration_refused", issues);
  return { password: dsn.password, ca: ca.ca, expectedSystemIdentifier: sysid ?? null };
}

export async function connectMigrator(s: MigratorSettings): Promise<pg.Client> {
  const cfg = pinnedPgConfig(PRODUCTION_DATABASE.migratorRole, s.password, s.ca);
  const client = new pg.Client({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: { ...cfg.ssl },
    application_name: "teka-production-operator",
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
  } catch {
    // Never echo the driver error (it can name hosts, users or TLS details).
    throw new ProductionDbError("connection_refused");
  }
  return client;
}

export type Queryable = { query: <R extends pg.QueryResultRow = pg.QueryResultRow>(text: string) => Promise<pg.QueryResult<R>> };

export type TargetFacts = {
  database: string;
  currentUser: string;
  sessionUser: string;
  serverAddress: string | null;
  serverPort: number | null;
  ssl: boolean;
  tlsVersion: string | null;
  serverVersionNum: number;
  databaseOwner: string;
  systemIdentifier: string | null;
  pgControlSystemDefaultAcl: boolean;
  extraSchemas: string[];
  /** Catalog facts per extra schema: owner, runtime-role CREATE, PUBLIC CREATE / USAGE. */
  schemaDetails: { name: string; owner: string; appCreate: boolean; publicCreate: boolean; publicUsage: boolean }[];
  roles: { name: string; login: boolean; superuser: boolean; createrole: boolean; createdb: boolean; replication: boolean; bypassrls: boolean; inherit: boolean; connlimit: number }[];
  memberships: { role: string; member: string; inherit: boolean; set: boolean; admin: boolean }[];
  publicConnect: boolean;
  /**
   * Migration journal fact for 0030 (the only migration that adds teka_superadmin): "absent" (no journal table, or no row
   * at created_at V2_SUPERADMIN_MIGRATION.createdAt), "reviewed" (row(s) present, every hash the reviewed one),
   * "hash_mismatch" (a row with another hash) or "unreadable" (journal table present but not readable by this session).
   */
  superadminJournal: "absent" | "reviewed" | "hash_mismatch" | "unreadable";
  /** Migration journal fact for 0031 (V2_NOT_ASSESSED_MIGRATION), same meaning as superadminJournal (Phase 07-D.1, TD-32). */
  notAssessedJournal: "absent" | "reviewed" | "hash_mismatch" | "unreadable";
  /** Whether teka_v2_pilot.attempt_not_assessed (the only object of 0031 a catalog read can tie to the journal) exists. */
  notAssessedTable: boolean;
  /** Migration journal fact for 0032 (V2_PILOT_PROGRAMME_MIGRATION), same meaning (Phase 09-A, pilot programme). */
  pilotProgrammeJournal: "absent" | "reviewed" | "hash_mismatch" | "unreadable";
  /** Whether teka_v2_release.pilot_programme (the only object of 0032) exists. */
  pilotProgrammeTable: boolean;
  /** Migration journal fact for 0033 (V2_PROGRAMME_SCHOOL_YEAR_MIGRATION), same meaning (Phase 10-A, school-year window). */
  programmeYearJournal: "absent" | "reviewed" | "hash_mismatch" | "unreadable";
  /** Whether pilot_programme_window_check is the 0033 rule (366 days; 0033 creates no object, only this definition). */
  programmeYearRule: boolean;
};

/** Read-only facts about the connected target. pg_control_system() may be revoked on a hardened cluster: handled. */
export async function readTargetFacts(c: Queryable): Promise<TargetFacts> {
  const base = await c.query<{ db: string; usr: string; su: string; addr: string | null; port: number | null; ssl: boolean | null; tls: string | null; ver: string; owner: string; acl_default: boolean; can_ctl: boolean; public_connect: boolean }>(`
    select current_database() as db, current_user as usr, session_user as su,
           host(inet_server_addr()) as addr, inet_server_port() as port,
           (select s.ssl from pg_catalog.pg_stat_ssl s where s.pid = pg_catalog.pg_backend_pid()) as ssl,
           (select s.version from pg_catalog.pg_stat_ssl s where s.pid = pg_catalog.pg_backend_pid()) as tls,
           current_setting('server_version_num') as ver,
           (select pg_catalog.pg_get_userbyid(d.datdba) from pg_catalog.pg_database d where d.datname = current_database()) as owner,
           ((select p.proacl from pg_catalog.pg_proc p where p.oid = 'pg_catalog.pg_control_system()'::pg_catalog.regprocedure) is null) as acl_default,
           pg_catalog.has_function_privilege('pg_catalog.pg_control_system()', 'EXECUTE') as can_ctl,
           pg_catalog.has_database_privilege('public', current_database(), 'CONNECT') as public_connect`);
  const b = base.rows[0];
  if (!b) throw new ProductionDbError("facts_unavailable");
  let systemIdentifier: string | null = null;
  if (b.can_ctl) {
    const s = await c.query<{ id: string }>("select system_identifier::text as id from pg_catalog.pg_control_system()");
    systemIdentifier = s.rows[0]?.id ?? null;
  }
  const schemas = await c.query<{ n: string }>("select nspname as n from pg_catalog.pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' order by 1");
  const details = await c.query<{ name: string; owner: string; app_create: boolean; public_create: boolean; public_usage: boolean }>(`
    select n.nspname as name, pg_catalog.pg_get_userbyid(n.nspowner) as owner,
           coalesce(pg_catalog.has_schema_privilege('teka_app', n.oid, 'CREATE'), false) as app_create,
           pg_catalog.has_schema_privilege('public', n.oid, 'CREATE') as public_create,
           pg_catalog.has_schema_privilege('public', n.oid, 'USAGE') as public_usage
      from pg_catalog.pg_namespace n
     where n.nspname !~ '^pg_' and n.nspname not in ('information_schema', 'public', 'drizzle') order by 1`);
  const journal = await c.query<{ present: boolean; readable: boolean }>(`
    select pg_catalog.to_regclass('drizzle.__drizzle_migrations') is not null as present,
           coalesce(pg_catalog.has_table_privilege(pg_catalog.to_regclass('drizzle.__drizzle_migrations'), 'SELECT'), false) as readable`);
  const journalFact = async (m: { createdAt: number; hash: string }): Promise<TargetFacts["superadminJournal"]> => {
    if (!journal.rows[0]?.present) return "absent";
    if (!journal.rows[0].readable) return "unreadable";
    const rows = await c.query<{ hash: string }>(`select hash from drizzle.__drizzle_migrations where created_at = ${m.createdAt}`);
    if (!rows.rows.length) return "absent";
    return rows.rows.every((r) => r.hash === m.hash) ? "reviewed" : "hash_mismatch";
  };
  const superadminJournal = await journalFact(V2_SUPERADMIN_MIGRATION);
  const notAssessedJournal = await journalFact(V2_NOT_ASSESSED_MIGRATION);
  const notAssessed = await c.query<{ present: boolean }>("select pg_catalog.to_regclass('teka_v2_pilot.attempt_not_assessed') is not null as present");
  const pilotProgrammeJournal = await journalFact(V2_PILOT_PROGRAMME_MIGRATION);
  const programme = await c.query<{ present: boolean }>("select pg_catalog.to_regclass('teka_v2_release.pilot_programme') is not null as present");
  const programmeYearJournal = await journalFact(V2_PROGRAMME_SCHOOL_YEAR_MIGRATION);
  const yearRule = await c.query<{ def: string | null }>(`
    select pg_catalog.pg_get_constraintdef(c.oid) as def from pg_catalog.pg_constraint c
     where c.conname = 'pilot_programme_window_check' and c.conrelid = pg_catalog.to_regclass('teka_v2_release.pilot_programme')`);
  const roles = await c.query<TargetFacts["roles"][number]>(`
    select rolname as name, rolcanlogin as login, rolsuper as superuser, rolcreaterole as createrole, rolcreatedb as createdb,
           rolreplication as replication, rolbypassrls as bypassrls, rolinherit as inherit, rolconnlimit as connlimit
      from pg_catalog.pg_roles where rolname in ('teka_app', 'teka_migrator', 'teka_authz', 'teka_editor') order by 1`);
  const members = await c.query<TargetFacts["memberships"][number]>(`
    select r.rolname as role, m.rolname as member, am.inherit_option as inherit, am.set_option as set, am.admin_option as admin
      from pg_catalog.pg_auth_members am join pg_catalog.pg_roles r on r.oid = am.roleid join pg_catalog.pg_roles m on m.oid = am.member
     where r.rolname like 'teka\\_%' or m.rolname like 'teka\\_%' order by 1, 2`);
  return {
    database: b.db,
    currentUser: b.usr,
    sessionUser: b.su,
    serverAddress: b.addr,
    serverPort: b.port,
    ssl: b.ssl === true,
    tlsVersion: b.tls,
    serverVersionNum: Number(b.ver),
    databaseOwner: b.owner,
    systemIdentifier,
    pgControlSystemDefaultAcl: b.acl_default,
    extraSchemas: schemas.rows.map((r) => r.n).filter((n) => n !== "public" && n !== "drizzle"),
    schemaDetails: details.rows.map((r) => ({ name: r.name, owner: r.owner, appCreate: r.app_create, publicCreate: r.public_create, publicUsage: r.public_usage })),
    roles: roles.rows,
    memberships: members.rows,
    publicConnect: b.public_connect,
    superadminJournal,
    notAssessedJournal,
    notAssessedTable: notAssessed.rows[0]?.present === true,
    pilotProgrammeJournal,
    pilotProgrammeTable: programme.rows[0]?.present === true,
    programmeYearJournal,
    programmeYearRule: yearRule.rows[0]?.def === PROGRAMME_YEAR_RULE,
  };
}

/**
 * Which extra schemas the target may hold. Always explicit:
 *  - "v1": none (default; anything unrelated to V2).
 *  - "v2-final": exactly one of the reviewed V2 sets (V2_REVIEWED_SCHEMA_SETS), each schema owned by teka_migrator, no CREATE
 *    for teka_app / PUBLIC, no PUBLIC USAGE, and every schema of the set described by the catalog read.
 */
export type SchemaExpectation = "v1" | "v2-final";
export const V2_FINAL_SCHEMAS = ["teka_v2", "teka_v2_pilot", "teka_v2_release"] as const;
/** Migration 0030 (local Superadmin console) adds this schema (owner teka_migrator, USAGE for teka_app only). */
export const V2_SUPERADMIN_SCHEMA = "teka_superadmin";
/** Journal identity of 0030_v2_superadmin_console (created_at = _journal.json "when"; hash = SHA-256 of the reviewed SQL). */
export const V2_SUPERADMIN_MIGRATION = {
  createdAt: 1797400000000,
  hash: "af1283d7fc9dce24091208af3da4f2198a8db7a19b4ae92241c418f59f07c0e1",
} as const;
/**
 * Journal identity of 0031_v2_not_assessed (Phase 07-D.1, TD-32): a table in teka_v2_pilot (no new schema, so the
 * reviewed schema sets are unchanged). The table must exist iff the journal records the reviewed 0031.
 */
export const V2_NOT_ASSESSED_MIGRATION = {
  createdAt: 1797500000000,
  hash: "d436cf7c8a191477db9af71436e95079370920cd4de88ad662c57f4abe86034d",
} as const;
/**
 * Journal identity of 0032_v2_pilot_programme (Phase 09-A): one table in teka_v2_release (no new schema, so the reviewed
 * schema sets are unchanged). The table must exist iff the journal records the reviewed 0032.
 */
export const V2_PILOT_PROGRAMME_MIGRATION = {
  createdAt: 1797600000000,
  hash: "7bc5d0cc4d2469d596ef3171c87c6361ebc7d85b3af412fc18f3febba1931c23",
} as const;
/**
 * Journal identity of 0033_v2_programme_school_year (Phase 10-A): no new object; it replaces the 0032 window rule
 * (62 days) by the school-year rule (366 days). The 0033 rule must be in place iff the journal records the reviewed 0033.
 */
export const V2_PROGRAMME_SCHOOL_YEAR_MIGRATION = {
  createdAt: 1797700000000,
  hash: "6f4d7da2488aac57a91ac080c7732a6466baa4d049e8f8349c5f00ef47f73f63",
} as const;
/** pg_get_constraintdef of pilot_programme_window_check after 0033 (PostgreSQL 17). */
export const PROGRAMME_YEAR_RULE = "CHECK (((first_lesson_date <= last_lesson_date) AND ((last_lesson_date - first_lesson_date) <= 366)))";
/**
 * The reviewed V2 schema sets, sorted: post-0026..0029, and post-0030 (Phase 07-D: before this, a database at the 0030 head
 * was refused by every production DB tool, verify included). Nothing else is ever accepted: no partial set, no extra schema.
 */
export const V2_REVIEWED_SCHEMA_SETS: readonly (readonly string[])[] = [
  [...V2_FINAL_SCHEMAS].sort(),
  [...V2_FINAL_SCHEMAS, V2_SUPERADMIN_SCHEMA].sort(),
];

/**
 * Pure: every reason the target is NOT the dedicated Teka production database with the reviewed role model.
 * An empty list is the only way any production operation proceeds.
 */
export function targetIssues(f: TargetFacts, expectedSystemIdentifier: string | null, schemas: SchemaExpectation = "v1"): string[] {
  const issues: string[] = [];
  if (f.database !== PRODUCTION_DATABASE.database) issues.push("connected database is not the dedicated production database");
  if (f.currentUser !== PRODUCTION_DATABASE.migratorRole || f.sessionUser !== PRODUCTION_DATABASE.migratorRole) issues.push("not connected as teka_migrator");
  if (f.serverAddress !== PRODUCTION_DATABASE.host || f.serverPort !== PRODUCTION_DATABASE.port) issues.push("server address is not the pinned private endpoint");
  if (!f.ssl || f.tlsVersion !== "TLSv1.3") issues.push("connection is not TLS 1.3");
  if (!(f.serverVersionNum >= 170000 && f.serverVersionNum < 180000)) issues.push("server is not PostgreSQL 17");
  if (f.databaseOwner !== PRODUCTION_DATABASE.migratorRole) issues.push("database owner is not teka_migrator");
  if (f.publicConnect) issues.push("PUBLIC may connect to the database");
  // teka_superadmin must be present iff the journal records 0030 with the reviewed hash (Phase 07-D review MINOR-1): a stray
  // schema at 0029, or 0030 recorded without its schema, is not a reviewed state.
  if (f.superadminJournal === "unreadable") issues.push("migration journal is not readable");
  if (f.superadminJournal === "hash_mismatch") issues.push("migration journal records 0030 with an unreviewed hash");
  const superadminPresent = f.extraSchemas.includes(V2_SUPERADMIN_SCHEMA);
  if (superadminPresent && f.superadminJournal !== "reviewed") issues.push("teka_superadmin is present but the journal does not record the reviewed 0030");
  if (!superadminPresent && f.superadminJournal === "reviewed") issues.push("the journal records 0030 but teka_superadmin is absent");
  // 0031 (Phase 07-D.1): attempt_not_assessed present iff the journal records the reviewed 0031; never without 0030.
  if (f.notAssessedJournal === "unreadable" && f.superadminJournal !== "unreadable") issues.push("migration journal is not readable");
  if (f.notAssessedJournal === "hash_mismatch") issues.push("migration journal records 0031 with an unreviewed hash");
  if (f.notAssessedTable && f.notAssessedJournal !== "reviewed") issues.push("teka_v2_pilot.attempt_not_assessed is present but the journal does not record the reviewed 0031");
  if (!f.notAssessedTable && f.notAssessedJournal === "reviewed") issues.push("the journal records 0031 but teka_v2_pilot.attempt_not_assessed is absent");
  if (f.notAssessedJournal === "reviewed" && f.superadminJournal !== "reviewed") issues.push("the journal records 0031 without the reviewed 0030");
  // 0032 (Phase 09-A): teka_v2_release.pilot_programme present iff the journal records the reviewed 0032; never without 0031.
  if (f.pilotProgrammeJournal === "unreadable" && f.notAssessedJournal !== "unreadable") issues.push("migration journal is not readable");
  if (f.pilotProgrammeJournal === "hash_mismatch") issues.push("migration journal records 0032 with an unreviewed hash");
  if (f.pilotProgrammeTable && f.pilotProgrammeJournal !== "reviewed") issues.push("teka_v2_release.pilot_programme is present but the journal does not record the reviewed 0032");
  if (!f.pilotProgrammeTable && f.pilotProgrammeJournal === "reviewed") issues.push("the journal records 0032 but teka_v2_release.pilot_programme is absent");
  if (f.pilotProgrammeJournal === "reviewed" && f.notAssessedJournal !== "reviewed") issues.push("the journal records 0032 without the reviewed 0031");
  // 0033 (Phase 10-A): the school-year window rule present iff the journal records the reviewed 0033; never without 0032.
  if (f.programmeYearJournal === "unreadable" && f.pilotProgrammeJournal !== "unreadable") issues.push("migration journal is not readable");
  if (f.programmeYearJournal === "hash_mismatch") issues.push("migration journal records 0033 with an unreviewed hash");
  if (f.programmeYearRule && f.programmeYearJournal !== "reviewed") issues.push("the pilot programme window rule is the 0033 one but the journal does not record the reviewed 0033");
  if (!f.programmeYearRule && f.programmeYearJournal === "reviewed") issues.push("the journal records 0033 but the pilot programme window rule is not the 0033 one");
  if (f.programmeYearJournal === "reviewed" && f.pilotProgrammeJournal !== "reviewed") issues.push("the journal records 0033 without the reviewed 0032");
  if (schemas === "v1") {
    if (f.extraSchemas.length) issues.push(`unexpected schemas present (${f.extraSchemas.length})`);
  } else {
    const have = [...f.extraSchemas].sort();
    const set = V2_REVIEWED_SCHEMA_SETS.find((s) => JSON.stringify(s) === JSON.stringify(have));
    if (!set) issues.push(`schemas are not exactly a reviewed V2 set (post-0026 or post-0030; ${have.length} found)`);
    for (const name of set ?? V2_FINAL_SCHEMAS) {
      const d = f.schemaDetails.find((x) => x.name === name);
      if (!d) {
        if (set) issues.push(`schema ${name} has no catalog details`);
        continue;
      }
      if (d.owner !== PRODUCTION_DATABASE.migratorRole) issues.push(`schema ${name} is not owned by teka_migrator`);
      if (d.appCreate || d.publicCreate || d.publicUsage) issues.push(`schema ${name} grants CREATE to teka_app or CREATE/USAGE to PUBLIC`);
    }
  }
  if (!f.pgControlSystemDefaultAcl) issues.push("pg_control_system() ACL is not the default (migration 0022 and the purpose seal require PUBLIC EXECUTE)");
  if (f.systemIdentifier === null) issues.push("cluster system identifier is unreadable");
  if (expectedSystemIdentifier !== null && f.systemIdentifier !== expectedSystemIdentifier) issues.push("cluster system identifier differs from the owner-recorded value");
  const role = (n: string) => f.roles.find((r) => r.name === n);
  for (const n of ["teka_app", "teka_migrator", "teka_authz", "teka_editor"]) {
    const r = role(n);
    if (!r) {
      issues.push(`role ${n} is missing`);
      continue;
    }
    if (r.superuser || r.createrole || r.createdb || r.replication || r.bypassrls) issues.push(`role ${n} has a forbidden attribute`);
  }
  const app = role("teka_app");
  const mig = role("teka_migrator");
  if (app && (!app.login || app.inherit || app.connlimit < 1 || app.connlimit > 20)) issues.push("teka_app must be LOGIN NOINHERIT with a connection limit of 1..20");
  if (mig && (!mig.login || mig.connlimit < 1 || mig.connlimit > 5)) issues.push("teka_migrator must be LOGIN with a connection limit of 1..5");
  for (const n of ["teka_authz", "teka_editor"]) {
    const r = role(n);
    if (r?.login) issues.push(`role ${n} must be NOLOGIN`);
    const m = f.memberships.filter((x) => x.role === n);
    const viaMigrator = m.find((x) => x.member === PRODUCTION_DATABASE.migratorRole);
    if (!viaMigrator || viaMigrator.inherit || !viaMigrator.set || viaMigrator.admin) issues.push(`teka_migrator must hold ${n} with INHERIT FALSE, SET TRUE, ADMIN FALSE`);
    if (m.some((x) => x.member !== PRODUCTION_DATABASE.migratorRole)) issues.push(`${n} has an unexpected member`);
  }
  if (f.memberships.some((x) => x.member === "teka_app")) issues.push("teka_app must be a member of no role");
  if (f.memberships.some((x) => x.role === "teka_app" || x.role === "teka_migrator")) issues.push("no role may be a member of a LOGIN Teka role");
  return issues;
}

export async function assertDedicatedTarget(c: Queryable, expectedSystemIdentifier: string | null, schemas: SchemaExpectation = "v1"): Promise<TargetFacts> {
  const f = await readTargetFacts(c);
  const issues = targetIssues(f, expectedSystemIdentifier, schemas);
  if (issues.length) throw new ProductionDbError("target_refused", issues);
  return f;
}
