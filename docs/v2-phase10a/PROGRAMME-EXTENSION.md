# Phase 10-A, workstream SCHEDULE: extending the pilot programme across the school year

Status: implemented and tested LOCALLY only (branch `claude/v2-p10a-base`, worktree
`/Users/Apple/.codex/worktrees/teka-v2-p10a-base/teka_edu`). Nothing pushed, deployed, migrated or recorded in production.
Production stays on release 91922b75 with migration 0032 until the owner authorizes each step of section 6.

## 1. Short answer

- **The current design does not support progressive monthly publication by itself.** Three things block it:
  - the window is fixed in the migrator image;
  - the database caps the window at 62 days;
  - re-recording the programme requires every V2 switch to be off.
- **Decision: option (b), a data-driven window.** It needs ONE signed release (application code plus migration 0033).
  After that, each monthly package needs no redeploy and no re-record. It needs only the existing signed publication,
  followed by ONE operator command, `pilot-programme extend --last-lesson-date <last published date>`, which runs while
  the pilot is open.
  - By default `extend` refuses to go beyond what every ENROLLED pilot route has published, so even the 09-A
    application (for example after a rollback) never shows empty days.
  - **TD-88 (owner decision 2026-12-12, section 10):** an exception is a list of named (grade, date) pairs,
    `--allow-missing GRADE:YYYY-MM-DD`, that must EQUAL the missing set of the enrolled routes. The whole-range
    `--allow-unpublished` is withdrawn (refused with a message naming `--allow-missing`); opening the whole year in one
    command is no longer possible.
- **When the current window runs out:** pilot day 9 (2026-09-11) is reached on **Thursday 2026-12-24**. From Friday
  2026-12-25 the child stays on 2026-09-11.
- **Deadline for the rest of September:** to avoid a skipped day, the 14–30 September package AND this release (with
  `extend`) must both be live in production by the end of 2026-12-24 (Kinshasa).

## 2. Current behaviour (91922b75 + 0032), with evidence

Code read:

- `src/server/v2/release/programme.ts`;
- `src/server/v2/release/clock.ts`;
- `src/server/v2/pilot/family.ts` (`pilotDayFor`, `pilotChildView`, `writeScope`, `openPilotRun`);
- `src/server/v2/pilot/media.ts` (`routeDay`);
- `src/server/v2/pilot/library.ts`;
- `scripts/db/production/programme-lib.ts`;
- `src/server/db/migrations/0032_v2_pilot_programme.sql`;
- `docs/v2-phase09a/PILOT-ACCESS.md`.

Baseline tests before any change, on the local PG17 cluster (127.0.0.1:45530, disposable `teka_test_*` databases):

