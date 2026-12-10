# Audio correction report, Phase 08.2 (speech stream)

Status: DRAFT, self-review only.

The coordinator gave a CONDITIONAL GO after the verifier's held-out calibration (« plus » [ply]/[plys] separation:
held-out FA 0/18, FR 0/14; [plyz] not separable, so liaison stays with humans).

Selective regeneration was then run **locally, as new versions only**. Every result is an automated state: nothing is
approved, published or deployed. Every regenerated file still needs human French listening and an owner decision.

- Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech`.
- Branch: `claude/v2-p082-speech`.

## 1. Owner export 08 import (decision ledger)

- **Tool.** `tools/audio-prep/teka_audio/ledger_p082.py`. It extends the existing ledger workflow and carries forward
  the 07-A/07-B/07-B.1/07-C imports verbatim.
- **Output.**
  - `docs/v2-phase08.2/audio/decisions-ledger.json` (schema `teka-v2-owner-listening-ledger/4`);
  - `DECISIONS-LEDGER.md`.
- **Input.** Owner export `teka-v2-listening-08-decisions/1`, sha256 `a62edbfb…ab32`.
- **Rows.** 55 rows: 28 « accepter », 21 « à régénérer », 6 « refuser ».
- **Hash checks.** Every sha256 was checked against the review page data, the served file, `SITE-SHA256SUMS` and the
  stored media file: 0 mismatches.

**28 accepted rows vs the owner's count of 27.** The same bytes (`c09840b3…`) were accepted twice:
- under MED2-PILOT-VOICE-GS-COMPARE-1-PROMPT;
- under GS-COMPARE-3-PROMPT, which has the identical text and therefore the identical file.

So the owner accepted 27 unique files in 28 rows. The count is reported, not altered.

**Other findings.**
- Two page labels are ambiguous: MS-0921-1-POS « corrigé #1 / #2 » each name two files, @2 and @3. This is the m5
  version reuse, see §5.
- Earlier decisions are preserved.
- Decisions are keyed by (itemId, sha256), so an acceptance never moves to another file.

**Owner statements as fixtures.** `tools/audio-prep/config/plus-owner-statements.json` holds:
- 20 pronunciation statements (18 [plys], 2 [ply]);
- 18 accepted files containing « plus »;
- 17 other decisions.

These are tested in `tests/test_p082.py::OwnerPlusStatements`.

## 2. « plus »: realization, not only request

- **Inventory.** See PLUS-INVENTORY.md:
  - 295 occurrences in 241 of 4,726 items;
  - **128 incorrect requests in 113 stored recordings** (ply→plys 124, plyz→plys 4).
- **Rules.** The p082.1 rules agree with the policy on all 295 occurrences.

**Phrase-final [ply] adds an [s]** (verifier risk set 1; 07-B.1 `plus-hiss.txt`).

The phoneme IDs fed to the model are exactly the request:
- the tail is `l y . EOS` (`…24 0 37 0 10 0 2`), with no [s] id (31);
- BOS/PAD/EOS are the same as in the control « Il a vu. », which has no frication.

So the adapter is not at fault. The cause is a model prior of the siwis voice.

Profiles of high-band (>3.5 kHz) 10-ms frames after the aligned end of [y] (`probe/hiss_in_span.py`; challenge run 3):

| Requested | « ne bouge plus. » (PS) | « Il en veut encore plus. » | « …c'est le plus. » (MS, 3 texts) |
|---|---|---|---|
| ply | ~220 ms frication | ~200 ms | 0–20 ms |
| plys | ~280 ms (the intended [s]) | ~260 ms | ~230 ms |
| plyː | 0 | 0 | 0 |
| plˌy | 0 | 0 | 0 |

The finalPlyProbe in `challenge-manifest.json` rendered « C'est le plus. » with 6 seed bases × 3 grades: [ply.] 0 ms,
[plyː.] 0, [plˌy.] 0, [plys.] 230–300 ms, [vy.] 0. The artefact depends on context and seed. The verifier measured
70–265 ms on its risk-set renders, and that measurement is not contradicted here. I did not relabel those renders.

**Fix.** Write a phrase-final [ply] as `plyː`. This is the existing PLY_GROUP_FINAL handling, applied to all 6 corpus
phrase-final [ply] occurrences in p082.1. `plˌy` is the alternative. A trailing comma/continuation token is not a fix:
07-B.1 measured 130–200 ms of frication before a comma.

The stored library files requested a **stressed** `plˈy` at phrase end (43 occurrences). That is the hiss-prone case.
It explains why the owner asked to regenerate PS-0911-A1-INTRO (« ne bouge plus ») and GS-COMPARE-2-RETRY
(« le plus petit ») although their request was already [ply].

**Owner inconsistency, to confirm.** The owner accepted 5 original files (7 occurrences) while they requested [ply]
in constructions the owner rejects elsewhere (« se prononce plys »):
- COMPARE-1-INTRO@1 (« prennent plus de place », « c'est plus que deux »);
- COMPARE-1-PROMPT@1 and COMPARE-3-PROMPT@1 (« le plus de coquillages »);
- COMPARE-1-RETRY@1;
- COMPARE-3-RETRY@1 (« le plus de place », « le plus de coquillages »).

The verifier measured [ply] in COMPARE-1-INTRO and COMPARE-3-RETRY. These are **owner questions**: they are not rule
inputs either way, they are not regenerated automatically, and the acceptance stays with those files.

## 3. Request diff p08.1 → p082.1 (all 4,726 batch texts)

- **Method.** `tools/audio-prep/probe/request_dump.py` was run twice in the container:
  - with the p08.1 code (`git archive ddd2baf`, into `…/speech/old-p081-src`);
  - with the worktree code.

  Each run dumps the plan request of every item (speech phoneme strings + pauses + rules applied).
- **Evidence.** `…/speech/request-diff/` (`dump-p081.jsonl`, `dump-p082b.jsonl`, `summary.txt`).

| | Count |
|---|---:|
| Items | 4,726 (errors 0 / 0) |
| Requests changed | **146** |
| … in the 07-D set | **0** |
| … in the 07-D.1 candidates | **0** |
| LEX-WORD (ding 104, coud 3, pull 3, coud-on 1) | 67 items |
| PLUS-LOCUTION-VAR [ply]→[plys] | 37 items (38 occurrences) |
| LIAISON-BEFORE-ET (trois et ×7, fait et ×4, grandes et ×2, …) | 22 |
| T-INVERSION (fait-on, court-elle, sert-il, sent-il, …) | 15 |
| PLUS-V [plyz] → PLUS-DAVANTAGE-V [plys] (« il y en a plus en bas ») | 3 |
| PLUS-NEG → PLUS-LE-DE (« n'a pas forcément le plus de ») | 2 |

Every change maps to an intended rule, and each is a lingref suspected defect (LR-FOREIGN-PHONE ding/pull/coud;
LR-LIAISON-OBLIG-INVERSION; LR-LIAISON-FORBIDDEN-*) or a « plus » inventory item.

A first diff revealed 9 unintended FRIC-HOLD-Z removals and 3 LIAISON-OPTIONAL-OMIT relabels, caused by rule order.
LIAISON-BEFORE-ET now runs last, and those side effects are gone.

The HOMOGRAPH-* rules changed **0** requests: espeak-ng was already correct in the corpus, so they act as guards.

## 4. Selective correction: plan, regeneration, verification, builder dry run

**Owner counts (« plus »)**

| | Count |
|---|---:|
| Recordings containing « plus » (Sep–Jan, 4,726 items) | **241** |
| « plus » occurrences | **295** |
| Incorrect pronunciations identified, stored audio vs policy, by REQUEST (inventory) | **128 occurrences in 113 recordings** |
| Incorrect pronunciations identified, stored audio vs policy, ACOUSTICALLY (verifier, on the speech policy; `phase082/verifier/plus-batch-policy/regen-delta.json`, verifier commit b6c31f6) | **60 files with a « plus » FAIL** (+ 26 owner-refused files) |
| Recordings regenerated (new versions; all reasons) | **222 items** (218 distinct files; 4 attempt-2 files) |
| … of which contain « plus » | **118 items, 138 occurrences** |
| Corrections verified automatically: every « plus » occurrence acoustic PASS (verifier) | **94 items** (113 of 138 occurrences) |
| Remaining uncertain: « plus » UNCERTAIN | **24 items** (25 occurrences; short voiced sibilant or frication between the limits; focused review) |
| General TEKA Audio QA, final attempt: AUTO_PASS / HUMAN_REVIEW_REQUIRED / AUTO_FAIL | 2 / 218 / 2 |
| Final routing: AUTO_PASS / FOCUSED_REVIEW / FAIL (escalated, never bound) | 1 / 219 / 2 |

An acoustic PASS is never a human approval. FOCUSED_REVIEW sends a file to the human queue. It covers, per the
coordinator's rule: QA HUMAN_REVIEW_REQUIRED, any « plus » UNCERTAIN, any [plyz], and any liaison-rule change. The two
escalated items failed both attempts (QA word_missing / word_substituted): MED2-NOV-V-MS-1103-2-INTRO and
MED2-JAN-V-MS-0118-1-RETRY. They go to human review and are never bound.

**Plan (dry run, no audio).** `tools/audio-prep/teka_audio/selective.py plan` →
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/regen/plan-v1.json`.
- An item is affected when the stored request differs from p082.1 on a word governed by a corrected rule, or when the
  owner asked to regenerate it.
