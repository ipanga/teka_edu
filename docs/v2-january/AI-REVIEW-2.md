# January 2027 V2 lessons: AI pedagogical review, round 2 (2026-12-07)

**This is an AI review by a fresh-context Claude session. No human did it.** It is not an educator, French-listening,
safeguarding, illustration or rights review, and it closes no human gate. No repository file was edited; nothing was
committed. `docs/v2-january/STATUS.md` was **not** read. The author's disposition
(`AI-REVIEW-1-DISPOSITION.md`) was read only after every lesson had been judged, and only to check its claims.

**Scope:** worktree `/Users/Apple/.codex/worktrees/teka-v2-january/teka_edu`, branch `claude/v2-january-2027`, HEAD
`eeea916`. There are 57 lessons (19 dates × PS/MS/GS) and 169 activities: PS 56, MS 56, GS 57. LSN2-PS-0112 and
LSN2-MS-0113 have two guided activities each. Rule set: `docs/v2-november/AUTHORING-GUIDE.md` (with the October and
December guides it makes binding), `docs/v2-january/CURRICULUM-MAP.md`, `COVERAGE.tsv` and
`content/v2/foundations/cycle1-objectives.json`.

Severity: **BLOCKER** = wrong answer, unsolvable, harmful, or answer given away. **MAJOR** = strong cue, misleading
help, objective/evidence-mode mismatch, duplicate, plan mismatch or age-inappropriate. **MINOR** = wording, polish or
weak design. `[seen]` = I opened the picture.

## Summary counts (new findings, round 2)

| Severity | Count |
| --- | --- |
| BLOCKER | 0 |
| MAJOR | 6 |
| MINOR | 11 |
| **Total** | **17** |

**Round-1 resolution, 51 findings:** 42 resolved, 9 partly resolved, 0 not resolved.

- All 6 BLOCKERs are resolved.
- Of the 17 MAJORs, 10 are resolved and 7 partly: J1-7, J1-10, J1-12, J1-15, J1-17, J1-22, J1-23.
- Of the 28 MINORs, 26 are resolved and 2 partly: J1-39, J1-40.

Two of the partly resolved rows got worse through their fix. J1-15's fix brought in a new label cue (J2-2). J1-17's fix
brought in a new duplicate (J2-5).

## Findings register (round 2)

### Major

