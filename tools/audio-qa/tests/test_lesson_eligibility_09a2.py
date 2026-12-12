"""lesson_eligibility_09a2.py: slot classes, countingOnly, reproduction of freeze-final-11.

    cd tools/audio-qa && python3 -m unittest tests.test_lesson_eligibility_09a2
"""
import importlib.util
import json
import unittest
from pathlib import Path

P = Path(__file__).resolve().parents[1] / "scripts" / "lesson_eligibility_09a2.py"
spec = importlib.util.spec_from_file_location("le", P)
LE = importlib.util.module_from_spec(spec)
spec.loader.exec_module(LE)
F11 = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/freeze-final-11")


def f(slot, state, reasons=(), ref="R@1", shipping=True):
    return {"slots": [slot], "state": state, "reasons": list(reasons), "refs": [ref], "shipping": shipping}


class Classes(unittest.TestCase):
    def test_classes(self):
        st = {"policy": "p", "files": [
            f("A", "AUTO_ACCEPTED"), f("B", "HUMAN_REVIEW_REQUIRED", ["regen:exhausted", "defect:number_vowel"]),
            f("C", "HUMAN_REVIEW_REQUIRED", ["defect:number_final"]), f("C", "REGENERATION_REQUIRED", ["defect:number_vowel"]),
            f("D", "HUMAN_REVIEW_REQUIRED", ["defect:phone_ordinary_word"]), f("E", "AUTO_ACCEPTED"),
            f("E", "BLOCKED", ["integrity:missing_file"]), f("F", "HUMAN_REVIEW_REQUIRED", shipping=False)]}
        d = LE.build(st, {"E"}, "n")
        by = {L["slot"]: L for L in d["lessons"]}
        self.assertNotIn("F", by)
        self.assertEqual([by[s]["class"] for s in "ABCDE"],
                         ["eligible", "exception_to_resolve", "regen_or_blocked", "exception_to_resolve", "missing_assets"])
        self.assertEqual([by[s]["countingOnly"] for s in "ABCDE"], [False, True, True, False, False])
        self.assertEqual(d["summary"], {"eligible": 1, "exception_to_resolve": 2, "regen_or_blocked": 1, "missing_assets": 1})

    def test_reproduces_freeze_final_11(self):
        if not (F11 / "acceptance-state.json").is_file():
            raise unittest.SkipTest("freeze-final-11 not on this machine")
        ref = json.loads((F11 / "lesson-eligibility.json").read_text())
        missing = {L["slot"] for L in ref["lessons"] if L["class"] == "missing_assets"}
        d = LE.build(json.loads((F11 / "acceptance-state.json").read_text()), missing, ref["note"])
        self.assertEqual(d, ref)


if __name__ == "__main__":
    unittest.main()
