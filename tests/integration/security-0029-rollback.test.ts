/**
 * Phase 07-C security stream: rehearsal of the 0029 emergency down script (docs/v2-phase07c/security/rollback-0029.sql)
 * on disposable databases: refusals (0028 script while 0029 is recorded, a journal hash that is not the reviewed file,
 * a second run), the exact 0028 catalog afterwards (functions, ACLs, triggers, policies), and a clean re-apply of 0029.
 * Never run on teka_test_p07a_owner or any non-disposable database (the test helpers create and drop their own).
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { createTestDb, type TestDb } from "./helpers/test-db";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DOWN_0029 = readFileSync(path.join(ROOT, "docs/v2-phase07c/security/rollback-0029.sql"), "utf8");
const DOWN_0028 = readFileSync(path.join(ROOT, "docs/v2-phase07b1/enrollment/rollback-0028.sql"), "utf8");
type Journal = { entries: { tag: string }[] };
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as Journal;
const scratch: string[] = [];
const dbs: TestDb[] = [];

afterAll(async () => {
  for (const d of dbs) await d.drop();
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

function prefixFolder(tag: string): string {
  const count = journal.entries.findIndex((e) => e.tag === tag) + 1;
  const dir = mkdtempSync(path.join(tmpdir(), "teka-0029-down-"));
  scratch.push(dir);
  mkdirSync(path.join(dir, "meta"));
  const entries = journal.entries.slice(0, count);
  for (const e of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), path.join(dir, `${e.tag}.sql`));
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  return dir;
}

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** The security-relevant catalog of public + teka_v2_pilot (definitions by digest), and the journal length. */
async function catalog(t: TestDb): Promise<Record<string, string>> {
  return withClient(t.fixtureUrl, async (c) => {
    const one = async (s: string) => JSON.stringify((await c.query(s)).rows);
    const ns = "('public'::regnamespace, 'teka_v2_pilot'::regnamespace)";
    return {
      functions: await one(
        `select p.oid::regprocedure::text as sig, md5(pg_get_functiondef(p.oid)) as d, p.proacl::text as acl, pg_get_userbyid(p.proowner) as o, p.prosecdef as sd
           from pg_proc p where p.pronamespace in ${ns} and p.prokind = 'f' order by 1`,
      ),
      triggers: await one(`select tg.tgrelid::regclass::text as t, tg.tgname as g, pg_get_triggerdef(tg.oid) as d from pg_trigger tg join pg_class c on c.oid = tg.tgrelid where c.relnamespace in ${ns} and not tg.tgisinternal order by 1, 2`),
      policies: await one("select schemaname, tablename, policyname, roles::text as roles, cmd, qual, with_check from pg_policies where schemaname in ('public', 'teka_v2_pilot') order by 1, 2, 3"),
      relations: await one(`select c.oid::regclass::text as n, c.relacl::text as acl from pg_class c where c.relnamespace in ${ns} order by 1`),
      journal: await one("select count(*)::int as n, max(created_at)::text as m from drizzle.__drizzle_migrations"),
    };
  });
}

const run = (t: TestDb, script: string) => withClient(t.migratorUrl, (c) => c.query(script));

describe("rollback-0029.sql (emergency down script) on disposable databases", () => {
  it("refusals, exact 0028 catalog after the rollback, and a clean re-apply of 0029", async () => {
    const at28 = await createTestDb("down28", { migrate: false });
    dbs.push(at28);
    await runMigrations(at28.migratorUrl, prefixFolder("0028_v2_resume_and_history"));
    const want = await catalog(at28);

    // A database exactly at 0029 (0030, the local Superadmin console, follows in the journal; its own down script runs first).
    const t = await createTestDb("down29", { migrate: false });
    dbs.push(t);
    await runMigrations(t.migratorUrl, prefixFolder("0029_v2_security_admin"));
    const full = await catalog(t);
    expect(full.functions).not.toBe(want.functions);
    // The 0028 down script refuses while 0029 is recorded.
    await expect(run(t, DOWN_0028)).rejects.toThrow(/not exactly at migration 0028/);
    // A recorded 0029 whose hash is not the reviewed file's: refused, nothing changed.
    const hash = await withClient(t.fixtureUrl, async (c) => (await c.query<{ h: string }>("select hash as h from drizzle.__drizzle_migrations where created_at = 1797300000000")).rows[0]!.h);
    await withClient(t.fixtureUrl, (c) => c.query("update drizzle.__drizzle_migrations set hash = 'x' where created_at = 1797300000000"));
    await expect(run(t, DOWN_0029)).rejects.toThrow(/journal hash differs/);
    await withClient(t.fixtureUrl, (c) => c.query("update drizzle.__drizzle_migrations set hash = $1 where created_at = 1797300000000", [hash]));
    expect(await catalog(t)).toEqual(full);
    // The rollback itself, then exactly the 0028 catalog.
    await run(t, DOWN_0029);
    expect(await catalog(t)).toEqual(want);
    // A second run refuses (not at 0029 any more).
    await expect(run(t, DOWN_0029)).rejects.toThrow(/not exactly at migration 0029/);
    // Clean re-apply of 0029 by the reviewed runner: the full catalog again.
    expect((await runMigrations(t.migratorUrl, prefixFolder("0029_v2_security_admin"))).applied).toBe(1);
    expect(await catalog(t)).toEqual(full);
  });
});
