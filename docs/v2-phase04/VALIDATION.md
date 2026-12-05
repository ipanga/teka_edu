# September package validator

`scripts/v2/september.ts` is read-only and offline. It writes nothing and never approves, releases or publishes. `OK` means technically consistent only.

```sh
node_modules/.bin/tsx scripts/v2/september.ts            # matrix
node_modules/.bin/tsx scripts/v2/september.ts batch 1    # one batch
node_modules/.bin/tsx scripts/v2/september.ts full       # all five batches
node_modules/.bin/tsx scripts/v2/september.ts baseline   # print pilot file hashes
tools/test-runner/node_modules/.bin/vitest run --project unit tests/unit/v2-september.test.ts
```

Exit code: 0 OK, 1 issues, 2 usage or read failure.

## Modes

| Mode | Matrix and pilots | Candidate files present | Missing files |
| --- | --- | --- | --- |
| `matrix` | checked | not read for content (`not_checked`) | not reported |
| `batch N` | checked | all validated, from any batch | required for batch N only |
| `full` | checked | all validated | all 63 required |

`batch N` does not require earlier batches. The report counts `baseline_pilot`, `authored_valid`, `invalid`, `missing_required`, `missing_not_required`, `not_checked` and the matrix `approval_status` values. It always reports `release: none`.

## Pilot baseline

The three 3 September slots are references to `content/v2/pilot/`, with no copy under `content/v2/september/`. `SEPTEMBER_BASELINE` pins the raw SHA-256 of each file at the accepted checkpoint. Any byte change fails with `hash_changed`; the `baseline` command prints the current digests for comparison. Do not repin without a new accepted checkpoint.

## Candidate contract

One file per slot: `content/v2/september/<YYYY-MM-DD>/<PS|MS|GS>.json`.

```json
{
  "schema": "teka-v2-september-candidate/1",
  "status": "authoring_only",
  "lessonId": "LSN2-PS-9002",
  "version": 1,
  "fixture": { "fixture": "teka-v2-pilot-fixture/1", "provisional": true, "grade": "PS", "plannedDate": "2026-09-01", "mediaPinning": "unpinned", "lesson": {} },
  "media": { "schema": "teka-v2-pilot-media-requests/1", "provisional": true, "note": "...", "illustrationStyle": "...", "requests": [] }
}
```

- `lesson` is a shared `teka-v2-pilot/1` descriptor. `media` is a shared media-requests document.
- Every object is strict, so approval, review or release fields are refused.
- Each media request has `grades` equal to the file's grade and `usedBy` listing only this lesson's tags. Every use is declared and none is extra.
- An asset (`mediaId@version`) reused across files or pilots must have the same description.
- Lesson ids are unique across candidates and pilots.
- Title, grade, date, objective set and mechanic match the matrix row. Enrichment never adds an objective.
- Files outside the contract path, for a non-eligible date or for a pilot slot are `orphan:`. Symlinks and files over 512 KiB are refused.

## Matrix checks

22 eligible September dates from the committed calendar, times three grades; batches of 5, 5, 5, 5 and 2 dates; unique slots; objectives of the row's grade, introduced in 2026-09 and not off-screen; every such objective assigned at least once; evidence mode P exactly on guided-practice rows; `technically_validated` only on the pilots, otherwise `planned`.

## Mechanic names

| Matrix mechanic | Activity kind |
| --- | --- |
| `current:<kind>` | `<kind>` |
| `registry-only:guided_practice@1` | `guided_practice` |
| `proposed:place_one_each`, `proposed:build_collection` | `build_collection` |
| `proposed:match_equal_sets` | `match_equal_sets` |
| `proposed:order_sequence` | `order_sequence` |

`order_sequence` takes 2 to 5 pictures; `startOrder` is a permutation that is not already solved (with 2, the reverse order).

`build_collection` has an optional `model: { quantity }`: the model repeats the activity's own `token` (no extra media) and is shown during practice without a numeral, with a text description for assistive technology. It requires exactly one target, and `quantity` (1 to 10) must equal that target's `count`. `supply` must still exceed it. Omit the field when there is no model.

No September lesson is authored yet, so `batch N` and `full` report missing slots.

Publication-readiness (pinned refs, media index, rights, human review) is not checked.
