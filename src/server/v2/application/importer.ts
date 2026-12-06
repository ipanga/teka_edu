/**
 * TEKA-V2-P02-C3 trusted V2 data importer (library). Runs as the teka_migrator role, on a DISPOSABLE local test
 * database only, in ONE transaction per package. Never wired to the app, a route or production.
 *
 * Boundary (checked before any connection, fail closed):
 *   - TEKA_ENV is exactly "test" or "ci" (production, local, absent, anything else: refused);
 *   - the C1 gate canUseV2Foundations() holds for the migrator URL (TEKA_V2_FOUNDATION=fixture, local host, no query /
 *     fragment, disposable teka_test_* / teka_e2e_* name), then assertLocalDatabaseUrl + assertDisposableDatabaseName
 *     again here, and the URL user is teka_migrator;
 *   - once connected: current_user = session_user = teka_migrator (not a superuser) and current_database() is the
 *     validated disposable name; the teka_v2 schema (migration 0024) exists.
 *
 * One package = one curriculum release (draft). Flow, inside one transaction under the advisory lock teka.v2.import.v1:
 *   - the release does not exist: every reference is validated (pure contracts + A's planning rules, then the database
 *     preflight: grades, academic year, calendars, reused immutable versions, then cross-release references: a
 *     calendar / media / lesson version owned by ANOTHER release is usable only once that release is published,
 *     the 0024 teka_v2.release_usable rule, refused as reference_unpublished), every row is inserted, the stored
 *     state is read back and compared, then commit;
 *   - the release exists with the SAME package digest: the same read-back comparison; nothing is written ("unchanged");
 *   - the release exists with ANOTHER digest: refused (version_conflict). An immutable version is never updated,
 *     replaced or deleted: a changed package needs a new release id / version.
 * The package digest is stored in the release's own source_edition row "<releaseId>:package" (sha256 column).
 *
 * Draft-only by default: publication happens only on explicit request, for a FICTIONAL fixture package whose lesson
 * media are all approved, through B's teka_v2.publish_release() when that function exists (else refused).
 * The operational foundations package carries no lesson, no media and no approval: it can never publish.
 *
 * No SQL parameter, row value, URL or secret is ever printed; errors name the failed check (and record ids at most).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { z } from "zod";
import { assertDisposableDatabaseName, assertLocalDatabaseUrl, LocalGuardError, type DatabaseTarget } from "@/server/config/local-guards";
import { canUseV2Foundations } from "@/server/v2/feature";
import { buildSlotGrid, eligibleDates, expandCalendar, type ExpandedCalendar } from "@/server/v2/planning/calendar";
import { CalendarTableError, compareWithCalendarTable, parseCalendarTable } from "@/server/v2/planning/calendar-table";
import { attachPrerequisites, checkCurriculumIntegrity } from "@/server/v2/planning/curriculum";
import { activityMediaUses, lessonPlanIssues } from "@/server/v2/planning/lessons";
import { gradeStageProgression } from "@/server/v2/planning/progression";
import { scheduleIssues } from "@/server/v2/planning/schedule";
import { objectivesFromSource, objectivesSourceDocument, releaseCitationIssues } from "@/server/v2/planning/source-documents";
import { CALENDAR_OVERRIDES_SCHEMA, CALENDAR_SCHEMA, calendarConfig, calendarRef, type CalendarConfig, type CalendarRef } from "@/shared/contracts/v2/calendar";
import { duplicatesOf } from "@/shared/contracts/v2/common";
import {
  contentPath,
  CURRICULUM_RELEASE_SCHEMA,
  curriculumObjective,
  curriculumRelease,
  PREREQUISITE_SET_SCHEMA,
  prerequisiteSet,
  type CurriculumObjective,
  type CurriculumRelease,
  type PrerequisiteSet,
} from "@/shared/contracts/v2/curriculum";
import { GRADE_REGISTRY_SCHEMA, gradeCode, gradeRegistry, type GradeRegistry } from "@/shared/contracts/v2/grades";
import { LEARNING_SCHEDULE_SCHEMA, LESSON_PLAN_SCHEMA, learningSchedule, lessonAssignment, lessonPlan, lessonRefKey, MAX_SLOTS_PER_DAY, type LessonPlan } from "@/shared/contracts/v2/lessons";
import { mediaMetadata, mediaRefKey, type MediaMetadata } from "@/shared/contracts/v2/media";
import { TEMPLATE_REGISTRY } from "@/shared/contracts/v2/templates";

/* ------------------------------------------------------------------ constants and errors */

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
export const FOUNDATIONS_DIR = "content/v2/foundations";
export const V2_IMPORT_LOCK = "teka.v2.import.v1";
export const V2_IMPORTER_VERSION = "teka-v2-importer/1";
export const V2_PACKAGE_DIGEST_SCHEMA = "teka-v2-import-package/1";
export const V2_FIXTURE_PACKAGE_SCHEMA = "teka-v2-fixture-package/1";
export const V2_OBJECTIVE_METADATA_SCHEMA = "teka-v2-objective-metadata/1";
export const V2_IMPORT_ACTOR = "teka-v2-import";
export const V2_MIGRATOR_ROLE = "teka_migrator";

/** Reference expectations of the preplaced foundations sources (checked by the CLI and the integration test). */
export const V2_FOUNDATIONS_REFERENCE = {
  objectives: 230,
  calendarDays: 305,
  eligibleDefault: 213,
  eligibleExcludingVacation: 189,
  /** (grade, date) scheduling CAPACITY of September 2026 (22 eligible dates x 3 grades), not lesson content. */
  firstMonthSlotCapacity: 66,
} as const;

export type V2ImportErrorCode =
  | "environment_refused"
  | "connection_refused"
  | "source_missing"
  | "source_invalid"
  | "validation_failed"
  | "academic_year_mismatch"
  | "grade_conflict"
  | "immutable_conflict"
  | "reference_unpublished"
  | "version_conflict"
  | "publication_refused"
  | "publication_unsupported"
  | "stored_state_tampered"
  | "import_failed";

export class V2ImportError extends Error {
  constructor(
    readonly code: V2ImportErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "V2ImportError";
  }
}

/** Function declaration (not an arrow): TypeScript narrows after a call only for declared `never` functions. */
function fail(code: V2ImportErrorCode, message: string): never {
  throw new V2ImportError(code, message);
}
const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const summarize = (issues: readonly string[]) => `${issues.length} issue(s): ${issues.slice(0, 12).join("; ")}${issues.length > 12 ? "; ..." : ""}`;

/** Deterministic JSON (sorted keys, undefined members dropped): digests and read-back comparisons. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

/** Plain JSON copy (drops undefined members), as jsonb will store it. */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function parseOrThrow<S extends z.ZodType>(schema: S, value: unknown, what: string, code: V2ImportErrorCode = "source_invalid"): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) fail(code, `${what}: ${summarize(r.error.issues.map((i) => `${i.path.map(String).join(".") || "(root)"}:${i.message}`))}`);
  return (r as { data: z.output<S> }).data;
}

/* ------------------------------------------------------------------ package model */

export type V2SourceFile = { path: string; bytes: number; sha256: string };

/** Dated use of reusable lesson versions on ONE calendar version for ONE grade (release scope, not household). */
export const v2AssignmentGroup = z.strictObject({
  calendar: calendarRef,
  grade: gradeCode,
  slotsPerDay: z.number().int().min(1).max(MAX_SLOTS_PER_DAY),
  assignments: z.array(lessonAssignment).min(1).max(400),
});
export type V2AssignmentGroup = z.infer<typeof v2AssignmentGroup>;

/**
 * A validated import package. "foundations": the preplaced sources (objectives, prerequisites, grades, calendar), no
 * lesson, media or assignment. "fixture": a small, explicitly supplied FICTIONAL package (tests only).
 */
export type V2ImportPackage = {
  kind: "foundations" | "fixture";
  sourceFiles: V2SourceFile[];
  grades: GradeRegistry;
  release: CurriculumRelease;
  objectives: CurriculumObjective[];
  prerequisites: PrerequisiteSet;
  /** A calendar version introduced by this release (with its reference-table witness counts), or null. */
  calendar: { config: CalendarConfig; witnessRows: number | null } | null;
  media: MediaMetadata[];
  lessons: LessonPlan[];
  assignments: V2AssignmentGroup[];
};

/** The explicit fixture input (small, fictional, bounded). No file is read; nothing here is canonical content. */
export const v2FixturePackageInput = z.strictObject({
  schema: z.literal(V2_FIXTURE_PACKAGE_SCHEMA),
  fictional: z.literal(true),
  grades: gradeRegistry,
  release: curriculumRelease,
  objectives: z.array(curriculumObjective).min(1).max(40),
  prerequisites: prerequisiteSet,
  calendar: calendarConfig.nullable(),
  media: z.array(mediaMetadata).max(40),
  lessons: z.array(lessonPlan).max(20),
  assignments: z.array(v2AssignmentGroup).max(8),
});
export type V2FixturePackageInput = z.input<typeof v2FixturePackageInput>;

