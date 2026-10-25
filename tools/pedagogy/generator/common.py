# Shared definitions for the Teka Edu Phase 1 pedagogical data (documentation data, not app code).

CUR = 'SRC-CUR-2026'
EVAR = 'SRC-EVAR-2025'

DOMAINS = {
    'LNG': ('D1', 'Development and structuring of oral and written language',
            'Le développement et la structuration du langage oral et écrit'),
    'MTH': ('D2', 'Acquiring early mathematical tools', "L'acquisition des premiers outils mathématiques"),
    'PHY': ('D3', 'Physical activity: act, express, understand', "Agir, s'exprimer, comprendre à travers les activités physiques"),
    'ART': ('D4', 'Artistic activity: act, express, understand', "Agir, s'exprimer, comprendre à travers les activités artistiques"),
    'TSP': ('D5', 'Orientation in time and space', "Se repérer dans le temps et l'espace"),
    'VIV': ('D6', 'Discovering living things, matter and objects', 'Découvrir le monde du vivant, de la matière et des objets'),
    'EVR': ('EVAR', 'Affective and relational education (EVAR, separate programme)',
            "Éducation à la vie affective et relationnelle à l'école maternelle"),
}

L = 'Le développement et la structuration du langage oral et écrit'
LO = L + " > Acquérir le langage oral"
LR = L + " > Passer de l'oral à l'écrit : se préparer à apprendre à lire"
LRP = LR + " > Acquérir les habiletés phonologiques et le principe alphabétique"
LRD = LR + " > S'éveiller à la diversité linguistique"
LRE = LR + " > Écouter et comprendre différentes formes d'écrits"
LW = L + " > Passer de l'oral à l'écrit : se préparer à apprendre à écrire"
M = "L'acquisition des premiers outils mathématiques"
P = "Agir, s'exprimer, comprendre à travers les activités physiques"
A = "Agir, s'exprimer, comprendre à travers les activités artistiques"
T = "Se repérer dans le temps et l'espace"
V = 'Découvrir le monde du vivant, de la matière et des objets'
E = "Programme d'EVAR maternelle"

