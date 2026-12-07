# November 2026 V2 package: curriculum map (PS, MS, GS)

Prepared 2026-12-07 by Claude Code under the owner's authorization of 2026-12-07 (local production of November 2026;
no publication). Status: **drafted plan**, technically checked by `tsx scripts/v2/month.ts november matrix`. Not
educator-reviewed. Slot plan: `COVERAGE.tsv` (one row per grade/date; the lesson title is copied exactly).

## Calendar (verified with the 0027 rule `learningDayRefusal` on `calendar-drc-2026-2027.json`)

November 2026 has **21 eligible dates**: 2–6, 9–13, 16–20, 23–27 and 30 November (weekends excluded; no statutory
holiday) → **63 grade/date assignments**. The validator recomputes them (`calendar:eligible_november_dates`).
Note: 5–6 November are marked `detente-t1` (preschool vacation) in `drc-calendar-2026-27.csv`; vacation is an
*optional* exclusion, so they stay eligible by default. If the owner applies the vacation exclusion, November has 19
dates (57 assignments) and the 11-05 / 11-06 lessons become optional practice.
Batches = calendar weeks: B1 2–6, B2 9–13, B3 16–20, B4 23–27 (5 dates each), B5 30 (1 date).
Lesson ids `LSN2-<G>-11NN` (NN = rank of the date among the 21).

## Objectives

Source: `content/v2/foundations/cycle1-objectives.json` (`months` roles) and the November rows of
`TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md`. Only O and P objectives become on-screen activities: O through scored
kinds, P only through `guided_practice` (adult-led, never judged). Every November non-X objective is assigned at
least once (validator `matrix:november_objective_unassigned`): **PS 19, MS 20, GS 21**. Introductions get two to four
dates so a different exemplar follows the first exposure inside the month; December then practises them.

### PS

| Objective | Mode | Sep | Oct | **Nov** | Dec | November dates | Oct dates | Dec dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.VOC.PS.01 | O | introduce | practice | **consolidate** | revise | 11 | 01, 28 | 01, 04, 23, 31 | identify familiar object and action words |
| LAN.VOC.PS.02 | O | introduce | practice | **consolidate** | revise | 20 | 12, 19, 30 | 07, 21 | match colours, parts and categories in another depiction |
| LAN.SYN.PS.01 | O | introduce | practice | **consolidate** | revise | 18 | 09, 21, 28 | 09, 16, 22 | follow a simple spoken action with a familiar referent |
| LAN.SYN.PS.02 | P | introduce | practice | **consolidate** | revise | 23 | 20 | 23 | hear and imitate a short model clause |
| LAN.ARTIC.PS.01 | P | — | introduce | **practice** | consolidate | 11, 25 | 12, 20, 26 | 04 | hear clear familiar words from a natural model |
| LAN.PHON.PS.01 | O | — | introduce | **practice** | consolidate | 10, 25 | 06, 15, 26 | 03 | distinguish contrasting sounds from accessible recordings |
| LAN.STORY.PS.01 | O | — | — | **introduce** | practice | 04, 16, 26 | — | 11, 31 | identify a named character or one event after listening |
| LAN.STORY.PS.02 | P | — | — | **introduce** | practice | 04 | — | 11 | order a supported pair of pictures |
| ART.SND.PS.01 | O | — | — | **introduce** | practice | 02, 12, 26 | — | 14 | identify a familiar sound source |
| ART.SND.PS.02 | P | — | — | **introduce** | practice | 12 | — | 15 | listen and imitate a short pattern |
| MAT.CARD.PS.01 | O | introduce | practice | **consolidate** | revise | 03, 24 | 02, 13, 22, 29 | 02, 29 | establish one-to-one correspondence and enumerate collections to three, or four when ready |
| MAT.SHAPE.PS.01 | O | — | introduce | **practice** | consolidate | 13 | 07, 16, 23, 29 | 10, 30 | match familiar silhouettes across colour or size changes |
| MAT.PAT.PS.01 | O | — | — | **introduce** | practice | 05, 17, 30 | — | 17 | copy and complete a simple alternating motif |
| MAT.PAT.PS.02 | P | — | — | **introduce** | practice | 17 | — | 15 | notice a motif rendered as sound or movement |
| TEM.TIME.PS.01 | O | introduce | practice | **consolidate** | revise | 19 | 08, 21, 30 | 28 | place familiar moments of the day in order |
| TEM.SPACE.PS.01 | O | — | — | **introduce** | practice | 06, 18, 30 | — | 08, 30 | choose an in, on or near placement in a simple scene |
| VIV.BODY.PS.01 | O | — | introduce | **practice** | consolidate | 09, 27 | 05, 14, 27 | 18 | identify familiar body parts or sensory situations |
| EVAR.REL.PS.01 | P | — | — | **introduce** | practice | 09, 23 | — | 24 | explore a feeling and rehearse stop or help language |
| C1.VIVRE.PS.01 | P | introduce | practice | **consolidate** | revise | 20 | 09, 27 | 09 | rehearse beginning, stopping and requesting help |