- `tests/integration/v2-pilot-programme.test.ts` and `production-programme.test.ts`: **21/21 passed**;
- the unit files `v2-pilot-programme`, `production-programme` and `production-db`: **79/79 passed**.

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-schedule/baseline/`.

| Question | Answer (current code) | Evidence |
|---|---|---|
| Can `pilot-programme record` be re-run with a wider window? | **No.** `record` always writes `PROGRAMME_WINDOW = {first: 2026-09-01, last: 2026-09-11}`, a constant compiled into the migrator image. There is no window argument. It also refuses unless every V2 switch is off (`SWITCHES_ON` + `FOR SHARE`). Re-recording during the pilot would therefore need `switches --state off`, then re-activation with new signed envelopes (`act-ro`, `act-on`). | `programme-lib.ts` (09-A version), lines 21 and 71–74 |
| Does the app compute day N over eligible PUBLISHED dates? | **No.** Day N maps to the N-th **eligible calendar date** of the route inside `[first, last]` and not after today: `eligibleDates(cal)`, independent of publication. The app already reads first and last from the database, so it is data-driven for the window. Only the operator tool and the CHECK are fixed. | `programme.ts` `programmeWindowDates`, `programmeLessonDate` |
| The ≤ 62-day CHECK | `pilot_programme_window_check`: `last - first <= 62`. Sept 1 → Nov 2 is the limit. Sept 1 → Jan 31 (152 days) and Sept 1 → Jul 2 (304 days) are refused by the database. | 0032 SQL; reproduced at 0032 in the new integration test (`setProgramme(…, "2027-01-29")` → 23514 `pilot_programme_window_check`) |
| A child already at day N when the window grows | N never changes: it depends only on `starts_on`, the invitation date and today. The date of each day reached so far (1..9) does not change, because the first date and the order are fixed. A child clamped past the end jumps from the last date to its own N-th date. Without publication-awareness, an unpublished date is an **empty day**. | `pilotDayNumber`, `programmeLessonDate` |
| Is history attached to editions or dates? | **Editions.** `lesson_attempt` rows carry `edition_id` and `enrollment_id`. History (`?lessonVersionId=` with a run) and progress do not depend on the programme day. A replay is a new row; the completed row is never written again. Writes (`open`) are only possible for the day's plan. The library is read and play only, and **records nothing** for earlier days. | `family.ts` header, `openPilotRun`, `replayPilotRun`; `library.ts` line 106 |
| Gaps in published dates | A date with no visible edition for the grade is a day with **no plan** (« Pas de jeu prévu ce jour-là. Tu peux revoir des jeux dans la Bibliothèque. »). The child view stays open, and the library shows the earlier days. | `plansFor`; `copy.ts` `plansEmpty` |
| The 3 excluded pilot lessons (MS 09-02, PS 09-09, GS 09-09) | They are exactly such gaps: MS day 2 (Tue 2026-12-15) and PS/GS day 7 (Tue 2026-12-22) show no plan for that grade. The next day continues normally. If a corrected edition is published later for that date, it shows in the library (as an earlier day). It shows as the plan only if it is still that day. | `BATCH-3.md` §5 table; same code path |
| Option (a), operational re-record per month | **Not available** with the deployed tooling. The window constant cannot be changed without a new migrator image. Switches must be off. The 62-day CHECK stops at 2 November. Hand-written SQL is not a reviewed production path. | above |

## 3. Decision: option (b), data-driven window that follows the publications

Chosen because it is the smallest change that meets every owner requirement:

- **No new subsystem and no new state.**
  - The existing programme row gets a longer window (0033 relaxes one CHECK).
  - The app narrows each route's window to its **last published date**: one indexed `max(assignment_date)` on
    `teka_v2_pilot.visible_edition`, the same source as the daily plan.
- **Progressive publication without redeploy.**
  - Each signed monthly package becomes servable when it is published and the window is extended to its last date.
    `extend` is one command, allowed while the pilot runs, and checked against the published lessons.
  - A child who is ahead of publication stays on the last published lesson (replay available) instead of an empty day,
    and continues by itself.
- **History preserved.**
  - Day N, the dates already reached, attempts, progress and replay are untouched (tests in section 7).
  - The mapping for days 1..9 of the active household is identical before and after the release: all three grades are
    published through 2026-09-11.
- **Temporarily unavailable lessons.**
  - An excluded or withdrawn lesson inside the published range is a day with no plan, with the library open (unchanged
    09-A behaviour).
  - If the latest published edition is withdrawn, the clamp moves back to the previous published date, so the child sees
    the previous lesson rather than nothing.

Rejected:

- **(a)** It cannot be done (section 2).
- **(c)** A « follow the published calendar » mode that renumbers days over published dates only. It would:
  - **change the mapping for the active MS household** (MS has no 09-02, so MS day 2 would become 09-03 mid-pilot);
  - make day N jump backwards whenever a gap is filled later.

  A version that never skips (pausing the clock while nothing is published) needs stored state or publication-time
  replay, which is a new subsystem.

Known limit (documented, not changed): **the clock never pauses.** If a package is published late, the days between are
skipped in the daily plan. They stay in the library, but play there is not recorded. The owner has two levers:

- publish each month before the date in section 4;
- or, deliberately, record a later `starts_on` (switches off): the pilot day moves back. This lever exists already
  (PILOT-ACCESS « Known behaviours »).

## 4. Pilot calendar (computed with the app's own functions on the production calendar)

Inputs:

- `starts_on` 2026-12-12 (a Saturday);
- invitation 2026-12-12 10:54:19Z, which is 11:54 in Africa/Kinshasa, so the invitation civil date is 2026-12-12;
- start = max(starts_on, invitation date) = 2026-12-12;
- rule: day N = the number of weekdays (Monday–Friday) from the start through today, minimum 1. Saturday, Sunday and
  Monday 14 are all day 1;
- calendar: `content/v2/foundations/calendar-drc-2026-2027.json`, 213 eligible dates from 2026-09-01 to 2027-07-02;
- computed with `pilotDayNumber` and `eligibleDates`. The script is
  `/private/tmp/claude-501/s/563923655497/scratchpad/p10a-dates.ts`. The key dates are pinned in
  `tests/unit/v2-pilot-programme.test.ts` (10-A block).

**Current window (9 dates, 2026-09-01 … 11).** Day 9 is reached on **Thursday 2026-12-24**: window exhausted. From
Friday 2026-12-25 (day 10, counted although it is a public holiday) the child stays on 2026-09-11.

**With the extension.** For each month, the pilot day of its first lesson and the date the household reaches it. The
month's package must be published **before** that date:

| Lessons of | Eligible dates | First pilot day | Reached on | Publish by (end of day, Kinshasa) | Month exhausted on |
|---|---|---|---|---|---|
| 1–11 Sept (published) | 9 | 1 | 2026-12-12 | done | 2026-12-24 (day 9) |
| 14–30 Sept | 13 | 10 | 2026-12-25 | **2026-12-24** | 2027-01-12 (day 22) |
| October | 22 | 23 | 2027-01-13 | 2027-01-12 | 2027-02-11 |
| November | 21 | 45 | 2027-02-12 | 2027-02-11 | 2027-03-12 |
| December | 22 | 66 | 2027-03-15 | 2027-03-12 | 2027-04-13 |
| January 2027 | 19 | 88 | 2027-04-14 | 2027-04-13 | 2027-05-10 |
| February | 20 | 107 | 2027-05-11 | 2027-05-10 | 2027-06-07 |
| March | 23 | 127 | 2027-06-08 | 2027-06-07 | 2027-07-08 |
| April | 21 | 150 | 2027-07-09 | 2027-07-08 | 2027-08-06 |
| May | 20 | 171 | 2027-08-09 | 2027-08-06 | 2027-09-03 |
| June | 21 | 191 | 2027-09-06 | 2027-09-03 | 2027-10-04 |
| 1–2 July | 2 | 212 | 2027-10-05 | 2027-10-04 | **2027-10-06** (day 213) |

Owner points:

- At one lesson per weekday from 2026-12-12, the full 2026-2027 year ends on 2027-10-06, which is in the next school
  year. Covering it within the real school year would need a faster pace or a later first date; that is an owner
  decision, not made here.
- The pilot clock counts every weekday, holidays included: 25 December and 1 January advance the day.

## 5. What changed (commits `f3b08e66` and the review-fix commit; see `git log claude/v2-p10a-base`)

- **Migration `0033_v2_programme_school_year`.**
  - Same constraint name; bound changed from 62 to 366 days.
  - Hand-written around the drizzle-kit DDL, with a snapshot and journal entry (idx 33, `when` 1797700000000).
  - Before the change it checks that the existing row satisfies the new rule. After the change it checks the exact
    shape: the columns, the 4 constraint names and `pg_get_constraintdef`.
  - `SET LOCAL lock_timeout = '5s'`: a busy table fails the migration cleanly instead of queuing family reads. It is
    reset to `DEFAULT` as the last statement, so it does not apply to later migrations of the same batch.
  - Idempotent: a rerun is tested.
  - It writes no row.
  - Down script: `docs/v2-phase10a/rollback-0033.sql`. It refuses a window longer than 62 days and anything that is not
    exactly the reviewed 0033.
- **Application** (`programme.ts` `routeProgramme`; `family.ts` view and writes; `media.ts` grants).
  - The household window is narrowed per route to its last published date. Library, calendar and progress follow,
    because they read `view.date`.
  - « jour N sur M » counts the published dates.
  - A route with nothing published in the window keeps the 09-A behaviour.
- **Operator tool** (`programme-lib.ts`, `run-lib.ts`, `run.ts`).
  - `record` gains `--last-lesson-date` (at most 2027-07-02). Fix check MAJOR-1:
    - without it, `record` keeps the RECORDED last date (2026-09-11 when there is no row); it never resets an extended
      window silently;
    - it moves the last date earlier only with `--allow-shrink`;
    - a last date after 2026-09-11 / the recorded one needs the same published continuity as `extend` (or
      `--allow-unpublished`);
    - its outcome (dry run included) prints `previous` and the `proposed` row.
  - New `pilot-programme extend --last-lesson-date D --recorded-by … --reference … [--execute]`:
    - it changes only `last_lesson_date` (plus the trace columns);
    - it requires an existing row with first date 2026-09-01, and never shortens the window;
    - first date and `starts_on` stay as they are;
    - it locks the row `FOR UPDATE` and reads it back in the same transaction;
    - it refuses an unchanged date (`programme_unchanged`);
    - by default it requires CONTINUOUS publication (`programme_unpublished`, fix check MINOR-2). A pilot route is a
      (calendar version, grade) with at least one visible edition between 2026-09-01 and 2027-07-02. On every such
      route, every ELIGIBLE date of its published calendar after the current last lesson date (or 2026-09-11) up to the
      requested date must have a visible edition. The refusal gives the number of missing dates and the first one;
      `--allow-unpublished` overrides this explicitly;
    - gaps inside the 09-A window (MS 09-02, PS/GS 09-09) are not re-checked. A later excluded lesson, or eligible
      vacation days without a lesson, ARE reported. The owner then either publishes them, or extends deliberately with
      `--allow-unpublished` (the 10-A app shows that day as an empty day with the library open);
    - its outcome prints the previous row, the proposed row and `publishedThrough` (the earliest of the routes' latest
      visible dates, informational);
    - it runs as `teka_migrator` only;
    - a dry run is the default;
    - it is **allowed with the switches on**, because no household's day or reached date can change;
    - at 0032 a window longer than 62 days is refused with `programme_window`, before any change.
- **Verification tooling.**
  - `production-db.ts`: 0033 journal identity (hash `6f4d7da2…3f63`), tied to the 366-day rule, never accepted without
    0032.
  - `health.ts`: 0033 recorded as a migration with no catalog object of its own. This build runs on 0032 and 0033 alike.
  - Backup allowlist test: the reviewed 0033 tree state is accepted.

## 6. Production procedure (each step needs the owner's explicit authorization; values `<…>` filled at the time)

Follow the batch-2 pattern of `docs/v2-phase09b/BATCH-2.md` and `PRODUCTION-LOG.md`.

1. **Release build.**
   - Merge this branch into the release line.
   - Push for CI (`quality` workflow green).
   - Build the web image and the production-migrator image at the release SHA, as for 91922b75.
2. **AUTH-SIGN.** The owner signs the release record (`owner-sign-and-transfer.sh`, offline signing key) for the new
   SHA and image digests, then transfers it to WEB and checks `sha256sum -c`.
3. **AUTH-TOOL** (only if a kit file differs from 91922b75): install the kit files at the new SHA.
   **AUTH-TOOL-CONF**: point `compose.migrator.yaml` at the new SHA.
4. **AUTH-SNAP.** Run `teka-db-snapshot.service` and get the receipt `RECEIPT VALID` for the new dump digest.
5. **AUTH-LOAD.** `load … --offline-approval-sha256=<record> --dry-run`, then the real load.
6. **AUTH-RO-2 + AUTH-MIGRATE.**
   - Read-only precondition (review finding 5): as `teka_preflight`, `select grade_code, calendar_profile_version_id,
     max(assignment_date) from teka_v2_pilot.visible_edition where assignment_date between '2026-09-01' and
     '2026-09-11' group by 1, 2` must give 2026-09-11 for every route. Otherwise the clamp would move that grade's
     child back one date at deploy.
   - No backup or `pg_dump` may be running (finding 8: a long reader makes the migration fail on `lock_timeout`,
     which is a clean rollback).
   - The command: `teka-dbops.sh migrator <sha> --confirm=db-<12 hex> -- migrate --backup-sha256=<dump>
   --expect-final-tag 0033_v2_programme_school_year`.
   - Expected: applied 1, 34 recorded; `verify` clean; the programme row unchanged (2026-09-01 / 2026-09-11 /
     2026-12-12).
   - The running 91922b75 application works on 0033 unchanged.
   - Run it **outside the household's play hours** (fix check MINOR-5). While the ACCESS EXCLUSIVE lock on
     `pilot_programme` is held (milliseconds; at most the 5 s `lock_timeout` while waiting), every family request reads
     that table and waits. A request can fail transiently and the page needs a reload. No row is affected.
   - The exact `pg_get_constraintdef` text that 0033 checks (and that `verify` compares) is verified on the local
     PostgreSQL 17.12 only, not on production. A different deparse fails safe: 0033 raises and the whole migration is
     rolled back (nothing changed), or `verify` refuses. It never accepts a wrong rule.
7. **AUTH-DEPLOY.** `deploy <web image> <sha> --confirm=<12 hex>`, dry run then real.
   - `deploy` archives the V2 opt-in (V2 routes 404 until the next step).
   - Database switches, household, progress and history are untouched.
8. **AUTH-V2-ENABLE.** `v2-enable <web image> <sha> --confirm=v2-<12 hex>`, dry run then real. Edge check; the household
   sees V2 again (switches still on).
9. **No programme change yet.** The window stays 2026-09-01 … 11, which is what is published. `pilot-programme extend`
   would refuse a later date (`programme_unpublished`).
10. **AUTH-RO** check: the owner's account shows « jour N sur 9 » with the same lesson as before. App logs clean.
11. **Each month** (no release, no `record`), **before the date in section 4**:
    1. The signed-package publication with the batch-4 kit `docs/v2-phase10a/batch4/` (TD-93; the batch-3
       `owner-envelope.sh` names only the new manifest and production refuses it with `approval_mismatch`):
       `owner-transfer-b4.sh media`, a fresh DB snapshot, `owner-envelope-b4.sh`, `owner-transfer-b4.sh input`, then
       `publish` (README there, in French), plus
       media backup and coverage (B3-9). Prefer hours when the household does not play (finding 4: a publication can
       change the day under an open request; the page then needs a reload).
    2. **AUTH-PROGRAMME-EXTEND** (no owner envelope: a migrator-role command; only after the publish printed
       `published` and the media coverage is `covered: true`): `teka-dbops.sh migrator <sha> --confirm=db-<12 hex> --
       pilot-programme extend --last-lesson-date <last date of the package, e.g. 2026-09-30> [--allow-missing <pairs
       derived from the final package and confirmed by the production dry run, section 10.3>] --recorded-by <operateur>
       --reference "<décision>"` (dry run: check `proposed`, `coverage`, `publishedThrough` and `previous`), then
       `--execute`, then `verify`. The switches stay on.
    3. **Mandatory (fix check MINOR-4):** copy the printed `previous` row (`recorded_by`, `reference`, `recorded_at`,
       window, `starts_on`), the new row and the printed `coverage` (enrolled routes, grades, missing pairs) into
       `PRODUCTION-LOG.md` in the same entry. The table keeps only the latest provenance, so the log is the history.
       The same applies to every `record`.
    4. The household continues by itself. « jour N sur M » grows with the published dates.

    The former alternative (open the whole year once with `--allow-unpublished`) is **withdrawn** by the owner's TD-88
    decision: one `extend` per published package, with its own named missing pairs.

Programme re-record per month: **not needed**. `record` (switches off) is used only to change `starts_on` deliberately.

**Rollback.**

- Application: `rollback --confirm=rollback`, or redeploy 91922b75 + `v2-enable`. With the window extended, the 09-A code
  paces over calendar dates: days after the last published date become empty days. To restore the 09-A behaviour
  exactly:
  1. `switches --state off`;
  2. `pilot-programme record --starts-on 2026-12-12` with the 91922b75 migrator (writes 2026-09-01…11);
  3. re-activate with signed envelopes.
- Database: `docs/v2-phase10a/rollback-0033.sql` as `teka_migrator`, only after the window is back to 62 days or less.
- Note: the 91922b75 migrator `migrate` refuses a database that records 0033, because 0033 is not in its journal.

## 7. Tests (local, disposable databases)

- Typecheck (`tsc --noEmit`): 0 errors.
- Lint (`eslint --max-warnings=0 .`): clean.
- Unit, full suite: 1897/1897 (section 9).
- Integration:
  - programme suites plus `database`, `migrations` and `health-v2-objects`: 75/75 after the review fixes;
  - full suite: 1000 passed, 28 skipped, 0 failed (section 9).
- New cases:
  - Unit, on the real DRC calendar:
    - day 9 is 2026-12-24;
    - days 1..9 are identical with the 9-day window and the school-year window;
    - Friday 2026-12-25 is 14 September when the rest of September is published;
    - a late package on Monday 2026-12-28 skips 14 September;
    - gaps keep calendar pacing;
    - day 213 is on 2027-10-06.
  - Integration, MS household at pilot day 13 on the 11-date window:
    - it plays the last lesson;
    - `extend` runs with the switches **on**;
    - same day and lesson; the library is unchanged;
    - a replay creates a new run and the original completed row is byte-identical;
    - 12–30 September is published without 13 September: day 13 is an empty day, the library shows 1–12, the history
      session and the « terminé » status are kept;
    - day 14 offers and records 14 September; 15 September is refused (404);
    - another household starts at its own day 1.
  - Integration, `extend` refusals: no row, shortening, the role, and `programme_window` at 0032. A pilot day beyond the
    published dates stays on the last published date.
  - Integration, 0033 on a database holding a row:
    - rerun of 0032 + 0033 is a no-op;
    - `rollback-0033` refuses a window longer than 62 days, then restores the 62-day rule;
    - the 0032 down script still works after it; re-migrating applies 2.
- Python backup tests (`deploy/ovh/backup`, `db`, `web`): OK.

## 8. Authorizations needed (owner sentences)

1. « J’approuve la décision 10-A : le programme pilote suit les leçons publiées jusqu’à la fin de l’année scolaire
   2026-2027 (migration 0033, commande extend), sans nouvelle version de l’application pour chaque paquet mensuel. »
2. « J’autorise le push de la branche 10-A et la construction de la version <sha> pour la CI. »
3. « Je signe l’enregistrement de version <sha> (image web <id>, image migrateur <id>). »
4. « J’autorise la sauvegarde de la base avant migration et la vérification de son reçu. »
5. « J’autorise le chargement de la version <sha> sur WEB. »
6. « J’autorise la migration 0033 en production (`--expect-final-tag 0033_v2_programme_school_year`). »
7. « J’autorise le déploiement de la version <sha>, puis la réouverture de V2 (v2-enable). »
8. Each month, after the publication: « J’autorise l’extension du programme pilote jusqu’au <dernière date publiée>
   (commande extend, interrupteurs ouverts), avec les jours sans leçon suivants : <liste des paires>. » (Section 10.4
   gives the exact September sentence.)
9. Each month: « J’approuve la publication du paquet <mois> (paquet <sha>, médias <sha>) » and « J’autorise sa
   publication en production avant le <date de la section 4>. »

Owner decisions also requested:

- **Pacing after a stall (fix check MINOR-6).** The pilot clock never pauses. If a package is published after its
  section-4 date, the child jumps to its own pilot day N, and the days in between are skipped in the daily plan (they
  stay in the library, not recorded). The owner decides between:
  - accepting this;
  - using the `starts_on` lever (`record --starts-on <later date>`, switches off) to move the day back deliberately;
  - asking for a pause mechanism, which needs stored state (a new piece of work).
- Whether the full-year pace (ending on 2027-10-06) is acceptable.
- For each month with excluded lessons or lesson-less vacation days: whether to accept those named days with
  `--allow-missing` (section 10).

## 9. Results, review and what was not verified

Runs. Evidence is under `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-schedule/`.

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint --max-warnings=0 .` (`lint2.log`) | clean |
| Unit, full suite (after the review fixes) | 97 files, **1897/1897** passed |
| Integration, full suite (`full-integration/`, started before the review fixes) | 60 files passed, 2 skipped (lab-only); **1000 passed, 28 skipped**, 0 failed |
| Integration, after the review fixes (`run4-fixes/`): `v2-pilot-programme`, `production-programme`, `database`, `migrations`, `health-v2-objects` | **75/75** passed |
| Python `deploy/ovh/backup`, `deploy/ovh/db`, `deploy/ovh/web` unittest | OK (backup allowlist re-pinned to the final 0033 hash) |

