/**
 * Phase 3D.3 French copy of the /pedagogie editorial area. Separate from the family messages
 * (src/shared/i18n/fr.ts, unchanged): the same problem code can need another explanation for
 * the editorial staff (e.g. `forbidden`). The server decides every outcome; these strings only
 * explain it.
 */
import type { WorkflowState } from "@/shared/contracts/editorial";
import { messageFor } from "./fr";

/** Neutral wording: no gender is assumed for the person responsible for the content. */
export const ROLE_LABEL = { pedagogical_admin: "Administration pédagogique", editorial_owner: "Responsable du contenu" } as const;

export const STATE_LABEL: Record<WorkflowState, string> = {
  draft: "Brouillon",
  in_review: "En revue",
  changes_requested: "Corrections demandées",
  ready_for_owner: "Prêt pour la décision",
  owner_accepted: "Accepté (non visible des familles)",
  owner_rejected: "Refusé",
  published_local: "Publié localement",
};

/** The workflow steps in order (the decision branch shows « Refusé » instead when it applies). */
export const STATE_FLOW: WorkflowState[] = ["draft", "in_review", "changes_requested", "ready_for_owner", "owner_accepted", "published_local"];

export const GATE_LABEL = { technical: "Technique", pedagogical: "Pédagogique", linguistic: "Langue française", media: "Illustrations et médias" } as const;
/**
 * Phase 3E: « déclaré » no longer implies a human (Root draft item 13): WHO the work is attributed
 * to is the separate attribution below, and rows written before migration 0022 are shown as
 * legacy / unattributed, never as verified human work.
 */
export const GATE_METHOD_LABEL = { computed: "Calculé par le serveur", declared: "Déclaration enregistrée" } as const;
export const ATTRIBUTION_LABEL = {
  computed_system: "Calcul automatique du serveur",
  ai_supervisory: "Contrôle de supervision par l’IA (Codex), enregistré par ce compte",
  human_self_attested: "Travail déclaré par la personne connectée (auto-déclaration)",
  synthetic_simulation: "Simulation synthétique (aucun travail humain réel)",
} as const;
export const ATTRIBUTION_LEGACY = "Historique non attribué (antérieur à la phase 3E)";
/** Admin UX: compact attribution for summaries (the full wording above stays on the gate itself). */
export const ATTRIBUTION_SHORT = {
  computed_system: "calcul du serveur",
  ai_supervisory: "supervision par l’IA",
  human_self_attested: "auto-déclaration",
  synthetic_simulation: "simulation",
} as const;
/** The trust limit, shown wherever a self-attestation is recorded or displayed. */
export const SELF_ATTESTATION_LIMIT =
  "Une auto-déclaration engage la personne connectée sur le travail qu’elle dit avoir fait elle-même ; ce n’est ni une preuve d’identité ni une preuve de compétence. Un contrôle de l’IA ou un test automatique ne remplace jamais l’approbation pédagogique humaine.";
export const SCOPE_LABEL = {
  fictional_fixture: "Données fictives de test [FICTIF]",
  canonical_rehearsal: "Répétition synthétique [ESSAI SYNTHÉTIQUE] — aucune décision réelle",
  canonical_local: "Contenu réel local",
  canonical_production: "Contenu réel de production",
} as const;
export const OUTCOME_LABEL = { pass: "Réussi", fail: "Échoué" } as const;

export const SEVERITY_LABEL = { blocking: "Bloquante", minor: "Mineure" } as const;
export const CATEGORY_LABEL = {
  content: "Contenu",
  competency: "Compétences",
  language: "Langue",
  media: "Illustrations",
  safety: "Sécurité",
  technical: "Technique",
  other: "Autre",
} as const;
export const RESOLUTION_LABEL = { resolved: "Corrigée", wont_fix: "Sans suite (justifiée)" } as const;

