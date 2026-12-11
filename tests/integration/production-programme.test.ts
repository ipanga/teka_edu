/**
 * Phase 09-A review #15 MAJOR-1: the production pilot-programme operation (scripts/db/production/programme-lib.ts, the code
 * `teka-dbops.sh migrator … -- pilot-programme …` runs in the production-migrator image) on a disposable migrated database:
 * dry run writes nothing; record / re-record / remove as teka_migrator; refused with a V2 switch on, as teka_app and as a
 * superuser session that SET ROLE teka_migrator; verify is read only. Local only.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pilotProgramme, type ProgrammeCommand } from "../../scripts/db/production/programme-lib";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
const REC: ProgrammeCommand = { action: "record", execute: true, startsOn: "2026-12-15", recordedBy: "rehearsal operator", reference: "fictional decision" };

async function withClient<T>(url: string, f: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await f(c);
  } finally {
    await c.end();
  }
}
const asMigrator = (cmd: ProgrammeCommand) => withClient(t.migratorUrl, (c) => pilotProgramme(c, cmd));
const rows = () => withClient(t.fixtureUrl, async (c) => Number((await c.query<{ n: string }>("select count(*)::text as n from teka_v2_release.pilot_programme")).rows[0]!.n));
const toggle = (on: boolean) =>
  withClient(t.fixtureUrl, (c) => c.query(`set session_replication_role = replica; update teka_v2_release.runtime_toggle set family_read = ${on}; set session_replication_role = origin`));
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? "error";
  }
};

beforeAll(async () => {
  t = await createTestDb("prodprogramme");
}, 180_000);
afterAll(async () => {
  await t?.drop();
});

describe("production pilot-programme operation", () => {
  it("dry run, record, re-record, verify, refusals and remove", async () => {
    const dry = await asMigrator({ ...REC, execute: false });
    expect(dry).toMatchObject({ status: "dry_run", programme: null, switchesOn: 0 });
    expect(await rows()).toBe(0);

    const rec = await asMigrator(REC);
    expect(rec).toMatchObject({ status: "recorded", switchesOn: 0, programme: { id: 1, first_lesson_date: "2026-09-01", last_lesson_date: "2026-09-11", starts_on: "2026-12-15", recorded_by: "rehearsal operator", reference: "fictional decision" } });
    const again = await asMigrator({ ...REC, startsOn: "2026-12-16", recordedBy: "op 2", reference: "changed" });
    expect(again.programme).toMatchObject({ starts_on: "2026-12-16", recorded_by: "op 2", reference: "changed" });
    expect(String(again.programme!.recorded_at) >= String(rec.programme!.recorded_at)).toBe(true);
    expect(await asMigrator({ action: "verify", execute: false })).toMatchObject({ status: "read", programme: { starts_on: "2026-12-16" } });

    await toggle(true);
    expect(await code(asMigrator(REC))).toBe("switches_on");
    expect(await code(asMigrator({ action: "remove", execute: true }))).toBe("switches_on");
    expect(await rows()).toBe(1);
    expect(await asMigrator({ action: "verify", execute: false })).toMatchObject({ status: "read", switchesOn: 1 });
    await toggle(false);

    expect(await code(withClient(t.appUrl, (c) => pilotProgramme(c, REC)))).toBe("programme_role");
    expect(await code(withClient(t.fixtureUrl, async (c) => {
      await c.query("set role teka_migrator");
      return pilotProgramme(c, REC);
    }))).toBe("programme_role");

    expect(await asMigrator({ action: "remove", execute: false })).toMatchObject({ status: "dry_run" });
    expect(await rows()).toBe(1);
    expect(await asMigrator({ action: "remove", execute: true })).toMatchObject({ status: "removed", programme: null });
    expect(await rows()).toBe(0);
    expect(await asMigrator({ action: "remove", execute: true })).toMatchObject({ status: "removed", programme: null });
  }, 120_000);
});
