# Phase 07-B.1 ops: release inventory, September in the builder, idempotent replay

Written 2026-12-08 by Claude Code, branch `claude/v2-p07b1-ops` (from 07dcf15). **Local only.** Nothing was deployed,
pushed, published to a real service, approved or activated. Every approval used here is a synthetic local rehearsal
approval signed with a throw-away key in a disposable `teka_test_p07b1_ops_*` database. Self-review only: no
independent reviewer has checked this work.

## 1. Decision: extend the builder to September (not a separate reconciliation path)

The owner preview (`teka_test_p07a_owner`, read only through a `pg_dump` clone) holds 323 editions: Sep 2026 to Jan 2027,
318 visible and 5 superseded. They were published by three different fixture tools (Phase 03 seed, Phase 04
`publish-batch.mjs`, December `publish-december.mjs`), none of which records a release manifest. The canonical builder
covered October to January only.

Extending the builder was smaller and safer than keeping a second path. September candidates have the same shape as
the other months; only three things differ:

- the month validator (`scripts/v2/september.ts`, mode `full`);
- the exported paths (`content/v2` plus the September coverage; there is no illustration library);
- the three 2026-09-03 baseline pilots (`content/v2/pilot/*.json`), which keep their historical keys
  `pilot.<grade>.<slug>`.

With this, ONE release path (builder → install → `release-lib publishPackage`) covers every month. A separate
reconciliation path would still have needed the same pinning code, plus a second way of attributing provenance.

Changes (all in `/Users/Apple/.codex/worktrees/teka-v2-p07b1-ops/teka_edu/scripts/v2/`):

- **`package-builder/lib.ts`**
  - `monthSpec` (September or a `month.ts` month);
  - `septemberCandidates`;
  - `baselineKey`;
  - `candidateKey`: a candidate may carry its own lesson key; every key is checked against the release-lib key regex;
  - `firstReleaseConflicts`: a `--first-release` build is refused (`first_release_conflict`) when the ledger already
    pins one of its keys. This closes second-review known limit (b).
  - The baselines are pinned against the reviewed September media manifest. `content/v2/pilot/media-requests.json` holds
    Phase 03 alt texts that the September manifest later re-described (e.g. `MED2-PILOT-GARDEN@1`). Bytes are still
    verified by `pinLesson`.
- **`media-history.ts`**
  - `parseCandidate` accepts the September candidate schema and the month schema;
  - `pinLesson` is extracted from `pinCandidates`, with unchanged behaviour.
- **`package-builder/cli.ts`**
  - `build --month september`;
  - `synthetic-future`: a test fixture, see §4.
- **`package-builder/inventory-lib.ts`** (pure functions) and **`package-builder/release-replay.ts`** (database CLI):
  `init`, `publish --expect new|unchanged`, `ledger`, `ledger-check`, `inventory`, `reconcile` and `drop`. Each command
  touches only `teka_test_p07b1_ops_*` databases. The inventory and ledger commands read any `teka_test_*` database in a
  READ ONLY session.

## 2. The release inventory

`release-replay.ts inventory` writes one row per edition ever created. Every row carries these columns:

| Column | Content |
|---|---|
| `month` `grade` `date` `slot` | the route |
| `lessonKey` `versionNo` | the edition |
| `status` | `visible`, `superseded`, `withdrawn`, `published_not_visible` or `unpublished` |
| `contentPin` | `digestOf(content)`, the builder's pin |
| `dbContentSha256` | the SQL `teka_jsonb_sha256`. It is a different digest, so both are kept. |
| `manifestSha256` | canonical: `edition_approval.media_manifest_sha256`; fixture: the manifest the server's own resolution picks |
| `sourceCommit` `builderCommit` `packageSha256` | taken from the release manifests given with `--package` |
| `tool` | how the edition was published |
| `provenance` | the basis for the source commit, below |

Provenance is explicit:

- **`release-manifest`**: a canonical edition, with the package that published it.
- **`reconciled-by-content-pin`**: a fixture edition whose key, version and content pin equal an edition of a package
  rebuilt from Git.
- **`inferred-from-key`**: a fixture edition with no Git source found. The tool is named from the key pattern only.
- **`unknown`**: none of the above.

The command refuses (`inventory_inconsistent`) in any of these cases:

- a route has two visible editions;
- a key has a version gap;
- an old version is not superseded, or the newest version is superseded;
- a published edition has no manifest;
- a canonical edition has no package, or its package pin differs.

It also writes `<out>.tsv`, to read and diff. `reconcile` compares the visible content of two inventories route by
route, for example the preview clone against the canonical replay.

