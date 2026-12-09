import { z } from "zod";
import { CLASS_LABEL_FR } from "../class-labels";

export const CHILD_NAME_MAX = 40;

/**
 * The only academic year with a verified calendar (docs/pedagogy/calendar_2026_2027.csv:
 * 2026-09-01 .. 2027-07-02). The database holds the same row (migration 0004); a year is
 * added only once its calendar is verified.
 */
export const ACADEMIC_YEARS = [{ id: "2026-2027", start: "2026-09-01", end: "2027-07-02" }] as const;
export type AcademicYearId = (typeof ACADEMIC_YEARS)[number]["id"];
export const CURRENT_ACADEMIC_YEAR = ACADEMIC_YEARS[0];

export const LEVELS = ["PS", "GS"] as const;
export type Level = (typeof LEVELS)[number];
/** V1 levels, same spelling as V2 (src/shared/class-labels.ts, TEKA-V2-P07D1). */
export const LEVEL_LABEL: Readonly<Record<Level, string>> = { PS: CLASS_LABEL_FR.PS, GS: CLASS_LABEL_FR.GS };

export const ENGLISH_STEPS = ["S1", "S2", "S3", "S4"] as const;
export type EnglishStep = (typeof ENGLISH_STEPS)[number];
export const ENGLISH_STEP_LABEL: Record<EnglishStep, string> = {
  S1: "S1 · soutien complet du parent",
  S2: "S2 · après un modèle en français",
  S3: "S3 · rare",
  S4: "S4 · exceptionnelle",
};

/** NFC, trimmed, inner whitespace collapsed. */
export function normalizeChildName(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ");
}

/**
 * Minimal private preferred name (Phase 2B spec: ≤ 40 characters, no digit sequence, no
 * "@"). Concrete rule: 1-40 code points after normalisation, at least one letter, no
 * "@", no run of two or more digits (dates, years, phone numbers), no control or
 * invisible format character. Duplicates are allowed: identity is the server id.
 * Returns null when valid, otherwise a stable error code.
 */
export function childNameIssue(name: string): "required" | "too_long" | "invalid_name" | null {
  if (name.length === 0) return "required";
  if (Array.from(name).length > CHILD_NAME_MAX) return "too_long";
  if (!/\p{L}/u.test(name)) return "invalid_name";
  if (name.includes("@")) return "invalid_name";
  if (/\p{Nd}{2,}/u.test(name)) return "invalid_name";
  if (/\p{Cc}|\p{Cf}/u.test(name)) return "invalid_name";
  return null;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day "YYYY-MM-DD" (rejects 2026-02-30). */
export function isCalendarDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function yearById(id: string) {
  return ACADEMIC_YEARS.find((y) => y.id === id) ?? null;
}

export function dayWithinYear(day: string, year: { start: string; end: string }): boolean {
  return day >= year.start && day <= year.end;
}

const preferredName = z
  .string()
  .max(400)
  .transform(normalizeChildName)
  .superRefine((v, ctx) => {
    const issue = childNameIssue(v);
    if (issue) ctx.addIssue({ code: "custom", message: issue === "invalid_name" ? "invalid_name" : issue });
  });

const startDate = z
  .string()
  .nullable()
  .refine((v) => v === null || isCalendarDay(v), { message: "invalid_date" });

const academicYear = z.string().refine((v) => yearById(v) !== null, { message: "unknown_academic_year" });
const expectedVersion = z.number().int().min(1).max(2_000_000_000);

/** POST /api/v1/households/{hid}/children. The household comes from the path, never the body. */
export const createChildBody = z
  .strictObject({
    preferredName,
    level: z.enum(LEVELS, { message: "invalid_level" }),
    academicYear,
    startDate: startDate.optional().default(null),
  })
  .superRefine((b, ctx) => {
    const y = yearById(b.academicYear);
    if (y && b.startDate !== null && !dayWithinYear(b.startDate, y)) ctx.addIssue({ code: "custom", path: ["startDate"], message: "date_outside_year" });
  });
export type CreateChildBody = z.infer<typeof createChildBody>;

/** PATCH /api/v1/children/{cid}: permitted fields only; startDate edits the OPEN enrollment. */
export const updateChildBody = z
  .strictObject({
    preferredName: preferredName.optional(),
    englishSupportStep: z.enum(ENGLISH_STEPS, { message: "invalid_step" }).nullable().optional(),
    startDate: startDate.optional(),
    expectedVersion,
  })
  .refine((b) => b.preferredName !== undefined || b.englishSupportStep !== undefined || b.startDate !== undefined, { path: ["body"], message: "no_change" });
export type UpdateChildBody = z.infer<typeof updateChildBody>;

/** POST /api/v1/children/{cid}/enrollments: closes the open enrollment, opens a new one. */
export const changeEnrollmentBody = z
  .strictObject({
    level: z.enum(LEVELS, { message: "invalid_level" }),
    academicYear,
    startDate: startDate.optional().default(null),
    expectedVersion,
  })
  .superRefine((b, ctx) => {
    const y = yearById(b.academicYear);
    if (y && b.startDate !== null && !dayWithinYear(b.startDate, y)) ctx.addIssue({ code: "custom", path: ["startDate"], message: "date_outside_year" });
  });
export type ChangeEnrollmentBody = z.infer<typeof changeEnrollmentBody>;

/** POST /api/v1/children/{cid}/archive and /restore. */
export const versionOnlyBody = z.strictObject({ expectedVersion });

/** POST /api/v1/display-household: which of MY households to display (non-authoritative). */
export const displayHouseholdBody = z.strictObject({ householdId: z.uuid() });

export const childIdParam = z.uuid();

export type EnrollmentView = {
  id: string;
  level: Level;
  academicYear: string;
  startDate: string | null;
  openedAt: string;
  closedAt: string | null;
  closeReason: "level_change" | "year_change" | null;
};

export type ChildAccess = "owner" | "read" | "record";

export type ChildSummary = {
  id: string;
  householdId: string;
  preferredName: string;
  englishSupportStep: EnglishStep | null;
  archivedAt: string | null;
  version: number;
  activeEnrollment: EnrollmentView | null;
  access: ChildAccess;
};

export type ChildDetail = ChildSummary & { previousEnrollments: EnrollmentView[] };

export type ChildCreated = { child: { id: string; version: number }; enrollment: { id: string; level: Level } };

/** Shape of the creation answer the browser dereferences; anything else is unusable (src/components/forms/api.ts). */
export const childCreatedResponse: z.ZodType<ChildCreated> = z.object({
  child: z.object({ id: z.uuid(), version: z.number().int() }),
  enrollment: z.object({ id: z.uuid(), level: z.enum(LEVELS) }),
});
