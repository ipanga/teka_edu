/** French interface copy chosen from stable API problem codes. */
import type { ProblemCode } from "../contracts/problem";

export const PASSWORD_MESSAGES = {
  password_too_short: "Choisissez un mot de passe d’au moins 15 caractères.",
  password_too_long: "Le mot de passe ne doit pas dépasser 128 caractères.",
  password_blank: "Le mot de passe ne peut pas contenir uniquement des espaces.",
  password_blocklisted: "Ce mot de passe est trop courant ou contient votre adresse : choisissez-en un autre.",
} as const;

const MESSAGES: Partial<Record<ProblemCode, string>> = {
  ...PASSWORD_MESSAGES,
  invalid_credentials: "Adresse ou mot de passe incorrect. Vérifiez la saisie ou réinitialisez votre mot de passe.",
  email_unverified: "Confirmez d’abord votre adresse e-mail. Nous pouvons renvoyer le lien.",
  account_suspended: "Ce compte est suspendu. Les données de votre foyer sont conservées.",
  mfa_required: "Ce compte doit se connecter avec la vérification en deux étapes. Reconnectez-vous avec votre mot de passe puis un code.",
  staff_access_disabled: "Ce compte doit se connecter avec la vérification en deux étapes. Reconnectez-vous avec votre mot de passe puis un code.",
  rate_limited: "Trop de tentatives. Pour protéger le compte, patientez un moment avant de réessayer.",
  reset_token_invalid: "Ce lien de réinitialisation n’est plus valable. Demandez-en un nouveau.",
  initial_household_exists: "Votre foyer existe déjà.",
  idempotency_key_reused: "Cette demande a déjà été envoyée avec d’autres informations. Rechargez la page puis réessayez.",
  unauthenticated: "Votre session a expiré. Reconnectez-vous pour continuer.",
  origin_required: "La demande n’a pas pu être vérifiée. Rechargez la page puis réessayez.",
  origin_mismatch: "La demande n’a pas pu être vérifiée. Rechargez la page puis réessayez.",
  // Phase 3B.1: child profiles.
  version_conflict:
    "Ce profil a été modifié entre-temps, par un autre adulte ou dans un autre onglet. Rien n’a été écrasé : rechargez la page pour partir de la version actuelle.",
  child_archived: "Ce profil est archivé : il est en lecture seule. Restaurez-le d’abord.",
  child_not_archived: "Ce profil n’est pas archivé.",
  same_level: "L’enfant est déjà inscrit à ce niveau pour cette année scolaire.",
  invalid_name: "Ce prénom ne peut pas être utilisé : pas d’adresse e-mail, ni de date ou de numéro (deux chiffres ou plus).",
  date_outside_year: "Choisissez une date de l’année scolaire 2026-2027, du 1er septembre 2026 au 2 juillet 2027.",
  forbidden: "Seul le propriétaire du foyer peut faire cette modification.",
  not_found: "Ce profil n’existe pas ou ne vous est pas accessible.",
  // Phase 3B.2: invitations, members and caregiver grants.
  self_invitation: "Vous ne pouvez pas vous inviter vous-même.",
  already_member: "Cette personne est déjà membre de ce foyer.",
  invitation_pending: "Une invitation est déjà en attente pour cette adresse. Annulez-la avant d’en envoyer une nouvelle.",
  invitation_not_pending: "Cette invitation n’est plus en attente : elle a déjà été acceptée, annulée ou elle a expiré. Rechargez la page.",
  invitation_invalid: "Ce lien d’invitation est incomplet, déjà utilisé ou n’existe pas.",
  invitation_wrong_account: "Cette invitation ne correspond pas à ce compte.",
  invitation_expired: "Cette invitation a expiré. Demandez à la personne qui vous a invité·e d’en envoyer une nouvelle.",
  invitation_revoked: "Cette invitation a été annulée. Aucun accès n’a été accordé.",
  invitation_used: "Cette invitation a déjà été utilisée.",
  invitation_grants_stale: "Un profil proposé dans cette invitation n’est plus disponible. Demandez une nouvelle invitation.",
  last_owner: "Le propriétaire du foyer ne peut pas être retiré, ni quitter le foyer.",
  not_caregiver: "Les accès se règlent seulement pour un aidant ; le propriétaire voit déjà tous les profils.",
  member_not_active: "Cette personne ne fait plus partie du foyer. Rechargez la page.",
  // Phase 3B.3: account settings, recent authentication and the second factor.
  session_expired: "Votre session a expiré. Reconnectez-vous pour continuer.",
  account_deletion_requested: "Une suppression de ce compte est en cours : l’accès est fermé.",
  step_up_required: "Pour cette action, confirmez d’abord votre identité.",
  step_up_failed: "Mot de passe ou code incorrect. Rien n’a été modifié.",
  current_password_invalid: "Le mot de passe actuel est incorrect. Rien n’a été modifié.",
  password_change_conflict: "Votre compte a changé pendant l’opération, dans un autre onglet ou sur un autre appareil. Rien n’a été modifié : rechargez la page puis réessayez.",
  mfa_challenge_invalid: "Cette vérification n’est plus valable : elle a expiré, a déjà servi ou a été remplacée. Reconnectez-vous avec votre mot de passe.",
  mfa_code_invalid: "Code incorrect, expiré ou déjà utilisé. Attendez le code suivant de votre application, puis réessayez.",
  mfa_locked: "Trop de codes incorrects : la vérification en deux étapes de ce compte est bloquée pendant 15 minutes.",
  mfa_enrollment_restart_limit: "Le nombre maximal de nouvelles clés est atteint pour cette demande. Reconnectez-vous pour recommencer.",
  mfa_not_enrolled: "La vérification en deux étapes n’est pas activée pour ce compte.",
  mfa_replacement_requires_authorization:
    "Ce remplacement n’est pas possible ainsi pour ce compte. Pour un compte de l’équipe Teka, un code de récupération actuel (25 caractères) permet d’enregistrer vous-même une nouvelle application ; un ancien code à 10 caractères ne le permet plus.",
  staff_functions_unavailable: "Les fonctions d’administration ne sont pas encore disponibles.",
  unknown_outcome: "La réponse n’a pas pu être confirmée : l’opération a peut-être abouti.",
  // Phase 3C.4: sessions and observations (the server decides every one of them).
  lesson_not_available: "Cette leçon n’est pas disponible : elle est encore en préparation ou n’est plus publiée. Rien n’a été enregistré.",
  day_already_bound: "Une séance est déjà liée à ce jour pour cet enfant : une seule séance par jour. Ouvrez la séance existante.",
  actual_date_out_of_window: "Cette date ne peut pas être enregistrée : choisissez un jour récent (14 jours au plus), pas dans le futur.",
  activity_slot_conflict: "Cette activité est déjà enregistrée autrement (autre jour ou autre adulte). Rien n’a été modifié : rechargez la séance.",
  session_closed: "Cette séance est déjà terminée. Rechargez la page pour voir son état actuel.",
  activity_index: "Cette activité n’existe pas dans la leçon de cette séance.",
  activity_not_optional: "Seul un bloc facultatif peut être passé.",
  minutes_range: "Indiquez une durée entre 1 et 180 minutes, ou laissez le champ vide.",
  catch_up_invalid: "Ce rattrapage n’est pas possible pour cette séance.",
  catch_up_already_used: "Un rattrapage a déjà été fait ce jour-là.",
  enrollment_closed: "L’inscription de cette séance est close (changement de niveau) : son historique reste consultable.",
  all_not_observed: "Choisissez au moins une dimension observée.",
  language_objective_needs_french_answer: "Objectif de langage : « Démontré » demande une réponse en français (mots ou phrase).",
  context_limited_needs_authentic_setting: "« Démontré » n’est possible ici qu’en cadre authentique (objectif lié au contexte).",
  observed_on_in_future: "La date d’observation ne peut pas être dans le futur.",
  observed_on_out_of_window: "Une observation s’enregistre au plus 14 jours après le jour observé.",
  competency_not_available: "Cette compétence n’est pas celle du niveau actuel de l’enfant.",
  observation_session_invalid: "Cette séance ne correspond pas à cette observation.",
  correction_other_child: "L’observation à corriger est introuvable pour cet enfant.",
  correction_other_competency: "Une correction garde la compétence de l’observation corrigée.",
  correction_target_already_superseded: "Cette observation a déjà été corrigée, par vous ou par un autre adulte. Rien n’a été écrasé : rechargez l’historique.",
};

