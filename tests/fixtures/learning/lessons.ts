/**
 * FICTIONAL TEST LESSONS (Phase 3C.2) - NOT owner-approved content, NOT a monthly package.
 *
 * Six small representative lessons (PS 2026-10-13 / 10-21 / 10-23, GS 2026-10-20 / 10-21 /
 * 10-22) on REAL eligible dates, each implementing exactly the real coverage-matrix tags of
 * its date, written to the lesson contract (src/shared/contracts/lesson.ts,
 * DAILY_LESSON_SPECIFICATION §2-§4, §11): PS = two micro-blocks, play/creation and story
 * (adult guidance 13 min including rituals, nominal 45 min); GS = three blocks, plus an
 * optional Block 4 that REPLACES time (10-21). Text-and-object lessons: no illustration.
 * Every title starts with « [FICTIF] » and every document carries `contentOrigin:
 * "fictional_fixture"` and the fixture notice; the database refuses them outside a strictly
 * disposable teka_test_* / teka_e2e_* database (migration 0012). They are seeded ONLY by
 * ./seed.ts through the labelled privileged fixture connection of such a database, never by
 * the canonical curriculum import, never into teka_dev.
 *
 * PS 10-13 -> 10-23 is chosen on purpose: TK-PS-TSP-EXS-07 is the focus of 10-13 and a
 * review of 10-23, so a catch-up block of 10-13 inside the 10-23 lesson would duplicate an
 * item already due as a revisit (LATE_START §5): the catch-up refusal is testable.
 */
import { FIXTURE_NOTICE, LESSON_SCHEMA, type LessonContent } from "@/shared/contracts/lesson";

type Link = { tagKind: "focus" | "review" | "observe"; competencyId: string };
type Act = LessonContent["activities"][number];

const FIXTURE = { schema: LESSON_SCHEMA, academicYear: "2026-2027" as const, contentOrigin: "fictional_fixture" as const, fixtureNotice: FIXTURE_NOTICE };

const COMMON = {
  englishParentBridge: { flagged: true as const, text: "Parent note (English, optional): keep the French words short; a brief English gist is fine if the child looks lost." },
  printerFreeVariant: "Tout se fait avec des objets de la maison ; aucune impression n’est nécessaire.",
  fatigueAndStop: "Bâillements, refus répétés ou agitation : raccourcir l’activité en cours, passer à un mouvement ou à une chanson, ou finir par le rituel de clôture. Rien n’est « en retard ».",
  screenUse: "Aucun écran nécessaire pour l’enfant.",
  screenAway: "L’écran sert seulement au parent pour lire le guide ; il reste hors de la vue de l’enfant pendant les activités.",
  limitations: "Pas de vie de classe ni d’évaluation officielle : Teka complète l’école sans la remplacer (SR-COLL).",
};

function ps(date: string, title: string, parts: Omit<LessonContent, "schema" | "lessonId" | "academicYear" | "level" | "date" | "contentOrigin" | "fixtureNotice" | "title" | "segments" | keyof typeof COMMON>): LessonContent {
  return {
    ...FIXTURE,
    ...COMMON,
    lessonId: `TK-LSN-PS-${date}`,
    level: "PS",
    date,
    title: `[FICTIF] ${title}`,
    segments: [
      { name: "Rituel d’ouverture", kind: "ritual", minutes: 2, adultGuided: true },
      { name: "Jeu libre", kind: "free_play", minutes: 10, adultGuided: false },
      { name: "Pause mouvement", kind: "movement", minutes: 5, adultGuided: false },
      { name: "Repos, boisson", kind: "rest", minutes: 5, adultGuided: false },
      { name: "Rituel de clôture", kind: "ritual", minutes: 1, adultGuided: true },
    ],
    ...parts,
  };
}

function gs(date: string, title: string, parts: Omit<LessonContent, "schema" | "lessonId" | "academicYear" | "level" | "date" | "contentOrigin" | "fixtureNotice" | "title" | "segments" | keyof typeof COMMON>): LessonContent {
  return {
    ...FIXTURE,
    ...COMMON,
    lessonId: `TK-LSN-GS-${date}`,
    level: "GS",
    date,
    title: `[FICTIF] ${title}`,
    segments: [
      { name: "Rituel d’ouverture : la date et le plan", kind: "ritual", minutes: 3, adultGuided: true },
      { name: "Pause mouvement ou chanson", kind: "movement", minutes: 4, adultGuided: false },
      { name: "Histoire et clôture", kind: "ritual", minutes: 6, adultGuided: true },
      { name: "Rangement, boisson, déplacements", kind: "transition", minutes: 4, adultGuided: false },
    ],
    ...parts,
  };
}