- Excluded:
  - owner-accepted files and owner-accepted correction candidates: 7 owner questions;
  - items already covered by a p08.1 candidate: 34;
  - items that need a human recording slot: 5.
- Result: 212 items in 204 request groups (P0 « plus » 109, P1 other 103).
- Cross-check: the 113 inventory items with a wrong « plus » request = 108 regenerated + 5 owner questions.

**Delta.** The verifier's acoustic-FAIL / owner-refused list has 86 sha256 (82 media). It was deduplicated by item and
request against plan-v1:
- 70 media were already regenerated;
- 10 new items were rendered in `…/speech/regen-delta/` (plan-v2, with the shared version registry);
- 2 media stay owner questions: PS-0915-A1-INTRO and MS-0921-1-POS. The owner accepted another file of that media; the
  refused @2 bytes are an m5 same-version collision.

**Conditions applied** (coordinator, 2026-12-10):
- **(1)** Every [ply] in a regenerated item is written plyː (PLUS-ANTIHISS-REGEN, see PRONUNCIATION-RULES.md).
  This covers phrase-final and also mid-phrase [ply], after the midply probe.
- **(2)** [plyz] is never requested before a consonant or a pause (`plus_guard_violations`, asserted per group).
- **(3)** Full TEKA Audio QA decision plus the « plus » verifier per occurrence. Run in place from the verifier
  worktree (`plus_check.sh`, `regen_decide.py`).