export function fixturePackageFromInput(input: unknown): V2ImportPackage {
  const p = parseOrThrow(v2FixturePackageInput, input, "fixture package", "validation_failed");
  const pkg: V2ImportPackage = {
    kind: "fixture",
    sourceFiles: [],
    grades: p.grades,
    release: p.release,
    objectives: p.objectives,
    prerequisites: p.prerequisites,
    calendar: p.calendar ? { config: p.calendar, witnessRows: null } : null,
    media: p.media,
    lessons: p.lessons,
    assignments: p.assignments,
  };
  const issues = packageIssues(pkg);
  if (issues.length > 0) fail("validation_failed", summarize(issues));
  return pkg;
}

/* ------------------------------------------------------------------ foundations sources (A's documents) */

/** The raw foundations documents (as read from content/v2/foundations, or supplied by a test). */
export type FoundationsParts = {
  grades: unknown;
  release: unknown;
  objectivesDocument: unknown;
  prerequisites: unknown;
  calendar: unknown;
  calendarTable: string;
  sourceFiles: V2SourceFile[];
};

function readContent(root: string, rel: string): { text: string; file: V2SourceFile } {
  if (!contentPath.safeParse(rel).success) fail("source_invalid", `not a controlled content path: ${rel}`);
  let bytes: Buffer;
  try {
    bytes = readFileSync(path.join(root, rel));
  } catch {
    return fail("source_missing", `cannot read ${rel}`);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail("source_invalid", `${rel} is not valid UTF-8`);
  }
  return { text, file: { path: rel, bytes: bytes.length, sha256: sha256(bytes) } };
}

function parseJson(text: string, rel: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail("source_invalid", `${rel} is not valid JSON`);
  }
}

/**
 * Reads A's foundations documents. Release, grade registry and calendar config are found by their `schema` member
 * among the JSON files of `dir` (exactly one each) unless named explicitly; the release names the objectives and
 * prerequisite documents; the calendar names its reference table. Every file read is recorded (bytes + SHA-256).
 */
export function readFoundationsParts(root: string = REPO_ROOT, opts: { dir?: string; release?: string; grades?: string; calendar?: string } = {}): FoundationsParts {
  const dir = opts.dir ?? FOUNDATIONS_DIR;
  let names: string[];
  try {
    names = readdirSync(path.join(root, dir))
      .filter((n) => n.endsWith(".json"))
      .sort(cmp);
  } catch {
    return fail("source_missing", `cannot list ${dir}`);
  }
  const bySchema = new Map<string, string[]>();
  for (const n of names) {
    const rel = `${dir}/${n}`;
    const doc = parseJson(readContent(root, rel).text, rel);
    const schema = doc !== null && typeof doc === "object" && typeof (doc as { schema?: unknown }).schema === "string" ? (doc as { schema: string }).schema : "";
    bySchema.set(schema, [...(bySchema.get(schema) ?? []), rel]);
  }
  const pick = (explicit: string | undefined, schema: string, what: string): string => {
    if (explicit) return explicit;
    const found = bySchema.get(schema) ?? [];
    if (found.length === 0) fail("source_missing", `no ${what} document (${schema}) under ${dir}`);
    if (found.length > 1) fail("source_invalid", `several ${what} documents under ${dir}; name one explicitly`);
    return found[0]!;
  };
  const files: V2SourceFile[] = [];
  const load = (rel: string) => {
    const r = readContent(root, rel);
    files.push(r.file);
    return r.text;
  };
  const releasePath = pick(opts.release, CURRICULUM_RELEASE_SCHEMA, "curriculum release");
  const release = parseJson(load(releasePath), releasePath);
  const docs = parseOrThrow(curriculumRelease, release, releasePath).documents;
  const gradesPath = pick(opts.grades, GRADE_REGISTRY_SCHEMA, "grade registry");
  const calendarPath = pick(opts.calendar, CALENDAR_SCHEMA, "calendar config");
  const calendar = parseJson(load(calendarPath), calendarPath);
  const tablePath = parseOrThrow(calendarConfig, calendar, calendarPath).provenance.referenceTable;
  const prerequisites = parseJson(load(docs.prerequisites), docs.prerequisites);
  if ((prerequisites as { schema?: unknown } | null)?.schema !== PREREQUISITE_SET_SCHEMA) fail("source_invalid", `${docs.prerequisites} is not a ${PREREQUISITE_SET_SCHEMA} document`);
  return {
    release,
    grades: parseJson(load(gradesPath), gradesPath),
    objectivesDocument: parseJson(load(docs.objectives), docs.objectives),
    prerequisites,
    calendar,
    calendarTable: load(tablePath),
    sourceFiles: files,
  };
}

/** Validates the foundations documents (A's contracts and rules) into an import package; throws on any issue. */
export function foundationsPackageFromParts(parts: FoundationsParts): V2ImportPackage {
  const grades = parseOrThrow(gradeRegistry, parts.grades, "grade registry");
  const release = parseOrThrow(curriculumRelease, parts.release, "curriculum release");
  const doc = parseOrThrow(objectivesSourceDocument, parts.objectivesDocument, "objectives document");
  const prerequisites = parseOrThrow(prerequisiteSet, parts.prerequisites, "prerequisite set");
  const config = parseOrThrow(calendarConfig, parts.calendar, "calendar config");
  let rows: ReturnType<typeof parseCalendarTable>;
  try {
    rows = parseCalendarTable(parts.calendarTable);
  } catch (e) {
    return fail("source_invalid", `calendar reference table: ${e instanceof CalendarTableError ? e.message : "unreadable"}`);
  }
  const issues: string[] = [...releaseCitationIssues(doc, release)];
  const converted = objectivesFromSource(doc, release);
  issues.push(...converted.issues);
  if (converted.objectives.length !== doc.objectives.length) issues.push(`objectives_converted:${converted.objectives.length}/${doc.objectives.length}`);
  const objectives = attachPrerequisites(converted.objectives, prerequisites.edges);
  if (config.defaultVacationPolicy !== "recommend") issues.push("calendar_default_policy_not_recommend");
  const byDefault = expandCalendar(config);
  const excluding = expandCalendar(config, { schema: CALENDAR_OVERRIDES_SCHEMA, calendar: { id: config.id, version: config.version }, vacationPolicy: "exclude", exceptions: [] });
  issues.push(...compareWithCalendarTable(byDefault, excluding, rows).map((i) => `calendar_table:${i}`));
  const pkg: V2ImportPackage = {
    kind: "foundations",
    sourceFiles: [...parts.sourceFiles].sort((a, b) => cmp(a.path, b.path)),
    grades,
    release,
    objectives,
    prerequisites,
    calendar: { config, witnessRows: rows.length },
    media: [],
    lessons: [],
    assignments: [],
  };
  issues.push(...packageIssues(pkg));
  if (issues.length > 0) fail("validation_failed", summarize(issues));
  return pkg;
}

/** Reads and validates the preplaced foundations package (operational path: draft-only, no lesson, no media). */
export function readFoundationsPackage(root: string = REPO_ROOT, opts: Parameters<typeof readFoundationsParts>[1] = {}): V2ImportPackage {
  return foundationsPackageFromParts(readFoundationsParts(root, opts));
}

/* ------------------------------------------------------------------ pure validation */

const DB_RELEASE_ID = /^[a-z0-9][a-z0-9._-]{2,79}$/;
/** Approximate bound of the jsonb text form (jsonb adds a space after ':' and ','). */
const jsonbSize = (v: unknown) => Math.ceil(Buffer.byteLength(JSON.stringify(v)) * 1.25);

/** Template reference stored with a lesson version: its first activity's template, e.g. "listen-and-choose/1". */
export function lessonTemplateRef(l: LessonPlan): string {
  const t = TEMPLATE_REGISTRY[l.activities[0]!.template];
  return `${t.key.replace(/_/g, "-")}/${t.version}`;
}
export const LESSON_SCHEMA_REF = LESSON_PLAN_SCHEMA;

