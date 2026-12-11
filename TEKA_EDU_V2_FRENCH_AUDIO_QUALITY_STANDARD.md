# Teka Edu V2 French audio quality standard

Apply to every delivered PS, MS and GS speech asset. Use the same criterion for recording and synthesis. Preserve correct displayed French and the reviewed transcript. Pronunciation and synthesis markup belong in a separately reviewed authoring field.

**Production ownership (owner directive 2026-12-06).** Claude Code runs French audio production directly: local TTS
pipeline first (only with a voice and model whose rights are confirmed), reuse of approved clips, batch generation,
loudness normalization, transcript validation, SHA-256 registration, and regeneration of missing or rejected clips
only. Focus on standard French pronunciation, age-appropriate pace, articles and gender agreement, liaisons and
elisions, consistent numbers and vocabulary, natural pauses and encouraging feedback. Automated checks never replace
qualified French listening. Capabilities that cannot be met locally are escalated to the owner (or prepared as a
ChatGPT/Codex task); no paid service without explicit authorization.

## Script, pronunciation and listening

| Check | Acceptance |
| --- | --- |
| Liaison and elision | Mark required, optional and excluded boundaries in sensitive scripts. Choose natural careful speech suitable for children. Check unwanted [t], [z] and added vowels. Escalate divergent regional readings to a French-fluent reviewer. [OQLF required liaisons](https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires) · [Optional](https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives) · [Excluded](https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites) |
| Numbers | Spell out the intended oral reading in the synthesis field when needed. Check cardinal versus ordinal, dates, contextual readings of six/dix and quantity terms before consonants and vowels. Vary examples across accents and avoid accent-dependent scoring. |
| Pacing and pauses | Give one main instruction at a time. Prefer slower clear PS prompts, short connected sequences for MS and natural purposeful phrasing for GS. Review short list pauses and sentence boundaries at normal speed. Use preview time and child comprehension instead of a fixed rate target. |
| Phonemes and names | Verify phoneme targets and distractors, including nasal vowels, syllable boundaries and isolated consonants without epenthetic schwa. Log intended pronunciations for proper/local names. Require an adult recording when the model fails to deliver the required contrast. |
| Delivery | Check audible start/end, clipping, consistent listening level, speaker clarity, no background cue, actual browser decoding and clean resume/replay. Listen with typical laptop speakers and headphones. Listening target alternatives that reveal answers count as practice. |
| Review and provenance | Record asset ID, script, voice and checkpoint, model/config digest, runtime/synthesis version, pronunciation override and emit digest, format and duration. Record role, reviewer/date, decision, issue and original note with exact asset hashes. Use separate registered pedagogical and listening decisions. New bytes require new approval. |

## Owner audio decisions, Phase 07-C (2026-12-08, binding)

- Personal voice recordings are optional. A consenting French-speaking adult may record from the prepared list under a
  written consent; no consent is assumed.
- Synthetic sustained /s/, /ʃ/, /m/ are labelled **local evaluation placeholders**; never production-eligible until
  suitability and rights are approved.
- Animal-sound recognition uses genuine recordings (prefer CC0 / public domain); provenance, exact licence,
  attribution, original file and checksum kept. Letter names, phonemes and real sounds stay distinct.
- Listening decisions apply to exact bytes (sha256): a new rendering is never covered by an earlier acceptance.
- Delivery: lossless masters kept; per-category renditions (narration vs phonemes, minimal pairs, animal sounds) to be
  decided from blind listening and real-device tests. No full-library conversion or regeneration before owner
  acceptance and rights clearance.

## Owner general approval (owner decision 2026-12-11, permanent; policy 2.x)

- Automatic acceptance after automated QA is the default outcome. The owner approved the critical listening queue in
  general, subject to automated quality controls and resolution of genuinely consequential defects, and will not
  validate recordings one by one. Files covered this way are `OWNER_POLICY_ACCEPTED` (decision record
  `docs/v2-phase09a2/OWNER-GENERAL-APPROVAL-2026-12-11.json`): a policy decision, never a listening event, never qualified
  educational approval.
- A regenerated recording, a context-sensitive word or a phoneme-recognition disagreement alone never requires listening.
  An inconclusive warning is settled by the independent checks (transcriber vs phone recogniser on the same word, the
  « plus » verifier, lingref rules); only credible, consequential evidence is actionable.
