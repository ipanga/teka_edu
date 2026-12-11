# Phase 09-A: date-independent pilot access (DRAFT, app stream)

Status: implemented and tested LOCALLY only. Nothing deployed, migrated, activated or published. V2 stays disabled
by default. Migration 0032 has NOT been applied to any production or preview database.

## 1. Behaviour before this change (measured in code and the integration suite)

The canonical clock (`src/server/v2/release/clock.ts`) answered the household's real civil date
(Africa/Kinshasa or Africa/Lubumbashi). On 2026-12-11 an admitted pilot household therefore saw:

- the daily plan: only the editions visible for the real date (December), never the approved
  2026-09-01..11 editions;
- the library: September days as past days only. Library play records nothing (no progress, no
  resume, no parent report);
- progress counted from the child's enrollment start date.

So a pilot started in December could not follow the approved September window. The database itself has no date
rule; dates are enforced only by the application.

## 2. Design (smallest safe change)

Migration `0032_v2_pilot_programme` adds an optional singleton row, `teka_v2_release.pilot_programme`:

| column | meaning |
|---|---|
| `id` | always 1 (`pilot_programme_singleton`) |
| `first_lesson_date`, `last_lesson_date` | the approved window, e.g. 2026-09-01..2026-09-11 (at most 62 days apart) |
| `starts_on` | the first real day of the pilot programme (household civil date); before it the programme is not open |
| `recorded_by`, `reference`, `recorded_at` | operator trace (bounded text) |

Grants: the migrator writes the row; `teka_app` has SELECT only. The REVOKE goes to PUBLIC.

**No row means the old calendar behaviour, unchanged.** All existing calendar tests still pass.

When the row exists, the canonical clock also carries the household's pilot day:

- start = the later of `starts_on` and the household's invitation date (both as civil dates in the household's zone);
- before the start (today < start) the programme is **not open**: N = 0 and the child view is closed;
- from the start, N = the number of weekdays (Mon–Fri) from the start up to today, with a minimum of 1. A weekend start
  is day 1 on Saturday, Sunday and Monday, and day 2 on Tuesday;
- the lesson date is the N-th eligible calendar date inside the window **and not after the household's real today**,
  for the child's grade route, clamped to the last such date (with 9 eligible dates, day 10 onward stays on
  2026-09-11). A window date later than today is never served, so the rule « never a future day » still holds;
- when there is no lesson date (not started, a window with no eligible date on the route, a window entirely after
  today) the child view is **closed** (`enabled: false`: no plan, library, calendar lesson, media or write). It never
  falls back to the real calendar.

That date replaces the real date in four places:

- the daily plan;
- the write scope (answers, completion, resume);
- the media grants;
- the library, calendar and progress views.

Dates after the pilot day, and dates outside the window, are never offered. The child's enrollment start date is not
applied in programme mode. The UI says « Programme pilote, jour N sur M : leçon du … ».

Unchanged gates:

- the runtime switches (`family_open`: on, read-only or off);
- `household_admitted()`, the invitation and its revocation;
- exact `edition_approval` on every visible edition (0026 publication guard);
- the grade route of the enrollment;
- the cap of five households (trigger).

A programme table the runtime role cannot read closes the clock (fail closed). If the runtime role lacks USAGE on
`teka_v2_release`, the clock is closed cleanly (the table lookup is only made once USAGE is known), so the family
pages fall back to V1 instead of failing. A database without 0032 has no programme. Non-pilot households and V1 are not
affected.

Closed programme state, decided (review 13):

- Lesson content is closed entirely: no plan, library, calendar lesson, write, and no lesson media, including the
  media of lessons the child already played (history rows stay in the database and become readable again when the
  programme opens).
- KEPT on purpose: the mouse tutorial clips (they carry no lesson content) and the class enrollment of a not yet
  enrolled child of an admitted household (it only records the class, so the child is ready on day 1).
- The child page shows the existing generic notice « Les jeux ne sont pas disponibles pour le moment. Rien n’est
  proposé aujourd’hui. ». A specific notice « Le programme pilote commence le <date> » would need the start date in
  the wire contract and a distinct reason (not started versus empty or future window); it is listed as an owner UX
  point, not done.
- « jour N sur M »: M counts the window dates up to today, so for a window that straddles today M grows day by day
  (the September pilot window is entirely past, so M stays 9).

Known behaviours (documented, not changed):

- Moving `starts_on` later, or re-inviting a household (a new `invited_at`), moves the pilot day back. A run already
  open on a later day is then no longer in the daily plan; it stays in the history and resumes when its day comes
  back.
