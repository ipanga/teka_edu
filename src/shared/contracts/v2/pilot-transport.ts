/**
 * TEKA-V2-P03 family pilot TRANSPORT: the wire shape between the family pilot page
 * (src/app/app/pilote/**, src/components/v2/pilot-family/**) and the pilot API
 * (/api/v2/pilot/children/{childId}, written in a separate backend session), plus the
 * browser client. See docs/v2-phase03/PAGES.md.
 *
 * Pure and isomorphic: Zod schemas, path builders and a fetch-injected client. No server
 * module, no database, no storage (nothing goes to localStorage, IndexedDB or caches).
 *
 * Rules the client enforces whatever the server sends:
 * - the response is PARSED (unknown keys are dropped, never rendered), so an extra field the
 *   server might add (an adult, a household, another child) never reaches the UI;
 * - a media src must be exactly /api/v2/pilot/media/<sha256>?child=<uuid> naming the transport's
 *   child; any other entry is dropped (the player falls back to the French text);
 * - the enrollment calendar is the configured fixture calendar only (profile id + academic
 *   year below); an offer naming anything else is refused on the client;
 * - writes are never re-sent automatically: an unknown outcome is "unavailable" and the
 *   player offers to resend the SAME request (idempotent on the server).
 *
 * The run snapshot / transition shapes mirror src/components/v2/pilot/types.ts (the player's
 * persistence seam); tests/unit/v2-pilot-transport.test.ts pins the correspondence.
 */
import { z } from "zod";
import { academicYearId, isoCivilDate, recordVersion } from "./common";
import { pilotAnswer, pilotKey, pilotLesson, PILOT_MAX_ACTIVITIES, PILOT_RESULTS } from "./pilot";

/* ------------------------------------------------------------------ fixture constants */

export const PILOT_TRANSPORT_VERSION = 1 as const;

/** The fixed pilot day (local fixture; the UI says so). Plans are always derived by the server for it. */
export const PILOT_FIXTURE_DAY = "2026-09-03";

/** The only calendar the pilot enrollment may name (content/v2/foundations/calendar-drc-2026-2027.json). */
export const PILOT_FIXTURE_CALENDAR_PROFILE_ID = "drc-preschool-2026-2027";
export const PILOT_FIXTURE_ACADEMIC_YEAR = "2026-2027";

/** Pilot grades (the V2 sidecar may hold MS; V1 only knows PS / GS). */
export const PILOT_GRADES = ["PS", "MS", "GS"] as const;
export type PilotGrade = (typeof PILOT_GRADES)[number];

/** At most three pilot choices for one child and one day. */
export const PILOT_MAX_PLANS = 3;

/* ------------------------------------------------------------------ paths */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opaque server id of one immutable lesson version offered to the child (uuid or stable slug). */
const LESSON_VERSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/;
export const lessonVersionId = z.string().max(96).regex(LESSON_VERSION_ID_RE, { message: "invalid_lesson_version_id" });

export function isLessonVersionId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 96 && LESSON_VERSION_ID_RE.test(value);
}

export function isChildId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** GET (view, optional session) and POST (actions) of one child's pilot. */
export function pilotChildPath(childId: string, lesson?: string | null): string {
  if (!isChildId(childId)) throw new RangeError("pilotChildPath requires a child uuid");
  const base = `/api/v2/pilot/children/${childId.toLowerCase()}`;
  if (lesson === undefined || lesson === null) return base;
  if (!isLessonVersionId(lesson)) throw new RangeError("pilotChildPath requires a lesson version id");
  return `${base}?lessonVersionId=${encodeURIComponent(lesson)}`;
}

/** The existing Phase 02 owner enrollment route (POST only). */
export function pilotEnrollmentPath(childId: string): string {
  if (!isChildId(childId)) throw new RangeError("pilotEnrollmentPath requires a child uuid");
  return `/api/v2/foundation/children/${childId.toLowerCase()}/enrollment`;
}

/* ------------------------------------------------------------------ media */

