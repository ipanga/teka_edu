"""Pure tests of the « plus » verifier decision layer and the interim owner-derived context classes (no audio)."""
import importlib.util
import sys
import unittest
from pathlib import Path

if importlib.util.find_spec("numpy") is None:   # only a missing numpy skips; any other import error still fails
    raise unittest.SkipTest("numpy is not installed in this interpreter: run with the QA venv "
                            "(/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models/venv/bin/python -m unittest "
                            "discover -s tests) where teka_audio_qa.plusverify's dependencies are installed")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import pluscontext, plusverify as PV  # noqa: E402


def exp_of(text_words, pause_after=()):
    return {"words": [{"display": w, "spoken": w, "variants": ["ply" if PV.norm_word(w) == "plus" else "x"]}
                      for w in text_words],
            "pauses": [{"afterWord": i} for i in pause_after]}


class Decide(unittest.TestCase):
    C = PV.load_config()
    POST = {"ply": 1.0, "plys": 0.0, "plyz": 0.0}  # the phone model's usual lexical answer

    def d(self, fric, vb=None, kind="consonant", onset="d", expected=("plys",)):
        ac = {"ok": True, "fricS": fric, "voiceBarFrac": vb}
        return PV.decide_occurrence(self.POST, ac, {"kind": kind, "nextOnset": onset}, set(expected), self.C)

    def test_no_frication_is_ply_and_fails_against_plys(self):
        dec, conf, verdict, _ = self.d(0.0)
        self.assertEqual((dec, verdict), ("ply", "FAIL"))

    def test_long_unvoiced_frication_is_plys_whatever_the_phone_model_says(self):
        dec, conf, verdict, _ = self.d(0.12, 0.05)
        self.assertEqual((dec, verdict), ("plys", "PASS"))

    def test_short_voiced_sibilant_before_consonant_is_routed(self):
        self.assertEqual(self.d(0.05, 1.0)[2], "UNCERTAIN")

    def test_voiced_before_vowel_is_liaison_z(self):
        self.assertEqual(self.d(0.06, 1.0, kind="vowel", onset="a", expected=("plyz",))[:3:2], ("plyz", "PASS"))

    def test_between_limits_is_uncertain(self):
        self.assertEqual(self.d(0.02, 0.0)[2], "UNCERTAIN")

    def test_next_fricative_is_never_decided(self):
        self.assertEqual(self.d(0.2, 0.0, kind="sibilant", onset="s")[2], "UNCERTAIN")

    def test_no_expectation_is_never_pass(self):
        self.assertEqual(self.d(0.0, expected=())[2], "UNCERTAIN")

    def test_variant_class(self):
        self.assertEqual([PV.variant_class(v) for v in ("ply", "plˈys", "plyz", "pli")], ["ply", "plys", "plyz", None])


class Context(unittest.TestCase):
    def cls(self, words, i, kind="consonant"):
        return pluscontext.classify(exp_of(words), i, kind)

    def test_classes(self):
        self.assertEqual(self.cls(["Il", "ne", "bouge", "plus."], 3)["form"], ["ply"])
        self.assertEqual(self.cls(["le", "plus", "de", "bananes."], 1)["form"], ["plys"])
        self.assertEqual(self.cls(["c’est", "plus", "qu’une."], 1)["form"], ["plys"])
        self.assertEqual(self.cls(["plus", "d’images"], 0)["form"], ["plys"])
        self.assertEqual(self.cls(["il", "y", "en", "a", "plus", "en", "bas."], 4, "vowel")["form"], ["plys"])
        self.assertEqual(self.cls(["le", "plus", "petit"], 1)["form"], ["ply"])
        self.assertFalse(self.cls(["plus", "amusant"], 0, "vowel")["stated"])
        self.assertFalse(self.cls(["deux", "plus", "trois"], 1)["stated"])
        # lingref displays carry no punctuation: boundaries come from the pauses
        e = {"words": [{"display": w, "spoken": w, "variants": ["x"]} for w in
                       ["Il", "ne", "dort", "pas", "Il", "en", "arrive", "un", "de", "plus", "Touche"]],
             "pauses": [{"afterWord": 3}, {"afterWord": 9}]}
        self.assertEqual(pluscontext.classify(e, 9, "pause")["form"], ["plys"])  # not a negation, end of group
        # « ne … pas … plus nombreux » is a comparative, not a negation
        self.assertEqual(self.cls(["ne", "sont", "pas", "plus", "nombreux"], 3)["cls"], "A")


if __name__ == "__main__":
    unittest.main()
