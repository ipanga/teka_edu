/**
 * Phase 09-A review #15 MAJOR-1: the production pilot-programme operation (scripts/db/production/programme-lib.ts, the code
 * `teka-dbops.sh migrator … -- pilot-programme …` runs in the production-migrator image) on a disposable migrated database:
 * dry run writes nothing; record / re-record / remove as teka_migrator; refused with a V2 switch on, as teka_app and as a
 * superuser session that SET ROLE teka_migrator; verify is read only. Local only.
 *
 * TD-88: the continuity guard reads the ENROLLED routes. The fixture (superuser, replica mode: foreign keys and row guards
 * off, CHECK constraints on) holds one published calendar (the real DRC 2026-2027 calendar), an admitted household with an
 * open GS enrollment, a closed MS enrollment, an open MS enrollment on a DRAFT release's calendar, and a REVOKED household
 * with an open PS enrollment: the only enrolled route is GS. Visible editions are fixture rows on that route.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../../scripts/db/migrate-lib";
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
const fixture = (sql: string, params: unknown[] = []) =>
  withClient(t.fixtureUrl, async (c) => {
    await c.query("set session_replication_role = replica");
    try {
      return await c.query(sql, params);
    } finally {
      await c.query("set session_replication_role = origin");
    }
  });
const CV = "6d1f0a52-88a8-4c1e-9d3e-000000000088";
const CV_DRAFT = "6d1f0a52-88a8-4c1e-9d3e-000000000089";
const HH = { admitted: randomUUID(), revoked: randomUUID() };
const CHILD = { gs: randomUUID(), msClosed: randomUUID(), msDraft: randomUUID(), psRevoked: randomUUID(), msLate: randomUUID() };
const enrol = (hid: string, cid: string, grade: string, cv: string, closed = false) =>
  fixture(
    `insert into teka_v2.child_grade_enrollment (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, created_by_user_id, closed_at)
     select $1::uuid, $2::uuid, $3, $4::uuid, y.id, y.start_date, y.end_date, gen_random_uuid(), case when $5 then now() end from teka_v2.academic_year y where y.id = '2026-2027'`,
    [hid, cid, grade, cv, closed],
  );
/** Fixture visible editions of a route on the given dates (random edition / event ids; foreign keys are off). */
const showDates = (grade: string, dates: readonly string[], cv = CV) =>
  fixture(
    `insert into teka_v2_pilot.visible_edition (calendar_profile_version_id, grade_code, assignment_date, slot, edition_id, published_event_id, published_at)
     select $1::uuid, $2, d::date, 1, gen_random_uuid(), gen_random_uuid(), now() from unnest($3::text[]) d`,
    [cv, grade, [...dates]],
  );