/** Same-origin route of served pilot media (mirrors PILOT_MEDIA_ROUTE / PILOT_MEDIA_CHILD_PARAM of src/server/v2/pilot/media.ts). */
export const PILOT_MEDIA_PATH_PREFIX = "/api/v2/pilot/media/";
export const PILOT_MEDIA_PATH_CHILD_PARAM = "child";

/**
 * The ONLY media src the client accepts, byte for byte the shape pilotMediaSrc emits:
 *   /api/v2/pilot/media/<64 lower-case hex>?child=<lower-case uuid>
 * Anchored, so anything else is refused: schemes, "//", backslashes, dot segments, percent-encoding (encoded
 * controls, encoded separators), other routes, other or repeated query parameters, "&", empty values, fragments,
 * upper-case variants and trailing characters (JS "$" without the m flag never matches before a newline).
 */
const PILOT_MEDIA_PATH_RE = /^\/api\/v2\/pilot\/media\/([0-9a-f]{64})\?child=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
/** Exact length of a valid src: prefix + 64 + "?child=" + 36. */
const PILOT_MEDIA_PATH_LENGTH = PILOT_MEDIA_PATH_PREFIX.length + 64 + 1 + PILOT_MEDIA_PATH_CHILD_PARAM.length + 1 + 36;

/**
 * The src if it is exactly the authorised pilot media URL (and, when `childId` is given, names that child), or
 * null. CSP img-src / media-src 'self'. No static or other same-origin path is accepted: no caller needs one.
 */
export function pilotMediaPath(value: unknown, childId?: string): string | null {
  if (typeof value !== "string" || value.length !== PILOT_MEDIA_PATH_LENGTH) return null;
  const m = PILOT_MEDIA_PATH_RE.exec(value);
  if (!m) return null;
  if (childId !== undefined && (!isChildId(childId) || m[2] !== childId.toLowerCase())) return null;
  return value;
}

const illustrationAsset = z.object({
  src: z.string(),
  altFr: z.string().min(1).max(250),
  widthPx: z.number().int().min(1).max(4096),
  heightPx: z.number().int().min(1).max(4096),
});
const audioAsset = z.object({ src: z.string(), transcriptFr: z.string().min(1).max(2000) });
const MEDIA_KEY_RE = /^MED2-[A-Z0-9]+(?:-[A-Z0-9]+)*@[1-9][0-9]{0,6}$/;

/** Keeps only well-formed entries keyed "MED2-…@<version>" whose src is the pilot media URL; drops the rest (never fails the response). */
function keepMedia<T extends { src: string }>(raw: Record<string, unknown>, parse: (v: unknown) => T | null, childId?: string): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!MEDIA_KEY_RE.test(key)) continue;
    const entry = parse(value);
    if (!entry) continue;
    const src = pilotMediaPath(entry.src, childId);
    if (src === null) continue;
    out[key] = { ...entry, src };
  }
  return out;
}

/** The same media with every entry that does not name `childId` dropped (the client shows one child only). */
export function pilotMediaForChild(media: PilotMediaWire, childId: string): PilotMediaWire {
  return {
    illustrations: keepMedia(media.illustrations, (v) => v as PilotMediaWire["illustrations"][string], childId),
    audio: keepMedia(media.audio, (v) => v as PilotMediaWire["audio"][string], childId),
  };
}

function sessionForChild(session: PilotSessionWire, childId: string): PilotSessionWire {
  return { ...session, media: pilotMediaForChild(session.media, childId) };
}

const rawMap = z.record(z.string(), z.unknown()).catch({});

export const pilotMediaWire = z.object({
  illustrations: rawMap.transform((raw) => keepMedia(raw, (v) => illustrationAsset.safeParse(v).data ?? null)),
  audio: rawMap.transform((raw) => keepMedia(raw, (v) => audioAsset.safeParse(v).data ?? null)),
});
export type PilotMediaWire = z.output<typeof pilotMediaWire>;

/* ------------------------------------------------------------------ run snapshot / transitions */

export const PILOT_STAGES = ["intro", "practice", "solved", "complete"] as const;
export const PILOT_TRANSITION_TYPES = ["start", "answer", "advance", "skip"] as const;
/** TEKA-V2-P07D: the only reason to pass an activity without an answer (not assessed). */
export const PILOT_SKIP_REASONS = ["audio_unavailable"] as const;

