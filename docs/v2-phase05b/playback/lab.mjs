/**
 * LOCAL FICTIONAL LAB ONLY: version 2 playback fixture for the 22 pinned Phase 05-B lessons. See README.md.
 *
 *   tsx docs/v2-phase05b/playback/lab.mjs plan
 *   tsx docs/v2-phase05b/playback/lab.mjs init --source DB --target DB --pg-bin DIR --out NEWDIR
 *   tsx docs/v2-phase05b/playback/lab.mjs seed --target DB --out DIR [--commit]
 *
 * `plan` reads repository files only. `init` creates ONE new database (dump / restore of the fictional source)
 * and a new media root. `seed` is one transaction and rolls back unless --commit. Nothing is dropped, no
 * approval table is written, and nothing here is a human review.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import pg from "pg";
import { buildPilotMediaIndex, PILOT_MEDIA_MANIFEST_MAX_BYTES, pilotMediaIssues, readPilotMediaFile } from "../../../src/server/v2/pilot/media.ts";
import { pilotLesson } from "../../../src/shared/contracts/v2/pilot.ts";

const ROOT = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."));
const GENERATED = path.join(ROOT, "content/v2/phase05b/generated");
const PRIOR = path.join(ROOT, "docs/v2-phase05/evidence/fixture-edition-use.json");
const HOST = "127.0.0.1";
const PORT = "45530";
const TARGET_RE = /^teka_test_p05b_play_[a-z0-9_]{6,30}$/;
const SOURCE_RE = /^teka_test_[a-z0-9_]{6,48}$/;
const MARKER = "teka-v2-p05b-playback: fictional lab clone, synthetic test evidence only";
/** Fixed non-person actor of every seeded row: no account has this id. */
const ACTOR = "00000000-0000-4000-8000-00000005b000";
const REASON =
  "SYNTHETIC TEST EVIDENCE: Phase05b playback lab seed by SQL. No human reviewed, approved or published this content or its media. actor_role is a schema requirement only.";

class Refusal extends Error {}
function need(ok, code) {
  if (!ok) throw new Refusal(code);
}
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const outside = (dir) => path.relative(ROOT, dir).startsWith("..");

/* ------------------------------------------------------------------ repository inputs */

/** Media refs of a lesson without version and digest, to compare wording and structure only. */
function unpinned(node) {
  if (Array.isArray(node)) return node.map(unpinned);
  if (!node || typeof node !== "object") return node;
  if (typeof node.mediaId === "string") return { mediaId: node.mediaId };
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, unpinned(v)]));
}

function pins(node, out = new Set()) {
  if (node && typeof node === "object") {
    if (typeof node.mediaId === "string") out.add(`${node.mediaId}@${node.version}=${node.sha256}`);
    else for (const v of Object.values(node)) pins(v, out);
  }
  return out;
}

function loadLessons() {
  const lessonsText = readFileSync(path.join(GENERATED, "lessons.json"), "utf8");
  const doc = JSON.parse(lessonsText);
  need(doc.schema === "teka-v2-phase05b-lessons/1" && doc.release === "none" && doc.pendingMedia.length === 0, "lessons:not_a_pinned_unreleased_build");
  const prior = json(PRIOR).records;
  const rows = doc.editions.map((e) => {
    const at = `${e.plannedDate}/${e.grade}`;
    need(e.version === 2 && e.fixture?.mediaPinning === "pinned", `${at}:not_pinned_version_2`);
    need(e.fixture.grade === e.grade && e.fixture.plannedDate === e.plannedDate, `${at}:fixture_route_differs`);
    need(isDeepStrictEqual(e.fixture.lesson, e.lesson) && pilotLesson.safeParse(e.lesson).success, `${at}:lesson_invalid`);
    const baseText = readFileSync(path.join(ROOT, e.base.path), "utf8");
    need(sha256(baseText) === e.base.sha256, `${at}:base_source_changed`);
    const baseJson = JSON.parse(baseText);
    const base = (baseJson.fixture?.lesson ?? baseJson.lesson);
    const record = prior.filter((r) => r.date === e.plannedDate && r.grade === e.grade);
    need(record.length === 1 && record[0].title === base.titleFr, `${at}:no_exact_prior_record`);
    return { date: e.plannedDate, grade: e.grade, lesson: e.lesson, base, priorPins: new Set(record[0].refs.map((r) => `${r.mediaId}@${r.version}=${r.sha256}`)) };
  });
  need(rows.length === 22 && new Set(rows.map((r) => `${r.date}/${r.grade}`)).size === 22, "lessons:not_22_distinct_slots");
  return { rows, lessonsSha256: sha256(lessonsText) };
}

