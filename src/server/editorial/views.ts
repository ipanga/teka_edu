/**
 * Phase 3D.3 read views of the French /pedagogie pages (server components). Plain SELECTs of the
 * existing schema, run inside the page's request-context transaction only AFTER the page guard
 * (src/server/pages/editorial.ts) has had SQL validate the disposable database and the adult's
 * editorial roles for THIS request. Nothing here writes, decides a role or computes a gate: the
 * technical gate report, the presentation summary and every hash are read exactly as SQL stored
 * them. Global editorial / curriculum tables only: no household, child or session data is read
 * (the presentation lookup is restricted to the CURRENT adult and session, which SQL bound it to).
 *
 * Phase 3E: every view states the EXECUTION SCOPE its stored manifest names (fixture, synthetic
 * rehearsal or genuine local content: data-derived, never the environment), each gate's and
 * finding's ATTRIBUTION (null = legacy / unattributed), and reviewOverview() gives the owner the
 * month's guides organised by level and date with readable summaries (no hash to type: SQL binds).
 * Native05b: a canonical-shaped declaration's STORED review document is read for display, and the
 * overview shows each guide's ACTUAL observation priorities apart from the matrix's observe tags.
 */
import { sql, type SQL } from "drizzle-orm";
import type { ContextTx } from "../db/context";
import { lessonIllustrations } from "../services/learning";
import { getLesson, getPackage, getRevision } from "./service";
import type { Attribution, DecisionKind, WorkflowState } from "@/shared/contracts/editorial";
import type { LessonIllustration } from "@/shared/contracts/learning";
import { manifestScope, type ExecutionScope } from "@/shared/contracts/provenance";

export type Level = "PS" | "GS";
export type Decision = "accepted" | "rejected" | "accepted_subset";
export type Visibility = "family_app" | "hidden";

/* ------------------------------------------------------------------------- overview */
export type MonthSlots = { month: string; PS: number; GS: number };
export type PackageCard = {
  packageId: string;
  month: string;
  levels: Level[];
  contentOrigin: "canonical" | "fictional_fixture";
  /** Phase 3E: the scope the latest revision's manifest states (null without a revision or when invalid). */
  executionScope: ExecutionScope | null;
  revisionCount: number;
  latest: {
    revisionId: string;
    revisionNo: number;
    manifestSha256: string;
    state: WorkflowState | null;
    decision: Decision | null;
    visibility: Visibility | null;
    madeVisible: boolean;
    /** RAW current published_lesson pointers to this revision (neither history nor availability, see below). */
    publicationPointers: number;
    /** Distinct lessons of this revision EVER published (immutable 'published' events): the history. */
    everPublished: number;
    /** Lessons of this revision that a NEW session can start now (teka_lesson_revision_is_publishable). */
    availableNow: number;
    /** Admin UX: imported lessons per level of this revision. */
    lessonCount: Partial<Record<Level, number>>;
    /** Admin UX: the LATEST row of each gate on this revision (the one 0018 counts); absent = never recorded. */
    gates: Partial<Record<Gate["gate"], { outcome: Gate["outcome"]; attribution: Attribution | null }>>;
    /** Admin UX: findings of the lineage still open relative to this revision (same rule as getRevision), and the blocking ones. */
    openFindings: number;
    openBlocking: number;
  } | null;
};

/**
 * Root finding D3-EFFECTIVE-PUBLICATION-COUNT: three different numbers.
 * - RAW pointers: published_lesson holds ONE current pointer per (year, level, date). A safety
 *   withdrawal (0018/0019 append events) and a newer unaccepted revision leave it in place, but a
 *   LATER accepted publication of the same date replaces it (0018 teka_editorial_publish, ON
 *   CONFLICT UPDATE): a raw count is therefore neither history nor availability.
 * - History: distinct lessons of the revision named by an append-only 'published' event.
 * - Availability: the pointers that the authoritative helper of 0012/0018 accepts NOW.
 */
const POINTERS = (rev: SQL) => sql`(select count(*)::int from published_lesson pl where pl.package_revision_id = ${rev})`;
const EVER_PUBLISHED = (rev: SQL) =>
  sql`(select count(distinct e.lesson_revision_id)::int from editorial_publication_event e where e.package_revision_id = ${rev} and e.kind = 'published')`;
const AVAILABLE = (rev: SQL) =>
  sql`(select count(*)::int from published_lesson pl where pl.package_revision_id = ${rev} and public.teka_lesson_revision_is_publishable(pl.lesson_revision_id))`;

/** Every month of the sealed projection with its eligible slots per level (2026-09: 22 + 22). */
export async function monthSlots(tx: ContextTx): Promise<MonthSlots[]> {
  const r = await tx.execute<{ month: string; level: Level; n: number }>(sql`
    select s.month, s.level, count(*)::int as n
      from lesson_slot s join curriculum_revision c on c.id = s.curriculum_revision_id and c.sealed
     group by s.month, s.level order by s.month, s.level`);
  const by = new Map<string, MonthSlots>();
  for (const x of r.rows) {
    const m = by.get(x.month) ?? { month: x.month, PS: 0, GS: 0 };
    m[x.level] = x.n;
    by.set(x.month, m);
  }
  return [...by.values()];
}

