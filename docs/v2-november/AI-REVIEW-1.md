# November 2026 V2 lessons: AI pedagogical review, round 1 of 2 (2026-12-07)

**This is an AI review by a fresh-context Claude session. No human did it. It is not an educator, French listening,
safeguarding or rights review, and it closes no human gate.** Nothing was edited except this file. Nothing was committed.

**Scope and method**
- Worktree `teka-v2-november`, branch `claude/v2-november-2026`, HEAD `f80ddb6`. 63 lessons, 189 activities.
- I dumped every activity to text: intro, prompt, help, positive, retry, adult text, params, and the alt text of each picture.
- I read the player mechanics in `src/components/v2/pilot`. The choice cards show the `labelFr` as text. Sort groups are told apart only by their picture and printed label.
- I compared every item with October and December by prompt similarity and picture sets.
- **Pictures opened:**
  - local-art contact sheets POS-1/2 and ROW-1;
  - per-activity sheets I rendered for ms1106-1, ms1120-1, gs1112-1, ps1113-1, ps1113-3, ms1117-2, ms1123-2, ps1118-1, gs1113-1, ps1119-3 and ps1125-1.
- **Judged from alt text and briefs only:** the 11 AI pictures (goat and laundry stories, portraits), which are not drawn yet.
- I made no claim about audio. I did not read `STATUS.md`.

Severity: **BLOCKER** = wrong or ambiguous answer, leak, harm or unusable. **MAJOR** = the objective is weakened, feedback is wrong or misleading, an item is duplicated, or the grades are not differentiated. **MINOR** = wording, polish or consistency.

## Findings register

### Blockers

| ID | File / key | Problem | Correction |
|---|---|---|---|
| B1 | 11-19 PS `ps1119-3` | « Qu’est-ce qu’on fait après le repas ? » has the distractor `laver` (MEAL-OKA-WASH). **[seen]** Oka washes his hands in a basin next to a bowl of fruit, and nothing shows it is before the meal. Families who eat with their hands (fufu) wash *after* the meal too, so this distractor is also correct. | Replace `laver` with a choice that is clearly not « après le repas », e.g. `reveil` = P04-ART-WAKE (« Oka se réveille »). |
| B2 | 11-30 GS `gs1130-2` | The intro says « C’est sa chèvre **à lui** ». Nino is the only male portrait, so the pronoun gives the answer. The retry (« la chèvre est à son petit frère ») does the same. | I: « Rappelle-toi l’histoire de la chèvre. Le matin, quelqu’un attache la chèvre à un piquet, près de la maison. » R: « Pas encore. Pense au tout début de l’histoire : qui attache la corde au piquet ? » |
| B3 | 11-25 PS `ps1125-1` | The intro picture is P04-ART-B3-PS-OKA-SWEEP. **[seen]** Oka holds a broom, which is the answer of this 2-choice balle/balai item. The help (« sert à nettoyer le sol ») and the retry also answer by meaning. The item also repeats October `ps1001-1` and December `ps1203-2` (« Touche le balai. »). | Use OKA-WAVE as the intro picture. Replace the pair with a new minimal pair not scored in Oct/Dec, e.g. « bateau / gâteau » or « pain / bain », with 3 choices. H: « Écoute bien : « … ». Redis-le jusqu’au bout. » No meaning cue. |
| B4 | 11-23 MS `ms1123-2` | The order of `diner` → `pyjama` is not determined. **[seen]** Both pictures are night scenes (moon and stars), so the help « Regarde le ciel et la lumière » cannot separate them, and many families put pyjamas on before supper. Also, **[seen]** SCHOOL-MORNING shows a girl, while the prompt and the other three pictures are « il », a boy. | Keep 3 cards (reveil, ecole, diner), or replace `pyjama` with P04-ART-SLEEP-type « il dort, la lune brille ». Use a boy going to school, or say « l’enfant » without a pronoun. |
| B5 | 11-04 MS `ms1104-3` | The intro says « Écoute encore la dernière phrase : « Puis Nino lui donne de l’eau. » », and then the prompt asks for the end of the story. The intro gives the answer. The retry « Elle boit » does too. | I: « L’histoire finit bien. Pense à ce qui arrive tout à la fin. » R: « Pas encore. À la fin, la chèvre n’est plus dans le potager : elle est revenue près de la maison. » |
| B6 | 11-16 GS `gs1116-2` | Same defect as B5. The intro describes the final picture: « Il lui donne de l’eau, et Sara la caresse. » | I: « Quand la chèvre est rattrapée, l’histoire n’est pas tout à fait finie. Écoute la question. » Keep the help. |
| B7 | 11-16 GS `gs1116-1` | The intro says « Nino a une grande sœur, Sara … La sœur de Nino lui barre le chemin ». The help adds « C’est la grande sœur de Nino. » Both give the answer just before the question is asked. | I: « Rappelle-toi l’histoire. La chèvre est partie dans le potager. Les deux enfants courent pour l’attraper. » H: « Deux enfants s’aident : l’un attrape la corde, l’autre se met devant la chèvre. Qui se met devant ? » |
| B8 | 11-17 MS `ms1117-2` | **[seen]** The answer 4+1 is the only uneven split. The distractors are 2+2 and 3+3, both symmetrical. A child can pick the odd layout without counting. | Distractors SPLIT-BANANA 3+1 (4) and 4+2 (6), or 3+3 against answer 3+2. All three uneven, with at least one sharing a side count with the answer. New local art is needed. |

