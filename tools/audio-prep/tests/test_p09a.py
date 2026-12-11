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


class SharedPlaybackReview12(unittest.TestCase):
    """Review #12 NEW-2, cases of pb-forgery12.py: rule chosen by the export schema; burstFlag always fails closed."""

    def setUp(self):
        from teka_audio import playback as PB
        self.PB = PB
        self.base = dict(sha256="a" * 64, decision="accepter", decidedBy={"listener": "V", "role": "owner"}, roleSlot="owner",
                         updatedAt="2026-12-10T10:00:00Z", plays=1, listenedS=2.0, duration=2.0, coverage=1, listenedToEnd=True,
                         firstPlayAt="2026-12-10T09:59:00Z", lastFullPlayEndedAt="2026-12-10T09:59:30Z",
                         lastFullPlayCoverage=1, burstFlag=False)
        self.S9 = PB.SCHEMA_09A

    def test_09a_row_stripped_of_09a_keys_not_played(self):
        leg = {k: v for k, v in self.base.items() if k not in self.PB.NINE_A_KEYS}
        self.assertFalse(self.PB.played(dict(leg, burstFlag=False), schema=self.S9)[0])       # by schema
        self.assertFalse(self.PB.played(dict(leg, burstFlag=False))[0])                        # by remaining markers
        self.assertEqual(self.PB.played(dict(leg, burstFlag=True))[1], "burst_flag")

    def test_burst_flag_always_fails_closed(self):
        for sch in (None, self.S9, "teka-v2-listening-083-decisions/1", self.PB.LEDGER):
            self.assertEqual(self.PB.played({"decision": "accepter", "plays": 3, "burstFlag": True,
                                             "updatedAt": "2026-12-01T00:00:00Z"}, schema=sch)[:2], (False, "burst_flag"))

    def test_missing_decision_time_is_inconsistent(self):
        self.assertIn("no_decision_time", self.PB.played(dict(self.base, updatedAt=None), schema=self.S9)[1])
        self.assertIn("no_decision_time", self.PB.played({"decision": "accepter", "plays": 1},
                                                          schema="teka-v2-listening-083-decisions/1")[1])

    def test_09a_fields_in_a_legacy_export_fail_closed(self):
        self.assertIn("09a_fields_in_legacy_export",
                      self.PB.played(self.base, schema="teka-v2-listening-083-decisions/1")[1])

    def test_09a_schema_needs_plays(self):
        self.assertFalse(self.PB.played(dict(self.base, plays=0, coverage=0, listenedToEnd=False), schema=self.S9)[0])

    def test_consistent_row_still_counts(self):
        self.assertTrue(self.PB.played(self.base, "2026-12-10T10:01:00Z", schema=self.S9)[0])


class SharedPlaybackReview14(unittest.TestCase):
    """Review #14 N5: hand-edited 09-A rows fail closed (strict types), never pass and never crash."""

    def setUp(self):
        from teka_audio import playback as PB
        self.PB = PB
        self.base = dict(sha256="a" * 64, decision="accepter", decidedBy={"listener": "V", "role": "owner"}, roleSlot="owner",
                         updatedAt="2026-12-10T10:00:00Z", plays=1, listenedS=2.0, duration=2.0, coverage=1, listenedToEnd=True,
                         firstPlayAt="2026-12-10T09:59:00Z", lastFullPlayEndedAt="2026-12-10T09:59:30Z",
                         lastFullPlayCoverage=1, burstFlag=False)

    def P(self, **kw):
        return self.PB.played(dict(self.base, **kw), "2026-12-10T10:01:00Z", schema=self.PB.SCHEMA_09A)

    def test_baseline_counts(self):
        self.assertTrue(self.P()[0])

    def test_unparseable_timestamps_fail_closed(self):
        for k in ("updatedAt", "lastFullPlayEndedAt", "firstPlayAt"):
            ok, why, _ = self.P(**{k: "not-a-date"})
            self.assertFalse(ok, k)
            self.assertIn("bad_timestamp:" + k, why)
        ok, why, _ = self.P(updatedAt=12345)
        self.assertFalse(ok)
        self.assertFalse(self.PB.played(self.base, "yesterday", schema=self.PB.SCHEMA_09A)[0])   # bad exportedAt

    def test_burst_flag_any_non_false_value_fails_closed(self):
        for v in ("true", "false", 1, 0, "yes", [], {}):
            self.assertEqual(self.P(burstFlag=v)[:2], (False, "burst_flag"), repr(v))
        self.assertTrue(self.P(burstFlag=None)[0])

    def test_non_numeric_values_never_crash(self):
        for k, v in (("coverage", "abc"), ("plays", "1"), ("lastFullPlayCoverage", "1"), ("listenedS", "x"),
                     ("duration", True), ("coverage", float("nan")), ("plays", None)):
            ok, why, _ = self.P(**{k: v})
            self.assertFalse(ok, (k, v))
        self.assertIn("bad_number:coverage", self.P(coverage="abc")[1])

    def test_booleans_must_be_booleans(self):
        self.assertIn("bad_boolean:listenedToEnd", self.P(listenedToEnd="true")[1])
        self.assertIn("bad_object:decidedBy", self.P(decidedBy="owner")[1])

    def test_legacy_rows_typed_too(self):
        S83 = "teka-v2-listening-083-decisions/1"
        self.assertTrue(self.PB.played({"decision": "accepter", "plays": 2, "updatedAt": "2026-12-01T00:00:00Z"}, schema=S83)[0])
        self.assertFalse(self.PB.played({"decision": "accepter", "plays": "2", "updatedAt": "2026-12-01T00:00:00Z"}, schema=S83)[0])
        self.assertFalse(self.PB.played({"decision": "accepter", "plays": 2, "updatedAt": "hier"}, schema=S83)[0])