type CardRow = {
  package_id: string;
  month: string;
  levels: Level[];
  content_origin: PackageCard["contentOrigin"];
  manifest_head: Record<string, unknown> | null;
  revision_count: number;
  revision_id: string | null;
  revision_no: number | null;
  manifest_sha256: string | null;
  state: WorkflowState | null;
  decision: Decision | null;
  visibility: Visibility | null;
  made_visible: boolean | null;
  pointers: number | null;
  ever_published: number | null;
  available_now: number | null;
  lesson_count: Partial<Record<Level, number>> | null;
  gates: Partial<Record<Gate["gate"], { outcome: Gate["outcome"]; attribution: Attribution | null }>> | null;
  open_findings: number | null;
  open_blocking: number | null;
};

/**
 * Admin UX: findings of the package lineage up to the revision `rev` (alias with package_id and
 * revision_no) that are still open RELATIVE to it: exactly the `open` rule of getRevision /
 * teka_editorial_lineage_findings (a resolution bound to a later revision does not close it here).
 */
const OPEN_FINDINGS = (rev: SQL, blockingOnly: boolean) => sql`(select count(*)::int
      from package_revision fr join editorial_finding f on f.package_revision_id = fr.id
     where fr.package_id = ${rev}.package_id and fr.revision_no <= ${rev}.revision_no
       ${blockingOnly ? sql`and f.severity = 'blocking'` : sql``}
       and not exists (select 1 from editorial_finding_resolution y left join package_revision b on b.id = y.resolved_in_package_revision_id
                        where y.finding_id = f.id and (b.id is null or b.revision_no <= ${rev}.revision_no)))`;

/** Monthly packages with their LATEST revision, its state, decision, publication history and current availability. */
export async function packageCards(tx: ContextTx): Promise<PackageCard[]> {
  const r = await tx.execute<CardRow>(sql`
    select p.id as package_id, p.month, p.levels, p.content_origin,
           (select count(*)::int from package_revision x where x.package_id = p.id) as revision_count,
           r.id::text as revision_id, r.revision_no, r.manifest_sha256, (r.manifest - 'lessons' - 'assets') as manifest_head,
           (select e.to_state from editorial_workflow_event e where e.package_revision_id = r.id order by e.id desc limit 1) as state,
           d.decision, d.visibility_scope as visibility,
           (d.id is not null and exists (select 1 from owner_visibility_change v where v.owner_decision_id = d.id)) as made_visible,
           ${POINTERS(sql`r.id`)} as pointers, ${EVER_PUBLISHED(sql`r.id`)} as ever_published, ${AVAILABLE(sql`r.id`)} as available_now,
           (select jsonb_object_agg(c.level, c.n) from (select l.level, count(*)::int as n from lesson_revision l where l.package_revision_id = r.id group by l.level) c) as lesson_count,
           (select jsonb_object_agg(g.gate, jsonb_build_object('outcome', g.outcome, 'attribution', g.attribution))
              from (select distinct on (q.gate) q.gate, q.outcome, (to_jsonb(q) ->> 'attribution') as attribution
                      from editorial_qa_gate q where q.package_revision_id = r.id order by q.gate, q.id desc) g) as gates,
           ${OPEN_FINDINGS(sql`r`, false)} as open_findings, ${OPEN_FINDINGS(sql`r`, true)} as open_blocking
      from monthly_package p
      left join lateral (select * from package_revision x where x.package_id = p.id order by x.revision_no desc limit 1) r on true
      left join owner_decision d on d.package_revision_id = r.id
     order by p.month, p.id`);
  return r.rows.map((x) => ({
    packageId: x.package_id,
    month: x.month,
    levels: x.levels,
    contentOrigin: x.content_origin,
    executionScope: x.manifest_head ? manifestScope(x.manifest_head) : null,
    revisionCount: x.revision_count,
    latest:
      x.revision_id && x.revision_no !== null && x.manifest_sha256
        ? {
            revisionId: x.revision_id,
            revisionNo: x.revision_no,
            manifestSha256: x.manifest_sha256,
            state: x.state,
            decision: x.decision,
            visibility: x.visibility,
            madeVisible: x.made_visible === true,
            publicationPointers: x.pointers ?? 0,
            everPublished: x.ever_published ?? 0,
            availableNow: x.available_now ?? 0,
            lessonCount: x.lesson_count ?? {},
            gates: x.gates ?? {},
            openFindings: x.open_findings ?? 0,
            openBlocking: x.open_blocking ?? 0,
          }
        : null,
  }));
}

