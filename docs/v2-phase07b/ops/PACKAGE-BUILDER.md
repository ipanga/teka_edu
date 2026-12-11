# B2: production lesson-package builder

Written 2026-12-08 by Claude Code, branch `claude/v2-phase07b-ops`. **Offline and local only. It builds and verifies;
it never approves, signs or publishes anything, and nothing was published to any real service.** Self-review: no
independent reviewer has checked it yet.

Closes the tooling half of architecture blocker B2 (`docs/v2-phase07a/ARCHITECTURE-REVIEW.md` §4): monthly content was
only `teka-v2-pilot-package/1` with `isolated_evaluation_only` media, while production publication
(`scripts/v2/release-lib.ts` `loadPackage` / `publishPackage`, `scripts/operator/v2-release.ts`) needs
`teka-v2-canonical-package/1`, `contentOrigin: "canonical"` and a `teka-v2-release-media/1` manifest.

## 1. Command

```sh
# build (output directory must not exist)
npx tsx scripts/v2/package-builder/cli.ts build --month <september|october|november|december|january> --rev <reviewed commit> \
    --media-root <abs month media root> --out <abs new dir> \
    [--ledger <abs pins.json>] \
    (--prior-store <abs release store>... [--prior-manifest <abs manifest.json>...] | --first-release) \
    [--release-manifest <abs release-manifest.json>...] \
    [--unpublished-release <release-manifest sha256>...] [--new-key <lessonKey>...] \
    [--allow-dirty-builder] [--baseline-edition 2 | --baseline-edition <n≥3> --baseline-key <baseline lessonKey>...]
npx tsx scripts/v2/package-builder/cli.ts verify  --package <dir> [--ledger <pins.json>]
npx tsx scripts/v2/package-builder/cli.ts install --package <dir> --store <abs release store>   # append-only, read-only entry
npx tsx scripts/v2/package-builder/cli.ts ledger  --package <dir> [--ledger <old>] --out <new pins.json>
```

Exit codes (every command): 0 ok; 1 refused (`code` on stderr, e.g. `month_invalid`, `prior_required`,
`builder_dirty`, `package_refused:<release-lib code>`); 2 usage error or unexpected error.

September is supported since Phase 07-B.1 (`--month september`: its own validator, plus the three 2026-09-03 baseline
pilots under their historical keys); see `docs/v2-phase07b1/ops/README.md`.

## 2. What `build` does (refuses on any failure; nothing is left at `--out`)

