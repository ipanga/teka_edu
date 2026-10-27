/**
 * Deterministic, validated build of the curriculum projection (Phase 3C.1) from the
 * accepted source TEXTS (already byte- and hash-verified by the importer). Pure: no file
 * system, no database, no clock.
 *
 * Rows are produced with the exact column names of the projection tables (migration 0009)
 * minus curriculum_revision_id, in source order. Validation refuses anything the accepted
 * contract does not describe (unknown or missing keys and columns, wrong types, broken
 * references, calendar rules, schedule/matrix disagreement, prerequisite cycles) and the
 * owner-stated facts (ACCEPTED_FACTS) must be reproduced exactly.
 *
 * The inverse functions (calendarCsvFromRows, matrixCsvFromRows, competenciesFromRows)
 * rebuild the accepted files from rows: the importer uses them on the parsed source (the
 * CSV bytes must come back identical, the JSON semantically identical) and on the rows
 * read back from the database (tamper detection).
 */
import { csvObjects, formatCsv, parseCsv } from "./csv";
import { ACCEPTED_FACTS } from "./source";

export class CurriculumSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CurriculumSourceError";
  }
}

const fail = (why: string): never => {
  throw new CurriculumSourceError(why);
};

// --- Accepted shapes ---------------------------------------------------------------------

export const CALENDAR_COLUMNS = [
  "date",
  "weekday",
  "month",
  "iso_week",
  "eligible_teaching_date",
  "eligible_index",
  "exclusion_reason",
  "legal_holiday_rule",
  "school_break",
  "teka_continues_during_break",
  "period",
  "timezone",
] as const;
export const MATRIX_COLUMNS = ["level", "date", "month", "focus_ids", "review_ids", "observe_ids", "annual_stage", "planning_note"] as const;
const TAG_COLUMNS = { focus: "focus_ids", review: "review_ids", observe: "observe_ids" } as const;
const TAG_KINDS = ["focus", "review", "observe"] as const;
type TagKind = (typeof TAG_KINDS)[number];

