/**
 * TEKA-V2-P02-A foundations loader: the simple entry point later DB/app wiring will call.
 *
 * `parseFoundations(texts)` is pure (texts in, validated bundle out, or FoundationsError with every
 * issue); `readFoundationTexts(root)` only reads the files. Nothing is written, seeded or served.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { calendarConfig, type CalendarConfig } from "@/shared/contracts/v2/calendar";
import { curriculumRelease, prerequisiteSet, type CurriculumObjective, type CurriculumRelease, type PrerequisiteSet } from "@/shared/contracts/v2/curriculum";
import { gradeRegistry, type GradeRegistry } from "@/shared/contracts/v2/grades";
import { attachPrerequisites, checkCurriculumIntegrity } from "./curriculum";
import { objectivesFromSource, objectivesSourceDocument, releaseCitationIssues, type ObjectivesSourceDocument } from "./source-documents";

export const FOUNDATION_PATHS = {
  gradeRegistry: "content/v2/foundations/grade-registry.json",
  release: "content/v2/foundations/curriculum-release.json",
  objectives: "content/v2/foundations/cycle1-objectives.json",
  prerequisites: "content/v2/foundations/cycle1-prerequisites.json",
  calendar: "content/v2/foundations/calendar-drc-2026-2027.json",
  calendarTable: "content/v2/foundations/drc-calendar-2026-27.csv",
} as const;

export type FoundationTexts = Record<keyof typeof FOUNDATION_PATHS, string>;

export type Foundations = {
  grades: GradeRegistry;
  release: CurriculumRelease;
  objectivesDocument: ObjectivesSourceDocument;
  /** Wire objectives with prerequisiteIds attached from the explicit edges. */
  objectives: CurriculumObjective[];
  prerequisites: PrerequisiteSet;
  calendar: CalendarConfig;
};

export class FoundationsError extends Error {
  constructor(readonly issues: string[]) {
    super(`foundations_invalid (${issues.length}): ${issues.slice(0, 10).join("; ")}`);
    this.name = "FoundationsError";
  }
}

function parseJson<S extends z.ZodType>(name: string, text: string, schema: S, issues: string[]): z.output<S> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    issues.push(`${name}:invalid_json`);
    return null;
  }
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  for (const i of r.error.issues) issues.push(`${name}:${i.path.map(String).join(".")}:${i.message}`);
  return null;
}

export function parseFoundations(texts: Omit<FoundationTexts, "calendarTable">): Foundations {
  const issues: string[] = [];
  const grades = parseJson("grade-registry", texts.gradeRegistry, gradeRegistry, issues);
  const release = parseJson("release", texts.release, curriculumRelease, issues);
  const doc = parseJson("objectives", texts.objectives, objectivesSourceDocument, issues);
  const prerequisites = parseJson("prerequisites", texts.prerequisites, prerequisiteSet, issues);
  const calendar = parseJson("calendar", texts.calendar, calendarConfig, issues);
  if (!grades || !release || !doc || !prerequisites || !calendar) throw new FoundationsError(issues);

  issues.push(...releaseCitationIssues(doc, release).map((i) => `release:${i}`));
  const converted = objectivesFromSource(doc, release);
  issues.push(...converted.issues);
  const objectives = attachPrerequisites(converted.objectives, prerequisites.edges);
  issues.push(...checkCurriculumIntegrity({ grades, release, objectives, prerequisites }).map((i) => `curriculum:${i.code}:${i.ref}`));
  if (calendar.academicYear !== release.academicYear) issues.push("calendar:academic_year_differs_from_release");
  if (issues.length > 0) throw new FoundationsError(issues);
  return { grades, release, objectivesDocument: doc, objectives, prerequisites, calendar };
}

export function readFoundationTexts(repoRoot: string): FoundationTexts {
  const read = (p: string) => readFileSync(path.join(repoRoot, p), "utf8");
  return {
    gradeRegistry: read(FOUNDATION_PATHS.gradeRegistry),
    release: read(FOUNDATION_PATHS.release),
    objectives: read(FOUNDATION_PATHS.objectives),
    prerequisites: read(FOUNDATION_PATHS.prerequisites),
    calendar: read(FOUNDATION_PATHS.calendar),
    calendarTable: read(FOUNDATION_PATHS.calendarTable),
  };
}

export function loadFoundations(repoRoot: string): Foundations {
  return parseFoundations(readFoundationTexts(repoRoot));
}
