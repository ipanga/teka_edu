/**
 * TEKA-V2-P03 French interface copy of the child player (controls, statuses, announcements).
 * Lesson content (prompts, feedback, labels) comes from the descriptor, never from here.
 * Typography: U+202F narrow no-break space before ; : ? ! and inside « ».
 */
export const PILOT_BRAND_FR = "Le jardin d’Oka";

export const COPY = {
  brand: PILOT_BRAND_FR,
  playerRegion: "Lecteur d’activités",
  progress: (current: number, total: number) => `Activité ${current} sur ${total}`,

  // Audio controls. `listen` is the replay control's visible caption and name; the longer
  // sentence is its description.
  listen: "Réécouter",
  listenDescription: "Réécouter la consigne",
  pause: "Pause",
  resume: "Reprendre",
  audioLoading: "Chargement du son…",
  audioBlocked: "Touche le haut-parleur pour entendre.",
  audioError: "Le son ne marche pas pour le moment. Le texte est affiché.",
  audioMissing: "Pas de son pour ce passage. Le texte est affiché.",
  // TEKA-V2-P07D: an interrupted download is retried by itself first; then the adult decides.
  audioRetrying: "Le son arrive…",
  retrySound: "Réessayer le son",
  adultRegion: "Consigne écrite pour l’adulte",
  adultHeading: "Pour l’adulte qui accompagne",
  adultRead: "Lisez à voix haute :",
  // The not-assessed rule: without the instruction's sound the answers are not judged.
  notAssessedNote: "Sans le son de la consigne, la réponse ne serait pas évaluée. Réessayez le son, ou passez cette activité : elle ne sera pas évaluée.",
  skipNotAssessed: "Passer sans évaluer",
  notAssessedMark: "non évaluée : le son n’a pas pu être entendu",
  // TEKA-V2-P07D.1 (owner order §3): an audio-dependent activity is assessed only once its instruction has been heard.
  listenFirst: "Écoute d’abord la consigne : les réponses s’ouvrent après.",
  listenInstruction: "Écouter la consigne",
  notAssessedNoteMuted: "Sans le son de la consigne, la réponse ne serait pas évaluée. Remettez le son, ou passez cette activité : elle ne sera pas évaluée.",
  soundMutedListening: "Le son est coupé. Ce jeu se joue en écoutant : la réponse ne sera pas évaluée sans le son.",
  visualAdultNote: "Lisez la consigne à l’enfant : sa réponse sera évaluée normalement.",
  completeAssessed: (assessed: number, notAssessed: number) =>
    `Activités évaluées : ${assessed}. Activités non évaluées (son non entendu) : ${notAssessed}.`,
  completeNothingAssessed: "Aucune activité n’a pu être évaluée : ce jeu reste à refaire.",

  // Game bar, pause and sound panel (Phase 01 composition).
  pauseTitle: "Pause",
  pauseText: "Le son est arrêté. Oka t’attend.",
  quit: "Quitter le jeu",
  // Mute toggle (aria-pressed): visible caption by state; the name contains the caption.
  sound: "Son",
  muteSound: "Couper le son",
  soundOff: "Son coupé",
  restoreSound: "Remettre le son",
  soundMuted: "Le son est coupé. Le texte est affiché.",
  noSoundRegion: "Sans le son",
  example: "Exemple",
  exampleRegion: "Exemple du jeu",
  stop: "Terminer",
  stopName: "Terminer le jeu",
  answers: "Réponses",

  // Stage controls.
  start: "C’est parti !",
  help: "Aide",
  check: "Vérifier",
  tryAgain: "Réessayer",
  next: "Continuer",
  finish: "Terminer",

  // Headings (visually small; mainly for parents and screen readers).
  introHeading: "Découverte",
  practiceHeading: "À toi !",
  feedbackPositiveHeading: "Bravo !",
  feedbackRetryHeading: "On essaie encore",
  feedbackInvalidHeading: "Petit souci",
  invalidFr: "Cette réponse n’a pas pu être lue. Essaie encore.",
  helpHeading: "Un indice",

  // Sorting.
  sortTray: "Images à ranger",
  sortTrayEmpty: "Toutes les images sont rangées.",
  sortPlaceIn: (group: string) => `Ranger dans ${group}`,
  sortBackToTray: "Remettre avec les images à ranger",
  // Labels carry their own article (« le chat », « la pomme »): the agreement is on « image ».
  sortPicked: (item: string) => `Image choisie : ${item}. Choisis maintenant où la ranger.`,
  sortPutDown: (item: string) => `Image reposée : ${item}.`,
  sortPlaced: (item: string, group: string) => `Image rangée dans ${group} : ${item}.`,
  sortReturned: (item: string) => `Image remise avec les images à ranger : ${item}.`,
  sortPickFirst: "Choisis d’abord une image.",
  sortAllPlaced: "Tout est rangé. Appuie sur Vérifier.",
  sortNotDone: "Range d’abord toutes les images.",
  sortInGroup: (group: string) => `Rangées dans ${group}`,

  // Quantities: the accessible equivalent of counting the drawing.
  quantityDescription: (count: number, alt: string) => `${count} fois la même image : ${alt}`,

  // Choice.
  choiceSelected: (label: string) => `Réponse choisie : ${label}.`,

  // Ordering.
  orderTray: "Images à mettre en ordre",
  orderSlots: "Les places, dans l’ordre",
  orderEmpty: (place: number, total: number) => `Place ${place} sur ${total}, vide`,
  orderRemove: (item: string, place: number, total: number) => `Retirer ${item}, place ${place} sur ${total}`,
  orderPlaced: (item: string, place: number) => `Image mise à la place ${place} : ${item}.`,
  orderRemoved: (item: string) => `Image retirée : ${item}.`,
  orderAllPlaced: "Toutes les images sont placées. Appuie sur Vérifier.",
  orderNotDone: "Place d’abord toutes les images.",
  undo: "Annuler",

  // Building a collection.
  buildAdd: (item: string, target: string) => `Ajouter ${item} : ${target}`,
  buildRemove: (item: string, target: string) => `Enlever ${item} : ${target}`,
  buildCount: (count: number, target: string) => `${target} : ${count} image${count > 1 ? "s" : ""}.`,
  buildSupplyEmpty: "Il n’y a plus rien à ajouter.",

  // Equal sets.
  equalModel: "Le modèle",

  // Guided practice: participation only, never a judgement.
  guidedDone: "J’ai fini",
  guidedAdult: "Avec un adulte",
  guidedDoneHeading: "C’est fait",

  // Persistence.
  unavailable: "La réponse n’a pas pu être enregistrée. Vérifie la connexion, puis réessaie.",
  resend: "Réessayer l’envoi",
  conflict: "La leçon a repris là où elle en était.",
  mismatch: "Cette leçon a été mise à jour. Recharge la page pour continuer.",
  incoherent: "Cette leçon ne peut pas être reprise pour le moment.",

  // Parent completion (never a mastery claim, never a score).
  completeHeading: "Séance terminée",
  completeParent: "Pour le parent",
  completeLead: "Votre enfant a parcouru toutes les activités de cette leçon.",
  completeSummaryHeading: "Ce qui a été pratiqué",
  completeActivitiesHeading: "Les activités",
  completeNote:
    "Ce n’est ni une note ni une évaluation : c’est un moment d’entraînement. Refaire la leçon un autre jour, ou en parler ensemble, aide à s’en souvenir.",
  completeChildMessage: "Bravo pour ta séance !",
} as const;