Fresh-context review. One independent reviewer session read the diff of `f3b08e66`. It ran no tests and had no
production access. It covered learner history, household isolation, 0033 safety and `extend`. It found no BLOCKER and
no path that rewrites or loses learner rows. Household isolation and clamp consistency (view, writes, media, library)
were verified with no issue. Each finding and what was done:

1. **MAJOR. `extend` could open unpublished dates under an application without the clamp** (91922b75 or after a
   rollback), giving empty days.
   - **Fixed:** `extend` now refuses a date after the lessons published on every pilot route (`programme_unpublished`),
     unless `--allow-unpublished` is given explicitly.
   - The procedure is now one `extend` per published package.
   - Tested (unit and integration).
2. **MINOR. A late package skips days in the daily plan (the clock never pauses).**
   - **Accepted and documented** (section 3, section 4 deadlines). Owner decision requested.
3. **MINOR. Withdrawing a route's LAST published edition moves the clamp back.**
   - Effect: an in-progress run on that date leaves the daily plan; it stays readable in history; nothing is deleted.
   - **Accepted and documented here.** Withdrawals of the latest published lesson should be followed by its corrected
     edition, as in the existing correction flow.
4. **MINOR. A publication or `extend` can change the day between two statements of an open request** (404
   `lesson_not_offered`, then reload).
   - No row is rewritten.
   - **Documented:** publish outside play hours (section 6 step 11).