### Major

| ID | File / key | Problem | Correction |
|---|---|---|---|
| M1 | All ART.SND lessons (PS 11-02, 11-12, 11-26; MS 11-05, 11-18, 11-27; GS 11-06, 11-20) | **Sound pictures and patterns:** no real sound is played. The child matches a TTS onomatopoeia (« cui-cui », « tchic ») to a picture, which is word knowledge more than « identify a sound source ». ART.SND.GS.01 « contrasting qualities » (loud/soft, high/low) is never exercised. The summaries are honest about this.<br>**gs1120-3 objective:** it is a purely visual pattern sort tagged ART.SND.GS.01. | Record the objective as only partially covered until real recorded sounds exist (see `media/needs-sound-asset.tsv`). Re-tag gs1120-3 to a MAT.PAT objective, or make it sound-led. |
| M2 | `ps1105-2`, `ps1117-2`, `ps1130-3` | Each item has 2 choices, so the retry only fires when the child picked the wrong strip. The retry then says « Dans **l’autre** file, les bananes sont toutes ensemble / il y a deux fleurs/bols ensemble », which describes the strip the child chose as « l’autre ». The feedback is factually wrong. | « Pas encore. Dans **cette** file, les bananes sont toutes ensemble. Cherche banane, mangue, banane, mangue. » Same fix for the other two. |
| M3 | `ps1110-3` | The help « une grande cuillère pour servir la soupe » sends the child toward the `cuillere` distractor. | H: « Écoute : « louche ». Redis-le : « louche », pas « bouche ». » Or replace the `cuillere` distractor with a non-kitchen object. |
| M4 | `ps1110-1`, `ps1110-2`, `ps1125-2` (and B3) | LAN.PHON.PS.01 asks the child to tell close sounds apart. The help and retry answer by meaning instead:<br>- « pas un animal qui nage », « plumes jaunes »;<br>- « on l’enfile sur un fil »;<br>- « C’est un légume… Cherche le légume ».<br>This bypasses the listening. | Help and retry repeat the word slowly and contrast it with the other: « Écoute : « poussin ». Pas « poisson ». Redis-le avec moi. » |
| M5 | `ps1127-3` H, `ms1112-2` R, `ms1127-1` R | The help or retry says the answer word: « Ferme les yeux… », « Bouche tes oreilles… ». | `ps1127-3` H: « Cache ton visage avec tes mains : vois-tu encore l’oiseau ? Qu’est-ce que tu as caché ? » `ms1127-1` R: « Pas encore. Pose tes mains sur les côtés de ta tête : le « boum » devient tout petit. » |
| M6 | `ps1104-1` R | « Écoute : la poule cherche son poussin. **Touche la poule.** » This is a direct instruction to touch the answer. | R: « Pas encore. Écoute encore l’histoire : un animal dort, un animal court, un animal appelle « cot-cot ». » |
| M7 | `ps1119-1`, `ms1116-1`, `ms1123-1`, `gs1125-1` | The help or retry states the order, or its first and last cards: « D’abord … ensuite … et après on part », « Commence par le soleil. Finis dans la maison. », « Avant de manger … On dort quand la lune brille. ». With 3–4 cards, that leaves nothing to solve. October treated this class as a blocker. | Help asks rather than tells: « Qu’est-ce qui arrive en premier ? Regarde chaque image. » Keep only one anchor in the retry, never the full sequence. |
| M8 | `ms1113-1` (plat/volume), `ms1124-1` (fruits/légumes/outils), `gs1104-2` (comme « balle »/autrement) | The sort groups are coloured baskets with only a printed label. A non-reader cannot know which basket is which. October left the same issue open. | Group pictures should carry the category: a sheet of paper versus a box; a fruit, a vegetable and a hammer; a ball versus a cross or an empty card. Or say the mapping in the intro: « le panier rouge, c’est… ». |
| M9 | `ms1124-1` H | « Fruit sucré, ou légume ? », but `citron` is a fruit and is sour. | H: « Est-ce qu’on le mange ? Est-ce un fruit, qui pousse sur un arbre, ou un légume ? Ou est-ce un outil pour travailler ? » |
| M10 | `ms1110-3` (and `ms1130-1`, milder) | The intro says Oka « en a déjà trois dans son panier », but the basket on screen is empty and the child must place 4. A child who adds 1 « de plus » is marked wrong. | I: « Oka fait un collier. Il veut trois perles, et encore une de plus. » `ms1130-1` I: « Sara veut garder quatre graines, et sa grand-mère lui en donne une de plus. » |
| M11 | `ms1112-1` | « Avec quoi **sens**-tu que l’éponge est mouillée ? » comes ten days after « sentir la fleur → le nez » (`ms1102-1`), and `nez` is a distractor here. | P: « Avec quoi touches-tu l’éponge pour savoir si elle est mouillée ? » |
| M12 | `ms1106-1` | **Duplicate:** the prompt is identical to October `ms1006-3` (« la tortue est la dernière »).<br>**Regression:** it uses 4-animal rows where October used 5. | Ask for a new rank (« le cinquième », « l’avant-dernier » is too hard, so use « le cinquième » in 6-animal rows), or keep the last but with 6 animals. |
| M13 | `ms1119-2` | It is the same item as October `ms1012-3`: same prompt, same answer picture STRIP6-OKA-4, and an overlapping distractor. `ms1119-3` also has the answer 4. | Start from case 3 → 5 (or 4 → 6). Make 1119-3 start from 1 → 3 so that the two answers differ. |
| M14 | `gs1113-1` | It repeats October `gs1028-3` (pose la tasse, same answer and LIFT distractor), so GS gets no step up. | Use a new precise verb pair (verser / remplir, or « débarrasser / ranger » only), or drop the item. |
| M15 | `ps1130-2` | **[seen]** Every « sur » item is an animal on a chair, and every « dans » item is a food or ball in a container. The child can sort animals from objects with no spatial concept. | Mix them: POS-BALL-ON-CHAIR → sur, a banana on a table (new local art) → sur, and keep BALL-IN-BASKET and BANANA-IN-BUCKET → dans. |
| M16 | `gs1124-2`, `gs1124-3` | Both order tasks reduce to « sort the strips by Oka’s position, left to right ». No knowledge of the days or of hier/demain is needed. | Turn 1124-3 into a listen_and_choose: « Aujourd’hui, c’est jeudi. Touche la bande d’hier. » Choices are positions 3, 4 and 5. Give 1124-2 a start other than lundi (« mercredi, jeudi, vendredi »). |
| M17 | `gs1118-2` H, `gs1118-3` H | « Continue : sept, huit. » and « recule de deux cases : sept, six. » The help says the answer. | « Pose ton doigt sur six. Avance d’une case à chaque saut : combien de sauts ? Où arrives-tu ? » Same backwards for 1118-3. |
| M18 | `gs1130-3` | The help « Ce n’est pas Nino… C’est une grande personne. » leaves only the grandmother. Sara herself is a distractor for « qui… avec Sara », which is illogical. | Replace the `sara` portrait with a neutral adult (e.g. a market woman) once one exists. H: « Pense au début de l’histoire du linge : qui tient la corde avec Sara ? » |
| M19 | `gs1119-2` | **Story order:** the item quotes « l’histoire du linge », but GS first hears that story on 11-25 (`gs1125-1`). Only MS heard it earlier, on 11-16.<br>**Cause versus effect:** the distractors (hang, fold) do not test it. | Move the item after 11-25, or tell the story in its intro. Replace the `soleil` distractor with WASH-RUN (the consequence, « elles rentrent le linge »). |
| M20 | `gs1102-2`, `gs1125-2` | LAN.STORY.GS.01 is about inferring. Here the distractors (balle, natte; balle, seau) are ruled out by world knowledge, so no inference from the text is needed. | `gs1102-2`: choices feuille / eau (the goat drinks at the end) / ombre (shade). The inference « peu d’herbe → à manger » then decides. `gs1125-2`: parapluie / seau / panier de linge. |
| M21 | `gs1127-1`, `gs1127-2` + summary | The intros say the answer (« commence par la lettre N », « La première est la lettre u »). The summary claims the child « trouve le N du début de Nino ». 1127-2 also repeats `gs1110-2` almost exactly. | I: « Écoute : « Nino ». Quelle lettre est au début ? » with no answer in the intro. In 1127-2, use « une » with choices u / n / m. |
| M22 | GS `gs1120-1`, `gs1120-2` against MS `ms1118-1`, `ms1118-2` | They use the same images and the same AB/AAB sound-to-strip mapping, so the grades are not differentiated. | GS: use 3-sound units (ABC) or longer units, or have the child produce the next 2 elements. |

