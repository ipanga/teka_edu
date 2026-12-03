/**
 * TEKA-V2-P02-C3 V2 importer on real PostgreSQL 17 (disposable teka_test_* database, real roles, every reviewed
 * migration including 0024 teka_v2):
 * - boundary: TEKA_ENV other than test/ci (production included), a closed V2 gate, a non-migrator role and a
 *   non-disposable database are all refused before any connection, and nothing is written;
 * - foundations: two CONCURRENT imports of the preplaced package give one "imported" and one "unchanged"; the
 *   durable rows are read back (230 provisional objectives with source references, explicit prerequisite edges,
 *   4 ordered progression roles each, grades, the DRC calendar: 305 days, 213 / 189 eligible, 66 September
 *   grade/date slots of CAPACITY) and there is no lesson, media, approval or assignment; the release stays draft;
 * - idempotency: a repeated identical import writes nothing; the same release with changed bytes is refused
 *   (version_conflict) and nothing is written;
 * - fixture (small, explicit, FICTIONAL): each fictional release introduces and owns its calendar version
 *   ("<releaseId>-cal"@1, the foundations rules under a unique profile id), because 0024 accepts a reference into
 *   another release only once that release is published and the provisional foundations release stays a draft;
 *   assignments on the foundations calendar are refused before any write (reference_unpublished). Two lesson
 *   versions share one template, one immutable lesson version serves two distinct eligible dates, media approval
 *   provenance, a dynamic grade; an ineligible date, a canonical lesson and a changed immutable version are refused
 *   before commit; a second release gets NEW objective versions and keeps unapproved media visibly unapproved;
 * - publication through B's teka_v2.publish_release only when the function exists (else refused, release stays
 *   draft), for the approved fictional fixture only; the operational foundations release is never published.
 *
 * Until A's release / grade registry / prerequisite / calendar JSON documents exist under content/v2/foundations,
 * the foundations parts are a TEST SCAFFOLD derived here from the two preplaced files (objectives JSON, calendar
 * CSV); the scaffold is never written anywhere and is replaced automatically once A's documents are present.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FOUNDATIONS_DIR,
  fixturePackageFromInput,
  foundationsPackageFromParts,
  importV2Package,
  packageEditionId,
  publicationSupport,
  readFoundationsParts,
  REPO_ROOT,
  V2_FIXTURE_PACKAGE_SCHEMA,
  V2_FOUNDATIONS_REFERENCE,
  V2ImportError,
  type FoundationsParts,
  type V2ImportPackage,
  type V2ImportResult,
} from "@/server/v2/application/importer";
import { parseCalendarTable } from "@/server/v2/planning/calendar-table";
import { entryNoteNamesFamily } from "@/server/v2/planning/curriculum";
import { objectivesFromSource, objectivesSourceDocument, PROVISIONAL_REVIEW_NOTE } from "@/server/v2/planning/source-documents";
import { CALENDAR_SCHEMA, type CalendarConfig } from "@/shared/contracts/v2/calendar";
import { CURRICULUM_RELEASE_SCHEMA, PREREQUISITE_SET_SCHEMA, curriculumRelease, type PrerequisiteEdge } from "@/shared/contracts/v2/curriculum";
import { GRADE_REGISTRY_SCHEMA } from "@/shared/contracts/v2/grades";
import { LESSON_PLAN_SCHEMA } from "@/shared/contracts/v2/lessons";
import { MEDIA_SCHEMA } from "@/shared/contracts/v2/media";
import { createTestDb, type TestDb } from "./helpers/test-db";

const ENV = { TEKA_ENV: "test", TEKA_V2_FOUNDATION: "fixture" } as const;
const TABLES = [
  "grade",
  "academic_year",
  "curriculum_release",
  "release_event",
  "published_release",
  "source_edition",
  "source_reference",
  "objective",
  "objective_version",
  "objective_prerequisite",
  "progression_step",
  "calendar_profile",
  "calendar_profile_version",
  "media_asset",
  "media_asset_version",
  "media_review",
  "lesson",
  "lesson_version",
  "lesson_media",
  "daily_assignment",
];
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/* ------------------------------------------------------------------ foundations parts (A's documents or scaffold) */

const OBJECTIVES_PATH = `${FOUNDATIONS_DIR}/cycle1-objectives.json`;
const TABLE_PATH = `${FOUNDATIONS_DIR}/drc-calendar-2026-27.csv`;