const ROOT_KEYS = [
  "schema_version",
  "generated_on",
  "status",
  "qa_attribution",
  "evidence_scope_rule",
  "identifier_notice",
  "scope",
  "sources",
  "age_bands",
  "domains",
  "shared_rules",
  "source_row_inventory",
  "counts",
  "records",
] as const;
const RECORD_STRING_KEYS = [
  "id",
  "record_type",
  "level",
  "domain",
  "domain_label_en",
  "domain_label_fr",
  "domain_ref",
  "subdomain_code",
  "subdomain",
  "source_id",
  "age_band",
  "age_band_label",
  "section",
  "objective_row_anchor",
  "column_attribution",
  "objective_fr",
  "official_examples_note",
  "progression",
  "suggested_activity_types_note",
  "french_language_support",
  "home_adaptation",
  "limits",
  "short_label_en",
  "official_identifier_notice",
] as const;
const RECORD_INT_KEYS = ["source_pdf_page", "source_pdf_page_end", "row_index", "rows_in_band_table"] as const;
/** Integer or null (null for a source whose page convention has no printed folio, e.g. SRC-EVAR-2025). */
const RECORD_PRINTED_PAGE_KEYS = ["source_printed_page", "source_printed_page_end"] as const;
const RECORD_STRING_ARRAY_KEYS = ["prerequisites", "suggested_activity_types", "observable_success_indicators", "shared_rule_refs"] as const;
const RECORD_COMMON_KEYS = [...RECORD_STRING_KEYS, ...RECORD_INT_KEYS, ...RECORD_PRINTED_PAGE_KEYS, ...RECORD_STRING_ARRAY_KEYS, "evar_objective_fr"];
const TARGET_KEYS = ["introduction_stage", "schedule"];
const BRIDGE_KEYS = ["bridge_note", "used_by", "readiness_check_dates"];
const SCHEDULE_KEYS = ["first_focus", "focus_dates", "review_dates", "observe_dates"];
const ID_FORMAT = /^TK-(PS|GS|GSB)-([A-Z]{3})-([A-Z]{3})-[0-9]{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// --- Row types (column names of migration 0009) -------------------------------------------

export type CalendarDayRow = {
  date: string;
  source_row: number;
  weekday: string;
  month: string;
  iso_week: string;
  eligible: boolean;
  eligible_index: number | null;
  exclusion_reason: string | null;
  legal_holiday_rule: string | null;
  school_break: string | null;
  teka_continues_during_break: string | null;
  period: string;
  timezone: string;
};
export type CompetencyRow = {
  id: string;
  source_position: number;
  record_type: "target" | "bridge";
  level: "PS" | "GS";
  domain: string;
  domain_ref: string;
  subdomain_code: string;
  source_id: string;
  age_band: string;
  source_pdf_page: number;
  source_printed_page: number | null;
  source_pdf_page_end: number;
  source_printed_page_end: number | null;
  row_index: number;
  rows_in_band_table: number;
  objective_fr: string;
  evar_objective_fr: string | null;
  short_label_en: string;
  introduction_stage: number | null;
  context_limited: boolean | null;
  language_guard: boolean;
  context_guard: boolean;
  context_guard_basis: string[];
  record: Record<string, unknown>;
};
export type PrerequisiteRow = { competency_id: string; position: number; prerequisite_id: string | null; entry_text: string | null };
export type SharedRuleRow = { code: string; position: number; text: string };
export type CompetencySharedRuleRow = { competency_id: string; position: number; rule_code: string };
export type LessonSlotRow = { level: "PS" | "GS"; date: string; source_row: number; month: string; annual_stage: string; planning_note: string; eligible: true };
export type LessonSlotTagRow = {
  level: "PS" | "GS";
  date: string;
  kind: TagKind;
  position: number;
  competency_id: string;
  competency_record_type: "target" | "bridge";
  readiness_check: boolean;
};

export type ExpectedCounts = {
  calendar_days: number;
  eligible_days: number;
  competencies: number;
  targets_ps: number;
  targets_gs: number;
  bridges_gs: number;
  prerequisite_entries: number;
  prerequisite_edges: number;
  prerequisite_entry_texts: number;
  shared_rules: number;
  competency_shared_rules: number;
  lesson_slots: number;
  lesson_slots_ps: number;
  lesson_slots_gs: number;
  lesson_slot_tags: number;
  readiness_checks: number;
};

export type Projection = {
  competenciesRoot: Record<string, unknown>;
  expectedCounts: ExpectedCounts;
  academicYear: { startDate: string; endDate: string };
  calendarDay: CalendarDayRow[];
  competency: CompetencyRow[];
  competencyPrerequisite: PrerequisiteRow[];
  sharedRule: SharedRuleRow[];
  competencySharedRule: CompetencySharedRuleRow[];
  lessonSlot: LessonSlotRow[];
  lessonSlotTag: LessonSlotTagRow[];
};

export type SourceTexts = { competencies: string; calendar: string; matrix: string };

// --- Small strict helpers ---------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function exactKeys(obj: Record<string, unknown>, required: readonly string[], optional: readonly string[], what: string): void {
  for (const k of required) if (!(k in obj)) fail(`${what}: missing key "${k}"`);
  const allowed = new Set([...required, ...optional]);
  for (const k of Object.keys(obj)) if (!allowed.has(k)) fail(`${what}: unexpected key "${k}"`);
}

function str(v: unknown, what: string): string {
  if (typeof v !== "string" || v.length === 0) fail(`${what}: expected a non-empty string`);
  return v as string;
}

function int(v: unknown, what: string): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) fail(`${what}: expected an integer`);
  return v as number;
}

function strArray(v: unknown, what: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || x.length === 0)) fail(`${what}: expected an array of non-empty strings`);
  return v as string[];
}

function isoDate(v: unknown, what: string): string {
  const s = str(v, what);
  if (!ISO_DATE.test(s)) fail(`${what}: expected YYYY-MM-DD`);
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) fail(`${what}: not a calendar date`);
  return s;
}

