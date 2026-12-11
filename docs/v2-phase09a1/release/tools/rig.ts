/**
 * Phase 09-A.2 RELEASE stream: LOCAL rehearsal database and materials for rehearse.sh (disposable teka_test_p09a2_* on the
 * local test cluster only; never production; synthetic test keys only, never an owner key or approval).
 *
 *   tsx rig.ts create   <db>                      migrations, accepted curriculum, seal canonical_rehearsal, the real V2
 *                                                 foundations imported and the calendar published (as the 09-A rig)
 *   tsx rig.ts programme <db> <starts_on YYYY-MM-DD>
 *   tsx rig.ts install  <abs store> <abs package dir>   <store>/<manifest sha256>/ (manifest + media), read-only; never overwrites
 *   tsx rig.ts envelope <abs keys dir> <name> <db> <action> <subject> <manifest|null> <audioGate|null|absent>
 *                                                 a signed REHEARSAL approval (teka-v2-release-approval/1) with a synthetic
 *                                                 key (created once per keys dir); prints the files and the key pin
 *   tsx rig.ts facts    <db>
 *   tsx rig.ts drop     <db>
 * Env: cluster.env sourced, DATABASE_ADMIN_URL = .../postgres. Output: one JSON line, no secret.
 */
import { constants as FSC, chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { assertDisposableDatabaseName } from "../../../../src/server/config/local-guards";
import { importFoundationsDraftInTransaction, packageDigest, readFoundationsPackage } from "../../../../src/server/v2/application/importer";
import { importCurriculum } from "../../../../scripts/curriculum/import-lib";
import { runMigrations } from "../../../../scripts/db/migrate-lib";
import { dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../../../scripts/db/roles";
import { sealDatabasePurpose } from "../../../../scripts/operator/seal-purpose-lib";
import { APPROVAL_SCHEMA, publishCalendarRelease, withRehearsal } from "../../../../scripts/v2/release-lib";

const [cmd, ...rest] = process.argv.slice(2);
const out = (o: unknown): void => void process.stdout.write(`${JSON.stringify(o)}\n`);
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const dbOk = (db: string | undefined): string => {
  if (!db || !/^teka_test_p09a2_[a-z0-9_]{1,30}$/.test(db)) throw new Error("db must be teka_test_p09a2_*");
  assertDisposableDatabaseName(db);
  return db;
};
const admin = () => process.env.DATABASE_ADMIN_URL ?? "";
const adminDb = (db: string) => {
  const u = new URL(admin());
  u.pathname = `/${db}`;
  return u.toString();
};
async function asAdmin<T>(db: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: adminDb(db) });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
const rehearsalEnv = (db: string) => ({
  ...process.env,
  TEKA_ENV: "test",
  NODE_ENV: "test",
  TEKA_V2_RELEASE_EXERCISE: "local_rehearsal_only",
  DATABASE_MIGRATOR_URL: roleUrl(admin(), MIGRATOR_ROLE, readRolePasswords().migrator, db),
});

async function main(): Promise<void> {
  if (cmd === "create") {
    const db = dbOk(rest[0]);
    const passwords = readRolePasswords();
    await ensureRoles(admin(), passwords);
    if (!(await ensureDatabase(admin(), db)).created) throw new Error("database exists; drop it first");
    const migratorUrl = roleUrl(admin(), MIGRATOR_ROLE, passwords.migrator, db);
    const mig = await runMigrations(migratorUrl);
    await importCurriculum(migratorUrl);
    const seal = await sealDatabasePurpose({ migratorUrl, purpose: "canonical_rehearsal", execute: true });
    if (seal.status !== "sealed") throw new Error(`seal ${seal.status}`);
    const foundations = readFoundationsPackage();
    const cal = await withRehearsal(rehearsalEnv(db), async (c) => {
      const imported = await importFoundationsDraftInTransaction(c, foundations, { database: db, purpose: "canonical_rehearsal" });
      return publishCalendarRelease(c, imported.releaseId, packageDigest(foundations));
    });
    return out({ ok: true, db, migrations: mig, calendar: cal, foundationsSha256: packageDigest(foundations) });
  }
  if (cmd === "programme") {
    const db = dbOk(rest[0]);
    const startsOn = rest[1] ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) throw new Error("starts_on");
    await withRehearsal(rehearsalEnv(db), (c) =>
      c.query(
        `insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference)
         values (1, date '2026-09-01', date '2026-09-11', $1::date, 'FICTIF rehearsal 09-A.2', 'FICTIF rehearsal 09-A.2 (local, disposable)')
         on conflict (id) do update set starts_on = excluded.starts_on, recorded_at = now()`,
        [startsOn],
      ),
    );
    return out({ ok: true, startsOn });
  }
  if (cmd === "install") {
    const [store, dir] = rest;
    if (!store || !dir || !path.isAbsolute(store) || !path.isAbsolute(dir)) throw new Error("usage");
    const manifest = readFileSync(path.join(dir, "manifest.json"));
    const digest = sha(manifest);
    const target = path.join(store, digest);
    if (existsSync(target)) {
      if (sha(readFileSync(path.join(target, "manifest.json"))) !== digest) throw new Error("store entry differs");
      return out({ ok: true, manifest: digest, installed: false });
    }
    mkdirSync(target);
    for (const f of readdirSync(dir)) if (f !== "package.json") copyFileSync(path.join(dir, f), path.join(target, f), FSC.COPYFILE_FICLONE);
    chmodSync(target, 0o555);
    return out({ ok: true, manifest: digest, installed: true });
  }
  if (cmd === "envelope") {
    const [keys, name, dbArg, action, subject, manifest, gate] = rest;
    const db = dbOk(dbArg);
    if (!keys || !path.isAbsolute(keys) || !name || !/^[a-z0-9-]{1,40}$/.test(name) || !action || !subject) throw new Error("usage");
    if (!existsSync(path.join(keys, "approver.key"))) {
      mkdirSync(keys, { recursive: true, mode: 0o700 });
      const kp = generateKeyPairSync("ed25519");
      writeFileSync(path.join(keys, "approver.key"), kp.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
      writeFileSync(path.join(keys, "approver.pem"), kp.publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
    }
    const now = Date.now();
    const body: Record<string, unknown> = {
      schema: APPROVAL_SCHEMA,
      action,
      subjectSha256: subject,
      mediaManifestSha256: manifest === "null" ? null : manifest,
      purpose: "canonical_rehearsal",
      databaseName: db,
      operator: "FICTIF operateur 09-A.2",
      approvedBy: "FICTIF approbateur de repetition (cle de test synthetique)",
      approvalReference: `FICTIF-09A2-${name}`,
      approvedAt: new Date(now - 60_000).toISOString(),
      expiresAt: new Date(now + 3 * 3_600_000).toISOString(),
      actorUserId: action === "publish" ? randomUUID() : null,
      attestsNoFictionalContent: action === "publish",
      acknowledgesProvisionalCurriculum: action === "calendar",
    };
    if (gate !== undefined && gate !== "absent") body.audioGateSha256 = gate === "null" ? null : gate;
    const text = JSON.stringify(body);
    const files = { approval: path.join(keys, `${name}.json`), signature: path.join(keys, `${name}.sig`), key: path.join(keys, "approver.pem") };
    writeFileSync(files.approval, text, { flag: "wx" });
    writeFileSync(files.signature, sign(null, Buffer.from(text), createPrivateKey(readFileSync(path.join(keys, "approver.key")))).toString("base64"), { flag: "wx" });
    const pin = sha(createPublicKey(readFileSync(files.key)).export({ type: "spki", format: "der" }));
    return out({ ok: true, ...files, pin, audioGateSha256: body.audioGateSha256 ?? "absent" });
  }
  if (cmd === "facts") {
    const db = dbOk(rest[0]);
    const f = await asAdmin(db, async (c) =>
      (
        await c.query<{ f: unknown }>(`select json_build_object(
        'purpose', public.teka_database_purpose_class(),
        'editions', (select json_agg(json_build_object('key', e.lesson_key, 'version', e.version_no, 'date', e.assignment_date, 'grade', e.grade_code,
                     'manifest', (select p.media_manifest_sha256 from teka_v2_release.edition_approval p where p.edition_id = e.id),
                     'events', (select json_agg(json_build_object('kind', x.kind, 'reason', x.reason) order by x.seq) from teka_v2_pilot.edition_event x where x.edition_id = e.id))
                     order by e.assignment_date, e.grade_code, e.version_no) from teka_v2_pilot.lesson_edition e),
        'approvals', (select count(*) from teka_v2_release.edition_approval),
        'visible', (select json_agg(json_build_object('date', v.assignment_date, 'grade', v.grade_code, 'key', e.lesson_key, 'version', e.version_no) order by v.assignment_date, v.grade_code)
                     from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id),
        'programme', (select row_to_json(p) from (select first_lesson_date, last_lesson_date, starts_on from teka_v2_release.pilot_programme) p),
        'households', (select count(*) from teka_v2_release.pilot_household where revoked_at is null),
        'attempts', (select json_agg(json_build_object('key', e.lesson_key, 'version', e.version_no, 'state', a.state) order by e.lesson_key, e.version_no)
                     from teka_v2_pilot.lesson_attempt a join teka_v2_pilot.lesson_edition e on e.id = a.edition_id)) as f`)
      ).rows[0]!.f,
    );
    return out(f);
  }
  if (cmd === "drop") {
    const db = dbOk(rest[0]);
    await dropDisposableDatabase(admin(), db);
    return out({ ok: true, dropped: db });
  }
  throw new Error("usage");
}

main().catch((e: unknown) => {
  process.stderr.write(`${JSON.stringify({ ok: false, error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 400) : "error" })}\n`);
  process.exit(1);
});