/** TEST SCAFFOLD (only while A's documents are absent): derived from the two preplaced files, never persisted. */
function scaffoldFoundationsParts(): FoundationsParts {
  const objBytes = readFileSync(path.join(REPO_ROOT, OBJECTIVES_PATH));
  const csvBytes = readFileSync(path.join(REPO_ROOT, TABLE_PATH));
  const doc = objectivesSourceDocument.parse(JSON.parse(objBytes.toString("utf8")));
  const release = curriculumRelease.parse({
    schema: CURRICULUM_RELEASE_SCHEMA,
    releaseId: "cycle1-2026-2027-scaffold",
    releaseVersion: doc.version,
    academicYear: "2026-2027",
    window: { start: "2026-09", end: "2027-07" },
    status: "provisional",
    reviewNote: PROVISIONAL_REVIEW_NOTE,
    gradeCodes: ["PS", "MS", "GS"],
    monthPolicy: doc.monthPolicy,
    sources: Object.entries(doc.sources).map(([key, s]) => ({ key, citationVersion: 1, ...s })),
    documents: { objectives: OBJECTIVES_PATH, prerequisites: `${FOUNDATIONS_DIR}/scaffold-prerequisites.json` },
  });
  const objectives = objectivesFromSource(doc, release).objectives;
  const edges: PrerequisiteEdge[] = [];
  for (const dep of objectives) {
    for (const pre of objectives) {
      if (pre.id === dep.id || pre.grade !== dep.grade || !(pre.progression.introduce < dep.progression.introduce)) continue;
      if (!entryNoteNamesFamily(dep.entryNote, pre.family)) continue;
      edges.push({ prerequisiteId: pre.id, dependentId: dep.id, basis: "entry_note_family_reference", entryNote: dep.entryNote, review: { status: "provisional_educator_pending", note: PROVISIONAL_REVIEW_NOTE } });
    }
  }
  const rows = parseCalendarTable(csvBytes.toString("utf8"));
  const holidays: CalendarConfig["holidays"] = [];
  for (const r of rows) for (const key of r.statutoryHoliday.split("|").filter(Boolean)) holidays.push({ kind: "statutory", date: r.date, key });
  for (const r of rows) {
    for (const key of r.observedHoliday.split("|").filter(Boolean)) {
      const observes = rows.find((x) => x.date !== r.date && x.statutoryHoliday.split("|").includes(key))!.date;
      holidays.push({ kind: "observed", date: r.date, key, observes });
    }
  }
  const vacations: CalendarConfig["vacations"] = [];
  rows.forEach((r, i) => {
    if (!r.vacation) return;
    if (rows[i - 1]?.vacation === r.vacation) vacations[vacations.length - 1]!.end = r.date;
    else vacations.push({ key: r.vacation, start: r.date, end: r.date });
  });
  const band = (g: string) => objectives.find((o) => o.grade === g)!.developmentalBand;
  return {
    grades: {
      schema: GRADE_REGISTRY_SCHEMA,
      version: 1,
      grades: [
        { code: "PS", labelFr: "Petite section", cycle: "cycle-1", ordinal: 1, developmentalBand: band("PS"), status: "active" },
        { code: "MS", labelFr: "Moyenne section", cycle: "cycle-1", ordinal: 2, developmentalBand: band("MS"), status: "active" },
        { code: "GS", labelFr: "Grande section", cycle: "cycle-1", ordinal: 3, developmentalBand: band("GS"), status: "active" },
      ],
    },
    release,
    objectivesDocument: doc,
    prerequisites: { schema: PREREQUISITE_SET_SCHEMA, releaseId: release.releaseId, version: 1, rule: "test scaffold: entry note names an earlier same-grade family", edges, deferred: [] },
    calendar: {
      schema: CALENDAR_SCHEMA,
      id: "drc-cycle1",
      version: 1,
      jurisdiction: "CD",
      academicYear: "2026-2027",
      range: { start: rows[0]!.date, end: rows[rows.length - 1]!.date },
      eligibleWeekdays: [1, 2, 3, 4, 5],
      defaultVacationPolicy: "recommend",
      jurisdictionTimeZones: ["Africa/Kinshasa", "Africa/Lubumbashi"],
      provenance: { referenceTable: TABLE_PATH, note: "test scaffold derived from the reference table" },
      holidays,
      vacations,
    },
    calendarTable: csvBytes.toString("utf8"),
    sourceFiles: [
      { path: OBJECTIVES_PATH, bytes: objBytes.length, sha256: sha(objBytes) },
      { path: TABLE_PATH, bytes: csvBytes.length, sha256: sha(csvBytes) },
    ],
  };
}

