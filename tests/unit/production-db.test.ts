/**
 * OVH production readiness: the production database operator path refuses every target that is not the dedicated Teka
 * production database with the reviewed least-privilege role model (pure rules; the real connection is rehearsed on a
 * disposable TLS cluster, deploy/ovh/rehearsal/).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIRM_VARIABLE, MIGRATOR_SECRET_FILE, PROGRAMME_YEAR_RULE, V2_NOT_ASSESSED_MIGRATION, V2_PILOT_PROGRAMME_MIGRATION, V2_PROGRAMME_SCHOOL_YEAR_MIGRATION, V2_SUPERADMIN_MIGRATION, ProductionDbError, readMigratorSettings, targetIssues, type TargetFacts } from "../../scripts/db/production/production-db";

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
  schemaDetails: [],
  publicConnect: false,
  superadminJournal: "absent",
  notAssessedJournal: "absent",
  notAssessedTable: false,
  pilotProgrammeJournal: "absent",
  pilotProgrammeTable: false,
  programmeYearJournal: "absent",
  programmeYearRule: false,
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

describe("post-0026 exact V2 schema expectation", () => {
  const names = ["teka_v2", "teka_v2_pilot", "teka_v2_release"];
  const v2 = (): TargetFacts => {
    const f = good();
    f.extraSchemas = [...names];
    f.schemaDetails = names.map((name) => ({ name, owner: "teka_migrator", appCreate: false, publicCreate: false, publicUsage: false }));
    return f;
  };

  it("accepts the exact V2 set only when V2 is expected (repeatable)", () => {
    expect(targetIssues(v2(), null, "v2-final")).toEqual([]);
    expect(targetIssues(v2(), "7702221477327130662", "v2-final")).toEqual([]);
    expect(targetIssues(v2(), null, "v2-final")).toEqual([]);
  });
  it("keeps V1 (default and explicit) refusing every V2 schema", () => {
    expect(targetIssues(v2(), null).length).toBeGreaterThan(0);
    expect(targetIssues(v2(), null, "v1").length).toBeGreaterThan(0);
  });
  it("a V2 expectation refuses the V1 baseline (no schemas)", () => {
    expect(targetIssues(good(), null, "v2-final").length).toBeGreaterThan(0);
  });

  const cases: [string, (f: TargetFacts) => void][] = [
    ["a future unknown schema", (f) => f.extraSchemas.push("teka_v3")],
    ["an unrelated schema", (f) => f.extraSchemas.push("wordpress")],
    ["a partial set", (f) => ((f.extraSchemas = names.slice(0, 2)), (f.schemaDetails = f.schemaDetails.slice(0, 2)))],
    ["a wrong owner", (f) => (f.schemaDetails[2]!.owner = "postgres")],
    ["runtime CREATE", (f) => (f.schemaDetails[0]!.appCreate = true)],
    ["PUBLIC CREATE", (f) => (f.schemaDetails[1]!.publicCreate = true)],
    ["PUBLIC USAGE", (f) => (f.schemaDetails[2]!.publicUsage = true)],
    ["a wrong database purpose host (other database)", (f) => (f.database = "postgres")],
    ["a wrong role model", (f) => (f.roles[0]!.bypassrls = true)],
  ];
  it.each(cases)("refuses %s", (_label, mutate) => {
    const f = v2();
    mutate(f);
    expect(targetIssues(f, null, "v2-final").length).toBeGreaterThan(0);
  });
});

// Phase 07-D (release stream): migration 0030 adds the schema teka_superadmin. Before this fix the "v2-final" rule
// accepted exactly the three post-0026 schemas, so EVERY production DB tool (run.ts verify / migrate, the release CLI's
// target proof) refused a database at the 0030 head: "schemas are not exactly the reviewed post-0026 set (4 found)".
// That broke database-tool continuity after an application rollback with the database left at the new head.
describe("post-0030 V2 schema expectation (teka_superadmin)", () => {
  const names = ["teka_v2", "teka_v2_pilot", "teka_v2_release", "teka_superadmin"];
  const at0030 = (): TargetFacts => {
    const f = good();
    f.extraSchemas = [...names];
    f.schemaDetails = names.map((name) => ({ name, owner: "teka_migrator", appCreate: false, publicCreate: false, publicUsage: false }));
    f.superadminJournal = "reviewed";
    return f;
  };

  it("accepts the reviewed 0030 set (the three V2 schemas plus teka_superadmin)", () => {
    expect(targetIssues(at0030(), null, "v2-final")).toEqual([]);
    expect(targetIssues(at0030(), "7702221477327130662", "v2-final")).toEqual([]);
  });
  it("keeps V1 refusing it", () => {
    expect(targetIssues(at0030(), null, "v1").length).toBeGreaterThan(0);
  });

  const cases: [string, (f: TargetFacts) => void][] = [
    ["teka_superadmin without the V2 base", (f) => ((f.extraSchemas = ["teka_superadmin"]), (f.schemaDetails = f.schemaDetails.slice(3)))],
    ["teka_superadmin with a partial V2 base", (f) => ((f.extraSchemas = ["teka_v2", "teka_superadmin"]), (f.schemaDetails = [f.schemaDetails[0]!, f.schemaDetails[3]!]))],
    ["a fifth schema", (f) => f.extraSchemas.push("teka_v3")],
    ["teka_superadmin owned by another role", (f) => (f.schemaDetails[3]!.owner = "postgres")],
    ["teka_superadmin with runtime CREATE", (f) => (f.schemaDetails[3]!.appCreate = true)],
    ["teka_superadmin with PUBLIC CREATE", (f) => (f.schemaDetails[3]!.publicCreate = true)],
    ["teka_superadmin with PUBLIC USAGE", (f) => (f.schemaDetails[3]!.publicUsage = true)],
    ["teka_superadmin listed without its details", (f) => (f.schemaDetails = f.schemaDetails.slice(0, 3))],
  ];
  it.each(cases)("refuses %s", (_label, mutate) => {
    const f = at0030();
    mutate(f);
    expect(targetIssues(f, null, "v2-final").length).toBeGreaterThan(0);
  });
});

// Phase 07-D review MINOR-1: teka_superadmin is accepted only when the migration journal records 0030 (created_at
// 1797400000000) with the reviewed hash, and required when it does. Before this, the schema set alone decided.
describe("teka_superadmin tied to the 0030 journal row", () => {
  const base = ["teka_v2", "teka_v2_pilot", "teka_v2_release"];
  const facts = (schemas: string[], journal: TargetFacts["superadminJournal"]): TargetFacts => {
    const f = good();
    f.extraSchemas = [...schemas];
    f.schemaDetails = schemas.map((name) => ({ name, owner: "teka_migrator", appCreate: false, publicCreate: false, publicUsage: false }));
    f.superadminJournal = journal;
    return f;
  };

  it("pins the journal identity to the reviewed 0030 SQL and _journal.json", () => {
    const sql = readFileSync(new URL("../../src/server/db/migrations/0030_v2_superadmin_console.sql", import.meta.url));
    expect(createHash("sha256").update(sql).digest("hex")).toBe(V2_SUPERADMIN_MIGRATION.hash);
    const journal = JSON.parse(readFileSync(new URL("../../src/server/db/migrations/meta/_journal.json", import.meta.url), "utf8")) as { entries: { tag: string; when: number }[] };
    expect(journal.entries.find((e) => e.tag === "0030_v2_superadmin_console")?.when).toBe(V2_SUPERADMIN_MIGRATION.createdAt);
  });
  it("accepts 0029 recorded without the schema and 0030 recorded with it", () => {
    expect(targetIssues(facts(base, "absent"), null, "v2-final")).toEqual([]);
    expect(targetIssues(facts([...base, "teka_superadmin"], "reviewed"), null, "v2-final")).toEqual([]);
  });
  it("refuses a stray teka_superadmin on a database recorded at 0029", () => {
    expect(targetIssues(facts([...base, "teka_superadmin"], "absent"), null, "v2-final")).toContain("teka_superadmin is present but the journal does not record the reviewed 0030");
  });
  it("refuses 0030 recorded without teka_superadmin", () => {
    expect(targetIssues(facts(base, "reviewed"), null, "v2-final")).toContain("the journal records 0030 but teka_superadmin is absent");
  });
  it("refuses 0030 recorded with an unreviewed hash, schema present or not", () => {
    expect(targetIssues(facts([...base, "teka_superadmin"], "hash_mismatch"), null, "v2-final")).toContain("migration journal records 0030 with an unreviewed hash");
    expect(targetIssues(facts(base, "hash_mismatch"), null, "v2-final")).toContain("migration journal records 0030 with an unreviewed hash");
  });
  it("refuses an unreadable journal", () => {
    expect(targetIssues(facts(base, "unreadable"), null, "v2-final")).toContain("migration journal is not readable");
  });
  it("refuses a V1 target whose journal records 0030", () => {
    expect(targetIssues(facts([], "reviewed"), null, "v1")).toContain("the journal records 0030 but teka_superadmin is absent");
    expect(targetIssues(facts([], "absent"), null, "v1")).toEqual([]);
  });
});

// Phase 07-D.1 (TD-32): migration 0031 adds the table teka_v2_pilot.attempt_not_assessed (no schema, so the schema sets
// are unchanged and the 07-D tools accept a database at 0031). The new tools tie the table to the reviewed 0031 row.
describe("attempt_not_assessed tied to the 0031 journal row", () => {
  const at0030 = (journal: TargetFacts["notAssessedJournal"], table: boolean): TargetFacts => {
    const names = ["teka_v2", "teka_v2_pilot", "teka_v2_release", "teka_superadmin"];
    const f = good();
    f.extraSchemas = [...names];
    f.schemaDetails = names.map((name) => ({ name, owner: "teka_migrator", appCreate: false, publicCreate: false, publicUsage: false }));
    f.superadminJournal = "reviewed";
    f.notAssessedJournal = journal;
    f.notAssessedTable = table;
    return f;
  };
  it("pins the journal identity to the reviewed 0031 SQL and _journal.json (after 0030)", () => {
    const sql = readFileSync(new URL("../../src/server/db/migrations/0031_v2_not_assessed.sql", import.meta.url));
    expect(createHash("sha256").update(sql).digest("hex")).toBe(V2_NOT_ASSESSED_MIGRATION.hash);
    const journal = JSON.parse(readFileSync(new URL("../../src/server/db/migrations/meta/_journal.json", import.meta.url), "utf8")) as { entries: { tag: string; when: number }[] };
    expect(journal.entries.find((e) => e.tag === "0031_v2_not_assessed")?.when).toBe(V2_NOT_ASSESSED_MIGRATION.createdAt);
    expect(V2_NOT_ASSESSED_MIGRATION.createdAt).toBeGreaterThan(V2_SUPERADMIN_MIGRATION.createdAt);
  });
  it("accepts 0030 without the table and the reviewed 0031 with it", () => {
    expect(targetIssues(at0030("absent", false), null, "v2-final")).toEqual([]);
    expect(targetIssues(at0030("reviewed", true), null, "v2-final")).toEqual([]);
  });
  it("refuses a stray table, 0031 without its table, an unreviewed hash and an unreadable journal", () => {
    expect(targetIssues(at0030("absent", true), null, "v2-final")).toContain("teka_v2_pilot.attempt_not_assessed is present but the journal does not record the reviewed 0031");
    expect(targetIssues(at0030("reviewed", false), null, "v2-final")).toContain("the journal records 0031 but teka_v2_pilot.attempt_not_assessed is absent");
    expect(targetIssues(at0030("hash_mismatch", true), null, "v2-final")).toContain("migration journal records 0031 with an unreviewed hash");
    expect(targetIssues(at0030("unreadable", false), null, "v2-final")).toContain("migration journal is not readable");
  });
  it("refuses 0031 recorded without the reviewed 0030", () => {
    const f = at0030("reviewed", true);
    f.superadminJournal = "absent";
    f.extraSchemas = ["teka_v2", "teka_v2_pilot", "teka_v2_release"];
    f.schemaDetails = f.schemaDetails.slice(0, 3);
    expect(targetIssues(f, null, "v2-final")).toContain("the journal records 0031 without the reviewed 0030");
  });
});

// Phase 09-A: migration 0032 adds the table teka_v2_release.pilot_programme (no schema). Tied to the reviewed 0032 row.
describe("pilot_programme tied to the 0032 journal row", () => {
  const at0031 = (journal: TargetFacts["pilotProgrammeJournal"], table: boolean): TargetFacts => {
    const names = ["teka_v2", "teka_v2_pilot", "teka_v2_release", "teka_superadmin"];
    const f = good();
    f.extraSchemas = [...names];
    f.schemaDetails = names.map((name) => ({ name, owner: "teka_migrator", appCreate: false, publicCreate: false, publicUsage: false }));
    f.superadminJournal = "reviewed";
    f.notAssessedJournal = "reviewed";
    f.notAssessedTable = true;
    f.pilotProgrammeJournal = journal;
    f.pilotProgrammeTable = table;
    return f;
  };
  it("pins the journal identity to the reviewed 0032 SQL and _journal.json (after 0031)", () => {
    const sql = readFileSync(new URL("../../src/server/db/migrations/0032_v2_pilot_programme.sql", import.meta.url));
    expect(createHash("sha256").update(sql).digest("hex")).toBe(V2_PILOT_PROGRAMME_MIGRATION.hash);
    const journal = JSON.parse(readFileSync(new URL("../../src/server/db/migrations/meta/_journal.json", import.meta.url), "utf8")) as { entries: { tag: string; when: number }[] };
    expect(journal.entries.find((e) => e.tag === "0032_v2_pilot_programme")?.when).toBe(V2_PILOT_PROGRAMME_MIGRATION.createdAt);
    expect(V2_PILOT_PROGRAMME_MIGRATION.createdAt).toBeGreaterThan(V2_NOT_ASSESSED_MIGRATION.createdAt);
  });
  it("accepts 0031 without the table and the reviewed 0032 with it", () => {
    expect(targetIssues(at0031("absent", false), null, "v2-final")).toEqual([]);
    expect(targetIssues(at0031("reviewed", true), null, "v2-final")).toEqual([]);
  });
  it("refuses a stray table, 0032 without its table, an unreviewed hash, an unreadable journal and 0032 without 0031", () => {
    expect(targetIssues(at0031("absent", true), null, "v2-final")).toContain("teka_v2_release.pilot_programme is present but the journal does not record the reviewed 0032");
    expect(targetIssues(at0031("reviewed", false), null, "v2-final")).toContain("the journal records 0032 but teka_v2_release.pilot_programme is absent");
    expect(targetIssues(at0031("hash_mismatch", true), null, "v2-final")).toContain("migration journal records 0032 with an unreviewed hash");
    expect(targetIssues(at0031("unreadable", false), null, "v2-final")).toContain("migration journal is not readable");
    const f = at0031("reviewed", true);
    f.notAssessedJournal = "absent";
    f.notAssessedTable = false;
    expect(targetIssues(f, null, "v2-final")).toContain("the journal records 0032 without the reviewed 0031");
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

// Phase 10-A: migration 0033 creates no object; it replaces the 0032 window rule (62 days) by the school-year rule (366).
describe("the pilot programme school-year rule tied to the 0033 journal row", () => {
  const at0032 = (journal: TargetFacts["programmeYearJournal"], rule: boolean): TargetFacts => {
    const names = ["teka_v2", "teka_v2_pilot", "teka_v2_release", "teka_superadmin"];
    const f = good();
    f.extraSchemas = [...names];
    f.schemaDetails = names.map((name) => ({ name, owner: "teka_migrator", appCreate: false, publicCreate: false, publicUsage: false }));
    f.superadminJournal = "reviewed";
    f.notAssessedJournal = "reviewed";
    f.notAssessedTable = true;
    f.pilotProgrammeJournal = "reviewed";
    f.pilotProgrammeTable = true;
    f.programmeYearJournal = journal;
    f.programmeYearRule = rule;
    return f;
  };
  it("pins the journal identity to the reviewed 0033 SQL and _journal.json (after 0032), and the rule to the SQL", () => {
    const sql = readFileSync(new URL("../../src/server/db/migrations/0033_v2_programme_school_year.sql", import.meta.url));
    expect(createHash("sha256").update(sql).digest("hex")).toBe(V2_PROGRAMME_SCHOOL_YEAR_MIGRATION.hash);
    const journal = JSON.parse(readFileSync(new URL("../../src/server/db/migrations/meta/_journal.json", import.meta.url), "utf8")) as { entries: { tag: string; when: number }[] };
    expect(journal.entries.find((e) => e.tag === "0033_v2_programme_school_year")?.when).toBe(V2_PROGRAMME_SCHOOL_YEAR_MIGRATION.createdAt);
    expect(V2_PROGRAMME_SCHOOL_YEAR_MIGRATION.createdAt).toBeGreaterThan(V2_PILOT_PROGRAMME_MIGRATION.createdAt);
    expect(sql.toString("utf8")).toContain(`IS DISTINCT FROM '${PROGRAMME_YEAR_RULE}'`);
  });
  it("accepts 0032 with its 62-day rule and the reviewed 0033 with the 366-day rule", () => {
    expect(targetIssues(at0032("absent", false), null, "v2-final")).toEqual([]);
    expect(targetIssues(at0032("reviewed", true), null, "v2-final")).toEqual([]);
  });
  it("refuses a rule without 0033, 0033 without its rule, an unreviewed hash, an unreadable journal and 0033 without 0032", () => {
    expect(targetIssues(at0032("absent", true), null, "v2-final")).toContain("the pilot programme window rule is the 0033 one but the journal does not record the reviewed 0033");
    expect(targetIssues(at0032("reviewed", false), null, "v2-final")).toContain("the journal records 0033 but the pilot programme window rule is not the 0033 one");
    expect(targetIssues(at0032("hash_mismatch", true), null, "v2-final")).toContain("migration journal records 0033 with an unreviewed hash");
    expect(targetIssues(at0032("unreadable", false), null, "v2-final")).toContain("migration journal is not readable");
    const f = at0032("reviewed", true);
    f.pilotProgrammeJournal = "absent";
    expect(targetIssues(f, null, "v2-final")).toContain("the journal records 0033 without the reviewed 0032");
  });
});