| ID | Sev | Lesson / key | Defect | Evidence | Suggested fix |
| --- | --- | --- | --- | --- | --- |
| J2-1 | MAJOR | All listen_and_choose items, all grades | **Systematic position cue.** The player shows choices in the order they are written; `ListenAndChoose.tsx` maps `choices` in order and I found no shuffle. In January the right answer is almost never the first card. A child who learns « never the first one » gets 50 % on every 3-choice item without the skill. | 3-choice items, answer in 1st / 2nd / 3rd place: GS 2 / 16 / 14; MS 1 / 14 / 17; PS 3 / 7 / 15. PS 2-choice: 2 / 6. September–December (all grades, 3-choice): 19/17/21, 30/36/38, 18/36/47, 35/36/43. | Rebalance the January answer positions (about one third each, with no run longer than 2 in a lesson). Better: add a seeded, deterministic choice shuffle in the player for all months. A validator rule could also flag any grade-month where one position holds under 20 % or over 45 % of answers. |
| J2-2 | MAJOR | `ms0111-3`, `gs0112-1`, `gs0112-3`, `gs0119-3` (order_sequence) | **The printed labels give the order.** The ribbon labels are letters in alphabetical order, **assigned in the correct answer order**. Putting the cards in A-B-C(-D) order solves the task. GS is learning these letters, and the label is also read to screen readers. Round 1 (J1-15) asked for neutral labels. Letters in answer order are not neutral. Round 1 also wrongly called the GS « ruban A/B… » labels correct. | `gs0112-1`: r2 → « ruban A », r4 → B, r7 → C, r9 → D (shortest → longest = the answer); start order C, A, D, B. `gs0112-3`: E = 8 … H = 3 (longest first = the answer). `gs0119-3`: I = 10 … L = 3. `ms0111-3`: A = court, B = moyen, C = long. | Give the labels in a scrambled order (e.g. `gs0112-1`: r2 « ruban C », r4 « ruban A », r7 « ruban D », r9 « ruban B »). Or use non-ordinal neutral labels (colour words are not possible here, since the ribbons share a colour). Add a validator check: an order_sequence item's labels must not sort into the answer order. |
| J2-3 | MAJOR | LSN2-GS-0117 (01-27) `gs0127-1` | **Near-duplicate of November `gs1103-1`** in a core lesson. The prompt is the same (« Range chaque carte sous le bon chiffre/nombre : sept ou neuf »), with the same group pictures (`DEC-NUMERAL-7`, `-9`) and the same dot cards (`NOV-DOTS-7`, `NOV-DOTS-9`). Only the two collection cards changed (shells → banana 9 and pebble 7). The intro is also nearly the same (« le chiffre quatre… quatre points… »). | Nov `gs1103-1`: DOTS-9, COLL-SHELL-7, DOTS-7, COLL-SHELL-9 → 7 / 9. Jan: DOTS-7, COLL-BANANA-9, COLL-PEBBLE-7, DOTS-9 → 7 / 9. | Use another number pair at GS range not yet sorted, e.g. 6 / 8 or 8 / 10, with new DOTS / COLL cards. COVERAGE also asks for the number word, which this lesson only has in `gs0127-3`. |
| J2-4 | MAJOR | LSN2-MS-0116 (01-26) `ms0126-1`, `ms0126-2` | **Near-duplicates of November MS items.** COVERAGE asks for « new situations ». `ms0126-2` repeats November `ms1127-1`: the tam-tam is heard without being seen, the answer is the ear, and ear and feet are shared choices. `ms0126-1` repeats November `ms1102-1`: smell, so the nose, with nose and eyes shared. The added « dans le noir » context does not change the scored association. | Nov `ms1127-1` « Même sans regarder, tu sais qu’Oka tape sur le tam-tam … Avec quoi entends-tu le tam-tam ? » / Jan `ms0126-2` « Le tam-tam joue derrière la maison. Tu ne le vois pas… Grâce à quelle partie du corps ? » | Use senses and situations not yet scored for MS: taste with the eyes closed (salt vs sugar → bouche/langue), touch in a bag (« doux ou piquant sans regarder » → mains), or two senses together (« tu vois et tu entends la pluie »). Use answers not already scored in November MS (ear, nose). |
| J2-5 | MAJOR | LSN2-MS-0118 (01-28) `ms0128-2` | **The J1-17 fix created a duplicate and a naming problem.** (a) The item set is now October `ms1020-1` again: the same 1-clap/2-clap sort, the same group cards (`DEC-NUMERAL-1/2`) and 3 of the 4 same items with the same answers (chat → 1, bol → 1, poussin → 2). Only « panier » was swapped for « Sara ». (b) **[seen]** « Sara » is the November GS portrait of a girl. MS has seen it only once (as a choice in `ms0115-2`). A child who says « la fille » / « fille » claps once and is marked wrong for a naming gap, not a syllable error. COVERAGE planned story words (« poule, poussin, coquille… »). | Oct `ms1020-1` items: chat, panier, bol, poussin. Jan `ms0128-2`: chat, poussin, bol, Sara. | Use story words not sorted before, with pictures that have one obvious name: « nid » (1; there is no nid sprite yet), « œuf » (1, `JAN-ART-GS-EGG`), « poule » / « graine » (avoid: e-final), « manguier » (3, only if a 3-clap group is added), « coquille » (3). For example, 1 clap: œuf, chat; 2 claps: poussin, maïs (`P04-ART-B2-PS-GRAIN`), with a 2-clap name check by the adult. |
| J2-6 | MAJOR | LSN2-MS-0119 (01-29) `ms0129-2` | **Plan mismatch and third repeat.** COVERAGE plans « sort heavy / light or soft / hard » (VIV.MAT.MS.01, NOV bucket heavy/light). The lesson instead sorts garden vs kitchen tools. MS already did this in October `ms1019-1` (louche, râteau, bol, arrosoir) and November `ms1124-2` (pelle, louche, arrosoir, marmite…). Four of the six January pictures are reused from those sorts, and every item keeps the same category. It is also a vocabulary category (LAN.VOC in October and November), not a « tool or material feature ». | groups: WATERING-CAN / POT; items louche → cuisine, râteau → jardin, cuillère → cuisine, pelle → jardin | Follow COVERAGE: heavy / light (Nov bucket heavy/light, pierre / plume) or hard / soft with new items (not those of `ms0114-1`). Or sort by material (bois / métal) if the pictures carry the material clearly. |

