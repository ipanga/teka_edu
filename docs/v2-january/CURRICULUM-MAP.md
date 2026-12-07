# January 2027 V2 package: curriculum map (PS, MS, GS)

Prepared 2026-12-07 by Claude Code under the owner's authorization of 2026-12-07 (local production of January 2027;
no publication). Status: **drafted plan**, technically checked by `tsx scripts/v2/month.ts january matrix` and `full`.
Not AI-reviewed, not educator-reviewed. Slot plan: `COVERAGE.tsv` (one row per grade/date; the lesson title is copied
exactly).

## Calendar (verified with the 0027 rule `learningDayRefusal` on `calendar-drc-2026-2027.json`)

January 2027 has **19 eligible dates**: 5–8, 11–15, 18–22 and 25–29 January → **57 grade/date assignments**.
Excluded: 1 January (Nouvel an) and 4 January (Martyrs de l’indépendance), statutory holidays; 16–17 January (Kabila,
Lumumba) fall on a weekend; every other weekend. The validator recomputes the 19 dates across the year boundary
(`calendar:eligible_january_dates`; unit test `tests/unit/v2-january.test.ts`).
Batches = calendar weeks: B1 5–8 (4 dates), B2 11–15, B3 18–22, B4 25–29 (5 dates each). Lesson ids `LSN2-<G>-01NN`
(NN = rank of the date among the 19).

### 5–8 January: optional vacation activities (owner decision 2026-12-07)

5–8 January are vacation weekdays (`vacances-t1`). Owner decision: they stay in the package as **optional
vacation-period activities**. Rules applied to the 12 lessons of batch 1:

- lighter and playful, spiral revision of September–December only: every objective used on 5–8 January has the role
  *revise* or *consolidate* in January (none is introduced there);
- **nothing later depends on them**: every objective used on 5–8 January is also assigned on a later, non-vacation
  date (column « January dates (core) » below), so a child who skips 5–8 January misses no January objective and no
  later lesson refers back to them;
- the title starts « Vacances : » and the parent summary says it is an optional vacation activity; there is no
  overdue, late or catch-up wording anywhere in the package.

## Objectives

Source: `content/v2/foundations/cycle1-objectives.json` (`months` roles) and the January rows of
`TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md`. Only O and P objectives become on-screen activities: O through scored
kinds, P only through `guided_practice` (adult-led, never judged). X objectives are never on screen. Every January
non-X objective is assigned at least once (validator `matrix:january_objective_unassigned`): **PS 19, MS 22, GS 22**
(verified from the objectives file: PS 29 January objectives of which 10 X, MS 32 of which 10 X, GS 34 of which 12 X).

### PS

