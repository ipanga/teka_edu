# Phase 08.2: manual-listening reduction (honest estimate + sampling-acceptance PROPOSAL)

Status: analysis by the developing agent; **not independent; no agent listened**. Nothing here waives a human review.
- The denominator stays the 3,839 HUMAN_REVIEW_REQUIRED (HRR) items of Phase 08.1 (3,676 unique sha256).
- Production stays disabled.
- Any sampling acceptance is a **proposal for the owner**. It is not applied, and no file's state is changed by it.

Data:
- `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/verifier/hrr-breakdown.json`, from the re-decided 08.1
  results `…/verifier/batch-redecide/results.json` (counts unchanged by the review fixes: 839 / 3,839 / 48).
- Owner timing: the 2026-12-10 export (sha a62edbfb…).

MEASURED means computed now from files and exports. PROJECTED means an estimate that depends on future decisions or
tools.

## 1. The 3,839 HRR items by routing reason

Routing reasons are taken from the findings with severity review / human / critical.
- Sensitive sound covers `soundSensitive`, imitation, soft_word, phoneme_slot, human_track and `letter_name`.
- Number covers cardinals and ordinals. The checker has one category, so ordinals are not separable.
- Vowel length and sentence-level prosody are **not routing categories** in the 08.1 checker. They are not counted, and they
  are not checked automatically either.

### 1a. Primary reason, each item counted once (MEASURED)

Precedence is the order of the table, most constraining first. The table sums to 3,839.

| Primary reason | Items | Mean duration (s) |
|---|---:|---:|
| sensitive sound (letter names, isolated sounds, imitations) | 224 | 4.95 |
| human form (proper names, onomatopoeia, spelled syllables) | 665 | 5.71 |
| number / ordinal | 897 | 5.02 |
| liaison obligatory | 634 | 5.13 |
| liaison forbidden | 263 | 4.82 |
| liaison normative | 17 | 4.79 |
| liaison: phone mismatch at a liaison | 282 | 4.41 |
| « plus » | 73 | 3.96 |
| word-level (substituted / missing / extra) | 177 | 4.40 |
| phone-level (substituted / missing / added) | 307 | 4.37 |
| glide | 20 | 5.08 |
| prosody: pause missing | 101 | 4.87 |
| prosody: rate | 94 | 2.85 |
| signal: click / loudness | 85 | 2.99 |
| **total** | **3,839** | 4.89 (3,801 measured, 38 not readable as WAV) |

### 1b. Overlap (MEASURED)

| Reason | Items with this reason | Items with ONLY this reason |
|---|---:|---:|
| sensitive sound | 224 | 17 |
| human form | 755 | 66 |
| number / ordinal | 1,126 | 175 |
| liaison obligatory | 1,001 | 155 |
| liaison forbidden | 621 | 79 |
| liaison normative | 65 | 9 |
| liaison phone mismatch | 953 | 182 |
| « plus » | 233 | 26 |
| word-level | 944 | 47 |
| phone-level | 1,572 | 216 |
| glide | 144 | 17 |
| pause missing | 650 | 90 |
| rate | 311 | 87 |
| click / loudness | 438 | 85 |

Reasons per item: 1 → 1,251; 2 → 1,123; 3 → 740; 4 → 411; 5 → 226; 6 → 72; 7 → 14; 8 → 2.

Two-thirds of the items have two or more reasons. Automating one reason therefore frees an item only when **every** reason
it carries is automated. This is the main limit of single-category verifiers. The full co-occurrence matrix is in
`hrr-breakdown.json`.

## 2. Levers per reason, cheapest first

**(a) Synthesis-side control.** The speech adapter verifies the exact phoneme IDs that were fed, and the render is
deterministic.
- The intended pronunciation is then proven (`intendedPhonemesVerified = true`), and only the **acoustic realisation**
  remains uncertain.
- This applies to the categories routed because the expectation is uncertain: number/ordinal, the three liaison classes,
  « plus », and the expected side of human forms.
- It does **not** apply to phone-level, word-level or liaison phone mismatches, which are doubts about the realisation.
  It does not apply to prosody or signal either.
- On its own it removes no listening.
- It is the precondition for lever (c) on those strata, and it removes one failure class: a wrong request. The
  stored-library phrase-final [plˈy] requests found by speech are an example.

**(b) Targeted acoustic verifiers.**

