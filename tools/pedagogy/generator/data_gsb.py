# GS readiness bridges: every "À partir de 4 ans ou dès que..." objective row (except the two
# diversity rows, which are GS targets because no from-5 table exists). Bridges are inherited
# readiness checked before dependent GS targets; they are NOT an MS programme.
# B(sub, row, label, objective_fr, official_examples, ps_basis, progression, check_activities,
#   entry_indicators, french_support, home_adaptation, limits)

RECS = []


def B(s, r, lb, o, e, p, g, a, i, f, h, l):
    RECS.append(dict(sub=s, row=r, label=lb, obj=o, ex=e, pre=p, prog=g, acts=a, ind=i, fr=f, home=h, lim=l, band='A4+'))


# ---------------- D1 LANGUAGE ----------------
B('VOC', 1, 'From-4 corpora (environment, projects, stories)', "Comprendre, mémoriser et réemployer les mots des corpus enseignés (deux par période).",
  'Official examples (paraphrased): understand and use words describing the immediate environment, words specific to projects and domains, words of stories heard.',
  ['LNG-VOC-01'], 'Check that everyday environment words are understood in French before GS corpora build on them.',
  ['picture talk about the home and street', 'story-word recall'], ['Names common objects of the immediate environment in French', 'Understands most words of a familiar story'],
  'Record words known in English but not yet in French as a language gap, not a concept gap.', 'Home environment.', 'Previous English schooling means concepts may be present without French labels.')
B('VOC', 2, 'From-4 categories, synonyms, polysemy', 'Organiser les mots en catégories et en réseaux.',
  'Official examples (paraphrased): find an odd one out in a category; use known nouns to understand a new word (animal / animalerie); find polysemous words (la glace to look in / la glace to eat); tidy familiar games by category; find synonyms.',
  ['LNG-VOC-02'], 'Check category sorting and first word-relation games.',
  ['odd one out in a category', 'glace/glace picture joke'], ['Finds the odd one out in a category in French', 'Gives or recognises one synonym'],
  'Parent glossary for polysemous words.', 'Oral games.', 'None specific.')
B('SYN', 1, 'Pronouns tu, on', 'Diversifier les pronoms employés.',
  'Official examples (paraphrased): use "tu" ("Toi, tu manges le gâteau") and "on" ("On a été chez mamie et on a mangé le gâteau").',
  ['LNG-SYN-01'], 'Check that tu/on are used before nous/vous are targeted.',
  ['puppet dialogue', 'retell a family outing (optional, neutral)'], ['Uses "tu" to address someone', 'Uses "on" for a group action'],
  'English "you/we" mapping noted for the parent.', 'Family play.', 'None specific.')
B('SYN', 2, 'Imparfait and passé composé; conditionnel', "Construire à l'oral un système de temps de plus en plus efficace.",
  'Official examples (paraphrased): use imparfait and passé composé ("Moi, j\'étais dans la cour. J\'ai fait du vélo"); the conditionnel in pretend play ("Moi, je serais un voleur et toi, tu serais un gendarme").',
  ['LNG-SYN-02'], 'Check basic past forms and pretend-play conditional before GS tense systems.',
  ['pretend play "on dirait que..."', 'what did you do recall'], ['Uses passé composé for a past action', 'Uses imparfait or conditionnel in play'],
  'Accept approximations; recast.', 'Role play.', 'None specific.')
B('SYN', 3, 'Connectors d\'abord/ensuite/après/pendant; parce que/que/qui', 'Formuler des énoncés de plus en plus complexes.',
  'Official examples (paraphrased): use temporal and spatial connectors d\'abord / ensuite / après / pendant ("D\'abord j\'ai lancé le ballon et après j\'ai sauté dans le cerceau"); subordinating connectors parce que / que / qui ("Moi, je n\'ai pas mon manteau parce qu\'il est resté dans la voiture").',
  ['LNG-SYN-03'], 'Check "parce que" and sequence connectors before GS complexity introducers.',
  ['why-questions game', 'movement retell with connectors'], ['Uses "parce que" in an explanation', 'Uses d\'abord / après in a retelling'],
  'Model connectors with gestures.', 'Oral.', 'None specific.')
B('PRN', 1, 'Nasal vowels é/in, a/an, o/on', 'Distinguer et produire correctement les nasales : é/in, a/an, o/on.',
  'Official example (paraphrased): from a picture set of minimal pairs, notably in a traditional game, pronounce correctly pairs such as ville/fil, dessert/désert, poison/poisson, pépé/bébé, doigt/toit, gare/car, and words with close phonemes such as boule/poule.',
  ['LNG-PRN-01'], 'Nasal vowels are new for English speakers: check perception and production.',
  ['nasal minimal-pair pictures', 'ballon/balai game'], ['Distinguishes a/an and o/on by ear', 'Produces at least one nasal vowel clearly'],
  'Parent note: do not pronounce the final n.', 'Oral.', 'Persistent difficulty is common for learners; keep playful.')
B('PRN', 2, 'Voicing pairs f/v, s/z, p/b, t/d, k/g', 'Articuler distinctement les couples de consonnes proches : f/v, s/z, p/b, t/d, k/g.',
  'Official examples: as in PRN-01 (minimal pairs ville/fil, poison/poisson, pépé/bébé, doigt/toit, gare/car).',
  ['LNG-PRN-01'], 'Check voiced/unvoiced contrasts.',
  ['poison/poisson picture game', 'hand-on-throat buzzing game'], ['Distinguishes poison/poisson by ear', 'Produces p/b distinctly'],
  'French p/t/k are not aspirated; parent note.', 'Oral.', 'None specific.')
B('DIS', 1, 'Say what one will do', "Dire ce qu'on va faire.",
  'Official example (paraphrased): "Après la récréation, on va aller dans la salle de motricité et on va rouler sur le tapis."',
  ['LNG-DIS-03'], 'Check announcing plans before GS discourse targets.',
  ['plan announcement ritual'], ['Announces a planned action with "on va / je vais"'],
  'Frame "Après..., on va...".', 'Home routines.', 'None specific.')
B('DIS', 2, 'Say how one did or will do', 'Dire comment on a fait ou comment on va faire.',
  'Official example (paraphrased): "Sur la grande affiche, on a collé les papiers et après on a mis la peinture avec les doigts... Dans l\'atelier, on va coller les papiers et après on va mettre la peinture."',
  ['LNG-DIS-03', 'LNG-SYN-03'], 'Check procedural telling.',
  ['how-did-you-make-it talk'], ['Explains two steps of how something was made'],
  'Step connectors.', 'Craft activities.', 'None specific.')
B('DIS', 3, 'Say a short memorised text', 'Oraliser un court texte mémorisé.',
  'Official example (paraphrased): recite a comptine, song, short poem or brief album extract that has been memorised.',
  ['LNG-DIS-04'], 'Check solo recitation of a short French text.',
  ['recite a known rhyme'], ['Recites a short French rhyme alone'],
  'English rhymes recited are valued but noted separately.', 'Family audience.', 'None specific.')
B('DIS', 4, 'Stay on topic in exchanges', 'Participer à des échanges en restant dans le propos.',
  'Official examples: as in DIS-01/02.', ['LNG-DIS-01'], 'Check topic maintenance in a short conversation.',
  ['mealtime topic game'], ['Keeps to the topic for two or three turns'],
  'Accept English words; note as language support need.', 'Family conversation.', 'None specific.')
B('PHE', 1, 'Voice and onomatopoeia to explore sounds', 'Utiliser la voix parlée, chantée et les possibilités vocales (imitation de sons, onomatopées) afin d\'expérimenter différents sons.',
  'Official examples (paraphrased): discriminate and identify language sounds and locate them in a sequence; reproduce sounds (onomatopoeia); reproduce intonations (rising and falling vocal sirens).',
  ['LNG-PHE-01'], 'Check voice play before GS voice and sound work.',
  ['onomatopoeia game', 'voice sirens'], ['Reproduces onomatopoeia and rising/falling sirens'],
  'French onomatopoeia.', 'Oral.', 'None specific.')
B('PHE', 2, 'Hear and discriminate phonemes', 'Entendre, discriminer des phonèmes.',
  'Official examples: as in PHE-01.', ['LNG-PHE-01'], 'Check first phoneme discrimination (same/different).',
  ['same/different sound game'], ['Says whether two syllables sound the same (ma/pa)'],
  'Pure phoneme models.', 'Oral.', 'None specific.')
B('PHM', 1, 'Beat syllables of words', "Scander les syllabes d'un mot.",
  'Official examples (paraphrased): add, delete, permute, repeat, fuse, substitute syllables of a spoken word; orally and without written support count the syllables of familiar words, compare and classify words by syllable count (e.g. discriminate a target syllable in a stream MA -> FA -> PA -> MA -> SA).',
  ['LNG-PHM-01'], 'Check syllable beating before GS operations.',
  ['syllable clapping of family words'], ['Claps syllables of familiar French words accurately'],
  'Even syllable timing in French.', 'Oral.', 'None specific.')
B('PHM', 2, 'Manipulate syllables (add, delete, permute...)', "Manipuler les syllabes d'un mot (ajout, suppression, permutation, répétition, fusion, substitution).",
  'Official examples: as in PHM-01.', ['LNG-PHM-01'], 'Check simple deletion/permutation with two-syllable words.',
  ['syllable robot', 'reverse-the-word game'], ['Deletes or reverses a syllable of a two-syllable word', 'Counts syllables of a word orally'],
  'Oral only.', 'Oral.', 'None specific.')
