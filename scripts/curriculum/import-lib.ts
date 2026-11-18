/**
 * Phase 3C.1 curriculum importer (library). Reads the accepted pedagogy files, verifies
 * their exact bytes and SHA-256 against the pinned baseline, builds the validated
 * projection in memory (src/server/curriculum/build.ts) and writes it as ONE sealed
 * curriculum revision, as the migrator role, in ONE transaction:
 *
 *   advisory lock teka.curriculum.import.v1
 *   -> academic year row re-read (reused, never written; bounds must equal the calendar)
 *   -> no revision yet: INSERT unsealed revision, INSERT every row, read everything back
 *      and compare, rebuild the accepted files from the database, then seal (the 0010
 *      trigger re-validates the whole projection in SQL and checks the digest)
 *   -> same manifest already sealed: the SAME read-back comparison, SQL validation and
 *      digest recomputation (idempotent no-op only if all agree; otherwise refused as
 *      tampered, nothing written)
 *   -> any other revision for the year: refused (a new curriculum revision needs a
 *      reviewed decision; none in Phase 3C)
 *
 * Any failure rolls the whole transaction back (an unsealed revision can never commit:
 * deferred trigger of migration 0010). Nothing creates a lesson, a package or a
 * publication: a planning slot is not a lesson. No SQL parameter, row value, URL or secret
 * is ever printed; error messages name the failed check only.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  buildProjection,
  calendarCsvFromRows,
  canonicalJson,
  competenciesFromRows,
  CurriculumSourceError,
  matrixCsvFromRows,
  type CalendarDayRow,
  type CompetencyRow,
  type LessonSlotRow,
  type LessonSlotTagRow,
  type Projection,
} from "../../src/server/curriculum/build";
import { CsvFormatError } from "../../src/server/curriculum/csv";
import {
  CALENDAR_PATH,
  COMPETENCIES_PATH,
  CURRICULUM_ACADEMIC_YEAR,
  CURRICULUM_IMPORTER_VERSION,
  CURRICULUM_PIN_MANIFEST,
  CURRICULUM_SOURCE_GIT_WITNESS,
  CURRICULUM_SOURCES,
  manifestText,
  MATRIX_PATH,
  type SourcePin,
} from "../../src/server/curriculum/source";
import { assertDisposableDatabaseName, assertLocalDatabaseUrl, LocalGuardError, type DatabaseTarget } from "../../src/server/config/local-guards";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const IMPORT_LOCK = "teka.curriculum.import.v1";

export type CurriculumImportErrorCode =
  | "source_mismatch"
  | "source_invalid"
  | "academic_year_mismatch"
  | "revision_conflict"
  | "projection_tampered"
  | "import_failed";

export class CurriculumImportError extends Error {
  constructor(
    readonly code: CurriculumImportErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "CurriculumImportError";
  }
}

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export type SourceFileRecord = { path: string; role: SourcePin["role"] | "pin_manifest"; bytes: number; sha256: string };

/** The verified accepted inputs, ready to build. */
export type AcceptedSources = {
  texts: { competencies: string; calendar: string; matrix: string };
  manifestSha256: string;
  sourceFiles: SourceFileRecord[];
};

/**
 * Reads and verifies every pinned file under `root`. `pins` exists for the corrupt-input
 * tests only (a temporary copy with its own pins); production calls use the constants.
 */
