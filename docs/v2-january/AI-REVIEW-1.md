# January 2027 V2 lessons: AI pedagogical review, round 1 (2026-12-07)

**This is an AI review by a fresh-context Claude session. No human did it.** It is not an educator, French-listening,
safeguarding, illustration or rights review, and it closes no human gate. No repository file was edited; nothing was
committed. `docs/v2-january/STATUS.md` and every author self-assessment were **not** read.

**Scope:** worktree `/Users/Apple/.codex/worktrees/teka-v2-january/teka_edu`, branch `claude/v2-january-2027`, HEAD
`eee64d1`. 57 lessons (19 dates × PS/MS/GS), 171 activities. Rule set: `docs/v2-november/AUTHORING-GUIDE.md` (and the
October/December guides it makes binding), `docs/v2-january/CURRICULUM-MAP.md`, `COVERAGE.tsv`,
`content/v2/foundations/cycle1-objectives.json`.

Severity: **BLOCKER** = wrong answer, unsolvable, harmful, or answer given away. **MAJOR** = strong cue, misleading
help, objective/evidence-mode mismatch, duplicate, age-inappropriate. **MINOR** = wording/polish.
`[seen]` = I opened the picture.

## Summary counts

| Severity | Count |
| --- | --- |
| BLOCKER | 6 |
| MAJOR | 17 |
| MINOR | 28 |
| **Total** | **51** |

Grade spread of the blockers: PS 1, MS 2, GS 3. Two of them come from one root cause: the story text told to MS and GS
never names the grandmother, but the item asks for her (J1-2, J1-3).

## Findings register

### Blockers

| ID | Sev | Lesson / key | Defect | Evidence | Suggested fix |
| --- | --- | --- | --- | --- | --- |
| J1-1 | BLOCKER | LSN2-PS-0101 (01-05) `ps0105-1` | The help, retry and positive steer the child to the wrong choice. **[seen]** `OCT-ART-SIL-BUCKET` has **no visible handle**: it is a plain trapezoid with two small knobs. `OCT-ART-SIL-CUP` (a distractor) is the only silhouette with a clear handle. | H « Pense au seau : il est haut, avec une anse en haut. » R « Cherche l’ombre avec une anse, comme le seau. » P « on voit son anse. » | Describe what the bucket silhouette actually shows: « Le seau est haut, plus large en haut qu’en bas, sans anse sur le côté. » R: « Pas encore. Cette ombre a une anse sur le côté : c’est une tasse. Cherche l’ombre haute, plus large en haut. » Or redraw SIL-BUCKET with its bail handle. This item also repeats October `ps1007-2` (see J1-12). |
| J1-2 | BLOCKER | LSN2-MS-0109 (01-15) `ms0115-2` | Unsolvable from the heard story, and the retry gives the answer. MS hears the story only on 01-15. Neither intro names the grandmother: « Sara appelle quelqu’un à l’aide ». The retry then names her. If the child picks Sara, the retry is also false: Sara *is* in the story. | I « Sara appelle quelqu’un à l’aide. » P « Qui fait partir le chat doucement ? » R « Cette personne ne vient pas dans l’histoire. Sara appelle sa grand-mère. » | Tell the fact in the narration of `ms0115-1` or `ms0115-2`: « Sara appelle sa grand-mère, qui fait partir le chat doucement. » Then ask « Qui fait partir le chat ? » R: « Pas encore. Écoute encore la fin : Sara appelle quelqu’un de sa famille. Qui vient ? », with no name. |
| J1-3 | BLOCKER | LSN2-GS-0108 (01-14) `gs0114-2` | Unsolvable from the heard story. In `gs0114-1` the GS narration stops at the chicks hiding, and `gs0114-2` says only « quelqu’un de la maison ». GS does not hear « grand-mère » until 01-20. The four portraits (maman, grand-mère, Nino, Sara) leave a guess. | I « elle appelle quelqu’un de la maison, qui fait partir le chat doucement. » P « Qui Sara appelle-t-elle ? » | Add to the `gs0114-1` narration: « Sara appelle sa grand-mère ; la grand-mère fait partir le chat doucement. » Keep `gs0114-2`'s intro neutral (« Rappelle-toi la fin de l’histoire. »). This also makes LAN.STORY.GS.02 (« recover relations ») measurable. |
| J1-4 | BLOCKER | LSN2-MS-0110 (01-18) `ms0118-3` | The intro states the answer. It works out exactly the asked quantity (4 + 1 = 5) just before the prompt asks for it. | I « Un de plus, c’est le nombre qui vient juste après. Quatre, et encore un : cinq. » P « La poule a quatre grains de maïs. Elle en veut un de plus. » | Model with another number: « Deux, et encore un : trois. » Or change the item to « un de plus que cinq » (6 ≤ MS limit). |
| J1-5 | BLOCKER | LSN2-GS-0116 (01-26) `gs0126-3` | The intro gives the answer by its shape: T is the only one of F, E, T made of **two** straight strokes. The help also names the letter (« té ») and describes it. | I « Le début de « tortue » s’écrit avec une lettre faite de deux traits droits. Ces trois lettres ont toutes des traits droits » H « La lettre de « tortue » s’appelle « té ». Elle a un trait debout et un trait couché tout en haut. » | I: « Écoute : « tortue », « tomate », « table ». Ils commencent pareil. Quelle lettre écrit ce début ? » H: « Redis « tortue » tout doucement. Quelle lettre as-tu vue au début de « tomate » ou de « table » ? » Do not name or describe the letter in the help. |
| J1-6 | BLOCKER | LSN2-GS-0114 (01-22) `gs0122-3` | The intro gives the answer. It says the chicks drink water, that the plant does not eat grains, and that without water it wilts. That leaves « eau » by direct recall. | I « Les poussins mangent des graines et boivent de l’eau. La plante de haricot, elle, ne mange pas de graines. Mais sans eau, elle fane. » | I: « Les poussins et la plante de haricot sont vivants. Pense à ce dont chacun a besoin. » H: « Que donne Sara aux poussins ? Que fait Sara pour ses plantes ? » Also see J1-22: « needs » is P in the evidence limit. |

