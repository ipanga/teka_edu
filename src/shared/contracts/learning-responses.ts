/**
 * Phase 3C.4 RUNTIME shapes of the learning answers the browser acts on (a TypeScript generic
 * is not validation). A success whose body does not match is NOT a success: the client treats
 * it as an unknown outcome and keeps the same intent (key, path, body). The history row shapes
 * validate every row of every page before anything is displayed.
 *
 * Notes keep the accepted limit of 280 Unicode CODE POINTS (an emoji outside the BMP counts
 * one, as PostgreSQL char_length), never 280 UTF-16 code units.
 */
import { z } from "zod";
import { isLearningDay, isLearningInstant } from "./learning-dates";
import { codePoints, COMPREHENSION_VALUES, CONCEPT_VALUES, EVIDENCE_SCOPES, HELP_VALUES, NOTE_MAX_CODE_POINTS, OBSERVATION_KINDS, PRODUCTION_VALUES } from "./observation";
import { PROBLEM_CODES } from "./problem";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = z.string().regex(UUID);
const day = z.string().refine(isLearningDay);
/** RFC 3339 instant (UTC "Z" or an offset, up to microseconds) with real calendar and time fields. */
const instant = z.string().refine(isLearningInstant);
const level = z.enum(["PS", "GS"]);
const status = z.enum(["in_progress", "paused", "completed", "ended_partial"]);
const origin = z.enum(["canonical", "fictional_fixture"]);
const slot = z.number().int().min(1).max(4);
const competencyId = z.string().regex(/^TK-[A-Z0-9-]{3,60}$/);
const note = z
  .string()
  .refine((v) => codePoints(v) <= NOTE_MAX_CODE_POINTS)
  .nullable();

/* ------------------------------------------------------------------ mutation answers */

export const sessionStartedShape = z.object({
  sessionId: id,
  childId: id,
  status,
  version: z.number().int().min(1),
  plannedLesson: z.object({ level, date: day }),
  startedOn: day,
  usedInsteadOf: day.nullable(),
  contentOrigin: origin,
});

export const eventRecordedShape = z.object({
  eventId: id,
  sessionId: id,
  kind: z.enum(["activity_done", "activity_skipped", "session_paused"]),
  actualDate: day,
  ingestedAt: instant,
  sessionStatus: status,
  version: z.number().int().min(1),
  replayed: z.literal(true).optional(),
});

export const sessionResumedShape = z.object({ sessionId: id, status, version: z.number().int().min(1), boundDates: z.array(day) });

export const sessionClosedShape = z.object({
  sessionId: id,
  status: z.enum(["completed", "ended_partial"]),
  version: z.number().int().min(1),
  closedOn: day,
  observationsCreated: z.literal(0),
});

export const observationRecordedShape = z.object({
  observationId: id,
  childId: id,
  competencyId,
  curriculumRevisionId: z.string().min(1),
  observedOn: day,
  recordedAt: instant,
  supersedesObservationId: id.nullable(),
  replayed: z.literal(true).optional(),
});

/**
 * A REFUSAL the client may treat as definitive: a 4xx problem with a known code whose status
 * agrees with the HTTP status. Anything else (unreadable, unknown code, mismatched status) is an
 * unknown outcome, never a reason to release the intent's key.
 */
export const learningProblemShape = z.object({
  status: z.number().int().min(400).max(499),
  code: z.enum(PROBLEM_CODES),
  errors: z.array(z.object({ field: z.string(), code: z.string() })).optional(),
  existingSessionId: id.optional(),
  existingEventId: id.optional(),
  currentVersion: z.number().int().optional(),
});
export type LearningProblem = z.infer<typeof learningProblemShape>;

/* ------------------------------------------------------------------ history pages */

export const sessionSummaryShape = z.object({
  sessionId: id,
  enrollmentId: id,
  level,
  plannedDate: day,
  startedOn: day,
  usedInsteadOf: day.nullable(),
  status,
  version: z.number().int().min(1),
  contentOrigin: origin,
  actualDates: z.array(day),
  done: z.array(slot),
  skipped: z.array(slot),
  closedOn: day.nullable(),
  selfReportedMinutes: z.number().int().min(1).max(180).nullable(),
  activityCount: z.number().int().min(1).max(4),
  lessonTitle: z.string().nullable(),
  lessonRevisionId: id,
  ingestedFrom: instant.nullable(),
  ingestedTo: instant.nullable(),
});

export const sessionPageShape = z.object({ childId: id, sessions: z.array(sessionSummaryShape), nextCursor: z.string().min(1).nullable(), totalRecords: z.number().int().min(0) });

export const observationViewShape = z.object({
  observationId: id,
  competencyId,
  curriculumRevisionId: z.string().min(1),
  competencyLevel: level,
  objectiveFr: z.string(),
  domain: z.string(),
  guards: z.object({ language: z.boolean(), context: z.boolean() }),
  kind: z.enum(OBSERVATION_KINDS),
  sessionId: id.nullable(),
  observedOn: day,
  recordedAt: instant,
  concept: z.enum(CONCEPT_VALUES),
  comprehension: z.enum(COMPREHENSION_VALUES),
  production: z.enum(PRODUCTION_VALUES),
  help: z.enum(HELP_VALUES),
  evidenceScope: z.enum(EVIDENCE_SCOPES),
  note,
  supersedes: z.object({ supersedesObservationId: id, observedOn: day, recordedAt: instant }).nullable(),
  supersededBy: z.object({ supersededByObservationId: id, observedOn: day, recordedAt: instant }).nullable(),
  current: z.boolean(),
});

export const observationPageShape = z.object({ childId: id, observations: z.array(observationViewShape), nextCursor: z.string().min(1).nullable(), totalRecords: z.number().int().min(0) });