### Minor

| ID | Sev | Lesson / key | Defect | Evidence | Suggested fix |
| --- | --- | --- | --- | --- | --- |
| J2-7 | MINOR | Vacation: `ms0105-2`, `gs0105-1`, `gs0107-1`, `gs0107-2`, `gs0107-3`, `ps0106-1`, `ps0106-2` | **Residual near-repeats.** COVERAGE says « new sets only », but these items still reuse an earlier item. Some keep the prompt and answer; others keep the same card set with the answer swapped. They are optional, so this is MINOR, but J1-12 is not « fixed » as the disposition claims. | `ms0105-2` « Touche le cylindre. » → `DEC-SOLID-CYLINDER` = Oct `ms1021-1` (same prompt, same answer picture). `gs0105-1` uses the same three cards as Nov `gs1127-2` (n / u / m lower case). `gs0107-1` shares 2 of 3 routes with Oct `gs1027-2` (TAP-TREE, TAP-HOUSE, answer swapped). `gs0107-2` shares 2 of 3 with Oct `gs1027-1` (GATE-TAP, GATE-HENHOUSE, answer swapped). `gs0107-3` is a subset of Nov `gs1112-3` (maison → robinet → … poulailler). `ps0106-1` (hands) ≈ Nov `ps1109-1`. `ps0106-2` (ear) ≈ Nov `ms1102-2`. | Cone or cube with new distractors; another letter trio (r among n, h, m); routes not yet shown (potager ↔ portail); a different promenade order; foot / mouth actions for PS. |
| J2-8 | MINOR | Core: `gs0128-1`, `gs0128-3`, `ms0120-3` | **The same card sets are asked again** with the answer moved to a former distractor. This passes the validator, but the item gives no new demand (J1-10 asked for a route or viewpoint the earlier months did not have). | `gs0128-1`: 2 of 3 cards = Oct `gs1008-3` (HOUSE-GARDEN, TREE-GARDEN); the answer is October's distractor. `gs0128-3`: the 3 ROW cards are identical to Nov `gs1105-3`. `ms0120-3`: the NUMSTRIP6 cards 4 / 5 / 6 are identical to Nov `ms1119-3`. | GS: a two-step route (« du portail au robinet, puis au poulailler ») or a viewpoint item; new ROW cards for « juste avant ». MS: start from 3 or move back. |
| J2-9 | MINOR | LSN2-GS-0108 (01-14) `gs0114-1`, `gs0114-2` | **Not equal salience; the inference is not needed.** In `gs0114-1` the cat is the only choice that is in the story. The retry even confirms the shortcut: « Cet animal n’est pas dans l’histoire ». So « de qui ont-ils peur ? (l’histoire ne le dit pas) » becomes « which animal was in the story ». In `gs0114-2`, maman and Nino are not in the story either. | choices chien / chat / chèvre; R « Cet animal n’est pas dans l’histoire. Qui s’approche du nid ? » | Add the hen as a distractor in `gs0114-1`; she is in the story and the chicks hide under her, so the inference is needed. R: « Pas encore. Les poussins se cachent sous les ailes de leur maman : qui arrive juste avant ? ». In `gs0114-2`, keep Sara as an in-story distractor (she is already a choice). |
| J2-10 | MINOR | `ms0128-1` vs `ps0112-2`; `ms0113-2` vs `ps0107-2`; `ms0115-2` vs `gs0114-2` | **Weak grade differentiation** (J1-39 partly). MS gets the same question as PS (who sits on the eggs to keep them warm → the hen). MS gets « sur » on the same three ball-and-table cards where PS gets the harder « à côté ». GS (01-14) and MS (01-15) get the same « who chases the cat → grandmother » item, with the same portraits. | `ms0128-1` « qui couve les œufs pour les garder au chaud ? » ≈ `ps0112-2` « Qui reste sur les œufs pour les garder au chaud ? » | MS story: a relation PS does not get (« Pourquoi les poussins se cachent-ils ? » with neutral pictures, or « Que fait la poule quand le chat arrive ? »). MS space: « sous » / « derrière » with a new support. |
| J2-11 | MINOR | LSN2-GS-0106 (01-12) `gs0112-2` | **Layout odd-one-out [seen].** The answer card is the only one where the yellow ribbon starts on the line. The two distractors both show yellow shifted right. A guesser who picks the « different » card wins without counting cells. | `RIBBONS-YELLOW6-ORANGE4S4` (answer) vs `YELLOW5S4-ORANGE7`, `YELLOW3S6-ORANGE5S1` | Make one distractor also start yellow at the line, with yellow shorter (e.g. `YELLOW3-ORANGE5S2`). Shift the answer's yellow too (e.g. `YELLOW6S1-ORANGE4S5`). |
| J2-12 | MINOR | LSN2-MS-0117 (01-27) `ms0127-3` | The intro picture is the answer shape (`DEC-SHAPE-RECTANGLE-GREEN`). « Touche le rectangle » then becomes matching to the picture just seen. | introIll RECTANGLE-GREEN; answer RECTANGLE-ORANGE-BIG | Use a neutral intro (Oka, or a door photo-like card), or a turned or long-thin rectangle as the answer. |
| J2-13 | MINOR | LSN2-PS-0117 (01-27) `ps0127-1` | The help turns the item into a known fact that gives the answer. « Qui est sa maman ? » is the same as « what will the chick become » for any child who knows the chick's mother. The story (01-12) does not say « maman poule » to PS. | H « Le poussin est un bébé. Qui est sa maman ? » | H: « Regarde chaque animal : lequel a un bec et des plumes, comme le poussin ? » |
| J2-14 | MINOR | LSN2-PS-0118 (01-28) `ps0128-1` | **[seen]** PS never saw the Sara or grandmother portraits; they were November GS cards. The intro does not say who Sara is. Both choices are story characters, so a 3-year-old must map a name to a face never introduced. | choices `NOV-ART-GS-PORTRAIT-GRANDMA`, `-SARA`; PS has no earlier use of either. | Introduce Sara in PS 01-12 (« Voici Sara, la petite fille de la maison ») with her portrait as an intro picture, or ask with animals only. |
| J2-15 | MINOR | LSN2-GS-0116 (01-26) `gs0126-1` | **[seen]** The « sac » item is a red school backpack. Many GS children say « cartable » (C), so the item fits neither M nor S. Only the printed label « le sac » names it. | item `P04-ART-B4-MS-SCHOOL-BAG` → S | Use « savon », « sel » or « singe », if a picture exists, or name each item aloud in the intro or prompt. |
| J2-16 | MINOR | `ms0119-2` H/R; `gs0105-1` I | **French.** « Que vient-il après deux « boum » ? » and « Que vient-il ensuite ? » are ungrammatical; the impersonal « il » does not take « que » here. « C’est les vacances » is spoken register in a scripted voice line. | H « Que vient-il après deux « boum » ? »; R « Que vient-il ensuite ? » | « Qu’est-ce qui vient après deux « boum » ? »; « Qu’est-ce qui vient ensuite ? »; « Ce sont les vacances ». Have the French listener check. |
| J2-17 | MINOR | `JAN-ART-POS-CHICK-ON-CHAIR` (answer of `ps0121-2`), `JAN-ART-POS-CHICK-UNDER-CHAIR` | **Local card artefact [seen].** The chick sprite has a white matte halo under its feet, and a patch of chair texture shows on its head. On the ON card the white patch under the feet is clearly visible and unique to the answer card. | contact render of the POS-CHICK series | Fix the sprite's alpha matte and re-render the CHICK POS series. |