/** Opaque server key of one run (the snapshot key; the server's attempt id). */
export const pilotRunKey = z.string().min(1).max(128);

export const pilotRunSnapshotWire = z.object({
  key: pilotRunKey,
  lessonId: z.string().min(1).max(96),
  lessonVersion: recordVersion,
  revision: z.number().int().min(1),
  sequence: z.number().int().min(0),
  activityIndex: z.number().int().min(0).max(PILOT_MAX_ACTIVITIES),
  stage: z.enum(PILOT_STAGES),
  lastResult: z.enum(PILOT_RESULTS).nullable(),
  transition: z.enum(PILOT_TRANSITION_TYPES).nullable(),
  /** TEKA-V2-P07D: activities of this run passed without a result (audio unavailable). Absent: none. */
  notAssessed: z.array(pilotKey).max(PILOT_MAX_ACTIVITIES).readonly().optional(),
});
export type PilotRunSnapshotWire = z.output<typeof pilotRunSnapshotWire>;

export const pilotTransitionWire = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start"), activityKey: pilotKey }),
  z.strictObject({ type: z.literal("answer"), activityKey: pilotKey, answer: pilotAnswer }),
  z.strictObject({ type: z.literal("advance"), activityKey: pilotKey }),
  z.strictObject({ type: z.literal("skip"), activityKey: pilotKey, reason: z.enum(PILOT_SKIP_REASONS) }),
]);

export const pilotTransitionRequestWire = z.strictObject({
  key: z.string().min(1).max(128),
  revision: z.number().int().min(1),
  sequence: z.number().int().min(1),
  transition: pilotTransitionWire,
});
export type PilotTransitionRequestWire = z.output<typeof pilotTransitionRequestWire>;

/** Answer of a transition action. A stale request is a 200 "conflict" with the current snapshot, never a 409. */
export const pilotTransitionOutcomeWire = z.object({
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("applied"), snapshot: pilotRunSnapshotWire }),
    z.object({ status: z.literal("conflict"), snapshot: pilotRunSnapshotWire }),
  ]),
});

/* ------------------------------------------------------------------ POST actions */

/**
 * POST /api/v2/pilot/children/{childId} (strict JSON):
 * - { type: "open", lessonVersionId }                              start the run, or reopen the current one (resume);
 * - { type: "open", lessonVersionId, replay: true, replayFromKey } a fresh run after the COMPLETED run named by
 *   replayFromKey (the key of the plan's `run` or of the completed session snapshot the client shows). The
 *   intent is idempotent per predecessor: every resend (concurrent, delayed, even after the new run finished)
 *   answers the ONE successor of that run; a second new run needs the successor's own key;
 * - { type: "transition", request }                                one player transition (PilotTransitionRequest).
 * `replay: true` and `replayFromKey` come together or not at all (422 replay_from_key_required).
 */
export const pilotAction = z.discriminatedUnion("type", [
  z
    .strictObject({ type: z.literal("open"), lessonVersionId, replay: z.literal(true).optional(), replayFromKey: pilotRunKey.optional() })
    .refine((a) => (a.replay === true) === (a.replayFromKey !== undefined), { path: ["replayFromKey"], message: "replay_from_key_required" }),
  z.strictObject({ type: z.literal("transition"), request: pilotTransitionRequestWire }),
]);
export type PilotAction = z.output<typeof pilotAction>;

/* ------------------------------------------------------------------ GET view */

/** Where the child is placed for the pilot (server-decided; the UI never infers it). */
export const PILOT_PLACEMENT_SOURCES = [
  /** An open V2 sidecar enrollment (teka_v2.child_grade_enrollment): PS, MS or GS. */
  "v2_enrollment",
  /** No sidecar: the open V1 PS / GS level, mapped by the explicit fixture setup. */
  "v1_level_mapping",
  /** Neither: the owner may place the child (PS / MS / GS) with the fixture calendar. */
  "none",
  /** The child's calendar or catalog is not usable for the pilot now. */
  "unavailable",
] as const;
export type PilotPlacementSource = (typeof PILOT_PLACEMENT_SOURCES)[number];

