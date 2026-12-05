/**
 * TEKA-V2-P03-B pilot package validation and minimum editorial authoring core (offline, fixture-only).
 *
 * A pilot PACKAGE is a strict manifest naming one or more declarative lesson VERSIONS (each a
 * "teka-v2-pilot-fixture/1" file under content/v2/pilot holding a "teka-v2-pilot/1" descriptor), an
 * optional media REQUEST list (kinds, French alt text, transcripts, exact usage tags) and an optional
 * media INDEX (Phase 02 media metadata with digests, rights and review). Every path is a checked
 * content/v2/pilot/*.json literal, resolved under that directory only (no traversal, no symlink escape).
 *
 * `checkPilotPackage` validates against the Phase 02 foundations (grade registry, release, objectives,
 * default calendar policy) and returns either every issue or a typed CANDIDATE with stable, sorted
 * SHA-256 identities. A candidate is always `draft_candidate` / `inactive`: nothing here writes, seeds,
 * publishes, approves media or activates canonical content. Modes:
 *   - "draft":   unpinned refs allowed; media requests / index are optional lookups (pure tests may omit both);
 *   - "publish": pinned refs, an EXACT approved media index, non-provisional fixtures. Report only.
 * Seeding and publication stay with the coordinator until the pilot storage SQL is settled
 * (docs/v2-phase03/AUTHORING.md); the roles below mirror the 0024 teka_v2 grants.
 */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { calendarDayOn, expandCalendar } from "@/server/v2/planning/calendar";
import type { Foundations } from "@/server/v2/planning/foundations";
import { calendarRef, type CalendarConfig, type CalendarRef } from "@/shared/contracts/v2/calendar";
import { duplicatesOf, isoCivilDate, recordVersion, safeText, sha256Hex, yearMonth, yearMonthOf } from "@/shared/contracts/v2/common";
import { releaseId, type CurriculumObjective, type CurriculumRelease, type EvidenceMode } from "@/shared/contracts/v2/curriculum";
import { findGrade, gradeCode, type GradeRegistry } from "@/shared/contracts/v2/grades";
import { LESSON_ID_RE, lessonId } from "@/shared/contracts/v2/lessons";
import { mediaId, mediaMetadata, mediaRef, mediaRefKey, type MediaKind, type MediaMetadata, type MediaRef, type MediaReviewStatus } from "@/shared/contracts/v2/media";
import { PILOT_KINDS, PILOT_MAX_QUANTITY, PILOT_SCHEMA, pilotActivityMediaUses, pilotLesson, type PilotActivity, type PilotKind, type PilotLesson } from "@/shared/contracts/v2/pilot";

/* ------------------------------------------------------------------ constants and errors */

export const PILOT_PACKAGE_SCHEMA = "teka-v2-pilot-package/1" as const;
export const PILOT_FIXTURE_SCHEMA = "teka-v2-pilot-fixture/1" as const;
export const PILOT_MEDIA_REQUESTS_SCHEMA = "teka-v2-pilot-media-requests/1" as const;
export const PILOT_MEDIA_INDEX_SCHEMA = "teka-v2-pilot-media-index/1" as const;
export const PILOT_IDENTITY_SCHEMA = "teka-v2-pilot-identity/1" as const;
export const PILOT_PREVIEW_SCHEMA = "teka-v2-pilot-preview/1" as const;
const PILOT_PACKAGE_DIGEST_SCHEMA = "teka-v2-pilot-package-digest/1";
const UNPINNED_PROBE = "teka-v2-pilot-unpinned-probe/1";

export const PILOT_CONTENT_DIR = "content/v2/pilot";
export const PILOT_MAX_FILE_BYTES = 512 * 1024;
export const PILOT_MAX_VERSIONS = 64;
const MAX_LESSON_DEPTH = 12;

/** Evidence modes each pilot mechanic can serve: on-screen selection is O; guided_practice records participation only. */
export const PILOT_KIND_EVIDENCE: Readonly<Record<PilotKind, readonly EvidenceMode[]>> = {
  listen_and_choose: ["O"],
  sort_by_group: ["O"],
  compare_quantities: ["O"],
  order_sequence: ["O"],
  build_collection: ["O"],
  match_equal_sets: ["O"],
  guided_practice: ["P"],
};

export type PilotAuthoringErrorCode = "path_refused" | "source_missing" | "source_invalid";
export class PilotAuthoringError extends Error {
  constructor(
    readonly code: PilotAuthoringErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "PilotAuthoringError";
  }
}
function fail(code: PilotAuthoringErrorCode, message: string): never {
  throw new PilotAuthoringError(code, message);
}

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const zodIssues = (prefix: string, error: z.ZodError) => error.issues.map((i) => `${prefix}:${i.path.map(String).join(".") || "(root)"}:${i.message}`);

/** Deterministic JSON (sorted keys, undefined members dropped): every digest below. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort(cmp)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

/* ------------------------------------------------------------------ paths and files */

/** The only path literal any pilot manifest, flag or loader accepts: content/v2/pilot/<kebab>.json. */
export const pilotContentPath = z
  .string()
  .max(120)
  .regex(/^content\/v2\/pilot\/[a-z0-9]+(?:-[a-z0-9]+)*\.json$/, { message: "invalid_pilot_path" });

function assertPilotPath(rel: string): void {
  if (!pilotContentPath.safeParse(rel).success) fail("path_refused", `not a ${PILOT_CONTENT_DIR}/<kebab-name>.json path: ${String(rel).slice(0, 80)}`);
}

export type PilotSourceFile = { path: string; bytes: number; sha256: string };
export type PilotLoadedFile = PilotSourceFile & { json: unknown };

function loadedFromBytes(rel: string, bytes: Uint8Array): PilotLoadedFile {
  assertPilotPath(rel);
  if (bytes.length > PILOT_MAX_FILE_BYTES) fail("source_invalid", `${rel} exceeds ${PILOT_MAX_FILE_BYTES} bytes`);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail("source_invalid", `${rel} is not valid UTF-8`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    return fail("source_invalid", `${rel} is not valid JSON`);
  }
  return { path: rel, bytes: bytes.length, sha256: sha256(bytes), json };
}

function realpathOrFail(p: string, rel: string): string {
  try {
    return realpathSync(p);
  } catch {
    return fail("source_missing", `cannot read ${rel}`);
  }
}

