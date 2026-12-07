# January 2027 V2 lessons: AI review round 3 (verification pass), 2026-12-07

**An AI review by a fresh-context Claude session. No human did it.** This is not an educator, French-listening,
safeguarding, illustration or rights review, and it closes no human gate. No repository file was edited and nothing
was committed. `docs/v2-january/STATUS.md` was **not** read. Both disposition files were read only after the lessons
had been judged, and only to check their claims.

**Scope:** worktree `/Users/Apple/.codex/worktrees/teka-v2-january/teka_edu`, branch `claude/v2-january-2027`, HEAD
`c8f7032` (B2 = `01e5d0a` validator + `c8f7032` content, with `120e8a3` AI pictures). 57 lessons, 169 activities. Rules:
`docs/v2-november/AUTHORING-GUIDE.md` (and the guides it makes binding), `COVERAGE.tsv`, `cycle1-objectives.json`.
Severity is as in rounds 1–2. `[seen]` means I opened the picture.

## Counts

| | Count |
| --- | --- |
| New findings (round 3) | **12**: 0 BLOCKER, 0 MAJOR, 12 MINOR |
| Round-2 findings J2-1…J2-17 | **11 resolved, 5 partly** (J2-5, J2-7, J2-8, J2-11, J2-15), **1 not** (J2-10) |
| Round-1 items still marked partly (9) | 2 resolved (J1-15, J1-17), 7 partly (J1-7, J1-10, J1-12, J1-22, J1-23, J1-39, J1-40) |
| Validator `npx tsx scripts/v2/month.ts january full` | `full: OK; 57 rows`, exit 0 (authored_valid 57, invalid 0) |
| Unit test `tests/unit/v2-january.test.ts` (vitest `--project unit`) | 11/11 passed, exit 0 |
| AI pictures (9) | 9 acceptable as candidates (human illustration review still open) |
| Changed local cards (8 in `local-art-v3`) | 7 acceptable, 1 still carries a weaker layout cue (J3-2) |

## Findings register (round 3)

