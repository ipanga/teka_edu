# Multi-month child preview + vacation / library-date UI (TEKA-V2-P06C, 2026-12-07)

LOCAL ONLY, fictional data. Nothing deployed, pushed or published; no production access; V2 stays disabled in
production. All checks below were run by the authoring agent (Claude Code): SELF-VERIFICATION, not an independent
review. No human gate (owner visual acceptance, supervised child test, listening) is closed by anything here.

Branch `claude/v2-multimonth-preview` (from 54850b8), worktree `/Users/Apple/.codex/worktrees/teka-v2-multimonth/teka_edu`.
Run folder (scripts, logs, store, builds; not committed): `/private/tmp/teka-p06c-multimonth/`.

## Setup

- Database `teka_test_p06c_multimonth`: pg_dump/pg_restore clone of `teka_test_p06b_final` (source only read);
  per-table row counts equal to the source; purpose class `fictional_fixture`. 261 visible editions
  (Sep 66, Oct 66, Nov 63, Dec 66). The owner's `teka_test_p06b_final` was not modified.
- Media store `/private/tmp/teka-p06c-multimonth/media-store` built by `docs/v2-phase06/tools/build-media-store.py`
  (`media-store-build.txt`): four complete manifests, never merged, each in `<store>/<sha256>/`:

  | order | month | source root | manifest | entries | files (verified) |
  |---|---|---|---|---|---|
  | 1 (shared art) | September | `/private/tmp/teka-v2-phase05b.Wl0K8L/media` | `185af54c…` | 1278 | 1194 |
  | 2 | October | `teka_edu-evidence/v2-october-2026/media-root-v1` | `c263de2d…` | 1368 | 1296 |
  | 3 | November | `teka_edu-evidence/v2-november-2026/media-root-v3` | `620b7312…` | 1323 | 1240 |
  | 4 | December | `teka_edu-evidence/v2-december-2026-r3/media-root` | `5ffdea1b…` | 1264 | 1157 |

- Builds: after = standalone of 79a924d (`/private/tmp/teka-p06c-multimonth/standalone`); before = a clone of the
  owner's Phase 06-B standalone (7920563, no `src/` difference to 54850b8) with ONE media root (December r3).
- Server: `child-preview.sh --media-store … --day 2026-12-31 --port 4410` (`child-preview-check.txt`: `--check`
  passed: `/` 200, unauthenticated child page 303 to `/connexion`, `/api/health/ready` 200).
- Browser: Playwright WebKit 27.2 headless (Playwright's Chromium is not installed on this machine any more; WebKit is
  not Safari). 1440x900 and 390x844.

## Results

1. **Every approved media version resolves** (`media-resolution.json`, app code `pilotMediaIndexFor` /
   `pilotMediaIssues` over the 261 visible editions): unresolved 0. Sep 66/66 editions, 1742 media uses, 1243 refs,
   1181 files; Oct 66/66, 1866 uses, 1362 refs, 1296 files; Nov 63/63, 1772 uses, 1317 refs, 1240 files; Dec 66/66,
   1793 uses, 1258 refs, 1157 files. Each month resolves against its own manifest only.
2. **No library cover missing** (`library-after-2026-12-31.json`, fixture day 2026-12-31): per grade (PS, MS, GS)
   87 cards = Sep 22 + Oct 22 + Nov 21 + Dec 22, covers loaded 87/87, broken 0, absent 0, all playable (revision).
   Every library-media URL carried by the page fetched and digest-checked: PS 1458/1458, MS 1593/1593, GS 1600/1600
   answered 200 with a body whose SHA-256 equals the requested digest.
   Before (`library-before-2026-12-31.json`, old build, December root only): 87 cards per grade, 22 covers, **65 without
   cover** (all of Sep-Nov).
