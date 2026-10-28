/**
 * Phase 3C.4 per-child statistics C1-C14 (docs/design/INDIVIDUAL_PROGRESS_AND_STATISTICS.md
 * §3-§4, accepted). Response shape of GET /api/v1/children/{cid}/stats?from&to&month&domain.
 *
 * - Counts and lists only: no percentage, mastery, score, grade, streak, rank, comparison or
 *   household/global aggregate exists in this contract.
 * - `sessions` (C1-C6) are WHOLE-SESSION figures: the domain filter never applies to them
 *   (a session is not "of" a domain); `sessions.domainApplies` is always false so the UI
 *   labels them that way.
 * - `competencies` (C7-C9) and `observations` / `observationRecords` (C10-C14) are narrowed by
 *   the domain when one is selected.
 * - An unknown value is null (« — / Non observé »), never 0 or « Démontré ».
 *
 * Privacy (R10): private ids are carried by NAMED fields (`childId`, `sessionId`,
 * `observationId`), registered by scripts/e2e/redaction.ts privateJsonValues. Competency,
 * curriculum and lesson revision ids are public curriculum identifiers.
 */
import type { COMPREHENSION_VALUES, CONCEPT_VALUES, HELP_VALUES, PRODUCTION_VALUES } from "./observation";

/** The approved competency domains (docs/pedagogy/competencies.json `domains`). */
export const STAT_DOMAINS = ["LNG", "MTH", "PHY", "ART", "TSP", "VIV", "EVR"] as const;
export type StatDomain = (typeof STAT_DOMAINS)[number];

/** French domain labels, verbatim from the accepted source (tests/unit/statistics.test.ts compares them). */
export const DOMAIN_LABEL_FR: Record<StatDomain, string> = {
  LNG: "Le développement et la structuration du langage oral et écrit",
  MTH: "L'acquisition des premiers outils mathématiques",
  PHY: "Agir, s'exprimer, comprendre à travers les activités physiques",
  ART: "Agir, s'exprimer, comprendre à travers les activités artistiques",
  TSP: "Se repérer dans le temps et l'espace",
  VIV: "Découvrir le monde du vivant, de la matière et des objets",
  EVR: "Éducation à la vie affective et relationnelle à l'école maternelle",
};

export function isStatDomain(v: string): v is StatDomain {
  return (STAT_DOMAINS as readonly string[]).includes(v);
}

export type StatsPeriod = {
  /** Inclusive local-date bounds; null = open. `month` is set when the period was given as a calendar month. */
  from: string | null;
  to: string | null;
  month: string | null;
  /** C10-C13 are read as of this day: `to`, else today (Africa/Kinshasa). */
  asOf: string;
  domain: StatDomain | null;
};

export type CompetencyRef = {
  competencyId: string;
  curriculumRevisionId: string;
  level: "PS" | "GS";
  domain: string;
  /** The approved label (competency.objective_fr). */
  objectiveFr: string;
};

/** One exposure: a DONE activity slot whose PINNED lesson revision activity serves the competency (a catch-up block: its source revision and activity). */
export type Exposure = {
  date: string;
  sessionId: string;
  activityIndex: number;
  lessonRevisionId: string;
  lessonActivityIndex: number;
  lessonDate: string;
  catchUp: boolean;
};

export type MonthRow = {
  month: string;
  /** The current month (not finished) or a month cut by the selected bounds. */
  partial: boolean;
  learningDays: number;
  activitiesDone: number;
  completedSessions: number;
  openSessions: number;
  endedPartialSessions: number;
};

export type DimensionLatest<V extends string> = {
  value: V;
  observedOn: string;
  recordedAt: string;
  observationId: string;
  /** Effective observations of this competency (as of `asOf`) where this dimension was observed. */
  observedCount: number;
} | null;

export type CompetencyObservations = CompetencyRef & {
  /** Effective observations of this competency as of `asOf` (all dimensions). */
  effectiveCount: number;
  concept: DimensionLatest<Exclude<(typeof CONCEPT_VALUES)[number], "not_observed">>;
  comprehension: DimensionLatest<Exclude<(typeof COMPREHENSION_VALUES)[number], "not_observed">>;
  production: DimensionLatest<Exclude<(typeof PRODUCTION_VALUES)[number], "not_observed">>;
};

export type ChildStats = {
  childId: string;
  today: string;
  timeZone: "Africa/Kinshasa";
  period: StatsPeriod;
  sessions: {
    domainApplies: false;
    /** C1: distinct actual local dates with at least one activity_done. */
    learningDays: { count: number; dates: string[] };
    /** C2: sessions completed, by closed date. */
    completedSessions: number;
    /** C3: open sessions by their latest ACTUAL event date (all open ones without a period), and ended_partial by closed date, shown apart. */
    openSessions: number;
    endedPartialSessions: number;
    /** C4: distinct (session, slot) done, by its date. */
    activitiesDone: number;
    /** C5: null minutes when no closed session of the period declared a time (never 0). */
    declaredTime: { minutes: number | null; sessionsWithTime: number; sessionsClosed: number };
    /** C6: calendar months of the actual dates (Africa/Kinshasa). */
    months: MonthRow[];
  };
  competencies: {
    domainApplies: boolean;
    /** C7: first-ever exposure in the period. */
    introduced: (CompetencyRef & { firstDate: string; firstExposure: Exposure })[];
    /** C8: an exposure in the period on a date LATER than the first-ever exposure. */
    revisited: (CompetencyRef & { firstDate: string; revisitDates: string[]; exposures: Exposure[] })[];
    /** C9: C7 ∪ C8 (any exposure in the period). */
    workedCount: number;
  };
  observations: {
    domainApplies: boolean;
    asOf: string;
    /** C10-C12: per competency, the latest EFFECTIVE value of each dimension, independently. */
    byCompetency: CompetencyObservations[];
    /** C13: effective observations of the period by help received (not_observed excluded). */
    help: Record<Exclude<(typeof HELP_VALUES)[number], "not_observed">, number>;
  };
  /** C14 counts; the complete records are GET /children/{cid}/observations (paginated, same filters). */
  observationRecords: { domainApplies: boolean; totalInPeriod: number; effectiveInPeriod: number; replacedInPeriod: number };
};

/** The child's competencies for an observation (open enrollment level, sealed revision): never truncated. */
export type CompetencyList = {
  childId: string;
  level: "PS" | "GS" | null;
  curriculumRevisionId: string | null;
  competencies: (CompetencyRef & { languageGuard: boolean; contextGuard: boolean })[];
};
