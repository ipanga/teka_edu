# Verification of the review 06-C fixes (November phase F, publish tool `--correct`), 2026-12-07

**This is a fresh-context AI verification (Claude), not a human review.** It closes no educator, French listening,
illustration, rights, child/device or owner gate.

- **Scope.** Read-only. No repository file was edited, nothing was committed, pushed, published or deployed, and
  `teka_test_p06b_final` was not touched.
- **Target.** Worktree `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`, branch `claude/v2-phase06-candidate`,
  reviewed at **9f81271** (merge of 77f254f, 8d18638, 1e4f2d6, 4c99829).
- **Branch moved during the review.** While I worked, another session merged `97f06e2`
  (`claude/v2-multimonth-preview`) into the branch. In the reviewed scope it changes only
  `src/server/v2/pilot/media.ts`: it adds a multi-manifest fixture store. I ran every test and simulation on a clean
  `git archive 9f81271` copy:
  `/private/tmp/claude-501/s/563923655497/scratchpad/review-06c-phaseF-verifier/tree`.
- **Shared scratch folder.** Another agent is also writing to `scratchpad/review-06c/mut`, so I did not rely on
  anything in that folder.

## Findings register

Counts: **0 BLOCKER, 1 MAJOR, 3 MINOR, 6 NOTE.**