/** The new manifest entries without provenance (the runtime manifest is strict), bytes verified. */
function newAssets() {
  return json(path.join(GENERATED, "manifest.json")).map((entry) => {
    const asset = { ...entry };
    delete asset.provenance;
    const name = `${asset.sha256}.${asset.kind === "audio" ? "wav" : "webp"}`;
    const bytes = readFileSync(path.join(GENERATED, name));
    need(bytes.length === asset.bytes && sha256(bytes) === asset.sha256, `media:bytes_differ:${asset.mediaId}`);
    return { asset, name };
  });
}

/** Every lesson resolves against the media root, and every pinned digest's bytes verify. */
async function proveMedia(root, rows) {
  const index = await buildPilotMediaIndex(json(path.join(root, "manifest.json")), root);
  const digests = new Set();
  for (const row of rows) {
    need(pilotMediaIssues(pilotLesson.parse(row.lesson), index).length === 0, `${row.date}/${row.grade}:media_unresolved`);
    for (const pin of pins(row.lesson)) digests.add(pin.split("=")[1]);
  }
  for (const digest of digests) need((await readPilotMediaFile(index, digest)).ok, `media:unverified:${digest}`);
  return { digests: digests.size, manifestSha256: sha256(readFileSync(path.join(root, "manifest.json"))) };
}

/* ------------------------------------------------------------------ environment guards */

function localUrl(name) {
  const url = new URL(process.env[name] ?? "invalid:");
  need(["postgres:", "postgresql:"].includes(url.protocol) && url.hostname === HOST && url.port === PORT && !url.search && !url.hash, `env:${name}_not_${HOST}:${PORT}`);
  return url;
}

function environment() {
  need(["test", "ci"].includes(process.env.TEKA_ENV), "env:TEKA_ENV_not_test_or_ci");
  need(process.env.TEKA_V2_RELEASE === undefined, "env:release_flag_must_be_unset");
  const admin = localUrl("DATABASE_ADMIN_URL");
  need(admin.pathname === "/postgres", "env:admin_url_not_maintenance_database");
  return admin;
}

const clientFor = (admin, database) =>
  new pg.Client({ host: HOST, port: Number(PORT), user: decodeURIComponent(admin.username), password: decodeURIComponent(admin.password), database });

