"""Phase 08.3 review #6 MINOR-1: the historical scan reads media-root/local-art/audio-ws JSON records, not only manifest.json."""
import json, os, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import scan_historical_refs as S  # noqa: E402

A, B, C, D = "a" * 64, "b" * 64, "c" * 64, "d" * 64


class ScanTest(unittest.TestCase):
    def put(self, rel, doc):
        p = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w") as fh:
            json.dump(doc, fh)

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="teka-p083-scan-")
        self.content = os.path.join(self.root, "content")
        self.build_root = os.path.join(self.root, "m", "media-root-v2")
        self.put("m/media-root-v2/manifest.json", {"assets": [{"mediaId": "ART", "version": 1, "sha256": A, "kind": "illustration"},
                                                              {"mediaId": "V", "version": 1, "sha256": C, "kind": "audio"}]})
        self.put("m/local-art-v1/local-art.json", {"records": [{"mediaId": "ART", "version": 1, "sha256": B}]})
        self.put("m/audio-ws/january-audio.json", [{"mediaId": "V", "version": 1, "sha256": D, "releaseEligibility": "isolated_evaluation_only"}])
        self.put("m/audio-ws/py/pkg/x.json", [{"mediaId": "PY", "version": 1, "sha256": A}, {"mediaId": "PY", "version": 1, "sha256": B}])
        self.put("m/other/notes.json", [{"mediaId": "N", "version": 1, "sha256": A}, {"mediaId": "N", "version": 1, "sha256": B}])
        self.put("content/v2/x/PS.json", {"media": [{"mediaId": "ART", "version": 1}, {"mediaId": "V", "version": 1}]})

    def test_records_scanned_and_pinned_review6_minor1(self):
        doc = S.build([self.root], self.content, [self.build_root])
        self.assertEqual(sorted(doc["refs"]), ["ART@1", "V@1"])  # py/ and non-record dirs ignored
        self.assertEqual(doc["pins"], {"ART@1": A, "V@1": C})
        self.assertEqual(doc["withIsolatedEvaluationOnlyBytes"], ["V@1"])
        self.assertEqual(doc["refusedUnpinned"], [])
        self.assertEqual(doc["recordFilesScanned"], 2)

    def test_manifest_only_mode_misses_record_reuse(self):
        self.assertEqual(dict(S.scan([self.root], records=False)[0]).keys() & {"ART@1"}, {"ART@1"})
        self.assertEqual(len(S.scan([self.root], records=False)[0]["ART@1"]), 1)  # the B bytes are only in a record file

    def test_used_ref_without_build_root_is_refused_unpinned(self):
        doc = S.build([self.root], self.content, [])
        self.assertEqual(doc["pins"], {})
        self.assertEqual(doc["refusedUnpinned"], ["ART@1", "V@1"])


if __name__ == "__main__":
    unittest.main()
