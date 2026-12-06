# October 2026 V2 package: curriculum map (PS, MS, GS)

Prepared 2026-12-06 by Claude Code under the owner's authorization of 2026-12-06 (local production of October 2026; no
publication). Status: **drafted plan**, technically checked by `tsx scripts/v2/month.ts october matrix`. Not
educator-reviewed. Slot plan: `COVERAGE.tsv` (one row per grade/date, the lesson title is copied exactly).

## Calendar (verified against `content/v2/foundations/drc-calendar-2026-27.csv`, `eligible_default`)

October 2026 has **22 eligible dates** (no statutory holiday in October; weekends excluded; no vacation day):
1, 2, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30 October → **66 grade/date
assignments**. The validator recomputes the dates from the canonical calendar (`calendar:eligible_october_dates`).
Batches = calendar weeks: B1 1–2 (2 dates), B2 5–9, B3 12–16, B4 19–23, B5 26–30 (5 dates each).
Lesson ids `LSN2-<G>-10NN` (NN = rank of the date among the 22).

## Objectives

Source: `content/v2/foundations/cycle1-objectives.json` (`months` roles). Only O and P objectives become on-screen
activities: O through scored kinds, P only through `guided_practice` (adult-led, never judged). Every October non-X
objective is assigned at least once (validator `matrix:october_objective_unassigned`): **PS 11, MS 13, GS 13**, of which
introductions PS 4, MS 6, GS 6 (matching `docs/v2-december/NEXT-MONTHS.md` work order O). Introductions get three or
four dates each so that a different independent exemplar follows the first exposure in the same month.

### PS

| Objective | Mode | Sep | **Oct** | Nov | Dec | October dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.VOC.PS.01 | O | introduce | **practice** | consolidate | revise | 01, 28 | identify familiar object and action words |
| LAN.VOC.PS.02 | O | introduce | **practice** | consolidate | revise | 12, 19, 30 | match colours, parts and categories in another depiction |
| LAN.SYN.PS.01 | O | introduce | **practice** | consolidate | revise | 09, 21, 28 | follow a simple spoken action with a familiar referent |
| LAN.SYN.PS.02 | P | introduce | **practice** | consolidate | revise | 20 | hear and imitate a short model clause |
| LAN.ARTIC.PS.01 | P | — | **introduce** | practice | consolidate | 12, 20, 26 | hear clear familiar words from a natural model |
| LAN.PHON.PS.01 | O | — | **introduce** | practice | consolidate | 06, 15, 26 | distinguish contrasting sounds from accessible recordings |
| MAT.CARD.PS.01 | O | introduce | **practice** | consolidate | revise | 02, 13, 22, 29 | establish one-to-one correspondence and enumerate collections to three, or four when ready |
| MAT.SHAPE.PS.01 | O | — | **introduce** | practice | consolidate | 07, 16, 23, 29 | match familiar silhouettes across colour or size changes |
| TEM.TIME.PS.01 | O | introduce | **practice** | consolidate | revise | 08, 21, 30 | place familiar moments of the day in order |
| VIV.BODY.PS.01 | O | — | **introduce** | practice | consolidate | 05, 14, 27 | identify familiar body parts or sensory situations |
| C1.VIVRE.PS.01 | P | introduce | **practice** | consolidate | revise | 09, 27 | rehearse beginning, stopping and requesting help |

Off-screen (X) October objectives, not authored as activities (adult observation only): LAN.VOC.PS.03, LAN.SYN.PS.03, LAN.ARTIC.PS.02, PHY.MOVE.PS.01, PHY.MOVE.PS.02, PHY.BAL.PS.01, PHY.BAL.PS.02, MAT.SHAPE.PS.02, C1.VIVRE.PS.02.

### MS