## Round-1 verification

Status: **resolved** / **partly** / **not**. My evidence is from the lessons at `eeea916`, not from the disposition.

| ID | Sev | Status | Evidence (round 2) |
| --- | --- | --- | --- |
| J1-1 | BLOCKER | resolved | `ps0105-1` now asks for the watering can among bowl / watering can / small umbrella. **[seen]** The can silhouette has a clear spout and handle; the retry cue « long bec » is true. |
| J1-2 | BLOCKER | resolved | The `ms0115-2` intro narrates « Sara appelle sa grand-mère, qui fait partir le chat doucement »; the retry names no one. |
| J1-3 | BLOCKER | resolved | The `gs0114-1` narration includes the grandmother; the `gs0114-2` intro is neutral. (New weakness: J2-9.) |
| J1-4 | BLOCKER | resolved | The `ms0118-3` intro models 2 + 1 = 3; the asked result is 5. |
| J1-5 | BLOCKER | resolved | `gs0126-3`: the intro and help no longer name or describe T; the choices are M / T / S. |
| J1-6 | BLOCKER | resolved | `gs0122-3` is now a stage sort (au début / déjà grand); the intro gives no item's group beyond the two group pictures. |
| J1-7 | MAJOR | partly | `ps0113-1/2` and `ps0129-1` show the start state as the intro picture, and the helps count all items. During the question the start state is no longer visible, and the change is only spoken. MAT.PROB.PS.02 « pictorial transformation » is still only half met. Educator decision. |
| J1-8 | MAJOR | resolved | The `ps0119-2` retry is « Quel groupe est fini le premier ? ». |
| J1-9 | MAJOR | resolved | `ps0119-1` is bananas 2-spread vs 3-compact, target most. No earlier PS item with this set (script). |
| J1-10 | MAJOR | partly | `gs0128-1` is now manguier → potager, but 2 of 3 cards are October `gs1008-3`'s and the answer is October's distractor. There is no new demand (two-step route or viewpoint). See J2-8. |
| J1-11 | MAJOR | resolved | `ms0127-2` uses `OCT-CONFIG-BOAT-NO-HULL` → rectangle **[seen]**. That card was never a scored base before (only a distractor in Oct `ms1028-2`). The help is a memory question, not the answer. |
| J1-12 | MAJOR | partly | `ps0105-1` and `gs0108-2` are new. `ms0105-2` still has October's prompt and answer picture, and `gs0105-1` reuses November's exact three cards. See J2-7. |
| J1-13 | MAJOR | resolved | The `ms0106-1` help: « mets la même chose, puis encore une perle ». |
| J1-14 | MAJOR | resolved | The `ms0118-1` help no longer ends on 5. |
| J1-15 | MAJOR | partly | The labels are « ruban A / B / C », but the letters follow the answer order, so the cue remains for anyone who knows A-B-C. The same holds for GS. See J2-2. |
| J1-16 | MAJOR | resolved | The `ms0112-1` labels are « première … quatrième carte ». |
| J1-17 | MAJOR | partly | « graine » is gone, but the new set repeats October `ms1020-1`, and « Sara » (a portrait) is ambiguous to name. See J2-5. |
| J1-18 | MAJOR | resolved | `ms0128-1` retells the story before asking (« qui couve les œufs »). The item is now PS-level; see J2-10. |
| J1-19 | MAJOR | resolved | `gs0113-3` is a stage item (seed / pods / young); SAND-PATH is removed from the scored items. |
| J1-20 | MAJOR | resolved | The `gs0126-1` intro uses « maman, moto, soleil, salade »; no sort item is named. |
| J1-21 | MAJOR | resolved | The `gs0127-1` intro uses four and NUMERAL-4. (New duplicate: J2-3.) |
| J1-22 | MAJOR | partly | The needs items are gone: `gs0113-3`, `gs0122-2/3` and `ps0127-1` are now stage or recognition items; `ps0114-2` is recognition. `gs0113-2` (vivant / pas vivant) is still scored, although « categories » is P in VIV.LIFE's evidence limit and « sort justified examples » is the statement. This needs an owner or educator decision; the disposition says so honestly. |
| J1-23 | MAJOR | partly | The items are redesigned onto whole-word contrasts (balle / bol; chat / chapeau / chaussettes; seau / scie; m / s; tomate → tortue) and are less TTS-fragile. They remain scored and depend on the French-listening gate; human recordings are listed in `needs-sound-asset.tsv` (17 rows). |
| J1-24 | MINOR | resolved | The prompts are gender-neutral (`ps0115-1/2`, `ps0112-2`, `gs0114-1`). |
| J1-25 | MINOR | resolved | The `ps0112-1` help: « les œufs craquent. Qui sort ? ». |
| J1-26 | MINOR | resolved | The helps invite comparison (`ps0114-1`, `ps0122-1/2`, `gs0127-3`); the distinctive features are in the retry and positive only. |
| J1-27 | MINOR | resolved | The `ps0111-2` retry: « Recompte les bananes de ce groupe, une par une. » |
| J1-28 | MINOR | resolved | `ps0106-3` is tape / marche (AB). |
| J1-29 | MINOR | resolved | The `ps0126-3` scene: « Quelqu’un tire ton bras trop fort »; `ps0126-2` is about sight. |
| J1-30 | MINOR | resolved | `ps0125` is « Bêê, ouaf ! »; the intro no longer claims « piou-piou » is in the story. |
| J1-31 | MINOR | resolved | COVERAGE for PS 01-29 says « build two »; the lesson builds two. |
| J1-32 | MINOR | resolved | **[seen]** BALL- and BANANA-NEXT-TABLE are clear of the table leg. |
| J1-33 | MINOR | resolved | The intro pictures match the text in the cited items (`gs0115-1` complete snail **[seen]**, `gs0127-1` NUMERAL-4, `ms0127-1` triangle, `ps0114-1` hen silhouette). |
| J1-34 | MINOR | resolved | The `ms0113-2` intro is neutral. |
| J1-35 | MINOR | resolved | The step cards match the prompts (`ms0108-3` fort / doux, `gs0121-3` tape / ding, `ms0121-2` caillou / feuille). |
| J1-36 | MINOR | resolved | The sort is « mou / dur ». |
| J1-37 | MINOR | resolved | « tuiit » is used in `ms0108-1` and `ms0119-2`. |
| J1-38 | MINOR | resolved | The `ms0125-1` intro does not give 6. |
| J1-39 | MINOR | partly | `gs0120-2` now asks a GS-only relation, and `ms0126` uses context. But see J2-4 (the MS sense items repeat November) and J2-10 (MS = PS story item, MS easier than PS on position). |
| J1-40 | MINOR | partly | `ms0118-1/2` have start-state intros. `ms0118-1` still says « elles sont dans le panier » over `COLL-MANGO-3`, which shows loose mangoes and no basket **[seen]**. `ms0125-3` stays verbal. |
| J1-41 | MINOR | resolved | The `ms0128-1` help: « qui est assis sur le nid ? ». |
| J1-42 | MINOR | resolved (title) | The title is « longueurs et outils », but the activity conflicts with COVERAGE (J2-6). |
| J1-43 | MINOR | resolved | `ms0107-1/2` have no e-final words; the `ms0128` summary carries the oral-syllable note. |
| J1-44 | MINOR | resolved | **[seen]** `COLL-GRAIN-*` are maize kernels; the HEN-FEED brief specifies maize. |
| J1-45 | MINOR | resolved | The `gs0105-3` pairs are A/a, E/e, R/r. |
| J1-46 | MINOR | resolved | The title and COVERAGE intent now match the items (retitled; the « why » inference was dropped rather than added). |
| J1-47 | MINOR | resolved | **[seen]** WRONG-NOSE (blue nose) and WRONG-FINS (red fins) are complete rockets; the recipe must be checked. |
| J1-48 | MINOR | resolved | The `gs0120-3` adult prompt adds « La poule picore / La boule roule »; the activity is guided and P. |
| J1-49 | MINOR | resolved | The wilted plant is removed; `gs0122-2` asks for the first stage out of the seed. |
| J1-50 | MINOR | resolved | « marmite » is replaced by « mains ». (New naming risk elsewhere in the same sort: J2-15.) |
| J1-51 | MINOR | resolved | The `ps0114-2` intro no longer says « respire ». |

