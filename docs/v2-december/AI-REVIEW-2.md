# December 2026 V2 lessons: second fresh-context review (AI, not human)

**This is an AI review by a fresh-context Claude session. It is not an educator, listening, safeguarding or rights review, and it closes no human gate.** Nothing was edited in any worktree.

- **Repository:** `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`, HEAD `dc389d9`. Fixes under review are in `47b1d2a`.
- **Media root:** `/private/tmp/teka-v2-december.4UZ7zd/media-v2`. Its hashes match the commit for BALL-ON-STOOL `9359b51a…`, LETTER-A-LOW `87e50bf7…` and COLLECTION-SHELL-6 `eba8f6d3…`.

**Labels used below:**
- **[seen]**: I opened the picture.
- **[measured]**: pixel measurement after converting the picture to BMP.
- **[read]**: lesson text only.
- **[inferred]**: my judgment.

I make no claim about how any audio sounds.

## 1. The 7 BLOCKER findings from the first review

| # | Item | Verdict | Evidence |
|---|---|---|---|
| 1 | MS 12-22 `ms1222-2` | **RESOLVED** | **Prompt:** « Touche l’image où Malia est avec sa maman, sans le grand-père ni le petit frère. »<br>**[seen] STORY-SHARE:** Malia, maman, the baby brother, grand-père and Oka.<br>**[seen] STORY-DANCE:** maman with the baby, Malia, grand-père and Oka.<br>**[seen] STORY-MARKET:** Malia, maman and the seller, with two unrelated adults in the background. There is no grand-père and no baby.<br>Exactly one picture fits. *Residual MINOR [inferred]:* the double negation « sans… ni… » is heavy for 4–5-year-olds. |
| 2a | MS 12-21 `ms1221-2` (« voir ») | **RESOLVED** | **Choices:** LOOKS, TOUCHES, SMELLS.<br>**[seen]** Only CHILD-LOOKS has a bird. The prompt asks about the bird’s colours, so the answer is unique. |
| 2b | PS 12-18 `ps1218-1` (« Qui regarde avec ses yeux ? ») | **PARTIALLY, MAJOR** | **Choices:** TOUCHES, SMELLS, LOOKS.<br>**[seen] CHILD-TOUCHES:** the child’s eyes are wide open and turned toward the cat he is stroking, so he is also « regarder » with his eyes.<br>The prompt names no object. Only the positive feedback mentions the bird. The retry, « l’enfant qui ouvre bien les yeux pour regarder », also fits the TOUCHES child. SMELLS has eyes closed, which is fine.<br>**Fix:** prompt « Qui regarde l’oiseau avec ses yeux ? » |
| 3 | MS 12-21 `ms1221-1` (« entendre ») | **RESOLVED** | **Choices:** TOUCHES, TASTES, LISTENS.<br>**[seen]** Only LISTENS has a bird, singing with an open beak and the hand cupped at the ear. The answer is unique.<br>*Same issue left in PS, MINOR:* `ps1218-2` « Qui écoute avec ses oreilles ? » still has CHILD-LOOKS as a distractor, and that child stands next to a bird. The gesture help (« la main près de l’oreille ») disambiguates. Swapping in SMELLS would remove the doubt. |
| 4 | MS 12-16 `ms1216-3` | **RESOLVED, with a new MAJOR in the help** | **Intro:** 3 cups vs 1 → « il en manque deux ».<br>**Prompt:** bouquet of four, she has one; the correct answer is `trois`.<br>**[seen] Counts:** FLOWERS-1 = 1, FLOWERS-2-DIAGONAL = 2, FLOWERS-3-TRIANGLE = 3; DEMO-CUPS-PAIR = 3 on top, 1 below.<br>The numbers are coherent, and the demo number (2) is now a plausible distractor.<br>**NEW MAJOR [read]:** help « Pars de un et compte jusqu’à quatre. » and retry « Pars de un, et compte jusqu’à quatre sur tes doigts. » If the child starts at one and counts to four on their fingers, they hold up **four** fingers, which is not the answer. The help needs counting on: « Tu as déjà une fleur. Continue : deux, trois, quatre. Combien de fleurs as-tu ajoutées ? » |
| 5 | GS 12-14 `gs1214-1` | **RESOLVED (word matching)**; residuals below | The prompt no longer contains « boum »: « Quel instrument fait le son le plus grave, tout bas, comme une grosse voix ? » « Grosse voix » repeats the intro’s *definition* of grave, which is legitimate.<br>**Residual MINOR [read]:** the help and retry (« un gros instrument qu’on frappe avec les mains ») let the child answer from what they know about the objects, not from the grave/aigu concept.<br>**Residual MAJOR (objective-level) [read]:** no instrument sound is played (the summary says so), so the child never hears a grave or aigu sound (objective ART.SND.GS.01). See §3.<br>**[seen]:** BELL is a small hand bell, so « aigu » is plausible. WHISTLE and DRUM are fine. |
| 6 | Ball on stool: `ps1208-2`, `ps1230-1` (answer); `ps1208-3` (distractor) | **RESOLVED in these 3 items; PARTIALLY overall (MAJOR)** | **[seen] New DEC-ART-BALL-ON-STOOL:** the same red ball rests on the seat of the same three-legged wooden stool as BALL-UNDER-STOOL, with no person. It has the same soft pencil/watercolour look, cream background, framing and scale as BALL-UNDER-STOOL, BALL-IN-BASKET and BALL-NEXT-TO-BASKET. It matches.<br>**Not fixed:** `ps1230-3` (« la balle à côté du panier ») still uses the **old** `MED2-P04-ART-BALL-ON-STOOL` (**[seen]:** a boy holding the ball on a stool) as its `sur` distractor. The commit kept it on purpose: it moved `ps1230-3` to a separate media request entry. The other two choices show objects only. It is an odd-one-out picture that breaks the authoring guide’s « similar visual weight » rule, the same defect the first review flagged for `ps1208-3`. It does not reveal the answer, but it pulls the eye.<br>**Fix:** use `MED2-DEC-ART-BALL-ON-STOOL` there too. (`ps1202-1` uses the old picture only as an intro demo, which is acceptable.) |
| 7 | GS 12-04 lowercase « a » card | **RESOLVED; one MINOR style residue** | **[measured]:** a-low is 202 px tall (y 154–356), exactly o-low’s x-height (202 px, y 154–356). Stroke widths across the middle of each letter: a 46 px; o 48/48; m 47/47/48; A-cap 50/51; L 47–48. Stroke weight and size now match the other cards.<br>**[seen]:** it is a heavy, single-storey « ɑ » (a round bowl with a stem on the right), so it agrees with the help « un rond avec un petit trait à droite ».<br>**Residue MINOR:** it is drawn with Pillow shapes, not the font, so its stem ends are square-cut while every other card has slightly rounded font terminals. I judge this unlikely to act as a cue, but an educator should glance at the four cards side by side.<br>The intro fix (old finding 8) is applied: « Le a minuscule ne ressemble pas à sa capitale. Écoute bien. » |