- **(4)** Owner-accepted files are never regenerated.
- **(5)** At most 2 attempts, a unique version per attempt, a resumable checkpoint, and the heavy lock.

**Verifier commits actually used.** The verifier worktree advanced while these runs took place. The commit used is
recorded per decision:
- fe671da: attempt 1, 212 items;
- bd23d5b: attempt 2, 4 items;
- ea38698: delta, 10 items.

The coordinator pinned aeb82d9. All three commits are later than it on `claude/v2-p082-verifier`.

**Request vs policy in the renders.** 131 « plus » occurrences were rendered. Every request equals the policy:
plˈys 111, plyː 20 (where the policy is ply).

**Builder dry run** (`docs/v2-phase08.2/tools/dryrun-builder-082.sh`, the Phase 08 procedure re-pointed to this
worktree):
- Binding: 216 candidates bound (AUTO_PASS or FOCUSED_REVIEW; FAIL never bound) in 86 lessons
  (Sep 16, Oct 16, Nov 19, Dec 19, Jan 16), all `built_unapproved`.
- Refused: 2 FAIL on both attempts, and 4 pilot COMPARE media that no month lesson references.
- Result: **54/54 steps PASS** (`…/speech/regen-combined/builder-run/steps.tsv`).
  - Base releases plus the September edition 2.
  - Each month refused without the candidate media and with « nothing to publish » on the base revision.
  - Each month accepted as new editions with them.
  - Rebuilds are idempotent; nothing was written outside the run.
- Housekeeping:
  - The candidate lesson sources exist only as a local, unpushed commit object (`refs/p082speech/dryrun-candidates`).
  - The disposable store (3.8 GB) was deleted after its ledgers and release manifests were kept in
    `builder-run/kept/`.
  - A first run failed 48/54 with `builder_dirty` (an untracked `node_modules` link inside the worktree). It was fixed
    by resolving modules from outside the worktree and rerun.

### 4b. Fresh-context review of 75c3ef1 (coordinator, 2026-12-10): fixes

The review found no BLOCKER or MAJOR issue. Each fix below is a separate commit with tests.