/* -------------------------------------------------------------------------- package */
export type RevisionRow = {
  packageRevisionId: string;
  revisionNo: number;
  manifestSha256: string;
  createdAt: string;
  state: WorkflowState | null;
  lessonCount: number;
  decision: Decision | null;
  visibility: Visibility | null;
  /** RAW current pointers, see packageCards (not history). */
  publicationPointers: number;
  /** Distinct lessons ever published (event history), see packageCards. */
  everPublished: number;
  /** Lessons a new session can start now (effective availability), see packageCards. */
  availableNow: number;
};
export type PackageView = {
  packageId: string;
  month: string;
  levels: Level[];
  contentOrigin: "canonical" | "fictional_fixture";
  academicYear: string;
  curriculumRevisionId: string;
  revisions: RevisionRow[];
};

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

export async function packageView(tx: ContextTx, packageId: string): Promise<PackageView | null> {
  const p = (await getPackage(tx, packageId)) as (Omit<PackageView, "revisions"> & { revisions: Record<string, unknown>[] }) | null;
  if (!p) return null;
  const extra = await tx.execute<{ id: string; decision: Decision | null; visibility: Visibility | null; pointers: number; ever_published: number; available_now: number }>(sql`
    select r.id::text as id, d.decision, d.visibility_scope as visibility,
           ${POINTERS(sql`r.id`)} as pointers, ${EVER_PUBLISHED(sql`r.id`)} as ever_published, ${AVAILABLE(sql`r.id`)} as available_now
      from package_revision r left join owner_decision d on d.package_revision_id = r.id
     where r.package_id = ${packageId}`);
  const by = new Map(extra.rows.map((x) => [x.id, x]));
  return {
    packageId: p.packageId,
    month: p.month,
    levels: p.levels,
    contentOrigin: p.contentOrigin,
    academicYear: p.academicYear,
    curriculumRevisionId: p.curriculumRevisionId,
    revisions: p.revisions.map((r) => {
      const id = String(r.packageRevisionId);
      const e = by.get(id);
      return {
        packageRevisionId: id,
        revisionNo: Number(r.revisionNo),
        manifestSha256: String(r.manifestSha256),
        createdAt: iso(r.createdAt),
        state: (r.state as WorkflowState | null) ?? null,
        lessonCount: Number(r.lessonCount),
        decision: e?.decision ?? null,
        visibility: e?.visibility ?? null,
        publicationPointers: e?.pointers ?? 0,
        everPublished: e?.ever_published ?? 0,
        availableNow: e?.available_now ?? 0,
      };
    }),
  };
}

