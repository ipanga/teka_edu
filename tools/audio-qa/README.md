# TEKA Audio QA (Phase 08)

Local, offline, automated QA of French narration. It analyses audio and writes reports; it never changes a media
store, never sends audio anywhere and never approves anything: **AUTO_PASS is not a human approval**. Listening,
educator, rights and production-eligibility statuses stay separate.

Why a separate `tools/audio-qa/` (and not inside `tools/audio-prep/`): the analysis needs host packages (torch,
transformers, Metal whisper.cpp) that the offline toolbox container does not have, while expectations and corrected
renders must keep using the existing container pipeline. So `tools/audio-qa` reuses `tools/audio-prep/teka_audio`
(planner, rules, numbers, render, store) unchanged, through `scripts/run-toolbox.sh` (container, `--network none`)
and by import of its pure modules on the host.

## Install (reproducible; models outside Git)

```sh
M=/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models
brew install whisper-cpp ffmpeg                       # whisper.cpp 1.9.6, ffmpeg 9.1 (see TOOLS-AND-LICENSES.md)
/opt/anaconda3/bin/python3.13 -m venv $M/venv         # interpreter only; packages from PyPI, no conda channel
$M/venv/bin/pip install -r tools/audio-qa/requirements.lock.txt
# models, pinned revisions, verify sha256 afterwards (SHA256SUMS in each folder)
mkdir -p $M/whisper && curl -L -o $M/whisper/ggml-large-v3-turbo-q5_0.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin
# sha256 394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2
R=dc60fc6e146a5883d2884a5dca3330f1a7128abd; mkdir -p $M/wavlm-fr-phoneme
for f in config.json preprocessor_config.json tokenizer_config.json vocab.json added_tokens.json special_tokens_map.json model.safetensors; do
  curl -L -o $M/wavlm-fr-phoneme/$f https://huggingface.co/imenba6/wavlm-large-fr-phoneme-recognition/resolve/$R/$f; done
# model.safetensors sha256 120295ef557635e3edaf413314d1d255fa96f05eb2cb90c5596c873d3bff4201
```
The toolbox image `teka-audio-prep:07b` must exist (Phase 07-B); nothing is pulled.

## Run

```sh
cd tools/audio-qa; PY=/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models/venv/bin/python
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa
python3 -m unittest discover -s tests -t .                      # pure tests (also with $PY)
# calibration (owner §6): benchmark set, split fixed before tuning
python3 scripts/human_labels.py $EV/calibration/human
python3 scripts/make_calibration_spec.py <repo> $EV/calibration/controlled
scripts/run-toolbox.sh $EV/calibration/controlled python -I /qa/scripts/render_controlled.py /out/spec.jsonl
$PY -m teka_audio_qa.calibrate prepare $EV/calibration/work
scripts/run-toolbox.sh $EV/calibration/work python -I /qa/scripts/expect_batch.py /out/expect-in.jsonl /out/expect-out-lingref.jsonl
$PY -m teka_audio_qa.batch $EV/calibration/work/items.jsonl $EV/calibration/work   # raw model evidence only
$PY -m teka_audio_qa.calibrate derive $EV/calibration/work --write   # ranges from human-accepted files only
$PY -m teka_audio_qa.calibrate evaluate $EV/calibration/work calibration   # then heldout, once
# batch (owner §9), resumable (re-run the same command; cached evidence is reused by key)
$PY scripts/make_batch_items.py <repo> $EV/batch
scripts/run-toolbox.sh $EV/batch python -I /qa/scripts/expect_batch.py /out/expect-in.jsonl /out/expect-out-lingref.jsonl
$PY -m teka_audio_qa.batch $EV/batch/items.jsonl $EV/batch
$PY scripts/summarize.py $EV/batch <repo>/docs/v2-phase08/audioqa
```
Long runs: wrap in `nohup … ; echo exit=$? > $EV/receipts/<name>.exit` and check the receipt before re-running.

## Pipeline per file

(A) words: whisper.cpp large-v3-turbo (no prompt, French, beam 5) vs the canonical text, both normalised by
`textnorm` (numbers spelled out with `teka_audio.numbers`); transcriber spelling/homophone differences are ignored.
(B) phones: WavLM French CTC phones vs the expected pronunciation (`expect.py`: `teka_audio.lingref.expect` with
acceptable variants, liaison classes, pauses and human-review forms; `BACKEND = "planner"` keeps the older adapter). Phone set table: `docs/v2-phase08/audioqa/PHONESET.md`.
(C) CTC forced alignment of the expected phones (localisation and durations only). (D) FFmpeg integrity + EBU R128
+ true peak, clipping, silences, edges, clicks in silence, Praat f0, speaking rate, pauses at expected boundaries.
`decide.py` turns evidence into findings and a status with `config/thresholds.json` (derived ranges, recorded).
Two layers: `batch.py` stores RAW model evidence (whisper words, recognised phones, CTC emissions as float16 .npy),
keyed by audio sha256 + whisper model/version + phone-model revision + pipeline version; `evaluate.py` derives
word/phone diffs and forced alignment from that evidence + the expectation (no model load) and `decide.py` decides.
A new expectation, rule version or threshold never re-runs the models. Decision key: raw key + canonical text + expectation fingerprint + rule version + threshold-config sha256.