async function withClient(admin, database, fn) {
  const client = clientFor(admin, database);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

const one = async (client, text, values) => (await client.query(text, values)).rows[0];

/** The database is the named one and classes itself as fictional. */
async function fictional(client, name) {
  const r = await one(client, "select current_database() as db, public.teka_database_purpose_class() as cls, (select count(*)::int from public.database_purpose) as seals");
  need(r.db === name && r.cls === "fictional_fixture" && r.seals === 0, "database:not_the_named_fictional_fixture");
  const e = await one(client, "select count(*) filter (where content_origin <> 'fictional_fixture')::int as other from teka_v2_pilot.lesson_edition");
  need(e.other === 0, "database:holds_non_fictional_editions");
}

/* ------------------------------------------------------------------ init */

async function init(opts) {
  const admin = environment();
  const source = localUrl("DATABASE_URL").pathname.slice(1);
  need(opts.source === source && SOURCE_RE.test(source), "source:must_equal_DATABASE_URL_database");
  need(TARGET_RE.test(opts.target ?? "") && opts.target !== source, "target:name_not_allowed");
  need(opts["pg-bin"] && path.isAbsolute(opts["pg-bin"]), "pg_bin:absolute_directory_required");
  const oldRoot = realpathSync(process.env.TEKA_V2_PILOT_MEDIA_ROOT ?? "");
  need(opts.out && path.isAbsolute(opts.out) && outside(opts.out), "out:absolute_path_outside_repository_required");
  const { rows } = loadLessons();
  const added = newAssets();
  await withClient(admin, source, (c) => fictional(c, source));
  await withClient(admin, "postgres", async (c) => {
    need((await c.query("select 1 from pg_database where datname = $1", [opts.target])).rowCount === 0, "target:already_exists");
  });

  process.umask(0o077);
  mkdirSync(opts.out); // fails if present
  const out = realpathSync(opts.out);
  need(outside(out), "out:inside_repository");

  const mediaRoot = path.join(out, "media");
  mkdirSync(mediaRoot);
  for (const entry of readdirSync(oldRoot, { withFileTypes: true })) {
    if (entry.isFile() && /^[0-9a-f]{64}\.(png|webp|mp3|ogg|wav)$/.test(entry.name)) copyFileSync(path.join(oldRoot, entry.name), path.join(mediaRoot, entry.name), constants.COPYFILE_EXCL);
  }
  const manifest = json(path.join(oldRoot, "manifest.json"));
  const refs = new Set(manifest.assets.map((a) => `${a.mediaId}@${a.version}`));
  for (const { asset, name } of added) {
    need(!refs.has(`${asset.mediaId}@${asset.version}`), `media:ref_already_in_source_manifest:${asset.mediaId}`);
    copyFileSync(path.join(GENERATED, name), path.join(mediaRoot, name), constants.COPYFILE_EXCL);
    manifest.assets.push(asset);
  }
  const text = `${JSON.stringify(manifest)}\n`;
  need(Buffer.byteLength(text) <= PILOT_MEDIA_MANIFEST_MAX_BYTES, "media:manifest_too_large");
  writeFileSync(path.join(mediaRoot, "manifest.json"), text, { flag: "wx" });
  const media = await proveMedia(mediaRoot, rows);

  const pgEnv = (database) => ({ PATH: "/usr/bin:/bin", PGHOST: HOST, PGPORT: PORT, PGUSER: decodeURIComponent(admin.username), PGPASSWORD: decodeURIComponent(admin.password), PGDATABASE: database });
  const run = (tool, args, database) => {
    const r = spawnSync(path.join(opts["pg-bin"], tool), args, { env: pgEnv(database), encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    // Server messages can quote rows: private log only.
    if (r.status !== 0) writeFileSync(path.join(out, `${tool}-error.log`), String(r.stderr ?? r.error?.code), { flag: "wx" });
    need(r.status === 0, `${tool}:failed_see_private_log`);
  };
  const dump = path.join(out, "source.dump");
  run("pg_dump", ["--format=custom", `--file=${dump}`], source);
  // The name matched TARGET_RE above, so it needs no quoting.
  await withClient(admin, "postgres", async (c) => {
    await c.query(`create database ${opts.target} owner teka_migrator encoding 'UTF8' template template0`);
    await c.query(`revoke all on database ${opts.target} from public`);
    await c.query(`grant connect, temporary on database ${opts.target} to teka_migrator`);
    await c.query(`grant connect on database ${opts.target} to teka_app`);
    await c.query(`comment on database ${opts.target} is '${MARKER}'`);
  });
  run("pg_restore", ["--exit-on-error", "--single-transaction", `--dbname=${opts.target}`, dump], opts.target);
  await withClient(admin, opts.target, (c) => fictional(c, opts.target));

  writeFileSync(path.join(out, "init.json"), `${JSON.stringify({ tool: "teka-v2-p05b-lab/1", source, target: opts.target, mediaRoot, ...media }, null, 2)}\n`, { flag: "wx" });
  console.info(`[p05b-lab] init OK: database ${opts.target}; media root ${mediaRoot}; ${media.digests} pinned digests verified. Not seeded.`);
}

/* ------------------------------------------------------------------ seed */

/** Count and digest of the rows that must not change. Read as the connecting superuser (FORCE RLS tables). */
async function preserved(client, editionIds, eventIds) {
  const digest = (from, values) => one(client, `select count(*)::int as n, md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as d from ${from} t`, values);
  const approvals = (await one(client, "select to_regclass('teka_v2_release.edition_approval') is not null as ok")).ok;
  return {
    attempts: await digest("teka_v2_pilot.lesson_attempt"),
    attemptEvents: await digest("teka_v2_pilot.attempt_event"),
    editions: await digest("(select * from teka_v2_pilot.lesson_edition where id = any($1::uuid[]))", [editionIds]),
    editionEvents: await digest("(select * from teka_v2_pilot.edition_event where id = any($1::uuid[]))", [eventIds]),
    approvals: approvals ? await digest("teka_v2_release.edition_approval") : null,
  };
}

async function seed(opts) {
  const admin = environment();
  need(TARGET_RE.test(opts.target ?? ""), "target:name_not_allowed");
  const out = realpathSync(opts.out ?? "");
  const record = json(path.join(out, "init.json"));
  need(outside(out) && record.target === opts.target, "out:not_the_init_directory_of_this_target");
  const { rows, lessonsSha256 } = loadLessons();
  const media = await proveMedia(record.mediaRoot, rows);
  need(media.manifestSha256 === record.manifestSha256, "media:manifest_changed_since_init");

  const receipt = await withClient(admin, opts.target, async (c) => {
    await c.query("begin");
    try {
      await c.query("set local lock_timeout = '5s'");
      await fictional(c, opts.target);
      const marker = await one(c, "select shobj_description(oid, 'pg_database') as m from pg_database where datname = current_database()");
      need(marker.m === MARKER, "database:no_lab_marker");
      need((await one(c, "select rolsuper from pg_roles where rolname = current_user")).rolsuper === true, "database:admin_must_be_superuser");
      await c.query("lock table teka_v2_pilot.lesson_attempt, teka_v2_pilot.attempt_event, teka_v2_pilot.lesson_edition, teka_v2_pilot.edition_event in share row exclusive mode");
      const ids = async (table) => (await c.query(`select id from teka_v2_pilot.${table}`)).rows.map((r) => r.id);
      const editionIds = await ids("lesson_edition");
      const eventIds = await ids("edition_event");
      const before = await preserved(c, editionIds, eventIds);

      const seeded = [];
      for (const row of rows) {
        const at = `${row.date}/${row.grade}`;
        const found = await c.query(
          `select e.id, e.lesson_key, e.version_no, e.content, e.content_sha256,
                  (select max(x.version_no) from teka_v2_pilot.lesson_edition x where x.lesson_key = e.lesson_key) as latest,
                  (select count(*)::int from teka_v2_pilot.lesson_attempt a where a.edition_id = e.id and a.state = 'in_progress') as open_runs
             from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
            where v.grade_code = $1 and v.assignment_date = $2::date`,
          [row.grade, row.date],
        );
        need(found.rowCount === 1, `${at}:expected_one_visible_edition:found_${found.rowCount}`);
        const old = found.rows[0];
        // Append only on top of the exact verified visible edition: it must be the latest, at number 1 or 2.
        need([1, 2].includes(old.version_no) && old.latest === old.version_no, `${at}:visible_is_version_${old.version_no}_latest_${old.latest}`);
        const next = old.version_no + 1;
        need(isDeepStrictEqual(unpinned(old.content), unpinned(row.base)), `${at}:visible_wording_differs_from_base_source`);
        need(isDeepStrictEqual(pins(old.content), row.priorPins), `${at}:visible_media_differs_from_prior_evidence`);

        await c.query("set local role teka_migrator"); // 0025 edition and event guards apply as reviewed
        const created = await one(
          c,
          `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
              assignment_date, slot, source_release_id, base_lesson_version_id, objective_version_id, content_origin, template_ref, schema_ref,
              content, content_sha256, activity_count, created_by_user_id)
           select lesson_key, $4::int, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id, assignment_date, slot, source_release_id,
              base_lesson_version_id, objective_version_id, 'fictional_fixture', template_ref, schema_ref,
              $2::jsonb, public.teka_jsonb_sha256($2::jsonb), jsonb_array_length($2::jsonb -> 'activities'), $3::uuid
             from teka_v2_pilot.lesson_edition where id = $1::uuid
           returning id, content_sha256`,
          [old.id, JSON.stringify(row.lesson), ACTOR, next],
        );
        await c.query(
          `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
           values ($1::uuid, 'published', $2, $3::uuid, 'resume_allowed', $4, $5::uuid, 'editorial_owner')`,
          [created.id, created.content_sha256, old.id, REASON, ACTOR],
        );
        await c.query("reset role");

        const check = await one(
          c,
          `select exists (select 1 from teka_v2_pilot.visible_edition where edition_id = $1::uuid) as visible,
                  (select count(*)::int from teka_v2_pilot.edition_event where edition_id in ($1::uuid, $2::uuid) and actor_user_id = $3::uuid and reason = $4) as annotated`,
          [created.id, old.id, ACTOR, REASON],
        );
        need(check.visible && check.annotated === 2, `${at}:pointer_or_annotation_missing`);
        seeded.push({
          date: row.date,
          grade: row.grade,
          lessonKey: old.lesson_key,
          editionId: created.id,
          contentSha256: created.content_sha256,
          previousVersion: old.version_no,
          newVersion: next,
          supersededEditionId: old.id,
          supersededContentSha256: old.content_sha256,
          openRunsOnSuperseded: old.open_runs,
        });
      }
      const after = await preserved(c, editionIds, eventIds);
      need(isDeepStrictEqual(before, after), "preservation:historical_rows_changed");
      await c.query(opts.commit ? "commit" : "rollback");
      return {
        tool: "teka-v2-p05b-lab/1",
        evidence: "SYNTHETIC_TEST_EVIDENCE",
        humanReview: "none",
        committed: opts.commit,
        target: opts.target,
        lessonsSha256,
        mediaManifestSha256: media.manifestSha256,
        syntheticActorUserId: ACTOR,
        preserved: after,
        lessons: seeded,
      };
    } catch (error) {
      await c.query("rollback").catch(() => {});
      throw error;
    }
  });
  const name = opts.commit ? "seed.json" : `seed-dry-run-${Date.now()}.json`;
  writeFileSync(path.join(out, name), `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  const blocked = receipt.lessons.filter((l) => l.openRunsOnSuperseded > 0).map((l) => `${l.date}/${l.grade}`);
  console.info(`[p05b-lab] seed ${opts.commit ? "COMMITTED" : "dry run, rolled back"}: ${receipt.lessons.length} lessons; history unchanged; receipt ${name}`);
  if (blocked.length) console.info(`[p05b-lab] unfinished v1 runs keep showing v1 to their child on: ${blocked.join(", ")}`);
}

/* ------------------------------------------------------------------ run */

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const opts = { commit: false };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--commit") opts.commit = true;
    else {
      need(["--source", "--target", "--pg-bin", "--out"].includes(rest[i]) && rest[i + 1] !== undefined, "usage:see_README");
      opts[rest[i].slice(2)] = rest[++i];
    }
  }
  if (command === "init") return init(opts);
  if (command === "seed") return seed(opts);
  need(command === "plan", "usage:plan_init_or_seed");
  const { rows, lessonsSha256 } = loadLessons();
  const added = newAssets();
  console.info(`[p05b-lab] plan OK: ${rows.length} lessons (${lessonsSha256}); ${added.length} new media files verified. No database touched.`);
  for (const r of rows) console.info(`  ${r.date} ${r.grade} ${[...new Set(r.lesson.activities.map((a) => a.kind))].join("+")}`);
}

main().catch((error) => {
  // Other errors are reported by code only: their text could quote a row or a connection value.
  console.error(`[p05b-lab] ${error instanceof Refusal ? error.message : `failed:${error?.code ?? error?.name}:${error?.constraint ?? ""}`}`);
  process.exitCode = 1;
});
