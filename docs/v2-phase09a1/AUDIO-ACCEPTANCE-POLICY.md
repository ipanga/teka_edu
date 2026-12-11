# Risk-based audio acceptance: policy teka-audio-acceptance/2.2.0

Owner directive of 2026-12-11. This document is binding for Sept 2026 – Jan 2027, the pilot, every later month and every correction. It supersedes exhaustive manual listening, the 351-file pilot listening queue and the Phase 08.3 sampling proposal.

| Item | Path |
|---|---|
| Engine | `tools/audio-qa/teka_audio_qa/autoaccept.py` (pure, deterministic) |
| State builder | `tools/audio-qa/scripts/acceptance_state_09a1.py` |
| Release gate | `scripts/v2/release-candidate/audio_acceptance_gate.py` |
| Engine tests | `tools/audio-qa/tests/test_autoaccept_09a1.py` |
| Gate tests | `scripts/v2/release-candidate/tests/test_audio_acceptance_gate.py` |

## 0. Owner general approval (2026-12-11, permanent; policy 2.x)

The owner's « final owner acceptance » directive adds a permanent rule. Record:
`docs/v2-phase09a2/OWNER-GENERAL-APPROVAL-2026-12-11.json`, passed to the builder with `--owner-policy`.

The critical queue is approved in general, subject to the automated controls and to the resolution of genuinely
consequential defects. Approval is the default; the owner is never asked to validate recordings one by one. A file covered this way gets the
state **OWNER_POLICY_ACCEPTED**. It is publication-eligible, but it is a policy decision: never a listening event, never
qualified educational approval.

The general approval covers:

- **Persistent recognition disagreements.** A phone or glide finding on an ordinary word, or on a sensitive word other
  than a number, « plus », a name or a liaison rule, that survived bounded regeneration, is covered **when the
  independent transcriber does not flag the same word**.
- **Inconclusive warnings.** Covered when the automated evidence is otherwise clean: « plus » UNCERTAIN or conflict
  verdicts on context-rule renders, replacements of refused recordings, and critical content (phonics target words,
  letter names, `listening_required`, registry words).

It never covers:

- confirmed word errors (transcription + phones), and words the transcriber also flags;
- numbers;
- « plus » failures and old « plus » renders;
- liaison and homograph rule violations;
- gaps against the approved names;
- request errors;
- signal defects;
- **assessment sounds automation cannot judge** (sound forms, phoneme stand-ins, phoneme registry, isolated sound
  tracks in a scored activity);
- human refusals or doubts;
- missing evidence;
- open correction reports;
- integrity failures.

**2.1.0 (fresh-context review 09A2, 2 BLOCKERs + 2 MAJORs fixed):**

- Critical content (a taught letter or sound, a phonics target, a minimal pair) keeps any persistent defect. The approval covers it only with clean evidence.
- Sensitive and rule-tagged words are never covered: liaison, h, foreign phones, names, homographs, tagged numbers, « plus ».
- ~~Untagged number words covered on positive transcript evidence~~: withdrawn in 2.2.0 (fix-check 09A2 N2: counting
  sequences are predictable to the transcriber, so a matching transcript does not prove the number was said right).
- Isolated sound tracks in a scored activity are kept in every role.
- Only the exact owner decision record enables the approval.
- The gate refuses OWNER_POLICY_ACCEPTED outside policy 2.x built with that record.

**2.2.0 (fresh-context fix-check 09A2):**

- Number and quantity words are **never** covered: compounds, ordinals, « moins », « plus », « dizaine », etc.
- The transcriber hearing an extra or a missing word corroborates any phone insertion or deletion in that file.
- Names are never covered, glides included.
- Isolated sound tracks, which get no automated analysis, are never covered.
- The owner record is pinned to its exact bytes (sha256 `ee9395f9…181b`) in the engine and in the gate.

Uncovered items are corrected first: re-use of a correct regeneration attempt, targeted phoneme or pause override, then
bounded regeneration. If that fails, the activity or lesson is excluded, never the whole release. Every exception carries its reason, the
expected form, the automatic evidence and a proposed correction.

## 1. States (per exact sha256)

| State | Meaning | Publishable |
|---|---|---|
| HUMAN_ACCEPTED | « accepter » with recorded in-page playback on these bytes (owner or qualified reviewer slot, never pooled), no later refusal | yes |
| AUTO_ACCEPTED | ordinary, non-critical audio; complete automated evidence; no consequential finding | yes (audio only) |
| OWNER_POLICY_ACCEPTED | covered by the owner general approval (§0) after the automated checks | yes (audio only) |
| HUMAN_REVIEW_REQUIRED | genuinely consequential exception left after §0 and correction | no: correct, replace or exclude |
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

