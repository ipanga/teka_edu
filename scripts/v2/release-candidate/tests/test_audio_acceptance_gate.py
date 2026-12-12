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


def state(files, manifest_sha=None):
    return {"schema": "teka-v2-audio-acceptance/1", "policy": "teka-audio-acceptance/2.3.0 (test)",
            "inputs": {"pilotManifestSha256": manifest_sha},
            "files": [{"sha256": s, "state": st, "reasons": [st.lower()], "reasonsFr": ["r"]} for s, st in files]}


class Gate(unittest.TestCase):
    def setUp(self):
        self.t = Path(tempfile.mkdtemp())

    def write(self, doc, sums_ok=True):
        if doc["inputs"]["pilotManifestSha256"] is None and (self.t / "m.json").exists():
            doc["inputs"]["pilotManifestSha256"] = hashlib.sha256((self.t / "m.json").read_bytes()).hexdigest()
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
        m = self.manifest({"L1": [A, B]})
        st, su = self.write(state([(A, "AUTO_ACCEPTED"), (B, "HUMAN_ACCEPTED")]))
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m]), 0)

    def test_any_non_eligible_file_excludes_the_lesson(self):
        for bad in ("HUMAN_REVIEW_REQUIRED", "REGENERATION_REQUIRED", "BLOCKED"):
            m = self.manifest({"L1": [A, B], "L2": [A]})
            st, su = self.write(state([(A, "AUTO_ACCEPTED"), (B, bad)]))
            out = self.t / "o.json"
            self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m, "--out", str(out)]), 1)
            self.assertEqual(json.loads(out.read_text())["excluded"], ["L1"])

    def test_min_policy_floor(self):
        # 2.6 (TD-86): a post-TD-86 package names --min-policy 2.6; a 2.3-2.5 state is refused, a 2.6 state passes
        m = self.manifest({"L1": [A]})
        st, su = self.write(state([(A, "AUTO_ACCEPTED")]))
        with self.assertRaises(SystemExit):
            G.main(["--state", st, "--sums", su, "--manifest", m, "--min-policy", "2.6"])
        with self.assertRaises(SystemExit):
            G.main(["--state", st, "--sums", su, "--manifest", m, "--min-policy", "two"])
        d = state([(A, "AUTO_ACCEPTED")])
        d["policy"] = "teka-audio-acceptance/2.6.0 (test)"
        st, su = self.write(d)
        out = self.t / "o.json"
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m, "--min-policy", "2.6", "--out", str(out)]), 0)
        self.assertEqual(json.loads(out.read_text())["minPolicy"], "2.6")

    def test_changed_bytes_are_unknown_and_never_eligible(self):
        m = self.manifest({"L1": [C]})
        st, su = self.write(state([(A, "AUTO_ACCEPTED")]))
        out = self.t / "o.json"
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m, "--out", str(out)]), 1)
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


class OwnerPolicyState(Gate):
    REC = {"id": "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11",
           "sha256": "ee9395f9d89851c81836d374c5657e8592f976fe17679608211cdb14fa7c181b"}

    def doc(self, policy, rec):
        d = state([(A, "OWNER_POLICY_ACCEPTED")])
        d["policy"] = policy
        d["inputs"]["corrections"] = {"buildInputs": {"ownerPolicy": rec}}
        return d

    def test_owner_policy_state_passes_only_with_policy_2_and_the_exact_record(self):
        m = self.manifest({"L1": [A]})
        st, su = self.write(self.doc("teka-audio-acceptance/2.3.0 (t)", self.REC))
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m]), 0)
        for pol, rec in (("teka-audio-acceptance/1.2.1 (t)", self.REC), ("teka-audio-acceptance/2.2.0 (t)", self.REC), ("teka-audio-acceptance/2.3.0 (t)", None),
                         ("teka-audio-acceptance/2.3.0 (t)", dict(self.REC, sha256="z" * 64)),
                         ("teka-audio-acceptance/2.3.0 (t)", dict(self.REC, sha256="0" * 64)),
                         ("teka-audio-acceptance/2.3.0 (t)", dict(self.REC, id="OTHER"))):
            m = self.manifest({"L1": [A]})
            st, su = self.write(self.doc(pol, rec))
            with self.assertRaises(SystemExit, msg=str((pol, rec))):
                G.main(["--state", st, "--sums", su, "--manifest", m])


    def test_final_review_major1_old_policies_are_refused_even_without_owner_policy_files(self):
        # REVIEW-FINAL-09A2 MAJOR-1: the floor applied only to states holding OWNER_POLICY_ACCEPTED
        for pol in ("teka-audio-acceptance/1.0.0 (t)", "teka-audio-acceptance/1.2.1 (t)", "teka-audio-acceptance/2.0.0 (t)",
                    "teka-audio-acceptance/2.2.0 (t)", "teka-audio-acceptance/3.0.0 (t)", "teka-audio-acceptance/2.x (t)"):
            d = state([(A, "AUTO_ACCEPTED")])
            d["policy"] = pol
            m = self.manifest({"L1": [A]})
            st, su = self.write(d)
            with self.assertRaises(SystemExit, msg=pol):
                G.main(["--state", st, "--sums", su, "--manifest", m])
        for pol in ("teka-audio-acceptance/2.3.0 (t)", "teka-audio-acceptance/2.10.1 (t)"):
            d = state([(A, "AUTO_ACCEPTED")])
            d["policy"] = pol
            st, su = self.write(d)
            self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", self.manifest({"L1": [A]})]), 0, pol)

class ReviewRegressions(Gate):
    def test_M1_only_with_an_unknown_lesson_is_refused(self):
        m = self.manifest({"L1": [A]})
        st, su = self.write(state([(A, "AUTO_ACCEPTED")]))
        with self.assertRaises(SystemExit) as e:
            G.main(["--state", st, "--sums", su, "--manifest", m, "--only", "L9"])
        self.assertEqual(e.exception.code, 2)

    def test_M1_lesson_without_audio_is_not_eligible(self):
        m = self.manifest({"L1": []})
        st, su = self.write(state([(A, "AUTO_ACCEPTED")]))
        self.assertEqual(G.main(["--state", st, "--sums", su, "--manifest", m]), 1)

    def test_m3_state_built_from_another_manifest_is_refused(self):
        st, su = self.write(state([(A, "AUTO_ACCEPTED")], manifest_sha="f" * 64))
        m = self.manifest({"L1": [A]})
        with self.assertRaises(SystemExit) as e:
            G.main(["--state", st, "--sums", su, "--manifest", m])
        self.assertEqual(e.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