## 2. Other fixes in 47b1d2a: regression check

**gs1231-3 (now 4 items): verified, no regression.**
- [seen] Counts: SHELL-6 = 6 (3×2), MANGO-6 = 6 (3×2), SEED-8 = 8 (4×2), BEAD-10 = 10 (5×2), intro FLOWER-9 = 9 (3×3).
- Two items go to « six », so the last item is no longer forced by elimination.
- The labels say « le nombre six/huit/dix ». The positive feedback lists all four items.
- MINOR: both « six » pictures share an identical 3×2 layout, so they can be paired by layout without counting.
- MINOR: the GS 12-31 parent summary still says « sous le chiffre », and the alt texts of the number cards say « Le chiffre 6 ».
- **MAJOR (art quality, pre-existing, [seen]):**
  - COLLECTION-MANGO-6: every mango has a white speckled blotch eaten into its red blush and a ragged, dotted outline. Compared with PILOT-ART-MANGO, this looks like a flood-fill background-removal artefact; the fruit looks mouldy.
  - COLLECTION-FLOWER-9: the top petal of all nine flowers is washed out to white in the same way.
  - The shell fix used `thresh=14`; MANGO-6 and FLOWER-9 were left at the default 34. Both should be regenerated before any release.

**ps1229-3 (2 groups): structure correct, one MAJOR language issue remains.**
- Groups are 3 apples (compact) vs 1 apple (spread). The answer is unique (fewest = 1). The new help (« Quel groupe a très peu de pommes ? ») is fine.
- **MAJOR [read]:** the intro still says « En bas, il n’y en a plus : en bas, il y en a moins. » That is the same spoken « plus » ambiguity the first review removed from the help. It is now in the intro, and it contradicts the picture, which still shows one cup below.
- PS 12-02-3 now says « en haut, il y en a plus », where « plus » means *more* and must be pronounced [plys].
- Suggest for 12-29: « En bas, il reste moins de tasses. » Put the 12-02 [plys] on the listening checklist.