| Objective | Mode | Sep | **Oct** | Nov | Dec | October dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.VOC.MS.01 | O | introduce | **practice** | consolidate | revise | 01, 27 | choose an object or action from a themed oral description |
| LAN.VOC.MS.02 | O | introduce | **practice** | consolidate | revise | 13, 19 | distinguish familiar attributes, categories and related words |
| LAN.SYN.MS.01 | O | introduce | **practice** | consolidate | revise | 09, 27 | match a longer oral clause to the corresponding scene |
| LAN.SYN.MS.02 | P | introduce | **practice** | consolidate | revise | 09 | expand clauses using time, location or a connector |
| LAN.ARTIC.MS.01 | P | — | **introduce** | practice | consolidate | 13, 29 | compare close spoken forms in familiar words |
| LAN.PHON.MS.01 | O | — | **introduce** | practice | consolidate | 05, 20, 29 | hear, segment and count syllables of familiar words |
| MAT.CARD.MS.01 | O | introduce | **practice** | consolidate | revise | 02, 14, 23, 30 | determine and reconstruct cardinality to six across objects and layouts |
| MAT.ORD.MS.01 | O | — | **introduce** | practice | consolidate | 06, 16, 30 | identify rank up to six in an ordered row |
| MAT.ORD.MS.02 | O | — | **introduce** | practice | consolidate | 12, 16, 26 | find a position after a shift of one or two and complete an early number strip |
| MAT.SHAPE.MS.01 | O | — | **introduce** | practice | consolidate | 07, 21, 28 | sort plane forms across orientation and distinguish represented solids |
| MAT.SHAPE.MS.02 | O | — | **introduce** | practice | consolidate | 15, 28 | assemble a simple represented configuration |
| TEM.TIME.MS.01 | O | introduce | **practice** | consolidate | revise | 08, 22 | order several events and recognize day/week anchors |
| C1.VIVRE.MS.01 | P | introduce | **practice** | consolidate | revise | 22 | rehearse a turn or shared rule with fictional examples |

Off-screen (X) October objectives, not authored as activities (adult observation only): LAN.VOC.MS.03, LAN.SYN.MS.03, LAN.ARTIC.MS.02, PHY.MOVE.MS.01, PHY.MOVE.MS.02, PHY.BAL.MS.01, PHY.BAL.MS.02, MAT.SHAPE.MS.03, C1.VIVRE.MS.02.

### GS

| Objective | Mode | Sep | **Oct** | Nov | Dec | October dates | Statement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LAN.VOC.GS.01 | O | introduce | **practice** | consolidate | revise | 01, 28 | match precise verbs, attributes and category relations |
| LAN.VOC.GS.02 | O | introduce | **practice** | consolidate | revise | 16, 21 | resolve a word or expression in a short context |
| LAN.SYN.GS.01 | O | introduce | **practice** | consolidate | revise | 09, 28 | distinguish changes in meaning due to connectors, pronouns or order |
| LAN.SYN.GS.02 | P | introduce | **practice** | consolidate | revise | 09 | model relative and causal connections |
| LAN.ARTIC.GS.01 | P | — | **introduce** | practice | consolidate | 16, 22 | hear target contrasts in short connected speech |
| LAN.PHON.GS.01 | O | — | **introduce** | practice | consolidate | 05, 12, 22, 30 | locate or distinguish a target phoneme in familiar words |
| LAN.LET.GS.01 | O | — | **introduce** | practice | consolidate | 06, 15, 26, 30 | recognize a named letter across capital, print and cursive variants |
| MAT.CARD.GS.01 | O | introduce | **practice** | consolidate | revise | 02, 23 | enumerate, make and compare collections to ten or beyond where ready |
| MAT.ORD.GS.01 | O | — | **introduce** | practice | consolidate | 07, 20, 27 | locate a rank from a stated reference and direction |
| MAT.ORD.GS.02 | O | — | **introduce** | practice | consolidate | 13, 20 | represent moves and missing values on a number strip |
| TEM.TIME.GS.01 | O | introduce | **practice** | consolidate | revise | 14, 29 | compare sequences, dates and representations of day or week |
| TEM.SPACE.GS.01 | O | — | **introduce** | practice | consolidate | 08, 19, 27 | interpret a plan, route or alternate viewpoint from appropriate reference cues |
| C1.VIVRE.GS.01 | P | introduce | **practice** | consolidate | revise | 29 | model respectful choices and explain a classroom rule |