/** Reads one checked pilot file: path literal, real location directly inside content/v2/pilot, regular file, size, UTF-8, JSON. */
export function readPilotFile(root: string, rel: string): PilotLoadedFile {
  assertPilotPath(rel);
  const dir = realpathOrFail(path.resolve(root, PILOT_CONTENT_DIR), PILOT_CONTENT_DIR);
  const real = realpathOrFail(path.resolve(root, rel), rel);
  if (path.dirname(real) !== dir) fail("path_refused", `${rel} resolves outside ${PILOT_CONTENT_DIR}`);
  const st = statSync(real);
  if (!st.isFile()) fail("source_invalid", `${rel} is not a regular file`);
  if (st.size > PILOT_MAX_FILE_BYTES) fail("source_invalid", `${rel} exceeds ${PILOT_MAX_FILE_BYTES} bytes`);
  return loadedFromBytes(rel, readFileSync(real));
}

/* ------------------------------------------------------------------ schemas */

const versionsPerGrade = z
  .strictObject({ min: z.number().int().min(0).max(PILOT_MAX_VERSIONS), max: z.number().int().min(1).max(PILOT_MAX_VERSIONS) })
  .refine((v) => v.min <= v.max, { message: "versions_per_grade_min_above_max" });

/** One declarative lesson version of the package: the manifest pins (lessonId, version); the file holds the content. */
export const pilotPackageVersion = z.strictObject({ lessonId, version: recordVersion, source: pilotContentPath });

export const pilotPackageManifest = z
  .strictObject({
    schema: z.literal(PILOT_PACKAGE_SCHEMA),
    releaseId,
    /** canonical is representable so it is refused explicitly (never silently activated). */
    contentOrigin: z.enum(["test_fixture", "canonical"]),
    calendar: calendarRef,
    scope: z.strictObject({
      grades: z.array(gradeCode).min(1).max(32),
      /** Planned dates must fall in this month (e.g. "2026-09"). */
      month: yearMonth,
      versionsPerGrade,
      /** Mechanics the package must exercise at least once. */
      kinds: z.array(z.enum(PILOT_KINDS)).max(PILOT_KINDS.length),
    }),
    mediaRequests: pilotContentPath.nullable(),
    mediaIndex: pilotContentPath.nullable(),
    versions: z.array(pilotPackageVersion).min(1).max(PILOT_MAX_VERSIONS),
  })
  .superRefine((m, ctx) => {
    const issue = (p: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path: p, message });
    for (const g of duplicatesOf(m.scope.grades)) issue(["scope", "grades"], `duplicate_grade:${g}`);
    for (const k of duplicatesOf(m.scope.kinds)) issue(["scope", "kinds"], `duplicate_kind:${k}`);
    for (const k of duplicatesOf(m.versions.map((v) => `${v.lessonId}@${v.version}`))) issue(["versions"], `duplicate_version:${k}`);
    const paths = [...m.versions.map((v) => v.source), ...(m.mediaRequests ? [m.mediaRequests] : []), ...(m.mediaIndex ? [m.mediaIndex] : [])];
    for (const p of duplicatesOf(paths)) issue(["versions"], `path_used_twice:${p}`);
  });
export type PilotPackageManifest = z.output<typeof pilotPackageManifest>;

/** A version file. Strict: no review, approval, rights, score or activation field can ride along. */
export const pilotFixture = z.strictObject({
  fixture: z.literal(PILOT_FIXTURE_SCHEMA),
  provisional: z.boolean(),
  grade: gradeCode,
  plannedDate: isoCivilDate,
  mediaPinning: z.enum(["unpinned", "pinned"]),
  lesson: z.unknown(),
});

const ACTIVITY_ROLE = "(?:intro_audio|intro_illustration|prompt_audio|help_audio|positive_audio|retry_audio|token|model|(?:choice|group|item|target):[a-z0-9]+(?:-[a-z0-9]+)*)";
/** "<GRADE>:<activityKey>:<role>", exactly as pilotActivityMediaUses names a use. */
export const pilotUsageTag = z
  .string()
  .max(120)
  .regex(new RegExp(`^[A-Z][A-Z0-9]{0,7}:[a-z0-9]+(?:-[a-z0-9]+)*:${ACTIVITY_ROLE}$`), { message: "invalid_usage_tag" });

/** Production notes for illustrators / voice talent: bounded, never rendered. */
const productionNote = (max: number) => z.string().min(1).max(max);
const requestCommon = { mediaId, version: recordVersion, grades: z.array(gradeCode).min(1).max(32), usedBy: z.array(pilotUsageTag).max(256) };
export const pilotIllustrationRequest = z.strictObject({
  ...requestCommon,
  kind: z.literal("illustration"),
  role: z.literal("style-master").optional(),
  altFr: safeText(250),
  contentDetail: productionNote(1000),
  group: z
    .strictObject({
      quantity: z.number().int().min(1).max(PILOT_MAX_QUANTITY),
      layout: z.enum(["COMPACT", "SPREAD"]),
      shellStyle: mediaId,
      cells: z.array(z.tuple([z.number().int().min(0).max(63), z.number().int().min(0).max(63)])).min(1).max(PILOT_MAX_QUANTITY),
    })
    .optional(),
});
export const pilotAudioRequest = z.strictObject({ ...requestCommon, kind: z.literal("audio"), transcriptFr: safeText(2000, { multiline: true }) });

/** Media REQUESTS: no bytes, no digest, no rights, no review (strict: an "approved" field is refused, not ignored). */
export const pilotMediaRequests = z
  .strictObject({
    schema: z.literal(PILOT_MEDIA_REQUESTS_SCHEMA),
    provisional: z.boolean(),
    note: productionNote(1000),
    illustrationStyle: productionNote(1000),
    groupCanvas: z.strictObject({ grid: z.number().int().min(2).max(64), rule: productionNote(1000) }).optional(),
    requests: z.array(z.discriminatedUnion("kind", [pilotIllustrationRequest, pilotAudioRequest])).min(1).max(1024),
  })
  .superRefine((d, ctx) => {
    const issue = (p: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path: p, message });
    for (const k of duplicatesOf(d.requests.map((r) => `${r.mediaId}@${r.version}`))) issue(["requests"], `duplicate_request:${k}`);
    for (const t of duplicatesOf(d.requests.flatMap((r) => r.usedBy))) issue(["requests"], `duplicate_usage_tag:${t}`);
    const masters = new Set(d.requests.flatMap((r) => (r.kind === "illustration" && r.role === "style-master" ? [r.mediaId] : [])));
    d.requests.forEach((r, i) => {
      const master = r.kind === "illustration" && r.role === "style-master";
      if (master && r.usedBy.length > 0) issue(["requests", i, "usedBy"], "style_master_used_by_lesson");
      if (!master && r.usedBy.length === 0) issue(["requests", i, "usedBy"], "request_without_usage");
      for (const g of duplicatesOf(r.grades)) issue(["requests", i, "grades"], `duplicate_grade:${g}`);
      for (const t of r.usedBy) if (!r.grades.includes(t.split(":")[0]!)) issue(["requests", i, "usedBy"], `usage_grade_not_in_request:${t}`);
      if (r.kind !== "illustration" || !r.group) return;
      const g = r.group;
      const grid = d.groupCanvas?.grid;
      if (grid === undefined) issue(["requests", i, "group"], "group_without_canvas");
      if (g.cells.length !== g.quantity) issue(["requests", i, "group"], "group_cells_quantity_mismatch");
      for (const c of duplicatesOf(g.cells.map((c) => `${c[0]},${c[1]}`))) issue(["requests", i, "group"], `group_duplicate_cell:${c}`);
      if (grid !== undefined && g.cells.some(([x, y]) => x >= grid || y >= grid)) issue(["requests", i, "group"], "group_cell_outside_grid");
      if (!masters.has(g.shellStyle)) issue(["requests", i, "group"], `group_unknown_style_master:${g.shellStyle}`);
    });
  });