| Objective | Mode | Sep | Oct | Nov | Dec | **Jan** | Feb | January dates (core) | Vacation (optional) | Dec dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.ARTIC.PS.01 | P | — | introduce | practice | consolidate | **revise** | — | 15 | — | 04 | hear clear familiar words from a natural model |
| LAN.DISC.PS.01 | P | — | — | — | introduce | **practice** | consolidate | 20, 28 | — | 22 | identify what a character is doing from a simple spoken description |
| LAN.PHON.PS.01 | O | — | introduce | practice | consolidate | **revise** | — | 15 | — | 03 | distinguish contrasting sounds from accessible recordings |
| LAN.LANG.PS.01 | P | — | — | — | introduce | **practice** | consolidate | 20 | — | 16 | discover words, sounds and songs in different languages |
| LAN.STORY.PS.01 | O | — | — | introduce | practice | **consolidate** | revise | 12, 28 | — | 11, 31 | identify a named character or one event after listening |
| LAN.STORY.PS.02 | P | — | — | introduce | practice | **consolidate** | revise | 12 | — | 11 | order a supported pair of pictures |
| ART.VIS.PS.01 | P | — | — | — | introduce | **practice** | consolidate | 22 | — | 21 | explore marks, colour and simple arrangements |
| ART.SND.PS.01 | O | — | — | introduce | practice | **consolidate** | revise | 25 | 08 | 14 | identify a familiar sound source |
| ART.SND.PS.02 | P | — | — | introduce | practice | **consolidate** | revise | 25 | 08 | 15 | listen and imitate a short pattern |
| MAT.CARD.PS.02 | O | — | — | — | — | **introduce** | practice | 11, 19, 27, 29 | — | — | compare, compose and link words and numeral forms in that range |
| MAT.PROB.PS.01 | P | — | — | — | — | **introduce** | practice | 13 | — | — | model adding or removing a small visible quantity |
| MAT.PROB.PS.02 | O | — | — | — | — | **introduce** | practice | 13, 29 | — | — | select the result of a simple pictorial transformation after the model |
| MAT.SHAPE.PS.01 | O | — | introduce | practice | consolidate | **revise** | — | 22 | 05 | 10, 30 | match familiar silhouettes across colour or size changes |
| MAT.PAT.PS.01 | O | — | — | introduce | practice | **consolidate** | revise | 18 | — | 17 | copy and complete a simple alternating motif |
| MAT.PAT.PS.02 | P | — | — | introduce | practice | **consolidate** | revise | 18 | 06 | 15 | notice a motif rendered as sound or movement |
| TEM.SPACE.PS.01 | O | — | — | introduce | practice | **consolidate** | revise | 21, 29 | 07 | 08, 30 | choose an in, on or near placement in a simple scene |
| VIV.LIFE.PS.01 | O | — | — | — | — | **introduce** | practice | 14, 27 | — | — | recognize familiar animals and plants in varied depictions |
| VIV.BODY.PS.01 | O | — | introduce | practice | consolidate | **revise** | — | 26 | 06 | 18 | identify familiar body parts or sensory situations |
| EVAR.REL.PS.01 | P | — | — | introduce | practice | **consolidate** | revise | 26 | — | 24 | explore a feeling and rehearse stop or help language |

Off-screen (X) January objectives, not authored as activities (adult observation only): LAN.ARTIC.PS.02, LAN.DISC.PS.02, LAN.LANG.PS.02, LAN.STORY.PS.03, PHY.BAL.PS.01, PHY.BAL.PS.02, PHY.EXPR.PS.01, PHY.EXPR.PS.02, ART.SND.PS.03, MAT.SHAPE.PS.02.

### MS

