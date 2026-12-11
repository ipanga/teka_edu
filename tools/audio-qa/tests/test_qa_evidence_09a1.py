"""Unit tests for scripts/qa_evidence_09a1.py (input building and refusal; no model is loaded)."""
import importlib.util
import json
import os
import random
import tempfile
import unittest
from hashlib import sha256
from pathlib import Path

_p = Path(__file__).resolve().parents[1] / "scripts" / "qa_evidence_09a1.py"
_s = importlib.util.spec_from_file_location("qa_evidence_09a1", _p)
M = importlib.util.module_from_spec(_s)
_s.loader.exec_module(M)

try:
    import numpy  # noqa: F401  (prep imports teka_audio_qa.batch for expect_key)
    HAVE_NP = True
except ImportError:
    HAVE_NP = False


class Inputs(unittest.TestCase):
    def test_infer_grade_role_from_ref(self):
        self.assertEqual(M.infer("MED2-PILOT-VOICE-GS-COMPARE-2-RETRY@2"), ("GS", "retry"))
        self.assertEqual(M.infer("MED2-OCT-V-MS-1028-3-HELP@2"), ("MS", "help"))
        self.assertEqual(M.infer("MED2-X-POS@3"), (None, "positive"))

    def test_month_and_priority(self):
        self.assertEqual(M.month_of("2026-09-03"), "september")
        self.assertEqual(M.month_of("2027-01-19"), "january")
        self.assertEqual(M.priority("c'est plus que trois", "october"), 1)
        self.assertEqual(M.priority("Bravo.", "september"), 5)
        self.assertEqual(M.priority("Bravo.", "november"), 6)

    def test_new_item_keeps_text_and_records_inference(self):
        row = {"sha256": "a" * 64, "file": "/x.wav", "text": "Oui !", "grade": None, "role": None,
               "refs": ["MED2-PILOT-VOICE-GS-COMPARE-3-POS@2"], "source": "s", "date": "2026-09-03"}
        it = M.new_item(row, {})
        self.assertEqual(it["canonicalText"], "Oui !")
        self.assertEqual((it["grade"], it["role"], it["month"]), ("GS", "positive", "september"))
        self.assertEqual(it["inferredFromRef"], ["grade", "role"])
        row2 = dict(row, grade="MS", role="intro")
        self.assertNotIn("inferredFromRef", M.new_item(row2, {}))

    def test_sanity_pick_is_deterministic_and_follows_quotas(self):
        items, res = [], []
        for k, (m, st, txt) in enumerate([(m, st, t) for m in ("september", "october", "november", "december",
                                                                "january")
                                          for st in ("AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED")
                                          for t in ("plus grand", "Bravo")]):
            for r in ("intro", "help"):
                i = "%s-%d-%s" % (m, k, r)
                items.append({"id": i, "month": m, "role": r, "canonicalText": txt, "source": "library"})
                res.append({"id": i, "status": st})
        a = M.pick_sanity(items, {"items": res}, 20, random.Random(1))
        b = M.pick_sanity(items, {"items": res}, 20, random.Random(1))
        self.assertEqual([x["id"] for x in a], [x["id"] for x in b])
        self.assertEqual(len({x["id"] for x in a}), 20)
        st = {r["id"]: r["status"] for r in res}
        self.assertEqual(sum(st[x["id"]] == "AUTO_FAIL" for x in a), 3)
        self.assertEqual(sum(st[x["id"]] == "AUTO_PASS" for x in a), 6)
        self.assertGreaterEqual(sum("plus" in x["canonicalText"] for x in a), 4)


class Split(unittest.TestCase):
    def test_split_separates_sanity_and_recounts(self):
        with tempfile.TemporaryDirectory() as d:
            its = [{"id": "A@2", "refs": ["A@2", "B@2"], "sha256": "1"}, {"id": "S@1", "sha256": "2", "sanityControl": True}]
            Path(d, "items.jsonl").write_text("".join(json.dumps(i) + "\n" for i in its))
            Path(d, "results.json").write_text(json.dumps({"schema": "x", "totals": {}, "items": [
                {"id": "A@2", "sha256": "1", "status": "AUTO_PASS"}, {"id": "S@1", "sha256": "2", "status": "AUTO_FAIL"}]}))
            p = os.path.join(d, "plus")
            os.makedirs(p)
            Path(p, "plus-batch-decisions.jsonl").write_text(json.dumps({"sha256": "2"}) + "\n" + json.dumps({"sha256": "1"}) + "\n")
            M.split(d, p)
            r = json.load(open(os.path.join(d, "results.json")))
            self.assertEqual([o["id"] for o in r["items"]], ["A@2"])
            self.assertEqual(r["items"][0]["refs"], ["A@2", "B@2"])
            self.assertEqual((r["totals"]["analysed"], r["totals"]["AUTO_PASS"], r["totals"]["notAnalysed"]), (1, 1, 0))
            s = json.load(open(os.path.join(d, "sanity-results.json")))
            self.assertEqual([o["id"] for o in s["items"]], ["S@1"])
            self.assertTrue(os.path.isfile(os.path.join(d, "results-with-sanity.json")))
            self.assertEqual(Path(d, "plus-decisions.jsonl").read_text().count("\n"), 1)
            M.split(d, p)  # idempotent: re-run keeps the full file
            self.assertEqual(len(json.load(open(os.path.join(d, "results-with-sanity.json")))["items"]), 2)


@unittest.skipUnless(HAVE_NP, "prep needs the QA venv (numpy)")
class Refusal(unittest.TestCase):
    def test_bad_bytes_and_changed_text_are_refused(self):
        with tempfile.TemporaryDirectory() as d:
            good, bad, txt = (os.path.join(d, n) for n in ("g.wav", "b.wav", "t.wav"))
            for p, b in ((good, b"good"), (bad, b"bad"), (txt, b"txt")):
                Path(p).write_bytes(b)
            h = lambda b: sha256(b).hexdigest()
            rows = [{"sha256": h(b"good"), "file": good, "text": "Bravo.", "grade": "GS", "role": "intro",
                     "refs": ["R1@2"], "source": "s", "date": "2026-10-01"},
                    {"sha256": h(b"other"), "file": bad, "text": "Bravo.", "grade": "GS", "role": "intro",
                     "refs": ["R2@2"], "source": "s", "date": "2026-10-01"},
                    {"sha256": h(b"txt"), "file": txt, "text": "Bravo !", "grade": "GS", "role": "intro",
                     "refs": ["R3@2"], "source": "s", "date": "2026-10-01"}]
            needed = os.path.join(d, "needed.jsonl")
            Path(needed).write_text("".join(json.dumps(r) + "\n" for r in rows))
            Path(d, "renders.jsonl").write_text(json.dumps({"sha256": h(b"txt"), "text": "Bravo."}) + "\n")
            ref = os.path.join(d, "ref")
            os.makedirs(ref)
            Path(ref, "items.jsonl").write_text("")
            Path(ref, "results.json").write_text(json.dumps({"items": []}))
            work = os.path.join(d, "work")
            rc = M.prep(needed, ref, work, 0, [os.path.join(d, "renders.jsonl")])
            self.assertEqual(rc, 1)
            rep = json.load(open(os.path.join(work, "prep-report.json")))
            self.assertEqual(sorted(r["why"] for r in rep["refused"]),
                             ["sha256 mismatch", "text differs from render record"])
            ids = [json.loads(l)["id"] for l in open(os.path.join(work, "items.jsonl"))]
            self.assertEqual(ids, ["R1@2"])


if __name__ == "__main__":
    unittest.main()
