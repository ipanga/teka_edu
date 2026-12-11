/**
 * TEKA-V2-P07B B2: load built canonical packages into a DISPOSABLE LOCAL database the way publication does
 * (LOCAL REHEARSAL ONLY; docs/v2-phase07b/ops/PACKAGE-BUILDER.md § Load rehearsal).
 *
 *   tsx scripts/v2/package-builder/rehearse-load.ts load --label <a-z0-9_> --store <abs release store> --keys <abs new private dir>
 *       --package <abs dir> [--package <abs dir>]… [--republish <abs dir>] --audio-gate <abs gate.json> --audio-state <abs acceptance-state.json>
 *       --out <abs new report.json>
 * TD-72 (09-A.2): every package must pass the audio binding (release-lib verifyAudioBinding) against the given gate,
 * and each synthetic publish approval names that gate (audioGateSha256).
 *   tsx scripts/v2/package-builder/rehearse-load.ts drop --db teka_test_p07b_<label>
 *
 * load: creates teka_test_p07b_<label> (refused if it exists), applies every reviewed migration, imports the accepted
 * curriculum, seals the database canonical_rehearsal, imports the foundations of the working tree and publishes the
 * calendar release, then for each package in order: release-lib loadPackage -> a freshly signed LOCAL rehearsal approval
 * (ephemeral Ed25519 key, synthetic approver; never an owner approval) -> verifyApproval -> withRehearsal(publishPackage)
 * against the read-only store (verifyManifestStore). --republish publishes one package again (must be all "unchanged").
 * The database is kept for the B1 backup rehearsal; `drop` removes it (teka_test_p07b_* only).
 *
 * Environment (from the local test-cluster file, never printed): DATABASE_ADMIN_URL (local maintenance DB),
 * TEKA_DB_MIGRATOR_PASSWORD, TEKA_DB_APP_PASSWORD. TEKA_ENV must be test. Every release-lib guard applies unchanged
 * (assertExercise: local host, disposable name, teka_migrator; purpose canonical_rehearsal; teka_app privileges).
 * Output: one JSON report (exclusive create) without URL or secret. Exit 0 ok, 1 refused (republish_not_unchanged included), 2 usage or unexpected.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { assertDisposableDatabaseName, assertLocalAdminUrl } from "../../../src/server/config/local-guards";
import { importV2Package, packageDigest, readFoundationsPackage } from "../../../src/server/v2/application/importer";
import { importCurriculum } from "../../curriculum/import-lib";
import { runMigrations } from "../../db/migrate-lib";
import { dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../db/roles";
import { sealDatabasePurpose } from "../../operator/seal-purpose-lib";
import { APPROVAL_SCHEMA, APPROVER_KEY_ENV, EXERCISE_ENV, EXERCISE_VALUE, loadPackage, publishCalendarRelease, publishPackage, ReleaseRefused, sha256, verifyApproval, verifyAudioBinding, withRehearsal } from "../release-lib";
import { RELEASE_MANIFEST_FILE } from "./lib";

class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const PREFIX = "teka_test_p07b_";
const OPERATOR = "p07b-local-rehearsal-operator";

function args(argv: readonly string[]): Record<string, string[]> {
  const o: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    const v = argv[i + 1];
    if (!["--label", "--store", "--keys", "--package", "--republish", "--out", "--db", "--audio-gate", "--audio-state"].includes(k) || v === undefined) throw new Refused("usage");
    const list = (o[k] ??= []);
    if (list.length > 0 && k !== "--package") throw new Refused("usage");
    list.push(v);
  }
  return o;
}

function dbName(label: string): string {
  if (!/^[a-z0-9_]{3,30}$/.test(label)) throw new Refused("label_invalid");
  const name = `${PREFIX}${label}`;
  assertDisposableDatabaseName(name);
  return name;
}

function env(): { admin: string; passwords: ReturnType<typeof readRolePasswords> } {
  if (process.env.TEKA_ENV !== "test" || process.env.NODE_ENV === "production") throw new Refused("environment_refused");
  const admin = process.env.DATABASE_ADMIN_URL ?? "";
  assertLocalAdminUrl(admin);
  return { admin, passwords: readRolePasswords() };
}

type Keys = { dir: string; pin: string };
function makeKeys(dir: string): Keys {
  mkdirSync(dir, { mode: 0o700 }); // must be new
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(path.join(dir, "approver.key"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  writeFileSync(path.join(dir, "approver.pem"), publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
  return { dir, pin: sha256(publicKey.export({ type: "spki", format: "der" })) };
}

let approvals = 0;
function signedApproval(keys: Keys, database: string, fields: { action: "calendar" | "publish"; subjectSha256: string; mediaManifestSha256: string | null; actorUserId: string | null; audioGateSha256?: string }) {
  const now = Date.now();
  const body = JSON.stringify({
    schema: APPROVAL_SCHEMA,
    purpose: "canonical_rehearsal",
    databaseName: database,
    operator: OPERATOR,
    approvedBy: "P07B local rehearsal approver (synthetic; not an owner approval)",
    approvalReference: `p07b-local-${++approvals}`,
    approvedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
    attestsNoFictionalContent: fields.action === "publish",
    acknowledgesProvisionalCurriculum: fields.action === "calendar",
    ...fields,
  });
  const name = `approval-${approvals}`;
  const files = { approval: path.join(keys.dir, `${name}.json`), signature: path.join(keys.dir, `${name}.sig`), key: path.join(keys.dir, "approver.pem") };
  writeFileSync(files.approval, body, { flag: "wx" });
  writeFileSync(files.signature, sign(null, Buffer.from(body), createPrivateKey(readFileSync(path.join(keys.dir, "approver.key")))).toString("base64"), { flag: "wx" });
  // The pinned key is re-derived from the public file, exactly as an operator pins it.
  const pin = sha256(createPublicKey(readFileSync(files.key)).export({ type: "spki", format: "der" }));
  return verifyApproval(files, { action: fields.action, subjectSha256: fields.subjectSha256, mediaManifestSha256: fields.mediaManifestSha256, operator: OPERATOR, databaseName: database, audioGateSha256: fields.audioGateSha256 ?? null }, pin);
}

async function load(a: Record<string, string[]>) {
  const { admin, passwords } = env();
  const database = dbName(a["--label"]?.[0] ?? "");
  const store = a["--store"]?.[0];
  const keysDir = a["--keys"]?.[0];
  const out = a["--out"]?.[0];
  const packages = a["--package"] ?? [];
  const audioFiles = { gate: a["--audio-gate"]?.[0] ?? "", state: a["--audio-state"]?.[0] ?? "" };
  if (!store || !keysDir || !out || packages.length === 0 || ![store, keysDir, out, audioFiles.gate, audioFiles.state, ...packages].every((p) => path.isAbsolute(p))) throw new Refused("usage");
  const exists = await withAdmin(admin, async (c) => (await c.query("select 1 from pg_database where datname = $1", [database])).rowCount);
  if (exists) throw new Refused("database_exists");

  const keys = makeKeys(keysDir);
  const steps: Record<string, unknown>[] = [];
  await ensureRoles(admin, passwords);
  await ensureDatabase(admin, database);
  const migrator = roleUrl(admin, MIGRATOR_ROLE, passwords.migrator, database);
  const m = await runMigrations(migrator);
  steps.push({ step: "migrate", ...m });
  await importCurriculum(migrator);
  const seal = await sealDatabasePurpose({ migratorUrl: migrator, purpose: "canonical_rehearsal", execute: true });
  steps.push({ step: "curriculum+seal", seal: seal.status, class: seal.currentClass });

  const renv: NodeJS.ProcessEnv = { ...process.env, TEKA_ENV: "test", [EXERCISE_ENV]: EXERCISE_VALUE, TEKA_V2_FOUNDATION: "fixture", DATABASE_MIGRATOR_URL: migrator, [APPROVER_KEY_ENV]: keys.pin };
  const foundations = readFoundationsPackage();
  const subject = packageDigest(foundations);
  signedApproval(keys, database, { action: "calendar", subjectSha256: subject, mediaManifestSha256: null, actorUserId: null });
  const imported = await importV2Package(migrator, foundations, { env: renv });
  const cal = await withRehearsal(renv, (c) => publishCalendarRelease(c, imported.releaseId, subject));
  steps.push({ step: "calendar", releaseId: imported.releaseId, foundationsSha256: subject, imported: imported.status, publication: cal });

  const publishOne = async (dir: string, label: string) => {
    const rm = JSON.parse(readFileSync(path.join(dir, RELEASE_MANIFEST_FILE), "utf8")) as { inputs?: { foundationsSha256?: string; monthName?: string; contentCommit?: string } };
    if (rm.inputs?.foundationsSha256 !== subject) throw new Refused("foundations_differ_from_package");
    const pkg = await loadPackage(dir);
    const audio = verifyAudioBinding(pkg, audioFiles);
    const approval = signedApproval(keys, database, { action: "publish", subjectSha256: pkg.packageSha256, mediaManifestSha256: pkg.mediaManifestSha256, actorUserId: randomUUID(), audioGateSha256: audio.gateSha256 });
    const results = await withRehearsal(renv, (c) => publishPackage(c, pkg, approval, store, audio));
    const count = (s: string) => results.filter((r) => r.status === s).length;
    steps.push({
      step: label,
      month: rm.inputs?.monthName,
      contentCommit: rm.inputs?.contentCommit,
      packageSha256: pkg.packageSha256,
      mediaManifestSha256: pkg.mediaManifestSha256,
      editions: results.length,
      published: count("published"),
      unchanged: count("unchanged"),
      supersedes: pkg.editions.filter((e) => e.supersedes !== null).length,
    });
    // The idempotence claim (REHEARSAL.md): publishing an already published package changes nothing.
    if (label === "republish" && (count("published") !== 0 || count("unchanged") !== results.length)) throw new Refused("republish_not_unchanged");
  };
  for (const p of packages) await publishOne(p, "publish");
  const re = a["--republish"]?.[0];
  if (re) await publishOne(re, "republish");

  const facts = await withClient(migrator, async (c) => {
    const q = async (sql: string) => (await c.query<Record<string, number>>(sql)).rows[0]!;
    return {
      editions: await q("select count(*)::int as n from teka_v2_pilot.lesson_edition"),
      canonical: await q("select count(*)::int as n from teka_v2_pilot.lesson_edition where content_origin = 'canonical'"),
      published: await q("select count(*)::int as n from teka_v2_pilot.edition_event where kind = 'published'"),
      visible: await q("select count(*)::int as n from teka_v2_pilot.visible_edition"),
      superseded: await q("select count(*)::int as n from teka_v2_pilot.lesson_edition e where exists (select 1 from teka_v2_pilot.edition_event x where x.supersedes_edition_id = e.id)"),
      approvals: await q("select count(*)::int as n, count(distinct media_manifest_sha256)::int as manifests from teka_v2_release.edition_approval"),
    };
  });
  const report = { tool: "teka-v2-p07b-rehearse-load/1", database, approverKeySha256: keys.pin, approvals: "synthetic local rehearsal approvals (not owner approvals)", steps, facts };
  writeFileSync(out, JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return { ok: true, database, packages: packages.length, facts };
}

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url, application_name: "teka-p07b-load" });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
const withAdmin = <T>(admin: string, fn: (c: pg.Client) => Promise<T>) => withClient(admin, fn);

async function drop(a: Record<string, string[]>) {
  const { admin } = env();
  const db = a["--db"]?.[0] ?? "";
  if (!db.startsWith(PREFIX)) throw new Refused("drop_refused");
  assertDisposableDatabaseName(db);
  await dropDisposableDatabase(admin, db);
  return { ok: true, dropped: db };
}

async function main(argv: readonly string[]) {
  const [cmd, ...rest] = argv;
  if (cmd === "load") return load(args(rest));
  if (cmd === "drop") return drop(args(rest));
  throw new Refused("usage");
}

main(process.argv.slice(2))
  .then((r) => {
    console.info(JSON.stringify(r));
    process.exit(0);
  })
  .catch((e: unknown) => {
    const code = e instanceof Refused ? e.code : e instanceof ReleaseRefused ? `release:${e.code}${e.detail ? `:${e.detail}` : ""}` : (e as { name?: string })?.name === "LocalGuardError" ? "local_guard" : "unexpected_error";
    if (code === "unexpected_error") console.error(String((e as { code?: string })?.code ?? (e as Error)?.name ?? ""));
    console.error(JSON.stringify({ ok: false, code }));
    process.exit(code === "unexpected_error" || code === "usage" ? 2 : 1);
  });