export type PilotMediaRequests = z.output<typeof pilotMediaRequests>;
type PilotMediaRequest = PilotMediaRequests["requests"][number];

/** Media INDEX: Phase 02 media metadata (digest, path, rights, review lineage) for exactly the pinned refs. */
export const pilotMediaIndex = z
  .strictObject({ schema: z.literal(PILOT_MEDIA_INDEX_SCHEMA), media: z.array(mediaMetadata).min(1).max(1024) })
  .superRefine((d, ctx) => {
    for (const k of duplicatesOf(d.media.map(mediaRefKey))) ctx.addIssue({ code: "custom", path: ["media"], message: `duplicate_media:${k}` });
  });
export type PilotMediaIndex = z.output<typeof pilotMediaIndex>;

export const pilotVersionIdentity = z.strictObject({
  lessonId,
  version: recordVersion,
  grade: gradeCode,
  plannedDate: isoCivilDate,
  source: pilotContentPath,
  sourceSha256: sha256Hex,
  /** Lesson content + pins (independent of file formatting and of the planned date). */
  contentSha256: sha256Hex,
  mediaSetSha256: sha256Hex,
});
export type PilotVersionIdentity = z.output<typeof pilotVersionIdentity>;

export const pilotIdentityReport = z.strictObject({
  schema: z.literal(PILOT_IDENTITY_SCHEMA),
  packageSha256: sha256Hex,
  releaseId,
  calendar: calendarRef,
  versions: z.array(pilotVersionIdentity).min(1).max(PILOT_MAX_VERSIONS),
});
export type PilotIdentityReport = z.output<typeof pilotIdentityReport>;

/* ------------------------------------------------------------------ reference package */

/**
 * The reference pilot package: EXACTLY three provisional fixture versions (PS / MS / GS), September 2026,
 * on the DRC reference calendar. Lesson ids use the 9xxx block, reserved here for pilot fixtures.
 */
export const PILOT_REFERENCE_MANIFEST: z.input<typeof pilotPackageManifest> = {
  schema: PILOT_PACKAGE_SCHEMA,
  releaseId: "fr-cycle1-2026-2027",
  contentOrigin: "test_fixture",
  calendar: { id: "drc-preschool-2026-2027", version: 1 },
  scope: { grades: ["PS", "MS", "GS"], month: "2026-09", versionsPerGrade: { min: 1, max: 1 }, kinds: ["listen_and_choose", "sort_by_group", "compare_quantities"] },
  mediaRequests: "content/v2/pilot/media-requests.json",
  mediaIndex: null,
  versions: [
    { lessonId: "LSN2-PS-9001", version: 1, source: "content/v2/pilot/ps-les-mots-du-jardin.json" },
    { lessonId: "LSN2-MS-9001", version: 1, source: "content/v2/pilot/ms-le-panier-d-oka.json" },
    { lessonId: "LSN2-GS-9001", version: 1, source: "content/v2/pilot/gs-les-coquillages-d-oka.json" },
  ],
};

/* ------------------------------------------------------------------ sources */

export type PilotPackageSources = { manifest: unknown; files: ReadonlyMap<string, PilotLoadedFile> };

function manifestPaths(m: PilotPackageManifest): string[] {
  return [...m.versions.map((v) => v.source), ...(m.mediaRequests ? [m.mediaRequests] : []), ...(m.mediaIndex ? [m.mediaIndex] : [])];
}

/** Reads every file a (valid) manifest names, each through readPilotFile. */
export function readPilotSources(root: string, manifest: unknown): PilotPackageSources {
  const m = pilotPackageManifest.safeParse(manifest);
  if (!m.success) fail("source_invalid", `package manifest: ${zodIssues("manifest", m.error).slice(0, 8).join("; ")}`);
  const files = new Map<string, PilotLoadedFile>();
  for (const p of manifestPaths(m.data)) files.set(p, readPilotFile(root, p));
  return { manifest, files };
}

/** Pure counterpart for tests and callers holding texts: each key is still a checked pilot path. */
export function pilotSourcesFromTexts(manifest: unknown, texts: Readonly<Record<string, string>>): PilotPackageSources {
  const files = new Map<string, PilotLoadedFile>();
  for (const [p, t] of Object.entries(texts)) files.set(p, loadedFromBytes(p, Buffer.from(t, "utf8")));
  return { manifest, files };
}

/* ------------------------------------------------------------------ context */

export type PilotAuthoringContext = {
  grades: GradeRegistry;
  release: CurriculumRelease;
  objectives: readonly CurriculumObjective[];
  /** Calendar version whose DEFAULT vacation policy decides date eligibility. */
  calendar: CalendarConfig;
};

export function pilotContextFromFoundations(f: Pick<Foundations, "grades" | "release" | "objectives" | "calendar">): PilotAuthoringContext {
  return { grades: f.grades, release: f.release, objectives: f.objectives, calendar: f.calendar };
}

/* ------------------------------------------------------------------ lesson pinning */

export type UnpinnedMediaRef = Omit<MediaRef, "sha256">;
type Unpin<T> = T extends MediaRef ? UnpinnedMediaRef : T extends readonly (infer U)[] ? Unpin<U>[] : T extends object ? { [K in keyof T]: Unpin<T[K]> } : T;
/** A validated descriptor with refs reduced to (mediaId, version); pins are kept beside it. */
export type UnpinnedPilotLesson = Unpin<PilotLesson>;

/** A not-yet-validated media ref: an object with an own "mediaId"; version and sha256 may be absent. */
type MediaRefCandidate = { readonly mediaId: unknown; readonly version?: unknown; readonly sha256?: unknown };
const isPlainObject = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === "object" && !Array.isArray(v);
const isMediaRefCandidate = (o: Readonly<Record<string, unknown>>): o is MediaRefCandidate => Object.hasOwn(o, "mediaId");