The reports are in the evidence run (§6): `inventory-canonical.json(.tsv)`, `inventory-preview-clone.json(.tsv)` and
`reconciliation.json(.tsv)`.

### Reconciliation of the preview with Git (all 323 editions)

| Preview editions | Reproduced by | Result |
|---|---|---|
| September 63 `pilot.september.*` v1 | builder `september` @07dcf15, root `v2-september-2026/media-root` | identical pins |
| Baselines 3 × v1 (superseded in the preview) | the same September package (the `content/v2/pilot` files) | identical pins |
| **Baselines 3 × v2 (visible on 2026-09-03)** | **no source in Git** | **different content: owner decision, see §7** |
| October 66 v1 | `october` @07dcf15, root `media-root-v1` | identical |
| November 63 v1 | `november` @07dcf15, root `media-root-v5` | identical |
| December 66 v1 | `december` @07dcf15, root `v2-december-2026-r3/media-root` | identical |
| January 57 v1 (2 of them superseded) | `january` @ed2f167, root `media-root-v1` | identical |
| January 2 v2 corrections (2027-01-07 MS, 2027-01-20 MS) | `january` @07dcf15, root `media-root-v2` + DB ledger + prior store | identical |

The baseline v2 editions use media version 2 (e.g. `MED2-PILOT-GARDEN@2`). Neither `content/v2/pilot` nor
`docs/v2-phase05b/generated/lessons.json` produces that content: the 22 v2 editions in `lessons.json` are not the ones
in the preview. The canonical replay therefore shows the v1 baseline on these 3 routes.

## 3. Idempotent publication (rehearsed)

The script is `docs/v2-phase07b1/ops/scripts/release-replay.sh` (nohup, `steps.tsv`, `exit` receipt). Its steps:

1. Build Sep, Oct, Nov, Dec and Jan-v1 twice each and diff the results byte for byte; `verify`; `install` into a
   release store.
2. Fresh `canonical_rehearsal` DB: publish Sep → Jan-v1 in order, each with `--expect new`.
3. **Review item 9.**
   - `ledger` is derived from the DB: every published canonical edition, pinned with `digestOf`.
   - `ledger-check` compares it with the operator's chained file ledger (equal bytes) and refuses a stale ledger
     (`ledger_diverges`).
   - The January correction is built from the DB ledger, not from a file.
4. The January correction (2 editions superseding 2) is built twice, diffed and published with `--expect new`.
5. The synthetic future package is built twice, diffed, verified, installed and published with `--expect new`.
6. **Republish every package** (Sep, Oct, Nov, Dec, Jan-v1, Jan-cor, future):
   - first in order, then out of order (Jan-cor, future, Sep, Nov, Jan-v1, Dec, Oct), each with `--expect unchanged`;
   - after each pass, the full state of the release tables (row counts plus ordered digests of editions, events,
     visibility and approvals) must equal the state after first publication: **zero changes**;
   - control: `--expect new` on an already published package is refused, with no change.
7. Inventory of the canonical DB and of the preview clone; reconciliation (expected: the 3 baseline routes differ and
   the 4 future routes exist only in the canonical DB); `media-history-check --release-root`.
8. `first_release_conflict`: September declared a first release again against the ledger is refused, and nothing is
   written.

Results: §6.

## 4. Synthetic « future » package (test fixture, NOT February content)

`cli.ts synthetic-future` builds a 2027-02 package through the builder's own `assemblePackage` and `writePackage`:

- 4 PS lessons, keys `synthetic.future.LSN2-PS-890x`;
- the lesson STRUCTURE of the PS baseline;
- every French text a `FICTIF …` placeholder;
- media ids `MED2-SYNTH-F<n>-<k>` with placeholder bytes, written into a new temporary media root.

It exists only to prove that a month after January goes through the same path: calendar, pins, prior manifests, ledger,
publication and idempotence. It is never real content, never reviewed and never for any server.

In the disposable DB it is published under a synthetic approval that attests "no fictional content". That attestation
is false for this fixture. It is acceptable only because the DB and the approval are both throw-away rehearsal
artefacts. It must never be repeated against a real database. No February 2027 content was started.

## 5. Review item 12: package write durability

`writePackage` now:

- writes into `<out>.partial-<pid>-<random>`;
- gives every file mode 0644 and the directory 0755, whatever the umask (modes are part of "byte-identical");
- fsyncs every file and the directory;
- self-verifies;
- re-checks that `<out>` is still absent, renames, and fsyncs the parent.

A unit test runs it under umask 077 in a child process. The same test on the 07dcf15 code failed: the directory was
0700.