## 4. Consequential findings → regeneration (1.1.0 classes, kept in 1.2.0)

1.2.0 adds the following, after the independent review of 2026-12-11 (`phase09a1/review/REVIEW-09A1.md`):

- **Confirmed word errors.** A word error confirmed by phones is a defect even when the decider lowered its severity to « human » (for example, « d'Oka » heard as « K »).
- **Critical content.** The unquoted target word of a phonics activity, a letter mention in a letter objective, and items flagged `listening_required` are now critical content.
- **Conflicting decisions.** A refusal in either slot wins over an acceptance in the other. An acceptance in one slot contradicted by « incertain » in the other goes to a person.
- **Fail-closed evidence.** An unknown finding, an incomplete analysis or an unverified status goes to a person.
- **Names.** A glide edit on a name is a defect (Malia maljˈa).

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

Sources (all stored):

- **Version 1.0.0** was measured by the MEASURE stream at commit 74188e7. Results: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/measure/results.json` (sha `5d38bf3c…`). The run used kind `current`, with « plus » evidence where it exists.
- **Version 1.2.0** was measured by the class sweep. The sweep script is `tools/audio-qa/scripts/sweep_autoaccept_classes_09a1.py`, with policy `autoaccept.py` sha `8022c468…` at commit be52ff11. Its saved output, row cache and receipt are in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/measure-1.2/`. The sweep runs on kind `other`, so the old-render « plus » rule is isolated. Its rows are loaded through `measure_autoaccept_09a1.py` (branch claude/v2-p09a1-review, 8ffce7b; thresholds e75f22f9).
- `measure-1.1/` holds an intermediate draft (commit cef89fe, all phone classes). It is superseded and not cited below.

Both runs cover the controlled, risk1 and risk2 narration sets: 515 injected defects and 340 clean renders.

| Version | Injected defects AUTO_ACCEPTED (false acceptance) | Clean renders AUTO_ACCEPTED |
|---|---|---|
| 1.0.0 (MEASURE run) | 285/515 (55 %) | 296/340 (87 %) |
| 1.2.0 (shipped classes: nasal/oral + consonant edits) | 130/515 (25 %) | 220/340 (65 %) |
| every phone-edit class on ordinary words (not shipped) | 66/515 (13 %) | 127/340 (37 %) |

Each class was measured on its own, against the sweep baseline of 238 accepted defects and 278 accepted clean renders:

| Class | Defects caught | Clean renders flagged | Decision |
|---|---:|---:|---|
| nasal/oral | 30 | 15 | shipped |
| consonant deletion | 39 | 14 | shipped |
| consonant substitution | 24 | 12 | shipped |
| consonant insertion | 36 | 20 | shipped |
| vowel quality | 64 | 68 | not shipped: catches 12 % of defects but flags 20 % of clean renders |
| inserted /s z/ | 52 | 70 | not shipped: the documented parasitic-/s/ limit |

**Still accepted under 1.2.0** (the residual risk the owner accepted for ordinary narration; see `sweep-output.txt` for every kind):

- prosody: drop_pause, rate_fast, rate_slow;
- vowel substitutions (risk1 oral_vowel);
- num_final_s;
- old_rules;
- part of drop_oblig_liaison and add_forbidden_liaison.

**Caught on every injected file:** clip, truncate, repeat_word, wrong_number, silence_gap.

**Nearly always caught:**

- drop_word: 1/28 accepted, because « Oka » was dropped;
- the owner-rejected files in the MEASURE run: 0/7 accepted (CI [0, 0.41]).

**Validity limits:**

- The injections are single, deliberate edits; some, such as prosody, may be acceptable to a listener.
- The calibration sets were seen during 08 tuning.
- Risk set 2 was read by the policy author.
- Critical-content routing cannot be exercised on calibration items, because they have no role, objective or registry.
- The 1.2.x changes made after the independent review and the fix check (confirmed name words, critical content, fail-closed evidence, quoted targets in every role) add routing to a person or to regeneration. In the sweep they move one defect and one clean render. 1.2.0 briefly let 17 quoted-target feedback lines through; 1.2.1 restored them (fix check N1).

These are measurements of discrimination, not owner judgments. The shipped classes were chosen on the discrimination of each class, not on a target percentage.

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