/** Maps every media ref object (an object with an own "mediaId") of a JSON value; bounded depth. */
function mapRefs(value: unknown, fn: (ref: MediaRefCandidate, at: string) => unknown, issues: string[], at = "lesson", depth = 0): unknown {
  if (depth > MAX_LESSON_DEPTH) {
    issues.push(`${at}:too_deep`);
    return null;
  }
  if (Array.isArray(value)) return value.map((v, i) => mapRefs(v, fn, issues, `${at}.${i}`, depth + 1));
  if (isPlainObject(value)) {
    if (isMediaRefCandidate(value)) return fn(value, at);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapRefs(v, fn, issues, `${at}.${k}`, depth + 1)]));
  }
  return value;
}

const unpinnedRef = z.strictObject({ mediaId, version: recordVersion });
const refKeyOf = (r: { readonly mediaId: unknown; readonly version?: unknown }) => `${String(r.mediaId)}@${String(r.version)}`;

type ParsedLesson = { parsed: PilotLesson; lesson: UnpinnedPilotLesson; pins: Readonly<Record<string, string>> | null };

/**
 * Validates a raw descriptor with the shared pilotLesson contract. Unpinned refs are checked strictly as
 * (mediaId, version) and given a per-ref probe digest ONLY to run the contract's refinements; the probe
 * never leaves this function (the result is unpinned, pins null).
 */
function parseLessonDescriptor(raw: unknown, pinning: "pinned" | "unpinned", issues: string[]): ParsedLesson | null {
  const before = issues.length;
  const probe = mapRefs(
    raw,
    (o, at) => {
      if (pinning === "pinned") {
        if (!mediaRef.safeParse(o).success) issues.push(`lesson:${at}:${o.sha256 === undefined ? "unpinned_ref_in_pinned_fixture" : "invalid_media_ref"}`);
        return o;
      }
      const r = unpinnedRef.safeParse(o);
      if (!r.success) {
        issues.push(`lesson:${at}:${o.sha256 !== undefined ? "pinned_ref_in_unpinned_fixture" : "invalid_media_ref"}`);
        return o;
      }
      return { ...r.data, sha256: sha256(`${UNPINNED_PROBE}\u0000${refKeyOf(r.data)}`) };
    },
    issues,
  );
  if (issues.length > before) return null;
  const r = pilotLesson.safeParse(probe);
  if (!r.success) {
    issues.push(...zodIssues("lesson", r.error));
    return null;
  }
  const strip: string[] = [];
  const lesson = mapRefs(r.data, (o) => ({ mediaId: o.mediaId, version: o.version }), strip) as UnpinnedPilotLesson;
  const pins =
    pinning === "pinned"
      ? Object.fromEntries(r.data.activities.flatMap((a) => pilotActivityMediaUses(a).map((u) => [mediaRefKey(u.ref), u.ref.sha256] as const)).sort((a, b) => cmp(a[0], b[0])))
      : null;
  return { parsed: r.data, lesson, pins };
}

/** Re-pins an unpinned lesson with its recorded pins and re-validates it with the shared contract. */
export function pinPilotLesson(lesson: UnpinnedPilotLesson, pins: Readonly<Record<string, string>>): PilotLesson {
  const issues: string[] = [];
  const pinned = mapRefs(lesson, (o) => ({ mediaId: o.mediaId, version: o.version, sha256: Object.hasOwn(pins, refKeyOf(o)) ? pins[refKeyOf(o)] : undefined }), issues);
  return pilotLesson.parse(pinned);
}

/* ------------------------------------------------------------------ candidate model */

export type PilotCheckMode = "draft" | "publish";

export type PilotMediaUseRow = {
  activityKey: string;
  role: string;
  kind: MediaKind;
  mediaId: string;
  version: number;
  sha256: string | null;
  /** "<GRADE>:<activityKey>:<role>" */
  tag: string;
  /** Audio: the activity's French text the recording must transcribe exactly. */
  expectedTranscriptFr: string | null;
  /** compare_quantities / match_equal_sets group picture: the quantity it must depict. */
  quantity: number | null;
};

export type PilotVersionCandidate = {
  key: string;
  lessonId: string;
  version: number;
  grade: string;
  gradeLabelFr: string;
  releaseId: string;
  plannedDate: string;
  calendar: CalendarRef;
  day: { isoWeekday: number; duringVacation: boolean };
  provisional: boolean;
  contentOrigin: "test_fixture";
  source: PilotSourceFile;
  pinning: "pinned" | "unpinned";
  lesson: UnpinnedPilotLesson;
  pins: Readonly<Record<string, string>> | null;
  objectives: { id: string; statement: string; evidenceMode: EvidenceMode; introduce: string }[];
  mediaUses: PilotMediaUseRow[];
  identity: PilotVersionIdentity;
};

export type PilotPackageCandidate = {
  status: "draft_candidate";
  /** Never active: activation belongs to the coordinator-owned publication path. */
  activation: "inactive";
  mode: PilotCheckMode;
  manifest: PilotPackageManifest;
  /** Sorted by "<lessonId>@<version>". */
  versions: PilotVersionCandidate[];
  mediaRequests: { file: PilotSourceFile; requests: PilotMediaRequests } | null;
  mediaIndex: { file: PilotSourceFile; index: PilotMediaIndex } | null;
  identity: PilotIdentityReport;
};

export type PilotCheckResult = { ok: true; issues: []; candidate: PilotPackageCandidate } | { ok: false; issues: string[]; candidate: null };

const AUDIO_TEXT = new Map<string, "introFr" | "promptFr" | "helpFr" | "positiveFr" | "retryFr">([
  ["intro_audio", "introFr"],
  ["prompt_audio", "promptFr"],
  ["help_audio", "helpFr"],
  ["positive_audio", "positiveFr"],
  ["retry_audio", "retryFr"],
]);

function depictedQuantity(a: PilotActivity, role: string): number | null {
  if (a.kind !== "compare_quantities" && a.kind !== "match_equal_sets") return null;
  if (a.kind === "match_equal_sets" && role === "model") return a.params.model.quantity;
  return a.params.groups.find((g) => role === `group:${g.key}`)?.quantity ?? null;
}

function mediaUseRows(lesson: PilotLesson, grade: string, pinned: boolean): PilotMediaUseRow[] {
  return lesson.activities.flatMap((a: PilotActivity) =>
    pilotActivityMediaUses(a).map((u) => {
      const field = AUDIO_TEXT.get(u.role);
      return {
        activityKey: a.key,
        role: u.role,
        kind: u.kind,
        mediaId: u.ref.mediaId,
        version: u.ref.version,
        sha256: pinned ? u.ref.sha256 : null,
        tag: `${grade}:${a.key}:${u.role}`,
        expectedTranscriptFr: u.kind === "audio" && field ? a[field] : null,
        quantity: depictedQuantity(a, u.role),
      };
    }),
  );
}

