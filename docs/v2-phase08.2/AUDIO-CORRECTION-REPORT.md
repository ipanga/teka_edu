# Audio correction report, Phase 08.2 (speech stream)

Status: DRAFT, self-review only. No regeneration has been run. Selective regeneration is **gated** until the verifier
stream's calibration shows that « plus » control works (coordinator decision). Nothing was published, deployed or
approved.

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

## 4. Selective correction plan (dry run; no audio)

- **Plan.** `tools/audio-prep/teka_audio/selective.py plan` →
  `…/speech/selective/selective-plan.json` (schema `teka-v2-selective-plan/1`).
- **Affected item.** An item is affected when the stored recording's request differs from p082.1 on a word governed
  by a corrected rule, or when the owner asked to regenerate it.

| | Count |
|---|---:|
| Items scanned | 4,726 |
| Affected, to regenerate | **214** (P0 « plus » 111, P1 other 103) |
| … owner « à régénérer » | 21 |
| … in the 07-D set | 7: « plus » defects of the 2 Dec 07-D lessons, listed in the inventory |
| … in the 07-D.1 candidates | 0 |
| Request groups (identical synthesis requests rendered once) | 206 |
| Already covered by a p08.1 correction candidate (verify that candidate first; not re-rendered) | 34 |
| Owner questions (accepted files, request ≠ policy) | 5 |
| Need a human recording slot (not synthesizable) | 5 |
| Lessons affected | 81 |

**Cross-check.** The 113 items with an incorrect « plus » request = 108 P0 items to regenerate + 5 owner questions.
There is no gap.

**Render (`selective.py render`, GATED, not run).**
- Output goes to a new append-only store.
- A file whose sha256 already exists in a historical store is refused (`assert_new_file`).
- One new version is allocated per attempt from `VersionRegistry`, above every version ever seen.
- Attempt 2 is a documented variation (seed +101, length ×1.06), used only after an evaluator FAIL.
- Progress is resumable through `checkpoint.jsonl`.

**Not run.**
- The builder dry run (`built_unapproved`, disposable store) needs the regenerated audio, so it waits for the gate.
- The existing `docs/v2-phase08/audioqa/tools/dryrun-builder.sh` writes a local ref inside the p08-audioqa worktree.
  It must be re-pointed at this worktree before use.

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
- **Not applied** to any lesson audio. If the owner adopts a preset after listening, it applies only to regenerated
  items, with the preset id and version in provenance. Results: see §8.

## 7. What is not verified

- No listening was done by this stream.
- A requested phoneme is not a realized phoneme. Acoustic states belong to the verifier, then human French listening,
  then the owner.
- The challenge labels are requested labels. 22 are flagged uncertain (all forced phrase-final [ply], plus DSP
  disagreements). The DSP measure also counts a following fricative, so some flags are conservative false alarms.
- The Académie française was not reached for « plus ». The OQLF and TLFi pages were fetched on 2026-12-10.
- Self-checks and tests here are not independent reviews.
- Not run: regeneration, the builder dry run, the evaluation of other voices (narrator unchanged).

## 8. Runs

| Run | Evidence | Result |
|---|---|---|
| plus inventory | `…/speech/plus-inventory/exit.txt` | exit 0 |
| challenge set (run 3) | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/challenge/exit.txt` | exit 0; 54 texts (40 dev / 14 held-out), 198 renders, 0 problems |
| request dumps | `…/speech/request-diff/` | 4,726 / 4,726, 0 errors |
| selective plan | `…/speech/selective/plan.log` | see §4 |
| prosody samples, container tests | `…/speech/batch2-exit.txt` | see the final handback |
