/**
 * LOCAL FIXTURE ONLY: the decision logic of `docs/v2-december/tools/publish-december.mjs --correct` (review 06-C N-1,
 * N-2, N-3), extracted so a unit test (mocked editorial API) and an integration test (the real route handler on a
 * disposable database) exercise exactly the code the tool runs. No file, network or database access here: every read
 * and write goes through the injected `call` and `lookup`.
 *
 * Correction mode, per batch row:
 * - the route has exactly one VISIBLE published edition of the row's lesson key:
 *   - identical content -> "already_current" (rerun after a lost publish response, or a verify);
 *   - a newer unpublished version that is exactly this candidate -> "draft_exists" (rerun after a lost draft response);
 *   - any other newer version -> refused;
 *   - otherwise -> "to_correct": version n+1 (the server's nextVersionNo), published with
 *     expectedVisibleEditionId = the visible edition (supersession compare-and-set);
 * - the route and the key have NO edition at all -> "to_create" (first publication, version 1): a batch may mix first
 *   publications and corrections (N-3);
 * - anything else (another lesson on the route, the key elsewhere, editions but none visible, two visible) -> refused.
 *
 * Resume policy of the superseded edition (N-1): "closed" by default. "resume_allowed" only when the operator asks for
 * it explicitly AND declares the superseded editions' known content defects (`defects`, possibly empty; every declared
 * slot must be a corrected row of this batch, verification V-2) AND, for every corrected row: the row is not declared
 * defective, and the superseded edition resolves with the SERVER's own rule (pilotMediaIssues empty: every pinned
 * mediaId@version present, same digest, same kind, same transcript) in at least one of the manifests the server serves
 * (verification V-1; several with the multi-manifest fixture store). Otherwise the whole run is refused before
 * anything is written.
 * Rule O-3 (N-4): a candidate that pins a mediaId@version the superseded edition also pins, with another digest, is
 * refused whatever the policy (new bytes need a new media version).
 */
import { canonicalJson } from "../../src/server/v2/pilot/authoring";
import { pilotMediaClosestIssues, pilotMediaIndexFor, type PilotMediaIndex } from "../../src/server/v2/pilot/media";
import { pilotLesson } from "../../src/shared/contracts/v2/pilot";

export type ResumePolicy = "closed" | "resume_allowed";
export const RESUME_POLICIES: readonly ResumePolicy[] = ["closed", "resume_allowed"];
export const DEFAULT_RESUME_POLICY: ResumePolicy = "closed";
export const SCOPE = "fixture_private_evaluation";
export const SLOT = 1;

/** Thrown with a message built from fixed codes, grades, dates and media ids only: safe to print. */
export class CorrectionRefusal extends Error {}
const refuse = (message: string): never => {
  throw new CorrectionRefusal(message);
};
const slotCode = (v: string): string => (/^\d{4}-\d{2}-\d{2}\/(PS|MS|GS)$/.test(v) ? v : "unprintable");
const code = (v: unknown): string => (typeof v === "string" && /^[A-Za-z0-9_:.@+()-]{1,160}$/.test(v) ? v : "unprintable");

export type Calendar = { profileId: string; versionNo: number };
export type Defaults = { calendar: Calendar; sourceReleaseId: string | null };
export type EditionSummary = { id: string; lessonKey: string; gradeCode: string; assignmentDate: string; visible: boolean };
export type EditionView = {
  edition: {
    id: string;
    lessonKey: string;
    versionNo: number;
    gradeCode: string;
    assignmentDate: string;
    slot: number;
    contentOrigin: string;
    baseLessonVersionId: string | null;
    calendar: Calendar;
    sourceReleaseId: string | null;
    status: string;
    visible: boolean;
    contentSha256: string;
  };
  content: unknown;
  versions: { id: string }[];
  nextVersionNo: number;
  routeVisibleEditionId: string | null;
  check?: { ok: boolean; issues?: { code: string }[] };
};
export type Call = (method: "GET" | "POST", route: string, expected: number, body?: unknown) => Promise<unknown>;
export type Lookup = { onDay: (grade: string, date: string) => Promise<EditionSummary[]>; keyed: (key: string) => Promise<EditionSummary[]> };
/** The manifests the server serves (the --manifest root first, then any other root of the fixture store). */
export type ServedIndexes = readonly PilotMediaIndex[];

