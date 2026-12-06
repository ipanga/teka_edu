# December 2026 V2 package: authoring guide

Written 2026-12-06 by Claude Code for the owner-authorized December content phase (local production only).
Status of everything authored with this guide: **drafted**; after the validator passes, **technically validated**.
Neither is educator-reviewed, listened to, rights-cleared or approved.

## Inputs

| What | Where |
| --- | --- |
| Slot plan (title, objectives, activity kinds, intent, media idea) | `docs/v2-december/COVERAGE.tsv` (one row per grade/date; title must be copied exactly) |
| Objectives (statement, evidence mode O/P/X, December role) | `content/v2/foundations/cycle1-objectives.json` |
| Reusable pictures (exact id, **version**, alt text) | `docs/v2-december/media/illustration-library.tsv`. Use the version listed (pilot pictures are version 2). |
| New December pictures (shared by all grades) | `content/v2/december/illustration-requests.json` (batch `DEC-ILLUS-01`) |
| Example lessons per kind | `content/v2/september/<date>/<grade>.json`; first December example `content/v2/december/2026-12-01/PS.json` |
| Schema | `src/shared/contracts/v2/pilot.ts` (kinds, limits, params) |

## Workflow per lesson

1. Write `content/v2/december/<date>/<GRADE>.json` containing at least
   `{"fixture": {"grade": "PS", "plannedDate": "2026-12-02", "lesson": {...}}}`. The lesson is a `teka-v2-pilot/1`
   object: `schema`, `titleFr`, `parentSummaryFr`, `objectiveIds`, `activities`. Audio refs may be omitted.
2. Run `python3 -I docs/v2-december/tools/fill-media.py <file>`: it builds the wrapper, the lesson id, canonical audio
   ids and the media request block (alt text copied from the library/manifest).
3. Run `node_modules/.bin/tsx scripts/v2/december.ts batch <n>` (or `full`) and fix every issue for your slots.

## Content rules

- **Shape.** 3 activities per lesson (2 allowed for guided-only lessons). Use only the kinds listed for the slot, use
  each listed kind at least once, and give every lesson objective at least one activity. Evidence **P** objectives are
  served only by `guided_practice`; **O** objectives only by the scored kinds. No X objective appears.
- **Child-facing French.** Tutoiement. Short sentences, one instruction per prompt, concrete words, present tense.
  Standard French, correct gender and agreement, elision and typographic apostrophe `’`, guillemets « » for quoted
  words, a space before `: ? !` as in September. PS: very short (prompt ≤ 8 words where possible). MS: short connected
  sentences. GS: natural, purposeful phrasing. Numbers in words in child-facing text (« trois », not « 3 »), except
  when a numeral card is the object of the question.
- **Demonstration (intro).** A worked example or a framing scene that never shows or names an answer scored in the
  same or a later activity of the lesson (validator: `demo_shows_scored_answer`, but also check words: do not say the
  answer word in the intro of the same activity).
- **Every clue is needed.** If the prompt names two features (« long et jaune »), at least two choices must share each
  single feature. Answers vary in position across activities and never follow order of mention.
- **Choices.** 3 choices normally (2 for PS when discrimination is new, max 4). For `listen_and_choose`, when the
  label would give the answer away, use positional labels « première image », « deuxième image », « troisième image »,
  « quatrième image »; otherwise short noun labels. One subject per picture, similar visual weight; never two pictures
  of the same thing in one activity.
- **Feedback.** Positive: confirm what was right and why, without excess praise (« Oui, c’est le seau. »). Retry:
  never negative, gives the next clue (« Pas encore. Écoute : … »). Help: a strategy, not the answer.
- **Guided practice (adult-led, never judged).** `introFr` frames the moment; `promptFr` says what child and adult do
  and may end with « Touche « J’ai fini » quand c’est fait. »; steps are 1–4 pictures with short labels;
  `adultPromptFr` (≤ 300 characters) tells the adult how to lead, using only the body, voice or common household
  things, always safe, always optional, « sans noter ». `positiveFr` is a neutral closing (« Ce moment est fini. Merci
  d’avoir joué ensemble. »); `retryFr` is required but unused: « Vous pouvez recommencer ensemble, tranquillement. »
- **Parent summary.** What the child does on screen; one optional home idea; end « C’est facultatif. ». Say plainly when
  a competence is practised with the adult and not observed by the application.
- **Sounds and languages.** Audio is French synthetic speech only: no sound effects, music or other-language
  recordings. A sound source is evoked by a French sentence with an imitation (« Le chat fait « miaou ». ») and
  marked in the summary as a voice imitation. Other languages are spoken **by the adult** in guided practice; never put
  a non-French word in a prompt the child must answer from audio alone.
- **Culture and safety.** DRC home context: rainy season, courtyard, market, family meal, mangoes, pirogues; secular
  year-end celebration (no religious content, no gifts as rewards). Characters: Oka (okapi), Malia (December story
  girl), Nino and Sara. No brands, real people, screens, dangerous objects or unsafe actions.
- **Quantities.** Quantity pictures already show N items (e.g. `MED2-P04-ART-B2-GS-PEBBLE-7-COMPACT` shows 7 pebbles);
  set `quantity` to N and `distribution` to the picture's layout (COMPACT → `compact`, SPREAD → `spread`; pictures with
  LINE/TRIANGLE/SQUARE/ZIGZAG/DIAGONAL layouts take no distribution). Single-item pictures (`*-SPRITE`, `APPLE`,
  `LEAF`, …) are tokens for `build_collection`. Stay within the grade: PS ≤ 3 (4 when ready), MS ≤ 6, GS ≤ 10.
- **Ids.** Activity keys `<grade lower><MMDD>-<n>` (e.g. `ms1207-2`), unique per lesson; option keys lower-case kebab.
- **New pictures.** Prefer the library. Use DEC-ILLUS-01 ids where they fit. If a genuinely missing picture is
  needed, do not use it in a lesson; write it to `docs/v2-december/media/new-art-proposals-<GRADE>.json` (id
  `MED2-DEC-ART-...`, altFr, English brief, the slots that need it) and use a library picture or another design.

## Review rubric applied after authoring (by a reviewer other than the author)

From `docs/v2-phase05/educator-corrections.md`: no demonstrated answer is scored; every clue named is needed; answer
positions vary; French is natural and agrees; pictures match the brief; V1 and September files unchanged.