1. **« pas plus de / que »** now follow the quantity / comparison classes, [plys] (rules `teka-rules/2026.12.10-p082.2`).
   - 0 corpus occurrences: requests of p082b vs p082c are identical over the 4,726 texts.
   - So no regeneration was needed.
2. **Discarded-override check and occurrence spans** compare whole tokens. A substring search had let a requested
   « ply » pass on « plys ».
   - The corpus check places every word.
   - The regenerated « plus » spans were all exact tokens, so the recorded spans stand.
3. **Request-diff provenance.**
   - Script: `docs/v2-phase08.2/tools/request-diff.sh`, which is the exact `run.sh`.
   - Comparison: `tools/compare_dumps.py`.
   - Rerun at 1644363: 4,726 items, 0 errors, **146** changed, **0** in the 07-D set, **0** in the 07-D.1 candidates
     (`speech/request-diff/summary-p082c.json`).
4. **Historical-store check.** `assert_new_file` reads `tools/audio-prep/config/historical-stores.json`.
   - The config lists 20 roots: the month library media roots, the 07-C / 07-D.1 media roots, the Phase 08 readiness
     builds store, the 07-B…07-D narration stores and the Phase 08 correction stores. They hold 5,650 files.
   - A missing root or an unknown layout stops the render (fail closed).
   - Tested: every batch file is covered.
   - Post-hoc check: 0 of the 218 regenerated files exist in any historical root.
5. **Speech-state model wired.** See FRENCH-SPEECH-ARCHITECTURE.md §3.
   - The three decision runs were re-decided from cached evidence (no new audio).
   - The earlier files were kept as `*-v1-superseded`.
   - The decisions are identical: 0 state problems. « plus » occurrence states: 113 acoustic_pass, 25 acoustic_uncertain.
   - Bind and builder dry run rerun at 74ea9e4: **216 bound, 86 lessons, 54/54 PASS**.
   - A first rerun hit `builder_dirty`, because a source edit was uncommitted while it ran. It was rerun on the clean
     tree.
6. **`acoustics.py`** (probe only) asserts its IDs and refuses unknown symbols.

Each decision now records two commits: the verifier commit that produced the evidence (fe671da / bd23d5b / ea38698)
and the verifier tools at decision time (306cbe9).

### 4c. The 18 « unresolved without candidate » recordings (p082-results-r2, coordinator 2026-12-10)

