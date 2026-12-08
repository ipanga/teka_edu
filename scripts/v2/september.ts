/**
 * V2 Phase 04 September package validator (read-only, offline). Usage and contract: docs/v2-phase04/VALIDATION.md.
 *
 *   tsx scripts/v2/september.ts [matrix | batch <1-5> | full | baseline]
 *
 * Reads the coverage TSV, the V2 foundations, the three 3 September pilots and authoring candidates under
 * content/v2/september/<date>/<grade>.json. No database, network or environment; writes nothing. It never
 * approves, releases or publishes: a clean run means "technically consistent", nothing more.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  canonicalJson,
  checkPilotPackage,
  PILOT_FIXTURE_SCHEMA,
  PILOT_MAX_FILE_BYTES,
  PILOT_PACKAGE_SCHEMA,
  PILOT_REFERENCE_MANIFEST,
  pilotContextFromFoundations,
  pilotFixture,
  pilotMediaRequests,
  pilotSourcesFromTexts,
  readPilotSources,
  type PilotAuthoringContext,
  type PilotPackageSources,
  type PilotVersionCandidate,
} from "../../src/server/v2/pilot/authoring";
import { expandCalendar } from "../../src/server/v2/planning/calendar";
import { loadFoundations } from "../../src/server/v2/planning/foundations";
import { duplicatesOf, recordVersion } from "../../src/shared/contracts/v2/common";
import { lessonId } from "../../src/shared/contracts/v2/lessons";

export const SEPTEMBER_CANDIDATE_SCHEMA = "teka-v2-september-candidate/1" as const;
export const SEPTEMBER_DIR = "content/v2/september";
export const COVERAGE_PATH = "docs/v2-phase04/SEPTEMBER-COVERAGE.tsv";
const MONTH = "2026-09";
const PILOT_DATE = "2026-09-03";
const GRADES = ["PS", "MS", "GS"] as const;
const BATCH_DATES = [5, 5, 5, 5, 2] as const;
const ELIGIBLE_DATES = 22;

/**
 * The immutable 3 September baseline: raw byte SHA-256 of the pilot files at the accepted checkpoint.
 * A null pin FAILS every check (see VALIDATION.md).
 */
export type BaselinePin = { lessonId: string; version: number; source: string; sourceSha256: string | null };
export const SEPTEMBER_BASELINE: Readonly<Record<(typeof GRADES)[number], BaselinePin>> = {
  PS: { lessonId: "LSN2-PS-9001", version: 1, source: "content/v2/pilot/ps-les-mots-du-jardin.json", sourceSha256: "6b53978d90403ae81a1fcaf9f8af9d364a4f06f2ffb9187e8d42cc8e6b7cf466" },
  MS: { lessonId: "LSN2-MS-9001", version: 1, source: "content/v2/pilot/ms-le-panier-d-oka.json", sourceSha256: "966cea60498d88d8c5959455129c2e6144635877f94664d4c10128e9714a57c3" },
  GS: { lessonId: "LSN2-GS-9001", version: 1, source: "content/v2/pilot/gs-les-coquillages-d-oka.json", sourceSha256: "fa53f768e5f94a6830c5814e9a63588b2a5b07d48c14aa89fe1d1cdc29a5d37c" },
};

/**
 * Edition 2 of the three 2026-09-03 baselines (Phase 07-C, owner decision 13). Same text, audio and answers as edition 1;
 * every illustration ref moved to its version 2 (the Phase 03 restored art). These source files were written in 07-C by
 * applying the original transform (the recovered scratch script publish-art.mjs of 2026-12-04, `upgrade()`) to the
 * edition-1 sources; no edition-2 source file existed before. Pinned against the September media root they reproduce,
 * byte for byte, the published edition 2 of the owner preview: `contentPin` (digestOf, the builder's pin) and
 * `dbContentSha256` (public.teka_jsonb_sha256 of lesson_edition.content). Provenance: docs/v2-phase07c/content/README.md §1.
 * `v1ContentPin` is the edition-1 pin the ledger must hold before edition 2 can be built.
 */
