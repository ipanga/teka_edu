# November 2026 V2 lessons: AI pedagogical review, round 2 of 2 (2026-12-07)

**This is an AI review by a fresh-context Claude session. No human did it.** It is not an educator, French
listening, safeguarding or rights review, and it closes no human gate. Nothing was edited except this file. Nothing
was committed.

## Scope and method
- **Where:** worktree `teka-v2-november`, branch `claude/v2-november-2026`, HEAD `6724737`. 63 lessons, 189 activities.
- **Text read:** every activity, dumped to text: intro, prompt, help, positive, retry, adult text, params, every
  picture's alt text and its source (December or October manifest, phase-05b manifest, November `local-art-v3`, or
  `illustration-request.json` for the 12 AI pictures that are not drawn yet). I also read every parent summary and title.
- **Player:** I read `src/components/v2/pilot`. Choices show in descriptor order and are never shuffled. The
  `labelFr` text is printed under each card. There is one retry text per activity, whichever wrong card was picked.
- **Duplicates:** every scored November item was compared with every October and December item by prompt
  similarity, by identical answer picture and by picture-set overlap.
- **Pictures looked at:**
  - contact sheets `NEW-v2`, `POS-v2`, `GS1120-choices-v3` and `SPLIT-1`;
  - sheets I rendered myself (in `/private/tmp`) for ps1120-1, ms1120-1, gs1103-1, ps1119-1, ms1123-2, gs1104-2,
    ms1124-1, ms1113-1, ps1113-1/2/3, gs1111-1, gs1102-2, ms1116-2/3, ms1125-3, ps1106-1, ps1118-1, gs1113-1/2,
    gs1126-2, gs1119-1 and ps1120-2;
  - BUCKET-CARRY and BUCKET-TAKE side by side at 500 px.
- **AI story pictures:** judged from their briefs only.
- **What I did not do:**
  - I made no claim about audio, and I ran no tests.
  - I did not read `AI-REVIEW-1-DISPOSITION.md` or `STATUS.md`. One early shell command that would also have grepped
    `STATUS.md` was refused by the permission system, and nothing from that file was seen.

Severity is the same as in round 1:
- **BLOCKER:** a wrong or ambiguous answer, a leak, harm, or an unusable item.
- **MAJOR:** the objective is weakened, feedback is wrong or misleading, an item is duplicated, or the grades are not
  differentiated.
- **MINOR:** wording, polish or consistency.

## Part A: round-1 blockers and majors against the current lessons

