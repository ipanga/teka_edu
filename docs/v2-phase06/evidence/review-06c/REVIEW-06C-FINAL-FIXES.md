# Review 06-C: final-fixes re-review (publication correction F2, media store fixes, rehearsal kit fixes)

**This is a fresh-context AI review (Claude), not a human review.** It closes no educator, French listening,
illustration, rights, child/device or owner gate. REVIEW ONLY:
- No repository file was edited, and nothing was committed, pushed, published or deployed.
- No Docker rig was started or modified. Docker was used read-only (`docker context ls`).
- No database was touched (`teka_test_p06b_final`, `teka_test_p06c_multimonth` and `teka_test_p06c_final` were not
  opened). No integration suite was run.
- Mutations and CLI probes ran only on a `git archive HEAD` copy:
  `/private/tmp/claude-501/s/563923655497/scratchpad/review-06c-final/tree`.

**Target.** Worktree `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`, branch `claude/v2-phase06-candidate`,
HEAD `a5008c9`, clean `git status`.

**Scope.**

| Part | Subject | Commits |
|---|---|---|
| A | publication correction tool, phase F2 | ba75b14, 1442247, cb4d6e9 |
| B | multi-month media store fixes | 20668e5 |
| C | rehearsal kit fixes | efa37d5, 4eb16e3, 79dff14, 59e9760 (plus b3c3b8d, which touched the kit after the proof run) |

**Verdict.** No BLOCKER and no MAJOR. The earlier MAJORs are fixed: V-1 (resume guard weaker than the server), and R-1
in part (learner data preservation, with its stated residual scope). No fix weakens a production path:
- The fixture-store cache and fail-closed serving apply only when `pilotFixtureManifests` returns a list, which is
  never the case in release mode.
- The correction tool still accepts only `http://localhost:<port>` and a fixture server.

**Counts: BLOCKER 0, MAJOR 0, MINOR 4, NOTE 8.**

## Findings register