const pilotGrade = z.enum(PILOT_GRADES);

export const pilotPlacementWire = z.object({
  source: z.enum(PILOT_PLACEMENT_SOURCES),
  gradeCode: pilotGrade.nullable(),
  academicYearId: academicYearId.nullable(),
  calendar: z.object({ profileId: z.string().min(1).max(96), versionNo: recordVersion }).nullable(),
  /** The open V2 enrollment id (replaceEnrollmentId of a change); null unless source is v2_enrollment AND the actor may enroll. */
  enrollmentId: z.string().regex(UUID_RE).nullable(),
});
export type PilotPlacementWire = z.output<typeof pilotPlacementWire>;

/** What the owner may submit to the Phase 02 enrollment route: the configured fixture calendar only. */
export const pilotEnrollmentOfferWire = z.object({
  academicYear: academicYearId,
  calendar: z.object({ profileId: z.string().min(1).max(96), versionNo: recordVersion }),
  gradeCodes: z.array(pilotGrade).min(1).max(PILOT_GRADES.length),
});
export type PilotEnrollmentOfferWire = z.output<typeof pilotEnrollmentOfferWire>;

/**
 * TEKA-V2-P07D (review MAJOR-1): activities of a run passed without a result (audio unavailable); `unassessed`: the
 * run reached the end with NO judged activity answered, so the parent never sees it as « Terminée ». Absent: none.
 */
const pilotAssessmentFields = {
  notAssessed: z.number().int().min(1).max(PILOT_MAX_ACTIVITIES).optional(),
  /** TEKA-V2-P07D.1: with notAssessed, the judged activities that were answered (reported separately). */
  assessed: z.number().int().min(0).max(PILOT_MAX_ACTIVITIES).optional(),
  unassessed: z.literal(true).optional(),
};

/** Run summary of one plan for the child (no score, no timing, no adult). `key`: the run's key (replayFromKey of a replay). */
export const pilotRunSummaryWire = z.object({
  key: pilotRunKey,
  stage: z.enum(PILOT_STAGES),
  activityIndex: z.number().int().min(0).max(PILOT_MAX_ACTIVITIES),
  ...pilotAssessmentFields,
});

export const pilotPlanWire = z.object({
  lessonVersionId,
  slot: z.number().int().min(1).max(PILOT_MAX_PLANS),
  gradeCode: pilotGrade,
  date: isoCivilDate,
  titleFr: z.string().min(1).max(120),
  summaryFr: z.string().min(1).max(400),
  activityCount: z.number().int().min(1).max(PILOT_MAX_ACTIVITIES),
  /**
   * The date is an eligible day INSIDE a preschool vacation (calendar policy "recommend": calendar.ts duringVacation).
   * Such a lesson is an optional activity: never mandatory, never late, nothing to catch up. Absent: false.
   */
  duringVacation: z.boolean().default(false),
  /** The current (latest) run of this lesson version for this child, or null if never opened. */
  run: pilotRunSummaryWire.nullable(),
});
export type PilotPlanWire = z.output<typeof pilotPlanWire>;

/** One earlier or current run of the session's lesson (newest first). Dates only, never an adult. */
export const pilotHistoryEntryWire = z.object({
  startedAt: z.string().min(1).max(40),
  completedAt: z.string().min(1).max(40).nullable(),
  stage: z.enum(PILOT_STAGES),
  activityIndex: z.number().int().min(0).max(PILOT_MAX_ACTIVITIES),
  replay: z.boolean(),
  ...pilotAssessmentFields,
});
export type PilotHistoryEntryWire = z.output<typeof pilotHistoryEntryWire>;

export const pilotPlayerLessonWire = z.object({ lessonId: z.string().min(1).max(96), version: recordVersion, content: pilotLesson });

/** One lesson as the player needs it, plus its run (null: never opened; GET only) and history. */
export const pilotSessionWire = z
  .object({
    lessonVersionId,
    lesson: pilotPlayerLessonWire,
    media: pilotMediaWire,
    snapshot: pilotRunSnapshotWire.nullable(),
    history: z.array(pilotHistoryEntryWire).max(50),
  })
  .refine((s) => s.snapshot === null || (s.snapshot.lessonId === s.lesson.lessonId && s.snapshot.lessonVersion === s.lesson.version), {
    message: "snapshot_lesson_mismatch",
  });
