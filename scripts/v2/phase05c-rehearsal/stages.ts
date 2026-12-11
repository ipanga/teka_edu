/**
 * Phase 05-C WORK ORDER B: in-process stages of the isolated rehearsal (docs/v2-phase05c/ROLLBACK-REHEARSAL.md).
 * Run ONLY by run.sh, inside a disposable tools container on the Docker network teka-p05c-net, against the PostgreSQL 17
 * container teka-p05c-pg (host alias `db`, TLS only). It reuses the repository's guards unchanged:
 *   assertLocalAdminUrl / assertLocalDatabaseUrl / assertDisposableDatabaseName (local-guards), ensureRoles / ensureDatabase,
 *   runMigrations (drizzle migrator), sealDatabasePurpose, readTargetFacts + targetIssues (production-db), and the
 *   release-lib operator functions through withRehearsal (assertExercise + purpose canonical_rehearsal + role checks).
 * Nothing here relaxes a production check: the production path (withProduction, PRODUCTION_DATABASE, the canonical_production
 * purpose, the production approval envelope) is never called and its constants are only READ, to report how far the rig is
 * from them. The rig target is a strictly disposable database name; a production URL cannot pass assertExercise.
 *
 * Usage (inside the tools container; cwd = repository root, mounted read-only):
 *   tsx scripts/v2/phase05c-rehearsal/stages.ts <command> [args]
 * Output: one JSON line per command on stdout; failures print only a code (never a URL, password or driver message).
 */
import { createHash, createPrivateKey, createPublicKey, randomUUID, sign as edSign, generateKeyPairSync } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { importCurriculum } from "../../curriculum/import-lib";
import { MIGRATIONS_FOLDER, runMigrations } from "../../db/migrate-lib";
import { readTargetFacts, targetIssues } from "../../db/production/production-db";
import { ensureDatabase, ensureRoles, MIGRATOR_ROLE, roleUrl } from "../../db/roles";
import { sealDatabasePurpose } from "../../operator/seal-purpose-lib";
import { assertDisposableDatabaseName, assertLocalAdminUrl, assertLocalDatabaseUrl } from "../../../src/server/config/local-guards";
import { PRODUCTION_DATABASE } from "../../../src/server/config/production";
import { importV2Package, packageDigest, readFoundationsPackage } from "../../../src/server/v2/application/importer";
import { PILOT_AUDIO_TEXT_FIELD, PILOT_MEDIA_RELEASE_ELIGIBILITY, PILOT_MEDIA_RELEASE_SCHEMA } from "../../../src/server/v2/pilot/media";
import { calendarDayOn, expandCalendar } from "../../../src/server/v2/planning/calendar";
import { civilDateInTimeZone } from "../../../src/shared/contracts/v2/calendar";
import { mediaRefKey } from "../../../src/shared/contracts/v2/media";
import { pilotLesson, pilotMediaUses } from "../../../src/shared/contracts/v2/pilot";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID } from "../../../src/shared/contracts/v2/pilot-transport";
import {
  APPROVAL_SCHEMA,
  APPROVER_KEY_ENV,
  digestOf,
  inviteHousehold,
  loadPackage,
  PACKAGE_SCHEMA,
  parseInvitation,
  publishCalendarRelease,
  publishPackage,
  ReleaseRefused,
  revokeHousehold,
  setSwitches,
  switchesFor,
  verifyApproval,
  verifyAudioBinding,
  verifyManifestStore,
  withRehearsal,
} from "../release-lib";

const productionDatabase: string = PRODUCTION_DATABASE.database;
export const RIG = "teka-p05c";
export const RIG_DATABASE = "teka_e2e_p05c_rehearsal";
export const RIG_HOST = "db";
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const out = (v: unknown) => console.info(JSON.stringify(v));

class RigRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** Every command starts here: only the named rig, only host `db`, only the rig database, only a test environment. */
export function assertRig(env: NodeJS.ProcessEnv): { admin: string; migrator: string; app: string } {
  if (env.P05C_RIG !== RIG) throw new RigRefused("rig_not_named");
  if (env.TEKA_ENV !== "test" || env.NODE_ENV === "production") throw new RigRefused("rig_environment");
  if (env.PGSSLMODE !== "require" || !env.NODE_EXTRA_CA_CERTS) throw new RigRefused("rig_tls_not_configured");
  const admin = env.P05C_ADMIN_URL ?? "";
  const mig = env.DATABASE_MIGRATOR_URL ?? "";
  const app = env.P05C_APP_URL ?? "";
  if (assertLocalAdminUrl(admin).host !== RIG_HOST) throw new RigRefused("rig_host");
  for (const u of [mig, app]) {
    const t = assertLocalDatabaseUrl(u);
    assertDisposableDatabaseName(t.database);
    if (t.host !== RIG_HOST || t.database !== RIG_DATABASE) throw new RigRefused("rig_target");
  }
  return { admin, migrator: mig, app };
}

/** Migrations up to and including `tag`, from a temporary copy with a truncated journal (the repository folder is untouched). */
function folderUpTo(tag: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "p05c-mig-"));
  cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
  const jp = path.join(dir, "meta", "_journal.json");
  const j = JSON.parse(readFileSync(jp, "utf8")) as { entries: { tag: string }[] };
  const at = j.entries.findIndex((e) => e.tag === tag);
  if (at < 0) throw new RigRefused("migration_tag_unknown");
  j.entries = j.entries.slice(0, at + 1);
  writeFileSync(jp, JSON.stringify(j));
  return dir;
}

const JOURNAL_RELATION = "drizzle.__drizzle_migrations";

type JournalRow = { hash: string; createdAt: number };
/** The applied journal in application order, plus the repository's expected entries (tag, when, sha256 of the SQL file) in order. */
async function journalCapture(c: pg.Client): Promise<{ applied: JournalRow[]; repository: { tag: string; when: number; sha256: string }[] }> {
  const rows = await c.query<{ hash: string; created_at: string }>("select hash, created_at::text as created_at from drizzle.__drizzle_migrations order by id");
  const j = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  return {
    applied: rows.rows.map((r) => ({ hash: r.hash, createdAt: Number(r.created_at) })),
    repository: j.entries.map((e) => ({ tag: e.tag, when: e.when, sha256: sha(readFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), "utf8")) })),
  };
}

/** Per-relation row count and an order-independent digest, for every user table outside the system schemas. Read as the admin role. */
async function fingerprint(c: pg.Client): Promise<Record<string, { rows: number; md5: string }>> {
  const rels = await c.query<{ s: string; t: string }>(
    "select schemaname as s, tablename as t from pg_catalog.pg_tables where schemaname !~ '^pg_' and schemaname <> 'information_schema' order by 1, 2",
  );
  const result: Record<string, { rows: number; md5: string }> = {};
  for (const { s, t } of rels.rows) {
    // The migration journal is validated separately (journal command + evidence.py journal-append); every other relation stays strict.
    if (`${s}.${t}` === JOURNAL_RELATION) continue;
    const q = `${c.escapeIdentifier(s)}.${c.escapeIdentifier(t)}`;
    const r = await c.query<{ n: string; h: string }>(`select count(*)::text as n, coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '') as h from ${q} x`);
    result[`${s}.${t}`] = { rows: Number(r.rows[0]!.n), md5: r.rows[0]!.h };
  }
  return result;
}

const connect = async (url: string): Promise<pg.Client> => {
  const c = new pg.Client({ connectionString: url, application_name: "teka-p05c-rehearsal" });
  await c.connect();
  return c;
};
const withClient = async <T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> => {
  const c = await connect(url);
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
};

/** Deviations from the production target that this rig has BY CONSTRUCTION (name, address). Anything else is a real finding. */
const EXPECTED_RIG_DEVIATIONS = new Set(["connected database is not the dedicated production database", "server address is not the pinned private endpoint"]);

