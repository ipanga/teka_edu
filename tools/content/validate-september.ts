/**
 * Phase 4 monthly-content validator (read-only; never writes, never connects to a database or network).
 *
 * Validates the draft lesson files of ONE month, content/monthly/<YYYY-MM>/lessons/<PS|GS>/<YYYY-MM-DD>.json,
 * with the EXISTING accepted code only — no rule is re-implemented or weakened here:
 *   - the accepted curriculum sources, checked against their pinned bytes / SHA-256 (src/server/curriculum/source.ts),
 *     then projected by the accepted importer (`buildProjection`) to obtain the TRUSTED slot tags;
 *   - the strict lesson contract `lessonContent` plus the import boundary's real-day check (`isLearningDay`);
 *   - `validateLesson(…, { rules: "teka-lesson-rules/2" })`, exactly as the editorial import selects it;
 *   - the canonical_local reserved-marker rule (`documentHasReservedMarker`), as the import's pre-check applies it.
 * Draft-authoring checks that the contract does not state (never stricter than the accepted documents):
 *   - the file path equals the lesson's level / date / month; canonical origin; no fixture notice;
 *   - context-limited or SR-COLL observation priorities use `home_preparatory` (DAILY_LESSON_SPECIFICATION §6);
 *   - a PS small-object word screen on material names (WARNINGS only; Root reviews them; SR-SMALL).
 * Coverage: every eligible slot of the month is listed as valid / invalid / not authored. Any other entry directly
 * under lessons/ (only the PS and GS directories are allowed) or inside PS/GS (only the month's expected
 * <date>.json files are allowed) is reported as unexpected and fails the run.
 *
 * Usage (repository root): tsx tools/content/validate-september.ts [--month 2026-09] [--require-complete]
 * Arguments are parsed strictly BEFORE any file is read: an unknown argument, a repeated option, a missing or
 * malformed month value, or a month without any eligible slot is a usage failure.
 * Exit: 0 = every authored file valid (and, with --require-complete, all slots authored); 1 = otherwise;
 *       2 = source pin or usage failure. Output: one JSON report on stdout (usage errors: one line on stderr).
 * Structural validity is NOT pedagogical, linguistic or safety approval.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { buildProjection } from "../../src/server/curriculum/build";
import { CALENDAR_PATH, COMPETENCIES_PATH, CURRICULUM_SOURCES, MATRIX_PATH } from "../../src/server/curriculum/source";
import { isLearningDay } from "../../src/shared/contracts/learning-dates";
import { LESSON_RULES_CONSOLIDATION, isConsolidationSlot, lessonContent, validateLesson, type SlotTag } from "../../src/shared/contracts/lesson";
import { documentHasReservedMarker } from "../../src/shared/contracts/provenance";

const ROOT = path.resolve(import.meta.dirname, "../..");
const USAGE = "usage: tsx tools/content/validate-september.ts [--month YYYY-MM] [--require-complete]";
function usageFailure(reason: string): never {
  console.error(`${reason}\n${USAGE}`);
  process.exit(2);
}

// 0. Strict argument parsing, before any file is read.
let month = "2026-09";
let monthSeen = false;
let requireComplete = false;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--month") {
    if (monthSeen) usageFailure("duplicate argument: --month");
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) usageFailure("missing value for --month");
    month = value;
    monthSeen = true;
    i++;
  } else if (a === "--require-complete") {
    if (requireComplete) usageFailure("duplicate argument: --require-complete");
    requireComplete = true;
  } else {
    usageFailure(`unknown argument: ${JSON.stringify(a)}`);
  }
}
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) usageFailure(`malformed month: ${JSON.stringify(month)}`);

// 1. Accepted sources: exact pinned bytes before any use.
const pinIssues: string[] = [];
for (const pin of CURRICULUM_SOURCES) {
  const bytes = readFileSync(path.join(ROOT, pin.path));
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== pin.bytes || sha !== pin.sha256) pinIssues.push(pin.path);
}
if (pinIssues.length > 0) {
  console.log(JSON.stringify({ ok: false, error: "accepted_source_pin_mismatch", files: pinIssues }, null, 2));
  process.exit(2);
}
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const projection = buildProjection({ competencies: read(COMPETENCIES_PATH), calendar: read(CALENDAR_PATH), matrix: read(MATRIX_PATH) });

type Rec = { id: string; context_limited?: boolean; shared_rule_refs?: string[] };
const records = new Map((JSON.parse(read(COMPETENCIES_PATH)) as { records: Rec[] }).records.map((r) => [r.id, r]));
const contextLimited = (id: string) => {
  const r = records.get(id);
  return r !== undefined && (r.context_limited === true || (r.shared_rule_refs ?? []).includes("SR-COLL"));
};
const tagsOf = (level: string, date: string): SlotTag[] =>
  projection.lessonSlotTag
    .filter((t) => t.level === level && t.date === date)
    .map((t) => ({ kind: t.kind, competencyId: t.competency_id, readinessCheck: t.readiness_check }));

// PS material-name screen (SR-SMALL / specification §4–§5). Warnings, never a silent pass or fail.
const PS_MATERIAL_SCREEN = /(aimant|baudruche|ballon de baudruche|pile bouton|perle|graine|haricot|riz|lentille|bouton|bille|verre|bougie|allumette|couteau|ciseaux pointus|paillette)/i;

const slots = projection.lessonSlot.filter((s) => s.month === month);
if (slots.length === 0) usageFailure(`no eligible lesson slot in month ${month}`);
const dir = path.join(ROOT, "content", "monthly", month, "lessons");
const expectedFiles = new Set(slots.map((s) => `${s.level}/${s.date}.json`));
const LEVEL_DIRS = new Set(["PS", "GS"]);
const unexpected: string[] = [];
if (existsSync(dir)) {
  // Directly under lessons/: only the PS and GS directories (no other directory, file or level).
  for (const entry of readdirSync(dir)) {
    if (!LEVEL_DIRS.has(entry) || !statSync(path.join(dir, entry)).isDirectory()) unexpected.push(entry);
  }
  // Inside PS/GS: only the month's expected <date>.json regular files.
  for (const level of LEVEL_DIRS) {
    const d = path.join(dir, level);
    if (!existsSync(d) || !statSync(d).isDirectory()) continue;
    for (const f of readdirSync(d)) {
      const rel = `${level}/${f}`;
      if (!expectedFiles.has(rel) || !statSync(path.join(d, f)).isFile()) unexpected.push(rel);
    }
  }
}

type Result = { slot: string; consolidation: boolean; status: "valid" | "invalid" | "not_authored"; issues: string[]; warnings: string[]; minutes?: Record<string, number> };
const results: Result[] = [];
for (const s of slots) {
  const tags = tagsOf(s.level, s.date);
  const rel = `${s.level}/${s.date}.json`;
  const file = path.join(dir, rel);
  const base: Pick<Result, "slot" | "consolidation"> = { slot: `${s.level} ${s.date}`, consolidation: isConsolidationSlot(tags) };
  if (!existsSync(file)) {
    results.push({ ...base, status: "not_authored", issues: [], warnings: [] });
    continue;
  }
  if (!statSync(file).isFile()) {
    results.push({ ...base, status: "invalid", issues: ["not_a_regular_file"], warnings: [] });
    continue;
  }
  const issues: string[] = [];
  const warnings: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    results.push({ ...base, status: "invalid", issues: ["json_parse"], warnings });
    continue;
  }
  const parsed = lessonContent.safeParse(raw);
  if (!parsed.success) {
    for (const i of parsed.error.issues) issues.push(`schema:${i.path.join(".")}:${i.code}`);
    results.push({ ...base, status: "invalid", issues, warnings });
    continue;
  }
  const l = parsed.data;
  if (!isLearningDay(l.date)) issues.push("invalid_date");
  if (l.level !== s.level || l.date !== s.date) issues.push("path_level_date_mismatch");
  if (l.contentOrigin !== "canonical") issues.push("content_origin_not_canonical");
  if (l.fixtureNotice !== undefined) issues.push("fixture_notice_present");
  issues.push(...validateLesson(l, tags, { rules: LESSON_RULES_CONSOLIDATION }));
  if (documentHasReservedMarker(l)) issues.push("reserved_marker");
  for (const o of l.observation) {
    if (contextLimited(o.competencyId) && o.evidenceScope !== "home_preparatory") issues.push(`context_limited_scope:${o.competencyId}`);
    if (o.evidenceScope === "authentic") warnings.push(`authentic_scope_in_home_draft:${o.competencyId}`);
  }
  if (l.level === "PS") for (const m of l.materials) if (PS_MATERIAL_SCREEN.test(m.item)) warnings.push(`ps_material_screen:${m.item}`);
  const segMin = l.segments.reduce((a, x) => a + x.minutes, 0);
  const actMin = l.activities.reduce((a, x) => a + x.minutes, 0);
  const guided = l.segments.filter((x) => x.adultGuided).reduce((a, x) => a + x.minutes, 0) + l.activities.filter((x) => x.adultGuided).reduce((a, x) => a + x.minutes, 0);
  results.push({ ...base, status: issues.length === 0 ? "valid" : "invalid", issues, warnings, minutes: { total: segMin + actMin, activities: actMin, adultGuided: guided } });
}

const count = (st: Result["status"]) => results.filter((r) => r.status === st).length;
const report = {
  month,
  rules: LESSON_RULES_CONSOLIDATION,
  sources: { pinsExact: true, slotsInYear: projection.lessonSlot.length, slotsInMonth: slots.length, consolidationSlotsInMonth: results.filter((r) => r.consolidation).length },
  coverage: { expected: slots.length, authored: slots.length - count("not_authored"), valid: count("valid"), invalid: count("invalid"), notAuthored: count("not_authored") },
  unexpectedEntries: unexpected,
  results,
  note: "Structural validation only: not pedagogical, linguistic, safety or owner approval.",
};
console.log(JSON.stringify(report, null, 2));
const ok = count("invalid") === 0 && unexpected.length === 0 && (!requireComplete || count("not_authored") === 0);
process.exit(ok ? 0 : 1);