| ID | Sev. | Location | Defect | Evidence | Fix |
|---|---|---|---|---|---|
| V-1 | **MAJOR** | `scripts/v2/publish-correction.ts:134-143` (`resumeMediaCheck`), `:146-154` (`decideResumePolicy`) | The `resume_allowed` guard is weaker than the server's media resolution. It accepts a resume when every old digest is somewhere in `bySha` and **no** `byRef` entry rebinds the ref. It does **not** require the old `mediaId@version` to exist in the manifest. The server player resolves a lesson all-or-nothing through `pilotMediaIssues`, which needs `byRef.get(id@v)` with the same digest and transcript (`media.ts` `resolvePilotMedia` → `PilotMediaError("unresolved")`; at 9f81271 the media route grant also needs the manifest to hold the ref). `media-root-v4` drops every `@1` ref that phase F bumped to `@2`, including the ones whose bytes did not change. So for exactly the November lessons where an operator would reasonably choose `resume_allowed` (version-bump-only corrections, no content defect), the tool accepts a policy under which the superseded edition can no longer be played from the declared manifest. The docs say the opposite. The playbook says "each of its mediaId@version still maps to that digest", and the tool header says "every digest the old edition pins is in --manifest and still bound to the same mediaId@version". | Script `review/resume-sim.ts` in the scratch tree. It pins the pre-77f254f lessons to their v3 digests (what `teka_test_p06b_final` serves) and runs the real `decideResumePolicy` and `pilotMediaIssues` against `media-root-v4`. The tool **accepts** `resume_allowed` for 11-05/MS, 11-06/MS, 11-11/GS, 11-26/PS and 11-27/MS. The server reports `missing:` for 1, 4, 3, 1 and 1 refs respectively (e.g. `missing:ms1105-2:intro_audio:MED2-NOV-V-MS-1105-2-INTRO@1`). The tool refuses only 11-13/GS and 11-25/GS, whose bytes are gone. No unit test covers the case: the fixture `indexOf(BASE.pins)` always holds both the ref and the digest. Mitigations: the default is `closed`, `resume_allowed` needs an explicit opt-in, and this is fixture-only. | Decide `resume_allowed` with the server's own rule: refuse unless `pilotMediaIssues(oldContent, index)` is empty. That covers ref presence, digest and transcripts. Add a unit test where the old ref is absent but its digest is present under `@2`. If the fixture store (97f06e2) lets the server serve several manifests, the tool should check against that same list (`--manifest` repeatable, resolve with `pilotMediaIndexFor`). |
| V-2 | MINOR | `scripts/v2/publish-correction.ts:149`, `:314-322` | `--old-defects` accepts slots that are not rows of the batch, and ignores them. A typo such as `2026-11-26/MS` for `2026-11-26/PS` declares nothing for the defective row, and `resume_allowed` is then granted to an edition the operator meant to flag. The unit test even passes a foreign slot (`2026-11-30/PS`) and expects acceptance. | `decideResumePolicy` only tests `req.defects.has(slot)`. `parseResumeRequest` checks the format only. | Refuse any declared defect slot that is not a corrected (`to_correct` / `draft_exists`) row of this batch. |
| V-3 | MINOR | `tests/unit/v2-publish-correction.test.ts` | The unit tests catch the regressions that matter for N-1: 17 of 23 mutations failed the suite. Six mutations survived, all in defensive guards: (M13) the draft-reuse `versionNo === nextVersionNo-1` check; (M14) the reused newer version must be `draft`; (M15) the `/validate` result ignored in the `to_correct` path; (M19) the post-publish visibility verification removed; (M22) the server `check.ok` before publication ignored; (M23) the `draft_differs` re-read check removed. The server enforces several of these too (CAS on create and publish), so the risk is limited. They are still unproven tool guarantees. | Mutation runs on the clean 9f81271 copy, using the repo's `tools/test-runner` vitest. **Killed:** M1 (default resume → `resume_allowed`), M2, M3 (publish hard-codes `resume_allowed`), M4–M8, M9 (pointer), M10–M12, M16–M18, M20, M21. **Survived:** M13, M14, M15, M19, M22, M23. | Add tests for: a reused draft whose status is not draft, or whose version is wrong; `/validate` returning `ok:false`; the draft check failing; and the edition not visible after publication. |
| V-4 | MINOR | `docs/v2-phase06/evidence/review-06c/DISPOSITION.md` (N-3 row); `docs/v2-november/STATUS.md` phase F | The disposition says mixed batches are "unit + integration tested". The integration test has no mixed batch: it does a first publication alone and a correction alone, in separate runs. The disposition and STATUS also say v4 was "built with `--prior-root` v1, v2, v3". `media-root-v4.log` records only the summary line, not the command, so that part of the claim has no receipt. | `tests/integration/v2-publish-correction.test.ts` (5 tests, read in full). `media-root-v4.log` = 1 line. My independent pairwise check confirms the outcome: 0 conflicts between v4 and v1, v2 and v3. | Correct the wording, or add a mixed-batch integration case. Have the build log echo its `--prior-root` arguments. |
| V-5 | NOTE | `docs/v2-november/STATUS.md` phase F; `MONTHLY-PLAYBOOK.md` § Corrections | Operational ordering is not documented. The playbook says to publish from v4 against a server serving v4. On a database that already holds November editions pinned to `@1` (e.g. `teka_test_p06b_final`), switching the server to v4 makes the visible editions of the 7 changed lessons unresolvable until they are corrected. Superseded editions that the old tool marked `resume_allowed` lose their media for good: v1 bytes for 14 clips are in no root after v1. | The v3 → v4 diff drops 16 `id@1` keys. Server `pilotMediaIssues` needs `byRef`. | Document it: publish the corrections to a fresh database, or serve v3 and v4 together (the 97f06e2 multi-manifest store) during the transition. |
| V-6 | NOTE | `publish-correction.ts:290-306` (`publishCorrect`) | Publication is interleaved with the per-row checks (draft re-read, `check.ok`, pointer). A refusal on row *k* leaves rows before *k* already corrected. A rerun reconciles this (`already_current` / `draft_exists`), but "a refusal leaves nothing visible" holds only for draft creation. The normal mode has the same pattern. | Code reading. | Optional: run every row's check first, then publish. |
| V-7 | NOTE | `publish-correction.ts:251` (O-3) | The O-3 check compares the candidate only with the currently visible edition. It cannot see older superseded editions, or a database that already violates O-3 (`teka_test_p06b_final`: its v1 and v2 pin different bytes under the same `@1`). Within the media roots, `--prior-root` is opt-in. | Code reading; manifest diff (v1 vs v3: 14 conflicts, v2 vs v3: 1; historical). | Accept as documented, or check against every version listed in `view.versions`. |
| V-8 | NOTE | `content/v2/november/2026-11-26/GS.json` gs1126-1 (pre-existing) | N-5 removed the explicit teaching of « décrocher » in gs1113-1, but for this cohort gs1126-1 is still largely recall plus elimination, not inference. On 11-25, the gs1125-1 intro says « elles décrochent vite le linge ». The gs1125-3 positive (« après les nuages, les gouttes tombent et elles décrochent le linge ») plays right after the child touches **WASH-RUN**, which is exactly gs1126-1's answer card, the day before. In addition, gs1113-1 now teaches étendre = WASH-HANG, one of gs1126-1's two distractors. | `git log -S` dates the gs1125-3 positive to d378880 (initial authoring), so this is not introduced by phase F. | Educator: accept the item as consolidation, or give gs1126-1 a genuinely unheard word. |
| V-9 | NOTE | gs1113-1 choices | Remaining cues, confirmed on the pictures at full size. HANG (the answer) is the only blue-sky, sunny scene, and the positive feedback says « au soleil ». The distractor CLOUDS shows no laundry gesture (both characters look up and point), so it is weak. The real discrimination is HANG (étendre) vs FOLD (plier, indoors), which needs the verb. No help or retry gives the answer: the help defines the verb (« accrocher le linge mouillé sur la corde »), and CLOUDS also shows laundry on the line. The lesson title « Des verbes précis : étendre, débarrasser » names the answer verb, and `PilotPlayer` shows the title. GS pre-readers probably cannot read it; the earlier title did the same. | Rendered `MED2-NOV-ART-GS-WASH-{CLOUDS,HANG,FOLD,RUN}` from media-root-v4. Choice images are `decorative`, so the alt text (which names the verbs) is not exposed. | Educator to confirm, as the disposition already says. |
| V-10 | NOTE | ms1106-3 | N-7 is resolved. One residual odd-one-out: the answer (`…GOAT-DOG-BIRD-TURTLE`) is the only row that does not end with the bird, while both distractors end with BIRD. This is unlikely to be used as a strategy. If anything, the bird-at-the-end pattern lures children primed by ms1106-2's « dernier = oiseau » toward the distractors, which is not a giveaway. | The three ROW cards were viewed at full size. They share the same sprites, sizes, ground line and pennant, and all animals face the pennant. `local-art-v7` vs `v6`: 116 cards byte-identical (cmp), 1 new. | None required. |