B('PHM', 3, 'Short rhymes with close phonemes', 'Dire des comptines courtes comprenant des phonèmes proches.',
  'Official examples: as in PHM-01.', ['LNG-PHM-02'], 'Check rhyme repertoire with close sounds.',
  ['tongue-twister-light rhyme'], ['Says a short rhyme with close sounds'],
  'Traditional rhymes.', 'Oral.', 'None specific.')
B('LNM', 1, 'Name letters of own first name and known words', 'Nommer les lettres de son prénom et quelques lettres de mots connus (l\'adulte nomme systématiquement les lettres).',
  'Official examples (paraphrased): spell one\'s first name or a known word so a third person can compose it; compose a known word starting with the first letter and respecting letter order (same script, then different scripts).',
  ['LNG-LNM-01'], 'Check French letter names of the first name (English names may interfere).',
  ['spell-your-name game (at home only)', 'compose a known word with letter cards'], ['Names the letters of own first name in French', 'Composes a known word in order with cards'],
  'Note English letter-name interference.', 'Name stays private. [SR-PRIV]', 'None specific.')
B('LNM', 2, 'Capital / script / cursive correspondence', 'Connaître la correspondance entre les lettres scriptes majuscules et minuscules et les lettres cursives minuscules.',
  'Official examples: as in LNM-01.', ['LNG-LNM-01'], 'Check capital/lower-case matching for name letters.',
  ['three-script matching cards'], ['Matches capital and lower-case script for name letters'],
  'Say "c\'est la même lettre".', 'Cards.', 'None specific.')
B('LSN', 1, 'Sound values of some letters', 'Donner les valeurs sonores de quelques lettres de mots simples connus.',
  'Official example (paraphrased): use the names of a few known letters to represent sounds heard (the vowels).',
  ['LNG-LNM-01', 'LNG-PHE-01'], 'Check vowel letter-sounds in French (English phonics values differ).',
  ['vowel sound game'], ['Gives the French sound of a, i, o in known words'],
  'Contrast French vowel values with English phonics for the parent.', 'Oral and cards.', 'English phonics habits may need gentle relabelling.')
B('SUP', 1, 'Name everyday writings and their function', 'Reconnaître, nommer et identifier la fonction de différents écrits rencontrés dans la vie courante.',
  'Official examples (paraphrased): understand the function and recipient of a letter to parents, of storage labels, of the canteen menu display; identify the books present and their use.',
  ['LNG-SUP-02'], 'Check knowledge of everyday writings.',
  ['what-is-it-for with real documents'], ['Names the function of a shopping list, a letter and a book'],
  'Function phrases.', 'Home print. [SR-PRIV]', 'None specific.')
B('SUP', 2, 'Recipient and content of a written message', 'Prendre conscience de la notion de destinataire et de contenu de la requête adressée par un écrit.',
  'Official examples: as in SUP-01.', ['LNG-SUP-02', 'LNG-ORE-01'], 'Check that a writing is addressed to someone.',
  ['who-is-this-letter-for game'], ['Says who a message is for and what it asks'],
  'Words: pour qui ? qu\'est-ce que ça demande ?', 'Family notes.', 'None specific.')
B('SUP', 3, 'Use functional tools daily (organise, tidy)', 'Identifier et utiliser quotidiennement des outils fonctionnels pour se repérer, s\'organiser, ranger.',
  'Official examples: as in SUP-01.', ['LNG-SUP-01'], 'Check use of a routine chart and labels.',
  ['routine chart use'], ['Uses a picture routine chart without help'],
  'Chart in French with pictures.', 'Home chart.', 'None specific.')
B('CMP', 1, 'Main and secondary characters', 'Identifier et décrire le personnage principal et les personnages secondaires.',
  'Official example (paraphrased): with a support (puppet, scenery, story box, story mat), tell a story heard several times, structuring it by characters\' features and the sequence of events.',
  ['LNG-CMP-01'], 'Check character identification before archetype work.',
  ['story box retell'], ['Names the main character and one secondary character'],
  'Story vocabulary pre-taught.', 'Books at home.', 'None specific.')
B('CMP', 2, 'Repetitive-structure stories; first implicit information', 'Comprendre des histoires dont les actions sont organisées autour d\'une structure répétitive (rencontres successives) et commencer à comprendre les informations implicites (émotions, états et sentiments des personnages).',
  'Official examples: as in CMP-01.', ['LNG-CMP-02'], 'Check comprehension of cumulative tales in French.',
  ['cumulative tale retell'], ['Retells the successive encounters of a repetitive story', 'Says how a character feels'],
  'Separate French comprehension from story understanding (the child may know the story in English).', 'Books.', 'None specific.')
B('GES', 1, 'Posture for writing', "Adopter une posture adaptée au geste d'écriture.",
  'Official examples (paraphrased): trace capital letters; begin cursive tracing; copy one\'s first name and/or other familiar words in capitals; find one\'s way on a writing support (go from left to right).',
  ['LNG-GES-01'], 'Check sitting posture and paper position.',
  ['table posture check'], ['Sits with feet supported and the other hand holding the paper'],
  'Body words.', 'Chair/table at home.', 'None specific.')
B('GES', 2, 'Grip and not lifting the pen', 'Adopter une préhension correcte du stylo et s\'entraîner à ne pas le lever en écrivant.',
  'Official examples: as in GES-01.', ['LNG-GES-01'], 'Check grip before GS cursive.',
  ['short-crayon grip check'], ['Holds a pencil with a functional grip'],
  'Model; do not force.', 'Short crayons.', 'None specific.')
B('GES', 3, 'Coordinate the four joints', 'Utiliser de façon coordonnée les quatre articulations qui servent à tenir et guider le crayon (épaule, coude, poignet, doigts).',
  'Official examples: as in GES-01.', ['LNG-GES-02'], 'Check fluid large-to-small movements.',
  ['big loops at the wall then on paper'], ['Makes fluid loops at the wall and on paper'],
  'Joint names.', 'Wall paper.', 'None specific.')
B('GES', 4, 'Trace capital letters', 'Tracer des lettres capitales.',
  'Official examples: as in GES-01 (copy first name in capitals).', ['LNG-GES-03', 'LNG-PRE-02'], 'Check capital letters of the first name.',
  ['copy name in capitals'], ['Copies own first name in capitals'],
  'Verbalise strokes.', 'Paper at home. [SR-PRIV]', 'None specific.')
B('GES', 5, 'Begin cursive tracing', "S'initier aux tracés de l'écriture cursive.",
  'Official examples: as in GES-01.', ['LNG-GES-03'], 'Check first cursive loops; the child may have learned print in an English school.',
  ['loop and bridge patterns'], ['Traces loops and bridges (cursive precursors)'],
  'Movement descriptions.', 'Sand, board.', 'Previous handwriting style may differ; adapt calmly.')
B('ORE', 1, 'Same text read = same words', "Comprendre que lorsque l'adulte lit un même écrit plusieurs fois, ce qu'il lit est toujours identique.",
  'Official examples (paraphrased): use the names of known letters to represent sounds heard; take part in dictation to the adult and engage in writing attempts; draw on skills needed for writing, e.g. recognise the initial syllable of a word.',
  ['LNG-ORE-01'], 'Check print permanence.',
  ['re-read the same caption game'], ['Says that the text "says the same thing" each time'],
  'Point while reading.', 'Captions.', 'None specific.')
B('ORE', 2, 'Writing codes sounds', "Comprendre que l'écrit code des sons.",
  'Official examples: as in ORE-01.', ['LNG-ORE-01'], 'Check awareness that letters relate to sounds.',
  ['stretch-and-write demonstration'], ['Relates a letter of the first name to its sound'],
  'Stretch sounds slowly.', 'Shared writing.', 'None specific.')
B('ORE', 3, 'Dictation to the adult: propose, stabilise, memorise', "Proposer à l'adulte, lors d'une dictée à l'adulte, le contenu d'un court message, stabiliser un énoncé oral et le mémoriser pour pouvoir ensuite le dicter.",
  'Official examples: as in ORE-01.', ['LNG-ORE-01', 'LNG-DIS-03'], 'Check dictation-to-the-adult routine.',
  ['short message dictation'], ['Dictates a short stable sentence'],
  'Help reformulate.', 'Family message. [SR-PRIV]', 'None specific.')
B('ORE', 4, 'Text length vs speech duration', "Comparer la longueur d'un texte écrit et la durée du texte entendu.",
  'Official examples: as in ORE-01.', ['LNG-ORE-01'], 'Check that a longer text takes longer to read.',
  ['long/short caption game'], ['Predicts that a long text takes longer to read'],
  'Words: long, court.', 'Captions.', 'None specific.')
B('ORE', 5, 'Reading direction left-right, top-bottom', 'Savoir que le sens de la lecture est de gauche à droite et de haut en bas.',
  'Official examples: as in ORE-01.', ['LNG-ORE-02', 'TSP-EXS-04'], 'Check directionality.',
  ['finger follows while the adult reads'], ['Follows left to right and top to bottom'],
  'Gesture with the finger.', 'Books.', 'None specific.')
B('PRE', 1, 'Find models among available tools for a writing attempt', "Chercher parmi les outils à sa disposition des modèles qui seront réutilisés dans un essai d'écriture.",
  'Official examples (paraphrased): write a transparent word with the support of a model, on the adult\'s request; play with language by inventing pseudo-words.',
  ['LNG-PRE-02'], 'Check use of a model card when writing.',
  ['copy a word from a card'], ['Finds and copies a model word to write a label'],
  'Transparent words.', 'Word cards.', 'None specific.')

