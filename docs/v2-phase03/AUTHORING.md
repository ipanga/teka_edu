# V2 Phase 03 — pilot package validation and authoring core

Status: **offline, fixture-only, nothing written.** The code is `src/server/v2/pilot/authoring.ts`, the command is `scripts/v2/pilot.ts` and the tests are `tests/unit/v2-pilot-authoring.test.ts`. None of them connects to a database, reads an environment variable, uses the network or writes a file. Seeding and publication are **not implemented**. The coordinator owns them until the pilot storage SQL is settled.

## 1. What a package is

A **package** is a strict manifest (`teka-v2-pilot-package/1`, Zod `pilotPackageManifest`). It names:

| Member | Meaning |
|---|---|
| `releaseId`, `calendar` | Must equal the foundations release (`fr-cycle1-2026-2027`) and calendar version (`drc-preschool-2026-2027@1`) |
| `contentOrigin` | `test_fixture`. `canonical` parses only so that it can be refused explicitly (`canonical_activation_not_available`). It is never inferred |
| `scope` | `grades`, `month` (every planned date must fall in it), `versionsPerGrade {min,max}` and `kinds` (each mechanic that must appear at least once) |
| `versions[]` | One or more `{ lessonId, version, source }`. The manifest pins the identity; the source file holds the content |
| `mediaRequests` | Optional `teka-v2-pilot-media-requests/1` lookup: kind, grades, French alt text, transcripts, usage tags, group layouts |
| `mediaIndex` | Optional `teka-v2-pilot-media-index/1`: Phase 02 `mediaMetadata` entries (digest, path, rights, review lineage). **Required for publish** |

Each version file is a `teka-v2-pilot-fixture/1` object (`pilotFixture`): `provisional`, `grade`, `plannedDate`, `mediaPinning` (`unpinned` | `pinned`) and `lesson`. The lesson is the shared `teka-v2-pilot/1` descriptor from `src/shared/contracts/v2/pilot.ts`, validated by `pilotLesson` itself and never by a copy. Every object is strict. A `review`, `approved`, `rights`, score or activation field is refused, not ignored.

The **reference package** is `PILOT_REFERENCE_MANIFEST`: exactly three provisional versions, `LSN2-PS-9001@1`, `LSN2-MS-9001@1` and `LSN2-GS-9001@1`, from the three `content/v2/pilot/*.json` fixtures, planned on 2026-09-03 (a Thursday). The ids use the `9xxx` block, which is reserved here for pilot fixtures. **Coordinator decision:** confirm or replace this block before anything is seeded.

## 2. Paths

Every path is the literal `content/v2/pilot/<kebab-name>.json` (`pilotContentPath`). That covers the manifest members, `--manifest`, `--baseline` and the keys of `pilotSourcesFromTexts`. `readPilotFile` checks the literal first. It then resolves the real path and requires it to sit **directly** in the real `content/v2/pilot` directory, so a symlink cannot escape. The file must be a regular file of at most 512 KiB, with valid UTF-8 and valid JSON. Each file's byte length and SHA-256 are recorded. Files the manifest does not name are refused (`source_not_in_manifest`).

## 3. Checks (`checkPilotPackage(sources, ctx, { mode })`)

`ctx` comes from `pilotContextFromFoundations(loadFoundations(root))`: grade registry, release, objectives and calendar. Every issue is returned as a bounded string, and the function does not throw for content problems.

- **Grade:** each scope grade is known, active and in the release. Each version's grade is in scope and equals the grade segment of its lesson id. Every scope grade has between `versionsPerGrade.min` and `versionsPerGrade.max` versions.
- **Date:** `plannedDate` is in the scope month and inside the calendar range. It must also be **eligible under the calendar's default policy** (`expandCalendar(config)`; holidays and weekends are excluded). The scope month must lie inside the release window.
- **Objectives:** each objective is known, in the same release and grade, and introduced (`progression.introduce`) by the planned month. Each activity's mechanic must serve its objective's evidence mode. `PILOT_KIND_EVIDENCE` maps all three mechanics to `O`, as `listen_and_choose@1` does.
- **Design coverage:** the shared contract checks the renderer fields, objectives served, feedback and mechanic rules. The package also requires every scope mechanic to be used, and no two lessons may share a title.
- **Media requests (optional lookup):** each use names a requested `(mediaId, version)` of the same kind whose grades include the version's grade. The request must declare the exact usage tag `<GRADE>:<activityKey>:<role>`. An audio transcript must equal the activity's French text exactly. A compare group picture must carry a layout whose quantity equals the activity quantity, and a style master is never used. The match is exact both ways for every grade the package covers: an unused declared tag is refused.
- **Media index (optional in draft, mandatory and exact in publish):** every used ref has an entry and no entry is unused. Each entry's digest equals the pin, and its kind, release and grade scope match. It must not be rejected or withdrawn. For publish, every used version must be **approved**; the Phase 02 schema already requires the approving lineage entry to come from an owner or educator. Transcripts must equal the lesson text and alt text must equal the request.
- **Publish only:** every version must be `pinned` and `provisional: false`, and `mediaIndex` must be present.
- **No false approvals:** this code never creates, infers or upgrades a review or a rights record. Without an index, the preview shows `review: "not_reviewed"` and `rights: null`.

