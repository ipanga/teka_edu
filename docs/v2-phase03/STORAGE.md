# TEKA V2 Phase 03 — pilot storage (task B, migration 0025)

Status, kept as three separate facts:
- **Documented commands**: the commands in [Commands](#8-commands) are what must pass. This note does not record their results.
- **Execution**: the author ran nothing (no shell, by instruction). No typecheck, lint, test, drizzle-kit or migration has run. Codex runs them independently.
- **Production: NOT APPROVED.** The pilot is also structurally ineligible there: every write and family read requires `public.teka_database_purpose_class() = 'fictional_fixture'`.

Base: Phase 02 `f11b711`. Nothing in `teka_v2` (0024) or `public` is revised.

| File | Role |
|---|---|
| `src/server/db/migrations/0025_v2_pilot.sql` | Hand-written forward migration. It adds schema `teka_v2_pilot` and nothing else |
| `src/server/db/migrations/meta/_journal.json` | One appended entry: idx 25, tag `0025_v2_pilot`, `when` 1796940000000. Entries 0–24 are unchanged |
| `src/server/db/migrations/meta/0025_snapshot.json` | **Not written by this task.** Codex generates it independently (chained to 0024) and adopts it |
| `src/server/db/schema/v2-pilot.ts` (+ `export * from "./v2-pilot"` in `schema/index.ts`) | Drizzle declarations. Names, column order, keys, checks and indexes match the SQL |
| `tests/integration/v2-pilot-storage.test.ts` | Narrow PostgreSQL evidence: migration and rollback, Drizzle registry parity, ACL, FORCE RLS, immutability and the lifecycle |

## 1. Decisions

| Question | Decision |
|---|---|
| Isolation | A separate schema, `teka_v2_pilot`, owned by `teka_migrator`. 0024 is not revised. Rollback is `DROP SCHEMA teka_v2_pilot CASCADE` |
| Lesson basis | An edition references a concrete Phase 02 `lesson_version` (`base_lesson_version_id`), or a foundation `objective_version` (`objective_version_id`), or both; at least one is required. Both use composite FKs with the edition's `grade_code`. Every referenced row (base lesson, objective, calendar version, `source_release_id`) must belong to a **published** `teka_v2` release |
| Routing | **Route** = `(calendar_profile_version_id, grade_code, assignment_date, slot)`. A child derives its route from its **open** `teka_v2.child_grade_enrollment` (grade and calendar profile version) plus the day date. The API computes the date with the September fixture calendar resolver; there is no SQL default. All versions of one `lesson_key` keep the same route |
| Bounds | `assignment_date` lies inside the academic year **and in September** (`lesson_edition_pilot_window`). It must be on or after the calendar version's `effective_from`. Slot is 1–4; there are 1–32 activities |
| Overlap | At most one live edition per route (`visible_edition` PK). Publication is refused (`teka_v2_pilot_foundation_overlap`) when a **live** Phase 02 assignment occupies the route with another lesson version. "Live" means an assignment in `teka_v2.published_release`'s release whose `lesson_version_id` differs from the edition's `base_lesson_version_id` |
| Publication model | `lesson_edition` rows are immutable versions; a draft is a version with no event. `edition_event` is the append-only audit; `visible_edition` is the separate pointer. Lifecycle: draft → `published` → `withdrawn` \| `superseded`. There is no republish or restore: a correction is a new version |
| Supersession | Publishing into an occupied route must name the current visible edition (`supersedes_edition_id`, compare-and-set) and choose a `resume_policy` for its in-flight attempts. The trigger records the predecessor's `superseded` event with that policy and moves the pointer |
| Withdrawal | Either staff role may withdraw. A `reason` and a `resume_policy` are required, with no default. The pointer row is deleted |
| Resume | **New starts are always refused** for a non-visible edition. An existing in-progress attempt continues when the terminal event says `resume_allowed`. Under `closed`, the only accepted change is ending it as-is (`state='ended'`, with cursor and progress unchanged), so a closed attempt never blocks its route |
| Attempts | Any number of attempts per `(enrollment_id, edition_id)`: a replay is a **new row** next to the completed one (no per-edition key; removed 2026-12-04 after the live Chrome replay regression). The idempotent start key is `UNIQUE(enrollment_id, start_key)`. At most one `in_progress` attempt per (enrollment, route) |
| Concurrency | The revision is compare-and-set (`WHERE revision = $expected`); the guard enforces `+1`. Each mutation carries a new key and its payload digest. Finished attempts are immutable, so the completed summary is preserved |
| Fixture classification | `content_origin` is CHECKed `= 'fictional_fixture'`. The staff and family predicates require purpose class `fictional_fixture`, so canonical and production databases are never eligible |
| Editorial authority | **Runtime column INSERT under RLS**, not callable definers. The staff predicate reuses the existing `public.teka_editorial_roles()` (MFA probe). The only `SECURITY DEFINER` functions are four trigger functions, which nobody can EXECUTE |

## 2. Tables (`teka_v2_pilot.*`)

All timestamps are `timestamptz` and are stamped by guards with `clock_timestamp()`; writer values are ignored. FK actions are `RESTRICT` unless stated.

### `runtime_toggle` (no RLS; `teka_app` SELECT; migrator writes)
`id` smallint PK = 1, `staff_editorial`, `family_read`, `family_progress` (bool, **default false**), `updated_at`. One row, never deleted.

### `lesson_edition` (ENABLE RLS; insert-only)
| Column | Notes |
|---|---|
| `id` uuid PK | |
| `lesson_key` text | `^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$`; `UNIQUE(lesson_key, version_no)` |
| `version_no` int | 1–1000; must be `max+1` for the key (`teka_v2_pilot_edition_stale`) |
| `grade_code` text | → `teka_v2.grade`; must be active |
| `academic_year_id`, `year_start`, `year_end` | with `calendar_profile_version_id` → `teka_v2.calendar_profile_version(id, year, bounds)` |
| `calendar_profile_version_id` uuid | the strictly referenced calendar version |
| `assignment_date` date | in year, September only, ≥ `effective_from` |
| `slot` smallint | 1–4, no default |
| `source_release_id` text | `(source_release_id, academic_year_id)` → `teka_v2.curriculum_release`; published |
| `base_lesson_version_id` uuid? | `(…, grade_code)` → `teka_v2.lesson_version(id, grade_code)` |
| `objective_version_id` uuid? | `(…, grade_code)` → `teka_v2.objective_version(id, grade_code)` |
| `content_origin` text | `= 'fictional_fixture'` |
| `template_ref`, `schema_ref` | `^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$` |
| `content` jsonb | object, ≤ 64 KiB; `content.activities` is an array of length `activity_count` |
| `content_sha256` | `= public.teka_jsonb_sha256(content)` (guard) |
| `activity_count` smallint | 1–32 |
| `created_by_user_id` uuid | must be the staff actor (policy) |
| `created_at` | stamped |

Keys: `lesson_edition_route_key UNIQUE(id, grade_code, calendar_profile_version_id, assignment_date, slot)`, the target of the attempt and pointer FKs. Index `lesson_edition_route_idx`.

### `edition_event` (ENABLE RLS; append-only)
`id` uuid PK, `edition_id` → edition, `seq` int (stamped `max+1`, default 0 overwritten), `kind` `published|withdrawn|superseded`, `content_sha256` (must equal the edition's digest: what the actor reviewed), `supersedes_edition_id?` → edition, `resume_policy?` `resume_allowed|closed`, `reason?` (1–500, trimmed), `actor_user_id`, `actor_role` `pedagogical_admin|editorial_owner`, `recorded_at`.

`UNIQUE(edition_id, seq)` and `UNIQUE(edition_id, kind)`. Shape CHECK:
- `published`: `supersedes` and `resume_policy` are both set or both null.
- `withdrawn`: `resume_policy` and `reason` are required.
- `superseded`: `resume_policy` is required.

### `visible_edition` (ENABLE RLS; the pointer)
PK `(calendar_profile_version_id, grade_code, assignment_date, slot)`, `edition_id` (UNIQUE; composite FK to the edition's route), `published_event_id` → event, `published_at`. Only `edition_event_after()` writes it, behind the transaction-local marker `teka_v2_pilot.pointer`.

### `lesson_attempt` (ENABLE + FORCE RLS; household zone)
| Column | Notes |
|---|---|
| `id` uuid PK | `UNIQUE(id, household_id, child_id)` for the history FK |
| `household_id`, `child_id`, `enrollment_id` | `enrollment_id` → `teka_v2.child_grade_enrollment(id)` **ON DELETE CASCADE**. The policy requires the enrollment to be the child's own, open, with a non-archived child and the attempt's grade and calendar version |
| `edition_id`, `grade_code`, `calendar_profile_version_id`, `assignment_date`, `slot` | composite FK to the edition's route |
| `start_key` text | `^[A-Za-z0-9_-]{16,80}$`; `UNIQUE(enrollment_id, start_key)` |
| `revision` int | default 1; +1 per change; 1–100000 |
| `state` text | `in_progress` (default) \| `completed` \| `ended` |
| `cursor` smallint | default 0; never decreases; ≤ `activity_count`; `completed` ⇒ `cursor = activity_count` |
| `progress` jsonb | required; see §4 |
| `summary` jsonb? | null ⇔ `in_progress`; see §4 |
| `last_mutation_key`, `last_mutation_sha256` | the last applied mutation (start: `= start_key`) |
| `created_by_user_id`, `last_updated_by_user_id` | the context adult (policy) |
| `started_at`, `updated_at`, `finished_at` | stamped; `finished_at` null ⇔ `in_progress` |

Uniques:
- `lesson_attempt_idempotency_key UNIQUE(enrollment_id, start_key)`: the idempotent start. A resend with the same key never creates a second row, whatever the state of the first (in progress, completed or ended).
- Partial unique index `lesson_attempt_one_open_uq` on `(enrollment_id, calendar_profile_version_id, grade_code, assignment_date, slot) WHERE state = 'in_progress'`: at most one open attempt per enrollment and route.
- `lesson_attempt_scope_key UNIQUE(id, household_id, child_id)` (history FK target).
- There is deliberately **no** `(enrollment_id, edition_id)` key: several finished attempts of one edition coexist (replays), each immutable.

Indexes: `(household_id, child_id)` and `(edition_id)`.

### `attempt_event` (ENABLE + FORCE RLS; append-only history)
PK `(attempt_id, revision)`, `household_id`, `child_id` (FK `(attempt_id, household_id, child_id)` → attempt **ON DELETE CASCADE**), `kind` `started|progressed|finished`, `state`, `cursor`, `mutation_key` (`UNIQUE(attempt_id, mutation_key)`), `payload_sha256`, `recorded_by_user_id`, `recorded_at`.

The attempt's AFTER trigger writes exactly one row per revision, as the recording adult. The guard refuses any row that is not the attempt's current revision.

## 3. Authority

| Actor | Privileges |
|---|---|
| `teka_migrator` (owner) | Flips the toggles. It is refused by the guards for every edition, event and pointer change, and for TRUNCATE. Under FORCE it reads and writes no attempt or history row |
| `teka_app` | `USAGE`; SELECT on all six tables (under RLS); EXECUTE on `staff_roles()`, `staff_actor(text[])`, `family_open(boolean)`. Column INSERT on `lesson_edition`, `edition_event` (`edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role`), `lesson_attempt` and `attempt_event`. Column UPDATE on `lesson_attempt(revision, state, cursor, progress, summary, last_mutation_key, last_mutation_sha256, last_updated_by_user_id)`. **No** DELETE, TRUNCATE, REFERENCES or TRIGGER; no write on `visible_edition` or `runtime_toggle` |
| `teka_editor`, `teka_authz`, `PUBLIC` | Nothing (no schema USAGE, no EXECUTE) |

Predicates (SECURITY INVOKER, run as `teka_app`):
- `staff_roles()`:
  - returns `{}` unless `staff_editorial` is on **and** the purpose class is `fictional_fixture`;
  - otherwise returns the `pedagogical_admin` / `editorial_owner` subset of `public.teka_editorial_roles()`. That probe checks the validated, transaction-bound context, a live `password_totp` + `staff_absolute` session (8 h / 30 min), the credential version, a verified factor and an unrevoked grant.
- `staff_actor(roles)`: the context user id when `staff_roles()` intersects `roles`, otherwise NULL.
- `family_open(write)`: `family_read` (plus `family_progress` when writing) **and** purpose class `fictional_fixture`.

Policies:
- `lesson_edition` and `visible_edition`:
  - Staff read: `staff_roles()` is non-empty.
  - Staff insert: `created_by_user_id = staff_actor(both roles)`.
  - Family read: `family_open(false)` and an open `child_grade_enrollment` visible through its own RLS on the same grade and calendar version. For editions, the edition must also be visible **or** the family's child must have an attempt on it (history and resume).
- `edition_event`:
  - Staff read.
  - Insert: `kind ∈ {published, withdrawn}`, `published` ⇒ `actor_role = 'editorial_owner'`, `actor_role ∈ staff_roles()`, `actor_user_id = staff_actor(…)`.
- `lesson_attempt` and `attempt_event`: `RESTRICTIVE` `public.teka_ctx_user() IS NOT NULL`; `RESTRICTIVE` `family_open(false)` USING / `family_open(true)` CHECK. Then:
  - read: `public.teka_rls_can_read_child` (owner, or caregiver with an unrevoked grant, of an active membership of an active household);
  - insert and update: `public.teka_rls_can_record_child` (owner, or caregiver with a `record` grant), as themselves, against the open enrollment.
  - Staff have no family context (`teka_ctx_user()` refuses staff), so they never read attempts.

SECURITY DEFINER (trigger functions only, owned by `teka_migrator`, `search_path = pg_catalog, pg_temp`):
- `edition_guard`
- `edition_event_guard`
- `edition_event_after`
- `attempt_guard`

They read `teka_v2` and the non-FORCE editorial tables, never a FORCE table. Their only `public` call is `teka_jsonb_sha256`, which `teka_migrator` owns. The migration's self-check fails unless this inventory is exact.

Lock order:
- An edition insert takes advisory lock `teka.v2pilot.lesson:<key>`.
- An event insert takes advisory lock `teka.v2pilot.route:<cpv>/<grade>/<date>/<slot>`, then the pointer row `FOR UPDATE`.
- An attempt start or update takes the pointer row `FOR SHARE`.

So a start racing a withdrawal or supersession either commits first (it becomes history) or sees the pointer gone and is refused. Nothing takes a V1 lock.

## 4. State schemas (JSON)

- **`progress`** (required on every attempt): a JSON object ≤ 16 KiB with `"schema": "teka-v2-pilot-progress/1"`. Anything else is an API contract. Suggested members: `cursor` (mirror), `answers` (per-activity array), `elapsedSeconds`.
- **`summary`** (exactly when `state ≠ in_progress`): a JSON object ≤ 4 KiB with `"schema": "teka-v2-pilot-summary/1"`. Suggested members: `activitiesDone`, `outcome`.
- **Lesson `content`**: a JSON object ≤ 64 KiB whose `activities` array length is `activity_count`. Its inner shape is validated by the V2 contracts (`schema_ref`).

## 5. Query interface

Each statement runs in a request transaction with the V1 context installed (`teka.session_id`, `teka.user_id`, `teka.ctx_xact`), exactly as `src/server/db/context.ts` does. SQLSTATE `23514` carries the constraint name listed. `42501` is a policy or privilege refusal.

### Staff
```sql
-- Draft (pedagogical_admin | editorial_owner). version_no = expected next version (stale → 23514 teka_v2_pilot_edition_stale).
INSERT INTO teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end,
  calendar_profile_version_id, assignment_date, slot, source_release_id, base_lesson_version_id, objective_version_id,
  content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
VALUES ($key, $n, $grade, $year, $ys, $ye, $cpv, $date, $slot, $release, $lv, $ov, 'fictional_fixture', $tpl, $schema,
  $content, public.teka_jsonb_sha256($content), $count, $actor) RETURNING id, content_sha256;

-- Publish (editorial_owner). $expected_visible = the route's current visible edition or NULL (stale → teka_v2_pilot_route_stale).
INSERT INTO teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
VALUES ($edition, 'published', $reviewed_sha, $expected_visible, $resume_policy_if_superseding, $reason, $actor, 'editorial_owner');

-- Withdraw (either role): reason and resume_policy are mandatory.
INSERT INTO teka_v2_pilot.edition_event (edition_id, kind, content_sha256, resume_policy, reason, actor_user_id, actor_role)
VALUES ($edition, 'withdrawn', $reviewed_sha, $policy, $reason, $actor, $role);
```

Staff refusals (23514):
- `teka_v2_pilot_edition_route`
- `lesson_edition_sha256_bound`
- `lesson_edition_activity_count_bound`
- `teka_v2_pilot_grade_inactive`
- `teka_v2_pilot_foundation_unpublished`
- `teka_v2_pilot_event_digest`
- `teka_v2_pilot_event_transition`
- `teka_v2_pilot_foundation_overlap`
- `lesson_edition_pilot_window`
- `edition_event_shape`

### Family: route lookup (the date comes from the API calendar resolver)
```sql
SELECT e.* FROM teka_v2.child_grade_enrollment g
JOIN teka_v2_pilot.visible_edition v ON v.grade_code = g.grade_code AND v.calendar_profile_version_id = g.calendar_profile_version_id
JOIN teka_v2_pilot.lesson_edition e ON e.id = v.edition_id
WHERE g.child_id = $child AND g.household_id = $household AND g.closed_at IS NULL AND v.assignment_date = $resolved_date AND v.slot = $slot;
```

### Family: start (idempotent resend first, then insert)
1. Resend lookup:
   ```sql
   SELECT * FROM teka_v2_pilot.lesson_attempt WHERE enrollment_id = $enr AND start_key = $start_key;
   ```
   A row on the same edition is the answer to a resent start: return it. A row on another edition is an idempotency conflict (409).
2. Resume lookup (plain start only):
   ```sql
   SELECT * FROM teka_v2_pilot.lesson_attempt WHERE enrollment_id = $enr AND edition_id = $edition ORDER BY started_at DESC LIMIT 1;
   ```
   A row means "already started": return the latest with its revision. An explicit replay skips this step: the
   family API derives its start key from the completed predecessor attempt (`docs/v2-phase03/FAMILY_API.md`), so step 1
   finds its one successor and step 3 inserts a new row next to the completed one.
3. Insert:
   ```sql
   INSERT INTO teka_v2_pilot.lesson_attempt (household_id, child_id, enrollment_id, edition_id, grade_code, calendar_profile_version_id,
     assignment_date, slot, start_key, progress, last_mutation_key, last_mutation_sha256, created_by_user_id, last_updated_by_user_id)
   VALUES (…, $start_key, $initial_progress, $start_key, $payload_sha, $ctx_user, $ctx_user)
   ON CONFLICT DO NOTHING RETURNING *;
   ```
   No row returned means a concurrent winner: repeat steps 1 and 2. 23505 on `lesson_attempt_one_open_uq` (without `ON CONFLICT`) means another edition's attempt is open on this route: resume it or end it first. 23514 `teka_v2_pilot_edition_not_startable` means the edition is not visible.

### Family: progress, finish, end (compare-and-set)
```sql
UPDATE teka_v2_pilot.lesson_attempt
   SET revision = revision + 1, cursor = $cursor, progress = $progress, state = $state, summary = $summary,
       last_mutation_key = $mutation_key, last_mutation_sha256 = $payload_sha, last_updated_by_user_id = $ctx_user
 WHERE id = $attempt AND revision = $expected_revision
RETURNING revision, state, cursor;
```

When zero rows come back, read the row and decide:
- `last_mutation_key = $mutation_key` and the digest equal → **replay**: return the current row.
- The same key with another digest → idempotency conflict (409).
- The key present in `attempt_event` at an older revision → stale replay: return that history row's revision.
- Otherwise → **stale** (409 with the current revision).

Guard refusals (23514):
- `teka_v2_pilot_attempt_finished`
- `teka_v2_pilot_attempt_revision`
- `teka_v2_pilot_attempt_replay` (a key reused against the current revision)
- `teka_v2_pilot_attempt_cursor`
- `teka_v2_pilot_edition_closed` (only "end as-is" is allowed)
- `teka_v2_pilot_attempt_identity`

### History
```sql
SELECT revision, kind, state, cursor, mutation_key, recorded_at FROM teka_v2_pilot.attempt_event WHERE attempt_id = $attempt ORDER BY revision;
```

## 6. Legacy, rollback and coordination

- **Outside `teka_v2_pilot`, nothing is created, altered, granted or re-owned.** The only side effects are the INTERNAL RI triggers that PostgreSQL attaches to the referenced `teka_v2` tables: `grade`, `curriculum_release`, `calendar_profile_version`, `lesson_version`, `objective_version` and `child_grade_enrollment` (the last via the cascade FK). `public.teka_schema_release()` stays `'0023_production_purpose'`, `teka_editor` keeps 13 functions, and `teka_v2` keeps 22 tables and no definer. The migration self-checks all of this.
- **V1 deletion path.** Deleting a V1 child cascades: `child_profile` → `child_grade_enrollment` (0024) → `lesson_attempt` → `attempt_event`. Neither attempt table has a DELETE trigger, so the cascade works; no role holds DELETE and no policy grants one.
- **Pins outside the assigned paths that 0025 will break.** Codex owns them, and they are **not edited here**:
  - The "journal has 25 entries / last tag `0024_…v2…`" pins in `tests/unit/{production-purpose,editorial,lesson-rules,mail-outbox,phase3e-canonical}.test.ts` and `tests/integration/{migrations,database,production-purpose}.test.ts`.
  - `production-purpose.test.ts`'s "25 SQL files + 25 chained snapshots" (needs `0025_snapshot.json`).
  - The `v2-foundation-sql.test.ts` flow stays valid: it uses `ALL` generically and its catalog checks cover `public` only.

## 7. Known gaps (explicit boundary)

1. **The author executed nothing.** All evidence comes from Codex's independent run.
2. **No four-eyes rule.** An `editorial_owner` may publish an edition they drafted. Add a policy term later if required.
3. **Validation runs before RLS.** The definer BEFORE triggers run before the RLS WITH CHECK. A `teka_app` caller without staff rights can therefore learn a validation message, such as a lesson key's next version number, before the RLS refusal. That caller is server code; routes must still gate staff operations first.
4. **Calendar semantics stay at the API.** SQL bounds the date to September, the year and `effective_from`. Holidays and school days are checked by the September fixture calendar resolver.
5. **Migrator trust**, as in 0024. The owner could `DISABLE TRIGGER` or set the transaction-local markers `teka_v2_pilot.superseding` / `teka_v2_pilot.pointer`. The markers stop mistakes, not the owner. `teka_app` cannot use them: it has no write privilege on the pointer, and the policy refuses runtime `superseded` events.
6. **Closing an enrollment** freezes its attempts: updates need the open enrollment. Archiving a child hides nothing already recorded from readers (V1 `can_read_child` semantics), but blocks new starts and updates.

## 8. Commands

Documented commands, not results. Run them from the worktree against disposable `teka_test_*` databases only, with the compose "tools" environment (`DATABASE_ADMIN_URL`, `TEKA_DB_*_PASSWORD`).

```sh
npm run typecheck
npm run lint
npm run test:integration -- tests/integration/v2-pilot-storage.test.ts
npm run test:integration -- tests/integration/v2-foundation-sql.test.ts tests/integration/migrations.test.ts tests/integration/database.test.ts
npm run test:unit
```

To generate the snapshot (Codex):
1. Copy `src/server/db/migrations` to a scratch directory outside the tree.
2. Run `drizzle-kit generate --dialect postgresql --schema ./src/server/db/schema/index.ts --out <scratch>`. It must produce exactly one `0025` snapshot for `teka_v2_pilot`, plus a generated SQL file that is discarded (the hand-written SQL is authoritative).
3. Adopt only the snapshot.