# ---------------- D2 MATHEMATICS ----------------
B('QTY', 1, 'Quantity independent of layout (to 6)', "Poursuivre la compréhension qu'une quantité d'objets ne dépend ni de leur nature ni de leur organisation spatiale.",
  'Official examples (paraphrased): recognise and make collections of the same cardinal (up to six) differing in characteristics and in spatial organisation; collections whose cardinal is given by an analog representation or a number name.',
  ['MTH-QTY-01'], 'Check conservation of small quantities (to 6).', ['spread-out vs grouped six'], ['Says that 6 spread out is still 6'],
  'Separate English counting from French answers.', 'Household objects.', 'None specific.')
B('QTY', 2, 'One more -> next number (to 6)', 'Poursuivre la compréhension : si on ajoute un objet, le nombre est le suivant ; chaque nombre s\'obtient en ajoutant un au précédent.',
  'Official examples (paraphrased): make a collection with one more than a given collection; name numbers before and after adding one.',
  ['MTH-QTY-02'], 'Check +1 understanding to 6.', ['hidden box +1'], ['Says the new number after adding one up to 6'],
  'Phrase "et encore un".', 'Objects.', 'None specific.')
B('QTY', 3, 'Visit each element once', 'Parcourir une collection en passant une et une seule fois par chacun de ses éléments.',
  'Official examples (paraphrased): separate pointed from not-yet-pointed elements; point or mark visited elements (more than six possible); create a route passing once through each element (e.g. a closed egg box with twelve slots: put one and only one token in each; closed matchboxes each receiving one token).',
  ['MTH-QTY-03'], 'Check enumeration strategy.', ['egg-box token game'], ['Puts exactly one token in each egg-box slot'],
  'Words: un dans chaque.', 'Egg box (adult cuts slots). [SR-TOOLS]', 'None specific.')
B('QTY', 4, 'Count to 6', "Dénombrer une collection d'objets (jusqu'à six).",
  'Official examples (paraphrased): use fingers or a number name for a collection or a die pattern; use the cardinality principle; compositions may be used but are not required; e.g. fetch in one trip just enough glasses for plates on another table.',
  ['MTH-QTY-03'], 'Check French counting to 6 with cardinality.', ['one-trip glasses for plates'], ['Counts 6 objects and says "six" as the total'],
  'French number words.', 'Table setting.', 'None specific.')
B('QTY', 5, 'Make a collection to 6', "Constituer une collection d'un cardinal donné (jusqu'à six objets).",
  'Official examples (paraphrased): make collections matching a given collection, an analog representation or an oral number; join smaller collections (not required).',
  ['MTH-QTY-04'], 'Check giving a requested number up to 6.', ['"Donne-moi cinq..."'], ['Gives exactly 5 on request'],
  'Request frames.', 'Objects.', 'None specific.')
B('QTY', 6, 'Compare by counting each', 'Comparer des quantités.',
  'Official examples (paraphrased): global comparison (factor two or more); one-to-one correspondence; compare the cardinals of two collections by counting each ("Il y a quatre voitures... et six vélos..., il y a donc plus de vélos que de voitures").',
  ['MTH-QTY-05'], 'Check comparison by counting.', ['two-tables comparison'], ['Compares 4 and 6 by counting and says which is more'],
  'Plus/moins phrases.', 'Toys.', 'None specific.')
B('QTY', 7, 'Compose/decompose to 6', "Composer et décomposer des nombres inférieurs ou égaux à six.",
  'Official examples (paraphrased): mobilise compositions to solve problems; with fingers of one or both hands; verbalise compositions with result up to six and decompositions of two to six.',
  ['MTH-QTY-06'], 'Check bonds to 6.', ['finger bonds to 6'], ['Shows 5 as 4 and 1 or 3 and 2 with fingers'],
  'Formulas.', 'Fingers.', 'None specific.')
B('QTY', 8, 'Manipulate and say compositions (to 6)', 'Manipuler et verbaliser des compositions et des décompositions de nombres.',
  'Official examples: as in QTY-07.', ['MTH-QTY-07'], 'Check verbalisation of bonds to 6.', ['say-the-bond game'], ['Says one composition of 6'],
  'Exact phrasing.', 'Objects.', 'None specific.')
B('QTY', 9, 'Quantity, name, numeral (to 6)', "Associer une quantité, le nom d'un nombre et une écriture chiffrée.",
  'Official examples (paraphrased): name the number up to six for a quantity or analog representation and vice versa; represent by numerals and vice versa.',
  ['MTH-QTY-08'], 'Check numeral recognition 1-6.', ['numeral-dot matching'], ['Matches numerals 1-6 with quantities'],
  'Number vs digit.', 'Cards.', 'None specific.')
B('QTY', 10, 'Write numerals 1 to 6', 'Écrire en chiffres les nombres de un à six.',
  'Official example (paraphrased): begin writing numbers in communication situations.',
  ['MTH-QTY-08'], 'Check numeral writing 1-6.', ['score writing'], ['Writes numerals 1-6 recognisably'],
  'Verbalised numeral strokes.', 'Paper.', 'None specific.')
B('QTY', 11, 'Counting rhyme 1 to 12', 'Connaître la comptine numérique de un à douze.',
  'Official example (paraphrased): recite 1 to 12 ordered and segmented.', ['MTH-QTY-09'], 'Check French counting to 12 (onze, douze are irregular).',
  ['count-the-steps'], ['Recites 1 to 12 in French'], 'English counting noted separately.', 'Movement counting.', 'None specific.')
B('RNG', 1, 'Notion of rank (to 6)', 'Comprendre la notion de rang.',
  'Official examples (paraphrased): visually spot the rank of an object in a sequence of three or fewer; by counting, spot the rank in a sequence of up to six, showing the first, second, third up to the sixth; e.g. take a given place in a line; show the first, fourth and last animal on a path; communicate the position of a red bead among five blue ones.',
  [], 'Rank has no before-4 row (source); check readiness by ordinal play.', ['line-up of toys'], ['Shows the first and third toy in a line'],
  'Ordinal words used by the adult.', 'Toys.', 'No PS basis exists in the source; entry check only.')
B('RNG', 2, 'Effect of a move of 1 or 2', "Déterminer l'effet d'un déplacement sur une position.",
  'Official example (paraphrased): from an initial position, find the position after moving forward or back one or two units (start on four, count on "cinq, six" raising a finger and moving the pawn each time).',
  [], 'Check simple board-game moves.', ['board moves of 1-2'], ['Finds the square after moving forward two'],
  'Frame "je suis sur..., j\'avance de...".', 'Drawn board.', 'Entry check only.')
B('RNG', 3, 'Start of the number strip (to 6)', 'Se familiariser avec le début de la bande numérique.',
  'Official examples (paraphrased): place representations (dots, fingers, numerals) of numbers up to six in the first boxes; place an object in a given box; complete a gapped strip; e.g. boxes side by side, each holding the right quantity with its representations.',
  ['MTH-QTY-08'], 'Check strip to 6.', ['boxes 1-6 strip'], ['Completes a gapped strip to 6'],
  'Words: la case, la bande.', 'Paper strip.', 'None specific.')
B('PRB', 1, 'Whole or part in part-whole problems (from 4)', 'Rechercher le tout ou une partie dans un problème de parties-tout.',
  'Official examples (paraphrased) for this table: use figurative then symbolic objects to act out; count by enumeration; count and count on with fingers; first compositions; distribute one by one in sharing; e.g. count a collection, note it, then find the part hidden under a hat; "Lilou had five kiwis and ate two" solved by counting back or by "five is two and three".',
  ['MTH-PRB-01'], 'Check part-whole with hidden parts.', ['hat-hides-a-part game'], ['Finds a hidden part of a counted collection up to 6'],
  'Story comprehension checked separately.', 'Toys.', 'None specific.')
B('PRB', 2, 'Final position on a track', "Trouver une position finale à partir d'une position initiale et d'un déplacement sur une piste du type jeu de l'oie ou sur la bande numérique.",
  'Official example (paraphrased): give the arrival square from a starting square and a die throw on a goose-type board, with squares that force moving back (dots or numeral die).',
  [], 'Check board-game play.', ['goose-type board'], ['Finds the arrival square after a die throw'],
  'Count-on phrasing.', 'Home-made board.', 'Entry check only.')
B('PRB', 3, 'Whole in a grouping problem (from 4)', 'Rechercher le tout dans un problème de groupements.',
  'Official example (paraphrased): three opaque boxes each holding two pencils, contents shown one after another - find the total.',
  ['MTH-QTY-03'], 'Check grouping totals.', ['three boxes of two'], ['Finds the total of three boxes of two'],
  'Words: dans chaque boîte.', 'Boxes.', 'None specific.')
B('PRB', 4, 'Value of a share (from 4)', 'Rechercher la valeur d\'une part dans un problème de partage équitable.',
  'Official example (paraphrased): six cakes to share equally between two dolls, each receiving as many as possible - find each doll\'s share (material may be provided).',
  ['MTH-QTY-04'], 'Check one-by-one fair sharing.', ['dolls share six'], ['Shares 6 between 2 by distributing one by one'],
  'Words: partager, chacun.', 'Toys.', 'None specific.')