### Major

| ID | Sev | Lesson / key | Defect | Evidence | Suggested fix |
| --- | --- | --- | --- | --- | --- |
| J1-7 | MAJOR | LSN2-PS-0107 (01-13) `ps0113-1`, `ps0113-2`; LSN2-PS-0119 (01-29) `ps0129-1` | **Objective and age mismatch.** MAT.PROB.PS.02 says « select the result of a simple **pictorial** transformation after the model », and PS.01 says « visible quantity ». These items are purely verbal: no picture shows the start state or the added or removed item, and the 3-year-old must hold « deux tomates » in mind. The help asks PS to **count on** (« continue à compter après deux / après un »), a GS strategy. In `ps0129-1` the model in the intro is a removal, but the item is an addition. | P « Il y a deux tomates. On en ajoute une. Touche l’image qui montre les tomates maintenant. » H « continue à compter après deux. » `ps0129-1` I « il y avait deux bananes. Oka en prend une. » | Show the start state as the intro picture (`COLL-TOMATO-2` / `COLL-MANGO-1` in a bowl), and say the change while it is visible. H: « Montre les deux tomates. Puis montre celle qu’on ajoute. Compte-les toutes : un, deux… » (count all, not count on). Give `ps0129-1` an addition model. |
| J1-8 | MAJOR | LSN2-PS-0111 (01-19) `ps0119-2` | The retry of a **« le moins »** item says « plus ». This breaks the checklist rule « no spoken « plus » that can mean « no more » ». A 3-year-old hears « plus » and taps the bigger group. | R « Fais des paires : quel groupe n’a plus de bouchon en premier ? » | R: « Pas encore. Un bouchon ici, un bouchon là. Quel groupe est fini le premier ? » |
| J1-9 | MAJOR | LSN2-PS-0111 (01-19) `ps0119-1` | **Duplicate** of October `ps1002-3` in a core (non-vacation) lesson. The prompt is identical (« Où y a-t-il le plus de poissons ? »), 2 against 3 fish, and the answer is again the 3-fish group. Only the layout of the 3-group changed (compact → spread), which is just enough to pass the validator. | Oct `ps1002-3`: FISH-2-SPREAD / FISH-3-COMPACT, target most. Jan: FISH-2-SPREAD / FISH-3-SPREAD, target most. | Use a new pair at PS range with a new sprite (e.g. bouchons 1 vs 3 spread, or fish 3 compact vs 2 spread with target « le moins »). |
| J1-10 | MAJOR | LSN2-GS-0118 (01-28) `gs0128-1` | **Duplicate** of October `gs1027-2`: the same route (robinet → manguier), the same answer `OCT-ART-MAP-ROUTE-TAP-TREE`, and 2/3 of the same choices (TAP-HOUSE). Only one distractor was swapped. | Oct « Sara part du robinet et va jusqu’au manguier. » / Jan « Tu es au robinet. Tu vas jusqu’au manguier. » | Use a route not scored before (e.g. portail → poulailler with a distractor that starts at the portail), or move to an « alternate viewpoint » or 2-step route item. That is what TEM.SPACE.GS.01 « revise » should add. |
| J1-11 | MAJOR | LSN2-MS-0117 (01-27) `ms0127-2` | **Duplicate** of November `ms1120-2`. It is the same intro picture (`OCT-ART-CONFIG-SNAIL-NO-SHELL`), the same question (the shell piece) and the same answer (rond). Only the choice cards were recoloured (green → new orange JAN cards), which avoids the validator. Also, the configuration is **not visible** during the question, and the help solves the memory task by naming the shape. | Nov: choices SHAPE-SQUARE/TRIANGLE/CIRCLE-GREEN, rond. Jan: JAN-ART-SHAPE-*-ORANGE, rond. H « la place de la coquille est toute ronde, sans coin. » | Use a configuration not used before for MS (e.g. CONFIG-CART-NO-WHEEL with circle / square / rectangle), or the « assemble » direction (which drawing does this piece complete). H: « Repense à la place en pointillés : avait-elle des coins ? » |
| J1-12 | MAJOR | Vacation lessons: `ps0105-1`, `ps0106-1`, `ms0105-2`, `gs0105-1`, `gs0108-2` | **Near-duplicates of October items.** Each has the same prompt and the same answer picture, and 2/3 of the choices are shared. This contradicts the slot plan: COVERAGE says « new sets only », and for PS 01-05 « SIL cards not used in Oct/Nov questions ». | `ps0105-1` = Oct `ps1007-2` (« Touche l’ombre du seau. »); `ps0106-1` = Oct `ps1014-2` (marcher → pieds); `ms0105-2` = Oct `ms1021-2` (« Touche le cône. »); `gs0105-1` = Oct `gs1015-2` (h minuscule); `gs0108-2` = Oct `gs1005-2` (« bouton » → poisson). | Replace each with a new target/choice set: other silhouettes, other body actions (« avec quoi goûtes-tu ? »), solids with a different answer (cylindre), another lowercase letter (n among m, u, r), another rhyme model. |
| J1-13 | MAJOR | LSN2-MS-0102 (01-06) `ms0106-1` | The help gives the number to build for the second bowl (the successor, which is the skill being practised). | H « Compte les perles du premier bol : trois. Pour une de plus, continue : quatre. » | H: « Compte les perles du premier bol. Pour une de plus, mets la même chose, puis encore une perle. » |
| J1-14 | MAJOR | LSN2-MS-0110 (01-18) `ms0118-1` | The help ends on the answer (3 + 2 = **5**). November M17 classed this pattern as MAJOR. | H « Tu as déjà trois mangues dans ta tête. Continue avec tes doigts : quatre, cinq. » | H: « Garde trois dans ta tête. Lève un doigt pour chaque mangue que maman ajoute, et continue à compter. » |
| J1-15 | MAJOR | LSN2-MS-0105 (01-11) `ms0111-3` | The printed labels of the order cards give the order. The player shows `labelFr` under each card and announces it to screen readers. GS (`gs0112-1/3`) correctly uses « ruban A/B… ». | labels « le ruban court », « le ruban moyen », « le ruban long » | Use neutral labels: « ruban A », « ruban B », « ruban C ». |
| J1-16 | MAJOR | LSN2-MS-0106 (01-12) `ms0112-1` | The printed labels give the answer of the sort. | items labelled « trois points », « cinq points » to be sorted under the 3 and the 5 | Use positional labels: « première carte » … « quatrième carte » (as GS `gs0127-1` does). |
| J1-17 | MAJOR | LSN2-MS-0118 (01-28) `ms0128-2` | **Picture naming defeats the syllable sort.** **[seen]** `P04-ART-B2-GS-SEED` is one large red kidney bean. Children will name it « haricot » (3 syllables), which fits neither « un clap » nor « deux claps », and the intended « graine » is ambiguous under the e-final convention (J1-43). The printed label « la graine » does not help a non-reader. | item `graine` → group `un` | Replace with an unambiguous 1-syllable picture already in the library (« bol », « pain », « sac », « seau »). |
| J1-18 | MAJOR | LSN2-MS-0118 (01-28) `ms0128-1` | The story item is not answerable from text heard in the lesson. MS last heard the story on 01-15, 13 days earlier, and the intro does not retell who brings the grains. A child who skipped 01-15 cannot answer. The objective's evidence limit is « listening-only comprehension ». | I « Souviens-toi de l’histoire de la poule. Les œufs ont craqué, et les trois poussins ont faim et soif. » P « qui apporte des graines et de l’eau aux poussins ? » | Retell the relevant part in neutral terms, without the answer next to the question. E.g. retell the whole story in `ms0128-1`'s intro (as PS 01-28 and GS 01-20 do), then ask a different relation (« Qui ouvre ses ailes ? » is already PS; prefer « Qui couve les œufs ? » for MS). |
| J1-19 | MAJOR | LSN2-GS-0107 (01-13) `gs0113-3` | **Item not identifiable from its picture, and the science is doubtful.** **[seen]** `P04-ART-B2-GS-SAND-PATH` is a courtyard path with **green plants growing along it**. It is filed under « fane », and the only signal is the printed label « le sable sec ». Only 3 items. The intro speaks of « ces deux plantes », but the intro picture is the single sprout. | item `sable` « le sable sec » → `fane`; intro « Regarde ces deux plantes : l’une pousse bien, l’autre est fanée » with introIll BEAN-SPROUT | Use pictures that show water or no water: watering can, rain, water bowl vs. dry cracked earth (needs a card), a closed tap, sun only. Use 4 items, and show BEAN-YOUNG and BEAN-WILTED (the group pictures) when the intro names them. Also J1-22. |
| J1-20 | MAJOR | LSN2-GS-0116 (01-26) `gs0126-1` | The intro answers 2 of the 6 sort items: « mangue » → M and « seau » → S are both items. | I « « mangue » commence comme « maman », avec la lettre M. « Seau » commence comme « soleil », avec la lettre S. » | Model with words that are not items: « « maman » et « moto » commencent pareil, avec la lettre M ; « soleil » et « sel », avec la lettre S. » |
| J1-21 | MAJOR | LSN2-GS-0117 (01-27) `gs0127-1` | The intro answers 2 of the 4 sort items. « Sept points » (`NOV-ART-DOTS-7`) and « sept cailloux » (`NOV-ART-COLL-PEBBLE-7`) are both items going to « sept ». | I « Sept points, sept cailloux et le chiffre sept disent le même nombre. » | « Quatre points, quatre bananes et le chiffre 4 disent le même nombre. » Use NUMERAL-4 as the intro picture instead of NUMERAL-5. |
| J1-22 | MAJOR | GS `gs0113-2`, `gs0113-3`, `gs0122-2`, `gs0122-3`; PS `ps0114-2`, `ps0127-1` | **Evidence-mode mismatch.** For VIV.LIFE the objectives file says « O identify and order depicted stages. **P habitat, needs, categories** and environmental care ». These scored items judge needs (water for plants, what a goat eats) and categories (living/not living, animal/plant). GS.01's statement (« sort justified examples ») partly covers `gs0113-2`, but the needs items (`gs0113-3`, `gs0122-2`, `gs0122-3`, `ps0127-1`) are P by the stated limit. | evidenceLimit of VIV.LIFE.GS.01 / PS.01 | Keep the scored VIV.LIFE items on depicted stages and recognition (bean stages, egg→chick→hen, animal across depictions). Move needs and diet to `guided_practice` (water a plant together, talk about what the goat eats), or get an owner/educator decision recorded that « needs » may be scored. |
| J1-23 | MAJOR | PS `ps0115-1`, `ps0115-2`; GS `gs0108-3`, `gs0126-1`, `gs0126-2` | **TTS stands in for the phoneme or rhyme that is the objective.** These scored items depend entirely on the Piper voice making a phoneme or nasal contrast audible. The package's own `needs-sound-asset.tsv` says « Piper may blur the contrast » ([p]/[m], nasal [ɔ̃], [t]/[d]), yet the items stay scored. | needs rows for 01-15/PS, 01-08/GS, 01-26/GS | Treat these five items as gated: `WAITING_FOR_AUDIO` until a human recording exists, or a French-listening reviewer has explicitly passed each word. Do not count them as LAN.PHON evidence before that. |

