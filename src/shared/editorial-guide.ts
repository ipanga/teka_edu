/**
 * Admin UX (Workstream B): the guided monthly workflow, as a PRESENTATION of state the server
 * already read. It names the six steps an editorial adult walks through, what blocks the next
 * transition, and the next action for THIS adult's role. It authorises nothing: every action is
 * still offered by `editorialOffers` and decided by its SQL function (0018), whose refusal the
 * forms show honestly.
 *
 * The readiness blockers mirror teka_editorial_transition('mark_ready_for_owner') exactly: the
 * LATEST row of each of the four gates must be « pass » on this revision, and no blocking finding
 * of the revision's lineage may be open. Acceptance is read ONLY from the recorded workflow state
 * and decision, never inferred from passing checks; local publication is a separate step.
 */
import type { Attribution, WorkflowState } from "./contracts/editorial";

export type GateKey = "technical" | "pedagogical" | "linguistic" | "media";
export const GATE_ORDER: readonly GateKey[] = ["technical", "pedagogical", "linguistic", "media"];
/** The latest row of one gate on the revision (null: never recorded). */
export type GateSnapshot = { outcome: "pass" | "fail"; attribution: Attribution | null } | null;

export type GuideInput = {
  roles: readonly ("pedagogical_admin" | "editorial_owner")[];
  /** The package has at least one imported revision (the one described below). */
  hasRevision: boolean;
  latest: boolean;
  state: WorkflowState | null;
  gates: Record<GateKey, GateSnapshot>;
  openFindings: number;
  openBlocking: number;
  decision: { decision: "accepted" | "rejected" | "accepted_subset"; visibility: "family_app" | "hidden"; madeVisible: boolean } | null;
  availableNow: number;
  /** The owner's own presentation in this session binds the current manifest (revision page only). */
  presentationCurrent: boolean;
};

export type StageKey = "import" | "review" | "qa" | "prepare" | "decision" | "publication";
export type StageStatus = "done" | "current" | "blocked" | "todo" | "skipped";
export type Stage = { key: StageKey; title: string; status: StageStatus; summary: string };
export type Blocker = { text: string; stage: StageKey };
export type Tone = "none" | "pending" | "blocked" | "accepted" | "published" | "withdrawn" | "rejected";
export type NextAction = {
  /** "you": this adult's role can act now; "other": another role acts; "none": nothing is required. */
  actor: "you" | "other" | "none";
  title: string;
  detail: string;
  /** Where the action happens. */
  stage: StageKey;
};
export type Guide = { stages: Stage[]; blockers: Blocker[]; next: NextAction; tone: Tone };

export const STAGE_TITLE: Record<StageKey, string> = {
  import: "Importer les leçons",
  review: "Examiner les leçons",
  qa: "Contrôles qualité",
  prepare: "Préparer la décision",
  decision: "Décision du responsable",
  publication: "Publication locale",
};
export const STAGE_STATUS_LABEL: Record<StageStatus, string> = {
  done: "terminée",
  current: "en cours",
  blocked: "bloquée",
  todo: "à venir",
  skipped: "sans objet",
};
export const TONE_LABEL: Record<Tone, string> = {
  none: "Aucune révision",
  pending: "En cours",
  blocked: "Bloqué",
  accepted: "Accepté, non visible",
  published: "Publié localement",
  withdrawn: "Retiré, aucune leçon disponible",
  rejected: "Refusé",
};

const GATE_NAME: Record<GateKey, string> = { technical: "Technique", pedagogical: "Pédagogique", linguistic: "Langue française", media: "Illustrations et médias" };
const AFTER_READY: readonly WorkflowState[] = ["ready_for_owner", "owner_accepted", "owner_rejected", "published_local"];

/** What still prevents « prêt pour la décision » (the SQL rule of 0018), in the order to treat it. */
export function readinessBlockers(i: Pick<GuideInput, "gates" | "openBlocking">): Blocker[] {
  const out: Blocker[] = [];
  const t = i.gates.technical;
  if (!t) out.push({ stage: "qa", text: "Le contrôle technique n’a pas été calculé sur cette révision." });
  else if (t.outcome !== "pass") out.push({ stage: "qa", text: "Le contrôle technique calculé est échoué (couverture, contrat ou illustrations) : une révision corrigée est nécessaire." });
  for (const g of GATE_ORDER.slice(1)) {
    const x = i.gates[g];
    if (!x) out.push({ stage: "qa", text: `Contrôle « ${GATE_NAME[g]} » : pas encore déclaré.` });
    else if (x.outcome !== "pass") out.push({ stage: "qa", text: `Contrôle « ${GATE_NAME[g]} » : déclaré échoué.` });
  }
  if (i.openBlocking > 0) out.push({ stage: "review", text: `${i.openBlocking} remarque(s) bloquante(s) ouverte(s) dans l’historique du paquet.` });
  return out;
}