B('FRM', 1, 'Recognise and classify solids and plane shapes', 'Reconnaître et classer des solides (cube, boule, pyramide à base carrée, cylindre) et des formes géométriques planes (triangle, carré, disque).',
  'Official examples (paraphrased): recognise visually and by touch a solid or plane shape matching a given one; classify solids and plane shapes; turn solids to fit them; turn plane shapes to superpose them on a model; reproduce a model of up to five elements; produce prints of an object or solid and find the solid matching a print.',
  ['MTH-FRM-01', 'MTH-FRM-02'], 'Check shape recognition before GS description/naming.', ['feely bag solids', 'print matching'], ['Finds a matching solid by touch', 'Classifies triangles, squares and discs'],
  'Precise words used by the adult.', 'Household solids.', 'None specific.')
B('FRM', 2, 'Reproduce assemblies (max 5)', 'Reproduire des assemblages de solides ou de formes planes (au maximum cinq).',
  'Official examples: as in FRM-01.', ['MTH-FRM-03'], 'Check five-piece copy.', ['copy a five-block model'], ['Reproduces a five-element model'],
  'Position words.', 'Blocks.', 'None specific.')
B('GRD', 1, 'Compare lengths directly and say the result', "Comparer directement des longueurs d'objets rectilignes et verbaliser le résultat.",
  'Official examples (paraphrased) for this table: visually classify several objects into three groups when lengths are very different; align at the same origin when lengths differ slightly; use plus long que, plus court que, de même longueur que; e.g. classify four paper strips differing in length and colour; stack six bricks in decreasing size to build a staircase. Mass (from four): heft objects to classify them when masses are very different, comparing objects of different densities to separate mass and volume (tennis ball vs pétanque ball; bag of cotton vs bag of sand of the same volume); use a Roberval-type balance when masses differ slightly; use plus lourd que, plus léger que, de même masse que.',
  ['MTH-GRD-02'], 'Check direct comparison language.', ['strip comparison'], ['Compares two strips and says "plus long que"'],
  'Comparative frames.', 'Paper strips.', 'None specific.')
B('GRD', 2, 'Classify by length', 'Classer des objets rectilignes selon leur longueur.',
  'Official examples: as in GRD-01.', ['MTH-GRD-02'], 'Check classification into length groups.', ['three-group sort'], ['Sorts objects into three length groups'],
  'Words: long, moyen, court.', 'Sticks.', 'None specific.')
B('GRD', 3, 'Order by length and say it', 'Ordonner des objets rectilignes selon leur longueur et verbaliser le résultat.',
  'Official examples: as in GRD-01 (six-brick staircase).', ['MTH-GRD-02'], 'Check ordering.', ['staircase of six'], ['Orders objects and describes the order'],
  'Superlatives.', 'Blocks.', 'None specific.')
B('GRD', 4, 'Compare masses of two objects', 'Comparer les masses de deux objets.',
  'Official examples: as in GRD-01 (mass part).', [], 'Mass is introduced only from four (source): check hefting comparisons.', ['heft-and-guess'], ['Says which of two very different objects is heavier'],
  'Words: lourd, léger.', 'Objects of different densities.', 'No PS basis exists (source introduces mass from four).')
B('MOT', 1, 'Memorise a simple repeating pattern', 'Mémoriser un motif répétitif simple.',
  'Official examples (paraphrased) for this table: identify among configurations those containing a repeating pattern; find an odd one out in a not fully logical organisation; reproduce from memory a simple repeating pattern; verbalise elements of a visual, sound or gestural pattern; continue a pattern start verbalising its structure; e.g. rebuild from memory a nine-brick tower alternating one blue and two yellow.',
  ['MTH-MOT-01'], 'Check pattern memory.', ['hide-and-rebuild tower'], ['Rebuilds an ABB tower from memory'],
  'Rhythmic naming.', 'Blocks.', 'None specific.')
B('MOT', 2, 'Recognise a repeating pattern by its regularities', 'Reconnaître un motif répétitif à ses régularités.',
  'Official examples: as in MOT-01.', ['MTH-MOT-02'], 'Check pattern recognition.', ['is-it-a-pattern sort'], ['Picks the line that contains a pattern'],
  'Words: ça se répète.', 'Cards.', 'None specific.')
B('MOT', 3, 'Describe repeating patterns orally', 'Décrire oralement des motifs répétitifs simples de différentes natures, sans nécessairement recourir au vocabulaire spécialisé.',
  'Official examples: as in MOT-01.', ['MTH-MOT-01'], 'Check oral description.', ['describe my pattern'], ['Describes a pattern in own words'],
  'Accept own words.', 'Oral.', 'None specific.')
B('MOT', 4, 'Continue a pattern and state the rule', "Prolonger l'amorce d'un motif répétitif et verbaliser la règle de prolongement utilisée.",
  'Official examples: as in MOT-01.', ['MTH-MOT-02'], 'Check continuation with rule.', ['continue the line'], ['Continues an ABB pattern and says the rule'],
  'Words: après, on recommence.', 'Objects.', 'None specific.')

# ---------------- D3 PHYSICAL ----------------
B('DEP', 1, 'Throw far with coordination', 'Lancer loin de manière coordonnée.',
  'Official examples (paraphrased) for this table: throw objects over a string or bench, sitting, standing; run fast from start to finish staying in one\'s lane marked by cords; chain jumps on one foot, on two feet into hoops, over vertical obstacles, or cross several horizontal obstacles; find three remarkable elements on photos taken in the school.',
  ['PHY-DEP-01'], 'Check coordinated throwing.', ['sock-ball distance'], ['Throws a soft ball far with a coordinated arm movement'],
  'Action words.', 'Soft objects. [SR-MOVE]', 'None specific.')
B('DEP', 2, 'Run fast in a straight line', 'Courir vite en ligne droite sur une distance ou une durée courte.',
  'Official examples: as in DEP-01.', ['PHY-DEP-02'], 'Check straight running.', ['lane run in the yard'], ['Runs fast in a straight lane'],
  'Words: vite, tout droit.', 'Yard. [SR-OUT]', 'None specific.')
B('DEP', 3, 'Jump several obstacles without run-up', 'Sauter sans élan plusieurs obstacles.',
  'Official examples: as in DEP-01.', ['PHY-DEP-03'], 'Check chained jumps.', ['jump three flat lines'], ['Chains two-foot jumps over flat obstacles'],
  'Words: sauter, à pieds joints.', 'Flat obstacles. [SR-HEIGHT]', 'None specific.')
B('DEP', 4, 'Find landmarks in a wider known space', 'Se situer dans un espace élargi et connu grâce à des indices prélevés dans l\'environnement.',
  'Official examples: as in DEP-01 (three elements on school photos).', ['PHY-DEP-04'], 'Check landmark use in home and yard.', ['landmark hunt'], ['Finds three landmarks from pictures'],
  'Place words.', 'Home/yard. [SR-PRIV]', 'Partial analogue.')
B('EQU', 1, 'Balance with loss of usual cues', 'Développer de nouveaux équilibres par des déplacements impliquant une perte de repères habituels.',
  'Official examples (paraphrased): walk backwards, hang by the arms, turn, swing; move in balance on stilts, roller skates, a bike, a sledge and know how to stop; wait for the adults\' permission before starting a course for one\'s own and others\' safety.',
  ['PHY-EQU-02'], 'Check backward walking and floor rolls (no hanging at home).', ['backward walk on a line'], ['Walks backwards a few steps safely'],
  'Words: à reculons.', 'Floor only. [SR-HEIGHT]', 'Wheels and apparatus outside Teka. [SR-COLL]')
B('EQU', 2, 'Why safety rules matter', 'Comprendre l\'intérêt des règles de sécurité dans des activités et environnements inhabituels.',
  'Official examples: as in EQU-01 (wait for permission).', ['PHY-COO-03'], 'Check understanding of why we wait and keep space.', ['rules talk'], ['Explains one reason for a safety rule'],
  'Phrase "pour ne pas se faire mal".', 'Every session. [SR-MOVE]', 'None specific.')
B('EXP', 1, 'Discover danced gesture', 'Découvrir et explorer le geste dansé.',
  'Official examples (paraphrased) for this table: reproduce some danced gestures (crawl on the floor, draw waves with the arms, throw a scarf, clap, catch it); find together gestures expressing joy, anger, sadness, fear; move occupying the different spaces of the stage identified by the adults; watch short filmed choreographies showing the diversity of dances and cultures and express emotions verbally.',
  ['PHY-EXP-03'], 'Check imitation of danced gestures.', ['scarf throw-clap-catch'], ['Reproduces a short danced gesture'],
  'Movement words.', 'Scarves. [SR-SCREEN] for filmed examples.', 'None specific.')
B('EXP', 2, 'Discover the stage space (dance)', 'Découvrir l\'espace scénique.',
  'Official examples: as in EXP-01.', ['ART-SPE-02'], 'Check use of a marked stage.', ['rug stage areas'], ['Moves to front, back and sides of a marked stage'],
  'Stage words.', 'Rug stage.', 'None specific.')
B('EXP', 3, 'Active spectator posture (from 4)', 'Développer une posture de spectateur et de spectatrice actifs.',
  'Official examples: as in EXP-01.', ['ART-SPE-01'], 'Check watching and commenting.', ['watch-and-tell'], ['Watches a short dance and says one thing about it'],
  'Opinion frames.', 'Family.', 'None specific.')