### Minor

| ID | File / key | Problem → correction |
|---|---|---|
| m1 | `ms1117-1` | **[seen pattern]** The answer 2+2 is the only symmetric split. Make one distractor symmetric too, e.g. 1+1 or 3+3. |
| m2 | `ps1103-3` R | « …de quel côté en reste-t-il ? Ce n’est pas celui-là. » is confusing for PS. Use « Pas encore. Mets une banane d’ici avec une banane de là. Quel côté n’a plus de banane ? » |
| m3 | `ms1116-2` H | The help quotes « De gros nuages gris arrivent », which is the answer label. Use « Écoute : Sara lève la tête vers le ciel. Qu’est-ce qui arrive dans le ciel ? » |
| m4 | `gs1113-3` adult | « Je bois / Je pose » are not a first-sound pair. Use « des pois / je bois » or « poire / boire », and keep « un pain / un bain ». |
| m5 | `ps1123-2` adult | The tickling game: add « seulement si votre enfant aime ce jeu ; sinon, faites semblant de prendre son jouet ». |
| m6 | `ps1109-3` adult | « Vous vous arrêtez tout de suite » does not say what the adult is doing. Use « Faites semblant de prendre son jouet. Quand il dit « Stop ! », arrêtez tout de suite. » |
| m7 | Progression | November MS already does AB, AAB and ABB sound patterns. December MS 12-14 goes back to AB/AAB, so check December for regression. |
| m8 | `ms1119-3` | The intro picture shows Oka above « un », while the text says « il part du deux ». Use NUMSTRIP6-OKA-2 if it exists. |
| m9 | `gs1109-2`, `gs1109-3` | Both answers are 8. Change one, e.g. Sara has 5 → 6. |
| m10 | `ps1102-2`, `ps1126-1/2` | French goats « chevrotent » (« mê-ê »), while « bêê » is the sheep’s cry. The educator should decide whether to keep it. |
| m11 | `ps1109-1/2`, `ms1102-1/3`, `ps1127-1/2/3` | The French is awkward: « Pour prendre une tasse, avec quoi fais-tu ? » and « Avec quoi est-ce que **je** mange ? ». Use « Avec quoi prends-tu une tasse ? » and « Avec quoi manges-tu ? ». |
| m12 | Intro text or step does not match its picture | **Intro text vs picture:**<br>- `ps1120-1`: says Oka, the picture shows a child.<br>- `ps1118-1`: OKA-HOUSE has no cup.<br>- `ps1124-1`: « le modèle en haut » is not visible at the intro.<br>- `ms1117-3`: the text describes shells, the picture shows pebbles.<br>- `ms1110-2`: « des poissons » with an empty bucket.<br>**Step vs activity:** `ms1105-3` has the step « Marche lentement » in a clapping activity. |
| m13 | Near-duplicates (low stakes) | - `ps1126-1` = Dec `ps1214-2` (cot-cot).<br>- `ps1110-1` ≈ Dec `ps1203-3` (poussin).<br>- `ps1111-2` = Dec `ps1223-2` (marmite).<br>- `ms1113-3` = Dec `ms1210-3` (cube).<br>- `ms1111-2` arrosoir = Dec `ms1203-3`.<br>- `ms1127-1` repeats `ms1102-2` within the month.<br>- `gs1127-3` reuses the bol/bouton/poule/pain of `gs1104-2`.<br>- `gs1104-3` reuses « bol » as the answer twice in one lesson. |
| m14 | `gs1103-2` | « dix » is the only two-digit card, and the retry says « deux chiffres ». Add 12 or 16, or drop the cue from the retry. |
| m15 | POS art **[seen]** | - The cup size varies across CUP-ON/UNDER/NEXT-TABLE, and the answer in `ps1106-3` is the largest. Normalise the cup scale.<br>- DOG-UNDER-CHAIR reads as « devant la chaise »: the dog is taller than the space under the seat. Shrink the dog or move it back. |
| m16 | `ps1110-2` | « Un seul son change au milieu » is wrong: perle adds a sound. Use « Écoute bien : ces deux mots sont presque pareils. » |
| m17 | MS VIV.BODY (11-02, 11-12, 11-27) | It reuses the PS body close-ups and much the same questions as PS (smell/flower, taste/mango). It barely steps up from PS. Consider the DEC child-senses scenes. |
| m18 | `gs1102-3` | The answer depends on GOAT-CHASE showing Sara barring the way. GOAT-BACK shows Sara caring for the goat, which is also « aider ». Check this once the art is drawn. |
| m19 | `ps1120-2` | The wooden « anneau » may not read as a toy to a 3-year-old. Use a doll or a car. |
| m20 | `gs1110-3` | u/U and n/N differ mainly by size on separate cards. That is the concept, but an educator should check the rendering. |
| m21 | `gs1124-1` | « Touche la bande où Oka est sur demain » is awkward. Use « Touche la bande où Oka est sur le jour de demain. » |

