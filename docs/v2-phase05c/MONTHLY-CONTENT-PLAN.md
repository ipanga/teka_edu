# Phase 05-C — December 2026 calendar and monthly content plan

Written 2026-12-06 (Work Order C). **Planning only.** No October, November or December content was produced, no bulk
production is started, and nothing here is authorized for release. Scope stays PS, MS and GS and the French Cycle 1
mapping. The calendar stays based on eligible DRC working days from September through the configured school-year end.

## 1. Where things stand

- Content in `content/v2` (published to **local fixtures only**; V2 is disabled in production): **September 2026
  only**: 22 dates × PS/MS/GS = 66 lessons (3 September = the pilot). Phase 05-B corrected 22 of those lessons over 15
  dates (version 2; the 3 September local edition is version 3, `docs/v2-phase05b/READINESS.md`). No October,
  November or December edition exists.
- Today is 2026-12-06. The September pilot library is **a library of September lessons, not a schedule for the current
  date.** A child opening V2 today has no lesson for "today" until December content is published.
- Per the application notes (`docs/v2-phase05b/application.md`): with no published edition for the current day the
  child sees no plan and a French line pointing to the library; writes need today to be an eligible published day.
- Open calendar decisions from Phase 05 (`promotion-plan.md` C1, C5, E2): live timezone, whether vacation days are
  eligible, backlog rule. The owner must confirm the DRC civil calendar and closures (including any December break)
  before December dates are fixed. §7 gives both counts (vacation days eligible or not) from the versioned calendar.

## 2. Rules for children

| Situation | Rule |
| --- | --- |
| **Current day** | The child is offered the published edition of today's eligible day for their grade. Nothing earlier is required. |
| **Late enrollment** | Nothing is assigned or recorded for earlier dates. Start at the current period. A `startDate` does not narrow the library in canonical mode. |
| **Optional catch-up** | Opt-in only, from the library: every published eligible day is offered as revision. Library replay records nothing, so it never creates fake attempts or progress. |
| **Revision of published lessons** | Library replay of any published edition, any time. Corrected editions (version 2) replace version 1 for new runs; earlier attempts stay readable on the edition they used. |
| **Grade change** | History is kept: completed editions stay listed, any attempted edition stays readable. New days follow the new grade; no attempts are re-dated or converted. |
| **Backlog** | No child must finish September–November before current-period learning. |

Gaps still open and not decided here: no V2 screen sends `startDate` (E1), V1 sign-up offers PS and GS only (E4), and V1
history is not converted (T2). These stay owner and engineering items.

## 3. Progressive monthly publication

One package = one month, 22 or so published days × 3 grades, released only after the same gates as September
(automated checks, educator, listening, supervised child test, rights, owner approval). A month is published as a
whole, never day by day, so the library and calendar stay consistent.

Each month's package is: authoring → media (art, audio) → educator review → listening review → supervised child test →
rights record → signed publication → owner go-ahead. Review capacity is the real constraint, not generation.

## 4. Proposed ordering of work orders

| Order | Package | Why |
| --- | --- | --- |
| 1 | **December 2026** | The only package that gives the current day something to do. Without it V2 shows only the library. |
| 2 | **November 2026** | Closes the nearest gap and gives a coherent recent library. |
| 3 | **October 2026** | Pure revision value (opt-in); lowest urgency because backlog is not required. |

The owner may prefer chronological order (October, November, December) for pedagogical progression. Trade-off: that
delays any current-day lesson by two review cycles. This is an owner decision; December first is the recommendation.

For each order, produce the paperwork only:

1. Scope: grade, dates (after the calendar decision), Cycle 1 domains and progression from September.
2. Content request lists (activities, illustrations, recordings) with transcripts and alt text for review **before** generation.
3. Reuse list: existing approved media and Oka assets to reuse, so nothing approved is regenerated.
4. Review plan: educator, listener, child-test volunteers, per `MEDIA-AND-EDUCATOR-REVIEW.md`.
5. Rights plan per source (voice path and illustrations), pending the owner decision on recorded adult performers.
6. Acceptance checklist and stop conditions.

Bulk production needs a separate authorization.

## 5. Five-household gate

Before any household receives V2, all of these hold. They are gates, not recommendations:

1. Production readiness items from `READINESS.md` for Phase 05-C closed or accepted by the owner.
2. At most five invited households; each invited explicitly. No public sign-up.
3. The pilot's media (the September 22 editions and shared Oka/tutorial assets, plus any December package used) has all
   human gates **and** the rights gate recorded for those exact hashes.
4. A December package for the current period is published, or the owner accepts a library-only pilot in writing.
5. Calendar decisions in section 1 are made and written down.
6. Named watcher and stop authority; V2 can be switched off with V1 unchanged.
7. Capacity thresholds from `CAPACITY-DECISION.md` and the stop table in `rights-and-capacity.md` §5 apply. FootRDC keeps priority.
8. Widening beyond five households needs a new decision with observed data.