5. **MINOR. Deploy-time equality assumes every route's latest visible date is 2026-09-11.**
   - **Fixed in the procedure:** read-only precondition in section 6 step 6.
6. **MINOR. A route with nothing published in the window is not clamped.**
   - **Kept:** this is the 09-A behaviour.
   - With the default `extend` guard the window never exceeds what every route has published, so the case needs an
     explicit `--allow-unpublished`.
   - Not verified: that monthly packages bind to the household's enrolled calendar version (they do in 09-B, version 1;
     to be checked in the content workflow).
7. **MINOR. `extend` overwrote provenance without a trace and accepted an equal date.**
   - **Fixed:** equal date refused (`programme_unchanged`); the outcome prints `previous` and `publishedThrough` for the
     production log.
8. **NOTE. `SET LOCAL lock_timeout` lasted for the rest of the migration batch.**
   - **Fixed:** reset to `DEFAULT` as the last 0033 statement. The hash is now `6f4d7da2…3f63`, re-pinned in
     `production-db.ts`, `rollback-0033.sql` and the backup allowlist.
   - Precondition « no backup running » added to the procedure.
9. **NOTEs 9 to 13** (shape check, journal identity, isolation, history, `extend` concurrency): no defect. The
   untracked document and the test fix are committed with the fixes.