- Never covered: confirmed critical defects, words missing or substituted, wrong numbers, rule-violating liaisons and
  homographs, approved-name gaps, « plus » failures, assessment sounds automation cannot judge (sound forms, phonemes),
  missing authentic sounds, human refusals or doubts, missing evidence. These are corrected, replaced, or the activity /
  lesson is excluded — never the whole release.

## Risk-based audio acceptance (owner directive 2026-12-11, binding)

- Exhaustive manual listening of ordinary narration is no longer required. Ordinary, non-critical audio that passes
  the automated checks is AUTO_ACCEPTED for publication eligibility; the owner accepts minor residual prosody or
  pronunciation imperfections in such audio, corrected later through versioned updates.
- Automated checks: words (transcription confirmed by phones), phones in context, numbers and ordinals, approved names,
  mandatory and forbidden liaisons, final consonants, « plus » / tous / six / dix / huit / fils and other sensitive
  words, signal (silence, truncation, saturation, loudness, rate) and integrity (sha256, version identity). A correct
  transcription alone never proves pronunciation.
- Human listening is reserved for critical exceptions: taught phonemes, syllables and letters; minimal pairs and sound
  discrimination; authentic sounds used for assessment; pronunciation that decides the answer; defects automation
  cannot resolve; disagreeing checks; refused recordings without an acceptable replacement; missing automated evidence.
- Known defects are corrected first by targeted, bounded regeneration. Known classifier limits stay documented (short
  parasitic /s/, /s/ vs /z/, six/dix finals, « plus » outside its dedicated verifier).
- States HUMAN_ACCEPTED / AUTO_ACCEPTED / HUMAN_REVIEW_REQUIRED / REGENERATION_REQUIRED / BLOCKED are bound to sha256.
  AUTO_ACCEPTED is never a listening event and never pedagogical approval, rights clearance or deployment authorization.
  Unplayed human decisions are never counted as listening. Details: `docs/v2-phase09a1/AUDIO-ACCEPTANCE-POLICY.md`.

## Owner pronunciation decisions (2026-12-08, binding)

- **Phonological awareness: say the phoneme, not the letter name.** CH in « chat » = /ʃ/. « cé, ache » only when the
  activity teaches letter names. S as a phoneme or snake imitation = sustained /s/, never « ès-ès-ès ». « Chut ! » = /ʃyt/.