/* ------------------------------------------------------------------------- revision */
export type Gate = {
  gate: "technical" | "pedagogical" | "linguistic" | "media";
  outcome: "pass" | "fail";
  method: "computed" | "declared";
  evidenceSha256: string;
  evidenceReference: string;
  declaration: string;
  report: TechnicalReport | null;
  actorRole: string;
  recordedAt: string;
  /** Phase 3E (0022): null = legacy / unattributed (recorded before 0022), never presented as verified human work. */
  attribution: Attribution | null;
  /**
   * Phase 3E (0022, Native05b): the STORED review document of a canonical-shaped declaration, built
   * and hashed by SQL (evidenceSha256 is its digest); null for computed gates, fixture declarations
   * (external evidence, unverified bytes) and every row recorded before 0022.
   */
  evidenceDocument: DeclaredReviewDocument | null;
};
/** teka-declared-review/1 as SQL stored it (read defensively for display; SQL bound and hashed it). */
export type DeclaredReviewDocument = {
  revisionNo: number;
  manifestSha256: string;
  executionScope: string;
  declaration: string;
  attribution: string;
  declarerRole: string;
  work: string;
  /** Named by the declarer; NO bytes were uploaded or hashed (never shown as verified). */
  externalReference: string | null;
  technicalGate: { outcome: string; reportSha256: string } | null;
  findings: {
    findingId: string;
    revisionNo: number;
    severity: string;
    category: string;
    level: string | null;
    date: string | null;
    body: string;
    open: boolean;
    resolution: string | null;
    resolutionNote: string | null;
  }[];
  declaredAt: string;
};
/** Phase 3E A2 (migration 0021): the lesson rules of the revision's own manifest; absent in reports stored before 0021. */
export type LessonRulesStamp = {
  lessonRules?: "teka-lesson-rules/1" | "teka-lesson-rules/2";
  /** "manifest": stated by the immutable manifest; "legacy_default": a pre-0021 fictional manifest without the key. */
  lessonRulesSource?: "manifest" | "legacy_default";
};
export type TechnicalReport = LessonRulesStamp & {
  expectedPerLevel: Partial<Record<Level, number>>;
  presentPerLevel: Partial<Record<Level, number>>;
  missing: string[];
  lessonIssues: { lesson: string; issues: string[] }[];
  hashIssues: string[];
  assetIssues: string[];
  pass: boolean;
};
export type Finding = {
  findingId: string;
  revisionNo: number;
  carried: boolean;
  severity: "blocking" | "minor";
  category: string;
  level: Level | null;
  date: string | null;
  activityIndex: number | null;
  body: string;
  actorRole: string;
  recordedAt: string;
  resolution: "resolved" | "wont_fix" | null;
  resolutionNote: string | null;
  resolutionRole: string | null;
  resolvedInPackageRevisionId: string | null;
  open: boolean;
  /** Phase 3E (0022): null = legacy / unattributed. */
  attribution: Exclude<Attribution, "computed_system"> | null;
};
export type Asset = {
  mediaSha256: string;
  descriptorSha256: string;
  mediaType: string;
  altFr: string;
  provenanceKind: "codex_generated" | "licensed";
  provenanceReference: string;
  licence: string | null;
  width: number;
  height: number;
  byteSize: number;
};
export type LessonRow = {
  level: Level;
  date: string;
  title: string | null;
  contentSha256: string;
  /** Published at least once by THIS revision (an append-only 'published' event), see packageCards. */
  published: boolean;
  /** The date's current published_lesson pointer names this lesson (what a safety withdrawal acts on, 0019). */
  pointer: boolean;
  available: boolean;
  lastSafetyEvent: "withdrawn" | "restored" | null;
  activityCount: number;
};
export type DecisionRecord = {
  ownerDecisionId: string;
  decisionKind: DecisionKind;
  decision: Decision;
  acceptedScope: { level: Level; date: string }[] | null;
  ownerWords: string;
  visibility: Visibility;
  decidedOn: string;
  recordedByLabel: string;
  madeVisible: boolean;
  decidedAt: string | null;
  boundManifestSha256: string | null;
  presentationId: string | null;
  visibilityChange: { ownerWords: string; recordedAt: string } | null;
};
export type PublicationEvent = { kind: "published" | "withdrawn" | "restored"; level: Level; date: string; reason: string | null; actorRole: string; recordedAt: string; operationId: string };
export type WorkflowEvent = { from: WorkflowState | null; to: WorkflowState; actorRole: string; note: string | null; recordedAt: string };
export type Presentation = { presentationId: string; summary: PresentationSummary; summarySha256: string; presentedAt: string };
export type PresentationSummary = LessonRulesStamp & {
  packageId: string;
  revisionNo: number;
  month: string;
  levels: Level[];
  contentOrigin: string;
  fixture: boolean;
  /** Phase 3E (teka-presentation/2): absent in presentations stored before migration 0022. */
  executionScope?: ExecutionScope | null;
  rehearsal?: boolean;
  manifestSha256: string;
  datesPerLevel: Partial<Record<Level, string[]>>;
  lessonCount: number;
  gates: { gate: string; outcome: string; method: string; attribution?: Attribution | null; storedEvidence?: boolean; evidenceSha256: string; evidenceReference: string; actorRole: string }[];
  findings: { total: number; open: number; openBlocking: number; fromEarlierRevisions: number };
  lineageFindings: unknown[];
  reviewEvidenceSha256: string;
  assets: { mediaSha256: string; descriptorSha256: string; altFr: string; provenanceKind: string; provenanceReference: string; licence: string | null }[];
  presentedAt: string;
};

export type RevisionView = {
  packageRevisionId: string;
  packageId: string;
  revisionNo: number;
  contentOrigin: "canonical" | "fictional_fixture";
  /** Phase 3E: the scope the immutable manifest states (data-derived; null = invalid manifest). */
  executionScope: ExecutionScope | null;
  /** The lesson rules the manifest states (absent = the legacy rules/1 of a pre-0021 fixture manifest). */
  lessonRules: string | null;
  manifestSha256: string;
  createdAt: string;
  state: WorkflowState | null;
  latest: boolean;
  package: { month: string; levels: Level[]; academicYear: string };
  revisions: { packageRevisionId: string; revisionNo: number; state: WorkflowState | null }[];
  workflow: WorkflowEvent[];
  gates: Gate[];
  findings: Finding[];
  assets: Asset[];
  decision: DecisionRecord | null;
  lessons: LessonRow[];
  publications: PublicationEvent[];
  /** The latest presentation shown to THIS adult in THIS session (null otherwise). */
  presentation: Presentation | null;
  /** The newest gate / finding / resolution recorded on the revision or its lineage (staleness hint only; SQL decides). */
  lastReviewEvidenceAt: string | null;
};

