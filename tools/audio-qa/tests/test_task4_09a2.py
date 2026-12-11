"""Unit tests for Phase 09-A.2 audio TASK 4 (scripts/task4_09a2.py; teka_audio.task3_09a2 every/occurrence helpers)."""
import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_s = importlib.util.spec_from_file_location("task4_09a2_host", ROOT / "audio-qa" / "scripts" / "task4_09a2.py")
M = importlib.util.module_from_spec(_s)
_s.loader.exec_module(M)
sys.path.insert(0, str(ROOT / "audio-prep"))
from teka_audio import task3_09a2 as C  # noqa: E402


class Markup(unittest.TestCase):
    T = "Regardons les poussins un par un. Un seul grain pour chacun."

    def test_ipa_every_and_occurrence(self):
        mk, ok = C.apply_ipa_every(self.T, "un", "ˈœ̃")
        self.assertTrue(ok)
        self.assertEqual(mk.count("{ipa:ˈœ̃|un}"), 2)            # « Un » and « chacun » untouched
        self.assertIn("Un seul", mk)
        mk2, _ = C.apply_ipa_every("Oui : un, deux. Il y a deux mangues.", "deux", "dˈø", 1)
        self.assertEqual(mk2, "Oui : un, deux. Il y a {ipa:dˈø|deux} mangues.")
        self.assertEqual(C.apply_ipa_every("rien", "un", "x"), ("rien", False))

    def test_pause_every_occurrence_and_unique_default(self):
        mk, _ = C.apply_ipa_every(self.T, "un", "ˈœ̃")
        mk, ok = C.apply_pause(mk, "un", 150, "after", every=True)
        self.assertTrue(ok)
        self.assertEqual(mk.count("|un}{pause:150}"), 2)
        self.assertFalse(C.apply_pause(self.T, "un", 150)[1])     # ambiguous without every/occurrence
        t = "Oui : un, deux. Il y a deux mangues."
        self.assertEqual(C.apply_pause(t, "deux", 150, occurrence=0)[0], "Oui : un, deux{pause:150}. Il y a deux mangues.")
        self.assertFalse(C.apply_pause(t, "deux", 150, occurrence=2)[1])


class Success(unittest.TestCase):
    NUM = {"category": "phone_substituted", "severity": "review", "expected": "un /œ̃/", "observed": [["sub", "œ̃", "a"]],
           "measurements": {"requestOk": True}}
    WORD = {"category": "phone_substituted", "severity": "review", "expected": "mangues /mɑ̃ɡ/",
            "observed": [["sub", "ɡ", "k"]], "measurements": {"requestOk": True}}

    def test_number_defect_blocks_owner_policy_success(self):
        ev = {"findings": [self.NUM]}
        self.assertEqual([d["word"] for d in M.number_defects(ev, [])], ["un"])
        self.assertFalse(M.success({"state": "OWNER_POLICY_ACCEPTED"}, ev, []))
        self.assertTrue(M.success({"state": "OWNER_POLICY_ACCEPTED"}, {"findings": [self.WORD]}, []))
        self.assertTrue(M.success({"state": "AUTO_ACCEPTED"}, ev, []))
        self.assertFalse(M.success({"state": "HUMAN_REVIEW_REQUIRED"}, {"findings": []}, []))


if __name__ == "__main__":
    unittest.main()
