# Phase 08.3: risk-based audio acceptance (classification + sampling PROPOSAL)

Status: written by the review stream (developing agent). **Not independent. No agent listened to any audio.**
Revision 2 (2026-12-10): applies independent review #2 (`phase083/review-independent-2/FINDINGS.md`: MAJOR-1,
MINOR-1…5, NOTES 1, 2, 3, 5) and integrates the speech-stream outputs (adoption, routing fixes, ledger /5).
- The classification routes files; it is not a verdict on any recording.
- The sampling plan is a **PROPOSAL** for the owner **and** a qualified French reviewer. It is not approved, it is not
  applied, and it changes no file's state.
- **No definitive sample exists.** The frames are frozen; the definitive draw needs a phrase that the owner types when
  approving the plan (§3e). The listening page currently uses a **PREVIEW draw** (public phrase
  « apercu-non-definitif »), labelled PREVIEW everywhere. A preview draw is **not the sample** and never counts.
- **A sample never proves that every recording is correct.** It bounds the defect count of a group with a stated
  confidence. Files that were not drawn have never been listened to.
- Production stays disabled. Nothing was published, deployed or activated.

MEASURED = computed now from files and exports. PROJECTED = depends on future listening, decisions or regeneration.

## 1. Population (MEASURED, nothing dropped)

| Part | Items (lesson slot or version) | Distinct files (sha256) |
|---|---:|---:|
| Current versions referenced by the 318 lesson editions (`lessons-318.json`) | 4,710 | 4,431 |
| Bound 08.2 regenerated versions (`regen-combined-r3/bind/binding.json`) | 225 | 217 |
| Adopted owner-accepted test renders (speech stream, `phase083/speech/adoption/adoption.json`) | 37 | 37 |
| **Population** | **4,972** | **4,685** |

- Every current reference matches the 08.1 re-decided results (`results.json`): same id, same sha256 (0 mismatches).
- Every population file was re-hashed from disk; all 4,685 match their declared sha256. Durations come from the WAV
  header or ffprobe (MP3); none is missing.
- **Adoption (speech stream).** 37 renders that the owner accepted in the 08.2 comparison were adopted byte-identical
  as new versions (C1…C5 all hold; never re-encoded; `productionApproved` stays false). They are in the population as
  kind `adopted`, category C, with the owner's « accepter » on those exact bytes: **they count as decided** and are
  never asked again. The version they replace (and any bound regenerated version of the same slot) stays in the
  population with `C.superseded_by_adopted`. One adoption (`MED2-PILOT-VOICE-GS-COMPARE-1-POS@3`) is in a byte-pinned
  pilot lesson: it is listed but **not bindable** without an owner-authorized new edition, so it does not replace the
  current version.
- **Routing fixes (speech stream).** `MED2-P04-VOICE-MS-0924-2-RETRY@2` and `MED2-P04-VOICE-PS-0915-3-HELP@3` go from
  AUTO_PASS to FOCUSED_REVIEW (`routing-fixes.json`); both are C regardless.
- **Owner decisions**: ledger `/5` of the speech worktree (07-A … 08, and the 08.2 comparison import) plus the
  2026-12-10 12:04 export.
- A superseded version **stays in the population**. It ships only if its replacement is refused and it is then
  listened as a fallback.
- **Out of population, listed, not dropped** (`out-of-population.json`, 21 rows): 16 08.1 `candidate-07d1` renders
  that no edition references; 4 regenerated COMPARE candidates of 2026-09-03 GS that are not bound (byte-pinned
  lesson); 1 slot (`MED2-JAN-V-MS-0118-1-RETRY`) whose regeneration failed on every attempt (its current version is
  in the population as C). The new speech-stream test renders (COMPARE candidates, [plyː] samples, name references)
  are not population files; they are listened on the reference pages and decided on their exact bytes.

## 2. Categories and classifier

Code: `tools/audio-qa/teka_audio_qa/risk.py`, version `teka-risk-classifier/1.2.0 (p083, 2026-12-10)`.
- Pure and deterministic; reads no audio.
- Tests: `tools/audio-qa/tests/test_risk_acceptance.py` (28 tests; all pass). **Exact command** (system Python 3.9;
  run from `tools/audio-qa`):

  ```
  cd tools/audio-qa && python3 -m unittest tests.test_risk_acceptance
  ```

  Do not use `discover` with the system Python: it also imports `test_plusverify`, which needs numpy (NOTE 5).