let scaffold = false;
function foundationsParts(): FoundationsParts {
  try {
    return readFoundationsParts();
  } catch (e) {
    if (e instanceof V2ImportError && e.code === "source_missing") {
      scaffold = true;
      return scaffoldFoundationsParts();
    }
    throw e;
  }
}

/* ------------------------------------------------------------------ fictional fixture package */

const HEX = (c: string) => c.repeat(64);

/**
 * calendar "own" (default): the fictional release introduces and OWNS its calendar version "<releaseId>-cal"@1 (the
 * foundations rules and bounds under a unique profile id), so every assignment references a version of the same
 * release (0024 teka_v2.release_usable). "foundations": the package introduces no calendar and its assignments point at
 * the foundations calendar, owned by the provisional foundations release, which stays an unpublished draft: the
 * importer must refuse that (reference_unpublished) before any write.
 */
function fixtureInput(opts: {
  releaseId: string;
  tag: string;
  lessonBase: number;
  mediaStatus: "approved" | "in_review";
  foundations: V2ImportPackage;
  calendar?: "own" | "foundations";
}) {
  const { releaseId, tag } = opts;
  const ps = opts.foundations.grades.grades.find((g) => g.code === "PS")!;
  const parent = opts.foundations.calendar!.config;
  const ownCalendar: CalendarConfig | null = (opts.calendar ?? "own") === "own" ? { ...clone(parent), id: `${releaseId}-cal`, version: 1 } : null;
  const cal = ownCalendar ?? parent;
  const note = "fictional test fixture";
  const review = { status: "provisional_educator_pending" as const, note };
  const objective = (n: number, introduce: string, prerequisiteIds: string[]) => ({
    id: `FIX.TEST.PS.0${n}`,
    releaseId,
    family: "FIX.TEST",
    grade: "PS",
    developmentalBand: ps.developmentalBand,
    applicability: { kind: "core" as const, note },
    citation: { sourceKey: "FIX", citationVersion: 1, anchor: note },
    statement: `fictional objective ${n}`,
    entryNote: "fictional entry note",
    prerequisiteIds,
    progression: { introduce, practice: introduce, consolidate: "2026-12", revise: "2027-01" },
    evidence: { mode: "O" as const, limit: note, coverageGap: note },
    review,
  });
  const lineage = (digest: string) => [
    opts.mediaStatus === "approved"
      ? { version: 1, sha256: digest, status: "approved" as const, role: "owner" as const, decidedOn: "2026-11-30", note: "fictional fixture approval" }
      : { version: 1, sha256: digest, status: "in_review" as const, role: "author" as const, decidedOn: "2026-11-30", note: null },
  ];
  const common = (mediaId: string, digest: string) => ({
    schema: MEDIA_SCHEMA,
    mediaId,
    version: 1,
    sha256: digest,
    bytes: 2048,
    scope: { releaseId, grades: ["PS"] },
    rights: { basis: "owner_created" as const, holder: "Teka fixture", licence: note, attributionFr: null },
    supersedes: null,
    review: { status: opts.mediaStatus, lineage: lineage(digest) },
  });
  const [da, db, dc] = tag === "A" ? [HEX("a"), HEX("b"), HEX("c")] : [HEX("d"), HEX("e"), HEX("f")];
  const audio = { ...common(`MED2-FIX${tag}-AUDIO`, da), kind: "audio" as const, path: `media/v2/audio/${da}.ogg`, mime: "audio/ogg" as const, language: "fr" as const, durationMs: 1500, transcriptFr: "Consigne fictive" };
  const image = (id: string, d: string, alt: string) => ({ ...common(id, d), kind: "illustration" as const, path: `media/v2/illustrations/${d}.webp`, mime: "image/webp" as const, widthPx: 256, heightPx: 256, altFr: alt });
  const imgB = image(`MED2-FIX${tag}-IMG-B`, db, "Image fictive un");
  const imgC = image(`MED2-FIX${tag}-IMG-C`, dc, "Image fictive deux");
  const ref = (m: { mediaId: string; version: number; sha256: string }) => ({ mediaId: m.mediaId, version: m.version, sha256: m.sha256 });
  const lesson = (n: number, objectiveId: string) => ({
    schema: LESSON_PLAN_SCHEMA,
    lessonId: `LSN2-PS-${String(opts.lessonBase + n).padStart(4, "0")}`,
    version: 1,
    releaseId,
    grade: "PS",
    contentOrigin: "test_fixture" as const,
    titleFr: `Leçon fictive ${n}`,
    objectiveIds: [objectiveId],
    activities: [
      {
        index: 1,
        template: "listen_and_choose@1" as const,
        objectiveIds: [objectiveId],
        params: { promptFr: "Consigne fictive", promptAudio: ref(audio), choices: [{ labelFr: "Choix fictif un", illustration: ref(imgB) }, { labelFr: "Choix fictif deux", illustration: ref(imgC) }], correctIndex: 0 },
      },
    ],
    review: { status: "draft" as const, note: null },
  });
  const l1 = lesson(1, "FIX.TEST.PS.01");
  const l2 = lesson(2, "FIX.TEST.PS.02");
  return {
    schema: V2_FIXTURE_PACKAGE_SCHEMA,
    fictional: true as const,
    grades: {
      schema: GRADE_REGISTRY_SCHEMA,
      version: 1,
      grades: [ps, { code: "ZX", labelFr: "Section fictive", cycle: "fixture", ordinal: 9, developmentalBand: "fixture-band", status: "planned" as const }],
    },
    release: {
      schema: CURRICULUM_RELEASE_SCHEMA,
      releaseId,
      releaseVersion: `fixture/${releaseId}`,
      academicYear: "2026-2027",
      window: { start: "2026-09", end: "2027-07" },
      status: "provisional" as const,
      reviewNote: note,
      gradeCodes: ["PS"],
      monthPolicy: note,
      sources: [{ key: "FIX", citationVersion: 1, url: "https://fixture.invalid/teka-v2", anchor: note }],
      documents: { objectives: "content/v2/fixture/objectives.json", prerequisites: "content/v2/fixture/prerequisites.json" },
    },
    objectives: [objective(1, "2026-09", []), objective(2, "2026-10", ["FIX.TEST.PS.01"])],
    prerequisites: {
      schema: PREREQUISITE_SET_SCHEMA,
      releaseId,
      version: 1,
      rule: note,
      edges: [{ prerequisiteId: "FIX.TEST.PS.01", dependentId: "FIX.TEST.PS.02", basis: "educator_assertion" as const, entryNote: "fictional entry note", review }],
      deferred: [],
    },
    calendar: ownCalendar,
    media: [audio, imgB, imgC],
    lessons: [l1, l2],
    assignments: [
      {
        calendar: { id: cal.id, version: cal.version },
        grade: "PS",
        slotsPerDay: 1,
        assignments: [
          { date: "2026-09-01", slot: 1, lesson: { lessonId: l1.lessonId, version: 1 } },
          { date: "2026-09-02", slot: 1, lesson: { lessonId: l1.lessonId, version: 1 } },
          { date: "2026-09-03", slot: 1, lesson: { lessonId: l2.lessonId, version: 1 } },
        ],
      },
    ],
  };
}