1. **Inputs from Git, not the working tree.** `git archive <commit>` of `content/v2`, the month's coverage TSV and the
   illustration library into a private temporary directory. Uncommitted edits can never reach a package; the commit id
   and the month folder's tree id are recorded. Every `git` call runs with `-c core.autocrlf=false -c
   core.attributesFile=/dev/null`, so a user or system line-ending or attributes setting cannot change exported bytes;
   a non-empty `$GIT_COMMON_DIR/info/attributes` (unversioned) is refused (`git_attributes_override`). In-tree
   `.gitattributes` of the content commit still apply (versioned with it; see the ops README known limits).
0. **Builder provenance (before 1).** The content comes from `--rev`, but the builder code runs from the checkout: its
   `HEAD` is recorded as `inputs.builder.commit`, and a checkout with any local change (tracked or untracked) is
   refused (`builder_dirty`) unless `--allow-dirty-builder` is given, which is then recorded as
   `inputs.builder.dirty: true`. A production package must have `dirty: false`.
0b. **Earlier manifests are mandatory.** `--prior-store`/`--prior-manifest` (step 6) or an explicit `--first-release`
   for a month that was never released (recorded as `inputs.firstRelease`); neither → `prior_required`, both →
   `first_release_conflict`. Any build that is not `--first-release` also needs a non-empty `--ledger`, otherwise
   `ledger_required` (review m-5, 2026-12-08: without it every key was re-emitted at version 1). That ledger must hold
   at least one `pilot.<month>.*` key (`ledger_month_missing`), and for September the three 2026-09-03 baseline keys
   (`baseline_ledger_missing`) (review m-4).
0c. **The ledger must not be older than the store (Phase 07-D, TD-31; review MINOR-6/8).** Every build that is not
   `--first-release` needs at least one `--prior-store` (`prior_store_required`; `--prior-manifest` alone is refused
   by the CLI). `install` copies each package's `release-manifest.json` into the store as `release-<sha256>.json`
   (read-only; a plain root file, kept by the media backup as a root file); `build` reads every such file of each
   `--prior-store` (a name that is not the digest of its bytes → `prior_store_invalid`). Packages installed before
   Phase 07-D have no such file: pass their `release-manifest.json` with `--release-manifest` (same digest = same
   release, counted once). Releases are keyed by their own digest, never by the media-manifest digest, so two
   text-only corrections that share one media manifest are two releases and both are required. Refused: no release
   at all (`release_history_required`); a release-schema media manifest of the store that no release names
   (`release_manifest_missing`); a release whose media manifest is not in the prior set (`release_manifest_unknown`);
   a ledger that lacks an edition a release appended, or holds another pin for it (`ledger_stale`). A package that
   was installed but never published is declared by its release-manifest digest, `--unpublished-release <sha256>`
   (else `release_unpublished_invalid`); its editions are then not required in the ledger. Fixture-schema manifests
   (Phase 04–06 stores, owner preview) are not anchors.
0d. **The ledger must cover the month (Phase 07-D, TD-23).** After pinning, every lesson key of the month must be in
   the ledger, otherwise `ledger_partial` names the keys (`<key>:not_in_ledger`). A key that is new on purpose is named
   with `--new-key <lessonKey>`; the named set must be exactly the missing set (`<key>:named_but_not_missing`).
   The release digests used, `--unpublished-release` and `--new-key` are recorded in
   `release-manifest.json` `inputs.history` (absent on first releases) and echoed in the command's JSON line.
0e. **An ordinary September build never changes a 2026-09-03 baseline (Phase 07-D, TD-23 lockout).** If the builder's
   re-pin of a baseline differs from the ledger (for example after a media entry changed in the root), the build is
   refused (`baseline_edition_changed`) instead of emitting a new baseline version. Before, that version, once
   recorded, made every later September build fail with `baseline_edition_unknown` until a code change. A baseline
   changes only through a reviewed `--baseline-edition` build.
0f. **Baseline editions ≥ 3 (Phase 07-D.1, 2026-12-09).** Edition n of a 2026-09-03 baseline is read from
   `content/v2/pilot/<grade>-<slug>-edition-<n>.json` of the exported commit (edition 1: the pilot file; edition 2:
   the `-edition-2.json` file pinned in `september.ts`). It replaces the edition the ledger holds **only** by an
   explicit declaration: `--baseline-edition <n> --baseline-key <key>` (one `--baseline-key` per corrected baseline,
   e.g. `pilot.ps.les-mots-du-jardin`). Refused (`baseline_edition_declaration`, nothing written) unless every named
   key is a baseline whose ledger edition is exactly n−1 and has its edition-n file, and every baseline that has an
   edition-n file is named; `usage` for n < 2, a non-September month or `--baseline-key` without n ≥ 3;
   `baseline_edition_not_first_release` with `--first-release`. The usual history guards apply first (ledger
   required, `ledger_stale`, `ledger_partial`, …). The package must be exactly the named baselines, each at its latest
   version + 1 superseding it, with a pin the key never had (`baseline_edition_mismatch`: `not_declared`,
   `not_after_<v>`, `earlier_content`, `<key>:unchanged`); resume policy `closed` (unlike edition 2, an
   illustration-only change). The declaration is logged in `release-manifest.json` `inputs.baselineEdition` = n and
   `inputs.baselineCorrections` (per key: grade, edition, versionNo, supersedesVersionNo, contentPin, source and its
   raw SHA-256) and echoed in the JSON line (`baselineEdition`, `declaredBaselineKeys`).
   **Derivation afterwards (no flag).** Each baseline's edition is derived per grade from the ledger and the release
   history (`baselineSourcesFromLedger`): latest version 1 → edition 1; version 2 with the recorded edition-2 pin →
   edition 2; any later pin only if a release manifest of the history (`--prior-store`) declares that key, version and
   pin in `baselineCorrections` (source path must follow the convention), and that source must still have the
   declared SHA-256 (`baseline_invalid: … edition <n> source hash changed`). Refused as `baseline_edition_unknown`:
   an undeclared pin, the edition-1 pin above version 1, the edition-2 pin above version 2, or an earlier declared
   pin above its version (any regression to an older edition); `baseline_edition_mixed`: edition 1 beside a later
   edition (editions ≥ 2 may differ by grade). An ordinary build still refuses any baseline change
   (`baseline_edition_changed`). `--baseline-edition 2` keeps its Phase 07-C behaviour (all three, resume allowed)
   and is refused once any baseline is past edition 1. Tests: `tests/unit/v2-p07d1-baseline-edition-n.test.ts`.
   Review fixes (fresh-context review 2026-12-09): a baseline already at edition n keeps its declared edition-n file,
   so another baseline can be corrected to edition n later on its own; declarations are read only from the
   digest-named `release-<sha256>.json` files of `--prior-store` (a `--release-manifest` never declares one) and must
   match their manifest (September, `inputs.baselineEdition` = edition, the grade's own key, version ≥ edition, source
   on the convention); an edition-n path that is not a regular file (e.g. a symbolic link) is refused
   (`baseline_invalid`). Limit: unlike edition 2, an edition-n file is not hash-pinned in code and the September
   validator does not read it; the builder checks only grade, planned date, the declared hash and media pinning, so
   the owner's review of that file (and of the commit given to `--rev`) is the content gate.
2. **Month validator** (`scripts/v2/month.ts`, mode `full`) on that tree: calendar slots, objectives, kinds, rubric,
   cross-month duplicates. Must be OK with every row authored.
3. **Pinning** exactly as the fixture publish tool does (`media-history.ts pinCandidates`): every requested
   mediaId@version must be in the month root with the same kind and French text, and its bytes must hash to the pin;
   then the server's own `pilotMediaIssues`.
4. **Grade / calendar mapping** against the foundations of the same commit: date inside the month and the calendar
   range, an ELIGIBLE school day (`expandCalendar` / `calendarDayOn`, the publisher's own rule), one route
   (grade, date, slot 1) per edition, grade in the pilot list, calendar `drc-preschool-2026-2027` v1, source release =
   the foundations release.
5. **Append-only pins (ledger).** Lesson key `pilot.<month>.<lessonId>`. Not in the ledger → version 1. Same content pin
   → left out (already published). Changed → version N+1 with `supersedes` N and `resumePolicy: "closed"`.
6. **Append-only media (O-3 / MH-2).** The release manifest contains exactly the assets the package uses, with the same
   entries and bytes and `releaseEligibility: "invited_household_pilot"`. Any id@version also present in an earlier
   manifest (`--prior-store` = every `<sha>/manifest.json` of the store, `--prior-manifest`) must keep its SHA-256.
7. **Deterministic write.** `package.json` and `manifest.json` are canonical JSON (sorted keys), editions sorted by
   date then grade, assets by id; media files are copied (APFS clone where possible) and re-hashed;
   `release-manifest.json` lists every input digest and every output file (name, bytes, SHA-256). No clock, path or
   random value is written. Same inputs → byte-identical directory.
8. **Self-verification** with release-lib `loadPackage` (the publisher's own loader: schema, fiction markers, pins,
   normal form, media resolution, bytes) and the release manifest's file list; only then the directory is renamed
   into place.

`release-manifest.json` (`teka-v2-production-release-manifest/1`) is the release identity: its SHA-256 changes when
any input or output byte changes. `status` is always `built_unapproved`.

## 3. From a built package to production (owner-authorized, none done)

1. Human gates first: educator review, French listening, rights and owner acceptance of the month are **not** checked
   by the builder (a clean build means "technically consistent").
2. `verify` the package on the operator machine; `install` into a copy of the release store, then transfer the new
   `<mediaManifestSha256>/` directory to `TEKA_V2_RELEASE_MEDIA_ROOT` (read-only, MH-2; `MEDIA-BACKUP.md` § 5 byte check).
3. Owner signs a production approval (`teka-v2-release-approval-production/1`) naming `packageSha256` and the exact
   manifest set; the signed operator publishes through `teka-dbops.sh` (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md` §3).