Off-screen (X) November objectives, not authored as activities (adult observation only): LAN.VOC.PS.03, LAN.SYN.PS.03, LAN.ARTIC.PS.02, LAN.STORY.PS.03, PHY.MOVE.PS.01, PHY.MOVE.PS.02, PHY.BAL.PS.01, PHY.BAL.PS.02, ART.SND.PS.03, MAT.SHAPE.PS.02, C1.VIVRE.PS.02.

### MS

| Objective | Mode | Sep | Oct | **Nov** | Dec | November dates | Oct dates | Dec dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.VOC.MS.01 | O | introduce | practice | **consolidate** | revise | 16 | 01, 27 | 01 | choose an object or action from a themed oral description |
| LAN.VOC.MS.02 | O | introduce | practice | **consolidate** | revise | 24 | 13, 19 | 04, 31 | distinguish familiar attributes, categories and related words |
| LAN.SYN.MS.01 | O | introduce | practice | **consolidate** | revise | 09 | 09, 27 | 23 | match a longer oral clause to the corresponding scene |
| LAN.SYN.MS.02 | P | introduce | practice | **consolidate** | revise | 24 | 09 | 15 | expand clauses using time, location or a connector |
| LAN.ARTIC.MS.01 | P | — | introduce | **practice** | consolidate | 11 | 13, 29 | 04 | compare close spoken forms in familiar words |
| LAN.DISC.MS.01 | P | — | — | **introduce** | practice | 09, 20 | — | 23 | hear a model description and select its referent |
| LAN.PHON.MS.01 | O | — | introduce | **practice** | consolidate | 11 | 05, 20, 29 | 03 | hear, segment and count syllables of familiar words |
| LAN.STORY.MS.01 | O | — | — | **introduce** | practice | 04, 16, 25, 30 | — | 22, 31 | match characters and sequence several events following narration |
| ART.SND.MS.01 | O | — | — | **introduce** | practice | 05, 18, 27 | — | 14 | distinguish and reproduce a sound pattern with simplified digital choices |
| ART.SND.MS.02 | P | — | — | **introduce** | practice | 05 | — | 14 | compare rhythm or contrasts |
| MAT.CARD.MS.01 | O | introduce | practice | **consolidate** | revise | 03, 17, 26 | 02, 14, 23, 30 | 02, 29 | determine and reconstruct cardinality to six across objects and layouts |
| MAT.CARD.MS.02 | O | — | — | **introduce** | practice | 10, 17, 30 | — | 17 | compose, decompose, compare and find the successor |
| MAT.ORD.MS.01 | O | — | introduce | **practice** | consolidate | 06, 25 | 06, 16, 30 | 08, 29 | identify rank up to six in an ordered row |
| MAT.ORD.MS.02 | O | — | introduce | **practice** | consolidate | 19 | 12, 16, 26 | 09 | find a position after a shift of one or two and complete an early number strip |
| MAT.SHAPE.MS.01 | O | — | introduce | **practice** | consolidate | 13 | 07, 21, 28 | 10, 30 | sort plane forms across orientation and distinguish represented solids |
| MAT.SHAPE.MS.02 | O | — | introduce | **practice** | consolidate | 20 | 15, 28 | 11 | assemble a simple represented configuration |
| TEM.TIME.MS.01 | O | introduce | practice | **consolidate** | revise | 23 | 08, 22 | 07 | order several events and recognize day/week anchors |
| VIV.BODY.MS.01 | O | — | — | **introduce** | practice | 02, 12, 27 | — | 21 | associate sensory information with a body part or action |
| EVAR.REL.MS.01 | P | — | — | **introduce** | practice | 12 | — | 28 | discuss familiar feelings, privacy, permission and personal boundaries |
| C1.VIVRE.MS.01 | P | introduce | practice | **consolidate** | revise | 23 | 22 | 28 | rehearse a turn or shared rule with fictional examples |