/* ------------------------------------------------------------------ helpers */

let db: TestDb;
let reader: pg.Client;
let parts: FoundationsParts;
let foundations: V2ImportPackage;

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of TABLES) out[t] = (await reader.query<{ n: number }>(`select count(*)::int as n from teka_v2.${t}`)).rows[0]!.n;
  return out;
}
const one = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => (await reader.query<T>(sql, params)).rows[0]!;

async function importError(p: Promise<unknown>): Promise<V2ImportError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof V2ImportError) return e;
    throw e;
  }
  throw new Error("import unexpectedly succeeded");
}
function syncError(f: () => unknown): V2ImportError {
  try {
    f();
  } catch (e) {
    if (e instanceof V2ImportError) return e;
    throw e;
  }
  throw new Error("unexpectedly succeeded");
}

beforeAll(async () => {
  parts = foundationsParts();
  foundations = foundationsPackageFromParts(parts);
  db = await createTestDb("v2import");
  reader = new pg.Client({ connectionString: db.migratorUrl });
  await reader.connect();
  const v2 = await one<{ ok: boolean }>("select exists (select 1 from pg_namespace where nspname = 'teka_v2') as ok");
  if (!v2.ok) throw new Error("teka_v2 schema absent: migration 0024 (Phase 02-B) is required for this suite");
});

afterAll(async () => {
  await reader?.end();
  await db?.drop();
});

/* ------------------------------------------------------------------ tests */