export type BaselineEditionPin = BaselinePin & { sourceSha256: string; contentPin: string; dbContentSha256: string; v1ContentPin: string };
export const SEPTEMBER_BASELINE_EDITION_2: Readonly<Record<(typeof GRADES)[number], BaselineEditionPin>> = {
  PS: {
    lessonId: "LSN2-PS-9001",
    version: 2,
    source: "content/v2/pilot/ps-les-mots-du-jardin-edition-2.json",
    sourceSha256: "4959612019871315ec070457911c6487d5acbc4834ae3a02f9221bb0a2960984",
    contentPin: "477d83c41616921b0e71513d2cc69bbd211540cd8b5439438388526e18bcc2e9",
    dbContentSha256: "9268c35ed03487dcbedbce7a7e94b071cb2f43fb007561450af10cf29d2e328e",
    v1ContentPin: "6e6cfac0751effae3aab6800810a2e3b7622b0aeeda4228fc5e80d4de4049dc1",
  },
  MS: {
    lessonId: "LSN2-MS-9001",
    version: 2,
    source: "content/v2/pilot/ms-le-panier-d-oka-edition-2.json",
    sourceSha256: "304077b465c4a681a1cb0f3ca752d4918e261f2aa0980311bb200ed515ff3b88",
    contentPin: "62364e471ab832bccbb6872148ac520cb283bf41df14fdbef497c6ce7d7d4e0e",
    dbContentSha256: "89b86f36fc639df45800d465ef4d879840899c6aeeea42678490f08867752614",
    v1ContentPin: "9b9db6181801114d84fda680d9e2406d2293b71e63a5822eaa567eed3152f137",
  },
  GS: {
    lessonId: "LSN2-GS-9001",
    version: 2,
    source: "content/v2/pilot/gs-les-coquillages-d-oka-edition-2.json",
    sourceSha256: "635d948062474be341f697078bd22d8b362be095fbaa9a62f144045103abe564",
    contentPin: "b6e687b264c8f6d26c2d7d9f2023a3b6b9e36f40867b12695f5d6023a966cbb4",
    dbContentSha256: "a2103e644bc6ac2bfdf4dea4d9f379cd1de87dfbc93e2337455ed5fbf7db970a",
    v1ContentPin: "51e3c36fa8101145b1bfbffe548abbd24afd0719dba19d442b97785a25b8152c",
  },
};

/** Authoring-only candidate. Strict: no approval, release, review or publication field can ride along. */
export const septemberCandidate = z.strictObject({
  schema: z.literal(SEPTEMBER_CANDIDATE_SCHEMA),
  status: z.literal("authoring_only"),
  lessonId,
  version: recordVersion,
  fixture: pilotFixture.extend({ provisional: z.literal(true), mediaPinning: z.literal("unpinned") }),
  media: pilotMediaRequests,
});

/* ------------------------------------------------------------------ matrix */

const COLUMNS = ["grade", "date", "batch", "title", "objective_ids", "domain", "mechanic", "learning_intent", "approval_status", "proposed_media", "enrichment_family", "enrichment_mode", "enrichment_context"] as const;
export type CoverageRow = Record<(typeof COLUMNS)[number], string>;

/** Matrix mechanic label -> the activity kind every activity of that lesson must use. */
const MECHANIC_KIND: Readonly<Record<string, string>> = {
  "current:listen_and_choose": "listen_and_choose",
  "current:sort_by_group": "sort_by_group",
  "current:compare_quantities": "compare_quantities",
  "registry-only:guided_practice@1": "guided_practice",
  "proposed:place_one_each": "build_collection",
  "proposed:build_collection": "build_collection",
  "proposed:match_equal_sets": "match_equal_sets",
  "proposed:order_sequence": "order_sequence",
};
const GUIDED = "registry-only:guided_practice@1";
const ENRICHMENT_FAMILIES = ["shapes", "colours", "logical_sequence", "illustrated_story", "sound_awareness", "none"];
const ENRICHMENT_MODES = ["optional", "guided", "none"];
const OBJECTIVE_LIKE = /[A-Z0-9]+(?:\.[A-Z0-9]+){2,}\.\d{2}/;