| Objective | Mode | Sep | Oct | Nov | Dec | **Jan** | Feb | January dates (core) | Vacation (optional) | Dec dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.ARTIC.MS.01 | P | — | introduce | practice | consolidate | **revise** | — | 28 | — | 04 | compare close spoken forms in familiar words |
| LAN.DISC.MS.01 | P | — | — | introduce | practice | **consolidate** | revise | 15, 22 | — | 23 | hear a model description and select its referent |
| LAN.PHON.MS.01 | O | — | introduce | practice | consolidate | **revise** | — | 28 | 07 | 03 | hear, segment and count syllables of familiar words |
| LAN.LANG.MS.01 | P | — | — | — | introduce | **practice** | consolidate | 29 | — | 15 | hear and compare familiar expressions or sound patterns across languages |
| LAN.STORY.MS.01 | O | — | — | introduce | practice | **consolidate** | revise | 15, 28 | — | 22, 31 | match characters and sequence several events following narration |
| ART.VIS.MS.01 | P | — | — | — | introduce | **practice** | consolidate | 21 | — | 24 | compare the effect of tools, surfaces and marks in samples |
| ART.VIS.MS.02 | P | — | — | — | introduce | **practice** | consolidate | 21 | — | 24 | compose an image for an intent |
| ART.SND.MS.01 | O | — | — | introduce | practice | **consolidate** | revise | 19 | 08 | 14 | distinguish and reproduce a sound pattern with simplified digital choices |
| ART.SND.MS.02 | P | — | — | introduce | practice | **consolidate** | revise | 19 | 08 | 14 | compare rhythm or contrasts |
| MAT.CARD.MS.02 | O | — | — | introduce | practice | **consolidate** | revise | 12, 18 | 06 | 17 | compose, decompose, compare and find the successor |
| MAT.CARD.MS.03 | O | — | — | — | — | **introduce** | practice | 12, 25 | — | — | link quantities, number words and numeral representations |
| MAT.ORD.MS.01 | O | — | introduce | practice | consolidate | **revise** | — | 20 | — | 08, 29 | identify rank up to six in an ordered row |
| MAT.ORD.MS.02 | O | — | introduce | practice | consolidate | **revise** | — | 20 | — | 09 | find a position after a shift of one or two and complete an early number strip |
| MAT.PROB.MS.01 | O | — | — | — | introduce | **practice** | consolidate | 18, 25 | — | 16 | select the result of a pictured addition, removal or missing part |
| MAT.SHAPE.MS.01 | O | — | introduce | practice | consolidate | **revise** | — | 27 | 05 | 10, 30 | sort plane forms across orientation and distinguish represented solids |
| MAT.SHAPE.MS.02 | O | — | introduce | practice | consolidate | **revise** | — | 27 | — | 11 | assemble a simple represented configuration |
| MAT.MEAS.MS.01 | O | — | — | — | — | **introduce** | practice | 11, 29 | — | — | compare aligned lengths and sort a few objects |
| MAT.PAT.MS.01 | O | — | — | — | introduce | **practice** | consolidate | 19 | — | 18, 30 | identify and extend a repeated unit or fill a missing element |
| TEM.SPACE.MS.01 | O | — | — | — | — | **introduce** | practice | 13, 22 | — | — | locate objects relative to a reference and interpret a short oral route |
| VIV.BODY.MS.01 | O | — | — | introduce | practice | **consolidate** | revise | 26 | — | 21 | associate sensory information with a body part or action |
| VIV.MAT.MS.01 | O | — | — | — | — | **introduce** | practice | 14, 29 | — | — | recognize pictured properties and tools from demonstrations |
| EVAR.REL.MS.01 | P | — | — | introduce | practice | **consolidate** | revise | 26 | — | 28 | discuss familiar feelings, privacy, permission and personal boundaries |

Off-screen (X) January objectives, not authored as activities (adult observation only): LAN.ARTIC.MS.02, LAN.LANG.MS.02, PHY.BAL.MS.01, PHY.BAL.MS.02, PHY.EXPR.MS.01, PHY.EXPR.MS.02, ART.VIS.MS.03, ART.SND.MS.03, MAT.CARD.MS.04, MAT.SHAPE.MS.03.

### GS