| ID | Sev. | File:line | Defect | Evidence | Fix |
|---|---|---|---|---|---|
| F-1 | MINOR | `docs/v2-december/tools/publish-december.mjs:71,414-416`; `scripts/v2/publish-correction.ts:142-147`; receipt `:378` | `resume_allowed` is decided against the manifests the **operator says** are served (`--manifest` plus any `--served-manifest`), not the manifests the server actually serves (`TEKA_V2_PILOT_FIXTURE_MANIFESTS` or the root). A wrong or extra `--served-manifest` (any `manifest.json` outside the repository) makes the tool accept `resume_allowed` for an edition the server cannot play: the V-1 failure mode, now by operator error instead of by the tool's rule. The receipt records only `servedManifests: <count>`, not which manifests were used, so the decision cannot be audited afterwards. Mitigations: the default is `closed`, the opt-in is explicit, and the tool is fixture-only. | Code reading. `loadIndex` checks only the name `manifest.json`, the bounds and "outside the repository". No digest or store layout is required, and the server is never asked. | Record the SHA-256 of every manifest used in the receipt. Require each `--served-manifest` to sit in store layout (parent directory name = SHA-256 of its bytes). Ideally have the fixture server echo its manifest digests on the editorial home, and refuse a mismatch. |
| F-2 | MINOR | `scripts/v2/phase05c-rehearsal/run.sh:61-66`; `candidate.sh:54-56`; `operator.sh:594` | **Docker endpoint pinning is by context name only.** The guard accepts any context named `desktop-linux` or `default`. `desktop-linux`'s endpoint can be repointed (`docker context update desktop-linux --docker host=ssh://…`) and the guard still passes. The daemon name is recorded in `docker-endpoint.json` but never asserted. The guard runs once per entry point: a `docker context use` by another session during a run would redirect every later `docker` call (PLAUSIBLE; no run observed). | Code reading. Read-only check now: `default` = `unix:///var/run/docker.sock`, `desktop-linux` = `unix:///Users/Apple/.docker/run/docker.sock` (current), `DOCKER_HOST` unset. The 79dff14 evidence records `docker-desktop`, aarch64. | Assert that `docker context inspect --format '{{.Endpoints.docker.Host}}'` is a local `unix://` socket and that `docker info .Name` is `docker-desktop`. Then `export DOCKER_HOST=<that socket>` for the whole run, so later context switches cannot move it. |
| F-3 | MINOR | `run.sh:184-189,754-755` (`down`, `smoke-down`); `run.sh:493-498`; `operator.sh:668` (`down`) | The destructive cleanup commands (`docker rm -f`, `network rm`, `volume rm`) use bare `docker` and do **not** call `docker_endpoint_guard` when invoked directly (`run.sh down`, `run.sh smoke-down`, `operator.sh down`). When reached through `run`, `smoke` or `operator_stage`, the guard has already run. A manual cleanup with a remote `DOCKER_HOST` or context would delete same-named resources on that daemon. This is bounded by the `teka-p06c-rh-*` / `teka-p05c` names and labels. | Code reading: the `case "$CMD"` dispatch in both files. `down_rig` and `smoke_down` call `docker` directly, not `dk`. | Call `docker_endpoint_guard` at the top of `down_rig` and `smoke_down`, or route them through `dk` and put the guard in `dk`. |
| F-4 | MINOR | `scripts/v2/phase05c-rehearsal/candidate.sh:205-233` | **Secret scan fail-open edge.** Secret collection skips every directory whose path *contains* `/tree` or `/src`. If `TMPDIR` (and so `WORK`) has such a substring (e.g. `~/src/tmp`), no secret is collected, every file "passes", and `secret-scan.json` says `secretsChecked: 0` with exit 0. There is no minimum. Tokens under 20 characters are also ignored; the current generators produce at least 32 hex characters, so this is not a live gap. | Code reading. The 79dff14 run checked 47 secrets (TMPDIR under `/var/folders`), so it was not affected. | Skip only the exact prefixes `$WORK/tree` and `*/src` under the run directories. Exit non-zero (quarantine as a scan failure) when `secretsChecked` is below a floor (e.g. 10). |
| F-5 | NOTE | `src/server/v2/pilot/media.ts:299-306,360-376` | **Stamp cache (S-2) on coarse-timestamp filesystems (PLAUSIBLE).** On HFS+, ext3, FAT or some NFS (1–2 s mtime/ctime), an in-place, same-size rewrite of a store `manifest.json` within the same second keeps `dev:ino:size:mtimeNs:ctimeNs`. The cache would keep serving the earlier, digest-verified index. Content stays correct (it is the approved manifest), but S-6's "closed as a whole" would not notice the tampered file. No poisoning across manifests or children was found: the key is the realpath of `<root>/<sha>`, a hit also needs `manifestSha256 === approved`, and only manifest data is cached (grants are per request). The cache is never used in release mode or for the single-root fixture (`stamp` is null unless `store !== null`, and the store is null under release). | Measured on this APFS volume: 2000 same-size rewrites gave 0 identical stamps; `utimes` restoring mtime still changed the stamp (ctime); a delete-and-recreate got a new inode. The unit tests (77 media tests passing) cover edit, restore, symlink and asset tamper on APFS. | Optional: document "APFS / ns-timestamp filesystems only", or also compare a cheap content check (e.g. the first and last 4 KiB) on a hit. |
| F-6 | NOTE | `docs/v2-october/tools/build-october-media.py:58,151` (`o3_conflicts`, `--carry-root`) | Some refusal paths leave the empty `--out` directory behind: a `--prior-root` without a manifest (`SystemExit` before `out.rmdir()`), a carried file that is missing (`digest(src)` → `FileNotFoundError` traceback), and an unparsable prior or carry manifest. A rerun then refuses because `--out` exists. This partly contradicts "only an empty output directory is created, then removed". `os.link` makes the new root share inodes with earlier roots, so their immutability rests on convention. | Code reading; not executed. | Wrap the build in try/except that removes `out` on any failure; copy instead of hard-linking when roots must stay independent. |
| F-7 | NOTE | `docs/v2-phase06/tools/build-media-store.py:122-130` | The atomic build removes the work directory on exceptions and SIGINT. SIGTERM and SIGKILL (Python's default handlers) leave a hidden `.build-media-store-*` sibling. `--out` is never left partial, so the main S-4 claim holds. `os.rename(work, out)` would also silently replace an *empty* directory created at `--out` after the `lexists` check (POSIX rename semantics). | Code reading. | Optional: a SIGTERM handler; `os.mkdir(out)` first as a lock, then rename the contents in. |
| F-8 | NOTE | `src/components/v2/pilot-library/PilotLibrary.tsx:149`; `src/components/v2/pilot-family/copy.ts:31-40` | The card `aria-label` replaces the visible text. The name starts with the visible title, but the visible « 23 déc. · vacances · activité facultative » is not a substring of the name (« mercredi 23 décembre 2026, jour de vacances : activité facultative »). This is a partial WCAG 2.5.3 (label in name) mismatch for voice-control users who say the date. Low impact, because the title comes first. | Source reading. Screen-reader output and badge contrast were not checked. | Optional: include the visible abbreviated line, or drop `aria-label` and use a visually hidden long date inside the button. |
| F-9 | NOTE | `scripts/v2/phase05c-rehearsal/learner.rehearsal.ts:216` (b3c3b8d) | The kit at HEAD differs from the proof run (79dff14) in `learner.rehearsal.ts`: b3c3b8d dropped an `as Snap` cast, which by reading is behaviour-neutral. The proof's `kit-overlay.json` (learner `76e20061…`) therefore does not match HEAD (`7da5b685…`). `run.sh`, `candidate.sh` and `operator.sh` are byte-identical to 79dff14. | `git show` hashes. | None. The final-tree rerun (R-2) will record it. |
| F-10 | NOTE | `stages.ts:294-299` (run rig `fingerprint` / `journal`); `operator.sh:481` | The R-3 database sidecar exists only for the B2 readers. Run-rig fingerprints (including `fp-point-a` with an explicit, unvalidated database argument) record no `current_database()`. The B2 sidecar records the OID, but only the name is asserted. A mis-target in the run rig would make `fp-equal` fail rather than pass, so this is not a false-pass path. | Code reading; 14 `.db` sidecars in the 79dff14 smoke evidence (copy = `teka_p06c_restore\|19539` ×3, production = `teka_production\|16390` ×11). | Optional: the same sidecar in `stages.ts`. |
| F-11 | NOTE | `publish-december.mjs:64-80` | The CLI wiring (`parseArgs` → `parseResumeRequest`) still has no automated test. My manual probes behaved: `--served-manifest` without `resume_allowed` → usage; `--resume-policy` without `--correct` → usage; `--old-defects` with `closed` or without a policy → refused; a malformed slot or policy → refused; valid combinations pass to the session check. | 8 CLI runs on the scratch copy (no server, nothing written). | Optional: a small parse test. |
| F-12 | NOTE | `candidate.sh:146-155` | The candidate builds can pull base images and npm packages (network egress to public registries). That is not a login or push, and the header's "no registry login" is accurate. It is still not "local only" in the strictest sense. | Code reading (no `--pull=false`, `npm ci` in the build). | Optional: pre-pull pinned base images and build with `--pull=false`, or record the base image digests. |

## Verdict on each original finding (where checked)

### A: correction tool (VERIFY-06C-PHASE-F, F2 disposition)

| Orig. | Claimed | My verdict |
|---|---|---|
| V-1 (MAJOR) | Fixed | **Fixed.** `resumeMediaIssues` now uses `pilotMediaIndexFor` (any one served index with `pilotMediaIssues` empty). That is the same function `resolvePilotMedia` uses in store mode, and the result does not depend on manifest order. My mutants K1 ("digest present in any manifest", the old weak rule) and K2 ("first manifest only") are both killed. Residual: F-1 (the served list is trusted). |
| V-2 | Fixed | **Fixed.** A foreign slot is refused before any read, and a non-corrected slot after the plan. Mutants K3 and K4 killed. |
| V-3 | Fixed | **Fixed.** 21/21 unit tests pass, including the named M13, M14, M15, M19, M22 and M23 cases. My 10 extra mutants (K1–K10, incl. hard-coding `resume_allowed` at publish, O-3 off, and ignoring the defect flag) were all killed, and the file was restored (`diff -q`). |
| V-4 | Fixed | **Fixed in code.** The integration test "V-4: one run mixes a first publication … and a correction (v2 → v3)" exists (`tests/integration/v2-publish-correction.test.ts:251`); not run by me. The builder prints its exact arguments (`build-october-media.py:81`). |
| V-5 | Fixed | **Fixed in code** (`--carry-root`: same id@version must keep the same bytes, and carried files are hash-checked). The playbook § « Switching media roots » is accurate. `resolve-check.txt` was not re-run. F-6 is a robustness note. |
| V-6 | Fixed | **Fixed.** `publishCorrect` creates all drafts, re-reads and checks every draft, and only then publishes (`publish-correction.ts:291-320`). Mutant K8 (checks ignored) is killed. |
| V-7 | Documented | **Documented** (playbook lines 46-48). |

### B: media store (REVIEW-06C-MEDIA-STORE, disposition)

| Orig. | Claimed | My verdict |
|---|---|---|
| S-1 | Fixed | **Fixed in the test source** (`v2-pilot-family.test.ts:446` has `duringVacation: false`); not run. |
| S-2 | Fixed | **Fixed.** The cache is keyed by a full lstat stamp, a hit also requires the listed digest, and the scope is the fixture store only. There is no stale-serve path on APFS (measured), no cross-manifest or cross-child poisoning, and no release or single-root use. Residual: F-5 (coarse filesystems, PLAUSIBLE). |
| S-3 | Fixed | **Present** (`v2-pilot-library.test.ts:479-581`, 3 store tests). Not run by me. I read the code paths: library `pilotMediaIndexFor(...)` per lesson; `libraryMedia(null)` gives no media; family `resolvePilotMedia` gives `store.indexes[0]`, then `unresolved` → `NO_MEDIA`. |
| S-4 | Fixed | **Fixed** for refusals and exceptions. F-7 covers signal leftovers. |
| S-6 | Fixed | **Fixed.** `servePilotMedia` returns 404 when any listed manifest fails to load (`media.ts:548`). It is guarded by `store !== null`, so the release and single-root paths are unchanged. Unit test passes. |
| S-11 | Fixed (educator gate open) | **Fixed as described.** F-8 is an a11y note. |

### C: rehearsal kit (REVIEW-06C-REHEARSAL, disposition)

| Orig. | Claimed | My verdict |
|---|---|---|
| R-1 (MAJOR) | Fixed in part | **Fixed in part, as stated.** `learner.rehearsal.ts` writes V1 sessions and events, and V2 enrollment, attempts and events, through the exported route handlers (`api.start/event/complete`, `enrollmentRoute.POST`, `pilotRoute.POST`). It uses the app pool on `P05C_APP_URL` (`teka_app`), and the target is pinned to host `db` / `teka_e2e_p05c_rehearsal`. The steps really compare the rows: `fp-nonempty` plus `fp_equal_rels` at pre, migrated, learner, rollback and point A; `restored_equals_backup_b` covers the restore. In the 79dff14 evidence, learning_session 2, activity_event 8 and session_day_binding 2 are equal across all 6 fingerprints. lesson_attempt 2, attempt_event 12 and child_grade_enrollment 1 are equal across learner, rollback and restored. Still open, as disclosed: `public.observation` = 0 everywhere, and no learner rows on the smoke/B2 rig where the exact V1 image runs. |
| R-3 | Fixed | **Fixed for B2** (sidecars present and asserted; values above). F-10 covers the run rig. |
| R-4 | Fixed | **Fixed** (`evidence.py:59-62`, `fp-nonempty` `:71-77`). |
| R-5 | Fixed | **Fixed** (`candidate.sh:66`). |
| R-6 | Fixed | **Fixed** (`candidate.sh:58-60,76`; evidence `kitDirty: []`, `kitCheckoutHead` = 79dff14; every overlay file `differsFromCommit: false`). Git-ignored kit files would be overlaid, but `kit-overlay.json` records them, so they are not silent. |
| R-7 | Fixed | **Partly.** `DOCKER_HOST` and `DOCKER_CONTEXT` are checked, but the endpoint behind the context name is not, and the direct cleanup commands skip the guard (F-2, F-3). |
| R-8 | Fixed | **Fixed in code** (tools images built from the same `ctx.tar`). |
| R-11 | Fixed | **Fixed.** The scan is written into OUT before hashing. A hit gives exit 20 and a scan failure gives exit 21, each with its own marker and `chmod go-rwx`. In the evidence, 47 secrets were checked with 0 hits, and `secret-scan.json` is in SHA256SUMS. Residual: F-4. |
| R-14 | Done | **Done.** The refusal is asserted by exact constraint name and code (`lesson_edition_learning_day`, 23514) and rolled back; `learner_v2.json` matches. |
| R-2, R-9, R-10, R-12, R-13, R-15–R-18 | various | Not re-checked beyond what is stated above. R-2 remains open by design. |

## What I verified and how

- Read `CLAUDE.md`; the originals `REVIEW-06C-NOV-DE.md`, `VERIFY-06C-PHASE-F.md`, `DISPOSITION.md` (F and F2),
  `REVIEW-06C-MEDIA-STORE.md`, `MEDIA-STORE-DISPOSITION.md`, `REVIEW-06C-REHEARSAL.md` and `REHEARSAL-DISPOSITION.md`;
  and the diffs and commit lists of the named commits.
- **A.**
  - Read `publish-correction.ts` (all), `publish-december.mjs` (all), the `--prior-root` / `--carry-root` code, and the
    playbook § Corrections and § Switching media roots.
  - Ran
    `tools/test-runner/node_modules/.bin/vitest run --project unit tests/unit/v2-publish-correction.test.ts`: 21/21.
  - Ran 10 targeted mutants on the scratch copy; all were killed.
  - Ran 8 CLI parse probes with `tsx` on the scratch copy (they stop at the session check; no server, no network,
    no receipt written).
- **B.**
  - Read `media.ts` (index load, stamp cache, serving, grants, `pilotMediaIndexFor`, `loadPilotFixtureIndexes`,
    `resolvePilotMedia`), the library and family store branches, `build-media-store.py`, and the copy / aria
    changes.
  - Ran `v2-pilot-media.test.ts`, `v2-pilot-media-store.test.ts` and `v2-pilot-vacation-library.test.ts`, together
    with A's file: 4 files, 109/109.
  - Measured the lstat stamp behaviour on APFS with a scratch Node script: same-size rewrites, `utimes` restore,
    inode reuse.
- **C.**
  - Read `candidate.sh` (all), the `run.sh` guard / `dk` / learner / rehearse / fingerprint sections, the `operator.sh`
    B2 readers and dispatch, `learner.rehearsal.ts` (all), the `evidence.py` fp commands, and `stages.ts` `assertRig`
    / fingerprint.
  - Read-only checks on the bulky evidence
    `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/rehearsal-0027-2026-12-07-79dff14/`:
    - SHA256SUMS hash = `f0d91c7e…3afc` (matches the disposition), and `shasum -c` gives 187/187 OK;
    - the `.db` sidecars;
    - the learner relation rows and md5 across the 6 run fingerprints;
    - 0 `FAIL` events in the run, smoke and operator event logs.
  - Compared kit file hashes, HEAD vs 79dff14.
  - Read-only `docker context ls`.

## What I did not verify

- No integration test was run (publish-correction 6 tests, pilot-library store tests, pilot-family), no e2e or
  browser check, and no typecheck or lint.
- I did not run the publish tool against a server, `build-october-media.py`, `build-media-store.py`, or any
  rehearsal script; their behaviour is from code reading.
- I did not re-run `resolve-check.txt` / `o3-pairwise.txt`, and did not check media-root-v5 contents.
- I did not check the rehearsal transcripts (`op_*`), R-9's catalog JSON, R-12/R-13 evidence, or REHEARSAL.md
  wording beyond the receipts named above.
- Not checked: screen-reader output, badge contrast, and French wording (educator gate).
- F-5 (coarse filesystem) and the mid-run context switch in F-2 are PLAUSIBLE, not observed.