### Disposition claims that I could not confirm

- **J1-12 « fixed »:** `ms0105-2` and `gs0105-1` are still near-repeats (J2-7).
- **J1-15 « fixed »:** the letter labels follow the answer order (J2-2).
- **J1-17 « fixed »:** the replacement created an October repeat (J2-5).
- **« Near-duplicates … final run has no hit »:** that is true of the narrow validator rule only. Script and manual
  checks found `gs0127-1` ≈ Nov `gs1103-1`, `ms0126-1/2` ≈ Nov `ms1102-1` / `ms1127-1`, `ms0128-2` ≈ Oct `ms1020-1`,
  and `ms0129-2` ≈ Oct `ms1019-1` / Nov `ms1124-2`. These pass because one or two pictures or prompt words differ.
- The other dispositions I checked (J1-1…J1-6, J1-8, J1-9, J1-11, J1-13, J1-14, J1-16, J1-18…J1-21, J1-24…J1-38,
  J1-41…J1-51) match the lesson files.

## Cross-cutting observations

1. **Answer leaks** (the round-1 main class) are now rare. My script found no listen_and_choose answer word in an intro
   or help, other than the prompt target itself, the heard narration, or the contrast pairs of phonology items. It
   found no sort item named in its own intro. The new cue classes are **structural**: answer position (J2-1), label
   order (J2-2) and the odd layout (J2-11).