- **Affirmative quantity comparison** (« Quel groupe contient le plus de coquillages ? ») = /plys/, final S audible.
- **No blanket rule for « plus ».** Keep correct context-dependent pronunciation and legitimate variation (negation
  « ne… plus », « il n'y en a plus » = [ply]; comparatives and additions by context). Apply the same contextual
  approach to numbers (« cinq » keeps /k/), liaisons, elisions, punctuation pauses, minimal pairs and other sensitive
  sounds. Every rule carries a regression test in `tools/audio-prep`.
- Sustained phonemes and real sounds that the synthesis voice cannot hold are produced from authorized adult
  recordings or clearly licensed free sources; a free licence or a downloadable model is **not** a rights clearance.
- Voice B is the provisional candidate only, not an approved production voice.

## Phase 01 owner requests

These five requests are transcribed from the owner brief. Exact notes, dates, roles, A/B orders and hashes require the original JSON export.

| ID | Owner request | Candidate treatment |
| --- | --- | --- |
| `ui.tuto.3` | Clear pronunciation with no liaison between « sais » and « utiliser ». | Remove the synthesized [z] at that boundary. OQLF excludes this liaison for the second person singular present ending in s. |
| `fb.retry.1` | Remove the intrusive [t] between « Essaie » and « encore ». | Retrained phonemizer already gives contiguous vowels with no [t]. The WAV needs listening review. |
| `lib.gs01` | Natural short pause after « moins » in « Plus, moins ou autant ? ». | Add the pause marker only in synthesis. Compare length and naturalness orally. |
| `gs01.q1` | Pronounce the final s in « le plus de coquillages ». | Candidate targets [plys]; compare with the default [ply] in context. |
| `gs01.q4` | Pronounce the final s in « le plus de coccinelles ». | Same requested [plys] target. Apply the same contextual judgment to both prompts. |

The OQLF documents both context and prominence in the pronunciation of *plus*. A qualified French-fluent reviewer should select the natural, intelligible form in both complete questions. [OQLF pronunciation of plus](https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus)

## Production candidate and import controls

Evaluate the Hi-Fi TTS reader 92-derived Piper SIWIS voice first. The checkpoint report binds the exact model and config, records SIWIS and Hi-Fi TTS source/attribution, and identifies separate engine, checkpoint, performer and output rights checks. The Lessac variant is limited to local evaluation. Local batch synthesis and delivered media incur no speech calls at runtime. If rights or pronunciation remain unresolved, evaluate a released adult recording for the required delivery scope. Do not advance to full library generation before the voice decision and applicable rights review. [Checkpoint](https://huggingface.co/rhasspy/piper-voices/commit/cf910fb59f1d79ab3b625a63993a108751c6c25d) · [SIWIS](https://doi.org/10.7488/ds/1705) · [Hi-Fi TTS](https://www.openslr.org/109/) · [Piper licence guidance](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md)

Acquire the original export privately and preserve its SHA-256. Validate envelope, unique keys, roles/date, decisions and exact notes, independently hash runtime and reference files, and check composite A/B digests against ordered rendition hashes and the saved preferred voice ID. Import into a clean browser profile and compare the per-kind counts with the independent enumeration. Preserve the raw input separately from the redacted report. Exclude stale or invalid decisions from accepted counts. Never remap an old acceptance to a regenerated candidate. [Local comparison and manifest](docs/v2-phase01-r2/audio-corrections/README.md)

The December 3 owner export is now verified. The original notes, tags, scopes, dates and exact runtime hashes for the five regeneration requests are indexed in the [verified import receipt](docs/v2-phase01-r2/evidence/completion/owner-audio-import.json). The displayed transcripts retain original spelling.

## Production rights review update

- **Engine.** The local synthesis used the GPL-3.0-or-later Piper engine. The deployment design serves rendered audio and keeps the engine out of the product runtime. A distribution containing the engine needs its own compliance review. [Piper licensing](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md)
- **Recorded inputs.** SIWIS and Hi-Fi TTS state CC BY 4.0. Hi-Fi TTS identifies its LibriVox-derived reader 92 as Cori Samuel. Record both attribution chains, their licence links and the synthesis/transformation notice. [SIWIS](https://doi.org/10.7488/ds/1705) · [Hi-Fi TTS](https://www.openslr.org/109/) · [Dataset paper](https://www.isca-archive.org/interspeech_2021/bakhturina21_interspeech.html)
- **Checkpoint.** The Piper maintainer explicitly lists the retrained `fr_FR-siwis-medium` training chain in its commercial-use dataset table. The page also says the project grants no licence over individual voice models. The pinned checkpoint release and its repository licence metadata are positive provenance. Confirm the checkpoint grant and the applicable terms for selected distribution with the maintainer or appropriate rights reviewer. [Piper commercial-use inventory](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) · [Pinned checkpoint](https://huggingface.co/rhasspy/piper-voices/commit/cf910fb59f1d79ab3b625a63993a108751c6c25d)
- **Performers and output.** The dataset licences establish terms for the recordings. The reviewed primary material does not establish a separate performer/voice-likeness clearance for Teka’s intended markets or a product-specific generated-output clearance. Keep publication approval open. Avoid implying either performer's participation in or endorsement of Teka. The Lessac-derived runtime voice remains local evaluation only. A French adult recording with a written release is the fallback if needed.

## Follow-up owner listening export

The second export, timestamped 19:55:12 UTC on 3 December 2026, matched all 92 rows and 102 audio files. It recorded five accepted corrected candidates, five A/B preferences for the retrained Hi-Fi SIWIS voice and one tie, two accepted references and one reference marked to regenerate. Sixty-six older runtime clips were accepted and twelve were marked to regenerate. Five of those twelve have an accepted corrected candidate under a separate key and digest. Seven other runtime clips remain marked for regeneration. Retain both exports with their timestamps and provenance. The five candidate rows have an empty per-row role, preserved as entered, under an export supplied by the owner. This evidence records listening decisions for exact bytes. Production voice clearance, qualified French validation where required and any later integration remain separate gates. [Verified follow-up receipt](docs/v2-readiness/listening-followup-receipt.json)
