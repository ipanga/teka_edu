# Phase 05-B isolated playback verification (22 pinned version 2 lessons)

Written 2026-12-05, reconciled 2026-12-06 to final evidence. Local fictional lab only, never production. A pass is
synthetic technical evidence, not listening, educator or rights review.

**Result.** The 22 corrected editions were appended after the exact accepted runtime edition at version 1 or 2; each new
runtime edition is old+1. All 22 passed in Chromium, and six representative lessons passed in WebKit, on the final
mobile CSS checks. PS and MS 3 September runs that were still in progress were preserved by registering a separate
fictional family. This does not approve production, rights or educator review.

| File | Does |
| --- | --- |
| `lab.mjs` | `plan` (files only), `init` (one new clone and media root), `seed` (version 2, one transaction) |
| `probe.cjs` | Chromium playback: the Phase 04 probe with exact-once overrides; the original is not edited |
| `prove-build.mjs` | Ties `.next` to this worktree and to the running server |

## Scratch wrapper

The wrapper was not seen by the author. Below, `$WRAP` stands for it: it is assumed to export the lab environment and
run the command it is given. Needed: `TEKA_ENV` (`test` or `ci`), `DATABASE_ADMIN_URL` (superuser, `/postgres`),
`DATABASE_URL` (`teka_app`, the fictional source), `TEKA_V2_PILOT_MEDIA_ROOT` (source media),
`BETTER_AUTH_SECRET`, `TEKA_V2_FOUNDATION=fixture`. Both URLs must be `127.0.0.1:45530`. `TEKA_V2_RELEASE` unset.
The wrapper must not overwrite the overrides of step 2; if it does, apply them inside it.

## 1. Initialise (from the repository root)

Choose a source in which each of the 22 date and grade slots has a visible **version 1** edition (the Phase 05
fixture, `teka_test_phase05_readiness`, is the intended one; not checked).

```sh
TARGET=teka_test_p05b_play_20261205
OUT=/private/tmp/teka-p05b-play.NEW        # must not exist; outside the repository
$WRAP node_modules/.bin/tsx docs/v2-phase05b/playback/lab.mjs plan
$WRAP node_modules/.bin/tsx docs/v2-phase05b/playback/lab.mjs init --source SOURCE_DB --target "$TARGET" --pg-bin /ABS/pg/bin --out "$OUT"
$WRAP node_modules/.bin/tsx docs/v2-phase05b/playback/lab.mjs seed --target "$TARGET" --out "$OUT"            # dry run
$WRAP node_modules/.bin/tsx docs/v2-phase05b/playback/lab.mjs seed --target "$TARGET" --out "$OUT" --commit   # writes seed.json
```

`seed` refuses the whole set unless every slot matches exactly: date, grade, one visible edition that is the latest, at
version 1 or 2 (it appends old+1; earlier editions are never touched; both versions go in the receipt), wording equal to the base source, media digests equal to `fixture-edition-use.json`. It appends
version 2 through the 0025 edition and event guards; the pointer moves by those triggers only.

Synthetic marking: every `published` and `superseded` event carries a `SYNTHETIC TEST EVIDENCE` reason and the
non-account actor `00000000-0000-4000-8000-00000005b000`; new editions carry the same creator. `actor_role` is
`editorial_owner` only because the schema requires a role. `edition_approval` is not written.

Preservation: attempts, attempt events, earlier editions, earlier events and approvals are counted and digested before
and after, inside the transaction. Any difference rolls back. SQL was used instead of the editorial API, so **this
does not test the editorial API, its MFA or its RLS**.

## 2. Build, start and prove

Environment overrides for the app process (set inside the wrapper's shell, without printing URLs):

- `DATABASE_URL`: only the database name changed to `$TARGET`
- `TEKA_V2_PILOT_MEDIA_ROOT="$OUT/media"`
- `APP_ORIGIN=http://localhost:4393`
- `TEKA_V2_PILOT_FIXTURE_DAY=<date being probed>`

```sh
npm ci && npm run typecheck && npm run lint
$WRAP npm run build
$WRAP npx next start --hostname localhost --port 4393        # with the overrides; restart for each date
$WRAP node docs/v2-phase05b/playback/prove-build.mjs http://localhost:4393
```

Keep the JSON. A proof needs: exit 0, `inputsNewerThanBuild` empty, `served: "this_build"`, and the same `buildId` and
`inputsSha256` before and after the browser runs. It compares modification times and one build-specific static file;
it does not prove a reproducible build. `next start` may warn about `output: standalone`; if it does not serve, run
the standalone server laid out as in the Dockerfile and prove that one instead.

## 3. Browser QA (only when the supervisor invokes it)

`FIXTURE.json` is the existing private probe fixture (mode 600, outside the repository, one fictional child per
grade). Its accounts exist in the clone. The probe writes runs.

```sh
TEKA_P05B_SEED="$OUT/seed.json" node docs/v2-phase05b/playback/probe.cjs 2026-09-03 /ABS/FIXTURE.json "$OUT/qa"
```

It plays only the corrected grades of that exact date, requires the seeded edition id at version 2, content equal to
`lessons.json` with pins, and every served asset's bytes and decoding, then plays to completion with overflow and axe
checks. Reports are `<date>-p05b.json` (their `batch: "1"` field is meaningless).

Representative set (all three mechanics present in these 22 lessons, 6 lessons):

| Date | Grades | Covers |
| --- | --- | --- |
| 2026-09-03 | PS, MS | listen-and-choose, sort-by-group, corrected demonstrations |
| 2026-09-08 | PS, GS | sort-by-group, new intro pictures |
| 2026-09-22 | MS, GS | four-choice MS 22, adult-led |

All 22 needs the 15 dates: 03, 04, 07, 08, 09, 10, 11, 14, 16, 17, 18, 22, 24, 25, 29. Report exactly which ran.

## Honest gaps

- WebKit covered six representative lessons only, not all 22. Chromium covered all 22.
- Audio is fetched, digest-checked and decoded. **Not verified: that the player plays it, when, or how it sounds.**
- Intro pictures are decoded when rendered, but not asserted to be on the right screen.
- No compare, match, order or build mechanic occurs in the 22. Adult-led screens record participation only.
- Chromium for all 22, WebKit for six. No physical device, touch or screen reader.
- Earlier Phase 04 / 05 passes are for version 1 content and count for nothing here.
- An unfinished version 1 run keeps showing version 1 to that child. `seed` lists those slots; use another fictional
  child or finish the run in a fresh clone's source beforehand. Never edit the attempt.
- Replay and history of superseded version 1 runs in the browser are not exercised by the probe.
- A slot already at version 2 (Phase 05's accepted PS 3 September, restored art) gets version 3; its wording and pins must
  still equal the base source and `fixture-edition-use.json`. A visible version 3 or higher, or a non-latest one, is refused.
- The clone, dump and media copy are kept; nothing drops them. `source.dump` holds fictional data, mode 600.
- 0026 is neither required nor exercised.