## 6. Evidence and results

Run `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/ops/replay-20261208T132040Z` (builder commit
74d6a64, clean tree): receipt `exit` = `rehearsal exit=0 failed-steps steps=83`, every step PASS (`steps.tsv`).

- Six month packages, each built twice, byte-identical (`diff -r`), plus the synthetic package. September: 66
  editions, the 3 baselines included.
- Published in order. Every package `published` = all, then every republish (in order, and out of order) `published`
  0 and `unchanged` = all.
- Release-table state after first publication, after each republish pass and after the control:
  `324 editions, 326 events, 322 visible, 324 approvals`, with identical digests (`reports/state-after-*.txt`).
- January correction: exactly 2 editions (`pilot.january.LSN2-MS-0103`, `pilot.january.LSN2-MS-0112`) superseding v1.
- DB ledger equal (byte for byte) to the chained file ledger. A stale ledger is refused (57 differences).
  `first_release_conflict` refused September again.
- Canonical inventory: 324 editions (Sep 66, Oct 66, Nov 63, Dec 66, Jan 59 with 2 superseded, synthetic 2027-02 4),
  no consistency issue. Preview clone: 323 editions, no consistency issue.
- Reconciliation: 322 routes; 315 have the same visible content; 3 differ (`PS|MS|GS/2026-09-03/1`, the baseline v2,
  §2); 4 exist only in the canonical replay (synthetic); 0 exist only in the preview. 320 of the 323 preview editions
  are attributed to a Git commit by content pin; the 3 left are exactly the baseline v2 editions.
- `media-history-check --release-root`: 324 / 324 resolved, 6,140 files verified, 7 manifests.
- Databases: `teka_test_p07b1_ops_rel_*` and the preview clone `teka_test_p07b1_ops_inv` were dropped
  (`dbs-before.txt` / `dbs-after.txt`; the other differences there are databases of other sessions).

Unit tests: `tests/unit/v2-p07b1-release-inventory.test.ts` (13) and `tests/unit/v2-p07b1-package-durability.test.ts`
(1). Fail-before on the 07dcf15 `lib.ts` / `media-history.ts`: 6 failed
(`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/ops/fail-before/p07b1-units-on-07dcf15.log`).

## 7. Known limits

- **TOCTOU, writePackage.** The re-check and the rename are two calls. An empty directory created at `<out>` in between
  would be replaced: Node has no rename-no-replace, and macOS `renamex_np(RENAME_EXCL)` is not reachable from Node.
  A non-empty directory makes the rename fail.
- **Fixture tool attribution** is inferred from the key pattern. The fixture tools wrote no receipts that tie an edition
  to a run.
- **Baseline v2 divergence**, see §2. Until the owner decides, the canonical history of 2026-09-03 differs from the
  preview on 3 routes.
- **The ledger from the DB** proves what was published in THAT database. Production would derive it the same way from
  the production DB (read only); this was not run against production.
- **Two digests.** `content_sha256` (SQL) and `contentPin` (`digestOf`) differ by design; reconciliation uses `digestOf`
  of the stored content.
- **`inventory --fixture-root`** resolves manifests with the server's fixture rule (`checkEditionMedia`). An edition
  whose media resolve in no manifest gets `manifestSha256: null` and fails the consistency check.

## 8. Third review of the backup tool: fixes

Findings: `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase07b1/ops/REVIEW-3-BACKUP.md`. The
reviewer was a separate agent; this fix is self-review only.

Files changed:

- `scripts/v2/media-backup/teka_media_backup.py`;
- the new `scripts/v2/media-backup/tests/test_review3.py` (20 tests);
- the new `scripts/v2/media-backup/tests/kill_sweep.py`;
- `docs/v2-phase07b/ops/MEDIA-BACKUP.md` § 3.1;
- `docs/v2-phase07b/ops/systemd/`: the service, plus new `-alert` and `-heartbeat` services and `notify.sh`.

