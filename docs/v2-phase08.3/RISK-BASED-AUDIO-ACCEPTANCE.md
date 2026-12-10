# Phase 08.3: risk-based audio acceptance (classification + sampling PROPOSAL)

Status: written by the review stream (developing agent). **Not independent. No agent listened to any audio.**
- The classification routes files; it is not a verdict on any recording.
- The sampling plan is a **PROPOSAL** for the owner **and** a qualified French reviewer. It is not approved, it is not
  applied, and it changes no file's state. The frames were frozen and the sample drawn now only so that listening can
  start immediately if the plan is approved.
- **A sample never proves that every recording is correct.** It bounds the defect rate of a group with a stated
  confidence. Files that were not drawn have never been listened to.
- Production stays disabled. Nothing was published, deployed or activated.

MEASURED = computed now from files and exports. PROJECTED = depends on future listening, decisions or regeneration.

## 1. Population (MEASURED, nothing dropped)

| Part | Items (lesson slot or bound version) | Distinct files (sha256) |
|---|---:|---:|
| Current versions referenced by the 318 lesson editions (`lessons-318.json`) | 4,710 | 4,431 |
| Bound 08.2 regenerated versions (`regen-combined-r3/bind/binding.json`) | 225 | 217 |
| **Population** | **4,935** | **4,648** |

- Every current reference matches the 08.1 re-decided results (`results.json`): same id, same sha256 (0 mismatches).
- Every population file was re-hashed from disk; all 4,648 match their declared sha256. Durations come from the WAV
  header or ffprobe (MP3); none is missing.
- A current version replaced by a bound regenerated version (225 items, 221 files) **stays in the population** with
  reason `C.superseded_by_regen`. It ships only if its replacement is refused and it is then listened as a fallback.
- **Out of population, listed, not dropped** (`out-of-population.json`, 21 rows):
  - 16 08.1 `candidate-07d1` renders that no edition references;
  - 4 regenerated COMPARE candidates for 2026-09-03 GS that are **not bound**, because that pilot lesson is
    byte-pinned and needs an owner-authorized new edition;
  - 1 slot (`MED2-JAN-V-MS-0118-1-RETRY`) whose regeneration failed on every attempt. Its current version is in the
    population as C (`C.regen_failed_all_attempts`).
- The 46 comparison candidates of the 2026-12-10 12:04 owner export are 08.2 **test renders**. None of them is in any
  production bind manifest, so they are not population files. The owner's decisions on them apply to those exact
  bytes only.

## 2. Categories and classifier

Code: `tools/audio-qa/teka_audio_qa/risk.py`, version `teka-risk-classifier/1.0.0 (p083, 2026-12-10)`.
- It is pure and deterministic and reads no audio.
- Tests: `tools/audio-qa/tests/test_risk_acceptance.py` (15 tests, all pass with
  `python3 -m unittest discover -s tests -t .` from `tools/audio-qa`).
- Every item gets **exactly one** category. Precedence is **D > C > B > A**, so the most constraining listening
  obligation wins.
- Every item also keeps its **full reason list**, including the lower categories' reasons. For example, a C name
  item still shows `B.name`.

| Cat. | Meaning | Signals (reason codes) | Listening |
|---|---|---|---|
| **D** | pedagogically critical sound | sound-registry category phoneme / letter_name / syllable / onomatopoeia / minimal_pair / vocabulary (`D.registry:*`); registry flags listening_required, needs_sound_asset, tts_phoneme_standin, tts_real_sound_standin (`D.flag:*`); 08.1 `soundSensitive`; findings imitation / soft_word / phoneme_slot; unreliable category letter_name; lingref onomatopoeia / oral syllable forms; LR-LETTER-NAME; **scored sound identification** = intro or prompt of a scored activity (listen_and_choose, sort_by_group, order_sequence) whose objective is LAN.PHON, LAN.LET or ART.SND | **always full**, by a qualified listener |
| **C** | regenerated, superseded, rejected, ambiguous or acoustically uncertain | bound regenerated version (`C.regenerated`, plus `C.regen_decision:FOCUSED_REVIEW`); superseded by a bound regeneration; regeneration failed on every attempt; owner refuser / a_regenerer / a_corriger **on these exact bytes**; QA AUTO_FAIL; any critical finding; « plus » verifier FAIL or UNCERTAIN, owner question, or [plyz] / liaison context; « plus » routed but never verified; phone gap on a form to validate (names) | **always full** (or replaced) |
| **B** | context-sensitive pronunciation | unreliable category number / liaison obligatory / normative / forbidden; « plus » with every occurrence acoustically PASS (no liaison, no owner question); recurring proper names without a phone gap (LR-PROPER-NAME); phone mismatch at a liaison junction; other lingref-sensitive words (LR-NUM-*, LR-LIAISON-*, h initial, homographs, elision, foreign phone, silent final…) | group sampling (proposal) |
| **A** | ordinary narration | none of the above. Sub-reasons: AUTO_PASS / no finding, recogniser doubts only (phone / word / glide, review severity), prosody / signal only (pause, rate, click, loudness) | group sampling (proposal) |

