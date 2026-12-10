"""Phase 08.3: build_audio_status.py binding + speech adoption + routing fixes (only toward more caution)."""
import json, os, sys, tempfile, unittest, hashlib
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import build_audio_status as B  # noqa: E402

h = lambda s: hashlib.sha256(s.encode()).hexdigest()


class StatusTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-p083-bas-")
        self.n = 0

    def f(self, doc, suffix=".json"):
        self.n += 1
        p = os.path.join(self.d, "f%d%s" % (self.n, suffix))
        with open(p, "w") as fh:
            if suffix == ".jsonl":
                fh.write("".join(json.dumps(x) + "\n" for x in doc))
            else:
                json.dump(doc, fh)
        return p

    def build(self, binding, adoption=None, fixes=None):
        lessons = self.f({"lessons": [{"media": [{"id": "A", "version": 1, "sha256": h("A1")}, {"id": "B", "version": 1, "sha256": h("B1")}]}]})
        argv = ["--whatif", self.f([], ".jsonl"), "--binding", self.f(binding), "--lessons", lessons, "--out", os.path.join(self.d, "out%d.json" % self.n)]
        if adoption:
            argv += ["--adoption", self.f(adoption)]
        if fixes:
            argv += ["--routing-fixes", self.f(fixes)]
        code = B.main(argv)
        return code, (json.load(open(argv[argv.index("--out") + 1])) if code == 0 else None)

    BIND = {"schema": "teka-p082-regen-binding/1",
            "lessons": [{"changes": [{"mediaId": "A", "from": 1, "to": 2}, {"mediaId": "B", "from": 1, "to": 2}]}],
            "bindings": [{"mediaId": "A", "candidate": "A@2", "sha256": h("A2"), "status": "AUTO_PASS"},
                         {"mediaId": "B", "candidate": "B@2", "sha256": h("B2"), "status": "FOCUSED_REVIEW"}]}

    def fix(self, ref, sha, frm="AUTO_PASS", to="FOCUSED_REVIEW"):
        return {"schema": "teka-v2-p083-routing-fixes/1", "statusFixes": [{"newRef": ref, "sha256": sha, "from": frm, "to": to}]}

    def test_routing_fix_makes_auto_pass_focused(self):
        code, doc = self.build(self.BIND, fixes=self.fix("A@2", h("A2")))
        self.assertEqual(code, 0)
        self.assertEqual({f["newRef"]: f["status"] for f in doc["files"]}, {"A@2": "HUMAN_REVIEW_REQUIRED", "B@2": "HUMAN_REVIEW_REQUIRED"})

    def test_routing_fix_refused_when_bytes_differ_or_less_caution(self):
        self.assertEqual(self.build(self.BIND, fixes=self.fix("A@2", h("other")))[0], 2)
        self.assertEqual(self.build(self.BIND, fixes=self.fix("B@2", h("B2"), "FOCUSED_REVIEW", "AUTO_PASS"))[0], 2)

    def test_speech_adoption_only_adopted_accepted_rows(self):
        ad = {"schema": "teka-v2-p083-adoption/1", "rows": [
            {"ref": "B@1", "candidateSha256": h("B3"), "adoptedVersion": "B@3", "ownerDecision": "accepter"},
            {"ref": "A@1", "candidateSha256": h("Ax"), "adoptedVersion": None, "ownerDecision": "refuser"}]}
        code, doc = self.build(self.BIND, adoption=ad)
        self.assertEqual(code, 0)
        self.assertIn(("B@3", "UNVERIFIED"), [(f.get("newRef"), f["status"]) for f in doc["files"]])
        self.assertNotIn(h("Ax"), [f["sha256"] for f in doc["files"]])
        bad = {"schema": "teka-v2-p083-adoption/1", "rows": [{"ref": "B@1", "candidateSha256": h("B3"), "adoptedVersion": "B@3", "ownerDecision": "refuser"}]}
        self.assertEqual(self.build(self.BIND, adoption=bad)[0], 2)

    def test_one_new_ref_two_byte_sets_refused(self):
        ad = {"schema": "teka-v2-p083-adoption/1", "rows": [{"ref": "B@1", "candidateSha256": h("B9"), "adoptedVersion": "B@2", "ownerDecision": "accepter"}]}
        self.assertEqual(self.build(self.BIND, adoption=ad)[0], 2)


if __name__ == "__main__":
    unittest.main()
