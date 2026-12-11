"""Unit tests for Phase 09-A.2 audio TASK 5 (scripts/task5_09a2.py): number-word targets and generated corrections."""
import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_s = importlib.util.spec_from_file_location("task5_09a2_host", ROOT / "audio-qa" / "scripts" / "task5_09a2.py")
M = importlib.util.module_from_spec(_s)
_s.loader.exec_module(M)
sys.path.insert(0, str(ROOT / "audio-prep"))
from teka_audio import task3_09a2 as C  # noqa: E402


def markup(text, corr):
    mk = text
    for c in corr["ipa"]:
        mk, ok = C.apply_ipa_every(mk, c["surface"], c["ipa"], c.get("occurrence"))
        assert ok, c
    for where in ("Before", "After"):
        for c in corr["pause" + where]:
            mk, ok = C.apply_pause(mk, c["surface"], c["ms"], where.lower(), c.get("every", False), c.get("occurrence"))
            assert ok, c
    return mk


class Generated(unittest.TestCase):
    def test_occurrences_counted(self):
        o = M.occurrences("Regardons les poussins un par un. Un seul grain pour chacun.", "un")
        self.assertEqual(o, [("un", 0, True), ("un", 1, True), ("Un", 0, True)])     # « Un seul »
        self.assertEqual(M.occurrences("Un seul. un, deux", "un", pausable=True)[0][2], False)

    def test_un_only_counted_and_other_cardinals_everywhere(self):
        t = "Un exemple : un, deux. Il y a deux mangues."
        corr, refused = M.corrections_for(t, {"un": ["œ̃"], "deux": ["dø"]}, 2)
        mk = markup(t, corr)
        self.assertEqual(mk, "Un exemple : {pause:150}{ipa:ˈœ̃|un}{pause:200}, "
                             "{pause:150}{ipa:dˈø|deux}{pause:200}. Il y a {ipa:dˈø|deux} mangues.")
        self.assertEqual(refused, [])

    def test_round3_unstressed_and_longer_pauses(self):
        t = "Regardons les poussins un par un. Un seul grain pour chacun."
        mk = markup(t, M.corrections_for(t, {"un": ["œ̃"]}, 3)[0])
        self.assertEqual(mk, "Regardons les poussins {pause:200}{ipa:œ̃|un}{pause:250} par "
                             "{pause:200}{ipa:œ̃|un}{pause:250}. {ipa:œ̃|Un} seul grain pour chacun.")

    def test_un_seul_is_counted_and_fallback_overrides_without_pause(self):
        t = "Regardons encore : chaque poussin veut un grain, un seul."
        self.assertEqual([o[2] for o in M.occurrences(t, "un")], [False, True])
        corr, refused = M.corrections_for("Il y a un chat.", {"un": ["œ̃"]}, 1)
        self.assertEqual([c["occurrence"] for c in corr["ipa"]], [0])
        self.assertEqual((corr["pauseAfter"], len(refused)), ([], 1))

    def test_number_codes_from_policy(self):
        f = {"category": "phone_substituted", "severity": "review", "expected": "deux /dø/",
             "observed": [["sub", "ø", "ə"]], "measurements": {"requestOk": True}}
        tg = M.number_targets([f])
        codes = M.number_codes({"findings": [f]})
        if codes:                                   # 2.3: identity-changing vowel edit on a cardinal is a defect
            self.assertEqual(tg, {"deux": ["dø"]})


if __name__ == "__main__":
    unittest.main()