/* ------------------------------------------------------------------ checks */

type VersionInput = { v: PilotPackageManifest["versions"][number]; file: PilotLoadedFile | null };

function checkVersion(
  { v, file }: VersionInput,
  manifest: PilotPackageManifest,
  ctx: PilotAuthoringContext,
  calendar: ReturnType<typeof expandCalendar>,
  objectives: ReadonlyMap<string, CurriculumObjective>,
  mode: PilotCheckMode,
  issues: string[],
): (Omit<PilotVersionCandidate, "identity"> & { parsed: PilotLesson }) | null {
  const key = `${v.lessonId}@${v.version}`;
  const at = (s: string) => issues.push(`${key}:${s}`);
  if (!file) return null;
  const fx = pilotFixture.safeParse(file.json);
  if (!fx.success) {
    for (const i of zodIssues("fixture", fx.error)) at(i);
    return null;
  }
  const f = fx.data;
  if (f.lesson === undefined) {
    at("fixture:lesson:missing");
    return null;
  }
  const before = issues.length;

  // Identity and grade scope.
  if (LESSON_ID_RE.exec(v.lessonId)?.[1] !== f.grade) at(`lesson_id_grade_mismatch:${f.grade}`);
  if (!manifest.scope.grades.includes(f.grade)) at(`grade_out_of_scope:${f.grade}`);
  const grade = findGrade(ctx.grades, f.grade);

  // Date: scope month, then the calendar's DEFAULT policy.
  if (yearMonthOf(f.plannedDate) !== manifest.scope.month) at(`date_outside_scope_month:${f.plannedDate}`);
  const cal = ctx.calendar;
  const day = f.plannedDate >= cal.range.start && f.plannedDate <= cal.range.end ? calendarDayOn(calendar, f.plannedDate) : null;
  if (!day) at(`date_outside_calendar:${f.plannedDate}`);
  else if (!day.eligible) at(`date_not_eligible:${f.plannedDate}:${day.exclusionReasons.join("+")}`);

  // Descriptor (shared contract).
  const lessonIssues: string[] = [];
  const parsed = parseLessonDescriptor(f.lesson, f.mediaPinning, lessonIssues);
  for (const i of lessonIssues) at(i);
  if (!parsed) return null;

  // Objectives: same release, same grade, introduced by the planned month, evidence mode served.
  const month = yearMonthOf(f.plannedDate);
  const objectiveRows: PilotVersionCandidate["objectives"] = [];
  for (const id of parsed.parsed.objectiveIds) {
    const o = objectives.get(id);
    if (!o) {
      at(`unknown_objective:${id}`);
      continue;
    }
    if (o.releaseId !== manifest.releaseId) at(`objective_other_release:${id}`);
    if (o.grade !== f.grade) at(`objective_other_grade:${id}`);
    if (o.progression.introduce > month) at(`objective_not_introduced_by:${id}:${month}`);
    objectiveRows.push({ id, statement: o.statement, evidenceMode: o.evidence.mode, introduce: o.progression.introduce });
  }
  for (const a of parsed.parsed.activities) {
    const o = objectives.get(a.objectiveId);
    if (o && !PILOT_KIND_EVIDENCE[a.kind].includes(o.evidence.mode)) at(`kind_cannot_serve_evidence:${a.key}:${a.objectiveId}:${o.evidence.mode}`);
  }

  if (mode === "publish") {
    if (f.mediaPinning !== "pinned") at("unpinned_media");
    if (f.provisional) at("provisional_not_publishable");
  }
  if (issues.length > before || !grade || !day) return null;

  return {
    key,
    lessonId: v.lessonId,
    version: v.version,
    grade: f.grade,
    gradeLabelFr: grade.labelFr,
    releaseId: manifest.releaseId,
    plannedDate: f.plannedDate,
    calendar: { id: cal.id, version: cal.version },
    day: { isoWeekday: day.isoWeekday, duringVacation: day.duringVacation },
    provisional: f.provisional,
    contentOrigin: "test_fixture",
    source: { path: file.path, bytes: file.bytes, sha256: file.sha256 },
    pinning: f.mediaPinning,
    lesson: parsed.lesson,
    pins: parsed.pins,
    objectives: objectiveRows,
    mediaUses: mediaUseRows(parsed.parsed, f.grade, f.mediaPinning === "pinned"),
    parsed: parsed.parsed,
  };
}

/** Requests as the kind / grade / transcript / group lookup, exact both ways for every covered grade. */
function requestIssues(versions: readonly { grade: string; mediaUses: PilotMediaUseRow[] }[], req: PilotMediaRequests): string[] {
  const issues: string[] = [];
  const byKey = new Map(req.requests.map((r) => [refKeyOf(r), r]));
  const declared = new Map<string, string>(req.requests.flatMap((r) => r.usedBy.map((t) => [t, refKeyOf(r)] as const)));
  const used = new Set<string>();
  for (const v of versions) {
    for (const u of v.mediaUses) {
      const key = refKeyOf(u);
      used.add(u.tag);
      const r = byKey.get(key);
      if (!r) {
        issues.push(`media_not_requested:${u.tag}:${key}`);
        continue;
      }
      if (r.kind !== u.kind) issues.push(`media_kind_mismatch:${u.tag}:${key}`);
      if (!r.grades.includes(v.grade)) issues.push(`media_request_grade:${u.tag}:${key}`);
      if (declared.get(u.tag) !== key) issues.push(`media_usage_not_declared:${u.tag}:${key}`);
      if (r.kind === "audio" && u.expectedTranscriptFr !== null && r.transcriptFr !== u.expectedTranscriptFr) issues.push(`transcript_mismatch:${u.tag}`);
      if (r.kind === "illustration") {
        if (r.role === "style-master") issues.push(`style_master_used:${u.tag}`);
        if (u.quantity !== null && !r.group) issues.push(`group_layout_missing:${u.tag}`);
        if (u.quantity === null && r.group) issues.push(`group_picture_misused:${u.tag}`);
        if (u.quantity !== null && r.group && r.group.quantity !== u.quantity) issues.push(`group_quantity_mismatch:${u.tag}`);
      }
    }
  }
  const covered = new Set(versions.map((v) => v.grade));
  for (const tag of [...declared.keys()].sort(cmp)) if (covered.has(tag.split(":")[0]!) && !used.has(tag)) issues.push(`media_request_unused:${tag}`);
  return issues;
}