export function readAcceptedSources(root: string = REPO_ROOT, pins: readonly SourcePin[] = CURRICULUM_SOURCES): AcceptedSources {
  const read = (rel: string) => {
    try {
      return readFileSync(path.join(root, rel));
    } catch {
      throw new CurriculumImportError("source_mismatch", `cannot read ${rel}`);
    }
  };
  // The pin manifest (accepted baseline fixture) must be the pinned bytes and agree with every pin.
  const fixture = read(CURRICULUM_PIN_MANIFEST.path);
  if (pins === CURRICULUM_SOURCES && (fixture.length !== CURRICULUM_PIN_MANIFEST.bytes || sha256(fixture) !== CURRICULUM_PIN_MANIFEST.sha256)) {
    throw new CurriculumImportError("source_mismatch", `${CURRICULUM_PIN_MANIFEST.path} differs from its pinned SHA-256`);
  }
  const accepted = (JSON.parse(fixture.toString("utf8")) as { files: Record<string, { bytes: number; sha256: string }> }).files;
  const texts: Record<string, string> = {};
  for (const pin of pins) {
    const bytes = read(pin.path);
    if (bytes.length !== pin.bytes || sha256(bytes) !== pin.sha256) throw new CurriculumImportError("source_mismatch", `${pin.path} differs from its pinned SHA-256`);
    if (pins === CURRICULUM_SOURCES) {
      const a = accepted[pin.path];
      if (!a || a.bytes !== pin.bytes || a.sha256 !== pin.sha256) throw new CurriculumImportError("source_mismatch", `${pin.path} pin disagrees with the accepted baseline fixture`);
    }
    // Strict UTF-8 (a replacement character would hide an invalid byte sequence).
    try {
      texts[pin.path] = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new CurriculumImportError("source_invalid", `${pin.path} is not valid UTF-8`);
    }
  }
  const sourceFiles: SourceFileRecord[] = [
    ...pins.map((p) => ({ path: p.path, role: p.role, bytes: p.bytes, sha256: p.sha256 })),
    { path: CURRICULUM_PIN_MANIFEST.path, role: "pin_manifest", bytes: fixture.length, sha256: sha256(fixture) },
  ];
  return {
    texts: { competencies: texts[COMPETENCIES_PATH]!, calendar: texts[CALENDAR_PATH]!, matrix: texts[MATRIX_PATH]! },
    manifestSha256: sha256(manifestText(pins)),
    sourceFiles,
  };
}

export type Built = AcceptedSources & { projection: Projection; revisionId: string };

export function buildFromSources(sources: AcceptedSources): Built {
  let projection: Projection;
  try {
    projection = buildProjection(sources.texts);
  } catch (e) {
    if (e instanceof CurriculumSourceError || e instanceof CsvFormatError) throw new CurriculumImportError("source_invalid", e.message);
    throw e;
  }
  return { ...sources, projection, revisionId: `curriculum-${CURRICULUM_ACADEMIC_YEAR}-${sources.manifestSha256.slice(0, 12)}` };
}

/** Projection tables in insertion (dependency) order, with the read-back order of the 0010 digest. */
const TABLES = [
  { table: "calendar_day", key: "calendarDay", order: "t.date" },
  { table: "competency", key: "competency", order: "t.source_position" },
  { table: "competency_prerequisite", key: "competencyPrerequisite", order: 't.competency_id collate "C", t.position' },
  { table: "shared_rule", key: "sharedRule", order: "t.position" },
  { table: "competency_shared_rule", key: "competencySharedRule", order: 't.competency_id collate "C", t.position' },
  { table: "lesson_slot", key: "lessonSlot", order: "t.source_row" },
  { table: "lesson_slot_tag", key: "lessonSlotTag", order: 't.level collate "C", t.date, t.kind collate "C", t.position' },
] as const;

type Queryable = pg.Client | pg.PoolClient;

function expectedOrder<T>(key: (typeof TABLES)[number]["key"], rows: T[]): T[] {
  const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = [...rows] as Record<string, string | number>[];
  if (key === "competencyPrerequisite" || key === "competencySharedRule") sorted.sort((a, b) => cmp(a.competency_id!, b.competency_id!) || cmp(a.position!, b.position!));
  if (key === "lessonSlotTag") sorted.sort((a, b) => cmp(a.level!, b.level!) || cmp(a.date!, b.date!) || cmp(a.kind!, b.kind!) || cmp(a.position!, b.position!));
  if (key === "calendarDay") sorted.sort((a, b) => cmp(a.date!, b.date!));
  return sorted as T[];
}

async function readTable(c: Queryable, revisionId: string, table: string, order: string): Promise<Record<string, unknown>[]> {
  const r = await c.query<{ rows: Record<string, unknown>[] }>(
    `select coalesce(jsonb_agg(to_jsonb(t) - 'curriculum_revision_id' order by ${order}), '[]'::jsonb) as rows from public.${table} t where t.curriculum_revision_id = $1`,
    [revisionId],
  );
  return r.rows[0]!.rows;
}

/**
 * Full comparison of the stored revision with the build: metadata, every row of every
 * table (values and order), the accepted files rebuilt from the database rows, the SQL
 * whole-projection validation and the stored digest. Throws projection_tampered.
 */