/** Every package-level issue that needs no database (empty = consistent). */
export function packageIssues(pkg: V2ImportPackage): string[] {
  const issues: string[] = [];
  const { release } = pkg;
  if (!DB_RELEASE_ID.test(release.releaseId)) issues.push("release_id_not_storable");
  // A's CurriculumIssue is { code, ref }: flattened to one bounded "code:ref" string (ref is a record id or short key).
  for (const i of checkCurriculumIntegrity({ grades: pkg.grades, release, objectives: pkg.objectives, prerequisites: pkg.prerequisites })) {
    issues.push(`${i.code.slice(0, 64)}:${i.ref.slice(0, 160)}`);
  }
  if (pkg.calendar && pkg.calendar.config.academicYear !== release.academicYear) issues.push("calendar_academic_year_mismatch");
  for (const o of pkg.objectives) if (jsonbSize(objectiveMetadata(o, pkg.prerequisites)) > 16384) issues.push(`objective_metadata_too_large:${o.id}`);
  if (pkg.calendar && jsonbSize(pkg.calendar.config) > 65536) issues.push("calendar_settings_too_large");

  if (pkg.kind !== "fixture" && (pkg.media.length > 0 || pkg.lessons.length > 0 || pkg.assignments.length > 0)) issues.push("lessons_media_assignments_require_fixture_package");

  for (const k of duplicatesOf(pkg.media.map(mediaRefKey))) issues.push(`duplicate_media:${k}`);
  for (const m of pkg.media) {
    const ref = mediaRefKey(m);
    if (m.scope.releaseId !== release.releaseId) issues.push(`media_other_release:${ref}`);
    for (const g of m.scope.grades) if (!release.gradeCodes.includes(g)) issues.push(`media_grade_not_in_release:${ref}:${g}`);
    if (m.review.status === "withdrawn") issues.push(`media_withdrawn:${ref}`);
    if ((m.review.status === "approved" || m.review.status === "rejected") && pkg.kind !== "fixture") issues.push(`media_decision_requires_fixture:${ref}`);
    if (jsonbSize(m) > 16384) issues.push(`media_metadata_too_large:${ref}`);
  }

  const objectives = new Map(pkg.objectives.map((o) => [o.id, o]));
  for (const k of duplicatesOf(pkg.lessons.map(lessonRefKey))) issues.push(`duplicate_lesson:${k}`);
  for (const l of pkg.lessons) {
    const ref = lessonRefKey(l);
    if (l.contentOrigin !== "test_fixture") issues.push(`canonical_lesson_refused:${ref}`);
    for (const i of lessonPlanIssues(l, { release, grades: pkg.grades, objectives, media: pkg.media })) issues.push(`lesson:${ref}:${i}`);
    if (jsonbSize(l) > 262144) issues.push(`lesson_content_too_large:${ref}`);
  }
  return issues;
}

/** Assignment issues against the resolved calendars (A's schedule rules; dates eligible under the default policy). */
export function assignmentIssues(pkg: V2ImportPackage, calendars: ReadonlyMap<string, CalendarConfig>): string[] {
  const issues: string[] = [];
  const cells = pkg.assignments.flatMap((g) => g.assignments.map((a) => `${g.calendar.id}@${g.calendar.version}#${g.grade}#${a.date}#${a.slot}`));
  for (const k of duplicatesOf(cells)) issues.push(`duplicate_assignment:${k}`);
  pkg.assignments.forEach((g, i) => {
    const at = `group${i + 1}`;
    const config = calendars.get(calendarKey(g.calendar));
    if (!config) {
      issues.push(`${at}:unknown_calendar:${calendarKey(g.calendar)}`);
      return;
    }
    if (config.academicYear !== pkg.release.academicYear) issues.push(`${at}:calendar_other_academic_year`);
    if (!pkg.release.gradeCodes.includes(g.grade)) issues.push(`${at}:grade_not_in_release:${g.grade}`);
    const schedule = learningSchedule.safeParse({
      schema: LEARNING_SCHEDULE_SCHEMA,
      scheduleId: "release-import",
      calendar: g.calendar,
      vacationPolicy: config.defaultVacationPolicy,
      timeZone: config.jurisdictionTimeZones[0],
      releaseId: pkg.release.releaseId,
      grade: g.grade,
      slotsPerDay: g.slotsPerDay,
      assignments: g.assignments,
    });
    if (!schedule.success) {
      for (const e of schedule.error.issues) issues.push(`${at}:${e.path.map(String).join(".")}:${e.message}`);
      return;
    }
    for (const e of scheduleIssues(schedule.data, { calendar: expandCalendar(config), lessons: pkg.lessons })) issues.push(`${at}:${e}`);
  });
  return issues;
}

const calendarKey = (r: CalendarRef) => `${r.id}@${r.version}`;

/** Stable digest of the package: source file digests plus the validated content (any changed byte changes it). */
export function packageDigest(pkg: V2ImportPackage): string {
  return sha256(
    canonicalJson({
      schema: V2_PACKAGE_DIGEST_SCHEMA,
      kind: pkg.kind,
      sourceFiles: [...pkg.sourceFiles].sort((a, b) => cmp(a.path, b.path)),
      grades: pkg.grades,
      release: pkg.release,
      objectives: [...pkg.objectives].sort((a, b) => cmp(a.id, b.id)),
      prerequisites: pkg.prerequisites,
      calendar: pkg.calendar?.config ?? null,
      media: pkg.media,
      lessons: pkg.lessons,
      assignments: pkg.assignments,
    }),
  );
}

/* ------------------------------------------------------------------ row plan */

type Row = Record<string, unknown>;

function objectiveMetadata(o: CurriculumObjective, set: PrerequisiteSet): Row {
  return plain({
    schema: V2_OBJECTIVE_METADATA_SCHEMA,
    developmentalBand: o.developmentalBand,
    applicability: o.applicability,
    citation: o.citation,
    entryNote: o.entryNote,
    prerequisites: set.edges
      .filter((e) => e.dependentId === o.id)
      .sort((a, b) => cmp(a.prerequisiteId, b.prerequisiteId))
      .map((e) => ({ prerequisiteId: e.prerequisiteId, basis: e.basis, review: e.review })),
    progression: o.progression,
    evidence: o.evidence,
    review: o.review,
  });
}

type Plan = {
  digest: string;
  release: Row & { id: string; academic_year_id: string; year_start: string; year_end: string; label: string };
  grades: Row[];
  sourceEditions: Row[];
  sourceReferences: Row[];
  objectives: Row[];
  prerequisites: Row[];
  progression: Row[];
  calendars: Row[];
  media: (Row & { asset_id: string; version_no: number })[];
  mediaReviews: Row[];
  lessons: (Row & { lesson_id: string; version_no: number; grade_code: string })[];
  lessonMedia: Row[];
  assignments: Row[];
};

export const packageEditionId = (releaseId: string) => `${releaseId}:package`;

