"""eSpeak NG 1.52 (Debian package in the toolbox image) provider: EVALUATION ONLY.

Formant synthesis: robotic timbre, not a candidate narrator for 3-6 year olds. Kept to (a) cross-check the phonemizer
bundled in Piper against the distribution CLI and (b) give the owner one reference sample. Deterministic.
Phoneme input uses espeak's own [[...]] Kirshenbaum syntax, which is NOT IPA; synthesize() therefore accepts text only.
"""
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

from .base import TTSProvider


class EspeakProvider(TTSProvider):
    id = "espeak-ng"

    def __init__(self, voice="fr+f3", speed=140):
        self.voice, self.speed = voice, speed

    def describe(self):
        v = subprocess.run(["espeak-ng", "--version"], capture_output=True, text=True).stdout.strip()
        return {"provider": "espeak-ng", "engine": v, "voice": self.voice, "speedWpm": self.speed,
                "status": "evaluation only: formant voice, not a narrator candidate"}

    def phonemize(self, text):
        out = subprocess.run(["espeak-ng", "-v", "fr", "--ipa=3", "-q", text], capture_output=True, text=True).stdout
        return [" ".join(out.split())]

    def inventory(self):
        return None

    def synthesize(self, text, settings):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "e.wav"
            subprocess.run(["espeak-ng", "-v", self.voice, "-s", str(self.speed), "-w", str(p), text], check=True)
            with wave.open(str(p)) as f:
                rate = f.getframerate()
                x = np.frombuffer(f.readframes(f.getnframes()), "<i2").astype(np.float64) / 32768.0
        return x, rate, {}