export async function revisionView(tx: ContextTx, rev: string, viewer: { userId: string; sessionId: string }): Promise<RevisionView | null> {
  const r = await getRevision(tx, rev);
  if (!r) return null;
  const packageId = String(r.packageId);
  const pkg = await getPackage(tx, packageId);
  if (!pkg) return null;
  const att = await tx.execute<{ decided_at: Date | string; bound: string; presentation_id: string; words: string | null; vis_at: Date | string | null }>(sql`
    select a.decided_at, a.bound_manifest_sha256 as bound, a.presentation_id::text as presentation_id, v.owner_words as words, v.recorded_at as vis_at
      from owner_decision d
      left join owner_decision_attestation a on a.owner_decision_id = d.id
      left join owner_visibility_change v on v.owner_decision_id = d.id
     where d.package_revision_id = ${rev}::uuid`);
  const pubs = await tx.execute<{ kind: PublicationEvent["kind"]; level: Level; date: string; reason: string | null; actor_role: string; recorded_at: Date | string; operation_id: string }>(sql`
    select e.kind, e.level, e.lesson_date::text as date, e.reason, e.actor_role, e.recorded_at, e.operation_id::text as operation_id
      from editorial_publication_event e where e.package_revision_id = ${rev}::uuid order by e.id`);
  const pres = await tx.execute<{ id: string; summary: PresentationSummary; summary_sha256: string; presented_at: Date | string }>(sql`
    select p.id::text as id, p.summary, p.summary_sha256, p.presented_at
      from editorial_presentation p
     where p.package_revision_id = ${rev}::uuid and p.presented_to_user_id = ${viewer.userId}::uuid and p.session_id = ${viewer.sessionId}::uuid
     order by p.presented_at desc, p.id desc limit 1`);
  // Staleness hint for the decision view (the decision function re-computes the real digest).
  const last = await tx.execute<{ at: Date | string | null }>(sql`
    select greatest(
      (select max(q.recorded_at) from editorial_qa_gate q where q.package_revision_id = r.id),
      (select max(f.recorded_at) from editorial_finding f join package_revision fr on fr.id = f.package_revision_id
        where fr.package_id = r.package_id and fr.revision_no <= r.revision_no),
      (select max(x.recorded_at) from editorial_finding_resolution x join editorial_finding f on f.id = x.finding_id join package_revision fr on fr.id = f.package_revision_id
        where fr.package_id = r.package_id and fr.revision_no <= r.revision_no)) as at
      from package_revision r where r.id = ${rev}::uuid`);
  const counts = await tx.execute<{ k: string; n: number }>(sql`
    select l.level || ':' || l.lesson_date::text as k, l.activity_count::int as n from lesson_revision l where l.package_revision_id = ${rev}::uuid`);
  const activityCount = new Map(counts.rows.map((x) => [x.k, x.n]));
  // History from the events, not from the raw pointer (a later publication of the date replaces it).
  const everPublished = new Set(pubs.rows.filter((x) => x.kind === "published").map((x) => `${x.level}:${x.date}`));
  const d = r.decision as Record<string, unknown> | null;
  const a = att.rows[0];
  const p = pres.rows[0];
  const at = last.rows[0]?.at;
  const manifest = r.manifest as Record<string, unknown> | null;
  return {
    packageRevisionId: String(r.packageRevisionId),
    packageId,
    revisionNo: Number(r.revisionNo),
    contentOrigin: r.contentOrigin as RevisionView["contentOrigin"],
    executionScope: manifestScope(manifest),
    lessonRules: typeof manifest?.lessonRules === "string" ? manifest.lessonRules : null,
    manifestSha256: String(r.manifestSha256),
    createdAt: iso(r.createdAt),
    state: (r.state as WorkflowState | null) ?? null,
    latest: r.latest === true,
    package: { month: String(pkg.month), levels: pkg.levels as Level[], academicYear: String(pkg.academicYear) },
    revisions: (pkg.revisions as Record<string, unknown>[]).map((x) => ({
      packageRevisionId: String(x.packageRevisionId),
      revisionNo: Number(x.revisionNo),
      state: (x.state as WorkflowState | null) ?? null,
    })),
    workflow: (r.workflow as Record<string, unknown>[]).map((x) => ({
      from: (x.from as WorkflowState | null) ?? null,
      to: x.to as WorkflowState,
      actorRole: String(x.actorRole),
      note: (x.note as string | null) ?? null,
      recordedAt: iso(x.recordedAt),
    })),
    gates: (r.gates as Record<string, unknown>[]).map((x) => ({
      ...(x as Omit<Gate, "recordedAt" | "evidenceDocument">),
      recordedAt: iso(x.recordedAt),
      evidenceDocument: reviewDocumentOf(x.evidenceDocument),
    })),
    findings: (r.findings as Record<string, unknown>[]).map((x) => ({ ...(x as Omit<Finding, "recordedAt">), recordedAt: iso(x.recordedAt) })),
    assets: r.assets as Asset[],
    decision: d
      ? {
          ...(d as Omit<DecisionRecord, "decidedAt" | "boundManifestSha256" | "presentationId" | "visibilityChange">),
          decidedAt: a?.decided_at ? iso(a.decided_at) : null,
          boundManifestSha256: a?.bound ?? null,
          presentationId: a?.presentation_id ?? null,
          visibilityChange: a?.words && a.vis_at ? { ownerWords: a.words, recordedAt: iso(a.vis_at) } : null,
        }
      : null,
    lessons: (r.lessons as Omit<LessonRow, "activityCount" | "pointer">[]).map((l) => ({
      ...l,
      // getRevision's `published` is the raw pointer.
      pointer: l.published,
      published: everPublished.has(`${l.level}:${l.date}`),
      activityCount: activityCount.get(`${l.level}:${l.date}`) ?? 0,
    })),
    publications: pubs.rows.map((x) => ({ kind: x.kind, level: x.level, date: x.date, reason: x.reason, actorRole: x.actor_role, recordedAt: iso(x.recorded_at), operationId: x.operation_id })),
    presentation: p ? { presentationId: p.id, summary: p.summary, summarySha256: p.summary_sha256, presentedAt: iso(p.presented_at) } : null,
    lastReviewEvidenceAt: at ? iso(at) : null,
  };
}