Off-screen (X) October objectives, not authored as activities (adult observation only): LAN.VOC.GS.03, LAN.SYN.GS.03, LAN.ARTIC.GS.02, PHY.MOVE.GS.01, PHY.MOVE.GS.02, PHY.BAL.GS.01, PHY.BAL.GS.02, MAT.ORD.GS.03, C1.VIVRE.GS.02.

Known limit: LAN.LET.GS.01 mentions cursive variants. October uses capital and lower-case **print** only (local
typographic cards); cursive cards need a licensed school-cursive font and an educator decision (open, see STATUS).

## Progression rationale

**What September did (66 lessons, `content/v2/september/`).** One objective per lesson, homogeneous mechanics:
vocabulary of objects, actions, colours and categories (PS/MS/GS VOC), one-step and longer clauses, connectors and
pronouns (SYN), one-to-one correspondence to 3 / cardinality to 6 / collections to 10 (CARD), daily routines and day/week
anchors (TIME), turn-taking and asking for help (C1.VIVRE, guided).

**What October does.**
- *Practice* every September introduction with new exemplars and new distractors (validator refuses a lesson title or
  a scored item set already used in September or December): VOC, SYN, CARD, TIME, C1.VIVRE.
- *Introduce* the October families from the annual plan (`TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md`, Oct rows):
  - PS: clear familiar words heard from a model (ARTIC, guided), contrasting spoken words (PHON, whole words only),
    matching silhouettes across colour and size (SHAPE), face and body parts and body states (BODY).
  - MS: close spoken forms (ARTIC, guided), oral syllables 1 → 2 → 3 (PHON), rank in a row up to six and moves of one
    or two on a short strip (ORD), flat shapes across orientation and represented solids, simple configurations (SHAPE).
  - GS: rhymes, initial sounds and syllable manipulation (PHON), named letters in two print scripts (LET), rank from a
    reference and direction, number strips with missing values and moves (ORD), plan, route and viewpoint (SPACE),
    target contrasts in connected speech (ARTIC, guided).
- Lessons now mix 1–2 objectives and 1–2 mechanics (December's model), so a practised objective is revisited inside
  lessons whose focus is new.

**What it prepares (November, December).**
- November *practises* every October introduction (PS PHON/SHAPE/BODY/ARTIC, MS PHON/ORD/SHAPE/ARTIC, GS
  PHON/LET/ORD/SPACE/ARTIC) and *consolidates* the September families; it introduces STORY, PAT (PS), TEM.SPACE (PS),
  ART.SND, EVAR.REL, MAT.CARD.MS.02 / GS.02–03. October gives the prerequisites: rank and strips (→ successor, number
  strip moves), syllables and initial sounds (→ December [s], « ch », « m » work and letters A O M L S R), silhouettes
  and flat shapes (→ December shapes, configurations and patterns), body parts (→ November senses).
- December *consolidates* the October introductions. October does **not** duplicate December items: different letters
  (October I, T, E, F, H; December A, O, M, L, S, R), different initial sounds (October [p], [m] via model words and
  rhymes; December [s]), different configurations (tree, cart, boat vs December house) and different strips.

## Sound and phoneme rule (owner rule 2026-12-06)

Audio is local French TTS. Each clip is classified in `media/audio-inventory.tsv`: `instruction`, `letter_name`,
`syllable`, `phoneme`, `onomatopoeia`, `environmental`. October authors PHON items with **whole spoken words** (rhymes,
« commence comme « poule » », syllables of words): TTS renders words, not isolated phonemes. Where the target is an
isolated phoneme or a real environmental or animal sound, the spoken name is **not** substituted: the need is recorded as
`needs_sound_asset` with a precise specification (see `media/needs-sound-asset.tsv`). No October lesson asks a child to
recognise a real environmental sound (ART.SND starts in November).