| ID | Sev | Location | Defect | Evidence | Fix |
| --- | --- | --- | --- | --- | --- |
| J3-1 | MINOR | `ms0128-2` (core, 01-28) vs `ms0107-1` (vacation, 01-07) | **The J2-5 fix brought in a repeat inside January.** 3 of the 4 items go to the same group, and both sorts use the same group cards. A child who did the vacation lesson gets the same sort three weeks later. The validator does not catch it, because `sortOverlap` and `choiceOverlap` only compare with earlier months. | `ms0107-1`: chien→1, tortue→2, chat→1, oiseau→2. `ms0128-2`: œuf→1, oiseau→2, chat→1, tortue→2. Groups `DEC-NUMERAL-1/2` in both. COVERAGE was rewritten to plan exactly these words. | Change the vacation sort, which nothing depends on: e.g. pain, bol / lapin, ballon. Or give `ms0128-2` two other items (e.g. « nid » once a card exists; « poussin » was used in Oct `ms1020-1`). Run the near-repeat rules inside the month too. |
| J3-2 | MINOR | `gs0112-2` | **[seen]** **J2-11 fix: the answer is still the odd layout, in a new form.** It is now the only card where **no** ribbon touches the start line. In each distractor, one ribbon starts at the line. The disposition's claim that « the answer is not the odd layout » does not hold. | a `YELLOW5S4-ORANGE7` (orange on the line); b `YELLOW3-ORANGE5S2` (yellow on the line); c (answer) `YELLOW6S1-ORANGE4S5` (both shifted). The cell counts are correct (yellow 6, orange 4). | Shift both ribbons in one distractor as well, e.g. `YELLOW4S1-ORANGE5S4`. There yellow is shorter and stops first, so the « ends first » trap stays. |
| J3-3 | MINOR | `ms0120-3` (B2 change) | The item now moves **back** (5 → 3), but the intro models only a move forward (« sur la case un… il arrive sur la case deux »). The parent summary still says « il fait avancer Oka ». The intro picture `NUMSTRIP6-OKA-1` is now also a distractor card, so it draws the eye to a wrong answer. | Summary « puis il fait avancer Oka sur une bande de nombres »; choices `OKA-4`, `OKA-1`, `OKA-3`*. | Intro: « Oka est sur la case trois. S'il recule d'une case, il arrive sur la case deux. » Use Oka waving as the intro picture. Summary: « avancer ou reculer ». |
| J3-4 | MINOR | `ms0126-1` (B2 text) | **French.** « tu goûtes une petite cuillère » means tasting the spoon itself. | P « Les yeux fermés, tu goûtes une petite cuillère. » | « Les yeux fermés, tu goûtes une petite cuillerée de quelque chose. » Have the French listener check. |
| J3-5 | MINOR | `ms0105-2` (B2 choices) | **The help can steer to the new wrong choice.** « Laquelle ressemble à un chapeau pointu ? » fits the flat triangle just as well; a drawn triangle is the usual picture of a pointed hat. The item also keeps October's prompt and answer picture (Oct `ms1021-2` « Touche le cône. », same child). Only the distractors are new. | H « …Laquelle ressemble à un chapeau pointu ? »; choices cone*, `OCT-SHAPE-TRIANGLE-GREEN`, cube | H: « Laquelle pourrais-tu prendre dans ta main et faire tourner ? Laquelle a une pointe ? » Keep « fond rond » for the retry. |
| J3-6 | MINOR | `gs0126-1` (J2-15 fix) | **[seen]** The replacement has the same naming risk as « sac »/« cartable ». Leather sandals are often named « chaussures » (also « babouches » in Kinshasa usage), which starts with neither M nor S. Only the printed label says « les sandales ». | item `P04-ART-B2-GS-SANDALS` → S | Use an S item with one obvious name (« soleil » is in the intro, so not that one; « savon », « sel » or « singe » if a card exists). Or name all six items aloud in the intro. |
| J3-7 | MINOR | GS letter and sound items: `gs0126-1`, `gs0126-2`, `gs0108-1/2/3` | **Printed noun labels show the spelling** in items about initial and final sounds. The player prints `labelFr` under each card (`SortByGroup.tsx:125`, `ListenAndChoose.tsx:42`). A letter-aware GS child can match « le **m**arteau » to M, or « p**oule** » to « b**oule** », without hearing anything. The guide's rule (« positional labels when a noun label would give the answer ») applies here. | `gs0126-1` items « le marteau », « les mains », « la mangue », « le seau », « les sandales », « la scie », under the group cards M / S | Use positional labels (« première image »…) in letter and sound items, as PS `ps0115-*` already does. |
| J3-8 | MINOR | `ps0127-1` (J2-13 fix) | The new help names the one feature only the answer has (J1-26 class). Among the turtle, the dog and the hen, only the hen visibly has « un bec et des plumes ». The retry adds « comme sa maman ». | H « …lequel a un bec et des plumes, comme le poussin ? » | H: « Regarde chaque animal. Lequel ressemble le plus au poussin ? » Keep the beak and feathers for the retry only. |
| J3-9 | MINOR | `ps0115-1`; `ms0107-2` | **Near-repeats that pass the widened rules.** (a) `ps0115-1` uses the same two cards as Nov `ps1110-2` with the answer swapped: 2-choice items are skipped by `choiceSetOf` (`cs.length < 3`). (b) `ms0107-2` is Dec `ms1203-1` again: « deux syllabes » → the fish, with the dog shared. `looseRef` keeps `FISH-ITEM` and `FISH` apart. | Nov `ps1110-2` « Touche le bol. » [balle, bol*] / Jan « Écoute bien : « balle ». » [bol, balle*]. Dec `ms1203-1` [FISH*, DOG, PINEAPPLE] / Jan `ms0107-2` [CAT, DOG, FISH-ITEM*]. | (a) Use another pair with a near sound (e.g. « pain » / « main », whose cards exist). (b) Use another two-clap animal (lapin, mouton) if a card exists. Validator: loosen `-ITEM` and include 2-choice items. |
| J3-10 | MINOR | `scripts/v2/month.ts` (new rules) | **Loopholes in the new checks.** None of them hides a defect in the current content, apart from J3-1 and J3-9. **`labelOrderIssue`:** (1) it skips descriptive rank labels (« court / moyen / long », the J1-15 case); (2) it misses near-order labels (one swap); (3) it sorts whole labels as strings, so « carte 10 » comes before « carte 9 », and mixed prefixes (« ruban A », « bande B ») are missed. **`answerPositionIssues`:** (4) it covers listen_and_choose only; compare_quantities and match_equal_sets are not checked; (5) it skips sizes with fewer than 6 items (GS 4-choice); (6) it does not check runs inside a lesson, so the disposition's « no same position twice in a row » is not enforced; (7) the 2-choice band (25–80 %) is loose. **Overlap rules:** (8) they never compare items inside the month (J3-1); (9) 2-choice items are skipped, and the same object under another id escapes (J3-9). The disposition also reports a cross-grade sort hit (`ms0129-2` vs Sep GS) through generic group keys: a possible false-positive source. | Probe (scratch `scripts/probe.ts`): `labelOrderIssue` returns null for A,B,D,C; for court/moyen/long; for carte 8…11; and for ruban A / bande B / ruban C. A 4-choice set with every answer in position 4 (5 items) passes. Answers in the current content: compare/match MS 0/1/2 by position (never first of 3); PS 2-group 1/3. | Compare the final token of each label numerically. Treat any label set whose order matches the answer for n−1 places as a cue. Flag size or length words. Include compare/match groups. Add a check for runs inside a lesson. Run the overlap rules inside the month (other dates, same grade). Loosen `-ITEM`, and handle 2-choice items with « same two pictures ». |
| J3-11 | MINOR | `gs0120-1` labels | **[seen]** The label « les œufs » is on HEN-HATCH, which shows chicks and broken shells. HEN-NEST (label « le nid ») shows the eggs. Adults and screen-reader users hear labels that do not match the cards. | items `couve` « le nid » = HEN-NEST; `eclot` « les œufs » = HEN-HATCH | « l'éclosion » or « les poussins sortent ». |
| J3-12 | MINOR | `ms0129-2` (J2-6 fix) | Heavy and light are not drawn in the item cards; they come from world knowledge. VIV.MAT.MS.01's O-limit is « identify a pictured tool or material feature ». **[seen]** The child-size wooden chair is light enough for many 4-year-olds to carry. The bead is drawn as large as the table. | items table, chaise → lourd; feuille, perle → léger; groups NOV bucket heavy/light | Use items whose weight is clear (big stone, sack of rice / feather, leaf), or picture pairs that show the effort. Ask the educator whether this sort counts as O evidence. |

