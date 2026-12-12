/**
 * TEKA-V2-P03 French copy of the family pilot pages (entry list, child page, transport states).
 * The child player has its own copy (src/components/v2/pilot/copy.ts); lesson text comes from the
 * descriptor. Typography: U+202F narrow no-break space before ; : ? ! and inside « ».
 */
import type { PilotGrade, PilotPlacementSource, PilotRefusalKind } from "@/shared/contracts/v2/pilot-transport";
import { CLASS_LABEL_FR, classListFr } from "@/shared/class-labels";

/** The shared class labels (src/shared/class-labels.ts, TEKA-V2-P07D1). */
export const GRADE_LABEL_FR: Readonly<Record<PilotGrade, string>> = CLASS_LABEL_FR;

const DAY_FR = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const DATETIME_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kinshasa" });

const SHORT_DAY_FR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });

/** "2026-09-09" -> "9 sept." (library cards: distinguishes lessons that share a title). */
export function pilotShortDayFr(day: string): string {
  return SHORT_DAY_FR.format(new Date(`${day}T00:00:00Z`));
}

/** A library card's date line: « 9 sept. », or « 23 déc. · vacances · activité facultative » on a vacation learning day. */
export function libraryDateFr(e: { date?: string; duringVacation?: boolean }): string {
  if (!e.date) return "";
  return e.duringVacation ? `${pilotShortDayFr(e.date)} · vacances · activité facultative` : pilotShortDayFr(e.date);
}

/**
 * Accessible name of a library card: the title, the FULL date (no abbreviation), the vacation mention and the status,
 * e.g. « Les couleurs du marché, lundi 7 décembre 2026, Nouveau ».
 */
export function libraryCardNameFr(e: { titleFr: string; date?: string; duringVacation?: boolean }, statusFr: string): string {
  const parts = [e.titleFr];
  if (e.date) parts.push(pilotDayFr(e.date));
  if (e.date && e.duringVacation) parts.push("jour de vacances : activité facultative");
  parts.push(statusFr);
  return parts.join(", ");
}

/**
 * Screen-reader-only date part of a library card (TEKA-V2-P07B): with the visible title and status badge, the card's
 * accessible name reads exactly like libraryCardNameFr, e.g. « Les couleurs du marché, lundi 7 décembre 2026, Nouveau ».
 */
export function libraryCardDateNameFr(e: { date?: string; duringVacation?: boolean }): string {
  if (!e.date) return "";
  return `, ${pilotDayFr(e.date)}${e.duringVacation ? ", jour de vacances\u202f: activité facultative" : ""}, `;
}

/** "2026-09-03" -> "jeudi 3 septembre 2026" (a civil day, no time zone shift). */
export function pilotDayFr(day: string): string {
  return DAY_FR.format(new Date(`${day}T00:00:00Z`));
}

/** An ISO instant from the server, or the raw text if unreadable. */
export function pilotInstantFr(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : DATETIME_FR.format(d);
}

