# Annual Progression 2026-2027 (PS and GS)

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** The machine-readable plan is `COVERAGE_MATRIX_2026_2027.csv` (426 rows) linked to `competencies.json`. This document explains the design and summarises the plan. Rows contain objective tags and brief planning intentions only; they are **not** lesson scripts. All counts and dates in §10-§11 are generated from the final matrix and `QA_EVIDENCE_PHASE1.json` (Claude-authored self-validation).

## 1. What this plan is - and is not

- A **supplementary home adaptation** of the official French cycle-1 programme for one PS child and one GS child, delivered by a parent in about 45 minutes of flexible engagement per child on eligible weekdays.
- It is **not** a promise to deliver all French school teaching hours, the daily 30-45 minutes of school physical education, class-group projects, outings or official assessment. It supports and reinforces school; it does not replace it.
- Every target objective row is introduced, revisited, deepened and observed several times across the year (spiral), as the source requires re-investment over time (`SRC-CUR-2026` PDF p.6 / printed p.5).
- **Source coverage is not attainment.** A few official objectives need an authentic setting Teka cannot provide (the aquatic objective, meeting artists, class-group elements marked `SR-COLL`). They are traced and scheduled as **preparatory, context-limited home observations**; those observations are never counted as attainment of the official objective (`DAILY_LESSON_SPECIFICATION.md` §6).

## 2. Calendar

| Month | 2026-09 | 10 | 11 | 12 | 2027-01 | 02 | 03 | 04 | 05 | 06 | 07 | Total |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Eligible dates per level | 22 | 22 | 21 | 22 | 19 | 20 | 23 | 21 | 20 | 21 | 2 | **213** |

Excluded weekday holidays: 2026-12-25, 2027-01-01, 2027-01-04, 2027-04-06, 2027-05-17, 2027-06-30. Teka continues on the 24 eligible weekdays inside ordinary RDC school breaks. Full date list with reasons: `calendar_2026_2027.csv`. Dates are interpreted in the `Africa/Kinshasa` calendar timezone; this is a date convention only and says nothing about where the family lives.

## 3. Teka pacing windows and introduction stages

The five windows below are **Teka planning proposals** for pacing corpora and the spiral. They are not official RDC school reporting periods, terms or holiday periods; the official school calendar remains the ministry's (`SOURCES.md`). Their boundaries were placed at ordinary school breaks only so that the two (PS) / three (GS) corpora per window roughly follow the children's school rhythm.

| Teka window | Dates | Eligible dates | `annual_stage` label | Corpora (PS / GS) |
|---|---|---|---|---|
| P1 | 2026-09-01 - 2026-11-04 | 47 | P1 Foundations | 2 / 3 |
| P2 | 2026-11-05 - 2026-12-22 | 34 | P2 Building | 2 / 3 |
| P3 | 2026-12-23 - 2027-02-17 | 38 | P3 Expanding | 2 / 3 |
| P4 | 2027-02-18 - 2027-04-03 | 32 | P4 Consolidating | 2 / 3 |
| P5 | 2027-04-04 - 2027-07-02 | 62 | P5 Integrating and year review | 2 / 3 |

Each target has an introduction stage: 1 = Sep-Oct, 2 = Nov-Dec, 3 = Jan-Feb, 4 = Mar-mid Apr. A target is never introduced before any same-level prerequisite. The record data now states every stage explicitly in a chronologically consistent way (for example `TK-PS-TSP-CHR-01` is stage 2 because its prerequisite `TK-PS-LNG-SYN-02` is stage 2); the scheduler's automatic stage lift is retained only as a guard, and the generated section reports whether it was needed.

## 4. Spiral cycle per target

| Level | Cycle (typical offsets in eligible dates after introduction) |
|---|---|
| PS | introduce -> revisit (~+8) -> observe (~+22) -> deepen (~+45) -> revisit (~+58) -> observe (~+70) -> late-year spiral revisit when the day has spare capacity |
| GS | introduce -> revisit (~+7) -> observe (~+20) -> deepen (~+42) -> [language targets: revisit ~+54] -> observe (~+64) -> late-year spiral revisit; late introductions use a compressed but complete cycle |

