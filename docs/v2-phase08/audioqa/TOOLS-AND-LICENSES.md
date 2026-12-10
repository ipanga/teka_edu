# TEKA Audio QA: tools, models and licences (Phase 08)

Checked 2026-12-09. Everything runs locally and offline on the Apple M2 Pro (16 GB). No audio is sent anywhere; no
paid service, cloud or hosted inference endpoint is used. Model files live in
`/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models/` (never in Git). Licence facts below were read from the
URLs given (HF API `https://huggingface.co/api/models/<id>?blobs=true`, raw vocab/config files, upstream LICENSE files).

## 1. QA tools and models (used to ANALYSE audio; nothing of them is shipped in the app or in an audio asset)

| Component | Version / revision | Size on disk | Licence | Role |
|---|---|---|---|---|
| whisper.cpp (`whisper-cli`, Homebrew formula `whisper.cpp`) | 1.9.6 (bottle), Metal | Cellar ≈ 145 MB together with ffmpeg and all dependencies below | MIT (ggml authors) | independent word transcription |
| Whisper weights `ggml-large-v3-turbo-q5_0.bin` | `ggerganov/whisper.cpp` @5359861c739e955e79d9a303bcbc70fb988958b1, sha256 `394221709cd5ad1f…ffa7e2` | 574,041,195 B | MIT (OpenAI Whisper code + weights) | chosen model (benchmark §3) |
| `imenba6/wavlm-large-fr-phoneme-recognition` | @dc60fc6e146a5883d2884a5dca3330f1a7128abd, `model.safetensors` sha256 `120295ef557635e3…bff4201` | 1,262,032,124 B | MIT (model card). Base `microsoft/wavlm-large`: the card has no licence field; its README points to the UniSpeech LICENSE (**not verified here**). Training data Common Voice FR 19 (CC0), labels = automatic espeak fr-fr G2P | French phoneme recognition (CTC) + CTC forced alignment |
| FFmpeg / ffprobe (Homebrew `ffmpeg`) | 9.1 | (in the 145 MB above) | GPL-3.0-or-later build | decode, integrity, EBU R128 loudness, true peak |
| Python venv (Anaconda's CPython 3.13.9 interpreter, packages from **PyPI only**, no conda channel) | `tools/audio-qa/requirements.lock.txt` (torch 2.9.1, torchaudio 2.9.1, transformers 4.57.3, praat-parselmouth 0.4.6, soundfile 0.13.1, numpy 2.3.5) | 725 MB | torch/torchaudio BSD-3-Clause; transformers Apache-2.0; numpy BSD; soundfile BSD-3 | runtime for the phone model and prosody |
| praat-parselmouth (bundles Praat 6.1.38) | 0.4.6 | in venv | GPL-3.0-or-later (Parselmouth); Praat GPL (2-or-later for most sources) | f0 / prosody |
| torchaudio `forced_align` / `merge_tokens` | 2.9.1 | in venv | BSD-2/3 | CTC alignment (2.9 docs show a deprecation banner; still present and documented in 2.11 stable) |
| Existing toolbox image `teka-audio-prep:07b` | unchanged | 1.03 GB (already present) | per its README: Piper GPL-3.0, espeak-ng GPL-3.0 | expectations (planner/espeak) and controlled calibration renders |

Homebrew installs made by this stream (2026-12-09, `brew install whisper-cpp ffmpeg`, log
`…/phase08/audioqa/logs/brew-install.log`): whisper.cpp 1.9.6, ffmpeg 9.1 and dependencies libomp 23.1.7, ggml 1.2.0,
llama.cpp 1.1.1, sdl3 3.4.22, sdl2-compat 2.32.74, dav1d 1.5.5, mpg123 1.34.1, lame 4.0, libvmaf 3.2.1, libvpx 1.17.0,
opus 1.6.1, svt-av1 4.3.0, x264 r3222, x265 4.3; upgraded ca-certificates 2026-12-03 and openssl@4 4.1.1.
Justification: no host ffmpeg/whisper existed; Metal whisper needs the host binary (Docker has no GPU on macOS).

Models downloaded then deleted after the benchmark (abandoned): `ggml-small-q5_1.bin` (190 MB, sha `ae85e4a9…`),
`ggml-medium-q5_0.bin` (539 MB, sha `19fea4b3…`). Model files kept: 1.84 GB (budget 6 GB).

## 2. Evaluated, not installed

| Candidate | Licence | Why not installed |
|---|---|---|
| Montreal Forced Aligner 3 + French MFA acoustic model v3.0.0 + French MFA dictionary v3.0.0 | MFA MIT; model and dictionary CC BY 4.0 (model trained on Common Voice FR 16.1, GlobalPhone FR, African-accented French) | conda/Kaldi install of several GB on a disk 87 % full; Anaconda default channels carry their own terms; the dictionary merges œ̃ into ɛ̃; alignment here is only for localisation and durations, and the CTC alignment from the phone model already gives 20 ms phone boundaries on the same emissions. Re-evaluate only if 20 ms boundaries prove insufficient. |
| `facebook/wav2vec2-xlsr-53-espeak-cv-ft` | Apache-2.0 | 1.26 GB, multilingual output (can emit non-French phones), no ɥ; would duplicate the WavLM model. |
| `Cnam-LMSSC/wav2vec2-french-phonemizer` (v1, 378 MB) | card MIT, but base `wav2vec2-base-fr-voxpopuli-v2` is CC BY-NC 4.0 | non-commercial inheritance risk. v2 is CC BY-NC 4.0 outright. |
| `hugofara/wavlm-base-plus-phonemizer-fr-it` | Apache-2.0 | bilingual FR/IT vocabulary (95 tokens); kept as the lighter fallback if RAM becomes a problem. |

## 3. Benchmark on this Mac (whisper.cpp, 87 files, 368 s of audio, run concurrently with a CPU render job)

`docs/v2-phase08/audioqa/bench-whisper.json` (script `tools/audio-qa/scripts/bench_whisper.py`):

| Model | Wall | RTF | Peak RSS | WER on human-accepted (38) | WER on clean renders (49) | word-level controlled errors found |
|---|---|---|---|---|---|---|
| small-q5_1 | 35 s | 0.061 | 559 MB | 12.7 % | 11.9 % | drop 8/8, repeat 8/8, truncate 7/8 |
| medium-q5_0 | 89 s | 0.156 | 1167 MB | 9.1 % | 9.6 % | same |
| **large-v3-turbo-q5_0** | 109 s | 0.190 | 895 MB | **8.4 %** | **6.3 %** | same |

WER here is mostly transcriber spelling (homophones, plural -s, onomatopoeia), not speech errors; that is why word
findings must be corroborated by the phone track before they can fail a file (see `CALIBRATION.md`).
Phone model: load 6.5 s, ≈ 0.35 s per 7 s clip on MPS.

## 4. Production audio assets (distinct from the tools above)

The QA toolchain reads assets and writes reports; it does not change, embed or relicense them. Asset rights stay as
recorded elsewhere and remain open gates: lesson narration = Piper (GPL-3.0 engine, not shipped) + `fr_FR-siwis-medium`
checkpoint (SIWIS and Hi-Fi TTS recordings CC BY 4.0; checkpoint grant and performer/voice-likeness clearance OPEN,
`TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md`, `docs/v2-phase06/RIGHTS-EVIDENCE.md`); real sounds = per file (CC0, public
domain, CC BY / CC BY-SA with attribution and share-alike), gate G4 open. Controlled calibration renders made by this
stream are labelled NOT FOR PRODUCTION and live only in `…/phase08/audioqa/calibration/controlled/`.

## Phase 08.2 identity record (2026-12-10)

No commit pins the models or the Python environment. They were re-hashed for Phase 08.2: see
`docs/v2-phase08.2/MODEL-IDENTITIES.json`, which lists every file under `whisper/` and `wavlm-fr-phoneme/`.

| Item | Identity |
|---|---|
| `ggml-large-v3-turbo-q5_0.bin` | sha256 394221709cd5ad1f… (unchanged from the row above) |
| `model.safetensors` | sha256 120295ef557635e3… (unchanged) |
| venv `pip freeze` | sha256 8378121019b51b7f… (Python 3.13.9, 30 packages) |
| `whisper-cli` binary | sha256 f7fd7383fc273ff5… |

A change to any of these invalidates the Phase 08 / 08.2 measurements and calibrations.