/** The index: exact set of used refs, digests, kind, scope, review (approved for publish), text alternatives. */
function indexIssues(
  versions: readonly { grade: string; mediaUses: PilotMediaUseRow[] }[],
  index: PilotMediaIndex,
  req: PilotMediaRequests | null,
  release: string,
  mode: PilotCheckMode,
): string[] {
  const issues: string[] = [];
  const byKey = new Map(index.media.map((m) => [mediaRefKey(m), m]));
  const requests = new Map((req?.requests ?? []).map((r) => [refKeyOf(r), r]));
  const used = new Set<string>();
  for (const v of versions) {
    for (const u of v.mediaUses) {
      const key = refKeyOf(u);
      used.add(key);
      const m = byKey.get(key);
      if (!m) {
        issues.push(`media_index_missing:${u.tag}:${key}`);
        continue;
      }
      if (u.sha256 !== null && m.sha256 !== u.sha256) issues.push(`media_digest_mismatch:${u.tag}`);
      if (m.kind !== u.kind) issues.push(`media_index_kind_mismatch:${u.tag}`);
      if (m.scope.releaseId !== release) issues.push(`media_other_release:${u.tag}`);
      if (!m.scope.grades.includes(v.grade)) issues.push(`media_other_grade:${u.tag}`);
      if (m.review.status === "rejected" || m.review.status === "withdrawn") issues.push(`media_not_usable:${u.tag}`);
      else if (mode === "publish" && m.review.status !== "approved") issues.push(`media_not_approved:${u.tag}`);
      if (m.kind === "audio" && u.expectedTranscriptFr !== null && m.transcriptFr !== u.expectedTranscriptFr) issues.push(`media_transcript_mismatch:${u.tag}`);
      const r = requests.get(key);
      if (m.kind === "illustration" && r?.kind === "illustration" && r.altFr !== m.altFr) issues.push(`media_alt_differs_from_request:${u.tag}`);
    }
  }
  for (const key of [...byKey.keys()].sort(cmp)) if (!used.has(key)) issues.push(`media_index_extra:${key}`);
  return issues;
}

function parseFile<S extends z.ZodType>(schema: S, file: PilotLoadedFile, issues: string[]): z.output<S> | null {
  const r = schema.safeParse(file.json);
  if (r.success) return r.data;
  issues.push(...zodIssues(file.path, r.error));
  return null;
}

const mediaSetDigest = (uses: readonly PilotMediaUseRow[]) =>
  sha256(
    canonicalJson(
      [...new Map(uses.map((u) => [refKeyOf(u), { mediaId: u.mediaId, version: u.version, kind: u.kind, sha256: u.sha256 }])).entries()]
        .sort((a, b) => cmp(a[0], b[0]))
        .map(([, v]) => v),
    ),
  );

/**
 * Validates one package (one or more versions) against the foundations. Never throws for content problems:
 * every issue is returned. A successful result is a typed, inactive draft candidate with sorted identities.
 */
export function checkPilotPackage(sources: PilotPackageSources, ctx: PilotAuthoringContext, opts: { mode?: PilotCheckMode } = {}): PilotCheckResult {
  const mode = opts.mode ?? "draft";
  const m = pilotPackageManifest.safeParse(sources.manifest);
  if (!m.success) return { ok: false, issues: zodIssues("manifest", m.error), candidate: null };
  const manifest = m.data;
  const issues: string[] = [];

  // Package facts: no canonical activation, release, calendar, scope.
  if (manifest.contentOrigin !== "test_fixture") issues.push("canonical_activation_not_available");
  if (manifest.releaseId !== ctx.release.releaseId) issues.push(`release_mismatch:${manifest.releaseId}`);
  if (manifest.calendar.id !== ctx.calendar.id || manifest.calendar.version !== ctx.calendar.version) issues.push(`calendar_mismatch:${manifest.calendar.id}@${manifest.calendar.version}`);
  if (ctx.calendar.academicYear !== ctx.release.academicYear) issues.push("calendar_academic_year_mismatch");
  if (manifest.scope.month < ctx.release.window.start || manifest.scope.month > ctx.release.window.end) issues.push(`scope_month_outside_release_window:${manifest.scope.month}`);
  for (const g of manifest.scope.grades) {
    const def = findGrade(ctx.grades, g);
    if (!def) issues.push(`unknown_grade:${g}`);
    else if (def.status !== "active") issues.push(`grade_not_active:${g}`);
    if (!ctx.release.gradeCodes.includes(g)) issues.push(`grade_not_in_release:${g}`);
  }

  // Files: exactly the manifest's paths.
  const named = new Set(manifestPaths(manifest));
  for (const p of [...sources.files.keys()].sort(cmp)) if (!named.has(p)) issues.push(`source_not_in_manifest:${p}`);
  const file = (p: string): PilotLoadedFile | null => {
    const f = sources.files.get(p);
    if (!f) issues.push(`source_missing:${p}`);
    return f ?? null;
  };
  let mediaRequests: PilotPackageCandidate["mediaRequests"] = null;
  if (manifest.mediaRequests) {
    const f = file(manifest.mediaRequests);
    const requests = f ? parseFile(pilotMediaRequests, f, issues) : null;
    if (f && requests) mediaRequests = { file: { path: f.path, bytes: f.bytes, sha256: f.sha256 }, requests };
  }
  let mediaIndex: PilotPackageCandidate["mediaIndex"] = null;
  if (manifest.mediaIndex) {
    const f = file(manifest.mediaIndex);
    const index = f ? parseFile(pilotMediaIndex, f, issues) : null;
    if (f && index) mediaIndex = { file: { path: f.path, bytes: f.bytes, sha256: f.sha256 }, index };
  } else if (mode === "publish") issues.push("media_index_required");

  // Versions.
  const expanded = expandCalendar(ctx.calendar);
  const objectives = new Map(ctx.objectives.map((o) => [o.id, o]));
  const versions = manifest.versions
    .map((v) => checkVersion({ v, file: file(v.source) }, manifest, ctx, expanded, objectives, mode, issues))
    .filter((v): v is NonNullable<ReturnType<typeof checkVersion>> => v !== null)
    .sort((a, b) => cmp(a.key, b.key));

  // Design coverage across the package.
  for (const g of manifest.scope.grades) {
    const n = manifest.versions.filter((v) => LESSON_ID_RE.exec(v.lessonId)?.[1] === g).length;
    if (n < manifest.scope.versionsPerGrade.min || n > manifest.scope.versionsPerGrade.max) issues.push(`grade_coverage:${g}:${n}`);
  }
  const kinds = new Set(versions.flatMap((v) => v.parsed.activities.map((a) => a.kind)));
  for (const k of manifest.scope.kinds) if (!kinds.has(k)) issues.push(`kind_uncovered:${k}`);
  const titles = new Map<string, Set<string>>();
  for (const v of versions) titles.set(v.parsed.titleFr, (titles.get(v.parsed.titleFr) ?? new Set()).add(v.lessonId));
  for (const [t, ids] of titles) if (ids.size > 1) issues.push(`duplicate_title:${t}`);

  // Media lookups (optional in draft; the index is mandatory and exact for publish).
  if (mediaRequests) {
    for (const d of duplicatesOf(versions.flatMap((v) => [...new Set(v.parsed.activities.map((a) => `${v.grade}:${a.key}`))]))) issues.push(`ambiguous_media_usage_tag:${d}`);
    issues.push(...requestIssues(versions, mediaRequests.requests));
  }
  if (mediaIndex) issues.push(...indexIssues(versions, mediaIndex.index, mediaRequests?.requests ?? null, manifest.releaseId, mode));

  if (issues.length > 0 || versions.length !== manifest.versions.length) {
    return { ok: false, issues: issues.length > 0 ? issues : ["version_not_validated"], candidate: null };
  }

  const finished: PilotVersionCandidate[] = versions.map(({ parsed: _parsed, ...v }) => ({
    ...v,
    identity: {
      lessonId: v.lessonId,
      version: v.version,
      grade: v.grade,
      plannedDate: v.plannedDate,
      source: v.source.path,
      sourceSha256: v.source.sha256,
      contentSha256: sha256(canonicalJson({ schema: PILOT_SCHEMA, lesson: v.lesson, pins: v.pins })),
      mediaSetSha256: mediaSetDigest(v.mediaUses),
    },
  }));
  const identities = finished.map((v) => v.identity);
  const packageSha256 = sha256(
    canonicalJson({
      schema: PILOT_PACKAGE_DIGEST_SCHEMA,
      releaseId: manifest.releaseId,
      contentOrigin: manifest.contentOrigin,
      calendar: manifest.calendar,
      scope: { ...manifest.scope, grades: [...manifest.scope.grades].sort(cmp), kinds: [...manifest.scope.kinds].sort(cmp) },
      versions: identities,
      mediaRequests: mediaRequests?.file ?? null,
      mediaIndex: mediaIndex?.file ?? null,
    }),
  );
  return {
    ok: true,
    issues: [],
    candidate: {
      status: "draft_candidate",
      activation: "inactive",
      mode,
      manifest,
      versions: finished,
      mediaRequests,
      mediaIndex,
      identity: { schema: PILOT_IDENTITY_SCHEMA, packageSha256, releaseId: manifest.releaseId, calendar: manifest.calendar, versions: identities },
    },
  };
}