Unpinned refs are validated strictly as `(mediaId, version)`. They get a per-ref probe digest only for the duration of the shared contract's refinements. The probe never leaves the function: the candidate keeps the lesson unpinned and `pins: null`.

## 4. Candidate, identity, digests

A successful check returns a `PilotPackageCandidate` that is always `status: "draft_candidate"` and `activation: "inactive"`. Its versions are sorted by `<lessonId>@<version>`. Each version has an identity (`pilotVersionIdentity`) with these fields:

- `sourceSha256`: the file bytes, for audit.
- `contentSha256`: canonical JSON of `{schema, lesson, pins}`. It does not depend on formatting or on the planned date, because a lesson is dateless and the date is schedule.
- `mediaSetSha256`: the sorted unique refs with their kind and pin.

`identity.packageSha256` is the SHA-256 of canonical JSON (sorted keys) over the release, origin, calendar, sorted scope, sorted identities and the request/index file digests. Manifest order does not change it; any content or byte change does.

## 5. Preview

`pilotPreview(candidate, version)` / `pilotPreviews(candidate)` return a typed `teka-v2-pilot-preview/1` projection. It holds the title, parent summary, objectives with statement, evidence mode and introduce month, and every activity's texts and options (with the correct answer, group or quantity). It also holds each media item with its uses, alt text or transcript, text source, review and rights. `player` is `{ lessonId, version, content }` (the `PilotPlayerLesson` shape) only when the version is pinned; the content is re-pinned and re-validated with `pilotLesson`. A renderer route comes later. The preview carries answers, so it is an **editorial** projection and never a child payload.

## 6. Editable-draft policy and roles

`PILOT_AUTHORING_POLICY` (also printed by `prepare`):

- **Draft:** a version absent from the baseline is freely editable. Every run re-validates the whole package.
- **Frozen:** a version present in a baseline identity report (`--baseline`) is frozen. A content change is refused (`frozen_version_changed:<key>:bump_to_<n>`) until it takes the next version number. New versions must be contiguous (`version_gap`). A planned-date change is reported as `replanned`; dropped versions are reported, not refused (stored rows are immutable anyway).
- **Roles** mirror the 0024 grants (`docs/v2-phase02/STORAGE.md`):
  - the **author** edits files and runs this command offline;
  - **`teka_migrator`** is the only role that may later write `lesson_version` / `lesson_media` rows into a **draft** release and call `teka_v2.publish_release()` (that function independently refuses unapproved media);
  - **`teka_app`** reads published rows only;
  - **`teka_editor`** has no `teka_v2` privilege.

  No new role, grant or definer is needed.

## 7. Command

```
tsx scripts/v2/pilot.ts [check|prepare|identity|publish-check] [--manifest content/v2/pilot/<name>.json] [--baseline content/v2/pilot/<name>.json]
```

| Command | Output |
|---|---|
| `check` (default) | One line per version (grade, key, date, title, activities, objectives, media count, content digest), the package digest and the publication blockers. Without `--manifest` it also asserts the reference: **exactly three versions, PS / MS / GS, September 2026**, all three mechanics, requests present |
| `prepare` | JSON `{ identity, policy, revision, previews }` for editorial review |
| `identity` | The identity report alone. Redirect it to keep it as a future `--baseline` |
| `publish-check` | Publish-mode validation. Exit 1 with the blockers, or a "publishable, still inactive" line. Never writes |

`seed` and `publish` are refused with an explicit message. Exit codes: 0 when valid; 1 for issues, unmet reference expectations, a changed frozen version or a refused argument.

Expected today: `check` passes, and its publish line lists `media_index_required` plus `unpinned_media` and `provisional_not_publishable` for each of the three versions. No media bytes, digests or reviews exist yet.

## 8. Orchestration surface

Schemas: `pilotPackageManifest`, `pilotPackageVersion`, `pilotFixture`, `pilotMediaRequests` (`pilotIllustrationRequest`, `pilotAudioRequest`, `pilotUsageTag`), `pilotMediaIndex`, `pilotVersionIdentity`, `pilotIdentityReport`, `pilotContentPath`.

Functions: `readPilotFile`, `readPilotSources`, `pilotSourcesFromTexts`, `pilotContextFromFoundations`, `checkPilotPackage`, `pilotReferenceIssues`, `pilotRevisionIssues`, `pilotPreview`, `pilotPreviews`, `pinPilotLesson`, `canonicalJson`.

Constants: `PILOT_REFERENCE_MANIFEST`, `PILOT_AUTHORING_POLICY`, `PILOT_KIND_EVIDENCE`, and the schema literals.

## 9. Open for the coordinator

1. The storage mapping of a pilot version: `lesson_version.schema_ref` / `template_ref` for `teka-v2-pilot/1`, and `lesson_media` slot naming (`<activityKey>.<role>` is the natural key here). It also needs a decision on whether the lesson date becomes a `daily_assignment` row.
2. The `9xxx` pilot lesson-id block.
3. Where the media index file will live once bytes exist. It must be a `content/v2/pilot/*.json` path to pass these checks, or this rule must be widened deliberately.
