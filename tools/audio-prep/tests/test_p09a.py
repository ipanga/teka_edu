"""Phase 09-A audio stream: re-registration helpers (stdlib only, host-runnable)."""
import json
from pathlib import Path
import tempfile
import unittest

from teka_audio import reregister_09a as RR
from teka_audio.versions import VersionRegistry


class Rebind(unittest.TestCase):
    def doc(self, d):
        p = Path(self.t.name) / "L.json"
        p.write_text(d, encoding="utf-8")
        return p

    def setUp(self):
        self.t = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.t.cleanup()

    def test_only_the_version_changes(self):
        src = self.doc('{"a": {"introAudio": {"mediaId": "M", "version": 1}}, "media": {"requests": '
                       '[{"mediaId": "M", "version": 1, "kind": "audio"}, {"mediaId": "N", "version": 1}]}}')
        new = json.loads(RR.rebind(src, "M", 1, 3))
        self.assertEqual(new["a"]["introAudio"]["version"], 3)
        self.assertEqual(new["media"]["requests"][0]["version"], 3)
        self.assertEqual(new["media"]["requests"][1]["version"], 1)

    def test_missing_ref_refused(self):
        with self.assertRaises(SystemExit):
            RR.rebind(self.doc('{"x": {"mediaId": "M", "version": 2}}'), "M", 1, 3)

    def test_output_never_overwritten(self):
        with self.assertRaises(SystemExit):
            RR.run(self.t.name)

    def test_allocation_above_ambiguous_ref(self):
        reg = VersionRegistry()
        reg.observe("M@2", "a" * 64, "x")
        reg.observe("M@2", "b" * 64, "y")              # TD-52 shape: one ref, two byte sets
        self.assertEqual(reg.allocate("M", "b" * 64), "M@3")   # never reuses the ambiguous ref


if __name__ == "__main__":
    unittest.main()
