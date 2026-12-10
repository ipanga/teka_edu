# TEKA French Speech Engine: architecture (Phase 08.2, speech stream)

Status: DRAFT by the speech stream (Claude Code), branch `claude/v2-p082-speech`. Self-review only: nothing here is an
independent review, a listening result or an approval. V2 stays disabled; nothing was published or deployed.

## 1. Purpose

Prevent pronunciation errors at synthesis time instead of finding them afterwards. The engine extends the existing
pipeline (`tools/audio-prep/teka_audio`). It is not a parallel system: the 88 lingref rules stay the reference engine
and the `teka-rules` registry stays the synthesis rule set.

## 2. Layers

Each layer is a separate, reviewable artefact. The displayed lesson text never changes.

| # | Layer | What it holds | Where |
|---|---|---|---|
| 1 | Original text | Displayed lesson text, verbatim (NFC) | lesson JSON `…Fr`; `text.py` keeps offsets |
| 2 | Normalized spoken text | Digits, ordinals and narration markup resolved for speech only (`{lettre:}`, `{phoneme:}`, `{son:}`, `{imitation:}`, `{pause:}`, `{ipa:}`) | `numbers.py`, `markup.py` (`to_planner_input`, `strip(markup) == display` asserted) |
| 3 | Grammatical/semantic context | Per-occurrence context class and features (neighbours, clause negation, pause, sentence end, multiple occurrences) | `plusctx.py` for « plus »; `rules.Context` for every rule |
| 4 | Expected phoneme sequence | Rule decision per word occurrence, with rule id, sources and versioned registry; explicit per-occurrence overrides via `{ipa:…|word}` | `rules.py`, `config/pronunciation-rules.json` (teka-rules/2026.12.10-p082.1), `config/lexicon.json`, `config/plus-policy.json`, `config/plus-owner-statements.json` |
| 5 | Prosody and pauses | Chunks split at pedagogical boundaries, exact silences per grade, terminal punctuation kept per chunk | `plan.py`, `config/pauses.json`; presets proposal in `config/prosody-presets.json` |
| 6 | Voice parameters | Voice model and config sha256, length/noise scales per grade, seed | `config/voice-profiles.json` (`siwis-07b-poc`, unchanged) |
| 7 | Generated audio | Bytes, provenance, exact phoneme IDs per chunk, ID sha256, per-ID sample counts (alignment), trim offset | `render.py` + `providers/piper_provider.py` + `phonctl.py` |
| 8 | Independent acoustic verification | Owned by the verifier stream (`claude/v2-p082-verifier`). This stream only defines the interface | `speech_state.py` `VERIFIER_INTERFACE` |

## 3. State model of one occurrence

Code: `tools/audio-prep/teka_audio/speech_state.py`; tests: `tests/test_p082.py::SpeechStateModel`.

```
expectation_established -> intended_phonemes_verified -> audio_generated
   -> acoustic_pass | acoustic_uncertain | acoustic_fail     (verifier only)
   -> human_review_done                                    (owner export import only)
   -> production_approved                                  (owner only; needs « accepter » on the same sha256)
```

- No state can be skipped.
- Each state has one actor:
  - speech: the first three states;
  - verifier: the acoustic states;
  - owner-export import: `human_review_done`;
  - owner: `production_approved`.
- A state is bound to one sha256. New bytes start again at `audio_generated`.
- Nothing transfers between files. An acceptance never applies to a regenerated file.
- **Wired into real records** (fresh review, 2026-12-10). Tools call the entry point of their own role, so the actor is
  fixed by the function and not passed by the caller:
  - speech: `speech_expectation`, `speech_intended_verified`, `speech_generated`;
  - verifier: `verifier_acoustic`;
  - owner-export import: `owner_review_import`.
  - Production approval has no tool entry point: it is a human gate.
- `regen_decide.py` builds one record per « plus » occurrence: the speech steps from the render manifest, the acoustic
  step from the verifier's `plus-decisions.jsonl`.
- `bind-regen.py` replays every stored history with `replay()`. It refuses tampered, wrong-actor or other-bytes records
  and binds only occurrences in an acoustic PASS or UNCERTAIN state.

## 4. Direct phoneme control in Piper (verified on the pinned env)

| Fact | Evidence |
|---|---|
| Installed engine: `piper-tts` **1.5.0** (`/py`, the pinned env `evidence:v2-january-2027/audio-ws/py`), espeak-ng 1.52.0.1 bundled bridge, onnxruntime 1.32.0 | `piper_tts-1.5.0.dist-info/METADATA`; `docs/v2-phase07b/audio/PIPER-CAPABILITIES.md` |
| Raw phoneme blocks `[[ … ]]` **exist in 1.5.0** (`voice.py` `_PHONEME_BLOCK_PATTERN`). The characters are appended as phonemes with `strip()`, no validation | read in `/py/piper/voice.py` lines 202-283 |
| `phonemes_to_ids` drops a symbol missing from `phoneme_id_map` with only a log warning | `/py/piper/phoneme_ids.py` |
| Alignment: the `w_ceil` tensor can be exposed in memory (`patch_voice_with_alignment.add_alignment_output`). Values are **frames**; piper multiplies them by `hop_length` (256) | `/py/piper/voice.py` 520-531 |