const slotOf = (r: { date: string; grade: string }) => `${r.date}/${r.grade}`;
const objectiveList = (r: CoverageRow) => r.objective_ids.split(/[ ,;]+/).filter(Boolean);

export function parseCoverage(text: string, issues: string[]): CoverageRow[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  if (lines[0] !== COLUMNS.join("\t")) {
    issues.push("matrix:header_mismatch");
    return [];
  }
  return lines.slice(1).flatMap((line, i) => {
    const cells = line.split("\t");
    if (cells.length !== COLUMNS.length || cells.some((c) => c.trim() === "")) {
      issues.push(`matrix:line_${i + 2}:malformed`);
      return [];
    }
    return [Object.fromEntries(COLUMNS.map((c, j) => [c, cells[j]!])) as CoverageRow];
  });
}

function matrixIssues(rows: readonly CoverageRow[], ctx: PilotAuthoringContext, issues: string[]): void {
  const dates = expandCalendar(ctx.calendar)
    .days.filter((d) => d.eligible && d.date.startsWith(`${MONTH}-`))
    .map((d) => d.date);
  if (dates.length !== ELIGIBLE_DATES) issues.push(`calendar:eligible_september_dates:${dates.length}`);
  const batchOf = new Map<string, number>();
  let from = 0;
  BATCH_DATES.forEach((n, i) => {
    for (const d of dates.slice(from, from + n)) batchOf.set(d, i + 1);
    from += n;
  });

  const expected = new Set(dates.flatMap((date) => GRADES.map((grade) => slotOf({ date, grade }))));
  for (const s of duplicatesOf(rows.map(slotOf))) issues.push(`matrix:duplicate_slot:${s}`);
  const present = new Set(rows.map(slotOf));
  for (const s of expected) if (!present.has(s)) issues.push(`matrix:missing_slot:${s}`);

  const objectives = new Map(ctx.objectives.map((o) => [o.id, o]));
  const assigned = new Set<string>();
  for (const r of rows) {
    const at = (s: string) => issues.push(`matrix:${slotOf(r)}:${s}`);
    if (!r.date.startsWith(`${MONTH}-`)) at("not_september");
    else if (!expected.has(slotOf(r))) at("unexpected_slot");
    else if (r.batch !== String(batchOf.get(r.date))) at(`wrong_batch:${r.batch}`);
    if (!Object.hasOwn(MECHANIC_KIND, r.mechanic)) at(`unknown_mechanic:${r.mechanic}`);
    const wantStatus = r.date === PILOT_DATE ? "technically_validated" : "planned";
    if (r.approval_status !== wantStatus) at(`approval_status_claim:${r.approval_status}`);

    const ids = objectiveList(r);
    for (const d of duplicatesOf(ids)) at(`duplicate_objective:${d}`);
    for (const id of ids) {
      assigned.add(id);
      const o = objectives.get(id);
      if (!o) {
        at(`unknown_objective:${id}`);
        continue;
      }
      if (o.grade !== r.grade) at(`objective_other_grade:${id}`);
      if (o.progression.introduce !== MONTH) at(`objective_not_introduced_in_september:${id}`);
      if (o.evidence.mode === "X") at(`off_screen_objective:${id}`);
      if ((o.evidence.mode === "P") !== (r.mechanic === GUIDED)) at(`guided_practice_evidence_mismatch:${id}:${o.evidence.mode}`);
    }

    if (!ENRICHMENT_FAMILIES.includes(r.enrichment_family)) at("unknown_enrichment_family");
    if (!ENRICHMENT_MODES.includes(r.enrichment_mode)) at("unknown_enrichment_mode");
    const none = [r.enrichment_family, r.enrichment_mode, r.enrichment_context].map((v) => v === "none");
    if (new Set(none).size !== 1) at("enrichment_partially_none");
    if (OBJECTIVE_LIKE.test(r.enrichment_context)) at("enrichment_names_an_objective");
  }
  for (const o of ctx.objectives) {
    if (GRADES.some((g) => g === o.grade) && o.progression.introduce === MONTH && o.evidence.mode !== "X" && !assigned.has(o.id)) {
      issues.push(`matrix:september_objective_unassigned:${o.id}`);
    }
  }
}