function buildPlan(pkg: V2ImportPackage, digest: string, year: { start: string; end: string }): Plan {
  const r = pkg.release;
  const id = r.releaseId;
  const sourceEditions: Row[] = r.sources.map((s) => ({
    id: `${id}:${s.key}`,
    title: `${s.key}: ${s.pagination ?? s.anchor ?? "cited source"}`.slice(0, 300),
    publisher: new URL(s.url).hostname,
    edition_label: `citation v${s.citationVersion}`,
    published_on: null,
    uri: s.url,
    sha256: s.sha256 ?? null,
  }));
  sourceEditions.push({ id: packageEditionId(id), title: "Teka V2 import package", publisher: "Teka Edu", edition_label: `${pkg.kind}; ${V2_IMPORTER_VERSION}`, published_on: null, uri: null, sha256: digest });

  const pairs = [...new Set(pkg.objectives.map((o) => `${o.citation.sourceKey}\u0000${o.citation.anchor}`))].sort(cmp);
  const refId = new Map<string, string>();
  const perKey = new Map<string, number>();
  const sourceReferences: Row[] = pairs.map((p) => {
    const [key, anchor] = p.split("\u0000") as [string, string];
    const n = (perKey.get(key) ?? 0) + 1;
    perKey.set(key, n);
    const rid = `${id}:${key}:r${String(n).padStart(3, "0")}`;
    refId.set(p, rid);
    return { id: rid, source_edition_id: `${id}:${key}`, locator: anchor };
  });

  const objectives = pkg.objectives.map((o) => ({
    objective_id: o.id,
    grade_code: o.grade,
    source_reference_id: refId.get(`${o.citation.sourceKey}\u0000${o.citation.anchor}`)!,
    family: o.family,
    statement: o.statement,
    metadata: objectiveMetadata(o, pkg.prerequisites),
  }));
  const prerequisites = pkg.prerequisites.edges.map((e) => ({ dependent: e.dependentId, prerequisite: e.prerequisiteId }));
  const progression: Row[] = [];
  for (const grade of r.gradeCodes) {
    for (const m of gradeStageProgression(pkg.objectives, grade).months) {
      m.entries.forEach((e, i) => progression.push({ grade_code: grade, month: m.month, role: e.stage, objective_id: e.objectiveId, position: i + 1 }));
    }
  }
  const calendars: Row[] = pkg.calendar
    ? [{ profile_id: pkg.calendar.config.id, version_no: pkg.calendar.config.version, academic_year_id: r.academicYear, effective_from: pkg.calendar.config.range.start, settings: plain(pkg.calendar.config) }]
    : [];
  const media = pkg.media.map((m) => ({
    asset_id: m.mediaId,
    version_no: m.version,
    sha256: m.sha256,
    media_type: m.mime,
    byte_size: m.bytes,
    width: m.kind === "illustration" ? m.widthPx : null,
    height: m.kind === "illustration" ? m.heightPx : null,
    metadata: plain(m),
  }));
  const mediaReviews: Row[] = pkg.media.flatMap((m) => {
    if (m.review.status !== "approved" && m.review.status !== "rejected") return [];
    const last = m.review.lineage[m.review.lineage.length - 1]!;
    return [{ asset_id: m.mediaId, version_no: m.version, status: m.review.status, decided_by: `fixture-${last.role}@${last.decidedOn}`, note: last.note }];
  });
  const lessons = pkg.lessons.map((l) => ({
    lesson_id: l.lessonId,
    grade_code: l.grade,
    version_no: l.version,
    template_ref: lessonTemplateRef(l),
    schema_ref: lessonSchemaRef(),
    content: plain(l),
  }));
  const lessonMedia: Row[] = pkg.lessons.flatMap((l) =>
    l.activities.flatMap((a) => activityMediaUses(a).map((u) => ({ lesson_id: l.lessonId, lesson_version_no: l.version, slot: `a${a.index}.${u.role}`, asset_id: u.ref.mediaId, media_version_no: u.ref.version }))),
  );
  const assignments: Row[] = pkg.assignments.flatMap((g) =>
    g.assignments.map((a) => ({ profile_id: g.calendar.id, calendar_version_no: g.calendar.version, grade_code: g.grade, assignment_date: a.date, slot: a.slot, lesson_id: a.lesson.lessonId, lesson_version_no: a.lesson.version })),
  );
  return {
    digest,
    release: { id, academic_year_id: r.academicYear, year_start: year.start, year_end: year.end, label: r.releaseVersion },
    grades: pkg.grades.grades.map((g) => ({ code: g.code, display_name: g.labelFr, sort_order: g.ordinal * 10, active: g.status === "active" })),
    sourceEditions,
    sourceReferences,
    objectives,
    prerequisites,
    progression,
    calendars,
    media,
    mediaReviews,
    lessons,
    lessonMedia,
    assignments,
  };
}

/** Schema reference stored with a lesson version ("teka-v2-lesson/1"). */
function lessonSchemaRef(): string {
  return LESSON_SCHEMA_REF;
}

/* ------------------------------------------------------------------ boundary */

type EnvLike = Readonly<Record<string, string | undefined>>;
type Queryable = pg.Client;

/** Every pre-connection check; returns the validated target. Never echoes a value. */
export function assertV2ImportAllowed(migratorUrl: string, env: EnvLike = process.env): DatabaseTarget {
  const tekaEnv = env.TEKA_ENV;
  if (tekaEnv !== "test" && tekaEnv !== "ci") fail("environment_refused", "TEKA_ENV must be exactly 'test' or 'ci' (no other environment, production included, may run the V2 importer)");
  if (!canUseV2Foundations({ TEKA_ENV: tekaEnv, TEKA_V2_FOUNDATION: env.TEKA_V2_FOUNDATION, DATABASE_URL: migratorUrl })) {
    fail("environment_refused", "the V2 foundations gate is closed (TEKA_V2_FOUNDATION=fixture and a local disposable teka_test_*/teka_e2e_* database are required)");
  }
  try {
    const target = assertLocalDatabaseUrl(migratorUrl, "DATABASE_MIGRATOR_URL");
    assertDisposableDatabaseName(target.database);
    if (target.user !== V2_MIGRATOR_ROLE) throw new LocalGuardError(`the V2 importer must run as the ${V2_MIGRATOR_ROLE} role`);
    return target;
  } catch (e) {
    return fail("environment_refused", e instanceof LocalGuardError ? e.message : "invalid database target");
  }
}

/** The ACTUAL connection: role, session role, database, superuser bit, V2 schema present. */
async function assertConnection(c: Queryable, target: DatabaseTarget): Promise<void> {
  const r = await c.query<{ cu: string; su: string; db: string; superuser: boolean | null; v2: boolean }>(
    `select current_user::text as cu, session_user::text as su, current_database()::text as db,
            (select rolsuper from pg_catalog.pg_roles where rolname = current_user) as superuser,
            exists (select 1 from pg_catalog.pg_namespace where nspname = 'teka_v2') as v2`,
  );
  const row = r.rows[0]!;
  if (row.cu !== V2_MIGRATOR_ROLE || row.su !== V2_MIGRATOR_ROLE) fail("connection_refused", `connected role is not ${V2_MIGRATOR_ROLE}`);
  if (row.superuser !== false) fail("connection_refused", "connected role is a superuser");
  if (row.db !== target.database) fail("connection_refused", "connected database differs from the validated target");
  try {
    assertDisposableDatabaseName(row.db);
  } catch {
    fail("connection_refused", "connected database is not a disposable test database");
  }
  if (!row.v2) fail("connection_refused", "schema teka_v2 is absent (migration 0024 not applied)");
}

/* ------------------------------------------------------------------ import */

export type V2ImportResult = {
  status: "imported" | "unchanged";
  releaseId: string;
  releaseStatus: "draft" | "published";
  packageSha256: string;
  insertedGrades: string[];
  reused: { calendars: string[]; media: string[]; lessons: string[] };
  counts: {
    grades: number;
    objectives: number;
    sourceEditions: number;
    sourceReferences: number;
    prerequisiteEdges: number;
    progressionSteps: number;
    media: number;
    mediaDecisions: number;
    lessonVersions: number;
    lessonMedia: number;
    assignments: number;
  };
  /** Witness counts of the calendar this package introduces (capacity only: no lesson is implied). */
  calendar: { days: number; eligibleDefault: number; eligibleExcludingVacation: number; firstMonth: string; firstMonthSlotCapacity: number } | null;
};

export type V2ImportOptions = {
  env?: EnvLike;
  /** Fixture packages only, all lesson media approved, B's publish_release present. Default false (draft). */
  publish?: boolean;
};

export async function importV2Package(migratorUrl: string, pkg: V2ImportPackage, opts: V2ImportOptions = {}): Promise<V2ImportResult> {
  const target = assertV2ImportAllowed(migratorUrl, opts.env ?? process.env);
  const issues = packageIssues(pkg);
  if (issues.length > 0) fail("validation_failed", summarize(issues));
  if (opts.publish) {
    if (pkg.kind !== "fixture" || pkg.lessons.some((l) => l.contentOrigin !== "test_fixture")) fail("publication_refused", "only a fictional fixture package may be published by the importer");
    const used = new Set(pkg.lessons.flatMap((l) => l.activities.flatMap((a) => activityMediaUses(a).map((u) => mediaRefKey(u.ref)))));
    const unapproved = pkg.media.filter((m) => used.has(mediaRefKey(m)) && m.review.status !== "approved").map(mediaRefKey);
    if (unapproved.length > 0) fail("publication_refused", `lesson media not approved: ${unapproved.join(", ")}`);
  }
  const digest = packageDigest(pkg);
  const client = new pg.Client({ connectionString: migratorUrl, application_name: "teka-v2-import" });
  await client.connect();
  try {
    await assertConnection(client, target);
    await client.query("begin");
    try {
      await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [V2_IMPORT_LOCK]);
      const result = await importLocked(client, pkg, digest, opts.publish === true);
      await client.query("commit");
      return result;
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      if (e instanceof V2ImportError) throw e;
      // PostgreSQL refusals: SQLSTATE and message only, never the detail (it may echo a row value).
      const pgCode = (e as { code?: unknown }).code;
      throw new V2ImportError("import_failed", `${typeof pgCode === "string" ? `${pgCode} ` : ""}${e instanceof Error ? e.message : "unknown error"}`);
    }
  } finally {
    await client.end();
  }
}

export type FoundationsDraftExpect = {
  /** The database the caller's own guard already proved (compared with the ACTUAL connection). */
  database: string;
  /** The ACTUAL sealed purpose class the connection must report (public.teka_database_purpose_class()). */
  purpose: "canonical_production" | "canonical_rehearsal";
};

