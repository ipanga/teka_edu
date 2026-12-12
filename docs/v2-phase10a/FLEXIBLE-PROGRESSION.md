# Phase 10-A, owner §4: flexible progression model (DESIGN ONLY)

Status: design for owner review, 2026-12-12. **No code, no migration, no production change.** Not a blocker for the
0033 release. Written in worktree `/Users/Apple/.codex/worktrees/teka-v2-p10b-prog/teka_edu`
(branch `claude/v2-p10b-prog`).

## 1. Problem

The pilot clock (`src/server/v2/release/programme.ts`, migration 0032/0033) maps the household's **pilot day N**
(weekdays since `starts_on`) to the N-th eligible curriculum date of the route. It is simple and safe for the pilot,
but:

- the clock never pauses: a late package or a sick week skips lessons in the daily plan (they stay in the library,
  where nothing is recorded);
- holidays count (25 December and 1 January advance the day), weekends do not, vacations are not distinguished;
- a child cannot catch up a missed lesson as a recorded lesson, nor do more than one lesson per day;
- a child who joins mid-year starts at 1 September and, at one lesson per weekday, ends the 2026-2027 year on
  2027-10-06 (PROGRAMME-EXTENSION §4);
- replaying in the library records nothing, so revision is invisible to the parent.

## 2. Two dates, kept apart

| Date | Meaning | Where it lives today |
|---|---|---|
| **Curriculum date** | The calendar date a lesson belongs to (its place in the school year: order, month, vacations). | `lesson_edition.assignment_date`, the calendar version |
| **Learning date** | The household's civil date on which the child actually plays it. | `lesson_attempt.started_at` / `finished_at` |

Rule: the **curriculum date orders** the lessons; the **learning date records** when they were done. A child is never
« late » on a curriculum date; the parent sees how far the child is in the sequence and, as information only, where
the school calendar is.

## 3. What the child and the parent see each day

1. **Lesson of the day** (the daily quota, default 1): the **earliest published lesson of the route that the child has
   not completed**, in curriculum order. Catch-up is therefore automatic: an unfinished or skipped lesson comes back
   first, recorded as a normal lesson.
2. **Catch-up list** (parent view, optional): the other not-completed lessons up to the expected position (§5), shown
   neutrally (« à reprendre quand vous voulez »), never as « en retard ». The parent may let the child play one of them.
3. **Optional revision**: any earlier lesson of the library, played again. Unlike today it is **recorded as a revision**
   (§6), separately from the first completion, and never changes the lesson's status.
4. **Extra practice, parent-controlled**: once the daily quota is done, the parent (owner or record grant) may unlock
   « une leçon de plus » (the next lesson in the sequence). The child alone never runs ahead.
5. **Empty day** (nothing published to offer): the 10-A behaviour (« Pas de nouvelle leçon aujourd’hui », library
   open, the latest earlier lesson offered as a revision). Never a placeholder, never an unpublished lesson, nothing
   recorded as completed.

Invariants kept from 09-A/10-A: only visible, approved, published editions are ever served; a completed run is never
written again; history stays bound to editions; household isolation and RLS are unchanged.

## 4. Weekends, holidays and vacations are not mandatory