**ms1230-3 (ABB fruit pattern): verified correct.**
- [seen] PATTERN-FRUITS-ABB shows banane, mangue, mangue, banane, mangue, mangue, then a dashed empty slot. The answer is banane, which is unique. Apple is a plausible extra distractor.
- **MAJOR (stale text):** the MS 12-30 parent summary still says « …et une file de tours qui grandissent ». That activity no longer exists.
- MINOR: the item is now word-for-word the same task as GS `gs1217-2` (same sequence, choices and answer), so GS gets no step up there.

**ms1211-2 (roof assembly): correct, but the lesson's parent summary is stale and the next item reveals its answer.**
- [seen] HOUSE-NO-ROOF is a yellow square with a dashed triangle outline above. Choices: medium red triangle (answer), small red square, big red circle. The answer is unique.
- The dashed outline means the child only has to match the outline's shape, which is acceptable at MS.
- MINOR: it nearly duplicates `ms1211-1`: same intro picture, same answer concept, same « pointe » help.
- **MAJOR (stale text):** the MS 12-11 parent summary still says « imagine une tour quand on ajoute un cube ».
- **BLOCKER (pre-existing, missed by the first review), `ms1211-3`:**
  - [seen, measured] The answer, SHAPE-TRIANGLE-BLUE-BIG, is the **only blue** and the **only big** shape (about 47,000 px² of ink). The distractors TRIANGLE-GREEN-TURNED and SQUARE-GREEN-TURNED are both green and medium.
  - The child can pick the answer as the odd one out without understanding which way the point faces.
  - **Fix:** a medium green triangle, point up, the same size as TRIANGLE-GREEN-TURNED (a simple card to draw locally).

**gs1224-2: safety fix applied correctly.**
- The adult text now lists only large objects and excludes bottle caps and beads. The summary matches.
- MINOR: the step pictures (triangle, square, leaf) do not show the household objects that the text names (gobelets, cuillères, tissu).

**Medium blue shapes (gs1217-1, ms1218-3): verified.**
- [measured] CIRCLE-BLUE 220×220, SQUARE-BLUE 220×220, TRIANGLE-BLUE 240×208, all the same colour. The size confound is gone.

**Other text fixes: all read, none introduced a wrong or leaked answer.**
- Checked: GS 12-01, PS 12-02, GS 12-03, PS 12-03 (« pomme / porte », « chat / chapeau »), GS 12-04, MS 12-04, PS 12-04, PS 12-07, GS 12-10, PS 12-14, GS 12-16, GS 12-21, PS 12-24 and GS 12-30.
- MINOR leftovers:
  - **GS 12-21 `gs1221-3`:** the intro and help still build on « Grand-père sort son tam-tam ». [seen] STORY-DANCE shows no drum; grand-père claps. The answer is still unique.
  - **PS 12-07 `ps1207-2`:** the intro « Au marché, il y a aussi des balles. Regarde ce citron… » still jumps from balls to a lemon. It is acceptable but not smooth.
  - **PS 12-11 `ps1211-3`:** « Avec le grand » remains. The same ambiguity was fixed to « un adulte » in PS 12-24.
  - **PS 12-08 summary:** the home idea « cachez un petit objet » sits oddly next to the small-object care taken in GS 12-24. Suggest « un jouet ».
  - **PS 12-21 `ps1221-2`:** the answer, CIRCLE-RED-BIG, is still the only big shape. A medium CIRCLE-BLUE now exists and could replace the small blue-circle distractor.