- Every item gets **exactly one** category. Precedence is **D > C > B > A**. Every item keeps its full reason list.
- **One category per file (1.2.0).** The same bytes can serve several slots (a generic « Bravo ! » used in an
  articulation activity and in ordinary activities). Every slot of a file takes the highest category among its slots
  (reason `<cat>.same_bytes_as:<key>`): 158 items, 4 files. Without this, those 4 files were in D-FULL and in an A/B
  frame at the same time (found on the 1.1.0 rebuild; fixed before any definitive draw).

| Cat. | Meaning | Signals (reason codes) | Listening |
|---|---|---|---|
| **D** | pedagogically critical sound | sound-registry category phoneme / letter_name / syllable / onomatopoeia / minimal_pair / vocabulary; registry flags listening_required, needs_sound_asset, tts_phoneme_standin, tts_real_sound_standin; 08.1 `soundSensitive`; findings imitation / soft_word / phoneme_slot; letter_name; lingref onomatopoeia / oral syllables; LR-LETTER-NAME; **every role** (intro, prompt, help, retry, positive) of a scored activity (listen_and_choose, sort_by_group, order_sequence) whose objective is LAN.PHON, LAN.LET or ART.SND (`D.scored_sound_id:*`, 1.1.0, MAJOR-1); **every LAN.ARTIC clip** (`D.articulation:*`, 1.1.0, MAJOR-1) | **always full**, by a qualified listener |
| **C** | regenerated, superseded, adopted, rejected, ambiguous or uncertain | bound regenerated version; superseded by a regeneration or an adoption; adopted owner-accepted render; regeneration failed on every attempt; owner refuser / a_regenerer / a_corriger on these exact bytes; QA AUTO_FAIL; any critical finding; « plus » FAIL / UNCERTAIN / owner question / liaison context / never verified; **conflicting « plus » evidence**: an LR-PLUS phone_added or phone_substituted finding while the verifier says PASS (`C.plus:conflicting_evidence`, 1.1.0, MINOR-1); phone gap on a name form | **always full** (or replaced) |
| **B** | context-sensitive pronunciation | number; liaison obligatory / normative / forbidden; « plus » all PASS without conflict; recurring names without phone gap; phone mismatch at a liaison junction; other lingref-sensitive words | group sampling (proposal) |
| **A** | ordinary narration | none of the above: AUTO_PASS / no finding; recogniser doubts only; prosody / signal only | group sampling (proposal) |

Design notes:
- An **accepted** owner decision does not lower a category (`info.owner:accepter`); those bytes are never asked again.
- An original that the owner refused inside an A/B comparison is C (`C.owner:refuser`): a preference against that
  file, not necessarily a « plus » defect label.
- A regenerated version never inherits any acceptance.
- The review #2 cited examples are unit-tested against the rebuilt population: `MED2-OCT-V-GS-1022-1-RETRY@1`,
  `1022-2-HELP/POS/RETRY@1`, `1016-1-PROMPT@1`, `1022-3-PROMPT@1`, `MED2-DEC-V-GS-1215-3-PROMPT@1` are D;
  `MED2-OCT-V-PS-1009-3-INTRO@1`, `MED2-JAN-V-GS-0112-1-PROMPT@1` and `MED2-P04-VOICE-GS-0910-A2-INTRO@1` are C with
  `C.plus:conflicting_evidence`.

### 2a. MEASURED counts per category (classifier 1.2.0)

| Category | Items | Distinct files | items: current | items: bound regen | items: adopted |
|---|---:|---:|---:|---:|---:|
| D pedagogically critical | 975 | 749 | 910 | 65 | 0 |
| C regenerated / adopted / rejected / uncertain | 513 | 500 | 316 | 160 | 37 |
| B context-sensitive | 2,198 | 2,177 | 2,198 | 0 | 0 |
| A ordinary narration | 1,286 | 1,259 | 1,286 | 0 | 0 |
| **total** | **4,972** | **4,685** | 4,710 | 225 | 37 |

`sha256InSeveralCategories = 0`. Change against v1 (1.0.0: D 609 / 592, C 482 / 469, B 2,346 / 2,224, A 1,498 / 1,363):
D +366 items (MAJOR-1 and shared bytes), C +31 (37 adopted, conflicting evidence, superseded by adoption).