export const FAMILY_COPY = {
  // Entry page (/app/pilote).
  entryTitle: "Qui joue aujourd’hui ?",
  chooserLead: "Choisissez l’enfant : ses jeux du jour l’attendent dans le jardin d’Oka.",
  pilotTag: "Le jardin d’Oka",
  helpHeading: "Conseils pour accompagner",
  helpTips: [
    "Restez à côté de l’enfant. Il peut s’arrêter quand il veut avec « Arrêter pour aujourd’hui » : la séance est gardée.",
    "Une erreur n’a aucune conséquence : un nouvel essai est proposé.",
    "Pendant le jeu, le son peut être coupé : la consigne reste écrite à l’écran.",
  ],

  // Child home (Phase 01 composition).
  greeting: (name: string) => `Bonjour ${name} ! Je suis Oka. Touche le gros bouton vert pour jouer avec moi.`,
  greetingDone: (name: string) => `Bravo ${name} ! Tes jeux du jour sont finis.`,
  greetingEmpty: (name: string) => `Bonjour ${name} ! Il n’y a pas de jeu aujourd’hui.`,
  // TEKA-V2-P10B (owner decision 2026-12-12, empty day): an earlier lesson to play again in the library (nothing recorded).
  greetingRevision: (name: string) => `Bonjour ${name} ! Pas de nouveau jeu aujourd’hui. On rejoue un jeu que tu connais ?`,
  revisionInvite: (title: string) => `Tu peux rejouer « ${title} » pour t’entraîner.`,
  revisionPlay: "Rejouer",
  revisionPlayName: (title: string) => `Rejouer « ${title} » dans la Bibliothèque`,
  today: "Jeux du jour",
  // Vacation learning days (calendar policy "recommend"): optional, never late, nothing to catch up.
  greetingVacation: (name: string) => `Bonjour ${name} ! C’est les vacances. Si tu en as envie, touche le gros bouton vert pour jouer avec moi.`,
  vacationLabel: "Jour de vacances : activité facultative",
  vacationNote:
    "Les leçons proposées pendant les vacances sont facultatives : rien n’est obligatoire, aucun retard n’est compté et il n’y a rien à rattraper.",
  play: "Jouer",
  playAgain: "Rejouer",
  // Accessible name of the big button, whose visible label is always « Jouer ».
  playName: (action: string, title: string) => (action === "Jouer" ? `Jouer : ${title}` : `Jouer : ${title} — ${action}`),
  listenIntro: (title: string) => `Écouter la présentation : ${title}`,
  soundOn: "Son",
  // Accessible names of the « Son » button: they start with its visible label.
  soundListen: "Son : écouter le jeu proposé",
  soundStop: "Son : arrêter la lecture",
  soundRegion: "Sans le son",
  soundFailed: "Le son ne marche pas pour le moment.",
  soundRetry: "Remettre le son",
  switchChild: "Changer d’enfant",
  parentZone: "Pour les parents",
  parentZoneHeading: (name: string) => `Pour les parents : ${name}`,
  backToHome: "Revenir à l’écran de jeu",
  entryLede: "Choisissez l’enfant qui va jouer : ses jeux du jour l’attendent dans le jardin.",
  entryFixture: "",
  entryEmptyOwner: "Aucun enfant pour l’instant. Ajoutez votre enfant et choisissez sa classe : ses jeux apparaîtront ici.",
  addChild: "Ajouter un enfant",
  entryEmptyCaregiver: "Aucun profil actif ne vous a été confié dans ce foyer.",
  entryChildrenHeading: "Qui va jouer ?",
  entryOpenVisible: "Jouer",
  gradeToChoose: "Classe à choisir",
  accessOwner: "Vous gérez ce profil",
  accessRecord: "Confié en lecture et enregistrement",
  accessRead: "Confié en lecture seule",
  // Shown ONCE above the cards when every listed child has the same access.
  accessAllOwner: "Vous gérez ces profils.",
  accessAllRecord: "Ces profils vous sont confiés en lecture et enregistrement.",
  accessAllRead: "Ces profils vous sont confiés en lecture seule.",
  backToChildren: "Mes enfants",
  manageChildren: "Gérer mes enfants",
  releaseLinkLabel: "Ouvrir les nouvelles leçons",
  releaseLinkNote: "Votre foyer est invité à essayer les nouvelles leçons.",
  childLinkLabel: "Ouvrir le jardin d’Oka",
  childLinkNote: "Les jeux « Le jardin d’Oka » sont disponibles pour votre foyer.",

  // Child page (/app/pilote/[childId]).
  childBack: "Qui joue ?",
  childProfile: "Modifier le profil",
  fixtureDay: (day: string) => `Jour affiché : ${day}.`,
  schoolDay: (day: string) => `Aujourd’hui : ${day}`,
  // TEKA-V2-P09A: pilot programme (lessons of a fixed window, whatever today's date).
  programmeDay: (n: number, of: number, day: string) => `Programme pilote, jour ${n} sur ${of} : leçon du ${day}`,
  calendarLink: "Calendrier",
  progressLink: "Progression",
  libraryLink: "Bibliothèque",
  plansEmptyRevise: "Tu peux revoir des activités dans la Bibliothèque.",
  fixtureDayNote:
    "Les jeux proposés sont choisis par le serveur selon le calendrier scolaire et la classe de l’enfant.",
  loading: "Chargement…",
  reload: "Recharger",
  disabled: "Les jeux ne sont pas disponibles pour le moment. Rien n’est proposé aujourd’hui.",

  // Placement.
  placementHeading: "Classe de l’enfant",
  placement: (source: PilotPlacementSource, grade: string | null): string => {
    switch (source) {
      case "v2_enrollment":
        return grade ? `${grade}.` : "Classe choisie.";
      case "v1_level_mapping":
        return grade
          ? `${grade} : à confirmer. Les jeux apparaissent dès que la classe est confirmée.`
          : "Classe à confirmer : les jeux apparaissent dès qu’elle est confirmée.";
      case "none":
        return "Classe pas encore choisie.";
      case "unavailable":
        return "Le calendrier de ce profil n’est pas disponible pour le moment.";
    }
  },
  // TEKA-V2-P07D: plain words for parents (the technical calendar id and version stay in the staff areas).
  placementCalendar: (year: string) => `Année scolaire ${year} (calendrier scolaire de la RDC).`,
  placementOwnerHint: `Choisissez la classe de l’enfant à l’école (${classListFr(["PS", "MS", "GS"], "ou")}), puis confirmez.`,
  placementReadOnly: "Seul le propriétaire du foyer peut choisir la classe de l’enfant.",
  enrollLegend: "Classe de l’enfant",
  enrollSubmit: "Confirmer la classe",
  enrollChange: "Changer de classe",
  enrollSaving: "Enregistrement de la classe…",
  enrollDone: "Classe enregistrée.",
  enrollUnchanged: "Cette classe était déjà enregistrée.",
  enrollRefusedCalendar: "Le calendrier proposé n’est plus le bon. Rechargez la page : rien n’a été envoyé.",
  enrollUnavailable: "Le choix de la classe n’est pas possible pour le moment.",

  // Access.
  readOnlyNotice:
    "Ce profil vous a été confié en lecture seule : vous voyez les jeux et leur historique, sans pouvoir lancer de jeu.",
  recordNotice: "Ce profil vous a été confié : vous pouvez lancer les jeux. Seul le propriétaire du foyer choisit la classe.",

  // Plans.
  plansHeading: (day: string) => `Jeux du ${day}`,
  plansEmpty: "Pas de nouvelle leçon aujourd’hui.",
  // TEKA-V2-P10B: the parent's words for the same empty day (no new lesson; the library stays open; nothing recorded there).
  plansEmptyParent:
    "Aucune nouvelle leçon n’est disponible pour ce jour. La Bibliothèque reste ouverte pour réviser : les jeux rejoués n’y sont pas enregistrés.",
  revisionParent: (title: string, day: string) => `Révision proposée : « ${title} », leçon du ${day}.`,
  revisionParentLink: "Ouvrir dans la Bibliothèque",
  plansNeedPlacement: "Les jeux de l’enfant apparaîtront ici dès que sa classe sera confirmée.",
  planMeta: (grade: string, day: string, count: number, vacation = false) =>
    `${grade} · ${day} · ${count} activité${count > 1 ? "s" : ""}${vacation ? " · facultative (vacances)" : ""}`,
  runNone: "Pas encore commencée",
  runProgress: (index: number, count: number) => `En cours : activité ${Math.min(index + 1, count)} sur ${count}`,
  runComplete: "Terminée",
  /** TEKA-V2-P07D (review MAJOR-1): the end was reached but nothing could be assessed (the sound did not play). */
  runUnassessed: "Pas évaluée (le son n’a pas pu être entendu) : à rejouer",
  start: "Commencer",
  resume: "Reprendre",
  replay: "Recommencer",
  view: "Voir le suivi",
  opening: "Ouverture de la leçon…",

  // Child mode (player).
  childModeRegion: "Séance de l’enfant",
  childExit: "Arrêter pour aujourd’hui",
  childExitNote: "La séance est gardée : elle reprendra là où elle en est.",
  parentExit: "Espace parent",
  completionBack: "Revenir aux leçons du jour",
  completionReplay: "Recommencer cette leçon",

  // Read-only follow-up.
  followHeading: "Suivi de la leçon",
  followNotStarted: "Cette leçon n’a pas encore été commencée.",
  followClose: "Fermer le suivi",
  historyHeading: "Historique",
  historyEmpty: "Aucune séance enregistrée pour cette leçon.",
  historyEntry: (started: string, done: string | null, replay: boolean) =>
    `${replay ? "Reprise depuis le début" : "Séance"} commencée le ${started}${done ? `, terminée le ${done}` : ", pas encore terminée"}`,
  historyNote: "Ce suivi indique seulement les activités parcourues : ce n’est ni une note ni une évaluation.",

  // Refusals (never the server's text).
  refusal: {
    signed_out: "Votre session a pris fin. Rechargez la page pour vous reconnecter.",
    forbidden: "Cette action est réservée au propriétaire du foyer.",
    not_found: "Ce profil n’est pas accessible.",
    archived: "Ce profil est archivé : les jeux ne sont plus disponibles pour lui.",
    conflict: "Les informations ont changé entre-temps. Rechargez la page pour voir l’état à jour.",
    invalid: "Cette demande n’a pas pu être traitée.",
    busy: "Trop de demandes à la fois. Patientez un instant, puis réessayez.",
    unavailable: "Le serveur ne répond pas pour le moment. Vérifiez la connexion, puis réessayez.",
  } satisfies Record<PilotRefusalKind, string>,
  playerStopped: "La séance a été interrompue.",
  /** TEKA-V2-P07B: the run belonged to a version of the game that was corrected since (resume policy « closed »). */
  lessonUpdated: "Oka a préparé une nouvelle version de ce jeu. Reviens au jardin pour la commencer.",
  lessonUpdatedBack: "Retour au jardin",
} as const;

/**
 * TEKA-V2-P07D.1 (owner order §3): a completed lesson where activities were passed without a result (the instruction's
 * sound could not be heard): the assessed and the not-assessed activities, always reported separately.
 */
export const assessmentFr = (assessed: number, notAssessed: number) =>
  `${assessed} évaluée${assessed > 1 ? "s" : ""}, ${notAssessed} non évaluée${notAssessed > 1 ? "s" : ""}`;