### Minor

| ID | Sev | Lesson / key | Defect | Evidence | Suggested fix |
| --- | --- | --- | --- | --- | --- |
| J1-24 | MINOR | `ps0115-1`, `ps0115-2`, `ps0112-2`, `gs0114-1` | The grammatical gender of the article or pronoun narrows the choices. | « Touche **le** pain » (vs « la main »); « Touche **la** chèvre » (vs « le chat »); « Qui reste **assise** » (rules out le chien); « Touche-**le** » (rules out la chèvre). | « Écoute : « pain ». Touche l’image. »; « Qui reste sur les œufs ? »; « Touche cet animal. » |
| J1-25 | MINOR | `ps0112-1` H | The help cues the young animal: « des **petits** » leaves only the chick among hen / chick / cat. | « des petits sortent des coquilles » | H: « Écoute encore : les œufs craquent. Qui sort ? » |
| J1-26 | MINOR | `ps0114-1`, `ps0122-1`, `ps0122-2`, `gs0127-3`, `ms0105-2` | The help describes the one feature that only the answer has (cornes, anse sur le côté, petite queue, deux ronds, pointe + fond rond). Matching becomes feature-spotting on request. | e.g. `ps0122-2` « La pomme est ronde, avec une petite queue en haut. La balle est ronde, sans queue. » | Help first invites comparison (« Regarde le haut de chaque ombre. Laquelle ressemble à une pomme ? »). Put the distinctive feature in the retry only. |
| J1-27 | MINOR | `ps0111-2` R | The retry is confusing for PS. | « Une banane du modèle, une banane du groupe : en reste-t-il une seule ? » | « Pas encore. Recompte les bananes de ce groupe, une par une. » |
| J1-28 | MINOR | `ps0106-3` (guided) | The PS motif is an ABC sequence (tape, marche, stop). PS is « AB first », and the guided step labels have no repeat. | « Fais comme le grand : tape, marche, stop. » | « tape, marche, tape, marche ». |
| J1-29 | MINOR | `ps0126-3`, `ps0126-2` | The guided scene has the child say « Stop ! » after hurting their own finger, so there is nobody to stop. Also, `ps0126-2` (cover ears for loud noise) is a protection routine, which is « P » in VIV.BODY.PS.01's limit. | adult « Jouez une petite scène : « Aïe, mon doigt ! » Montrez comment dire « Stop ! » » | Scene: « Un enfant tire ton bras trop fort. » → « Stop ! » then « Aide-moi, s’il te plaît. » Rephrase `ps0126-2` as a sensory link (« Avec quoi entends-tu le bruit ? »). |
| J1-30 | MINOR | `ps0125` title/intro | The title is « Piou-piou, cot-cot », but no item is « piou-piou ». The intro says the story contains « piou-piou », but it does not. The sound was only heard in vacation lesson 01-08. | I « Dans l’histoire de la poule, les poussins font « piou-piou ». » | Retitle (« Cot-cot, ouaf ! »). I: « Dans la cour de la poule, il y a d’autres animaux. Écoute leurs voix. » |
| J1-31 | MINOR | `ps0129` | COVERAGE plans « build three », but the lesson builds two. The summary is consistent with the lesson, but the plan and lesson disagree. | COVERAGE « build three »; `ps0129-3` count 2 | Align one with the other. |
| J1-32 | MINOR | `JAN-ART-POS-BALL-NEXT-TABLE` (answer of `ps0107-2`), `JAN-ART-POS-BANANA-NEXT-TABLE` | **[seen]** The object overlaps the right table leg and sits under the edge of the table top. It can be read as « sous ». | contact sheet 03, comparison render | Move the object clearly clear of the leg, as in POS-CAT-NEXT-TABLE. |
| J1-33 | MINOR | Intro pictures | The intro picture does not match the intro text. | `ps0114-1` garden scene for « Voici des ombres d’animaux »; `ps0122-2` a cup; `ps0106-2` OKA-MARCH for hearing; `ms0106-3` pompon for « bouchons »; `ms0127-1` a **rectangle** while « triangle / carré » are explained; `gs0115-1` the snail **without** shell while « un rond orange posé sur un rectangle vert » is described **[seen]**; `gs0127-1` numeral 5 for « sept ». | Use the object named (SIL card, BOUCHON sprite, complete snail JAN-CONFIG-SNAIL, numeral 4/7 as fitting). |
| J1-34 | MINOR | `ms0113-2` | The intro defines « à côté de » with a cup-next-to-table picture, then the item asks « sur ». | I « « À côté de », c’est tout près… » P « …la balle est sur la table. » | Make the intro about « sur », or ask « à côté de ». |
| J1-35 | MINOR | `ms0108-3`, `gs0121-3`, `ms0121-2` (guided) | The step cards do not match the prompt. | `ms0108-3` « fort, puis doucement » but steps « Tape fort. / Stop. »; `gs0121-3` « des tapes et un petit son de voix » but steps tape / marche / m’arrête; `ms0121-2` « cailloux et feuilles » but step « une fleur ». | Align the step labels and pictures with the prompt. |
| J1-36 | MINOR | `ms0114-1` | « doux » is defined as « s’écrase un peu quand on le serre », which is « mou ». « Doux » is a texture (vs « rugueux »). | I « Un objet doux s’écrase un peu quand on le serre » | Use « mou / dur » for squeeze, or define « doux » by touch on the skin. |
| J1-37 | MINOR | `ms0119-2` | « tuut » is a horn sound, not a whistle (« tuiit », « fuiit »). | « le sifflet fait « tuut » » | « tuiit ». Check with French listening. |
| J1-38 | MINOR | `ms0125-1` | The intro gives the model's count, so the child does not count the model. | « six coquillages restent six coquillages » | « Serrés ou écartés, on compte de la même façon. » |
| J1-39 | MINOR | `ms0126-1/2`; `gs0120-2` vs `ps0128-1`/`ms0128-1`; `gs0107-1` vs `ms0122-2` | **Weak grade differentiation.** MS sensory items (nose for smell, hands for touch) are at PS level. Every grade gets « qui apporte les graines ? » → Sara. GS vacation route manguier → poulailler is the MS core item. | — | MS: two-sense situations (« tu goûtes et tu sens le pain »). GS: a relation the others do not get (« Pour qui la grand-mère vient-elle ? »). |
| J1-40 | MINOR | `ms0118-1`, `ms0118-2`, `ms0125-3` | MAT.PROB.MS.01 says « pictured addition, removal or missing part ». The items are verbal, as in December. `ms0118-1` asks for « l’image du panier », but the choices show loose mangoes with no basket. | P « Touche l’image du panier maintenant. » | « Touche l’image de toutes les mangues. » Use a SPLIT/COLL start picture as the intro (COVERAGE planned « COLL / SPLIT »). |
| J1-41 | MINOR | `ms0128-1` H | The help refers to a picture detail the child is not seeing and that the story does not mention (« accroupi », also masculine for Sara). | H « qui est accroupi près d’eux ? » | « Qui apporte à manger aux poussins dans l’histoire ? » (after J1-18 retelling). |
| J1-42 | MINOR | `ms0129` title | « longueurs et matières », but no materials item (the sort is garden vs kitchen tools). | — | « longueurs et outils ». |
| J1-43 | MINOR | `ms0107-1`, `ms0107-2`, `ms0128-2` | E-final words (« poule », « graine ») are fixed at one clap. Many classrooms clap « pou-le ». This is consistent with November (« pomme », « mangue » = 1), but it is unexplained to the adult and the item is scored. | `ms0107-2` distractor `poule` vs answer `poisson` | Avoid e-final words in scored syllable items. Otherwise add an adult note in the summary (« on tape les syllabes qu’on entend à l’oral »). |
| J1-44 | MINOR | `gs0118-2`, `gs0129-1`, `ms0128-2` | **[seen]** The « graines » given to chicks are red kidney beans (`COLL-SEED-*`, `P04-ART-B2-GS-SEED`). Raw kidney beans are not chick food, which conflicts with VIV.LIFE teaching. The library maize grain `P04-ART-B2-PS-GRAIN` exists. | P « Sara a neuf graines. Elle en donne quatre aux poussins. » | Use maize-grain COLL cards (new local cards), or change the story object (« haricots à planter »). |
| J1-45 | MINOR | `gs0105-3` | All three capital/lowercase pairs (O/o, S/s, U/u) have the same shape, so the sort is shape matching, not letter knowledge. | groups O, S, U | Include at least one pair with different forms (A/a, R/r, E/e, H/h). |
| J1-46 | MINOR | `gs0114` title / COVERAGE | The title asks « Pourquoi la poule ouvre-t-elle ses ailes ? », and COVERAGE promises « why the hen sits on the eggs, why she opens her wings ». No item asks either; `gs0114-1` asks whom the chicks fear. | — | Add « Pourquoi la poule reste-t-elle assise sur ses œufs ? » (pour les garder au chaud / pour manger / pour dormir, with neutral pictures), or retitle. |
| J1-47 | MINOR | `gs0115-3`; `gs0115` title | **[seen]** The two incomplete rockets show dashed outlines, so the complete one is found at a glance and the spoken recipe is not needed. This is weak for MAT.SHAPE.GS.02 « more complex ». The title names the boat, which is only a distractor. | choices ROCKET-NO-FINS / ROCKET / ROCKET-NO-NOSE | Make the distractors complete but wrong (blue nose, yellow fins, one fin), so the recipe must be checked. |
| J1-48 | MINOR | `gs0120-3` | Tagged LAN.ARTIC.GS.01 (« hear target contrasts in short connected speech »), but it is a retelling activity with no contrast. The retelling half is LAN.DISC/STORY production (P/X). | — | Add contrast pairs in connected speech (« La poule boude / la boule roule »), or re-tag. |
| J1-49 | MINOR | `gs0122-2` | The sprout (a small plant) could be read as « didn't grow because not watered ». The wilted plant is the best answer, but the sprout weakens it. | choices BEAN-YOUNG / BEAN-SPROUT / BEAN-WILTED | Use two healthy plants of the same stage plus the wilted one. |
| J1-50 | MINOR | `gs0126-1` | **[seen]** `P04-ART-B2-MS-POT` may be named « casserole » (C), not « marmite » (M). | item `marmite` → M | Prefer an M item with one obvious name (« moto », « mouton »). Or say the item names in the intro (« la marmite, le marteau… »). |
| J1-51 | MINOR | `ps0114-2` I | « Un animal bouge, mange et **respire**. » This implies plants do not breathe. | — | « Un animal bouge tout seul. Une plante pousse dans la terre. » |