| R1 | Item | Status | Evidence (current text / pictures) |
|---|---|---|---|
| B1 | ps1119-3 | **Resolved** | The choices are now ranger / déjeuner / réveil, and none of them is « après le repas » except the answer. |
| B2 | gs1130-2 | **Resolved** | « à lui » is gone. The intro says « quelqu’un attache… ». The help and retry do not point at a gender. |
| B3 | ps1125-1 | **Resolved** | The intro picture is OKA-WAVE. The item is now poule / poupée / poussin, with 3 choices. The help and retry give no meaning cue. |
| B4 | ms1123-2 | **Resolved, with a remainder** | `pyjama` is replaced by CHILD-SLEEP, so the order is now unique. **[seen]** SCHOOL-MORNING still shows a girl, while the other 3 cards show a boy and the positive says « il dort ». See R2-m1. |
| B5 | ms1104-3 | **Resolved** | The intro and retry no longer state the last sentence. The retry cue « près de la maison » also fits GOAT-TIE (see R2-m3). |
| B6 | gs1116-2 | **Resolved** | The intro is neutral. The positive (« Sara la caresse ») matches the GOAT-BACK brief. |
| B7 | gs1116-1 | **Resolved** | The intro no longer names Sara. The help is a question. The retry eliminates Nino, which is acceptable. |
| B8 | ms1117-2 | **Resolved** | **[seen]** The choices are 3+1, 4+2 and 4+1, all uneven, and the answer shares a side count with each distractor. |
| M1 | ART.SND (all), gs1120-3 | **Partly** | The summaries are honest. gs1120-3 is now sound-led (AABC by ear), and COVERAGE.tsv says that contrasting qualities are not covered. Real recorded sounds are still absent. This is by design, and the gate stays open. |
| M2 | ps1105-2, ps1117-2, ps1130-3 | **Resolved** | All three retries now say « Dans **cette** file… ». |
| M3 | ps1110-3 | **Resolved** | The help repeats « louche », not « bouche », and `cuillère` is replaced by `chat`. |
| M4 | ps1110-1/2, ps1125-2 | **Resolved** | The help and retry now contrast the sounds (« poussin. Pas poisson »), with no meaning cue. |
| M5 | ps1127-3 H, ms1112-2 R, ms1127-1 R | **Resolved** | The answer word is no longer in the help or retry. |
| M6 | ps1104-1 R | **Resolved** | The retry retells the story and no longer instructs a touch. |
| M7 | ps1119-1, ms1116-1, ms1123-1, gs1125-1 | **Resolved** | The helps ask questions, and the retries give one anchor each. |
| M8 | ms1113-1, ms1124-1, gs1104-2 | **Resolved** | The group cards are pictured: paper versus box; banana, hammer and dress; ball versus empty basket. The intros say the mapping. |
| M9 | ms1124-1 H | **Resolved** | The help no longer says « sucré ». |
| M10 | ms1110-3, ms1130-1 | **Resolved** | The intros now say « il veut trois perles, et encore une » and « quatre graines… une de plus ». |
| M11 | ms1112-1 | **Resolved** | « Avec quoi touches-tu l’éponge… ». |
| M12 | ms1106-1 | **Partly** | The identical prompt is gone (it now asks for « la troisième »). The rows grow from 4 to 5 to 6 animals. October MS already asked for the 3rd (ms1016-1) and the 4th (ms1030-2), so only the 6-animal row is new. |
| M13 | ms1119-2 | **Partly** | The identical item is gone (it is now 3 → 5). It now repeats October **ms1026-2** (start 3, +2, answer 5) on the case strip instead of the number strip. See R2-M6. |
| M14 | gs1113-1 | **Partly** | The October repeat is gone (now « donne la cuillère »). The new item equals December **PS** ps1209-2, with the same answer picture and the same verb, so GS still has no step up. See R2-M4. |
| M15 | ps1130-2 | **Resolved** | **[seen]** Items are now ball/banana × chair/table/basket/bucket. Sorting by animal versus object no longer works. |
| M16 | gs1124-2/3 | **Resolved** | All three are now listen_and_choose on day names: tomorrow of mardi, jeudi, hier of samedi. |
| M17 | gs1118-2/3 H | **Resolved** | The helps describe the method and no longer give the result. |
| M18 | gs1130-3 | **Resolved, pending art** | Sara is replaced by MAMA. The MAMA brief requires « clearly younger than the grandmother » and a different pagne. Check this when the art is drawn. |
| M19 | gs1119-2 | **Resolved** | The intro tells the story itself. WASH-RUN (the consequence) is now a distractor. |
| M20 | gs1102-2, gs1125-2 | **Resolved** | The choices are eau / ombre / feuille, and panier / parapluie / seau. |
| M21 | gs1127-1/2 + summary | **Resolved** | The intros no longer give the letter. 1127-2 now uses « une » with u / n / m. The summary says « s’exerce ». A residual issue in the help is in R2-m9. |
| M22 | gs1120-1/2 against ms1118 | **Resolved** | GS now uses ABC and 4-sound units on 8-place strips. A remainder in gs1106-2 is in R2-m14. |

**Round-1 minors, quick status:**
- **Resolved:** m1, m2, m3, m4, m5, m6, m8, m9, m11, m15 **[seen]** and m16.
- **m12:** resolved, except ms1105-3, where the step picture is still OKA-MARCH for « Tape lentement ».
- **m18:** addressed by the CHASE and BACK briefs.
- **m21:** resolved.
- **Still open:**
  - **m10:** the « bêê » question for the educator.
  - **m13:** the October/December near-duplicates.
  - **m14:** « dix » is still the only two-digit card.
  - **m17:** the MS senses items still reuse the PS close-ups.
  - **m19:** **[seen]** the anneau still reads as a ring or float.
  - **m20:** the educator check on the u/U and n/N cards.
- **m7:** this is on the December side and outside this scope.

**Part A totals**
- **Blockers:** 8 of 8 resolved.
- **Majors:** 17 of 22 fully resolved and 1 resolved pending art (M18). 4 are partly resolved: M1 (by design), M12, M13 and M14.
- **Regressions:** none of the round-1 items regressed. One fix introduced a new blocker (R2-B1).