| # | Fix | Regression test (`test_review3.py`) |
|---|---|---|
| M-1 | `--db-dump` streamed through age stdin while hashed, source re-hashed after. `verify --deep` hashes decrypted streams and writes nothing. `restore --db-out` decrypts to a pipe into the 0600 `.partial` (unlinked on any error or signal). age runs with `start_new_session` and is killed by the cleanup. SIGTERM/SIGINT raise `Interrupted`. umask 077. Every command sweeps `tmp/` under the lock. Off-site copy excludes `tmp/` and `.lock` (documented). | `M1PlaintextNeverOnRepoDisk` (2 tests: real SIGTERM on a 96 MiB synthetic dump during backup, restore and verify --deep; no plaintext in the repo, no age child left), `M1UmaskAndSweep` (2) |
| M-2 | Metadata opened `O_NOFOLLOW\|O_NONBLOCK`, `fstat` `S_ISREG`, size caps; `sha256_file` regular files only. Unit: `TimeoutStartSec=6h`, `OnFailure=` alert unit, heartbeat via `OnSuccess=` only. | `M2MetadataCannotHang` (FIFO index, `/dev/zero` snapshot, oversized config, unit file) |
| MINOR-1 | `RecursionError` caught; full config validation; snapshot entries checked against exact key sets; tool fields after `**d`; catch-all JSON `unexpected_error` exit 4 (documented). | `Minor1Malformed` (4) |
| MINOR-2 | ASCII `fullmatch` patterns everywhere; `--stamp` must be newer than the latest snapshot. | `Minor2Regex` |
| MINOR-3 | Repository subdirectories lstat-checked (real dirs, owned by the running user); sweep without following links. | `Minor3Layout` |
| MINOR-4 | Shared lock for verify, restore, compare and check-repo; exclusive for backup; readers sweep only when exclusive is possible. | `Minor4Locks`, `Minor4ReaderSweepWindow` (added after the first backup rehearsal failed on two concurrent `verify --deep`: one reader sweeping briefly held the lock exclusively; readers now wait up to 2 s; fail-before `fail-before/review3-reader-window-on-b46ab4d.log`) |
| MINOR-5 | Atomic first-run init (sibling staging directory + rename; stale staging removed by the next first run). | `Minor5Init` |
| MINOR-6 | `--db-out` inside the target or the repository refused; missing db dir refused before any write; `make_read_only` only removes write bits. | `Minor6DbOut` (2) |
| MINOR-7 | systemd hardening (dedicated user, `PrivateNetwork`, `ProtectHome`, `PrivateDevices`, `CapabilityBoundingSet=`, `RestrictAddressFamilies`, `ProtectKernel*`, `LockPersonality`, `MemoryDenyWriteExecute`, `SystemCallFilter=@system-service`, and more). | covered by the unit-file test |
| MINOR-8 | Case-insensitive duplicates refused in the source and in snapshots; `.partial` unlinked on any error (`write_verified`). | `Minor8Case` (2) |

Fail-before: all 19 tests failed or errored on the 07dcf15 tool. Logs:

- `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/ops/fail-before/review3-on-07dcf15.log`;
- `.../review3-m1-backup-on-07dcf15.log`, for the SIGTERM backup test after its trigger was tightened;
- `.../review3-final-on-07dcf15.log`, the final test file against the old tool.

Not done or not verified:

- Nothing on Linux. The units were never loaded by systemd, and `systemd-analyze security` was not run.
- A foreign-owner repository is not tested: that needs a second user.
- The off-site copy job is still not written.
- N-1..N-4 stay documented known limits, except N-3: deleted plaintext is no longer written at all.

### 8.1 Fresh-context review of these fixes: regressions fixed

The review confirmed that every review-3 probe is fixed. It found regressions B-1, B-2 and B-3 and notes B-4 and B-6,
all now fixed. The tests are in `scripts/v2/media-backup/tests/test_review4.py`; all 5 failed on 47dc34d
(`fail-before/review4-final-on-47dc34d.log`).

| # | Fix | Test |
|---|---|---|
| B-1 | Readers accept a missing `tmp/` or `orphans/` (the documented off-site copy set); `backup` recreates them with mode 0700. | `B1OffsiteCopy` (2 tests): check-repo, verify all, restore and compare on exactly `config.json`, `objects`, `index`, `snapshots` and `orphans`; a backup into that copy |
| B-2 | A `--stamp` more than 300 s ahead of the clock is refused (`stamp_in_future`); an impossible date gives exit 2. Recovery for a snapshot in the future is documented (MEDIA-BACKUP.md § 3.1). | `B2FutureStamp` |
| B-3 | In a read-only repository, readers open `.lock` read-only and lock it shared, or run unlocked without a `.lock`. They never sweep, and they report `warnings`. | `B3ReadOnlyRepo` (read-only repo with and without `.lock`: check-repo, verify, compare, restore) |
| B-4 | Docs only: run the readers as the repository owner (MEDIA-BACKUP.md § 3.1 and § 4.3). | none |
| B-6 | `check-repo` validates every snapshot, like `verify --snapshot all`. | `B6CheckRepoSnapshots` |

The test stamps moved from 2026-12-08/09 to 2026-01-08/09/10. Several tests had used stamps in the future (tomorrow
or 2999), which the new rule refuses.