## Cross-cutting observations

1. **Stories (« Les poussins de la poule »).** The facts are consistent with the illustration briefs (manguier, straw nest,
   three chicks, Sara brings grains and water, the cat approaches the nest, the hen opens her wings, Sara calls her grandmother). But the
   narration given to MS and GS leaves out the grandmother before asking for her (J1-2, J1-3). MS gets no retelling
   on 01-28 (J1-18). Every grade asks the same « qui apporte les graines ? » (J1-39). The GS « why » inferences in the
   plan are missing (J1-46). All four scenes are `WAITING_FOR_ILLUSTRATIONS`. I judged them from the briefs only. The
   briefs are sound: they include no answer-giving element, say exactly three chicks, and give HEN-CAT the grandmother at the door.
2. **Answer leaks in intros and helps** remain the most frequent defect class, as in November: J1-4, J1-5, J1-6, J1-13,
   J1-14, J1-20, J1-21, J1-11, J1-26. A mechanical check would catch most of them: does the answer word or number
   appear in the intro or help of the same activity? Is a sort item's name in the intro?
3. **Duplicates that pass the validator** by changing one card, a colour or a layout (J1-9, J1-10, J1-11, J1-12).
   The validator's exact-set rule is too narrow. I suggest it also flags the same prompt text with the same answer picture,
   and the same intro configuration with the same answer key, against earlier months.