The review fixes themselves (the `extend` guard, equal-date refusal, lock reset) were verified by the tests above and by
this session only. They were not re-reviewed by a second fresh session.

Not verified:

- Anything in production: per-route published dates, PostgreSQL 17 deparse on the production server, running backups,
  the CI workflow, image build.
- The 91922b75 migrator against a 0033 journal (expected to refuse `migrate`, per its documented rule; not executed).
- Browser and e2e runs of the family pages with an extended window.
- `teka_db_recovery.py` replay of a 0033 database (only the allowlist unit tests were run).
- The local rehearsal tool `deploy/ovh/db/teka_pilot_programme.py` and `scripts/v2/phase05c-rehearsal/*.sh`. They still
  know only the 09-A window and 0032; they are not production paths.
- No human gate is closed. Educator, owner acceptance and supervised child checks are unchanged.

### Fix check of `b2c45afa..d515b606` (independent session) and corrections (commit after `d515b606`)

| Finding | Correction |
|---|---|
| MAJOR-1: `record` reset an extended window to 2026-09-11 and bypassed the guard | `record` keeps the recorded last date by default, shrinks only with `--allow-shrink`, needs the continuity guard (or `--allow-unpublished`) beyond 2026-09-11 / the recorded date, and prints `previous` + `proposed` (dry run too). Integration-tested |
| MINOR-2: the guard checked the earliest latest date, not continuity | Real continuity check on each pilot route's eligible calendar dates after the current last date (section 5). Integration-tested with a hole in the middle |
| MINOR-3: the guarded success path was untested | Integration: the shorter route wins (PS lacks 12 Sept although MS goes to 30 Sept), D = last continuous date accepted, D + 1 refused, a hole refused, the row unchanged after a refusal. Record cases in `production-programme.test.ts` |
| MINOR-4: provenance overwritten | Copying `previous` into PRODUCTION-LOG is a mandatory procedure step (section 6 step 11.3) |
| MINOR-5: lock while family reads; PG17 deparse | Section 6 step 6: outside play hours, transient ≤ 5 s; deparse unverified in production, fails safe |
| MINOR-6: pacing after a stall | Listed as an owner decision (section 8) |