Groups (items): D-FULL 975; C-FULL 513; B-NUM 849; B-LIA-OBL 653; B-LIA-FORB 245; B-LIA-MIS 187; B-NAME 181;
B-PLUS 79; B-SENS 4; A-CLEAN 658; A-RECOG 417; A-SIGNAL 211.

Reasons inside C (any reason, items; `counts.json → anyReasonByCategory.C`): regenerated 160; superseded by a
regeneration 129; name phone gap 108; « plus » FAIL 82; superseded by an adoption 66; « plus » UNCERTAIN 40;
AUTO_FAIL 39; adopted owner-accepted render 37; owner refused 31; critical word substitution 25; owner « à regénérer »
20; « plus » liaison context 10; critical many phone gaps 10; « plus » owner question 5; conflicting « plus » evidence 4;
regeneration failed on every attempt 1.

Owner decisions on exact bytes in the population (items): A accepted 2, B accepted 14, C accepted 45 (37 adopted),
C à regénérer 20, C refused 31.

### 2b. MEASURED counts per grade and month (items)

| Month | Grade | A | B | C | D | total |
|---|---|---:|---:|---:|---:|---:|
| september | PS | 121 | 171 | 19 | 13 | 324 |
| september | MS | 120 | 177 | 37 | 2 | 336 |
| september | GS | 104 | 180 | 60 | 0 | 344 |
| october | PS | 123 | 119 | 35 | 66 | 343 |
| october | MS | 72 | 184 | 28 | 55 | 339 |
| october | GS | 53 | 143 | 31 | 117 | 344 |
| november | PS | 120 | 85 | 17 | 98 | 320 |
| november | MS | 68 | 158 | 40 | 77 | 343 |
| november | GS | 55 | 152 | 42 | 101 | 350 |
| december | PS | 123 | 101 | 22 | 80 | 326 |
| december | MS | 75 | 158 | 55 | 66 | 354 |
| december | GS | 52 | 163 | 54 | 88 | 357 |
| january | PS | 90 | 116 | 10 | 69 | 285 |
| january | MS | 53 | 147 | 33 | 74 | 307 |
| january | GS | 57 | 144 | 30 | 69 | 300 |

Totals: PS A 577, B 592, C 103, D 326; MS A 388, B 824, C 193, D 274; GS A 321, B 782, C 217, D 375.
September has few D items because its lessons carry few sound-identification objectives.

## 3. Sampling protocol for A and B (PROPOSAL, not approved)

### 3a. Preconditions (all required before any sample can count)
1. The technical checks have run on the exact files (08.1 QA, the 08.2 « plus » verifier, request verification where
   the speech adapter provides it).
2. The listener is calibrated on the reference sets of the speech stream ([plyː], names, COMPARE pairs).
3. The owner **and** a qualified French reviewer approve, in writing: the groups; p0, alpha and c; the seed procedure;
   the « accepted by sampling » state and its wording; the escalation rule.
4. The owner types the **draw phrase** (§3e) at that approval. Only then is the definitive draw made.
5. Listener identity, role and device are recorded in every export (the page enforces fields, not identity).

### 3b. Groups (defined by first matching reason; not fully homogeneous)
- An item belongs to the **first** group whose reason it carries, in the order below. A file shared by several slots
  is assigned once. Groups are therefore **routing groups, not homogeneous failure modes** (MINOR-5): a file in
  B-NUM can also carry liaison and name reasons. Measured overlaps (items): **B-NUM** carries 240 liaison mismatches,
  145 obligatory and 132 forbidden liaisons, 96 name forms; **B-LIA-OBL** carries 164 liaison mismatches, 106
  forbidden liaisons and 86 name forms; B-LIA-FORB 74 mismatches and 20 names; B-LIA-MIS 30 names. This is why
  escalation (§3f) goes to **every group carrying the cause**, not only the group where the defect was heard.
- **Voice**: every population file is the same siwis checkpoint (`piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`),
  lengthScale per grade (PS 1.28, MS 1.15, GS 1.10). Versions recorded at freeze: §3e.
- Grade and batch are **not** split into separate groups (it would multiply stage-1 samples by about 2.3). Pooling
  across grade and batch is an **assumption**, argued from the mechanism, not proven.

