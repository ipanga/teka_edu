# Risk-based audio acceptance: policy teka-audio-acceptance/1.1.0

Owner directive of 2026-12-11. This document is binding for Sept 2026 – Jan 2027, the pilot, every later month and every correction. It supersedes exhaustive manual listening, the 351-file pilot listening queue and the Phase 08.3 sampling proposal.

| Item | Path |
|---|---|
| Engine | `tools/audio-qa/teka_audio_qa/autoaccept.py` (pure, deterministic) |
| State builder | `tools/audio-qa/scripts/acceptance_state_09a1.py` |
| Release gate | `scripts/v2/release-candidate/audio_acceptance_gate.py` |
| Engine tests | `tools/audio-qa/tests/test_autoaccept_09a1.py` |
| Gate tests | `scripts/v2/release-candidate/tests/test_audio_acceptance_gate.py` |

## 1. States (per exact sha256)

| State | Meaning | Publishable |
|---|---|---|
| HUMAN_ACCEPTED | « accepter » with recorded in-page playback on these bytes (owner or qualified reviewer slot, never pooled), no later refusal | yes |
| AUTO_ACCEPTED | ordinary, non-critical audio; complete automated evidence; no consequential finding | yes (audio only) |
| HUMAN_REVIEW_REQUIRED | critical exception (§3) or defect that bounded regeneration could not resolve | no, until a person decides |
| REGENERATION_REQUIRED | consequential automated defect, human refusal, or open correction report | no, until new bytes pass |
| BLOCKED | integrity failure, or a critical defect whose regeneration failed on every attempt | no; activity excluded |

The engine applies these rules in this order of precedence:

1. An integrity failure makes the file BLOCKED.
2. An open correction report sends it to REGENERATION_REQUIRED.
3. A played human acceptance makes it HUMAN_ACCEPTED.
4. A human refusal sends it to REGENERATION_REQUIRED.
5. Otherwise, automated defects go to regeneration, then critical content goes to a person, then everything else is AUTO_ACCEPTED.

- **Unplayed or burst-flagged decisions are not listening.** This covers the 1,861 unplayed 08.3 accepts. Such rows are never counted as human acceptance. They are reported as `unplayedOwnerAccept`, and the file is evaluated automatically.
- **AUTO_ACCEPTED is never a listening event.** It is not pedagogical approval, rights clearance, owner acceptance of a lesson, or deployment authorization.
- **Changed bytes start again.** A new sha256 has no state until it is evaluated again. The release gate treats it as UNKNOWN, which means not eligible.

## 2. Automated checks (unchanged 08.1 checker, thresholds sha `e75f22f9…`)

- **Words:** Whisper transcription, confirmed by phones. A correct transcription alone never proves pronunciation.
- **Phones in context:** the phone recogniser and aligner against the lingref expectation, with sensitive-word rules: numbers, names, liaisons, final consonants, homographs, and « plus / tous / six / dix / huit / fils ».
- **« plus »:** the dedicated verifier, plus the owner evidence rule. Old renders were refused 17 times out of 25 even when the verifier passed, so any « plus » in a pre-08.2 render is sent to regeneration.
- **Names:** the owner-approved references in `tools/audio-prep/config/name-references.json` (6 names; Malia = maljˈa).
- **Signal:** silence, truncation, clipping, loudness, rate and clicks.
- **Integrity:** re-hash, version identity and duration.

No checker threshold was changed. The policy only decides which non-critical (« review ») findings are consequential.

## 3. Critical exceptions (person required)

A person is required for:

- taught phonemes, syllables, letters and letter names;
- minimal pairs and sound discrimination;
- the target word quoted in a phonics activity;
- sound forms (imitation, phoneme stand-in) in a sound context;
- authentic or assessment sounds (registry);
- a human « incertain »;
- « plus » verdicts that are uncertain or conflicting;
- a replacement of a refused recording whose refusal cause cannot be checked automatically;
- missing evidence;
- a defect still present after bounded regeneration.

Each item in `critical-queue.json` carries its exact French reason. Generic feedback inside a phonics activity, onomatopoeia in ordinary feedback and vocabulary prompts are not critical.

## 4. Consequential findings → regeneration (version 1.1.0)

These findings send a file to regeneration:

- a confirmed word error;
- many phone errors;
- a wrong synthesis request;
- a « plus » failure or an old render containing « plus »;
- a number final consonant or vowel;
- a liaison problem: an obligatory liaison dropped or substituted, or a forbidden liaison added;
- a homograph read wrongly;
- a letter name;
- a gap against the name reference (consonants);
- a glide lost or added;
- an abnormal silence or truncation;
- **on ordinary words, a nasal/oral swap or a consonant deletion, substitution or insertion.**

Some findings are only notes (cosmetic):