2. **Duplicates:** the strengthened validator still misses semantic repeats (same scenario, same answer, and one or two
   cards changed). I suggest a softer rule: same objective family, same answer picture (loosened) and ≥ 50 % of the
   pictures shared with any earlier month, all reported for human judgement rather than refused.
3. **Stories:** I checked every story item against the narration that grade hears in the same lesson:
   - PS hears the story on 01-12 and 01-28;
   - MS on 01-15 and 01-28;
   - GS on 01-14 and 01-20.
   No item depends on an unheard fact. The facts are consistent across grades and with the AI briefs (manguier, straw
   nest, three chicks, maize grains and a water bowl, cat, wings, grandmother from the blue door). The briefs are
   sound: one scene per fact, explicit « must NOT show » lists, exactly three chicks. HEN-CAT shows Sara calling and
   the grandmother coming, which matches the narration. All story scenes and the 5 bean/egg cards are
   `WAITING_FOR_ILLUSTRATIONS`; I judged them from their briefs.
4. **Vacation 5–8 January:** no vacation-only objective (script), no later reference to vacation content, every
   summary says it is optional and ends « C’est facultatif. », and there is no catch-up wording. The remaining issue is
   reuse (J2-7).
5. **Evidence modes:** P objectives (ARTIC, LANG, VIS, REL, DISC PS/MS) are guided only. LAN.DISC.GS.01 is O
   (« select the sequence consistent with a spoken account »), so `gs0120-1` is correct. The only open limit conflict
   is `gs0113-2` (J1-22).