/* --------------------------------------------------------------------------- lesson */
export type RevisionHead = {
  packageRevisionId: string;
  packageId: string;
  revisionNo: number;
  contentOrigin: "canonical" | "fictional_fixture";
  /** Phase 3E: the scope the manifest states (data-derived notice of the lesson preview and its print). */
  executionScope: ExecutionScope | null;
  manifestSha256: string;
  month: string;
  state: WorkflowState | null;
  latest: boolean;
  lessons: { level: Level; date: string }[];
};

/** The context of a lesson preview: its revision, package month and the dated lesson list (previous / next). */
export async function revisionHead(tx: ContextTx, rev: string): Promise<RevisionHead | null> {
  const h = await tx.execute<{
    id: string;
    package_id: string;
    revision_no: number;
    content_origin: RevisionHead["contentOrigin"];
    manifest_head: Record<string, unknown>;
    manifest_sha256: string;
    month: string;
    state: WorkflowState | null;
    latest: boolean;
  }>(sql`
    select r.id::text as id, r.package_id, r.revision_no, r.content_origin, (r.manifest - 'lessons' - 'assets') as manifest_head, r.manifest_sha256, p.month,
           (select e.to_state from editorial_workflow_event e where e.package_revision_id = r.id order by e.id desc limit 1) as state,
           not exists (select 1 from package_revision n where n.package_id = r.package_id and n.revision_no > r.revision_no) as latest
      from package_revision r join monthly_package p on p.id = r.package_id where r.id = ${rev}::uuid`);
  const x = h.rows[0];
  if (!x) return null;
  const l = await tx.execute<{ level: Level; date: string }>(sql`select l.level, l.lesson_date::text as date from lesson_revision l where l.package_revision_id = ${rev}::uuid order by l.level desc, l.lesson_date`);
  return {
    packageRevisionId: x.id,
    packageId: x.package_id,
    revisionNo: x.revision_no,
    contentOrigin: x.content_origin,
    executionScope: manifestScope(x.manifest_head),
    manifestSha256: x.manifest_sha256,
    month: x.month,
    state: x.state,
    latest: x.latest,
    lessons: l.rows,
  };
}

export type Traceability = { activityIndex: number; tagKind: "focus" | "review" | "observe"; competencyId: string; objectiveFr: string | null; domain: string | null };
export type SlotPlan = { annualStage: string | null; planningNote: string | null; tags: { kind: "focus" | "review" | "observe"; competencyId: string; readinessCheck: boolean; objectiveFr: string | null }[] };
export type EditorialLesson = {
  lessonRevisionId: string;
  level: Level;
  date: string;
  content: unknown;
  contentSha256: string;
  traceability: Traceability[];
  slot: SlotPlan;
  illustrations: LessonIllustration[];
};

export async function editorialLesson(tx: ContextTx, rev: string, level: Level, date: string): Promise<EditorialLesson | null> {
  const l = (await getLesson(tx, rev, level, date)) as { lessonRevisionId: string; content: unknown; contentSha256: string } | null;
  if (!l) return null;
  const trace = await tx.execute<{ activity_index: number; tag_kind: Traceability["tagKind"]; competency_id: string; objective_fr: string | null; domain: string | null }>(sql`
    select c.activity_index, c.tag_kind, c.competency_id, k.objective_fr, k.domain
      from lesson_activity_competency c
      join lesson_revision l on l.id = c.lesson_revision_id
      left join competency k on k.curriculum_revision_id = l.curriculum_revision_id and k.id = c.competency_id
     where c.lesson_revision_id = ${l.lessonRevisionId}::uuid
     order by c.activity_index, c.tag_kind, c.competency_id`);
  const slot = await tx.execute<{ annual_stage: string | null; planning_note: string | null }>(sql`
    select s.annual_stage, s.planning_note from lesson_revision l
      join lesson_slot s on s.curriculum_revision_id = l.curriculum_revision_id and s.level = l.level and s.date = l.lesson_date
     where l.id = ${l.lessonRevisionId}::uuid`);
  const tags = await tx.execute<{ kind: Traceability["tagKind"]; competency_id: string; readiness_check: boolean; objective_fr: string | null }>(sql`
    select t.kind, t.competency_id, t.readiness_check, k.objective_fr from lesson_revision l
      join lesson_slot_tag t on t.curriculum_revision_id = l.curriculum_revision_id and t.level = l.level and t.date = l.lesson_date
      left join competency k on k.curriculum_revision_id = l.curriculum_revision_id and k.id = t.competency_id
     where l.id = ${l.lessonRevisionId}::uuid order by t.kind, t.competency_id`);
  const ill = await lessonIllustrations(tx, [l.lessonRevisionId]);
  return {
    lessonRevisionId: l.lessonRevisionId,
    level,
    date,
    content: l.content,
    contentSha256: l.contentSha256,
    traceability: trace.rows.map((x) => ({ activityIndex: x.activity_index, tagKind: x.tag_kind, competencyId: x.competency_id, objectiveFr: x.objective_fr, domain: x.domain })),
    slot: {
      annualStage: slot.rows[0]?.annual_stage ?? null,
      planningNote: slot.rows[0]?.planning_note ?? null,
      tags: tags.rows.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check, objectiveFr: x.objective_fr })),
    },
    illustrations: ill.get(l.lessonRevisionId) ?? [],
  };
}