describe("V2 importer boundary (refused before any connection)", () => {
  it("refuses every TEKA_ENV other than test / ci, a closed gate, a non-migrator role and a non-disposable database", async () => {
    const before = await counts();
    for (const TEKA_ENV of ["production", "local", "staging", " test", "TEST", undefined]) {
      expect((await importError(importV2Package(db.migratorUrl, foundations, { env: { ...ENV, TEKA_ENV } }))).code).toBe("environment_refused");
    }
    for (const TEKA_V2_FOUNDATION of [undefined, "", "on", "canonical"]) {
      expect((await importError(importV2Package(db.migratorUrl, foundations, { env: { ...ENV, TEKA_V2_FOUNDATION } }))).code).toBe("environment_refused");
    }
    expect((await importError(importV2Package(db.appUrl, foundations, { env: ENV }))).code).toBe("environment_refused");
    const dev = new URL(db.migratorUrl);
    dev.pathname = "/teka_dev";
    expect((await importError(importV2Package(dev.toString(), foundations, { env: ENV }))).code).toBe("environment_refused");
    expect((await importError(importV2Package(`${db.migratorUrl}?host=203.0.113.9`, foundations, { env: ENV }))).code).toBe("environment_refused");
    expect(await counts()).toEqual(before);
  });

  it("refuses publication of the operational foundations package (draft-only path)", async () => {
    expect((await importError(importV2Package(db.migratorUrl, foundations, { env: ENV, publish: true }))).code).toBe("publication_refused");
  });
});

