# Phase 08 AUDIO-QA: batch summary

Generated 2026-12-09T21:47:57.672072Z; thresholds sha256 e75f22f9b679f69b. **AUTO_PASS is not a human approval**; listening, educator, rights and production-eligibility decisions remain separate and open.

Analysed 4726 items (AUTO_PASS 839, HUMAN_REVIEW_REQUIRED 3839, AUTO_FAIL 48, UNVERIFIED 0, correctedCandidates 239, notAnalysed 0).

### By month

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| december | 187 | 777 | 16 | 0 |
| january | 121 | 722 | 2 | 0 |
| november | 149 | 779 | 12 | 0 |
| october | 175 | 806 | 9 | 0 |
| september | 207 | 755 | 9 | 0 |

### By grade

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| GS | 200 | 1364 | 22 | 0 |
| MS | 245 | 1319 | 18 | 0 |
| PS | 394 | 1156 | 8 | 0 |

### By priority

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| 1 | 10 | 558 | 13 | 0 |
| 2 | 0 | 121 | 4 | 0 |
| 3 | 359 | 1175 | 11 | 0 |
| 4 | 3 | 13 | 0 | 0 |
| 5 | 79 | 351 | 3 | 0 |
| 6 | 388 | 1621 | 17 | 0 |

### By assessment class

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| None | 3 | 13 | 0 | 0 |
| adult_guided | 154 | 473 | 3 | 0 |
| audio_dependent | 361 | 1363 | 16 | 0 |
| visual | 321 | 1990 | 29 | 0 |

### By source

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL | UNVERIFIED |
|---|---|---|---|---|
| candidate-07d1 | 3 | 13 | 0 | 0 |
| library | 836 | 3826 | 48 | 0 |

### Files per finding category

| category | files |
|---|---|
| unreliable_category | 2423 |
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
| glide | 147 |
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

{"liaison_obligatory": 1017, "liaison_forbidden": 629, "number": 1149, "plus": 241, "liaison_normative": 65, "letter_name": 85}

### AUTO_PASS listening sample (risk-stratified)

defect rate among AUTO_PASS per stratum, one-sided 95 %: 0 defects in n=29 -> <=10 %, n=59 -> <=5 %, n=299 -> <=1 %; not the false-acceptance rate of the check.

| stratum | AUTO_PASS | sampled | bound if 0 defects |
|---|---|---|---|
| GS|audio|optvar|regular | 60 | 29 | 0.098 |
| GS|audio|optvar|sound | 6 | 6 | 0.393 |
| GS|audio|plain|regular | 21 | 21 | 0.133 |
| GS|other|optvar|candidate | 2 | 2 | 0.776 |
| GS|other|optvar|regular | 103 | 29 | 0.098 |
| GS|other|plain|regular | 8 | 8 | 0.312 |
| MS|audio|optvar|regular | 67 | 29 | 0.098 |
| MS|audio|plain|regular | 28 | 28 | 0.101 |
| MS|other|optvar|regular | 126 | 29 | 0.098 |
| MS|other|optvar|sound | 1 | 1 | 0.95 |
| MS|other|plain|regular | 23 | 23 | 0.122 |
| PS|audio|optvar|regular | 117 | 29 | 0.098 |
| PS|audio|plain|regular | 62 | 29 | 0.098 |
| PS|other|optvar|candidate | 1 | 1 | 0.95 |
| PS|other|optvar|regular | 158 | 29 | 0.098 |
| PS|other|plain|regular | 56 | 29 | 0.098 |