/** Declared gates (pedagogical, linguistic, media) whose latest row passes. */
export function declaredPassed(gates: Record<GateKey, GateSnapshot>): number {
  return GATE_ORDER.slice(1).filter((g) => gates[g]?.outcome === "pass").length;
}

export function editorialGuide(i: GuideInput): Guide {
  const admin = i.roles.includes("pedagogical_admin");
  const owner = i.roles.includes("editorial_owner");
  const s = i.state;
  const blockers = s === "draft" || s === "in_review" ? readinessBlockers(i) : [];
  // A failed latest gate blocks; a gate not yet declared is simply work in progress.
  const qaBlocked = GATE_ORDER.some((g) => i.gates[g]?.outcome === "fail");
  const after = s !== null && AFTER_READY.includes(s);
  const accepted = !!i.decision && i.decision.decision !== "rejected";
  // `visible`: what the recorded decision allows. `live`: what families can EFFECTIVELY start now (integration review:
  // a withdrawn or superseded publication is never shown as « publié »).
  const visible = accepted && (i.decision!.visibility === "family_app" || i.decision!.madeVisible);
  const live = visible && i.availableNow > 0;
  const passed = declaredPassed(i.gates);
  const tech = i.gates.technical;

  const st = (key: StageKey, status: StageStatus, summary: string): Stage => ({ key, title: STAGE_TITLE[key], status, summary });
  let stages: Stage[];
  if (!i.hasRevision) {
    stages = [
      st("import", "current", "Aucune révision importée pour ce mois."),
      st("review", "todo", "Après l’import."),
      st("qa", "todo", "Après l’import."),
      st("prepare", "todo", "Après les contrôles."),
      st("decision", "todo", "Réservée à la personne responsable du contenu."),
      st("publication", "todo", "Après une acceptation."),
    ];
  } else {
    const needsNewRevision = s === "changes_requested" || s === "owner_rejected";
    stages = [
      st("import", needsNewRevision && i.latest ? "current" : "done", needsNewRevision && i.latest ? "Une révision corrigée doit être importée." : "Révision importée, immuable."),
      st(
        "review",
        after ? "done" : needsNewRevision ? "todo" : i.openBlocking > 0 ? "blocked" : "current",
        i.openFindings === 0 ? "Aucune remarque ouverte." : `${i.openFindings} remarque(s) ouverte(s), dont ${i.openBlocking} bloquante(s).`,
      ),
      st(
        "qa",
        after ? "done" : needsNewRevision ? "todo" : qaBlocked ? "blocked" : passed === 3 && tech?.outcome === "pass" ? "done" : "current",
        `Technique : ${tech ? (tech.outcome === "pass" ? "réussi" : "échoué") : "absent"} · déclarations réussies : ${passed} / 3.`,
      ),
      st(
        "prepare",
        after ? "done" : s === "in_review" ? (blockers.length > 0 ? "blocked" : "current") : "todo",
        after ? "Marquée prête pour la décision." : blockers.length > 0 ? `${blockers.length} point(s) bloquant(s).` : s === "in_review" ? "Rien ne bloque : la révision peut être marquée prête." : "Après l’envoi en revue.",
      ),
      st(
        "decision",
        i.decision ? "done" : s === "ready_for_owner" ? "current" : "todo",
        i.decision ? (accepted ? "Décision enregistrée : acceptation." : "Décision enregistrée : refus.") : s === "ready_for_owner" ? "En attente de la décision explicite." : "Réservée à la personne responsable du contenu.",
      ),
      st(
        "publication",
        i.decision?.decision === "rejected" ? "skipped" : live ? "done" : visible ? (i.latest ? "blocked" : "done") : accepted ? "current" : "todo",
        i.decision?.decision === "rejected"
          ? "Sans objet : la révision est refusée."
          : live
            ? `${i.availableNow} leçon(s) disponible(s) maintenant pour les familles de cet environnement.`
            : visible
              ? i.latest
                ? "Publiée puis retirée par sécurité : aucune leçon disponible maintenant pour de nouvelles séances."
                : "Révision remplacée : ses leçons ne sont plus proposées aux nouvelles séances ; l’historique reste consultable."
              : accepted
                ? "Acceptée mais masquée : rien n’est visible des familles."
                : "Rien n’est visible des familles avant une acceptation.",
      ),
    ];
  }

  // Accepted / published come from the recorded state and decision only, never from passing checks; « publié » also
  // requires effective availability now.
  const tone: Tone = !i.hasRevision
    ? "none"
    : live
      ? "published"
      : visible && i.latest
        ? "withdrawn"
        : s === "owner_accepted" || s === "published_local" || accepted
          ? "accepted"
        : s === "owner_rejected"
          ? "rejected"
          : s === "changes_requested" || ((s === "draft" || s === "in_review") && (qaBlocked || i.openBlocking > 0))
            ? "blocked"
            : "pending";

  return { stages, blockers, next: nextAction(i, { admin, owner, blockers, accepted, visible, live }), tone };
}

