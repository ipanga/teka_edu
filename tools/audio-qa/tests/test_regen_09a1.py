"""Unit tests for the 09-A.1 bounded regeneration (scripts/regen_09a1.py host side; teka_audio.regen_09a1 pure parts).
No model, no container: synthetic attempt folders."""
import importlib.util
import json
import os
import sys
import tempfile
import unittest
import wave
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_p = ROOT / "audio-qa" / "scripts" / "regen_09a1.py"
_s = importlib.util.spec_from_file_location("regen_09a1_host", _p)
M = importlib.util.module_from_spec(_s)
_s.loader.exec_module(M)
sys.path.insert(0, str(ROOT / "audio-prep"))
from teka_audio import regen_09a1 as C  # noqa: E402


def wav(p, n=8000):
    with wave.open(str(p), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x01\x00" * n)
    return sha256(Path(p).read_bytes()).hexdigest()


class Container(unittest.TestCase):
    def test_variations_are_bounded_and_distinct(self):
        prof = {"seedBase": 100, "lengthScale": {"GS": 1.1, "PS": 1.28}}
        p1, p2, p3 = (C.variation_profile(prof, k) for k in (1, 2, 3))
        self.assertEqual(p1, prof)
        self.assertEqual(p2["seedBase"], 201)
        self.assertEqual(p2["lengthScale"], prof["lengthScale"])
        self.assertEqual((p3["seedBase"], p3["lengthScale"]["GS"]), (302, 1.166))
        self.assertEqual(C.variation_profile(prof, 2, 7)["seedBase"], 208)
        self.assertNotIn(4, C.VARIATIONS)
        self.assertEqual(prof["seedBase"], 100)  # never mutated

    def test_ipa_fix_only_on_unambiguous_untagged_word(self):
        self.assertEqual(C.apply_ipa("Il voit tous les chats.", "tous", "tu"), ("Il voit {ipa:tu|tous} les chats.", True))
        self.assertFalse(C.apply_ipa("tous et tous", "tous", "tu")[1])
        self.assertFalse(C.apply_ipa("{ipa:tus|tous} viennent", "tous", "tu")[1])


def dec(**k):
    return dict({"state": "AUTO_ACCEPTED", "reasons": []}, **k)


class Cleared(unittest.TestCase):
    def test_stop_rule(self):
        self.assertTrue(M.cleared(dec()))
        self.assertTrue(M.cleared(dec(state="HUMAN_REVIEW_REQUIRED", reasons=["critical:registry"])))
        self.assertTrue(M.cleared(dec(state="HUMAN_REVIEW_REQUIRED", reasons=["replacement:refused_original"])))
        self.assertFalse(M.cleared(dec(state="HUMAN_REVIEW_REQUIRED", reasons=["evidence:plus_uncertain"])))
        self.assertFalse(M.cleared(dec(state="HUMAN_REVIEW_REQUIRED",
                                       reasons=["critical:registry", "evidence:plus_uncertain"])))
        self.assertFalse(M.cleared(dec(state="REGENERATION_REQUIRED", reasons=["defect:glide"])))

    def test_rec_is_regen_bound_without_human_decision(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d, "x.wav")
            h = wav(f)
            r = M.build_rec(f, h, {"status": "AUTO_PASS", "findings": []}, [], [], False, [])
            self.assertEqual((r["kind"], r["human"], r["integrity"]["hashOk"]), ("regen_bound", {}, True))
            self.assertEqual(M.AA.decide(r)["state"], "AUTO_ACCEPTED")
            bad = M.build_rec(f, "0" * 64, {"status": "AUTO_PASS", "findings": []}, [], [], False, [])
            self.assertEqual(M.AA.decide(bad)["state"], "BLOCKED")
            rr = M.build_rec(f, h, {"status": "AUTO_PASS", "findings": []}, [], [], True, [])
            self.assertEqual(rr["replacesRefused"], {"refusalCause": "other"})


class Finalize(unittest.TestCase):
    def _attempt(self, root, k, units, crit=False):
        ad = Path(root, "pilot", "a%d" % k)
        (ad / "audio").mkdir(parents=True)
        (ad / "store" / "audio").mkdir(parents=True)
        out = []
        for i, (row, ref, ok) in enumerate(units):
            f = ad / "audio" / ("f%d%d.wav" % (k, i))
            h = wav(f, 8000 + 10 * k + i)
            os.replace(f, ad / "audio" / (h + ".wav"))
            (ad / "store" / "audio" / (h + ".wav")).write_bytes((ad / "audio" / (h + ".wav")).read_bytes())
            mid = ref.split("@")[0]
            out.append({"row": row, "ref": ref, "newRef": "%s@%d" % (mid, 5 + k), "attempt": k, "sha256": h,
                        "file": str(ad / "audio" / (h + ".wav")), "state": "AUTO_ACCEPTED" if ok else
                        "REGENERATION_REQUIRED", "reasons": [] if ok else ["defect:glide"], "critical": [],
                        "cleared": ok, "qaStatus": "AUTO_FAIL" if crit else "HUMAN_REVIEW_REQUIRED",
                        "criticalFinding": crit})
        with open(ad / "decisions.jsonl", "w") as fo:
            for o in out:
                fo.write(json.dumps(o) + "\n")
        (ad / "results.json").write_text(json.dumps({"schema": "teka-audioqa-08-results/1", "items": [
            {"id": o["newRef"], "sha256": o["sha256"], "status": o["qaStatus"], "findings": []} for o in out]}))
        return out

    def test_first_clear_wins_failed_wavs_deleted_exhaustion(self):
        with tempfile.TemporaryDirectory() as d:
            plan = Path(d, "plan.jsonl")
            rows = [{"sha256": "A", "refs": ["MED2-X-GS-1-INTRO@1"], "text": "t", "priority": 0, "reasons": []},
                    {"sha256": "B", "refs": ["MED2-Y-MS-1-POS@1"], "text": "u", "priority": 0, "reasons": []}]
            plan.write_text("".join(json.dumps(r) + "\n" for r in rows))
            a1 = self._attempt(d, 1, [("A", "MED2-X-GS-1-INTRO@1", False), ("B", "MED2-Y-MS-1-POS@1", False)], crit=True)
            a2 = self._attempt(d, 2, [("A", "MED2-X-GS-1-INTRO@1", True), ("B", "MED2-Y-MS-1-POS@1", False)], crit=True)
            self._attempt(d, 3, [("B", "MED2-Y-MS-1-POS@1", False)], crit=True)
            Path(d, "pilot", "a1", "plan.json").write_text(json.dumps({"errors": [
                {"ref": "MED2-Z-GS-1-POS@1", "error": "needs a recording slot (human track)"}]}))
            Path(d, "pilot", "a1", "spec.json").write_text(json.dumps({"items": [{"row": "C", "ref": "MED2-Z-GS-1-POS@1"}]}))
            with open(plan, "a") as fo:
                fo.write(json.dumps({"sha256": "C", "refs": ["MED2-Z-GS-1-POS@1"], "text": "v", "priority": 0}) + "\n")
            M.POPULATION = Path(d, "pop.jsonl")
            M.POPULATION.write_text("")
            state, add = M.finalize(d, plan, delete_failed=True)
            self.assertEqual(state["A"]["chosenSha256"], a2[0]["sha256"])
            self.assertEqual((state["A"]["cleared"], state["A"]["exhausted"]), (True, False))
            self.assertEqual((state["B"]["exhausted"], state["B"]["failedAllAttempts"], state["B"]["chosenSha256"]),
                             (True, True, None))
            self.assertEqual([m["ref"] for m in add], ["MED2-X-GS-1-INTRO@7"])
            self.assertEqual((add[0]["replacesRef"], add[0]["replacesSha256"], add[0]["grade"], add[0]["role"]),
                             ("MED2-X-GS-1-INTRO@1", "A", "GS", "intro"))
            self.assertTrue(Path(a2[0]["file"]).is_file())
            self.assertFalse(Path(a1[0]["file"]).exists())
            self.assertFalse(Path(a1[0]["file"]).parent.parent.joinpath("store", "audio", Path(a1[0]["file"]).name).exists())
            gone = [json.loads(l)["sha256"] for l in open(Path(d, "deleted-failed-wavs.jsonl"))]
            self.assertIn(a1[0]["sha256"], gone)
            merged = json.load(open(Path(d, "results.json")))
            self.assertEqual(merged["totals"]["analysed"], 5)
            js = json.load(open(Path(d, "regen-state.json")))
            self.assertTrue(js["B"]["exhausted"])
            self.assertEqual((js["C"]["exhausted"], js["C"]["attemptCount"], js["C"]["failedAllAttempts"]), (True, 0, False))
            self.assertEqual(js["C"]["notRegenerable"][0]["why"], "needs a recording slot (human track)")


if __name__ == "__main__":
    unittest.main()