TEKA does not use `[[ ]]`. The planner builds the complete phoneme string of a whole prosodic unit (one chunk = a
sentence or a pedagogical segment). It keeps espeak-ng's in-context phonemes for every word and replaces only the
words a rule or an explicit override decides. The provider then feeds **phoneme IDs directly** to the ONNX session.

There is no isolated-word splicing and no respelling. The narrator voice is unchanged.

The adapter added in 08.2 (`phonctl.py`, `PiperProvider.synthesize`, `render.py`):

1. **Independent encoding.** `encode_ids` re-implements piper's encoding:
   - BOS, then PAD;
   - then (id, PAD) for each symbol, with known vowel clusters merged;
   - then EOS.

   Any symbol outside the voice map is **refused** (`PhonemeControlError`). Piper would have dropped it silently.
2. **Assertion.** Piper's own `phonemes_to_ids` output must equal the independent encoding, otherwise the render stops.
   This covers a dropped symbol or a changed cluster merge.
3. **Decisions present.** Every rule decision or explicit override of the chunk must equal, as **whole tokens** and in
   order, the phoneme tokens actually encoded (`phonctl.align_words`).
   - Hyphenated words span several tokens; a HIATUS-NASAL-JOIN token holds two words.
   - It is never a substring search: until the fresh review of 2026-12-10, a requested « ply » passed when « plys » was
     encoded.
   - A discarded override raises `DiscardedOverride`. Examples: a decision skipped inside an elided group, or a form lost
     in the mapping fallback.
   - Occurrence ID spans use the same alignment.
   - Corpus check (`probe/check_alignment.py`): 61,403 words in 13,071 chunks, 0 unplaced, 0 discarded, 295/295 « plus »
     on their exact token.
   - The probe module `acoustics.py` (07-B.1 diagnostics, not production) asserts its IDs the same way.
4. **Recorded.** Each speech chunk's timeline entry in the provenance stores:
   - `phonemeIds` (the exact sequence fed to the model) and `phonemeIdsSha256`;
   - `decisionsChecked` and `trimCutSamples`;
   - with alignments enabled, `samplesPerId`. From these the time span of any occurrence in the final file is computed
     (`occurrence_id_spans`).
5. **Audio unchanged.** Exposing the alignment output does not change the audio bytes. This was checked in every
   challenge run (same sha256 with and without) and by test `test_alignment_output_does_not_change_audio`.
6. **Version.** `PIPELINE_VERSION` is `teka-audio-prep/0.8.2-a`. Earlier renders are not affected; their provenance
   simply lacks the new fields.

### Phrase-final [ply] and the added [s] (verifier report, 2026-12-10)

The verifier measured 70-265 ms of [s]-like frication in renders that *requested* a phrase-final [ply]. This is the
07-B.1 finding (`evidence:phase07b1/audio/diagnostics/plus-hiss.txt`): the siwis model learned « plus » with a sounded
[s] at the end of a group.

- **The ids fed are exactly the request.** They end in `p _ l _ y _ . _ $`. No [s] id is present, and there is no
  padding defect: the challenge manifest records the tail ids of every probe render.
- **This is a model prior, not an adapter fault.**
- **Measured fixes.** `plyː` (lengthened vowel) and `plˌy` (secondary stress) gave 0 ms of hiss in 12 seeds × 3 grades ×
  5 contexts (07-B.1).
- **The pipeline already applies one.** It writes `plyː` for a group-final [ply] (negation, « non plus »;
  `PLY_GROUP_FINAL`).
- **Re-measured in this challenge run.** The probe `finalPlyProbe` in `challenge-manifest.json` uses 6 seed bases × 3
  grades and 7 endings: `ply.`, `plyː.`, `plˌy.`, `ply,`, `ply…`, plus `plys.` and `vy.` as controls. See
  AUDIO-CORRECTION-REPORT.md §2.
- **A trailing pause or continuation token is not a fix.** The 07-B.1 data shows the hiss persists before a comma
  (130-200 ms).

## 5. Voices

- The selected narrator stays `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`.
- No other voice was rendered in 08.2. The siwis inventory realizes [y], [s], [z] and the requested ids; the remaining
  defect is the prior above, which has a measured workaround.
- An evaluation of other free French Piper voices was therefore **not started**. The 07-A evaluation-only voice upmc
  « jessica » keeps its licence question (CC BY-SA 4.0 dataset).
- Any change of narrator needs the owner's approval.

## 6. Asset categories kept separate

- **Animal sounds** are `{son:}` slots: licensed real recordings, never synthesized.
- **Isolated sustained phonemes** are `{phoneme:}` slots: a recording, or a DSP stand-in that is labelled as such.
- **Narrator imitations** are `{imitation:}`, labelled as imitations.

These categories are unchanged in 08.2. A letter name (« S » [ɛs]) is a `{lettre:}` and is never a sustained /s/ (see
PRONUNCIATION-RULES.md).

## 7. Files

- Code: `/Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep/teka_audio/`:
  - `phonctl.py`, `plusctx.py`, `speech_state.py`;
  - `plus_inventory.py`, `challenge.py`, `selective.py`, `versions.py`, `ledger_p082.py`;
  - `providers/piper_provider.py`, `render.py`, `rules.py`, `plan.py`.
- Config: `/Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep/config/`:
  - `plus-policy.json`, `plus-owner-statements.json`;
  - `pronunciation-rules.json`, `lexicon.json`, `lingref/rules.json`.
- Tests: `/Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep/tests/test_p082.py`.
