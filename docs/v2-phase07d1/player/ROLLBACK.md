# Phase 07-D.1 player/compat stream: rollback compatibility (TD-32)

Status: implemented and demonstrated on LOCAL DISPOSABLE databases only. Nothing was deployed. Nothing ran against
production. Production never received 07-D or 0031.
Self-review only. A fresh-context review is still required (CLAUDE.md: migration and release change).

## 1. The defect (TD-32)

When the 07-D application passes an activity "without a result" (`skip / audio_unavailable`), it writes the fact
into `teka_v2_pilot.lesson_attempt.progress` in three places:

- `progress.notAssessed`
- `snapshot.transition = "skip"`
- `summary.activitiesNotAssessed` / `activitiesAssessed`

The 07-C reader (v2-phase07c-candidate, build 20be153, `src/server/v2/pilot/family.ts`) parses `progress` with
`z.strictObject`, and its transition enum has no `skip`. Any lesson view that touches such a run therefore answers
HTTP 500 after an application rollback to 07-C.

The summary keys are harmless to 07-C, which reads the summary only through SQL `->>`.

## 2. Strategy: backward-compatible data evolution, plus an enforced preflight for the rows already written

### What 07-D.1 writes

| Data | 07-D.1 behaviour |
| --- | --- |
| `progress` | Always the exact 07-C shape `{schema, run, snapshot{sequence, activityIndex, stage, lastResult, transition ∈ start\|answer\|advance}}`. A skip is stored as transition `advance` with `lastResult null`. |
| Not-assessed fact | One row in the new side table `teka_v2_pilot.attempt_not_assessed`, per run and activity index (migration 0031). The row is tied to the exact revision and sequence of the skip transition. |
| `summary` | Unchanged: `activitiesNotAssessed` / `activitiesAssessed`, harmless to 07-C. |
| Reader | Tolerant of unknown fields (`z.object`, an unknown transition reads as null). It merges the side rows with any legacy `progress.notAssessed`. |

### Legacy rows written by 07-D

- They are never rewritten. A migration could not rewrite them anyway: FORCE RLS hides the household zone from the
  migrator, and finished rows are immutable.
- 07-D.1 reads them.
- A legacy in-progress run continues in its own shape. Its later skips go into `progress`, not into the side
  table, so one run never mixes the two sources.

### Why not a data rewrite

Rewriting learning records is forbidden by the owner order. The database also makes it impossible: FORCE RLS
without any migrator policy, and the `attempt_guard` immutability of finished runs.

### What 07-C still cannot read

The legacy 07-D rows. Hence the enforced preflight (§4) and the supported rollback target (§5).

### Migration 0031 (`src/server/db/migrations/0031_v2_not_assessed.sql`, SHA-256 `d436cf7c…6034d`, journal `when` 1797500000000)

**Preconditions.** It runs as a non-superuser, applies exactly once, and only on top of 0030. The readiness marker
stays at 0023.

**Table `attempt_not_assessed`.**
- Primary key `(attempt_id, activity_index)`.
- Foreign key to `lesson_attempt (id, household_id, child_id)`, ON DELETE CASCADE.
- Unique `(attempt_id, revision)`.
- CHECKs on index, key format, sequence, revision and reason.

**Guard trigger.** On INSERT the row must match the attempt as the caller can read it under RLS:
- same revision
- `cursor = index + 1`
- snapshot sequence equal, transition `advance`, no result, no legacy `notAssessed`
- the edition's activity at that index has that key and is not guided practice

Rows are immutable: UPDATE is refused and TRUNCATE is refused.

**RLS and grants.** RLS is enabled and FORCED, with the same policy family as 0025:
- `ctx_required`, `pilot_gate` and `release_household` (all restrictive)
- `read` (`teka_rls_can_read_child`)
- `record_insert` (`teka_rls_can_record_child`, `recorded_by` = context user)

Grants: teka_app gets SELECT plus column INSERT. Nothing is granted to PUBLIC.

**`teka_v2_pilot.rollback_compat_counts()`.** SECURITY DEFINER, migrator only, counts only.
- It reads through two `FOR SELECT TO teka_migrator` policies. They are gated by `compat_reading()`, which is true
  only while a GUC equals the current transaction id. The function sets the GUC itself and clears it afterwards.
  This follows the 0030 `teka_superadmin.reading()` pattern.