Design notes:
- An **accepted** owner decision does not lower a category. It is kept as `info.owner:accepter`, and the bytes are
  then never asked again.
- An original that the owner **refused inside an A/B comparison** is classified C (`C.owner:refuser`) because those
  exact bytes were refused. This is a preference against that file, **not necessarily a « plus » defect label**.
- A regenerated version never inherits any acceptance: it is a new file, and it is C (or D).
- The 08.1 human-severity word findings on names and onomatopoeia are transcription failures on those forms (Oka 143,
  Sara 109, tchic 62, ding 55…), not independent evidence of a defect. They are covered by `B.name` or
  `D.form:onomatopoeia`. A **phone gap** on such a form makes the item C.

### 2a. MEASURED counts per category

| Category | Items | Distinct files | of which current | of which bound regen |
|---|---:|---:|---:|---:|
| D pedagogically critical | 609 | 592 | 552 | 57 |
| C regenerated / rejected / uncertain | 482 | 469 | 314 | 168 |
| B context-sensitive | 2,346 | 2,224 | 2,346 | 0 |
| A ordinary narration | 1,498 | 1,363 | 1,498 | 0 |
| **total** | **4,935** | **4,648** | 4,710 | 225 |

No sha256 falls in two categories (`sha256InSeveralCategories = 0`).

Groups:
- D-FULL 609;
- C-FULL 482;
- B-NUM 869;
- B-LIA-OBL 665;
- B-LIA-MIS 288;
- B-LIA-FORB 255;
- B-NAME 182;
- B-PLUS 83;
- B-SENS 4;
- A-CLEAN 798;
- A-RECOG 454;
- A-SIGNAL 246.

Reasons inside C (any reason, items), from `counts.json → anyReasonByCategory.C`:

| Reason | Items |
|---|---:|
| regenerated | 168 |
| superseded by a bound regeneration | 159 |
| name phone gap | 108 |
| « plus » FAIL | 82 |
| « plus » UNCERTAIN | 41 |
| AUTO_FAIL | 39 |
| owner refused | 31 |
| critical word substitution | 25 |
| owner « à regénérer » | 20 |
| « plus » liaison context | 11 |
| critical « many phone gaps » | 10 |
| « plus » owner question | 5 |
| regeneration failed on every attempt | 1 |

Owner decisions on exact bytes in the population (items): A accepted 2, B accepted 15, C accepted 7,
C à regénérer 20, C refused 31.

### 2b. MEASURED counts per grade and month (items; current + bound regen)

| Month | Grade | A | B | C | D | total |
|---|---|---:|---:|---:|---:|---:|
| september | PS | 121 | 171 | 17 | 13 | 322 |
| september | MS | 120 | 177 | 33 | 2 | 332 |
| september | GS | 104 | 181 | 52 | 0 | 337 |
| october | PS | 159 | 131 | 32 | 19 | 341 |
| october | MS | 77 | 191 | 26 | 43 | 337 |
| october | GS | 79 | 156 | 30 | 77 | 342 |
| november | PS | 141 | 97 | 15 | 65 | 318 |
| november | MS | 85 | 172 | 37 | 45 | 339 |
| november | GS | 72 | 163 | 38 | 72 | 345 |
| december | PS | 142 | 116 | 20 | 46 | 324 |
| december | MS | 87 | 172 | 54 | 39 | 352 |
| december | GS | 68 | 178 | 52 | 57 | 355 |
| january | PS | 107 | 130 | 9 | 38 | 284 |
| january | MS | 63 | 157 | 38 | 49 | 307 |
| january | GS | 73 | 154 | 29 | 44 | 300 |

