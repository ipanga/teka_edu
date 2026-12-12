/**
 * Phase 08 (gate R05): the production readiness probe sees whether the V2 migrations 0024-0031 are present. Real
 * PostgreSQL 17, disposable teka_test_* database, the probe constant itself (PRODUCTION_PROBE) run as the runtime role
 * teka_app. The other readiness facts (pinned database name, sealed canonical_production class) cannot exist on an
 * ordinary local cluster (lab-only: tests/integration/production-purpose.test.ts), so this file asserts the NEW fact
 * (v2_objects) and the unchanged legacy marker, and feeds them to productionReady with the other facts held good.
 *
 *  - a database migrated to the 0023 journal prefix only (production's recorded state) reports 0 V2 objects: the V2-capable
 *    build is NOT ready there, although the legacy marker reads 0023_production_purpose exactly as before;
 *  - after the remaining migrations (0024-0031, 8 applied) it reports all of them and is ready;
 *  - one missing object (the 0031 table renamed away by the superuser fixture) makes it not ready again;
 *  - the probe needs no privilege on the V2 schemas (catalog only): a role without USAGE still gets the count.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXPECTED_SCHEMA_RELEASE, PRODUCTION_PROBE, productionReady, V2_MIGRATIONS_WITHOUT_OBJECT, V2_OBJECTS_SQL, V2_REQUIRED_OBJECTS } from "@/server/health";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { createTestDb, type TestDb } from "./helpers/test-db";

type Journal = { entries: { tag: string }[] } & Record<string, unknown>;
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as Journal;
const V1_PREFIX = journal.entries.findIndex((e) => e.tag === EXPECTED_SCHEMA_RELEASE) + 1;

function prefixFolder(count: number): string {
  const dir = mkdtempSync(path.join(tmpdir(), "teka-r05-"));
  mkdirSync(path.join(dir, "meta"));
  const entries = journal.entries.slice(0, count);
  for (const e of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), path.join(dir, `${e.tag}.sql`));
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  return dir;
}

async function probeAs(url: string): Promise<{ schema_release: string | null; v2_objects: number | null }> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin read only");
    const r = await c.query<{ schema_release: string | null; v2_objects: number | null }>(PRODUCTION_PROBE);
    await c.query("commit");
    return r.rows[0]!;
  } finally {
    await c.end();
  }
}

/** productionReady with every fact other than the two this file can observe held good. */
const readyWith = (x: { schema_release: string | null; v2_objects: number | null }) =>
  productionReady({
    database: "teka_production",
    currentUser: "teka_app",
    sessionUser: "teka_app",
    privileged: false,
    purposeClass: "canonical_production",
    schemaRelease: x.schema_release,
    v2Objects: x.v2_objects,
  });

describe("R05: the production readiness probe requires the V2 migrations 0024-0032", () => {
  let t: TestDb;
  let folder: string;
  beforeAll(async () => {
    t = await createTestDb("r05ready", { migrate: false });
    folder = prefixFolder(V1_PREFIX);
  });
  afterAll(async () => {
    rmSync(folder, { recursive: true, force: true });
    await t?.drop();
  });

  it("the journal prefix ends at the legacy marker 0023 and 10 V2 migrations follow it (9 with an object; 0033 without, recorded)", () => {
    expect(V1_PREFIX).toBe(24);
    expect(journal.entries.length - V1_PREFIX).toBe(V2_REQUIRED_OBJECTS.length + V2_MIGRATIONS_WITHOUT_OBJECT.length);
    expect(V2_MIGRATIONS_WITHOUT_OBJECT).toEqual(["0033_v2_programme_school_year"]);
    expect(V2_REQUIRED_OBJECTS.length).toBe(9);
  });

  it("at 0023 (production's recorded head): legacy marker unchanged, 0 V2 objects, NOT ready for this build", async () => {
    expect(await runMigrations(t.migratorUrl, folder)).toEqual({ applied: 24, total: 24 });
    const x = await probeAs(t.appUrl);
    expect(x).toMatchObject({ schema_release: "0023_production_purpose", v2_objects: 0 });
    expect(readyWith(x)).toBe(false);
  });

  it("after migrate 0024-0033 (10 applied): every V2 object present, ready; the legacy marker still reads 0023", async () => {
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 10, total: 34 });
    const x = await probeAs(t.appUrl);
    expect(x).toMatchObject({ schema_release: "0023_production_purpose", v2_objects: 9 });
    expect(readyWith(x)).toBe(true);
  });

  it("one missing V2 object (0031's table renamed away on this disposable database) is NOT ready", async () => {
    const admin = new pg.Client({ connectionString: t.fixtureUrl });
    await admin.connect();
    try {
      await admin.query("alter table teka_v2_pilot.attempt_not_assessed rename to attempt_not_assessed_r05_away");
      const x = await probeAs(t.appUrl);
      expect(x.v2_objects).toBe(8);
      expect(readyWith(x)).toBe(false);
      await admin.query("alter table teka_v2_pilot.attempt_not_assessed_r05_away rename to attempt_not_assessed");
      expect((await probeAs(t.appUrl)).v2_objects).toBe(9);
      // Catalog only: a session without USAGE on any V2 schema still reads the same count (no permission error).
      await admin.query("begin");
      await admin.query("create role teka_test_r05_nousage nologin");
      await admin.query("set local role teka_test_r05_nousage");
      const r = await admin.query<{ v2_objects: number }>(`select ${V2_OBJECTS_SQL} as v2_objects`);
      expect(r.rows[0]!.v2_objects).toBe(9);
      await admin.query("rollback");
    } finally {
      await admin.end();
    }
  });
});