## Verdict on each original finding

| Orig. | Sev. | Claimed | Verdict |
|---|---|---|---|
| N-1 | MAJOR | Fixed | **Partly.** `closed` is now the default, verified in the code, the unit test (M1/M2/M3 killed) and the integration test (event `superseded`/`closed`; the v1 attempt is refused progress with "edition is closed"). `resume_allowed` needs `--resume-policy` + `--old-defects`, and refusals happen before any write. However, the `resume_allowed` media guard accepts states the server cannot play (V-1), and foreign defect slots are ignored (V-2). |
| N-2 | MINOR | Fixed | **Resolved, with gaps.** I ran the unit tests (13/13) and the integration tests (5/5, real route handler, own disposable `teka_test_p06ccor_*` database). The tests can fail on the key regressions (V-3 lists the survivors). |
| N-3 | MINOR | Fixed | **Resolved** in code (`keyed.length === 0` → `to_create`) and in the unit tests. The playbook documents the verify-with-`--correct` rule. The "integration tested" claim for mixed batches is overstated (V-4). |
| N-4 | MINOR | Fixed | **Resolved for the media roots.** 16 audio ids are at `@2`, and no lesson still references `@1` of a bumped id. All 1324 lesson refs resolve in v4, with matching transcripts and alt text and hash-verified files (0 failures). v4 vs v1, v2 and v3: **0** `id@version` byte conflicts (pairwise). The 9 version-bump-only clips have bytes identical to v3 `@1`; the 7 new clips have new bytes. `--prior-root` refuses before copying anything (only an empty output directory is created, then removed). It stays opt-in (V-7), and its side effect on old editions is V-5. |
| N-5 | MINOR | Fixed | **Resolved as described.** The gs1113-1 intro teaches no verb, the cards are CLOUDS/HANG/FOLD and the answer is « étendre ». The underlying aim (gs1126-1 as real inference) is only partly met, for a pre-existing reason (V-8). |
| N-6 | MINOR | Fixed | **Resolved.** FOLD is now a distractor. The residual sunny cue is noted for the educator (V-9). |
| N-7 | MINOR | Fixed | **Resolved.** No ms1106-3 card was shown as wrong in ms1106-2. The new card matches the series style. |
| N-8 | NOTE | Partly | **Partly, as stated.** The owner words now say automated checks only, and the API literal is unchanged. |
| N-9 | NOTE | Not fixed | **Not fixed** (accepted). |
| N-10 | NOTE | Not fixed | **Not fixed** (educator decision). |
| N-11 | NOTE | Fixed | **Resolved.** No ps1126-2 rows remain in `audio-sound-sensitive.tsv` (103 texts plus header). The COVERAGE GS 11-13 row names the laundry scenes. |
| N-12 | NOTE | Fixed | **Resolved.** The phase E line gives `395a4708…`, and `02d93e29…` is labelled as the raw WAV. |
| N-13 | NOTE | Fixed | **Resolved.** The gs1125-1 intro starts « Écoute l’histoire. », and v4 gives the `@2` clip as 14279 ms. The playbook says "aim under 15 s, hard ceiling 17 s". |