/* ------------------------------------------------------------------ release materials (synthetic, rig-local) */

type Keys = { dir: string };
function makeKeys(dir: string): { keySha256: string } {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(path.join(dir, "approver.key"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(path.join(dir, "approver.pem"), publicKey.export({ type: "spki", format: "pem" }));
  return { keySha256: sha(publicKey.export({ type: "spki", format: "der" })) };
}

function writeApproval(keys: Keys, name: string, fields: Record<string, unknown>): { approval: string; signature: string; key: string } {
  const now = Date.now();
  const body = JSON.stringify({
    schema: APPROVAL_SCHEMA,
    purpose: "canonical_rehearsal",
    databaseName: RIG_DATABASE,
    approvedBy: "p05c rehearsal approver (synthetic)",
    approvalReference: `p05c-${name}`,
    approvedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
    actorUserId: null,
    attestsNoFictionalContent: false,
    acknowledgesProvisionalCurriculum: false,
    mediaManifestSha256: null,
    ...fields,
  });
  const files = { approval: path.join(keys.dir, `${name}.json`), signature: path.join(keys.dir, `${name}.sig`), key: path.join(keys.dir, "approver.pem") };
  writeFileSync(files.approval, body);
  writeFileSync(files.signature, edSign(null, Buffer.from(body), createPrivateKey(readFileSync(path.join(keys.dir, "approver.key")))).toString("base64"));
  return files;
}

/**
 * A synthetic canonical package built from the repository's packaged PS lesson. Media bytes are the ASCII text
 * "<mediaId>@<version>" (a version bump yields NEW digests, so variant B coexists with A and supersedes it). It carries no machine
 * fiction marker (loadPackage would refuse one); the approver attestation is the only attestation, and it is synthetic.
 */
function makePackage(root: string, variant: "A" | "B", sourceReleaseId: string): { dir: string; manifestSha256: string } {
  const bump = variant === "A" ? 0 : 1;
  const raw = JSON.parse(readFileSync(path.join(process.cwd(), "content/v2/pilot/ps-les-mots-du-jardin.json"), "utf8")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && typeof o.version === "number" && !("sha256" in o)) {
      const version: number = o.version + bump;
      o.version = version;
      o.sha256 = sha(`${o.mediaId}@${String(version)}`);
    }
    return o;
  };
  const lesson = pilotLesson.parse(pin(raw.lesson));
  const activities = new Map(lesson.activities.map((a) => [a.key, a] as const));
  const assets = new Map<string, Record<string, unknown>>();
  const files: [string, Buffer][] = [];
  for (const u of pilotMediaUses(lesson)) {
    const key = mediaRefKey(u.ref);
    if (assets.has(key)) continue;
    const bytes = Buffer.from(`${u.ref.mediaId}@${String(u.ref.version)}`);
    const common = { mediaId: u.ref.mediaId, version: u.ref.version, sha256: u.ref.sha256, bytes: bytes.length, releaseEligibility: PILOT_MEDIA_RELEASE_ELIGIBILITY };
    if (u.kind === "illustration") assets.set(key, { ...common, kind: "illustration", mime: "image/png", altFr: "Illustration synthétique du jardin", widthPx: 256, heightPx: 256 });
    else {
      const field = Object.hasOwn(PILOT_AUDIO_TEXT_FIELD, u.role) ? PILOT_AUDIO_TEXT_FIELD[u.role as keyof typeof PILOT_AUDIO_TEXT_FIELD] : null;
      const text = field ? activities.get(u.activityKey)?.[field] : undefined;
      assets.set(key, { ...common, kind: "audio", mime: "audio/mpeg", transcriptFr: typeof text === "string" ? text : "Transcription synthétique", durationMs: 1200 });
    }
    files.push([`${u.ref.sha256}.${u.kind === "illustration" ? "png" : "mp3"}`, bytes]);
  }
  const manifest = JSON.stringify({ schema: PILOT_MEDIA_RELEASE_SCHEMA, assets: [...assets.values()] });
  const manifestSha256 = sha(manifest);
  // The package directory (editable, build side) and the immutable store entry <store>/<manifest sha>/ are written separately by run.sh.
  const dir = path.join(root, `package-${variant}`);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of files) writeFileSync(path.join(dir, name), bytes);
  writeFileSync(path.join(dir, "manifest.json"), manifest);
  const [earlier, later] = rehearsalDays();
  const edition = (key: string, date: string, supersedes: { lessonKey: string; versionNo: number } | null) => ({
    lessonKey: key,
    versionNo: variant === "A" ? 1 : 2,
    grade: "PS",
    date,
    slot: 1,
    supersedes,
    resumePolicy: supersedes ? "resume_allowed" : null,
    contentPin: digestOf(lesson),
    content: lesson,
  });
  const editions =
    variant === "A"
      ? [edition("p05c-ps-hier", earlier, null), edition("p05c-ps-aujourdhui", later, null)]
      : [edition("p05c-ps-aujourdhui", later, { lessonKey: "p05c-ps-aujourdhui", versionNo: 1 })];
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ schema: PACKAGE_SCHEMA, contentOrigin: "canonical", sourceReleaseId, calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, editions }));
  return { dir, manifestSha256 };
}

