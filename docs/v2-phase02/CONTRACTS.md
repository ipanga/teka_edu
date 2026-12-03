# TEKA-V2-P02-A — Pure contracts and verified planning inputs

Branch `codex/v2-phase02-foundations`, base `17d3b785537f8e0f70661386e819fdc2bfcdbef1`.

Scope: pure, Zod-validated, bounded contracts, the planning logic over them, and the reference data.
Out of scope, and not touched: app integration, DB schema/seed, feature gates, routes, storage SQL (a parallel invocation owns it), Phase 03, bulk lessons, production content, file storage, new dependencies.

## Layering (follows the Phase 3C curriculum pattern)

| Layer | Location | Role |
|---|---|---|
| Wire contracts | `src/shared/contracts/v2/*` | Shapes and record-level rules, Zod, usable on client or server |
| Source documents | `src/server/v2/planning/source-documents.ts` | Reads the preplaced `cycle1-objectives.json` *as authored* and converts it to wire objectives |
| Planning (pure) | `src/server/v2/planning/*` | Cross-record integrity, graph checks, progression, calendar expansion, slot grid, lesson/schedule checks |
| Data | `content/v2/foundations/*` | Grade registry, release, prerequisites, calendar config. The two preplaced files are unchanged |

## Interfaces

### `common.ts`
- `isIsoCivilDate`, `isYearMonth`, `isAcademicYearId`. Civil years are bounded to 1970–2999.
- `civilDayNumber`, `civilDateFromDayNumber`, `addCivilDays`, `civilDaySpan`, `isoWeekdayOf` (1 = Mon … 7 = Sun), `yearMonthOf`. All use UTC arithmetic only.
- Zod primitives: `isoCivilDate`, `yearMonth`, `isoWeekday`, `academicYearId`, `sha256Hex`, `recordVersion` (1…1 000 000), `slug(max)`.
- `safeTextIssue(text, {multiline?})` and `safeText(max, opts)`: the plain-text rule. A string fails on:
  - empty text, or leading/trailing whitespace
  - text that is not NFC
  - control or format characters (`Cc`, `Cf`, U+2028/2029)
  - HTML tags, comments or entities
  - any `scheme://`, `javascript:`, `vbscript:`, `data:`, `file:`, `blob:`, `about:` or `www.`
  - `{{ }}`, `${`, `{% %}`

  French typography (U+202F, « », apostrophes) is allowed.
- `duplicatesOf(list)`.

### `grades.ts`
- `gradeCode`: `^[A-Z][A-Z0-9]{0,7}$`. This is a string, not an enum.
- `gradeDefinition` `{code, labelFr, cycle, ordinal, developmentalBand, status}`.
- `gradeRegistry` `{schema:"teka-v2-grade-registry/1", version, grades[1..32]}` (unique codes and ordinals).
- `findGrade`, `gradesInOrder`.

### `curriculum.ts`
- Codes: `sourceKey`, `familyCode`, `objectiveId` (`<family>.<grade>.<NN>`, prefix checked), `releaseId`, `releaseVersion`, `contentPath`.
- Evidence modes, `EVIDENCE_MODES = ["O","P","X"]`:
  - O: `independent_on_screen`
  - P: `guided_practice_only`
  - X: `off_screen_adult_observation`
- `STAGES = introduce|practice|consolidate|revise`. Months are non-decreasing; stages may share a month.
- `reviewState` `{status: provisional_educator_pending|educator_reviewed, note}`.
- `sourceCitation` `{key, citationVersion, url(https, no credentials, canonical), pagination?, anchor?, sha256?}`. Pagination or anchor is required.
- `curriculumRelease` `{schema, releaseId, releaseVersion, academicYear, window{start,end}, status, reviewNote, gradeCodes, monthPolicy, sources, documents}`.
- `curriculumObjective`:

  ```
  {id, releaseId, family, grade, developmentalBand, applicability{kind,note},
   citation{sourceKey,citationVersion,anchor}, statement, entryNote, prerequisiteIds,
   progression{introduce,practice,consolidate,revise}, evidence{mode,limit,coverageGap}, review}
  ```

- `prerequisiteEdge` `{prerequisiteId, dependentId, basis: entry_note_family_reference|educator_assertion, entryNote, review}`.
- `prerequisiteSet` `{schema, releaseId, version, rule, edges ≤ 5000, deferred[]}`. The schema refuses duplicate edges and self-edges.

