/**
 * TEKA-V2-P02-A SOURCE-document reader for the preplaced, provisional objectives file
 * content/v2/foundations/cycle1-objectives.json (230 records; educator review pending).
 *
 * The source shape is read as it is authored (field names, free-text review and applicability),
 * then converted to the wire contract (src/shared/contracts/v2/curriculum.ts). The conversion
 * never rewrites provenance: applicability, entry-prerequisite and review texts are carried
 * verbatim as notes, and entry notes are NEVER turned into prerequisite ids (explicit edges come
 * only from the prerequisite set). Unknown review or applicability wording is refused, not guessed.
 */
import { z } from "zod";
import { curriculumObjective, type CurriculumObjective, type CurriculumRelease } from "@/shared/contracts/v2/curriculum";

/** The exact review wording every preplaced record carries. */
export const PROVISIONAL_REVIEW_NOTE = "provisional; preschool educator review pending";
export const CORE_APPLICABILITY_NOTE = "core grade band";

const text = (max: number) => z.string().min(1).max(max);

export const sourceObjectiveRecord = z.strictObject({
  id: text(48),
  family: text(32),
  grade: text(8),
  developmentalBand: text(32),
  applicability: text(200),
  source: text(16),
  anchor: text(300),
  objective: text(400),
  entryPrerequisites: text(300),
  months: z.strictObject({ introduce: text(7), practice: text(7), consolidate: text(7), revise: text(7) }),
  evidence: text(1),
  evidenceLimit: text(800),
  coverageGap: text(300),
  review: text(200),
});
export type SourceObjectiveRecord = z.infer<typeof sourceObjectiveRecord>;

export const sourceCitationRecord = z.strictObject({
  url: text(400),
  pagination: text(120).optional(),
  anchor: text(300).optional(),
  sha256: text(64).optional(),
});

export const objectivesSourceDocument = z.strictObject({
  version: text(120),
  sources: z.record(z.string().regex(/^[A-Z][A-Z0-9]{0,15}$/), sourceCitationRecord),
  monthPolicy: text(1000),
  objectives: z.array(sourceObjectiveRecord).min(1).max(2000),
});
export type ObjectivesSourceDocument = z.infer<typeof objectivesSourceDocument>;

/**
 * The release must cite EXACTLY the primary sources the source document states (same keys, same
 * url / pagination / anchor / sha256 strings) and carry the document's version.
 */
export function releaseCitationIssues(doc: ObjectivesSourceDocument, release: CurriculumRelease): string[] {
  const issues: string[] = [];
  if (release.releaseVersion !== doc.version) issues.push("release_version_mismatch");
  const docKeys = Object.keys(doc.sources).sort();
  const relKeys = release.sources.map((s) => s.key).sort();
  if (docKeys.join(",") !== relKeys.join(",")) issues.push(`source_keys_mismatch:${docKeys.join(",")}|${relKeys.join(",")}`);
  if (release.monthPolicy !== doc.monthPolicy) issues.push("month_policy_mismatch");
  for (const c of release.sources) {
    const s = doc.sources[c.key];
    if (!s) continue;
    for (const f of ["url", "pagination", "anchor", "sha256"] as const) {
      if (s[f] !== c[f]) issues.push(`citation_field_mismatch:${c.key}.${f}`);
    }
  }
  return issues;
}

export type ObjectiveConversion = { objectives: CurriculumObjective[]; issues: string[] };

/** Convert the source records to wire objectives (prerequisiteIds empty: attached from edges later). */
export function objectivesFromSource(doc: ObjectivesSourceDocument, release: CurriculumRelease): ObjectiveConversion {
  const issues: string[] = [];
  const objectives: CurriculumObjective[] = [];
  const citationVersion = new Map(release.sources.map((s) => [s.key, s.citationVersion]));
  for (const r of doc.objectives) {
    let kind: "core" | "preparatory" | null = null;
    if (r.applicability === CORE_APPLICABILITY_NOTE) kind = "core";
    else if (r.applicability.startsWith("preparatory")) kind = "preparatory";
    if (kind === null) issues.push(`unknown_applicability:${r.id}`);
    if (r.review !== PROVISIONAL_REVIEW_NOTE) issues.push(`unknown_review_wording:${r.id}`);
    const version = citationVersion.get(r.source);
    if (version === undefined) issues.push(`unknown_source:${r.id}:${r.source}`);
    if (kind === null || r.review !== PROVISIONAL_REVIEW_NOTE || version === undefined) continue;
    const parsed = curriculumObjective.safeParse({
      id: r.id,
      releaseId: release.releaseId,
      family: r.family,
      grade: r.grade,
      developmentalBand: r.developmentalBand,
      applicability: { kind, note: r.applicability },
      citation: { sourceKey: r.source, citationVersion: version, anchor: r.anchor },
      statement: r.objective,
      entryNote: r.entryPrerequisites,
      prerequisiteIds: [],
      progression: { ...r.months },
      evidence: { mode: r.evidence, limit: r.evidenceLimit, coverageGap: r.coverageGap },
      review: { status: "provisional_educator_pending", note: r.review },
    });
    if (parsed.success) objectives.push(parsed.data);
    else for (const i of parsed.error.issues) issues.push(`invalid_objective:${r.id}:${i.path.map(String).join(".")}:${i.message}`);
  }
  return { objectives, issues };
}
