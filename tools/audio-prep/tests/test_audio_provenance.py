"""Rendered audio: completeness, pauses, clipping, loudness (cross-checked with FFmpeg), determinism, provenance,
append-only store. These are automated signals only: they never replace human listening."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

from tests.helpers import needs_voice, planner, provider_and_profile

TEXTS = [
    ("PS", "Où y a-t-il le plus de bananes ?"),
    ("MS", "Oka coupe les mots en morceaux en tapant dans ses mains. Écoute : pa, ra, pluie. Trois tapes : le mot parapluie a trois syllabes."),
    ("GS", "Le petit mot « parce que » dit pourquoi. Écoute : « Le garçon se tient le ventre parce qu’il a faim. »"),
    ("PS", "Rouge, bleu, rouge… et après ?"),
]


def ffmpeg_lufs(data):
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        f.write(data)
        f.flush()
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", f.name, "-af", "ebur128=peak=true", "-f", "null", "-"],
                           capture_output=True, text=True)
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr)
    return float(m[-1])


@needs_voice
class RenderedAudio(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from teka_audio.render import render
        prov, prof = provider_and_profile()
        cls.prof = prof
        cls.renders = []
        for k, (g, t) in enumerate(TEXTS):
            p = planner().build("T%d" % k, t, g)
            data, pv = render(p, prov, prof, "T%d" % k, "test")
            cls.renders.append((p, data, pv))

    def test_deterministic_bytes(self):
        from teka_audio.render import render
        prov, prof = provider_and_profile()
        p, data, pv = self.renders[0]
        data2, pv2 = render(p, prov, prof, "T0", "test")
        self.assertEqual(sha256(data).hexdigest(), sha256(data2).hexdigest())
        self.assertEqual(pv["settings"]["seed"], pv2["settings"]["seed"])

    def test_no_clipping_and_true_peak(self):
        for p, data, pv in self.renders:
            self.assertEqual(pv["output"]["clippedSamples"], 0)
            self.assertLessEqual(pv["output"]["truePeakDbtp"], -1.45)

    def test_loudness_target_and_ffmpeg_crosscheck(self):
        for p, data, pv in self.renders:
            self.assertAlmostEqual(pv["output"]["lufs"], -20.0, delta=0.3)
            self.assertAlmostEqual(ffmpeg_lufs(data), pv["output"]["lufs"], delta=1.0)

    def test_completeness_no_truncation(self):
        for p, data, pv in self.renders:
            speech = [e for e in pv["timeline"] if e["type"] == "speech"]
            self.assertEqual(len(speech), sum(1 for s in p["segments"] if s["type"] == "speech"))
            for e in speech:
                # every chunk long enough for its phonemes, and its end decayed before the fade (not cut mid-sound)
                self.assertGreaterEqual(e["msPerPhoneme"], 40, e)
                if e["phonemes"] >= 3:  # excluding the fixed 120 ms of trim margins; catches runaway output
                    self.assertLessEqual((e["durationMs"] - 120) / e["phonemes"], 300, e)
                self.assertLessEqual(e["durationMs"], 120 + 260 * e["phonemes"] + 400, e)
                self.assertLess(e["endRmsDb"], -30, e)
                self.assertGreater(e["rawDurationMs"], 0)
            planned = p["lead_ms"] + p["tail_ms"] + sum(e["durationMs"] for e in pv["timeline"])
            self.assertAlmostEqual(pv["output"]["durationMs"], planned, delta=5)
            self.assertGreaterEqual(pv["output"]["leadSilenceMs"], 100)
            self.assertGreaterEqual(pv["output"]["tailSilenceMs"], 200)

    def test_pause_durations_measured(self):
        from teka_audio.audio import read_wav_bytes, silent_runs
        for p, data, pv in self.renders:
            x, rate = read_wav_bytes(data)
            runs = silent_runs(x, rate, thr_db=-50, frame_ms=10, min_ms=30)
            for e in pv["timeline"]:
                if e["type"] != "pause":
                    continue
                hits = [r for r in runs if r[0] <= e["startMs"] + 10 and r[0] + r[1] >= e["startMs"] + e["durationMs"] - 10]
                self.assertTrue(hits, ("no silence covering planned pause", e))
                self.assertLessEqual(hits[0][1], e["durationMs"] + 350, (e, hits))

    def test_provenance_complete_and_matches_bytes(self):
        from teka_audio.render import check_provenance
        for p, data, pv in self.renders:
            self.assertEqual(check_provenance(pv, data), [])
            self.assertEqual(pv["engine"]["modelSha256"], self.prof["modelSha256"])
            self.assertEqual(pv["plan"]["planSha256"], p["planSha256"])
            self.assertTrue(pv["status"]["release"].startswith("not releasable"))
            self.assertIn("pending", pv["status"]["listening"])
        p, data, pv = self.renders[0]
        bad = dict(pv, output=dict(pv["output"], sha256="0" * 64))
        self.assertIn("output.sha256 does not match the bytes", check_provenance(bad, data))

    def test_recording_slot_refused_without_preview(self):
        from teka_audio.render import NeedsRecording, render
        prov, prof = provider_and_profile()
        p = planner().build("S", "Quel nom commence par le son « sss » ?", "GS")
        with self.assertRaises(NeedsRecording):
            render(p, prov, prof, "S", "test")
        data, pv = render(p, prov, prof, "S", "test", preview_slots=True)
        self.assertIn("recording-slot", pv["status"]["release"])


@needs_voice
class AppendOnlyStoreTests(unittest.TestCase):
    def test_store_never_overwrites(self):
        from teka_audio.render import render
        from teka_audio.store import AppendOnlyStore, StoreError
        prov, prof = provider_and_profile()
        with tempfile.TemporaryDirectory() as d:
            st = AppendOnlyStore(d)
            p1 = planner().build("A", "Touche la tasse.", "PS")
            data1, pv1 = render(p1, prov, prof, "A", "test")
            wav, provf = st.put(data1, pv1)
            m1 = os.stat(wav).st_mtime_ns
            wav_again, provf_again = st.put(data1, dict(pv1, createdAt="later"))
            self.assertEqual(wav, wav_again)
            self.assertEqual(provf, provf_again)
            self.assertEqual(os.stat(wav).st_mtime_ns, m1)
            p2 = planner().build("A", "Touche le nez.", "PS")
            data2, pv2 = render(p2, prov, prof, "A", "test")
            wav2, _ = st.put(data2, pv2)
            self.assertNotEqual(wav, wav2)
            self.assertEqual(len(list(Path(d, "audio").glob("*.wav"))), 2)
            self.assertEqual(sha256(Path(wav).read_bytes()).hexdigest(), pv1["output"]["sha256"])
            with self.assertRaises(StoreError):
                st.put(data2, pv1)  # provenance of other bytes
            lines = Path(d, "index.jsonl").read_text().splitlines()
            self.assertEqual(len(lines), 3)


@needs_voice
class OwnerImport(unittest.TestCase):
    def test_reconciled_totals(self):
        from teka_audio.owner_import import reconcile
        exp = Path("/owner/teka-comparaison-voix-07a-8bac0b091c03646f-2026-12-08T09-26-38-544Z.json").read_bytes()
        key = Path("/src07a/key/reveal-key.json").read_bytes()
        self.assertEqual(sha256(exp).hexdigest(), "d2cb1a4a7c79ba548ac3c5b65217856050d2dbfee5096441db5fb42186f44a85")
        r = reconcile(exp, key)
        self.assertEqual(r["problems"], [])
        self.assertEqual(r["totals"]["preferred"], {"A": 6, "B": 12, "C": 7})
        self.assertEqual(r["totals"]["unclear"], {"A": 0, "B": 0, "C": 17})
        self.assertEqual(r["totals"]["items"], 25)
        u04 = [i for i in r["items"] if i["utteranceId"] == "U04"][0]
        self.assertIn("manque", [s for s in u04["samples"] if s["variant"] == "B"][0]["comment"])


class PackageOutputs(unittest.TestCase):
    """Checks the built listening package (skipped until package.py has run)."""
    # 07-B.1: the 07-B package is mounted read-only at /prev07b; TEKA_PACKAGE_DIR now holds the 07-B.1 package
    ROOT = Path(os.environ.get("TEKA_PACKAGE_07B_DIR", "/prev07b"))

    def setUp(self):
        p = self.ROOT / "package-manifest.json"
        if not p.exists() or json.loads(p.read_text()).get("schema") != "teka-v2-listening-07b-manifest/1":
            self.skipTest("07-B listening package not built / not mounted")

    def test_manifest_matches_files(self):
        m = json.loads((self.ROOT / "package-manifest.json").read_text())
        self.assertTrue(40 <= m["audioSamples"] <= 60, m["audioSamples"])
        data = (self.ROOT / "site" / "data.js").read_text()
        page = json.loads(data[data.index("{"):data.rindex("}") + 1])
        self.assertEqual(page["build"], m["build"])
        n = 0
        for it in page["items"]:
            for s in it.get("samples", []):
                n += 1
                b = (self.ROOT / "site" / s["src"]).read_bytes()
                self.assertEqual(sha256(b).hexdigest(), s["sha256"], s["sampleId"])
                if s["role"] == "corrected":
                    prov = json.loads((self.ROOT / "store" / "provenance" / (s["sha256"] + ".json")).read_text())
                    self.assertEqual(prov["output"]["sha256"], s["sha256"])
                    self.assertTrue((self.ROOT / "store" / "audio" / (s["sha256"] + ".wav")).exists())
        self.assertEqual(n, m["audioSamples"])


if __name__ == "__main__":
    unittest.main()