| Verifier | Status | Evidence |
|---|---|---|
| « plus » [ply]/[plys] | built, held-out evaluated twice (owner labels; challenge) | `CALIBRATION-RESULTS.md` |
| final [s]/[z] presence (six, dix; obligatory [z] liaison) | probe only, untuned | `finalsz/1` |
| [n] / [t] liaison presence | not attempted | — |
| six/dix/huit/cinq/sept other final consonants | not attempted | — |

The « plus » verifier (§3, §7 of CALIBRATION-RESULTS):
- Moves 16 of 3,839 HRR items to a proposed AUTO_PASS (0.4 %).
- Sends 63 + 21 items to regeneration.
- Leaves [plyz] / liaison human-routed.

The final [s]/[z] presence probe (`scripts/final_sz_probe.py`; ledger `finalsz/1`; records
`docs/v2-phase08.2/plusverify/finalsz-*.json`):
- It reuses the untuned « plus » detector.
- DEV, 24 renders: missing consonant detected 9/12, FA 1/12, FR 0/12.
- HELD-OUT, once, 42 renders: detected 17/21, FA 1/21, FR 1/21, uncertain 4/42.
- [z] vs none **is** separable in these renders: present 40–70 ms, absent 0 ms; one present [z] measured 5 ms. But it
  sits at the 40 ms limit.
- The FAs are dix/six with 70 ms of frication; one is phrase-final, like the « plus » hiss.
- n is far too small and the labels are synthetic, so **not deployed**: 0 items move.
- What it needs: real labels from the review page, ≥ 60 per class, before any status change.

[n]/[t] liaisons are not frication. They need nasal-murmur and burst cues; that was not attempted.

**(c) Per-stratum acceptance sampling. PROPOSAL; the owner decides.** Only for strata where synthesis is controlled and
verified (lever a), and never for sensitive sounds or human forms, which stay 100 % listened.

- Strata: grade × primary reason (36 strata eligible).
- Zero-defect plan at 95 % confidence: n = ⌈ln 0.05 / ln(1 − p)⌉, so **n = 59** for a defect rate ≤ 5 % and **n = 99**
  for ≤ 3 %. The whole stratum is listened when it is smaller than n.
- **Escalation**:
  - any defect in a sample → the whole stratum is listened, and the defective files are regenerated;
  - after the regeneration, a fresh sample of the regenerated stratum is drawn (new random seed, recorded).
- **Re-sampling** after any change of voice, lexicon, rules, policy or adapter version: earlier acceptances do not carry
  over.
- Files accepted by sampling get their own state, « accepted by sampling (owner decision, plan id, sample sha list) ».
  Their `humanReview` stays « not reviewed »: never an individual listening approval, and never `productionApproved`.
- Every sample is drawn by a recorded seed from the full stratum, and the unsampled files stay in the denominator.

| Plan | Sampled | Always 100 % (sensitive + human form) | Listened | Accepted by sampling (not listened) |
|---|---:|---:|---:|---:|
| ≤ 5 % (n = 59) | 1,440 | 889 | 2,329 | 1,510 |
| ≤ 3 % (n = 99) | 1,975 | 889 | 2,864 | 975 |

Caution, MEASURED: in the owner's 08 export, 27 of 55 decided files were accepted, 21 sent back for regeneration and 6
refused. Those files were chosen because they were flagged, so this is not a stratum defect rate. But if real defect rates
are anywhere near that, zero-defect samples fail at once, and escalation brings the strata back to full listening.
Sampling only pays off **after** regeneration and lever (a) have brought defect rates down. That must be measured stratum
by stratum, not assumed.

## 3. Listening time

Basis (MEASURED):
- **3,839 items × 4.89 s mean duration** (3,801 measured).
- Owner replay in the 08 export: **1.44 full plays + 0.49 passage plays per decided file**.
- Observed owner pace: **55 decisions in 46.7 min = 51 s per decision**, from the first to the last decision timestamp.
  This includes reading, comparing and commenting. It is one session, and a lower bound, because the time before the
  first decision is not counted.