Hard rules checked by the Claude-authored self-validator `validate.py` (Codex's separate independent review: `CODEX_INDEPENDENT_REVIEW.json`, 35/35 named check categories): at least one focus, one revisit and two observations per target; consecutive **planned formal checkpoints** of the same target at least 7 calendar days apart; the two observations at least 7 days apart and after the first revisit; prerequisites introduced on an earlier date; GS readiness bridges checked before the first dependent focus. The 7-day spacing concerns dated matrix checkpoints only; it does not forbid daily reuse of vocabulary, immediate modelling, review or short repetitions inside a session. Parents may also record a **spontaneous observation at any time**, with its actual date (including the same or the next day after a focus or another observation); no rule blocks an earlier real observation or the recording of a child's completion.

## 5. Daily composition rules

| Weekday | Focus domains allowed (language always) |
|---|---|
| Monday | French language, mathematics, arts |
| Tuesday | French language, physical, time and space, EVAR |
| Wednesday | French language, mathematics, living world |
| Thursday | French language, arts, physical, EVAR |
| Friday | French language, mathematics, time and space, living world |

- At most **3 focus, 3 revisit and 2 observe** tags per date; focus never mixes more than two non-language domains (coherence).
- **French oral language every eligible date** (as a focus, revisit, observation or readiness check), plus the daily French routine (greeting, comptine, story) in every lesson.
- **Mathematics on at least 3 dates in every week with 4-5 eligible dates** (2 in shorter weeks).
- PS main events are planned with at most 5 tags per date; a sixth tag is used only for the routine French or maths revisit. GS uses up to the 3/3/2 ceiling.
- Tags are **integrated competency tags, not separate activities**: a session keeps 3-4 main activities inside the nominal 45 minutes, with at most 1-2 observation priorities (`DAILY_LESSON_SPECIFICATION.md` §1).
- The weekday template is a preference; the scheduler may deviate when needed to respect prerequisites and spacing.

## 6. Vocabulary corpora and themes (Teka proposals)

| Window | PS corpora (2) | GS corpora (3) |
|---|---|---|
| P1 | Bonjour ! La maison et la famille · Mon corps et mes vêtements | La rentrée : l'école et le matériel · La maison, la famille et le quartier · Le corps, les vêtements et la santé |
| P2 | Les repas et la cuisine · Les jouets et les jeux qui bougent | Les émotions et les sentiments des personnages · La cuisine, les aliments et les recettes · Les jeux et les sports |
| P3 | Les animaux de la maison et de la ferme · Le temps qu'il fait et les saisons d'ici | Les animaux et leurs milieux · Le temps, les saisons et le calendrier · Les contes : loups, ogres, sorcières et fées |
| P4 | Dehors : le jardin, les plantes, la cour · Les transports et la rue | Les plantes et le jardin · La ville, le quartier et les métiers · Les mots qui se ressemblent (proximité phonique) |
| P5 | Les émotions et les copains · Les histoires et leurs personnages | Les transports, les voyages et la carte du monde · Les matières et les objets · Vers le CP : les mots de l'école élémentaire |

Each date's `planning_note` names its corpus. The official from-5 networks (feelings of fictional characters, phonic proximity, words for CP) are covered by GS corpora P2-1, P3-3, P4-3 and P5-3. **Seasons and weather follow what the family actually observes where it lives** ("en fonction du contexte local", as the source allows). The family's city and climate are not known to this blueprint and are not inferred from the calendar timezone; monthly authors write weather and season activities as "observe today's weather and changes over weeks" rather than assuming a particular rainy/dry or four-season pattern.

## 7. Repertoires and official minima

| Requirement | PS plan | GS plan |
|---|---|---|
| Rhymes and songs | At least 5 by year end (`TK-PS-ART-VOX-03`); daily rhyme ritual | At least 10 (`TK-GS-ART-VOX-03`); one short text memorised per week, gently, as in school practice |
| Heritage musical works | Listening to music in movement | At least 3 known by year end, one per window introduced (`TK-GS-ART-ECO-03`) |
| Stories | Daily read-aloud or told story | Daily read-aloud with comprehension talk; full retelling by year end (`TK-GS-LNG-CMP-04`) |
| Dictation to the adult | Captions of drawings | Weekly short dictation (`TK-GS-LNG-ORE-03`) |
| Counting rhyme | 1-6 | to 30; backwards from 10; by twos to 20 |
| Letter names (GS) | - | All 26 letters named in French by year end (`TK-GS-LNG-LNM-01`); "most letters" is only an interim developing cue |

## 8. EVAR

EVAR is a separate programme scheduled with integrated moments throughout the year and **three marked EVAR specific sessions per level** (the official minimum of three specific sessions per school year). As each band page of the source requires (« Les trois séances spécifiques doivent aborder l'ensemble des objectifs d'apprentissage et des notions et compétences associées », EVAR PDF pp.10, 12, 14), the three sessions of a level **together carry a formal tag for every EVAR notion of its band**: PS 7/7 and GS 9/9, across all three axes. The specific sessions cumulatively revisit or deepen every notion (each notion is first introduced on an earlier or a session date, never newly introduced by the correction); the everyday integrated EVAR moments on other dates continue unchanged. A session's EVAR tags are integrated into its 3-4 main activities within the usual time budget, not run as separate drills. The generated crosswalk in §11 lists every notion id per session; it is a planning crosswalk, not a dated lesson. Rules: `SR-EVAR` and `DAILY_LESSON_SPECIFICATION.md` §7.

## 9. GS readiness bridges

150 inherited from-4 objectives are checked as warm-up readiness checks (`review_ids`, never `focus_ids`) before the GS targets that depend on them. The first two GS dates (2026-09-01 and 2026-09-02) are readiness-and-routine sessions with no new focus, so that every bridge is checked strictly before its first dependent introduction. A "not yet seen" readiness check does not exclude the child; it leads to the easier bridge-level variant or to deferral of the dependent objective.

## 10. Load and quality metrics

Generated in §11 from `QA_EVIDENCE_PHASE1.json` (Claude-authored self-validation; Codex's independent review is recorded separately in `CODEX_INDEPENDENT_REVIEW.json`). GS days are fuller than PS days because GS has 173 targets plus readiness checks. Monthly authoring integrates several tags into one activity (e.g. a counting game that also revisits number words); if a lesson cannot integrate a date's tags realistically, the reviewer moves a revisit to a nearby date through a matrix revision rather than overloading the child.

## 11. Generated tables

<!-- GENERATED:PROGRESSION -->

### Load and quality metrics (generated from QA_EVIDENCE_PHASE1.json - Claude-authored self-validation)

| Metric | PS | GS |
|---|---|---|
| Target objectives scheduled | 123 | 173 |
| Average tags per date: total (focus / revisit incl. GS readiness checks / observe) | 4.27 (1.16 / 1.94 / 1.16) | 5.64 (1.69 / 2.3 / 1.65) |
| Maximum integrated tags on a date (number of dates at that maximum) | 6 (25) | 8 (14) |
| Dates with no focus at all (consolidation days) | 56 | 46 |
| Touchpoints per target (min / average) | 6 / 7.39 | 5 / 6.05 |
| Minimum observations / revisits per target | 2 / 2 | 2 / 1 |
| Minimum spacing between planned formal checkpoints | 7 days | 7 days |
| Span from first to last touchpoint (min / average) | 88 / 189.5 days | 89 / 177.0 days |
| Minimum distinct months per target | 3 | 3 |

Tags are integrated competency tags, not separate activities (3-4 main activities per session; see `DAILY_LESSON_SPECIFICATION.md` section 1).

Documented exceptions to soft targets (hard rules still met):

- `span_lt_90_days`: 2 - `TK-PS-TSP-CHR-05`, `TK-GS-LNG-GES-02`

### EVAR specific sessions (generated)

| Level | Session 1 | Session 2 | Session 3 |
|---|---|---|---|
| PS | 2026-11-12 | 2027-01-28 | 2027-05-05 |
| GS | 2026-11-26 | 2027-02-18 | 2027-05-14 |

### EVAR specific session coverage crosswalk (generated)

EVAR PDF pp.10, 12 and 14 require the three specific sessions of each age band to address, together, **all** the objectives and associated notions/competencies of that band. This planning crosswalk lists every EVAR notion id tagged on each session date. It is not a dated lesson: activities, materials and dialogues are written only in the owner-approved monthly packages, where the tags of a session are integrated into 3-4 activities within the existing time budget. The specific sessions cumulatively revisit every notion; everyday integrated EVAR moments on other dates continue unchanged. `*` = touchpoint added by the Codex-directed all-notions correction (deepening or revisit of an already introduced notion, never a new introduction).

| Level | Session | Date | EVAR notion ids tagged (role) |
|---|---|---|---|
| PS | 1/3 | 2026-11-12 | `TK-PS-EVR-CRP-03` (deepening); `TK-PS-EVR-CRP-01`* (revisit) |
| PS | 2/3 | 2027-01-28 | `TK-PS-EVR-CRP-02` (introduction); `TK-PS-EVR-SOC-01` (deepening) |
| PS | 3/3 | 2027-05-05 | `TK-PS-EVR-REL-02`* (deepening); `TK-PS-EVR-CRP-04` (revisit); `TK-PS-EVR-REL-01` (revisit) |
| PS | **union** | | **7/7 band notions**; missing: none; notions tagged on more than one session: 0 (no repetition substitutes for a missing notion) |
| GS | 1/3 | 2026-11-26 | `TK-GS-EVR-REL-03` (revisit); `TK-GS-EVR-SOC-02` (observe) |
| GS | 2/3 | 2027-02-18 | `TK-GS-EVR-CRP-03`* (revisit); `TK-GS-EVR-CRP-02` (observe); `TK-GS-EVR-REL-02` (observe) |
| GS | 3/3 | 2027-05-14 | `TK-GS-EVR-REL-01`* (deepening); `TK-GS-EVR-SOC-01`* (deepening); `TK-GS-EVR-SOC-03`* (deepening); `TK-GS-EVR-CRP-01` (revisit) |
| GS | **union** | | **9/9 band notions**; missing: none; notions tagged on more than one session: 0 (no repetition substitutes for a missing notion) |

### Scheduler stage guard (generated)

Automatic stage lifts applied by the scheduler: none - every record stage is already chronologically consistent with its same-level prerequisites.

### PS: introductions (first focus) per month and domain

| Month | LNG | MTH | PHY | ART | TSP | VIV | EVR | Total |
|---|---|---|---|---|---|---|---|---|
| 2026-09 | 10 | 6 | 4 | 3 | 3 | 2 | 1 | 29 |
| 2026-10 | 0 | 0 | 1 | 5 | 6 | 1 | 1 | 14 |
| 2026-11 | 6 | 2 | 3 | 3 | 2 | 4 | 2 | 22 |
| 2026-12 | 4 | 2 | 2 | 5 | 4 | 3 | 1 | 21 |
| 2027-01 | 3 | 1 | 2 | 4 | 4 | 0 | 1 | 15 |
| 2027-02 | 2 | 3 | 0 | 3 | 1 | 3 | 1 | 13 |
| 2027-03 | 2 | 3 | 0 | 1 | 1 | 1 | 0 | 8 |
| 2027-04 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 1 |
| 2027-05 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2027-06 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2027-07 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

### PS: monthly tag counts (all scheduled touchpoints)

| Month | Dates | Focus | Revisit | Observe | Readiness checks | Avg tags/date |
|---|---|---|---|---|---|---|
| 2026-09 | 22 | 29 | 30 | 0 | 0 | 2.68 |
| 2026-10 | 22 | 17 | 28 | 29 | 0 | 3.36 |
| 2026-11 | 21 | 47 | 40 | 14 | 0 | 4.81 |
| 2026-12 | 22 | 36 | 51 | 34 | 0 | 5.5 |
| 2027-01 | 19 | 33 | 36 | 30 | 0 | 5.21 |
| 2027-02 | 20 | 34 | 40 | 30 | 0 | 5.2 |
| 2027-03 | 23 | 26 | 43 | 45 | 0 | 4.96 |
| 2027-04 | 21 | 15 | 23 | 40 | 0 | 3.71 |
| 2027-05 | 20 | 11 | 53 | 13 | 0 | 3.85 |
| 2027-06 | 21 | 0 | 63 | 12 | 0 | 3.57 |
| 2027-07 | 2 | 0 | 6 | 1 | 0 | 3.5 |

### PS: introductions by month (ids)

- **2026-09** (29): `TK-PS-LNG-VOC-01` Word corpora (2 per period); `TK-PS-LNG-SYN-01` Pronouns il/elle, later je; `TK-PS-MTH-QTY-05` Compare quantities; `TK-PS-LNG-DIS-01` Initiate verbal contact; `TK-PS-MTH-QTY-09` Counting rhyme 1 to 6; `TK-PS-PHY-DEP-01` Handle and throw objects variously; `TK-PS-LNG-DIS-04` Join a memorised rhyme; `TK-PS-MTH-FRM-01` Recognise, sort, classify by shape; `TK-PS-LNG-PHE-01` Listen and identify sounds; `TK-PS-ART-DES-01` Draw to develop motor skill; `TK-PS-LNG-CMP-01` Name and find a story character; `TK-PS-MTH-MOT-02` Reproduce a repeating pattern identically; `TK-PS-TSP-TRP-01` First time markers; `TK-PS-LNG-GES-01` Gross/fine motor and graphic play; `TK-PS-MTH-QTY-03` Count a collection up to 3 (maybe 4); `TK-PS-VIV-COR-01` Name and represent some body parts; `TK-PS-LNG-DIS-02` Say what I am doing; `TK-PS-EVR-CRP-03` EVAR: develop self-knowledge; `TK-PS-LNG-PHM-02` Short rhymes with close sounds; `TK-PS-MTH-QTY-04` Make a collection of a given size (to 3/4); `TK-PS-LNG-CMP-02` Understand everyday-routine stories; `TK-PS-PHY-DEP-02` Run in varied, coordinated ways; `TK-PS-VIV-COR-03` Follow simple hygiene rules; `TK-PS-ART-VOL-01` Explore tools and their effects; `TK-PS-TSP-DUR-01` Wait before getting what one wants; `TK-PS-PHY-EQU-01` New balances through varied movement; `TK-PS-ART-VOX-01` Go beyond everyday use of voice; `TK-PS-TSP-DUR-02` Spot the start and end of an activity; `TK-PS-PHY-EXP-01` Movement as a means of expression
- **2026-10** (14): `TK-PS-ART-INS-01` Explore sounds of body, objects, instruments; `TK-PS-TSP-EXS-01` Simple constructions with pieces; `TK-PS-PHY-COO-03` Enjoy playing respectfully by rules; `TK-PS-TSP-EXS-03` Handle bulky objects; `TK-PS-TSP-EXS-07` First spatial markers (words); `TK-PS-ART-IMG-01` Look attentively and identify visual elements; `TK-PS-TSP-TRP-02` Main moments of the day; `TK-PS-EVR-CRP-01` EVAR: name body parts; `TK-PS-VIV-OBJ-03` Use objects, know name and function; `TK-PS-ART-VOX-03` Say or sing at least five rhymes; `TK-PS-TSP-EXS-04` Orient a book or written support; `TK-PS-ART-ECO-01` Translate music into movement; `TK-PS-ART-ECO-02` Develop a listening posture; `TK-PS-TSP-CHR-02` Order lived ritual moments
- **2026-11** (22): `TK-PS-LNG-PRN-01` Articulate t/k, f/s, m/n; `TK-PS-MTH-GRD-01` Find an object of the same length; `TK-PS-LNG-SUP-01` Functional writing tools at home; `TK-PS-VIV-ANI-03` Care for animals and plants; `TK-PS-VIV-MAT-02` Effects of moving air; `TK-PS-LNG-VOC-02` Sort words into categories; `TK-PS-MTH-FRM-02` Shape is invariant when moved; `TK-PS-PHY-DEP-03` Jump over an obstacle without run-up; `TK-PS-TSP-TRP-03` Some time markers (words); `TK-PS-VIV-ANI-01` Name general features of plants and animals; `TK-PS-ART-DES-02` Draw with intent to represent; `TK-PS-EVR-REL-01` EVAR: assert oneself by consent and refusal; `TK-PS-LNG-PHM-01` Beat syllables of words; `TK-PS-PHY-DEP-04` Find landmarks in a known space; `TK-PS-TSP-EXS-05` Walk a simple route; `TK-PS-ART-GRA-01` Explore gestures and link them to traces; `TK-PS-EVR-SOC-01` EVAR: activities and jobs are for girls and boys; `TK-PS-VIV-COR-02` Discover the senses; `TK-PS-LNG-DIV-01` Same song in French and another language; `TK-PS-PHY-EQU-02` Balance in unusual, safe environments; `TK-PS-LNG-GES-02` Eyes guide the trace; `TK-PS-ART-VOL-02` Use media and observe effects
- **2026-12** (21): `TK-PS-PHY-EXP-02` Dare to express with the body; `TK-PS-PHY-COO-01` Take a role in simple games; `TK-PS-ART-VOL-03` Experiment with material resistance; `TK-PS-LNG-GES-03` Spatial cues on the drawing surface; `TK-PS-ART-VOX-02` Sing so others understand; `TK-PS-ART-INS-02` Discover expressive possibilities of sound; `TK-PS-MTH-QTY-02` One more -> next number; `TK-PS-ART-GRA-02` Spot graphic patterns around me; `TK-PS-LNG-SYN-02` Tense system: present -> 3 tenses; `TK-PS-TSP-EXS-02` Orient an object or shape; `TK-PS-EVR-REL-02` EVAR: respect another's refusal; `TK-PS-VIV-OBJ-01` Compare everyday materials by the senses; `TK-PS-LNG-ORE-01` Writing encodes speech; `TK-PS-TSP-REP-01` Reproduce a simple route; `TK-PS-ART-PRA-02` Discover simple roles; `TK-PS-TSP-ENV-01` Explore places and their features; `TK-PS-VIV-OBJ-04` Build or make freely or step by step; `TK-PS-LNG-DIS-03` Say what I did / will do; `TK-PS-MTH-QTY-01` Quantity is independent of objects/layout; `TK-PS-TSP-CHR-01` Order day moments; tenses begin; `TK-PS-VIV-MAT-01` Explore solids and liquids
- **2027-01** (15): `TK-PS-LNG-PRE-01` Mimic adult writing posture; `TK-PS-TSP-CHR-04` Project oneself into a chosen action; `TK-PS-LNG-PHE-02` Spot a word in a sentence; `TK-PS-PHY-EXP-03` Observe to produce and reproduce movements; `TK-PS-MTH-MOT-01` Memorise a very simple repeating pattern; `TK-PS-TSP-CHR-03` Retell daily events in a simple story; `TK-PS-ART-INS-03` Observe and comment on others' sound making; `TK-PS-TSP-EXS-06` Sensory effects of near and far; `TK-PS-ART-PRA-01` Discover ways to express emotions with the body; `TK-PS-LNG-SYN-03` Connectors et / et puis; `TK-PS-ART-SPE-01` Discover suitable works; `TK-PS-ART-VOL-04` Make a 3D production; `TK-PS-PHY-COO-02` Explore individual and group motor games; `TK-PS-EVR-CRP-02` EVAR: what intimacy is; `TK-PS-TSP-DUR-03` Words referring to duration
- **2027-02** (13): `TK-PS-ART-IMG-02` Discover parts of an illustration; `TK-PS-LNG-SUP-02` Recognise known writings; `TK-PS-MTH-PRB-01` Whole or part in part-whole problems; `TK-PS-ART-GRA-03` Discover graphic expression in artworks; `TK-PS-TSP-TRP-04` Seasons from observable facts (local); `TK-PS-EVR-CRP-04` EVAR: spaces of intimacy; `TK-PS-VIV-OBJ-02` Transform materials by hand or tool; `TK-PS-VIV-MAT-03` Make and observe mixtures; `TK-PS-ART-PRA-03` Discover play in a group staging; `TK-PS-VIV-MAT-04` Melting and freezing of water; `TK-PS-LNG-ORE-02` Use a known written support; `TK-PS-MTH-QTY-06` Compose/decompose 2, 3 (maybe 4); `TK-PS-MTH-QTY-07` Manipulate and say compositions
- **2027-03** (8): `TK-PS-MTH-GRD-02` Compare objects by length; `TK-PS-MTH-FRM-03` Reproduce assemblies (max 4 pieces); `TK-PS-ART-SPE-02` Discover the stage space; `TK-PS-VIV-ANI-02` Male/female, young/adult of animals; `TK-PS-LNG-LNM-01` Letters of own first name (capitals); `TK-PS-TSP-REP-02` Represent a movement in various ways; `TK-PS-LNG-PRE-02` Intentional letter-like signs; `TK-PS-MTH-QTY-08` Quantity, number name, numeral (<=3/4)
- **2027-04** (1): `TK-PS-TSP-CHR-05` Begin to plan two activities

### GS: introductions (first focus) per month and domain

| Month | LNG | MTH | PHY | ART | TSP | VIV | EVR | Total |
|---|---|---|---|---|---|---|---|---|
| 2026-09 | 10 | 6 | 4 | 3 | 3 | 4 | 1 | 31 |
| 2026-10 | 3 | 3 | 0 | 4 | 3 | 1 | 1 | 15 |
| 2026-11 | 3 | 6 | 4 | 5 | 2 | 3 | 2 | 25 |
| 2026-12 | 10 | 4 | 1 | 3 | 6 | 0 | 2 | 26 |
| 2027-01 | 5 | 7 | 4 | 6 | 4 | 5 | 3 | 34 |
| 2027-02 | 10 | 5 | 2 | 3 | 9 | 5 | 0 | 34 |
| 2027-03 | 0 | 4 | 0 | 2 | 2 | 0 | 0 | 8 |
| 2027-04 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2027-05 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2027-06 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2027-07 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

### GS: monthly tag counts (all scheduled touchpoints)

| Month | Dates | Focus | Revisit | Observe | Readiness checks | Avg tags/date |
|---|---|---|---|---|---|---|
| 2026-09 | 22 | 36 | 22 | 3 | 43 | 4.73 |
| 2026-10 | 22 | 19 | 23 | 35 | 19 | 4.36 |
| 2026-11 | 21 | 55 | 28 | 30 | 30 | 6.81 |
| 2026-12 | 22 | 55 | 36 | 44 | 19 | 7.0 |
| 2027-01 | 19 | 50 | 28 | 29 | 29 | 7.16 |
| 2027-02 | 20 | 53 | 41 | 37 | 10 | 7.05 |
| 2027-03 | 23 | 49 | 30 | 46 | 4 | 5.61 |
| 2027-04 | 21 | 34 | 14 | 42 | 0 | 4.29 |
| 2027-05 | 20 | 9 | 44 | 40 | 0 | 4.65 |
| 2027-06 | 21 | 0 | 63 | 42 | 0 | 5.0 |
| 2027-07 | 2 | 0 | 6 | 4 | 0 | 5.0 |

### GS: introductions by month (ids)

- **2026-09** (31): `TK-GS-LNG-VOC-01` Word corpora (3 per period); `TK-GS-LNG-SYN-01` Pronouns nous / vous; `TK-GS-MTH-QTY-01` Quantity independent of objects/layout (to 10+); `TK-GS-LNG-DIS-01` Describe someone else's action; `TK-GS-MTH-QTY-02` One more / one less -> next / previous number; `TK-GS-LNG-DIS-03` Converse and reformulate when not understood; `TK-GS-MTH-QTY-03` Enumeration strategies (each once); `TK-GS-PHY-DEP-01` Throw far and accurately; `TK-GS-LNG-PHE-01` Use the sound possibilities of the voice; `TK-GS-VIV-ANI-01` Specific morphological features of a species; `TK-GS-LNG-PHM-01` Syllable operations; `TK-GS-MTH-QTY-10` Quantity, number name, numeral (to 10+); `TK-GS-ART-DES-01` Draw from a model; `TK-GS-LNG-LNM-01` Names of all alphabet letters; `TK-GS-MTH-QTY-12` Counting rhyme to 30, from any number, back from 10, by twos; `TK-GS-TSP-TRP-01` Place an event in the week; `TK-GS-LNG-DIV-01` Games in another language; `TK-GS-LNG-CMP-01` Archetypal characters; `TK-GS-MTH-RNG-01` Rank of an object (to 10); `TK-GS-EVR-CRP-01` EVAR: identify own and others' emotions and feelings; `TK-GS-LNG-GES-01` Pencil grip and four joints; `TK-GS-PHY-DEP-02` Run for longer without stopping; `TK-GS-TSP-CHR-01` Order steps of a process or event; `TK-GS-ART-GRA-01` Transform motifs and observe effects; `TK-GS-PHY-EQU-01` Balances combining actions; `TK-GS-VIV-ANI-02` Life stages of an animal or plant; `TK-GS-ART-VOX-01` Vocal inventiveness; `TK-GS-TSP-DUR-01` Use adult cues to organise activity in a time limit; `TK-GS-VIV-COR-01` Joints and limb segments; `TK-GS-PHY-EQU-03` Respect safety rules for self and others; `TK-GS-VIV-OBJ-06` Identify and prevent risks of objects
- **2026-10** (15): `TK-GS-ART-VOX-03` Say or sing at least ten rhymes/songs; `TK-GS-TSP-EXS-01` Complex assemblies; `TK-GS-ART-INS-01` Link between sound and gesture; `TK-GS-TSP-ENV-01` Nearby spaces and their uses; `TK-GS-VIV-MAT-04` Act autonomously for the environment; `TK-GS-ART-ECO-01` Translate music into drawing; `TK-GS-MTH-FRM-02` Sort/classify plane shapes regardless of colour, size, orientation; `TK-GS-LNG-ORE-03` Follow the text while the adult re-reads; `TK-GS-LNG-PHM-02` Rhymes and assonances; `TK-GS-MTH-QTY-04` Count a collection up to 10+; `TK-GS-ART-PRA-02` Explore simple roles (incl. archetypes); `TK-GS-TSP-TRP-03` Say the date; `TK-GS-LNG-ORE-01` Segment speech: words, syllables, some phonemes; `TK-GS-EVR-SOC-02` EVAR: respect and effects of words and actions; `TK-GS-MTH-QTY-05` Make a collection of a given size up to 10+
- **2026-11** (25): `TK-GS-MTH-QTY-06` Compare quantities (incl. numerals); `TK-GS-LNG-PRN-01` Pronounce ch/s, ch/j, ch/z; `TK-GS-MTH-FRM-01` Describe simple solids; `TK-GS-PHY-EXP-01` Enrich dance with new coordinations (incl. circus); `TK-GS-VIV-OBJ-01` Match a technical solution to a function; `TK-GS-ART-VOL-01` Compose by choosing and combining materials; `TK-GS-TSP-EXS-05` Use a page respecting writing norms; `TK-GS-EVR-REL-01` EVAR: types of feelings (friendship, love); `TK-GS-LNG-SUP-01` Types of writing and their purposes; `TK-GS-PHY-COO-01` Build strategies to win a game; `TK-GS-MTH-GRD-01` Compare lengths indirectly; `TK-GS-ART-IMG-01` Differentiate image types; `TK-GS-TSP-EXS-07` Enrich spatial vocabulary (far, complex); `TK-GS-EVR-REL-03` EVAR: develop positive social links; `TK-GS-MTH-GRD-04` Order masses of three objects; `TK-GS-VIV-MAT-02` Perceive the presence of air; `TK-GS-PHY-COO-02` Play attacker, defender and referee; `TK-GS-ART-ECO-02` Listen to a heritage work for significant elements; `TK-GS-ART-SPE-01` Explore the stage space; `TK-GS-LNG-VOC-02` Organise words: categories, hypernyms, derivations; `TK-GS-MTH-MOT-01` Describe the structure of a growing pattern; `TK-GS-PHY-DEP-03` Run fast and clear an obstacle; `TK-GS-MTH-QTY-11` Write numerals 1 to 10; `TK-GS-VIV-MAT-05` Consider risks of the familiar environment; `TK-GS-ART-DES-02` Draw a fictional character or event
- **2026-12** (26): `TK-GS-TSP-EXS-02` Place objects in an ordered set; `TK-GS-MTH-RNG-04` Build the number strip to 10; `TK-GS-PHY-COO-03` Enjoy cooperating and opposing respectfully; `TK-GS-EVR-CRP-03` EVAR: communicate effectively and constructively; `TK-GS-LNG-PHE-02` Auditory memory and concentration; `TK-GS-TSP-EXS-03` Oriented body image: left and right; `TK-GS-ART-DES-04` Use drawing vocabulary; `TK-GS-LNG-LNM-02` Different scripts of the same letter; `TK-GS-LNG-LSN-01` Letter names and sounds except plosives; `TK-GS-ART-VOX-02` Find one's place in a singing group; `TK-GS-TSP-REP-03` Retell a memorised route orally; `TK-GS-TSP-ENV-03` Observe housing nearby; `TK-GS-ART-ECO-03` Know at least three heritage musical works; `TK-GS-LNG-DIV-02` Compare stories read in French and another language; `TK-GS-LNG-CMP-03` Characters' emotions, intentions, feelings; `TK-GS-MTH-QTY-07` Compose and decompose numbers to 10+; `TK-GS-LNG-CMP-02` Stories with evolving, interacting characters; `TK-GS-TSP-TRP-04` Months as markers in the year; `TK-GS-LNG-GES-03` Trace and chain cursive letters; `TK-GS-LNG-LSN-02` Discriminate auditorily close words; `TK-GS-EVR-SOC-03` EVAR: empathy and constructive relations; `TK-GS-MTH-QTY-09` Count on from a given number; `TK-GS-LNG-ORE-02` Writing encodes speech: sounds coded by letters; `TK-GS-TSP-TRP-05` Name most months of the year; `TK-GS-LNG-CMP-04` Link the story with one's own experience; `TK-GS-MTH-RNG-02` Effect of a move on a position
- **2027-01** (34): `TK-GS-LNG-SYN-03` Complexity markers où/quand/pour que/si/comme; `TK-GS-MTH-QTY-08` Say compositions incl. doubles; `TK-GS-MTH-PRB-05` Whole in a grouping problem; `TK-GS-PHY-EXP-02` Explore the whole stage space with inducers; `TK-GS-ART-VOL-02` Familiarise with forms of artistic expression; `TK-GS-TSP-REP-01` Reproduce a route on a plane representation; `TK-GS-VIV-COR-03` Stages of a child's life up to six; `TK-GS-MTH-PRB-01` Part-whole problems (2 then 3 parts); `TK-GS-ART-SPE-02` Explore suitable works (genres); `TK-GS-EVR-SOC-01` EVAR: physical similarities and differences girls/boys; `TK-GS-VIV-MAT-01` Name the state of water; `TK-GS-PHY-EQU-02` Explore the aquatic environment (limited analogue); `TK-GS-PHY-EXP-04` Active spectator posture; `TK-GS-LNG-SYN-02` Tense systems (imparfait/PQP, futur, futur antérieur); `TK-GS-VIV-ANI-03` Essential needs of animals and plants; `TK-GS-MTH-FRM-03` Describe and name square, rectangle, triangle, disc; `TK-GS-ART-GRA-02` Create new motifs; `TK-GS-PHY-EXP-03` Dance alone or together, creating and reproducing; `TK-GS-TSP-DUR-02` Compare durations; `TK-GS-LNG-PRN-02` Pronounce consonant clusters br/cr/bl/pl/sl; `TK-GS-VIV-COR-02` Represent oneself with an articulated body in motion; `TK-GS-EVR-CRP-02` EVAR: sensations differ between people; `TK-GS-EVR-REL-02` EVAR: what friendship is; `TK-GS-LNG-DIS-02` Make oneself understood by someone not present; `TK-GS-MTH-FRM-04` Reproduce assemblies (solids <=5, plane <=8); `TK-GS-ART-IMG-02` Identify and name aesthetic elements of an illustration; `TK-GS-ART-INS-02` Create a soundscape; `TK-GS-TSP-REP-02` Represent the nearby environment; `TK-GS-MTH-GRD-02` Order lengths (max 5); `TK-GS-VIV-OBJ-02` Make an object for a need using properties; `TK-GS-LNG-DIS-04` Make a hypothesis; `TK-GS-ART-PRA-01` Chains of emotions with body and voice; `TK-GS-MTH-GRD-05` Recognise equal masses; `TK-GS-TSP-ENV-02` Less familiar spaces
- **2027-02** (34): `TK-GS-MTH-GRD-03` Make an object of the same length; `TK-GS-MTH-MOT-02` Identify a pattern's structure across materials; `TK-GS-LNG-PHM-03` Hear, discriminate, manipulate phonemes; `TK-GS-PHY-DEP-04` Coordinate to throw and jump high/far; `TK-GS-MTH-FRM-05` Use a ruler to draw; `TK-GS-LNG-SUP-02` Structure and layout of common writings; `TK-GS-ART-DES-03` Contribute to a collective work; `TK-GS-TSP-TRP-02` Tenses and days to situate future events; `TK-GS-VIV-ANI-04` Contribute to protecting local biodiversity; `TK-GS-MTH-MOT-03` Create patterns of different kinds; `TK-GS-ART-GRA-03` Composition with several constraints; `TK-GS-LNG-LNM-03` Distinguish b/d, c/e/o, p/q; `TK-GS-LNG-GES-02` Link two letters (ligature); `TK-GS-VIV-OBJ-03` Floating with solid single-material objects; `TK-GS-PHY-DEP-05` Find landmarks in a less familiar place; `TK-GS-TSP-CHR-02` Anteriority in a scenario (imparfait/PQP); `TK-GS-TSP-EXS-04` Route in a known environment; `TK-GS-TSP-EXS-06` Recognise geographic spaces on a world map; `TK-GS-ART-PRA-03` Explore play in a collective staging; `TK-GS-LNG-PRE-03` Find a letter in the alphabet to write; `TK-GS-TSP-REP-05` Represent near and far; `TK-GS-VIV-OBJ-04` Follow a recipe or technical sheet; `TK-GS-LNG-PRE-01` Memorise and write a transparent word; `TK-GS-TSP-CHR-03` Order past events in the year; `TK-GS-TSP-REP-04` Represent a movement (arrows, grid); `TK-GS-MTH-PRB-06` Equal sharing, possibly with a remainder; `TK-GS-LNG-PRE-02` Reinvest the alphabetic principle in writing; `TK-GS-TSP-TRP-06` Know the seasons (local context); `TK-GS-LNG-PRE-04` Memorise transparent words and syllables for reuse; `TK-GS-VIV-OBJ-05` Sequence of instructions for a simple task; `TK-GS-LNG-PRE-05` There is a norm for writing; `TK-GS-LNG-PRE-06` Persevere: prepare, say, revise a writing; `TK-GS-TSP-CHR-04` Relate events: succession, anteriority, simultaneity; `TK-GS-VIV-MAT-03` Which solids dissolve in water
- **2027-03** (8): `TK-GS-MTH-RNG-03` Adding = moving forward; removing = moving back; `TK-GS-MTH-PRB-02` Find the amount added or removed; `TK-GS-TSP-DUR-03` Long time and the distant past; `TK-GS-MTH-PRB-03` Final/initial position on a track; `TK-GS-MTH-PRB-04` Cardinal from another and the difference; `TK-GS-ART-SPE-03` Meet artists and professionals; `TK-GS-ART-INS-03` Create a musical production together; `TK-GS-TSP-REP-06` Represent elements on a plan