/* ------------------------------------------------------------------ owner review (D8) */
export type ReviewObjective = { competencyId: string; objectiveFr: string | null };
/**
 * One ACTUAL observation priority of a guide (its stored content.observation entry): what the adult
 * watches for, the evidence setting, and the competency's French objective. On a consolidation
 * session (TK-PED-ADD-0001) it is one of the revisited competencies; `slotTag` says which planned tag
 * of the slot it is (review / focus / observe), never a new formal checkpoint.
 */
export type ReviewPriority = ReviewObjective & { watchFor: string; evidenceScope: string; slotTag: "focus" | "review" | "observe" | null };
export type ReviewLesson = {
  level: Level;
  date: string;
  title: string;
  goals: string[];
  childSentence: string;
  activities: { index: number; kind: string; title: string; minutes: number; optional: boolean }[];
  /** Rituals, play, movement, rest and transitions + activities: the nominal ~45 min. */
  totalMinutes: number;
  focus: ReviewObjective[];
  review: ReviewObjective[];
  /** The slot's planned OBSERVE tags of the annual matrix (empty on consolidation sessions). */
  observe: ReviewObjective[];
  /** The guide's actual 1-2 observation priorities, in stored order (never derived from tags). */
  priorities: ReviewPriority[];
  /** A consolidation session (review tags only, TK-PED-ADD-0001). */
  consolidation: boolean;
  illustrations: number;
  findings: { open: number; openBlocking: number; total: number };
  available: boolean;
  lastSafetyEvent: "withdrawn" | "restored" | null;
};
export type ReviewOverview = Record<Level, ReviewLesson[]>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A stored teka-declared-review/1 document for display (null for anything else). */
export function reviewDocumentOf(v: unknown): DeclaredReviewDocument | null {
  const d = rec(v);
  if (d.schema !== "teka-declared-review/1") return null;
  const tg = d.technicalGate === null || d.technicalGate === undefined ? null : rec(d.technicalGate);
  return {
    revisionNo: num(d.revisionNo),
    manifestSha256: str(d.manifestSha256),
    executionScope: str(d.executionScope),
    declaration: str(d.declaration),
    attribution: str(d.attribution),
    declarerRole: str(rec(d.declarer).role),
    work: str(d.work),
    externalReference: strOrNull(d.externalReference),
    technicalGate: tg ? { outcome: str(tg.outcome), reportSha256: str(tg.reportSha256) } : null,
    findings: arr(d.findings).map(rec).map((f) => ({
      findingId: str(f.findingId),
      revisionNo: num(f.revisionNo),
      severity: str(f.severity),
      category: str(f.category),
      level: strOrNull(f.level),
      date: strOrNull(f.date),
      body: str(f.body),
      open: f.open === true,
      resolution: strOrNull(f.resolution),
      resolutionNote: strOrNull(f.resolutionNote),
    })),
    declaredAt: str(d.declaredAt),
  };
}

export type OverviewTag = { level: Level; date: string; kind: "focus" | "review" | "observe"; competencyId: string; objectiveFr: string | null };

/**
 * PURE (unit-tested): the month of one revision for the owner's review, organised by level and date
 * from the stored lessons, the slot tags of the sealed projection and the French objectives of the
 * curriculum revision. `observe` stays the matrix's planned observe tags; `priorities` are the guide's
 * own stored observation priorities (the consolidation sessions have priorities but no observe tag).
 */