const utc = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => new Date(utc(s).getTime() + n * 86_400_000).toISOString().slice(0, 10);
/** ISO weekday 1 (Monday) .. 7 (Sunday). */
const isoDow = (s: string) => ((utc(s).getUTCDay() + 6) % 7) + 1;

function isoWeek(s: string): string {
  const d = utc(s);
  const dow = isoDow(s);
  const thursday = new Date(d.getTime() + (4 - dow) * 86_400_000);
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / 86_400_000 / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Key-order-independent canonical JSON (semantic equality of parsed JSON values). */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (isObject(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

// --- Competencies -----------------------------------------------------------------------------

function buildCompetencies(text: string) {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    fail("competencies.json: invalid JSON");
  }
  if (!isObject(doc)) fail("competencies.json: root must be an object");
  const root = doc as Record<string, unknown>;
  exactKeys(root, ROOT_KEYS, [], "competencies.json root");
  for (const k of ["sources", "age_bands", "domains", "shared_rules", "source_row_inventory", "counts"] as const) {
    if (!isObject(root[k])) fail(`competencies.json: "${k}" must be an object`);
  }
  const domains = root.domains as Record<string, unknown>;
  const ageBands = root.age_bands as Record<string, unknown>;
  const sources = root.sources as Record<string, unknown>;
  const sharedRules = root.shared_rules as Record<string, unknown>;
  for (const [code, d] of Object.entries(domains)) {
    if (!isObject(d)) fail(`domain ${code}: must be an object`);
    exactKeys(d as Record<string, unknown>, ["ref", "en", "fr"], [], `domain ${code}`);
  }
  const sharedRule: SharedRuleRow[] = Object.entries(sharedRules).map(([code, t], k) => {
    if (!/^SR-[A-Z]+$/.test(code)) fail(`shared rule code ${code}: unexpected format`);
    return { code, position: k + 1, text: str(t, `shared rule ${code}`) };
  });
  if (!Array.isArray(root.records)) fail("competencies.json: records must be an array");
  const records = root.records as unknown[];

  const byId = new Map<string, Record<string, unknown>>();
  const competency: CompetencyRow[] = records.map((raw, position) => {
    if (!isObject(raw)) fail(`record ${position}: must be an object`);
    const r = raw as Record<string, unknown>;
    const id = str(r.id, `record ${position} id`);
    const what = `record ${id}`;
    if (r.record_type !== "target" && r.record_type !== "bridge") fail(`${what}: record_type must be target or bridge`);
    const type = r.record_type as "target" | "bridge";
    const optional = ["terminal_band_note", "context_limited", "attainment_rule"];
    exactKeys(r, [...RECORD_COMMON_KEYS, ...(type === "target" ? TARGET_KEYS : BRIDGE_KEYS)], optional, what);
    for (const k of RECORD_STRING_KEYS) str(r[k], `${what} ${k}`);
    for (const k of RECORD_INT_KEYS) if (int(r[k], `${what} ${k}`) < 1) fail(`${what} ${k}: must be positive`);
    if ((r.source_printed_page === null) !== (r.source_printed_page_end === null)) fail(`${what}: printed pages are both set or both null`);
    for (const k of RECORD_PRINTED_PAGE_KEYS) if (r[k] !== null && int(r[k], `${what} ${k}`) < 1) fail(`${what} ${k}: must be positive`);
    for (const k of RECORD_STRING_ARRAY_KEYS) strArray(r[k], `${what} ${k}`);
    if (r.evar_objective_fr !== null) str(r.evar_objective_fr, `${what} evar_objective_fr`);
    if ("terminal_band_note" in r) str(r.terminal_band_note, `${what} terminal_band_note`);
    if (("context_limited" in r) !== ("attainment_rule" in r)) fail(`${what}: context_limited and attainment_rule go together`);
    if ("context_limited" in r) {
      if (r.context_limited !== true) fail(`${what}: context_limited must be true when present`);
      str(r.attainment_rule, `${what} attainment_rule`);
    }
    if (r.level !== "PS" && r.level !== "GS") fail(`${what}: level must be PS or GS`);
    const level = r.level as "PS" | "GS";
    if (type === "bridge" && level !== "GS") fail(`${what}: a readiness bridge belongs to GS`);
    const m = ID_FORMAT.exec(id);
    if (!m || m[1] !== (type === "bridge" ? "GSB" : level) || m[2] !== r.domain || m[3] !== r.subdomain_code) fail(`${what}: identifier inconsistent with its fields`);
    if (byId.has(id)) fail(`${what}: duplicate identifier`);
    byId.set(id, r);
    const domain = domains[r.domain as string] as Record<string, unknown> | undefined;
    if (!domain || domain.ref !== r.domain_ref || domain.en !== r.domain_label_en || domain.fr !== r.domain_label_fr) fail(`${what}: domain reference/labels differ from the root`);
    if (ageBands[r.age_band as string] !== r.age_band_label) fail(`${what}: age band label differs from the root`);
    if (!(String(r.source_id) in sources)) fail(`${what}: unknown source`);
    const refs = r.shared_rule_refs as string[];
    if (new Set(refs).size !== refs.length || refs.some((x) => !(x in sharedRules))) fail(`${what}: invalid shared-rule references`);
    let introductionStage: number | null = null;
    if (type === "target") {
      introductionStage = int(r.introduction_stage, `${what} introduction_stage`);
      if (introductionStage < 1 || introductionStage > 5) fail(`${what}: introduction_stage out of range`);
      if (!isObject(r.schedule)) fail(`${what}: schedule must be an object`);
      const s = r.schedule as Record<string, unknown>;
      exactKeys(s, SCHEDULE_KEYS, [], `${what} schedule`);
      for (const k of ["focus_dates", "review_dates", "observe_dates"]) {
        const dates = strArray(s[k], `${what} ${k}`).map((d) => isoDate(d, `${what} ${k}`));
        if (new Set(dates).size !== dates.length) fail(`${what} ${k}: duplicate date`);
      }
      const focus = s.focus_dates as string[];
      const first = [...focus].sort()[0];
      if (!first || isoDate(s.first_focus, `${what} first_focus`) !== first) fail(`${what}: first_focus is not the earliest focus date`);
    } else {
      str(r.bridge_note, `${what} bridge_note`);
      strArray(r.used_by, `${what} used_by`);
      const dates = strArray(r.readiness_check_dates, `${what} readiness_check_dates`).map((d) => isoDate(d, `${what} readiness_check_dates`));
      if (new Set(dates).size !== dates.length) fail(`${what} readiness_check_dates: duplicate date`);
    }
    const contextLimited = "context_limited" in r ? true : null;
    const basis = [...(contextLimited ? ["context_limited"] : []), ...(refs.includes("SR-COLL") ? ["SR-COLL"] : [])];
    return {
      id,
      source_position: position,
      record_type: type,
      level,
      domain: r.domain as string,
      domain_ref: r.domain_ref as string,
      subdomain_code: r.subdomain_code as string,
      source_id: r.source_id as string,
      age_band: r.age_band as string,
      source_pdf_page: r.source_pdf_page as number,
      source_printed_page: r.source_printed_page as number | null,
      source_pdf_page_end: r.source_pdf_page_end as number,
      source_printed_page_end: r.source_printed_page_end as number | null,
      row_index: r.row_index as number,
      rows_in_band_table: r.rows_in_band_table as number,
      objective_fr: r.objective_fr as string,
      evar_objective_fr: (r.evar_objective_fr as string | null) ?? null,
      short_label_en: r.short_label_en as string,
      introduction_stage: introductionStage,
      context_limited: contextLimited,
      language_guard: r.domain === "LNG",
      context_guard: basis.length > 0,
      context_guard_basis: basis,
      record: r,
    } satisfies CompetencyRow;
  });

  // Bridges are used by GS targets.
  for (const c of competency) {
    if (c.record_type !== "bridge") continue;
    for (const u of c.record.used_by as string[]) {
      const t = byId.get(u);
      if (!t || t.record_type !== "target" || t.level !== "GS") fail(`record ${c.id}: used_by ${u} is not a GS target`);
    }
  }

  // Prerequisites: an exact record id is an edge; "ENTRY: ..." is an entry text; nothing else.
  const competencyPrerequisite: PrerequisiteRow[] = [];
  const edges = new Map<string, string[]>();
  for (const c of competency) {
    const list = c.record.prerequisites as string[];
    list.forEach((p, k) => {
      if (byId.has(p)) {
        if (p === c.id) fail(`record ${c.id}: is its own prerequisite`);
        competencyPrerequisite.push({ competency_id: c.id, position: k + 1, prerequisite_id: p, entry_text: null });
        edges.set(c.id, [...(edges.get(c.id) ?? []), p]);
      } else if (p.startsWith("ENTRY: ") && p.length > 7) {
        competencyPrerequisite.push({ competency_id: c.id, position: k + 1, prerequisite_id: null, entry_text: p });
      } else {
        fail(`record ${c.id}: prerequisite ${k + 1} is neither a record id nor an ENTRY text`);
      }
    });
  }
  // Acyclic (iterative three-colour depth-first search).
  const state = new Map<string, 1 | 2>();
  for (const start of competency.map((c) => c.id)) {
    if (state.has(start)) continue;
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = edges.get(top[0])?.[top[1]];
      if (next === undefined) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      top[1]++;
      const s = state.get(next);
      if (s === 1) fail(`prerequisite cycle through ${next}`);
      if (s === undefined) {
        state.set(next, 1);
        stack.push([next, 0]);
      }
    }
  }

  const competencySharedRule: CompetencySharedRuleRow[] = competency.flatMap((c) =>
    (c.record.shared_rule_refs as string[]).map((code, k) => ({ competency_id: c.id, position: k + 1, rule_code: code })),
  );

  // Root counts {"PS-target": {"LNG": n, ...}, ...} equal the records.
  const counted: Record<string, Record<string, number>> = {};
  for (const c of competency) {
    const k = `${c.level}-${c.record_type}`;
    counted[k] ??= {};
    counted[k][c.domain] = (counted[k][c.domain] ?? 0) + 1;
  }
  if (canonicalJson(counted) !== canonicalJson(root.counts)) fail("competencies.json: root counts differ from the records");

  const { records: _records, ...competenciesRoot } = root;
  void _records;
  return { competenciesRoot, competency, byId, competencyPrerequisite, sharedRule, competencySharedRule };
}

// --- Calendar ---------------------------------------------------------------------------------

function buildCalendar(text: string): CalendarDayRow[] {
  const rows = csvObjects(parseCsv(text), CALENDAR_COLUMNS, "calendar_2026_2027.csv");
  if (rows.length === 0) fail("calendar: no rows");
  const first = isoDate(rows[0]!.date, "calendar first date");
  let nextIndex = 1;
  let previousPeriod = "P1";
  return rows.map((r, k) => {
    const what = `calendar row ${k + 1}`;
    const date = isoDate(r.date, what);
    if (date !== addDays(first, k)) fail(`${what}: dates are not consecutive`);
    const dow = isoDow(date);
    if (r.weekday !== WEEKDAYS[dow - 1]) fail(`${what}: weekday`);
    if (r.month !== date.slice(0, 7)) fail(`${what}: month`);
    if (r.iso_week !== isoWeek(date)) fail(`${what}: iso_week`);
    if (r.eligible_teaching_date !== "yes" && r.eligible_teaching_date !== "no") fail(`${what}: eligible_teaching_date must be yes or no`);
    const eligible = r.eligible_teaching_date === "yes";
    const holiday = r.legal_holiday_rule;
    if (holiday !== "" && holiday !== date.slice(5)) fail(`${what}: legal_holiday_rule must be the date's MM-DD`);
    // Accepted rule: eligible = Monday-Friday and not a legal public holiday.
    if (eligible !== (dow <= 5 && holiday === "")) fail(`${what}: eligibility contradicts the weekday/holiday rule`);
    let eligibleIndex: number | null = null;
    if (eligible) {
      if (r.eligible_index !== String(nextIndex)) fail(`${what}: eligible_index must be ${nextIndex}`);
      eligibleIndex = nextIndex++;
      if (r.exclusion_reason !== "") fail(`${what}: an eligible date has no exclusion reason`);
    } else {
      if (r.eligible_index !== "") fail(`${what}: an excluded date has no eligible_index`);
      if (r.exclusion_reason === "") fail(`${what}: an excluded date needs a reason`);
      if (r.exclusion_reason.startsWith("weekend") !== dow >= 6) fail(`${what}: weekend reason`);
      if ((holiday !== "") !== r.exclusion_reason.includes(`RDC legal public holiday ${holiday || "--"}`)) fail(`${what}: holiday reason`);
    }
    const expectedContinuation = r.school_break === "" ? "" : eligible ? "yes" : "n/a (not eligible)";
    if (r.teka_continues_during_break !== expectedContinuation) fail(`${what}: teka_continues_during_break`);
    if (!/^P[1-5]$/.test(r.period) || r.period < previousPeriod) fail(`${what}: period`);
    previousPeriod = r.period;
    if (r.timezone !== "Africa/Kinshasa") fail(`${what}: timezone`);
    const opt = (v: string) => (v === "" ? null : v);
    return {
      date,
      source_row: k + 1,
      weekday: r.weekday,
      month: r.month,
      iso_week: r.iso_week,
      eligible,
      eligible_index: eligibleIndex,
      exclusion_reason: opt(r.exclusion_reason),
      legal_holiday_rule: opt(holiday),
      school_break: opt(r.school_break),
      teka_continues_during_break: opt(r.teka_continues_during_break),
      period: r.period,
      timezone: r.timezone,
    };
  });
}

// --- Coverage matrix --------------------------------------------------------------------------

function buildMatrix(text: string, calendar: CalendarDayRow[], byId: Map<string, Record<string, unknown>>) {
  const rows = csvObjects(parseCsv(text), MATRIX_COLUMNS, "COVERAGE_MATRIX_2026_2027.csv");
  const days = new Map(calendar.map((d) => [d.date, d]));
  const eligibleDates = calendar.filter((d) => d.eligible).map((d) => d.date);
  const seen = { PS: [] as string[], GS: [] as string[] };
  const lessonSlot: LessonSlotRow[] = [];
  const lessonSlotTag: LessonSlotTagRow[] = [];
  rows.forEach((r, k) => {
    const what = `matrix row ${k + 1}`;
    if (r.level !== "PS" && r.level !== "GS") fail(`${what}: level`);
    const level = r.level as "PS" | "GS";
    const date = isoDate(r.date, what);
    const day = days.get(date);
    if (!day?.eligible) fail(`${what}: a planning slot must be on an eligible calendar date`);
    if (r.month !== date.slice(0, 7)) fail(`${what}: month`);
    if (!r.annual_stage.startsWith(`${day!.period} `)) fail(`${what}: annual_stage differs from the calendar period`);
    if (r.planning_note === "") fail(`${what}: planning_note is empty`);
    const previous = seen[level].at(-1);
    if (previous !== undefined && previous >= date) fail(`${what}: ${level} dates are not strictly increasing`);
    seen[level].push(date);
    lessonSlot.push({ level, date, source_row: k + 1, month: r.month, annual_stage: r.annual_stage, planning_note: r.planning_note, eligible: true });
    for (const kind of TAG_KINDS) {
      const cell = r[TAG_COLUMNS[kind]];
      const ids = cell === "" ? [] : cell.split("|");
      if (new Set(ids).size !== ids.length) fail(`${what}: duplicate id in ${kind}`);
      ids.forEach((id, j) => {
        const rec = byId.get(id);
        if (!rec) fail(`${what}: unknown competency in ${kind}`);
        if (rec!.level !== level) fail(`${what}: ${id} is not a ${level} record`);
        const type = rec!.record_type as "target" | "bridge";
        if (type === "bridge" && kind !== "review") fail(`${what}: a readiness bridge is only a review tag`);
        lessonSlotTag.push({ level, date, kind, position: j + 1, competency_id: id, competency_record_type: type, readiness_check: type === "bridge" });
      });
    }
  });
  for (const level of ["PS", "GS"] as const) {
    if (canonicalJson(seen[level]) !== canonicalJson(eligibleDates)) fail(`matrix: ${level} slots are not exactly the eligible dates`);
  }
  return { lessonSlot, lessonSlotTag };
}

/** Matrix tags must equal the per-record schedules (targets) and readiness checks (bridges), both ways. */
function checkSchedules(competency: CompetencyRow[], tags: LessonSlotTagRow[]): void {
  const key = (id: string, kind: string, date: string) => `${id}|${kind}|${date}`;
  const expected = new Set<string>();
  for (const c of competency) {
    if (c.record_type === "target") {
      const s = c.record.schedule as Record<string, string[]>;
      for (const kind of TAG_KINDS) for (const d of s[`${kind}_dates`]!) expected.add(key(c.id, kind, d));
    } else {
      for (const d of c.record.readiness_check_dates as string[]) expected.add(key(c.id, "review", d));
    }
  }
  const tagged = new Set(tags.map((t) => key(t.competency_id, t.kind, t.date)));
  if (tagged.size !== tags.length) fail("matrix: a competency is tagged twice with the same kind on one date");
  for (const k of expected) if (!tagged.has(k)) fail("matrix: a scheduled date of a record is missing from the matrix");
  for (const k of tagged) if (!expected.has(k)) fail("matrix: a matrix tag is not in the record's schedule");
}

// --- Inverses (reconstruction) --------------------------------------------------------------

export function calendarCsvFromRows(rows: CalendarDayRow[]): string {
  const sorted = [...rows].sort((a, b) => a.source_row - b.source_row);
  return formatCsv(
    CALENDAR_COLUMNS,
    sorted.map((r) => [
      r.date,
      r.weekday,
      r.month,
      r.iso_week,
      r.eligible ? "yes" : "no",
      r.eligible_index === null ? "" : String(r.eligible_index),
      r.exclusion_reason ?? "",
      r.legal_holiday_rule ?? "",
      r.school_break ?? "",
      r.teka_continues_during_break ?? "",
      r.period,
      r.timezone,
    ]),
  );
}

export function matrixCsvFromRows(slots: LessonSlotRow[], tags: LessonSlotTagRow[]): string {
  const cell = new Map<string, LessonSlotTagRow[]>();
  for (const t of tags) {
    const k = `${t.level}|${t.date}|${t.kind}`;
    cell.set(k, [...(cell.get(k) ?? []), t]);
  }
  const ids = (s: LessonSlotRow, kind: TagKind) =>
    (cell.get(`${s.level}|${s.date}|${kind}`) ?? [])
      .sort((a, b) => a.position - b.position)
      .map((t) => t.competency_id)
      .join("|");
  const sorted = [...slots].sort((a, b) => a.source_row - b.source_row);
  return formatCsv(
    MATRIX_COLUMNS,
    sorted.map((s) => [s.level, s.date, s.month, ids(s, "focus"), ids(s, "review"), ids(s, "observe"), s.annual_stage, s.planning_note]),
  );
}

export function competenciesFromRows(root: Record<string, unknown>, rows: Pick<CompetencyRow, "source_position" | "record">[]): Record<string, unknown> {
  return { ...root, records: [...rows].sort((a, b) => a.source_position - b.source_position).map((r) => r.record) };
}

// --- Entry point ------------------------------------------------------------------------------

export function buildProjection(src: SourceTexts): Projection {
  const comp = buildCompetencies(src.competencies);
  const calendarDay = buildCalendar(src.calendar);
  const { lessonSlot, lessonSlotTag } = buildMatrix(src.matrix, calendarDay, comp.byId);
  checkSchedules(comp.competency, lessonSlotTag);

  // Lossless: the rows rebuild the accepted files (CSV byte-exact, JSON semantically exact).
  if (calendarCsvFromRows(calendarDay) !== src.calendar) fail("calendar: rows do not rebuild the accepted file byte for byte");
  if (matrixCsvFromRows(lessonSlot, lessonSlotTag) !== src.matrix) fail("matrix: rows do not rebuild the accepted file byte for byte");
  if (canonicalJson(competenciesFromRows(comp.competenciesRoot, comp.competency)) !== canonicalJson(JSON.parse(src.competencies))) {
    fail("competencies: rows do not rebuild the accepted document");
  }

  const count = <T>(xs: T[], p: (x: T) => boolean = () => true) => xs.filter(p).length;
  const expectedCounts: ExpectedCounts = {
    calendar_days: calendarDay.length,
    eligible_days: count(calendarDay, (d) => d.eligible),
    competencies: comp.competency.length,
    targets_ps: count(comp.competency, (c) => c.record_type === "target" && c.level === "PS"),
    targets_gs: count(comp.competency, (c) => c.record_type === "target" && c.level === "GS"),
    bridges_gs: count(comp.competency, (c) => c.record_type === "bridge"),
    prerequisite_entries: comp.competencyPrerequisite.length,
    prerequisite_edges: count(comp.competencyPrerequisite, (p) => p.prerequisite_id !== null),
    prerequisite_entry_texts: count(comp.competencyPrerequisite, (p) => p.entry_text !== null),
    shared_rules: comp.sharedRule.length,
    competency_shared_rules: comp.competencySharedRule.length,
    lesson_slots: lessonSlot.length,
    lesson_slots_ps: count(lessonSlot, (s) => s.level === "PS"),
    lesson_slots_gs: count(lessonSlot, (s) => s.level === "GS"),
    lesson_slot_tags: lessonSlotTag.length,
    readiness_checks: count(lessonSlotTag, (t) => t.readiness_check),
  };

  // Owner-stated facts of the accepted baseline.
  const months = new Map<string, number>();
  for (const d of calendarDay) if (d.eligible) months.set(d.month, (months.get(d.month) ?? 0) + 1);
  const facts = {
    targets_ps: expectedCounts.targets_ps,
    targets_gs: expectedCounts.targets_gs,
    bridges_gs: expectedCounts.bridges_gs,
    calendar_days: expectedCounts.calendar_days,
    eligible_days: expectedCounts.eligible_days,
    lesson_slots: expectedCounts.lesson_slots,
    lesson_slot_tags: expectedCounts.lesson_slot_tags,
    prerequisite_entries: expectedCounts.prerequisite_entries,
    prerequisite_edges: expectedCounts.prerequisite_edges,
    prerequisite_entry_texts: expectedCounts.prerequisite_entry_texts,
    shared_rules: expectedCounts.shared_rules,
    readiness_checks: expectedCounts.readiness_checks,
    weekday_legal_holidays: count(calendarDay, (d) => d.legal_holiday_rule !== null && isoDow(d.date) <= 5),
    eligible_days_in_school_breaks: count(calendarDay, (d) => d.eligible && d.school_break !== null),
    eligible_by_month: [...months.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, n]) => n),
  };
  if (canonicalJson(facts) !== canonicalJson(ACCEPTED_FACTS)) fail("the source does not reproduce the accepted baseline facts");

  return {
    competenciesRoot: comp.competenciesRoot,
    expectedCounts,
    academicYear: { startDate: calendarDay[0]!.date, endDate: calendarDay.at(-1)!.date },
    calendarDay,
    competency: comp.competency,
    competencyPrerequisite: comp.competencyPrerequisite,
    sharedRule: comp.sharedRule,
    competencySharedRule: comp.competencySharedRule,
    lessonSlot,
    lessonSlotTag,
  };
}
