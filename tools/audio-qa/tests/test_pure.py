"""Pure tests (no models, no audio): python3 -m unittest discover -s tests -t .  (from tools/audio-qa)."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import compare, decide, expect, inventory, phoneset as P, textnorm  # noqa: E402


def exp_of(words, pauses=()):
    e = {"words": [{"display": w, "spoken": w, "variants": v if isinstance(v, list) else [v], "rule": r,
                    "imitation": False} for w, v, r in words],
         "pauses": list(pauses), "slots": [], "ruleHits": [], "versions": {"rulesVersion": "t"}}
    e["fingerprint"] = expect.fingerprint(e)
    return e


class TextNorm(unittest.TestCase):
    def test_numbers_elision_punct(self):
        self.assertEqual(textnorm.words("Le 1er jour, l’enfant compte 5 « mangues » !"),
                         ["le", "premier", "jour", "l", "enfant", "compte", "cinq", "mangues"])

    def test_both_sides_same(self):
        self.assertEqual(textnorm.words("21 billes"), textnorm.words("vingt-et-un billes"))


class Phones(unittest.TestCase):
    def test_split_and_fold(self):
        self.assertEqual(P.split_phones("sɛ̃k"), ["s", "ɛ̃", "k"])
        self.assertEqual(P.fold_expected("ɥit"), ["y", "i", "t"])
        self.assertEqual(P.fold_expected("niʲ"), ["n", "i"])
        self.assertEqual(P.fold_expected("ɡaʁˈɑ̃"), ["ɡ", "a", "ʁ", "ɑ̃"])

    def test_model_inventory_has_no_unmapped_expected(self):
        for s in ["a", "ɑ̃", "ɔ̃", "ɛ̃", "œ̃", "ʁ", "ʒ", "ʃ", "ɲ", "ɡ"]:
            self.assertIn(s, P.MODEL_PHONES)


class Diffs(unittest.TestCase):
    def test_word_categories(self):
        ref = "le chiffre cinq se dit six".split()
        d = compare.word_diff(ref, "le chiffre se dit six six".split())
        types = sorted(x["type"] for x in d)
        self.assertEqual(types, ["missing", "repeated"])
        d2 = compare.word_diff(ref, "le chiffre cinq".split())
        self.assertTrue(all(x["type"] == "truncated" for x in d2))
        d3 = compare.word_diff(["sss", "comme", "sac"], ["comme", "sac"], soft={"sss"})
        self.assertEqual([x["type"] for x in d3], ["soft"])

    def test_final_consonant_drop_is_critical(self):
        e = exp_of([("cinq", "sɛ̃k", "NUM")])
        pd = compare.phone_diff(e, ["s", "ɛ̃"])
        crit = [o for o in pd["ops"] if decide.op_class(o) == "critical"]
        self.assertEqual(len(crit), 1)
        self.assertEqual(crit[0]["expected"], "k")

    def test_confusable_is_minor(self):
        e = exp_of([("fait", "fɛ", None)])
        pd = compare.phone_diff(e, ["f", "e"])
        self.assertEqual([decide.op_class(o) for o in pd["ops"] if o["op"] != "match"], ["minor"])

    def test_variants_pick_best(self):
        e = exp_of([("plus", ["plys", "ply"], "PLUS-LOCUTION-VAR")])
        pd = compare.phone_diff(e, ["p", "l", "y"])
        self.assertEqual(pd["variantChoice"], {0: 1})
        self.assertTrue(all(o["op"] == "match" for o in pd["ops"]))


class Decisions(unittest.TestCase):
    T = decide.load_thresholds()

    def base_ev(self, **kw):
        ev = {"item": {"grade": "GS", "track": "narration"}, "errors": [],
              "acoustic": {"probe": {"codec": "pcm_s16le", "channels": 1, "sampleRate": 22050},
                           "loudness": {"integratedLufs": -20, "truePeakDbtp": -1.6}, "clipping": {},
                           "silence": {"tailMs": 250, "leadMs": 120, "endEdgeDb": -30, "speechStart": 0.12,
                                       "speechEnd": 1.2, "internalGaps": []}, "clicks": {}},
              "expect": exp_of([("cinq", "sɛ̃k", "NUM")]), "asr": {"refWords": ["cinq"]}, "wordDiff": [],
              "expectedPhones": 3}
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], ["s", "ɛ̃", "k"])
        ev.update(kw)
        return ev

    def test_clean_passes(self):
        self.assertEqual(decide.decide(self.base_ev(), self.T)["status"], "AUTO_PASS")

    def test_phone_drop_goes_to_review_not_pass(self):
        ev = self.base_ev()
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], ["s", "ɛ̃"])
        self.assertEqual(decide.decide(ev, self.T)["status"], "HUMAN_REVIEW_REQUIRED")

    def test_missing_analysis_is_unverified(self):
        ev = self.base_ev()
        del ev["phoneDiff"]
        self.assertEqual(decide.decide(ev, self.T)["status"], "UNVERIFIED")

    def test_phoneme_track_always_human(self):
        ev = self.base_ev()
        ev["item"]["track"] = "phoneme"
        self.assertEqual(decide.decide(ev, self.T)["status"], "HUMAN_REVIEW_REQUIRED")

    def test_truncation_fails(self):
        ev = self.base_ev()
        ev["acoustic"]["silence"].update(tailMs=0, endEdgeDb=-3)
        self.assertEqual(decide.decide(ev, self.T)["status"], "AUTO_FAIL")


class Inventory(unittest.TestCase):
    def test_assessment_class_mirror(self):
        self.assertEqual(inventory.assessment_class("guided_practice", "LAN.VOC.PS.01"), "adult_guided")
        self.assertEqual(inventory.assessment_class("listen_and_choose", "LAN.VOC.PS.01"), "audio_dependent")
        self.assertEqual(inventory.assessment_class("x", "ART.SND.MS.02"), "audio_dependent")
        self.assertEqual(inventory.assessment_class("x", "MAT.CARD.PS.01"), "visual")
        self.assertEqual(inventory.assessment_class("x", "bad"), "audio_dependent")


if __name__ == "__main__":
    unittest.main()