## Part B: findings register (fresh pass, all 63 lessons)

### Blockers

| ID | File / key | Problem | Correction |
|---|---|---|---|
| R2-B1 | 11-09 GS `gs1109-3` | The positive is arithmetically wrong. It says « Oui : **sept et encore une, cela fait huit** pommes pour Oka. », but Sara has six and the target `count` is 7. The child who does it right hears the wrong number. This was introduced by the round-1 m9 fix (Sara 7 → 6), which did not update the positive. | « Oui : six et encore une, cela fait sept pommes pour Oka. » |

### Major

| ID | File / key | Problem | Correction |
|---|---|---|---|
| R2-M1 | `ms1105-2` H, `ms1118-3` H+R, `ms1127-2` R, `gs1106-2` R | **Pattern continuation: the help or retry states the repeating unit, which is the answer.** The sequence stops just before the target, so naming the unit gives it away:<br>- `ms1105-2`: « Le morceau qui revient, c’est : ding, ding, tchic. Après deux « ding », que vient-il ? »<br>- `ms1118-3`: « Après chaque « tchic », combien de « ding » ? » and « Redis… tchic, ding, ding. Qu’est-ce qui suit un « tchic » ? »<br>- `ms1127-2`: « boum, tchic, tchic. Qu’est-ce qui suit un « boum » ? »<br>- `gs1106-2`: « Chaque morceau a deux « boum »… on n’en a entendu qu’un. »<br>This is the same class as round-1 M7/M17. gs1120-3 shows the right model: « tchic, tchic, ding, et encore un son ». | **Help:** « Redis tout le motif avec moi, en tapant doucement. Quel morceau revient ? »<br>**Retry:** « Pas encore. Écoute encore le motif jusqu’au bout, puis redis-le tout bas. »<br>Never name the element that follows the last sound. |
| R2-M2 | `gs1102-3` H, `ms1104-2` R | **Story items: the help or retry names the only picture feature that differs.**<br>- `gs1102-3`: « Cherche le moment où les deux enfants courent après la chèvre. » CHASE is the only running scene, and the intro has just narrated it.<br>- `ms1104-2`: « cherche l’image où elle mange ». GARDEN is the only eating scene. | `gs1102-3` H: « Comment Sara aide-t-elle ? Où se met-elle ? »<br>`ms1104-2` R: « Pas encore. La chèvre a faim. Où va-t-elle quand la corde se détache ? » |
| R2-M3 | `gs1116-2` against `ms1104-3` | **Grades are not differentiated.** The prompt is identical (« Touche l’image de la fin de l’histoire. »), with the same answer picture GOAT-BACK and 2/3 of the same pictures (GOAT-TIE, plus CHASE for MS or GARDEN for GS). GS gets the MS task. | Make the GS item inferential or a 4-card task. For example: « Pourquoi Nino donne-t-il de l’eau à la chèvre à la fin ? » with picture choices (elle a couru / elle a mangé / il pleut). Or « Touche ce qui arrive juste avant la fin » (answer CHASE) among the 4 story scenes. |
| R2-M4 | `gs1113-1` (and `ps1118-1`) | **The verb items are swapped between the grades.**<br>- GS « Oka donne la cuillère » has the same answer picture, the same verb and 2/3 of the same pictures as **December PS ps1209-2**.<br>- PS `ps1118-1` « Oka pose la tasse sur la natte » is **October GS gs1028-3**: same answer picture, same distractors.<br>LAN.VOC.GS.01 (precise vocabulary) gets a PS-level verb. | Give GS a precise contrast pair that is not used elsewhere, e.g. « verser / remplir » (BUCKET-POUR / BUCKET-FILL with a third distractor), « essuyer / laver », or « débarrasser / mettre la table ». Keep ps1118-1 for PS (it fits PS). |
| R2-M5 | `gs1111-3` | **Duplicate, and the objective is not exercised.**<br>- **Duplicate:** 3 of the 4 cards (CHILD-WAKE, WASH-DAWN, SCHOOL-MORNING) are October GS **gs1014-1** in the same relative order.<br>- **Objective:** the « récit » is told in the canonical daily order, so the child can order the cards from daylight cues or routine knowledge without listening. LAN.DISC.GS.01 (follow a told account) is not tested. | Use a récit whose order is not the daily routine and must be heard. For example, Sara: « D’abord j’ai pris le seau, ensuite je suis allée au potager, puis j’ai arrosé, enfin j’ai rangé l’arrosoir ». Or tell it out of order with « avant », as in gs1111-2. Otherwise drop the item. |
| R2-M6 | MS 11-19 `ms1119-1/2/3` | **No progression from October on MAT.ORD.MS.02.**<br>- `ms1119-2` (case 3, +2, answer 5) is October `ms1026-2` (number strip 3, +2, answer 5).<br>- `ms1119-1` reuses the GAP-1/2/3 pictures of October `ms1026-3`.<br>- October already did +2 from 2, 3 and 4 (ms1012-3, ms1016-3, ms1026-2). | Step up: move backwards (« Oka recule de deux cases ») or a missing number later in the strip (gap 4 or 5). Use 1119-3 for +2 from 4 on the number strip (the answer is 6, which is new on that strip). |
| R2-M7 | `gs1126-2` | **[seen]** BUCKET-CARRY and BUCKET-TAKE show the same girl in the same upright, smiling pose with the same blue bucket. The water is only a thin sliver at the rim, and it is invisible at card size. Nothing shows « lourd ». The intended answer depends on a detail the child cannot see, and the cue left is the place (path or doorway). | Use or make a picture where the full bucket clearly shows water and the girl carries it with two hands, leaning. Or change the contrast to one that is visible (e.g. a big full basin against an empty cup). If the art is kept, the help must not be the only cue. |