# code: (domain, English subdomain, French section path, {band: pdf_page})
SECTIONS = {
    'VOC': ('LNG', 'Vocabulary', LO + ' > Enrichir son vocabulaire', {'A4-': 8, 'A4+': 9, 'A5+': 9}),
    'SYN': ('LNG', 'Syntax', LO + ' > Développer sa syntaxe', {'A4-': 10, 'A4+': 10, 'A5+': 10}),
    'PRN': ('LNG', 'Articulation / pronunciation', LO + ' > Articuler distinctement', {'A4-': 11, 'A4+': 11, 'A5+': 11}),
    'DIS': ('LNG', 'Varied oral discourse', LO + ' > Produire des discours variés', {'A4-': 12, 'A4+': 12, 'A5+': 12}),
    'PHE': ('LNG', 'Phonology: listening and discriminating', LRP + ' > Écouter, identifier, discriminer et reproduire des sons', {'A4-': 13, 'A4+': 14, 'A5+': 14}),
    'PHM': ('LNG', 'Phonology: syllables then phonemes', LRP + ' > Manipuler des syllabes orales puis des phonèmes', {'A4-': 13, 'A4+': 14, 'A5+': 15}),
    'LNM': ('LNG', 'Letter names', LRP + ' > Connaitre le nom des lettres', {'A4-': 14, 'A4+': 14, 'A5+': 15}),
    'LSN': ('LNG', 'Letter sounds', LRP + ' > Connaitre le son des lettres', {'A4+': 14, 'A5+': 15}),
    'DIV': ('LNG', 'Awareness of linguistic diversity', LRD + ' > Écouter, identifier, discriminer et reproduire des sons', {'A4-': 16, 'A4+': 16}),
    'SUP': ('LNG', 'Written supports and their functions', LRE + " > Découvrir les supports de l'écrit", {'A4-': 17, 'A4+': 17, 'A5+': 17}),
    'CMP': ('LNG', 'Understanding texts read aloud', LRE + ' > Comprendre des textes lus par le professeur', {'A4-': 17, 'A4+': 17, 'A5+': 18}),
    'GES': ('LNG', 'Handwriting gesture', LW + " > Apprendre le geste d'écriture", {'A4-': 18, 'A4+': 19, 'A5+': 19}),
    'ORE': ('LNG', 'From speech to writing', LW + " > Produire de premiers écrits > Passer de l'oral à l'écrit", {'A4-': 20, 'A4+': 20, 'A5+': 20}),
    'PRE': ('LNG', 'Producing first writings', LW + ' > Produire de premiers écrits > Produire des écrits', {'A4-': 20, 'A4+': 20, 'A5+': 21}),
    'QTY': ('MTH', 'Numbers: quantity (cardinal)', M + ' > Découvrir les nombres > Exprimer une quantité par un nombre', {'A4-': 38, 'A4+': 39, 'A5+': 41}),
    'RNG': ('MTH', 'Numbers: rank and position (ordinal)', M + ' > Découvrir les nombres > Exprimer un rang ou une position par un nombre', {'A4+': 43, 'A5+': 43}),
    'PRB': ('MTH', 'Using numbers to solve problems', M + ' > Utiliser les nombres pour résoudre des problèmes', {'A4-': 45, 'A4+': 45, 'A5+': 46}),
    'FRM': ('MTH', 'Solids and plane shapes', M + ' > Explorer les solides et les formes planes', {'A4-': 47, 'A4+': 48, 'A5+': 48}),
    'GRD': ('MTH', 'Measures: length and mass', M + ' > Explorer des grandeurs : la longueur, la masse', {'A4-': 49, 'A4+': 49, 'A5+': 49}),
    'MOT': ('MTH', 'Organised patterns', M + ' > Se familiariser avec les motifs organisés', {'A4-': 50, 'A4+': 51, 'A5+': 51}),
    'DEP': ('PHY', 'Moving: handle, run, jump, throw, orient', P + " > Se déplacer > Manipuler, courir, sauter, lancer, s'orienter", {'A4-': 23, 'A4+': 23, 'A5+': 23}),
    'EQU': ('PHY', 'Building balance', P + ' > Construire des équilibres > Tourner, se suspendre, se renverser, grimper, rouler, glisser, nager', {'A4-': 24, 'A4+': 24, 'A5+': 24}),
    'EXP': ('PHY', 'Expressing with the body', P + " > S'exprimer avec son corps > Explorer, s'exprimer, danser, observer", {'A4-': 25, 'A4+': 25, 'A5+': 25}),
    'COO': ('PHY', 'Cooperating and opposing', P + " > Coopérer et s'opposer > Coopérer, s'opposer, respecter", {'A4-': 26, 'A4+': 26, 'A5+': 26}),
    'DES': ('ART', 'Visual arts: drawing', A + ' > Arts visuels > Dessiner', {'A4-': 28, 'A4+': 28, 'A5+': 28}),
    'GRA': ('ART', 'Visual arts: artistic graphics', A + " > Arts visuels > S'exercer au graphisme artistique", {'A4-': 29, 'A4+': 29, 'A5+': 29}),
    'VOL': ('ART', 'Visual arts: flat and 3D compositions', A + ' > Arts visuels > Réaliser des compositions planes ou en volume', {'A4-': 30, 'A4+': 30, 'A5+': 30}),
    'IMG': ('ART', 'Visual arts: observing and transforming images', A + ' > Arts visuels > Observer, comprendre et transformer des images', {'A4-': 31, 'A4+': 31, 'A5+': 31}),
    'VOX': ('ART', 'Sound: voice, rhymes and songs', A + ' > Les univers sonores > Jouer avec sa voix et acquérir un répertoire de comptines et de chansons', {'A4-': 32, 'A4+': 32, 'A5+': 32}),
    'INS': ('ART', 'Sound: instruments and body sounds', A + ' > Les univers sonores > Explorer des instruments, utiliser les sonorités du corps', {'A4-': 32, 'A4+': 33, 'A5+': 33}),
    'ECO': ('ART', 'Sound: refining listening', A + ' > Les univers sonores > Affiner son écoute', {'A4-': 33, 'A4+': 33, 'A5+': 34}),
    'PRA': ('ART', 'Live performance: practising', A + ' > Le spectacle vivant > Pratiquer', {'A4-': 34, 'A4+': 34, 'A5+': 35}),
    'SPE': ('ART', 'Live performance: being a spectator', A + ' > Le spectacle vivant > Fréquenter et devenir spectateur et spectatrice', {'A4-': 35, 'A4+': 35, 'A5+': 35}),
    'TRP': ('TSP', 'Time: first time markers', T + ' > Se repérer dans le temps', {'A4-': 53, 'A4+': 53, 'A5+': 54}),
    'CHR': ('TSP', 'Time: chronology', T + " > Se repérer dans le temps > S'approprier la notion de chronologie", {'A4-': 54, 'A4+': 54, 'A5+': 54}),
    'DUR': ('TSP', 'Time: duration', T + ' > Se repérer dans le temps > Construire la notion de durée', {'A4-': 55, 'A4+': 55, 'A5+': 55}),
    'EXS': ('TSP', 'Space: experiencing space', T + " > Se repérer dans l'espace > Faire l'expérience de l'espace", {'A4-': 56, 'A4+': 56, 'A5+': 57}),
    'REP': ('TSP', 'Space: representing space', T + " > Se repérer dans l'espace > Représenter l'espace", {'A4-': 57, 'A4+': 57, 'A5+': 58}),
    'ENV': ('TSP', 'Space: discovering the nearby environment', T + " > Se repérer dans l'espace > Découvrir l'environnement proche", {'A4-': 58, 'A4+': 58, 'A5+': 58}),
    'ANI': ('VIV', 'Living things: animals and plants', V + ' > Découvrir le monde du vivant > Découvrir les animaux et les végétaux', {'A4-': 60, 'A4+': 60, 'A5+': 60}),
    'COR': ('VIV', 'Living things: human body and health', V + ' > Découvrir le monde du vivant > Découvrir le corps humain et la santé', {'A4-': 60, 'A4+': 61, 'A5+': 61}),
    'OBJ': ('VIV', 'Matter and objects: objects and materials', V + ' > Découvrir le monde de la matière et des objets > Découvrir les objets et les matériaux', {'A4-': 62, 'A4+': 62, 'A5+': 62}),
    'MAT': ('VIV', 'Matter and objects: states of matter and mixtures', V + ' > Découvrir le monde de la matière et des objets > Découvrir les états de la matière et les mélanges', {'A4-': 63, 'A4+': 63, 'A5+': 63}),
    'CRP': ('EVR', 'EVAR axis 1: knowing oneself, living and growing with one\'s body',
            E + ' > Axe « Se connaître, vivre et grandir avec son corps »', {'A4-': 10, 'A4+': 12, 'A5+': 14}),
    'REL': ('EVR', 'EVAR axis 2: meeting others and building relationships',
            E + ' > Axe « Rencontrer les autres et construire avec eux des relations, s\'y épanouir »', {'A4-': 11, 'A4+': 12, 'A5+': 14}),
    'SOC': ('EVR', 'EVAR axis 3: finding one\'s place in society, free and responsible',
            E + ' > Axe « Trouver sa place dans la société, y être libre et responsable »', {'A4-': 11, 'A4+': 13, 'A5+': 15}),
}

