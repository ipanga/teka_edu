# November 2026: disposition of AI review round 1

This register answers `AI-REVIEW-1.md` (3de00b9); the reviewer's file is not edited. The fixes were made by the
authoring session itself, so this is **self-applied, not independently re-reviewed**. AI review round 2 (fresh
context) still has to check them. No human gate is closed.

**Fix commit:** c9fab97 for all lesson, art-request, plan and tool changes. The sound-needs, STATUS and register updates
are in the commit that adds this file.

**Checks after the fixes:**
- `month.ts november full`: OK, 63 authored_valid.
- Unit tests, typecheck and lint pass (receipts in `teka_edu-evidence/v2-november-2026/checks-b1-final/`).

**Class scans run on all 63 lessons (not only the cited activities):**
- two-choice retries saying « l’autre »;
- help or retry containing the answer word when the prompt does not name it;
- order-task help or retry giving the sequence;
- sound and phonology items helped by meaning;
- sort groups told apart only by a printed label.

Every hit was fixed or judged legitimate (listed at the end).

## Blockers

| ID | Disposition |
|---|---|
| B1 `ps1119-3` | Fixed in c9fab97. The `laver` distractor is replaced by `reveil` (P04-ART-WAKE). |
| B2 `gs1130-2` | Fixed in c9fab97. The intro no longer says « à lui ». The retry asks who ties the rope, with no relation cue. |
| B3 `ps1125-1` | Fixed in c9fab97. The intro picture is OKA-WAVE. A new 3-way pair, poule / poupée / poussin (« Touche la poupée »), was used in neither October nor December. Help and retry stay on the sound. |
| B4 `ms1123-2` | Fixed in c9fab97. The pyjama card is replaced by « l’enfant dort » (P04-ART-B4-PS-CHILD-SLEEP). All labels say « l’enfant », with no pronoun. The help asks instead of telling, and the retry keeps one anchor. |
| B5 `ms1104-3` | Fixed in c9fab97, with the reviewer's intro and retry. |
| B6 `gs1116-2` | Fixed in c9fab97, with the reviewer's intro. The retry no longer says « quand la chèvre boit ». |
| B7 `gs1116-1` | Fixed in c9fab97, with the reviewer's intro and help. The retry asks who stands in front, with no relation cue. |
| B8 `ms1117-2` | Fixed in c9fab97. All three splits are now uneven: 3+1 (4), 4+2 (6) and the answer 4+1 (5). New local cards are SPLIT-BANANA-3-1 and SPLIT-BANANA-4-2. |

## Major

