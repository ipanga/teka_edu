/**
 * TEKA-V2-P07A media history check (LOCAL, READ-ONLY; docs/v2-phase07a/MEDIA-HISTORY.md § Verification command).
 *
 * Lists EVERY edition that was ever published on a local disposable database (current, superseded or withdrawn) with
 * its learner-row count, and proves, with the app's own resolver, that its pinned media resolve in the media store a
 * server would serve, and that every pinned file is present with its SHA-256. Run it BEFORE pointing a server at a new
 * media root or store, and after any correction.
 *
 *   TEKA_MEDIA_CHECK_DATABASE_URL=postgres://…@127.0.0.1:45530/teka_test_… \
 *   tsx scripts/v2/media-history-check.ts --fixture-root <abs dir> [--manifests <sha>,<sha>…] --out <abs new .json>
 *   tsx scripts/v2/media-history-check.ts --release-root <abs dir> --out <abs new .json>
 *
 * --fixture-root alone: the single-root fixture (<dir>/manifest.json). With --manifests: the multi-manifest fixture
 * store (<dir>/<sha>/manifest.json, listing order has no effect), exactly as TEKA_V2_PILOT_MEDIA_ROOT /
 * TEKA_V2_PILOT_MEDIA_MANIFESTS. --release-root: the canonical layout; each edition is checked ONLY against the manifest
 * recorded in its edition_approval (as the app serves it).
 *
 * Guards: the database URL comes from the environment (never argv), must pass the local guards (local host, allowed
 * Teka name) AND name a disposable teka_test_* / teka_e2e_* database; one READ ONLY transaction; the app loaders get a
 * private env with TEKA_ENV=test (never process.env), so the production capability can never be selected. Nothing is
 * written except the new report file (exclusive create, mode 600). The report names editions by date, grade, lesson
 * key and version, never a child, household, path or URL.
 *
 * Exit: 0 every published edition resolves; 1 at least one does not (listed); 2 refused (usage, guard, store).
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { assertDisposableDatabaseName, assertLocalDatabaseUrl } from "../../src/server/config/local-guards";
import { V2_FOUNDATION_FIXTURE, V2_RELEASE_CONFIRM, V2_RELEASE_FLAG } from "../../src/server/v2/feature";
import {
  loadPilotFixtureStore,
  loadPilotMediaIndex,
  PILOT_MEDIA_FIXTURE_MANIFESTS_ENV,
  PILOT_MEDIA_RELEASE_ROOT_ENV,
  PILOT_MEDIA_ROOT_ENV,
  type PilotMediaIndex,
} from "../../src/server/v2/pilot/media";
import { SHA256_RE } from "../../src/shared/contracts/v2/common";
import { checkEditionMedia, type EditionMediaReport, type EditionMediaRow, type ServedStore } from "./media-history";

export class MediaCheckRefusal extends Error {}
const refuse = (m: string): never => {
  throw new MediaCheckRefusal(m);
};

/** The database URL: local, allowed name, disposable. Returns it unchanged. */
export function guardedDatabaseUrl(url: string | undefined): string {
  if (!url) return refuse("database_url_missing");
  try {
    assertDisposableDatabaseName(assertLocalDatabaseUrl(url, "TEKA_MEDIA_CHECK_DATABASE_URL").database);
  } catch {
    return refuse("database_not_local_disposable");
  }
  return url;
}

/**
 * Every edition with at least one 'published' event, oldest first, in ONE read-only transaction. The caller's role
 * must see the rows it is asked about (locally: the fixture superuser of the disposable database; attempts are in the
 * household zone).
 */