export type PilotSessionWire = z.output<typeof pilotSessionWire>;

/**
 * GET /api/v2/pilot/children/{childId}[?lessonVersionId=…]
 * `session` is present only when the query names one of `plans` (a pure read: nothing is created).
 */
export const pilotChildViewWire = z
  .object({
    pilot: z.literal("v2_pilot_child"),
    pilotVersion: z.literal(PILOT_TRANSPORT_VERSION),
    childId: z.string().regex(UUID_RE),
    /** False: the pilot is switched off in the database (toggles, catalog). Nothing else is meaningful then. */
    enabled: z.boolean(),
    /**
     * "calendar": the household's real DRC civil day (invited households); "fixture": the packaged test day; "programme"
     * (TEKA-V2-P09A, migration 0032): the lesson date of the household's pilot day N of M in the pilot programme window.
     */
    date: z.object({
      day: isoCivilDate,
      source: z.enum(["fixture", "calendar", "programme"]),
      programme: z
        .object({
          pilotDay: z.number().int().min(1).max(366),
          pilotDays: z.number().int().min(1).max(366),
          firstLessonDate: isoCivilDate,
          lastLessonDate: isoCivilDate,
        })
        .optional(),
    }),
    /** canWrite: may open runs and send transitions (owner, record grant). canEnroll: may place the child (owner only). */
    access: z.object({ canWrite: z.boolean(), canEnroll: z.boolean() }),
    placement: pilotPlacementWire,
    enrollmentOffer: pilotEnrollmentOfferWire.nullable(),
    plans: z.array(pilotPlanWire).max(PILOT_MAX_PLANS),
    session: pilotSessionWire.nullable(),
    /**
     * TEKA-V2-P10B (owner decision 2026-12-12, empty day): when the day has no plan, the most recent EARLIER lesson of the
     * child's route that the library lists (visible, published, approved, valid), offered as a revision. It is played in
     * the library only, which records nothing; it never becomes a plan and is never counted as done. Absent / null: none.
     */
    revision: z.object({ lessonVersionId, date: isoCivilDate, titleFr: z.string().min(1).max(120) }).nullable().optional(),
  })
  .refine((v) => !v.access.canEnroll || v.access.canWrite, { message: "enroll_without_write" })
  .refine((v) => !v.revision || (v.enabled && v.plans.length === 0 && v.revision.date < v.date.day), { message: "revision_with_plans" });
export type PilotChildViewWire = z.output<typeof pilotChildViewWire>;

export const pilotOpenResultWire = z.object({ session: pilotSessionWire.refine((s) => s.snapshot !== null, { message: "open_without_snapshot" }) });

/* ------------------------------------------------------------------ enrollment (Phase 02 route) */

export type PilotEnrollmentBody = {
  gradeCode: PilotGrade;
  academicYear: string;
  calendar: { profileId: string; versionNo: number };
  startDate: null;
  replaceEnrollmentId?: string;
};

/**
 * The body of the existing owner enrollment route, built ONLY from the server's offer and only if
 * that offer names the configured fixture calendar and year. null: refused (nothing is sent).
 */
export function pilotEnrollmentBody(offer: PilotEnrollmentOfferWire | null, placement: PilotPlacementWire, grade: PilotGrade): PilotEnrollmentBody | null {
  if (!offer) return null;
  if (offer.calendar.profileId !== PILOT_FIXTURE_CALENDAR_PROFILE_ID || offer.academicYear !== PILOT_FIXTURE_ACADEMIC_YEAR) return null;
  if (!offer.gradeCodes.includes(grade)) return null;
  if (placement.source === "v2_enrollment" && placement.gradeCode === grade) return null; // same level: nothing to change
  const body: PilotEnrollmentBody = {
    gradeCode: grade,
    academicYear: offer.academicYear,
    calendar: { profileId: offer.calendar.profileId, versionNo: offer.calendar.versionNo },
    startDate: null,
  };
  if (placement.source === "v2_enrollment") {
    if (placement.enrollmentId === null) return null; // cannot replace what we cannot name
    body.replaceEnrollmentId = placement.enrollmentId;
  }
  return body;
}