Input: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/reconciliation/p082-results-r2/unresolved-without-candidate.json`
(18 recordings). Each item's stored Phase 08 findings (`phase08/audioqa/batch/results.json`) and correction records
(`phase08/audioqa/corrections/renders.jsonl`) were read first. Diagnosis:

| Group | Items | Phase 08 cause (stored findings) | Where the cause is | Action here |
|---|---|---|---|---|
| A | 0924-2-RETRY, 1012-2-RETRY, 1124-1-RETRY, 1208-3-HELP (« case » → capre / caisse / qu / cale), 0928-2-INTRO (mangues → manques), 1126-1-INTRO (« phrase » missing, aide → fraide), 1006-1-HELP (letter « I » → est), 1103-3-INTRO (phones_many: [ɔ̃]→[ɑ̃] ×3, [ø]→[ə]) | general QA AUTO_FAIL; Phase 08 never attempted a correction | **model/render artifact of the original file**: the p08.1 and p082.2 requests are identical for all 8 (`request-diff/dump-p081` vs `dump-p082c`), and the fresh renders transcribe exactly (below). Only 1006 and 1103-3 also changed request ([ply] → plyː, anti-[s] planner, regenerated items only) | regenerated (attempt 1), no rule change |
| B | 1203-1-POS, 1203-3-HELP, 1203-3-POS, 1215-3-HELP, 1230-3-POS | ASR on the {phoneme:s/ʃ/m} **recording slot** (DSP stand-in: « cess-cess », « mémème »), plus ASR homophones (commence → commencent) and « Pomme a aussi » → « a » merged | the request is a recording slot (owner PHONEME-NOT-LETTER): a sustained sound that must be a human recording; Phase 08 skipped them for the same reason (« needs a recording slot (human track) ») | **not regenerated**: no TTS or DSP stand-in may fill a slot in a candidate. Waiting for the recorded phonemes (human gate) |
| C | PILOT GS COMPARE-1-POS, 2-RETRY, 3-INTRO, 3-POS | owner « à régénérer » (« plus ») | candidates already exist: `@2`, FOCUSED_REVIEW, in `speech/regen/` | **not re-rendered**. They were never bound because the only lesson files are the byte-pinned 2026-09-03 pilot baselines (`scripts/v2/september.ts` SEPTEMBER_BASELINE / _EDITION_2 `sourceSha256`). Binding needs an owner-authorized new baseline edition. bind-regen.py now gives that reason (61b970b) instead of « not referenced » |
| D | NOV-V-MS-1103-2-INTRO | Phase 08 HRR; p082 attempts 1 and 2 both AUTO_FAIL, « ils » missing in « mais ils ne sont » | request: LIAISON-OPTIONAL-OMIT writes « mɛ il » (hiatus [ɛ.i]); the voice swallowed [il] on both seeds | first left escalated (2 attempts used up). **Then, by coordinator decision, the request was fixed**: rules p082.3, LIAISON-OPTIONAL-MADE-SCOPED, « mais‿ils » [mɛzil] made for this media id only (PRONUNCIATION-RULES §5). The request diff over 4,726 texts shows exactly this 1 change (0 in 07-D / 07-D.1). This is a new request, so a new attempt series: `speech/regen-1103-2/` gives @4, QA HUMAN_REVIEW_REQUIRED → FOCUSED_REVIEW. The ASR transcript is exact (« mais ils ne sont » present); « plus » verdicts are UNCERTAIN + PASS. No attempt 2 was needed |

Regeneration (group A), `speech/regen-unresolved/`:
- Plan: `selective-plan.json`, input `unresolved-autofail.json` (8 items, keyed by media id; none owner-accepted).
- Attempt 1: 8 renders as new versions `@2`, with registries regen + regen-delta and their checkpoints skipped. The
  historical-stores check passed (no byte set seen before). Run under the heavy lock, one render process.
- Verification: pinned verifier copy `phase082/verifier/pinned-aeb82d9/` (commit aeb82d9, no `.git`). regen_decide.py
  now records `pinned:aeb82d9…` from PINNED.txt.
- Result: 1 AUTO_PASS (0924-2-RETRY@2) and 7 FOCUSED_REVIEW (QA HUMAN_REVIEW_REQUIRED; 1006 « plus » UNCERTAIN).
  0 FAIL, so no attempt 2. Every ASR transcript now matches the text word for word. The remaining review findings are
  liaison / phone flags for human listening.

**Current binding (r3, after p082.3):**
- `speech/regen-combined-r3/bind/binding.json` combines regen, regen-delta, regen-unresolved and regen-1103-2.
- **225 bound** (2 AUTO_PASS, 223 FOCUSED_REVIEW) across 93 lessons.
- 5 refused: JAN 0118-1-RETRY (FAIL on every attempt) and the 4 pilot-baseline COMPARE items.
- bind-regen.py (56d1bde) accepts a later run for a media id when every candidate of the earlier run FAILED. It still
  refuses when two runs both have non-FAIL candidates.
- Builder dry run at 56d1bde (clean tree): `regen-combined-r3/builder-run/exit` fails=0 steps=54. The disposable store
  was deleted.
- r2 (below) is superseded but kept.

Combined binding r2 (regen + regen-delta + regen-unresolved), superseded by r3:
- `speech/regen-combined-r2/bind/binding.json`: 230 originals with candidates; **224 bound** (2 AUTO_PASS,
  222 FOCUSED_REVIEW); 93 lessons (Sep 18, Oct 18, Nov 21, Dec 20, Jan 16).
- 6 refused: 2 FAIL on every attempt (1103-2-INTRO, JAN 0118-1-RETRY) and 4 pilot-baseline COMPARE.
- Builder dry run at 61b970b (clean tree): `regen-combined-r2/builder-run/exit` fails=0 steps=54. The disposable store
  was deleted; ledgers and manifests are in `kept/`.
- The previous `regen-combined/` (216) is kept unchanged for comparison.

## 5. Versions: never one id@version for two byte sets (m5)

- `teka_audio/versions.py` loads every known render (Phase 08 batch, `corrections/`, `liaison-forbidden/`). It found
  **110 legacy collisions**: the same id@version with attempt 1 and attempt 2 bytes, matching the coordinator's count.
- `resolve(id@version)` raises `AmbiguousRef` on a collision instead of picking one byte set.
- `allocate(id, sha)` returns a fresh version above the maximum seen. Identical bytes reuse their own version.
- `bind_existing` refuses an id@version already bound to other bytes (`VersionConflict`).
- Tests (`test_p082.VersionsAndImmutability`):
  - a tool keyed on id@version cannot obtain the wrong bytes;
  - two attempts get two versions;
  - historical files are never overwritten.

## 6. Prosody presets

- **Proposal.** `tools/audio-prep/config/prosody-presets.json` (`teka-prosody/2026.12.10-p082.1`) defines three
  presets: baseline, calm and fluent.
- **Samples.** `teka_audio/prosody_samples.py` renders 4 texts per preset (12 files in total, ≤ 12 per preset) into
  `…/speech/prosody/`.
- **Not applied** to any lesson audio, nor to the regeneration above, which used the unchanged profile. If the owner
  adopts a preset after listening, it applies only to regenerated items, with the preset id and version in provenance.
- **Samples.** All at -20.0 LUFS, true peak -3.0 to -5.0 dBTP.

  | Preset | PS (ms) | MS (ms) | GS (ms) | Pauses |
  |---|---:|---:|---:|---|
  | baseline | 7,697 | 5,143 | 4,844 | 300/240/240 ms (GS enumeration) |
  | calm | 7,562 | 5,097 | 5,021 | 360/288/288 ms |
  | fluent | 7,722 | 5,007 | 4,733 | 255/204/204 ms |

- **Not shown to be objectively better.** Duration and pauses differ only as configured. The choice needs listening,
  so no preset is proposed for bulk use.

## 7. What is not verified

- No listening was done by this stream.
- A requested phoneme is not a realized phoneme. Acoustic states belong to the verifier, then human French listening,
  then the owner.
- The challenge labels are requested labels. 22 are flagged uncertain (all forced phrase-final [ply], plus DSP
  disagreements). The DSP measure also counts a following fricative, so some flags are conservative false alarms.
- The Académie française was not reached for « plus ». The OQLF and TLFi pages were fetched on 2026-12-10.
- Self-checks and tests here are not independent reviews.
- Not run: the evaluation of other voices (narrator unchanged).
- The anti-[s] choice plyː rests on DSP measures (speech stream) and on the verifier's per-occurrence verdicts. Whether
  the lengthened /y/ sounds natural has **not been heard**: owner preview pairs are in `…/speech/midply/audio/`.

## 8. Runs

| Run | Evidence (under /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/) | Result |
|---|---|---|
| plus inventory | `speech/plus-inventory/exit.txt` | exit 0 |
| challenge set (run 3) | `challenge/exit.txt`, `challenge/challenge-manifest.json` | exit 0; 54 texts (40 dev / 14 held-out), 198 renders, 0 problems |
| request dumps p08.1 / p082.1 | `speech/request-diff/` | 4,726 / 4,726, 0 errors; 146 changed, 0 in 07-D / 07-D.1 |
| mid-phrase [ply] probe | `speech/midply/exit.txt` | exit 0; 99 renders |
| regeneration attempt 1 / 2 | `speech/regen/a1-exit.txt`, `regen/pipeline-exit.txt` | exit 0; 204 + 4 renders |
| delta | `speech/regen-delta/pipeline-exit.txt` | exit 0; 10 renders |
| combined bind + builder dry run | `speech/regen-combined/builder-run/exit` | 54/54 PASS |
| prosody samples | `speech/prosody/prosody-samples.json` | 12 files (4 per preset), not applied |
| container tests | `speech/checks/checks/tests-p082-review-exit.txt` | 171 run, OK, 13 skipped (07-B.1 / 07-C packages and repo docs not mounted) |
| request diff rerun (p082.2) | `speech/request-diff/exit-p082c.txt`, `summary-p082c.json` | 146 / 0 / 0 |
| corpus alignment check | `speech/checks/alignment-check.json` | 0 unplaced, 0 discarded |
| unresolved 8 (A) + combined r2 bind + builder | `speech/regen-unresolved/pipeline-exit.txt`, `speech/regen-combined-r2/builder-run/exit` | 8 renders, 1 AUTO_PASS / 7 FOCUSED_REVIEW / 0 FAIL; 224 bound; 54/54 PASS |
| p082.3 request diff + 1103-2-INTRO + combined r3 bind + builder | `speech/request-diff/exit-p082d.txt`, `speech/regen-1103-2/pipeline-exit.txt`, `speech/regen-combined-r3/builder-run/exit` | 1 request changed (0 in 07-D / 07-D.1); @4 FOCUSED_REVIEW; 225 bound; 54/54 PASS |