| Scenario | Items to listen | Audio time only (× 1.44 plays) | At the observed pace (51 s / item) | Kind |
|---|---:|---:|---:|---|
| Now (08.1 HRR) | 3,839 | 7.5 h | 54.4 h | MEASURED |
| + « plus » verifier (16 → AUTO_PASS, proposed) | 3,823 | 7.5 h | 54.2 h | batch count, not applied; NOT proof of safety (held-out FA upper bounds 37 % real, 0/8; 32 % challenge, 3/24) |
| + final [s]/[z] probe | 3,823 | 7.5 h | 54.2 h | not deployed (0) |
| + lever (a) alone | 3,823 | 7.5 h | 54.2 h | removes no listening by itself |
| + (c) sampling ≤ 5 %, no defect found | 2,329 | 4.6 h | 33.0 h | PROJECTED |
| + (c) sampling ≤ 3 %, no defect found | 2,864 | 5.6 h | 40.6 h | PROJECTED |
| + minimum defensible plan (§4: 7 coarse strata, n = 59), no defect found | 977 | 1.9 h | 13.8 h | PROJECTED |
| + (c) with escalation in every stratum | 3,823 | 7.5 h | 54.2 h | PROJECTED worst case |

The 63 « plus » FAIL and 21 owner-refused items go to regeneration. They do not leave the queue: each regenerated
candidate must be listened to (or sampled under (c)).

**Conclusion.**
- The measured reduction available today is **0.4 %**.
- The only lever with a large projected effect is the sampling proposal (−39 % at ≤ 5 %, −25 % at ≤ 3 %). It depends on
  an owner decision, on lever (a) being in place, and on stratum defect rates that are low enough. Nothing so far shows
  that they are.
- HRR items carry on average 2.35 reasons each (9,037 reasons / 3,839 items). A per-word verifier frees them only in
  combination: an item leaves human review only when every one of its reasons is covered.

## 4. « Minimum defensible listening » variant (PROPOSAL; the owner decides)

Here the strata are defined by **risk mechanism**, not by grade × finding. In each stratum the files share one generation
mechanism and one failure mode: same voice, same adapter rule class, and, where marked, a request verified by lever (a).
Grade is not a mechanism, and splitting by it only multiplies samples.

The whole 3,839 stays the denominator. Every file has exactly one place in the table: its primary reason, taken after the
« plus » batch decisions (policy run). Source: `…/verifier/coarse-strata.json`.

| Stratum | Items | Listened | Why it is homogeneous, or why it is listened in full |
|---|---:|---:|---|
| F0 regeneration (« plus » FAIL, or the owner refused the exact file) | 84 | 84 (candidates) | known defect; each regenerated candidate is listened |
| F1 « plus » acoustic PASS, plus-only (proposed AUTO_PASS) | 16 | 16 | small; first application of a new verifier |
| F2 « plus » UNCERTAIN / owner question / [plyz] | 17 | 17 | undecided by design |
| F3 sensitive sounds (letter names, isolated sounds, imitations) | 220 | 220 | pedagogical judgement; never sampled |
| F4 other human forms (onomatopoeia; names with a phone gap) | 227 | 227 | expressive / unknown forms (§5) |
| S1 numbers / ordinals, request verified | 852 | 59 | one rule family (number pronunciation + final consonants); defect = realisation of a verified request |
| S2 obligatory / normative liaison, request verified | 640 | 59 | one mechanism: liaison consonant requested by the adapter |
| S3 forbidden liaison, request verified | 262 | 59 | one mechanism: no consonant requested |
| S4 phone mismatch at a liaison | 279 | 59 | recogniser doubt at a liaison junction |
| S5 recurring character names (Oka, Sara, Nino, Malia, Moïse), dictionary-verified, no phone gap | 433 | 59 | the same 5 forms with an owner-approved pronunciation (§5) |
| S6 ordinary narration with phone / word-level / glide findings only | 529 | 59 | no risky category; recogniser doubt only |
| S7 prosody / signal only (pause, rate, click, loudness) | 280 | 59 | measured signal properties, no lexical risk |
| **total** | **3,839** | **977** (13.8 h at 51 s) | 2,862 accepted by sampling if no defect is found |

How the sample is drawn: 59 files per S stratum, zero defects allowed. With 95 % confidence the stratum defect rate is then
≤ 5 %. Within a stratum the 59 draws are allocated in proportion to its sub-forms (for example each number, each liaison
word), with a recorded seed. This guards against hidden heterogeneity, which is argued from the mechanism, not proven.

