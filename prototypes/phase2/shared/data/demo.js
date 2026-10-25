/* Fictional demonstration content for the Phase 2 design prototype.
   NOTHING here is an accepted monthly lesson, an authored lesson package or
   real child progress. Excerpts are short illustrative UI samples; their
   competency links reuse ids from the accepted coverage matrix row of the
   displayed date only to show how linking would look. Identities: DEMO-PS,
   DEMO-GS. Demonstration date: Monday 2026-10-26 (fictional "today"). */
window.TEKA_DATA = window.TEKA_DATA || {};
window.TEKA_DATA.demo = (function () {
  var PS_SHAPE = function (a1, a2, a3, a4) {
    return [
      { label: "Rituel d'ouverture", min: 2, kind: 'guided' },
      { label: a1, min: 4, kind: 'guided', activity: 1 },
      { label: 'Jeu libre', min: 10, kind: 'free' },
      { label: 'Pause mouvement', min: 5, kind: 'free' },
      { label: a2, min: 3, kind: 'guided', activity: 2 },
      { label: a3, min: 12, kind: 'free', activity: 3 },
      { label: 'Repos et boisson', min: 5, kind: 'rest' },
      { label: a4, min: 3, kind: 'guided', activity: 4 },
      { label: 'Rituel de fin', min: 1, kind: 'guided' }
    ];
  };
  var GS_SHAPE = function (a1, a2, a3, a4) {
    return [
      { label: "Rituel d'ouverture", min: 3, kind: 'guided' },
      { label: a1, min: 10, kind: 'guided', activity: 1 },
      { label: 'Pause mouvement', min: 4, kind: 'free' },
      { label: a2, min: 9, kind: 'guided', activity: 2 },
      { label: a3, min: 9, kind: 'guided', activity: 3 },
      { label: a4, min: 6, kind: 'guided', activity: 4 },
      { label: 'Transitions et eau', min: 4, kind: 'rest' }
    ];
  };

  var lessons = {
    'PS:2026-10-26': {
      level: 'PS', date: '2026-10-26', demoId: 'DEMO-PS-A', title: 'Trois grands cubes',
      summary: 'Compter jusqu’à trois, jouer avec sa voix et retrouver le personnage d’une histoire.',
      child: "Aujourd'hui, on joue avec trois grands cubes et avec notre voix.",
      goals: [
        { fr: "Compter jusqu'à trois avec de grands cubes.", en: 'Count up to three with big blocks; a finger answer counts.' },
        { fr: 'Jouer avec sa voix : tout doux, puis plus fort.', en: 'Play with the voice: very soft, then louder (no shouting).' },
        { fr: "Retrouver le personnage de l'histoire et le montrer.", en: 'Find and point to the story character.' }
      ],
      links: [
        { id: 'TK-PS-ART-ECO-01', role: 'focus' }, { id: 'TK-PS-MTH-QTY-03', role: 'revisit' },
        { id: 'TK-PS-LNG-CMP-01', role: 'revisit' }, { id: 'TK-PS-ART-VOX-01', role: 'observe' }
      ],
      budget: { total: 45, guided: 13, guidedMax: 15 },
      shape: PS_SHAPE('Voix douce, voix forte', 'Un, deux, trois cubes', 'Les cubes dansent', 'Où est le petit ours ?'),
      materials: [
        { item: '3 grands cubes, boîtes ou briques', short: '3 grands cubes', note: 'plus gros que le poing : pas de petites pièces' },
        { item: "Un livre d'images ou un doudou", short: 'Un livre ou un doudou', note: "pour l'histoire" },
        { item: 'Un petit espace dégagé', short: 'Un espace dégagé', note: 'pour danser sans se cogner' },
        { item: "Un verre d'eau", short: "Un verre d'eau", note: 'pour la pause' }
      ],
      prep: { min: 5, steps: ['Posez les trois cubes dans un panier, hors de vue.', 'Dégagez un petit espace au sol.', "Choisissez l'histoire ou le doudou."] },
      safety: ["Grands objets seulement pour la PS : rien qui passe dans un rouleau de papier toilette.", 'Espace dégagé, sol non glissant, adulte présent tout le temps.'],
      screen: "L'écran sert à vous préparer. Pendant le jeu, posez le téléphone.",
      printerFree: "Rien à imprimer : trois coussins, trois boîtes ou trois chaussures font aussi l'affaire.",
      fatigue: "Si l'enfant fatigue : arrêtez la danse, gardez l'histoire s'il ou elle la demande, puis le rituel de fin.",
      activities: [
        {
          n: 1, title: 'Voix douce, voix forte', kind: 'guided', min: 4, ritual: "Commencez par le rituel d'ouverture (2 min) : « Bonjour ! On commence. »",
          aim: 'Jouer avec la voix : parler tout doucement, puis plus fort.',
          steps: ['Chuchotez une phrase, puis redites-la plus fort, sans crier.', "Invitez l'enfant à faire comme vous.", 'Changez souvent : doux, fort, doux.'],
          dialogue: [
            { p: 'Écoute… je parle tout doucement.', c: "L'enfant chuchote, rit ou regarde.", r: 'Oui ! Tout doucement.' },
            { p: 'Et maintenant, plus fort : bonjour !', c: '« Bonjour ! »', r: 'Bravo, tu dis bonjour bien fort !' }
          ],
          tip: 'Une réponse sans paroles compte : un geste, un sourire, un chuchotement.',
          en: 'Whisper, then speak louder (not shouting). At first the child may only listen; that is fine.',
          serves: ['TK-PS-ART-VOX-01'], after: 'Ensuite : jeu libre (10 min) puis pause mouvement (5 min). Vous commentez en français, sans diriger.', media: null
        },
        {
          n: 2, title: 'Un, deux, trois cubes', kind: 'guided', min: 3,
          aim: 'Compter trois grands cubes en les touchant.',
          steps: ["Posez les cubes un par un devant l'enfant.", 'Comptez en touchant chaque cube.', 'Demandez combien il y en a. Une réponse avec les doigts est une vraie réponse.'],
          dialogue: [
            { p: 'Un cube… encore un… et encore un !', c: "L'enfant touche les cubes.", r: 'Un, deux, trois.' },
            { p: 'Il y en a combien ?', c: '« Trois ! » ou trois doigts levés', r: 'Oui, il y a trois cubes.' }
          ],
          variants: { easier: 'Commencez avec deux cubes.', harder: "Ajoutez un quatrième cube si l'enfant en a envie." },
          en: 'Count while touching each block. Do not push beyond four: it is not a PS target.',
          serves: ['TK-PS-MTH-QTY-03'], media: 'cubes'
        },
        {
          n: 3, title: 'Les cubes dansent', kind: 'free', min: 12,
          aim: "Bouger avec la musique, s'arrêter quand elle s'arrête, puis construire librement.",
          steps: ["Chantez ou fredonnez : l'enfant danse.", "Quand vous arrêtez de chanter, tout le monde devient statue.", "Puis l'enfant construit avec les cubes ; vous commentez ce qu'il ou elle fait."],
          dialogue: [
            { p: 'Écoute la musique… on danse !', c: "L'enfant danse.", r: 'Tu danses vite, comme la musique !' },
            { p: "Stop ! On s'arrête.", c: "L'enfant s'arrête.", r: 'Tu es une statue !' }
          ],
          tip: "C'est un temps de jeu : vous jouez avec l'enfant, ce n'est pas une leçon.",
          en: 'Sing or hum any song you know. When you stop singing, everyone freezes. Then free building.',
          serves: ['TK-PS-ART-ECO-01'], after: 'Ensuite : repos et boisson (5 min).', media: null
        },
        {
          n: 4, title: 'Où est le petit ours ?', kind: 'guided', min: 3, ritual: 'Terminez par le rituel de fin (1 min).',
          aim: "Retrouver le personnage de l'histoire et le montrer.",
          steps: ["Racontez une petite histoire avec un livre d'images ou un doudou.", "Demandez où est le personnage : l'enfant le montre.", 'Rituel de fin : « C\'est fini. »'],
          dialogue: [
            { p: 'Regarde, voilà le petit ours. Où est le petit ours ?', c: "L'enfant montre : « Là ! »", r: "Oui, le petit ours est là, sous l'arbre." },
            { p: "C'est fini. Bravo ! Qu'est-ce que tu as fait ?", c: '« Les cubes ! »', r: 'Oui, tu as compté trois cubes.' }
          ],
          en: 'Any picture book works. If the child is lost: one short English sentence, then the French again.',
          serves: ['TK-PS-LNG-CMP-01'], media: null
        }
      ],
      observe: [
        { id: 'TK-PS-ART-VOX-01', watch: "L'enfant change sa voix : tout doux, puis plus fort.", planned: true },
        { id: 'TK-PS-ART-ECO-01', watch: "L'enfant s'arrête quand la musique s'arrête.", planned: false }
      ]
    },

    'PS:2026-10-22': {
      level: 'PS', date: '2026-10-22', demoId: 'DEMO-PS-B', title: 'Comptines et équilibre',
      child: 'On chante une comptine et on marche comme un petit chat.',
      goals: [
        { fr: 'Dire une comptine avec les gestes.', en: 'Say a rhyme with its gestures.' },
        { fr: 'Marcher en équilibre sur une ligne au sol.', en: 'Walk along a line on the floor.' }
      ],
      links: [{ id: 'TK-PS-ART-VOX-03', role: 'focus' }, { id: 'TK-PS-LNG-DIS-04', role: 'revisit' }, { id: 'TK-PS-PHY-EQU-01', role: 'observe' }],
      budget: { total: 45, guided: 13, guidedMax: 15 },
      shape: PS_SHAPE('La comptine des doigts', 'Marcher comme un chat', 'Le chemin des coussins', "L'histoire du petit chat"),
      materials: [{ item: 'Un ruban ou une corde posée au sol', note: 'la ligne à suivre' }, { item: 'Deux ou trois coussins', note: 'posés à plat' }, { item: "Un livre d'images", note: "pour l'histoire" }],
      prep: { min: 4, steps: ['Posez le ruban au sol.', 'Placez les coussins à plat, loin des meubles.'] },
      safety: ['Tout se passe au sol : on ne monte sur aucun meuble.', 'Adulte à portée de main pendant le parcours.'],
      screen: "L'écran sert à vous préparer. Pendant le jeu, posez le téléphone.",
      printerFree: 'Rien à imprimer.', fatigue: "Si l'enfant fatigue, gardez la comptine et l'histoire.",
      activities: [
        { n: 1, title: 'La comptine des doigts', kind: 'guided', min: 4, aim: 'Dire une comptine connue avec les gestes.', steps: ['Dites une comptine que vous connaissez, avec les gestes.', "Laissez l'enfant vous rejoindre quand il ou elle veut."], dialogue: [{ p: 'On chante ensemble ? On fait les gestes.', c: "L'enfant fait les gestes.", r: 'Oui ! Et maintenant tout doucement.' }], en: 'Any traditional French rhyme you know. Gestures first, words later.', serves: ['TK-PS-ART-VOX-03', 'TK-PS-LNG-DIS-04'], media: null },
        { n: 2, title: 'Marcher comme un chat', kind: 'guided', min: 3, aim: 'Marcher doucement sur une ligne au sol.', steps: ['Montrez comment marcher sur le ruban, doucement.', "L'enfant essaie ; vous restez à côté."], dialogue: [{ p: 'Tu marches comme un petit chat, tout doucement, sur la ligne.', c: "L'enfant marche.", r: 'Tu marches sur la ligne. Bravo !' }], en: 'Floor level only. Stay within arm\'s reach.', serves: ['TK-PS-PHY-EQU-01'], media: null },
        { n: 3, title: 'Le chemin des coussins', kind: 'free', min: 12, aim: 'Parcours libre au sol.', steps: ["L'enfant invente son chemin entre les coussins.", 'Vous commentez en français : « Tu passes à côté ! »'], dialogue: [{ p: 'Où vas-tu, petit chat ?', c: '« Là ! »', r: 'Tu vas sur le coussin bleu.' }], en: 'Child-led play; describe what the child does in French.', serves: [], media: null },
        { n: 4, title: "L'histoire du petit chat", kind: 'guided', min: 3, aim: "Écouter une petite histoire et montrer le personnage.", steps: ["Racontez une histoire de chat.", 'Rituel de fin.'], dialogue: [{ p: 'Où est le petit chat ?', c: "L'enfant montre.", r: 'Oui, il est là !' }], en: 'Keep it short.', serves: [], media: null }
      ],
      observe: [{ id: 'TK-PS-PHY-EQU-01', watch: 'Garde son équilibre en marchant sur la ligne.', planned: true }]
    },

    'PS:2026-10-21': {
      level: 'PS', date: '2026-10-21', demoId: 'DEMO-PS-C', title: 'La cuillère et le bol',
      child: 'On découvre à quoi servent les objets de la cuisine.',
      goals: [{ fr: 'Nommer trois objets de la cuisine et dire à quoi ils servent.', en: 'Name three kitchen objects and what they are for.' }],
      links: [{ id: 'TK-PS-VIV-OBJ-03', role: 'focus' }, { id: 'TK-PS-TSP-EXS-03', role: 'revisit' }, { id: 'TK-PS-LNG-DIS-01', role: 'revisit' }, { id: 'TK-PS-MTH-MOT-02', role: 'revisit' }],
      budget: { total: 45, guided: 13, guidedMax: 15 },
      shape: PS_SHAPE('À quoi ça sert ?', 'Cuillère, bol, cuillère', 'Les grandes boîtes', 'Une histoire de cuisine'),
      materials: [{ item: 'Une grande cuillère en bois, un bol en plastique', note: 'objets incassables' }, { item: 'Deux grandes boîtes vides', note: 'à porter' }],
      prep: { min: 3, steps: ['Réunissez les objets sur une table basse.'] },
      safety: ['Objets incassables, pas de couteau.'], screen: "L'écran sert à vous préparer.", printerFree: 'Rien à imprimer.', fatigue: "Gardez l'histoire si l'enfant fatigue.",
      activities: [
        { n: 1, title: 'À quoi ça sert ?', kind: 'guided', min: 4, aim: 'Nommer un objet et son usage.', steps: ['Montrez la cuillère : « Avec la cuillère, je mange. »'], dialogue: [{ p: 'La cuillère, ça sert à quoi ?', c: "L'enfant mime : il mange.", r: 'Oui, avec la cuillère, on mange.' }], en: 'Name, then show the use.', serves: ['TK-PS-VIV-OBJ-03'], media: null },
        { n: 2, title: 'Cuillère, bol, cuillère', kind: 'guided', min: 3, aim: 'Reproduire une suite simple.', steps: ['Alignez cuillère, bol, cuillère, bol.'], dialogue: [{ p: 'Et après ?', c: '« Bol ! »', r: 'Oui, après la cuillère, le bol.' }], en: 'A simple repeating pattern.', serves: ['TK-PS-MTH-MOT-02'], media: null },
        { n: 3, title: 'Les grandes boîtes', kind: 'free', min: 12, aim: 'Porter et ranger de grandes boîtes.', steps: ["L'enfant transporte les boîtes ; vous commentez."], dialogue: [{ p: 'Tu portes la grande boîte !', c: '« Lourd ! »', r: 'Oui, elle est lourde.' }], en: 'Free play.', serves: ['TK-PS-TSP-EXS-03'], media: null },
        { n: 4, title: 'Une histoire de cuisine', kind: 'guided', min: 3, aim: 'Écouter une petite histoire.', steps: ['Histoire courte, puis rituel de fin.'], dialogue: [{ p: "C'est fini. Qu'est-ce que tu as fait ?", c: '« La cuillère ! »', r: 'Oui, tu as trouvé la cuillère.' }], en: 'Short story.', serves: ['TK-PS-LNG-DIS-01'], media: null }
      ],
      observe: [{ id: 'TK-PS-VIV-OBJ-03', watch: "Nomme l'objet ou montre son usage.", planned: false }]
    },

    'GS:2026-10-26': {
      level: 'GS', date: '2026-10-26', demoId: 'DEMO-GS-A', title: 'Le petit jardinier',
      summary: 'Jouer un personnage, arroser une vraie plante et dessiner des sons longs et courts.',
      child: "Aujourd'hui, tu es le jardinier : tu prends soin d'une petite plante.",
      goals: [
        { fr: 'Jouer un personnage avec sa voix et son corps.', en: 'Play a character using voice and body.' },
        { fr: "Prendre soin d'une plante : arroser juste ce qu'il faut.", en: 'Care for a plant: just enough water, close the tap.' },
        { fr: 'Dessiner des sons longs et des sons courts.', en: 'Draw long and short sounds with an invented code.' }
      ],
      links: [
        { id: 'TK-GS-ART-PRA-02', role: 'focus' }, { id: 'TK-GS-VIV-MAT-04', role: 'revisit' },
        { id: 'TK-GS-ART-ECO-01', role: 'revisit' }, { id: 'TK-GS-LNG-PHE-01', role: 'revisit' }
      ],
      budget: { total: 45, guided: 37, guidedMax: 45 },
      shape: GS_SHAPE('Le jardinier et la plante', "Arroser juste ce qu'il faut", 'Dessiner la musique de la pluie', "L'histoire de la graine"),
      materials: [
        { item: 'Une petite plante en pot', short: 'Une plante en pot', note: 'ou une jeune pousse' },
        { item: 'Un arrosoir ou un gobelet', short: 'Un arrosoir ou un gobelet', note: "un peu d'eau seulement" },
        { item: 'Un chapeau ou un foulard', short: 'Un chapeau ou un foulard', note: 'le costume du jardinier' },
        { item: 'Une feuille et des crayons', short: 'Une feuille et des crayons', note: 'pour le code des sons' },
        { item: 'Un coussin', short: 'Un coussin', note: 'pour cacher les sons' }
      ],
      prep: { min: 6, steps: ['Posez la plante sur un plateau ou près de l\'évier.', "Remplissez l'arrosoir à moitié.", 'Préparez la feuille et les crayons.'] },
      safety: ["Essuyez l'eau renversée tout de suite pour ne pas glisser.", "Les petits objets restent hors de portée de l'enfant de PS."],
      screen: "L'écran sert à vous préparer. Pendant le jeu, posez le téléphone.",
      printerFree: 'Rien à imprimer : le code des sons se dessine sur une feuille quelconque.',
      fatigue: "Si l'enfant fatigue : raccourcissez le bloc 3 et gardez l'histoire.",
      activities: [
        {
          n: 1, title: 'Le jardinier et la plante', kind: 'guided', min: 10, ritual: "Rituel d'ouverture (3 min) : « Bonjour ! Aujourd'hui, nous sommes lundi. D'abord on joue, ensuite on arrose, après on dessine. »",
          aim: 'Jouer un personnage avec une voix et une posture adaptées.',
          steps: ["L'enfant met le chapeau : c'est le jardinier. Vous êtes la petite plante.", 'La plante parle avec une toute petite voix ; le jardinier lui répond.', "Échangez les rôles. L'enfant choisit son personnage."],
          dialogue: [
            { p: "(petite voix) J'ai soif… Un peu d'eau, s'il te plaît !", c: "« Voilà de l'eau ! »", r: "Voilà de l'eau, petite plante !" },
            { p: 'Et quand il y a du vent, comment fait la plante ?', c: '« Ouuuh… »', r: 'Oui, un son long : ouuuuh !' }
          ],
          en: 'Pretend play: the child is the gardener, you are the little plant. Swap roles; the child chooses.',
          serves: ['TK-GS-ART-PRA-02', 'TK-GS-LNG-PHE-01'], after: 'Ensuite : pause mouvement (4 min). On pousse comme une plante, du sol jusqu\'au ciel.', media: null
        },
        {
          n: 2, title: "Arroser juste ce qu'il faut", kind: 'guided', min: 9,
          aim: "Prendre soin d'une vraie plante et fermer le robinet.",
          steps: ["Montrez la plante et l'arrosoir.", "L'enfant touche la terre : sèche ou mouillée ?", "L'enfant arrose un peu, puis ferme le robinet."],
          dialogue: [
            { p: 'Touche la terre. Elle est sèche ou mouillée ?', c: '« Sèche ! »', r: "Elle est sèche : la plante a besoin d'un peu d'eau." },
            { p: 'Un petit peu, pas trop. Qui ferme le robinet ?', c: '« Moi ! Je ferme le robinet. »', r: "Bravo : tu fermes le robinet, on garde l'eau." }
          ],
          en: 'Real plant, small amount of water. The aim is the habit (just enough water, closing the tap).',
          serves: ['TK-GS-VIV-MAT-04'], media: 'seedling'
        },
        {
          n: 3, title: 'Dessiner la musique de la pluie', kind: 'guided', min: 9,
          aim: 'Inventer un code pour dessiner des sons longs et courts.',
          steps: ['Cachez-vous derrière le coussin : faites un son long (le vent) ou court (la pluie).', "L'enfant invente un code : un trait pour un son long, un point pour un son court.", "Échangez : l'enfant fait les sons, vous dessinez."],
          dialogue: [
            { p: "Écoute bien… C'est un son long ou un son court ?", c: '« Long ! »', r: "Oui, c'est long. Tu le dessines comment ?" },
            { p: 'Pourquoi as-tu fait des points ?', c: "« Parce que c'est la pluie, tic, tic ! »", r: 'Les points, ce sont les sons courts de la pluie.' }
          ],
          en: 'You make sounds hidden behind a cushion; the child draws a code and explains it.',
          serves: ['TK-GS-ART-ECO-01', 'TK-GS-LNG-PHE-01'], media: null
        },
        {
          n: 4, title: "L'histoire de la graine", kind: 'guided', min: 6, ritual: "Clôture : l'enfant raconte la séance à quelqu'un de la maison.",
          aim: "Écouter une histoire et dire ce qui s'est passé d'abord, puis ensuite.",
          steps: ["Racontez une histoire simple de graine qui pousse.", "Demandez ce qui s'est passé d'abord, puis ensuite.", "L'enfant raconte la séance à quelqu'un de la maison."],
          dialogue: [
            { p: "Qu'est-ce qui s'est passé d'abord ?", c: '« La graine dort dans la terre. »', r: "D'abord, la graine dort dans la terre. Et ensuite ?" },
            { p: "Raconte à quelqu'un de la maison ce que nous avons fait.", c: "« J'ai arrosé la plante ! »", r: 'Oui, et tu as aussi dessiné la pluie.' }
          ],
          en: 'A simple told story is enough. Retelling to someone else is the closing ritual.',
          serves: [], media: null
        }
      ],
      observe: [{ id: 'TK-GS-ART-PRA-02', watch: 'Joue un personnage avec une voix et une posture adaptées.', planned: false }]
    },

    'GS:2026-10-22': {
      level: 'GS', date: '2026-10-22', demoId: 'DEMO-GS-B', title: 'Les mots qui riment',
      child: 'On cherche des mots qui riment et on joue avec les nombres.',
      goals: [{ fr: 'Entendre si deux mots riment.', en: 'Hear whether two words rhyme.' }, { fr: 'Dire le nombre qui vient après, quand on ajoute un.', en: 'Say the next number when adding one.' }],
      links: [{ id: 'TK-GS-LNG-PHM-02', role: 'focus' }, { id: 'TK-GS-MTH-QTY-02', role: 'revisit' }, { id: 'TK-GSB-MTH-QTY-04', role: 'readiness' }, { id: 'TK-GS-ART-VOX-01', role: 'observe' }],
      readiness: { id: 'TK-GSB-MTH-QTY-04', check: 'Pendant le rituel, comptez ensemble six pas.', ifNot: 'Si ce n\'est pas encore là : au bloc 2, restez jusqu\'à six (variante plus simple). Cela n\'empêche pas de participer.' },
      budget: { total: 45, guided: 37, guidedMax: 45 },
      shape: GS_SHAPE('Chasse aux rimes', 'Un de plus, un de moins', 'Voix de robot, voix de souris', 'Histoire et clôture'),
      materials: [{ item: 'Dix cuillères', note: "hors de portée de l'enfant de PS, à recompter après" }, { item: "Un livre d'images", note: "pour l'histoire" }],
      prep: { min: 3, steps: ['Comptez les cuillères et posez-les dans un bol.'] },
      safety: ["Petits objets sous surveillance, rangés à la fin."], screen: "L'écran sert à vous préparer.", printerFree: 'Rien à imprimer.', fatigue: 'Raccourcissez le bloc 3 si besoin.',
      activities: [
        { n: 1, title: 'Chasse aux rimes', kind: 'guided', min: 10, ritual: 'Rituel : comptez ensemble six pas (vérification rapide).', aim: 'Entendre si deux mots finissent pareil.', steps: ['Dites deux mots : « bateau, gâteau ».', "L'enfant dit si ça rime.", 'Cherchez ensemble un mot qui rime avec « chat ».'], dialogue: [{ p: 'Écoute : bateau, gâteau. Ça rime ?', c: '« Oui ! »', r: 'Oui, bateau et gâteau finissent pareil.' }], en: 'Rhyme = same ending sound. Silly words are welcome.', serves: ['TK-GS-LNG-PHM-02'], media: null },
        { n: 2, title: 'Un de plus, un de moins', kind: 'guided', min: 9, aim: 'Ajouter une cuillère et dire le nombre suivant.', steps: ['Posez cinq cuillères.', "Ajoutez-en une : l'enfant dit combien."], dialogue: [{ p: "J'ajoute une cuillère. Il y en a combien maintenant ?", c: '« Six ! »', r: 'Oui, cinq et encore une, ça fait six.' }], variants: { easier: "Restez jusqu'à six.", harder: "Allez jusqu'à dix, puis enlevez une cuillère." }, en: 'One more = the next number.', serves: ['TK-GS-MTH-QTY-02', 'TK-GSB-MTH-QTY-04'], media: null },
        { n: 3, title: 'Voix de robot, voix de souris', kind: 'guided', min: 9, aim: 'Inventer des voix.', steps: ["L'enfant parle comme un robot, puis comme une petite souris."], dialogue: [{ p: 'Et le robot, comment parle-t-il ?', c: '« Bon-jour-je-suis-un-ro-bot »', r: 'Quelle voix de robot !' }], en: 'Free vocal play.', serves: ['TK-GS-ART-VOX-01'], media: null },
        { n: 4, title: 'Histoire et clôture', kind: 'guided', min: 6, aim: 'Écouter et raconter.', steps: ['Lisez une histoire courte.', "L'enfant raconte la séance à quelqu'un de la maison."], dialogue: [{ p: "Qu'est-ce que tu as préféré ?", c: '« Le robot ! »', r: 'Tu as préféré la voix du robot.' }], en: 'Closing ritual.', serves: [], media: null }
      ],
      observe: [{ id: 'TK-GS-ART-VOX-01', watch: 'Invente des voix différentes et les varie.', planned: true }]
    }
  };

  /* Fictional seed state. PS has a (fictional) entry date and a little history;
     GS has no entry date and no history, to show the empty and "entry not set"
     states. */
  var seed = {
    ps: {
      entry: '2026-10-19', englishStep: 'S1',
      progress: {
        'PS:2026-10-21': { status: 'done', done: [1, 2, 3, 4], skipped: [], startedOn: '2026-10-21', sessionOn: '2026-10-21', lastOn: '2026-10-21', completedOn: '2026-10-21', revisits: 0 },
        'PS:2026-10-22': { status: 'inprogress', done: [1, 2], skipped: [], current: 3, paused: true, startedOn: '2026-10-22', sessionOn: '2026-10-22', revisits: 0 }
      },
      observations: [
        { id: 'obs-ps-1', date: '2026-10-21', comp: 'TK-PS-VIV-OBJ-03', lesson: 'PS:2026-10-21', kind: 'lesson', concept: 'developing', comprehension: 'model', production: 'words', help: 'prompted', scope: 'home', note: 'A dit « cuillère » en montrant le bol.' },
        { id: 'obs-ps-2', date: '2026-10-22', comp: 'TK-PS-LNG-DIS-04', lesson: 'PS:2026-10-22', kind: 'lesson', concept: 'developing', comprehension: 'understood', production: 'nonverbal', help: 'modelled', scope: 'home', note: 'Fait tous les gestes de la comptine, sans les mots.' },
        { id: 'obs-ps-3', date: '2026-10-23', comp: 'TK-PS-MTH-QTY-03', lesson: null, kind: 'spontaneous', concept: 'demonstrated', comprehension: 'gist', production: 'mixed', help: 'independent', scope: 'home', note: 'Au repas : a montré trois doigts pour trois assiettes, a dit « three… trois ».' }
      ]
    },
    gs: { entry: null, englishStep: null, progress: {}, observations: [] }
  };

  var scales = {
    concept: [['none', 'Non observé'], ['notyet', 'Pas encore vu'], ['developing', 'En cours'], ['demonstrated', 'Démontré']],
    comprehension: [['none', 'Non observé'], ['understood', 'A compris en français'], ['model', "A eu besoin d'un modèle"], ['gist', "A eu besoin d'un mot en anglais"]],
    production: [['none', 'Non observé'], ['nonverbal', 'Sans paroles (gestes)'], ['mixed', 'En anglais ou mélange'], ['words', 'Mots en français'], ['sentence', 'Phrase en français']],
    help: [['none', 'Non observé'], ['independent', 'Seul ou seule'], ['prompted', 'Avec une relance'], ['modelled', 'Après un modèle']],
    scope: [['home', 'À la maison'], ['home-prep', 'Préparation à la maison seulement'], ['authentic', 'Cadre authentique (école, piscine…)']]
  };

  var resources = [
    { id: 'fiche-ps', type: 'printable', level: 'PS', title: 'Trois grands cubes — fiche A4', text: 'Fiche imprimable d’exemple, noir et blanc, avec variante sans imprimante.', href: '#/ressources/fiche/ps-trois-cubes', sample: true },
    { id: 'fiche-gs', type: 'printable', level: 'GS', title: 'Le petit jardinier — fiche A4', text: 'Fiche imprimable d’exemple avec le code des sons longs et courts.', href: '#/ressources/fiche/gs-petit-jardinier', sample: true },
    { id: 'ill-offscreen', type: 'illustration', level: 'both', title: 'Jouer ensemble, loin de l’écran', media: 'offscreen' },
    { id: 'ill-cubes', type: 'illustration', level: 'PS', title: 'Trois grands cubes', media: 'cubes' },
    { id: 'ill-seedling', type: 'illustration', level: 'GS', title: 'La jeune pousse et l’arrosoir', media: 'seedling' },
    { id: 'tip-fr', type: 'guide', level: 'both', title: 'Le français d’abord, l’anglais en soutien', text: 'Dire la phrase en français avec un geste, montrer avant de traduire, et seulement si l’enfant est perdu : une courte phrase en anglais, puis le français à nouveau.' },
    { id: 'tip-fatigue', type: 'guide', level: 'both', title: 'Quand l’enfant fatigue', text: 'Bâillements, refus, larmes : raccourcissez, passez au mouvement ou terminez par le rituel. Une partie laissée de côté n’est pas un échec.' },
    { id: 'tip-small', type: 'guide', level: 'PS', title: 'Petite section : grands objets seulement', text: 'Pas de graines, de perles, d’aimants, de piles bouton ni de ballons de baudruche. Utilisez de grands objets ou des bouteilles bien fermées.' },
    { id: 'tip-late', type: 'guide', level: 'both', title: 'Commencer en cours d’année', text: 'Les dates passées ne sont pas des devoirs en retard. Une seule séance par jour, jamais deux.' },
    { id: 'audio-1', type: 'audio', level: 'both', title: 'Prononciation des mots de la séance', text: 'Ressource future : aucun enregistrement n’existe encore. Les enregistrements devront être libres de droits et vérifiés.', future: true }
  ];

  /* Monthly approval simulation (fictional dates and revisions). */
  var admin = {
    packages: [
      { id: '2026-09', label: 'Septembre 2026', levels: 'PS + GS', slots: 44, ps: 22, gs: 22, state: 'ready_for_owner' },
      { id: '2026-10', label: 'Octobre 2026', levels: 'PS + GS', slots: 44, ps: 22, gs: 22, state: 'blocked' },
      { id: '2026-11', label: 'Novembre 2026', levels: 'PS + GS', slots: 42, ps: 21, gs: 21, state: 'blocked' }
    ],
    revisions: [
      { r: 1, date: '2026-10-12', state: 'changes_requested', summary: 'Première version des deux extraits.', findings: ['Temps guidé PS : 16 min (maximum 15).', 'Question « Combien il y en a ? » à reformuler.', 'Matériel PS : préciser la taille des cubes.'] },
      { r: 2, date: '2026-10-20', state: 'ready_for_owner', summary: 'Corrections demandées appliquées.', findings: [] }
    ],
    diff: [
      { where: 'PS · Activité 2 · question', before: 'Combien il y en a ?', after: 'Il y en a combien ?', why: 'Formulation recommandée dans les repères de langage.' },
      { where: 'PS · Temps guidé', before: '16 min (activité 1 : 5 min ; histoire : 4 min)', after: '13 min (activité 1 : 4 min ; histoire : 3 min)', why: 'Le temps guidé PS reste entre 10 et 15 minutes.' },
      { where: 'PS · Matériel', before: '3 cubes', after: '3 grands cubes, plus gros que le poing', why: 'Règle de sécurité des petits objets.' }
    ],
    r3diff: { where: 'GS · Variante sans imprimante', before: 'Rien à imprimer.', after: 'Rien à imprimer : le code des sons se dessine sur une feuille quelconque.', why: 'Consigne plus explicite.' },
    gates: [
      { name: 'Pédagogique', state: 'pass', detail: 'Liste de contrôle par séance ; 3 à 4 activités ; temps guidé PS 13 min.' },
      { name: 'Linguistique', state: 'pass', detail: 'Phrases courtes, naturelles ; aide en anglais signalée.' },
      { name: 'Technique', state: 'pass', detail: 'Identifiants du programme présents ; dates éligibles.' },
      { name: 'Médias et visuel', state: 'pending', detail: 'Illustrations à vérifier (quantités, texte alternatif).' }
    ],
    log: [
      { date: '2026-10-12', who: 'Auteur (simulation)', what: 'Révision 1 soumise à la relecture.' },
      { date: '2026-10-14', who: 'Relecteur (simulation)', what: 'Corrections demandées (3).' },
      { date: '2026-10-20', who: 'Auteur (simulation)', what: 'Révision 2 soumise.' },
      { date: '2026-10-21', who: 'Relecteur (simulation)', what: 'Révision 2 présentée au propriétaire. Recommandation : favorable (simulation).' }
    ]
  };

  return { demoDate: '2026-10-26', lessons: lessons, seed: seed, scales: scales, resources: resources, admin: admin };
})();