/** The reference command's extra assertion: EXACTLY three versions, one each of PS / MS / GS, all in September 2026. */
export function pilotReferenceIssues(c: PilotPackageCandidate): string[] {
  const issues: string[] = [];
  if (c.versions.length !== 3) issues.push(`reference_version_count:${c.versions.length}`);
  const grades = c.versions.map((v) => v.grade).sort(cmp);
  if (grades.join(",") !== "GS,MS,PS") issues.push(`reference_grades:${grades.join(",")}`);
  for (const v of c.versions) if (yearMonthOf(v.plannedDate) !== "2026-09") issues.push(`reference_date:${v.key}:${v.plannedDate}`);
  const kinds = new Set(c.versions.flatMap((v) => v.lesson.activities.map((a) => a.kind)));
  // The reference package keeps its own declared mechanics; later additive kinds are not required of it.
  for (const k of PILOT_REFERENCE_MANIFEST.scope.kinds) if (!kinds.has(k)) issues.push(`reference_kind_missing:${k}`);
  if (!c.mediaRequests) issues.push("reference_media_requests_missing");
  return issues;
}

/* ------------------------------------------------------------------ editable-draft policy */

/**
 * The authoring policy, mirrored by docs/v2-phase03/AUTHORING.md. Roles follow 0024 (docs/v2-phase02/STORAGE.md):
 * content rows are written only by teka_migrator into a DRAFT release; publication only through
 * teka_v2.publish_release(); teka_app reads published rows; teka_editor has no teka_v2 privilege.
 */
export const PILOT_AUTHORING_POLICY = {
  schema: "teka-v2-pilot-policy/1",
  draft: "A version absent from the baseline identity report is an editable draft: any content field may change; every run re-validates the whole package.",
  frozen: "A version present in the baseline is frozen: any content change needs the next version number (contiguous, never reused). A planned-date change is schedule, not content.",
  identity: "The lesson id fixes the grade. contentOrigin is test_fixture only; canonical activation is not available in this phase and is refused, never inferred.",
  publish: "Requires pinned refs, an exact media index whose every used version is approved by an owner or educator, and non-provisional fixtures. publish-check reports; it never writes.",
  roles: {
    author: "Edits content/v2/pilot files and runs check / prepare / identity / publish-check offline. No database access.",
    teka_migrator: "Only role that may later seed lesson_version / lesson_media rows into a draft release and call teka_v2.publish_release (coordinator-owned, not implemented here).",
    teka_app: "Reads published rows only (published_read toggle). Never writes content.",
    teka_editor: "No teka_v2 privilege.",
  },
} as const;

export type PilotRevisionChange = { key: string; change: "unchanged" | "replanned" | "new_version" | "new_lesson" | "dropped" };

/** Compares a candidate identity with a FROZEN baseline identity (e.g. the report handed to review or seeding). */
export function pilotRevisionIssues(baseline: PilotIdentityReport, next: PilotIdentityReport): { issues: string[]; changes: PilotRevisionChange[] } {
  const issues: string[] = [];
  const changes: PilotRevisionChange[] = [];
  if (baseline.releaseId !== next.releaseId) issues.push(`baseline_other_release:${baseline.releaseId}`);
  const key = (v: PilotVersionIdentity) => `${v.lessonId}@${v.version}`;
  const base = new Map(baseline.versions.map((v) => [key(v), v]));
  const maxBase = new Map<string, number>();
  for (const v of baseline.versions) maxBase.set(v.lessonId, Math.max(maxBase.get(v.lessonId) ?? 0, v.version));
  const fresh = new Map<string, number[]>();
  for (const n of [...next.versions].sort((a, b) => cmp(key(a), key(b)))) {
    const b = base.get(key(n));
    if (b) {
      if (b.contentSha256 !== n.contentSha256 || b.grade !== n.grade) issues.push(`frozen_version_changed:${key(n)}:bump_to_${(maxBase.get(n.lessonId) ?? n.version) + 1}`);
      changes.push({ key: key(n), change: b.plannedDate !== n.plannedDate ? "replanned" : "unchanged" });
      continue;
    }
    fresh.set(n.lessonId, [...(fresh.get(n.lessonId) ?? []), n.version]);
    changes.push({ key: key(n), change: maxBase.has(n.lessonId) ? "new_version" : "new_lesson" });
  }
  for (const [id, vs] of fresh) {
    const start = (maxBase.get(id) ?? 0) + 1;
    const sorted = [...vs].sort((a, b) => a - b);
    if (sorted.some((v, i) => v !== start + i)) issues.push(`version_gap:${id}:expected_${start}`);
  }
  const nextKeys = new Set(next.versions.map(key));
  for (const k of [...base.keys()].sort(cmp)) if (!nextKeys.has(k)) changes.push({ key: k, change: "dropped" });
  return { issues, changes };
}