### `calendar.ts`
- `isHouseholdTimeZone` / `householdTimeZone`. Only IANA `Area/Location[/Sub]` names that the runtime's tz database knows. These are refused: abbreviations (`WAT`), offsets (`+01:00`), `UTC`, `UTC+1`, wrong case, and anything containing `..`.
- `civilDateInTimeZone(epochMs, tz)`. Uses the fixed `en-US` locale with the Gregorian calendar and Latin digits, read through `formatToParts`. The host locale and host zone are never used.
- `calendarConfig`:

  ```
  {schema:"teka-v2-calendar/1", id, version, jurisdiction, academicYear, range{start,end} ≤ 400 days,
   eligibleWeekdays, defaultVacationPolicy: recommend|exclude, jurisdictionTimeZones, provenance,
   holidays[statutory | observed{observes}], vacations[{key,start,end}] (inclusive, non-overlapping)}
  ```

- `calendarOverrides` `{schema, calendar{id,version}, vacationPolicy, exceptions[{date, action: include|exclude, noteFr}]}`.

### `media.ts`
- `mediaMetadata`: a discriminated union on `kind`.
  - `illustration`: `mime` webp/png; `widthPx`/`heightPx` 64–4096; `altFr` required (at least 3 characters, safe text); at most 2 MiB.
  - `audio`: `mime` ogg/mpeg; `language: "fr"`; `durationMs`; `transcriptFr` required (multiline safe text); at most 8 MiB.
- Common fields: `mediaId` (`MED2-…`), `version`, `sha256`, `path`, `bytes`, `scope{releaseId, grades}`, `rights{basis, holder, licence, attributionFr}`, `supersedes`, `review{status, lineage[]}`.
- Controlled path: `media/v2/<illustrations|audio>/<sha256>.<ext>`. The digest in the path must equal `sha256`; the folder must match the kind and the extension must match the MIME type.
- Lineage rules:
  - entries are ordered;
  - each version's digest is consistent;
  - the lineage ends at the current version and status;
  - `approved` needs an owner or educator decision;
  - `supersedes` is null exactly for version 1, otherwise it names version − 1 with different bytes.
- `mediaRef` `{mediaId, version, sha256}`, `mediaRefKey`.

### `templates.ts`
Typed registry `TEMPLATE_REGISTRY`, keyed `"<key>@<version>"`. Each entry has `params` (a strict Zod schema), `evidenceModes` and `mediaUses(params)`.

| Template | Evidence | Params |
|---|---|---|
| `listen_and_choose@1` | O | `promptFr`, `promptAudio`, 2–4 `choices{labelFr, illustration}`, `correctIndex` (checked in range, no duplicate media or labels) |
| `guided_practice@1` | O, P | `modelFr`, `steps[1..6]`, `adultPromptFr`, `illustration?` |
| `offscreen_observation@1` | X | `situationFr`, `watchForFr[1..3]`, `safetyFr` |

`isTemplateId`, `templateParamsIssues(id, params)`.

### `lessons.ts`
- `lessonPlan`: reusable and dateless (a strict object, so a `date` key is refused).

  ```
  {schema:"teka-v2-lesson/1", lessonId "LSN2-<GRADE>-NNNN", version, releaseId, grade,
   contentOrigin: test_fixture|canonical, titleFr, objectiveIds, activities[], review}
  ```

  Each activity is a discriminated union on `template`. Schema-level checks:
  - the grade in the id matches `grade`;
  - activity indexes run 1…n in order;
  - activity objectives are a subset of the plan's objectives;
  - every plan objective is served by an activity.
- `lessonRef`, `lessonAssignment {date, slot, lesson}`.
- `learningSchedule` (date-specific, separate from plans):

  ```
  {schema:"teka-v2-schedule/1", scheduleId, calendar{id,version}, vacationPolicy, timeZone,
   releaseId, grade, slotsPerDay ≤ 4, assignments}
  ```

  Assignments must be ordered, with unique (date, slot) and slot ≤ `slotsPerDay`.

### Planning (`src/server/v2/planning`)
| Function | Purpose |
|---|---|
| `objectivesSourceDocument`, `objectivesFromSource(doc, release)` | Read and convert the source objectives. Refuses unknown review or applicability wording and unknown source keys, never guesses. Entry notes are copied as notes |
| `releaseCitationIssues(doc, release)` | The release must cite exactly the document's sources and version |
| `attachPrerequisites`, `findPrerequisiteCycle`, `topologicalObjectiveOrder`, `entryNoteNamesFamily`, `edgeSubstantiationIssue` | Prerequisite graph helpers |
| `checkCurriculumIntegrity({grades, release, objectives, prerequisites})` | Cross-record checks, listed below |
| `gradeStageProgression(objectives, grade)`, `stageEntriesInMonth` | Grade-specific progression by month |
| `expandCalendar(config, overrides?)` | Returns `{calendar, vacationPolicy, days: CalendarDay[]}` |
| `overridesIssues` | Checks household overrides against a config version |
| `eligibleDates`, `calendarDayOn`, `calendarDayAt(cal, epochMs, tz)`, `nextEligibleDate`, `summarizeCalendar`, `buildSlotGrid(cal, grades, {slotsPerDay, month})` | Calendar queries |
| `parseCalendarTable`, `compareWithCalendarTable(byDefault, excludingVacation, rows)` | Read the reference CSV and compare it to the expansion |
| `lessonPlanIssues(lesson, {release, grades, objectives, media})`, `activityMediaUses`, `templateUsage` | Lesson cross-record checks, listed below |
| `scheduleIssues(schedule, {calendar, lessons})` | Schedule checks, listed below |
| `parseFoundations(texts)` (pure), `readFoundationTexts(root)`, `loadFoundations(root)`, `FOUNDATION_PATHS` | The entry point for later DB or app wiring |