B('COO', 1, 'Play cooperatively', 'Jouer en coopérant.',
  'Official examples (paraphrased) for this table: organise with others to chase or catch an opponent, move objects between zones; chase or escape, protect a zone or steal objects, defend targets or knock them down; play in a group identifying the target zone and players\' roles; accept defeat in a game with rules ("Promenons-nous dans les bois", "Les trois refuges").',
  ['PHY-COO-02'], 'Check cooperation in a carry game.', ['carry-together game'], ['Cooperates with another player toward a shared goal'],
  'Cooperation words.', 'Family. [SR-COLL]', 'None specific.')
B('COO', 2, 'Attacker / defender roles', 'Jouer en exerçant des rôles différents : attaquant, attaquante et défenseur, défenseuse.',
  'Official examples: as in COO-01.', ['PHY-COO-01'], 'Check role understanding.', ['protect-the-cushion'], ['Plays attacker then defender correctly'],
  'Role nouns.', 'Family. [SR-MOVE]', 'None specific.')
B('COO', 3, 'Cooperate respecting others and rules', 'Coopérer dans le respect des autres et des règles communes.',
  'Official examples: as in COO-01 (accept defeat).', ['PHY-COO-03'], 'Check rule-following and accepting defeat.', ['win/lose game'], ['Follows the rules and accepts defeat with support'],
  'Phrases: "Bravo", "On rejoue".', 'Family.', 'None specific.')

# ---------------- D4 ARTS ----------------
B('DES', 1, 'Experiment with tools, supports, materials; choose', 'Expérimenter la diversité des outils, des supports, des matériaux et faire des choix.',
  'Official examples (paraphrased): draw a person or an animal using different tools, supports and media and observe the effects; draw the fruit of the "grocery" corner, dolls\' clothes.',
  ['ART-DES-01'], 'Check tool choice.', ['three-tool drawing'], ['Chooses a tool for an effect'], 'Tool names.', '[SR-ART]', 'None specific.')
B('DES', 2, 'Draw with intent to represent (from 4)', "S'exercer au dessin avec une intention de représentation.",
  'Official examples: as in DES-01.', ['ART-DES-02'], 'Check representational drawing.', ['draw a person'], ['Draws a recognisable person or animal'],
  'Describe in French.', '[SR-PRIV]', 'None specific.')
B('GRA', 1, 'Fine motor skill', 'Exercer et développer sa motricité fine.',
  'Official examples (paraphrased) for this table: daily use of the class graphic repertoire to practise motifs (loops, spirals, geometric shapes); identify and reproduce motifs photographed in school or neighbourhood; choose and reproduce motifs from cultural repertoires (artworks, pottery motifs, mosaics, fabrics, embroidery).',
  ['ART-GRA-01'], 'Check fine motor control.', ['peg and bead play (GS)'], ['Threads large beads or uses pegs with control'],
  'Hand words.', '[SR-SMALL] near the PS sibling.', 'None specific.')
B('GRA', 2, 'Spot graphic patterns in the environment (from 4)', 'Repérer des motifs graphiques issus de son environnement.',
  'Official examples: as in GRA-01.', ['ART-GRA-02'], 'Check motif spotting.', ['motif hunt'], ['Finds three motifs at home or in textiles'],
  'Motif words.', 'Local textiles.', 'None specific.')
B('GRA', 3, 'Reproduce and create more elaborate motifs', 'Reproduire et créer des motifs de plus en plus élaborés.',
  'Official examples: as in GRA-01.', ['ART-GRA-01', 'MTH-MOT-02'], 'Check motif reproduction.', ['copy a spiral or zigzag'], ['Reproduces a spiral and a zigzag'],
  'Shape words.', 'Paper.', 'None specific.')
B('VOL', 1, 'Plastic constituents (colours, shapes, materials, rhythms)', "S'approprier les constituants plastiques (couleurs, formes, matières, rythmes, etc.).",
  'Official examples (paraphrased) for this table: explore nuances of a colour through mixtures or support colour and light; make a mobile with folded papers for an exhibition; collectively illustrate the cover of an invented sea story after observing some works (e.g. Hokusai\'s Great Wave, Berthe Morisot, Georgia O\'Keeffe, Helen Frankenthaler).',
  ['ART-VOL-02'], 'Check colour mixing and material exploration.', ['colour-mixing tray'], ['Mixes two colours and names the result'],
  'Colour words.', '[SR-ART]', 'None specific.')
B('VOL', 2, '2D/3D composition for a project', 'Réaliser une composition en deux ou trois dimensions en fonction d\'un projet individuel ou collectif.',
  'Official examples: as in VOL-01.', ['ART-VOL-04'], 'Check project-based making.', ['folded-paper mobile'], ['Makes a composition for a stated purpose'],
  'Planning words.', '[SR-TOOLS]', 'None specific.')
B('VOL', 3, 'Discover forms of artistic expression (from 4)', "Découvrir différentes formes d'expression artistique.",
  'Official examples: as in VOL-01.', ['ART-GRA-03'], 'Check familiarity with artworks.', ['art-card looking'], ['Describes one artwork seen'],
  'Description frames.', '[SR-SCREEN]', 'None specific.')
B('IMG', 1, 'Still vs moving images', "Différencier une image fixe d'une image animée.",
  'Official examples (paraphrased) for this table: begin frame-by-frame animation (stop-motion); compose a new image assembling elements of other images (cut, fold, glue); in a documentary book distinguish photographs from illustrations of the same subject; describe an album illustration (colours, graphic technique, full-page or framed).',
  ['ART-IMG-01'], 'Check still/moving distinction with a flip book (screen-free).', ['paper flip book'], ['Explains the difference between a picture and a flip book'],
  'Words: fixe, ça bouge.', 'Screen-free flip book. [SR-SCREEN]', 'Stop-motion on devices is optional only.')
B('IMG', 2, 'Make images from existing images', "Fabriquer des images à partir d'images existantes.",
  'Official examples: as in IMG-01.', ['ART-IMG-02', 'ART-VOL-03'], 'Check collage making.', ['magazine collage'], ['Composes a new image by assembling cut-outs'],
  'Words: découper, coller.', '[SR-TOOLS]', 'None specific.')
B('IMG', 3, 'Name graphic elements of an illustration', "Identifier et nommer des éléments graphiques d'une illustration.",
  'Official examples: as in IMG-01.', ['ART-IMG-02'], 'Check description of an illustration.', ['illustration talk'], ['Names colours and technique of an illustration'],
  'Words: dessin, photo, couleur.', 'Books.', 'None specific.')
B('VOX', 1, 'Explore the richness of one\'s voice', 'Découvrir et explorer la richesse de sa voix.',
  'Official examples (paraphrased) for this table: reproduce by imitation short, held, low, high sounds and volume variations; sing softly, slowly or quickly to express joy, sadness; say or sing from memory a rhyme or song varying volume or timbre, increasingly autonomously (e.g. "Promenons-nous dans les bois"; "Un éléphant qui se balançait").',
  ['ART-VOX-01'], 'Check voice variation.', ['high/low voice game'], ['Reproduces high and low sounds'], 'Voice words.', '[SR-SOUND]', 'None specific.')
B('VOX', 2, 'Sing expressing an emotion', 'Chanter en exprimant une émotion.',
  'Official examples: as in VOX-01.', ['ART-VOX-02', 'ART-PRA-01'], 'Check expressive singing.', ['happy/sad singing'], ['Sings a line happily then sadly'],
  'Emotion words.', 'Oral.', 'None specific.')
B('VOX', 3, 'At least eight rhymes/songs', 'Dire ou chanter au moins huit comptines ou chants, en réinvestissant les comptines apprises l\'année précédente.',
  'Official examples: as in VOX-01.', ['ART-VOX-03'], 'Check French repertoire size at entry (English songs noted separately).', ['repertoire inventory'], ['Sings several French rhymes from memory'],
  'Repertoire card box.', 'Oral.', 'The child\'s prior repertoire may be mainly English; GS target VOX-03 rebuilds the French repertoire.')
B('INS', 1, 'Produce sounds with body, objects, instruments', "Produire des sons à partir de son corps, d'objets et d'instruments.",
  'Official examples (paraphrased) for this table: reproduce a rhythm with claves alternating with the adults; rub, crumple and tear papers to explore and compare sounds; listen and reproduce with triangles or clapping the rhythm proposed by a peer in a small group.',
  ['ART-INS-01'], 'Check sound production.', ['paper sounds'], ['Produces and compares paper sounds'], 'Verbs.', '[SR-SOUND]', 'None specific.')
B('INS', 2, 'Adapt gesture to produce a requested sound', 'Adapter son geste pour produire un son en fonction d\'une consigne.',
  'Official examples: as in INS-01.', ['ART-INS-02'], 'Check gesture control.', ['soft/loud drum'], ['Produces a soft then a loud sound on request'],
  'Words: fort, doucement.', 'Pots.', 'None specific.')
B('INS', 3, 'Reproduce a simple rhythm together', 'Reproduire un rythme simple collectivement.',
  'Official examples: as in INS-01.', ['ART-INS-01', 'MTH-MOT-02'], 'Check rhythm echo.', ['clap echo'], ['Echoes a four-beat clapped rhythm'],
  'Counting beats.', 'Family. [SR-COLL]', 'None specific.')