/* ------------------------------------------------------------------ lessons */

type RequestDoc = z.output<typeof pilotMediaRequests>;

function rowLessonIssues(row: CoverageRow, v: PilotVersionCandidate): string[] {
  const out: string[] = [];
  if (v.grade !== row.grade) out.push(`grade_mismatch:${v.grade}`);
  if (v.plannedDate !== row.date) out.push(`date_mismatch:${v.plannedDate}`);
  if (v.lesson.titleFr !== row.title) out.push("title_mismatch");
  if (canonicalJson([...v.lesson.objectiveIds].sort()) !== canonicalJson(objectiveList(row).sort())) out.push("objectives_mismatch");
  const want = MECHANIC_KIND[row.mechanic];
  for (const a of v.lesson.activities) if ((a.kind as string) !== want) out.push(`mechanic_mismatch:${a.key}:${a.kind}`);
  return out;
}

/** One candidate through the SHARED pilot package check, as a one-version in-memory package. */
function checkCandidate(text: string, row: CoverageRow, ctx: PilotAuthoringContext): { issues: string[]; lessonId: string | null; media: RequestDoc | null } {
  const bad = (issues: string[]) => ({ issues, lessonId: null, media: null });
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    return bad(["invalid_json"]);
  }
  const parsed = septemberCandidate.safeParse(json);
  if (!parsed.success) return bad(parsed.error.issues.map((i) => `candidate:${i.path.map(String).join(".") || "(root)"}:${i.message}`));
  const c = parsed.data;
  const issues: string[] = [];
  if (c.fixture.fixture !== PILOT_FIXTURE_SCHEMA) issues.push("fixture_schema");
  // A candidate declares its own uses only: every request is scoped to exactly this grade.
  for (const r of c.media.requests) {
    if (r.grades.length !== 1 || r.grades[0] !== row.grade) issues.push(`media_request_grades_not_exact:${r.mediaId}@${r.version}`);
  }

  const source = "content/v2/pilot/september-candidate.json";
  const requests = "content/v2/pilot/september-candidate-media.json";
  const manifest = {
    schema: PILOT_PACKAGE_SCHEMA,
    releaseId: ctx.release.releaseId,
    contentOrigin: "test_fixture",
    calendar: { id: ctx.calendar.id, version: ctx.calendar.version },
    scope: { grades: [row.grade], month: MONTH, versionsPerGrade: { min: 1, max: 1 }, kinds: [] },
    mediaRequests: requests,
    mediaIndex: null,
    versions: [{ lessonId: c.lessonId, version: c.version, source }],
  };
  const result = checkPilotPackage(pilotSourcesFromTexts(manifest, { [source]: JSON.stringify(c.fixture), [requests]: JSON.stringify(c.media) }), ctx);
  if (!result.ok) issues.push(...result.issues);
  else issues.push(...rowLessonIssues(row, result.candidate.versions[0]!));
  return { issues, lessonId: c.lessonId, media: c.media };
}

/* ------------------------------------------------------------------ validation */

export type SeptemberMode = { kind: "matrix" } | { kind: "batch"; batch: number } | { kind: "full" };
export type SlotStatus = "baseline_pilot" | "authored_valid" | "invalid" | "missing_required" | "missing_not_required" | "not_checked";
export type SeptemberInput = {
  coverage: string;
  ctx: PilotAuthoringContext;
  /** Sources of PILOT_REFERENCE_MANIFEST. */
  pilot: PilotPackageSources;
  /** Every entry under content/v2/september, keyed "<date>/<grade>.json"; null = not a readable regular file. */
  files: ReadonlyMap<string, string | null>;
  baseline?: Readonly<Record<string, BaselinePin>>;
};
export type SeptemberReport = {
  ok: boolean;
  mode: SeptemberMode;
  rows: number;
  slots: { slot: string; batch: string; approvalStatus: string; status: SlotStatus }[];
  counts: Record<SlotStatus, number>;
  issues: string[];
  /** Always "none": this validator cannot release or publish. */
  release: "none";
};