describe("V2 foundations import", () => {
  let result: V2ImportResult;

  it("validates the preplaced sources against the reference counts", () => {
    expect(foundations.kind).toBe("foundations");
    expect(foundations.objectives).toHaveLength(V2_FOUNDATIONS_REFERENCE.objectives);
    expect(foundations.objectives.every((o) => o.review.status === "provisional_educator_pending")).toBe(true);
    expect(foundations.media).toHaveLength(0);
    expect(foundations.lessons).toHaveLength(0);
    expect(foundations.assignments).toHaveLength(0);
    if (scaffold) console.info("[v2-import test] A's foundations documents absent: using the labelled test scaffold");
  });

  it("two concurrent imports: one imports, the other waits on the lock and re-verifies", async () => {
    const both = await Promise.all([importV2Package(db.migratorUrl, foundations, { env: ENV }), importV2Package(db.migratorUrl, foundations, { env: ENV })]);
    expect(both.map((r) => r.status).sort()).toEqual(["imported", "unchanged"]);
    expect(both[0].packageSha256).toBe(both[1].packageSha256);
    result = both.find((r) => r.status === "imported")!;
    expect(result.releaseStatus).toBe("draft");
    expect(result.calendar).toEqual({
      days: V2_FOUNDATIONS_REFERENCE.calendarDays,
      eligibleDefault: V2_FOUNDATIONS_REFERENCE.eligibleDefault,
      eligibleExcludingVacation: V2_FOUNDATIONS_REFERENCE.eligibleExcludingVacation,
      firstMonth: "2026-09",
      firstMonthSlotCapacity: V2_FOUNDATIONS_REFERENCE.firstMonthSlotCapacity,
    });
    expect(result.counts.objectives).toBe(230);
    expect(result.counts.progressionSteps).toBe(230 * 4);
    expect(result.counts.lessonVersions + result.counts.media + result.counts.assignments + result.counts.mediaDecisions).toBe(0);
  });

  it("the durable rows match the sources (read back on a separate connection)", async () => {
    const id = foundations.release.releaseId;
    const rel = await one<{ status: string; label: string; s: string; e: string }>(
      "select status, label, year_start::text as s, year_end::text as e from teka_v2.curriculum_release where id = $1",
      [id],
    );
    expect(rel).toEqual({ status: "draft", label: foundations.release.releaseVersion, s: "2026-09-01", e: "2027-07-02" });
    expect((await one<{ n: number }>("select count(*)::int as n from teka_v2.release_event where release_id = $1 and kind = 'created'", [id])).n).toBe(1);
    expect((await one<{ sha256: string }>("select sha256 from teka_v2.source_edition where id = $1", [packageEditionId(id)])).sha256).toBe(result.packageSha256);

    const ov = await one<{ n: number; distinct_ids: number; with_ref: number; provisional: number }>(
      `select count(*)::int as n, count(distinct objective_id)::int as distinct_ids, count(source_reference_id)::int as with_ref,
              count(*) filter (where metadata->'review'->>'status' = 'provisional_educator_pending')::int as provisional
         from teka_v2.objective_version where release_id = $1`,
      [id],
    );
    expect(ov).toEqual({ n: 230, distinct_ids: 230, with_ref: 230, provisional: 230 });
    // Official citations: one edition per cited source (+ the package edition), with their URL and digest.
    for (const s of foundations.release.sources) {
      const ed = await one<{ uri: string; sha256: string | null }>("select uri, sha256 from teka_v2.source_edition where id = $1", [`${id}:${s.key}`]);
      expect(ed).toEqual({ uri: s.url, sha256: s.sha256 ?? null });
    }
    expect((await one<{ n: number }>("select count(*)::int as n from teka_v2.objective_prerequisite where release_id = $1", [id])).n).toBe(foundations.prerequisites.edges.length);

    // Four ordered roles per objective, each in its stated month, positions 1..n per (grade, month).
    const roles = await reader.query<{ role: string; n: number }>("select role, count(*)::int as n from teka_v2.progression_step where release_id = $1 group by role order by role", [id]);
    expect(roles.rows).toEqual(["consolidate", "introduce", "practice", "revise"].map((role) => ({ role, n: 230 })));
    const gaps = await one<{ n: number }>(
      `select count(*)::int as n from (select grade_code, month, max(position) as mx, count(*) as c from teka_v2.progression_step where release_id = $1 group by grade_code, month) t where mx <> c`,
      [id],
    );
    expect(gaps.n).toBe(0);
    const months = await one<{ n: number }>(
      `select count(*)::int as n from teka_v2.progression_step s join teka_v2.objective_version v on v.id = s.objective_version_id
        where s.release_id = $1 and s.month <> v.metadata->'progression'->>s.role`,
      [id],
    );
    expect(months.n).toBe(0);
    const byGrade = await reader.query<{ grade_code: string; n: number }>("select grade_code, count(*)::int as n from teka_v2.objective_version where release_id = $1 group by grade_code order by grade_code", [id]);
    expect(byGrade.rows.reduce((a, r) => a + r.n, 0)).toBe(230);
    expect(byGrade.rows.map((r) => r.grade_code).sort()).toEqual([...foundations.release.gradeCodes].sort());

    // Grades are data rows; the calendar is one immutable version with bound settings.
    expect((await reader.query("select code from teka_v2.grade where code = any($1::text[])", [foundations.release.gradeCodes])).rowCount).toBe(foundations.release.gradeCodes.length);
    const cal = await one<{ n: number; s: string; e: string; schema: string }>(
      `select count(*)::int as n, min(year_start)::text as s, max(year_end)::text as e, min(settings->>'schema') as schema
         from teka_v2.calendar_profile_version where release_id = $1`,
      [id],
    );
    expect(cal).toEqual({ n: 1, s: "2026-09-01", e: "2027-07-02", schema: CALENDAR_SCHEMA });

    // Scheduling capacity is not content: nothing else exists.
    const c = await counts();
    for (const t of ["media_asset", "media_asset_version", "media_review", "lesson", "lesson_version", "lesson_media", "daily_assignment", "published_release"]) expect(c[t], t).toBe(0);
  });

  it("a repeated identical import writes nothing", async () => {
    const before = await counts();
    const again = await importV2Package(db.migratorUrl, foundationsPackageFromParts(clone(parts)), { env: ENV });
    expect(again.status).toBe("unchanged");
    expect(again.packageSha256).toBe(result.packageSha256);
    expect(await counts()).toEqual(before);
  });

  it("the same release with changed bytes is refused (immutable versions are never replaced)", async () => {
    const before = await counts();
    const changed = clone(parts);
    const doc = changed.objectivesDocument as { objectives: { objective: string }[] };
    doc.objectives[0]!.objective = `${doc.objectives[0]!.objective} changed`;
    expect((await importError(importV2Package(db.migratorUrl, foundationsPackageFromParts(changed), { env: ENV }))).code).toBe("version_conflict");
    const bytesOnly = clone(parts);
    bytesOnly.sourceFiles = bytesOnly.sourceFiles.map((f, i) => (i === 0 ? { ...f, sha256: HEX("0") } : f));
    expect((await importError(importV2Package(db.migratorUrl, foundationsPackageFromParts(bytesOnly), { env: ENV }))).code).toBe("version_conflict");
    expect(await counts()).toEqual(before);
  });
});

