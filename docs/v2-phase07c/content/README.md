# Phase 07-C content stream (decisions 13, 15, 6, 17)

Written 2026-12-08 by the content stream (Claude Code, branch `claude/v2-p07c-content`, from fed6462). Local only:
nothing pushed, deployed, activated or published outside disposable `teka_test_p07c_content*` databases. The owner
preview (`teka_test_p07a_owner`, port 4500) was only read, through a pg_dump taken 2026-12-08T16:10Z
(sha256 `ff0da37a…c86c101`). No migration was added (no 0031). Self-review only: nothing here is an independent review,
and no human gate (G4, G5a–g, G6, G9, G10, G11) is closed.

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/content/`.

## Decision 13: the 2026-09-03 baselines, edition 2

**What edition 2 is.** In the owner-preview DB, the three 2026-09-03 lessons (PS `pilot.ps.les-mots-du-jardin`,
MS `pilot.ms.le-panier-d-oka`, GS `pilot.gs.les-coquillages-d-oka`) have a version 2 created 2026-12-04 18:54 +02 by a
fictional editor account (`phase03-editor-5dacac95…@example.test`), published `resume_allowed`. The event reason records
a technical validation of a fictional fixture only (« Avis pédagogique et média en attente »): no human pedagogical or
media approval.

Version 2 = version 1 with every illustration reference moved to version 2 (PS 12, MS 20, GS 11 refs). Text, audio
and activities are unchanged.

**Where it came from.** The source was never in Git. It was produced by the Codex scratch script
`/private/tmp/teka-phase01-restore.wzfNr0/publish-art.mjs` (« republish the three fictional pilot lessons with version 2
illustrations »). It ran 2026-12-04 ~16:52–16:54Z through `staff-and-publish.sh` against a fixture clone. Its
`upgrade()` swapped each illustration ref for the version-2 entry of its `media/manifest.json`; all 94 entries of that
manifest equal the September media root manifest.

The scripts, receipts and manifest are copied (no secrets) under `baseline-v2-provenance/recovered-scratch/`, with the
Codex session excerpt and the DB exports. The version-2 art itself is AI-generated (Codex image tool, processed by
`artwork.py`/`compose.py`), so rights gate G4 stays open.

**What is committed.** `content/v2/pilot/*-edition-2.json` are DERIVED sources. They were made by applying that same
transform to the version-1 sources; they are not recovered originals. They reproduce the DB bytes exactly:

| Grade | builder pin (digestOf) | DB `content_sha256` (teka_jsonb_sha256) |
|---|---|---|
| PS | `477d83c4…` | `9268c35e…` |
| MS | `62364e47…` | `89b86f36…` |
| GS | `b6e687b2…` | `a2103e64…` |

The canonical published JSON exported from the DB is in `baseline-edition-2/`. The pins are in
`scripts/v2/september.ts` (`SEPTEMBER_BASELINE_EDITION_2`).

**Builder.** `cli.ts build --month september --baseline-edition 2 --ledger <pins.json> --prior-store <release store>`
(Phase 07-D syntax: the store holds the September package and its `release-<sha256>.json`, written by `install`; a
September package installed before Phase 07-D adds `--release-manifest <its release-manifest.json>`; see
`docs/v2-phase07b/ops/PACKAGE-BUILDER.md` §0c) builds the edition-2 correction package: each baseline becomes version 2 superseding version 1, `resume_allowed`. It refuses:

- another month (usage);
- `--first-release`;
- a ledger whose version-1 pins differ (`baseline_edition_ledger`);
- a ledger that already holds a later baseline version (`baseline_edition_ledger`, `…:already_corrected`);
- a package whose edition-2 pin differs.

**Ordinary September builds after edition 2** (review MAJOR-1, 2026-12-08). Before the fix, a September build without
`--baseline-edition` always pinned the edition-1 sources. Once edition 2 was in the ledger, such a build saw edition-1
content differing from the @2 pin and emitted version 3 with edition-1 content (old illustrations, resume `closed`).
Nothing refused it. Now the baseline source edition of a build without the flag is derived from the ledger
(`baselineEditionFromLedger`):

- no baseline key in the ledger, or latest version 1: edition-1 sources (unchanged behaviour);
- latest version ≥ 2 with the recorded edition-2 pin: edition-2 sources, so the baselines are "unchanged" and no
  version 3 is emitted;
- latest version ≥ 2 with any other pin: refused (`baseline_edition_unknown`);
- the three baselines in different editions: refused (`baseline_edition_mixed`).

As a second guard, a build without the flag refuses (`baseline_edition_regression`) any baseline edition that supersedes
version ≥ 2 while carrying the edition-1 pin. `inputs.baselineEdition` in the release manifest is still written only by
the flag build; the edition a default build used is determined by the ledger it records (`ledgerSha256`).

**A ledger is required** (review m-5, 2026-12-08). The ledger tells the builder which edition is published, so every
build that is not `--first-release` now needs a non-empty `--ledger`; otherwise it is refused (`ledger_required`). Before
this, a build with `--prior-store` and no `--ledger` saw an empty ledger and re-emitted every key at version 1, the
baselines with edition-1 content. Existing rehearsal steps were checked: every non-first-release build in
`docs/v2-phase07b/ops/scripts/rehearsal.sh`, `docs/v2-phase07b1/ops/scripts/release-replay.sh` and
`builder-baseline-v2.sh` already passes `--ledger`. Their refusal steps without one are refused earlier, as before:
`prior_required`, `usage`, or `baseline_edition_ledger` for the flag.

**The ledger must be this month's** (review m-4, 2026-12-08). A non-empty ledger is not enough. With October's ledger,
a September build used to derive edition 1 and emit every September key, baselines included, at version 1. Every build
that is not `--first-release` now needs at least one ledger key `pilot.<month>.*`; otherwise `ledger_month_missing`.
A September correction build also needs all three baseline keys (`pilot.ps.les-mots-du-jardin`,
`pilot.ms.le-panier-d-oka`, `pilot.gs.les-coquillages-d-oka`); otherwise `baseline_ledger_missing`, naming the missing
keys. These checks run after the `--baseline-edition 2` checks, which keep their own codes.

What the publisher would have done with such a mis-built package. This was checked by reading the code, not by running
it:

- `scripts/v2/release-lib.ts:741-750`: `publishPackage` looks up each edition's `lesson_key` and `version_no` in
  `teka_v2_pilot.lesson_edition`.
- `scripts/v2/release-lib.ts:751-756`: if that version exists with identical content, route, calendar and source, and
  was published with a known manifest, it is reported `unchanged` and nothing is inserted. If it exists with any
  difference, the publisher refuses with `pin_rewrite` (line 754).
- `scripts/v2/release-lib.ts:766`: a new version is refused (`route_refused`) unless the edition visible on its route
  is exactly the one it supersedes.
- `src/server/db/migrations/0025_v2_pilot.sql:139`: the database has `UNIQUE (lesson_key, version_no)`.
- `src/server/db/migrations/0025_v2_pilot.sql:334-337`: a trigger only accepts `max(version_no) + 1` per lesson key.

So a duplicate `lessonKey@1` is never inserted. With identical edition-1 bytes it is a no-op (`unchanged`), and the
visible @2 stays. With different bytes it is refused. The builder checks are still needed: the operator would otherwise
receive a package that looks like a full re-release.

**Known behaviour: fail-closed lockout** (reviewer note, not changed). Suppose a build without the flag derives edition 2
and its re-pin of the edition-2 sources differs from the recorded edition-2 pin, for example because a referenced media
entry changed in the media root. The builder then emits the baselines at version 3 with that new pin. The edition-1
regression guard does not fire, because the pin is not the edition-1 pin. Once that version 3 is recorded in the ledger,
its pin is neither edition 1 nor the recorded edition 2. Every later September build is then refused
(`baseline_edition_unknown`) until the new pin is recorded in `scripts/v2/september.ts` by a reviewed code change. The
builder fails closed: it never publishes the wrong edition silently. An operator who sees baseline editions in an
ordinary September build should stop and review before publishing.

Tests: `tests/unit/v2-p07c-baseline-edition2.test.ts`. One of them rebuilds editions 1 and 2 byte for byte from the
real September media root. Another goes through `buildMonth` end to end on that root (local machine only, skipped
elsewhere): first release, then the edition-2 correction, then an ordinary build (refused `nothing_to_publish`, all
unchanged), then an ordinary correction of one authored lesson (only that lesson, baselines stay at @2). The flag
refusals and the derivation refusals are also exercised through `buildMonth`. Rehearsal scripts (evidence folder `phase07c/content/`):
`builder-baseline-v2.sh`, and for MAJOR-1 `builder-baseline-v2-major1/run.sh`.

A Phase 05-B isolated DB later published a version 3 with educator wording corrections
(`/private/tmp/teka-v2-phase05b.Wl0K8L/report-evidence/isolated-append-receipt.json`). That version 3 is not in the
owner DB and is not adopted here; see decision 17.

## Decision 15: ps1202-3 intro

**Cause.** In PS 2026-12-02 « Une feuille pour chaque tortue », activities 1 and 2 are about one leaf per turtle.
Activity 3 (`compare_quantities`, bananas) started « Oka cueille des bananes au jardin. Regarde comment je fais avec des
tasses… » with no bridge from the turtles.

The wording dates from the first December draft (14e8de0, 2026-12-06), built on the same cups-demo template as
`ps1002-3` / `ps1029-2` / `ps1229-3`. Commit 47b1d2a only polished the last clause (AI review finding 29). It was never
a copy-paste from another day's lesson.

**Correction candidate** (f859843). The new intro is « Les tortues ont mangé leurs feuilles. Maintenant, Oka cueille des
bananes pour le goûter. Regarde comment je fais avec des tasses : … ». Nothing else changes: scored content, answers,
pictures and the other clips are as before.

- The INTRO clip is now `MED2-DEC-V-PS-1202-3-INTRO@2`, recorded in `docs/v2-december/media/media-versions.json`
  (rule O-3). It was synthesized with the pinned December voice (Piper `fr_FR-siwis-medium.hifi92-ft.cf910fb`, model
  sha256 `b1d946fd…`, length 1.15), giving sha256 `cda5852b…`, 13,320 ms. **Nobody has listened to it.**
- The media root `dec-media-root-r4` (manifest `b1e60214…`) is the December r3 root plus that one clip, built
  append-only by `tools/append-media-version.py`.
- It was published only into the disposable clone `teka_test_p07c_content`. That publication used
  `publish-december.mjs --correct` with the default resume policy `closed`.
- In that clone, version 1 (`d6ddd3a1…`) is kept and marked superseded, and version 2 (`5eb7ba5e…`) is visible.
- **Review required, not approved.** The tool's review wording says that no human read the content.

**Scan of Sep–Jan** (`tools/scan-intro-coherence.py`). This is a heuristic: it lists candidates and fixes nothing.
On the pre-fix content it flags ps1202-3 (signals B and D); after the fix only D (cups demo) remains.

The full list is `intro-scan-candidates.tsv`: 218 rows (A 105, B 89, C 22, D 2). Most are noise. The closest analogue
is **ps1029-2** (« Combien de poussins ? »), whose activity 2 jumps to apples and cups with no bridge.

Worth an educator look: `ps1130-2`, `ms1103-2` (cailloux vs coquillages), `ps1231-2`, `ps1229-3` (it has a bridge,
« aussi »), `ps1002-3`. No other lesson was changed.

## Decision 6: a new class starts fresh

Commit 40e9aff. Calendar, library, daily view and progress take status from the **current enrollment only**.

- A completion from an earlier class shows only as a neutral marker « fait dans une classe précédente » (dashed
  outline). It is never « terminé » and never counted.
- The old « déjà terminé dans une classe précédente » with the completed style was removed.
- Earlier records stay under « Classes précédentes ».

Files:

- `src/server/v2/pilot/library.ts`: history query split by enrollment, `doneEarlier` on calendar days.
- `src/server/v2/pilot/family.ts`: `sessionOf` filtered by the current enrollment for the plan / open answer /
  replay-created paths.
- The marker in `src/components/v2/pilot-library/{earlier.ts,types.ts,PilotLibrary.tsx}`, the calendar and progress
  pages, `oka-theme.css` and `pilot-phase01/phase01.css`.

**Shared player / family session code changed** (`family.ts` `sessionOf`, `phase01.css`): the 318-lesson playback
needs a rerun.

The fail-before was reproduced on the old server code. The test « decision 6 » failed because the daily-view session
snapshot and history came from the earlier class.

Browser check (`browser-decision6/`): own instance on port 4671, clone, fictional parent. A PS child with 23 earlier
completions was moved PS → MS → PS through the real enrollment API.

- November calendar: 5 markers, matching the 5 November completions.
- Library: 5 markers.
- Progress: current-class counters at 0, and « Classes précédentes » lists MS (0) and PS (22).
- Daily view: « Pas encore commencée ».
- « terminé » appears only in the legend and the counters.

Noted, not fixed:

- The history line says « jusqu'au 8 décembre » (real clock) while the fixture day is 2 December.
- On narrow library cards the marker sits close to the sound button.

## Decision 17: the 54 September audio files

`tools/classify-sept-audio.py` is read-only. Its output is `sept-audio-54-classification.json`, with per-file evidence.
Nothing was deleted or moved.

- **46 = `unadopted_correction_candidate`.** These are `@2` clips of the Phase 05-B « version 2 » overlay
  (`content/v2/phase05b/editions.json`, `authoring_only`; `docs/v2-phase05b/lessons.md`: « not reviewed, not approved,
  no recording listened to »). They are in `content/v2/phase05b/generated/manifest.json`, and they were published only
  in the 05-B isolated fixture DB (22 lessons, receipt copied to `sept-audio-54/`).
  - No owner-preview manifest or edition pins them (checked against every sha256 in the September editions of the
    owner-DB dump).
  - The current sources and the release builder use `@1`, and all 46 transcripts differ from `@1`.
  - They are not superseded: nothing replaced them. They are pending wording corrections (e.g. A1–A7 « demonstration
    gave away a scored answer ») that the current September content does not carry.
- **8 = `unused_listening_evaluation`.** These are Phase 03 isolated voice-audition clips (`ui.home.amani/noe/empty`,
  `gs01.hint.plus/moins`, `gs01.model.b`, `ps02.discover`, `review.siwis-hifi92.gs-prompt`). Their source is
  `docs/v2-phase03/audio-followup/manifest.json` in the main checkout (untracked). No lesson or code references them.

## Owner decisions needed

1. ~~Adopt the derived edition-2 sources as the canonical 2026-09-03 baselines.~~ **Decided (Phase 07-D.1, owner order
   §5.3, recorded 2026-12-09):** the owner accepts them as the TECHNICAL baseline, after re-verification of provenance
   and database identity (`docs/v2-phase07d1/content/README.md` §3). Technical only: not a pedagogical, media or
   rights (G4) approval.
2. Review the ps1202-3 wording. An educator must review it and someone must listen to the new clip before it goes into
   the owner preview, which the coordinator decides.
3. Decide on the Phase 05-B version-2 wording corrections (46 clips). Either adopt them into the September sources as
   new editions, or record them as rejected. Today the September lessons still carry the version-1 wording that the
   05-B educator report flagged.