| Order | Group | Rule family |
|---:|---|---|
| 1 | B-PLUS | « plus » with every occurrence acoustic PASS, no conflict |
| 2 | B-NUM | numbers / ordinals |
| 3 | B-LIA-OBL | obligatory / normative liaison |
| 4 | B-LIA-FORB | forbidden liaison |
| 5 | B-LIA-MIS | phone mismatch at a liaison junction |
| 6 | B-NAME | recurring names, no phone gap |
| 7 | B-SENS | other lingref-sensitive words |
| 8 | A-RECOG | recogniser doubts only |
| 9 | A-SIGNAL | prosody / signal only |
| 10 | A-CLEAN | AUTO_PASS / no finding |

### 3c. Frames
For each group, the frame is the distinct sha256 of items that are category A/B, not superseded and not decided by the
owner. Owner-decided bytes are listed apart (`ownerDecidedExcluded`) and never counted as draws. No file is excluded
for being difficult. Two frame sets: `sept-jan` 3,420 files, k = 10; `pilot-0901-0911` 335 files, k = 8 (lessons dated
2026-09-01 … 2026-09-11).

### 3d. Statistics (`tools/audio-qa/teka_audio_qa/acceptance.py`, unit-tested on known values)

Zero-acceptance (c = 0) plan per group, exact hypergeometric: the group "exceeds p0" when it holds D0 = ⌊p0·N⌋ + 1 or
more defective files; n is the smallest sample with P(X = 0 | N, D0, n) ≤ alpha. Proposal: p0 = 5 %, alpha = 5 %.
Reference values (all unit-tested): rule of 59; p0 3 % → 99; p0 1 % → 299; c = 1 → 93; c = 2 → 124; Clopper–Pearson
0/10 → 25.89 %; hypergeometric N = 100 → n = 39 (0/39 → D ≤ 5); Šidák(0.05, 10) = 0.0051162.

Per-group versus familywise confidence (NOTE 1):
- **Stage 1 (per group).** Each statement holds at 95 % for its own group. Over all groups at once, the chance that at
  least one group is wrongly accepted is, nominally, 1 − 0.95^k: **40.1 %** for Sept–Jan (k = 10) and **33.7 %** for
  the pilot (k = 8). With the exact achieved per-group risks (each a little below 5 %; census groups contribute 0)
  the familywise risk is at most **36.2 %** for Sept–Jan (B-SENS is a census) and **19.7 %** for the pilot (A-SIGNAL,
  B-LIA-MIS and B-NAME are censuses). **Stage 1 alone does not give 95 % confidence for all groups together.**
- **Stage 2 (simultaneous).** Šidák per-group risk 1 − 0.95^(1/k) (k = 10 → 0.51 %): all groups' statements hold
  together at ≥ 95 % (independent draws). Bonferroni (0.5 %) would need a few more files.
- Stage 2 extends stage 1: both are prefixes of the same random order.

**Sept–Jan frame set** (MEASURED sizes; bounds valid only if the listened sample has 0 defects):

| Group | N | D0 | Stage 1 n | 0 found → with 95 % confidence, at most … defective (per group) | CP upper (∞ pop.) | Stage 2 n | 0 found → at most … (95 % simultaneous) |
|---|---:|---:|---:|---|---:|---:|---|
| A-CLEAN | 646 | 33 | 55 | 32 (5.0 %) | 5.3 % | 94 | 32 |
| A-RECOG | 409 | 21 | 54 | 20 (4.9 %) | 5.4 % | 89 | 20 |
| A-SIGNAL | 202 | 11 | 47 | 10 (5.0 %) | 6.2 % | 76 | 10 |
| B-LIA-FORB | 244 | 13 | 49 | 12 (4.9 %) | 5.9 % | 80 | 12 |
| B-LIA-MIS | 181 | 10 | 46 | 9 (5.0 %) | 6.3 % | 73 | 9 |
| B-LIA-OBL | 647 | 33 | 55 | 32 (4.9 %) | 5.3 % | 94 | 32 |
| B-NAME | 179 | 9 | 50 | 8 (4.5 %) | 5.8 % | 78 | 8 |
| B-NUM | 837 | 42 | 57 | 41 (4.9 %) | 5.1 % | 97 | 41 |
| B-PLUS | 71 | 4 | 37 | 3 (4.2 %) | 7.8 % | 51 | 3 |
| B-SENS | 4 | 1 | 4 (census) | 0 | — | 4 | 0 |
| **total** | **3,420** | | **454** | | | **736** | |

