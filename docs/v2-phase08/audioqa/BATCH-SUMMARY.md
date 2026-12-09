# Phase 08 AUDIO-QA: batch summary

Generated 2026-12-09T20:27:15.132376Z; thresholds sha256 4fcc2744bde2069f. **AUTO_PASS is not a human approval**; listening, educator, rights and production-eligibility decisions remain separate and open.

Analysed 4726 items (AUTO_PASS 936, HUMAN_REVIEW_REQUIRED 3742, AUTO_FAIL 48, UNVERIFIED 0, correctedCandidates 182, notAnalysed 0).

### By month

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| december | 201 | 763 | 16 | 0 |
| january | 133 | 710 | 2 | 0 |
| november | 167 | 761 | 12 | 0 |
| october | 204 | 777 | 9 | 0 |
| september | 231 | 731 | 9 | 0 |

### By grade

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| GS | 240 | 1324 | 22 | 0 |
| MS | 271 | 1293 | 18 | 0 |
| PS | 425 | 1125 | 8 | 0 |

### By priority

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| 1 | 23 | 545 | 13 | 0 |
| 2 | 0 | 121 | 4 | 0 |
| 3 | 388 | 1146 | 11 | 0 |
| 4 | 3 | 13 | 0 | 0 |
| 5 | 91 | 339 | 3 | 0 |
| 6 | 431 | 1578 | 17 | 0 |

### By assessment class

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| None | 3 | 13 | 0 | 0 |
| adult_guided | 158 | 469 | 3 | 0 |
| audio_dependent | 402 | 1322 | 16 | 0 |
| visual | 373 | 1938 | 29 | 0 |

### By source

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| candidate-07d1 | 3 | 13 | 0 | 0 |
| library | 933 | 3729 | 48 | 0 |

### Files per finding category

| category | files |
|---|---|
| unreliable_category | 2190 |
| liaison | 971 |
| word_substituted | 876 |
| phone_substituted | 875 |
| human_form | 766 |
| pause_missing | 660 |
| phone_missing | 614 |
| click | 368 |
| phone_added | 346 |
| rate | 317 |
| word_missing | 265 |
| word_extra | 119 |
| loudness | 81 |
| imitation | 57 |
| soft_word | 25 |
| phoneme_slot | 16 |
| phones_many | 10 |
| word_repeated | 1 |

### lingref suspected defects, acoustic check

text-level predictions checked acoustically; neither side is ground truth; confirmed = a phone-level finding on that word at a phone where request and expected form differ; inconclusive = only word-level or human-form findings (listen); not_confirmed = no finding.

Files: 141; per suspected word: {'not_confirmed': 18, 'confirmed': 50, 'inconclusive': 116}; file status: {'HUMAN_REVIEW_REQUIRED': 180, 'AUTO_FAIL': 4}.

### Unreliable categories routed to humans (files per category)

{"liaison_obligatory": 1019, "liaison_forbidden": 632, "number": 906, "plus": 241}

### AUTO_PASS listening sample (risk-stratified)

defect rate among AUTO_PASS per stratum, one-sided 95 %: 0 defects in n=29 -> <=10 %, n=59 -> <=5 %, n=299 -> <=1 %; not the false-acceptance rate of the check.

| stratum | AUTO_PASS | sampled | bound if 0 defects |
|---|---|---|---|
| GS|audio|optvar | 87 | 29 | 0.098 |
| GS|audio|plain | 28 | 28 | 0.101 |
| GS|other|optvar | 115 | 29 | 0.098 |
| GS|other|plain | 10 | 10 | 0.259 |
| MS|audio|optvar | 69 | 29 | 0.098 |
| MS|audio|plain | 31 | 29 | 0.098 |
| MS|other|optvar | 144 | 29 | 0.098 |
| MS|other|plain | 27 | 27 | 0.105 |
| PS|audio|optvar | 124 | 29 | 0.098 |
| PS|audio|plain | 63 | 29 | 0.098 |
| PS|other|optvar | 180 | 29 | 0.098 |
| PS|other|plain | 58 | 29 | 0.098 |