export function buildReviewOverview(
  lessons: readonly { level: Level; date: string; content: unknown }[],
  tags: readonly OverviewTag[],
  objectives: ReadonlyMap<string, string | null>,
  view: Pick<RevisionView, "lessons" | "findings">,
): ReviewOverview {
  const byLesson = new Map<string, OverviewTag[]>();
  for (const t of tags) {
    const k = `${t.level}:${t.date}`;
    byLesson.set(k, [...(byLesson.get(k) ?? []), t]);
  }
  const lessonRow = new Map(view.lessons.map((l) => [`${l.level}:${l.date}`, l]));
  const out: ReviewOverview = { PS: [], GS: [] };
  for (const r of lessons) {
    const k = `${r.level}:${r.date}`;
    const c = rec(r.content);
    const acts = arr(c.activities).map(rec);
    const segs = arr(c.segments).map(rec);
    const t = byLesson.get(k) ?? [];
    const pick = (kind: string) => t.filter((x) => x.kind === kind).map((x) => ({ competencyId: x.competencyId, objectiveFr: x.objectiveFr }));
    const mine = view.findings.filter((f) => f.level === r.level && f.date === r.date);
    const row = lessonRow.get(k);
    const priorities = arr(c.observation)
      .map(rec)
      .map((o) => {
        const id = str(o.competencyId);
        return { competencyId: id, objectiveFr: objectives.get(id) ?? null, watchFor: str(o.watchFor), evidenceScope: str(o.evidenceScope), slotTag: t.find((x) => x.competencyId === id)?.kind ?? null };
      })
      .filter((p) => p.competencyId !== "");
    out[r.level].push({
      level: r.level,
      date: r.date,
      title: str(c.title),
      goals: arr(c.goals).map((g) => str(rec(g).fr)).filter((g) => g !== ""),
      childSentence: str(c.childSentence),
      activities: acts.map((a) => ({ index: num(a.index), kind: str(a.kind), title: str(a.title), minutes: num(a.minutes), optional: a.optional === true })),
      totalMinutes: segs.reduce((s, x) => s + num(x.minutes), 0) + acts.reduce((s, x) => s + num(x.minutes), 0),
      focus: pick("focus"),
      review: pick("review"),
      observe: pick("observe"),
      priorities,
      consolidation: t.length > 0 && t.every((x) => x.kind === "review"),
      illustrations: arr(c.illustrations).length,
      findings: { open: mine.filter((f) => f.open).length, openBlocking: mine.filter((f) => f.open && f.severity === "blocking").length, total: mine.length },
      available: row?.available === true,
      lastSafetyEvent: row?.lastSafetyEvent ?? null,
    });
  }
  return out;
}

/**
 * The month of one revision for the owner's review, organised by level (PS, then GS) and date: one
 * readable summary per guide (title, goals, child sentence, activities and minutes, the slot's
 * objectives in French, the guide's actual observation priorities, illustrations, lineage findings
 * of THIS lesson, current availability). Read from the stored content and the sealed projection
 * only; it decides nothing and binds nothing (the presentation and the decision do, in SQL). `view`
 * is this revision's revisionView (its lessons and lineage findings are reused, never re-derived).
 */
export async function reviewOverview(tx: ContextTx, rev: string, view: Pick<RevisionView, "lessons" | "findings">): Promise<ReviewOverview> {
  const rows = await tx.execute<{ level: Level; date: string; content: unknown }>(sql`
    select l.level, l.lesson_date::text as date, l.content from lesson_revision l where l.package_revision_id = ${rev}::uuid order by l.level desc, l.lesson_date`);
  const tags = await tx.execute<{ level: Level; date: string; kind: "focus" | "review" | "observe"; competency_id: string; objective_fr: string | null }>(sql`
    select l.level, l.lesson_date::text as date, t.kind, t.competency_id, k.objective_fr
      from lesson_revision l
      join lesson_slot_tag t on t.curriculum_revision_id = l.curriculum_revision_id and t.level = l.level and t.date = l.lesson_date
      left join competency k on k.curriculum_revision_id = l.curriculum_revision_id and k.id = t.competency_id
     where l.package_revision_id = ${rev}::uuid order by t.kind, t.competency_id`);
  // The French objective of every competency a stored observation priority names (same curriculum revision).
  const prio = await tx.execute<{ competency_id: string; objective_fr: string | null }>(sql`
    select distinct o.v->>'competencyId' as competency_id, k.objective_fr
      from lesson_revision l
      cross join lateral jsonb_array_elements(case when jsonb_typeof(l.content->'observation') = 'array' then l.content->'observation' else '[]'::jsonb end) as o(v)
      left join competency k on k.curriculum_revision_id = l.curriculum_revision_id and k.id = o.v->>'competencyId'
     where l.package_revision_id = ${rev}::uuid and jsonb_typeof(o.v->'competencyId') = 'string'`);
  const objectives = new Map<string, string | null>();
  for (const t of tags.rows) objectives.set(t.competency_id, t.objective_fr);
  for (const p of prio.rows) if (!objectives.has(p.competency_id) || objectives.get(p.competency_id) === null) objectives.set(p.competency_id, p.objective_fr);
  return buildReviewOverview(
    rows.rows,
    tags.rows.map((t) => ({ level: t.level, date: t.date, kind: t.kind, competencyId: t.competency_id, objectiveFr: t.objective_fr })),
    objectives,
    view,
  );
}
