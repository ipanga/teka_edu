/**
 * TEKA-V2-P07B1 release replay, idempotence and inventory (LOCAL, DISPOSABLE DATABASES ONLY; docs/v2-phase07b1/ops/README.md).
 *
 *   init      --label <l> --keys <abs new dir> --out <abs new json>
 *             creates teka_test_p07b1_ops_<l>, migrates, imports the curriculum, seals canonical_rehearsal, imports the
 *             foundations and publishes the calendar (synthetic local approval), exactly as rehearse-load.ts.
 *   publish   --db <name> --keys <dir> --store <abs read-only release store> --package <abs dir> --expect new|unchanged --out <abs new json>
 *             --audio-gate <abs gate.json> --audio-state <abs acceptance-state.json>   (TD-72, 09-A.2: verifyAudioBinding)
 *             release-lib loadPackage -> freshly signed local approval -> verifyApproval -> withRehearsal(publishPackage).
 *             --expect new: every edition of the package must be published now; --expect unchanged: none may be
 *             (republication must change nothing). Anything else is refused (exit 1) AFTER the call, with the counts.
 *   ledger    --db <name> --out <abs new pins.json>        review item 9: the ledger derived from the database
 *   ledger-check --db <name> --ledger <abs pins.json>      refuses (ledger_diverges) unless the file equals the DB ledger
 *   inventory --db <name> --out <abs new json> [--package <abs dir>]… (--release-root <abs> | --fixture-root <abs> --manifests <sha,…>)
 *             one row per edition (read-only session); manifests from approvals (canonical) or the server's own fixture
 *             resolution; provenance from the given release manifests. Also writes <out>.tsv.
 *   reconcile --a <inventory.json> --b <inventory.json> --out <abs new json>
 *   drop      --db teka_test_p07b1_ops_*
 *
 * Env as rehearse-load.ts: DATABASE_ADMIN_URL (local only), TEKA_DB_MIGRATOR_PASSWORD, TEKA_DB_APP_PASSWORD, TEKA_ENV=test.
 * inventory/ledger/ledger-check read any local teka_test_* database (e.g. a pg_dump clone of the preview) in a READ ONLY
 * session; init/publish/drop only teka_test_p07b1_ops_*. Approvals are synthetic local rehearsal approvals, never owner
 * approvals. Output: one JSON line; exit 0 ok, 1 refused, 2 usage or unexpected.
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
import { checkEditionMedia, indexOfManifest } from "../media-history";
import { APPROVAL_SCHEMA, APPROVER_KEY_ENV, EXERCISE_ENV, EXERCISE_VALUE, loadPackage, publishCalendarRelease, publishPackage, ReleaseRefused, sha256, verifyApproval, verifyAudioBinding, withRehearsal } from "../release-lib";
import { buildInventory, INVENTORY_SCHEMA, inventoryText, inventoryTsv, ledgerDiff, ledgerFromRows, reconcile, RECONCILE_SCHEMA, type EditionRow, type InventoryRow, type PackageFacts } from "./inventory-lib";
import { ledgerText, parseLedger, RELEASE_MANIFEST_FILE } from "./lib";

class Refused extends Error {
  constructor(
    readonly code: string,
    readonly detail: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
const PREFIX = "teka_test_p07b1_ops_";
const READ_PREFIX = "teka_test_";
const OPERATOR = "p07b1-local-replay-operator";
const MULTI = new Set(["--package"]);

function args(argv: readonly string[], allowed: readonly string[]): Record<string, string[]> {
  const o: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    const v = argv[i + 1];
    if (!allowed.includes(k) || v === undefined || (o[k] && !MULTI.has(k))) throw new Refused("usage");
    (o[k] ??= []).push(v);
  }
  return o;
}
const one = (a: Record<string, string[]>, k: string, abs = true): string => {
  const v = a[k]?.[0];
  if (v === undefined || (abs && !path.isAbsolute(v))) throw new Refused("usage");
  return v;
};

function env(): { admin: string; passwords: ReturnType<typeof readRolePasswords> } {
  if (process.env.TEKA_ENV !== "test" || process.env.NODE_ENV === "production") throw new Refused("environment_refused");
  const admin = process.env.DATABASE_ADMIN_URL ?? "";
  assertLocalAdminUrl(admin);
  return { admin, passwords: readRolePasswords() };
}
function ownDb(name: string): string {
  if (!name.startsWith(PREFIX) || !/^[a-z0-9_]{3,63}$/.test(name)) throw new Refused("database_refused");
  assertDisposableDatabaseName(name);
  return name;
}
function readableDb(name: string): string {
  if (!name.startsWith(READ_PREFIX) || !/^[a-z0-9_]{3,63}$/.test(name)) throw new Refused("database_refused");
  assertDisposableDatabaseName(name);
  return name;
}
const dbUrl = (admin: string, db: string) => {
  const u = new URL(admin);
  u.pathname = `/${db}`;
  return u.toString();
};

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>, readOnly = false): Promise<T> {
  const c = new pg.Client({ connectionString: url, application_name: "teka-p07b1-replay" });
  await c.connect();
  try {
    if (readOnly) await c.query("set session characteristics as transaction read only");
    return await fn(c);
  } finally {
    await c.end();
  }
}

type Keys = { dir: string; pin: string };
function makeKeys(dir: string): Keys {
  mkdirSync(dir, { mode: 0o700 }); // must be new
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(path.join(dir, "approver.key"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  writeFileSync(path.join(dir, "approver.pem"), publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
  return loadKeys(dir);
}
function loadKeys(dir: string): Keys {
  return { dir, pin: sha256(createPublicKey(readFileSync(path.join(dir, "approver.pem"))).export({ type: "spki", format: "der" })) };
}

function signedApproval(keys: Keys, database: string, fields: { action: "calendar" | "publish"; subjectSha256: string; mediaManifestSha256: string | null; actorUserId: string | null; audioGateSha256?: string }) {
  const now = Date.now();
  const ref = randomUUID();
  const body = JSON.stringify({
    schema: APPROVAL_SCHEMA,
    purpose: "canonical_rehearsal",
    databaseName: database,
    operator: OPERATOR,
    approvedBy: "P07B1 local replay approver (synthetic; not an owner approval)",
    approvalReference: `p07b1-local-${ref}`,
    approvedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
    attestsNoFictionalContent: fields.action === "publish",
    acknowledgesProvisionalCurriculum: fields.action === "calendar",
    ...fields,
  });
  const files = { approval: path.join(keys.dir, `approval-${ref}.json`), signature: path.join(keys.dir, `approval-${ref}.sig`), key: path.join(keys.dir, "approver.pem") };
  writeFileSync(files.approval, body, { flag: "wx" });
  writeFileSync(files.signature, sign(null, Buffer.from(body), createPrivateKey(readFileSync(path.join(keys.dir, "approver.key")))).toString("base64"), { flag: "wx" });
  return verifyApproval(files, { action: fields.action, subjectSha256: fields.subjectSha256, mediaManifestSha256: fields.mediaManifestSha256, operator: OPERATOR, databaseName: database, audioGateSha256: fields.audioGateSha256 ?? null }, keys.pin);
}

const report = (out: string, doc: unknown) => writeFileSync(out, JSON.stringify(doc, null, 2) + "\n", { flag: "wx", mode: 0o600 });

async function init(argv: readonly string[]) {
  const a = args(argv, ["--label", "--keys", "--out"]);
  const { admin, passwords } = env();
  const label = one(a, "--label", false);
  if (!/^[a-z0-9_]{3,30}$/.test(label)) throw new Refused("label_invalid");
  const database = ownDb(`${PREFIX}${label}`);
  const exists = await withClient(admin, async (c) => (await c.query("select 1 from pg_database where datname = $1", [database])).rowCount);
  if (exists) throw new Refused("database_exists");
  const keys = makeKeys(one(a, "--keys"));
  await ensureRoles(admin, passwords);
  await ensureDatabase(admin, database);
  const migrator = roleUrl(admin, MIGRATOR_ROLE, passwords.migrator, database);
  const m = await runMigrations(migrator);
  await importCurriculum(migrator);
  const seal = await sealDatabasePurpose({ migratorUrl: migrator, purpose: "canonical_rehearsal", execute: true });
  const renv = rehearsalEnv(migrator, keys);
  const foundations = readFoundationsPackage();
  const subject = packageDigest(foundations);
  signedApproval(keys, database, { action: "calendar", subjectSha256: subject, mediaManifestSha256: null, actorUserId: null });
  const imported = await importV2Package(migrator, foundations, { env: renv });
  const cal = await withRehearsal(renv, (c) => publishCalendarRelease(c, imported.releaseId, subject));
  const doc = { tool: "teka-v2-p07b1-release-replay/1", step: "init", database, migrations: m, seal: seal.status, foundationsSha256: subject, calendar: cal, approverKeySha256: keys.pin };
  report(one(a, "--out"), doc);
  return { ok: true, database, foundationsSha256: subject };
}

const rehearsalEnv = (migrator: string, keys: Keys): NodeJS.ProcessEnv => ({ ...process.env, TEKA_ENV: "test", [EXERCISE_ENV]: EXERCISE_VALUE, TEKA_V2_FOUNDATION: "fixture", DATABASE_MIGRATOR_URL: migrator, [APPROVER_KEY_ENV]: keys.pin });

async function publish(argv: readonly string[]) {
  const a = args(argv, ["--db", "--keys", "--store", "--package", "--expect", "--out", "--audio-gate", "--audio-state"]);
  const { admin, passwords } = env();
  const database = ownDb(one(a, "--db", false));
  const expect = one(a, "--expect", false);
  if (expect !== "new" && expect !== "unchanged") throw new Refused("usage");
  const keys = loadKeys(one(a, "--keys"));
  const dir = one(a, "--package");
  const store = one(a, "--store");
  const migrator = roleUrl(admin, MIGRATOR_ROLE, passwords.migrator, database);
  const subject = packageDigest(readFoundationsPackage());
  const rm = JSON.parse(readFileSync(path.join(dir, RELEASE_MANIFEST_FILE), "utf8")) as { inputs?: { foundationsSha256?: string; monthName?: string; contentCommit?: string } };
  if (rm.inputs?.foundationsSha256 !== subject) throw new Refused("foundations_differ_from_package");
  const pkg = await loadPackage(dir);
  const audio = verifyAudioBinding(pkg, { gate: one(a, "--audio-gate"), state: one(a, "--audio-state") });
  const approval = signedApproval(keys, database, { action: "publish", subjectSha256: pkg.packageSha256, mediaManifestSha256: pkg.mediaManifestSha256, actorUserId: randomUUID(), audioGateSha256: audio.gateSha256 });
  const results = await withRehearsal(rehearsalEnv(migrator, keys), (c) => publishPackage(c, pkg, approval, store, audio));
  const count = (s: string) => results.filter((r) => r.status === s).length;
  const facts = { month: rm.inputs?.monthName, contentCommit: rm.inputs?.contentCommit, packageSha256: pkg.packageSha256, mediaManifestSha256: pkg.mediaManifestSha256, editions: results.length, published: count("published"), unchanged: count("unchanged"), expect };
  const ok = expect === "new" ? facts.published === facts.editions : facts.published === 0 && facts.unchanged === facts.editions;
  report(one(a, "--out"), { tool: "teka-v2-p07b1-release-replay/1", step: "publish", database, ok, ...facts });
  if (!ok) throw new Refused(expect === "new" ? "publish_not_all_new" : "republish_not_unchanged", facts);
  return { ok: true, ...facts };
}

const EDITION_SQL = `
  select e.lesson_key, e.version_no, e.grade_code, e.assignment_date::text as date, e.slot, e.content, e.content_sha256, e.content_origin,
    exists (select 1 from teka_v2_pilot.edition_event x where x.edition_id = e.id and x.kind = 'published') as published,
    exists (select 1 from teka_v2_pilot.visible_edition v where v.edition_id = e.id) as visible,
    exists (select 1 from teka_v2_pilot.edition_event x where x.supersedes_edition_id = e.id) as superseded,
    exists (select 1 from teka_v2_pilot.edition_event x where x.edition_id = e.id and x.kind = 'withdrawn') as withdrawn,
    (select a.media_manifest_sha256 from teka_v2_release.edition_approval a where a.edition_id = e.id) as approved_manifest,
    e.id::text as id
  from teka_v2_pilot.lesson_edition e
  order by e.assignment_date, e.grade_code, e.slot, e.lesson_key, e.version_no`;

type Raw = { lesson_key: string; version_no: number; grade_code: string; date: string; slot: number; content: unknown; content_sha256: string; content_origin: string; published: boolean; visible: boolean; superseded: boolean; withdrawn: boolean; approved_manifest: string | null; id: string };

async function readRows(db: string): Promise<Raw[]> {
  const { admin } = env();
  return withClient(dbUrl(admin, readableDb(db)), async (c) => (await c.query<Raw>(EDITION_SQL)).rows, true);
}
const toRow = (r: Raw, manifest: string | null): EditionRow => ({
  lessonKey: r.lesson_key,
  versionNo: r.version_no,
  grade: r.grade_code,
  date: r.date,
  slot: r.slot,
  content: r.content,
  dbContentSha256: r.content_sha256,
  contentOrigin: r.content_origin,
  published: r.published,
  visible: r.visible,
  superseded: r.superseded,
  withdrawn: r.withdrawn,
  manifestSha256: manifest,
});

async function ledgerCmd(argv: readonly string[]) {
  const a = args(argv, ["--db", "--out"]);
  const rows = (await readRows(one(a, "--db", false))).map((r) => toRow(r, r.approved_manifest));
  const pins = ledgerFromRows(rows);
  const text = ledgerText(pins);
  writeFileSync(one(a, "--out"), text, { flag: "wx", mode: 0o644 });
  return { ok: true, pins: pins.length, ledgerSha256: sha256(text), basis: "database: published canonical editions" };
}

async function ledgerCheck(argv: readonly string[]) {
  const a = args(argv, ["--db", "--ledger"]);
  const file = parseLedger(readFileSync(one(a, "--ledger"), "utf8"));
  const db = ledgerFromRows((await readRows(one(a, "--db", false))).map((r) => toRow(r, r.approved_manifest)));
  const diff = ledgerDiff(file, db);
  if (diff.length > 0) throw new Refused("ledger_diverges", { differences: diff.length, first: diff.slice(0, 8) });
  return { ok: true, pins: file.length };
}

function packageFacts(dir: string): PackageFacts {
  const rm = JSON.parse(readFileSync(path.join(dir, RELEASE_MANIFEST_FILE), "utf8")) as {
    inputs: { contentCommit: string; monthName: string; builder?: { commit: string; dirty: boolean } };
    package: { packageSha256: string; mediaManifestSha256: string; lessons: { lessonKey: string; versionNo: number; contentPin: string }[] };
  };
  return {
    packageSha256: rm.package.packageSha256,
    mediaManifestSha256: rm.package.mediaManifestSha256,
    contentCommit: rm.inputs.contentCommit,
    builderCommit: rm.inputs.builder?.commit ?? null,
    builderDirty: rm.inputs.builder?.dirty ?? null,
    monthName: rm.inputs.monthName,
    lessons: rm.package.lessons.map((l) => ({ lessonKey: l.lessonKey, versionNo: l.versionNo, contentPin: l.contentPin })),
  };
}

async function inventory(argv: readonly string[]) {
  const a = args(argv, ["--db", "--out", "--package", "--release-root", "--fixture-root", "--manifests"]);
  const db = one(a, "--db", false);
  const raw = await readRows(db);
  let manifests: (string | null)[];
  let mode: string;
  if (a["--fixture-root"]) {
    mode = "fixture";
    const root = one(a, "--fixture-root");
    const list = one(a, "--manifests", false).split(",");
    if (!list.every((d) => /^[0-9a-f]{64}$/.test(d))) throw new Refused("usage");
    const indexes = await Promise.all(list.map((d) => indexOfManifest(path.join(root, d, "manifest.json"))));
    const rep = await checkEditionMedia(
      raw.map((r) => ({ id: r.id, lessonKey: r.lesson_key, versionNo: r.version_no, grade: r.grade_code, date: r.date, content: r.content, state: "any", attempts: 0 })),
      { mode: "fixture", indexes },
    );
    manifests = rep.results.map((x) => (x.manifest === null || x.issues.length > 0 ? null : list[x.manifest]!));
  } else {
    mode = "canonical";
    one(a, "--release-root");
    manifests = raw.map((r) => r.approved_manifest);
  }
  const packages = (a["--package"] ?? []).map((d) => {
    if (!path.isAbsolute(d)) throw new Refused("usage");
    return packageFacts(d);
  });
  const inv = buildInventory(
    raw.map((r, i) => toRow(r, manifests[i]!)),
    packages,
  );
  const months = [...new Set(inv.rows.map((r) => r.month))].sort().map((m) => {
    const rows = inv.rows.filter((r) => r.month === m);
    return { month: m, editions: rows.length, visible: rows.filter((r) => r.status === "visible").length, superseded: rows.filter((r) => r.status === "superseded").length };
  });
  const doc = { schema: INVENTORY_SCHEMA, database: db, mode, packages: packages.map((p) => ({ monthName: p.monthName, packageSha256: p.packageSha256, contentCommit: p.contentCommit, builderCommit: p.builderCommit, builderDirty: p.builderDirty })), months, issues: inv.issues, rows: inv.rows };
  const out = one(a, "--out");
  writeFileSync(out, inventoryText(doc), { flag: "wx", mode: 0o644 });
  writeFileSync(`${out}.tsv`, inventoryTsv(inv.rows), { flag: "wx", mode: 0o644 });
  if (inv.issues.length > 0) throw new Refused("inventory_inconsistent", { issues: inv.issues.length, first: inv.issues.slice(0, 8) });
  return { ok: true, mode, editions: inv.rows.length, months };
}

function reconcileCmd(argv: readonly string[]) {
  const a = args(argv, ["--a", "--b", "--out"]);
  const read = (f: string) => (JSON.parse(readFileSync(f, "utf8")) as { schema: string; rows: InventoryRow[] }).rows;
  const r = reconcile(read(one(a, "--a")), read(one(a, "--b")));
  const out = one(a, "--out");
  writeFileSync(out, inventoryText({ schema: RECONCILE_SCHEMA, a: path.basename(one(a, "--a")), b: path.basename(one(a, "--b")), ...r }), { flag: "wx", mode: 0o644 });
  writeFileSync(`${out}.tsv`, inventoryTsv(r.reconciledA), { flag: "wx", mode: 0o644 });
  return { ok: true, ...r.summary, different: r.routes.filter((x) => x.verdict !== "same_visible_content").map((x) => x.route) };
}

async function drop(argv: readonly string[]) {
  const a = args(argv, ["--db"]);
  const { admin } = env();
  const db = ownDb(one(a, "--db", false));
  await dropDisposableDatabase(admin, db);
  return { ok: true, dropped: db };
}

async function main(argv: readonly string[]) {
  const [cmd, ...rest] = argv;
  const run = { init, publish, ledger: ledgerCmd, "ledger-check": ledgerCheck, inventory, reconcile: reconcileCmd, drop }[cmd ?? ""];
  if (!run) throw new Refused("usage");
  return run(rest);
}

main(process.argv.slice(2))
  .then((r) => {
    console.info(JSON.stringify(r));
    process.exit(0);
  })
  .catch((e: unknown) => {
    const code = e instanceof Refused ? e.code : e instanceof ReleaseRefused ? `release:${e.code}${e.detail ? `:${e.detail}` : ""}` : (e as { name?: string })?.name === "LocalGuardError" ? "local_guard" : "unexpected_error";
    if (code === "unexpected_error") console.error(String((e as { code?: string })?.code ?? (e as Error)?.name ?? ""));
    console.error(JSON.stringify({ ok: false, code, ...(e instanceof Refused ? e.detail : {}) }));
    process.exit(code === "unexpected_error" || code === "usage" ? 2 : 1);
  });