## Per-grade assessment

**PS (21 lessons)**
- **Strengths:** sound and story recall, position words with new consistent local art, AB patterns, and gentle « stop / aide-moi » work. Wording is short and the guided moments make no overclaim.
- **Blockers:** 11-19-3 (hand-washing after meals) and 11-25-1 (broom in the intro, a third use of « balai »).
- **Recurring weaknesses:**
  - phonology items answered by meaning;
  - wrong « l’autre file » retries;
  - help or retry that says the answer;
  - the animal/object confound in the 11-30 sort.

**MS (21 lessons)**
- **Strengths:** good progression on « un de plus », decomposition and ordinal rows; rich sound-pattern work (AB, AAB, ABB); clear goat and laundry stories.
- **Blockers:**
  - the dinner/pyjama order (11-23-2);
  - the end of the story given in the intro (11-04-3);
  - the odd-one-out 4+1 split (11-17-2).
- **Other issues:**
  - sort groups that only a reader can tell apart;
  - the « sucré » citron help;
  - the « déjà trois » build mismatch;
  - two October duplicates (11-06-1, 11-19-2);
  - the senses lessons repeat PS content.

**GS (21 lessons)**
- **Strengths:**
  - most ambitious and mostly correct: relative positions in rows, number forms to 10, ±1, decomposing 6, weekdays, plans, « avant de / parce que »;
  - all strip counts and pattern answers are correct;
  - the GS shortfall on dates and the week, open since October, is addressed here.
- **Blockers:** three story leaks (11-16-1, 11-16-2, 11-30-2 « à lui »).
- **Major issues:**
  - help that states the answer (11-18, 11-30-3);
  - inference items whose distractors are trivial;
  - weekday orders solvable by position;
  - the laundry story quoted before GS hears it;
  - sound objectives tested only through imitations;
  - letter intros that give the answer.

## Counts
- **BLOCKER:** 8 (B1–B8).
- **MAJOR:** 22 (M1–M22).
- **MINOR:** 21 (m1–m21).

Human gates (educator, French listening, safeguarding, rights, child testing, owner acceptance) remain open.