/* ------------------------------------------------------------------ preview */

export type PilotPreviewOption = {
  role: "choice" | "group" | "item" | "target" | "token" | "model";
  key: string;
  labelFr: string;
  media: string;
  /** Single-choice kinds: whether this option is the answer; null otherwise. */
  correct: boolean | null;
  groupKey: string | null;
  quantity: number | null;
};

export type PilotPreviewMedia = {
  ref: string;
  kind: MediaKind;
  sha256: string | null;
  uses: string[];
  altFr: string | null;
  transcriptFr: string | null;
  textSource: "media_index" | "media_request" | "none";
  review: MediaReviewStatus | "not_reviewed";
  rights: MediaMetadata["rights"] | null;
};

export type PilotPreview = {
  schema: typeof PILOT_PREVIEW_SCHEMA;
  status: "draft_candidate";
  activation: "inactive";
  lessonId: string;
  version: number;
  grade: string;
  gradeLabelFr: string;
  releaseId: string;
  plannedDate: string;
  day: { isoWeekday: number; duringVacation: boolean };
  provisional: boolean;
  pinning: "pinned" | "unpinned";
  contentSha256: string;
  titleFr: string;
  parentSummaryFr: string;
  objectives: PilotVersionCandidate["objectives"];
  activities: {
    key: string;
    kind: PilotKind;
    objectiveId: string;
    introFr: string;
    promptFr: string;
    helpFr: string;
    positiveFr: string;
    retryFr: string;
    target: "most" | "fewest" | null;
    options: PilotPreviewOption[];
  }[];
  media: PilotPreviewMedia[];
  /** The player's lesson input, only when every ref is pinned. */
  player: { lessonId: string; version: number; content: PilotLesson } | null;
};

/** Typed editorial projection of one validated version (a renderer route comes later). */
export function pilotPreview(c: PilotPackageCandidate, v: PilotVersionCandidate): PilotPreview {
  const index = new Map((c.mediaIndex?.index.media ?? []).map((m) => [mediaRefKey(m), m]));
  const requests = new Map((c.mediaRequests?.requests.requests ?? []).map((r): [string, PilotMediaRequest] => [refKeyOf(r), r]));
  const media = new Map<string, PilotPreviewMedia>();
  for (const u of v.mediaUses) {
    const ref = refKeyOf(u);
    const existing = media.get(ref);
    if (existing) {
      existing.uses.push(u.tag);
      continue;
    }
    const m = index.get(ref);
    const r = requests.get(ref);
    media.set(ref, {
      ref,
      kind: u.kind,
      sha256: u.sha256,
      uses: [u.tag],
      altFr: m ? (m.kind === "illustration" ? m.altFr : null) : r?.kind === "illustration" ? r.altFr : null,
      transcriptFr: m ? (m.kind === "audio" ? m.transcriptFr : null) : r?.kind === "audio" ? r.transcriptFr : null,
      textSource: m ? "media_index" : r ? "media_request" : "none",
      review: m ? m.review.status : "not_reviewed",
      rights: m ? m.rights : null,
    });
  }
  const opt = (role: PilotPreviewOption["role"], o: { key: string; labelFr: string; illustration: UnpinnedMediaRef }, extra: Partial<PilotPreviewOption> = {}): PilotPreviewOption => ({
    role,
    key: o.key,
    labelFr: o.labelFr,
    media: refKeyOf(o.illustration),
    correct: null,
    groupKey: null,
    quantity: null,
    ...extra,
  });
  const activities = v.lesson.activities.map((a) => {
    let options: PilotPreviewOption[];
    let target: "most" | "fewest" | null = null;
    switch (a.kind) {
      case "listen_and_choose":
        options = a.params.choices.map((ch) => opt("choice", ch, { correct: ch.key === a.params.correctKey }));
        break;
      case "sort_by_group":
        options = [...a.params.groups.map((g) => opt("group", g)), ...a.params.items.map((it) => opt("item", it, { groupKey: it.groupKey }))];
        break;
      case "compare_quantities": {
        target = a.params.target;
        const qs = a.params.groups.map((g) => g.quantity);
        const pick = target === "most" ? Math.max(...qs) : Math.min(...qs);
        options = a.params.groups.map((g) => opt("group", g, { quantity: g.quantity, correct: g.quantity === pick }));
        break;
      }
      case "order_sequence":
        // Listed in the correct order.
        options = a.params.items.map((it) => opt("item", it));
        break;
      case "build_collection":
        options = [opt("token", { key: "token", ...a.params.token }), ...a.params.targets.map((t) => opt("target", t, { quantity: t.count }))];
        break;
      case "match_equal_sets": {
        const want = a.params.model.quantity;
        options = [opt("model", a.params.model, { quantity: want }), ...a.params.groups.map((g) => opt("group", g, { quantity: g.quantity, correct: g.quantity === want }))];
        break;
      }
      case "guided_practice":
        options = a.params.steps.map((st) => opt("item", st));
        break;
      default: {
        const unreachable: never = a;
        return unreachable;
      }
    }
    return { key: a.key, kind: a.kind, objectiveId: a.objectiveId, introFr: a.introFr, promptFr: a.promptFr, helpFr: a.helpFr, positiveFr: a.positiveFr, retryFr: a.retryFr, target, options };
  });
  return {
    schema: PILOT_PREVIEW_SCHEMA,
    status: "draft_candidate",
    activation: "inactive",
    lessonId: v.lessonId,
    version: v.version,
    grade: v.grade,
    gradeLabelFr: v.gradeLabelFr,
    releaseId: v.releaseId,
    plannedDate: v.plannedDate,
    day: v.day,
    provisional: v.provisional,
    pinning: v.pinning,
    contentSha256: v.identity.contentSha256,
    titleFr: v.lesson.titleFr,
    parentSummaryFr: v.lesson.parentSummaryFr,
    objectives: v.objectives,
    activities,
    media: [...media.values()].sort((a, b) => cmp(a.ref, b.ref)),
    player: v.pins ? { lessonId: v.lessonId, version: v.version, content: pinPilotLesson(v.lesson, v.pins) } : null,
  };
}

export function pilotPreviews(c: PilotPackageCandidate): PilotPreview[] {
  return c.versions.map((v) => pilotPreview(c, v));
}