4. **Mixed drawing sources:** **[seen]** NOV and JAN local cards come from the same renderer (POS, COLL-CUP, COLL-TOMATO,
   DOTS, CONFIG, SIL). Where the answer is the only NOV card (`ps0129-2`, `ms0125-2`, `gs0115-3`), there is no visible
   source cue. No finding.
5. **Readability of local cards [seen]:** the ribbon cards (one start line, 10-cell grid, same scale) are clear and well
   designed. The non-aligned GS pairs (`RIBBONS-YELLOW*-ORANGE*`) are correct for `gs0112-2`. ROW cards show the flag and
   5 animals clearly. The pattern strips are legible but the banana sprite is thin and small at phone width (PAT-*-BANANA-*).
   I recommend a device check. POS next-to-table cards: J1-32.
6. **Vacation 5–8 January:** every vacation objective also has a core date, verified by script, so no vacation-only
   objective exists. No core lesson depends on a vacation item. Every summary says it is optional and ends « C’est facultatif. ».
   There is no overdue or catch-up wording. The one leak is `ps0125-1`'s intro referring to « piou-piou » (vacation 01-08) as if
   it were in the story (J1-30). The vacation items are mostly recycled October questions (J1-12).
7. **Evidence modes:** a script found no X objective on screen, no P objective in a scored kind and no O objective only in guided
   practice. The finer evidence limits are breached for VIV.LIFE needs and categories (J1-22) and lightly for VIV.BODY protection
   (J1-29). The guided practices are honest: « Sans noter », the summaries say the app does not observe, and adults are told not
   to correct harshly.