- There is no obligation on any date. The sequence waits for the child: nothing is skipped because a day passed.
- **Expected learning days** (used only for the pace and for the parent's information): the calendar's eligible
  weekdays, minus public holidays, minus vacation weeks (the calendar already knows them:
  `isVacationLearningDay`, vacation policy « recommend »).
- On weekends, holidays and vacations the child may still play (lesson of the day, revision), as an optional activity;
  the existing vacation wording (« activité facultative ») is reused.

## 5. Pace for children who join mid-year

At enrollment (or when the parent changes it), the server proposes a pace from:

- `R` = published + announced lessons of the route still to do from the chosen start position;
- `D` = expected learning days from today to the end of the school year.

Options offered to the parent (the parent decides; the default is the first one that fits):

| Option | Effect |
|---|---|
| **A. Normal pace** (1 per expected day) | Starts at the chosen position; may finish after the school year (shown). |
| **B. Compressed pace** (2 per day, at most 3 for GS) | Daily quota `ceil(R / D)` capped; the extra lessons of the day are offered after the first. |
| **C. Start later in the year** | Start position = the current curriculum month (e.g. January); earlier lessons stay in the library (revision) and can be added to the catch-up list by the parent. |
| **D. Skip / compress a unit** | The parent marks specific earlier units « vus en classe »: they leave the catch-up list (recorded as a parent decision, never as a completion). |

Owner decisions needed: the caps per grade (PS 2, MS 2, GS 3 proposed), and whether D is allowed in the pilot.

## 6. Revision recorded separately, never overwriting

- Today a replay from the daily plan is already a **new** `lesson_attempt` row (`progress.run > 1`), and the completed
  row is never written again; library play is in memory only.
- Proposal: every play is a `lesson_attempt` row with an explicit **purpose**: `daily` (first time in the sequence),
  `catch_up`, `extra`, `revision`. Status rules:
  - « terminé » and the first-completion date come from the first counted `daily` / `catch_up` / `extra` completion
    only (the existing `COUNTED_DONE` rule, filtered by purpose);
  - `revision` rows are listed in the history (« révisé le … ») and in a separate parent count; they never change the
    status, the first-completion date or the assessed / not-assessed counts of the first completion.
- The library player gains a « recorded revision » mode only when the parent has record access; read-only caregivers
  keep the in-memory revision.

## 7. Minimal data-model change (checked against 0025, 0028, 0031)

0028 adds **no history table**: it adds `edition_resumable(uuid)` and the fixture history policy. The history already
lives in `teka_v2_pilot.lesson_attempt` (one row per run, replays are new rows), `attempt_event` (per-revision trail,
0025) and `attempt_not_assessed` (0031). They are reused; nothing is duplicated.

Proposed migration 0034 (additive, nothing rewritten):

1. `lesson_attempt.purpose text NOT NULL DEFAULT 'daily'` with `CHECK (purpose IN ('daily','catch_up','extra','revision'))`.
   Existing rows read as `daily` (exactly their meaning today). The open-run unique index
   `lesson_attempt_one_open_uq` keeps « one open run per route slot » (a revision in progress and a daily run of the
   same lesson cannot both be open: the second one resumes the first, as today).
2. `teka_v2_pilot.progression_plan` (append-only, FORCE RLS like `lesson_attempt`, guarded by `refuse_change` for
   UPDATE / DELETE): `enrollment_id`, `effective_from` (household civil date), `lessons_per_day` (1..3),
   `start_position` (a curriculum date of the route), `skipped_units` (jsonb list, option D), `decided_by_user_id`,
   `recorded_at`. The latest row for the enrollment applies; earlier rows are the parent's decision history.
   No row = 1 per day from the enrollment's start (the default).
3. No change to `lesson_edition`, `visible_edition`, approvals, the publication guard or the programme row.

Everything else is derived on read: the next lesson = the first visible edition of the route, in (date, slot) order,
from `start_position`, without a counted completion of this enrollment; the expected position = `lessons_per_day` ×
expected learning days since `effective_from` (information only).

## 8. Migration path from the current pilot clock

1. 0034 deployed with the read model behind a per-household mode, default **`programme`** (today's behaviour,
   unchanged; the programme row and `extend` keep working).
2. For each pilot household, a dry-run report (operator, read only): its current pilot day, the lessons it completed,
   and the lessons the flexible model would put in its catch-up list (the empty days and skipped days of the pilot).
3. The owner switches a household to **`flexible`** (one operator command, recorded with provenance like `extend`):
   - first `progression_plan` row: `start_position` = 2026-09-01, `lessons_per_day` = the owner's choice;
   - nothing is rewritten: completed runs keep counting; the next lesson is the first not-completed one, so a
     household that had empty days continues with them as catch-up.
4. Rollback: switch the household back to `programme`; `purpose` and `progression_plan` rows stay (ignored by the
   programme read model; `purpose` defaults keep old code correct).
5. When every household is flexible and stable, the programme clock is retired in a later release (the table stays
   for history).

## 9. Phased plan

| Phase | Content | Gate |
|---|---|---|
| F0 | This design; owner decisions (§5 caps, option D, revision recording for record grants only). | Owner |
| F1 | 0034 + read model (`next lesson`, catch-up list, expected position) behind the per-household mode, fixture and local PG17 tests; no UI change. | Tests + fresh-context review |
| F2 | Family UI on fixture: lesson of the day from the sequence, parent catch-up list, « une leçon de plus », recorded revision in the library, pace choice at enrollment. French copy in the Le jardin d’Oka tone; supervised child test. | Educator + owner acceptance + supervised child test (human gates) |
| F3 | Production: migration 0034 (owner authorization), deploy, owner household switched to `flexible` with the dry-run report in the production log. | Owner, step by step (§0.5) |
| F4 | Other pilot households; programme clock retired later. | Owner |

## 10. Risks and open points

- A child could rush through lessons with extra practice; the parent control and the daily cap limit it.
- Catch-up lists can grow after a long absence; the parent view shows a count and lets the parent use option C/D.
- Assessment semantics for revision runs (are mistakes in a revision reported?) need the educator's view.
- The library would write (recorded revision): its read-only boundary tests (`tests/unit/v2-pilot-library.test.ts`)
  change deliberately in F2 and need their own review.
