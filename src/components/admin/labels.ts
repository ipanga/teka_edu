/** TEKA-V2-P07C console wording (French). Shared by server pages and the client review form. */
export const DECISION_FR = {
  in_review: "En cours de revue",
  changes_requested: "Corrections demandées",
  rejected: "Refusé",
  content_review_passed: "Contenu relu, sans réserve (droits non validés)",
} as const;

export const RIGHTS_FR = {
  unknown: "Droits : inconnus",
  evidence_requested: "Droits : pièces demandées",
  evidence_received_pending_owner: "Droits : pièces reçues, décision de la personne propriétaire attendue",
  problem_reported: "Droits : problème signalé",
} as const;

export const BLOCKER_FR = {
  fixture_only: "Média d’évaluation locale seulement",
  synthetic_placeholder: "Substitut synthétique (jamais diffusable)",
  not_reviewed: "Jamais relu",
  review_not_passed: "Revue non concluante",
  rights_gate_g4_open: "Droits non validés (G4, propriétaire)",
} as const;

export const ROLE_FR = {
  superadmin: "Superadministration",
  pedagogical_admin: "Administration pédagogique",
  editorial_owner: "Responsable du contenu",
} as const;