| Objective | Mode | Sep | Oct | Nov | Dec | **Jan** | Feb | January dates (core) | Vacation (optional) | Dec dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.ARTIC.GS.01 | P | — | introduce | practice | consolidate | **revise** | — | 20 | — | 15 | hear target contrasts in short connected speech |
| LAN.DISC.GS.01 | O | — | — | introduce | practice | **consolidate** | revise | 20 | — | 22 | select the sequence consistent with a spoken account |
| LAN.PHON.GS.01 | O | — | introduce | practice | consolidate | **revise** | — | 26 | 08 | 03, 30 | locate or distinguish a target phoneme in familiar words |
| LAN.LET.GS.01 | O | — | introduce | practice | consolidate | **revise** | — | 26 | 05 | 04, 30 | recognize a named letter across capital, print and cursive variants |
| LAN.LANG.GS.01 | P | — | — | — | introduce | **practice** | consolidate | 29 | — | 15 | notice distinctive sounds and patterns in a short multilingual sample |
| LAN.STORY.GS.01 | O | — | — | introduce | practice | **consolidate** | revise | 14 | — | 21 | infer a motive or cause grounded in heard text with neutral pictures |
| LAN.STORY.GS.02 | O | — | — | introduce | practice | **consolidate** | revise | 14, 20 | — | 21 | recover event and character relations |
| ART.VIS.GS.01 | P | — | — | — | introduce | **practice** | consolidate | 25 | — | 24 | compare visual decisions and create a composition with an intent |
| ART.SND.GS.01 | O | — | — | introduce | practice | **consolidate** | revise | 21 | — | 14 | distinguish sound patterns and contrasting qualities |
| ART.SND.GS.02 | P | — | — | introduce | practice | **consolidate** | revise | 21 | — | 14 | arrange sounds or discuss a recorded work |
| MAT.CARD.GS.02 | O | — | — | introduce | practice | **consolidate** | revise | 18, 29 | — | 08 | find next or prior cardinal and compose or decompose |
| MAT.CARD.GS.03 | O | — | — | introduce | practice | **consolidate** | revise | 27 | — | 09, 31 | connect number words and numeral forms across representations |
| MAT.ORD.GS.01 | O | — | introduce | practice | consolidate | **revise** | — | 28 | 06 | 10 | locate a rank from a stated reference and direction |
| MAT.ORD.GS.02 | O | — | introduce | practice | consolidate | **revise** | — | 27 | 06 | 11 | represent moves and missing values on a number strip |
| MAT.PROB.GS.01 | O | — | — | — | introduce | **practice** | consolidate | 18, 29 | — | 16 | solve represented addition, removal, comparison and part-whole examples |
| MAT.SHAPE.GS.01 | O | — | — | — | — | **introduce** | practice | 11, 25 | — | — | classify forms by properties despite orientation and size |
| MAT.SHAPE.GS.02 | O | — | — | — | — | **introduce** | practice | 15, 25 | — | — | assemble or reproduce a more complex configuration |
| MAT.MEAS.GS.01 | O | — | — | — | — | **introduce** | practice | 12, 19 | — | — | order lengths or compare with an intermediate |
| MAT.PAT.GS.01 | O | — | — | — | introduce | **practice** | consolidate | 21 | — | 17 | identify and transfer a growing or repeating structure |
| TEM.SPACE.GS.01 | O | — | introduce | practice | consolidate | **revise** | — | 28 | 07 | 18 | interpret a plan, route or alternate viewpoint from appropriate reference cues |
| VIV.LIFE.GS.01 | O | — | — | — | — | **introduce** | practice | 13, 22 | — | — | sort justified examples and order growth stages |
| EVAR.REL.GS.01 | P | — | — | introduce | practice | **consolidate** | revise | 14 | — | 29 | talk through roles, equality, consent and safe adults in fictional situations |

Off-screen (X) January objectives, not authored as activities (adult observation only): LAN.ARTIC.GS.02, LAN.LANG.GS.02, LAN.STORY.GS.03, PHY.BAL.GS.01, PHY.BAL.GS.02, PHY.EXPR.GS.01, PHY.EXPR.GS.02, ART.VIS.GS.02, ART.SND.GS.03, MAT.CARD.GS.04, MAT.ORD.GS.03, MAT.SHAPE.GS.03.

## Bridge: December → January → February

**What December did** (`docs/v2-december/COVERAGE.tsv`): revision of the first term (vocabulary, counting to six /
ten, rank and strip, shapes, letters A O M L S R, initial sounds [s] and « ch »), the December story of Malia, and the
introductions the plan places in December: LAN.DISC.PS, LAN.LANG (all grades), ART.VIS (all grades), MAT.PROB.MS/GS
(market problems), MAT.PAT.MS/GS (repeating unit, growing patterns in GS).

