/**
 * OVH production readiness: the production database operator path refuses every target that is not the dedicated Teka
 * production database with the reviewed least-privilege role model (pure rules; the real connection is rehearsed on a
 * disposable TLS cluster, deploy/ovh/rehearsal/).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIRM_VARIABLE, MIGRATOR_SECRET_FILE, ProductionDbError, readMigratorSettings, targetIssues, type TargetFacts } from "../../scripts/db/production/production-db";

const CA = readFileSync(new URL("../fixtures/production-pki/test-ca.pem", import.meta.url), "utf8");
const PW = "Migrator-password-0123456789abcdef";

const good = (): TargetFacts => ({
  database: "teka_production",
  currentUser: "teka_migrator",
  sessionUser: "teka_migrator",
  serverAddress: "10.20.0.2",
  serverPort: 5432,
  ssl: true,
  tlsVersion: "TLSv1.3",
  serverVersionNum: 170011,
  databaseOwner: "teka_migrator",
  systemIdentifier: "7702221477327130662",
  pgControlSystemDefaultAcl: true,
  extraSchemas: [],
  publicConnect: false,
  roles: [
    { name: "teka_app", login: true, superuser: false, createrole: false, createdb: false, replication: false, bypassrls: false, inherit: false, connlimit: 12 },
    { name: "teka_authz", login: false, superuser: false, createrole: false, createdb: false, replication: false, bypassrls: false, inherit: false, connlimit: -1 },
    { name: "teka_editor", login: false, superuser: false, createrole: false, createdb: false, replication: false, bypassrls: false, inherit: false, connlimit: -1 },
    { name: "teka_migrator", login: true, superuser: false, createrole: false, createdb: false, replication: false, bypassrls: false, inherit: true, connlimit: 3 },
  ],
  memberships: [
    { role: "teka_authz", member: "teka_migrator", inherit: false, set: true, admin: false },
    { role: "teka_editor", member: "teka_migrator", inherit: false, set: true, admin: false },
  ],
});

describe("dedicated target identity", () => {
  it("accepts exactly the reviewed target", () => {
    expect(targetIssues(good(), null)).toEqual([]);
    expect(targetIssues(good(), "7702221477327130662")).toEqual([]);
  });

  const cases: [string, (f: TargetFacts) => void, string | null][] = [
    ["another database", (f) => (f.database = "postgres"), null],
    ["the backup fixture database", (f) => (f.database = "pg_backup_fixture_source"), null],
    ["the superuser", (f) => (f.currentUser = f.sessionUser = "postgres"), null],
    ["another address", (f) => (f.serverAddress = "127.0.0.1"), null],
    ["no TLS", (f) => (f.ssl = false), null],
    ["TLS 1.2", (f) => (f.tlsVersion = "TLSv1.2"), null],
    ["PostgreSQL 16", (f) => (f.serverVersionNum = 160004), null],
    ["another owner", (f) => (f.databaseOwner = "postgres"), null],
    ["PUBLIC connect", (f) => (f.publicConnect = true), null],
    ["a foreign schema", (f) => (f.extraSchemas = ["wordpress"]), null],
    ["revoked pg_control_system", (f) => ((f.pgControlSystemDefaultAcl = false), (f.systemIdentifier = null)), null],
    ["a different cluster", () => undefined, "1234"],
    ["missing role", (f) => (f.roles = f.roles.filter((r) => r.name !== "teka_editor")), null],
    ["BYPASSRLS runtime", (f) => (f.roles[0]!.bypassrls = true), null],
    ["INHERIT runtime", (f) => (f.roles[0]!.inherit = true), null],
    ["unlimited runtime connections", (f) => (f.roles[0]!.connlimit = -1), null],
    ["LOGIN definer owner", (f) => (f.roles[1]!.login = true), null],
    ["CREATEROLE migrator", (f) => (f.roles[3]!.createrole = true), null],
    ["inherited definer privileges", (f) => (f.memberships[0]!.inherit = true), null],
    ["runtime in a privileged role", (f) => f.memberships.push({ role: "teka_editor", member: "teka_app", inherit: false, set: true, admin: false }), null],
    ["someone in the migrator role", (f) => f.memberships.push({ role: "teka_migrator", member: "teka_app", inherit: true, set: true, admin: false }), null],
  ];
  it.each(cases)("refuses %s", (_label, mutate, sysid) => {
    const f = good();
    mutate(f);
    expect(targetIssues(f, sysid).length).toBeGreaterThan(0);
  });
});

describe("migrator settings", () => {
  const env = { TEKA_ENV: "production", [CONFIRM_VARIABLE]: "teka_production" };
  const files = (dsn: string | undefined) => (n: string) => (n === MIGRATOR_SECRET_FILE ? dsn : n === "teka_db_ca.pem" ? CA : undefined);
  const dsn = `postgresql://teka_migrator:${PW}@10.20.0.2:5432/teka_production\n`;

  it("accepts the pinned migrator DSN with the explicit confirmation", () => {
    const s = readMigratorSettings(env, files(dsn));
    expect(s.password).toBe(PW);
    expect(s.expectedSystemIdentifier).toBeNull();
    expect(readMigratorSettings({ ...env, TEKA_EXPECTED_SYSTEM_IDENTIFIER: "" }, files(dsn)).expectedSystemIdentifier).toBeNull();
  });

  it.each([
    ["no confirmation", { TEKA_ENV: "production" }, dsn],
    ["wrong confirmation", { ...env, [CONFIRM_VARIABLE]: "postgres" }, dsn],
    ["local env", { ...env, TEKA_ENV: "local" }, dsn],
    ["admin URL present", { ...env, DATABASE_ADMIN_URL: "x" }, dsn],
    ["PG override", { ...env, PGHOST: "x" }, dsn],
    ["runtime role DSN", env, `postgresql://teka_app:${PW}@10.20.0.2:5432/teka_production`],
    ["local DSN", env, `postgresql://teka_migrator:${PW}@localhost:5432/teka_production`],
    ["malformed system id", { ...env, TEKA_EXPECTED_SYSTEM_IDENTIFIER: "abc" }, dsn],
  ])("refuses %s (names only)", (_label, e, d) => {
    let err: unknown;
    try {
      readMigratorSettings(e, files(d));
    } catch (x) {
      err = x;
    }
    expect(err).toBeInstanceOf(ProductionDbError);
    expect((err as Error).message.includes(PW)).toBe(false);
  });
});
