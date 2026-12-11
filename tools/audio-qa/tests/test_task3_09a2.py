"""Unit tests for Phase 09-A.2 audio TASK 3 (scripts/task3_09a2.py host side; teka_audio.task3_09a2 pure parts).
No model, no container."""
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_s = importlib.util.spec_from_file_location("task3_09a2_host", ROOT / "audio-qa" / "scripts" / "task3_09a2.py")
M = importlib.util.module_from_spec(_s)
_s.loader.exec_module(M)
sys.path.insert(0, str(ROOT / "audio-prep"))
from teka_audio import task3_09a2 as C  # noqa: E402


class Pure(unittest.TestCase):
    def test_apply_pause_plain_and_tagged(self):
        self.assertEqual(C.apply_pause("Oui : un, deux.", "un", 150), ("Oui : un{pause:150}, deux.", True))
        self.assertEqual(C.apply_pause("Oui : un, deux.", "deux", 100, "before"), ("Oui : un, {pause:100}deux.", True))
        mk = "Par exemple, {ipa:lanana|l’ananas} est un fruit."
        self.assertEqual(C.apply_pause(mk, "l’ananas", 80)[0], "Par exemple, {ipa:lanana|l’ananas}{pause:80} est un fruit.")
        # ambiguous (two occurrences) -> refused, text unchanged
        self.assertEqual(C.apply_pause("un par un", "un", 150), ("un par un", False))

    def test_length_bounds(self):
        prof = {"seedBase": 10, "lengthScale": {"MS": 1.15}}
        self.assertEqual(C.profile_for(prof, {"seedOffset": 404, "lengthScaleFactor": 1.06})["lengthScale"]["MS"], 1.219)
        self.assertEqual(C.profile_for(prof, {"seedOffset": 3})["seedBase"], 13)
        with self.assertRaises(ValueError):
            C.profile_for(prof, {"seedOffset": 0, "lengthScaleFactor": 1.2})
        for r in M.ROUNDS.values():
            C.profile_for(prof, r)

    def test_stressed_same_both_sides(self):
        for ipa in ("mɑ̃ɡ", "lanana", "ʃɑ̃bʁ", "plˈys", "wi"):
            self.assertEqual(M.stressed(ipa), C.stressed(ipa))
        self.assertEqual(M.stressed("lanana"), "lananˈa")
        self.assertEqual(M.stressed("plˈys"), "plˈys")


class Corrections(unittest.TestCase):
    F = [{"category": "word_substituted", "severity": "critical", "expected": "mangues", "observed": "membres"},
         {"category": "phone_substituted", "severity": "review", "expected": "un /œ̃/", "observed": [["sub", "œ̃", "a"]],
          "measurements": {"requestOk": True}}]

    def test_problem_words(self):
        w = M.problem_words(self.F, [])
        self.assertIn("mangues", w)
        self.assertEqual(w["un"], ["œ̃"])

    def test_corrections_for(self):
        corr, refused = M.corrections_for("Oui : un, deux. Il y a deux mangues.", {"un": ["œ̃"], "mangues": ["mɑ̃ɡ"],
                                                                                  "deux": ["dø"]}, 2)
        self.assertEqual([c["surface"] for c in corr["pauseAfter"]], ["un"])
        self.assertEqual(corr["ipa"], [{"surface": "mangues", "ipa": "mˈɑ̃ɡ", "why": "lingref-accepted variant mɑ̃ɡ"}])
        self.assertEqual({c["surface"] for c in corr["pauseBefore"]}, {"un", "mangues"})
        self.assertEqual([r["word"] for r in refused], ["deux"])          # twice in the text: no override

    def test_owner_policy_refuses_non_owner(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d, "op.json")
            p.write_text(json.dumps({"schema": "teka-v2-owner-policy-decision/1", "decidedBy": "agent", "id": "X"}))
            with self.assertRaises(SystemExit):
                M.owner_policy(p)
            p.write_text(json.dumps({"schema": "teka-v2-owner-policy-decision/1", "decidedBy": "owner", "id": "X"}))
            o = M.owner_policy(p)
            self.assertEqual((o["id"], len(o["sha256"])), ("X", 64))

    def test_rec_for_sets_policy_fields(self):
        r = M.rec_for("/nonexistent.wav", "a" * 64, None, [], [], {"reasons": ["human:refused"]},
                      {"id": "OGA"}, True, check_file=False)
        self.assertEqual((r["ownerGeneralApproval"], r["regenExhausted"], r["integrity"]["hashOk"]),
                         ({"id": "OGA"}, True, True))
        self.assertIsNotNone(r["replacesRefused"])
        r2 = M.rec_for("/nonexistent.wav", "a" * 64, None, [], [], {}, {"id": "OGA"}, False)
        self.assertFalse(r2["integrity"]["exists"])


class Reversion(unittest.TestCase):
    def test_multi_bound_and_duplicate_refs_get_fresh_versions(self):
        with tempfile.TemporaryDirectory() as d:
            for a, sha in (("a1", "s1"), ("a2", "s2")):      # one id@version per attempt registry, two different files
                Path(d, a).mkdir()
                Path(d, a, "versions.jsonl").write_text(json.dumps({"ref": "MED2-X@6", "sha256": sha}) + "\n")
            Path(d, "a1", "versions.jsonl").write_text(Path(d, "a1", "versions.jsonl").read_text() +
                                                      json.dumps({"ref": "MED2-Y@2", "sha256": "y"}) + "\n")
            Path(d, "known.txt").write_text("MED2-X@9\nMED2-Y@1\n")
            bind, max_v = M.bindings([d], [Path(d, "known.txt")])
            rows = [{"ref": "MED2-X@6", "mediaId": "MED2-X", "sha256": "s1"},
                    {"ref": "MED2-Y@2", "mediaId": "MED2-Y", "sha256": "y"}]
            rows, alloc = M.reversion(rows, bind, max_v, "t")
            self.assertEqual((rows[0]["ref"], rows[0]["recordedRef"], rows[0]["version"]), ("MED2-X@10", "MED2-X@6", 10))
            self.assertEqual(rows[1]["ref"], "MED2-Y@2")              # bound only to its own bytes: kept
            self.assertNotIn("recordedRef", rows[1])
            self.assertEqual([a["ref"] for a in alloc], ["MED2-X@10"])
            r2, _ = M.reversion([{"ref": "MED2-X@10", "mediaId": "MED2-X", "sha256": "other"}], bind, max_v, "t")
            self.assertEqual(r2[0]["ref"], "MED2-X@11")             # never reuse a version for other bytes


if __name__ == "__main__":
    unittest.main()