const act = (index: number, kind: Act["kind"], title: string, minutes: number, competencies: Link[], extra: Partial<Act> = {}): Act => ({
  index,
  kind,
  title,
  minutes,
  optional: false,
  adultGuided: kind !== "play",
  steps: ["Installer le matériel avec l’enfant.", "Montrer une fois, puis laisser l’enfant essayer.", "Nommer en français ce que l’enfant fait."],
  expectedChildAction: "L’enfant manipule, montre ou répond par un mot, un geste ou une phrase.",
  dialogue: [{ parentFr: "Qu’est-ce que tu vois ?", expectedChild: "Un mot ou un geste.", recastFr: "Oui, c’est bien ça : je le dis avec toi." }],
  competencies,
  ...extra,
});

const f = (id: string): Link => ({ tagKind: "focus", competencyId: id });
const r = (id: string): Link => ({ tagKind: "review", competencyId: id });
const o = (id: string): Link => ({ tagKind: "observe", competencyId: id });

export const FICTIONAL_LESSONS: readonly LessonContent[] = [
  ps("2026-10-13", "Devant, derrière : la maison des peluches", {
    goals: [{ fr: "Placer une peluche devant ou derrière un objet", enParentNote: "Front / behind with soft toys." }, { fr: "Compter jusqu’à trois peluches" }],
    childSentence: "Je mets l’ours devant la boîte.",
    competencyLinks: { focus: ["TK-PS-TSP-EXS-07"], review: ["TK-PS-ART-INS-01"], observe: ["TK-PS-LNG-GES-01", "TK-PS-MTH-QTY-03"], readinessChecks: [] },
    entryCheck: "L’enfant montre une peluche quand on la nomme.",
    successIndicators: [{ competencyId: "TK-PS-TSP-EXS-07", indicators: ["Pose la peluche devant la boîte quand on le demande", "Montre « derrière » avec la main"] }],
    materials: [
      { item: "Trois peluches", qty: "3", safety: "Grandes pièces seulement (SR-SMALL)" },
      { item: "Une grande boîte en carton", qty: "1", safety: "Sans agrafes" },
    ],
    preparation: { minutes: 3, steps: ["Poser la boîte au milieu du tapis.", "Garder les peluches dans un panier."] },
    activities: [
      act(1, "micro_block", "Devant ou derrière la boîte", 4, [f("TK-PS-TSP-EXS-07")]),
      act(2, "micro_block", "Une, deux, trois peluches", 3, [o("TK-PS-MTH-QTY-03")]),
      act(3, "play", "La maison des peluches", 12, [o("TK-PS-LNG-GES-01"), r("TK-PS-ART-INS-01")]),
      act(4, "story", "Histoire racontée : l’ours qui se cache", 3, [f("TK-PS-TSP-EXS-07")]),
    ],
    practice: "Pendant le jeu, l’enfant cache et retrouve les peluches en disant « devant » ou « derrière ».",
    embeddedRevision: [{ competencyId: "TK-PS-ART-INS-01", minutes: 2, how: "Taper doucement sur la boîte pour faire « toc toc » avant d’entrer dans la maison." }],
    observation: [{ competencyId: "TK-PS-MTH-QTY-03", watchFor: "Compte-t-il trois peluches en les touchant une à une ?", evidenceScope: "home" }],
    difficultyVariants: { easier: "Une seule position à la fois (devant).", harder: "Ajouter « à côté » avec une quatrième peluche." },
    safety: ["Aucun petit objet ; peluches sans pièces détachables (SR-SMALL)."],
  }),
  ps("2026-10-21", "Le panier des grandes choses", {
    goals: [{ fr: "Nommer trois objets de la maison et dire à quoi ils servent" }, { fr: "Reproduire un motif rouge-bleu-rouge-bleu", enParentNote: "A repeating colour pattern." }],
    childSentence: "La cuillère, c’est pour manger.",
    competencyLinks: { focus: ["TK-PS-VIV-OBJ-03"], review: ["TK-PS-TSP-EXS-03", "TK-PS-LNG-DIS-01", "TK-PS-MTH-MOT-02"], observe: [], readinessChecks: [] },
    entryCheck: "L’enfant montre un objet quand on le nomme.",
    successIndicators: [{ competencyId: "TK-PS-VIV-OBJ-03", indicators: ["Nomme la cuillère, la brosse ou le seau", "Mime à quoi sert l’objet"] }],
    materials: [
      { item: "Grande cuillère en bois, brosse, seau", qty: "1 de chaque", safety: "Objets volumineux seulement (SR-SMALL)" },
      { item: "Gobelets rouges et bleus", qty: "6", safety: "Gobelets en plastique épais" },
    ],
    preparation: { minutes: 4, steps: ["Remplir un panier avec les objets.", "Aligner les gobelets à part."] },
    activities: [
      act(1, "micro_block", "À quoi ça sert ?", 4, [f("TK-PS-VIV-OBJ-03"), r("TK-PS-LNG-DIS-01")]),
      act(2, "micro_block", "Rouge, bleu, rouge, bleu", 3, [r("TK-PS-MTH-MOT-02")]),
      act(3, "play", "Transporter les grandes choses", 12, [r("TK-PS-TSP-EXS-03"), f("TK-PS-VIV-OBJ-03")]),
      act(4, "story", "Histoire : le seau de Petite Pluie", 3, [r("TK-PS-LNG-DIS-01")]),
    ],
    practice: "L’enfant range les objets dans le panier en les nommant.",
    embeddedRevision: [
      { competencyId: "TK-PS-TSP-EXS-03", minutes: 2, how: "Porter le seau vide à deux mains jusqu’au tapis." },
      { competencyId: "TK-PS-LNG-DIS-01", minutes: 2, how: "Demander à l’enfant de dire « encore » ou « fini »." },
      { competencyId: "TK-PS-MTH-MOT-02", minutes: 2, how: "Refaire le motif avec deux gobelets de plus." },
    ],
    observation: [{ competencyId: "TK-PS-VIV-OBJ-03", watchFor: "Nomme-t-il au moins un objet et son usage ?", evidenceScope: "home" }],
    difficultyVariants: { easier: "Deux objets seulement.", harder: "Ajouter un objet inconnu et deviner son usage." },
    safety: ["Objets volumineux, pas de verre ni d’objet coupant (SR-SMALL)."],
  }),
  ps("2026-10-23", "Le livre à l’endroit", {
    goals: [{ fr: "Tenir un livre à l’endroit et tourner les pages" }, { fr: "Écouter et répéter le son « ch »", enParentNote: "Listening to one French sound." }],
    childSentence: "Le livre est à l’endroit.",
    competencyLinks: { focus: ["TK-PS-TSP-EXS-04"], review: ["TK-PS-TSP-EXS-07", "TK-PS-LNG-PHE-01"], observe: [], readinessChecks: [] },
    entryCheck: "L’enfant prend un livre quand on le lui tend.",
    successIndicators: [{ competencyId: "TK-PS-TSP-EXS-04", indicators: ["Retourne un livre présenté à l’envers", "Tourne une page à la fois"] }],
    materials: [{ item: "Deux albums cartonnés", qty: "2", safety: "Pages épaisses" }],
    preparation: { minutes: 2, steps: ["Poser un album à l’envers sur la table."] },
    activities: [
      act(1, "micro_block", "À l’endroit, à l’envers", 4, [f("TK-PS-TSP-EXS-04")]),
      act(2, "micro_block", "Le chat chuchote « ch »", 3, [r("TK-PS-LNG-PHE-01")]),
      act(3, "play", "La bibliothèque de la chambre", 12, [f("TK-PS-TSP-EXS-04"), r("TK-PS-TSP-EXS-07")]),
      act(4, "story", "Lecture partagée d’un album", 3, [f("TK-PS-TSP-EXS-04")]),
    ],
    practice: "L’enfant range les albums debout, à l’endroit, sur une étagère basse.",
    embeddedRevision: [
      { competencyId: "TK-PS-TSP-EXS-07", minutes: 2, how: "Poser l’album devant puis derrière le coussin." },
      { competencyId: "TK-PS-LNG-PHE-01", minutes: 2, how: "Chuchoter « ch » comme un chat qui dort." },
    ],
    observation: [{ competencyId: "TK-PS-TSP-EXS-04", watchFor: "Retourne-t-il seul un livre présenté à l’envers ?", evidenceScope: "home" }],
    difficultyVariants: { easier: "Un seul album, toujours le même.", harder: "Montrer la première page et la dernière." },
    safety: ["Albums cartonnés, aucun petit objet."],
  }),
  gs("2026-10-20", "Raconter ce que l’autre a fait", {
    goals: [{ fr: "Décrire en une phrase ce qu’un adulte a fait" }, { fr: "Dicter un court message à l’adulte", enParentNote: "The child dictates; the parent writes." }],
    childSentence: "Papa a rangé les chaussures.",
    competencyLinks: {
      focus: [],
      review: ["TK-GS-TSP-ENV-01", "TK-GSB-LNG-ORE-03", "TK-GSB-LNG-ORE-05"],
      observe: ["TK-GS-PHY-EQU-01", "TK-GS-LNG-DIS-01"],
      readinessChecks: [
        { competencyId: "TK-GSB-LNG-ORE-03", ifNotYetSeen: "L’adulte propose le début de la phrase et l’enfant la termine." },
        { competencyId: "TK-GSB-LNG-ORE-05", ifNotYetSeen: "L’adulte suit la ligne avec le doigt de l’enfant, de gauche à droite." },
      ],
    },
    entryCheck: "L’enfant répète une phrase courte entendue.",
    successIndicators: [],
    materials: [
      { item: "Feuille et crayon pour l’adulte", qty: "1", safety: "Crayon gardé par l’adulte" },
      { item: "Coussins pour un parcours", qty: "4", safety: "Sol dégagé, pas de meuble à escalader" },
    ],
    preparation: { minutes: 5, steps: ["Placer les coussins en ligne.", "Préparer la feuille de dictée."] },
    activities: [
      act(1, "block", "Qu’a fait l’autre ?", 10, [o("TK-GS-LNG-DIS-01"), r("TK-GSB-LNG-ORE-03")]),
      act(2, "block", "Le parcours des coussins", 9, [o("TK-GS-PHY-EQU-01"), r("TK-GS-TSP-ENV-01")]),
      act(3, "block", "Relire la dictée du doigt", 9, [r("TK-GSB-LNG-ORE-05"), r("TK-GSB-LNG-ORE-03")]),
    ],
    practice: "L’enfant raconte le parcours à une autre personne de la maison.",
    embeddedRevision: [
      { competencyId: "TK-GS-TSP-ENV-01", minutes: 2, how: "Nommer la cuisine, la cour et l’entrée pendant le parcours." },
      { competencyId: "TK-GSB-LNG-ORE-03", minutes: 3, how: "Mémoriser la phrase avant de la dicter." },
      { competencyId: "TK-GSB-LNG-ORE-05", minutes: 2, how: "Suivre la ligne du doigt, de gauche à droite." },
    ],
    observation: [
      { competencyId: "TK-GS-LNG-DIS-01", watchFor: "Décrit-il l’action avec un verbe au passé ?", evidenceScope: "home" },
      { competencyId: "TK-GS-PHY-EQU-01", watchFor: "Enchaîne-t-il deux actions sur le parcours sans tomber ?", evidenceScope: "home" },
    ],
    difficultyVariants: { easier: "Une seule action à décrire.", harder: "Deux actions reliées par « puis »." },
    safety: ["Parcours au sol uniquement, aucun meuble à escalader."],
  }),
  gs("2026-10-21", "La vie d’un haricot", {
    goals: [{ fr: "Remettre en ordre les étapes de la vie d’une plante" }, { fr: "Suivre du regard le message relu par l’adulte" }],
    childSentence: "D’abord la graine, ensuite la pousse.",
    competencyLinks: {
      focus: ["TK-GS-LNG-ORE-03"],
      review: ["TK-GSB-LNG-PHM-03", "TK-GS-MTH-QTY-01"],
      observe: ["TK-GS-VIV-ANI-02"],
      readinessChecks: [{ competencyId: "TK-GSB-LNG-PHM-03", ifNotYetSeen: "Dire la comptine lentement, une ligne à la fois, avec l’adulte." }],
    },
    entryCheck: "L’enfant reconnaît une graine et une feuille.",
    successIndicators: [{ competencyId: "TK-GS-LNG-ORE-03", indicators: ["Suit du doigt la ligne relue", "S’arrête au bon mot quand l’adulte s’arrête"] }],
    materials: [
      { item: "Quatre cartes dessinées par l’adulte (graine, pousse, plante, fleur)", qty: "4", safety: "Garder les vraies graines loin d’un frère ou d’une sœur de PS" },
      { item: "Haricots secs", qty: "10", safety: "Petits objets : supervision, recompter après" },
    ],
    preparation: { minutes: 6, steps: ["Dessiner les quatre cartes.", "Compter dix haricots dans un bol."] },
    activities: [
      act(1, "block", "Le message du haricot", 10, [f("TK-GS-LNG-ORE-03"), r("TK-GSB-LNG-PHM-03")]),
      act(2, "block", "Les étapes en ordre", 7, [o("TK-GS-VIV-ANI-02")]),
      act(3, "block", "Dix haricots, deux tas", 6, [r("TK-GS-MTH-QTY-01")]),
      act(4, "block", "Bloc 4 facultatif : planter un haricot", 5, [o("TK-GS-VIV-ANI-02")], { optional: true }),
    ],
    practice: "L’enfant raconte les étapes en posant les cartes dans l’ordre.",
    embeddedRevision: [
      { competencyId: "TK-GSB-LNG-PHM-03", minutes: 2, how: "Dire une comptine aux sons proches avant la relecture." },
      { competencyId: "TK-GS-MTH-QTY-01", minutes: 3, how: "Écarter les haricots : il y en a toujours dix." },
    ],
    observation: [{ competencyId: "TK-GS-VIV-ANI-02", watchFor: "Range-t-il les quatre étapes dans l’ordre ?", evidenceScope: "home" }],
    difficultyVariants: { easier: "Trois cartes seulement.", harder: "Ajouter la carte « nouvelle graine »." },
    safety: ["Haricots secs : petits objets, loin d’un enfant de PS, recompter à la fin."],
  }),
  gs("2026-10-22", "Rimes et voix de géant", {
    goals: [{ fr: "Trouver deux mots qui riment" }, { fr: "Inventer une voix pour un personnage", enParentNote: "Playful voices; no performance pressure." }],
    childSentence: "Bateau rime avec gâteau.",
    competencyLinks: {
      focus: ["TK-GS-LNG-PHM-02"],
      review: ["TK-GSB-MTH-QTY-04", "TK-GS-MTH-QTY-02"],
      observe: ["TK-GS-ART-VOX-01"],
      readinessChecks: [{ competencyId: "TK-GSB-MTH-QTY-04", ifNotYetSeen: "Compter jusqu’à six objets avec l’adulte avant d’en ajouter un." }],
    },
    entryCheck: "L’enfant répète deux mots qui finissent pareil.",
    successIndicators: [{ competencyId: "TK-GS-LNG-PHM-02", indicators: ["Trouve un mot qui rime avec « bateau »", "Dit si deux mots riment ou non"] }],
    materials: [{ item: "Six bouchons de bouteille", qty: "6", safety: "Petits objets : supervision, recompter après" }],
    preparation: { minutes: 2, steps: ["Préparer une liste de six mots qui riment."] },
    activities: [
      act(1, "block", "Le panier des rimes", 10, [f("TK-GS-LNG-PHM-02")]),
      act(2, "block", "Un de plus", 9, [r("TK-GSB-MTH-QTY-04"), r("TK-GS-MTH-QTY-02")]),
      act(3, "block", "La voix du géant et de la souris", 9, [o("TK-GS-ART-VOX-01"), f("TK-GS-LNG-PHM-02")]),
    ],
    practice: "L’enfant chante une rime avec la voix du géant.",
    embeddedRevision: [
      { competencyId: "TK-GSB-MTH-QTY-04", minutes: 2, how: "Compter six bouchons avant d’en ajouter un." },
      { competencyId: "TK-GS-MTH-QTY-02", minutes: 3, how: "Ajouter un bouchon : quel nombre vient après ?" },
    ],
    observation: [{ competencyId: "TK-GS-ART-VOX-01", watchFor: "Invente-t-il une voix différente pour chaque personnage ?", evidenceScope: "home" }],
    difficultyVariants: { easier: "Choisir entre deux mots proposés.", harder: "Inventer une rime avec un mot nouveau." },
    safety: ["Bouchons : petits objets, loin d’un enfant de PS, recompter à la fin."],
  }),
];

/** A deliberately CHANGED copy (newer revision tests): same slot, other title and first step. */
export function revisedCopy(lesson: LessonContent, label: string): LessonContent {
  const copy = structuredClone<LessonContent>(lesson);
  copy.title = `${lesson.title} (${label})`;
  copy.activities[0]!.steps = [`Version révisée (${label}) : montrer une fois.`, ...copy.activities[0]!.steps.slice(1)];
  return copy;
}