- It returns `runs`, `unreadableBy07c {in_progress, completed, ended}`, `runsWithNotAssessedRecords`,
  `notAssessedRecords` and `completedNothingAssessed`.
- Integration test: outside the function the migrator sees 0 attempts and 0 side rows, even with a forged GUC.

**Self-check.** The migration verifies its own catalog result: 7 tables, the ACLs, 19 functions in teka_v2_pilot,
and the unchanged marker.

**Down script.** `docs/v2-phase07d1/player/rollback-0031.sql`, for disposable or local use only. It refuses unless
all of the following hold:
- the role is a non-superuser migrator
- the database is exactly at 0031 with the reviewed hash
- zero not-assessed records exist
- nothing outside 0031 depends on its objects

It never discards a learning record. Exercised on disposable clones (§6).

## 3. Deployment order

1. Apply 0031. The database moves to the new head.
   - 07-C keeps working on it, because it ignores the table (demonstrated, §6 B2).
   - The 07-D DB tools accept it, because there is no new schema and the schema sets are unchanged.
2. Deploy the 07-D.1 application. It needs the table, because its reads join it.

Never deploy 07-D.1 code on a database without 0031: every pilot read would fail.

Phase 08 (R04/R05): for production this means one migrator run 0024 → 0031 (8 migrations, `--expect-final-tag
0031_v2_not_assessed`) before the application deploy (`docs/v2-phase07c/ops/README.md` § 1.1). The 08 build's
production readiness now enforces it: it is not ready unless one catalog object of each migration 0024–0031 exists
(`src/server/health.ts` `V2_REQUIRED_OBJECTS`).

## 4. Enforced preflight before any application rollback to 07-C

Scope (Phase 08, R09): this preflight protects a rollback to a **07-C** application only. A rollback to the exact V1
image does not need it (V1 reads no V2 table) and production has no entry point for it (`teka-dbops.sh` runs only the
migrator CLI and `v2-release.ts`); it becomes a production need only if a 07-C build is ever a production target.

`scripts/v2/rollback-preflight.ts`. It runs as the migrator in a READ ONLY repeatable-read transaction and makes one
call to `rollback_compat_counts()`. It prints one JSON line with counts and reasons only, never the DSN.

| Exit | Verdict | When |
| --- | --- | --- |
| 0 | safe | No run unreadable by 07-C. Not-assessed facts are either absent or acknowledged with `--accept-not-assessed-hidden`. |
| 2 | refused_unreadable | Any run in the 07-D shape (in progress, completed or ended). Acknowledgement does not lift this. Roll forward instead. |
| 3 | cannot_verify | 0031 is absent, or the counts are unrecognised. Fail-closed. |
| 4 | refused_needs_acknowledgement | Side records exist, or completed runs that assessed nothing exist. 07-C would show « terminé » and no separate counts. The records are kept. After rolling forward, only the per-run history shows them again: a run *finished under 07-C* keeps the 07-C summary (skipped activities counted in `activitiesCompleted`, no `activitiesNotAssessed`), so library, calendar and progression show it as completed (fresh review MINOR-2). |
| 1 | usage or connection error | |

## 5. Supported rollback target

**Application rollback from 07-D.1 to the immutable 07-C artifact (20be153), database left at 0031.**
- It is supported when the preflight exits 0, possibly after an owner acknowledgement.
- It is refused whenever a 07-D-shaped run exists.

**Production.** 07-D was never deployed, so zero 07-D-shaped rows exist there. If 0031 is applied before 07-D.1 is
deployed, production can only ever hold rows that 07-C reads.

**Local databases.** The QA clone `teka_test_p07b1_qa` (and every clone of it) DOES contain a real 07-D row: one
completed run, written by the 07-D build during the 07-D QA e2e run. On it an application rollback to 07-C is
refused for good; the remedy is to roll forward, or to re-clone. The owner-preview database itself was not inspected
(out of scope). It may hold 07-D rows if the owner played a 07-D build and a sound failed. Run the preflight there
before any rollback.

**Database rollback.** Removing 0031 with the down script is possible only while there are zero not-assessed records.

**V1.** Not involved. No V1 table changes. Both applications serve V1 mode on a 0031 database (§6 B6).

## 6. Demonstration with real persisted records (local disposable clones)

