/**
 * French copy of the tutorial. A clip is offered only when its manifest transcript equals the
 * sentence here, character for character (apostrophes and spaces included).
 */
export const TUTORIAL_COPY = {
  title: "Apprendre la souris",
  guide: {
    move: "Pose ta main sur la souris. Fais glisser la souris jusqu'à l'étoile.",
    click: "Maintenant, appuie sur le bouton de la souris pour attraper le ballon.",
    drag: "Fais glisser l’étoile jusqu’au panier. Garde le bouton appuyé, puis lâche.",
    doneMouse: "Bravo ! Tu sais utiliser la souris. On peut jouer !",
    doneOther: "Bravo, tu as terminé ! Tu pourras essayer avec une souris.",
  },
  success: "Bravo !",
  picked: "L’étoile est choisie. Choisis maintenant le panier.",
  pickFirst: "Choisis d’abord l’étoile.",
  alternative: "Sans souris : touche l’écran, ou utilise la touche Tab puis la touche Entrée.",
  skip: "Passer",
  play: "On joue !",
  replay: "Recommencer",
  home: "Changer d'enfant",
  star: "Étoile",
  balloon: "Ballon",
  basket: "Panier",
  mouseAlt: "Une souris d’ordinateur",
  mouseButtonAlt: "Le bouton gauche de la souris est en orange",
  clickWord: "clic !",
  sound: "Son",
  soundListen: "Son : écouter la consigne",
  soundStop: "Son : arrêter",
  soundRegion: "Le son",
  soundMissing: "Le son n’est pas disponible. Voici la consigne :",
  soundFailed: "Le son n’a pas pu être lu. Voici la consigne :",
  soundRetry: "Réessayer",
} as const;