## Verification of round 2 (J2-1 … J2-17)

| ID | Status | Evidence (HEAD `c8f7032`) |
| --- | --- | --- |
| J2-1 | resolved | listen_and_choose answers by position (script): GS 3-choice 10/11/10, GS 4-choice 1/0/1/1, MS 3-choice 11/11/10, PS 3-choice 8/8/9, PS 2-choice 4/4. No lesson has the same position twice in a row. No help, retry or positive text refers to a position (grep). The other choosing kinds are not balanced (J3-10 (4)). There is still no shuffle in the player. |
| J2-2 | resolved | Labels: `ms0111-3` B/C/A, `gs0112-1` C/A/D/B, `gs0112-3` G/E/H/F, `gs0119-3` K/I/L/J. Neither alphabetical order nor its reverse gives the answer. The letters follow the start order, not the answer. |
| J2-3 | resolved | `gs0127-1` is now 6 / 8 (DOTS-8, CUP-6, PEBBLE-8, DOTS-6). Scan: no earlier GS sort shares two pairs. The intro still models 4. |
| J2-4 | resolved | `ms0126-1` taste → the mouth; `ms0126-2` bag → the hands. Neither answer was scored for MS before (scan). The answers repeat PS items (Oct `ps1005-3`, Nov `ps1127-1`, `ps1109-1`), but the « sans regarder » situations add an inference. French: J3-4. |
| J2-5 | partly | The October repeat and the Sara portrait are gone, and every picture has one name (**[seen]** the œuf card). But 3 of the 4 items repeat January's own `ms0107-1` (J3-1). |
| J2-6 | resolved | `ms0129-2` follows COVERAGE (heavy / light, NOV bucket groups). Title and summary are updated. Construct concern: J3-12. |
| J2-7 | partly | `gs0105-1`: resolved (r among n / h). `ms0105-2`: new distractors, but the same prompt and answer as Oct `ms1021-2`, and a help that fits a distractor (J3-5). `ps0106-1`: stamping → the feet, the same answer as Oct `ps1014-2` (« Avec quoi tu marches ? ») with a new action; acceptable for a vacation item. `gs0107-1/2/3`: unchanged. `ps0106-2`: unchanged. Its round-2 match (Nov `ms1102-2`) was an MS item, so for the PS child it is not a repeat. |
| J2-8 | partly | `ms0120-3`: resolved (back from 5, new set), with a B2 regression (J3-3). `gs0128-1` and `gs0128-3`: unchanged (Oct `gs1008-3` cards; Nov `gs1105-3`'s 3 ROW cards). |
| J2-9 | resolved | `gs0114-1` has 4 choices, the hen included. The retry is the suggested one. Dec `ps1211-1` is indeed dog / cat / hen. |
| J2-10 | not | `ms0128-1` (= PS `ps0112-2`'s question), `ms0113-2` (« sur » on the same 3 cards as PS `ps0107-2`, with the same intro sentence) and `ms0115-2` (≈ `gs0114-2`): only reordered. The disposition says « not », honestly. |
| J2-11 | partly | **[seen]** The old cue is gone; a new odd layout replaced it (J3-2). |
| J2-12 | resolved | The `ms0127-3` intro picture is Oka waving. |
| J2-13 | resolved as asked | The suggested help is in place, but it creates a feature cue (J3-8). |
| J2-14 | resolved | The `ps0128-1` intro: « Sara, la petite fille de la maison… sa grand-mère ». The girl and old-woman portraits match these words. |
| J2-15 | partly | The school bag is gone; the sandals carry the same kind of naming risk (J3-6). |
| J2-16 | resolved | `ms0119-2`: « Qu'est-ce qui vient après deux « boum » ? » / « Qu'est-ce qui vient ensuite ? »; `gs0105-1`: « Ce sont les vacances ». No other « Que vient-il » remains (grep). |
| J2-17 | resolved (cosmetic residual) | **[seen]** v2 vs v3 zoom: the large brown patch on the head is gone, and the pale ground matte is mostly gone. Two pixel-size holes on the head and a 1-px light fringe remain, visible only against the brown chair (answer card of `ps0121-2`). They are not visible at card size. |

### Round-1 items still marked partly

| ID | Status | Evidence |
| --- | --- | --- |
| J1-7 | partly | Unchanged: the start state is shown in the intro picture only, and the change is spoken. Educator decision. |
| J1-10 | partly | `gs0128-1` is unchanged (J2-8). The round-1 disposition still says « fixed ». B2's correction table amends J1-12, J1-15 and J1-17, but not J1-10. |
| J1-12 | partly | See J2-7 (routes unchanged; `ms0105-2` has the same prompt and answer as October). |
| J1-15 | resolved | Via J2-2. |
| J1-17 | resolved | The naming problem is gone (every item has one name). The duplicate class moved inside January (J3-1). |
| J1-22 | partly | `gs0113-2` (vivant / pas vivant) is still scored. Owner or educator decision. |
| J1-23 | partly | The phonology items are still scored on Piper words. `needs-sound-asset.tsv` has 17 rows. The French-listening gate is open. |
| J1-39 | partly | J2-10 is not done. The MS sense items now use new situations, but their answers are PS-level. |
| J1-40 | partly | `ms0118-1` still says « elles sont dans le panier » over `COLL-MANGO-3` (loose mangoes, no basket). `ms0125-3` is still verbal. |

### Disposition claims I could not confirm

- **J2-5 « fixed »:** true for October, but 3 of the 4 items repeat January's `ms0107-1` (J3-1).
- **J2-11 « the answer is not the odd layout »:** it is now the only card with no ribbon on the line (J3-2).
- **J2-17 « no hole in the head »:** two pixel-size holes remain. This is cosmetic.
- **J1-10:** still « fixed » in the round-1 disposition, and not in the B2 correction table.
- Confirmed exactly: the J2-1 position counts, the J2-2 letter sets, the J2-3, J2-4, J2-6, J2-9 and J2-12…J2-16 contents, the
  validator `full: OK`, and the unit-test descriptions.

## Picture review

AI pictures: `teka_edu-evidence/v2-january-2027/generated-art-v1/`, against the briefs in
`content/v2/january/illustration-requests.json` and November's `PORTRAIT-SARA`, `-GRANDMA`, `-MAMA`, `-NINO`,
`WASH-HANG`, `WASH-FOLD`, `GOAT-CHASE` and `GOAT-BACK` (rendered through `show-art.py`). All **[seen]**.

| Picture | Verdict | Note |
| --- | --- | --- |
| `GS-HEN-NEST` | accept as candidate | Hen on a straw nest under the mango tree, 3 eggs visible, blue door. Matches the brief. No answer cue. The hen's eyes are closed (« couve » could be read as « dort »); harmless. |
| `GS-HEN-HATCH` | accept as candidate | 3 chicks with cracked shells, the middle chick in its shell, the hen beside the nest. Exactly as briefed. Its `gs0120-1` label is wrong (J3-11). |
| `GS-HEN-FEED` | accept as candidate | **Sara is consistent with November** (yellow dress, braids, sandals). The grains are maize, as J1-44 required; blue water bowl; 3 chicks. |
| `GS-HEN-CAT` | accept as candidate | **The grandmother is consistent with November** (orange and blue wax print, headwrap). The cat is curious and smiling, not aggressive. The chicks are fully visible under the wings (the brief said heads only), which is harmless. Nothing frightening. |
| `GS-EGG` | accept as candidate | Plain egg on straw, similar weight to the P04 chick sprite. Next to the cartoon `PILOT-ART-HEN`, the style differs (soft realism vs thick outline). That is no order cue. |
| `GS-BEAN-SEED` | accept as candidate | Identical framing across the 4 stages. The seed is tiny at card size: check it on a phone. |
| `GS-BEAN-SPROUT` | accept as candidate | Hooked shoot with seed leaves. Small: check it on a phone. |
| `GS-BEAN-YOUNG` | accept as candidate | Healthy plant, no pods. |
| `GS-BEAN-PODS` | accept as candidate | Tall plant with pods. The size growth is the content, not a cue. |
| Series consistency | minor note | Characters, courtyard and blue door match November. The January roof is red clay tile; November's GOAT and WASH scenes show a grey corrugated roof. The January scenes are more saturated and detailed. Nothing inappropriate in any picture. |
| `JAN-POS-CHICK-ON/UNDER/NEXT-CHAIR`, `-IN/NEXT-BASKET`, `-ON-BOOK` (v3) | accept | Same chick, same size, and the relation is clear. Cosmetic residue on ON-CHAIR only (J2-17). |
| `JAN-RIBBONS-YELLOW6S1-ORANGE4S5` (answer), `-YELLOW3-ORANGE5S2` (new) | correct counts; cue remains | J3-2. |
| Also opened | — | NOV POS banana ON vs JAN NEXT/UNDER (`ps0129-2`): no source cue. JAN/NOV cups (`ms0125-2`): same renderer. DEC house vs JAN boat and cart (`gs0125-2`): only the boat is red triangle over blue rectangle. `gs0126-1` items. `ms0129-2` items and NOV buckets. OCT body close-ups. |

## What I checked

- The rules: CLAUDE.md, the November authoring guide, AI-REVIEW-1.md and AI-REVIEW-2.md. Then all 57 lessons, dumped
  activity by activity: intro, prompt, help, positive, retry, labels, params, adult prompt and summary.
- **B2 diff `eeea916` → `c8f7032`** per activity (script): reorders, content changes, correctKey changes, text changes. I
  re-read every changed activity for stale position, picture or choice references and for new cues. Positional words
  in all texts (grep): none refers to a choice.
- Answer positions per grade and per lesson, including compare_quantities and match_equal_sets (script).
- Near-repeat scan of every January scored item (scripts): against September–December **and inside January**, with
  loosened ids including `-ITEM`. I opened every same-grade hit's earlier item.
- COVERAGE rows for MS 01-05…07, 01-20, 01-26, 01-28 and 01-29, and PS 01-26…29. Objective evidence limits for
  VIV.MAT.MS.01, VIV.BODY.MS.01, VIV.LIFE.*, LAN.PHON.MS.01, LAN.STORY.MS.01, TEM.SPACE.GS.01 and MAT.ORD.MS.02.
- **Validator:** I read the B2 diff of `scripts/v2/month.ts` and the unit test. I ran `tsx scripts/v2/month.ts january full`
  (OK, exit 0) and `vitest run --project unit tests/unit/v2-january.test.ts` (11/11, exit 0). I probed
  `labelOrderIssue`, `answerPositionIssues` and `looseRef` with crafted inputs (J3-10).
- The player prints `labelFr` under choice and sort cards (`ListenAndChoose.tsx`, `SortByGroup.tsx`).
- **Pictures:** the 9 AI pictures in full, against their briefs and `generated-art-review.tsv`; November portraits and
  story scenes; a byte comparison of `local-art-v2` and `local-art-v3` (6 POS-CHICK cards changed, 2 ribbon cards new),
  with every changed card opened and the chick head zoomed (v2 vs v3); and the other cards listed in the picture table.
- Both disposition files, after my own pass.

## What I did not check

- No audio was heard, and Piper output was not assessed. The French-listening gate is open (J3-4 and J2-16 need it).
- I ran no player, browser or device check. Phone legibility of the bean seed and sprout and of the ROW and PAT
  strips is unverified.
- I did not open every reused library picture (OCT MAP route cards, NUMSTRIP cards, DEC numerals, solids).
- I did not re-verify the round-1 rows that round 2 marked resolved, except where B2 touched them.
- I did not review alt texts or the illustration rights and provenance (`generated-art.json`, SHA256SUMS).
- I made no educator, safeguarding, rights or owner judgement. Those gates remain open.