export const pilotEnrollmentResultWire = z.object({
  enrollment: z.literal("v2_child_enrollment"),
  outcome: z.enum(["created", "replaced", "unchanged"]),
});

/* ------------------------------------------------------------------ refusals */

/**
 * What the UI needs to know about a refused or failed call. Never the server's text.
 * - signed_out (401), forbidden (403), not_found (404: unknown / hidden child, or the pilot off),
 * - archived (409 child_archived), conflict (other 409), invalid (400 / 415 / 422),
 * - busy (429), unavailable (network, 5xx, unreadable or unexpected answer: the outcome is unknown).
 */
export type PilotRefusalKind = "signed_out" | "forbidden" | "not_found" | "archived" | "conflict" | "invalid" | "busy" | "unavailable";
export type PilotRefusal = { kind: PilotRefusalKind; status: number; code: string | null; fields: string[] };

export type PilotCall<T> = { ok: true; status: number; data: T } | { ok: false; refusal: PilotRefusal };

function refusalOf(status: number, body: unknown): PilotRefusal {
  const obj = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const code = obj && typeof obj.code === "string" && /^[a-z_]{1,64}$/.test(obj.code) ? obj.code : null;
  const errors: unknown = obj?.errors;
  const fields = Array.isArray(errors)
    ? (errors as unknown[])
        .map((e) => (typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : null))
        .filter((c): c is string => c !== null && /^[a-z0-9_]{1,64}$/.test(c))
        .slice(0, 10)
    : [];
  const kind: PilotRefusalKind =
    status === 401
      ? "signed_out"
      : status === 403
        ? "forbidden"
        : status === 404
          ? "not_found"
          : status === 409
            ? code === "child_archived"
              ? "archived"
              : "conflict"
            : status === 400 || status === 415 || status === 422
              ? "invalid"
              : status === 429
                ? "busy"
                : "unavailable";
  // An error status without a readable problem is not a server decision: the outcome is unknown.
  if (code === null && kind !== "unavailable") return { kind: "unavailable", status, code: null, fields: [] };
  return { kind, status, code, fields };
}

/* ------------------------------------------------------------------ client */

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

async function call<T>(fetchImpl: FetchLike, method: "GET" | "POST", path: string, shape: z.ZodType<T>, body?: unknown): Promise<PilotCall<T>> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: method === "POST" ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    return { ok: false, refusal: { kind: "unavailable", status: 0, code: null, fields: [] } };
  }
  let data: unknown = null;
  try {
    const text = await res.text();
    data = text === "" ? null : (JSON.parse(text) as unknown);
  } catch {
    // Unreadable or non-JSON body: `data` keeps its initial null (it is only assigned after a successful parse).
  }
  if (!res.ok) return { ok: false, refusal: refusalOf(res.status, data) };
  const parsed = shape.safeParse(data);
  if (!parsed.success) return { ok: false, refusal: { kind: "unavailable", status: res.status, code: null, fields: [] } };
  return { ok: true, status: res.status, data: parsed.data };
}

/** The player's transition outcome (mirrors PilotTransitionOutcome of the player types). */
export type PilotTransitionOutcomeWire =
  | { status: "applied"; snapshot: PilotRunSnapshotWire }
  | { status: "conflict"; snapshot: PilotRunSnapshotWire }
  | { status: "unavailable" };

export interface PilotTransport {
  /** The child's pilot view; with a lesson version id, also its session (read-only; nothing is created). */
  load(lesson?: string | null): Promise<PilotCall<PilotChildViewWire>>;
  /**
   * Start or reopen (resume) the run of a lesson version. With `replayFromKey` (the key of a COMPLETED run of
   * that lesson version): the one fresh run after it (201 when created, 200 for every resend of the same intent).
   */
  open(lesson: string, replayFromKey?: string | null): Promise<PilotCall<PilotSessionWire>>;
  /**
   * One player transition. Network / server / unreadable answers and 429 are "unavailable" (the player
   * offers to resend the same request). A decided refusal (401, 403, 404, 409 archived, 422) is reported to
   * `onRefused` and is "unavailable" for the player, which the page then replaces.
   */
  transition(request: PilotTransitionRequestWire): Promise<PilotTransitionOutcomeWire>;
  /** The owner's placement through the existing Phase 02 enrollment route (fixture calendar only). */
  enroll(body: PilotEnrollmentBody): Promise<PilotCall<z.output<typeof pilotEnrollmentResultWire>>>;
}

