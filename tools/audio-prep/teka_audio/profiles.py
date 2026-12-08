"""Voice profiles (config/voice-profiles.json) -> provider instances."""
import json
from pathlib import Path

CONFIG = Path(__file__).resolve().parent.parent / "config"


def load_profile(name):
    data = json.loads((CONFIG / "voice-profiles.json").read_text(encoding="utf-8"))
    p = dict(data["profiles"][name])
    p["id"] = name
    return p


def make_provider(profile):
    if profile["provider"] == "piper":
        from .providers.piper_provider import PiperProvider
        counts = None
        upmc = Path("/upmc/fr_FR-upmc-medium.onnx.json")
        if upmc.exists():  # training-symbol counts of a sibling espeak-fr voice: out-of-distribution hint only
            counts = list(json.loads(upmc.read_text(encoding="utf-8")).get("phoneme_counts", {}))
            counts += [" ", ",", ".", "?", "!", ":", ";", "-"]
        return PiperProvider(profile["model"], profile["config"], profile["modelSha256"], profile["configSha256"],
                             speaker=profile.get("speaker"), upmc_counts=counts)
    if profile["provider"] == "espeak-ng":
        from .providers.espeak_provider import EspeakProvider
        return EspeakProvider()
    raise ValueError("unknown provider " + profile["provider"])
