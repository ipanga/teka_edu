/**
 * TEKA-V2-P02-A dynamic grade registry. A grade is DATA (a string code in a versioned registry),
 * never a TypeScript enum: adding a grade (e.g. "CP") is a new registry version, not a code change.
 * The seed registry (content/v2/foundations/grade-registry.json) holds PS, MS and GS.
 */
import { z } from "zod";
import { duplicatesOf, recordVersion, safeText, slug } from "./common";

export const GRADE_REGISTRY_SCHEMA = "teka-v2-grade-registry/1" as const;

/** Upper-case code, letter first, 1..8 characters: "PS", "MS", "GS", "CP", "CE1". */
export const GRADE_CODE_RE = /^[A-Z][A-Z0-9]{0,7}$/;
export const gradeCode = z.string().max(8).regex(GRADE_CODE_RE, { message: "invalid_grade_code" });
export type GradeCode = z.infer<typeof gradeCode>;

export const GRADE_STATUSES = ["active", "planned", "retired"] as const;

export const gradeDefinition = z.strictObject({
  code: gradeCode,
  labelFr: safeText(60),
  /** Cycle slug, e.g. "cycle-1". */
  cycle: slug(32),
  /** Progression order across the registry (1 = youngest). Prerequisites never point to a later ordinal. */
  ordinal: z.number().int().min(1).max(64),
  /** Developmental band slug the curriculum cites for this grade ("before-four", ...). */
  developmentalBand: slug(32),
  status: z.enum(GRADE_STATUSES),
});
export type GradeDefinition = z.infer<typeof gradeDefinition>;

export const gradeRegistry = z
  .strictObject({
    schema: z.literal(GRADE_REGISTRY_SCHEMA),
    version: recordVersion,
    grades: z.array(gradeDefinition).min(1).max(32),
  })
  .superRefine((r, ctx) => {
    for (const code of duplicatesOf(r.grades.map((g) => g.code))) ctx.addIssue({ code: "custom", path: ["grades"], message: `duplicate_grade_code:${code}` });
    for (const ord of duplicatesOf(r.grades.map((g) => g.ordinal))) ctx.addIssue({ code: "custom", path: ["grades"], message: `duplicate_grade_ordinal:${ord}` });
  });
export type GradeRegistry = z.infer<typeof gradeRegistry>;

export function findGrade(registry: GradeRegistry, code: string): GradeDefinition | null {
  return registry.grades.find((g) => g.code === code) ?? null;
}

/** Grades in progression order. */
export function gradesInOrder(registry: GradeRegistry): GradeDefinition[] {
  return [...registry.grades].sort((a, b) => a.ordinal - b.ordinal);
}