3. **Earlier lessons selectable from the library**: all 87 cards per grade are playable as revision (in-memory run,
   nothing written; `library.ts`: past learning days from the enrollment start through the fixture day, never a
   future date). The daily view offers only the fixture day's lesson. No text says « en retard ».
   Later lessons: only days up to the fixture day are listed (product rule); pick a later `--day` to reach them.
4. **Historical progress unchanged** (`progress-before.txt` = `progress-after.txt`, `tools/progress.sql`): row count +
   md5 of all rows of lesson_attempt (645), attempt_event (6705), lesson_edition (272), visible_edition (261),
   edition_event (283), child_grade_enrollment (28), daily_assignment / learning_session / activity_event /
   observation (0) identical after all browser and curl checks.
5. **Unauthorized media access refused** (`security-curl.tsv`, `tools/sec-check.sh`, 42/42 passed): own child 200 with
   the exact digest; unauthenticated 401; another household's child (PS and GS) 404; unknown child id 404; an MS-only
   digest asked for the PS child 404 (control: the MS child gets it, 200); unknown digest 404; each of the 4 manifest
   digests used as a media id 404; upper-case digest, `.webp` suffix, extra query parameter, missing `child` 404;
   traversal (`..%2F…/manifest.json`, `%2e%2e%2fmanifests.txt`, raw `../../`, `<digest>/../manifest.json`,
   `<digest>/manifest.json`) 404; cross-site fetch 403; PUT/POST/DELETE/PATCH on both media routes 405; bytes
   unchanged afterwards.
   **Replaced file** (`tamper.txt`): the served file replaced with same-size bytes in all 4 store copies -> 500 (body
   names neither the digest nor the store), restored -> 200 with the right digest; store fingerprint equal before/after.
6. **Script safety** (`child-preview-refusals.txt`): upper-case / duplicate / empty `manifests.txt`, symlinked month
   directory, symlinked or altered `manifest.json`, symlinked store, both `--media-root` and `--media-store`, store
   inside the repository: all refused before anything starts.
7. **UI (owner decisions)**, screenshots in `screenshots/` (before/after, 1440 and 390 px, PS child, day 2026-12-31):
   - (a) vacation day: child home shows « Jour de vacances : activité facultative »; the parent zone shows the note
     « Les leçons proposées pendant les vacances sont facultatives : rien n'est obligatoire, aucun retard n'est compté
     et il n'y a rien à rattraper. » and the plan line ends « · facultative (vacances) ». The API reports
     `duringVacation: true` on 2026-12-31 for PS/MS/GS; library cards of vacation days (8 per grade: Nov 5-6, Dec 23,
     24, 28-31) read « 23 déc. · vacances, facultatif ». On a vacation day not yet played, Oka's greeting becomes « …
     C'est les vacances. Si tu en as envie, touche le gros bouton vert… » (unit-tested; the PS fixture day here was
     already completed, so the screenshot shows the « Bravo » greeting).
   - (b) library cards show the lesson date: the two PS « Les couleurs du marché » read « 8 sept. » and « 7 déc. »
     (`*-couleurs.jpg`, `*-couleurs-dec.jpg`). Lesson content unchanged (dates come from the edition row).
   The full-page 390 px parent screenshots show the sticky header and bottom navigation drawn over the content: a
   capture artefact of full-page screenshots, present in the before images too.
8. Unit / static: `npm run typecheck` 0, `npm run lint` 0, `npm run test:unit` 68 files / 1588 tests passed (includes
   the new `tests/unit/v2-pilot-media-store.test.ts`, 15 tests, and `tests/unit/v2-pilot-vacation-library.test.ts`,
   8 tests). Integration tests (database) and e2e suites were NOT run.

## Open

- Owner visual acceptance of the two UI items (human gate).
- September's media root exists only under `/private/tmp` (volatile); archive it to the evidence folder (owner decision).
- January 2027: same mechanism (add its root to the store build) once January is authorized and published locally.
- No fresh-context reviewer has looked at the `media.ts` change yet (security-relevant: recommended before merge).