B('ECO', 1, 'Music into movement and words', 'Traduire la musique entendue en mouvements et en mots.',
  'Official examples (paraphrased) for this table: move imitating the animal\'s gait from "L\'éléphant" (Saint-Saëns, Carnival of the Animals) or Lili Boulanger\'s "D\'un matin de printemps", then describe movements orally; share feelings in a group after extracts of "Émilie Jolie" (Philippe Chatel) and Mozart\'s "The Magic Flute"; after several listenings of extracts of Prokofiev\'s "Peter and the Wolf" or André Popp\'s "Piccolo, Saxo et compagnie", associate an instrument with a story character.',
  ['ART-ECO-01'], 'Check movement plus words.', ['animal music walk then tell'], ['Moves to music and describes the movement'],
  'Movement words.', 'Parent-sourced audio. [SR-SOUND]', 'None specific.')
B('ECO', 2, 'Express emotions after listening', 'Exprimer ses émotions après l\'écoute d\'un extrait musical.',
  'Official examples: as in ECO-01.', ['ART-ECO-02'], 'Check emotion vocabulary after listening.', ['how-does-it-make-you-feel'], ['Names an emotion felt after an extract'],
  'Emotion words.', 'Optional audio.', 'None specific.')
B('ECO', 3, 'Discover at least two heritage works', 'Découvrir au moins deux œuvres musicales patrimoniales.',
  'Official examples: as in ECO-01.', ['ART-ECO-01'], 'Check prior exposure; any gap is covered by GS ECO-03.', ['listen to a known work'], ['Recognises at least one heritage work'],
  'Titles.', 'Optional audio.', 'Prior exposure may be unknown; entry check only.')
B('PRA', 1, 'Emotions with body and voice (from 4)', 'Se familiariser avec l\'expression des émotions par le corps et la voix.',
  'Official examples (paraphrased) for this table: express anger in different ways referring to a story or illustrations; pretend to be an animal or character from the class literature, tales and rhymes; play together diverting objects\' usual use (a hoop becomes the house, a scarf the wolf\'s tail).',
  ['ART-PRA-01'], 'Check emotional expression in play.', ['angry/happy theatre'], ['Shows an emotion with body and voice'],
  'Emotion words.', '[SR-EVAR]', 'None specific.')
B('PRA', 2, 'Simple roles (from 4)', 'Se familiariser avec des rôles simples.',
  'Official examples: as in PRA-01.', ['ART-PRA-02'], 'Check pretend roles.', ['animal pretend'], ['Plays an animal or character role'],
  'Role words.', 'Props.', 'None specific.')
B('PRA', 3, 'Play in a collective staging (from 4)', 'Se familiariser avec le jeu dans une mise en scène collective.',
  'Official examples: as in PRA-01 (objects diverted).', ['ART-PRA-03'], 'Check joint pretend staging.', ['hoop-house staging'], ['Uses an object as something else in a shared scene'],
  'Stage words.', 'Family. [SR-COLL]', 'None specific.')
B('SPE', 1, 'Familiarise with the stage space', 'Se familiariser avec l\'espace scénique.',
  'Official examples (paraphrased) for this table: after a performance, recall characters, places, scenery, costumes; say what one liked or not, what was scary or funny, and listen to peers; take part in workshops led by actors, clowns, jugglers, dancers, mimes.',
  ['ART-SPE-02'], 'Check stage/audience understanding.', ['stage set-up'], ['Shows stage and audience areas'], 'Stage words.', 'Home stage.', 'None specific.')
B('SPE', 2, 'Familiarise with suitable works', 'Se familiariser avec des œuvres adaptées.',
  'Official examples: as in SPE-01.', ['ART-SPE-01'], 'Check recall of a show.', ['recall a puppet show'], ['Recalls characters and places of a show'],
  'Recall frames.', '[SR-SCREEN]', 'None specific.')
B('SPE', 3, 'Meet artists (from 4)', 'Rencontrer des artistes.',
  'Official examples: as in SPE-01.', [], 'No before-4 basis; check any prior experience (optional).', ['talk about artists seen'], ['Names one kind of performer seen (clown, dancer)'],
  'Job words.', 'Optional. [SR-COLL]', 'Entry check only; outings optional.')

# ---------------- D5 TIME AND SPACE ----------------
B('TRP', 1, 'Say the moment of the day', 'Énoncer le moment de la journée où l\'on se situe.',
  'Official examples (paraphrased) for this table: recognise morning, noon, afternoon, evening, night and day and use the words correctly; situate an activity in the week before or after a reference day; name the days of the week; situate events with aujourd\'hui, demain, hier; use tenses progressively ("Demain, je serai en vacances.", "Hier, je suis allé jouer au parc.", "Quand j\'étais petit..."); name winter and summer and identify their main features according to the local context.',
  ['TSP-TRP-02'], 'Check day-moment words.', ['moment-of-day ritual'], ['Says le matin / l\'après-midi / le soir correctly'],
  'Time words.', 'Evening Teka sessions as anchor.', 'None specific.')
B('TRP', 2, 'Reference days in the week', 'Établir des jours qui servent de repères dans la semaine.',
  'Official examples: as in TRP-01.', ['TSP-TRP-01'], 'Check weekly anchors.', ['weekly picture calendar'], ['Places an activity before or after a reference day'],
  'Day names.', 'Family weekly events.', 'None specific.')
B('TRP', 3, 'The week has seven days', 'Savoir que la semaine est une suite de sept jours.',
  'Official examples: as in TRP-01.', ['TSP-TRP-01'], 'Check days-of-week sequence in French.', ['days song'], ['Names the seven days in order'],
  'French day names.', 'Song.', 'None specific.')
B('TRP', 4, 'Present, future, passé composé, emerging imparfait', 'Employer le présent, le futur, le passé composé et commencer éventuellement à employer l\'imparfait pour évoquer des évènements et les resituer dans le temps.',
  'Official examples: as in TRP-01.', ['LNG-SYN-02', 'TSP-CHR-01'], 'Check tense use for time situating.', ['yesterday/tomorrow talk'], ['Uses hier with passé composé and demain with a future form'],
  'Tense frames.', 'Oral.', 'None specific.')
B('TRP', 5, 'Deepen the notion of season', 'Approfondir la notion de saison par des observations sur la végétation et le climat.',
  'Official examples: as in TRP-01 (winter/summer per local context).', ['TSP-TRP-04'], 'Check seasonal observation (seasons as locally observed).', ['weather journal'], ['Describes a local seasonal feature'],
  'Weather words.', 'Local climate. [SR-OUT]', 'None specific.')
B('CHR', 1, 'Retell the chronology of a simple story', 'Restituer la chronologie des actions majeures d\'une histoire simple.',
  'Official examples (paraphrased) for this table: retell the beginning of a repetitive story, at least one element of the action and how it ends; use au début, ensuite, pour finir, quand, en même temps, il y a longtemps.',
  ['TSP-CHR-03'], 'Check story chronology.', ['story card ordering'], ['Orders four pictures of a story'], 'Connectors.', 'Books.', 'None specific.')
B('CHR', 2, 'Relate an action with first connectors', 'Relater et expliquer une action, une procédure en utilisant de premiers connecteurs structurants afin d\'inscrire les activités récurrentes de la vie quotidienne dans le temps.',
  'Official examples: as in CHR-01.', ['TSP-CHR-01', 'LNG-SYN-03'], 'Check procedure telling.', ['how-I-wash-my-hands retell'], ['Explains a routine with au début / ensuite / pour finir'],
  'Connectors.', 'Routines.', 'None specific.')
B('DUR', 1, 'Some durations are stable', 'Percevoir que certaines durées sont stables.',
  'Official examples (paraphrased) for this table: discover the function and use of an hourglass or timer; understand and use pendant, depuis, court, long.',
  ['TSP-DUR-02'], 'Check sand-timer understanding.', ['sand-timer task'], ['Says the timer always lasts the same time'],
  'Duration words.', 'Sand/kitchen timer.', 'None specific.')
B('DUR', 2, 'Enrich duration vocabulary', 'Enrichir le répertoire de mots qui font référence à la durée.',
  'Official examples: as in DUR-01.', ['TSP-DUR-03'], 'Check pendant/depuis/court/long.', ['duration word game'], ['Uses pendant or depuis correctly'],
  'Words.', 'Oral.', 'None specific.')
B('EXS', 1, 'Constructions under a constraint', 'Réaliser des constructions de pièces solides ou de formes planes à partir d\'une contrainte.',
  'Official examples (paraphrased) for this table: compose simple motifs with wooden shapes and reproduce them on paper; determine the effect of a move on a board game ("Les petits chevaux"); observe an object\'s sizes according to its position using photos and identify the one furthest from the photographer; trace letters, write words in a given space; on a stage space, move considering others\' positions to avoid touching them; understand and use nouns (le côté, le lieu, l\'espace, la marche, la montée, le parcours, la descente, le tournant, le trajet, la ronde, la file, le contour), verbs (tourner, se diriger, espacer, serrer, s\'approcher, s\'éloigner, traverser) and words (au milieu, à droite, à gauche, d\'un côté, de l\'autre, entre, plus haut, plus bas, au fond, à l\'intérieur, à l\'extérieur, immense, minuscule).',
  ['TSP-EXS-01'], 'Check building to a constraint.', ['tower with only five blocks'], ['Builds to a given constraint'], 'Spatial words.', 'Blocks.', 'None specific.')
B('EXS', 2, 'Place objects relative to each other', 'Situer des objets entre eux.',
  'Official examples: as in EXS-01.', ['TSP-EXS-07'], 'Check entre / au milieu.', ['hide between'], ['Places a toy between two others on request'],
  'Words.', 'Toys.', 'None specific.')