export type RowStatus = "to_create" | "to_correct" | "already_current" | "draft_exists" | "draft_created" | "published" | "corrected";
export type CorrectionRow = {
  slot: string;
  date: string;
  grade: string;
  lessonKey: string;
  /** The pinned candidate lesson and its canonical JSON. */
  content: unknown;
  contentCanonical: string;
  defaults?: Defaults;
  status?: RowStatus;
  id?: string;
  contentSha256?: string;
  versionNo?: number;
  expectedVersionNo?: number;
  supersedes?: string | null;
  previousSha256?: string | null;
  previousVersionNo?: number | null;
  resumePolicy?: ResumePolicy | null;
};

export type ResumeRequest = {
  policy: ResumePolicy;
  /** Slots ("<date>/<grade>") whose superseded edition has a known content defect; null = not declared. */
  defects: ReadonlySet<string> | null;
};

/* ------------------------------------------------------------------ pure helpers */

/** Every pinned media reference ({mediaId, version, sha256}) in a stored lesson, in document order. */
export function pinnedRefs(content: unknown): { mediaId: string; version: number; sha256: string }[] {
  const out: { mediaId: string; version: number; sha256: string }[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (v === null || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.mediaId === "string" && typeof o.version === "number" && typeof o.sha256 === "string") {
      out.push({ mediaId: o.mediaId, version: o.version, sha256: o.sha256 });
      return;
    }
    for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(content);
  return out;
}

/** Rule O-3 between two pinned lessons: the same mediaId@version must pin the same digest. Sorted "id@v" list. */
export function o3Conflicts(oldContent: unknown, newContent: unknown): string[] {
  const old = new Map(pinnedRefs(oldContent).map((r) => [`${r.mediaId}@${r.version}`, r.sha256]));
  const bad = new Set<string>();
  for (const r of pinnedRefs(newContent)) {
    const k = `${r.mediaId}@${r.version}`;
    const prev = old.get(k);
    if (prev !== undefined && prev !== r.sha256) bad.add(k);
  }
  return [...bad].sort();
}

/**
 * Can a run already open on this (superseded) content still be played? The server resolves a lesson all-or-nothing
 * from ONE manifest (resolvePilotMedia -> pilotMediaIndexFor): [] when some served manifest resolves it, else the
 * closest manifest's issues, independent of the served order (codes name activity, role and ref only).
 */
export function resumeMediaIssues(oldContent: unknown, served: ServedIndexes): string[] {
  const lesson = pilotLesson.safeParse(oldContent);
  if (!lesson.success) return ["old_content_invalid"];
  if (served.length === 0) return ["no_served_manifest"];
  return pilotMediaIndexFor(lesson.data, served) ? [] : pilotMediaClosestIssues(lesson.data, served);
}

/** The resume policy for one corrected row, or a refusal message. */
export function decideResumePolicy(slot: string, oldContent: unknown, req: ResumeRequest, served: ServedIndexes): { ok: true; policy: ResumePolicy } | { ok: false; reason: string } {
  if (req.policy === "closed") return { ok: true, policy: "closed" };
  if (req.defects === null) return { ok: false, reason: `${slot}:resume_refused:declare_known_defects_of_the_superseded_editions` };
  if (req.defects.has(slot)) return { ok: false, reason: `${slot}:resume_refused:content_defect_flagged` };
  const issues = resumeMediaIssues(oldContent, served);
  if (issues.length > 0) return { ok: false, reason: `${slot}:resume_refused:old_edition_not_playable_from_served_manifests:${issues.length}:${issues.slice(0, 5).map(code).join(",")}` };
  return { ok: true, policy: "resume_allowed" };
}

/** Route, origin and calendar of a stored edition are this row's; the version and content are checked by the caller. */
export function sameRoute(row: CorrectionRow, view: EditionView): boolean {
  const e = view.edition;
  const d = row.defaults;
  return (
    d !== undefined &&
    e.lessonKey === row.lessonKey &&
    e.gradeCode === row.grade &&
    e.assignmentDate === row.date &&
    e.slot === SLOT &&
    e.contentOrigin === "fictional_fixture" &&
    e.baseLessonVersionId === null &&
    e.calendar.profileId === d.calendar.profileId &&
    e.calendar.versionNo === d.calendar.versionNo &&
    (d.sourceReleaseId === null || e.sourceReleaseId === d.sourceReleaseId)
  );
}

export function sameContent(row: CorrectionRow, view: EditionView): boolean {
  const stored = pilotLesson.safeParse(view.content);
  return stored.success && canonicalJson(stored.data) === row.contentCanonical;
}

export function draftBody(row: CorrectionRow): Record<string, unknown> {
  const d = row.defaults ?? refuse(`${row.slot}:defaults_missing`);
  return {
    lessonKey: row.lessonKey,
    expectedVersionNo: row.expectedVersionNo ?? 1,
    gradeCode: row.grade,
    calendar: d.calendar,
    assignmentDate: row.date,
    slot: SLOT,
    ...(d.sourceReleaseId ? { sourceReleaseId: d.sourceReleaseId } : {}),
    content: row.content,
  };
}

const issuesOf = (v: { issues?: { field?: string; code?: string }[] }): string =>
  (v.issues ?? [])
    .slice(0, 10)
    .map((i) => `${code(i.field)}=${code(i.code)}`)
    .join(",");

/* ------------------------------------------------------------------ plan (reads + dry-run validation only) */

type Validation = { ok?: boolean; nextVersionNo?: number; issues?: { field?: string; code?: string }[] };

/**
 * Plans the whole batch; writes nothing. Every row ends "to_create", "to_correct", "already_current" or "draft_exists",
 * with its resume policy decided; any refusal stops the run before a write.
 */
export async function planCorrect(
  call: Call,
  rows: CorrectionRow[],
  lookup: Lookup,
  defaultsFor: (grade: string) => Promise<Defaults>,
  resume: ResumeRequest,
  served: ServedIndexes,
): Promise<void> {
  // V-2: a declared defect must name a row of this batch (a typo must not leave the defective row undeclared).
  for (const s of resume.defects ?? []) if (!rows.some((r) => r.slot === s)) refuse(`usage:old_defects_slot_not_in_batch:${slotCode(s)}`);
  const defaults = new Map<string, Defaults>();
  for (const grade of new Set(rows.map((r) => r.grade))) defaults.set(grade, await defaultsFor(grade));
  for (const row of rows) {
    row.defaults = defaults.get(row.grade);
    const onDay = await lookup.onDay(row.grade, row.date);
    const keyed = await lookup.keyed(row.lessonKey);
    if (onDay.some((e) => e.lessonKey !== row.lessonKey)) refuse(`${row.slot}:conflict:another_lesson_on_day_and_grade`);
    if (keyed.some((e) => !onDay.some((o) => o.id === e.id))) refuse(`${row.slot}:conflict:lesson_key_used_elsewhere`);
    if (keyed.length === 0) {
      // First publication inside a correction batch (N-3): the route and the key are both unused.
      row.expectedVersionNo = 1;
      const v = (await call("POST", "/validate", 200, draftBody(row))) as Validation;
      if (v.ok !== true || v.nextVersionNo !== 1) refuse(`${row.slot}:server_validation:${issuesOf(v)}`);
      row.supersedes = null;
      row.previousSha256 = null;
      row.previousVersionNo = null;
      row.resumePolicy = null;
      row.status = "to_create";
      continue;
    }
    const visible = keyed.filter((e) => e.visible);
    if (visible.length !== 1) refuse(`${row.slot}:correct:route_needs_exactly_one_visible_edition`);
    const vid = visible[0]!.id;
    const vview = (await call("GET", `/editions/${vid}`, 200)) as EditionView;
    if (!sameRoute(row, vview) || vview.edition.status !== "published" || vview.routeVisibleEditionId !== vid) refuse(`${row.slot}:correct:visible_edition_unexpected`);
    row.supersedes = vid;
    row.previousSha256 = vview.edition.contentSha256;
    row.previousVersionNo = vview.edition.versionNo;
    if (sameContent(row, vview)) {
      row.id = vid;
      row.contentSha256 = vview.edition.contentSha256;
      row.versionNo = vview.edition.versionNo;
      row.resumePolicy = null;
      row.status = "already_current";
      continue;
    }
    const o3 = o3Conflicts(vview.content, row.content);
    if (o3.length > 0) refuse(`${row.slot}:o3:media_version_rebound:${o3.length}:${o3.slice(0, 5).map(code).join(",")}`);
    const decision = decideResumePolicy(row.slot, vview.content, resume, served);
    if (!decision.ok) refuse(decision.reason);
    else row.resumePolicy = decision.policy;
    const newest = vview.versions[0];
    if (newest && newest.id !== vid) {
      // A newer, unpublished version exists: only an exact draft of this candidate may be reused.
      const dview = (await call("GET", `/editions/${newest.id}`, 200)) as EditionView;
      if (!sameRoute(row, dview) || !sameContent(row, dview) || dview.edition.status !== "draft" || dview.edition.versionNo !== vview.nextVersionNo - 1) refuse(`${row.slot}:correct:newer_version_differs`);
      row.id = newest.id;
      row.contentSha256 = dview.edition.contentSha256;
      row.versionNo = dview.edition.versionNo;
      row.status = "draft_exists";
      continue;
    }
    row.expectedVersionNo = vview.nextVersionNo;
    const v = (await call("POST", "/validate", 200, draftBody(row))) as Validation;
    if (v.ok !== true || v.nextVersionNo !== row.expectedVersionNo) refuse(`${row.slot}:server_validation:${issuesOf(v)}`);
    row.status = "to_correct";
  }
  // V-2: and a corrected one (a declared defect on a row that is created or already current declares nothing).
  for (const s of resume.defects ?? []) {
    const st = rows.find((r) => r.slot === s)?.status;
    if (st !== "to_correct" && st !== "draft_exists") refuse(`usage:old_defects_slot_not_a_corrected_row:${slotCode(s)}`);
  }
}

/* ------------------------------------------------------------------ publish (after a successful plan) */

export type PublicationText = { ownerWords: (row: CorrectionRow) => string };

/** The review block the API requires (literal true values; see editorial.ts pilotPublicationBody and the playbook note). */
export const TOOL_REVIEW = { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true } as const;

export async function publishCorrect(call: Call, rows: CorrectionRow[], text: PublicationText): Promise<void> {
  // All drafts first, so a creation refusal leaves nothing of this run visible.
  for (const row of rows.filter((r) => r.status === "to_correct" || r.status === "to_create")) {
    const created = (await call("POST", "/editions", 201, draftBody(row))) as { editionId: string; contentSha256: string; versionNo: number };
    row.id = created.editionId;
    row.contentSha256 = created.contentSha256;
    row.versionNo = created.versionNo;
    row.status = "draft_created";
  }
  const pending = rows.filter((r) => r.status === "draft_created" || r.status === "draft_exists");
  // Every draft is re-read and checked BEFORE the first publication (V-6): a refusal here leaves no row corrected.
  for (const row of pending) {
    const view = (await call("GET", `/editions/${row.id}`, 200)) as EditionView;
    if (!sameRoute(row, view) || !sameContent(row, view) || view.edition.contentSha256 !== row.contentSha256) refuse(`${row.slot}:conflict:draft_differs`);
    if (view.edition.status !== "draft" || view.routeVisibleEditionId !== (row.supersedes ?? null)) refuse(`${row.slot}:conflict:route_pointer_moved`);
    if (view.check?.ok !== true) refuse(`${row.slot}:draft_checks_fail:${(view.check?.issues ?? []).slice(0, 10).map((i) => code(i.code)).join(",")}`);
  }
  for (const row of pending) {
    const first = row.supersedes === null || row.supersedes === undefined;
    await call("POST", `/editions/${row.id}/publication`, 201, {
      decision: "publish",
      reviewedSha256: row.contentSha256,
      expectedVisibleEditionId: first ? null : row.supersedes,
      resumePolicy: first ? null : (row.resumePolicy ?? refuse(`${row.slot}:resume_policy_undecided`)),
      scope: SCOPE,
      review: TOOL_REVIEW,
      ownerWords: text.ownerWords(row),
    });
    row.status = first ? "published" : "corrected";
  }
  for (const row of rows) {
    const view = (await call("GET", `/editions/${row.id}`, 200)) as EditionView;
    if (!sameRoute(row, view) || !sameContent(row, view) || view.edition.status !== "published" || view.routeVisibleEditionId !== row.id) refuse(`${row.slot}:not_visible_after_correction`);
  }
}

/** `--resume-policy` and `--old-defects` command-line values -> a ResumeRequest (refuses anything else). */
export function parseResumeRequest(policy: string | undefined, defects: string | undefined): ResumeRequest {
  const p = policy ?? DEFAULT_RESUME_POLICY;
  if (!(RESUME_POLICIES as readonly string[]).includes(p)) refuse("usage:--resume-policy must be closed or resume_allowed");
  if (defects === undefined) return { policy: p as ResumePolicy, defects: null };
  if (p !== "resume_allowed") refuse("usage:--old-defects only with --resume-policy resume_allowed");
  if (defects === "none") return { policy: "resume_allowed", defects: new Set() };
  const slots = defects.split(",");
  if (slots.some((s) => !/^\d{4}-\d{2}-\d{2}\/(PS|MS|GS)$/.test(s))) refuse("usage:--old-defects is none or <date>/<grade>[,<date>/<grade>...]");
  return { policy: "resume_allowed", defects: new Set(slots) };
}
