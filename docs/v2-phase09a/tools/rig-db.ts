/**
 * Phase 09-A app stream: the LOCAL canonical pilot rig database (disposable teka_test_p09a_* on the local cluster only;
 * never production; nothing pushed). It reproduces the production release path for the pilot as closely as a lab can:
 * migrations 0000-0032, the accepted curriculum, the seal canonical_rehearsal, the real V2 foundations (calendar
 * drc-preschool-2026-2027) imported and published, then the September packages built by build-pilot-packages.sh,
 * published in order through release-lib publishPackage (exact edition_approval per edition, store verified), the
 * release switches, and the pilot programme row (migration 0032). Approvals written here are REHEARSAL records
 * ("FICTIF rig 09-A"), never an owner or reviewer acceptance.
 *
 * 09-A.2 (TD-72): `create` needs RIG_AUDIO_GATE + RIG_AUDIO_STATE (release-lib verifyAudioBinding); superseded for the
 * pilot by docs/v2-phase09a1/release/tools/ (gated rehearsal).
 * usage (from the worktree root, cluster.env sourced, DATABASE_ADMIN_URL = .../postgres):
 *   tsx docs/v2-phase09a/tools/rig-db.ts create    <db> <packages dir (…/w)> <programme starts_on YYYY-MM-DD>
 *   tsx docs/v2-phase09a/tools/rig-db.ts programme <db> <starts_on YYYY-MM-DD | none>
 *   tsx docs/v2-phase09a/tools/rig-db.ts invite    <db> <adult email> [invited_at ISO]
 *   tsx docs/v2-phase09a/tools/rig-db.ts switches  <db> <on|read-only|off>
 *   tsx docs/v2-phase09a/tools/rig-db.ts facts     <db>
 *   tsx docs/v2-phase09a/tools/rig-db.ts drop      <db>
 * Output: one JSON line (counts, ids of fictional rows, no secret).
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { assertDisposableDatabaseName } from "../../../src/server/config/local-guards";
import { importFoundationsDraftInTransaction, packageDigest, readFoundationsPackage } from "../../../src/server/v2/application/importer";
import { importCurriculum } from "../../../scripts/curriculum/import-lib";
import { runMigrations } from "../../../scripts/db/migrate-lib";
import { APP_ROLE, dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../../scripts/db/roles";
import { sealDatabasePurpose } from "../../../scripts/operator/seal-purpose-lib";
import { loadPackage, publishCalendarRelease, publishPackage, setSwitches, switchesFor, verifyAudioBinding, withRehearsal } from "../../../scripts/v2/release-lib";

const [cmd, db, a1, a2] = process.argv.slice(2);
if (!db || !/^teka_test_p09a_[a-z0-9_]{1,30}$/.test(db)) throw new Error("db must be teka_test_p09a_*");
assertDisposableDatabaseName(db);
const adminRoot = process.env.DATABASE_ADMIN_URL ?? "";
const passwords = readRolePasswords();
const migratorUrl = roleUrl(adminRoot, MIGRATOR_ROLE, passwords.migrator, db);
const appUrl = roleUrl(adminRoot, APP_ROLE, passwords.app, db);
const adminDb = (() => {
  const u = new URL(adminRoot);
  u.pathname = `/${db}`;
  return u.toString();
})();
const env = { ...process.env, TEKA_ENV: "test", TEKA_V2_RELEASE_EXERCISE: "local_rehearsal_only", DATABASE_MIGRATOR_URL: migratorUrl, NODE_ENV: "test" };
const out = (o: unknown) => process.stdout.write(`${JSON.stringify(o)}\n`);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function asAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: adminDb });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
const programme = (startsOn: string | null) =>
  withRehearsal(env, async (c) => {
    if (startsOn === null) return (await c.query("delete from teka_v2_release.pilot_programme")).rowCount;
    if (!ISO.test(startsOn)) throw new Error("starts_on");
    await c.query(
      `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference)
       values (1, date '2026-09-01', date '2026-09-11', $1::date, 'FICTIF rig 09-A', 'FICTIF rig 09-A (local, disposable)')
       on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
         starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = now()`,
      [startsOn],
    );
    return 1;
  });

async function main(): Promise<void> {
  if (cmd === "create") {
    const pkgDir = a1!;
    await ensureRoles(adminRoot, passwords);
    if (!(await ensureDatabase(adminRoot, db!)).created) throw new Error("database exists; drop it first");
    const mig = await runMigrations(migratorUrl);
    await importCurriculum(migratorUrl);
    const seal = await sealDatabasePurpose({ migratorUrl, purpose: "canonical_rehearsal", execute: true });
    if (seal.status !== "sealed") throw new Error(`seal ${seal.status}`);
    const foundations = readFoundationsPackage();
    const store = path.join(pkgDir, "store");
    const order = ["base-september", "base-september-b2", "cand-e3", "cand-september"];
    const published: Record<string, { published: number; unchanged: number; manifest: string; packageSha256: string }> = {};
    await withRehearsal(env, async (c) => {
      const imported = await importFoundationsDraftInTransaction(c, foundations, { database: db!, purpose: "canonical_rehearsal" });
      await publishCalendarRelease(c, imported.releaseId, packageDigest(foundations));
    });
    const actor = randomUUID();
    for (const name of order) {
      const pkg = await loadPackage(path.join(pkgDir, name));
      // TD-72 (09-A.2): publication needs the audio binding; these whole-month packages pass only with a gate covering them.
      const audio = verifyAudioBinding(pkg, { gate: process.env.RIG_AUDIO_GATE ?? "", state: process.env.RIG_AUDIO_STATE ?? "" });
      const r = await withRehearsal(env, (c) =>
        publishPackage(
          c,
          pkg,
          { approvalReference: `rig-09a-${name}`, operator: "rig-09a", approvalSha256: "0".repeat(64), keySha256: "0".repeat(64), approvedBy: "FICTIF rig 09-A", actorUserId: actor, audioGateSha256: audio.gateSha256 },
          store,
          audio,
        ),
      );
      published[name] = { published: r.filter((x) => x.status === "published").length, unchanged: r.filter((x) => x.status === "unchanged").length, manifest: pkg.mediaManifestSha256, packageSha256: pkg.packageSha256 };
    }
    await withRehearsal(env, (c) => setSwitches(c, switchesFor("on")));
    await programme(a2 ?? null);
    out({ ok: true, db, migrations: mig, published });
    return;
  }
  if (cmd === "programme") {
    out({ ok: true, rows: await programme(a1 === "none" ? null : a1!) });
    return;
  }
  if (cmd === "switches") {
    if (a1 !== "on" && a1 !== "read-only" && a1 !== "off") throw new Error("state");
    await withRehearsal(env, (c) => setSwitches(c, switchesFor(a1)));
    out({ ok: true, state: a1 });
    return;
  }
  if (cmd === "invite") {
    // The household is read through the superuser fixture connection (FORCE RLS hides it from the migrator), the
    // invitation is written as the migrator (the 0026 guard and the cap apply).
    const hid = await asAdmin(async (c) => {
      const r = await c.query<{ id: string }>(
        `select m.household_id::text as id from public.household_membership m join public.auth_user u on u.id = m.user_id
          where lower(u.email) = lower($1) and m.role = 'owner' and m.status = 'active'`,
        [a1],
      );
      if (r.rows.length !== 1) throw new Error(`households for that adult: ${r.rows.length}`);
      return r.rows[0]!.id;
    });
    await withRehearsal(env, async (c) => {
      await c.query("insert into teka_v2_release.pilot_household (household_id, time_zone) values ($1, 'Africa/Kinshasa') on conflict (household_id) do update set revoked_at = null", [hid]);
      if (a2) await c.query("update teka_v2_release.pilot_household set invited_at = $2::timestamptz where household_id = $1", [hid, a2]);
    });
    out({ ok: true, householdId: hid });
    return;
  }
  if (cmd === "facts") {
    const f = await asAdmin(async (c) => (await c.query(`select json_build_object(
        'purpose', public.teka_database_purpose_class(),
        'editions', (select count(*) from teka_v2_pilot.lesson_edition), 'visible', (select count(*) from teka_v2_pilot.visible_edition),
        'approvals', (select count(*) from teka_v2_release.edition_approval),
        'programme', (select row_to_json(p) from (select first_lesson_date, last_lesson_date, starts_on from teka_v2_release.pilot_programme) p),
        'households', (select count(*) from teka_v2_release.pilot_household where revoked_at is null),
        'attempts', (select json_object_agg(state, n) from (select state, count(*) n from teka_v2_pilot.lesson_attempt group by state) s),
        'window', (select json_agg(json_build_object('date', v.assignment_date, 'grade', v.grade_code, 'key', e.lesson_key, 'version', e.version_no) order by v.assignment_date, v.grade_code)
                     from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
                    where v.assignment_date between date '2026-09-01' and date '2026-09-11')) as f`)).rows[0] as { f: unknown });
    out(f.f);
    return;
  }
  if (cmd === "drop") {
    await dropDisposableDatabase(adminRoot, db!);
    out({ ok: true, dropped: db });
    return;
  }
  throw new Error("usage");
}

main().catch((e: unknown) => {
  process.stderr.write(`${JSON.stringify({ ok: false, error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 400) : "error" })}\n`);
  process.exit(1);
});
void appUrl;