`checkCurriculumIntegrity` reports:
- unknown grades and sources, and citation-version mismatches;
- release mismatches and band mismatches;
- months outside the release window;
- duplicate ids and duplicate edges, self-edges;
- unknown endpoints, and prerequisites in a later grade;
- unsubstantiated edges;
- prerequisite ids that do not come from edges;
- cycles.

`lessonPlanIssues` checks that:
- every objective belongs to the plan's release and grade;
- the template serves the objective's evidence mode;
- each media reference resolves to the pinned version and digest, with the right kind;
- the media is scoped to the plan's release and grade;
- the media is not rejected or withdrawn, and is approved when the plan is canonical.

`scheduleIssues` checks that:
- the calendar id, version and vacation policy match;
- every date is inside the calendar and eligible;
- every lesson exists and matches the schedule's grade and release, and is not rejected.

## Calendar rules
- A weekday outside `eligibleWeekdays` is excluded with the reason `weekend` (ISO 6–7) or `weekday_not_eligible`. An `include` exception lifts it.
- Statutory and observed holidays are always excluded. An `include` exception on a holiday is refused (`exception_cannot_include_holiday`).
- Vacations are separate from holidays:
  - `recommend` (the default) keeps vacation weekdays eligible and flags them `duringVacation`;
  - `exclude` removes them, and an `include` exception lifts that.
- An `exclude` exception adds the reason `exception`.
- Holiday keys, observed-for dates and vacation keys are reported for every day whatever the outcome, so provenance is never overwritten.
- Reasons are listed in this fixed order: `weekend`, `weekday_not_eligible`, `statutory_holiday`, `observed_holiday`, `vacation`, `exception`.

## Data (`content/v2/foundations`)
| File | Status |
|---|---|
| `cycle1-objectives.json` | Preplaced, **unchanged**: 230 provisional records (PS 71, MS 79, GS 80; O 72, P 65, X 93) |
| `drc-calendar-2026-27.csv` | Preplaced, **unchanged**: the authoritative table, used as a verification witness |
| `grade-registry.json` | New: PS, MS, GS (ordinals 1–3, bands before-four, from-four, from-five) |
| `curriculum-release.json` | New: `fr-cycle1-2026-2027`. Sources C1 and EVAR are copied exactly from the objectives document (URL, pagination or anchor, C1 sha256), `citationVersion` 1 |
| `cycle1-prerequisites.json` | New: 23 edges and 2 deferred family references |
| `calendar-drc-2026-2027.json` | New: 2026-09-01 to 2027-07-02, Monday–Friday, `recommend` policy, zones Africa/Kinshasa and Africa/Lubumbashi |

The calendar holds nine statutory holiday dates:
- 2026: 12-25
- 2027: 01-01, 01-04, 01-16, 01-17, 04-06, 05-01, 05-17, 06-30

Patrice-Emery-Lumumba (Sunday 01-17) is observed on 01-16, alongside the Laurent-Désiré-Kabila holiday.

The four vacations, all inclusive:
- 11-05 to 11-07
- 12-23 to 01-09
- 02-18 to 02-20
- 03-22 to 04-03

### Prerequisite substantiation rule
An edge with the basis `entry_note_family_reference` must meet all of these:
1. the dependent's verbatim entry note names the prerequisite's family code as a whole token;
2. both objectives are in the same grade;
3. the edge links the `.01` objectives of the two families;
4. the prerequisite is introduced in a strictly earlier month;
5. the edge's `entryNote` is the exact quote.

`edgeSubstantiationIssue` re-checks this rule against the data, and the test asserts it for every seeded edge.

Seeded edges (23):

| Prerequisite family | Dependent family | Grades | Edges |
|---|---|---|---|
| SYN | DISC | PS, MS, GS | 3 |
| VOC | PHON | PS, MS, GS | 3 |
| PHON | LET | PS, MS | 2 |
| VOC | STORY | PS, MS, GS | 3 |
| STORY and DISC | WRITE | PS, MS, GS | 6 |
| MOVE | BAL | PS, MS, GS | 3 |
| CARD | PROB | PS, MS, GS | 3 |

