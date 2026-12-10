# Phase 08.3 release readiness (release stream, 2026-12-10)

Branch `claude/v2-p083-release`, based on `ffee084`. Everything here is local work:
- nothing was pushed, deployed, migrated in production, published to production or activated;
- no signing key was used, no monitoring setting was changed, and FootRDC, SportRDC and the OVH VPS were not touched.

Every check below is a **self-check by the author**, not an independent review.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/release/` (written `EV` below).

**Readiness answer: still NO-GO.** The human, rights, time-bound (R50 not before 2026-12-12T15:40Z) and owner gates
are open. This phase adds local evidence only.

## 1. Deliverables

| Task | Result | Where |
|---|---|---|
| 1 Reconciliation r5 | 223 include / 78 replace (7 ready) / 17 exclude; candidate set 230, 0 ambiguous refs; TD-52 + historical (M1) + R10 (m4) guards; rerunnable driver | `docs/v2-phase08.3/LESSON-RECONCILIATION.md` |
| 2 2026-09-03 GS edition 3 | source: COMPARE-1-POS @3 adopted, owner-accepted; 3 × @2 unheard. Built by the package builder (explicit `--baseline-edition 3`) and published as a correction on a disposable clone, with edition 2 and its history kept (§3) | `docs/v2-phase08.3/pilot-edition/` |
| 3 16 `missing_asset` lessons | affected activities and objectives, licensed candidates (metadata only, nothing downloaded), equivalent kinds, per-lesson options with calendar impact, material changes flagged | `docs/v2-phase08.3/MISSING-ASSETS.md` |
| 4 Build and play the corrected lessons | see §2 and §3 | `EV/t4-build/run-4/`, `EV/t4-play/run-4/` (run-3 is superseded: date-list bug) |
| 5 teka_release 70 vs 92 | explained, measured (§4) | `EV/t5-test-counts/` |
| 6 LOST-SOURCE and total-loss labs | 52/52; 110/110 (on the 2nd run) | `EV/t6-labs/` |
| 7 Operational gates, prepared | R45 steps, off-site backup, restore drill, V2 backup coverage check (new script and tests), rollback, signing, emergency stop, TD-49 kept, monitoring query texts | `deploy/ovh/V2-RELEASE-GATES-PREPARED.md`, `deploy/ovh/backup/teka_v2_backup_coverage.py` |
| 8 First pilot proposal | ≤ 5 households, PS + MS + GS, existing tested gates, steps A/B/C; no gating gap found | `docs/v2-phase08.3/FIRST-PILOT-PROPOSAL.md` |

## 2. Package-builder dry run of the corrected editions

Run `EV/t4-build/run-4/` (`docs/v2-phase08.3/tools/build-candidates.sh`, under the heavy lock): **54/54 steps PASS**
(`steps.tsv`, `exit`).

1. The base state is rebuilt: the five first releases plus the September edition-2 correction.
2. Then the candidates are built from two local, unpushed commit objects:
   - `C1 3246f67` = HEAD + the edition-3 source only;
   - `C 2327456` = C1 + the 96 r5 lesson files.

   (refs `refs/p083release/candidates-e3` and `refs/p083release/candidates`; never on the branch.)

| Package | Editions (all corrections) | Package sha256 |
|---|---|---|
| 09-03 GS edition 3 (`--baseline-edition 3 --baseline-key pilot.gs.les-coquillages-d-oka`) | 1 | `e1e31b3a…` |
| September | 18 | `9db871ed…` |
| October | 19 | `6f441422…` |
| November | 22 | `41fcc896…` |
| December | 21 | `eadad89b…` |
| January | 16 | `d32caaf7…` |
| **Total** | **97** | |

For every package:
- a build against the base media root is refused (`pinning_failed`);
- verify, install and ledger pass;
- a rebuild says `nothing_to_publish`.

The candidate media roots are append-only. Base files are hard-linked, and new versions are refused when they are on
the TD-52 or historical lists. Since review #6 MINOR-4, every file of a derived linked root is made read-only, and
through the shared inode so is the evidence original.

An earlier run failed because the edition-3 build cannot share a commit with other September corrections
(`baseline_edition_mismatch`, which is correct behaviour). That run, `EV/t4-build/run-3/`, is kept. So are runs 1 and
2, stopped because of script defects, each with its own `exit` note.

**96 = 93 + 3.** The r3 binding had 93 lessons. Preferring the owner-accepted adopted versions (coordinator
instruction) moves 36 slots: 30 replace an r3 regeneration candidate and 6 move an original. Three lessons enter only
through an adopted version. With the 09-03 GS edition 3, the total is **97 corrected editions**.

## 3. Local publication and Chromium play

`EV/t4-play/run-3/` (`docs/v2-phase08.3/tools/qa/play-candidates.sh`):
- disposable DB `teka_test_p083rel_play`, cloned from `teka_test_p07a_owner` (pg_dump read-only);
- port 4531;
- disposable media store (APFS clones of the 6 preview manifests + 5 candidate roots);
- app build `teka_edu-qa-p07b1/builds/83cae6a` (§5).

Publication:
- through the editorial API, in correction mode (`docs/v2-phase08.3/tools/publish-candidates.mjs`, using
  `scripts/v2/publish-correction.ts` planCorrect/publishCorrect);
- resume policy **closed**, supersession compare-and-set, O-3 refusal of re-bound media versions;
- **one fresh step-up proof per publication** (0029). The fixture editor gets a new TOTP slot each time, and the
  fixture DB's rate-limit rows are cleared before each step-up by the existing QA helper.

Results, run-4 (`EV/t4-play/run-4/`, exit=0 at 2026-12-10T15:06:04Z; Chromium; app build 83cae6a; DB
`teka_test_p083rel_play`, dropped at the end):

- Publication receipts (`receipts/<month>-plan.json`, `<month>-publish.json`): every outcome `ok`, mode
  `correct-publish`, resumePolicy `closed`, humanMediaApproval `none`. Rows: September 19 (09-03 GS edition 3 + 18),
  October 19, November 22, December 21, January 16, total **97/97 `corrected`**. For each row the new versionNo is
  also the visible versionNo.
- SQL snapshots (`sql/before.json`, `after-publication.json`, `after-play.json`):

  | Snapshot | Editions | Visible | Edition events | Attempts | Attempt events |
  |---|---|---|---|---|---|
  | before | 323 | 318 | 328 (5 superseded) | 671 | 6969 |
  | after publication | 420 | 318 | 522 (102 superseded) | 671 | 6969 |
  | after play | 420 | 318 | 522 | 878 | 9041 |

  Publication added 97 editions and 97 supersessions. It did not delete or change any attempt.
- **Why `in_progress` stays at 24 after publication (review #6 NOTE-2), worked out from the code and the run-4
  aggregates.** The DB is dropped and the snapshots have counts only, so no individual attempt was examined.
  - Publication never writes `lesson_attempt`. The closed resume policy is stored on the `superseded` edition_event
    (`resume_policy = 'closed'`) and is enforced **lazily** by the 0025 `attempt_guard`.
  - A later change to an in-progress attempt on a superseded closed edition is refused
    (`teka_v2_pilot_edition_closed`). The only accepted change is ending it as-is (`'ended'`, cursor and progress
    unchanged).
  - `family.ts` does that ending in two places: `endAsIs` on a refused write, and `endOtherRuns` when a new run starts
    on the route's visible edition.
  - So the 24 open attempts stay `in_progress` until a family touches the route again. That is the designed behaviour,
    not a gap.
  - After play, `attemptsByState` went from completed 647 / in_progress 24 / ended 0 to 856 / 21 / 1:
    - +207 new runs, all completed;
    - +2 earlier runs completed: the 2 « resumed+replayed » paths, both on editions that are still visible (09-03 PS v2
      and 10-14 GS v1, neither corrected);
    - 1 earlier run ended as-is;
    - 24 − 2 − 1 = 21.
  - The ended run fits `endOtherRuns`: a fixture child had an open run on an edition that this batch superseded, and
    starting the corrected edition ended it. Which attempt it was cannot be confirmed from the kept evidence.
  - The « corrected-path » (refused answer, then the « nouvelle version » message) did not occur in run-4.
- 2026-09-03 GS history:
  - v1 (b760e427…): published + superseded, 23 attempts / 236 events, kept;
  - v2 (a2103e64…): published + superseded, 30 attempts / 294 events, kept;
  - v3 (7f2a366d…, edition 3): published; after play, 1 attempt / 10 events.
- Play (`summary.json`, `ledger.tsv`):
  - 69 dates, **207/207 editions passed**, 0 failed, 0 not run;
  - paths: fresh 205, resumed+replayed 2;
  - 616 activities played.
- All **97 corrected lessons** were played at exactly the published corrected version (97/97 version match), for
  290 activities. Every ledger row reports media assets all OK and 0 failed page requests.
- Run-3 (`EV/t4-play/run-3/`) published the same 97 editions with the same SQL figures. Because of a date-list bug,
  it played only 2026-09-03 (3/3 passed). Run-4 fixes the bug (d5b4c1a) and replaces run-3 as the play evidence.
- Limits:
  - automated Chromium play on a disposable fixture DB;
  - no WebKit or Firefox on these bytes, no device, no listening;
  - "passed" does not mean audio quality or pedagogy.

## 4. teka_release test counts: 70 vs 92 (measured)

Logs: `EV/t5-test-counts/`.

| Invocation | Tests |
|---|---|
| `python3 -m unittest test_teka_release` | **70** = 33 own + 37 imported `test_offline_approval` classes |
| `python3 test_teka_release.py` (CI `quality.yml:457`, and what the reviewer ran) | **92** = 70 + 22: its `__main__` block adds 4 `test_offline_qa` classes (RulesetProof 9, OfficialZip 8, SignedProtection 3, NamedQualityGate 2) |

- Both run OK, and nothing is skipped.
- The extra 22 are the same tests as `test_offline_qa` run alone (22 OK).
- Separate runs:

  | Suite | Result |
  |---|---|
  | `test_offline_approval` | 37 OK |
  | `test_workflows` | 19 OK |
  | `test_v2_tooling` | 40 OK (it was missing from the 08.2 final chain) |

- Unique total across the release suites: **151**.

## 5. Reused evidence (app code unchanged since `83cae6a`)

`git diff 83cae6a HEAD -- src tests/integration tests/e2e* public package.json package-lock.json next.config.*` is
**empty**. This branch changes:
- `scripts/v2/package-builder/lib.ts`: the builder guards, not app runtime;
- `scripts/v2/release-candidate/`, `deploy/ovh/backup/` (tools and tests), and docs.

So the following results from the 08.2 final chain at `83cae6a` (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/final/`)
still describe the same application bytes. They were **reused, not rerun**:

| Check at 83cae6a | Result |
|---|---|
| tsc / eslint | 0 / 0 |
| Unit | 1842 passed |
| Integration (incl. `v2-release.test.ts`: gates, 5-household cap, revocation, activation order) | 964 passed, 28 skipped |
| Lab purpose | 21 passed |
| V1 e2e | 85 passed |
| e2e Chromium 2026-11-10 / WebKit 2027-01-20 | 23 passed / 18 passed, 5 skipped |
| Audio QA, audio prep, web-py | OK |
| 318 lessons, Chromium | 318/318, 106 dates, 942 activities |

Rerun in 08.3 on this branch:

| Check | Result |
|---|---|
| Reconciliation tests | 14 OK |
| Status-builder tests | 5 OK (with the review #6 owner-export test) |
| Historical scanner tests | 3 OK |
| Builder vitest, all 8 files reaching `assemblePackage` | 78/78 after the review #6 fixture fix (`EV/t-fix6/`). The earlier "50/50" covered only 4 files, and `v2-p082-media-store-install` was failing at suite level |
| Backup `run_all.py` | 139 OK, plus the network suites in the lab chain |
| `test_db_recovery_unit` | 64 OK (with and without the shallow declaration) |
| Labs | §6 |

## 6. Recovery labs (R61 « not run » closed for the V2 tree)

Evidence: `EV/t6-labs/`.

| Lab | Result | Log |
|---|---|---|
| LOST-SOURCE | **52/52** | `lost_source.log` |
| Total loss, run 1 | **109/110**. The failed check is the Docker-state identity: other activity on this shared machine changed Docker state during the run | `total_loss.log` |
| Total loss, run 2 | **110/110**. The before/after Docker state was recorded and is identical | `total_loss-run2.log` |
| Backup suites with network | OK | |

**Caveat: substitute node image.** Both labs used `--node-image teka-p06c-rh-tools:e044179d6007` (node v24.22.3). The
pinned image `sha256:0e2646ab…` is a local build that is absent and cannot be pulled by id (`57d9db2`).

## 7. Review fixes applied in this stream

| Finding | Fix | Commit |
|---|---|---|
| M1 | Historical id@version re-use across all manifests is refused unless pinned by its reviewed sha256, in both the builder (`historical_ambiguous_ref`) and the reconciliation (`--historical-refs`). `versions.py` resolve was not touched | `655a5a2` |
| m4 | R10: `replacesSha256` must equal the pinned sha256, else the whole run is refused | `655a5a2` |
| N2 | The shallow-clone opt-out is honoured only when `git rev-parse --is-shallow-repository` says true; test added | `6d45b62` |
| m5 | True counts: 230 recordings, 235 versions, 225 bound media = 217 files (LESSON-RECONCILIATION §2) | |
| #6 MAJOR-1 | media-store-install fixture passes empty guard lists; builder vitest 78/78 across all 8 files that reach `assemblePackage` (the earlier "50/50" covered 4 files) | `0cf888d` |
| #6 MINOR-1 | historical scan includes media-root/local-art/audio-ws JSON records: 82 refs, 68 used, 67 pinned at the lessons-318 sha; 40 vs 53 reconciled (LESSON-RECONCILIATION §3); hermeticity limit documented | `e78d22b` |
| #6 MINOR-2 | R9 docstring matches `bad_pins()` (input-disagreement refs stay includable because the builder pins by sha256) | `e78d22b` |
| #6 MINOR-3 | adoption rows checked against the owner export file (sha256 `0823dbc0…`, « accepter » on the exact sha256), fail closed; test | `e78d22b` |
| #6 MINOR-4 | derived hard-linked roots made read-only | `e78d22b` |
| #6 MINOR-5, NOTE-2, NOTE-3 | task 4 points to play run-4; `in_progress` 24 explained (§3); "33 tables classified (static)" | this commit and `0cf888d` |

## 8. Not done, or open

- No agent listened to any audio. Every « accepted » is the owner's own decision.
- How r5 « b » classifies the 97 corrected editions that were built and played:

  | Classification | Editions |
  |---|---|
  | **replace, ready** (only through adopted, owner-accepted bytes) | 7 |
  | replace, not ready (unheard 08.2 candidates or unresolved items) | 52 |
  | include: r5 keeps the original edition, so the correction is not needed for the candidate set | 36 |
  | exclude | 1 |
  | 09-03 GS edition 3: replace, not ready (3 listenings pending) | 1 |

  « Built and played » is a technical check only.
- The 2 TD-52-blocked accepted replacements (PS-0915-A1-INTRO@2, MS-0921-1-POS@3) need re-registration under a fresh version.
- Monitoring queries are text only: label names are unverified, and they need an owner-authorized read-only session.
- R50 / G6 is not before 2026-12-12T15:40Z. Production steps are all owner-only.
- **Not an independent review.** Independent review #6 covered `ffee084..2c7cebb`. The review #6 fixes
  (`0cf888d..HEAD`) have only been self-checked so far.