**Setup.**
- Tools: `docs/v2-phase07d1/player/tools/{instance.sh, rollback-driver.cjs}`. Own ports 4720 to 4723.
- Databases: `teka_test_p07d1_player_rb` and `rb2`. They were cloned with `pg_dump` from the QA clone
  `teka_test_p07b1_qa`, while holding the shared e2e lock. The owner-preview database was never touched.
- Builds: 07-D `243202a`, 07-C `20be153`, and 07-D.1 `09ecedb` (built from commit 09ecedb on a clean tree).
- Script and log: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/player/rollback/`
  (`rollback-demo.sh`, `demo.log`, `demo-summary.txt`, receipt `demo.exit`: `demo exit=0`).
- An earlier attempt was invalid: its driver did not replay completed runs, so no skip was written. That attempt is
  kept in `rollback/attempt1-invalid/`.

### Scenario A (`rb`): the database at 0030 holds real 07-D rows

| Step | Observation |
| --- | --- |
| A0 | The source already holds one completed 07-D row: PS, 2026-10-14, `progress.notAssessed ["ps1014-1"]`, written by the 07-D build. Its activity is VIV.BODY, which is visual. |
| A1 | Preflight before 0031: exit 3, cannot_verify. |
| A2 | The 07-D build replays the PS and MS lessons of 2026-12-01, starts them and skips once. Both skips applied. The stored progress has `"transition": "skip", "notAssessed": [...]`. |
| A3 BEFORE | 07-C on 2026-12-01: PS child view **500**, MS child view **500**, untouched GS **200**. 07-C on 2026-10-14: PS lesson session **500**. |
| A4 | 0031 applied: 32 journal rows, last hash `d436cf7c…`. |
| A5 | Preflight: exit 2 refused_unreadable `{in_progress: 2, completed: 1}`. The acknowledgement flag still gives exit 2. |
| A6 | 07-D.1 build: PS and MS views **200**. Snapshot `transition skip, notAssessed [...]`: the legacy rows are readable. The 2026-10-14 PS view is **200**. |
| A6b | 07-D.1 skips GS once. Stored progress is the 07-C shape (`transition advance`, no notAssessed) plus 1 side row. |
| A7 AFTER | 07-C: GS (the 07-D.1 record) **200**. PS (the 07-D record) still **500**, so the preflight refuses: exit 2, counts `notAssessedRecords 1`. |

### Scenario B (`rb2`): 0031 applied before 07-D.1, no 07-D application run

| Step | Observation |
| --- | --- |
| B1 | Preflight: exit 2. The source's real 07-D row from 2026-10-14 is present, so this database cannot be rolled back. This is correct and is the expected result. |
| B2 | 07-C runs on the 0031 database: GS **200**. |
| B3 | 07-D.1 skips PS and MS. Progress is the 07-C shape plus 1 side row each. |
| B4 | Preflight counts `notAssessedRecords 2, runsWithNotAssessedRecords 2`. Still exit 2 because of the 07-D row. |
| B5 | 07-C reads the 07-D.1 records: PS **200**, MS **200**, transition `advance`, no not-assessed shown (the documented loss of meaning). |
| B6 | V1 mode (V2 off) on the 0031 database: 07-C `/connexion` 200, 07-D.1 `/connexion` 200. |
| B7 | Down script: refused, "not-assessed learning records exist", exit 3. |

### Down script on `rb3` (no records)

Sequence: 0031 applied, then down (exit 0, back to 31 journal rows, objects removed), then re-applied, then down
again (exit 0). At 0030 the down script refuses with "not exactly at migration 0031".

Log: `rollback/down-script.log`. An earlier version of the dependency guard wrongly refused, because it missed
`pg_attrdef`. The guard was fixed and rerun.

### Exit 0 and exit 4 paths

The "safe" (exit 0) and "acknowledgement" (exit 4) verdicts could not be shown on these clones: every local clone
holds the real 07-D row. They are covered by the unit tests (`tests/unit/v2-p07d1-assessment.test.ts`,
« TD-32 rollback preflight ») and by the integration counts (`tests/integration/v2-pilot-family.test.ts`).

## 7. DB-tool impacts

**`scripts/db/production/production-db.ts`.**
- New pin `V2_NOT_ASSESSED_MIGRATION = {createdAt 1797500000000, hash d436cf7c8a191477db9af71436e95079370920cd4de88ad662c57f4abe86034d}`.
- New facts `notAssessedJournal` and `notAssessedTable`.
- New issues:
  - a stray table without the reviewed 0031
  - 0031 recorded without its table
  - an unreviewed 0031 hash
  - 0031 recorded without the reviewed 0030

Tests: `tests/unit/production-db.test.ts` « attempt_not_assessed tied to the 0031 journal row ».

**07-D tools on a 0031 database.** Not exercised. By analysis they accept it: the schema set is unchanged and they
do not inspect tables.

**`tests/unit/production-purpose.test.ts`.** The runbook journal pin moves to `0031_v2_not_assessed`. The production
runbooks themselves are unchanged (they still pin 0027 until an owner-authorized release).

**For the release stream.** 0031 must be rehearsed (apply, verify, down on a disposable clone) before any adoption.
`docs/v2-phase07b1/qa/tools/play-day.cjs` and `tests/e2e-pilot/support/play.ts` now wait for the instruction to be
heard on audio-dependent activities: 318-day runs need this version.

## 8. Fresh-context review (one read-only reviewer session, 2026-12-09)

Result: no critical and no major finding; six minor findings. What the review covered: the diff 9751441..8f6ff4d of
0031, family.ts, library.ts, the down script, the preflight, production-db.ts and the player gate. It ran no test
and no database.

Addressed in the third commit (tests and docs only; 0031, its hash and the 8f6ff4d build are unchanged):

- **M1.** The gated compat policies are not a confidentiality boundary against the migrator. A migrator session that
  sets the GUC to its own transaction id reads the rows, exactly as with 0030's `teka_superadmin.reading()`. The
  migrator owns these tables and could disable RLS anyway. The claim and the integration test title are corrected.
  teka_app has no path through these policies.
- **M4.** The down script now takes ACCESS EXCLUSIVE locks on both tables before counting.
  Re-run (`rollback/down-script-lock.log`):
  - The lock block executes.
  - It refuses correctly while records exist (rb3 and rb4: exit 3).
  - Not re-shown after this change: the success path on a database with zero records. It was shown before the
    change (`down-script.log`), and every local 0031 clone now holds records.
- **Documentation.** The pin test reference in the down script is corrected.

Open (recorded for the coordinator, not fixed here):

- **M2.** The 0031 guard accepts a side row for an activity that was answered correctly and then advanced. On the
  stored row a skip and a correct advance look identical. The guard also does not check the audio-dependent class.
  Only raw SQL as teka_app could do this; the application inserts side rows only on its own skip path. It is a
  defence-in-depth gap. A fix needs either a revision-level record of the transition type or a class check in SQL.
- **M3.** The "unreadable by 07-C" predicate does not re-check:
  - the `schema` literal
  - the `run` range
  - integer types
  - the JSON string `"null"`

  No application version writes these, so in practice it is not fail-closed only for hand-made rows.
- **M5.** `lockAttempt` (SELECT ... FOR UPDATE at READ COMMITTED) can return a stale not-assessed list after waiting
  on a concurrent skip. Effect: a resend can show one fewer « non évaluée » mark until the next reload. Stored data
  is never wrong. Fix: re-read the side rows after the lock.
- **M6.** A client-only edge: a router refresh that switches to another run at the same activity, without a
  stop or a play in between, could carry the "heard" marker over.
- **0031 self-check.** It does not assert the roles and conditions of its two migrator policies.

### Second fresh-context review (merged tree, 2026-12-09), open items

- **MINOR-2** (above, §4 exit 4): a run finished under 07-C after an acknowledged rollback stays « completed » in the summary-based views after rolling forward. Documented; a code fix (derive counts for completed runs from the side rows in `library.ts`) is deferred.
- **MINOR-5**: `rollback_compat_counts()` has no sanity check against an empty read. If a future restrictive policy applying to all roles hid the rows from the migrator's counting policy, every count would be 0 and the preflight would say "safe". Mitigation until fixed: before any rollback, compare the preflight's `runs` with `select n_live_tup from pg_stat_user_tables where relname = 'lesson_attempt'` (approximate, must not be far above `runs`). A self-check that the migrator policies exist is deferred.
- M2, M3 confirmed independently; M5, M6 still open.