## 6. Existing status documents

`docs/PHASE_STATUS.md` carries the Phase 05-C rows (closing commits); `docs/v2-phase05c/READINESS.md` is the phase state.

## Addendum 2026-12-06: ownership and illustration route

From the owner's 2026-12-06 directive, Claude Code plans and produces the monthly packages once the owner authorizes
each content phase (none is authorized under Phase 05-C). Missing illustrations are batched in
`docs/media/illustration-batches.json` following `TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md` § Illustration production;
Codex/ChatGPT only generates images. As of this date **no illustration batch is pending**: the only batch
(`P05B-ILLUS-01`, 6 assets) is delivered and awaits human review only. Late-joining children reach current-period
activities without completing the backlog; September's 66 assignments and their corrected editions stay preserved.

## 7. October–December 2026 roadmap (closure 2026-12-06; planning only, no production authorized)

**Lesson counts** (per grade, from `content/v2/foundations/drc-calendar-2026-27.csv`; ×3 for PS/MS/GS):

| Month | Eligible days (vacation weekdays eligible) | Excluding preschool vacation | Assignments PS+MS+GS |
| --- | --- | --- | --- |
| October 2026 | 22 | 22 | 66 |
| November 2026 | 21 | 19 (5–6 Nov) | 63 or 57 |
| December 2026 | 22 (25 Dec excluded) | 16 (23–24, 28–31 Dec) | 66 or 48 |

The vacation rule (C1/C5) decides the November/December figures; nothing is fixed until the owner decides.

**Progression** (`TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md` v0.2, provisional, educator approval pending):

| Grade | October | November | December |
| --- | --- | --- | --- |
| PS | introduce articulation, sound contrast, shape matching, body, balance; revisit routines | introduce one-event story, repeating pair, in/on, sound sources, feelings; revisit body, one-to-one | introduce short description, songs/languages, marks/colour, gestures; consolidate 1–2; revisit story, sound |
| MS | syllable counting, close sound contrasts, flat shapes/solids, positions, balance; revisit quantity alignment | story sequence, structured description, compose 5, senses, rhythm, relationships | add/remove and part-finding, repeating units, compositions, songs/voices; revisit story, syllables, ordinal |
| GS | syllable manipulation and target sound, articulation, compare scripts, ordered positions/directions, paths; consolidate cardinal invariance | story relations and motive, tell/explain, quantities to 10+, rhythm, roles/boundaries; revisit positions | depicted problems, pattern transfer, purposeful composition, languages, expression; revisit story, cardinal representations |

**Reusable mechanics.** The 7 kinds already rendered and tested (`listen_and_choose`, `guided_practice`, `sort_by_group`,
`build_collection`, `order_sequence`, `compare_quantities`, `match_equal_sets`) cover most of the above: sound/syllable
and story items as `listen_and_choose`; patterns and sequences as `order_sequence` or a missing-element
`listen_and_choose`; quantities and problems as `build_collection`/`compare_quantities`/`match_equal_sets`; sorting
shapes, sound sources and materials as `sort_by_group`. Balance, gestures, marks/composition and relationships are
lived (X) objectives: `guided_practice` with no scoring and no materials beyond the child's body. A dedicated
position/path mechanic (tap a place in a scene) would serve MS/GS positions and paths better; it is an engineering
proposal for the owner, not a requirement.

**Media.** September averages about 14 audio references and 7 illustration references per lesson (910 and 446 over 66
lessons): a reference ratio for sizing, not an estimate. Reuse first: Oka, the tutorial set, objects/animals/food
from the September registry, shared instruction and feedback clips. Likely new art: flat shapes and solids, scenes
with positions and paths, story sequences with consistent characters, sound-source pictures, letter/script comparison
cards (GS). Each month's gaps become one batch in `docs/media/illustration-batches.json`; until delivered the package
is `WAITING_FOR_ILLUSTRATIONS`. All audio is local Piper TTS per the audio standard; songs and multilingual items need
the owner's rights decision on recorded adult performers before production.

**Local authoring opportunities** (no paid service): Claude Code authors lesson JSON, transcripts, alt text and
illustration briefs; local TTS renders and normalizes clips; the existing validator, publish-batch and browser probes
check each package; letter and numeral cards can be typographic (rendered text, no illustration) where the owner
accepts that, which reduces art demand for GS scripts and MS numerals.

**Gates per month** (unchanged from §3): automated validation → educator review of the objective mapping → French
listening of every clip hash → supervised child test (PS, MS, GS) → rights record → signed local publication rehearsal
→ owner acceptance. No month is produced before the owner authorizes that content phase; the recommended order is
still December, November, October (§4), and chronological order remains the owner's choice.
