"""Release audio gate (09-A.1). python3 -m unittest discover -s scripts/v2/release-candidate/tests"""
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

_p = Path(__file__).resolve().parents[1] / "audio_acceptance_gate.py"
_s = importlib.util.spec_from_file_location("gate", _p)
G = importlib.util.module_from_spec(_s)
_s.loader.exec_module(G)

A, B, C = "a" * 64, "b" * 64, "c" * 64


def state(files):
    return {"schema": "teka-v2-audio-acceptance/1", "policy": "teka-audio-acceptance/1.0.0 (test)",
            "files": [{"sha256": s, "state": st, "reasons": [st.lower()], "reasonsFr": ["r"]} for s, st in files]}


class Gate(unittest.TestCase):
    def setUp(self):
        self.t = Path(tempfile.mkdtemp())

    def write(self, doc, sums_ok=True):
        p = self.t / "acceptance-state.json"
        b = json.dumps(doc).encode()
        p.write_bytes(b)
        (self.t / "SHA256SUMS").write_text("%s  acceptance-state.json\n" % (hashlib.sha256(b).hexdigest() if sums_ok else "0" * 64))
        return str(p), str(self.t / "SHA256SUMS")

    def manifest(self, slots):
        p = self.t / "m.json"
        p.write_text(json.dumps({"slots": [{"slot": k, "lessonKey": k, "audio": [{"ref": "R@1", "sha256": s} for s in v]}
                                           for k, v in slots.items()]}))
        return str(p)

    def test_auto_and_human_accepted_lessons_pass(self):
        st, su = self.write(state([(A, "AUTO_ACCEPTED"), (B, "HUMAN_ACCEPTED")]))
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", self.manifest({"L1": [A, B]})]), 0)

    def test_any_non_eligible_file_excludes_the_lesson(self):
        for bad in ("HUMAN_REVIEW_REQUIRED", "REGENERATION_REQUIRED", "BLOCKED"):
            st, su = self.write(state([(A, "AUTO_ACCEPTED"), (B, bad)]))
            m = self.manifest({"L1": [A, B], "L2": [A]})
            out = self.t / "o.json"
            self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m, "--out", str(out)]), 1)
            self.assertEqual(json.loads(out.read_text())["excluded"], ["L1"])

    def test_changed_bytes_are_unknown_and_never_eligible(self):
        st, su = self.write(state([(A, "AUTO_ACCEPTED")]))
        out = self.t / "o.json"
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", self.manifest({"L1": [C]}), "--out", str(out)]), 1)
        self.assertEqual(json.loads(out.read_text())["results"][0]["blocking"][0]["state"], "UNKNOWN")

    def test_unfrozen_or_modified_state_is_refused(self):
        st, su = self.write(state([(A, "AUTO_ACCEPTED")]), sums_ok=False)
        with self.assertRaises(SystemExit) as e:
            G.main(["--state", st, "--sums", su, "--manifest", self.manifest({"L1": [A]})])
        self.assertEqual(e.exception.code, 2)

    def test_unknown_policy_is_refused(self):
        d = state([(A, "AUTO_ACCEPTED")])
        d["policy"] = "something-else/2"
        st, su = self.write(d)
        with self.assertRaises(SystemExit):
            G.main(["--state", st, "--sums", su, "--manifest", self.manifest({"L1": [A]})])


if __name__ == "__main__":
    unittest.main()
