# Disposition of review 06-C (multi-month media store + vacation / library-date UI)

Review: `REVIEW-06C-MEDIA-STORE.md` (fresh-context, 0 BLOCKER, 1 MAJOR, 3 MINOR, 8 NOTE). Fixes by the authoring
agent (Claude Code) on `claude/v2-multimonth-preview` (from 25d238a), 2026-12-07. These fixes are SELF-VERIFIED; no
reviewer has looked at them yet. Local only. Nothing deployed or pushed.

| id | severity | disposition | change | verification |
|---|---|---|---|---|
| S-1 | MAJOR | FIXED | `tests/integration/v2-pilot-family.test.ts:446`: the expected plan now includes `duringVacation: false` | Full integration suite run (below); `v2-pilot-family` + `v2-pilot-library` 32/32 (`disposition/integration-pilot-files.txt`) |
| S-2 | MINOR | FIXED (fixture store only) | `media.ts`: in store mode an accepted manifest is remembered with its lstat stamp (dev, inode, size, mtime ns, ctime ns). An identical stamp, for the same listed digest, reuses the parsed index without re-reading or re-hashing. Any change, swap, symlink or removal re-reads the file and repeats every check. Asset bytes are still read and SHA-256-checked on every request. The cache is bounded (16). The canonical store and single-root fixture are unchanged (they always re-read). | New unit tests: same object reused; same-size in-place edit -> `sha256:not_approved`; restored -> ok; symlinked manifest -> `manifest_unreadable`; tampered asset after cached manifest -> 500 |
| S-3 | MINOR | FIXED | `tests/integration/v2-pilot-library.test.ts`, new describe « multi-month fixture store »: a two-manifest store on a disposable DB. (1) Library: a month-B lesson gets its cover from manifest B and the library-media route serves it; the month-A lessons resolve; a lesson whose refs span both manifests is listed with no cover, no intro and empty play media. (2) Family player (`GET /api/v2/pilot/children/{id}?lessonVersionId=`): the day's lesson gets its media from manifest B; the daily media route serves bytes matching the digest. (3) A store with an unloadable listed month, or a malformed list, gives no media in the library or the player. | 3/3 passed. Mutation `pilotMediaIndexFor(...)` -> `store.indexes[0]` in library.ts is killed (1 failed), and the file was restored |
| S-4 | MINOR | FIXED | `build-media-store.py`: non-UTF-8 or invalid JSON, a non-object manifest or entry, and a non-integer or non-positive `bytes` now fail with a clean `build-media-store:` message (exit 1). I/O and copy errors are also routed to `fail()`. The build is atomic: work happens in a private sibling `.build-media-store-*` directory, which is renamed to `--out` only after full verification and removed on any failure, including interruption. | `disposition/build-media-store-refusals.txt`: bad JSON, latin bytes, a list, a non-object entry, string `bytes`, and a missing file in the 2nd root are all refused, with 0 leftovers. A valid 2-root build gives 2 dirs + manifests.txt. Exit code 1 checked. |
| S-5 | NOTE | ACKNOWLEDGED | None. The release checks are redundant by construction (fixture and release flags are mutually exclusive). They are kept as defence in depth. | — |
| S-6 | NOTE | FIXED | `servePilotMedia`: in store mode, if any listed manifest fails to load, every media URL gets 404. This matches the pages ("closed as a whole"). It is cheap because of S-2. | Unit test: valid store 200; the same store plus an unlisted/missing digest -> 404; integration (3) above |
| S-7 | NOTE | ACKNOWLEDGED | None. A digest whose mime differs across months cannot occur with the current roots (the builder's aliases agree within each manifest; bytes are always digest-verified). A cross-month mime check in the builder is left for later. | — |
| S-8 | NOTE | ACKNOWLEDGED | None. This is the same TOCTOU bound as the existing canonical store (manifest and file digests are always re-verified). | — |
| S-9 | NOTE | DOCUMENTED | REVIEW-HUB « Aperçu enfant »: shared art and editorial media checks use the first listed manifest; editorial media badges of other months are not meaningful on a store-backed server. | — |
| S-10 | NOTE | ACKNOWLEDGED | None (no grant or child data is cached; the digest is re-checked). | — |
| S-11 | NOTE | FIXED (wording still needs the educator gate) | The library date line now reads « 23 déc. · vacances · activité facultative », consistent with the badge « Jour de vacances : activité facultative ». The card button has `aria-label` = title, FULL date, vacation mention, status, e.g. « Les couleurs du marché, lundi 7 décembre 2026, Nouveau ». | Unit tests on `libraryDateFr` / `libraryCardNameFr` and the card source. e2e locators use `data-activity`, so they are unaffected. Badge contrast and screen-reader output were NOT checked in a browser. |
| S-12 | NOTE | ACKNOWLEDGED | None. `duringVacation` also applies in canonical mode (pure calendar function; it defaults to false). Mention this in release notes. | — |

## Runs (2026-12-07)

- `npm run typecheck` exit 0; `npm run lint` exit 0.
- `npm run test:unit`: 70 files, 1619 tests passed (`disposition/unit-summary.txt`).
- `npm run test:integration`, FULL suite (each file creates and drops its own `teka_test_<label>_<hex>` database on
  127.0.0.1:45530): 50 files passed, 1 skipped, **1 failed**, 918 tests passed, 21 skipped, **1 failed**
  (`disposition/integration-full-summary.txt`).
  - The failure is `mail-outbox.test.ts` « real local Mailpit inbox »: `abandoned_not_accepted`. The local Mailpit
    container `teka-v2-phase04-mailpit-qa` was stopped. This is environmental and unrelated to these changes.
  - Rerun of that file with the container started: 37/37 passed. The container was then stopped again (start and stop
    times are recorded in the run folder).
  - The full suite was not rerun as a whole with Mailpit up.
- `v2-pilot-library` + `v2-pilot-family` (verbose): 32/32 passed, including the three new store tests.
- Protected databases untouched: `teka_test_p06b_final` and `teka_test_p06c_multimonth` have identical row count + md5
  of attempts, attempt events, editions and visible editions before and after all runs. The list of `teka*` databases
  is identical before and after (`disposition/protected-dbs-*.txt`).

## Open

- No fresh-context review of these fixes yet.
- Educator wording and the owner visual gate for the UI items are still open.
- The evidence screenshots in `../multimonth-preview/` predate the S-11 wording change; the library line there reads
  « vacances, facultatif ».
