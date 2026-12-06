/**
 * V2 December 2026 package validator (read-only, offline). Contract: docs/v2-december/VALIDATION.md.
 *
 *   tsx scripts/v2/december.ts [matrix | batch <1-5> | full] [--json]
 *
 * Since the October package (2026-12-06) the checks live in the month-parameterized validator scripts/v2/month.ts;
 * this file keeps December's original API and CLI and runs exactly the December configuration (MONTHS.december:
 * same files, ids MED2-DEC-*, LSN2-<G>-12NN, calendar weeks 4/5/5/4/4, no cross-month rule). A clean run means
 * "technically consistent", never approved, reviewed, released or published.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadMonthInput,
  monthDates,
  MONTHS,
  newArtManifestFor,
  parseModeArgs,
  readMonthFiles,
  runMonthCli,
  validateMonth,
  type MonthInput,
  type MonthMode,
  type MonthReport,
} from "./month";
import type { PilotAuthoringContext } from "../../src/server/v2/pilot/authoring";

export { MONTH_CANDIDATE_SCHEMA, monthCandidate, parseLibrary, rubricIssues, type LibraryEntry, type SlotStatus } from "./month";

const DECEMBER = MONTHS.december;
export const DECEMBER_DIR = DECEMBER.dir;
export const COVERAGE_PATH = DECEMBER.coverage;
export const LIBRARY_PATH = DECEMBER.library;
export const NEW_ART_PATH = DECEMBER.newArt;

export const newArtManifest = newArtManifestFor(DECEMBER);
export type DecemberMode = MonthMode;
export type DecemberInput = MonthInput;
export type DecemberReport = MonthReport;

export const decemberDates = (ctx: PilotAuthoringContext): string[] => monthDates(DECEMBER, ctx);

export const validateDecember = (input: DecemberInput, mode: DecemberMode): DecemberReport => validateMonth(DECEMBER, input, mode);
export const readDecemberFiles = (root: string) => readMonthFiles(DECEMBER, root);
export const loadDecemberInput = (root: string): DecemberInput => loadMonthInput(DECEMBER, root);
export const parseDecemberArgs = (argv: readonly string[]) => parseModeArgs(argv, "usage: december.ts [matrix | batch <1-5> | full] [--json]");

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { mode, json } = parseDecemberArgs(process.argv.slice(2));
    process.exitCode = runMonthCli(DECEMBER, mode, json);
  } catch (e: unknown) {
    console.error(`[v2-december] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exitCode = 2;
  }
}
