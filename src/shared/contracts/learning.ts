/**
 * Phase 3C.2 learning API contracts (docs/architecture/ADMIN_API_CONTRACTS.md §5-6, deltas in
 * docs/phase3c/LEARNING_CONTRACT_REVIEW.md §5): strict request bodies and the response
 * shapes. Dates are Africa/Kinshasa business days "YYYY-MM-DD"; `ingestedAt` is an RFC 3339
 * UTC instant from the database clock.
 *
 * Privacy (R10): every private record id in a response is carried by a NAMED field
 * (`childId`, `sessionId`, `eventId`, `enrollmentId`, `existingSessionId`,
 * `existingEventId`), never by a bare `id` or a generic `items` list, so the test privacy
 * registry (scripts/e2e/redaction.ts privateJsonValues) registers every one of them.
 * Household ids are not part of any learning response. Public content ids (lesson revision,
 * competency) are not private.
 */
import { z } from "zod";
import { isLearningDay } from "./learning-dates";

const businessDay = z.string().refine(isLearningDay, { message: "invalid_date" });
const level = z.enum(["PS", "GS"]);
const plannedLesson = z.strictObject({ level, date: businessDay });

export const startSessionBody = z.strictObject({ plannedLesson, actualDate: businessDay });
export type StartSessionBody = z.infer<typeof startSessionBody>;

export const LEARNING_EVENT_KINDS = ["activity_done", "activity_skipped", "session_paused"] as const;
export const recordEventBody = z.strictObject({
  kind: z.enum(LEARNING_EVENT_KINDS),
  activityIndex: z.number().int().min(1).max(4).optional(),
  actualDate: businessDay,
  /** Catch-up replacement block (activity_done only): the earlier lesson's activity actually done. */
  catchUp: z.strictObject({ plannedLesson, activityIndex: z.number().int().min(1).max(4) }).optional(),
});
export type RecordEventBody = z.infer<typeof recordEventBody>;

export const resumeSessionBody = z.strictObject({ actualDate: businessDay });
export type ResumeSessionBody = z.infer<typeof resumeSessionBody>;

export const completeSessionBody = z.strictObject({
  actualDate: businessDay,
  selfReportedMinutes: z.number({ message: "minutes_range" }).int({ message: "minutes_range" }).min(1, { message: "minutes_range" }).max(180, { message: "minutes_range" }).nullable(),
  expectedVersion: z.number().int().min(1),
});
export type CompleteSessionBody = z.infer<typeof completeSessionBody>;

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export type CalendarFacet = "eligible" | "excluded_weekend" | "excluded_legal_holiday";
/** In Phase 3C only not_authored and (fixtures, disposable databases) available occur. */
export type AvailabilityFacet = "not_authored" | "available";
export type ContentOrigin = "canonical" | "fictional_fixture";
export type SessionStatus = "in_progress" | "paused" | "completed" | "ended_partial";

export type LessonRef = { level: "PS" | "GS"; date: string };

export type TodayView = {
  childId: string;
  enrollmentId: string | null;
  date: string;
  timeZone: "Africa/Kinshasa";
  calendar: CalendarFacet | null;
  plannedLesson: (LessonRef & { availability: AvailabilityFacet; contentOrigin: ContentOrigin | null; title: string | null }) | null;
  binding: { sessionId: string; status: SessionStatus } | null;
  canRecord: boolean;
  startable: boolean;
  /** Why a start is not offered (stable code; the UI words it in French). */
  reason: "content_not_available" | "day_already_bound" | "read_only" | "child_archived" | "not_a_lesson_day" | "no_open_enrollment" | null;
  /** Earlier available lessons of the window (LATE_START §2 rule 4b), oldest first; a suggestion, never a debt. */
  catchUp: (LessonRef & { contentOrigin: ContentOrigin; title: string })[];
  openSessions: { sessionId: string; plannedDate: string; status: SessionStatus }[];
};

