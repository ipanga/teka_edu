/**
 * Pinned identity of the accepted Phase 1 pedagogical baseline imported in Phase 3C.1.
 *
 * Every byte count and SHA-256 below equals tools/pedagogy/fixtures/accepted_phase1_baseline.json
 * (owner acceptance 2026-10-25) and the files at the accepted Git witness commit. The
 * importer refuses any file whose bytes differ, and refuses a pin manifest that disagrees
 * with these constants. The witness is a CONSTANT: the import identity never depends on
 * the repository's current HEAD.
 */
export const CURRICULUM_IMPORTER_VERSION = "teka-curriculum-import/1";
export const CURRICULUM_ACADEMIC_YEAR = "2026-2027";
/** Accepted Phase 3B head (Root baseline receipt) whose tree holds exactly these bytes. */
export const CURRICULUM_SOURCE_GIT_WITNESS = "afa3cdbe74d73d2611c92bf2096393f837170354";
export const CURRICULUM_PIN_MANIFEST = {
  path: "tools/pedagogy/fixtures/accepted_phase1_baseline.json",
  bytes: 3138,
  sha256: "988a71e873c0f1d21525773654574c470b9ec11df49a08b241d4f342ed479333",
} as const;

export type SourceRole = "projected" | "provenance_witness";
export type SourcePin = { path: string; role: SourceRole; bytes: number; sha256: string };

export const COMPETENCIES_PATH = "docs/pedagogy/competencies.json";
export const CALENDAR_PATH = "docs/pedagogy/calendar_2026_2027.csv";
export const MATRIX_PATH = "docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv";

/**
 * Projected files (read and stored) and provenance witnesses (the narrative annual
 * progression and the official-source register: hashed and recorded, never projected or
 * rewritten; the progression DATA is the per-record schedules and the matrix tags).
 */
export const CURRICULUM_SOURCES: readonly SourcePin[] = [
  { path: COMPETENCIES_PATH, role: "projected", bytes: 1446511, sha256: "4d6d52c4dc3a1832103abb8ac86856f6b3269d3954b5c5acad43c0e090c557ac" },
  { path: CALENDAR_PATH, role: "projected", bytes: 23030, sha256: "832fab4802f16005c83c5910544ab0d84c964643ef53a51eacd3c55e3a3b6651" },
  { path: MATRIX_PATH, role: "projected", bytes: 223997, sha256: "471dc6be4fdcb0f19bf46bbbc8fe2d56389cb0fcf8fac3951a0f17b8086bf058" },
  { path: "docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md", role: "provenance_witness", bytes: 33469, sha256: "e06d83302dc08ffc96dae57972a382bd13436f0bfd5f16d0fd9cb018cd64321b" },
  { path: "docs/pedagogy/SOURCES.md", role: "provenance_witness", bytes: 9591, sha256: "e17eeefd3535eedd379e940a0c0c0dbc27d59d7d5bb5d8d972911cde42c99551" },
];

/**
 * Facts stated by the owner and the accepted baseline (Phase 3C authorization §5,
 * LEARNING_CONTRACT_REVIEW §1). The importer refuses a source that does not reproduce them.
 */
export const ACCEPTED_FACTS = {
  targets_ps: 123,
  targets_gs: 173,
  bridges_gs: 150,
  calendar_days: 305,
  eligible_days: 213,
  lesson_slots: 426,
  lesson_slot_tags: 2110,
  prerequisite_entries: 623,
  prerequisite_edges: 582,
  prerequisite_entry_texts: 41,
  shared_rules: 18,
  readiness_checks: 154,
  weekday_legal_holidays: 6,
  eligible_days_in_school_breaks: 24,
  /** Eligible dates per month, 2026-09 .. 2027-07. */
  eligible_by_month: [22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2],
} as const;

/** "<sha256>  <path>\n" lines ordered by path, as in the Root source receipts. */
export function manifestText(pins: readonly { path: string; sha256: string }[]): string {
  return [...pins]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((p) => `${p.sha256}  ${p.path}\n`)
    .join("");
}