8. **Sounds:** all scored ART.SND items use voice imitations, labelled as such in the summaries. That is the November M1
   limitation, still open (the 17 sound needs are listed). The phonology items that rest on TTS contrasts are J1-23.
9. **Cultural fit and safety:** the content is good overall. It includes the courtyard, manguier, natte, marmite, Lingala « mbote / matondi »,
   Lingala and Swahili counting (both correct) and named family languages. The safety wording is sound (« adulte de
   confiance », « ton corps est à toi », short and safe home routes), with one incoherent scene (J1-29) and the kidney-bean chick feed
   (J1-44).
10. **February preparation:** the map is honest about the gaps (PS LAN.WRITE, MS LAN.LET capitals and GS LAN.GEST are not prepared).
    `gs0126-1` (letter of the initial sound) is a reasonable bridge to LAN.LET.GS.02, within LET.GS.01's « sound links in
    scope ».

## What I checked

- All 57 lesson files. I dumped every activity (intro, prompt, help, positive, retry, params, adult text, summary) and read
  each one against the binding guide checklist.
- The objectives file: the evidence mode and evidence limit of every objective used. A script checked X, P and O against the activity kind and
  the January month role.
- The curriculum map and the COVERAGE rows for the slots cited.
- The illustration request (story facts, briefs and lesson uses), and `needs-sound-asset.tsv`.
- Duplicates against September to December by script: identical prompts, same answer picture with ≥2 shared choices,
  and titles. I opened the matched earlier items.