export type CalendarDayView = {
  date: string;
  calendar: CalendarFacet;
  /** Phase 3C.4, from the imported calendar: the RDC legal holiday rule ("12-25") of that day, also on a weekend; the school break name (Teka continues on its eligible days). */
  legalHoliday: string | null;
  schoolBreak: string | null;
  availability: AvailabilityFacet | null;
  contentOrigin: ContentOrigin | null;
  binding: { sessionId: string; status: SessionStatus; startDay: boolean } | null;
  /**
   * Phase 3E: present (true) only when the day's available lesson is canonical-shaped REHEARSAL
   * content (data-derived from its stored « [ESSAI SYNTHÉTIQUE] » title); absent otherwise, so every
   * earlier answer is unchanged.
   */
  rehearsal?: true;
};
export type CalendarView = { childId: string; level: "PS" | "GS" | null; month: string; timeZone: "Africa/Kinshasa"; days: CalendarDayView[] };

/**
 * Phase 3D.3: one illustration of ONE lesson revision, with the immutable descriptor bound to THAT
 * lesson's own package revision (editorial_revision_asset), never a global or latest descriptor of
 * the same bytes: a later revision may carry the same image with corrected alt text or
 * provenance, and a pinned lesson keeps its own. Parent screens use `altFr` only (no creator
 * caption); the provenance travels with the data for truthful metadata.
 */
export type LessonIllustration = {
  mediaSha256: string;
  /** null = the lesson as a whole; otherwise the activity it illustrates. */
  activityIndex: number | null;
  descriptorSha256: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  altFr: string;
  provenanceKind: "codex_generated" | "licensed";
  provenanceReference: string;
  licence: string | null;
  width: number;
  height: number;
};

export type LessonView = {
  lessonRevisionId: string;
  level: "PS" | "GS";
  date: string;
  contentSha256: string;
  contentOrigin: ContentOrigin;
  /** Data-derived provenance notice for the future UI banner (fixtures only). */
  fixtureNotice: string | null;
  content: unknown;
  /** Phase 3D.3: this revision's illustrations and their revision-bound descriptors ([] = none). */
  illustrations: LessonIllustration[];
};

export type SessionStarted = {
  sessionId: string;
  childId: string;
  status: SessionStatus;
  version: number;
  plannedLesson: LessonRef;
  startedOn: string;
  usedInsteadOf: string | null;
  contentOrigin: ContentOrigin;
};

export type EventRecorded = {
  eventId: string;
  sessionId: string;
  kind: (typeof LEARNING_EVENT_KINDS)[number];
  actualDate: string;
  ingestedAt: string;
  sessionStatus: SessionStatus;
  version: number;
  replayed?: true;
};

export type SessionResumed = { sessionId: string; status: SessionStatus; version: number; boundDates: string[] };
export type SessionClosed = { sessionId: string; status: "completed" | "ended_partial"; version: number; closedOn: string; observationsCreated: 0 };

export type SessionSummary = {
  sessionId: string;
  enrollmentId: string;
  level: "PS" | "GS";
  plannedDate: string;
  startedOn: string;
  usedInsteadOf: string | null;
  status: SessionStatus;
  version: number;
  contentOrigin: ContentOrigin;
  actualDates: string[];
  done: number[];
  skipped: number[];
  closedOn: string | null;
  selfReportedMinutes: number | null;
  /** Phase 3C.4: the PINNED revision (its id, title and slot count), never the current publication. */
  activityCount: number;
  lessonTitle: string | null;
  lessonRevisionId: string;
  ingestedFrom: string | null;
  ingestedTo: string | null;
};
/** Phase 3C.4 (R68): keyset pages, newest start first; `nextCursor` opaque and private, `totalRecords` over all pages. */
export type SessionList = { childId: string; sessions: SessionSummary[]; nextCursor: string | null; totalRecords: number };
export const SESSION_PAGE_MAX = 50;

export type SessionEventView = {
  eventId: string;
  kind: "session_started" | "activity_done" | "activity_skipped" | "session_paused" | "session_resumed" | "session_closed";
  activityIndex: number | null;
  actualDate: string;
  ingestedAt: string;
  catchUp: { lessonRevisionId: string; plannedLesson: LessonRef; activityIndex: number } | null;
};
export type SessionDetail = SessionSummary & {
  childId: string;
  /** The PINNED revision of this session (never rewritten by a newer revision). */
  lesson: LessonView;
  events: SessionEventView[];
  /** Phase 3C.4: the PINNED source revisions of this session's catch-up blocks (by the event's stored id, never the current publication). */
  catchUpSources: LessonView[];
};