**What January does.**
- *Introduces* what the annual plan places in January. PS: MAT.CARD.PS.02 (three across arrangements, the words
  « deux » / « trois »), MAT.PROB.PS.01–02 (one more / one less after a model), VIV.LIFE.PS.01 (animals and plants in
  other depictions, what animals eat). MS: MAT.CARD.MS.03 (quantity, number word, numeral to six), MAT.MEAS.MS.01
  (aligned ribbons: longest, shortest, ordering three), TEM.SPACE.MS.01 (sur / sous / dans / à côté de with the POS
  series; a short oral route on the October courtyard plan), VIV.MAT.MS.01 (soft / hard, heavy / light, the tool for
  a demonstrated action). GS: MAT.SHAPE.GS.01 (sides, corners, four equal sides despite size, colour and
  orientation), MAT.SHAPE.GS.02 (spoken recipe → configuration, identical configuration, missing piece),
  MAT.MEAS.GS.01 (ordering four lengths, ribbons that do not start at the line, a string as intermediate),
  VIV.LIFE.GS.01 (bean growth stages, egg → chick → hen, living things and their needs).
- *Practises / consolidates* the November–December introductions with a new shared story, « Les poussins de la
  poule » (4 AI scenes, same courtyard and characters as November: Sara, her grandmother, the hen, the chicks, the
  cat): PS identifies one character or event, MS orders three scenes, GS orders four, infers why the hen sits on the
  eggs and why she opens her wings, and recovers who called whom. Also: MAT.PROB.MS/GS with new starting values,
  MAT.PAT.MS/GS with new strips and structure transfer, ART.SND with voice imitations of the story animals and
  voice-named instrument patterns, LAN.DISC, LAN.LANG and ART.VIS as guided practice.
- *Revises* the October families (ARTIC, PHON, SHAPE, BODY, ORD, LET, SPACE.GS) with new sets: GS letters already met
  (I T E F H N U A O M L S R) and initial sounds by whole model words, MS syllables of animal and story words, PS close
  whole words.

**What it prepares in February.** February non-X objectives (from `cycle1-objectives.json`) and the January lessons
that prepare them. Objectives that simply continue a January introduction or consolidation are prepared by the
January lessons that carry the same objective (tables above); the list names only what February adds or what needs a
bridge. Where nothing in January prepares an objective directly, it says so.