/**
 * The two dated editions of A and B, taken from the exact approved foundations calendar through the same expansion the
 * publisher uses (no bypass): the two latest ELIGIBLE school days on or before the Kinshasa civil date. Outside the academic
 * year, or with fewer than two eligible days behind us, the fixed fixture days below are used (each re-checked as eligible).
 * A and B are built in the same run, so they get the same dates; the choice is logged to stderr.
 */
const FIXTURE_DAYS: [string, string] = ["2026-09-02", "2026-09-03"];
function rehearsalDays(): [string, string] {
  const config = readFoundationsPackage().calendar?.config;
  if (!config) throw new RigRefused("calendar_missing");
  const cal = expandCalendar(config);
  const today = civilDateInTimeZone(Date.now(), "Africa/Kinshasa");
  const past = cal.days.filter((d) => d.eligible && d.date <= today).map((d) => d.date);
  const inYear = today >= config.range.start && today <= config.range.end;
  let picked: [string, string] = FIXTURE_DAYS;
  let source = "fixture";
  if (inYear && past.length >= 2) {
    picked = [past[past.length - 2]!, past[past.length - 1]!];
    source = "calendar";
  }
  for (const d of picked) if (calendarDayOn(cal, d)?.eligible !== true) throw new RigRefused("rehearsal_day_ineligible");
  console.error(JSON.stringify({ rehearsalDays: picked, source, civilToday: today }));
  return picked;
}

/* ------------------------------------------------------------------ commands */

