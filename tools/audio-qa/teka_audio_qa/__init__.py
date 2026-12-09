"""TEKA Audio QA (Phase 08): local, offline, automated French narration QA.

Layers (each reviewable on its own; nothing here ever sends audio anywhere):
  inventory.py   lesson sources -> narration items (lesson, activity, role, class, text, media id@version, sha256, file)
  expect.py      expected pronunciation behind ONE interface: expect(text, grade) -> JSON (lingref when it lands; until
                 then the existing teka_audio planner run in the toolbox container = single-variant adapter)
  phoneset.py    phoneme-model phone set <-> IPA (one documented table) and phone-class confusability
  textnorm.py    French text normalisation for word comparison (numbers spelled out per teka_audio.numbers)
  asr.py         whisper.cpp (whisper-cli, Metal) word transcription
  phonrec.py     wav2vec2 CTC phoneme recognition + CTC forced alignment (localisation / durations only)
  acoustic.py    ffmpeg (integrity, EBU R128, true peak) + numpy/parselmouth (silence, clipping, pauses, f0, rate)
  compare.py     word diff (missing/extra/substituted/repeated/truncated) and phone diff vs expected variants
  decide.py      findings -> AUTO_PASS / AUTO_FAIL / HUMAN_REVIEW_REQUIRED / UNVERIFIED (config/thresholds.json)
  batch.py       resumable batch with a content-addressed cache
AUTO_PASS is never human approval: listening, educator, rights and production-eligibility statuses stay separate.
"""

PIPELINE_VERSION = "teka-audio-qa/0.1.0"