export async function verifyStoredProjection(c: Queryable, built: Built): Promise<{ projectionSha256: string }> {
  const tampered = (what: string): never => {
    throw new CurriculumImportError("projection_tampered", what);
  };
  const meta = await c.query<{
    academic_year_id: string;
    source_manifest_sha256: string;
    source_git_witness: string;
    source_files: unknown;
    competencies_root: unknown;
    importer_version: string;
    expected_counts: unknown;
    projection_sha256: string | null;
    sealed: boolean;
  }>(
    "select academic_year_id, source_manifest_sha256, source_git_witness, source_files, competencies_root, importer_version, expected_counts, projection_sha256, sealed from public.curriculum_revision where id = $1",
    [built.revisionId],
  );
  const m = meta.rows[0];
  if (!m) tampered("revision row missing");
  if (
    m!.academic_year_id !== CURRICULUM_ACADEMIC_YEAR ||
    m!.source_manifest_sha256 !== built.manifestSha256 ||
    m!.source_git_witness !== CURRICULUM_SOURCE_GIT_WITNESS ||
    m!.importer_version !== CURRICULUM_IMPORTER_VERSION ||
    canonicalJson(m!.source_files) !== canonicalJson(built.sourceFiles) ||
    canonicalJson(m!.competencies_root) !== canonicalJson(built.projection.competenciesRoot) ||
    canonicalJson(m!.expected_counts) !== canonicalJson(built.projection.expectedCounts)
  ) {
    tampered("revision metadata differs from the accepted sources");
  }
  const stored: Record<string, Record<string, unknown>[]> = {};
  for (const t of TABLES) {
    stored[t.key] = await readTable(c, built.revisionId, t.table, t.order);
    const expected = expectedOrder(t.key, built.projection[t.key] as unknown[]);
    if (canonicalJson(stored[t.key]) !== canonicalJson(expected)) tampered(`${t.table} rows differ from the accepted sources`);
  }
  // The accepted files, rebuilt from the database rows.
  const calendar = calendarCsvFromRows(stored.calendarDay as CalendarDayRow[]);
  const matrix = matrixCsvFromRows(stored.lessonSlot as LessonSlotRow[], stored.lessonSlotTag as LessonSlotTagRow[]);
  const doc = competenciesFromRows(m!.competencies_root as Record<string, unknown>, stored.competency as CompetencyRow[]);
  if (calendar !== built.texts.calendar || matrix !== built.texts.matrix || canonicalJson(doc) !== canonicalJson(JSON.parse(built.texts.competencies))) {
    tampered("the accepted files cannot be rebuilt from the database");
  }
  try {
    await c.query("savepoint teka_curriculum_validate");
    await c.query("select public.teka_curriculum_validate($1)", [built.revisionId]);
    await c.query("release savepoint teka_curriculum_validate");
  } catch (e) {
    await c.query("rollback to savepoint teka_curriculum_validate");
    tampered(`SQL validation refused the projection (${e instanceof Error ? e.message : "error"})`);
  }
  const digest = (await c.query<{ d: string }>("select public.teka_curriculum_projection_sha256($1) as d", [built.revisionId])).rows[0]!.d;
  if (m!.sealed && m!.projection_sha256 !== digest) tampered("stored projection digest differs from the recomputed digest");
  return { projectionSha256: digest };
}

/**
 * Inserts the unsealed revision row and every projection row (inside the caller's
 * transaction). Private: the only trusted caller is importCurriculum with the verified
 * pinned files (or a test build on a disposable database, guarded there).
 */
async function insertUnsealedRevision(c: Queryable, built: Built): Promise<void> {
  const p = built.projection;
  await c.query(
    `insert into public.curriculum_revision (id, academic_year_id, source_manifest_sha256, source_git_witness, source_files, competencies_root, importer_version, expected_counts)
     values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb)`,
    [
      built.revisionId,
      CURRICULUM_ACADEMIC_YEAR,
      built.manifestSha256,
      CURRICULUM_SOURCE_GIT_WITNESS,
      JSON.stringify(built.sourceFiles),
      JSON.stringify(p.competenciesRoot),
      CURRICULUM_IMPORTER_VERSION,
      JSON.stringify(p.expectedCounts),
    ],
  );
  for (const t of TABLES) {
    const rows = (p[t.key] as object[]).map((r) => ({ ...r, curriculum_revision_id: built.revisionId }));
    const r = await c.query(`insert into public.${t.table} select * from jsonb_populate_recordset(null::public.${t.table}, $1::jsonb)`, [JSON.stringify(rows)]);
    if (r.rowCount !== rows.length) throw new CurriculumImportError("import_failed", `${t.table}: inserted ${r.rowCount} of ${rows.length} rows`);
  }
}

/** The connected database itself (never a caller-supplied label) must be a disposable test database. */
async function assertConnectedDisposable(c: Queryable): Promise<void> {
  const db = (await c.query<{ d: string }>("select current_database() as d")).rows[0]!.d;
  assertDisposableDatabaseName(db);
}

