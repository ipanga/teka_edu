# TEKA V2 Phase 02 — PostgreSQL foundations (TEKA-V2-P02-B)

Status, kept as three separate facts:
- **Documented commands** — the commands in [Commands](#6-commands) are what must pass; this note does not record their results.
- **Independent local testing** — Codex applied 0024 below production, on a disposable `teka_test_*` database only, and is rehearsing rollback to the old (0023-era) application and rerunning the independent test suites against the final SHA. The author of this note ran nothing (no shell); results belong to that independent run, not to this note.
- **Production: NOT APPROVED.** 0024 has not been applied to production or to any non-disposable database, and nothing here authorises it.

See [Known gaps](#5-known-gaps-explicit-phase-boundary) for the phase boundary.

| File | Role |
|---|---|
| `src/server/db/migrations/0024_v2_foundations.sql` | Hand-written forward migration. It adds schema `teka_v2` and changes nothing in `public` |
| `src/server/db/migrations/meta/_journal.json` | One appended entry: idx 24, tag `0024_v2_foundations`. Entries 0–23 are unchanged |
| `src/server/db/migrations/meta/0024_snapshot.json` | Drizzle snapshot chained to 0023, containing the 22 `teka_v2` tables. **Not written by this task:** it appeared in the worktree during the task. Verify it in a scratch copy, never in source (see [Commands](#6-commands)) |
| `src/server/db/schema/v2.ts` (+ `export * from "./v2"` in `schema/index.ts`) | Drizzle definitions. Names, column order, keys, checks and indexes match the SQL |
| `tests/integration/v2-foundation-sql.test.ts` | Real-PostgreSQL evidence: legacy compatibility, rollback, Drizzle parity, constraints, roles, RLS, seed repeat, dynamic grades |

## 1. Design in one paragraph

All V2 storage lives in **one new schema, `teka_v2`**, owned by `teka_migrator`.

- **Grades are rows**, not enum values or CHECK lists. PS/MS/GS are seeded. Adding a grade is one `teka_v2.ensure_grade(...)` call.
- **Each versioned thing has a stable id row and immutable version rows.** This covers objectives, calendar profiles, media assets and lessons.
- **Each version belongs to the curriculum release that introduced it.** A release is the publication unit:
  - While it is a **draft**, only the migrator can insert or delete its rows. Nobody can ever update them.
  - `teka_v2.publish_release()` turns it into **published** once and permanently. It also appends a digest-bearing audit event and moves the published pointer of its academic year.
- **A row may reference another release's row only if that release is published.** Published content therefore never depends on a mutable draft, and a lesson version can be reused by later releases. This is what "independent lesson references" means here.
- **Family data is a FORCE-RLS sidecar**, `teka_v2.child_grade_enrollment`. It reads through `public.child_profile`'s own RLS, so the V1 access model is reused rather than reimplemented.
- **`public` is untouched**, including `public.teka_schema_release()` = `'0023_production_purpose'`.

## 2. Table and column interface (`teka_v2.*`)

Conventions:
- All timestamps are `timestamptz`; all dates are `date`.
- Ids written as `text` are stable, human-readable ids matching `^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$`, unless the table says otherwise.
- `created_at` is stamped by the guard trigger with `clock_timestamp()`; a value supplied by the writer is ignored.
- Every FK is named, with `ON DELETE RESTRICT` unless stated.

### Reference data (no RLS; `teka_app` SELECT)

| Table | Columns | Integrity |
|---|---|---|
| `grade` | `code` PK (`^[A-Z][A-Z0-9]{1,7}$`), `display_name` (1–60, trimmed), `sort_order` (0–10000), `active` bool default true, `created_at` | `code` is permanent: it cannot be renamed or deleted (deactivate instead). `display_name`, `sort_order` and `active` can be changed by the migrator. TRUNCATE is refused |
| `academic_year` | `id` PK `YYYY-YYYY`, `start_date`, `end_date`, `created_at` | `UNIQUE(id,start_date,end_date)` (target of the bound-copying FKs); start < end, span ≤ 400 days; immutable. Seeded `2026-2027` = 2026-09-01..2027-07-02 (the V1 bounds) |
| `runtime_toggle` | `id` smallint PK = 1, `published_read`, `staff_draft_read`, `family_enrollment_write` (all bool, **default false**), `updated_at` | Exactly one row, seeded with every toggle false. It is never deleted. Only the migrator writes it |

### Release, audit and pointer

| Table | Columns | Integrity |
|---|---|---|
| `curriculum_release` | `id` PK (`^[a-z0-9][a-z0-9._-]{2,79}$`), `academic_year_id`, `year_start`, `year_end`, `label`, `status` `draft`\|`published`, `created_at`, `published_at` | FK `(academic_year_id,year_start,year_end)` → `academic_year` (restrict/restrict). `UNIQUE(id,academic_year_id)` and `UNIQUE(id,academic_year_id,year_start,year_end)`. A release is inserted as a draft. Its only possible change is draft→published, made inside `publish_release`. It is never deleted |
| `release_event` | `id` uuid, `release_id`, `kind` `created`\|`published`, `digest` (64 hex, only and always on `published`), `actor` (role name), `recorded_at` | Append-only; `UNIQUE(release_id,kind)`. The `created` row is written by an AFTER INSERT trigger on the release. The `published` row is written by `publish_release` only. **Not readable by `teka_app`** |
| `published_release` | `academic_year_id` PK, `release_id`, `published_at` | FK `(release_id,academic_year_id)` → release. Written by `publish_release` only. It always points at a published release of that year (the most recently published one) and is never deleted |

### Sources, objectives and progression (release-bound)

| Table | Columns | Integrity |
|---|---|---|
| `source_edition` | `id` PK, `release_id`, `title`, `publisher`, `edition_label?`, `published_on?`, `uri?` (`https://`, ≤ 2000), `sha256?`, `created_at` | `UNIQUE(id,release_id)` |
| `source_reference` | `id` PK, `release_id`, `source_edition_id`, `locator` (1–300), `created_at` | FK `(source_edition_id,release_id)`: the edition must be in the **same** release |
| `objective` | `id` PK (e.g. `LAN.VOC.PS.01`), `grade_code` → `grade`, `created_at` | `UNIQUE(id,grade_code)`; immutable |
| `objective_version` | `id` uuid, `objective_id`, `grade_code`, `version_no` ≥ 1, `release_id`, `source_reference_id?`, `family` (1–64), `statement` (1–1000, trimmed), `metadata` jsonb object ≤ 16 KiB, `created_at` | FK `(objective_id,grade_code)` → `objective`, so a version always has its objective's grade. `UNIQUE(objective_id,version_no)`, `UNIQUE(objective_id,release_id)`, `UNIQUE(id,grade_code)` |
| `objective_prerequisite` | PK `(release_id, objective_version_id, prerequisite_version_id)`, `created_at` | No self-edge. Both ends must be in this release or a published one. The graph is checked for cycles at publication |
| `progression_step` | `id` uuid, `release_id`, `academic_year_id`, `year_start`, `year_end`, `grade_code`, `month` `YYYY-MM`, `role` `introduce`\|`practice`\|`consolidate`\|`revise`, `objective_version_id`, `position` 1–1000, `created_at` | FK `(release_id,year,bounds)` → release; FK `(objective_version_id,grade_code)` → objective version, so the step has the objective's grade. **CHECK: the month lies inside the academic year.** `UNIQUE(release_id,grade_code,month,position)` (the order) and `UNIQUE(release_id,objective_version_id,role)` |

### Calendar

| Table | Columns | Integrity |
|---|---|---|
| `calendar_profile` | `id` PK (e.g. `drc-2026-27`), `academic_year_id`, `label`, `created_at` | `UNIQUE(id,academic_year_id)`; immutable |
| `calendar_profile_version` | `id` uuid, `profile_id`, `version_no` ≥ 1, `release_id`, `academic_year_id`, `year_start`, `year_end`, `effective_from`, `settings` jsonb, `settings_sha256`, `created_at` | FK to profile on `(profile_id,academic_year_id)`. FK to release on `(release_id,year,bounds)`, so the version, its profile and its release share one academic year. `effective_from` lies inside the year. `settings` is an object, ≤ 64 KiB, with a string `schema` member; the holiday, vacation and date contents are **validated by the V2 contracts**, not by SQL. `settings_sha256 = public.teka_jsonb_sha256(settings)` is enforced at insert. `UNIQUE(profile_id,version_no)`, `UNIQUE(profile_id,release_id)`, `UNIQUE(id,academic_year_id,year_start,year_end)` |

### Media manifest

| Table | Columns | Integrity |
|---|---|---|
| `media_asset` | `id` PK, `created_at` | Immutable |
| `media_asset_version` | `id` uuid, `asset_id`, `version_no` ≥ 1, `release_id`, `sha256` (64 hex), `media_type` (png, jpeg, webp, svg+xml, mpeg, ogg, wav), `byte_size` 1..50 MiB, `width?`/`height?` (both or neither, 1..20000), `metadata` jsonb object ≤ 16 KiB, `created_at` | `UNIQUE(asset_id,version_no)` and `UNIQUE(asset_id,sha256)`: a digest is versioned once per asset. The bytes themselves live outside PostgreSQL |
| `media_review` | `media_version_id` PK, `status` `approved`\|`rejected`, `decided_by` (1–120), `note?` (≤ 1000), `decided_at` | The approval status. Append-only, at most one per version; **no row means pending**. Readable by staff only |

### Lessons and daily assignment

| Table | Columns | Integrity |
|---|---|---|
| `lesson` | `id` PK (e.g. `TK-L-PS-0001`), `grade_code` → `grade`, `created_at` | `UNIQUE(id,grade_code)`; immutable |
| `lesson_version` | `id` uuid, `lesson_id`, `grade_code`, `version_no` ≥ 1, `release_id` (the curriculum reference), `template_ref` and `schema_ref` (`^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$`, e.g. `listen-and-choose/1`, `teka-v2-lesson/1`), `content` jsonb object ≤ 256 KiB, `content_sha256`, `created_at` | FK `(lesson_id,grade_code)` → `lesson`. `content_sha256 = public.teka_jsonb_sha256(content)` is enforced at insert. `UNIQUE(lesson_id,version_no)`, `UNIQUE(lesson_id,release_id)`, `UNIQUE(id,grade_code)`, `UNIQUE(id,release_id)` |
| `lesson_media` | PK `(lesson_version_id, slot)`, `release_id`, `media_version_id`, `created_at` | FK `(lesson_version_id,release_id)`: these rows belong to the lesson version's own release. The media version may come from a published earlier release |
| `daily_assignment` | `id` uuid, `release_id`, `calendar_profile_version_id`, `academic_year_id`, `year_start`, `year_end`, `grade_code`, `assignment_date`, `slot` 1–4 (default 1), `lesson_version_id`, `created_at` | FK `(release_id,academic_year_id)` → release. FK `(calendar_profile_version_id,year,bounds)` → calendar version. FK `(lesson_version_id,grade_code)` → lesson version, so **the assignment has the lesson's grade**. **CHECK: `assignment_date` lies inside the academic year.** `UNIQUE(release_id,calendar_profile_version_id,grade_code,assignment_date,slot)`. The lesson and calendar versions must be in this release or a published one |

### Family sidecar (household zone, ENABLE + FORCE RLS)

| Table | Columns | Integrity |
|---|---|---|
| `child_grade_enrollment` | `id` uuid, `household_id`, `child_id`, `grade_code`, `calendar_profile_version_id`, `academic_year_id`, `year_start`, `year_end`, `start_date?`, `opened_at` (stamped), `closed_at?`, `created_by_user_id` | FK `(child_id,household_id)` → `public.child_profile(id,household_id)` **ON DELETE CASCADE**: the child is always the household's own, and V1 deletions cascade exactly like `public.child_enrollment`. FK `grade_code` → `grade`. FK `(calendar version,year,bounds)` → calendar version. `start_date` lies inside the year. At most one open row per child (partial unique). The row is created open and may then only be closed once. **There is no FK to `public.auth_user`**, so no V1 deletion path gains a new restriction |

## 3. Operations, roles and toggles

### Who can do what

| Actor | teka_v2 privileges |
|---|---|
| `teka_migrator` (owner; operator commands only) | Seeds and imports content into **draft** releases, and runs `ensure_grade`, `create_draft_release` and `publish_release`. Flips the toggles. RLS on the foundation tables is ENABLE but not FORCE, so the owner reads them. FORCE on the sidecar means the migrator reads **no** family row (like V1) |
| `teka_app` (runtime) | `USAGE` on the schema. SELECT on `grade`, `academic_year` and `runtime_toggle`. SELECT under RLS on `curriculum_release`, `published_release`, `source_edition`, `source_reference`, `objective_version`, `objective_prerequisite`, `progression_step`, `calendar_profile_version`, `media_asset_version`, `media_review`, `lesson_version`, `lesson_media`, `daily_assignment` and `child_grade_enrollment`. On the sidecar only: column INSERT on `household_id`, `child_id`, `grade_code`, `calendar_profile_version_id`, `academic_year_id`, `year_start`, `year_end`, `start_date`, `created_by_user_id`, and column UPDATE on `closed_at`. EXECUTE on `teka_v2.staff_draft_reader()` only. **No** content DML, no DELETE, no TRUNCATE, no SELECT on `objective`, `lesson`, `media_asset`, `calendar_profile` or `release_event` |
| `teka_editor`, `teka_authz` | Nothing. They cannot even resolve the schema. `teka_editor` still owns exactly its 13 definers |
| `PUBLIC` | Nothing (no schema USAGE, no function EXECUTE) |

There are **no SECURITY DEFINER functions**. Every `teka_v2` function is a `SECURITY INVOKER` function owned by `teka_migrator`, with `search_path = pg_catalog, pg_temp` and fully qualified object names. The migration's self-check fails the whole transaction if this inventory differs.

### Migrator functions (EXECUTE for the owner only)

| Function | Result |
|---|---|
| `teka_v2.ensure_grade(code text, display_name text, sort_order int) → text` | Returns `created` or `unchanged`. Refuses with 23514 `teka_v2_grade_conflict` if the code exists with another name or sort order (it never overwrites). It does not compare `active` |
| `teka_v2.create_draft_release(id text, academic_year text, label text) → text` | Returns `created` or `unchanged`. Copies the year's bounds. Refuses with 23514 `teka_v2_release_conflict` on different facts or an unknown year |
| `teka_v2.publish_release(id text) → jsonb {releaseId, academicYear, digest, publishedAt}` | **The publication boundary.** Locks the release `FOR UPDATE`, then refuses (23514) if it is not a draft (`teka_v2_publish_refused`), if a media version used by its lessons has no `approved` review (`teka_v2_publish_media_unapproved`), if it references a non-published foreign release (`teka_v2_reference_release`), or if its prerequisite graph has a cycle (`teka_v2_publish_prerequisite_cycle`). Otherwise it computes the digest: SHA-256 of a canonical, `COLLATE "C"`-ordered line manifest covering every row of the release (sources, objectives, edges, progression, calendar, media, lessons, lesson media, assignments). It then flips the status, writes the `published` event and upserts the year's pointer, all in the caller's transaction |

### Runtime predicate

`teka_v2.staff_draft_reader() → boolean` returns true only when all three hold:
1. `runtime_toggle.staff_draft_read` is on;
2. `public.teka_database_purpose_class()` is an open class (`fictional_fixture`, `canonical_rehearsal`, `canonical_local` or `canonical_production`);
3. `public.teka_editorial_roles()` (the **existing** 0018 probe) returns `pedagogical_admin` or `editorial_owner`. That probe already requires a validated request context bound to the transaction, a live `password_totp` + `staff_absolute` session within 8 h / 30 min, the current credential version, a verified factor, and an unrevoked grant.

Policies call it as an uncorrelated scalar subquery, so it runs once per statement, not once per row.

### Toggles (all default false)

| Toggle | Effect |
|---|---|
| `published_read` | `teka_app` sees the rows of **published** releases and the pointer. While it is off, every release-bound read returns 0 rows |
| `staff_draft_read` | A verified editorial staff actor (see above) sees every release, including drafts, plus `media_review`. Parents, caregivers, household owners, Superadmin-only staff, non-MFA sessions and requests without context see drafts never |
| `family_enrollment_write` | A household **owner** (`public.teka_rls_is_owner`) may insert a sidecar row with `created_by_user_id = public.teka_ctx_user()`. The child must be visible to them and not archived, the grade must be active, and the calendar version must be visible to the runtime (in practice published, which also needs `published_read`). With this toggle on, the owner may close the row |

Sidecar reads are evaluated through `public.child_profile` as `teka_app`, so its existing policies decide:
- a valid context is required (`public.teka_ctx_user()`, restated as a RESTRICTIVE policy);
- the reader must be the owner or a caregiver with an unrevoked grant, through an active membership of an active household;
- an **archived** child's V2 rows are not served;
- cross-household and no-context reads return nothing.

### Lock order

`content_guard` takes `FOR SHARE` on the release row, and `publish_release` takes `FOR UPDATE` on the same row. A concurrent import into a draft and its publication therefore serialise: an insert that waits behind a publication then sees `published` and is refused. Neither takes any V1 lock. The sidecar FK and the V1 child cascade use PostgreSQL's RI locks only.

## 4. Legacy compatibility and readiness

- **No `public` object is created, replaced, altered, granted, revoked or re-owned.** The only side effect on the `public` catalog is the pair of **internal** RI triggers that PostgreSQL attaches to `public.child_profile` for the sidecar FK. Non-internal triggers, policies, functions, ACLs, constraints and columns are unchanged, and the test compares all of them.
- **`public.teka_schema_release()` still answers `'0023_production_purpose'`**, as the owner directed. The 0023 production readiness probe (`src/server/health.ts`) stays healthy on a database at 0024. The existing pins already allow exactly one additive `0024_…v2…` journal entry while keeping the readiness level at journal entry 23 (`tests/unit/production-purpose.test.ts`, and the journal-length pins in the editorial, lesson-rules, mail-outbox, phase3e and migrations tests). Those pins were updated by another party during this task; `0024_v2_foundations` matches their regex.
- **Rollback evidence:**
  - a broken migration placed after 0024 leaves the exact 0023 state;
  - `DROP SCHEMA teka_v2 CASCADE` (in a rolled-back transaction) restores the exact 0023 public catalog. Nothing in `public` depends on `teka_v2`.
- **0023-era code keeps working.** It never names `teka_v2`.

## 5. Known gaps (explicit phase boundary)

1. **The author executed nothing.** No shell was available to the author. Execution evidence comes only from the independent local run (status above): 0024 applied to a disposable database below production, old-application rollback rehearsal and the independent suites rerun for the final SHA. Production application is not approved.
2. **`meta/0024_snapshot.json` was not authored by this task.** It was produced in the worktree by another party; it contains the 22 tables and is chained to 0023. Its verification regenerates into a scratch copy (see the drift check in [Commands](#6-commands)), never in the source migrations directory. If it reports changes, regenerate the snapshot rather than editing by hand.
3. **Trust in the migrator.** `teka_migrator` owns the tables, so it could `DISABLE TRIGGER`, or set the transaction-local `teka_v2.publishing` marker by hand. That is the same trust level as the V1 curriculum import. The marker stops mistakes, not the owner.
4. **No unpublish, withdrawal or retirement** of a published release. The pointer only moves to a newer publication. Withdrawal and supersession semantics belong to a later phase.
5. **Calendar semantics are contract-level.** SQL bounds the settings JSON (object, 64 KiB, `schema` string) and binds its digest. It does not check an assignment date against holidays or vacations; the V2 contracts or importer must do that.
6. **Published family reads are gated by `published_read` only.** Unlike staff draft reads, they do not also check the database purpose class. If Phase C needs the V1 rule "no fixture content outside a disposable database" for V2, gate it in the application or add a policy term in a later additive migration.
7. **Prerequisite cycles are checked only at publication**, within the release's own edges. A draft may hold a cycle until someone tries to publish it.
8. **Sidecar scope.** It does not link to the V1 enrollment row, and the V2 grade is independent of the V1 level. Archiving a child hides its V2 rows but does not close them. Closing needs `family_enrollment_write`. `created_by_user_id` deliberately has no FK.
9. **Backup and restore tooling.** `deploy/ovh/backup/*` compares journals and catalog digests. Codex should confirm that the restore rehearsal covers the non-`public` schema (whole-database dumps should).

## 6. Commands

Documented commands (not results). Run these from the worktree, against disposable `teka_test_*` databases only. Integration tests need the compose "tools" service environment (`DATABASE_ADMIN_URL`, `TEKA_DB_*_PASSWORD`), as for every existing integration suite.

Snapshot drift check: do **not** run `drizzle-kit generate` against the source tree (the default `drizzle.config.ts` writes into `src/server/db/migrations`). Copy `src/server/db/migrations` to a scratch prefix outside the source tree, then run `drizzle-kit generate` with explicit flags (`--dialect postgresql --schema ./src/server/db/schema/index.ts --out <scratch copy>`). It must report no schema changes and write nothing into the copy.

```sh
npm run typecheck
npm run lint
npm run test:unit                                  # includes the 0024 journal / readiness pins
npm run test:integration -- tests/integration/v2-foundation-sql.test.ts
npm run test:integration -- tests/integration/migrations.test.ts tests/integration/database.test.ts tests/integration/production-purpose.test.ts
```

Operator usage on a disposable or local database, as `teka_migrator`:

```sql
SELECT teka_v2.ensure_grade('CP', 'Cours préparatoire', 40);              -- additive grade
SELECT teka_v2.create_draft_release('r-2026-a', '2026-2027', 'Version A');
-- ... INSERT draft rows (sources, objectives, calendar, media, lessons, assignments) ...
INSERT INTO teka_v2.media_review (media_version_id, status, decided_by) VALUES ($1, 'approved', 'reviewer');
SELECT teka_v2.publish_release('r-2026-a');
UPDATE teka_v2.runtime_toggle SET published_read = true WHERE id = 1;      -- open runtime reads
```