export const DECISION_LABEL = { accepted: "Acceptation complète", accepted_subset: "Acceptation partielle (leçons choisies)", rejected: "Refus" } as const;
export const VISIBILITY_LABEL = { family_app: "Visible dans l’application des familles", hidden: "Acceptée mais masquée aux familles" } as const;
export const DECISION_KIND_LABEL = {
  fixture_authorization: "Autorisation de test fictive (essai local, pas une acceptation réelle)",
  owner_acceptance: "Acceptation par la personne responsable du contenu",
  rehearsal_authorization: "Autorisation SIMULÉE de répétition (pas une acceptation réelle)",
} as const;
export const PUBLICATION_KIND_LABEL = { published: "Publiée", withdrawn: "Retirée (sécurité)", restored: "Rétablie" } as const;

export const TRANSITION_LABEL = {
  submit_for_review: "Envoyer en revue",
  request_changes: "Demander des corrections",
  mark_ready_for_owner: "Marquer prêt pour la décision",
} as const;

/** Explanations of the server's refusals, for the editorial staff. */
const EDITORIAL_MESSAGES: Record<string, string> = {
  forbidden: "Votre rôle ne permet pas cette action. Rien n’a été modifié.",
  not_found: "Cet élément n’existe pas ou n’est plus disponible. Rechargez la page.",
  manifest_mismatch: "Cette révision a changé depuis l’affichage de la page. Rien n’a été modifié : rechargez la page avant de recommencer.",
  revision_not_latest: "Une révision plus récente existe : cette action porte toujours sur la dernière révision. Rien n’a été modifié.",
  editorial_state_conflict: "L’étape actuelle du circuit ne permet pas cette action (elle a peut-être déjà été faite ailleurs). Rechargez la page.",
  presentation_invalid: "Cette présentation n’est pas valable pour cette décision (autre session ou autre révision). Ouvrez une nouvelle présentation.",
  presentation_stale: "Des éléments ont été enregistrés depuis la présentation : ouvrez une nouvelle présentation pour voir le dossier à jour. Rien n’a été décidé.",
  gates_not_passed: "Les quatre contrôles qualité doivent être réussis sur cette révision avant de la marquer prête. Rien n’a été modifié.",
  open_blocking_findings: "Une remarque bloquante reste ouverte dans l’historique de ce paquet. Rien n’a été modifié.",
  no_open_finding: "Une demande de corrections doit s’appuyer sur au moins une remarque ouverte. Enregistrez d’abord la remarque.",
  finding_already_resolved: "Cette remarque a déjà été traitée. Rechargez la page.",
  resolution_revision_required: "Cette remarque date d’une révision remplacée : indiquez la révision plus récente qui apporte la correction.",
  month_not_started: "Le mois précédent doit d’abord être accepté sur sa dernière révision. Aucun paquet n’a été créé.",
  month_not_in_projection: "Ce mois n’appartient pas au calendrier scolaire 2026-2027.",
  package_exists: "Un paquet existe déjà pour ce mois. Rechargez la page.",
  canonical_import_refused: "L’import de contenu réel n’est pas autorisé dans cette phase : seuls des contenus de test fictifs sont acceptés.",
  import_invalid: "Le paquet ne respecte pas le contrat des leçons. Rien n’a été importé.",
  asset_invalid: "Une illustration n’est pas valable (format, empreinte ou décodage). Rien n’a été importé.",
  asset_too_large: "Une illustration ou l’ensemble des illustrations dépasse la taille autorisée. Rien n’a été importé.",
  fixture_label_required: "Contenu fictif : le texte doit commencer par la mention « [FICTIF] » suivie d’une espace. Rien n’a été enregistré.",
  rehearsal_label_required:
    "Répétition synthétique : le texte doit commencer par la mention « [ESSAI SYNTHÉTIQUE] » suivie d’une espace, et ne jamais contenir « [FICTIF] ». Rien n’a été enregistré.",
  reserved_marker:
    "Un contenu réel ne peut pas contenir les mentions réservées « [FICTIF] » ou « [ESSAI SYNTHÉTIQUE] » (le mot « fictif » ordinaire reste permis). Rien n’a été enregistré.",
  attribution_required: "Indiquez à qui ce travail est attribué : contrôle de supervision par l’IA, ou travail que vous avez fait vous-même. Rien n’a été enregistré.",
  staff_functions_unavailable: "L’espace pédagogique n’est pas ouvert sur cette base de données. Rien n’a été modifié.",
  owner_words_required: "Écrivez la décision avec vos propres mots (au moins un caractère visible).",
  visibility_not_hidden: "Cette acceptation est déjà visible des familles, ou ne peut plus le devenir. Rechargez la page.",
  lesson_not_published: "Aucune leçon choisie n’est publiée actuellement par cette révision. Rien n’a été retiré.",
  lesson_not_withdrawn: "Aucune leçon choisie n’est retirée actuellement. Rien n’a été rétabli.",
  idempotency_key_reused: "Cette demande a déjà été envoyée avec un autre contenu. Rechargez la page avant de recommencer.",
  validation_failed: "Certaines informations ne sont pas valables. Vérifiez le formulaire.",
  unknown_field: "Le fichier ou le formulaire contient un champ non prévu.",
  payload_too_large: "La demande dépasse la taille autorisée.",
  step_up_required: "Confirmation d’identité absente ou expirée (10 minutes au plus, une seule utilisation). Confirmez à nouveau votre identité puis recommencez.",
  mfa_required: "Votre session doit être ouverte avec la vérification en deux étapes.",
  rate_limited: "Trop de tentatives. Patientez un instant puis réessayez.",
  editorial_actor_mismatch:
    "Cette page a été ouverte avec un autre compte que celui qui est connecté maintenant (par exemple après une connexion dans un autre onglet). Rien n’a été enregistré par cette demande : rechargez la page pour continuer avec le compte connecté.",
};