/**
 * TEST ONLY (SQL seal-validator tests, which insert deliberately inconsistent rows that
 * bypass the JavaScript checks). Refuses (LocalGuardError) before any INSERT unless the
 * connection's current_database() is a disposable teka_test_* / teka_e2e_* database.
 */
export async function testOnlyInsertUnsealedRevision(c: Queryable, built: Built): Promise<void> {
  await assertConnectedDisposable(c);
  await insertUnsealedRevision(c, built);
}

export type ImportResult = {
  status: "imported" | "unchanged";
  revisionId: string;
  manifestSha256: string;
  projectionSha256: string;
  counts: Projection["expectedCounts"];
};

function assertMigratorUrl(url: string): DatabaseTarget {
  const target = assertLocalDatabaseUrl(url, "DATABASE_MIGRATOR_URL");
  if (target.user !== "teka_migrator") throw new LocalGuardError("The curriculum import must run as the teka_migrator role");
  return target;
}

/**
 * Imports (or re-verifies) the accepted curriculum into the database at `migratorUrl`,
 * always from the verified pinned files. `built` is a TEST-ONLY override (e.g. a
 * deliberately corrupted build): it is refused (LocalGuardError) before any connection
 * unless the validated URL names a disposable teka_test_* / teka_e2e_* database, and
 * re-checked against current_database() once connected. No environment bypass.
 */
export async function importCurriculum(migratorUrl: string, opts: { built?: Built } = {}): Promise<ImportResult> {
  const target = assertMigratorUrl(migratorUrl);
  if (opts.built) assertDisposableDatabaseName(target.database);
  const built = opts.built ?? buildFromSources(readAcceptedSources());
  const client = new pg.Client({ connectionString: migratorUrl, application_name: "teka-curriculum-import" });
  await client.connect();
  try {
    if (opts.built) await assertConnectedDisposable(client);
    return await importBuiltOnClient(client, built);
  } finally {
    await client.end();
  }
}

/**
 * OVH production readiness: the accepted curriculum (ALWAYS from the verified pinned files, never a test build) on an
 * already connected migrator client whose target identity the caller has checked (scripts/db/production/).
 */
export async function importCurriculumOnClient(client: pg.Client): Promise<ImportResult> {
  return importBuiltOnClient(client, buildFromSources(readAcceptedSources()));
}

async function importBuiltOnClient(client: pg.Client, built: Built): Promise<ImportResult> {
  const p = built.projection;
  {
    await client.query("begin");
    try {
      await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [IMPORT_LOCK]);
      const year = await client.query<{ s: string; e: string }>("select to_char(start_date, 'YYYY-MM-DD') as s, to_char(end_date, 'YYYY-MM-DD') as e from public.academic_year where id = $1", [CURRICULUM_ACADEMIC_YEAR]);
      const y = year.rows[0];
      if (!y || y.s !== p.academicYear.startDate || y.e !== p.academicYear.endDate) {
        throw new CurriculumImportError("academic_year_mismatch", "the academic_year row is missing or its bounds differ from the accepted calendar");
      }
      const existing = await client.query<{ id: string; sealed: boolean }>("select id, sealed from public.curriculum_revision where academic_year_id = $1", [CURRICULUM_ACADEMIC_YEAR]);
      const row = existing.rows[0];
      let status: ImportResult["status"];
      let projectionSha256: string;
      if (row) {
        if (row.id !== built.revisionId) throw new CurriculumImportError("revision_conflict", "another curriculum revision already exists for this academic year");
        if (!row.sealed) throw new CurriculumImportError("projection_tampered", "the existing revision is not sealed");
        ({ projectionSha256 } = await verifyStoredProjection(client, built));
        status = "unchanged";
      } else {
        await insertUnsealedRevision(client, built);
        ({ projectionSha256 } = await verifyStoredProjection(client, built));
        const sealed = await client.query("update public.curriculum_revision set sealed = true, projection_sha256 = $2 where id = $1 and not sealed", [built.revisionId, projectionSha256]);
        if (sealed.rowCount !== 1) throw new CurriculumImportError("import_failed", "the revision could not be sealed");
        status = "imported";
      }
      await client.query("commit");
      return { status, revisionId: built.revisionId, manifestSha256: built.manifestSha256, projectionSha256, counts: p.expectedCounts };
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      if (e instanceof CurriculumImportError) throw e;
      // PostgreSQL refusals (constraint, trigger, seal validation): message only, never the detail (it may echo a row).
      throw new CurriculumImportError("import_failed", e instanceof Error ? e.message : "unknown error");
    }
  }
}