| ID | Disposition |
|---|---|
| M1 ART.SND | **Fixed in c9fab97, except the contrasting-qualities part, which stays uncovered.**<br>- gs1120-3 is now sound-led (by ear only: AABC unit, which instrument comes next).<br>- PS sound helps and retries stay on the onomatopoeia.<br>- COVERAGE intents and a CURRICULUM-MAP note record ART.SND.PS.01, MS.01 and GS.01 as **partially covered** (voice imitation only).<br>- **Not fixed:** « contrasting qualities » (loud/soft, high/low) is still not exercised on screen. TTS cannot carry it reliably and the owner's rule forbids real sounds in scored items until recordings exist. A row was added to `media/needs-sound-asset.tsv`. |
| M2 | Fixed in c9fab97. `ps1105-2`, `ps1117-2` and `ps1130-3` say « Dans cette file ». The scan found no other two-choice « l’autre » retry. |
| M3 `ps1110-3` | Fixed in c9fab97. The help is the reviewer's sound contrast. The `cuillere` distractor is replaced by a non-kitchen picture (chat). |
| M4 | Fixed in c9fab97. `ps1110-1`, `ps1110-2` and `ps1125-2` (and B3) repeat and contrast the words. Class scan:<br>- PS sound items `ps1102-1/2/3`, `ps1112-1/2`, `ps1126-1/3` lost their meaning cues (« a des cornes », « en métal »…);<br>- GS letter helps `gs1127-1/2` no longer name the answer letter. |
| M5 | Fixed in c9fab97: `ps1127-3` help and retry, `ms1112-2` retry, `ms1127-1` retry. |
| M6 `ps1104-1` | Fixed in c9fab97, with the reviewer's retry. |
| M7 | Fixed in c9fab97: `ps1119-1`, `ms1116-1`, `ms1123-1`, `ms1123-2`, `gs1125-1`. The help asks, and the retry keeps one anchor. The scan's remaining order hits (`gs1102-1`, `ms1104-1`, `ms1125-2`) already used questions or a single anchor. |
| M8 | Fixed in c9fab97:<br>- `ms1113-1`: paper sheet / box group pictures, and the intro names them;<br>- `ms1124-1`: banana / hammer / dress group pictures;<br>- `gs1104-2`: ball / empty basket, and the intro says which is which;<br>- class scan: `ps1120-1` now uses three coloured balls. |
| M9 `ms1124-1` | Fixed in c9fab97. The new help has no « sucré ». The categories are now fruit / tool / clothing, so there is no vegetable trap (citron, tomate). The lesson title is now « Fruits, outils ou habits ? ». |
| M10 | Fixed in c9fab97, with the reviewer's intros for `ms1110-3` and `ms1130-1`. |
| M11 `ms1112-1` | Fixed in c9fab97: « Avec quoi touches-tu l’éponge… ». |
| M12 `ms1106-1` | Fixed in c9fab97. The item is new: the tortoise is **third** in 4-animal rows (choices 2nd / 3rd / 4th). It keeps the first-rank-then-longer-rows progression of the lesson (5, then 6 animals). The title is now « Premier, deuxième, troisième : le rang dans la file ». |
| M13 `ms1119-2/3` | Fixed in c9fab97:<br>- 1119-2 goes from case 3 to 5, with choices {3, 5, 6}. The validator showed that {4, 5, 6} matched October `ms1012-2`.<br>- 1119-3 goes from 1 to 3 (new card NUMSTRIP6-OKA-2), so the two answers differ. |
| M14 `gs1113-1` | Fixed in c9fab97. New verbs on the spoon: donner (answer) / prendre / lever. |
| M15 `ps1130-2` | Fixed in c9fab97. The same objects appear on both sides: a ball on a chair or in a basket, a banana on a table (new POS-BANANA-ON-TABLE) or in a bucket. |
| M16 `gs1124-2/3` | Fixed in c9fab97. Both are now name-to-place questions:<br>- 1124-2: « Touche la bande où Oka est sur jeudi », answered by counting from lundi;<br>- 1124-3: « Aujourd’hui, c’est samedi. Touche la bande où Oka est sur hier. »<br>Answers 3, 4 and 5 differ across the lesson, and no task can be solved by sorting positions. |
| M17 | Fixed in c9fab97. The help for `gs1118-2/3` counts jumps and does not name the arrival. |
| M18 `gs1130-3` | Fixed in c9fab97. The `sara` choice is replaced by a new neutral family adult, « la maman » (AI request MED2-NOV-ART-GS-PORTRAIT-MAMA, a fourth portrait in the same series). The help is the reviewer's, and the retry has no « grande personne » cue. **The picture is requested only.** |
| M19 `gs1119-2` | Fixed in c9fab97. The intro now tells the start of the laundry story, so GS hears it on 11-19 before the full telling on 11-25. The `soleil` distractor is replaced by WASH-RUN (the effect), so the item tests cause against effect. `gs1125-1` says « Écoute toute l’histoire du linge ». |
| M20 | Fixed in c9fab97. The distractors need the clue:<br>- `gs1102-2`: eau / ombre (girl asleep under a tree) / feuille;<br>- `gs1125-2`: panier / parapluie / seau.<br>Help and retry point to the clue. |
| M21 | Fixed in c9fab97:<br>- the intros of `gs1127-1/2` ask and do not answer;<br>- 1127-2 uses « une » with u / n / m (no longer a repeat of `gs1110-2`);<br>- the summary says « s’exerce à repérer… C’est un entraînement, pas une lecture. » |
| M22 | Fixed in c9fab97. GS is now clearly above MS:<br>- ABC unit on 8-place strips (`gs1120-1`, distractors ABCB and AABC);<br>- AABB unit (`gs1120-2`, distractors ABBA and AAAB);<br>- a 4-sound unit by ear only (`gs1120-3`).<br>Six new local PAT cards, all 8 places, so no strip differs in size. |

## Minor

