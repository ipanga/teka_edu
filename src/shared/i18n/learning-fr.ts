/**
 * French copy of the learning screens (Phase 3C.4). Dimension labels are the accepted
 * prototype scales (prototypes/phase2/shared/data/demo.js `scales`); an unobserved dimension
 * is always shown « — / Non observé », never 0 nor a value.
 */
import type { SessionStatus } from "../contracts/learning";
import type { COMPREHENSION_VALUES, CONCEPT_VALUES, EVIDENCE_SCOPES, HELP_VALUES, OBSERVATION_KINDS, PRODUCTION_VALUES } from "../contracts/observation";

export const NOT_OBSERVED = "— / Non observé";

export const CONCEPT_LABEL: Record<(typeof CONCEPT_VALUES)[number], string> = {
  not_observed: "Non observé",
  not_yet_seen: "Pas encore vu",
  developing: "En cours",
  demonstrated: "Démontré",
};
export const COMPREHENSION_LABEL: Record<(typeof COMPREHENSION_VALUES)[number], string> = {
  not_observed: "Non observé",
  understood: "A compris en français",
  needed_model: "A eu besoin d’un modèle",
  needed_english_gist: "A eu besoin d’un mot en anglais",
};
export const PRODUCTION_LABEL: Record<(typeof PRODUCTION_VALUES)[number], string> = {
  not_observed: "Non observé",
  non_verbal: "Sans paroles (gestes)",
  english_mixed: "En anglais ou mélange",
  words: "Mots en français",
  sentence: "Phrase en français",
};
export const HELP_LABEL: Record<(typeof HELP_VALUES)[number], string> = {
  not_observed: "Non observé",
  independent: "Seul ou seule",
  prompted: "Avec une relance",
  modelled: "Après un modèle",
};
export const EVIDENCE_LABEL: Record<(typeof EVIDENCE_SCOPES)[number], string> = {
  home: "À la maison",
  home_preparatory: "Préparation à la maison seulement",
  authentic: "Cadre authentique (école, piscine…)",
};
export const OBSERVATION_KIND_LABEL: Record<(typeof OBSERVATION_KINDS)[number], string> = {
  lesson: "Pendant une leçon",
  spontaneous: "Observation spontanée",
};

export const SESSION_STATUS_LABEL: Record<SessionStatus, string> = {
  in_progress: "En cours",
  paused: "En pause",
  completed: "Terminée",
  ended_partial: "Terminée en partie",
};

export const SEGMENT_KIND_LABEL: Record<string, string> = {
  ritual: "Rituel",
  free_play: "Jeu libre",
  movement: "Mouvement",
  rest: "Repos",
  transition: "Transition",
};
export const ACTIVITY_KIND_LABEL: Record<string, string> = {
  micro_block: "Petit temps guidé",
  play: "Jeu ou création",
  story: "Histoire",
  block: "Bloc",
};

/** Data-derived provenance of a fictional fixture lesson (never an owner approval). */
export const FIXTURE_LABEL = "[FICTIF] exercice local de test";
/** Phase 3E: canonical-shaped synthetic rehearsal content (data-derived from its stored title). */
export const REHEARSAL_LABEL_FR = "[ESSAI SYNTHÉTIQUE] répétition locale";

/** The imported calendar's school breaks (source text in English) in French. */
export function schoolBreakFr(source: string): string {
  if (/first term/i.test(source)) return "Vacances scolaires : petite pause du premier trimestre";
  if (/second term/i.test(source)) return "Vacances scolaires : petite pause du deuxième trimestre";
  if (/christmas/i.test(source)) return "Vacances scolaires : Noël et Nouvel An";
  if (/easter/i.test(source)) return "Vacances scolaires : Pâques";
  return "Vacances scolaires";
}

/** « Jour férié (25-12) » from the imported rule "12-25". */
export function legalHolidayFr(rule: string): string {
  const [m, d] = rule.split("-");
  return `Jour férié en RDC (${d}/${m})`;
}

/** Why a start is not offered (TodayView.reason), in French. */
export const START_REASON: Record<string, string> = {
  content_not_available: "La leçon de ce jour est encore en préparation : elle n’est pas publiée. Rien n’est en retard.",
  day_already_bound: "Une séance est déjà liée à ce jour pour cet enfant : une seule séance par jour.",
  read_only: "Ce profil vous a été confié en lecture seule : vous pouvez consulter, pas enregistrer.",
  child_archived: "Ce profil est archivé : il est en lecture seule.",
  not_a_lesson_day: "Aucune leçon n’est prévue ce jour-là (week-end ou jour férié).",
  no_open_enrollment: "Aucune inscription ouverte pour cet enfant.",
};
