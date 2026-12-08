# Piper, eSpeak NG and FFmpeg: verified capabilities (Phase 07-B, 2026-12-08)

Everything marked **verified** was run on this machine in the offline toolbox container
(`tools/audio-prep/run-docker.sh`, `--network none`) against the pinned lesson environment. Evidence files are in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio/capabilities/` (each run has a log and an
`*-exit.txt` receipt). **Assumed** means read in documentation or source but not exercised.

## Environment

| Item | Value | Status |
| --- | --- | --- |
| Engine | `piper-tts` 1.5.0 (`/py`, mounted read-only from `evidence:v2-january-2027/audio-ws/py`), onnxruntime 1.32.0, numpy 2.5.5, Python 3.12.16 | verified (`probe.log`) |
| Phonemizer | espeak-ng **1.52.0.1** compiled into `piper/espeakbridge.so` (sha256 `9455cb41…799a`, version string found in the binary), data in `piper/espeak-ng-data` | verified |
| Voice | `fr_FR-siwis-medium` hifi92 fine-tune `cf910fb`; `voice.onnx` `b1d946fd…63ef`, `voice.onnx.json` `df814aa3…fc37` (hash-checked before every synthesis) | verified |
| Toolbox image | `teka-audio-prep:07b` (`sha256:6ad8c743…2d27100`) from `python:3.12-slim@sha256:5b5fe805…6ec15016` + Debian `espeak-ng 1.52.0+dfsg-5`, `ffmpeg 7:7.1.6-0+deb13u1`, pip `onnx 1.19.1` (Dockerfile `tools/audio-prep/docker/Dockerfile`; built once with network, every run offline) | verified (`logs/docker-build.log`) |

## Piper facts

| Capability | Result | Evidence |
| --- | --- | --- |
| CLI options | `-m -c -i -f -d --output-dir-naming --output-raw -s --length-scale --noise-scale --noise-w-scale --cuda --sentence-silence --volume --no-normalize --data-dir --debug`. No SSML, no pause markup | verified: `python -m piper --help` (`capabilities.json` → `cliHelp`) |
| Raw phoneme input `[[ ]]` | Works in the Python API and CLI (`PiperVoice.phonemize` splits on `\[\[.*?\]\]`). `Où y a-t-il le [[plˈys]] de bananes ?` → `u iʲ atil lə- plˈys də- banˈan?`. The upstream CLI doc ([CLI.md](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/CLI.md)) documents it the same way | verified (`rawPhonemeBlock`) |
| Unknown phoneme symbol | **Silently dropped** with only a log warning (`Missing phoneme from id map: ʤ`): ids identical to the input without it. The pipeline therefore refuses any symbol outside the voice's id map before synthesis (`UnknownPhoneme`) | verified (`unknownPhoneme`); test `test_unknown_override_symbol_refused` |
| `--sentence-silence` | Adds silence after each sentence except the last: 0 s → internal gap 410 ms, 0.6 s → 1,020 ms | verified (`cliSentenceSilence`) |
| Pauses inside one synthesis call | Only from punctuation in the phoneme stream; not controllable. One run (noise_w 0): comma ≈ 280 ms, colon ≈ 520 ms, period ≈ 250 ms, `,,,` ≈ 240 ms (repeating punctuation does **not** lengthen the pause), `...` ≈ 280 ms | verified, single run (`punctuationPauseInsideOneCall`) |
| `length_scale` | Linear on duration: 1.0 → 1.231 s, 1.1 → 1.335, 1.15 → 1.393, 1.2 → 1.440, 1.28 → 1.521 s (« Touche la tasse. ») | verified (`lengthScaleSeconds`) |
| `noise_scale`, `noise_w_scale` | Passed straight to the ONNX `scales` input | verified (source + runs) |
| Determinism | The graph has two **unseeded** `RandomNormalLike` ops (`/dp/RandomNormalLike`, `/RandomNormalLike`). Same input twice: different bytes unless `noise_scale = noise_w = 0`. With seeds written into those two ops **in memory** (model file untouched), a **fresh session** reproduces the same bytes; a second run in the same session does not | verified (`experiments.json` → determinism, `seed-probe.log`) |
| Alignments | `PiperVoice.load(include_alignments=True)` works when the `onnx` package is present (in-memory patch): per-phoneme sample counts | verified (`alignments`) |
| Sustaining a phoneme | `[[sːː]]` → the [s] lasts ≈ 0.16 s; `[[ʃːː]]` ≈ 0.17 s; `[[mː]]` ≈ 0.09 s (rest of the output is silence). The model cannot hold [s:], [ʃ:], [m:] for the 1-1.5 s a phoneme activity needs | verified (`experiments.json` → continuous) |

## eSpeak NG (phonemizer and voice)

| Capability | Result | Evidence |
| --- | --- | --- |
| Bundled vs distribution phonemizer | Identical phonemes on all 64 probe phrases (ignoring the `ʲ` glide mark that only the bundled bridge prints, and line/punctuation formatting) | verified (`tool-eval.json` → phonemizerBundledVsCli) |
| `[[ ]]` in the eSpeak CLI | eSpeak's own `[[ ]]` uses Kirshenbaum ASCII, **not** IPA; not used | assumed (eSpeak docs) |
| Known French defaults (relevant to the owner's comments) | `le plus de` → `ply`; `six et` → `sˈiz e`; `Tu sais utiliser` → `sˈɛz y…` (excluded liaison); `chut` → `ʃˈy` (no [t]); `sss` → `ˌɛsˌɛsˈɛs`; `ch` → `sˌeˈaʃ`; `rouge… Quelle` → `ʁˈuʒkɛl` (ellipsis glues words); `les mots en morceaux en` → `mˈoz ɑ̃ mɔʁsˈoz ɑ̃`; `Le I en` → `ˈiʲ ɑ̃`; `Recolle-les` → `ʁəkˈɔllˈe-`. Correct by default: `les enfants` `le-z ɑ̃fˈɑ̃`, `un adulte` `œ̃n adˈylt`, `deux arbres` `dˈøz ˈaʁbʁ`, `six billes` `sˈi`, `six oiseaux` `sˈiz`, `huit chats` `yˈi`, `les haricots` (no liaison), `Essaie encore` (no [t]), `cinq graines` `sˈɛ̃k ɡʁˈɛn` | verified (`capabilities.json` → phonemize; tests `PhonemizerBaseline`) |
| eSpeak NG as narrator | Formant voice (`fr+f3`): robotic, not a candidate for 3-6 year olds. One reference file only: `capabilities/espeak-ng-sample-U07.wav`. Not in the listening page | verified (rendered); quality judgment is the agent's, not a listening decision |
| `/ɥ/` symbol | espeak writes « huit » as `yˈit` (`y` before `i`), never `ɥ`. The sibling upmc model's training counts contain no `ɥ`: overrides use `y` to stay in the voice's training distribution | verified (phonemize + upmc `phoneme_counts`) |

## FFmpeg

| Use | Result | Evidence |
| --- | --- | --- |
| Loudness cross-check | `ebur128=peak=true` on all 60 page files vs the pipeline's BS.1770 code: max difference **0.30 LU**, true peak max difference 0.14 dB | verified (`tool-eval.json`); test `test_loudness_target_and_ffmpeg_crosscheck` (±1 LU) |
| Silence detection | `silencedetect` counts recorded beside the pipeline's own silence measure (`tool-eval.json`) | verified |
| Normalization / trimming in production | **Not used**: `loudnorm` is a dynamic or two-pass filter and `silenceremove` would make the chain harder to reproduce byte for byte. The pipeline applies one static gain (BS.1770-4 integrated -20 LUFS, true peak ≤ -1.5 dBTP) and its own trim with fixed margins, in Python, deterministically. FFmpeg stays the independent checker | decision (documented here) |

## Consequences for the pipeline

1. Phoneme overrides are safe **only** inside the voice's id map, and preferably inside espeak's own French output
   inventory. The provider enforces the first; out-of-distribution symbols are logged per chunk (`outOfDistribution`).
2. Pedagogical pauses are made as exact silence between separately synthesized chunks (not by punctuation tricks); the
   chunk keeps its punctuation for continuation or final prosody.
3. Clips are byte-reproducible (seeded in memory, fresh session per clip), so provenance can name the seed.
4. Phonemes that must be held, animal and real sounds cannot be produced by this model: they are `needs_recording`.