4. After the operator receipt: `ledger --package … --ledger <previous> --out <next>` becomes the next build's ledger
   (or the ledger derived from the database, `release-replay.ts ledger --db`, compared with `ledger-check`). The
   `install` of step 2 already put `release-<sha256>.json` into the store copy: transfer it to the production store
   with the media directory (step 0c reads it); run a media backup with `--required-digests` (`MEDIA-BACKUP.md` § 4.1 step 4).

## 4. Load rehearsal (disposable local database)

`scripts/v2/package-builder/rehearse-load.ts load` creates `teka_test_p07b_<label>`, migrates, imports the curriculum,
seals it `canonical_rehearsal`, imports the foundations and publishes the calendar (signed, synthetic local approval),
then for each package: `loadPackage` → freshly signed local approval (ephemeral Ed25519 key, approver text says
"synthetic; not an owner approval") → `verifyApproval` → `withRehearsal(publishPackage)` against the read-only store.
All release-lib guards apply unchanged. `--republish <dir>` publishes a package a second time and refuses
(`republish_not_unchanged`, exit 1) unless every edition comes back `unchanged`. `drop --db teka_test_p07b_*` removes it.
Exit 0 ok, 1 refused, 2 usage or unexpected.

## 5. Known limits

- 16-manifest cap (`PILOT_MEDIA_MAX_MANIFEST_CANDIDATES`): one manifest per monthly package plus one per correction
  package reaches it within the school year (MH-2 register item; owner decision before the 17th).