export function editorialMessage(code: string | null | undefined): string {
  return (code && EDITORIAL_MESSAGES[code]) || messageFor(code);
}

export const FIELD_CODE_LABEL: Record<string, string> = {
  matrix_links_not_exact: "les compétences liées ne sont pas exactement celles du créneau prévu",
  matrix_tags_not_served_exactly: "les activités ne servent pas exactement les compétences du créneau",
  readiness_checks_not_exact: "les vérifications de prérequis ne correspondent pas au créneau",
  embedded_revision_not_one_per_review: "il faut une révision intégrée par compétence révisée",
  success_indicators_not_one_per_focus: "il faut des indicateurs de réussite pour chaque compétence travaillée",
  observation_not_planned: "une priorité d’observation n’est pas prévue par le créneau",
  activity_order: "les activités ne sont pas numérotées dans l’ordre",
  nominal_budget_not_about_45: "la durée totale n’est pas d’environ 45 minutes",
  ps_activity_shape: "la petite section demande deux micro-blocs, un jeu et une histoire",
  ps_no_optional_activity: "aucune activité n’est facultative en petite section",
  ps_guided_time_10_15: "le temps guidé de petite section doit faire 10 à 15 minutes",
  ps_guided_block_3_4: "micro-blocs et histoire de petite section : 3 à 4 minutes",
  ps_play_8_14: "jeu de petite section : 8 à 14 minutes",
  gs_activity_shape: "la grande section n’a que des blocs",
  gs_blocks_1_3_required: "les blocs 1 à 3 de grande section sont obligatoires",
  gs_block4_optional_5_6: "le bloc 4 de grande section est facultatif, de 5 à 6 minutes",
  gs_blocks_budget_28: "les blocs de grande section dépassent 28 minutes",
  gs_block_5_10: "les blocs 1 à 3 de grande section durent 5 à 10 minutes",
  fixture_title_label: "le titre d’une leçon fictive commence par « [FICTIF] »",
  fixture_notice_missing: "la mention de contenu de test fictif manque",
  canonical_fixture_label: "un contenu réel ne peut pas porter de mention FICTIF",
  rehearsal_title_label: "le titre d’une leçon de répétition commence par « [ESSAI SYNTHÉTIQUE] » et le contenu ne contient pas « [FICTIF] »",
  reserved_marker: "un contenu réel ne contient ni « [FICTIF] » ni « [ESSAI SYNTHÉTIQUE] »",
  observation_count: "il faut une ou deux priorités d’observation",
  observation_duplicate: "une priorité d’observation est répétée",
  lesson_id: "l’identifiant de leçon ne correspond pas au niveau et à la date",
  illustrations: "une illustration vise une activité absente ou figure deux fois",
  invalid_date: "date impossible",
};

/** "2026-09" -> "septembre 2026" (the shared formatter). */
export { monthFr } from "@/shared/format-fr";