- Vacation independence by script (objectives also on core dates; wording; summaries end « C’est facultatif. »).
- The player mechanics (only that `labelFr` is printed under cards and announced).
- **Pictures opened:**
  - the six January contact sheets (all 110 local cards);
  - my own comparison renders of the mixed-source sets (`ps0129-2`, `ps0107-3`, `ms0125-2`, `ms0118-2`);
  - all silhouettes used by PS;
  - the CONFIG, HOUSE, DEC shape and solid cards;
  - the reused pictures SHIRT-BUTTON, SCHOOL-BAG, POT, SAND-PATH, SEED, STRING, MAT, TABLE, RAKE, SHOVEL, BREAD, HANDS,
    WATER, GRAIN, BALL, POMPON, PEBBLE, EPONGE, CLOTH, SOCKS, BIRD-FLY, FLOWER-BUD, LEAF, LADLE, SPOON, LEMON, TROUSERS.

## What I did not check

- No audio was heard, and Piper output was not assessed. The French-listening gate is open.
- The 10 AI scenes (bean stages, egg, four story scenes) do not exist yet. I judged them from their briefs only.
- I did not open every reused library picture (e.g. OCT body-part cards, Oka action cards, MAP route cards, NUMSTRIP cards). I relied
  on their earlier reviews and ids.
- I did not run the validator, the player, or any browser or device check (layout, tap targets, strip legibility on a phone).
- I did not review alt texts systematically.
- I made no educator, safeguarding, rights or owner judgement. Those gates remain open.