B('EXS', 3, 'Place objects relative to self; near/far', 'Situer des objets par rapport à soi, différencier la proximité de l\'éloignement.',
  'Official examples: as in EXS-01.', ['TSP-EXS-06'], 'Check near/far and self-reference.', ['near/far toys'], ['Says which toy is closest to them'],
  'Words.', 'Room.', 'None specific.')
B('EXS', 4, 'Orient and use a sheet of paper', 'Orienter et utiliser correctement une feuille de papier.',
  'Official examples: as in EXS-01 (trace letters in a given space).', ['LNG-GES-03'], 'Check paper orientation.', ['start-here sticker'], ['Orients the sheet and starts at the top left'],
  'Words: en haut, à gauche.', 'Paper.', 'None specific.')
B('EXS', 5, 'Place oneself relative to others', 'Se situer par rapport aux autres.',
  'Official examples: as in EXS-01.', ['TSP-EXS-07'], 'Check positioning in a line or circle.', ['line-up game'], ['Says who is in front of and behind them'],
  'Words.', 'Family. [SR-COLL]', 'None specific.')
B('EXS', 6, 'Use known spatial markers and learn new ones', 'Employer les marqueurs spatiaux précédemment acquis et en acquérir de nouveaux.',
  'Official examples: as in EXS-01 (vocabulary lists).', ['TSP-EXS-07'], 'Check spatial vocabulary in French.', ['describe-the-room'], ['Uses several spatial words correctly'],
  'English spatial knowledge noted separately.', 'Room.', 'None specific.')
B('REP', 1, 'Represent a known space', 'Représenter un espace connu.',
  'Official examples (paraphrased) for this table: represent by a model the classroom, playground or nearby environment with bricks, rolls, boxes; represent in volume the places visited by a story character; describe and draw the route of a physical activity session using landmarks and spatial markers; from three or four elements (sticks, tokens), compose as many different motifs as possible in varied spaces and draw them.',
  ['TSP-REP-02'], 'Check a simple model of a room.', ['box model of a room'], ['Builds a recognisable model of a room'],
  'Words.', 'Boxes. [SR-PRIV]', 'None specific.')
B('REP', 2, 'Retell a movement from a representation', 'Restituer oralement un déplacement à partir d\'une représentation.',
  'Official examples: as in REP-01.', ['TSP-REP-02'], 'Check route telling from a drawing.', ['route from a drawing'], ['Tells a route from a simple drawing'],
  'Route words.', 'Drawings.', 'None specific.')
B('REP', 3, 'Represent a movement', 'Représenter un déplacement.',
  'Official examples: as in REP-01 (draw the route).', ['TSP-REP-02'], 'Check drawing a route.', ['draw the route'], ['Draws a route just walked'],
  'Words.', 'Paper.', 'None specific.')
B('REP', 4, 'Compose and represent elements', 'Composer et représenter divers éléments.',
  'Official examples: as in REP-01 (motifs with 3-4 elements, then drawn).', ['TSP-EXS-01'], 'Check composing and drawing arrangements.', ['stick arrangements drawn'], ['Draws an arrangement of three or four objects'],
  'Words.', 'Sticks.', 'None specific.')
B('ENV', 1, 'Characterise the nearby outdoor environment', 'Caractériser l\'environnement extérieur proche.',
  'Official examples (paraphrased) for this table: identify main elements characterising places explored on an outing near school (pharmacy cross, traffic lights, pedestrian crossings, house numbers); explore a forest and a pond or the town centre during a school outing and identify features (flora, fauna, housing, shops) with the adults.',
  ['TSP-ENV-01'], 'Check naming of nearby outdoor features.', ['walk-and-name'], ['Names three outdoor features near home'],
  'Words.', '[SR-OUT]', 'Outings are family-dependent.')
B('ENV', 2, 'Discover less familiar spaces', 'Découvrir des espaces moins familiers.',
  'Official examples: as in ENV-01.', ['TSP-ENV-01'], 'Check any experience of other places (books count).', ['landscape book'], ['Describes one less familiar place from a book or visit'],
  'Words.', 'Books. [SR-OUT]', 'None specific.')

# ---------------- D6 LIVING THINGS, MATTER, OBJECTS ----------------
B('ANI', 1, 'Recognise life-cycle stages', 'Reconnaître une ou plusieurs étapes d\'un cycle de vie à partir de l\'observation d\'animaux et de plantes.',
  'Official examples (paraphrased) for this table: notice and describe changes in a plant\'s growth from regular photographs; cite animals that lay eggs and others that carry their young; know the food preferences of animals reared or studied; say whether an animal flies, walks, crawls, jumps, climbs, runs or swims; avoid crushing the small animals of the playground to protect them.',
  ['VIV-ANI-02'], 'Check life-stage recognition.', ['baby/adult animal cards'], ['Names one stage of a plant or animal life'],
  'Words.', 'Pictures.', 'None specific.')
B('ANI', 2, 'Essential needs (from 4)', 'Identifier et décrire les besoins essentiels de quelques animaux et de végétaux à partir d\'observations d\'élevage, de cultures et des soins prodigués.',
  'Official examples: as in ANI-01.', ['VIV-ANI-03'], 'Check knowledge that plants need water.', ['plant care talk'], ['Says a plant needs water and light'],
  'Words.', 'Pot plant.', 'None specific.')
B('ANI', 3, 'Modes of movement and habitats', 'Observer et nommer le mode de déplacement de quelques animaux en relation avec leur milieu de vie.',
  'Official examples: as in ANI-01.', ['VIV-ANI-01'], 'Check movement verbs for animals.', ['how-does-it-move game'], ['Says how three animals move'],
  'Verbs: voler, ramper, nager.', 'Pictures.', 'None specific.')
B('ANI', 4, 'Respect life in all its forms', 'Respecter la vie sous toutes ses formes.',
  'Official examples: as in ANI-01.', ['VIV-ANI-03'], 'Check gentle behaviour with small animals.', ['observe-without-harm'], ['Observes a small animal without harming it'],
  'Words.', '[SR-OUT]', 'None specific.')
B('COR', 1, 'Name the parts of the body (from 4)', 'Identifier et nommer les parties du corps humain.',
  'Official examples (paraphrased) for this table: place pieces of a human-body puzzle naming arms, hands, legs, head, neck, trunk; associate eyes and sight, nose and smell, tongue and taste, skin and touch, ear and hearing; notice physical changes linked to growth using concrete items (clothes, shoes, family photos, personal height chart); perform independently first hygiene gestures (wash hands, blow nose).',
  ['VIV-COR-01'], 'Check body vocabulary in French.', ['body puzzle'], ['Names major body parts in French'],
  'English body words noted separately.', 'Puzzle.', 'None specific.')
B('COR', 2, 'Sense organs and perception', 'Identifier et nommer des organes sensoriels et les modalités de perception associées.',
  'Official examples: as in COR-01.', ['VIV-COR-02'], 'Check sense-organ matching.', ['sense matching'], ['Matches eyes/seeing, ears/hearing'],
  'Words.', 'Cards.', 'None specific.')
B('COR', 3, 'Changes linked to growth', 'Observer des changements liés à sa croissance.',
  'Official examples: as in COR-01 (clothes, shoes, height chart).', ['VIV-COR-01'], 'Check awareness of growing (generic, optional personal items).', ['old shoe vs new shoe'], ['Says that they have grown (bigger shoes)'],
  'Words: grandir, plus grand.', 'Personal items optional. [SR-PRIV]', 'None specific.')
B('COR', 4, 'Body hygiene rules', 'Connaître quelques règles d\'hygiène corporelle et de propreté.',
  'Official examples: as in COR-01.', ['VIV-COR-03'], 'Check independent hand washing.', ['hand-washing check'], ['Washes hands independently'],
  'Routine phrases.', 'Routines.', 'None specific.')
B('OBJ', 1, 'Differentiate materials; object vs material', 'Différencier des matériaux en fonction de leurs propriétés et différencier un objet du matériau qui le constitue.',
  'Official examples (paraphrased) for this table: classify objects or material samples by testing properties (magnetism, permeability, opacity, transparency): "La cuillère en fer ou en acier est attirée par l\'aimant mais pas la cuillère en bois."; choose among a cutter, scissors or a wooden knife what best makes identical biscuits in a cooking workshop; build a pinwheel following photographed or drawn steps; sort and throw waste in the appropriate bin.',
  ['VIV-OBJ-01'], 'Check object/material distinction.', ['magnet spoon test'], ['Says a spoon can be made of metal or wood'],
  'Material words.', 'Large magnet. [SR-SMALL]', 'None specific.')
B('OBJ', 2, 'Choose tools for a technical action', 'Désigner et utiliser des outils ou des objets adaptés à une situation et à une action technique.',
  'Official examples: as in OBJ-01.', ['VIV-OBJ-03'], 'Check tool choice.', ['which-tool game'], ['Chooses the right tool for cutting dough'],
  'Tool names.', '[SR-TOOLS]', 'None specific.')
B('OBJ', 3, 'Build from a model', 'Réaliser une construction, fabriquer un objet à partir d\'un modèle.',
  'Official examples: as in OBJ-01 (pinwheel from step pictures).', ['VIV-OBJ-04'], 'Check following step pictures.', ['three-step craft'], ['Builds from a three-step picture model'],
  'Step words.', '[SR-TOOLS]', 'None specific.')
B('OBJ', 4, 'Eco-gestures shown by the adult', 'Reproduire quelques gestes respectueux de l\'environnement montrés par l\'adulte.',
  'Official examples: as in OBJ-01 (sort waste).', ['VIV-OBJ-03'], 'Check imitation of eco-gestures.', ['tap-off and bin-sorting'], ['Turns off the tap when shown'],
  'Phrases.', 'Home.', 'None specific.')
