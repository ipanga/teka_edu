# Phase 08 AUDIO-QA: calibration (v2, 2026-12-09, after the fresh-context review)

This document reports automated-check calibration only. **AUTO_PASS is never human approval.** Listening, educator,
rights and production-eligibility decisions stay separate and open. This is a self-evaluation by the developing agent,
corrected after a fresh-context review; it is not an independent verification.

Evidence lives in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/calibration`. Records are
committed in `docs/v2-phase08/audioqa/calibration-v2/`:
- `tune-grid-log.json`
- `heldout-once.json`
- `calibration-split-report.json`
- `posthoc-after-number-surfaces.txt`
- `heldout-ledger.jsonl`, `heldout-posthoc-r2.json`, `posthoc-r2-by-set-and-kind.json`, `clean-same-target-r2.txt`
  (second review round, §5)

> **Read first (re-review MAJOR-2).** The v2 held-out pool had already been evaluated as the v1 held-out
> (`calibration/heldout-metrics.json`), and v2 fixes were driven by those misses (K:C149, B-NEG-07b). The v2
> held-out figures are therefore **optimistic, seen-material** figures, not a true held-out estimate. The closest
> to a true held-out are the two risk sets on new texts that drove no rule or threshold change: risk set 1 (96
> texts) and risk set 2 (§5). Their figures are reported separately.

## 1. What changed after the review
1. **Unreliable categories always go to a person.** Any narration whose expectation contains one of the categories
   below gets HUMAN_REVIEW_REQUIRED with the finding `unreliable_category` (« catégorie non fiable »). The list is
   explicit in `tools/audio-qa/config/thresholds.json` → `unreliable`. A category leaves the list only if its
   reliability is shown on real labelled cases. That has not been done for any of them.

   | Category | Trigger (lingref expectation) |
   |---|---|
   | `plus` | any `LR-PLUS-*` rule ([ply]/[plys]/[plyz]) |
   | `number` | `LR-NUM-*`, `LR-LIAISON-FORBIDDEN-NUMBER-NAME`/`-NUMERAL`, number-word surfaces deux…dix, onze…seize, vingt, trente, cent, mille, zéro, and any digit. « un/une » are **not** matched (mostly articles), so a numeric « un » is not routed by this rule |
   | `liaison_obligatory` | `LR-LIAISON-OBLIG-*`, `LR-T-EUPHONIQUE`, or `liaison_after = obligatory` |
   | `liaison_forbidden` | `LR-LIAISON-FORBIDDEN-*` except `-PUNCT` (a pause makes a liaison implausible) |
   | `number`, added in round 2 | ordinals (premier, première, deuxième … vingtième, centième) and counting « un/une »: un seul, une seule, un par un, une par une, un à un, un/une de plus/de moins. Surfaces are matched after punctuation normalisation. « un chat » and « Prends une carte » are not matched |
   | `letter_name`, round 2 | `LR-LETTER-NAME` (audio-dependent letter names; no injected kind yet) |
   | `liaison_normative`, round 2 | « quand », « tout » when lingref tags the following liaison optional (« quand il », « tout à »): normative usage makes it |

   AUTO_PASS never certifies the following. They apply to every file, and every result carries `notCertified`:
   - speech rate within ±35 %;
   - vowel length;
   - prosody, intonation and naturalness;
   - imperative-clitic micro-pauses.
2. **Silent downgrades removed.** None of these may produce AUTO_PASS any more:
   - Oral-vowel substitutions are critical, except lingref's equivalences (e/ɛ, o/ɔ, ø/œ, ɛ̃/œ̃, a/ɑ). For example « deux » [ø]→[ə] is critical; ø/ə and y/w are no longer equivalent.
   - Data-derived recogniser confusions (ɛ̃→a, œ̃→ɑ̃, e→ɛ, u→o) are no longer used. They are recorded for information only, and a config that contains them is refused.
   - Forced-alignment presence no longer overrides a missing phone. It was the cause of the v1 held-out miss K:C149.
3. **Split v2 is by normalised text.**
   - v1 leaked 6 texts across splits.
   - All 826 items (owner labels, clean renders, corruptions, risk set) are grouped by normalised text, shuffled with seed 20261213, and assigned greedily: 412 calibration / 414 held-out.
   - `calibration/split-v2.json`, sha256 `d5636530e39494c7…`.
4. **Targeted injections**, NOT FOR PRODUCTION, rendered through the real Piper voice-B pipeline
   (`scripts/make_risk_spec.py`, seed 20261212; `controlled-risk/`). 96 new texts, each rendered clean plus one of:
   - `wrong_number` (24): « cinq » → « six »;
   - `oral_vowel` (22): « deux » [də], « chat » [ʃɔ];
   - `plus_swap` (24): [ply] ↔ [plys];
   - `drop_oblig_liaison` (22): « les‿enfants » → « les enfants ».

   4 were skipped (target not a single token, or liaison not realised in the plan).
5. **Tuning and held-out are now recorded.**
   - `scripts/tune_grid.py` ran on the v2 calibration split only. Its log is committed.
   - Chosen settings: unconfirmed word findings → review, reviewMinWords 1, confirmPhones 2, clicks 0, failCriticalWords 6.
   - Ranges were re-derived from the 22 human-accepted narrations of the v2 calibration split.
   - `scripts/heldout_once.py` writes its record before printing and refuses a second run. It ran once at commit 5355a07 (tools clean).
   - **One change after the held-out run (disclosed):** number-word surfaces were added to the `number` category, because lingref gives « deux/trois/quatre » no LR-NUM rule. Its effect was measured post hoc (`posthoc-after-number-surfaces.txt`). It is not a held-out evaluation.

## 2. Honesty about v1 (superseded)
- **"Held-out evaluated once" cannot be proven for v1.** The record is only filesystem times, and the split hashes were committed later (3a75f61). The split also leaked texts.
- **v1 figures, for comparison only:**

  | Metric | v1 calibration | v1 held-out |
  |---|---|---|
  | Recall | 0.957 | 0.895 |
  | False acceptance | 0.043 | 0.105 |
  | False rejection | 0.019 | 0.048 |
  | Human share | 0.571 | 0.526 |
  | AUTO_FAIL precision | 0.949 | 0.940 |

  On the v1 held-out, the owner labels gave false rejection 3/20 and false acceptance 1/4. The owner-rejected B-NEG-07b (« Il n'y en a plus », [plys] heard) was AUTO_PASS.
- **v1 batch:** 1758 AUTO_PASS; 648 of them contained a « plus », number or liaison word.

## 3. v2 results
Labels are reported **separately**:
- 38 real owner decisions on narration (accepted) plus 7 owner rejections, all splits. This n is tiny.
- Synthetic injections, which are proxies. "Good" synthetic files are unlistened clean renders assumed good.
- The 6 clean renders whose request lingref judges wrong (`clean_request_conflict`) are excluded, because relabelling them would be circular.

Brackets are exact 95 % Clopper-Pearson intervals.

| | v2 calibration | v2 held-out (once) | held-out post hoc (+number words) |
|---|---|---|---|
| Recall, all negatives | 0.965 | **0.979** | 0.979 |
| False acceptance | 0.035 | **0.021** | 0.021 |
| False rejection (good → AUTO_FAIL) | 0.006 | **0.033** | 0.033 |
| Good files sent to humans or failed | 0.853 | 0.881 | 0.887 |
| Share HUMAN_REVIEW_REQUIRED | 0.692 | 0.728 | 0.731 |
| AUTO_FAIL precision | 0.989 | 0.931 | 0.931 |

- **Synthetic, held-out:**
  - recall 225/230 [0.95, 0.993];
  - false acceptance 5/230;
  - false rejection 4/135 [0.008, 0.074].
- **Owner labels, held-out:** rejected files flagged 3/3; accepted files AUTO_FAILed 1/16.
- **Owner labels, all splits, current config:**
  - rejected files flagged 7/7 [0.59, 1.0];
  - accepted files AUTO_FAILed 1/38 [0.001, 0.138];
  - accepted files AUTO_PASS 2/38;
  - accepted files sent to humans 35/38.
  - These figures say almost nothing statistically: n is tiny.
- **Held-out misses (5):**
  - C018 rate_fast and rate_slow;
  - C103 old_rules and rate_slow;
  - C107 drop_pause.
  - All are in categories documented as not reliable.

### Per injected kind (both splits)
- **final** = flagged with the routing on.
- **acoustic** = flagged with the unreliable routing switched off. This is inflated: 85 % of good files also get some finding.
- **on target** = a finding on the corrupted word itself. This is the honest measure of detection.

| Kind | n | final | acoustic [95 % CI] | on target | AUTO_FAIL |
|---|---|---|---|---|---|
| wrong_number | 24 | 24 | 24 [0.858, 1] | **24/24** | 24 |
| oral_vowel | 22 | 22 | 22 [0.846, 1] | **19/22** | 0 |
| drop_oblig_liaison | 22 | 22 | 18 [0.597, 0.948] | **17/22** | 1 |
| plus_swap | 24 | 24 | 23 | **7/24 (not reliable)** | 1 |
| truncate / drop_word / repeat_word / clip / silence_gap | 27–28 each | all | all | n/a | mostly |
| nasal_to_oral / sub_consonant / drop_consonant / drop_final_consonant | 26–28 each | all | 26–27 | n/a | few |
| add_liaison | 23 | 22 | 21 | n/a | 3 |
| drop_pause | 26 | 24 | 23 | n/a | 0 |
| rate_fast | 27 | 25 | 23 | n/a | 0 |
| rate_slow | 27 | 21 | 17 [0.424, 0.806] | n/a | 1 |
| old_rules | 11 | 9 | 7 | n/a | 0 |
| owner_rejected | 7 | 7 | 6 | n/a | 1 |

**Conclusion.** The automatic check is good at structural defects and at a whole wrong number word. It is not
demonstrated reliable on these:
- « plus » [ply]/[plys] (7/24 on target);
- liaisons (17/22 on target; lower bound 0.6);
- oral vowels;
- number forms;
- rate, pauses and prosody.

The categories with an expectation trigger stay routed to humans. The rest are never certified by AUTO_PASS.

- **Resources (M2 Pro):**
  - calibration raw pass: 638 files in 417 s;
  - full batch: 4447 files in 6761 s;
  - peak resident memory about 0.84–0.87 GB;
  - **peak memory footprint 4.7 GB (calibration) and 5.0 GB (batch)**, as reported by `/usr/bin/time -l`;
  - re-deciding everything from cached evidence takes minutes, with no model loaded.

## 4. AUTO_PASS listening sample
Round 2 strata are grade × (audio-dependent or not) × (optional liaison or schwa present or not) × content
(regular / sound-sensitive / 07-D.1 candidate). Seed 20261214; 16 non-empty strata; 322 files sampled out of 839
AUTO_PASS.
- Sound-sensitive content means letter names, syllables, or « le son … » texts. Candidate items are the 07-D.1
  candidates. Each now forms its own stratum, so it is not drowned in a large regular one.
- Each stratum gets up to 29 files. Small strata give weak bounds even when every file is heard:
  - GS|other|plain|regular, n = 8: ≤ 31 %;
  - GS|audio|optvar|sound, n = 6: ≤ 39 %;
  - the candidate strata, n = 1–2: ≥ 77 %.

  These are stated in `BATCH-SUMMARY.json` → `autoPassSamplePlan`. (Round 1 had GS|other|plain with n = 10: ≤ 26 %.)
- If a person hears 0 defects in n = 29 files of a stratum, that stratum's defect rate **among AUTO_PASS files** is ≤ 10 % with 95 % confidence (one-sided, 1 − 0.05^(1/n)).
- Larger samples tighten the bound: n = 59 gives ≤ 5 %, n = 299 gives ≤ 1 %.
- This measures the defect rate among AUTO_PASS files. It is **not** the false-acceptance rate of the check.
- The listening results are pending: they are a human gate.

## 5. Second review round (re-review 2026-12-09), post hoc
**These rules changed after the held-out run, so every figure in this section is post hoc.** The guard is now a
ledger keyed on split sha256 + thresholds sha256 (`heldout-ledger.jsonl`). A held-out split already in the ledger is
refused. `--posthoc` allows one labelled record per (split, thresholds) pair, as `heldout-posthoc-r2.json` (kind
« posthoc, NOT a held-out result »). The tuning log now records the tools dirty flag. The grid no longer contains
`unconfirmedSeverity=info` or `reviewMinWords>1`; `load_thresholds` refuses both, and the dead confusion code was
deleted.

### Changes
- **Glides (MAJOR-1).**
  - A [j]/[w] lost or added is a `glide` review finding: « fille » [fi], « moi » [ma], « oui » [i].
  - Exceptions: a [j] inserted after [i] or a [w] after [u] (hiatus glide), and the hiatus words qui, y, voici.
  - The six reported cases are now HUMAN_REVIEW_REQUIRED: « fille » ×4, « l’aiguille », « coquille ».
- **Routing.** Ordinals, counting « un/une », letter names, « quand/tout » liaisons (table §1).
- **lingref p08.2** (linguistic artifacts reported by the reviewer, fixed with tests):
  - « choses avec » no longer accepts [ʃozz];
  - « avancer un » no longer accepts [avɑ̃seʁ] **in lingref's engine for LR-LIAISON-OPTIONAL-INFINITIVE only**.
    **Correction (Phase 08.2 review M1):** this claim was wrong as stated. The corpus tags most such words
    LR-LIAISON-UNCLASSIFIED, where lingref still lists the [ʁ] form, and the QA adapter (`expect._lr_variants`)
    also re-appended the optional liaison consonant. 217 batch expectations (14 AUTO_PASS, 203 HUMAN_REVIEW_REQUIRED)
    still accepted [ʁ] after an -er word (e.g. MED2-P04-VOICE-MS-0925-3-HELP@1 « avancer un »). Fixed in the adapter in
    Phase 08.2 (an -er word other than premier/dernier/léger/entier/fier never accepts an optional [ʁ]); re-deciding
    the batch moved no status (839 / 3839 / 48 unchanged: none of those recordings realised the [ʁ]). See
    `docs/v2-phase08.2/CALIBRATION-RESULTS.md` § Review fixes.
  - Liaison classes are unchanged.
- **Risk set 2** (`scripts/make_risk2_spec.py`, seed 20261215): new texts used neither in calibration nor in risk
  set 1, rendered NOT FOR PRODUCTION into `controlled-risk2/`. Split label `unseen-risk2`; never used for tuning.
  - `glide_drop` (22);
  - `add_forbidden_liaison` (20);
  - `num_final_s` (21): « six » [si], « dix » [di]/[diz], a realistic number defect beside the whole-word swap.
  - Each text is also rendered clean (72). 9 were skipped: no glide in the planned token, the target not a single
    token, or the consonant already realised in the plan (S028: the planner itself requested a forbidden liaison
    there).

### Figures (exact 95 % CI)
| Material | Recall | False acceptance | False rejection | Good → AUTO_PASS |
|---|---|---|---|---|
| risk set 1, 96 new texts (closest to held-out) | 92/92 [0.961, 1] | 0/92 [0, 0.039] | 4/96 [0.011, 0.103] | 5/96 |
| risk set 2, new texts (unseen) | 63/63 [0.943, 1] | 0/63 [0, 0.057] | 1/71 [0, 0.076] | 5/71 |

**Read with the table (Phase 08.2 review note).** Risk set 2's 63/63 is **carried by routing**: its injected words
(glides, forbidden liaisons, number finals) fall in categories that are always sent to a person, so the recall says
the files are routed, not that the acoustic check detects the defect (on-target detection is in the next table:
num_final_s does not separate good from bad). Risk set 1 was generated and measured in round 1, BEFORE the round-2
routing changes; its per-kind results (plus_swap 7/24, drop_oblig_liaison 17/22) were known when round 2 was written
and were used to justify keeping « plus », numbers and liaisons routed. The round-2 additions themselves (ordinals,
counting un/une, letter names, quand/tout) are documented as answers to the re-review items (a)–(g), not to risk
set 1 misses, but this cannot be proven; risk set 1's round-2 figures are therefore **seen material**, not a
held-out estimate. The sentence in the « Read first » box above that both risk sets « drove no rule or threshold
change » is withdrawn for risk set 1.
| owner labels, all splits | 7/7 [0.59, 1] | 0/7 | 1/38 [0.001, 0.138] | 1/38 |
| other synthetic (seen) | 350/360 [0.95, 0.987] | 10/360 | 1/173 | 28/173 |

Split-level (seen material, optimistic):

| | Calibration | Held-out |
|---|---|---|
| Recall | 0.969 | 0.987 |
| False rejection | 0.006 | 0.033 |
| Share HUMAN_REVIEW_REQUIRED | 0.707 | 0.741 |

On the risk sets, recall is mostly carried by routing: their target words fall in routed categories.

### Per injected kind: routing off, finding on the target word, and the same word flagged on the CLEAN render
| Kind | on target | clean render flagged on the same word | Reading |
|---|---|---|---|
| wrong_number | 24/24 | 7/24 | detects |
| oral_vowel | 19/22 | 1/22 | detects |
| drop_oblig_liaison | 17/22 | 2/22 | partial |
| plus_swap | 7/24 | 4/24 | **not reliable** |
| glide_drop | 22/22 | **9/22** | detects, but often flags good audio |
| add_forbidden_liaison | 16/20 | 2/20 | partial; see the truncation control in CORRECTIONS.md §2 |
| num_final_s | 21/21 | **13/21** | **does not separate** good from bad « six/dix » |

The clean-render column is the false-alarm control. Where it is high, a finding on that word says little. Numbers
and liaisons stay routed to humans. Glide findings go to review, not to AUTO_FAIL.

### Batch effect (round 1 → round 2)
- AUTO_PASS 936 → 839; HUMAN_REVIEW_REQUIRED 3742 → 3839; AUTO_FAIL 48 → 48.
- Why the 97 files moved (each counted once): number (ordinals, counting un/une) 52, glide 17, letter_name 17,
  liaison_normative 9, two categories 2.
- Files with a glide finding: 147.