Off-screen (X) November objectives, not authored as activities (adult observation only): LAN.VOC.MS.03, LAN.SYN.MS.03, LAN.ARTIC.MS.02, PHY.MOVE.MS.01, PHY.MOVE.MS.02, PHY.BAL.MS.01, PHY.BAL.MS.02, ART.SND.MS.03, MAT.SHAPE.MS.03, C1.VIVRE.MS.02.

### GS

| Objective | Mode | Sep | Oct | **Nov** | Dec | November dates | Oct dates | Dec dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.VOC.GS.01 | O | introduce | practice | **consolidate** | revise | 13 | 01, 28 | 01 | match precise verbs, attributes and category relations |
| LAN.VOC.GS.02 | O | introduce | practice | **consolidate** | revise | 26 | 16, 21 | 23 | resolve a word or expression in a short context |
| LAN.SYN.GS.01 | O | introduce | practice | **consolidate** | revise | 19 | 09, 28 | 07 | distinguish changes in meaning due to connectors, pronouns or order |
| LAN.SYN.GS.02 | P | introduce | practice | **consolidate** | revise | 19 | 09 | 07 | model relative and causal connections |
| LAN.ARTIC.GS.01 | P | — | introduce | **practice** | consolidate | 13 | 16, 22 | 15 | hear target contrasts in short connected speech |
| LAN.DISC.GS.01 | O | — | — | **introduce** | practice | 11, 25 | — | 22 | select the sequence consistent with a spoken account |
| LAN.PHON.GS.01 | O | — | introduce | **practice** | consolidate | 04, 27 | 05, 12, 22, 30 | 03, 30 | locate or distinguish a target phoneme in familiar words |
| LAN.LET.GS.01 | O | — | introduce | **practice** | consolidate | 10, 27 | 06, 15, 26, 30 | 04, 30 | recognize a named letter across capital, print and cursive variants |
| LAN.STORY.GS.01 | O | — | — | **introduce** | practice | 02, 25 | — | 21 | infer a motive or cause grounded in heard text with neutral pictures |
| LAN.STORY.GS.02 | O | — | — | **introduce** | practice | 02, 16, 30 | — | 21 | recover event and character relations |
| ART.SND.GS.01 | O | — | — | **introduce** | practice | 06, 20 | — | 14 | distinguish sound patterns and contrasting qualities |
| ART.SND.GS.02 | P | — | — | **introduce** | practice | 06 | — | 14 | arrange sounds or discuss a recorded work |
| MAT.CARD.GS.01 | O | introduce | practice | **consolidate** | revise | 17 | 02, 23 | 02, 31 | enumerate, make and compare collections to ten or beyond where ready |
| MAT.CARD.GS.02 | O | — | — | **introduce** | practice | 09, 23 | — | 08 | find next or prior cardinal and compose or decompose |
| MAT.CARD.GS.03 | O | — | — | **introduce** | practice | 03, 23, 30 | — | 09, 31 | connect number words and numeral forms across representations |
| MAT.ORD.GS.01 | O | — | introduce | **practice** | consolidate | 05 | 07, 20, 27 | 10 | locate a rank from a stated reference and direction |
| MAT.ORD.GS.02 | O | — | introduce | **practice** | consolidate | 18 | 13, 20 | 11 | represent moves and missing values on a number strip |
| TEM.TIME.GS.01 | O | introduce | practice | **consolidate** | revise | 24 | 14, 29 | 28 | compare sequences, dates and representations of day or week |
| TEM.SPACE.GS.01 | O | — | introduce | **practice** | consolidate | 12 | 08, 19, 27 | 18 | interpret a plan, route or alternate viewpoint from appropriate reference cues |
| EVAR.REL.GS.01 | P | — | — | **introduce** | practice | 16 | — | 29 | talk through roles, equality, consent and safe adults in fictional situations |
| C1.VIVRE.GS.01 | P | introduce | practice | **consolidate** | revise | 26 | 29 | 29 | model respectful choices and explain a classroom rule |

Off-screen (X) November objectives, not authored as activities (adult observation only): LAN.VOC.GS.03, LAN.SYN.GS.03, LAN.ARTIC.GS.02, LAN.STORY.GS.03, PHY.MOVE.GS.01, PHY.MOVE.GS.02, PHY.BAL.GS.01, PHY.BAL.GS.02, ART.SND.GS.03, MAT.CARD.GS.04, MAT.ORD.GS.03, C1.VIVRE.GS.02.

## Bridge: October → November → December

**What October did** (`docs/v2-october/COVERAGE.tsv`): practised the September families with new exemplars and
introduced PS ARTIC/PHON/SHAPE/BODY, MS ARTIC/PHON/ORD/SHAPE, GS ARTIC/PHON/LET/ORD/SPACE.