describe("V2 fictional fixture package (lessons, media, assignments)", () => {
  const A = "fixture-v2-import-a";
  let inputA: ReturnType<typeof fixtureInput>;
  let pkgA: V2ImportPackage;

  beforeAll(() => {
    inputA = fixtureInput({ releaseId: A, tag: "A", lessonBase: 9000, mediaStatus: "approved", foundations });
    pkgA = fixturePackageFromInput(inputA);
  });

  it("refuses a canonical lesson and an ineligible date before committing anything", async () => {
    const canonical = clone(inputA);
    (canonical.lessons[0] as { contentOrigin: string }).contentOrigin = "canonical";
    expect(syncError(() => fixturePackageFromInput(canonical)).code).toBe("validation_failed");

    const before = await counts();
    const weekend = clone(inputA);
    weekend.assignments[0]!.assignments.push({ date: "2026-09-05", slot: 1, lesson: { lessonId: inputA.lessons[0]!.lessonId, version: 1 } });
    const e = await importError(importV2Package(db.migratorUrl, fixturePackageFromInput(weekend), { env: ENV }));
    expect(e.code).toBe("validation_failed");
    expect(e.message).toContain("date_not_eligible");
    expect(await counts()).toEqual(before);
  });

  it("refuses assignments on the unpublished provisional foundations calendar before writing (reference_unpublished)", async () => {
    const before = await counts();
    const parent = foundations.calendar!.config;
    const d = fixtureInput({ releaseId: "fixture-v2-import-d", tag: "D", lessonBase: 9200, mediaStatus: "approved", foundations, calendar: "foundations" });
    expect(d.calendar).toBeNull();
    const e = await importError(importV2Package(db.migratorUrl, fixturePackageFromInput(d), { env: ENV }));
    expect(e.code).toBe("reference_unpublished");
    expect(e.message).toContain(`calendar ${parent.id}@${parent.version} (owned by draft release ${foundations.release.releaseId})`);
    expect(await counts()).toEqual(before);
    // The provisional foundations release is never published (nor approved) to make such a reference pass.
    expect((await one<{ status: string }>("select status from teka_v2.curriculum_release where id = $1", [foundations.release.releaseId])).status).toBe("draft");
  });

  it("imports a draft release: two lesson versions share a template, one lesson version serves two eligible dates", async () => {
    const r = await importV2Package(db.migratorUrl, pkgA, { env: ENV });
    expect(r.status).toBe("imported");
    expect(r.releaseStatus).toBe("draft");
    expect(r.insertedGrades).toEqual(["ZX"]);
    expect(r.counts).toMatchObject({ objectives: 2, lessonVersions: 2, media: 3, mediaDecisions: 3, assignments: 3, lessonMedia: 6 });
    // Every referenced version is the release's own: its calendar, lessons and media (nothing reused across releases).
    expect(r.reused).toEqual({ calendars: [], media: [], lessons: [] });
    const cal = await one<{ profile_id: string; version_no: number; owner: string }>(
      "select profile_id, version_no, release_id as owner from teka_v2.calendar_profile_version where release_id = $1",
      [A],
    );
    expect(cal).toEqual({ profile_id: `${A}-cal`, version_no: 1, owner: A });
    const foreign = await one<{ n: number }>(
      `select count(*)::int as n from teka_v2.daily_assignment a
         join teka_v2.calendar_profile_version cv on cv.id = a.calendar_profile_version_id
         join teka_v2.lesson_version lv on lv.id = a.lesson_version_id
        where a.release_id = $1 and (cv.release_id <> a.release_id or lv.release_id <> a.release_id)`,
      [A],
    );
    expect(foreign.n).toBe(0);

    const tpl = await reader.query<{ template_ref: string; n: number }>("select template_ref, count(*)::int as n from teka_v2.lesson_version where release_id = $1 group by template_ref", [A]);
    expect(tpl.rows).toEqual([{ template_ref: "listen-and-choose/1", n: 2 }]);
    const reuse = await reader.query<{ lesson_id: string; dates: string[]; versions: number }>(
      `select lv.lesson_id, array_agg(a.assignment_date::text order by a.assignment_date) as dates, count(distinct lv.id)::int as versions
         from teka_v2.daily_assignment a join teka_v2.lesson_version lv on lv.id = a.lesson_version_id
        where a.release_id = $1 group by lv.lesson_id order by lv.lesson_id`,
      [A],
    );
    expect(reuse.rows).toEqual([
      { lesson_id: "LSN2-PS-9001", dates: ["2026-09-01", "2026-09-02"], versions: 1 },
      { lesson_id: "LSN2-PS-9002", dates: ["2026-09-03"], versions: 1 },
    ]);
    // The lesson content is dateless; the dates live only in the assignments.
    expect((await one<{ n: number }>("select count(*)::int as n from teka_v2.lesson_version where release_id = $1 and content::text ~ '2026-09-0[123]'", [A])).n).toBe(0);
    const reviews = await reader.query<{ status: string; decided_by: string }>(
      "select r.status, r.decided_by from teka_v2.media_review r join teka_v2.media_asset_version v on v.id = r.media_version_id where v.release_id = $1",
      [A],
    );
    expect(reviews.rows).toHaveLength(3);
    expect(reviews.rows.every((x) => x.status === "approved" && x.decided_by === "fixture-owner@2026-11-30")).toBe(true);
    const zx = await one<{ display_name: string; active: boolean }>("select display_name, active from teka_v2.grade where code = 'ZX'");
    expect(zx).toEqual({ display_name: "Section fictive", active: false });
  });

  it("re-import is unchanged; a changed lesson under the same version is refused; another release cannot replace it", async () => {
    const before = await counts();
    expect((await importV2Package(db.migratorUrl, fixturePackageFromInput(clone(inputA)), { env: ENV })).status).toBe("unchanged");
    const changed = clone(inputA);
    changed.lessons[0]!.titleFr = "Leçon fictive modifiée";
    expect((await importError(importV2Package(db.migratorUrl, fixturePackageFromInput(changed), { env: ENV }))).code).toBe("version_conflict");
    // A NEW release naming the same immutable lesson / media versions with other content is refused.
    const other = fixtureInput({ releaseId: "fixture-v2-import-c", tag: "A", lessonBase: 9000, mediaStatus: "approved", foundations });
    expect((await importError(importV2Package(db.migratorUrl, fixturePackageFromInput(other), { env: ENV }))).code).toBe("immutable_conflict");
    expect(await counts()).toEqual(before);
  });

  it("a second release gets new objective versions; unapproved media stay visibly unapproved and block publication", async () => {
    const B = "fixture-v2-import-b";
    const pkgB = fixturePackageFromInput(fixtureInput({ releaseId: B, tag: "B", lessonBase: 9100, mediaStatus: "in_review", foundations }));
    expect((await importError(importV2Package(db.migratorUrl, pkgB, { env: ENV, publish: true }))).code).toBe("publication_refused");
    const r = await importV2Package(db.migratorUrl, pkgB, { env: ENV });
    expect(r).toMatchObject({ status: "imported", releaseStatus: "draft", insertedGrades: [] });
    const versions = await reader.query<{ release_id: string; version_no: number }>("select release_id, version_no from teka_v2.objective_version where objective_id = 'FIX.TEST.PS.01' order by version_no");
    expect(versions.rows).toEqual([
      { release_id: A, version_no: 1 },
      { release_id: B, version_no: 2 },
    ]);
    const pending = await one<{ versions: number; reviews: number }>(
      `select count(*)::int as versions, count(r.media_version_id)::int as reviews
         from teka_v2.media_asset_version v left join teka_v2.media_review r on r.media_version_id = v.id where v.release_id = $1`,
      [B],
    );
    expect(pending).toEqual({ versions: 3, reviews: 0 });
  });

  it("publishes the approved fictional fixture only through B's publish_release (refused when absent)", async () => {
    const support = await publicationSupport(reader);
    if (support === null) {
      const before = await counts();
      expect((await importError(importV2Package(db.migratorUrl, pkgA, { env: ENV, publish: true }))).code).toBe("publication_unsupported");
      expect(await counts()).toEqual(before);
      expect((await one<{ status: string }>("select status from teka_v2.curriculum_release where id = $1", [A])).status).toBe("draft");
      return;
    }
    const r = await importV2Package(db.migratorUrl, pkgA, { env: ENV, publish: true });
    expect(r).toMatchObject({ status: "unchanged", releaseStatus: "published" });
    expect((await one<{ release_id: string }>("select release_id from teka_v2.published_release where academic_year_id = '2026-2027'")).release_id).toBe(A);
    // Idempotent afterwards; the operational release stays draft and carries no approval.
    expect((await importV2Package(db.migratorUrl, pkgA, { env: ENV, publish: true })).status).toBe("unchanged");
    expect((await one<{ status: string }>("select status from teka_v2.curriculum_release where id = $1", [foundations.release.releaseId])).status).toBe("draft");
  });
});