6. **Sounds:** scored ART.SND items use voice imitations, labelled as such in the summaries (November owner rule).
   Loudness and tempo are guided only. The phonology items rest on Piper whole words until a listener passes them (J1-23).
7. **Numbers:** PS ≤ 3, MS ≤ 6, GS ≤ 10 everywhere. Every count and arithmetic result I checked is correct
   (`gs0118-1/2/3`, `gs0129-1/2`, `ms0118-1/2/3`, `ms0125-1/2/3`, `ms0112-*`, `ps0113-*`, `ps0127-2/3`, `ps0129-*`).
8. **Wellbeing and culture:** the `gs0114-3`, `ms0126-3` and `ps0126-3` guided scenes are coherent and reassuring and
   point to trusted adults. The content is DRC-appropriate (manguier, natte, marmite, pain chaud, tam-tam). The
   Lingala (moko … mitano; mbote, matondi) and Swahili (moja … tano) are correct.
9. **Mix:** listen_and_choose is 59 % of PS, 57 % of MS and 60 % of GS activities (the GS share is at the limit).

## What I checked

- All 57 lesson files, dumped activity by activity (intro, prompt, help, positive, retry, params, adult prompt and
  parent summary). I read each against the binding checklist and the slot's COVERAGE row.
- The objectives file: the evidence and evidence limit of every objective used, with guided vs scored use per
  objective (script).
