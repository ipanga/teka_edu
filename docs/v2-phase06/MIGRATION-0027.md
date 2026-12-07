# Migration 0027: calendar-driven learning days (V2 Phase 06)

Status: **authored and rehearsed on disposable local databases only (2026-12-06). NOT applied to production.**
Owner authorization (2026-12-06): development and isolated testing of 0027 authorized; application to the production
database NOT authorized. Applying it anywhere other than a disposable `teka_test_*` database needs a separate,
explicit owner authorization for that action (`docs/DEVELOPMENT_WORKFLOW.md` §0.5).

Files: `src/server/db/migrations/0027_v2_calendar_learning_days.sql`, `meta/_journal.json` idx 27 (`when`
1797100000000), `meta/0027_snapshot.json` (0026 snapshot, new id chained to 0026, the dropped CHECK removed),
`src/server/db/schema/v2-pilot.ts` (CHECK removed). Emergency down script (not a migration):
`docs/v2-phase06/rollback-0027.sql`. Receipts: `docs/v2-phase06/evidence/m27/`.

Review status: tests and rehearsal by the authoring agent (not independent). One **fresh-context AI review** (static
reading only: no SQL or tests run by the reviewer) of the first version f6c990d found: (1, medium) missing range /
holiday / vacation dates cast to NULL and passed silently; (2, low) `::date` accepts non-ISO and special inputs such as
`today` (DateStyle-dependent, so not truly IMMUTABLE); (3, cosmetic) a `::regclass` cast in the precondition OR chain;
(4, info) `settings.academicYear` not bound to the version's year. All four were fixed in the final SQL (SHA-256 in
`evidence/m27/sql-sha256.txt`) and every rehearsal item below was re-run on fresh clones with that final file. The
reviewer verified no issue in: parity with `expandCalendar`, SECURITY DEFINER safety, trigger order and bypass paths,
the history validation, the 0026 guards, the app changes and the down script. The fixes themselves have not had a
second fresh-context review. No human review.

## 0. Review fixes (2026-12-07, Phase 06 review R-09 / R-13 / R-14)

* **R-09 (SQL change).** A new test found that an ISO-shaped but impossible vacation date (e.g. `2026-02-30`) passed
  silently under the default `recommend` policy (vacation dates were cast only under `exclude`, and holiday dates only
  for weekdays inside the range). `calendar_day_refusal` now casts every holiday and vacation date up front, so such a
  date refuses every day (`calendar_settings_invalid`), as the header always claimed. Confirmed on the pre-fix function
  (`teka_test_p06_final`: a learning day was returned) and covered by the integration test. New tests also cover
  `weekday_not_eligible` and `observed_holiday` as first reasons and the apply-time refusal
  (`tests/integration/v2-calendar-learning-day-apply.test.ts`: a stored Saturday assignment at 0026 makes 0027 fail with
  23514 and leaves the database at 0026).