export async function loadEditionRows(client: pg.Client): Promise<EditionMediaRow[]> {
  await client.query("begin transaction isolation level repeatable read read only");
  try {
    const hasRelease = (await client.query<{ ok: boolean }>("select to_regclass('teka_v2_release.edition_approval') is not null as ok")).rows[0]?.ok === true;
    const approval = hasRelease
      ? "(select a.media_manifest_sha256 from teka_v2_release.edition_approval a where a.edition_id = e.id and a.content_sha256 = e.content_sha256)"
      : "null::text";
    const r = await client.query<{
      id: string;
      lesson_key: string;
      version_no: number;
      grade_code: string;
      date: string;
      content: unknown;
      digest_ok: boolean;
      visible: boolean;
      last_event: string | null;
      attempts: number;
      approved: string | null;
    }>(`
      select e.id::text as id, e.lesson_key, e.version_no, e.grade_code, e.assignment_date::text as date, e.content,
             (public.teka_jsonb_sha256(e.content) = e.content_sha256) as digest_ok,
             exists (select 1 from teka_v2_pilot.visible_edition v where v.edition_id = e.id) as visible,
             (select x.kind from teka_v2_pilot.edition_event x where x.edition_id = e.id order by x.seq desc limit 1) as last_event,
             (select count(*)::int from teka_v2_pilot.lesson_attempt a where a.edition_id = e.id) as attempts,
             ${approval} as approved
        from teka_v2_pilot.lesson_edition e
       where exists (select 1 from teka_v2_pilot.edition_event x where x.edition_id = e.id and x.kind = 'published')
       order by e.assignment_date, e.grade_code, e.slot, e.version_no`);
    await client.query("commit");
    return r.rows.map((row) => ({
      id: row.id,
      lessonKey: row.lesson_key,
      versionNo: row.version_no,
      grade: row.grade_code,
      date: row.date,
      content: row.content,
      digestOk: row.digest_ok,
      state: row.visible ? "visible" : (row.last_event ?? "unknown"),
      attempts: row.attempts,
      approvedManifest: row.approved,
    }));
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}

const absDir = (v: string | undefined, what: string): string => (v && path.isAbsolute(v) && path.normalize(v) === v ? v : refuse(`${what}_not_absolute`));

/**
 * The served store, loaded by the APP's loaders with a private env (TEKA_ENV=test, the given disposable database URL).
 * Fixture: loadPilotFixtureIndexes (store) or loadPilotMediaIndex (single root). Canonical: loadPilotMediaIndex(env,
 * digest) for every digest the editions' approvals name; an approved digest that does not load is simply absent (its
 * editions then fail with approved_manifest_not_served).
 */
export async function loadServedStore(
  opts: { fixtureRoot?: string; manifests?: readonly string[]; releaseRoot?: string },
  databaseUrl: string,
  approvedDigests: readonly string[] = [],
): Promise<{ store: ServedStore; manifests: string[]; disputedSharedRefs: string[] }> {
  if ((opts.fixtureRoot === undefined) === (opts.releaseRoot === undefined)) return refuse("exactly_one_of_fixture_root_or_release_root");
  if (opts.fixtureRoot !== undefined) {
    const env: Record<string, string> = { TEKA_ENV: "test", TEKA_V2_FOUNDATION: V2_FOUNDATION_FIXTURE, DATABASE_URL: databaseUrl, [PILOT_MEDIA_ROOT_ENV]: absDir(opts.fixtureRoot, "fixture_root") };
    if (opts.manifests && opts.manifests.length > 0) {
      if (!opts.manifests.every((d) => SHA256_RE.test(d))) refuse("manifests_invalid");
      env[PILOT_MEDIA_FIXTURE_MANIFESTS_ENV] = opts.manifests.join(",");
      const loaded = await loadPilotFixtureStore(env);
      if (!loaded?.ok) return refuse(`store_unusable:${loaded?.reason ?? "not_a_store"}`);
      // Review 07-B.1 A-2: refs left out of the shared index (mascot / chooser / tutorial reads of them answer 404).
      return { store: { mode: "fixture", indexes: loaded.store.indexes }, manifests: [...opts.manifests], disputedSharedRefs: [...loaded.store.disputed] };
    }
    const one = await loadPilotMediaIndex(env);
    if (!one.ok) return refuse(`root_unusable:${one.reason}`);
    return { store: { mode: "fixture", indexes: [one.index] }, manifests: ["single-root"], disputedSharedRefs: [] };
  }
  const env: Record<string, string> = {
    TEKA_ENV: "test",
    TEKA_V2_RELEASE: V2_RELEASE_FLAG,
    TEKA_V2_RELEASE_CONFIRM: V2_RELEASE_CONFIRM,
    DATABASE_URL: databaseUrl,
    [PILOT_MEDIA_RELEASE_ROOT_ENV]: absDir(opts.releaseRoot, "release_root"),
  };
  const byDigest = new Map<string, PilotMediaIndex>();
  for (const d of [...new Set(approvedDigests)].sort()) {
    if (!SHA256_RE.test(d)) continue;
    const loaded = await loadPilotMediaIndex(env, d);
    if (loaded.ok) byDigest.set(d, loaded.index);
  }
  return { store: { mode: "canonical", byDigest }, manifests: [...byDigest.keys()], disputedSharedRefs: [] };
}

/** Load rows, load the store, check. The whole read side of the CLI (also used by the integration regression). */
export async function runMediaHistoryCheck(databaseUrl: string, opts: { fixtureRoot?: string; manifests?: readonly string[]; releaseRoot?: string }): Promise<EditionMediaReport & { servedManifests: string[]; disputedSharedRefs: string[] }> {
  const url = guardedDatabaseUrl(databaseUrl);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  let rows: EditionMediaRow[];
  try {
    rows = await loadEditionRows(client);
  } finally {
    await client.end();
  }
  const approved = rows.map((r) => r.approvedManifest).filter((d): d is string => typeof d === "string");
  const { store, manifests, disputedSharedRefs } = await loadServedStore(opts, url, approved);
  return { ...(await checkEditionMedia(rows, store)), servedManifests: manifests, disputedSharedRefs };
}

function parseArgs(argv: readonly string[]): { fixtureRoot?: string; manifests?: string[]; releaseRoot?: string; out: string } {
  const o: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    if (!["--fixture-root", "--manifests", "--release-root", "--out"].includes(k) || argv[i + 1] === undefined || k.slice(2) in o) refuse("usage");
    o[k.slice(2)] = argv[i + 1]!;
  }
  if (!o.out || !path.isAbsolute(o.out)) refuse("out_not_absolute");
  if (o.manifests !== undefined && o["fixture-root"] === undefined) refuse("manifests_need_fixture_root");
  return { fixtureRoot: o["fixture-root"], manifests: o.manifests?.split(","), releaseRoot: o["release-root"], out: o.out! };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const report = await runMediaHistoryCheck(process.env.TEKA_MEDIA_CHECK_DATABASE_URL ?? "", args);
  writeFileSync(args.out, JSON.stringify({ tool: "teka-v2-media-history-check/1", ...report }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  const bad = report.results.filter((r) => r.issues.length > 0);
  console.info(
    `editions ${report.editions}: resolved ${report.resolved}, unresolved ${report.unresolved}; with learner rows ${report.withAttempts} (unresolved ${report.withAttemptsUnresolved}); files verified ${report.bytesChecked}; manifests ${report.servedManifests.length}`,
  );
  if (report.disputedSharedRefs.length > 0) {
    console.info(`WARNING ${report.disputedSharedRefs.length} disputed ref(s) left out of the shared index (unqualified reads 404): ${report.disputedSharedRefs.slice(0, 20).join(" ")}`);
  }
  for (const r of bad.slice(0, 40)) console.info(`UNRESOLVED ${r.date}/${r.grade} ${r.lessonKey} v${r.versionNo} ${r.state} attempts=${r.attempts}: ${r.issues.slice(0, 3).join(" ")}`);
  return bad.length === 0 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main()
    .then((code) => process.exit(code))
    .catch((e: unknown) => {
      console.error(`media-history-check: ${e instanceof MediaCheckRefusal ? e.message : "failed"}`);
      process.exit(2);
    });
}
