"""Replaceable TTS providers. A provider phonemizes text and turns a phoneme string into audio.

Interface (duck-typed, see base.TTSProvider):
  id                      short id stored in provenance
  describe() -> dict      engine, versions, model/config sha256, phonemizer, determinism policy
  phonemize(text) -> list[str]   one phoneme string per sentence (espeak-ng IPA for the current providers)
  inventory() -> set[str]        phoneme symbols the voice accepts (overrides must stay inside it)
  synthesize(phonemes, settings) -> (float64 numpy array in [-1, 1], sample_rate, meta dict)
"""
