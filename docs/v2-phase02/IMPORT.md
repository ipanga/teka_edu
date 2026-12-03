# V2 Phase 02 — C3: trusted transactional import (disposable databases only)

Branch `codex/v2-phase02-foundations`. C3 scope only:

| File | Role |
| --- | --- |
| `src/server/v2/application/importer.ts` | Library: boundary checks, package model, validation, transactional import, read-back verification, optional fixture publication |
| `scripts/v2/foundations.ts` | CLI: imports or re-verifies the preplaced foundations package as a **draft** (no publish option) |
| `tests/integration/v2-foundation-import.test.ts` | Real PostgreSQL 17 regression |
| `docs/v2-phase02/IMPORT.md` | This note |

C3 changes no schema, RLS, runtime lookup (C2), V1 file, manifest, content file, dependency, or production path.

## Boundary (fail closed, checked in this order)

1. `TEKA_ENV` must be exactly `test` or `ci`. Every other value is refused before anything else, including `production`, `local`, absent, padded or differently cased values (`environment_refused`).
2. The C1 gate `canUseV2Foundations()` must hold for the **migrator** URL. That means `TEKA_V2_FOUNDATION=fixture`, a local host, no query string or fragment, and a disposable `teka_test_*` or `teka_e2e_*` name.
3. The migrator URL is then checked again with `assertLocalDatabaseUrl` and `assertDisposableDatabaseName`, and its user must be `teka_migrator`.
4. After connecting, the importer checks the **actual** session. `current_user` and `session_user` must both be `teka_migrator`, the role must not be a superuser, `current_database()` must equal the validated disposable name, and schema `teka_v2` must exist (`connection_refused` otherwise).

Errors name the failed check, and at most record ids. They never include a URL, a secret, or a row value. For PostgreSQL errors, only the SQLSTATE and message are kept; the detail is dropped.

## Package model

One package is one curriculum release, which starts as a draft.

- **foundations** (operational path) is the preplaced sources, validated with A's contracts and rules:
  - `objectivesSourceDocument` + `releaseCitationIssues` + `objectivesFromSource` turn the 230 provisional records into objectives. Their review, applicability and entry notes are kept verbatim.
  - `attachPrerequisites` + `checkCurriculumIntegrity` check the explicit edges: references, grade order, substantiation, and the absence of cycles.
  - `parseCalendarTable` + `compareWithCalendarTable` require the calendar config to reproduce every row of `drc-calendar-2026-27.csv` under both vacation policies.

  `readFoundationsParts()` finds the release, grade registry and calendar documents by their `schema` member among `content/v2/foundations/*.json`; you can also name them with `--release`, `--grades`, `--calendar`. The release names the objectives and prerequisite documents, and the calendar names its reference table. Every file read is recorded with its byte count and SHA-256. This package can carry **no** lesson, media, media decision, or assignment.
- **fixture** (tests only) is a small, explicitly supplied, fictional input (`teka-v2-fixture-package/1`, `fictional: true`, bounded sizes). It is never read from disk. Its lessons must be `contentOrigin: "test_fixture"`; a `canonical` lesson is refused (`canonical_lesson_refused`). The importer generates no lesson content.

Every reference is validated before anything is committed. Pure checks run before connecting. Calendar, assignment, grade and immutability checks run inside the transaction, before any write or the rollback.

- **Lessons** go through `lessonPlan` and `lessonPlanIssues` (A): the template parameter schema, the evidence mode served by each template, and objectives in the same release and grade. Each media reference must resolve to the pinned version and digest, with the right kind and release/grade scope, and must not be withdrawn or rejected.
- **Assignments** (`{calendar, grade, slotsPerDay, assignments[]}`) go through `learningSchedule` and `scheduleIssues` (A) against the referenced calendar version, which can come from the package or from the database. The date must be eligible under the calendar's default policy, the lesson must exist with the same grade and release and must not be rejected, and duplicate cells are refused.
- **Media** must be scoped to the release and its grades, and must not be withdrawn. An `approved` or `rejected` decision is accepted **only** in a fixture package (`media_decision_requires_fixture`).
- **Cross-release references.** 0024's `teka_v2.content_guard` lets a row point at a version owned by **another** release only once that release is published (`teka_v2.release_usable`). Otherwise the insert fails with SQLSTATE 23514 `teka_v2_reference_release`. The importer runs that same predicate as a preflight over the calendar versions its assignments use (from the package or the database) and over the media and lesson versions it names. Any version owned by an unpublished release is refused as `reference_unpublished`, naming the version and its owner, before anything is written. The SQL guard remains authoritative. The preflight runs after the immutability check, so a changed immutable version is still reported as `immutable_conflict` first. To use another release's calendar, that release must be published; the importer never publishes or approves it to make the reference pass.