### Minor

| ID | File / key | Problem → correction |
|---|---|---|
| R2-m1 | `ps1119-1`, `ms1123-2`, `gs1111-3` | **[seen]** SCHOOL-MORNING shows a girl in a skirt. All the other cards show a boy, and the text says « il » or « je me suis réveillé ». Use a boy leaving for school (new art) or tell it as « l’enfant », and keep one child. |
| R2-m2 | Retries that address one particular distractor | - `gs1102-3`: « Sara est aussi là à la fin » is wrong if the child picked « matin ».<br>- `gs1113-2`: « Ranger une balle… » is wrong if the child picked « mange ».<br>- `gs1126-1`: « le linge n’est pas enlevé de la corde » is false for FOLD.<br>- `gs1124-3`: « pas le jour d’après » is wrong if the child picked samedi.<br>Use retries that hold for every wrong card. |
| R2-m3 | `ms1104-3` R | « elle est revenue près de la maison » also describes GOAT-TIE (the stake is near the house). Use « Pas encore. Ce moment arrive plus tôt. Que fait Nino quand la chèvre est rattrapée ? » |
| R2-m4 | The help or retry gives the answer by a cue | - `gs1111-2` R: « le réveil vient avant le balai » leaves 3 cards trivial.<br>- `ps1111-1` R: « ce qui est doré, qu’on mange ».<br>- `ps1126-2` H: « L’animal qui a soif a fait « bêê » ».<br>- `ms1119-1` H: « Quelle case vide vient juste après le un ? »<br>- `gs1126-1` R: « Cherche quand les gouttes tombent ».<br>Soften each to a question about the story or the method. |
| R2-m5 | MS 11-26 summary | « partage **huit** bouchons entre un bol et une tasse », but `ms1126-2` is 4 + 2 = six (eight is only the supply). Use « partage six bouchons : quatre dans le bol, deux dans la tasse ». |
| R2-m6 | PS 11-18 title | « Pose la tasse sur la table », but the item says « sur la natte ». Use « Pose la tasse sur la natte ». |
| R2-m7 | `ms1118-1` positive | « Feuille, fleur, chacun son tour » should agree with the feminine nouns: « chacune son tour ». |
| R2-m8 | `ms1111-1` P | « Dis le nom de chaque fruit », but tomate and poivron are vegetables in everyday French. Use « de chaque image ». |
| R2-m9 | `gs1127-1` H | « Dis le nom de chaque lettre… quelle lettre entends-tu au début ? » The name of N is « ène », so its name does not start with the /n/ of « Nino », and the strategy misleads. Use « Dis « Nino » tout doucement : nnn… Quelle lettre fait ce bruit-là ? » (the educator should decide). It works for « une » / u. |
| R2-m10 | `gs1103-2` + | « s’écrit avec un un et un zéro » is awkward for TTS. Use « avec le chiffre un et le chiffre zéro ». Round-1 m14 (« dix » is the only two-digit card) is still open. |
| R2-m11 | `ms1106-2`, `ms1106-3` intro picture | The text says « cinq animaux » and « six animaux », but the intro picture is the 3-animal ROW-GOAT-DOG-CAT. Use OKA-WAVE or a 5- or 6-animal row. |
| R2-m12 | Intro pictures with no link to the text | - `gs1102-3`: PENNANT, in a story item.<br>- `gs1104-3` and `gs1111-3`: PAPER-SHEET, for « bébé » and a daily récit.<br>- `ms1110-3`: the build target is « le panier » for a necklace; use « le fil » or the STRING picture as the target. |
| R2-m13 | `gs1117-3` P | « autant d’éléments que le modèle » is abstract. Use « autant de fourmis qu’il y a de cailloux ». |
| R2-m14 | `gs1106-2` | The GS 11-06 AAB item is MS-level: MS does AAB on 11-05 and 11-18. Make it AABC or ABB with three instruments. |
| R2-m15 | `gs1111-1` | **[seen]** Each choice is a 3-panel strip inside one card, so each panel is about 60 px on a phone. Check legibility on a phone, or use 2 choices with larger panels. |
| R2-m16 | `ms1120-1` H | « Quelle forme a une pointe ? » The square has four corners too. Use « …une seule pointe, tout en haut ? » |
| R2-m17 | POS art **[seen]** | POS-BANANA-ON-TABLE floats above the tabletop with a cast shadow. Seat it on the surface. |
| R2-m18 | Near-duplicates with December | Low stakes, but December comes later:<br>- `gs1117-1` ≈ Dec `gs1202-1`: same prompt, same answer picture PEBBLE-9-COMPACT, and PEBBLE-8-SPREAD reused.<br>- `gs1126-2` and `gs1119-1` use the same BUCKET picture sets as Dec `gs1201-1/3`.<br>- Round-1 m13 items are still open.<br>Adjust December or November. |
| R2-m19 | Media | `MED2-DEC-ART-NUMERAL-7` (the « sept » group in `gs1103-1` and `gs1103-3`) is in none of the three manifests given. It exists only as a December local candidate (`v2-december-2026-r3/local-art`). Include it in the media root before pinning. |
| R2-m20 | Mechanics variety | 114 of 189 activities (60 %) are listen_and_choose. GS 11-16, 11-18 and 11-24 are three listen_and_choose each. Consider one order_sequence or build_collection in each. |