/** Answer lost or unreadable after a request that may have changed something. */
export const UNKNOWN_OUTCOME = "La réponse n’est pas arrivée ou n’a pas pu être lue : l’opération a peut-être abouti, ou pas.";

/** Version conflicts on household members (not child profiles). */
export const MEMBER_VERSION_CONFLICT =
  "Les accès de cette personne ont été modifiés entre-temps, dans un autre onglet ou par une autre action. Rien n’a été écrasé : rechargez la page.";

export const NETWORK_ERROR = "Connexion impossible pour le moment. Vérifiez votre réseau puis réessayez ; rien de ce que vous avez saisi n’a été perdu.";
export const GENERIC_ERROR = "Un problème est survenu. Réessayez dans un instant ; rien de ce que vous avez saisi n’a été perdu.";

/** Sign-out failures: the session may still be open, so never claim a disconnection. */
export const SIGN_OUT_ERRORS = {
  network: "La déconnexion n’a pas pu être envoyée. Vérifiez votre réseau puis réessayez : vous êtes peut-être encore connecté·e.",
  rate_limited: "Trop de tentatives de déconnexion. Patientez une minute puis réessayez : vous êtes encore connecté·e.",
  other: "La déconnexion n’a pas abouti. Réessayez dans un instant : vous êtes peut-être encore connecté·e.",
} as const;

export function messageFor(code: string | undefined | null): string {
  if (!code) return GENERIC_ERROR;
  return MESSAGES[code as ProblemCode] ?? GENERIC_ERROR;
}

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.charAt(0)}•••@${domain}`;
}