Totals:
- PS: A 670, B 645, C 93, D 181.
- MS: A 432, B 869, C 188, D 178.
- GS: A 396, B 832, C 201, D 250.

September has few D items because its lessons carry few sound-identification objectives (vocabulary prompts,
syllable clapping and a few onomatopoeia only).

Comparison with 08.2:
- The 08.2 denominator was the 3,839 HRR items of 08.1.
- Here **every** population file is classified, including the 839 AUTO_PASS (an AUTO_PASS is never an acceptance) and
  the 225 regenerated versions. The two counts are therefore not directly comparable.

## 3. Sampling protocol for A and B (PROPOSAL, not approved)

### 3a. Preconditions (all required before any sample can count)
1. The technical checks have run on the exact files: 08.1 QA, the 08.2 « plus » verifier, and request verification
   where the speech adapter provides it.
2. The calibration results are accepted. The listener is calibrated on the reference sets of the speech stream:
   [plyː], names, and the COMPARE pairs.
3. The owner **and** a qualified French reviewer approve, in writing:
   - the groups;
   - p0, alpha and c;
   - the seed procedure;
   - the « accepted by sampling » state and its wording;
   - the escalation rule.
4. The listener's identity, role and device are recorded in every export (the page enforces fields, not identity).

### 3b. Homogeneous groups
- The groups are defined from actual routing reasons (§2). Each has one dominant rule family and one failure mode.
- **Voice config**: every population file is the same siwis checkpoint
  (`piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`), with lengthScale per grade (PS 1.28, MS 1.15, GS 1.10).
- **Synthesis batches**: P04/September, Oct, Nov v1–v5, Dec r3/r4, Jan v1/v2.
- Grade and batch are **not** split into separate groups: that would multiply the samples by about 2.3, from 459 to
  1,073 at stage 1.
- Instead, the draw is a simple random sample over the whole group. Its realised coverage is reported (§3e).
- Pooling across grade and batch is an **assumption** argued from the mechanism, not proven. If a defect turns out to
  be grade- or batch-specific, the escalation rule handles it.

| Group | Rule family |
|---|---|
| B-PLUS | « plus » with every occurrence acoustic PASS |
| B-NUM | numbers / ordinals |
| B-LIA-OBL | obligatory / normative liaison |
| B-LIA-FORB | forbidden liaison |
| B-LIA-MIS | phone mismatch at a liaison junction |
| B-NAME | recurring names, no phone gap |
| B-SENS | other lingref-sensitive words |
| A-RECOG | recogniser doubts only |
| A-SIGNAL | prosody / signal only |
| A-CLEAN | AUTO_PASS / no finding |

An item belongs to the first group whose reason it carries, in that order. A file (sha256) shared by several slots
is assigned once.

### 3c. Frames
For each group, the frame is the distinct sha256 of items that meet all of these conditions:
- category A/B;
- not superseded;
- not decided by the owner.

Owner-decided bytes are listed apart, as `ownerDecidedExcluded`. They are **never counted as draws**, because they were
chosen for being flagged, not at random. No file is excluded for being difficult.

Two frame sets:
- `sept-jan`: 3,570 files, k = 10 groups;
- `pilot-0901-0911`: 335 files, k = 8 groups. This is the initial-pilot window, lessons dated 2026-09-01 … 2026-09-11.

### 3d. Statistics (`tools/audio-qa/teka_audio_qa/acceptance.py`, unit-tested on known values)

Zero-acceptance (c = 0) plan, per group, **exact hypergeometric** for the finite group:
- A group "exceeds p0" when it holds D0 = ⌊p0·N⌋ + 1 or more defective files.
- n is the smallest sample with P(X ≤ 0 | N, D0, n) ≤ alpha.

Proposal: p0 = 5 %, alpha = 5 %.

Reference values (binomial, infinite N), all unit-tested:

| Plan | n |
|---|---:|
| p0 = 5 %, alpha = 5 % ("rule of 59") | 59 |
| p0 = 3 %, alpha = 5 % | 99 |
| p0 = 1 %, alpha = 5 % | 299 |
| c = 1 alternative (p0 = 5 %, alpha = 5 %) | 93 |
| c = 2 alternative (p0 = 5 %, alpha = 5 %) | 124 |

