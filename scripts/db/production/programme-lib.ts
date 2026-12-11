/**
 * Phase 09-A (review #14 N1, #15 MAJOR-1): the pilot programme row (teka_v2_release.pilot_programme, migration 0032) through
 * the reviewed production path: `teka-dbops.sh --root $ROOT migrator <sha> --confirm=db-<12 hex> -- pilot-programme …`, i.e.
 * the verified production-migrator image of the release, its secret file teka_migrator_database_url and the Teka CA
 * (verify-full TLS, target identity proven by production-db.ts before this runs). Nothing is copied to the DB host and no
 * secret is ever on a command line.
 *
 *   pilot-programme record --starts-on YYYY-MM-DD --recorded-by <label> --reference <text> [--execute]
 *   pilot-programme remove [--execute]
 *   pilot-programme verify                       (read only)
 *
 * Dry run by default (the transaction is rolled back). ONE transaction: the session must be teka_migrator and NOT a
 * superuser session that switched role (current_user AND session_user checked); 0032 applied; the three runtime_toggle
 * rows are locked FOR SHARE and every V2 switch must be off for record / remove (no switch can turn on until commit);
 * every column is written (recorded_at = now()); the verification is read inside the same transaction. Window fixed:
 * 2026-09-01 … 2026-09-11 (PILOT-ACCESS.md). It never writes a switch.
 */
import type pg from "pg";
import { ProductionDbError } from "./production-db";

export const PROGRAMME_WINDOW = { first: "2026-09-01", last: "2026-09-11" } as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export type ProgrammeCommand =
  | { action: "record"; execute: boolean; startsOn: string; recordedBy: string; reference: string }
  | { action: "remove"; execute: boolean }
  | { action: "verify"; execute: false };

function isoDay(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Pure validation (unit-tested); values are never echoed in a refusal. */
export function validateProgramme(c: { startsOn: string; recordedBy: string; reference: string }): { startsOn: string; recordedBy: string; reference: string } {
  const bad = (issue: string) => new ProductionDbError("usage", [issue]);
  if (!isoDay(c.startsOn)) throw bad("--starts-on must be a calendar date YYYY-MM-DD");
  if (c.startsOn <= PROGRAMME_WINDOW.last) throw bad("--starts-on must be after the lesson window (2026-09-11)");
  if (c.startsOn > "2027-06-30") throw bad("--starts-on must be within the 2026-2027 school year");
  const text = (v: string, name: string, max: number) => {
    const t = v.trim();
    if (t.length < 1 || t.length > max || CONTROL.test(v)) throw bad(`${name} must be 1..${max} printable characters`);
    return t;
  };
  return { startsOn: c.startsOn, recordedBy: text(c.recordedBy, "--recorded-by", 120), reference: text(c.reference, "--reference", 300) };
}

const SWITCHES_ON = `select
  (select count(*) from (select 1 from teka_v2.runtime_toggle where published_read or staff_draft_read or family_enrollment_write for share) a)
+ (select count(*) from (select 1 from teka_v2_pilot.runtime_toggle where staff_editorial or family_read or family_progress for share) b)
+ (select count(*) from (select 1 from teka_v2_release.runtime_toggle where family_read or family_progress for share) c) as n`;
const LOCK_SWITCH_ROWS = `select 1 from teka_v2.runtime_toggle for share; select 1 from teka_v2_pilot.runtime_toggle for share; select 1 from teka_v2_release.runtime_toggle for share`;
const READ = `select id, first_lesson_date::text as first_lesson_date, last_lesson_date::text as last_lesson_date, starts_on::text as starts_on,
  recorded_by, reference, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as recorded_at
  from teka_v2_release.pilot_programme`;

export type ProgrammeOutcome = { status: "dry_run" | "recorded" | "removed" | "read"; action: string; programme: Record<string, unknown> | null; switchesOn: number };

export async function pilotProgramme(client: pg.Client, cmd: ProgrammeCommand): Promise<ProgrammeOutcome> {
  const values = cmd.action === "record" ? validateProgramme(cmd) : null;
  await client.query(cmd.action === "verify" || !cmd.execute ? "begin read only" : "begin");
  try {
    const who = await client.query<{ cu: string; su: string; sup: boolean; has: boolean }>(
      `select current_user::text as cu, session_user::text as su,
              coalesce((select r.rolsuper from pg_catalog.pg_roles r where r.rolname = session_user), true) as sup,
              pg_catalog.to_regclass('teka_v2_release.pilot_programme') is not null as has`,
    );
    const w = who.rows[0]!;
    if (w.cu !== "teka_migrator" || w.su !== "teka_migrator" || w.sup) throw new ProductionDbError("programme_role", ["pilot-programme runs as teka_migrator only (no superuser session, no SET ROLE)"]);
    if (!w.has) throw new ProductionDbError("programme_missing", ["migration 0032 (teka_v2_release.pilot_programme) is not applied"]);
    if (cmd.action !== "verify" && cmd.execute) await client.query(LOCK_SWITCH_ROWS);
    const on = Number((await client.query<{ n: string }>(cmd.action !== "verify" && cmd.execute ? SWITCHES_ON : SWITCHES_ON.replaceAll(" for share", ""))).rows[0]!.n);
    if (cmd.action !== "verify" && on !== 0) {
      throw new ProductionDbError("switches_on", ["a V2 switch is on: record the programme before stage 1, remove it only after `switches --state off`; nothing changed"]);
    }
    let status: ProgrammeOutcome["status"] = cmd.action === "verify" ? "read" : "dry_run";
    if (cmd.action === "record" && cmd.execute && values) {
      await client.query(
        `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference, recorded_at)
         values (1, $1::date, $2::date, $3::date, $4, $5, now())
         on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
           starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = excluded.recorded_at`,
        [PROGRAMME_WINDOW.first, PROGRAMME_WINDOW.last, values.startsOn, values.recordedBy, values.reference],
      );
      status = "recorded";
    } else if (cmd.action === "remove" && cmd.execute) {
      await client.query("delete from teka_v2_release.pilot_programme");
      status = "removed";
    }
    const row = (await client.query<Record<string, unknown>>(READ)).rows[0] ?? null;
    if (status === "recorded" && (row?.starts_on !== values!.startsOn || row?.first_lesson_date !== PROGRAMME_WINDOW.first || row?.last_lesson_date !== PROGRAMME_WINDOW.last)) {
      throw new ProductionDbError("programme_verify", ["the recorded row does not read back as written; rolled back"]);
    }
    if (status === "removed" && row) throw new ProductionDbError("programme_verify", ["the row is still present; rolled back"]);
    await client.query(status === "recorded" || status === "removed" ? "commit" : "rollback");
    return { status, action: cmd.action, programme: row, switchesOn: on };
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}
