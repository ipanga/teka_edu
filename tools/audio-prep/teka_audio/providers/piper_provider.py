"""Piper (piper-tts 1.5.0, VITS ONNX) provider.

Verified behaviour this provider relies on (docs/v2-phase07b/audio/PIPER-CAPABILITIES.md):
  * phonemization = espeak-ng 1.52.0.1 bundled in piper/espeakbridge.so;
  * unknown phoneme symbols are DROPPED with only a log warning -> we refuse them before synthesis;
  * the two RandomNormalLike ops in the ONNX graph are unseeded -> output differs run to run unless noise is 0.
    We seed them in memory (the model file is never modified) and open a fresh session per clip, which makes a
    clip byte-reproducible for the same plan, settings and seed (verified: seed-probe.log).
"""
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
import unicodedata

import numpy as np

from .base import TTSProvider


class PiperProvider(TTSProvider):
    id = "piper"

    def __init__(self, model, config, model_sha256, config_sha256, speaker=None, upmc_counts=None):
        import onnx  # measurement/seeding only, in-memory
        from piper import PiperVoice
        from piper.config import PiperConfig

        self.model_path, self.config_path = Path(model), Path(config)
        mbytes = self.model_path.read_bytes()
        cbytes = self.config_path.read_bytes()
        if sha256(mbytes).hexdigest() != model_sha256 or sha256(cbytes).hexdigest() != config_sha256:
            raise ValueError("voice model/config sha256 mismatch: refusing to synthesize")
        self.model_sha256, self.config_sha256 = model_sha256, config_sha256
        self.cfg = PiperConfig.from_dict(json.loads(cbytes))
        self._voice = PiperVoice.load(self.model_path, config_path=self.config_path)  # phonemizer + id map
        self._model = onnx.load_from_string(mbytes)
        self._rand = [n for n in self._model.graph.node if n.op_type.startswith("Random")]
        self.speaker = speaker
        self._session = None
        self._seed = None
        self.in_distribution = set(upmc_counts) if upmc_counts else None

    # -- interface --
    def describe(self):
        from piper import espeakbridge
        so = Path(espeakbridge.__file__)
        return {"provider": "piper", "engine": "piper-tts " + version("piper-tts"),
                "onnxruntime": version("onnxruntime"), "onnx": version("onnx"), "numpy": np.__version__,
                "phonemizer": "espeak-ng 1.52.0.1 (bundled piper/espeakbridge.so)",
                "espeakbridgeSha256": sha256(so.read_bytes()).hexdigest(),
                "model": self.model_path.name, "modelSha256": self.model_sha256, "configSha256": self.config_sha256,
                "sampleRate": self.cfg.sample_rate, "speaker": self.speaker,
                "randomOps": [n.name for n in self._rand],
                "determinism": "RandomNormalLike ops seeded in memory (seed + op index); fresh ONNX session per clip"}

    def phonemize(self, text):
        return ["".join(s) for s in self._voice.phonemize(text)]

    def inventory(self):
        return set(self.cfg.phoneme_id_map)

    def reset(self, seed):
        """Fresh seeded session: the next synthesize() calls are reproducible for this seed."""
        import onnx
        import onnxruntime
        for k, n in enumerate(self._rand):
            for a in list(n.attribute):
                if a.name == "seed":
                    n.attribute.remove(a)
            n.attribute.append(onnx.helper.make_attribute("seed", float(seed + k)))
        self._session = onnxruntime.InferenceSession(self._model.SerializeToString(), providers=["CPUExecutionProvider"])
        self._seed = seed

    def synthesize(self, phonemes, settings):
        if self._session is None:
            raise RuntimeError("call reset(seed) before synthesize()")
        self.check_inventory(phonemes)
        from piper.phonemize_espeak import _merge_known_vowel_clusters
        phs = list(unicodedata.normalize("NFD", phonemes))
        if self.cfg.vowel_clusters:
            phs = _merge_known_vowel_clusters(phs, self.cfg.vowel_clusters)
        ids = self._voice.phonemes_to_ids(phs)
        scales = np.array([settings["noiseScale"], settings["lengthScale"], settings["noiseWScale"]], dtype=np.float32)
        args = {"input": np.expand_dims(np.array(ids, dtype=np.int64), 0),
                "input_lengths": np.array([len(ids)], dtype=np.int64), "scales": scales}
        if self.cfg.num_speakers > 1:
            args["sid"] = np.array([self.speaker or 0], dtype=np.int64)
        audio = self._session.run(None, args)[0].squeeze().astype(np.float64)
        ood = sorted({c for c in phs if self.in_distribution is not None and c not in self.in_distribution})
        return audio, self.cfg.sample_rate, {"phonemeIds": len(ids), "seed": self._seed, "outOfDistribution": ood}
