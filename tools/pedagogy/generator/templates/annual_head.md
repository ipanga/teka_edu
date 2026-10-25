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

