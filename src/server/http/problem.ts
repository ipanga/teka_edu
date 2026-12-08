import { PROBLEM_TYPE_BASE, type FieldError, type Problem, type ProblemCode } from "@/shared/contracts/problem";

/** Headers on every private / API response: never cached, never referenced. */
export const PRIVATE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

const TITLES: Record<ProblemCode, string> = {
  invalid_json: "Requête illisible",
  unsupported_media_type: "Format de requête non pris en charge",
  origin_required: "Origine de la requête manquante",
  origin_mismatch: "Origine de la requête refusée",
  unknown_field: "Champ non autorisé",
  validation_failed: "Données invalides",
  password_too_short: "Mot de passe trop court",
  password_too_long: "Mot de passe trop long",
  password_blank: "Mot de passe vide",
  password_blocklisted: "Mot de passe trop courant",
  unauthenticated: "Connexion requise",
  invalid_credentials: "Identifiants incorrects",
  email_unverified: "Adresse e-mail non confirmée",
  account_suspended: "Compte suspendu",
  account_deletion_requested: "Suppression du compte demandée",
  staff_access_disabled: "Accès du personnel désactivé",
  mfa_required: "Vérification en deux étapes requise",
  forbidden: "Accès refusé",
  not_found: "Introuvable",
  method_not_allowed: "Méthode non autorisée",
  reset_token_invalid: "Lien de réinitialisation non valable",
  idempotency_key_required: "Clé d’idempotence requise",
  idempotency_key_reused: "Clé d’idempotence déjà utilisée",
  initial_household_exists: "Foyer déjà créé",
  invalid_name: "Prénom non accepté",
  date_outside_year: "Date hors de l’année scolaire",
  version_conflict: "Modifié entre-temps",
  child_archived: "Profil archivé",
  child_not_archived: "Profil non archivé",
  same_level: "Niveau inchangé",
  self_invitation: "Invitation de soi-même",
  already_member: "Déjà membre du foyer",
  invitation_pending: "Invitation déjà en attente",
  invitation_not_pending: "Invitation qui n’est plus en attente",
  invitation_invalid: "Lien d’invitation non valable",
  invitation_wrong_account: "Invitation destinée à un autre compte",
  invitation_expired: "Invitation expirée",
  invitation_revoked: "Invitation annulée",
  invitation_used: "Invitation déjà utilisée",
  invitation_grants_stale: "Accès proposés devenus indisponibles",
  last_owner: "Propriétaire du foyer",
  not_caregiver: "Membre qui n’est pas aidant",
  member_not_active: "Membre qui a quitté le foyer",
  rate_limited: "Trop de tentatives",
  payload_too_large: "Requête trop volumineuse",
  internal_error: "Erreur interne",
  session_expired: "Session expirée",
  staff_functions_unavailable: "Fonctions d’administration indisponibles",
  step_up_required: "Confirmation d’identité requise",
  step_up_failed: "Confirmation d’identité refusée",
  current_password_invalid: "Mot de passe actuel incorrect",
  password_change_conflict: "Changement de mot de passe interrompu",
  mfa_challenge_invalid: "Vérification expirée ou non valable",
  mfa_code_invalid: "Code incorrect",
  mfa_locked: "Vérification temporairement bloquée",
  mfa_replacement_requires_authorization: "Autorisation de remplacement requise",
  mfa_enrollment_restart_limit: "Trop de nouvelles clés",
  mfa_not_enrolled: "Aucun second facteur",
  unknown_outcome: "Résultat inconnu",
  lesson_not_available: "Leçon pas encore disponible",
  day_already_bound: "Une seule séance par jour",
  actual_date_out_of_window: "Date hors de la période d’enregistrement",
  activity_slot_conflict: "Activité déjà enregistrée autrement",
  session_closed: "Séance terminée",
  activity_index: "Activité inconnue",
  activity_not_optional: "Activité non facultative",
  minutes_range: "Durée hors limites",
  catch_up_invalid: "Rattrapage non valable",
  catch_up_already_used: "Rattrapage déjà fait ce jour-là",
  enrollment_closed: "Inscription clôturée",
  all_not_observed: "Aucune dimension observée",
  language_objective_needs_french_answer: "Réponse en français nécessaire",
  context_limited_needs_authentic_setting: "Situation authentique nécessaire",
  observed_on_in_future: "Date d’observation dans le futur",
  observed_on_out_of_window: "Date d’observation trop ancienne",
  competency_not_available: "Compétence non disponible pour ce niveau",
  observation_session_invalid: "Séance non valable pour cette observation",
  correction_other_child: "Observation à corriger introuvable pour cet enfant",
  correction_other_competency: "Correction d’une autre compétence",
  correction_target_already_superseded: "Observation déjà corrigée",
  manifest_mismatch: "Version du paquet modifiée entre-temps",
  revision_not_latest: "Une révision plus récente existe",
  editorial_state_conflict: "Étape du circuit de validation incompatible",
  presentation_invalid: "Présentation non valable pour cette décision",
  presentation_stale: "Présentation dépassée : à rouvrir",
  gates_not_passed: "Contrôles qualité incomplets",
  open_blocking_findings: "Remarques bloquantes non résolues",
  no_open_finding: "Aucune remarque ouverte",
  finding_already_resolved: "Remarque déjà traitée",
  resolution_revision_required: "Indiquer la révision qui apporte la correction",
  month_not_started: "Mois précédent pas encore accepté",
  month_not_in_projection: "Mois hors du calendrier scolaire",
  package_exists: "Paquet mensuel déjà créé",
  canonical_import_refused: "Import de contenu réel non autorisé",
  import_invalid: "Paquet non valable",
  asset_invalid: "Illustration non valable",
  asset_too_large: "Illustration trop volumineuse",
  fixture_label_required: "Mention FICTIF obligatoire",
  owner_words_required: "Formulation de la décision requise",
  visibility_not_hidden: "Visibilité déjà accordée ou impossible",
  lesson_not_published: "Leçon non publiée",
  lesson_not_withdrawn: "Leçon non retirée",
  editorial_actor_mismatch: "Demande préparée pour un autre compte",
  rehearsal_label_required: "Mention ESSAI SYNTHÉTIQUE obligatoire",
  reserved_marker: "Mention réservée interdite dans un contenu réel",
  attribution_required: "Attribution du travail requise",
  last_superadmin: "Dernier super-administrateur",
  staff_grant_already_revoked: "Rôle déjà retiré",
};