Runs after the corrections:

- unit: 97 files, 1897/1897 passed;
- integration `v2-pilot-programme`, `production-programme`, `database`, `migrations`, `health-v2-objects`:
  76/76 passed (`run5-fixcheck/`);
- typecheck 0 errors; lint clean on the changed files.

These corrections were verified by tests and by this session only.


## 10. Phase 10-A closure (workstream PROGRAMME, branch `claude/v2-p10b-prog`): TD-88 and the empty day

Owner decisions of 2026-12-12: decision 10-A approved; the unpublished-day exception is allowed ONLY for the current
September extension, for the owner's household, and never as a permanent unrestricted exception; future continuity
checks use the actual enrolled routes plus explicit (grade, date) allowances (TD-88); the empty day says clearly that
no new lesson is available, keeps the library open and offers an earlier published lesson as revision.
Sections 1 to 9 above describe `--allow-unpublished` as it was; **this section supersedes them** where they differ.

### 10.1 The guard (`scripts/db/production/programme-lib.ts`)

- **Enrolled routes.** The distinct (calendar version, grade) of the OPEN `teka_v2.child_grade_enrollment` rows of
  ADMITTED pilot households (`pilot_household.revoked_at is null`), whose calendar version belongs to a PUBLISHED
  curriculum release (the routes the family code can serve). A route with no enrollment is ignored, whatever is
  published on it. Closed enrollments, revoked households and draft-release calendars are ignored.
