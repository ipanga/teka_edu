# Phase 08 AUDIO-QA: calibration (2026-12-09)

This document reports automated-check calibration only. AUTO_PASS is never human approval. Human, educator, rights and
production-eligibility statuses stay separate and open.

## Material (evidence root `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/calibration`)

| Set | Source | Calibration | Held-out |
|---|---|---|---|
| human_accepted narration | owner listening exports (07-B … 07-D.1) | 18 | 20 |
| human_rejected narration | owner listening exports | 3 | 4 |
| positive_clean | current pipeline, 180 stratified texts PS/MS/GS (`make_calibration_spec.py`, seed 20261209) | 90 | 89 |
| negative_controlled | the same texts rendered through the real Piper pipeline with one injected defect (`render_controlled.py`) | 178 | 171 |
| negative_old_rule | all pronunciation rules disabled; re-labelled per rule: `variant_old_rule` (legitimate variant, excluded from metrics) vs error | 5 (+18 variant) | 6 (+18 variant) |
| phoneme / real_sound | separate human track (§8), not counted in the metrics | 13 | 5 |

- **Split.** The split was fixed **before any tuning**. Controlled material was split by text group (seed 20261210, 90/90 texts). Human exports were split by item (seed 20261210).
- **Labelling exclusions.** Five clean renders whose synthesis *request* lingref judges wrong (`request_ok=false`) were re-labelled `clean_request_conflict` and are not counted as positives.

SHA-256 prefixes of the split inputs:
- `controlled/split.json`: b036616fafba6ba4
- `human/split.json`: 6cf682d8998eda93
- `controlled/labels.jsonl`: 59fb7e296e32c4ec
- `human/labels.jsonl`: 8e400ad86e3f13bf
- `work/items.jsonl`: 2dcedd53b030e8fb
- final `tools/audio-qa/config/thresholds.json`: 2fd9cb6fd1fa3123 before the separate-track change below

## Procedure
1. **Raw model evidence**, computed once and cached by (audio sha, model revisions, pipeline version):
   - whisper large-v3-turbo-q5_0 words;
   - WavLM phone recognition, with the CTC emissions stored as `.npy`.
2. **Ranges derived from the 18 human-accepted calibration narrations** (`calibrate.py derive --write`):
   - LUFS −21.9…−17.7 (fail at ±4 LU);
   - true peak review −1.5 / fail −0.3 dBTP;
   - minimum tail 155 ms and minimum lead 75 ms;
   - internal gaps review >825 ms, fail >1210 ms;
   - rate in ms per expected phone: PS 84–201, MS 71–117, GS 68–136.
   - Recogniser confusions are substitutions seen at least 3× on accepted or clean files: e→ɛ, u→o, œ̃→ɑ̃, ɛ̃→a.
3. **Decision parameters tuned by grid search on the calibration split only.** Criterion: maximise recall (overall and on pronunciation kinds) first, then minimise the share of good files flagged. Chosen values:
   - unconfirmed word differences → review;
   - one non-trivial phone word → review;
   - two phones needed to confirm a critical word error;
   - more than 3 clicks in silence → review;
   - 4 or more mispronounced words → AUTO_FAIL;
   - forced-alignment presence score ≥ 0.5 means the phone is present.
4. **Held-out evaluated once** with the frozen configuration: `calibration/heldout-eval.txt` and `heldout-metrics.json`.
5. **Separate-track change after the evaluation (disclosed).** The phoneme and real-sound track was reduced to the brief's "integrity + loudness only". Before the change, narration edge and pause ranges were AUTO_FAILing accepted real sounds. This changes no narration metric.

## Results (narration; a "flag" means any status other than AUTO_PASS)

| Metric | Calibration | Held-out |
|---|---|---|
| Recall (defective files flagged) | 0.957 | **0.895** |
| False acceptance (defective → AUTO_PASS) | 0.043 | **0.105** |
| Precision of flags | 0.693 | 0.659 |
| False rejection (good → AUTO_FAIL) | 0.019 | 0.058 |
| Good files sent to a human | 0.598 | 0.625 |
| Files to human review (all) | 0.561 | 0.513 |
| AUTO_FAIL precision | 0.951 | 0.932 |

Per injected defect kind, as calibration flagged / n (auto-fail) → held-out flagged / n (auto-fail):

| Kind | Calibration | Held-out | Reliability |
|---|---|---|---|
| truncate | 18/18 (18) | 10/10 (10) | reliable, auto-fail |
| clip | 12/12 (12) | 15/15 (15) | reliable, auto-fail |
| drop_word | 14/14 (14) | 14/14 (13) | reliable, auto-fail |
| repeat_word | 15/15 (14) | 13/13 (13) | reliable, auto-fail |
| silence_gap | 12/12 (7) | 15/15 (14) | reliable |
| nasal_to_oral | 13/13 (2) | 13/13 (2) | detected, mostly routed to review |
| sub_consonant | 18/18 (2) | 9/9 (2) | detected, mostly routed to review |
| drop_consonant | 12/13 (1) | 14/14 (3) | detected, mostly routed to review |
| drop_final_consonant | 18/18 (1) | 9/10 (1) | detected, mostly routed to review (« plus » [ply]/[plys] missed once) |
| add_liaison | 10/11 (3) | 11/12 (2) | mostly detected; 1 miss per split |
| drop_pause | 14/15 (1) | 10/11 (1) | mostly detected |
| old-rule errors | 3/5 | 4/6 | **not reliable** (imperative-clitic hyphen pause, subtle) |
| rate_fast ×0.68–0.87 | 7/9 | **12/18** | **not reliable** |
| rate_slow ×1.6–2.0 | 9/10 | **10/17** | **not reliable** |
| human_rejected (owner) | 3/3 | 3/4 | the held-out miss is B-NEG-07b « le "s" n'est pas muet » (vowel and prosody nuance) |

- **Timing.** Calibration raw pass: 638 files in 417 s wall time on the M2 Pro, peak RSS 834 MB; mean 0.46 s analysis plus 0.20 s ASR per file.
- **Decisions.** Recomputed from stored evidence in seconds, with no model loaded.

## What goes to humans and what is not reliable
- **Always HUMAN_REVIEW_REQUIRED, never auto-failed:**
  - lingref human-review forms (names Oka/Sara/Nino/Malia…, onomatopoeia, spelled syllables) — finding `human_form`;
  - imitations;
  - sustained-sound and phoneme slots;
  - every isolated phoneme and real sound (separate track: integrity and loudness indications only).
- **Not reliable automatically; a human must listen:**
  - speech rate within about ±35 %;
  - imperative-clitic micro-pauses;
  - vowel length, prosody, intonation and naturalness;
  - the « plus » [ply]/[plys] contrast when the recogniser hears [ply] (the owner's B-NEG case was not detectable at phone level);
  - liaison presence on a single phone;
  - e/ɛ, o/ɔ, ø/œ and ɛ̃/œ̃ (by design these are equivalences, not errors).
- **Main cost.** About 60 % of good files are still flagged for review (recogniser noise on short words and names). The configuration chooses extra reviews over missed defects, as the brief requires.
- **No independent check.** This calibration is a self-evaluation by the developing agent, not an independent review. Synthetic negatives are imperfect proxies for real defects.

## Changes after the held-out evaluation (disclosed; re-measured, not re-tuned)
- An extra word is now confirmed only by INSERTED phones, and is routed to a human when the text holds a lingref
  human-review form or a spelled sound (coordinator rule: human forms are never auto-failed). Calibration
  metrics unchanged; held-out false rejection 0.058 → 0.048, recall unchanged (0.895).
