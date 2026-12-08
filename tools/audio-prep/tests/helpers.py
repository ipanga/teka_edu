"""Shared fixtures. Tests that need the voice skip cleanly outside the toolbox container."""
import functools
import os
from pathlib import Path
import unittest

IN_CONTAINER = Path("/siwis/voice.onnx").exists() and Path("/py/piper").exists()
needs_voice = unittest.skipUnless(IN_CONTAINER, "needs the pinned Piper voice (run tools/audio-prep/run-tests.sh)")
OUT = Path(os.environ.get("TEKA_TEST_OUT", "/out"))


@functools.lru_cache(maxsize=1)
def provider_and_profile():
    from teka_audio.profiles import load_profile, make_provider
    prof = load_profile("siwis-07b-poc")
    return make_provider(prof), prof


@functools.lru_cache(maxsize=4)
def planner(disabled=()):
    from teka_audio.plan import Planner
    return Planner(provider_and_profile()[0], disabled_rules=disabled)


def speech_phonemes(plan):
    return " | ".join(s["phonemes"] for s in plan["segments"] if s["type"] == "speech")


def word_final(plan, display):
    for s in plan["segments"]:
        if s["type"] == "speech":
            for w in s["words"]:
                if w["display"] == display:
                    return w["final"]
    raise AssertionError("word %r not in plan" % display)