Wording (MINOR-4): if the 57 drawn B-NUM files all pass, then **with 95 % confidence, at most 41 of the 837 B-NUM files
are defective**. It does not say that the defect rate is 5 %, nor that any undrawn file is correct; up to 41 defective
files may remain unheard. That is what « accepted by sampling » means.

**Pilot frame set** (groups restricted to 2026-09-01 … 11; small groups approach a census):

| Group | N | Stage 1 n | 0 found → with 95 % confidence at most | Stage 2 n |
|---|---:|---:|---|---:|
| A-CLEAN | 87 | 39 | 4 | 55 |
| A-RECOG | 43 | 27 | 2 | 35 |
| A-SIGNAL | 17 | 17 (census) | 0 | 17 |
| B-LIA-FORB | 20 | 16 | 1 | 18 |
| B-LIA-MIS | 14 | 14 (census) | 0 | 14 |
| B-LIA-OBL | 80 | 36 | 4 | 50 |
| B-NAME | 9 | 9 (census) | 0 | 9 |
| B-NUM | 65 | 34 | 3 | 46 |
| **total** | **335** | **192** | | **244** |

### 3e. Freeze (v2 rev 1) and draws

Freeze record `docs/v2-phase08.3/sampling/freeze-v2.json`, committed (4203d7c) **before any draw**:
- population `population.jsonl` sha256 `fe44f04818c8ef46d58eac52caf1eda508557c365f69ab7b9803b0c3d8d1db28`;
- frames `frames.json` sha256 `5c5b935c2bcb98ec1397bc501a29f7e46794b9606ca6fd944532ac40c89face3`;
- **versions** (NOTE 3): sha256 and version of `voice-profiles.json` (teka-v2-voice-profiles/1), `lexicon.json`
  (teka-lexicon/2026.12.10-p082.1), `pronunciation-rules.json` (teka-rules/2026.12.10-p082.3), `plus-policy.json`
  (teka-plus-policy/2026.12.10-p082.1), liaison scopes, pauses, prosody presets, real sounds, « plus » owner
  statements; git tree ids of the adapter (`tools/audio-prep/teka_audio`) and of the QA package; voice of every
  population file (4,664 + 46 slots, all `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`). Any change voids the frame.

Seed (MINOR-3): `sha256("teka-p083-acceptance/2|" + framesSha256 + "|" + ownerPhrase)`. The owner phrase is typed by
the owner when approving the plan, **after** the freeze, so nobody can know or choose the seed before then.
`acceptance_sample.py draw --mode definitive` refuses: without a phrase; with a phrase shorter than 8 characters; with
the preview phrase; if a definitive draw already exists (no re-roll); if the freeze record is not v2 or not committed
unchanged in HEAD; if the frames or `population.jsonl` changed since the freeze (populationSha256 check, NOTE 2).

**PREVIEW draw (not the sample).** `--mode preview` uses the public phrase « apercu-non-definitif » and writes
`sample-preview.json` (sha256 `fb5a2fe3…0b4e`, seed `00d06b34…4169`), marked `drawKind = "PREVIEW — NOT THE SAMPLE"`.
It exists only so that the page works now. The page, the workload and every export label it as a preview. Anyone can
recompute it, so it can never count for acceptance; the evaluator refuses to call a preview result a pass.

Realised stage-1 coverage of the preview draw, Sept–Jan (files): PS 46 / 43 / 35 / 28 / 20, MS 28 / 31 / 33 / 22 / 26,
GS 28 / 26 / 29 / 27 / 32 (Sep … Jan). Every cell is covered; nothing was forced.

Superseded (kept for the record, never to be used):
- **v1** `docs/v2-phase08.3/sampling/freeze.json` (commit 2309bf5): seed derivable from the frames alone (MINOR-3),
  no versions recorded (NOTE 3), classifier 1.0.0. Evidence moved to `phase083/review/v1-superseded/`.
- **v2 rev 0** (commit a7d7beb, frames `894459379acfd186…`): classifier 1.1.0 left 4 shared files in D-FULL and in A/B
  frames. Only a preview draw was made. Evidence in `phase083/review/superseded-v2-rev0/`.