async function main(argv: string[]): Promise<void> {
  const [cmd = "", ...args] = argv;
  const urls = assertRig(process.env);

  switch (cmd) {
    case "init-db": {
      const pw = { migrator: process.env.TEKA_DB_MIGRATOR_PASSWORD ?? "", app: process.env.TEKA_DB_APP_PASSWORD ?? "" };
      await ensureRoles(urls.admin, pw);
      // The production provisioning bounds (deploy/ovh/db): teka_app 1..20, teka_migrator 1..5 connections.
      await withClient(urls.admin, async (c) => {
        await c.query(`ALTER ROLE ${MIGRATOR_ROLE} CONNECTION LIMIT 5`);
        await c.query("ALTER ROLE teka_app CONNECTION LIMIT 20");
      });
      const r = await ensureDatabase(urls.admin, RIG_DATABASE);
      return out({ cmd, created: r.created });
    }
    case "migrate": {
      const target = args[0];
      if (!target) throw new RigRefused("usage");
      const folder = target === "all" ? MIGRATIONS_FOLDER : folderUpTo(target);
      const m = await runMigrations(urls.migrator, folder);
      return out({ cmd, target, ...m });
    }
    case "curriculum-seal": {
      await importCurriculum(urls.migrator);
      const s = await sealDatabasePurpose({ migratorUrl: urls.migrator, purpose: "canonical_rehearsal", execute: true });
      return out({ cmd, seal: s.status, class: s.currentClass });
    }
    case "fingerprint": {
      const file = args[0];
      if (!file) throw new RigRefused("usage");
      const url = roleUrl(urls.admin, new URL(urls.admin).username, decodeURIComponent(new URL(urls.admin).password), args[1] ?? RIG_DATABASE);
      const fp = await withClient(url, fingerprint);
      writeFileSync(file, JSON.stringify(fp, null, 1));
      return out({ cmd, relations: Object.keys(fp).length, rows: Object.values(fp).reduce((n, x) => n + x.rows, 0) });
    }
    case "journal": {
      const file = requireArg(args[0]);
      const url = roleUrl(urls.admin, new URL(urls.admin).username, decodeURIComponent(new URL(urls.admin).password), args[1] ?? RIG_DATABASE);
      const j = await withClient(url, journalCapture);
      writeFileSync(file, JSON.stringify(j, null, 1));
      return out({ cmd, applied: j.applied.length, repository: j.repository.length });
    }
    case "facts": {
      // TLS, identity and least privilege, as teka_migrator then teka_app, over the pinned-CA TLS connection.
      const m = await withClient(urls.migrator, async (c) => {
        const f = await readTargetFacts(c);
        // The repository's own expectation: no extra schema before the V2 migrations ("v1"), exactly a reviewed V2 set after (post-0026, or post-0030 with teka_superadmin).
        const issues = targetIssues(f, null, args[0] === "v1" ? "v1" : "v2-final");
        const unexpected = issues.filter((i) => !EXPECTED_RIG_DEVIATIONS.has(i));
        return { tls: f.ssl, tlsVersion: f.tlsVersion, serverVersionNum: f.serverVersionNum, owner: f.databaseOwner, publicConnect: f.publicConnect, extraSchemas: f.extraSchemas, roles: f.roles.map((r) => r.name), rigDeviationsExpected: issues.length - unexpected.length, productionTargetIssuesUnexpected: unexpected };
      });
      const app = await withClient(urls.app, async (c) => {
        const who = await c.query<{ su: boolean; bypass: boolean; ssl: boolean; v: string | null }>(
          `select r.rolsuper as su, r.rolbypassrls as bypass, s.ssl, s.version as v from pg_catalog.pg_roles r, pg_catalog.pg_stat_ssl s where r.rolname = current_user and s.pid = pg_catalog.pg_backend_pid()`,
        );
        const denied: Record<string, boolean> = {};
        for (const [name, sql] of [
          ["create_table", "create table public.p05c_probe (x int)"],
          ["create_schema", "create schema p05c_probe"],
          ["create_role", "create role p05c_probe_role"],
          ["drop_migrations", "drop table drizzle.__drizzle_migrations"],
        ] as const) {
          await c.query("begin");
          try {
            await c.query(sql);
            denied[name] = false;
          } catch {
            denied[name] = true;
          }
          await c.query("rollback");
        }
        const w = await c.query<{ n: number }>("select count(*)::int as n from pg_catalog.pg_class k join pg_catalog.pg_namespace n on n.oid = k.relnamespace where n.nspname = 'teka_v2_release' and k.relkind = 'r' and (pg_catalog.has_any_column_privilege(current_user, k.oid, 'INSERT') or pg_catalog.has_any_column_privilege(current_user, k.oid, 'UPDATE') or pg_catalog.has_table_privilege(current_user, k.oid, 'DELETE'))");
        return { superuser: who.rows[0]!.su, bypassrls: who.rows[0]!.bypass, tls: who.rows[0]!.ssl, tlsVersion: who.rows[0]!.v, denied, releaseTablesWritable: w.rows[0]!.n };
      });
      const ok = m.tls && m.tlsVersion === "TLSv1.3" && m.serverVersionNum >= 170000 && m.serverVersionNum < 180000 && m.publicConnect === false && m.owner === "teka_migrator" && m.productionTargetIssuesUnexpected.length === 0 && app.tls && !app.superuser && !app.bypassrls && Object.values(app.denied).every(Boolean) && app.releaseTablesWritable === 0;
      return out({ cmd, label: args[0] ?? "", ok, migrator: m, app, productionDatabaseNameNotUsed: productionDatabase !== RIG_DATABASE });
    }
    case "make-keys": {
      return out({ cmd, ...makeKeys(requireArg(args[0])) });
    }
    case "make-package": {
      const [root, variant] = args;
      if (!root || (variant !== "A" && variant !== "B")) throw new RigRefused("usage");
      const f = readFoundationsPackage();
      const p = makePackage(root, variant, f.release.releaseId);
      return out({ cmd, variant, dir: p.dir, manifestSha256: p.manifestSha256 });
    }
    case "verify-store": {
      const [store, ...digests] = args;
      if (!store || digests.length === 0) throw new RigRefused("usage");
      await verifyManifestStore(store, digests);
      return out({ cmd, manifests: digests.length, ok: true });
    }
    case "release": {
      return release(args);
    }
    case "history": {
      // Historical editions and their approvals survive supersession, revocation and switching off (read-only SQL).
      const r = await withClient(urls.migrator, async (c) => {
        const q = async (sql: string) => (await c.query<Record<string, string | number | boolean>>(sql)).rows[0]!;
        return {
          editions: await q("select count(*)::int as n from teka_v2_pilot.lesson_edition"),
          published: await q("select count(*)::int as n from teka_v2_pilot.edition_event where kind = 'published'"),
          approvals: await q("select count(*)::int as n, count(distinct media_manifest_sha256)::int as manifests from teka_v2_release.edition_approval"),
          visible: await q("select count(*)::int as n from teka_v2_pilot.visible_edition"),
          supersededStillStored: await q("select count(*)::int as n from teka_v2_pilot.lesson_edition e where exists (select 1 from teka_v2_pilot.edition_event x where x.supersedes_edition_id = e.id)"),
          households: await q("select count(*)::int as n, count(*) filter (where revoked_at is not null)::int as revoked from teka_v2_release.pilot_household"),
        };
      });
      return out({ cmd, history: r });
    }
    case "toggles": {
      type FoundationToggles = { published_read: boolean; family_enrollment_write: boolean };
      type ReleaseToggles = { family_read: boolean; family_progress: boolean };
      const r: Partial<FoundationToggles & ReleaseToggles> = await withClient(urls.migrator, async (c) => {
        const a = await c.query<FoundationToggles>("select published_read, family_enrollment_write from teka_v2.runtime_toggle where id = 1");
        const b = await c.query<ReleaseToggles>("select family_read, family_progress from teka_v2_release.runtime_toggle where id = 1");
        return { ...a.rows[0], ...b.rows[0] };
      });
      return out({ cmd, toggles: r });
    }
    default:
      throw new RigRefused("usage");
  }
}