Deferred (both are recorded in the file with a reason, and educator decisions are pending):
- VOC → SYN: same introduction month (2026-09) in all grades.
- PHON → LET in GS: same introduction month (2026-10).

Entry notes that name no family code produce no edge. Every edge is `provisional_educator_pending`.

## Tests — `tests/unit/v2-planning.test.ts`
Expected values in the tests are stated independently or read from the CSV; none are copied from the code under test.

- **Grades:**
  - the seed order;
  - a future grade `CP` added as data, which resolves only through the extended registry;
  - duplicate codes and ordinals, and malformed codes.
- **Release:**
  - citations equal the objectives document field by field;
  - a drifted citation or version is detected;
  - http, `javascript:`, `data:`, credentials and missing pagination/anchor are refused.
- **Objectives:**
  - counts by grade and by evidence mode;
  - verbatim provenance for all 230 records;
  - integrity is empty;
  - negatives: unknown review or applicability wording, unknown source, evidence `Z`, a stage regression, an id prefix mismatch, markup;
  - integrity negatives: duplicate id, release, band, citation version, window.
- **Prerequisites:**
  - 23 edges, all substantiated;
  - the example edge `LAN.VOC.PS.01 → LAN.PHON.PS.01` with its note kept;
  - a topological order exists;
  - cycles (including a self-edge and a cycle through `parseFoundations`), duplicates, unknown ends, a later-grade prerequisite;
  - each unsubstantiated reason;
  - ids parsed from notes are refused;
  - whole-token family matching.
- **Progression:**
  - per grade, four ordered exposures per objective inside the window, each month with eligible dates;
  - stages that share a month keep separate entries.
- **Calendar:**
  - 305 days, 213 default and 189 optional eligible days, 24 eligible vacation days;
  - eligible days by month;
  - the nine holidays and the observed 01-16;
  - inclusive vacation boundaries;
  - **every CSV row** under both policies, including overlaps, and the comparison is shown to catch a moved boundary;
  - 22 September dates and a 66-slot (22 × 3 grades) grid;
  - exceptions, and the holiday-include refusal;
  - a generic other-year config with Monday–Thursday weekdays;
  - invalid configs;
  - independence from the host time zone.
- **Time zones:**
  - Kinshasa and Lubumbashi accepted; abbreviations, offsets and unknown zones refused;
  - the civil date across midnight, under three host zones;
  - Sunday night in Kinshasa is Monday in Lubumbashi, and eligibility differs.
- **Plain text:** French typography allowed; 15 refusal cases.
- **Media:**
  - valid illustration and audio;
  - a version-2 lineage;
  - 15 illustration negatives;
  - dimensions, non-French audio, missing transcript, extra fields, an empty lineage.
- **Templates and lessons:**
  - at least two template keys;
  - **two lesson ids that reuse `listen_and_choose@1`**, both with zero issues;
  - a plan refuses a date;
  - scoping to the plan's release and grade;
  - evidence mode against the template;
  - media resolution, kind, scope and review;
  - HTML, script, URL, unknown template and extra fields refused.
- **Schedules:**
  - 22 September dates over two plans;
  - an ineligible, outside-range or vacation-excluded date;
  - calendar, policy, version and grade mismatches;
  - duplicate, out-of-range or unordered slots, and an invalid zone.

### Commands
Status, kept as three separate facts:
- **Documented commands:** listed below; this note does not record their results. The author had file tools only and ran none of them.
- **Independent local testing:** Codex reruns them, locally and on disposable databases only, for the final SHA; results belong to that run.
- **Production: NOT APPROVED.** These contracts and reference data are not production content.

Run from the worktree root:

```sh
npm run typecheck
npx eslint --max-warnings=0 src/shared/contracts/v2 src/server/v2/planning tests/unit/v2-planning.test.ts
tools/test-runner/node_modules/.bin/vitest run --project unit tests/unit/v2-planning.test.ts
```

## Interpretations to confirm
- **"22 × 3 September slots"** is read as 22 eligible September dates × 3 seed grades, one slot per grade per date. `buildSlotGrid` also takes `slotsPerDay` (1–4).
- **Edges.** Objective-level edges are chosen by the `.01` rule above. The notes substantiate only family-level dependencies, so the objective-level choice stays educator-pending.
- **Time zones.** The bare name `UTC` is refused. `Etc/*` zones such as `Etc/UTC` and `Etc/GMT+1` are accepted, because they are valid IANA names. The owner can decide whether households may use them.
- **Template eligibility.** `guided_practice@1` serves both O and P objectives, because guided practice of an on-screen construct is legitimate. `listen_and_choose@1` serves only O, and `offscreen_observation@1` only X.