EVAR_OBJECTIVES = {
    ('CRP', 'A4-'): "Connaître son corps et comprendre ce qu'est l'intimité.",
    ('REL', 'A4-'): 'Apprendre à exprimer son accord ou son refus, apprendre à envisager et à respecter un refus.',
    ('SOC', 'A4-'): "Appréhender et comprendre l'égalité entre les filles et les garçons et la liberté d'être soi-même.",
    ('CRP', 'A4+'): 'Connaître son corps et identifier des émotions.',
    ('REL', 'A4+'): 'Identifier une personne de confiance (adulte, enfant), apprendre à faire appel à elle.',
    ('SOC', 'A4+'): 'Vivre l\'égalité entre les filles et les garçons ; découvrir les différentes structures familiales et les respecter.',
    ('CRP', 'A5+'): 'Connaître son corps, ses sensations et ses émotions.',
    ('REL', 'A5+'): 'Identifier différents types de sentiments dans sa relation à l\'autre.',
    ('SOC', 'A5+'): 'Découvrir les ressemblances et les différences entre les autres et soi, respecter les autres dans leur différence ; être respecté par eux.',
}

BANDS = {
    'A4-': 'À aborder avant 4 ans (before age 4)',
    'A4+': "À partir de 4 ans ou dès que les apprentissages précédents ont pu être observés (from age 4 or once prior learning is observed)",
    'A5+': "À partir de 5 ans ou dès que les apprentissages précédents ont pu être observés (from age 5 or once prior learning is observed)",
}