export function validateSeptember(input: SeptemberInput, mode: SeptemberMode): SeptemberReport {
  const issues: string[] = [];
  const rows = parseCoverage(input.coverage, issues);
  matrixIssues(rows, input.ctx, issues);
  const baseline = input.baseline ?? SEPTEMBER_BASELINE;
  const status = new Map<string, SlotStatus>();
  const lessonIds: string[] = [];
  const mediaSeen = new Map<string, string>();

  const sharedMedia = (at: string, doc: RequestDoc) => {
    for (const r of doc.requests) {
      const key = `${r.mediaId}@${r.version}`;
      // grades and usedBy are per lesson; everything describing the asset itself must agree.
      const asset = canonicalJson({ ...r, grades: undefined, usedBy: undefined });
      if ((mediaSeen.get(key) ?? asset) !== asset) issues.push(`${at}:media_definition_conflict:${key}`);
      else mediaSeen.set(key, asset);
    }
  };

  // The three pilots: references to content/v2/pilot, never copies.
  const pilot = checkPilotPackage(input.pilot, input.ctx);
  if (!pilot.ok) issues.push(...pilot.issues.map((i) => `baseline:${i}`));
  else if (pilot.candidate.mediaRequests) sharedMedia("baseline", pilot.candidate.mediaRequests.requests);
  for (const grade of GRADES) {
    const pin = baseline[grade];
    const slot = slotOf({ date: PILOT_DATE, grade });
    lessonIds.push(pin.lessonId);
    const before = issues.length;
    const v = pilot.ok ? pilot.candidate.versions.find((x) => x.lessonId === pin.lessonId && x.version === pin.version) : undefined;
    const row = rows.find((r) => slotOf(r) === slot);
    if (!v || v.source.path !== pin.source) issues.push(`baseline:${slot}:reference_mismatch`);
    else {
      if (pin.sourceSha256 === null) issues.push(`baseline:${slot}:hash_unpinned`);
      else if (v.source.sha256 !== pin.sourceSha256) issues.push(`baseline:${slot}:hash_changed`);
      if (row) issues.push(...rowLessonIssues(row, v).map((i) => `baseline:${slot}:${i}`));
    }
    status.set(slot, pilot.ok && issues.length === before ? "baseline_pilot" : "invalid");
  }

  const rowBySlot = new Map(rows.map((r) => [slotOf(r), r]));
  if (mode.kind !== "matrix") {
    for (const name of [...input.files.keys()].sort()) {
      const m = /^(\d{4}-\d{2}-\d{2})\/(PS|MS|GS)\.json$/.exec(name);
      const slot = m ? `${m[1]}/${m[2]}` : "";
      const row = rowBySlot.get(slot);
      if (!row || row.date === PILOT_DATE) {
        issues.push(`orphan:${name}`);
        continue;
      }
      const text = input.files.get(name);
      const r = typeof text === "string" ? checkCandidate(text, row, input.ctx) : { issues: ["not_a_readable_regular_file"], lessonId: null, media: null };
      if (r.lessonId) lessonIds.push(r.lessonId);
      if (r.media) sharedMedia(slot, r.media);
      issues.push(...r.issues.map((i) => `${slot}:${i}`));
      status.set(slot, r.issues.length === 0 ? "authored_valid" : "invalid");
    }
  }
  for (const id of duplicatesOf(lessonIds)) issues.push(`duplicate_lesson_id:${id}`);

  const slots = rows.map((r) => {
    const slot = slotOf(r);
    let s = status.get(slot);
    if (!s) {
      if (mode.kind === "matrix") s = "not_checked";
      else if (mode.kind === "full" || r.batch === String(mode.batch)) {
        s = "missing_required";
        issues.push(`missing:${slot}`);
      } else s = "missing_not_required";
    }
    return { slot, batch: r.batch, approvalStatus: r.approval_status, status: s };
  });
  const counts: Record<SlotStatus, number> = { baseline_pilot: 0, authored_valid: 0, invalid: 0, missing_required: 0, missing_not_required: 0, not_checked: 0 };
  for (const s of slots) counts[s.status] += 1;
  return { ok: issues.length === 0, mode, rows: rows.length, slots, counts, issues, release: "none" };
}