- The calendar page counts « past / today / future » from the lesson date in programme mode. Real December dates after
  the window are labelled « future » and show no lesson, including runs recorded there before the programme existed
  (those runs stay in the database and reappear when the programme row is removed).
- At midnight in the household's zone the day changes; a request crossing midnight can be refused (404) and the page
  must be reloaded, as without a programme.
- Changing a household's time zone after the invitation can shift its start by one civil day.

Rejected alternatives:

- an environment variable, because production release tooling checks the exact TEKA_V2_* env set;
- a code constant, because it would break the canonical calendar behaviour for later releases.

## 3. Operator SQL (LOCAL rig example; production use needs explicit owner authorization)

```sql
-- as teka_migrator. Recording or CHANGING the programme writes EVERY column, so the trace always matches the row:
insert into teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference)
values (1, date '2026-09-01', date '2026-09-11', date '<first pilot day>', '<operator>', '<owner decision reference>')
on conflict (id) do update set first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
  starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = now();
-- end of programme (back to calendar behaviour; history and progress are kept):
delete from teka_v2_release.pilot_programme;
```

Do not write a partial `update` of the row: it would leave `recorded_by`, `reference` or `recorded_at` describing an
earlier decision.

There is no SIGNED operator action for this row (open item; see section 6). The production steps are
`FIRST-RELEASE-PROCEDURE.md` 13b [AUTH-PROGRAMME] (record, before stage 1), 13c [AUTH-RO-6] (read-only check) and
`STAGED-ROLLOUT.md` [AUTH-PROGRAMME-REMOVE] (end), through the reviewed production DB path on W:
`teka-dbops.sh migrator <sha> --confirm=db-<12 hex> -- pilot-programme record|remove|verify` (`scripts/db/production/programme-lib.ts`;
dry run by default, `--execute` to write; teka_migrator only; refuses with any V2 switch on). `deploy/ovh/db/teka_pilot_programme.py`
is the local rehearsal tool with the same rules.

## 4. Migration and rollback

Deploy order: migration 0032 must be applied **before** the application build that contains this change is started.
The health check lists `teka_v2_release.pilot_programme` among the required V2 objects (`src/server/health.ts`), so a
build started on a database still at 0031 reports V2 objects missing.

- Files:
  - `src/server/db/migrations/0032_v2_pilot_programme.sql`, sha256 `7bc5d0cc4d2469d596ef3171c87c6361ebc7d85b3af412fc18f3febba1931c23`;
  - journal idx 32, `when` 1797600000000;
  - `meta/0032_snapshot.json` (chained to 0031).
- Idempotent: `CREATE TABLE IF NOT EXISTS`, then an exact-shape check that raises on an unreviewed shape. A rerun is
  tested.
- Down script: `docs/v2-phase09a/rollback-0032.sql`. It refuses in each of these cases:
  - it runs as a superuser;
  - the database is not exactly at 0032 with the reviewed hash;
  - a programme row exists (delete it deliberately first);
  - another object depends on the table.

  Otherwise it drops the table and the journal row in a single transaction. The integration test covers the
  sequence: down, then re-migrate.
- Data: the migration adds a table only. No existing row is changed. Attempts, progress and history are kept, both
  when the programme starts and when it is removed (integration test).
- `src/server/health.ts` V2 objects and `scripts/db/production/production-db.ts` journal identity both know 0032.
  The production check flags:
  - an unreviewed hash;
  - a journal entry without its table;
  - a stray table;
  - a 0032 entry without the reviewed 0031.

## 5. Ops stream: backup coverage (R50)

These items are NOT changed by the app stream:

- Add `teka_v2_release.pilot_programme` to `V2_KEPT_TABLES` in `deploy/ovh/backup/teka_db_recovery.py`.
- Add it to the coverage check `teka_v2_backup_coverage.py`, and update the frozen migration digests in
  `test_db_recovery_unit`.
- Rehearsal scripts pinned to 0031 need 0032 or an explicit pin:
  - `scripts/v2/phase05c-rehearsal/operator.sh`;
  - `scripts/v2/phase05c-rehearsal/upgrade.sh` (« 8 pending »);
  - the deploy tests' `expected_final_tag 0031`.

## 6. Open owner decisions

1. Whether to adopt this programme model, which paces one lesson per weekday from the invitation date, for the
   first pilot.
2. The value of `starts_on` and the window (proposed: 2026-09-01..11).
3. A signed operator action for writing and removing the programme row (today: migrator SQL only).
4. Production application of 0032 (needs explicit authorization; not done).