/**
 * Reusable, existing-client, foundations-only DRAFT import. The caller owns the connection, the transaction and its
 * guards (production: scripts/v2/release-lib withProduction); this makes no connection, never begins, commits or rolls
 * back, and never publishes. It refuses unless the client is already inside a transaction, the ACTUAL role is the
 * non-elevated teka_migrator (session and current), the ACTUAL database and sealed purpose equal `expect`, and the
 * package is `foundations` with no lesson, assignment or media. It then takes V2_IMPORT_LOCK (transaction scoped) and
 * runs the same importLocked flow as importV2Package with publish = false. The environment gate of importV2Package is
 * deliberately not applied here: that is the caller's guard. importV2Package behaves exactly as before.
 */
export async function importFoundationsDraftInTransaction(c: Queryable, pkg: V2ImportPackage, expect: FoundationsDraftExpect): Promise<V2ImportResult> {
  if (pkg.kind !== "foundations" || pkg.lessons.length > 0 || pkg.assignments.length > 0 || pkg.media.length > 0) {
    fail("validation_failed", "only a foundations package (no lesson, assignment or media) may use the in-transaction draft import");
  }
  const issues = packageIssues(pkg);
  if (issues.length > 0) fail("validation_failed", summarize(issues));
  // SAVEPOINT is only legal inside a transaction block: proves the caller's transaction (and so the xact-scoped lock below).
  try {
    await c.query("savepoint teka_v2_foundations_draft");
    await c.query("release savepoint teka_v2_foundations_draft");
  } catch {
    fail("connection_refused", "the draft import must run inside the caller's open transaction");
  }
  const r = await c.query<{ cu: string; su: string; db: string; cls: string | null; elevated: boolean | null; v2: boolean }>(
    `select current_user::text as cu, session_user::text as su, current_database()::text as db, public.teka_database_purpose_class()::text as cls,
            (select rolsuper or rolbypassrls from pg_catalog.pg_roles where rolname = current_user) as elevated,
            exists (select 1 from pg_catalog.pg_namespace where nspname = 'teka_v2') as v2`,
  );
  const row = r.rows[0]!;
  if (row.cu !== V2_MIGRATOR_ROLE || row.su !== V2_MIGRATOR_ROLE || row.elevated !== false) fail("connection_refused", `connected role is not the non-elevated ${V2_MIGRATOR_ROLE}`);
  if (row.db !== expect.database) fail("connection_refused", "connected database differs from the expected one");
  if (row.cls !== expect.purpose) fail("connection_refused", `database purpose is not ${expect.purpose}`);
  if (!row.v2) fail("connection_refused", "schema teka_v2 is absent (migration 0024 not applied)");
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [V2_IMPORT_LOCK]);
  try {
    return await importLocked(c, pkg, packageDigest(pkg), false);
  } catch (e) {
    if (e instanceof V2ImportError) throw e;
    const pgCode = (e as { code?: unknown }).code;
    throw new V2ImportError("import_failed", `${typeof pgCode === "string" ? `${pgCode} ` : ""}${e instanceof Error ? e.message : "unknown error"}`);
  }
}

async function importLocked(c: Queryable, pkg: V2ImportPackage, digest: string, publish: boolean): Promise<V2ImportResult> {
  const releaseId = pkg.release.releaseId;
  const existing = (await c.query<{ status: "draft" | "published" }>("select status from teka_v2.curriculum_release where id = $1", [releaseId])).rows[0];
  if (existing) {
    const stored = (await c.query<{ sha256: string | null }>("select sha256 from teka_v2.source_edition where id = $1 and release_id = $2", [packageEditionId(releaseId), releaseId])).rows[0];
    if (!stored || stored.sha256 !== digest) {
      fail("version_conflict", `release ${releaseId} already exists with different package bytes; immutable versions are never replaced (a changed package needs a new release version)`);
    }
  }
  const year = await resolveAcademicYear(c, pkg, !existing);
  const calendars = await resolveCalendars(c, pkg);
  const aIssues = assignmentIssues(pkg, calendars);
  if (aIssues.length > 0) fail("validation_failed", summarize(aIssues));
  const plan = buildPlan(pkg, digest, year);

  let status: V2ImportResult["status"] = "unchanged";
  let insertedGrades: string[] = [];
  if (!existing) {
    insertedGrades = await preflightGrades(c, plan);
    await preflightImmutable(c, plan);
    await preflightReferences(c, plan);
    await insertPlan(c, plan, insertedGrades);
    status = "imported";
  }
  const reused = await verifyStored(c, plan);
  let releaseStatus = reused.releaseStatus;
  if (publish && releaseStatus === "draft") {
    await publishRelease(c, releaseId, pkg.release.academicYear);
    releaseStatus = "published";
  }
  return {
    status,
    releaseId,
    releaseStatus,
    packageSha256: digest,
    insertedGrades,
    reused: reused.reused,
    counts: {
      grades: plan.grades.length,
      objectives: plan.objectives.length,
      sourceEditions: plan.sourceEditions.length,
      sourceReferences: plan.sourceReferences.length,
      prerequisiteEdges: plan.prerequisites.length,
      progressionSteps: plan.progression.length,
      media: plan.media.length,
      mediaDecisions: plan.mediaReviews.length,
      lessonVersions: plan.lessons.length,
      lessonMedia: plan.lessonMedia.length,
      assignments: plan.assignments.length,
    },
    calendar: pkg.calendar ? calendarWitness(pkg.calendar.config, pkg.release.gradeCodes) : null,
  };
}

/** Days / eligible counts and the first month's (date, grade) slot CAPACITY of a calendar version. */
export function calendarWitness(config: CalendarConfig, grades: readonly string[]): NonNullable<V2ImportResult["calendar"]> {
  const byDefault: ExpandedCalendar = expandCalendar(config);
  const excluding = expandCalendar(config, { schema: CALENDAR_OVERRIDES_SCHEMA, calendar: { id: config.id, version: config.version }, vacationPolicy: "exclude", exceptions: [] });
  const firstMonth = config.range.start.slice(0, 7);
  return {
    days: byDefault.days.length,
    eligibleDefault: eligibleDates(byDefault).length,
    eligibleExcludingVacation: eligibleDates(excluding).length,
    firstMonth,
    firstMonthSlotCapacity: buildSlotGrid(byDefault, grades, { month: firstMonth }).length,
  };
}

async function resolveAcademicYear(c: Queryable, pkg: V2ImportPackage, mayCreate: boolean): Promise<{ start: string; end: string }> {
  const id = pkg.release.academicYear;
  const row = (await c.query<{ s: string; e: string }>("select start_date::text as s, end_date::text as e from teka_v2.academic_year where id = $1", [id])).rows[0];
  const range = pkg.calendar?.config.range;
  if (row) {
    if (range && (range.start !== row.s || range.end !== row.e)) fail("academic_year_mismatch", `academic year ${id} exists with bounds different from the package calendar`);
    return { start: row.s, end: row.e };
  }
  if (!range) return fail("academic_year_mismatch", `academic year ${id} is unknown and the package introduces no calendar`);
  if (!mayCreate) fail("stored_state_tampered", `academic year ${id} row missing`);
  return { start: range.start, end: range.end };
}

async function resolveCalendars(c: Queryable, pkg: V2ImportPackage): Promise<Map<string, CalendarConfig>> {
  const out = new Map<string, CalendarConfig>();
  if (pkg.calendar) out.set(calendarKey(pkg.calendar.config), pkg.calendar.config);
  for (const g of pkg.assignments) {
    const key = calendarKey(g.calendar);
    if (out.has(key)) continue;
    const row = (await c.query<{ settings: unknown }>("select settings from teka_v2.calendar_profile_version where profile_id = $1 and version_no = $2", [g.calendar.id, g.calendar.version])).rows[0];
    if (!row) continue; // reported as unknown_calendar
    const parsed = calendarConfig.safeParse(row.settings);
    if (!parsed.success || parsed.data.id !== g.calendar.id || parsed.data.version !== g.calendar.version) fail("validation_failed", `stored calendar ${key} settings are not a valid ${CALENDAR_SCHEMA} config`);
    out.set(key, (parsed as { data: CalendarConfig }).data);
  }
  return out;
}

/** Dynamic grades: a missing registry grade is inserted (one row); an existing one must agree. Returns inserted codes. */
async function preflightGrades(c: Queryable, plan: Plan): Promise<string[]> {
  const codes = plan.grades.map((g) => g.code as string);
  const rows = (await c.query<Row>("select code, display_name, sort_order, active from teka_v2.grade where code = any($1::text[])", [codes])).rows;
  const byCode = new Map(rows.map((r) => [r.code as string, r]));
  const conflicts: string[] = [];
  const missing: string[] = [];
  for (const g of plan.grades) {
    const r = byCode.get(g.code as string);
    if (!r) missing.push(g.code as string);
    else if (canonicalJson(r) !== canonicalJson(g)) conflicts.push(g.code as string);
  }
  if (conflicts.length > 0) fail("grade_conflict", `stored grade(s) differ from the registry: ${conflicts.join(", ")}`);
  return missing;
}