SHARED_RULES = {
    'SR-IND': 'Success indicators are Teka observation cues written for parents. They are not official French attainment thresholds, grades or a promise of results.',
    'SR-OBS': "Observation scale: 'not yet seen' / 'developing' / 'demonstrated', each with a dated evidence note. Record separately: (a) independent vs prompted/modelled performance, (b) understanding of the concept vs understanding of the French instruction, (c) language of response (French, English, mixed, non-verbal), (d) evidence scope (authentic vs home-preparatory for context-limited objectives; home-preparatory evidence never yields \'demonstrated\' for the official objective).",
    'SR-FR': 'French is the language of the activity. The parent says the French phrase first, with gesture, object or picture; any English is selective parent support or brief comprehension, safety or comfort support that fades with observed understanding; the child may answer in English or mixed language and the parent recasts in French (see LANGUAGE_TRANSITION.md).',
    'SR-MOVE': 'Movement safety: clear floor space free of sharp corners, non-slip floor or bare feet on a mat, soft throwing objects (rolled socks, soft balls, beanbags) indoors, adult present for the whole activity, water and shade outdoors in the heat, stop at the first sign of fatigue or pain.',
    'SR-HEIGHT': 'No climbing on furniture, shelves, beds, window bars, ladders or walls; no hanging from doors, curtain rods or improvised bars. Balance and "climb" tasks stay at floor level or on a low, stable, non-sliding cushion/mattress with the adult within arm\'s reach.',
    'SR-WATER': 'Water safety: Teka gives no swimming, breath-holding or face-immersion instructions. Any water play uses a shallow basin with constant hands-on adult supervision; spills are wiped at once to prevent slips; the adult empties the basin afterwards. Real aquatic learning belongs to supervised pools with qualified staff, outside Teka.',
    'SR-SMALL': 'Choking safety (especially PS): no objects small enough to pass through a toilet-paper tube, no latex balloons or balloon fragments for the PS child, no magnets, no button batteries. For the PS child there are no loose dried grains, seeds, beans, beads or similar small items: use large substitutes (big blocks, large lids, fruit-sized objects) or, for sensory play, only fully sealed containers (tightly closed and taped bottles) prepared and checked by the adult. Small items used in GS activities stay under supervision, out of the PS child\'s reach, and are counted back and put away.',
    'SR-TOOLS': 'Tool safety: child-safe round-tipped scissors; no sharp knives, glass, hot liquids, ovens or electrical devices handled by the child; the adult performs any cutting, heating or fastening with sharp parts.',
    'SR-FOOD': 'Food activities: check allergies first, wash hands, the adult prepares cutting; for PS avoid whole round foods (grapes, nuts, hard sweets) as choking hazards.',
    'SR-CHEM': 'Household products: the child never handles cleaning or toxic products; hazard pictograms are studied on pictures or on empty, rinsed, closed containers chosen by the adult; products stay stored out of reach.',
    'SR-OUT': "Outdoor and neighbourhood activities: adult hand-holding near roads, visible and safe routes only, sun/heat protection and water, insect precautions appropriate to the local context; no unsupervised exploration.",
    'SR-SCREEN': 'Screens are never required. Where an official example uses film, video or photos, Teka proposes a printed/drawn/real-object alternative first; any optional clip is chosen by the parent, kept to a few minutes and co-viewed.',
    'SR-PRIV': "Privacy: no child names, photographs, birthdates or personal stories are entered into Teka or shared outside the home. Name labels, family photos and drawings remain physical and private; the platform only uses the generic phrase 'the child's first name'.",
    'SR-EVAR': 'EVAR safeguards: use albums, puppets and fictional characters to keep emotional distance; never require personal or family disclosure; use calm, accurate, age-appropriate words; do not promise to keep secrets when safety is at stake; help the child know several trusted adults: a parent can be one, but is not presented as the only or automatically safe one, and the child is told they can also talk to another trusted adult (another family member, a teacher, a doctor) whenever they feel unsafe; any adult who hears a worry about the child\'s safety seeks help from appropriate local health/child-protection professionals. No content beyond the official preschool age band.',
    'SR-COLL': 'School/collective-only element: the official objective or example presupposes a class group, school premises, outings or facilities. Teka offers a safe home analogue (parent, sibling, toys as players or spectators) and labels it a partial adaptation; it does not claim equivalent attainment. Home-analogue observations are recorded as preparatory/partial evidence (evidence_scope home-preparatory) and never as demonstrated attainment of the official objective.',
    'SR-FAT': 'Fatigue and stop rule: end or switch the activity when the child shows fatigue, distress, repeated refusal or loss of attention; a short completed success is better than a long forced session. Skipped parts are noted, not penalised.',
    'SR-ART': 'Art materials: washable, non-toxic, age-labelled materials; protect clothing and floor; no aerosol sprays, solvents or glitter near eyes; salt dough and clay are not eaten; wash hands afterwards.',
    'SR-SOUND': 'Sound safety: moderate volume (no shouting into ears, no loud speakers close to the head); home-made shakers are sealed tightly so contents cannot escape (choking).',
}

ACTIVITY_NOTE = 'Suggested activity types are Teka proposals (types of play or practice), not authored lessons and not official examples.'