Unit-tested bounds:
- Clopper–Pearson 0/10 → 25.89 %; 2/20 two-sided upper 31.70 %; 1/100 one-sided → 4.66 %.
- Hypergeometric N = 100: n = 39, and 0/39 → D ≤ 5.
- Šidák(0.05, 10) = 0.0051162.

Per-group confidence versus simultaneous confidence:
- **Stage 1 (per group).** Each group's statement "defect rate ≤ 5 %" holds at 95 % *for that group*. Over 10 groups,
  the chance that **at least one** group is wrongly accepted can reach 1 − 0.95¹⁰ ≈ **40 %**. Stage 1 alone does
  **not** give 95 % confidence that all groups are fine at once.
- **Stage 2 (simultaneous).** The Šidák per-group risk is 1 − 0.95^(1/k) (k = 10 → 0.51 %). With it, all 10 groups'
  statements hold **together** at ≥ 95 % (independent draws; Bonferroni 0.5 % gives 748 instead of 745).
- Stage 2 extends stage 1. Both come from the same random ordering: a prefix of a uniformly random order is a simple
  random sample.

**Sept–Jan frame set** (MEASURED sizes; bounds valid only if the listened sample has 0 defects):

| Group | N | D0 | Stage 1 n | 0 found → defects ≤ (hypergeom., 95 % per group) | CP upper (∞ pop.) | Stage 2 n | 0 found → defects ≤ (Šidák, 95 % simultaneous) |
|---|---:|---:|---:|---|---:|---:|---|
| A-CLEAN | 684 | 35 | 55 | 34 (5.0 %) | 5.3 % | 94 | 34 (5.0 %) |
| A-RECOG | 443 | 23 | 53 | 22 (5.0 %) | 5.5 % | 89 | 22 (5.0 %) |
| A-SIGNAL | 234 | 12 | 51 | 11 (4.7 %) | 5.7 % | 82 | 11 (4.7 %) |
| B-LIA-FORB | 252 | 13 | 51 | 12 (4.8 %) | 5.7 % | 83 | 12 (4.8 %) |
| B-LIA-MIS | 188 | 10 | 48 | 9 (4.8 %) | 6.0 % | 76 | 9 (4.8 %) |
| B-LIA-OBL | 659 | 33 | 56 | 32 (4.9 %) | 5.2 % | 95 | 32 (4.9 %) |
| B-NAME | 180 | 10 | 46 | 9 (5.0 %) | 6.3 % | 72 | 9 (5.0 %) |
| B-NUM | 852 | 43 | 56 | 42 (4.9 %) | 5.2 % | 96 | 42 (4.9 %) |
| B-PLUS | 74 | 4 | 39 | 3 (4.1 %) | 7.4 % | 54 | 3 (4.1 %) |
| B-SENS | 4 | 1 | 4 (census) | 0 | — | 4 | 0 |
| **total** | **3,570** | | **459** | | | **745** | |

Even when every sample is clean, up to about 5 % of each group (for example up to 42 of the 852 number files) may still
be defective and unheard. That is what « accepted by sampling » means.

**Pilot frame set** (groups restricted to 2026-09-01 … 11). The groups are small, so the plans approach a census.

| Group | N | Stage 1 n | 0 found → defects ≤ | Stage 2 n |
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

### 3e. Freeze and draw (done now; marked « proposal, not approved »)

Freeze:
- Population: `population.jsonl` sha256 `b4cb7c7a…8d6e`.
- Frames: `frames.json` sha256 `211cf4e9ea091d21e37e75d2da1cafa167219a0a26325a6830727527da1ae929`.
- Seed: **derived, not chosen**, as sha256("teka-p083-acceptance/1|" + framesSha256) =
  `94b6f03b3e5ac06003d46dcbb375542f41cacddb3b17cf9bb7981c3c03874a27`.

Order of operations:
- The freeze record, `docs/v2-phase08.3/sampling/freeze.json`, was **committed (2309bf5) before the draw**.
- The draw script refuses to run unless that record is committed unchanged in HEAD and the frames still hash the same.