export function createPilotTransport(opts: { childId: string; fetch?: FetchLike; onRefused?: (r: PilotRefusal) => void }): PilotTransport {
  if (!isChildId(opts.childId)) throw new RangeError("createPilotTransport requires a child uuid");
  const childId = opts.childId.toLowerCase();
  const fetchImpl: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const viewShape = pilotChildViewWire.refine((v) => v.childId.toLowerCase() === childId, { message: "other_child" });

  return {
    async load(lesson) {
      const path = pilotChildPath(childId, lesson !== undefined && lesson !== null && isLessonVersionId(lesson) ? lesson : null);
      const r = await call(fetchImpl, "GET", path, viewShape);
      if (!r.ok) return r;
      if (r.data.session === null) return r;
      if (lesson && r.data.session.lessonVersionId !== lesson) return { ok: true, status: r.status, data: { ...r.data, session: null } };
      return { ok: true, status: r.status, data: { ...r.data, session: sessionForChild(r.data.session, childId) } };
    },
    async open(lesson, replayFromKey = null) {
      if (!isLessonVersionId(lesson)) return { ok: false, refusal: { kind: "invalid", status: 0, code: null, fields: ["invalid_lesson_version_id"] } };
      if (replayFromKey !== null && !pilotRunKey.safeParse(replayFromKey).success) {
        return { ok: false, refusal: { kind: "invalid", status: 0, code: null, fields: ["invalid_replay_from_key"] } };
      }
      const action: PilotAction =
        replayFromKey !== null ? { type: "open", lessonVersionId: lesson, replay: true, replayFromKey } : { type: "open", lessonVersionId: lesson };
      const r = await call(fetchImpl, "POST", pilotChildPath(childId), pilotOpenResultWire, action);
      if (!r.ok) return r;
      if (r.data.session.lessonVersionId !== lesson) return { ok: false, refusal: { kind: "unavailable", status: r.status, code: null, fields: [] } };
      // A replay answers the successor run, never the completed predecessor it was asked from.
      if (replayFromKey !== null && r.data.session.snapshot?.key === replayFromKey) return { ok: false, refusal: { kind: "unavailable", status: r.status, code: null, fields: [] } };
      return { ok: true, status: r.status, data: sessionForChild(r.data.session, childId) };
    },
    async transition(request) {
      const checked = pilotTransitionRequestWire.safeParse(request);
      if (!checked.success) return { status: "unavailable" };
      const action: PilotAction = { type: "transition", request: checked.data };
      const r = await call(fetchImpl, "POST", pilotChildPath(childId), pilotTransitionOutcomeWire, action);
      if (r.ok) {
        // The server answers for THIS run only.
        if (r.data.outcome.snapshot.key !== request.key) return { status: "unavailable" };
        return r.data.outcome;
      }
      if (r.refusal.kind !== "unavailable" && r.refusal.kind !== "busy") opts.onRefused?.(r.refusal);
      return { status: "unavailable" };
    },
    async enroll(body) {
      if (body.calendar.profileId !== PILOT_FIXTURE_CALENDAR_PROFILE_ID || body.academicYear !== PILOT_FIXTURE_ACADEMIC_YEAR) {
        return { ok: false, refusal: { kind: "invalid", status: 0, code: null, fields: ["calendar_not_fixture"] } };
      }
      return call(fetchImpl, "POST", pilotEnrollmentPath(childId), pilotEnrollmentResultWire, body);
    },
  };
}

/* ------------------------------------------------------------------ small helpers for the UI */

/** The "?lecon=" query value of the routed page, if it is a lesson version id (else null). */
export function lessonParam(value: string | string[] | undefined): string | null {
  return typeof value === "string" && isLessonVersionId(value) ? value : null;
}