const clearShown = () => fixture("delete from teka_v2_pilot.visible_edition where calendar_profile_version_id in ($1::uuid, $2::uuid)", [CV, CV_DRAFT]);
async function seedRoutes(): Promise<void> {
  const settings = readFileSync(path.join(process.cwd(), "content/v2/foundations/calendar-drc-2026-2027.json"), "utf8");
  for (const [rel, status] of [["td88-release", "published"], ["td88-draft", "draft"]] as const) {
    await fixture(
      `insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label, status, published_at)
       select $1, y.id, y.start_date, y.end_date, 'FICTIF TD-88', $2, case when $2 = 'published' then now() end from teka_v2.academic_year y where y.id = '2026-2027'`,
      [rel, status],
    );
  }
  for (const [cal, cv, rel] of [["td88-cal", CV, "td88-release"], ["td88-cal-draft", CV_DRAFT, "td88-draft"]] as const) {
    await fixture("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, '2026-2027', 'FICTIF TD-88')", [cal]);
    await fixture(
      `insert into teka_v2.calendar_profile_version (id, profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
       select $1::uuid, $2, 1, $3, y.id, y.start_date, y.end_date, y.start_date, $4::jsonb, public.teka_jsonb_sha256($4::jsonb) from teka_v2.academic_year y where y.id = '2026-2027'`,
      [cv, cal, rel, settings],
    );
  }
  await fixture("insert into teka_v2_release.pilot_household (household_id, time_zone) values ($1, 'Africa/Kinshasa')", [HH.admitted]);
  await fixture("insert into teka_v2_release.pilot_household (household_id, time_zone, revoked_at) values ($1, 'Africa/Kinshasa', now())", [HH.revoked]);
  await enrol(HH.admitted, CHILD.gs, "GS", CV);
  await enrol(HH.admitted, CHILD.msClosed, "MS", CV, true);
  await enrol(HH.admitted, CHILD.msDraft, "MS", CV_DRAFT);
  await enrol(HH.revoked, CHILD.psRevoked, "PS", CV);
}
/** Every calendar day of the school year (a superset of the eligible dates): the GS route then has no missing date. */
const EVERY_DAY = Array.from({ length: 305 }, (_, i) => new Date(Date.parse("2026-09-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10));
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
  await seedRoutes();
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

  it("Phase 10-A: record with a school-year window; extend with the switches on (last date only, never shorter); refused at 0032", async () => {
    // Fix check MAJOR-1 + TD-88: a longer record needs the published continuity of the enrolled route (none yet).
    expect(await code(asMigrator({ ...REC, lastLessonDate: "2027-07-02" }))).toBe("programme_unpublished");
    await showDates("GS", EVERY_DAY);
    const dryYear = await asMigrator({ ...REC, lastLessonDate: "2027-07-02", execute: false });
    expect(dryYear).toMatchObject({
      status: "dry_run",
      programme: null,
      previous: null,
      proposed: { first_lesson_date: "2026-09-01", last_lesson_date: "2027-07-02", starts_on: "2026-12-15" },
      coverage: { from: "2026-09-11", to: "2027-07-02", routes: 1, grades: ["GS"], missing: [] },
    });
    // A listed pair that is not missing (stale) is refused as well.
    expect(await code(asMigrator({ ...REC, lastLessonDate: "2027-07-02", allowMissing: ["GS:2026-09-14"] }))).toBe("programme_unpublished");
    const year = await asMigrator({ ...REC, lastLessonDate: "2027-07-02" });
    expect(year).toMatchObject({ status: "recorded", programme: { first_lesson_date: "2026-09-01", last_lesson_date: "2027-07-02", starts_on: "2026-12-15" } });
    // A record without --last-lesson-date keeps the recorded window (never silently back to 2026-09-11); the dry run shows
    // the proposed row and the previous one.
    const keep = await asMigrator({ ...REC, startsOn: "2026-12-16", execute: false });
    expect(keep).toMatchObject({ status: "dry_run", previous: { last_lesson_date: "2027-07-02", starts_on: "2026-12-15" }, proposed: { last_lesson_date: "2027-07-02", starts_on: "2026-12-16" } });
    expect(await asMigrator({ ...REC, startsOn: "2026-12-16" })).toMatchObject({ status: "recorded", programme: { last_lesson_date: "2027-07-02", starts_on: "2026-12-16" } });
    // Shrinking needs --allow-shrink.
    expect(await code(asMigrator({ ...REC, lastLessonDate: "2026-09-11" }))).toBe("programme_shorten");
    await asMigrator({ ...REC, lastLessonDate: "2026-09-11", allowShrink: true }); // back to the 09-A window (switches off)
    await toggle(true);
    // The GS route is published every day here: extend needs no allowance (TD-88 cases: the next test).
    const EXT: ProgrammeCommand = { action: "extend", execute: true, lastLessonDate: "2026-09-30", recordedBy: "op 3", reference: "paquet septembre" };
    expect(await asMigrator({ ...EXT, execute: false })).toMatchObject({ status: "dry_run", programme: { last_lesson_date: "2026-09-11" }, switchesOn: 1, coverage: { missing: [] } });
    const ext = await asMigrator(EXT);
    expect(ext).toMatchObject({ status: "extended", switchesOn: 1, publishedThrough: "2027-07-02", previous: { last_lesson_date: "2026-09-11", recorded_by: "rehearsal operator" }, programme: { first_lesson_date: "2026-09-01", last_lesson_date: "2026-09-30", starts_on: "2026-12-15", recorded_by: "op 3", reference: "paquet septembre" } });
    expect(await code(asMigrator({ ...EXT, lastLessonDate: "2026-09-29" }))).toBe("programme_shorten");
    expect(await code(asMigrator(EXT))).toBe("programme_unchanged");
    expect(await asMigrator({ ...EXT, lastLessonDate: "2027-07-02" })).toMatchObject({ status: "extended", programme: { last_lesson_date: "2027-07-02" } });
    expect(await code(withClient(t.appUrl, (c) => pilotProgramme(c, EXT)))).toBe("programme_role");
    await toggle(false);
    // At 0032 (production before 10-A) a window beyond 62 days is refused before any change, with the reason named.
    await asMigrator({ ...REC, lastLessonDate: "2026-09-11", allowShrink: true });
    await withClient(t.migratorUrl, (c) => c.query(readFileSync(path.join(process.cwd(), "docs/v2-phase10a/rollback-0033.sql"), "utf8")));
    expect(await code(asMigrator({ ...EXT, lastLessonDate: "2027-01-29" }))).toBe("programme_window");
    expect(await code(asMigrator({ ...REC, lastLessonDate: "2027-01-29" }))).toBe("programme_window");
    expect(await asMigrator({ ...EXT, lastLessonDate: "2026-10-30" })).toMatchObject({ status: "extended", programme: { last_lesson_date: "2026-10-30" } });
    expect(await runMigrations(t.migratorUrl)).toEqual({ applied: 1, total: 34 });
    expect(await asMigrator({ ...EXT, lastLessonDate: "2027-01-29" })).toMatchObject({ status: "extended", programme: { last_lesson_date: "2027-01-29" } });
    await asMigrator({ action: "remove", execute: true });
    expect(await code(asMigrator(EXT))).toBe("programme_absent");
    await clearShown();
  }, 120_000);

  it("TD-88: the missing (grade, date) set of the ENROLLED routes must equal the --allow-missing list exactly", async () => {
    const refusal = async (cmd: ProgrammeCommand) => {
      try {
        await asMigrator(cmd);
        return "ok";
      } catch (e) {
        return `${(e as { code?: string }).code} ${((e as { issues?: string[] }).issues ?? []).join(" | ")}`;
      }
    };
    await asMigrator({ ...REC, lastLessonDate: "2026-09-11", allowShrink: true });
    await toggle(true);
    // GS published on 14 and 16 September only. Eligible DRC dates 12-30 September: 14-18, 21-25, 28-30 (13 dates).
    await showDates("GS", ["2026-09-14", "2026-09-16"]);
    const GS_MISSING = ["15", "17", "18", "21", "22", "23", "24", "25", "28", "29", "30"].map((d) => `GS:2026-09-${d}`);
    const EXT: ProgrammeCommand = { action: "extend", execute: false, lastLessonDate: "2026-09-30", recordedBy: "op td88", reference: "FICTIF paquet" };
    const before = await withClient(t.fixtureUrl, async (c) => (await c.query<{ l: string; recorded_by: string }>("select last_lesson_date::text as l, recorded_by from teka_v2_release.pilot_programme")).rows[0]);

    // No list: refused, and the refusal names every unlisted pair (grade and date only) and the enrolled grades.
    const none = await refusal(EXT);
    expect(none).toMatch(/^programme_unpublished 11 unpublished lesson day\(s\)/);
    for (const p of GS_MISSING) expect(none).toContain(p);
    expect(none).toContain("enrolled routes 1, grades GS");
    // The revoked household's PS route, the closed MS enrollment and the MS route on a draft release's calendar are ignored.
    expect(none).not.toMatch(/PS:|MS:/);
    // One pair short: refused (unlisted).
    expect(await refusal({ ...EXT, allowMissing: GS_MISSING.slice(1) })).toMatch(/^programme_unpublished 1 unpublished lesson day\(s\).*GS:2026-09-15/);
    // Stale pairs: published (GS 14), a Saturday (GS 19, not a lesson day), outside the range (GS 15 with a shorter
    // extension, below), no enrolled route (PS, MS): each refused, even with every missing pair listed.
    expect(await refusal({ ...EXT, lastLessonDate: "2026-09-14", allowMissing: ["GS:2026-09-15"] })).toMatch(/^programme_unpublished 1 --allow-missing pair\(s\) are not missing.*GS:2026-09-15/);
    // Owner decision 2026-12-12: an allowance after the September extension is refused before any connection.
    expect(await refusal({ ...EXT, allowMissing: ["GS:2026-10-01"] })).toMatch(/^usage .*September 2026 extension only/);
    for (const extra of ["GS:2026-09-14", "GS:2026-09-19", "PS:2026-09-15", "MS:2026-09-15"]) {
      expect(await refusal({ ...EXT, allowMissing: [...GS_MISSING, extra] }), extra).toMatch(new RegExp(`^programme_unpublished 1 --allow-missing pair\\(s\\) are not missing.*${extra}`));
    }
    // The exact list, in any order and split over several values: accepted; the dry run prints the set for the log.
    const dry = await asMigrator({ ...EXT, allowMissing: [GS_MISSING.slice(0, 4).reverse().join(","), ...GS_MISSING.slice(4)] });
    expect(dry).toMatchObject({ status: "dry_run", coverage: { from: "2026-09-11", to: "2026-09-30", routes: 1, grades: ["GS"], missing: GS_MISSING }, publishedThrough: "2026-09-16" });
    expect(await withClient(t.fixtureUrl, async (c) => (await c.query<{ l: string; recorded_by: string }>("select last_lesson_date::text as l, recorded_by from teka_v2_release.pilot_programme")).rows[0])).toEqual(before);

    // Owner decision 2026-12-20: an October extension with its exact list, accepted ONLY when --reference cites the
    // recorded decision; the database set must still EQUAL the list (wrong / short list refused). Dry runs: nothing written.
    await showDates("GS", ["2026-10-01", "2026-10-05"]);
    const OCT_ELIGIBLE = ["01", "02", "05", "06", "07", "08", "09", "12", "13", "14", "15", "16", "19", "20", "21", "22", "23", "26", "27", "28", "29", "30"];
    const GS_OCT = OCT_ELIGIBLE.filter((d) => d !== "01" && d !== "05").map((d) => `GS:2026-10-${d}`);
    const OCT: ProgrammeCommand = { ...EXT, lastLessonDate: "2026-10-30", reference: "owner-decision:2026-12-20 FICTIF octobre", allowMissing: [...GS_MISSING, ...GS_OCT] };
    expect(await refusal({ ...OCT, reference: "FICTIF octobre" })).toMatch(/^usage .*September 2026 extension only/);
    expect(await refusal({ ...OCT, reference: "owner-decision:2026-12-21 FICTIF" })).toMatch(/^usage .*not recorded/);
    expect(await refusal({ ...OCT, allowMissing: [...GS_MISSING, ...GS_OCT.slice(1)] })).toMatch(/^programme_unpublished 1 unpublished lesson day\(s\).*GS:2026-10-02/);
    expect(await refusal({ ...OCT, allowMissing: [...GS_MISSING, ...GS_OCT, "GS:2026-10-01"] })).toMatch(/^programme_unpublished 1 --allow-missing pair\(s\) are not missing.*GS:2026-10-01/);
    expect(await refusal({ ...OCT, allowMissing: [...GS_MISSING, ...GS_OCT, "GS:2026-11-02"] })).toMatch(/^programme_unpublished 1 --allow-missing pair\(s\) are not missing.*GS:2026-11-02/);
    const octDry = await asMigrator(OCT);
    expect(octDry).toMatchObject({ status: "dry_run", coverage: { from: "2026-09-11", to: "2026-10-30", routes: 1, grades: ["GS"], missing: [...GS_MISSING, ...GS_OCT] }, proposed: { last_lesson_date: "2026-10-30", reference: "owner-decision:2026-12-20 FICTIF octobre" } });
    expect(await withClient(t.fixtureUrl, async (c) => (await c.query<{ l: string; recorded_by: string }>("select last_lesson_date::text as l, recorded_by from teka_v2_release.pilot_programme")).rows[0])).toEqual(before);
    await fixture("delete from teka_v2_pilot.visible_edition where calendar_profile_version_id = $1::uuid and assignment_date > date '2026-09-30'", [CV]);

    // An enrolled route with NOTHING published refuses unless each of its days is listed.
    await enrol(HH.admitted, CHILD.msLate, "MS", CV);
    const ms = await refusal({ ...EXT, allowMissing: GS_MISSING });
    expect(ms).toMatch(/^programme_unpublished 13 unpublished lesson day\(s\).*MS:2026-09-14.*enrolled routes 2, grades GS,MS/);
    const MS_MISSING = ["14", "15", "16", "17", "18", "21", "22", "23", "24", "25", "28", "29", "30"].map((d) => `MS:2026-09-${d}`);
    const ext = await asMigrator({ ...EXT, execute: true, allowMissing: [...GS_MISSING, ...MS_MISSING] });
    expect(ext).toMatchObject({ status: "extended", publishedThrough: null, coverage: { routes: 2, grades: ["GS", "MS"] }, programme: { last_lesson_date: "2026-09-30" } });
    expect((ext.coverage?.missing ?? []).length).toBe(24);
    expect(ext.coverage?.missing.slice(0, 3)).toEqual(["MS:2026-09-14", "MS:2026-09-15", "GS:2026-09-15"]);

    // record follows the same rule; an allowance without a later date is refused (nothing to check).
    await toggle(false);
    expect(await refusal({ ...REC, allowMissing: ["GS:2026-09-15"] })).toMatch(/^programme_unpublished --allow-missing is given but the last lesson date does not move later/);
    // No enrolled route at all (every household revoked): nothing to check, refused.
    await fixture("update teka_v2_release.pilot_household set revoked_at = now() where household_id = $1", [HH.admitted]);
    expect(await refusal({ ...EXT, lastLessonDate: "2026-10-30" })).toMatch(/^programme_no_routes/);
    await fixture("update teka_v2_release.pilot_household set revoked_at = null where household_id = $1", [HH.admitted]);
    // The enrollment read stays inside the 0030 gate: after the command, the migrator reads no enrollment row.
    expect(await withClient(t.migratorUrl, async (c) => (await c.query<{ n: number }>("select count(*)::int as n from teka_v2.child_grade_enrollment")).rows[0])).toEqual({ n: 0 });
    await asMigrator({ action: "remove", execute: true });
    await clearShown();
  }, 120_000);
});