| ID | Disposition |
|---|---|
| m1 | Fixed in c9fab97. `ms1117-1` has a symmetric distractor, 3+3 (new SPLIT-MANGO-3-3). |
| m2 | Fixed in c9fab97, with the reviewer's retry. |
| m3 | Fixed in c9fab97, with the reviewer's help. |
| m4 | Fixed in c9fab97. The pairs are « boire / poire » and « un pain / un bain ». The « Je pose » step was removed. |
| m5 | Fixed in c9fab97. The tickling game happens only if the child likes it; otherwise, pretend to take the toy. |
| m6 | Fixed in c9fab97. The adult pretends to take the toy and stops at « Stop ! ». |
| m7 | **Not fixed.** The December MS 12-14 regression lives on the December branch, outside this phase. It is recorded for the December rework. |
| m8 | Fixed in c9fab97. `ms1119-3` now starts from one, which matches the NUMSTRIP6-OKA-1 intro. |
| m9 | Fixed in c9fab97. In `gs1109-3`, Sara has 6 and the answer is 7. Summary updated. |
| m10 | **Not fixed (educator decision).** « bêê » is kept for the goat as the common child form; « mê-ê » is the alternative. Flagged for the educator. |
| m11 | Fixed in c9fab97: `ps1109-1`, `ps1127-1`, `ps1127-3`, `ms1102-1`, `ms1102-3` (`ps1109-2` and `ps1127-2` became sorts). |
| m12 | Fixed in c9fab97:<br>- `ps1120-1` says « un enfant »;<br>- `ps1118-1` intro picture is the cup;<br>- `ps1124-1` says the model will appear;<br>- `ms1117-3` intro picture is OKA-WAVE (the shell is a style master and cannot be used directly);<br>- `ms1110-2` intro picture is a fish;<br>- `ms1105-3` step reads « Tape lentement… ». The picture is still Oka walking. |
| m13 | **Partly fixed.** `ps1111-2` (marmite, as December) became a kitchen / clothes sort. **Not fixed**, because the validator finds no identical scored set and each is low stakes:<br>- `ps1126-1` cot-cot;<br>- `ps1110-1` poussin;<br>- `ms1113-3` cube;<br>- `ms1111-2` arrosoir;<br>- `ms1127-1` vs `ms1102-2`;<br>- `gs1127-3` vs `gs1104-2` words;<br>- « bol » answered twice in GS 11-04. |
| m14 | Fixed in c9fab97. The retry no longer gives the two-digit cue. |
| m15 | Fixed in c9fab97. POS cards now use one item scale for every relation. For « sous », the support's legs are drawn again in front of the item, so the dog reads as under the chair. All 18 POS cards were re-rendered and looked at (`contact-sheets-v2/POS-v2.png`). |
| m16 | Fixed in c9fab97. The pair is now bol / balle, with the intro « presque pareils ». |
| m17 | **Not fixed.** MS VIV.BODY still uses the PS body close-ups. Making it different needs new or other scene art (December senses scenes are possible). Only `ms1112-1` and `ms1102-1/3` were reworded. Left for round 2 or the owner. |
| m18 | **Not fixed now, by design.** GOAT-CHASE vs GOAT-BACK can only be checked once the art exists. The brief already places Sara in front of the goat in CHASE. To check at illustration review. |
| m19 | **Not fixed.** There is no other toy picture in the library: ball and doll are taken, and the coloured balls are the groups of the other activity in the same lesson. The « anneau » stays, flagged for the educator. |
| m20 | **Not fixed (educator check).** The difference between u/U and n/N is the concept itself. |
| m21 | Fixed in c9fab97: « …sur le jour de demain ». |

## Phase A doubts closed with this round

- **PS 11-20 has no blue basket.** Fixed: three coloured balls (red, yellow, blue) are the groups, with a blue cup and a blue bucket as items.
- **PS 11-10 pelle / perle is GS vocabulary.** Fixed: the pair is now bol / balle.
- **PS listen_and_choose share.** Was 42/62 (68 %), now 38/62 (61 %). Four activities became sorts:
  - `ps1109-2`: hands / feet;
  - `ps1111-2`: kitchen / clothes;
  - `ps1118-3`: in / next to;
  - `ps1127-2`: nose / ears.
- **GS week-strip position cue.** Fixed (M16).
- **Two-digit retry.** Fixed (m14).
- **Quantity-model picture rule.** Now in `AUTHORING-GUIDE.md` (November-specific rules), together with the two-choice-retry, help-on-skill and picture-group rules from this review.
- **PS 11-19 « repas » title.** Kept: the lesson is « Avant le repas, après le repas ». The morning-routine order is the demonstration, and the summary matches the activities.

## Scan hits judged legitimate (no change)

- **Spoken mapping of instruments to onomatopoeia** in pattern helps (`ms1105-1`, `ms1118-3`, `ms1127-2`, `gs1106-1`). The child must know which instrument « boum » stands for, and every instrument is named.
- **Story recall where the intro is the story itself, told once** (`ps1104-1/2`, `ps1116-1`, `ps1126-1`, `gs1125-3`, `gs1119-2` « parce que »). This is listening comprehension, not a leak, and the intro does not single out the answer.
- **The help listing every choice's name** in GS initial-sound items (`gs1104-1/3`).

## Side effects worth a second look (round 2)

- **GS listen_and_choose share** rose from 37 to 40 of 63 (63 %), because M16 and M1 turned an order task and a sort into listening items.
- **Changed sort labels.** In `ps1118-3` and `ps1130-2` they are now positional (« première image »…), because noun labels would repeat and give the relation away.
- **New picture needs.** The new AI portrait (MAMA) makes batch B01-GS 8 pictures. 11 new local cards were added; 6 earlier ones are no longer used and were removed from the requests.