- **Missing set.** Every (grade, date) such that the date is an eligible date of that route's calendar after the
  current last lesson date (or 2026-09-11; the 09-A window is grandfathered) up to the requested date, with no visible
  edition on that route that day. An enrolled route with nothing published contributes every such date.
- **Equality.** `--allow-missing` (repeatable, each value one pair or a comma-separated list) must EQUAL the missing
  set: an unlisted missing pair refuses (`programme_unpublished`, the pairs named), and a listed pair that is not
  missing refuses too (published since, outside the range, not an eligible date, or no enrolled route of that grade),
  so a stale list is caught. No enrolled route at all refuses (`programme_no_routes`). `record` follows the same rule
  when it moves the last date later, and refuses `--allow-missing` when the date does not move later.
- **Output.** Every `record` / `extend` that moves the date (dry run included) prints
  `coverage: {from, to, routes, grades, missing}` next to `previous` and `proposed`: the missing set goes into the
  production log.
- **Scope enforced in code (owner decision, review MINOR-D1):** an `--allow-missing` date after 2026-09-30 is refused
  before any connection (`ALLOWANCE_LAST`). A later month with unpublished days needs a new owner decision and a
  reviewed code change; until then such a month can only be extended up to its last continuously published date.
- **`publishedThrough` is informational** (the earliest of the enrolled routes' latest visible dates; null when an
  enrolled route has nothing visible). It is not a continuity bound: `coverage.missing` is the authoritative value.
- **`--allow-unpublished` is refused** with « withdrawn (TD-88): list each accepted unpublished lesson day with
  --allow-missing … ». Kept as a refusal rather than deleted so that an operator copying an earlier runbook line
  (ADDITIVE-REHEARSAL §4 step 6, this document's sections 6 and 8) gets a clear answer instead of « unknown argument ».
- **No file option.** The production path runs `run.ts` inside the migrator container (`teka-dbops.sh migrator`), which
  has no input mount; a host file would not be visible there, and adding a mount would change the pinned compose file.
  The list is therefore given on the command line (14 pairs for September, one comma-separated value).
- **How the enrollments are read.** `child_grade_enrollment` is under FORCE RLS; `teka_migrator` reads it only inside
  `teka_superadmin.begin_read()` … `end_read()` (the existing 0030 gate, same transaction, ended in `finally`), and only
  the distinct route keys: no child, household or user identifier leaves the query. A database without the 0030 gate
  refuses (`programme_routes`). Production is at 0032, so 0030 is applied. Not verified on production.
- **Known limits.** The archived state of a child (`public.child_profile`, not readable by `teka_migrator`) is not
  checked: an archived child's open enrollment still counts as a route (fail-safe direction: it can only add missing
  pairs, never hide one). Two calendar versions of one grade would share the same pair names (one calendar version
  today).

### 10.2 The empty day (application)

- `GET /api/v2/pilot/children/{childId}` adds `revision` when the day has no plan: the most recent EARLIER lesson of the
  child's current route that the library lists (same rules as the library: visible pointer, published release,
  approval, digest, contract, domain). `src/server/v2/pilot/library.ts` `pilotRevisionSuggestion`; wire:
  `pilotChildViewWire.revision` (refused with plans, on a disabled view, or with a date not before the day).
- Child home: « Pas de nouvelle leçon aujourd’hui. Tu peux rejouer « <titre> » pour t’entraîner. » and a « Rejouer »
  button to the library (`?mois=YYYY-MM&lecon=<id>`), where that card is shown and focused; Oka says « Pas de nouveau jeu
  aujourd’hui. On rejoue un jeu que tu connais ? ». Without an earlier lesson: « … Tu peux revoir des activités dans la
  Bibliothèque. »
- Parent zone: « Aucune nouvelle leçon n’est disponible pour ce jour. La Bibliothèque reste ouverte pour réviser : les
  jeux rejoués n’y sont pas enregistrés. » and « Révision proposée : « <titre> », leçon du <date>. Ouvrir dans la
  Bibliothèque ».