- equivalent-vowel alternations (e/ɛ, o/ɔ, ø/œ/ə, a/ɑ, ɛ̃/œ̃) and schwa;
- vowel-quality edits and inserted /s z/ on ordinary words, because the measurement below shows they do not discriminate;
- six/dix final /s/, a documented limitation;
- missing pauses, rate, loudness and clicks.

The owner accepts these minor residual prosody and pronunciation imperfections in ordinary narration. They are corrected later through the corrections workflow.

## 5. Measured performance (labelled Phase 08 material; no listening, no model run)

The measurement agent ran version 1.0.0 against the committed blob 74188e7: `phase09a1/measure/` (results sha `5d38bf3c…`). The coordinator then swept classes for 1.1.0: `tools/audio-qa/scripts/sweep_autoaccept_classes_09a1.py`, with results in `phase09a1/measure-1.1/`.

The sweep covers the controlled, risk1 and risk2 narration sets: 515 injected defects and 340 clean renders. It uses kind « other », so the « plus » rule is isolated.

| Version | Injected defects auto-accepted (false acceptance) | Clean renders auto-accepted |
|---|---|---|
| 1.0.0 | 243/515 (47 %) | 279/340 (82 %) |
| 1.1.0 | 131/515 (25 %) | 221/340 (65 %) |
| all phone edits on ordinary words | 66/515 (13 %) | 128/340 (38 %) |

Each class was measured on its own, against a baseline of 240 accepted defects and 279 accepted clean renders:

| Class | Defects caught | Clean renders flagged | Decision |
|---|---:|---:|---|
| nasal/oral | 31 | 15 | in 1.1.0 |
| consonant deletion | 39 | 14 | in 1.1.0 |
| consonant substitution | 24 | 12 | in 1.1.0 |
| consonant insertion | 36 | 20 | in 1.1.0 |
| vowel quality | 65 | 68 | excluded: catches defects at a lower rate (13 %) than it flags clean renders (20 %) |
| inserted /s z/ | 52 | 70 | excluded: the documented parasitic-/s/ limit |

Still accepted under 1.1.0 (known residual risk):

- prosody: drop_pause 19/26, rate 41/54;
- oral-vowel substitutions (risk1 oral_vowel 17/22);
- num_final_s 13/21;
- old_rules 9/11;
- drop_oblig_liaison 6/22.

Always caught (0 accepted):

- clip, truncate, repeat_word, wrong_number, silence_gap;
- drop_word (1/28 accepted);
- owner-rejected files (0/7; the confidence interval is wide, [0, 0.41]).

Validity limits:

- The injections are single, deliberate edits. Some of them, such as prosody changes, may be acceptable to a listener.
- The calibration sets were seen during 08 tuning.
- Risk set 2 was read by the policy author.
- Critical-content routing cannot be exercised on calibration items, because they have no role, objective or registry.

These are measurements of discrimination, not owner judgments. The 1.1.0 classes were chosen on the measured discrimination of each class, not to reach a target percentage.

## 6. Workflow

1. Render with the current rules and the approved name references.
2. Run the full QA and the « plus » verifier on every new sha256.
3. Build the acceptance state.
4. Regenerate within a bound (≤ 3 attempts; new versions id@n+1; never overwrite; each attempt differs legitimately, through the rules, a request fix or a synthesis seed). Evaluate the new bytes again. If the defect persists, the file goes to HUMAN_REVIEW_REQUIRED, or to BLOCKED if every attempt has a critical finding.
5. Freeze the candidate manifest, then build the critical-only queue (page `critique.html`).
6. Run the release gate: a lesson is eligible only when every audio file it ships is HUMAN_ACCEPTED or AUTO_ACCEPTED in the frozen state. Excluded lessons do not block the release.
7. After release, owner reports go through `corrections.html` and `corrections_09a1.py` into a ledger. An open report sends the file to REGENERATION_REQUIRED, and the corrected lesson ships as a new edition, content-only, with history kept.

## 7. Résumé pour la propriétaire (FR)

- On n'écoute plus tout. Un son ordinaire qui passe les contrôles automatiques est « accepté automatiquement » (AUTO_ACCEPTED) : il peut être publié, mais ce n'est ni une écoute, ni une validation pédagogique, ni une autorisation de mise en production.
- On écoute seulement les cas critiques : sons et lettres enseignés, paires minimales, sons d'évaluation, mot cible d'une activité de sons, doute non résolu. La page « Écoute critique » ne montre que ceux-là, avec la raison.
- Les défauts connus sont d'abord régénérés automatiquement (au plus 3 essais, nouvelles versions, rien n'est écrasé).
- Mesure honnête : sur des défauts fabriqués exprès, la règle laisse passer environ 1 défaut sur 4 (surtout des voyelles, du rythme et des pauses). C'est le risque résiduel accepté ; la page « Signaler un problème » permet de corriger après publication.