**What the owner or a qualified reviewer must approve before use:**
1. The plan itself: strata, n, seed procedure, the « accepted by sampling » state and its wording.
2. That lever (a) is in place for S1–S3 and S5. The speech adapter must verify the phoneme IDs fed for every file of
   these strata (`intendedPhonemesVerified = true`). Files without that proof drop to full listening.
3. The S5 name dictionary: the pronunciation of each recurring name, approved once by listening to a few renders.
4. The listening of every sample, by a qualified francophone, and the reviewer's identity in the export.

**What a defect found in a sample triggers:**
1. The whole stratum goes to listening.
2. The rule or lexicon behind the defect is fixed (adapter, policy, dictionary).
3. Every affected file is regenerated and re-checked (full QA + targeted verifiers).
4. A fresh sample of 59 is drawn from the regenerated stratum, with a new recorded seed.

Any change of voice, lexicon, rules, policy or adapter voids earlier acceptances.

Files accepted by sampling keep `humanReview = "not reviewed"`. They are never an individual approval, and never
`productionApproved`.

Caution: the same measured caution as in §2(c) applies. Real defect rates are unknown. If they are high, the plan
escalates to full listening (54 h).

## 5. What « human form » means, and what rule or dictionary work could remove

« human form » (`human_form`, 755 items with it, 665 as primary reason) is raised when lingref marks a word whose expected
pronunciation the toolchain cannot vouch for: a proper name (`LR-PROPER-NAME`), an onomatopoeia (`LR-ONOMATOPOEIA`) or a
spelled / oral syllable (`LR-SYLLABLE-ORAL`). A second reason, « écart phonémique sur une forme à valider » (325
findings), is added when the phone model also hears something different on that word.

Most frequent forms in the HRR findings (occurrences):

| Form | Code | Occurrences |
|---|---|---:|
| Oka | LR-PROPER-NAME | 398 |
| Sara | LR-PROPER-NAME | 101 |
| ding | LR-ONOMATOPOEIA | 60 |
| boum | LR-ONOMATOPOEIA | 56 |
| Nino | LR-PROPER-NAME | 54 |
| Malia | LR-PROPER-NAME | 49 |
| tchic | LR-ONOMATOPOEIA | 33 |
| claps | LR-ONOMATOPOEIA | 23 |
| clap | LR-ONOMATOPOEIA | 14 |
| cot-cot | LR-ONOMATOPOEIA | 14 |
| cui-cui / ouaf / miaou | LR-ONOMATOPOEIA | 11 each |
| bêê | LR-ONOMATOPOEIA | 10 |
| Moïse | LR-PROPER-NAME | 5 |

The 755 human-form items, by kind:

| Kind | Items |
|---|---:|
| recurring character names only, no phone gap | 451 |
| recurring character names only, with a phone gap | 112 |
| onomatopoeia only | 171 (103 with a phone gap) |
| mixed / syllables / other names | 21 |

**What can be removed by rules or a dictionary, not by listening:**
- The 5 recurring names are a closed set. An owner-approved pronunciation entry per name in the speech lexicon (Oka
  /oka/, …), verified by lever (a), turns them into ordinary words. The checker can then stop raising `human_form` for
  them when the request is verified.
- This is a rule change, so it must be evaluated on dev data first.
- It does not remove listening by itself. Only 54 items have human form as their only routing reason, and the others
  carry other reasons. Its effect is to move 433 items from « always listen » (F4) to the sampled stratum S5.
- The 112 name items with a phone gap stay in full listening until the gap is explained. The phone model does not know
  these names, so the gap may be the model's.
- Onomatopoeia (171) are expressive and pedagogical: no dictionary makes their rendering acceptable without a listener.
  They stay listened in full.

Residual risk of the « plus » verifier, which is not separable: [plyz] realised where [plys] is expected. Outside
vowel contexts the decision rule maps a voiced sibilant to [plys] by design, so a [z] in place of [s] passes as [plys].
Before a vowel, every case is routed to humans (liaison). The 16 proposed AUTO_PASS therefore do not cover the [s]/[z]
voicing of « plus ».

## 6. Not verified

- No listening by any agent.
- Synthetic labels only for the final [s]/[z] probe.
- Owner pace from one session of 55 decisions.
- The 38 non-WAV durations were not measured.
- Defect rates per stratum are unknown.
- No fresh-context reviewer has checked this analysis.