const key2 = (a: unknown, b: unknown) => `${String(a)}@${String(b)}`;

/** Stable-id rows and reused immutable versions must agree with the package (never updated). */
async function preflightImmutable(c: Queryable, plan: Plan): Promise<void> {
  const conflicts: string[] = [];
  const objs = (await c.query<{ id: string; grade_code: string }>("select id, grade_code from teka_v2.objective where id = any($1::text[])", [plan.objectives.map((o) => o.objective_id)])).rows;
  const objGrade = new Map(plan.objectives.map((o) => [o.objective_id as string, o.grade_code]));
  for (const o of objs) if (objGrade.get(o.id) !== o.grade_code) conflicts.push(`objective_grade:${o.id}`);
  const lessons = (await c.query<{ id: string; grade_code: string }>("select id, grade_code from teka_v2.lesson where id = any($1::text[])", [plan.lessons.map((l) => l.lesson_id)])).rows;
  const lessonGrade = new Map(plan.lessons.map((l) => [l.lesson_id, l.grade_code]));
  for (const l of lessons) if (lessonGrade.get(l.id) !== l.grade_code) conflicts.push(`lesson_grade:${l.id}`);
  for (const cal of plan.calendars) {
    const p = (await c.query<{ y: string }>("select academic_year_id as y from teka_v2.calendar_profile where id = $1", [cal.profile_id])).rows[0];
    if (p && p.y !== cal.academic_year_id) conflicts.push(`calendar_profile_year:${String(cal.profile_id)}`);
  }
  const stored = await readVersioned(c, plan);
  const compare = (what: string, expected: Row[], actual: Map<string, Row>, keyOf: (r: Row) => string) => {
    for (const e of expected) {
      const a = actual.get(keyOf(e));
      if (a && canonicalJson(stripOwner(a)) !== canonicalJson(e)) conflicts.push(`${what}:${keyOf(e)}`);
    }
  };
  compare("calendar_version", plan.calendars, stored.calendars, (r) => key2(r.profile_id, r.version_no));
  compare("media_version", plan.media, stored.media, (r) => key2(r.asset_id, r.version_no));
  compare("lesson_version", plan.lessons, stored.lessons, (r) => key2(r.lesson_id, r.version_no));
  if (conflicts.length > 0) fail("immutable_conflict", `existing immutable rows differ from the package: ${conflicts.slice(0, 12).join(", ")}`);
}

/**
 * Cross-release references (0024 teka_v2.content_guard): a row of this release may point at a calendar, media or
 * lesson version owned by ANOTHER release only once that release is published (teka_v2.release_usable). Checked here
 * with the same SQL predicate so the refusal is explicit (reference_unpublished) instead of a mid-insert 23514. The
 * guard stays authoritative; this preflight only names the offending versions earlier. Runs after
 * preflightImmutable, so a changed immutable version is still reported as immutable_conflict first.
 */
async function preflightReferences(c: Queryable, plan: Plan): Promise<void> {
  const calendarKeys = new Map<string, { id: unknown; version_no: unknown }>();
  for (const r of plan.calendars) calendarKeys.set(key2(r.profile_id, r.version_no), { id: r.profile_id, version_no: r.version_no });
  for (const a of plan.assignments) calendarKeys.set(key2(a.profile_id, a.calendar_version_no), { id: a.profile_id, version_no: a.calendar_version_no });
  const rows = (
    await c.query<{ t: string; k: string; n: number; owner: string }>(
      `select 'calendar' as t, v.profile_id as k, v.version_no as n, v.release_id as owner
         from teka_v2.calendar_profile_version v
         join jsonb_to_recordset($1::jsonb) as x(id text, version_no int) on x.id = v.profile_id and x.version_no = v.version_no
        where not teka_v2.release_usable(v.release_id, $4)
       union all
       select 'media', v.asset_id, v.version_no, v.release_id
         from teka_v2.media_asset_version v
         join jsonb_to_recordset($2::jsonb) as x(id text, version_no int) on x.id = v.asset_id and x.version_no = v.version_no
        where not teka_v2.release_usable(v.release_id, $4)
       union all
       select 'lesson', v.lesson_id, v.version_no, v.release_id
         from teka_v2.lesson_version v
         join jsonb_to_recordset($3::jsonb) as x(id text, version_no int) on x.id = v.lesson_id and x.version_no = v.version_no
        where not teka_v2.release_usable(v.release_id, $4)`,
      [
        JSON.stringify([...calendarKeys.values()]),
        JSON.stringify(plan.media.map((r) => ({ id: r.asset_id, version_no: r.version_no }))),
        JSON.stringify(plan.lessons.map((r) => ({ id: r.lesson_id, version_no: r.version_no }))),
        plan.release.id,
      ],
    )
  ).rows;
  if (rows.length === 0) return;
  const named = rows
    .map((r) => `${r.t} ${key2(r.k, r.n)} (owned by draft release ${r.owner})`)
    .sort(cmp)
    .slice(0, 12);
  fail(
    "reference_unpublished",
    `release ${plan.release.id} references ${rows.length} version(s) owned by another, unpublished release: ${named.join(", ")}${rows.length > 12 ? ", ..." : ""}; publish that release first or introduce an own version`,
  );
}

const stripOwner = (r: Row): Row => {
  const { release_id: _release, ...rest } = r;
  return rest;
};

/** Versioned rows the plan names (whatever release introduced them), keyed "<id>@<version>". */
async function readVersioned(c: Queryable, plan: Plan): Promise<{ calendars: Map<string, Row>; media: Map<string, Row>; lessons: Map<string, Row> }> {
  const calendars = (
    await c.query<Row>(
      `select v.profile_id, v.version_no, v.academic_year_id, v.effective_from::text as effective_from, v.settings, v.release_id
         from teka_v2.calendar_profile_version v
         join jsonb_to_recordset($1::jsonb) as k(profile_id text, version_no int) on k.profile_id = v.profile_id and k.version_no = v.version_no`,
      [JSON.stringify(plan.calendars.map((r) => ({ profile_id: r.profile_id, version_no: r.version_no })))],
    )
  ).rows;
  const media = (
    await c.query<Row>(
      `select v.asset_id, v.version_no, v.sha256, v.media_type, v.byte_size, v.width, v.height, v.metadata, v.release_id
         from teka_v2.media_asset_version v
         join jsonb_to_recordset($1::jsonb) as k(asset_id text, version_no int) on k.asset_id = v.asset_id and k.version_no = v.version_no`,
      [JSON.stringify(plan.media.map((r) => ({ asset_id: r.asset_id, version_no: r.version_no })))],
    )
  ).rows;
  const lessons = (
    await c.query<Row>(
      `select v.lesson_id, v.grade_code, v.version_no, v.template_ref, v.schema_ref, v.content, v.release_id
         from teka_v2.lesson_version v
         join jsonb_to_recordset($1::jsonb) as k(lesson_id text, version_no int) on k.lesson_id = v.lesson_id and k.version_no = v.version_no`,
      [JSON.stringify(plan.lessons.map((r) => ({ lesson_id: r.lesson_id, version_no: r.version_no })))],
    )
  ).rows;
  return {
    calendars: new Map(calendars.map((r) => [key2(r.profile_id, r.version_no), r])),
    media: new Map(media.map((r) => [key2(r.asset_id, r.version_no), r])),
    lessons: new Map(lessons.map((r) => [key2(r.lesson_id, r.version_no), r])),
  };
}

async function insertRows(c: Queryable, what: string, sql: string, rows: Row[], extra: unknown[] = []): Promise<void> {
  if (rows.length === 0) return;
  const r = await c.query(sql, [JSON.stringify(rows), ...extra]);
  if (r.rowCount !== rows.length) fail("import_failed", `${what}: inserted ${r.rowCount ?? 0} of ${rows.length} rows`);
}