export function problemBody(status: number, code: ProblemCode, extra: Partial<Problem> = {}): Problem {
  return { type: PROBLEM_TYPE_BASE + code, title: TITLES[code], status, code, ...extra };
}

export function problem(
  status: number,
  code: ProblemCode,
  extra: {
    detail?: string;
    errors?: FieldError[];
    requestId?: string;
    retryAfterSeconds?: number;
    currentVersion?: number;
    existingSessionId?: string;
    existingEventId?: string;
    headers?: HeadersInit;
  } = {},
): Response {
  const { headers: extraHeaders, ...rest } = extra;
  const headers = new Headers(PRIVATE_HEADERS);
  headers.set("Content-Type", "application/problem+json; charset=utf-8");
  if (rest.retryAfterSeconds !== undefined) headers.set("Retry-After", String(rest.retryAfterSeconds));
  if (rest.requestId) headers.set("X-Request-Id", rest.requestId);
  new Headers(extraHeaders).forEach((v, k) => headers.append(k, v));
  return new Response(JSON.stringify(problemBody(status, code, rest)), { status, headers });
}

export function json(status: number, body: unknown, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(PRIVATE_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  new Headers(extraHeaders).forEach((v, k) => headers.append(k, v));
  return new Response(JSON.stringify(body), { status, headers });
}