- Nothing new is recorded or served: the suggestion is a title and an id; the library still plays in memory only; the
  daily plan, the writes (`open` of the suggestion is 404 `lesson_not_offered`) and the media grants are unchanged.

### 10.3 The September extension: derive the list from the FINAL package, then verify it

The Sept-rest package may be rebuilt by the AUDIO workstream. The list is therefore derived from the package that is
actually published, never copied from this document:

1. Local, read-only, after the final package is built (`tsx` from the release worktree):

   ```
   npx tsx scripts/db/production/allow-missing-from-package.ts \
     --package <final package>/release/package.json [--grades <enrolled grades, default PS,MS,GS>]
   ```

   It refuses a package whose calendar is not the repository calendar (profile / version 1), an edition on a date that
   is not eligible or not after 2026-09-11, and prints the pairs (one per line) and the `--last-lesson-date … --allow-missing …`
   arguments. It assumes nothing after 2026-09-11 was published before this package (true for September).
2. Production dry run (AUTH-PROGRAMME-EXTEND, switches on) with exactly those arguments. **This is the verification:**
   the guard computes the missing set from the production database (enrolled routes, visible editions) and refuses
   unless it is EQUAL to the list. Expected `coverage.grades` = the household's enrolled grades; if a grade has no
   enrolled child, its pairs are refused as stale: rerun step 1 with `--grades <the grades named in the refusal>` and
   dry-run again.
3. **Owner approval of the exact printed set (review MINOR-D2):** the owner approves the `coverage.missing` printed by
   the successful dry run (sentence 10.4, with that list), not an earlier candidate list.
4. `--execute` with the same arguments, `verify`, then copy `previous`, the new row and `coverage` into
   `PRODUCTION-LOG.md`.

**Candidate list (package at `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content/release/package-sept-rest/release/package.json`,
25 editions, 2026-09-14 … 2026-09-30, derived 2026-12-12 with the tool above, all three grades):** 14 pairs, equal to the
14 excluded lessons of NEXT-PACKAGE §1 and to the r5 rehearsal's refusals (ADDITIVE-REHEARSAL §4).

| Grade | Missing dates (no edition in the package) |
|---|---|
| PS | 09-14, 09-15, 09-22, 09-30 |
| MS | 09-18, 09-29 |
| GS | 09-15, 09-18, 09-21, 09-23, 09-24, 09-25, 09-29, 09-30 |

Candidate command (dry run first; `--execute` after checking `coverage`; values `<…>` at the time):

```
teka-dbops.sh --root <ROOT> migrator <sha> --confirm=db-<12 hex> -- pilot-programme extend \
  --last-lesson-date 2026-09-30 \
  --allow-missing PS:2026-09-14,PS:2026-09-15,GS:2026-09-15,MS:2026-09-18,GS:2026-09-18,GS:2026-09-21,PS:2026-09-22,GS:2026-09-23,GS:2026-09-24,GS:2026-09-25,MS:2026-09-29,GS:2026-09-29,PS:2026-09-30,GS:2026-09-30 \
  --recorded-by <operateur> --reference "<décision du propriétaire, date>"
```

If the household does not have a child in each of PS, MS and GS, the list is shorter (step 2). PS 09-30 and GS 09-29 /
09-30 lie after the last published date of their route: the 10-A application clamps those routes to their last
published lesson, so the child never sees them as empty days; the pairs are still listed because they are calendar
days of the extended window without a lesson.

### 10.4 Owner sentences (replace sentence 8 of section 8 for September)

- « J’approuve la liste des jours sans leçon du paquet de septembre (14–30 septembre), telle qu’affichée par l’essai
  à blanc de la commande extend : <paires de coverage.missing>, pour mon foyer uniquement. »
- « J’autorise l’extension du programme pilote jusqu’au 30 septembre 2026 (commande extend, interrupteurs ouverts),
  avec exactement ces jours sans leçon (--allow-missing). »
- Later months: only « J’autorise l’extension du programme pilote jusqu’au <date> » when every enrolled route is
  continuously published (no `--allow-missing`). Unpublished days in a later month need a new owner decision first
  (the code refuses them).

### 10.5 Tests and review

Local only (PG17 test cluster 127.0.0.1:45530, disposable `teka_test_*` databases; evidence
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-prog/`): typecheck 0 errors, lint clean, full unit
suite, integration suites `production-programme`, `v2-pilot-programme`, `migrations`, `health-v2-objects`, `database`,
`v2-pilot-family`, `v2-pilot-library`, `superadmin-console`. One fresh-context reviewer session read the diff (no
BLOCKER / MAJOR); its confirmed minors were fixed (end_read error masking, September-only scope in code, owner approval of
the printed set, `publishedThrough` wording, tool date validation, fixture copy unchanged). Not verified: production,
browser / e2e runs of the empty day, the rehearsal script with `--allow-missing` (not re-run). Design of the flexible progression
(owner §4, not a blocker): `docs/v2-phase10a/FLEXIBLE-PROGRESSION.md`.