| Grade | February objective (role) | Prepared in January by |
| --- | --- | --- |
| PS | LAN.LET.PS.01 meaningful marks / name letters (introduce, P) | 01-22 « Des ronds dans le sable » (making marks with a finger); no letter work in PS January |
| PS | LAN.LET.PS.02 compare two distinct familiar forms (introduce, P) | 01-05 and 01-22 silhouettes matched across size and colour |
| PS | LAN.GEST.PS.01 directional movements, preparatory marks (introduce, P) | 01-22 guided round marks and long / short lines; 01-06, 01-18 movement motifs |
| PS | LAN.WRITE.PS.01 a written message saves oral information (introduce, P) | not prepared directly in January |
| PS | MAT.MEAS.PS.01 compare visibly aligned lengths (introduce, O) | 01-22 guided « un trait long et un trait court » only; no scored PS length item in January |
| PS | MAT.CARD.PS.02, MAT.PROB.PS.01–02, VIV.LIFE.PS.01 (practice) | 01-11, 01-13, 01-14, 01-19, 01-27, 01-29 |
| PS | LAN.DISC.PS.01, LAN.LANG.PS.01, ART.VIS.PS.01 (consolidate, P) | 01-20, 01-22, 01-28 |
| PS | LAN.STORY.PS.01–02, ART.SND.PS.01–02, MAT.PAT.PS.01–02, TEM.SPACE.PS.01, EVAR.REL.PS.01 (revise) | the January dates of the same objectives |
| MS | LAN.LET.MS.01–02 name capitals, capital / print (introduce, O) | not prepared directly (no MS letters in January); straight and round shapes 01-05, 01-27 |
| MS | LAN.LET.MS.03 early sound relationships (introduce, P) | 01-07, 01-28 syllables; 01-28 guided « poule / boule », « poussin / coussin » |
| MS | LAN.GEST.MS.01 capital-letter model, cursive preparation (introduce, P) | 01-21 guided marks with a finger, a stick or a leaf |
| MS | LAN.WRITE.MS.01 spoken message for a written use (introduce, P) | 01-22 guided oral route given by the adult and by the child (a spoken message to follow) |
| MS | VIV.LIFE.MS.01 order a life sequence (introduce, O) | 01-15 story ordered: nest with eggs → hatching → feeding |
| MS | VIV.LIFE.MS.02 habitats and needs (introduce, P) | 01-15, 01-28 story: the chicks need warmth, grains and water |
| MS | MAT.CARD.MS.03, MAT.MEAS.MS.01, TEM.SPACE.MS.01, VIV.MAT.MS.01 (practice) | 01-11, 01-12, 01-13, 01-14, 01-22, 01-25, 01-29 |
| MS | MAT.PROB.MS.01, MAT.PAT.MS.01, LAN.LANG.MS.01, ART.VIS.MS.01–02 (consolidate) | 01-18, 01-19, 01-21, 01-25, 01-29 |
| MS | LAN.DISC.MS.01, LAN.STORY.MS.01, ART.SND.MS.01–02, MAT.CARD.MS.02, VIV.BODY.MS.01, EVAR.REL.MS.01 (revise) | the January dates of the same objectives |
| GS | LAN.LET.GS.02 a reviewed letter–sound correspondence (introduce, O) | 01-26 « Une lettre, un son du début » (letter card + word starting like a model word); 01-05 letters; 01-08 rhymes |
| GS | LAN.GEST.GS.01 sequence in a cursive model (introduce, P) | not prepared directly; 01-25 guided composition only |
| GS | LAN.WRITE.GS.01 draft and revised messages (introduce, P) | 01-20 retelling the story in order with the adult (oral draft, then clearer sentences) |
| GS | VIV.BODY.GS.01 body, senses and health (introduce, O) | 01-13, 01-22 needs of living things (water, food) |
| GS | VIV.BODY.GS.02 protection and hygiene choices (introduce, P) | 01-14 guided: whom to call when afraid (safe adults) |
| GS | MAT.SHAPE.GS.01–02, MAT.MEAS.GS.01, VIV.LIFE.GS.01 (practice) | 01-11, 01-12, 01-13, 01-15, 01-19, 01-22, 01-25 |
| GS | MAT.PROB.GS.01, MAT.PAT.GS.01, LAN.LANG.GS.01, ART.VIS.GS.01 (consolidate) | 01-18, 01-21, 01-25, 01-29 |
| GS | LAN.DISC.GS.01, LAN.STORY.GS.01–02, ART.SND.GS.01–02, MAT.CARD.GS.02–03, EVAR.REL.GS.01 (revise) | the January dates of the same objectives |

**Age differences.** PS: two or three choices, quantities to three, AB motifs, one character or event of the story,
positions with the POS series, adding or removing one. MS: three choices, quantities to six, aligned lengths of three
ribbons, AB / AAB / ABB missing element, three story scenes, quantity–word–numeral links, soft / hard and tools.
GS: four lengths and non-aligned starts, an intermediate, shape properties, configurations from a spoken recipe,
quantities to ten, four story scenes with inference, letters and initial sounds by whole words, growth stages.

**No duplicate title or scored item set.** The validator compares every January scored activity (kind, pictures
offered, right answer) with every September, October, November and December lesson and with the rest of January
(`scored_item_set_used_in_other_month`, `scored_item_set_repeated`); titles are compared the same way. Reusing a
picture is allowed; reusing a question is not. Result of the full run: `STATUS.md`.

**What the screen does not claim.** Oral production (ARTIC, DISC.PS, DISC.MS), languages (LANG), drawing and
composing (ART.VIS), movement and rhythm imitation (SND.02, PAT.PS.02), adding / removing with real objects
(PROB.PS.01), feelings, privacy and safe adults (EVAR.REL) are `guided_practice`: the adult leads, the child is never
judged, and the parent summary says the application does not observe it. Sound items use voice imitations only;
real sounds and phoneme-sensitive word models are listed in `media/needs-sound-asset.tsv` (17 rows) and no scored
item depends on them.