**What November does.**
- *Practises* every October introduction with new items: PS whole-word sound contrasts (poisson / poussin, bol /
  balle, louche / bouche), silhouettes of new objects, body parts by use; MS syllable counting of new words, rank to six
  and early strips, flat shapes vs solids, configurations with other missing parts; GS initial sound [b] by model
  words, letters N and U beside I T E F H, rank from a reference, moves of two on the strip, new routes on the October
  courtyard plan.
- *Consolidates* the September families (VOC, SYN, CARD, TIME, C1.VIVRE) with new sets. GS TEM.TIME now covers the
  days of the week (the October AI review found that only morning/evening logic had been used).
- *Introduces* what the annual plan places in November and December then practises: LAN.STORY (all grades: two told
  stories with shared scenes), LAN.DISC (MS guided description, GS sequence consistent with an account), ART.SND (sound
  sources and voice-named sound patterns, see the coverage note below), MAT.PAT.PS (AB pair), TEM.SPACE.PS (sur / dans / à côté de), VIV.BODY.MS
  (senses), MAT.CARD.MS.02 (successor, compose 4–5), MAT.CARD.GS.02–03 (one more / one less, compose to ten; numerals,
  number words, dot cards and collections), EVAR.REL (feelings, permission, roles; guided).

**ART.SND coverage note (AI review round 1, M1).** No real sound is played in November. Every scored sound item uses
a TTS voice imitation (« cui-cui », « boum », « tchic »), as the owner's sound rule requires. What is practised is
the link between an onomatopoeia and its source, and the STRUCTURE of voice-named patterns (MS: AB, AAB, ABB; GS:
ABC, AABB, AABC, by picture strip and by ear). ART.SND.PS.01 « identify a familiar sound source », ART.SND.MS.01 and
ART.SND.GS.01 « contrasting qualities » (loud / soft, high / low) are therefore only **partially covered**: real
sounds and qualities need the recorded sounds listed in `media/needs-sound-asset.tsv`, and loud / soft, fast / slow
are practised only off-screen with the adult (MS 11-05, GS 11-06). No summary claims real-sound discrimination.

**What it prepares in December.** December was authored first; its items for these families stand as practice after
November: PS 12-08 « Dans le panier ou à côté ? » and 12-30 (positions with the AI ball/basket/stool set: November uses
local POS cards with other objects), PS 12-11 story (cat) after November's hen and Oka stories, PS/MS/GS 12-14 sound
items after November's sources and patterns (November avoids December's sets: other animals, other instrument
sequences), PS 12-17 / MS 12-18 patterns after November's AB / AAB strips, MS 12-17 « Cinq, c’est trois et deux »
after November's « Quatre, c’est deux et deux », GS 12-08 / 12-09 successor and numerals after November's
« Un de plus, un de moins » and « Le nombre sous toutes ses formes », MS 12-21 senses (child scenes) after November's
senses with body-part pictures, GS 12-21 / 12-22 story inference and retelling after November's two stories.
November does not use December's letters (A O M L S R), December's initial sounds ([s], « ch ») or December's
growing patterns (GS only, in December).

**No duplicate scored item set.** The validator compares every November scored activity (kind, pictures offered,
right answer) with every September, October and December lesson and with the rest of November
(`scored_item_set_used_in_other_month`, `scored_item_set_repeated`); titles are compared the same way. The result of
the full run is recorded in `STATUS.md`. Reusing a picture is allowed; reusing a question is not.

**Age differences.** PS: two or three choices, quantities to three, AB motifs, one event of a very short story,
positions with one familiar object. MS: three choices, quantities to six, AB/AAB motifs, ordering three or four story
events, composing four and five. GS: richer patterns (AAB/ABC, structure transfer), quantities to ten, inference of
a cause, the sequence consistent with an account, letters and initial sounds.

**What the screen does not claim.** Oral production (ARTIC, SYN.02, DISC.MS), movement and rhythm imitation
(SND.02, PAT.PS.02), feelings, boundaries and roles (EVAR.REL, C1.VIVRE) are `guided_practice`: the adult leads, the
child is never judged, and the parent summary says the application does not observe it. Sound items use voice
imitations only; recognising real sounds, pitch, loudness or tempo needs recorded assets (`media/sound-needs-*.tsv`)
and an owner sound-policy decision (`docs/v2-phase06/AUDIO-SOUND-CATEGORIES.md` § Requests).