### 3f. Rules while listening, evaluation and escalation
- Every sampled file is listened to **in full** by a qualified francophone; the passage buttons help, they do not
  replace the full play. Every decision is exported with listener, role and device.
- Decisions: accepter, refuser, à regénérer, **incertain** (key I, MINOR-2). For acceptance, a drawn file without a
  decision **or** with « incertain » counts as a defect.
- No draw is skipped or replaced. A file that cannot be played is a failure of the plan.
- **Evaluator** (MINOR-2): `tools/audio-qa/scripts/acceptance_evaluate.py` (logic in
  `tools/audio-qa/teka_audio_qa/sample_eval.py`, unit-tested):

  ```
  python3 tools/audio-qa/scripts/acceptance_evaluate.py \
    --manifest <EV>/phase083/review/sampling-v2/sample-definitive.json \
    --export <teka-ecoute-083-….json> [--export …] --frame-set sept-jan --stage 1 [--out result.json]
  ```

  It checks the frames and population hashes, evaluates **exactly the drawn files** of each group up to the requested
  stage (decisions on other files never count), applies c = 0, counts null and « incertain » as defects, and prints
  the escalations. A preview manifest gives at best « WOULD PASS (preview) ».
- **Escalation.** A group with a heard defect goes entirely to full listening / regeneration, **and so does every
  other group whose frame holds a file carrying a cause of that defect**. By default the causes are all the A./B.
  routing reasons of the defective file (conservative); a qualified reviewer may narrow them per file
  (`--cause <sha256>=B.liaison_obligatory`). An undecided drawn file blocks its own group but escalates nothing (no
  defect has been heard). Then the rule is fixed, files are regenerated as new versions, and a fresh frame is frozen
  with a new owner phrase.
- Any change of voice, lexicon, rules, policy, adapter or file bytes **voids** earlier frames and acceptances.
- Files accepted by sampling keep `humanReview = "not reviewed"`; their state is « accepted by sampling (owner +
  reviewer decision, plan id, sample sha list) », never an individual approval and never `productionApproved`.

## 4. Deliverables and evidence

| What | Path |
|---|---|
| classifier, statistics, evaluator, tests | `tools/audio-qa/teka_audio_qa/{risk,acceptance,sample_eval}.py`, `tools/audio-qa/tests/test_risk_acceptance.py` |
| population builder | `tools/audio-qa/scripts/risk_population.py` |
| freeze / draw | `tools/audio-qa/scripts/acceptance_sample.py`, record `docs/v2-phase08.3/sampling/freeze-v2.json` |
| evaluator | `tools/audio-qa/scripts/acceptance_evaluate.py` |
| workload | `tools/audio-qa/scripts/listening_workload.py` |
| population evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/population/` |
| frames + preview draw | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/sampling-v2/` (frames.json, sample-preview.json, SHA256SUMS) |
| workload evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/workload/workload.json` |

Inputs (sha256 in `counts.json → inputsSha256`): `lessons-318.json`; 08.2 `results.json`; `plus-batch-decisions.jsonl`;
`binding.json` and the five regen decision files; ledger `/5`
(`/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/docs/v2-phase08.3/audio/decisions-ledger.json`);
`phase083/speech/adoption/adoption.json`; `phase083/speech/routing-fixes/routing-fixes.json`; the 2026-12-10 12:04
owner export.

## 5. Not verified / limits
- No agent listened. Every category comes from automatic results and metadata.
- **Defect rates per group are unknown.** If real rates are high, c = 0 samples fail and escalation leads back to full
  listening (≈ 62 h at 51 s for Sept–Jan).
- Regenerated versions carry only their QA status and « plus » verdicts, not a full finding list; they are C or D.
- Pooling across grade and batch inside a group is an assumption; groups are first-match routing groups.
- The D definition (every role of scored LAN.PHON / LAN.LET / ART.SND activities, every LAN.ARTIC clip) follows
  review #2; an educator should still confirm it.
- Vowel length, prosody and naturalness are not certified by any automatic check.
- The classifier 1.1.0 / 1.2.0 changes, the evaluator and the freeze v2 have not yet been checked by a fresh-context
  reviewer. That review is required before the plan is used.