## 3. README priority items that can be resolved by inspection

**PS 12-11: is the story answer in the intro?**
- **`ps1211-1`:** yes. The intro says « Le petit chat a très faim » and the prompt asks « Qui a faim ? ». The cat is the only animal in the story; the dog and the hen are never mentioned.
  - This is direct recall: valid for the story objective (LAN.STORY.PS.01), but it asks almost nothing of the child. It also breaks the authoring guide’s literal rule « do not say the answer word in the intro of the same activity ».
  - MINOR. Add a second animal to the story (« Le chien dort. ») so the child has to remember which one was hungry, or record an explicit story-recall exemption in the guide.
- **`ps1211-2`:** fine. The answer (« mange ») is inferred from « Miam, miam ! le bol est vide » and is never said.

**PS 12-31 `ps1231-3`.**
- The story has three events, and the prompt cue « À la maison » repeats « À la maison, elle lave les mangues ». This is cued recall, acceptable for PS.
- MINOR [seen]: STORY-DANCE, a distractor, is also visibly at the house (same blue door). « À la maison » is unique only in the story text, not in the pictures.
- Suggest: « Quand Malia rentre du marché, que fait-elle ? »

**GS 12-23 idioms: appropriate for 5–6.**
- « avoir l’estomac dans les talons », « il pleut des cordes » and « tomber de sommeil » are common, everyday idioms.
- Each one is set up by a context sentence. The distractors are good: a literal-reading picture for « cordes » (a string) and pictures that do not match the context sentence.
- [seen] BOY-HUNGRY (hands on belly, empty plate), BOY-COLD (arms crossed, wind) and BOY-YAWN (yawning on a pillow) are unambiguous.

**GS 12-29 safeguarding: appropriate and safe as written, by my reading.**
- What it covers:
  - asking before a hug and accepting « non merci »;
  - « chacun décide pour son corps »;
  - naming 2–3 trusted adults;
  - « il a toujours le droit d’en parler, même si on lui a dit de garder un secret ».
- No frightening detail.
- Recommendations (MAJOR for the human safeguarding reviewer to decide, not an error):
  - (a) Give the adult one line on what to do if the child discloses something: listen calmly, believe and thank the child, do not question insistently, seek help.
  - (b) Widen the help « grandes personnes qui s’occupent de toi, à la maison et à l’école » to name at least one adult outside the home.
  - (c) MINOR: the step picture for « demander d’abord » shows a child asking for a pencil, not asking before a hug.
- This needs a qualified safeguarding or educator review. It is not closed here.

**STORY-DANCE for MS 12-22: [seen] matches.**
- Evening sky (dusk colours, warm light in the doorway), in the courtyard of the family house.
- Malia dances, grand-père claps and dances, maman holds the baby and sings, Oka claps.
- It fits « Le soir, tout le monde chante et danse dans la cour ». No drum, so there is no conflict with the MS text.

**MS 12-03 syllable splits: correct French oral syllabation.**
- pa-ra-pluie (3), pois-son (2), chien (1), a-na-nas (3), chat (1), tor-tue (2), pan-ta-lon (3), bol (1), ba-nane (2), a-ro-soir (3), pain (1), ci-tron (2).
- Each question has exactly one correct word.
- Note for the educator: banane = 2 follows the spoken convention, where the final e is silent. Some classrooms clap « ba-na-ne ». The convention should be stated once and kept for the whole month.

**Audio items: what the objective needs (from the text only; nothing about how they sound).**

