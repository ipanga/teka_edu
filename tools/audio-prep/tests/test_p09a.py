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


class SharedPlayback(unittest.TestCase):
    """Review #9 MINOR-5: THE shared « played » definition."""

    def setUp(self):
        from teka_audio import playback as PB
        self.PB = PB
        self.ok = {"decision": "accepter", "plays": 1, "coverage": 0.99, "duration": 2.0, "listenedS": 1.98,
                   "updatedAt": "2026-12-01T10:00:05Z", "firstPlayAt": "2026-12-01T10:00:00Z",
                   "lastFullPlayEndedAt": "2026-12-01T10:00:03Z", "lastFullPlayCoverage": 0.99,
                   "decidedBy": {"listener": "O", "role": "owner"}, "roleSlot": "owner"}

    def test_full_play_bound_counts(self):
        self.assertEqual(self.PB.played(self.ok)[:2], (True, "full_play_bound_to_decision"))

    def test_rejections(self):
        P = self.PB.played
        self.assertEqual(P(dict(self.ok, burstFlag=True))[1], "burst_flag")
        self.assertIn("coverage_without_plays", P(dict(self.ok, plays=0))[1])
        self.assertIn("future_timestamp", P(dict(self.ok, updatedAt="2099-01-01T00:00:00Z"))[1])
        self.assertIn("roleSlot_conflicts", P(dict(self.ok, roleSlot="reviewer"))[1])
        self.assertFalse(P(dict(self.ok, lastFullPlayEndedAt=None, lastFullPlayCoverage=None))[0])

    def test_legacy_and_roles(self):
        self.assertTrue(self.PB.played({"decision": "accepter", "plays": 2})[0])
        self.assertFalse(self.PB.played({"decision": "accepter"})[0])
        self.assertEqual(self.PB.role_slot("owner"), "owner")
        self.assertEqual(self.PB.role_slot("francophone"), "reviewer")
        self.assertIsNone(self.PB.role_slot("autre"))