B('MAT', 1, 'A condition for ice to melt', 'Identifier une condition favorable à la fusion de la glace.',
  'Official examples (paraphrased) for this table: look together for ways to melt ice cubes (e.g. to free a character trapped inside), test them and record observations; make a feather move by producing wind with the body (blow gently, wave a hand) and with objects (card, bicycle pump, small fan); observe that some solids such as salt dissolve in water while others such as rice, sand or bark pieces do not.',
  ['VIV-MAT-04'], 'Check that warmth melts ice.', ['free-the-toy ice game'], ['Says that ice melts faster in the sun or the hand'],
  'Words.', 'Freezer if available.', 'None specific.')
B('MAT', 2, 'Show air by moving it', 'Mettre en évidence la présence d\'air en le mettant en mouvement.',
  'Official examples: as in MAT-01 (feather and wind).', ['VIV-MAT-02'], 'Check producing wind.', ['feather blow'], ['Moves a feather by blowing or fanning'],
  'Words.', 'Feather or paper.', 'None specific.')
B('MAT', 3, 'Solids that dissolve or not (from 4)', 'Distinguer les solides qui se dissolvent dans l\'eau de ceux qui ne se dissolvent pas.',
  'Official examples: as in MAT-01 (salt vs rice, sand, bark).', ['VIV-MAT-03'], 'Check observation of dissolving.', ['salt vs sand cup'], ['Says salt "disappears" and sand stays'],
  'Words.', '[SR-WATER]', 'None specific.')

# ---------------- EVAR ----------------
B('CRP', 1, 'EVAR from 4: name body parts', 'Nommer les différentes parties du corps.',
  'Official proposals (paraphrased) for this objective: from picture books or drawn boards, spot and name body parts and physical similarities and differences between girls and boys; discover pregnancy and birth, especially when a child is born around the class, starting from the children\'s own representations; during motor courses express fear of climbing up or down, joy of success, the pleasure of trying (and accept mistakes); from sketches, albums, writings or drawings, name and describe characters\' emotions by reading their facial expressions.',
  ['EVR-CRP-01'], 'Check calm, accurate body vocabulary.', ['album body naming'], ['Names body parts calmly with family-chosen accurate words'],
  'Parent chooses vocabulary consistent with the programme.', 'Albums only. [SR-EVAR]', 'None specific.')
B('CRP', 2, 'EVAR from 4: pregnancy and birth (contextual)', 'Découvrir ce qu\'est une grossesse et la naissance.',
  'Official proposals: as in CRP-01 (from children\'s representations, notably when a baby is born nearby).', ['EVR-CRP-01'],
  'Optional and contextual: only if the topic arises (e.g. a baby in the wider family) or through an age-appropriate album chosen by the parent.',
  ['album about a new baby (optional)'], ['Can say that a baby grows in the mother\'s belly before birth (if the topic has arisen)'],
  'Simple factual words.', 'Never forced; no questions about family plans. [SR-EVAR] [SR-PRIV]', 'Entry check is optional; absence of evidence is not a gap.')
B('CRP', 3, 'EVAR from 4: four basic emotions', 'Découvrir et identifier ses émotions (quatre émotions de base : joie, tristesse, peur, colère), ses sentiments, et les reconnaître quand on les ressent.',
  'Official proposals: as in CRP-01.', ['EVR-CRP-03', 'ART-PRA-01'], 'Check naming of joie, tristesse, peur, colère in French.', ['emotion faces'], ['Names the four basic emotions in pictures'],
  'Emotion words; English for the parent only.', 'Fiction first. [SR-EVAR]', 'None specific.')
B('REL', 1, 'EVAR from 4: define trust', 'Définir la notion de confiance.',
  'Official proposals (paraphrased) for this objective: describe from albums about secrets the characters\' emotions and the secret-makers\' motives; discover that a secret must not hurt and that any situation of discomfort, suffering or danger must not be a secret but shared with a trusted adult, with examples of positive secrets (a poem, a present, a card) and of situations to report; make a "trusted adults daisy"; identify adults with whom one can share joys and sorrows and who could help; explore what could disturb trust; reflect on possible changes of trusted people if something frightens or causes unease; attend to sensations in varied activities and express them; in class-life situations, use tools or phrases ("j\'ai besoin d\'aide", a help card, a help corner) to ask for help.',
  ['EVR-REL-01'], 'Check a child-level idea of trust.', ['trust story talk'], ['Says what a trusted person does (listens, helps)'],
  'Simple words.', '[SR-EVAR]', 'None specific.')
B('REL', 2, 'EVAR from 4: a trusted adult', 'Définir un adulte de confiance comme un adulte à qui l\'on peut parler, susceptible d\'apporter une aide, avec qui l\'on se sent bien (école, famille, environnement médical, sportif, etc.).',
  'Official proposals: as in REL-01.', ['EVR-REL-01'], 'Check that the child can name kinds of trusted adults.', ['trusted-adults daisy (drawn, kept at home)'], ['Names kinds of adults who can help (parent, teacher, doctor)'],
  'Words: un adulte de confiance.', 'Drawing stays at home. [SR-EVAR] [SR-PRIV]', 'None specific.')
B('REL', 3, 'EVAR from 4: identify a trusted adult', 'Identifier un adulte de confiance.',
  'Official proposals: as in REL-01.', ['EVR-REL-01'], 'Check that the child can identify at least one trusted adult (not recorded by name).', ['daisy of trusted adults'], ['Points to or names (aloud only) a trusted adult'],
  'No names stored. [SR-PRIV]', '[SR-EVAR]', 'None specific.')
B('REL', 4, 'EVAR from 4: forbidden behaviours even with a trusted adult', 'Savoir qu\'il existe des comportements interdits, même avec un adulte de confiance.',
  'Official proposals: as in REL-01.', ['EVR-CRP-02', 'EVR-REL-01'], 'Check the child knows some behaviours are not allowed, using album situations only.', ['album-based rule talk'], ['Says that nobody may hurt them or touch their private parts (except care with a parent/doctor)'],
  'Calm, factual phrasing.', 'Album-based; no interrogation. [SR-EVAR]', 'Safeguarding concerns are referred to qualified professionals, not handled by Teka.')
B('REL', 5, 'EVAR from 4: secret vs danger to share', 'Distinguer ce que l\'on peut garder pour soi ou entre enfants (un secret) d\'une situation de danger ou de violence qu\'il est important de partager avec un adulte de confiance.',
  'Official proposals: as in REL-01 (positive secrets vs situations to report).', ['EVR-REL-01'], 'Check the good-secret / must-tell distinction with examples.', ['surprise vs bad secret sort'], ['Sorts a birthday surprise and a hurting situation correctly'],
  'Words: une surprise, un secret, je le dis à un adulte.', 'Parent never promises secrecy when safety is at stake. [SR-EVAR]', 'None specific.')
B('REL', 6, 'EVAR from 4: attend to one\'s sensations', 'Renforcer son attention à ses sensations.',
  'Official proposals: as in REL-01.', ['VIV-COR-02'], 'Check naming of body sensations.', ['body-scan game (hot, cold, tired)'], ['Names a sensation (j\'ai froid, j\'ai mal)'],
  'Sensation words.', '[SR-EVAR]', 'None specific.')
B('REL', 7, 'EVAR from 4: ask for help for self or others', 'Savoir demander de l\'aide pour soi ou pour les autres.',
  'Official proposals: as in REL-01 (help phrases, help card).', ['VIV-COR-03'], 'Check help-seeking phrase in French.', ['help card'], ['Says "J\'ai besoin d\'aide" or uses a help card'],
  'Key phrase.', 'Home help card.', 'None specific.')
B('SOC', 1, 'EVAR from 4: skills regardless of sex', 'Prendre conscience qu\'il est possible d\'acquérir et de développer des compétences diversifiées, quel que soit son sexe.',
  'Official proposals (paraphrased) for this objective: take part in activities through mixed, open use of all play spaces (kitchen corner, garage, DIY, dressing up), artistic and physical activities, materials of varied colours; describe one\'s family and close environment (e.g. with the child\'s life notebook); read albums on "Qu\'est-ce qu\'une famille ?", observe different types of families (images, photos, stories), talk about one\'s family with other children.',
  ['EVR-SOC-01'], 'Check openness to all activities.', ['all-toys play'], ['Plays with varied toys without stereotype comments'],
  'Words.', '[SR-EVAR]', 'None specific.')
B('SOC', 2, 'EVAR from 4: family structures and respect', 'Appréhender, comprendre et respecter les différentes structures familiales à partir de ce que l\'élève a observé dans son environnement proche.',
  'Official proposals: as in SOC-01.', ['EVR-CRP-03'], 'Check respectful talk about different families in albums (no requirement to describe one\'s own family).', ['family album reading'], ['Says that families can be different'],
  'Words: une famille.', 'Albums; own family description optional only. [SR-EVAR] [SR-PRIV]', 'None specific.')
B('SOC', 3, 'EVAR from 4: develop social links', 'Développer des liens sociaux (aller vers l\'autre, entrer en relation, etc.).',
  'Official proposals: as in SOC-01.', ['LNG-DIS-01'], 'Check approaching others (sibling, peers).', ['asking-to-play rehearsal'], ['Approaches another child or adult to play'],
  'Phrases.', 'Home rehearsal. [SR-COLL]', 'None specific.')