function nextAction(i: GuideInput, c: { admin: boolean; owner: boolean; blockers: Blocker[]; accepted: boolean; visible: boolean; live: boolean }): NextAction {
  const { admin, owner } = c;
  const wait = (title: string, detail: string, stage: StageKey): NextAction => ({ actor: "other", title, detail, stage });
  const act = (title: string, detail: string, stage: StageKey): NextAction => ({ actor: "you", title, detail, stage });
  // Visible by decision but nothing available now on the latest revision: a safety withdrawal (restore: owner only,
  // the same rule as editorialOffers.restore; fresh identity confirmation).
  const withdrawnNext = (): NextAction =>
    owner
      ? act("Examiner le retrait de sécurité", "Aucune leçon de cette révision n’est disponible maintenant. Les rétablir demande une confirmation d’identité récente.", "publication")
      : wait("Retiré par sécurité", "Aucune leçon disponible maintenant ; le rétablissement revient à la personne responsable du contenu.", "publication");
  if (!i.hasRevision) {
    return admin
      ? act("Importer le fichier JSON du mois", "Choisissez le fichier préparé : sa forme et sa couverture PS / GS sont vérifiées avant l’envoi.", "import")
      : wait("En attente de l’import", "L’import d’une révision revient à l’administration pédagogique.", "import");
  }
  if (!i.latest) return { actor: "none", title: "Révision remplacée", detail: "Elle reste consultable et immuable ; le circuit continue sur la dernière révision.", stage: "import" };
  switch (i.state) {
    case "draft":
      return admin
        ? act("Envoyer la révision en revue", "Lisez les guides, puis envoyez en revue pour déclarer les contrôles.", "prepare")
        : wait("En attente de l’envoi en revue", "L’administration pédagogique envoie la révision en revue. Vous pouvez déjà lire les guides et enregistrer des remarques.", "review");
    case "in_review":
      if (c.blockers.length > 0) {
        return admin
          ? act("Lever les points bloquants", "Déclarez les contrôles manquants et traitez les remarques bloquantes ; sinon, demandez des corrections.", c.blockers[0]!.stage)
          : wait("Contrôles en cours", "L’administration pédagogique termine les contrôles. Vous pouvez examiner les guides et enregistrer des remarques.", "review");
      }
      return admin
        ? act("Marquer la révision prête pour la décision", "Les quatre contrôles sont réussis et aucune remarque bloquante n’est ouverte.", "prepare")
        : wait("Bientôt prête pour votre décision", "L’administration pédagogique peut maintenant la marquer prête.", "prepare");
    case "changes_requested":
      return admin
        ? act("Importer une révision corrigée", "Les corrections arrivent par une nouvelle révision ; les remarques restent liées à l’historique.", "import")
        : wait("Corrections en préparation", "L’administration pédagogique importera une révision corrigée.", "import");
    case "ready_for_owner":
      if (owner) {
        return i.presentationCurrent
          ? act("Enregistrer votre décision", "Avec vos propres mots ; une confirmation d’identité récente est demandée. Accepter ne publie que selon la visibilité choisie.", "decision")
          : act("Ouvrir la présentation pour décision", "Le dossier exact (révision, contrôles, remarques) est lié par le serveur, sans empreinte à saisir.", "decision");
      }
      return wait("En attente de la décision", "La décision finale est réservée à la personne responsable du contenu.", "decision");
    case "owner_accepted":
      if (c.live) return { actor: "none", title: "Accepté et visible", detail: "Aucune action requise.", stage: "publication" };
      if (c.visible) return withdrawnNext();
      return owner
        ? act("Décider de la visibilité (facultatif)", "L’acceptation est masquée aux familles. La rendre visible demande vos propres mots et une confirmation d’identité.", "publication")
        : wait("Accepté, masqué aux familles", "Rendre les leçons visibles revient à la personne responsable du contenu.", "publication");
    case "owner_rejected":
      return admin
        ? act("Importer une nouvelle révision", "La révision a été refusée : préparez et importez une révision corrigée.", "import")
        : wait("Révision refusée", "L’administration pédagogique importera une nouvelle révision.", "import");
    case "published_local":
      if (!c.live) return withdrawnNext();
      return { actor: "none", title: "Publié localement", detail: "Aucune action requise. Un retrait de sécurité reste possible si un problème apparaît.", stage: "publication" };
    default:
      return { actor: "none", title: "État inconnu", detail: "Rechargez la page.", stage: "import" };
  }
}