## What I verified

- Read `CLAUDE.md`, `docs/v2-november/AUTHORING-GUIDE.md`, `docs/v2-phase06/MONTHLY-PLAYBOOK.md`,
  `REVIEW-06C-NOV-DE.md`, `DISPOSITION.md`, STATUS phase F, and the commit stats and messages of 77f254f, 8d18638,
  1e4f2d6 and 4c99829.
- Read `scripts/v2/publish-correction.ts` and `docs/v2-december/tools/publish-december.mjs` line by line. Also read:
  - the server side: `editorial.ts` (resume enum, the rule that a resume policy is set exactly when superseding,
    `contentReviewed` literal) and `media.ts` (`pilotMediaIssues`, `resolvePilotMedia`);
  - the CLI parsing: `--resume-policy` and `--old-defects` are refused without `--correct`, `--old-defects` is
    refused with `closed`, and the receipt records the request and each row's policy.
- **Unit tests.** `tools/test-runner/node_modules/.bin/vitest run --project unit tests/unit/v2-publish-correction.test.ts`
  gave 13/13 passed. I then ran 23 mutations of `publish-correction.ts` on the clean copy and restored the file after
  each one; results are in V-3.
- **Integration tests.** I ran `npm run test:integration -- tests/integration/v2-publish-correction.test.ts` on the
  clean copy, against the local Postgres at 127.0.0.1:45530, with the same environment as
  `checks-f/integ.sh`. Result: 5/5 passed and none skipped, so 0025 was present. The test creates and drops its own
  `teka_test_<label>_<hex>` database.
- **Resume simulation (V-1).** I ran the real `decideResumePolicy` against the real `buildPilotMediaIndex(v4)` and
  `pilotMediaIssues`.
- **Media.** I wrote two scripts: `o3check.py` and `o3pair.py`, in
  `/private/tmp/claude-501/s/563923655497/scratchpad/review-06c-phaseF-verifier/`. They check:
  - `id@version` digest conflicts between every pair of v1–v4;
  - that every request of all 63 November lessons resolves in v4, with matching transcript or alt text, and that the
    file's sha256 equals its name;
  - the `@2` set against `media-versions.json`;
  - that no lesson references `@1` of a bumped id;
  - the v4 additions and drops relative to v3.

  I also checked `local-art-v7` against `v6` with `cmp`, and confirmed the SHA256SUMS line for the v4 manifest.
- Read the build-october-media.py `--prior-root` and fill-media.py `media-versions.json` code.
- `month.ts november full` on the clean copy: OK, 63 `authored_valid`.
- **Content.** I dumped gs1113, ms1106, gs1125, gs1126 and gs1119-2 in full (intro, prompt, help, positive, retry,
  choices, keys), and used `git log -S` on the « décrocher » occurrences. I checked that choice images are rendered
  `decorative`, so their alt text is not exposed.
- **Pictures** (from media-root-v4, converted with `sips`, viewed at full size): WASH-CLOUDS, HANG, FOLD and RUN;
  `ROW-CAT-HEN-GOAT-TURTLE-DOG-BIRD` (new); `ROW-CAT-HEN-GOAT-DOG-BIRD-TURTLE` (answer); and
  `ROW-CAT-HEN-DOG-GOAT-TURTLE-BIRD`.

## What I did not verify

- I listened to no audio. TTS quality of the 6 re-synthesized clips was not checked.
- Typecheck, lint, the full unit suite (1578 tests) and the October and December validators were not rerun. I relied
  on `checks-f/receipt.txt` for those.
- **The publish tool CLI.** I did not run `publish-december.mjs` itself against a server: no server was started. The
  CLI wiring (`parseArgs` → `parseResumeRequest` → `planCorrect`) is checked by reading the code only, and it has no
  test.
- I did not confirm that the integration run's disposable database was dropped (my `psql` attempt did not pick up the
  environment). The helper drops it by design.
- V-1's runtime effect is shown with the server's resolver function, not by playing a resumed attempt in a browser.
- I did not check the multi-manifest fixture store added by 97f06e2, which landed after the reviewed commit. It may
  change what "served manifest" means for V-1 and V-5.
- Outside gs1113, ms1106, gs1125, gs1126 and gs1119-2, I did not re-review other November lessons or months.