async function insertPlan(c: Queryable, plan: Plan, missingGrades: string[]): Promise<void> {
  const rel = plan.release;
  const releaseId = rel.id;
  await insertRows(
    c,
    "grade",
    `insert into teka_v2.grade (code, display_name, sort_order, active)
     select code, display_name, sort_order, active from jsonb_to_recordset($1::jsonb) as x(code text, display_name text, sort_order int, active boolean)`,
    plan.grades.filter((g) => missingGrades.includes(g.code as string)),
  );
  await c.query(
    `insert into teka_v2.academic_year (id, start_date, end_date) select $1, $2::date, $3::date
     where not exists (select 1 from teka_v2.academic_year where id = $1)`,
    [rel.academic_year_id, rel.year_start, rel.year_end],
  );
  await c.query("insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) values ($1, $2, $3::date, $4::date, $5)", [
    releaseId,
    rel.academic_year_id,
    rel.year_start,
    rel.year_end,
    rel.label,
  ]);
  // The 'created' event: 0024's AFTER INSERT trigger teka_v2.release_created already records it (actor teka_migrator),
  // so this guarded insert is a no-op there; kept so the event never goes missing and is never duplicated.
  await c.query(
    `insert into teka_v2.release_event (release_id, kind, actor) select $1, 'created', $2
     where not exists (select 1 from teka_v2.release_event where release_id = $1 and kind = 'created')`,
    [releaseId, V2_IMPORT_ACTOR],
  );
  await insertRows(
    c,
    "source_edition",
    `insert into teka_v2.source_edition (id, release_id, title, publisher, edition_label, published_on, uri, sha256)
     select id, $2, title, publisher, edition_label, published_on, uri, sha256
       from jsonb_to_recordset($1::jsonb) as x(id text, title text, publisher text, edition_label text, published_on date, uri text, sha256 text)`,
    plan.sourceEditions,
    [releaseId],
  );
  await insertRows(
    c,
    "source_reference",
    `insert into teka_v2.source_reference (id, release_id, source_edition_id, locator)
     select id, $2, source_edition_id, locator from jsonb_to_recordset($1::jsonb) as x(id text, source_edition_id text, locator text)`,
    plan.sourceReferences,
    [releaseId],
  );

  // Objectives: stable rows (shared across releases), then one NEW immutable version per objective for this release.
  await c.query(
    `insert into teka_v2.objective (id, grade_code)
     select objective_id, grade_code from jsonb_to_recordset($1::jsonb) as x(objective_id text, grade_code text) on conflict (id) do nothing`,
    [JSON.stringify(plan.objectives.map((o) => ({ objective_id: o.objective_id, grade_code: o.grade_code })))],
  );
  await insertRows(
    c,
    "objective_version",
    `insert into teka_v2.objective_version (objective_id, grade_code, version_no, release_id, source_reference_id, family, statement, metadata)
     select x.objective_id, x.grade_code,
            coalesce((select max(v.version_no) from teka_v2.objective_version v where v.objective_id = x.objective_id), 0) + 1,
            $2, x.source_reference_id, x.family, x.statement, x.metadata
       from jsonb_to_recordset($1::jsonb) as x(objective_id text, grade_code text, source_reference_id text, family text, statement text, metadata jsonb)`,
    plan.objectives,
    [releaseId],
  );
  await insertRows(
    c,
    "objective_prerequisite",
    `insert into teka_v2.objective_prerequisite (release_id, objective_version_id, prerequisite_version_id)
     select $2, d.id, p.id
       from jsonb_to_recordset($1::jsonb) as x(dependent text, prerequisite text)
       join teka_v2.objective_version d on d.objective_id = x.dependent and d.release_id = $2
       join teka_v2.objective_version p on p.objective_id = x.prerequisite and p.release_id = $2`,
    plan.prerequisites,
    [releaseId],
  );
  await insertRows(
    c,
    "progression_step",
    `insert into teka_v2.progression_step (release_id, academic_year_id, year_start, year_end, grade_code, month, role, objective_version_id, position)
     select $2, $3, $4::date, $5::date, x.grade_code, x.month, x.role, v.id, x.position
       from jsonb_to_recordset($1::jsonb) as x(grade_code text, month text, role text, objective_id text, position int)
       join teka_v2.objective_version v on v.objective_id = x.objective_id and v.release_id = $2`,
    plan.progression,
    [releaseId, rel.academic_year_id, rel.year_start, rel.year_end],
  );

  // Versioned rows: inserted only when not already stored (a reused version was checked identical in preflight).
  const stored = await readVersioned(c, plan);
  const newCalendars = plan.calendars.filter((r) => !stored.calendars.has(key2(r.profile_id, r.version_no)));
  for (const cal of newCalendars) {
    await c.query("insert into teka_v2.calendar_profile (id, academic_year_id, label) values ($1, $2, $3) on conflict (id) do nothing", [
      cal.profile_id,
      cal.academic_year_id,
      `Calendrier ${String((cal.settings as CalendarConfig).jurisdiction)} ${String(cal.academic_year_id)}`,
    ]);
    // settings_sha256 is the SHA-256 of the stored jsonb text (computed by PostgreSQL, bound by the 0024 invariants).
    await c.query(
      `insert into teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
       values ($1, $2, $3, $4, $5::date, $6::date, $7::date, $8::jsonb, encode(sha256(convert_to(($8::jsonb)::text, 'UTF8')), 'hex'))`,
      [cal.profile_id, cal.version_no, releaseId, rel.academic_year_id, rel.year_start, rel.year_end, cal.effective_from, JSON.stringify(cal.settings)],
    );
  }
  const newMedia = plan.media.filter((r) => !stored.media.has(key2(r.asset_id, r.version_no)));
  if (newMedia.length > 0) {
    await c.query("insert into teka_v2.media_asset (id) select unnest($1::text[]) on conflict (id) do nothing", [[...new Set(newMedia.map((m) => m.asset_id))]]);
    await insertRows(
      c,
      "media_asset_version",
      `insert into teka_v2.media_asset_version (asset_id, version_no, release_id, sha256, media_type, byte_size, width, height, metadata)
       select asset_id, version_no, $2, sha256, media_type, byte_size, width, height, metadata
         from jsonb_to_recordset($1::jsonb) as x(asset_id text, version_no int, sha256 text, media_type text, byte_size int, width int, height int, metadata jsonb)`,
      newMedia,
      [releaseId],
    );
    const newKeys = new Set(newMedia.map((m) => key2(m.asset_id, m.version_no)));
    await insertRows(
      c,
      "media_review",
      `insert into teka_v2.media_review (media_version_id, status, decided_by, note)
       select v.id, x.status, x.decided_by, x.note
         from jsonb_to_recordset($1::jsonb) as x(asset_id text, version_no int, status text, decided_by text, note text)
         join teka_v2.media_asset_version v on v.asset_id = x.asset_id and v.version_no = x.version_no`,
      plan.mediaReviews.filter((r) => newKeys.has(key2(r.asset_id, r.version_no))),
    );
  }
  const newLessons = plan.lessons.filter((r) => !stored.lessons.has(key2(r.lesson_id, r.version_no)));
  if (newLessons.length > 0) {
    await c.query(
      `insert into teka_v2.lesson (id, grade_code)
       select lesson_id, grade_code from jsonb_to_recordset($1::jsonb) as x(lesson_id text, grade_code text) on conflict (id) do nothing`,
      [JSON.stringify(newLessons.map((l) => ({ lesson_id: l.lesson_id, grade_code: l.grade_code })))],
    );
    await insertRows(
      c,
      "lesson_version",
      `insert into teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256)
       select lesson_id, grade_code, version_no, $2, template_ref, schema_ref, content, encode(sha256(convert_to(content::text, 'UTF8')), 'hex')
         from jsonb_to_recordset($1::jsonb) as x(lesson_id text, grade_code text, version_no int, template_ref text, schema_ref text, content jsonb)`,
      newLessons,
      [releaseId],
    );
    const newKeys = new Set(newLessons.map((l) => key2(l.lesson_id, l.version_no)));
    await insertRows(
      c,
      "lesson_media",
      `insert into teka_v2.lesson_media (lesson_version_id, release_id, slot, media_version_id)
       select l.id, $2, x.slot, m.id
         from jsonb_to_recordset($1::jsonb) as x(lesson_id text, lesson_version_no int, slot text, asset_id text, media_version_no int)
         join teka_v2.lesson_version l on l.lesson_id = x.lesson_id and l.version_no = x.lesson_version_no and l.release_id = $2
         join teka_v2.media_asset_version m on m.asset_id = x.asset_id and m.version_no = x.media_version_no`,
      plan.lessonMedia.filter((r) => newKeys.has(key2(r.lesson_id, r.lesson_version_no))),
      [releaseId],
    );
  }
  await insertRows(
    c,
    "daily_assignment",
    `insert into teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, slot, lesson_version_id)
     select $2, cv.id, cv.academic_year_id, cv.year_start, cv.year_end, x.grade_code, x.assignment_date, x.slot, lv.id
       from jsonb_to_recordset($1::jsonb) as x(profile_id text, calendar_version_no int, grade_code text, assignment_date date, slot smallint, lesson_id text, lesson_version_no int)
       join teka_v2.calendar_profile_version cv on cv.profile_id = x.profile_id and cv.version_no = x.calendar_version_no
       join teka_v2.lesson_version lv on lv.lesson_id = x.lesson_id and lv.version_no = x.lesson_version_no`,
    plan.assignments,
    [releaseId],
  );
}

/* ------------------------------------------------------------------ read-back verification */

