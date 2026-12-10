"""Unit tests for scripts/build_site_09a.py (output guard, exact-bytes copy) and scripts/workload_09a.py (played-only
counting on the real evidence when present). Stdlib only."""
import hashlib
import importlib.util
import tempfile
import unittest
from pathlib import Path

_d = Path(__file__).resolve().parents[1] / "scripts"


def _load(name):
    s = importlib.util.spec_from_file_location(name, _d / (name + ".py"))
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


B = _load("build_site_09a")
W = _load("workload_09a")


class SiteBuilder(unittest.TestCase):
    def test_refuses_output_outside_phase09a_audio(self):
        with self.assertRaises(SystemExit) as c:
            B.main(["--manifest", "/nonexistent.json", "--out", tempfile.mkdtemp()])
        self.assertIn("phase09a/audio", str(c.exception))

    def test_audio_copy_checks_declared_sha(self):
        with tempfile.TemporaryDirectory() as t:
            src = Path(t) / "a.wav"
            src.write_bytes(b"RIFF-test-bytes")
            a = B.Audio(Path(t) / "site")
            sha = hashlib.sha256(b"RIFF-test-bytes").hexdigest()
            name = a.put(src, sha)
            self.assertEqual(name, "qa-audio-09a/%s.wav" % sha)
            self.assertEqual((Path(t) / "site" / name).read_bytes(), b"RIFF-test-bytes")
            with self.assertRaises(SystemExit):
                a.put(src, "0" * 64)

    def test_storage_key_not_tied_to_build(self):
        self.assertEqual(B.STORAGE_KEY, "teka-ecoute-09a/v1")


@unittest.skipUnless((W.PM.EV / "phase083/review/population/population.jsonl").is_file(), "evidence not present")
class WorkloadOnEvidence(unittest.TestCase):
    def test_unplayed_decisions_never_counted_as_heard(self):
        d = W.run()
        t = d["septJan"]
        self.assertEqual(sum(t["byDisposition"].values()), t["distinctFiles"])
        self.assertEqual(sum(v["distinctFiles"] for v in d["byMonth"].values()), t["distinctFiles"])
        self.assertLess(t["byDisposition"]["heard_accepted"], 100)
        self.assertEqual(t["remaining"], t["byDisposition"]["pending_listening"] + t["byDisposition"]["unplayed_decision"])


if __name__ == "__main__":
    unittest.main()