**What I checked and found correct**
- **Answers:** every correct key is right and unique, including all row, strip, split and dot-card counts, sort mappings and pattern strips.
- **Summaries:** all are factually right except R2-m5.
- **Safeguarding:** the tickling, consent and stop items are adequate (ps1123-2, ms1112-3, ps1109-3).

## Per-grade readiness for media production (AI opinion only)
- **PS (21 lessons): ready for media production after minor text fixes.**
  - No blocker or major is specific to PS.
  - Fix R2-m1 (school picture), m4 (ps1111-1, ps1126-2), m6 (title) and m17 before TTS.
- **MS (21 lessons): ready for illustration; fix R2-M1, M2 and M6 before TTS.**
  - All three are text-only changes, plus new strip choices for M6.
  - Also fix R2-m3, m5, m7, m8 and m11.
- **GS (21 lessons): ready for the 12-picture AI illustration batch.**
  - The briefs are consistent with the lessons and the slots match their use.
  - **Not ready for TTS** until these are fixed:
    - R2-B1 (one sentence);
    - R2-M1 (gs1106-2), M2 (gs1102-3), M3, M4 and M5;
    - R2-M7, which needs a picture decision.

## Counts
- **Part A:** 8/8 blockers resolved. Of 22 majors, 17 are resolved, 1 is resolved pending art and 4 are partly resolved. None regressed.
- **Part B (new):**
  - **BLOCKER:** 1 (R2-B1).
  - **MAJOR:** 7 (R2-M1 to R2-M7).
  - **MINOR:** 20 (R2-m1 to R2-m20).

Human gates stay open: educator, French listening, safeguarding, rights, supervised child/device tests and owner acceptance.
