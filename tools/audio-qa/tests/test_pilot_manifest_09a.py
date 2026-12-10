"""Unit tests for scripts/pilot_manifest_09a.py (dispositions; stdlib only)."""
import importlib.util
import unittest
from pathlib import Path

_p = Path(__file__).resolve().parents[1] / "scripts" / "pilot_manifest_09a.py"
_s = importlib.util.spec_from_file_location("pilot_manifest_09a", _p)
M = importlib.util.module_from_spec(_s)
_s.loader.exec_module(M)


def row(dec, plays=0, pp=0, at="2026-12-10T00:00:00Z"):
    return {"decision": dec, "plays": plays, "passagePlays": pp, "played": plays + pp > 0, "at": at, "export": "x"}


class Disposition(unittest.TestCase):
    def test_no_decision_is_pending(self):
        self.assertEqual(M.disposition([])[0], "pending_listening")

    def test_unplayed_accept_is_not_heard(self):
        self.assertEqual(M.disposition([row("accepter")])[0], "unplayed_decision")

    def test_played_accept_is_heard(self):
        self.assertEqual(M.disposition([row("accepter", 1)])[0], "heard_accepted")
        self.assertEqual(M.disposition([row("accepter", 0, 2)])[0], "heard_accepted")

    def test_refusal_blocks_even_unplayed(self):
        self.assertEqual(M.disposition([row("refuser")])[0], "blocked")

    def test_unplayed_accept_after_refusal_stays_blocked(self):
        d = M.disposition([row("refuser", 1, at="1"), row("accepter", 0, at="2")])
        self.assertEqual(d[0], "blocked")
        self.assertIn("ignored", d[1])

    def test_played_accept_after_refusal_is_heard(self):
        self.assertEqual(M.disposition([row("a_regenerer", 1, at="1"), row("accepter", 1, at="2")])[0], "heard_accepted")

    def test_refusal_after_played_accept_blocks(self):
        self.assertEqual(M.disposition([row("accepter", 1, at="1"), row("incertain", 0, at="2")])[0], "blocked")


class Refs(unittest.TestCase):
    def test_audio_refs_skip_media_requests(self):
        doc = {"a": {"introAudio": {"mediaId": "X", "version": 2}}, "media": {"requests": [{"mediaId": "Y", "version": 1}]}}
        self.assertEqual(list(M.audio_refs(doc)), ["X@2"])


if __name__ == "__main__":
    unittest.main()