- **Scripts (scratch only):**
  - duplicates against September–December: same answer picture with ≥ 2 shared pictures, the same prompt, or ≥ 3
    shared pictures of the same kind (I opened every earlier item that matched);
  - answer word in intro or help;
  - sort item in intro;
  - answer position per grade;
  - order_sequence start order and labels;
  - activity counts, summary endings and the listen_and_choose share;
  - vacation-only objectives.
- The player: choices are rendered in authored order (`src/components/v2/pilot/ListenAndChoose.tsx`; there is no
  shuffle in `src/components/v2` or `src/lib/v2`).
- `ILLUSTRATION-REQUEST.md` and the full briefs of the 6 story/egg/seed requests in `illustration-requests.json`;
  `needs-sound-asset.tsv` (17 rows); and the COVERAGE rows for every slot cited above.
- **Pictures opened (rendered through `docs/v2-october/tools/show-art.py`, local cards from `local-art-v2/`):**
  - all POS ball/banana/chick cards used;
  - the CONFIG boat, snail, cart and tree, the rockets (complete, wrong nose, wrong fins) and the house;
  - BOAT-NO-HULL with its three choice shapes;
  - the RIBBONS pairs of `gs0112-2` and the BLUE ribbons;
  - the PAT strips (flower/ball, apple/leaf, tomato/banana, banana/tomato/leaf);
  - the SIL cards of `ps0105-1`, `ps0122-1/2`, `ps0114-1/2/3`;
  - the COLL cards: grain, orange, mango, lemon, tomato (JAN and NOV), cup (JAN and NOV), chick;
  - DOTS-3 and DOTS-5;
  - three JAN ROW cards;
  - SPLIT-CHICK-2-1;
  - the NOV portraits (Sara, grandmother, mother) and GOAT-GARDEN;
  - TURTLES-3-LINE, the school bag, the bucket, hands, saw, rain, string, mat, needle and pliers.
- The disposition document, after my own pass, row by row against the lesson files.

## What I did not check

- No audio was heard, and Piper output was not assessed. The French-listening gate is open for every spoken line.
- The 9 requested AI pictures do not exist; I judged their briefs only.
- I did not open every reused library picture: OCT body close-ups, Oka action cards, MAP route and mark cards,
  NUMSTRIP cards, the solids, the remaining shape cards, the bean pictures, the table/chair/bowl sprites and DEC
  numerals. I relied on their ids and earlier reviews. Whether `P04-ART-MAT` looks largest in `gs0119-1` (a possible
  size cue) is unverified.
- I did not run the month validator, the unit tests, the player, or any browser or device check. That includes ROW
  card legibility at phone width: the sprites are small, and the cat and dog are both orange **[seen]**.
- I did not review alt texts.
- I made no educator, safeguarding, rights or owner judgement. Those gates remain open.