/* ------------------------------------------------------------------ files and CLI */

/** Lists content/v2/september without following symlinks. A missing directory is an empty month. */
export function readSeptemberFiles(root: string): Map<string, string | null> {
  const files = new Map<string, string | null>();
  const base = path.join(root, SEPTEMBER_DIR);
  let top;
  try {
    top = lstatSync(base);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return files;
    throw e;
  }
  if (!top.isDirectory()) throw new Error(`${SEPTEMBER_DIR} is not a directory`);
  const read = (rel: string): string | null => {
    const full = path.join(base, rel);
    const st = lstatSync(full);
    if (!st.isFile() || st.size > PILOT_MAX_FILE_BYTES) return null;
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(full));
    } catch {
      return null;
    }
  };
  for (const d of readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory()) files.set(d.name, null);
    else for (const name of readdirSync(path.join(base, d.name))) files.set(`${d.name}/${name}`, read(`${d.name}/${name}`));
  }
  return files;
}

export function loadSeptemberInput(root: string): SeptemberInput {
  return {
    coverage: readFileSync(path.join(root, COVERAGE_PATH), "utf8"),
    ctx: pilotContextFromFoundations(loadFoundations(root)),
    pilot: readPilotSources(root, structuredClone(PILOT_REFERENCE_MANIFEST)),
    files: readSeptemberFiles(root),
  };
}

export function parseSeptemberArgs(argv: readonly string[]): SeptemberMode | { kind: "baseline" } {
  const [cmd = "matrix", n, ...rest] = argv;
  if (rest.length === 0) {
    if (cmd === "batch" && n !== undefined && /^[1-5]$/.test(n)) return { kind: "batch", batch: Number(n) };
    if (n === undefined && (cmd === "matrix" || cmd === "full" || cmd === "baseline")) return { kind: cmd };
  }
  throw new Error("usage: september.ts [matrix | batch <1-5> | full | baseline]");
}

function main(): number {
  const mode = parseSeptemberArgs(process.argv.slice(2));
  const input = loadSeptemberInput(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
  if (mode.kind === "baseline") {
    // Prints the current pilot digests so a reviewer can pin them. Changes nothing.
    for (const f of input.pilot.files.values()) {
      if (Object.values(SEPTEMBER_BASELINE).some((p) => p.source === f.path)) console.info(`${f.sha256}  ${f.path}`);
    }
    return 0;
  }
  const report = validateSeptember(input, mode);
  const label = mode.kind === "batch" ? `batch ${mode.batch}` : mode.kind;
  console.info(`[v2-september] ${label}: ${report.ok ? "OK" : "FAILED"}; ${report.rows} rows; release: ${report.release}`);
  for (const [status, n] of Object.entries(report.counts)) console.info(`[v2-september]   ${status}: ${n}`);
  const approvals = new Map<string, number>();
  for (const s of report.slots) approvals.set(s.approvalStatus, (approvals.get(s.approvalStatus) ?? 0) + 1);
  console.info(`[v2-september]   matrix approval_status: ${[...approvals].map(([k, n]) => `${k}=${n}`).join(", ")}`);
  for (const i of report.issues) console.error(`  - ${i}`);
  return report.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (e: unknown) {
    console.error(`[v2-september] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exitCode = 2;
  }
}