- Media stay WAV as authored (architecture review M2: the format decision must be taken before the first production
  publication, because editions pin bytes).
- Each package carries its own copy of shared media (a new directory per manifest, m5); deduplication is a store-level
  change.
- The store's `release-<sha256>.json` files are checked against their names, not against their package directories
  (not required at build time). Editing one changes its name; removing one from the store (outside the tools) hides
  that release unless its media manifest is then uncovered (`release_manifest_missing`).
- `synthetic-future` (test fixture only, fictional placeholder content) does not run the Phase 07-D history and
  coverage checks (review NOTE-9); it is never an official package.
- The ledger is a file the operator keeps; the database (`teka_v2_pilot.lesson_edition`) remains the authority and
  `publishPackage` refuses any pin rewrite on its own.

## Pilot-subset mode (`build-pilot`, Phase 09-A.2)

`cli.ts build-pilot` builds the same canonical package for a SUBSET of the September pilot (`pilot-release.ts`): only the
lessons the frozen release audio gate marks audioEligible (`--only <slot>…` narrows; a non-eligible or unknown slot is
refused), each from the approved document named by `--sources` files (the freeze's `source-overrides.txt` plus the
committed `docs/v2-phase09a2/release/pilot-base-sources.txt`), read from the `--rev` export and byte-checked against the
frozen pilot manifest (`intended.contentSha256`); the gate's `lessonSourceSha256` must be that manifest; `--freeze-sums` (required)
binds gate, state and manifest to the freeze's `FREEZE.SHA256SUMS`. Media: a private derived root from the reviewed base
root plus the frozen audio bytes (manifest `files[]`), then the month build's pinning, guard lists, append-only media
checks, `writePackage` self-verification, and the operator's `verifyAudioBinding` on the result. Metadata:
`release-manifest.json` `inputs.pilotRelease`. History rules as for a month (`--first-release`, or `--prior-store` +
`--ledger` [+ `--new-key`]). Command: FIRST-RELEASE-PROCEDURE §13 step 1. Known limit: the month validator does not run
on a subset (recorded honestly as `inputs.monthValidator = {ran: false, …}`; each document is validated by
`assemblePackage` and `loadPackage`); a later ORDINARY September month build
over a ledger holding pilot-subset editions has not been exercised.