const requireArg = (v: string | undefined): string => {
  if (!v) throw new RigRefused("usage");
  return v;
};

/** release <calendar|publish|invite|revoke|switches> ...: the operator functions, with a REAL signed approval each time. */
async function release(args: string[]): Promise<void> {
  const [op, ...rest] = args;
  const env: NodeJS.ProcessEnv = { ...process.env, TEKA_V2_RELEASE_EXERCISE: "local_rehearsal_only", TEKA_V2_FOUNDATION: "fixture" };
  const keysDir = requireArg(process.env.P05C_KEYS_DIR);
  const keys: Keys = { dir: keysDir };
  const pinned = sha(createPublicKey(readFileSync(path.join(keysDir, "approver.pem"))).export({ type: "spki", format: "der" }));
  env[APPROVER_KEY_ENV] = pinned;
  const operator = "p05c-rehearsal-operator";
  const verified = (action: "calendar" | "publish" | "invite" | "activate", subject: string, manifest: string | null, extra: Record<string, unknown>, name: string) =>
    verifyApproval(writeApproval(keys, name, { action, subjectSha256: subject, mediaManifestSha256: manifest, operator, ...extra }), { action, subjectSha256: subject, mediaManifestSha256: manifest, operator, databaseName: RIG_DATABASE, audioGateSha256: (extra.audioGateSha256 as string | undefined) ?? null }, pinned);

  switch (op) {
    case "calendar": {
      const pkg = readFoundationsPackage();
      const subject = packageDigest(pkg);
      verified("calendar", subject, null, { acknowledgesProvisionalCurriculum: true }, "calendar");
      await withRehearsal(env, () => Promise.resolve());
      // The importer keeps its own gate (test/ci, TEKA_V2_FOUNDATION=fixture, disposable name) and commits a DRAFT.
      Object.assign(process.env, { TEKA_V2_FOUNDATION: "fixture" });
      const imported = await importV2Package(requireArg(env.DATABASE_MIGRATOR_URL), pkg);
      const status = await withRehearsal(env, (c) => publishCalendarRelease(c, imported.releaseId, subject));
      return out({ cmd: "release", op, releaseId: imported.releaseId, imported: imported.status, publication: status });
    }
    case "publish": {
      // TD-72 (09-A.2): <gate.json> <acceptance-state.json> are required; the package must pass verifyAudioBinding.
      const [dir, store, gate, state] = [requireArg(rest[0]), requireArg(rest[1]), requireArg(rest[2]), requireArg(rest[3])];
      const pkg = await loadPackage(dir);
      const audio = verifyAudioBinding(pkg, { gate, state });
      const a = verified("publish", pkg.packageSha256, pkg.mediaManifestSha256, { actorUserId: randomUUID(), attestsNoFictionalContent: true, audioGateSha256: audio.gateSha256 }, `publish-${pkg.mediaManifestSha256.slice(0, 8)}`);
      const results = await withRehearsal(env, (c) => publishPackage(c, pkg, a, store, audio));
      return out({ cmd: "release", op, manifestSha256: pkg.mediaManifestSha256, editions: results.map((r) => ({ lessonKey: r.lessonKey, versionNo: r.versionNo, status: r.status })) });
    }
    case "invite":
    case "revoke": {
      const i = parseInvitation(requireArg(rest[0]), "Africa/Kinshasa");
      if (op === "revoke") return out({ cmd: "release", op, status: await withRehearsal(env, (c) => revokeHousehold(c, i.householdId)) });
      verified("invite", digestOf({ action: "invite", ...i }), null, {}, `invite-${i.householdId.slice(-4)}`);
      return out({ cmd: "release", op, status: await withRehearsal(env, (c) => inviteHousehold(c, i)) });
    }
    case "switches": {
      const state = rest[0];
      if (state !== "on" && state !== "read-only" && state !== "off") throw new RigRefused("usage");
      const s = switchesFor(state);
      // As the CLI: closing needs no approval (the off switch must always be available); opening needs a signed one.
      if (state !== "off") verified("activate", digestOf({ action: "activate", ...s }), null, {}, `activate-${state}`);
      await withRehearsal(env, (c) => setSwitches(c, s));
      return out({ cmd: "release", op, state, switches: s });
    }
    default:
      throw new RigRefused("usage");
  }
}

main(process.argv.slice(2)).catch((e: unknown) => {
  // Codes only: never a URL, password, driver message or stack.
  const code = e instanceof RigRefused ? e.code : e instanceof ReleaseRefused ? `release:${e.code}${e.detail ? `:${e.detail}` : ""}` : (e as { name?: string })?.name === "LocalGuardError" ? "local_guard" : "unexpected_error";
  console.error(JSON.stringify({ failed: true, code }));
  process.exit(2);
});
