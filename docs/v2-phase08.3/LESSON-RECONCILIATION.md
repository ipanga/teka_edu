# Phase 08.3: lesson reconciliation r5 (release stream, task 1)

Branch `claude/v2-p083-release` (based on `ffee084`). Everything here is a **proposal computed from local files**:
nothing was published, approved, pushed or deployed. Human gates stay open.
- No agent listened to any audio. « Accepted » always means the owner's own decision, keyed by sha256.
- The checks below are self-checks by the author, **not** an independent review.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/release/` (written `EV` below).

## 1. Result

Final run `EV/r5/run-5/` (after review #6):
- run on HEAD `e78d22b`, clean tree;
- adds two inputs to run-4: the 82-ref historical list and the owner-export check of the adoption;
- every count and every lesson disposition is identical to run-4 (`EV/r5/run-4/`, HEAD `26369bb`): 0 lesson diffs in
  variants a and b;
- driver `docs/v2-phase08.3/tools/run-reconciliation.sh`;
- inputs hashed in `SHA256SUMS` and in each output's `inputs` block.

| Run | Include | Replace (ready) | Exclude | Candidate set |
|---|---|---|---|---|
| r4 (08.2, for reference) | 228 | 73 (0) | 17 | 228 |
| r5 « a »: r4 inputs + 08.2 owner export of 12:04 + TD-52 and historical guards, no adoption, no pilot binding | 223 | 71 (0) | 24 | 223 |
| **r5 « b »: + speech adoption (37 owner-accepted renders) + speech routing fixes + the 2026-09-03 GS edition-3 binding** | **223** | **78 (7)** | **17** | **230** |

- The owner export of 12:04 is `phase083/owner-export/teka-verif-082-003c3bb8c3d1f432-2026-12-10T12-04-48-395Z.json`.
- 230 = 223 include + 7 replacements that are ready.
- The candidate-set guard checked all 230 and found 0 ambiguous refs.
- The « b » output is `EV/r5/run-5/b/candidate-reconciliation.json` (sha256 `e6fc0ecc…`). The run-4 output (`4e5cabc0…`)
  differs only in the inputs block and the ambiguous-ref bookkeeping.

**Replacements that became ready because of human-accepted bytes.** There are **7 lessons**:

| Lesson | Adopted recordings |
|---|---|
| 2026-10-22 PS | 1022-2-INTRO |
| 2026-10-23 MS | 1023-1-POS |
| 2026-11-05 GS | 1105-3-INTRO |
| 2026-11-10 MS | 1110-1-RETRY, 1110-2-PROMPT |
| 2026-11-17 GS | 1117-1-PROMPT, 1117-2-INTRO, 1117-3-INTRO |
| 2026-12-11 PS | 1211-2-POS |
| 2027-01-27 PS | 0127-1-HELP |

- Across all lessons, **37 recordings** go from `defect_unresolved` to `defect_resolved_by_replacement`, and every one
  of them is an adopted, owner-accepted byte set.
- Without adoption (« a »), 0 replacements are ready.
- The speech routing fixes (MS-0924-2-RETRY@2 and MS-0915-3-HELP@3, AUTO_PASS → FOCUSED_REVIEW) change **no** lesson
  disposition. Both rows now carry HUMAN_REVIEW_REQUIRED (see `EV/r5/run-4/b/p083-audio-status.json`).

### Moves from r4 to r5

| Lesson | r4 | r5 a | r5 b | Reason in b (global gates omitted) |
|---|---|---|---|---|
| 2026-09-03 GS | exclude | exclude | replace | COMPARE-1-POS resolved by the adopted @3; COMPARE-2-RETRY, -3-INTRO, -3-POS still unresolved (their @2 candidates are unheard) |
| 2026-10-14 MS | replace | exclude | replace | 1014-1-RETRY adopted; 1014-1-INTRO still suspected |
| 2026-10-22 PS | include | replace | **replace, ready** | 1022-2-INTRO: original refused by the owner (12:04), adopted replacement |
| 2026-10-23 GS | replace | exclude | replace | 1023-2-RETRY adopted; 1023-1-POS and 1023-3-INTRO unresolved |
| 2026-10-23 MS | replace | replace | **replace, ready** | 1023-1-POS adopted |
| 2026-11-02 GS | include | exclude | exclude | 1102-2-RETRY: original refused by the owner, no candidate |
| 2026-11-05 GS | include | exclude | **replace, ready** | 1105-3-INTRO adopted |
| 2026-11-10 MS | include | replace | **replace, ready** | 1110-1-RETRY and 1110-2-PROMPT adopted |
| 2026-11-17 GS | replace | exclude | **replace, ready** | 1117-1-PROMPT, -2-INTRO, -3-INTRO adopted |
| 2026-12-11 PS | include | exclude | **replace, ready** | 1211-2-POS adopted |
| 2026-12-31 GS | replace | exclude | replace | 1231-1-HELP adopted; 1231-1-INTRO, -2-INTRO, -2-POS, -2-PROMPT, -3-INTRO suspected |
| 2027-01-27 PS | replace | replace | **replace, ready** | 0127-1-HELP adopted |

Why r5 « a » loses 5 includes: in its 12:04 export the owner **refused originals** that r4 had included. The
reviewer's point N7 is that 16 of those refusals concern originals the verifier had passed. These are owner
preferences. The tool follows them; whether they were meant as release blockers is an owner question (§6).

### Two accepted replacements made unusable by TD-52

`accepted_replacement_unusable` (2 recordings):

| Recording | Accepted candidate that cannot be used |
|---|---|
| 2026-09-15 PS, PS-0915-A1-INTRO@1 | PS-0915-A1-INTRO@2 (the same ref names a refused and an accepted byte set) |
| 2026-09-21 MS, MS-0921-1-POS@1 | MS-0921-1-POS@3 |

- In both cases the owner accepted the candidate.
- In both cases the newRef is a **TD-52 legacy id@version**: the same ref names other bytes in an older manifest.
  r4 counted these as `defect_resolved_by_replacement`. r5 refuses them (rule R9).
- They need the same bytes under a fresh version number. That re-registration belongs to the speech stream, and the
  owner's acceptance carries over only if the sha256 is identical.

## 2. 08.2 regeneration inventory, by ref and sha256 (review m5)

Table: `EV/r5/run-4/regen-inventory.{json,md}`. Tool: `docs/v2-phase08.3/tools/regen-inventory.py`. 7 checks, 0 violations.

| Count | Value |
|---|---|
| Renders (new versions) | **235** |
| Attempt-1 renders (the « 231 regenerated » of 08.2) | 231 |
| Attempt-2 renders | 4 |
| Distinct recordings (media ids) regenerated | **230** |
| Distinct render files (sha256) | 227 |
| Bound by the r3 binding | **225 media = 217 distinct files** |
| Refused by r3 | 5: MS-0118-1-RETRY (FAIL on every attempt) + the 4 pilot COMPARE items |
| Decisions | FOCUSED_REVIEW 227, FAIL 6, AUTO_PASS 2 |

« 231 regenerated » counted MS-1103-2-INTRO twice. That recording was rendered in regen a1 and a2 (both FAIL), and
again in regen-1103-2 (@4, bound).

225 bound media are only 217 files because 6 sha256 are shared across different media ids with identical text and
grade (one file can serve two ids).

The checks:

| Check | Result |
|---|---|
| C1 | every newRef is unique and names exactly one sha256 |
| C2 | every newRef is above the replaced version and registered in its run's `versions.jsonl` with the same sha256 |
| C3 | every bound candidate equals a render (newRef + sha256) |
| C4 | no FAIL render is bound; all 230 media are accounted for |
| C5 | the replaced pin is unique |
| C6 | none of the 08.2 render sha256 is among the 89 rows of the owner export (those are comparison test renders, a different byte set) |
| C7 | no render ref is in the TD-52 or historical ambiguity lists |

Speech adoption (`phase083/speech/adoption/adoption.json`):
- 46 rows, 37 adopted (owner-accepted, all conditions C1–C5 held, byte-identical).
- 0 adopted versions reuse an 08.2 render ref.
- 9 accepted renders were not adopted (« acceptedButRefused » 7, plus 2 AUTO_FAIL); the speech stream gives the reasons.

## 3. TD-52 and review M1/m4: no ambiguous id@version can enter a candidate

**The package builder pins by sha256.** `assemblePackage`:
- resolves every ref of the candidate content in ONE media root;
- refuses `media_unresolved` when the root's sha256 differs from the content pin;
- re-hashes the bytes;
- refuses `media_rebind` against the prior store manifests.

The remaining gap: a root built outside the store history could bind a re-used ref to other bytes. This is now closed
fail-closed:

| Layer | Guard | Code |
|---|---|---|
| Package builder (`scripts/v2/package-builder/lib.ts`) | the 110 TD-52 legacy refs are never usable | `legacy_ambiguous_ref` |
| Package builder | a ref that names ≥ 2 sha256 across all historical manifests is usable only at its **reviewed sha256 pin**; another sha, or no pin, is refused | `historical_ambiguous_ref` |
| Reconciliation (`reconcile_candidate.py`) R9 | a correction newRef that is ambiguous anywhere (legacy, historical, or in-run disagreement) is never a usable replacement | |
| Reconciliation R9 | a lesson pin is excluded if it is a legacy ref, or a historical ref pinned to bytes other than the reviewed pin (or with no pin) | `bad_pins` |
| Reconciliation R9, input disagreement | a lesson pin whose ref is ambiguous **only** because two inputs disagree stays **includable** and is reported in `pinnedBySha256Only` (see the note below) | |
| Status builder and r5 sources (review #6 MINOR-3) | each adopted row must be accepted (« accepter », not also refused) on its exact candidate sha256 in the owner export **file**. The export's sha256 must equal the pinned `0823dbc0…`; otherwise the run is refused | `owner_acceptances` |
| Reconciliation, candidate-set check | the candidate set is re-checked; a violation exits 3 | `CandidateSetUnsafe` |
| Reconciliation R10 (m4) | a correction whose `replacesSha256` differs from the lesson's pinned sha256 refuses the whole run (exit 2). Corrections are no longer matched by ref alone | |
| Media-root append (`docs/v2-phase08.3/tools/append-media-root-linked.py`) | a new version that is on either list is refused (allocate a new version) | |
| Media-root append (review #6 MINOR-4) | every file of the derived hard-linked root is made read-only (chmod a-w) before the root is renamed into place. The mode belongs to the shared inode, so the evidence originals become read-only too: that is intended. A tool that needs a writable copy must copy, not link | |

**R9 and input disagreement (review #6 MINOR-2).** The R9 docstring now matches `bad_pins()`. A pin is rejected only
for a TD-52 legacy ref, or a historical ref that is unpinned or pinned to other bytes. A ref that is ambiguous only
because two inputs disagree (an export row of other bytes, a correction of another sha256) stays includable at the
lesson's pinned sha256: 66 refs in 95 lessons (62 in the candidate set) in run-5 « b ».
- This is safe **only because the package builder resolves and verifies every lesson media by sha256**: it refuses
  other bytes, and it refuses legacy and unpinned historical refs itself. The ref name is never trusted alone.
- A replacement never benefits from this rule: a replacement newRef must be unambiguous under all three sources.

Lists, both regenerable and checkable with `--check`:
- `scripts/v2/release-candidate/legacy-ambiguous-refs.json`: 110 refs, from `versions.py` load_legacy (`export_ambiguous_refs.py`).
- `scripts/v2/release-candidate/historical-ambiguous-refs.json` (regenerated after review #6 MINOR-1):
  - **82 refs**, from 34 manifest.json files and **29 JSON record files** in media-root*, local-art* and audio-ws*
    directories (`assets[]`, `records[]` or a bare list of {mediaId, version, sha256}; the audio-ws Python
    environment is ignored).
  - 68 refs are used by `content/v2` (27 audio, 41 illustration). 67 of them are pinned to the single sha256 of the
    reviewed month roots, and each pin equals the lessons-318 pin (191 uses checked, 0 mismatch).
  - The only used ref without a pin is PILOT-VOICE-PS-ECOUTE-POMME-INTRO@2 (Phase 05-B only), which is refused
    (`refusedUnpinned`).
  - `withIsolatedEvaluationOnlyBytes` lists 26 refs with at least one sha256 seen only in `isolated_evaluation_only`
    records. Two examples: MED2-JAN-V-GS-0114-1-INTRO@1 and MED2-JAN-V-PS-0128-1-INTRO@1 (`january-audio-phaseC2a.json`).
  - The four refs named by review #6 are listed and pinned:
    - JAN-V-GS-0114-1-INTRO@1 → `20eafb66…`;
    - JAN-V-PS-0128-1-INTRO@1 → `bd203b73…`;
    - NOV-ART-POS-BANANA-ON-TABLE@1 (3 sha256 across local-art) → `b21831bb…`;
    - NOV-ART-POS-CUP-ON-TABLE@1 (3 sha256) → `3bf2d2b0…`.
  - Effect on the candidates: no change. None of the 1,943 refs in the 96 r5 lesson files and the edition-3 source is
    a listed ref outside the lessons-318 inventory. r5 run-5 has 0 lesson diffs against run-4. The builder vitest
    gives 78/78 with the new list (`EV/t-fix6/vt-after-list82.log`).
  - Tests: `tests/test_scan_historical_refs.py` (3).
- **Hermeticity limit.** The list depends on the evidence tree that is scanned: `scan-historical.sh` reads the whole
  evidence root, owner-preview, qa-p07b1 and `content`.
  - New records written there (new pollution) change the scan. `--check` then exits 1, and
    `run-reconciliation.sh` runs `--check` first under `set -e`.
  - So the gate fails closed until a person regenerates the list and reviews the diff.
  - It is not a hermetic, content-only list.

**40 vs 53, reconciled (review #6 MINOR-1).**
- Review #1's 40 came from its `ver2.py`, rerun read-only here (`EV/t-fix6/rev1set.py`, output `rev1set.txt`): any
  JSON object with mediaId/version/sha256 under content, scripts/v2, `EV/v2-*/**`, `phase07*/**/media*.json` and
  `phase08/readiness/**`, then restricted to refs used by `content/v2`.
- The old 53 came from manifest.json files only, over the evidence root, owner-preview and qa-p07b1, plus refs that
  content does not use.
- The new list is their union.

| Category | Review #1 (40) | Old list (53) | Old, used by content | New list (82) | New, used | New, pinned |
|---|---|---|---|---|---|---|
| December audio (9) and art (2) | 11 | 11 | 11 | 11 | 11 | 11 |
| January art 9 and audio 2 (record files: local-art, audio-ws) | 11 | 0 | 0 | 11 | 11 | 11 |
| November art (local-art-v1..v7 re-renders) | 18 | 0 | 0 | 18 | 18 | 18 |
| November audio, not used by content (always refused if ever used) | 0 | 14 | 0 | 14 | 0 | 0 |
| Pilot placeholders (07-D.1 fixture pollution, roots outside review #1's) | 0 | 27 | 27 | 27 | 27 | 27 |
| PILOT-VOICE-PS-ECOUTE-POMME-INTRO@2 (content/v2/phase05b only) | 0 | 1 | 1 | 1 | 1 | 0 (refused) |
| **Total** | **40** (11 audio, 29 art) | **53** | **39** | **82** | **68** | **67** |

- Review #1 did not have 28 refs: the 27 placeholders and POMME@2. In its roots each of them names one sha256
  (checked: for example PILOT-ART-APPLE@1 has 1 there and 2 here); the second sha256 is in manifests outside those
  roots, such as owner-preview, qa-p07b1 and 07-D.1 stores.
- Review #1 also left out the 14 November audio refs. They are ambiguous in its roots too, but no content uses them.
- The old list missed 29 refs (11 January + 18 November) whose second sha256 exists only in non-manifest JSON records.
- Every one of the 40 is now in the list and pinned.

In r5 « b » (run-5):
- 66 ambiguous refs (historical or input disagreement) are kept **only because they are pinned by sha256**, in
  95 lessons, 62 of them in the candidate set. Run-4 had 37 refs, 89 lessons and 57. Each row reports them in `pinnedBySha256Only`.
- Example: MED2-DEC-V-GS-1221-3-INTRO@1 is pinned to `1b84519a…`. These are the same bytes as lessons-318, and the
  owner refused them in the 12:04 export, so that lesson is not ready for its own reason.

Tests:
- `scripts/v2/release-candidate/tests/test_reconcile_candidate.py`: 14 OK, including the M1 historical test and the m4 refusal.
- `test_build_audio_status.py`: 5 OK, including the review #6 MINOR-3 test of the owner export (no export, wrong
  export sha256, sha256 not accepted, accepted and refused, refused, non-owner role: all refused).
- `test_scan_historical_refs.py`: 3 OK.
- `make-r5-candidates.py` with the owner-export check reproduces `EV/r5-candidates` byte for byte (all 96 lesson
  files, media-add and binding). With the 07:12 export instead of the 12:04 one it refuses before writing anything.
- Builder vitest: **78/78 in all 8 test files that reach `assemblePackage`**, run after review #6 (log:
  `EV/t-fix6/vt-after.{log,json}`). Per file:
  - ambiguous-ref-guard 7, package-builder 17, baseline-edition-n 9, baseline-edition2 17;
  - ledger-history 9, release-inventory 13, package-durability 1, p082-media-store-install 5.
- **Correction (review #6 MAJOR-1).** The earlier claim "50/50 at `655a5a2`" covered only the first 4 of those files.
  - From `655a5a2` until the fix, `v2-p082-media-store-install.test.ts` failed at suite level and its 5 tests were
    skipped. Its fixture uses fictional sha256 values against the committed guard lists.
  - The fix passes empty guard lists in that fixture, as `v2-package-builder.test.ts` already does. The guards are
    tested by the ambiguous-ref-guard file.
  - The baseline before the fix is in `EV/t-fix6/vt-before.log`: 72 passed, 5 skipped, plus 1 environment failure
    (`node_modules/.bin/tsx` was missing in the worktree).
- r4 inputs reproduce r4 exactly: 228/73/17, 0 per-lesson differences. The status file is byte-identical (`EV/r5/repro-r4/`).

## 4. Candidate sources used by the build (tasks 2 + 4)

- **r5 sources** (`EV/r5-candidates/`, `docs/v2-phase08.3/tools/make-r5-candidates.py`):
  - the r3 binding, with **36 slots moved to the owner-accepted adopted version**: 30 of them replace an r3
    regeneration candidate, 6 move an original;
  - 96 lesson files: the 93 of r3, plus 3 lessons whose only change is an adopted version;
  - only the version numbers of the named media change (checked on the parsed documents);
  - unreferenced r3 candidates are dropped from `media-add.json`.
- **2026-09-03 GS edition 3** (`docs/v2-phase08.3/pilot-edition/gs-les-coquillages-d-oka-edition-3.json`, sha256 `ebee6af3…`):

  | Recording | Version | Status |
  |---|---|---|
  | COMPARE-1-POS | @3 | adopted, owner-accepted (« plys » form) |
  | COMPARE-2-RETRY | @2 | 08.2 regeneration candidate, unheard |
  | COMPARE-3-INTRO | @2 | 08.2 regeneration candidate, unheard |
  | COMPARE-3-POS | @2 | 08.2 regeneration candidate, unheard |

  - No other byte of edition 2 changes.
  - The owner refused the comparison render of COMPARE-2-RETRY (« ply », comment on the silent « s »). The speech
    stream's `compare5` holds new candidates for COMPARE-2/3 that nobody has heard yet, and COMPARE-1-INTRO has no
    passing candidate.
  - The edition is therefore **replace, not ready**: three listenings are pending.
  - Binding: `docs/v2-phase08.3/pilot-edition/pilot-binding.json` and `EV/pilot-e3/`. The superseded @2-only version
    is kept in `EV/pilot-e3/superseded-regen-only/`.

## 5. Rerun with new inputs

```
docs/v2-phase08.3/tools/run-reconciliation.sh <new out dir> [adoption.json] [routing-fixes.json]
python3 -I docs/v2-phase08.3/tools/make-r5-candidates.py --bind <r3 bind> --adoption <adoption.json> --lessons <lessons-318> --owner-export <owner export> --out <new dir>
```

- The driver checks both ambiguity lists against their sources (`--check`) before it runs.
- It writes variants a and b, the regeneration inventory and `SHA256SUMS`.

## 6. Owner questions

1. The 12:04 refusals of originals that the verifier passed (N7, 16 files): treat them as release blockers, or as preferences?
2. The two accepted replacements blocked by TD-52 (PS-0915-A1-INTRO and MS-0921-1-POS): re-register the same bytes
   under a fresh version, keeping the acceptance by sha256?
3. The 2026-09-03 GS edition 3: listen to COMPARE-2-RETRY, -3-INTRO and -3-POS (the @2 candidates, or the compare5 ones).