| Notation | Where | What the objective needs | Correct asset |
|---|---|---|---|
| « sss » | GS 12-03 (all 3), GS 12-15-3 intro/help | A **phoneme**: LAN.PHON.GS.01 is about hearing the initial [s]. A spoken letter name (« esse ») or a garbled word would defeat it. | A human-voice recording of a sustained [s:], inserted where « sss » appears. Prompts can rely on « comme « sac » » as a fallback. |
| « ch » | GS 12-03-3, GS 12-15-3 | A **phoneme** [ʃ], set against [s]. The written « ch » is the riskiest item: speech synthesis may spell it out. « chut » next to it is a real word and fine. | A sustained [ʃ:] phoneme recording, or reword so only « chut » is spoken (« le son du début de « chut » »). |
| « mmm » | GS 12-30-3 | A **phoneme** [m] (initial sound of « maman / mangue »). | A sustained [m:] phoneme recording. |
| « boum » / « ding » | MS 12-14-1/2, GS 12-14-1/2, PS 12-14-3, PS 12-31-1 help | **Sound sequences** (the AB/ABB items in MS 12-14 and `gs1214-2`): a spoken onomatopoeia carries the sequence, so a voice is acceptable. **Grave/aigu** (`gs1214-1`, ART.SND.GS.01): needs a real difference in pitch. A flat voice saying « boum » and « ding » does not carry « grave vs aigu ». | Sequences: onomatopoeia spoken by a voice, ideally human with natural intonation. Grave/aigu: **real instrument recordings** (drum vs hand bell vs whistle). The authoring guide currently forbids sound effects, so this needs an owner policy decision. |
| « tchic » | MS 12-14-1 intro, GS 12-14-2 intro, PS 12-14-3 intro | Framing example of an instrument’s « voice », not scored. | Voice onomatopoeia is enough; a real maracas sound would be better for the sound objectives. |
| « tuut » / « tuuut » | MS 12-14-2 intro, GS 12-14-2 intro | A framing example; the length of « tuuut » is part of the meaning, which synthesis may not render. | Voice onomatopoeia, checked by listening, or a real whistle sound. |
| « miaou », « cot-cot », « cui-cui » | PS 12-14, PS 12-11 | Conventional animal onomatopoeia (ART.SND.PS.01): a spoken imitation is acceptable at PS. | Voice onomatopoeia. Real animal sounds are optional and better. |

## 4. PS bias check

PS was reviewed like the other grades; the owner's « accept » marks were not taken into account. Two PS items need fixing: `ps1218-1` (MAJOR, the touching child also looks at something) and `ps1230-3` (MAJOR, old child picture). PS also has a MAJOR spoken-« plus » issue (`ps1229-3` and `ps1202-3`) and minor items (`ps1211-1/3`, `ps1231-3`, `ps1221-2`, PS 12-08 summary).

## 5. Summary by severity

- **BLOCKER:** `ms1211-3`. The answer is the only blue and only big shape. This is pre-existing, not one of the 7 findings.
- **MAJOR:**
  - `ps1218-1`: the TOUCHES child also « regarde ».
  - `ps1230-3`: old child picture still a distractor.
  - `ms1216-3`: the help leads to four fingers.
  - `ps1229-3` intro « il n’y en a plus » and `ps1202-3` « plus » (listening).
  - Stale parent summaries in MS 12-11 and MS 12-30.
  - COLLECTION-MANGO-6 and FLOWER-9 background-removal artefacts.
  - `gs1214-1` / the sound objective (ART.SND) is never exercised by ear (policy).
  - GS 12-29 adult disclosure guidance (human safeguarding decision).
- **MINOR:**
  - a-low square terminals.
  - `ps1218-2` LOOKS distractor.
  - `ms1222-2` double negation.
  - `ms1211-2` duplicates `ms1211-1`.
  - `ms1230-3` = `gs1217-2`.
  - gs1231-3: identical « six » layouts and « chiffre » wording.
  - `gs1224-2` step pictures.
  - `gs1221-3` tam-tam not in the picture.
  - `ps1211-1` trivial recall.
  - `ps1211-3` « le grand ».
  - `ps1231-3` « à la maison » not unique visually.
  - `ps1221-2` size cue.
  - PS 12-08 « petit objet ».
  - `ps1207-2` intro transition.
- **Verified resolved:** findings 1, 2a, 3, 4 (numbers), 5 (word matching) and 7, and finding 6 in three of its four items.

**Not done:**
- No listening.
- No browser run.
- Mango pictures for `ms1216-1/2` and the GS 12-10 strip were not opened, so the GS 12-10 help fix is checked from text only.
- No rights review.
- Human, educator, French-listening, safeguarding and owner gates remain open.