const sortRows = (rows: Row[]) => [...rows].map((r) => plain(r)).sort((a, b) => cmp(canonicalJson(a), canonicalJson(b)));

/**
 * The durable state of the release equals the plan: every row the release owns (and nothing else), the rows it
 * reuses, its package digest and its 'created' event. Throws stored_state_tampered naming the first differing table.
 */
async function verifyStored(c: Queryable, plan: Plan): Promise<{ releaseStatus: "draft" | "published"; reused: V2ImportResult["reused"] }> {
  const id = plan.release.id;
  const same = (what: string, actual: Row[], expected: Row[]) => {
    if (canonicalJson(sortRows(actual)) !== canonicalJson(sortRows(expected))) fail("stored_state_tampered", `${what} rows differ from the package`);
  };
  const q = async (sql: string, params: unknown[] = [id]) => (await c.query<Row>(sql, params)).rows;

  const rel = (await q("select id, academic_year_id, year_start::text as year_start, year_end::text as year_end, label, status from teka_v2.curriculum_release where id = $1"))[0];
  if (!rel) return fail("stored_state_tampered", "release row missing");
  const { status, ...relRow } = rel;
  same("curriculum_release", [relRow], [plan.release]);
  same("grade", await q("select code, display_name, sort_order, active from teka_v2.grade where code = any($1::text[])", [plan.grades.map((g) => g.code)]), plan.grades);
  same("source_edition", await q("select id, title, publisher, edition_label, published_on::text as published_on, uri, sha256 from teka_v2.source_edition where release_id = $1"), plan.sourceEditions);
  same("source_reference", await q("select id, source_edition_id, locator from teka_v2.source_reference where release_id = $1"), plan.sourceReferences);
  const ov = await q("select objective_id, grade_code, source_reference_id, family, statement, metadata, version_no from teka_v2.objective_version where release_id = $1");
  if (ov.some((r) => typeof r.version_no !== "number" || r.version_no < 1)) fail("stored_state_tampered", "objective_version numbering");
  same(
    "objective_version",
    ov.map(({ version_no: _v, ...r }) => r),
    plan.objectives,
  );
  same(
    "objective_prerequisite",
    await q(
      `select d.objective_id as dependent, p.objective_id as prerequisite from teka_v2.objective_prerequisite e
         join teka_v2.objective_version d on d.id = e.objective_version_id join teka_v2.objective_version p on p.id = e.prerequisite_version_id
        where e.release_id = $1`,
    ),
    plan.prerequisites,
  );
  same(
    "progression_step",
    await q(
      `select s.grade_code, s.month, s.role, v.objective_id, s.position from teka_v2.progression_step s
         join teka_v2.objective_version v on v.id = s.objective_version_id where s.release_id = $1`,
    ),
    plan.progression,
  );

  // Versioned rows: those the plan names (owned or reused) must equal it; the release owns no other one.
  const stored = await readVersioned(c, plan);
  same("calendar_profile_version", [...stored.calendars.values()].map(stripOwner), plan.calendars);
  same("media_asset_version", [...stored.media.values()].map(stripOwner), plan.media);
  same("lesson_version", [...stored.lessons.values()].map(stripOwner), plan.lessons);
  const owned = await q(
    `select 'calendar' as t, profile_id as k, version_no as v from teka_v2.calendar_profile_version where release_id = $1
     union all select 'media', asset_id, version_no from teka_v2.media_asset_version where release_id = $1
     union all select 'lesson', lesson_id, version_no from teka_v2.lesson_version where release_id = $1`,
  );
  const planned = new Set([
    ...plan.calendars.map((r) => `calendar:${key2(r.profile_id, r.version_no)}`),
    ...plan.media.map((r) => `media:${key2(r.asset_id, r.version_no)}`),
    ...plan.lessons.map((r) => `lesson:${key2(r.lesson_id, r.version_no)}`),
  ]);
  for (const o of owned) if (!planned.has(`${String(o.t)}:${key2(o.k, o.v)}`)) fail("stored_state_tampered", `release owns an unplanned ${String(o.t)} version`);
  const mediaKeys = JSON.stringify(plan.media.map((r) => ({ asset_id: r.asset_id, version_no: r.version_no })));
  same(
    "media_review",
    await q(
      `select v.asset_id, v.version_no, r.status, r.decided_by, r.note from teka_v2.media_review r
         join teka_v2.media_asset_version v on v.id = r.media_version_id
         join jsonb_to_recordset($1::jsonb) as k(asset_id text, version_no int) on k.asset_id = v.asset_id and k.version_no = v.version_no`,
      [mediaKeys],
    ),
    plan.mediaReviews,
  );
  const lessonKeys = JSON.stringify(plan.lessons.map((r) => ({ lesson_id: r.lesson_id, version_no: r.version_no })));
  same(
    "lesson_media",
    await q(
      `select l.lesson_id, l.version_no as lesson_version_no, lm.slot, m.asset_id, m.version_no as media_version_no from teka_v2.lesson_media lm
         join teka_v2.lesson_version l on l.id = lm.lesson_version_id
         join teka_v2.media_asset_version m on m.id = lm.media_version_id
         join jsonb_to_recordset($1::jsonb) as k(lesson_id text, version_no int) on k.lesson_id = l.lesson_id and k.version_no = l.version_no`,
      [lessonKeys],
    ),
    plan.lessonMedia,
  );
  same(
    "daily_assignment",
    await q(
      `select cv.profile_id, cv.version_no as calendar_version_no, a.grade_code, a.assignment_date::text as assignment_date, a.slot::int as slot,
              lv.lesson_id, lv.version_no as lesson_version_no
         from teka_v2.daily_assignment a
         join teka_v2.calendar_profile_version cv on cv.id = a.calendar_profile_version_id
         join teka_v2.lesson_version lv on lv.id = a.lesson_version_id
        where a.release_id = $1`,
    ),
    plan.assignments,
  );
  const events = (await q("select kind from teka_v2.release_event where release_id = $1")).map((r) => r.kind);
  if (!events.includes("created")) fail("stored_state_tampered", "the release has no 'created' event");
  if ((status === "published") !== events.includes("published")) fail("stored_state_tampered", "release status and publication event disagree");

  const reusedOf = (m: Map<string, Row>) => [...m.entries()].filter(([, r]) => r.release_id !== id).map(([k]) => k).sort(cmp);
  return { releaseStatus: status as "draft" | "published", reused: { calendars: reusedOf(stored.calendars), media: reusedOf(stored.media), lessons: reusedOf(stored.lessons) } };
}

/* ------------------------------------------------------------------ publication (B's mechanism) */

/** B's publication function signature, or null when this database has none the importer can call. */
export async function publicationSupport(c: Queryable): Promise<"release" | "release_actor" | null> {
  const sigs = (
    await c.query<{ sig: string }>(
      `select pg_catalog.pg_get_function_identity_arguments(p.oid) as sig from pg_catalog.pg_proc p
         join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'teka_v2' and p.proname = 'publish_release'`,
    )
  ).rows.map((r) => r.sig.replace(/\s+/g, " ").trim());
  const types = sigs.map((s) => s.split(",").map((a) => a.trim().split(" ").pop()));
  if (types.some((t) => t.length === 1 && t[0] === "text")) return "release";
  if (types.some((t) => t.length === 2 && t[0] === "text" && t[1] === "text")) return "release_actor";
  return null;
}

async function publishRelease(c: Queryable, releaseId: string, academicYearId: string): Promise<void> {
  const support = await publicationSupport(c);
  if (!support) fail("publication_unsupported", "teka_v2.publish_release(text[, text]) is not available in this database");
  try {
    await c.query("savepoint teka_v2_publish");
    if (support === "release") await c.query("select teka_v2.publish_release($1)", [releaseId]);
    else await c.query("select teka_v2.publish_release($1, $2)", [releaseId, V2_IMPORT_ACTOR]);
    await c.query("release savepoint teka_v2_publish");
  } catch (e) {
    await c.query("rollback to savepoint teka_v2_publish").catch(() => undefined);
    fail("publication_refused", `publish_release refused the release (${e instanceof Error ? e.message : "error"})`);
  }
  const r = (
    await c.query<{ status: string; pointer: string | null; event: boolean }>(
      `select r.status, (select p.release_id from teka_v2.published_release p where p.academic_year_id = $2) as pointer,
              exists (select 1 from teka_v2.release_event e where e.release_id = r.id and e.kind = 'published') as event
         from teka_v2.curriculum_release r where r.id = $1`,
      [releaseId, academicYearId],
    )
  ).rows[0];
  if (!r || r.status !== "published" || r.pointer !== releaseId || !r.event) fail("publication_refused", "the release is not recorded as published after publish_release");
}