## Mapping to `teka_v2` (B's schema, used as is)

| Source | Rows |
| --- | --- |
| registry grade | `grade` (code, `display_name` = `labelFr`, `sort_order` = ordinal × 10, `active` = status `active`). A missing grade is **inserted** (dynamic grades); an existing one must match, otherwise `grade_conflict`. |
| academic year | `academic_year`, created from the package calendar range if absent; otherwise its bounds must match (`academic_year_mismatch`). |
| release | `curriculum_release` (label = `releaseVersion`, status `draft`), plus one `release_event` `created` (only if none exists yet). |
| citations | `source_edition` `<releaseId>:<KEY>` (URL, SHA-256 if given) and `source_reference` `<releaseId>:<KEY>:rNNN` (locator = anchor), one per distinct (key, anchor). |
| package digest | `source_edition` `<releaseId>:package`, column `sha256` (the `created` event cannot carry a digest under B's check). |
| objective | `objective` (stable id, grade) and one **new** `objective_version` per release (`version_no` = previous max + 1). `metadata` = `teka-v2-objective-metadata/1`: band, applicability, citation, entry note, edges with basis and review, progression, evidence, review. |
| edge | `objective_prerequisite` between the two versions of the same release. |
| progression | `progression_step`: one row per objective × role (introduce / practice / consolidate / revise) in its stated month. Positions are 1..n per (grade, month), in the order of A's `gradeStageProgression`. |
| calendar config | `calendar_profile` + `calendar_profile_version` (`version_no` = config version, `settings` = the config JSON, `settings_sha256` computed by PostgreSQL over `settings::text`). |
| media | `media_asset` + `media_asset_version` (`metadata` = the full media record). A fixture decision becomes `media_review` (`decided_by` = `fixture-<role>@<date>`, note from the lineage). Draft or in-review media get **no** review row, so they stay visibly unapproved. |
| lesson | `lesson` + `lesson_version` (`version_no` = plan version, `template_ref` = first activity template, e.g. `listen-and-choose/1`, `schema_ref` = `teka-v2-lesson/1`, `content` = the dateless plan, `content_sha256` computed by PostgreSQL) + `lesson_media` (slot `a<index>.<role>`). |
| assignment | `daily_assignment` (release, calendar version, grade, date, slot) pointing to the immutable lesson version. The same version can serve several dates. |

**Calendar capacity.** The reference calendar has 305 days, 213 eligible by default and 189 eligible excluding vacations. Its 66 September 2026 (grade, date) slots (22 eligible dates × PS/MS/GS) are reported as **scheduling capacity** (`calendarWitness`). They are never lesson content, and the foundations path writes no assignment.

## Transaction, idempotency, immutability

Each package is imported in one transaction under `pg_advisory_xact_lock(hashtextextended('teka.v2.import.v1', 0))`, so concurrent imports are serialized. The package digest is the SHA-256 of canonical JSON covering the source file digests and all validated content, so any changed byte changes it.

| Situation | Result |
| --- | --- |
| Release absent | Preflight, insert, read-back comparison, then commit (`imported`). |
| Release present, same digest | Full read-back comparison; nothing is written (`unchanged`). |
| Release present, other digest | `version_conflict`; nothing is written. A changed package needs a new release id/version. |
| Another release reuses an immutable version (calendar, media, lesson) with different content, or a stable id with another grade | `immutable_conflict` |
| The package references an identical version owned by another release that is still a draft | `reference_unpublished`; nothing is written |
| Stored rows differ from the package at verification | `stored_state_tampered` |

The read-back compares, through business keys (never UUIDs), every row the release owns: release, grades, editions, references, objective versions, edges, steps, calendar/media/lesson versions, reviews, lesson media and assignments. It also checks that the release owns nothing unplanned, and that the `created` event and the status/`published` event agree. **No UPDATE or DELETE is ever issued.**

## Publication (B's mechanism, fixture only)

Publication is draft-only by default. `publish: true` is accepted only if all of these hold:

- the package is a fixture;
- every lesson is `test_fixture`;
- every media item used by a lesson is `approved`;
- `teka_v2.publish_release(text)` or `(text, text)` exists. If it does not, the result is `publication_unsupported` and the release stays a draft.

After the call, the importer checks the status, the `published_release` pointer and the `published` event. The CLI has no publish option, and the foundations package is refused (`publication_refused`).

## CLI

```sh
TEKA_ENV=test TEKA_V2_FOUNDATION=fixture DATABASE_MIGRATOR_URL=postgres://teka_migrator:…@db:5432/teka_test_xxxxxx \
  npx tsx scripts/v2/foundations.ts            # import or re-verify (draft)
npx tsx scripts/v2/foundations.ts --check     # validate sources + reference counts, no database
```

The CLI requires the reference counts (230 / 305 / 213 / 189 / 66). It prints identifiers and counts only.

## Tests (`tests/integration/v2-foundation-import.test.ts`)

- **Boundary:** production, local, staging, padded or cased `TEKA_ENV`; a closed gate; the app role; `teka_dev`; and a `?host=` override are all refused, with zero rows written. The foundations package cannot be published.
- **Foundations:**
  - Two concurrent imports give one `imported` and one `unchanged`.
  - Read-back on a separate connection finds 230 objective versions, all with source references and all provisional, plus editions with URL and digest, edges, 4 × 230 role steps (contiguous positions, months as stated), grades, one calendar version (2026-09-01..2027-07-02), and 305 / 213 / 189 / 66.
  - There are zero media, lessons, assignments, approvals or publications.
  - A repeat import is `unchanged` with identical table counts. A changed statement, or changed source bytes alone, gives `version_conflict` with nothing written.
- **Fixture (fictional):**
  - Each fictional release introduces and **owns** its calendar version `<releaseId>-cal`@1. It uses the foundations calendar's rules and bounds under a unique profile id, so the academic-year bounds still match. All its assignments therefore reference versions of the same release. The provisional foundations release stays an unpublished, unapproved draft.
  - A package whose assignments use the foundations calendar (`calendar: null`) is refused with `reference_unpublished` naming that calendar and its draft owner. Table counts are unchanged and the foundations release is still a draft.
  - A canonical lesson is refused, and a weekend date is refused (`date_not_eligible`) before commit.
  - Draft import: two lesson versions share `listen-and-choose/1`; `LSN2-PS-9001` v1 serves 2026-09-01 and 2026-09-02 as **one** version; lesson content holds no date; there are 3 approved fixture reviews with provenance; dynamic grade `ZX` is inserted. Nothing is reused across releases: the calendar version is owned by the release, and no assignment points at another release's calendar or lesson version.
  - Re-import is `unchanged`. A changed lesson under the same version gives `version_conflict`. Another release naming the same immutable versions with other content gives `immutable_conflict`.
  - A second release gets objective version 2, keeps in-review media with no review row, and is refused publication.
  - Publication of the approved fixture goes through B's function when it exists; otherwise the result is `publication_unsupported` and the release stays a draft. The foundations release stays a draft.

**Scaffold.** While A's release, grade-registry, prerequisite-set and calendar-config JSON files are not yet in `content/v2/foundations`, the test derives them **in memory** from the two preplaced files, labelled as a test scaffold. It is never written anywhere, and the real documents replace it automatically when present. The CLI never uses the scaffold: it refuses with `source_missing`.

## Dependencies and open points (for Codex review)

- **B (migration 0024 SQL), checked against the actual file:**
  1. `content_guard` binds `settings_sha256` / `content_sha256` to `public.teka_jsonb_sha256(x)`, which is `encode(sha256(convert_to(x::text,'UTF8')),'hex')`. That is the expression the importer writes.
  2. The `release_created` AFTER INSERT trigger already records the `created` event, so the importer's guarded insert is a no-op.
  3. `publish_release(text)` is the only signature. It refuses unapproved lesson media and unpublished cross-release references, then writes the `published` event and the pointer.
  4. `release_usable` is the cross-release rule above. It was the cause of the earlier 23514 fixture failures: the fixture assignments used the foundations calendar, which a draft release owns.
- **Typecheck:** `checkCurriculumIntegrity` returns `{ code, ref }` objects. `packageIssues` now flattens each one to a bounded `code:ref` string (code ≤ 64 characters, ref ≤ 160).
- **A:** the grade labels and ordinals in the registry must match the seeded `PS` / `MS` / `GS` rows (`Petite section` 10, `Moyenne section` 20, `Grande section` 30), otherwise the result is `grade_conflict`.
- `template_ref` names only the first activity's template. The full per-activity template list is in `content`.
- **Not run:** the import-fix correction (TEKA-V2-P02-CORRECT) was also written without a shell, so no typecheck, lint, unit or integration run was possible. Codex's independent rerun is the verification. The suite needs the compose `tools` service with migration 0024.