* **R-13.** The 0027 header now points at the real rollback material (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md` § 4, this
  file § 3, `docs/v2-phase06/rollback-0027.sql`). The down script identifies 0027 by `created_at` **and** by the journal
  hash, which must equal the SHA-256 of the reviewed 0027 file (a unit test keeps the literal equal to the file). It also
  refuses explicitly, before any change, when fixture editions outside September exist.
* Second review R5 (2026-12-07): an inverted vacation (end before start) or an inverted range (start after end) now
  also refuses every day (`calendar_settings_invalid`); a one-day vacation stays valid (integration test).
* These changes alter the 0027 file, hence its digest: now `234eded0…2fab` (after R5); `64ca9e8f…5eda` after the first
  review fixes; `7aa41559…d34d` originally. Databases that
  applied the earlier file (`teka_test_p06_final`, the `teka_test_m27_*` clones) record the old digest and are refused by
  the down script; they are disposable. Re-rehearsal: `evidence/review-fixes/`.
* **R-14. `teka_v2.assignment_learning_day()` is SECURITY INVOKER.** It runs with the writer's rights and calls
  `teka_v2.calendar_day_refusal`, whose EXECUTE is held by the owner (migrator) only. A non-owner writer of
  `teka_v2.daily_assignment` therefore **fails closed with SQLSTATE 42501** (insufficient privilege) instead of skipping
  the rule. Today `teka_app` has no INSERT/UPDATE on that table, so the table privilege refuses first (also 42501); were a
  write ever granted, the function privilege would still refuse. Verified: `teka_app` and PUBLIC lack EXECUTE on the
  function and the trigger function is not a definer (integration test "is executable by its owner only"); the
  42501-on-grant path itself was not exercised (it would need a grant to `teka_app`).

## 1. Problem

0025 created `CHECK lesson_edition_pilot_window (extract(month from assignment_date) = 9)`; 0026 replaced it with
`content_origin = 'canonical' or month = 9`. Consequences:

* fixture editions were September-only, so every monthly package (December) needed a hand-widened CHECK on a
  disposable clone (`teka_test_v2_december_r2`, `local-window.sql`) or another migration;
* canonical editions and Phase 02 `teka_v2.daily_assignment` rows were bounded only by the academic year: a Saturday,
  Christmas or 1 January was accepted by the database (only the application pre-check refused it);
* the application carried three hard-coded month lists: `PILOT_WINDOW_MONTHS = ["09","12"]` (editorial),
  `FIXTURE_MONTHS` (fixture day) and `eligibleDates(expanded, "2026-09")` (fixture library).

## 2. Design

**Rule.** An assignment date is valid iff it is a *learning day* of the calendar profile version the row already
references: inside the version's configured `range`, an ISO weekday in `eligibleWeekdays`, not a statutory or observed
holiday, and (only under `defaultVacationPolicy = "exclude"`) not inside a vacation. Under the owner decision and the
reviewed DRC 2026-2027 configuration (`recommend`), vacation weekdays stay eligible; weekends and statutory holidays
are excluded. This is exactly `expandCalendar(config)` without household overrides
(`src/server/v2/planning/calendar.ts`), which the editorial pre-check, the family day and the library already use.

**Source of truth: a pure function over `settings`, not a normalized eligible-day table.** `calendar_profile_version.
settings` already holds the full reviewed `teka-v2-calendar/1` config (the importer stores `plain(pkg.calendar.config)`),
and the 0024 `content_guard` makes the row immutable (UPDATE refused, INSERT/DELETE only while its release is a draft)
and binds `settings_sha256 = teka_jsonb_sha256(settings)`. The rule therefore can never drift for a published version.
A normalized table would duplicate that data, need its own backfill, immutability and digest guards, and could
disagree with `settings`. The trigger also re-checks the digest before using the settings (fail-closed).

**Extensibility.** A new month needs nothing. A corrected calendar or a new academic year is a new reviewed calendar
profile version in a published release (the existing foundations / operator path); editions reference it and the same
rule applies. No migration and no disposable-database override is needed for future monthly packages.

**Objects (all owned by `teka_migrator`, `search_path = pg_catalog, pg_temp`, EXECUTE revoked from PUBLIC):**

| Object | Kind | Notes |
|---|---|---|
| `teka_v2.calendar_day_refusal(jsonb, date) → text` | IMMUTABLE plpgsql, invoker | NULL = learning day; else first reason in the TS order (`weekend`, `weekday_not_eligible`, `statutory_holiday`, `observed_holiday`, `vacation`) or `outside_calendar`, `date_missing`, `calendar_settings_invalid`. Fail-closed: unknown schema, missing or non-string range bounds, any date not matching `^YYYY-MM-DD$` (checked before every cast, so DateStyle and `today`/`epoch` never apply) or impossible (2026-02-30), a holiday that is not an object with kind statutory/observed and a date, a vacation without string start/end (vacation dates are format-checked but cast only under policy "exclude": an impossible vacation date such as 2026-12-32 is not refused under "recommend"; calendar settings are validated by the zod importer, the only writer besides the migrator — review MINOR-1), an empty weekday list or a weekday not an integer 1-7. |
| `teka_v2_pilot.edition_learning_day()` + trigger `lesson_edition_learning_day` (both triggers also refuse `calendar_unreadable`: digest mismatch, and `calendar_year_mismatch`: `settings.academicYear` ≠ the version's `academic_year_id`) | BEFORE INSERT OR UPDATE OF assignment_date, calendar_profile_version_id; **SECURITY DEFINER** | Like the 0025 `edition_guard`: the staff caller may not see the calendar row under the teka_v2 read policies. Fires after `lesson_edition_guard` (name order), so unknown/unpublished calendars and UPDATEs are refused there first. Raises 23514 `lesson_edition_learning_day`. This is the fifth teka_v2_pilot definer (test updated). |
| `teka_v2.assignment_learning_day()` + trigger `daily_assignment_learning_day` | BEFORE INSERT OR UPDATE OF …; invoker | Only the migrator writes daily assignments. Fires after `daily_assignment_content_guard`. Raises 23514 `daily_assignment_learning_day`. Keeps `teka_v2` free of definers. |
| `CHECK lesson_edition_pilot_window` | dropped | Replaced by the trigger for both origins. `lesson_edition_date_in_year` is kept. |

**Existing rows.** Before dropping the CHECK, a DO block counts every edition and daily assignment whose calendar is
missing, whose settings digest does not match, whose settings name another academic year, or whose date is not a
learning day; any count > 0 raises and the whole
migration (one transaction in the runner) rolls back. No `NOT VALID` semantics are needed: triggers do not re-check old
rows, and this explicit validation proves they all comply at migration time (rows are immutable afterwards).

**Preconditions.** Non-superuser/non-BYPASSRLS migrator; 0026 present (release schema, the 0026 CHECK still there);
0027 function absent ("applies on top of 0026 exactly once"); readiness marker still `0023_production_purpose`
(unchanged by 0027).

**Unchanged guards.** No policy, grant, table or column is added or changed. The 0025 edition guard (published
references, effective date, sequential immutable versions, digest), the 0025 event/pointer/attempt guards, and the 0026
origin guard, canonical approval guard, household admission, invitation limit and release switches are untouched
(catalog diff in §4, evidence `catalog-diff-0026-0027.txt`: only the three functions, two triggers, the dropped CHECK,
the table comment and the journal row differ).

**Late enrollment, catch-up, history.** The rule fires only when an edition or an assignment row is written. Reads,
attempts (they reference editions by FK) and the library are not constrained by it. The application library now lists
fixture editions of every month of the calendar version (from the enrollment start date) instead of September only;
the canonical library already listed every eligible day of the year (optional catch-up before a late enrollment).

**Application changes (one source of truth with the DB rule).**
* `learningDayRefusal(config, date)` in `planning/calendar.ts`: the TS mirror (built on `expandCalendar`); parity with
  the SQL function is checked day by day in `tests/integration/v2-calendar-learning-day.test.ts`.
* `editorial.ts`: `PILOT_WINDOW_MONTHS` / `inPilotWindow` removed; the existing calendar pre-check
  (`not_a_learning_day:<reasons>`) is the only date rule; the 0027 constraint maps to 422 `not_a_learning_day`
  (the 0026 constraint name stays mapped for an app running against a 0026 database).
* `fixture-day.ts`: any ISO date of the fixture academic year (1 Sept 2026 – 31 Aug 2027); eligibility stays with the
  route's calendar (`pilotDayFor`).
* `library.ts`: fixture scope is every eligible day (no `"2026-09"` filter).
* Not changed: `PILOT_FIXTURE_ACADEMIC_YEAR` / profile id constants (a new academic year still needs an app
  configuration change for the *fixture pilot* routes; the canonical path reads the enrollment's calendar version);
  the authoring reference package (`authoring.ts`, a September content scope, not an eligibility rule).

## 3. Rollback stance

Consistent with `docs/v2-phase05c/PRODUCTION-RUNBOOK.md` § 4 ("Migrations are forward only"): a defect in 0027 is
fixed by a reviewed forward migration. An **application** rollback is safe: the previous build (dc389d9) runs unchanged
against a 0027 database (evidence item 7; it keeps its own stricter month list, so it simply cannot draft outside
September/December). `docs/v2-phase06/rollback-0027.sql` is an emergency down script, rehearsed only on a disposable
clone, kept for an explicitly owner-authorized database rollback: it restores the exact 0026 catalog and removes the
journal row, and it **refuses** (whole transaction) when a fixture edition outside September exists, because the 0026
CHECK would not hold. In a canonical database fixture editions cannot exist (0026 origin guard), so that refusal can only
occur in fixture databases.

## 4. Evidence (rehearsal 2026-12-06, local test cluster 127.0.0.1:45530, PostgreSQL 17)

Clones of `teka_test_phase05b_candidate` (fixture class, 27 migrations, 69 September editions, 440 attempts, 4227
attempt events) made with `pg_dump -Fc | pg_restore --single-transaction` (row counts verified equal):
`teka_test_m27_main`, `teka_test_m27_badhist`, `teka_test_m27_rollback` (a first clone `teka_test_m27_a` was dropped:
its name is too short for the disposable-name pattern, so it read as purpose `closed`). The whole table was first run
with f6c990d's SQL, then the three clones were dropped and re-created and every item re-run with the final SQL after
the review fixes; the receipts are from that second run only (first-run logs kept locally in `superseded-v1/`). Scripts and verbose logs:
`/private/tmp/teka-m27-run/` (not committed). App: standalone `next build` of this branch (Node 24.23.0) on
`http://localhost:4394`, `TEKA_ENV=ci`, `TEKA_V2_FOUNDATION=fixture`, `TEKA_EDITORIAL_FEATURE=fixture`, media root
`/private/tmp/teka-v2-december.4UZ7zd/media-v2`.

| # | Requirement | Command / method | Result |
|---|---|---|---|
| 1 | Apply 0027 on a fresh clone | `tsx scripts/db/migrate.ts` (repo runner: local guard, teka_migrator, one transaction) on `teka_test_m27_main` | **PASS** `applied 1 new migration(s); 28 recorded in total`; journal max `when` 1797100000000; marker still `0023_production_purpose`; editions/attempts/visible md5 identical before/after (`state-before-main.txt`, `state-after-main.txt`) |
| 2 | Repeated application | runner again; then the SQL file directly with `psql -1` | **PASS** runner `applied 0`; direct SQL refused `migration 0027 applies on top of 0026 exactly once` (exit 3), state unchanged (`migrate-main-2.txt`, `reapply-sql-direct.txt`) |
| 2b | Ineligible history refuses the migration | clone `teka_test_m27_badhist`, a fixture edition inserted on Saturday 2026-09-05 (allowed by 0026), runner | **PASS** runner failed on the validation block, exit 1; state (journal 27, CHECK, triggers) unchanged (`migrate-badhist.txt`) |
| 3 | Historical September records valid and readable | migration validation (0 ineligible of 69); family API + library page as the fictional family, fixture day 2026-09-03 and 2026-12-02 (`family-read.mjs`) | **PASS** 3/3 children: daily view 200 with the existing September run (history 5/3/3); library 200; on 2026-12-02 the library lists 22 September dates + 2 December dates (catch-up across months) (`family-read-new-*.json`) |
| 4 | Publish all 66 December lessons, no override | `docs/v2-december/tools/publish-december.mjs` plan + `--publish`, batches 1-5, fictional editorial owner seeded in the clone via sign-up, Mailpit email verification and TOTP (same flow as December r2) | **PASS** 12+15+15+12+12 = 66/66 published and verified; 66/66 content digests equal the r2 receipts; DB: 66 December editions, 66 visible, 22 dates × 3 grades, 0 ineligible; CHECK absent, no manual SQL (`publish-receipts/`). An attempt was then opened on 2026-12-02 PS: 201 (`family-open-new-1202.txt`) |
| 5 | Invalid dates refused | (a) DB rule as the table owner, one rolled-back transaction (`db-invalid-dates.sql`); (b) editorial API as owner (`editorial-probe.mjs`) | **PASS** (a) refused 23514 `lesson_edition_learning_day`: 2026-12-25, Sat 2026-12-26, Sat 2026-09-05, 2027-01-01, 2027-01-04, 2027-07-05 (outside); 2026-08-31 refused by the 0025 guard; accepted: 2026-12-24 (vacation, recommend), 2027-03-15, 2026-12-08. A version whose settings say `academicYear` 2027-2028 on a 2026-2027 row: refused `calendar_year_mismatch`. A second calendar version (new release, extra holiday 2026-12-08, `exclude` policy, published through `teka_v2.publish_release`): 2026-12-08 and 2026-12-23 refused on v2 while 2026-12-08 is accepted on v1; daily assignments on v2 refused for 2026-12-08 / 2026-12-24 / Sat 2027-01-16 (`daily_assignment_learning_day`), 2026-12-09 accepted; UPDATE of a date refused by the 0025 immutability guard; 0 rows left after ROLLBACK (`db-invalid-dates.out`). (b) 422 `not_a_learning_day:statutory_holiday|weekend`, `date_outside_year`/`outside_calendar`; March 2027 draft 201 (no month list) (`editorial-probe.json`) |
| 6 | Unauthorized publication refused | API: anonymous, family adult, wrong reviewed digest, cross-site, production scope, then the owner's legitimate publication as control; DB: canonical-origin edition in the fixture DB; `teka_app` publication without staff context | **PASS** 401 `unauthenticated`, 403 `forbidden` (family adult: `family-publish-check.txt`; inside `editorial-probe.json` that row shows 401 because the family sign-in hit the auth rate limit 429 in that run, so the separate check was repeated after the window), 409 `version_conflict`, 403 `origin_mismatch`, 422 `validation_failed`; drafts stayed `draft`, then the owner published one (201) as the control. DB: 23514 `teka_v2_release_origin`; `teka_app`: RLS violation on `edition_event`. Canonical "unapproved publication" (approval guard) is covered by `tests/integration/v2-release.test.ts` (canonical_rehearsal database, all 28 migrations), see item 8 |
| 7 | Application rollback | standalone build of the Phase 06 candidate dc389d9 (no 0027 src change) against `teka_test_m27_main` at 0027 with December content | **PASS** family daily view/library 200 on 2026-09-03 and 2026-12-03; opening the 2026-12-03 PS lesson 201; editorial: a December draft created and published by the owner, the same unauthorized refusals; its own month list still refuses January/March (old behaviour, harmless); no server error in its log (`*-candidate-*.json/txt`) |
| 7b | DB down script (emergency only) | clone `teka_test_m27_rollback`: catalog dump, runner (0027), `psql -1 -f rollback-0027.sql`, catalog dump, runner again | **PASS** catalog after down is byte-identical to the 0026 dump (constraints, function bodies/ACLs, triggers, policies, table comment, journal 27); re-applying 0027 gives a catalog identical to the first application. On `teka_test_m27_main` (December fixture editions present) the down script is refused by the restored CHECK and rolled back (exit 3, still at 28) (`down-rollback.txt`, `down-main.txt`, `catalog-diff-0026-0027.txt`) |
| 8 | Integration suite | `npm run test:integration` (scripts/test/run-redacted.ts) on the files covering 0024-0027 (each creates and drops its own `teka_test_<label>_<hex>` database) | see §4.1 |
| — | Unit / typecheck / lint | `npm run -s test:unit`, `typecheck`, `lint` | **PASS** unit 62 files / 1531 tests (1523 before; the 11 `inPilotWindow` tests removed, new fixture-day / learning-day / snapshot-chain tests added); typecheck and lint exit 0 |

### 4.1 Integration runs

Repository runner `npm run test:integration` (`scripts/test/run-redacted.ts`, Vitest integration project, local test
cluster, admin URL on `postgres`), each file on its own `teka_test_<label>_<hex>` database created and dropped by the
helper (database list before/after compared: nothing left behind).

| Run | SQL | Files | Result |
|---|---|---|---|
| full suite | f6c990d (pre-review) | 50 | 906 passed, 21 skipped, **1 failed**: `mail-outbox` "real local Mailpit inbox" (`abandoned_not_accepted`), because the rehearsal had stopped the Mailpit container; it passed in the run below with Mailpit up |
| targeted | final | v2-calendar-learning-day (new), v2-pilot-storage, v2-foundation-sql, v2-foundation-lookup, database | **78/78 passed** |
| targeted | final | v2-pilot-editorial, v2-pilot-library, v2-pilot-family, v2-release, v2-foundation-enrollment, v2-foundation-import, migrations, production-purpose, mail-outbox | **167 passed, 21 skipped**: production-purpose "dedicated disposable lab cluster" blocks need a separate lab cluster and were skipped by the suite (as before 0027) |
| full suite | final | 50 | **907 passed, 21 skipped, 0 failed** (49 files passed, production-purpose lab-cluster blocks skipped; Mailpit up) |

Test changes needed by 0027 (each a fixture that relied on the old behaviour, not a weakened assertion): calendar fixtures
in v2-pilot-storage / v2-foundation-sql used a non-calendar `teka-calendar-settings/1` JSON (now a real
`teka-v2-calendar/1` config); v2-foundation-lookup stored a Saturday assignment to prove it is hidden, which the database
now refuses (asserted); the October "outside_pilot_window" refusals became weekend / holiday refusals; v2-pilot-library's
"invalid fixture day" uses 2027-09-01 and also asserts October lists earlier editions; journal counts 27 → 28; the
pilot definer list gains `edition_learning_day`; the rollback catalog test also drops the two teka_v2 objects.

## 5. Not tested / open

* **Production**: nothing applied, nothing inspected. A production application needs its own owner authorization, the
  signed-operator path of the runbook, and a read-only check first that every existing production edition and
  assignment complies (the migration refuses otherwise).
* One fresh-context AI review only, of the first version; the fixes were not re-reviewed by a fresh context.
* Browser play of December lessons on this branch was not re-run (r2 Chromium/WebKit evidence predates 0027; the
  player code is unchanged).
* The canonical approval guard after 0027 is evidenced only by the integration suite, not by the rehearsal clone (the
  clone is a fixture-class database).
* Household calendar overrides (`exclude` vacation policy per household, dated exceptions) are runtime choices and are
  intentionally not part of the database rule (the rule uses the version's default policy).
* Integration databases are named `teka_test_<label>_<hex>` by the repository helper, not `teka_test_m27_*`; they were
  created and dropped by the suite itself.
* Clones left in place for inspection: `teka_test_m27_main`, `teka_test_m27_badhist`, `teka_test_m27_rollback` (see
  final report for their status).