Draw:
- Each frame is ordered by sha256(seed|frameSet|group|sha256).
- Stage 1 = the first n1 files; stage 2 = the first n2.
- Output: `sample-manifest.json`, sha256 `f98c6011…6702`.

Realised stage-1 coverage, Sept–Jan (files):

| Grade | Sep | Oct | Nov | Dec | Jan |
|---|---:|---:|---:|---:|---:|
| PS | 34 | 31 | 21 | 33 | 14 |
| MS | 40 | 41 | 30 | 39 | 24 |
| GS | 31 | 23 | 33 | 31 | 34 |

Every grade × month cell is covered. No stratification was forced.

### 3f. Rules while listening
- Every sampled file is listened to **in full** by a qualified francophone. The flagged-passage buttons help; they do not
  replace the full play.
- Every decision is exported with listener, role and device.
- Failures and « unsure » outcomes are **kept**. An « unsure » counts as a defect for acceptance until it is resolved by a
  second qualified listener.
- No draw is skipped or replaced. A file that cannot be played is a failure of the plan, not a reason to draw another one.
- **c = 0**: any defect in a group's sample stops the acceptance of that group.
- **Escalation.** A defect is *systematic* when its cause is a rule, lexicon entry, request form, voice or adapter
  behaviour that can recur. A systematic defect sends to full listening and/or regeneration:
  - the **whole affected group**;
  - **every other group whose files share that cause**: for example a liaison rule shared by B-LIA-OBL and B-NUM, or
    a grade lengthScale effect.

  Then the rule is fixed, the affected files are regenerated as new versions, and a **fresh frame is frozen** with a new
  derived seed. An isolated defect (one file, no shared cause) is regenerated, but the group still fails its c = 0 plan:
  it is listened in full, or re-sampled after a re-freeze.
- Any change of voice, lexicon, rules, policy, adapter or file bytes **voids** earlier frames and acceptances.
- Files accepted by sampling keep `humanReview = "not reviewed"`. Their state is « accepted by sampling (owner + reviewer
  decision, plan id, sample sha list) ». That is **never** an individual approval and **never** `productionApproved`.

## 4. Deliverables and evidence

| What | Path |
|---|---|
| classifier + statistics + tests | `tools/audio-qa/teka_audio_qa/{risk,acceptance}.py`, `tools/audio-qa/tests/test_risk_acceptance.py` |
| population builder | `tools/audio-qa/scripts/risk_population.py` |
| freeze / draw | `tools/audio-qa/scripts/acceptance_sample.py`, record `docs/v2-phase08.3/sampling/freeze.json` |
| workload | `tools/audio-qa/scripts/listening_workload.py` |
| population evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/population/` (population.jsonl, counts.json, out-of-population.json, inputs.json with input sha256, SHA256SUMS) |
| sampling evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/sampling/` (frames.json, sample-manifest.json, SHA256SUMS) |
| workload evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/workload/workload.json` |

Inputs (sha256 recorded in `counts.json → inputsSha256`):
- `phase08/readiness/lessons-318.json`;
- `phase082/verifier/batch-redecide/results.json`;
- `phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl`;
- `phase082/speech/regen-combined-r3/bind/binding.json` and the five regen decision files;
- `docs/v2-phase08.2/audio/decisions-ledger.json` (07-A … 08);
- the 2026-12-10 12:04 owner export.

## 5. Not verified / limits
- No agent listened. Every category comes from automatic results and metadata.
- **Defect rates per group are unknown.** In the 08 export, 27 of 55 owner-decided files were accepted, but those files
  were chosen because they were flagged, so this is not a group rate. If real rates are high, c = 0 samples fail and
  escalation leads back to full listening (scenario 2a of the owner plan, ≈ 62 h at 51 s).
- The regenerated versions carry only their QA status and « plus » verdicts in the regen records, not a full finding
  list. They are C (or D) regardless.
- Pooling across grade and batch inside a group is an assumption.
- The D rule « intro/prompt of scored LAN.PHON / LAN.LET / ART.SND activities » is a judgement made by the developing
  agent. An educator should confirm the D definition.
- The vowel length, prosody and naturalness of narration are not certified by any automatic check.
- No fresh-context reviewer has checked the classifier or the statistics module. They are critical for a verdict, so
  that review is required before the plan is used.
