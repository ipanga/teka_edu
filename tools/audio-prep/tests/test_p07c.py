"""Phase 07-C regressions: owner 07-B.1 decisions (plus de [plys] in context only), ledger integrity, 07-C package."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest

from tests.helpers import needs_voice, planner, word_final

PS = 1.28
EV = Path(os.environ.get("TEKA_EVIDENCE_ROOT", "/ev"))


@needs_voice
class OwnerB1PlusDe(unittest.TestCase):
    def plan(self, t, g="PS", disabled=()):
        return planner(tuple(disabled)).build("t", t, g)

    def test_plus_de_affirmative_quantity_is_plys(self):
        # owner 07-B.1 on I-PS-POS-OQLF: « Le son exact de « plus de » c'est [plys] »
        p = self.plan("Oui, ici il y a plus de bananes, même serrées.")
        self.assertEqual(word_final(p, "plus"), "plˈys")
        self.assertIn("PLUS-DE-QUANTITY", [r["rule"] for r in p["rulesApplied"]])

    def test_plus_not_generalised(self):
        # negation and other contexts keep their forms (no blanket [plys])
        self.assertEqual(word_final(self.plan("Il n’y a plus de bananes."), "plus"), "ply")
        self.assertEqual(word_final(self.plan("Il ne veut plus de pain."), "plus"), "ply")
        self.assertEqual(word_final(self.plan("Il n’y en a plus."), "plus"), "plyː")
        self.assertEqual(word_final(self.plan("Il est plus grand."), "plus"), "ply")
        self.assertEqual(word_final(self.plan("Awa n’est plus à la maison."), "plus"), "plyz")

    def test_plys_s_audible(self):
        # sibilant frames after « ply » before « de »: [plys] has a real [s], the OQLF [ply] form none
        from teka_audio.acoustics import fricative_after
        plys = fricative_after("wˈi, isˈiʲ il iʲ a plˈys də- banˈan, mˈɛm sɛʁˈe.", "a plˈys", PS, runs=4)
        ply = fricative_after("wˈi, isˈiʲ il iʲ a ply də- banˈan, mˈɛm sɛʁˈe.", "a ply", PS, runs=4)
        self.assertGreaterEqual(min(plys), 30)
        self.assertLessEqual(max(ply), 10)


class LedgerC(unittest.TestCase):
    def test_07b1_import_zero_mismatches_and_formats_decoded(self):
        from teka_audio import ledger_c
        docs = Path(os.environ.get("TEKA_REPO_DOCS", "/repo-docs"))
        if not (EV / "phase07c/owner-input").exists() or not docs.exists():
            self.skipTest("evidence or docs not mounted")
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "docs").symlink_to(docs)
            led = ledger_c.build(t, EV)
        imp = led["imports"][-1]
        self.assertEqual(imp["exportSha256"], ledger_c.EXPORT_SHA)
        self.assertEqual(imp["hashMismatches"], [])
        self.assertEqual(imp["counts"], {"accepter": 10, "refuser": 2, "a_regenerer": 1})
        rows = [d for d in led["decisions"] if d["import"] == imp["id"]]
        by = {d["sampleId"]: d for d in rows}
        self.assertEqual(by["I-PS-INTRO-07b1-alt"]["decision"], "accepter")
        self.assertEqual(by["I-PS-INTRO-07b1"]["decision"], "refuser")
        self.assertEqual(by["I-PS-POS-OQLF-07b"]["comment"], "Le son exact de « plus de » c'est [plys]")
        for sid in ("A-U24-dsp", "A-U25-dsp", "G-S-DIAG-07b1", "G-CH-DSP-07b1", "G-M-DSP-07b1"):
            self.assertIn("PLACEHOLDER", by[sid]["scope"])
        # a decision never moves to other bytes: every row keeps the exported sha256
        self.assertTrue(all(len(d["sha256"]) == 64 for d in rows))
        fm = {r["item"]: r for r in led["formatBlindTest"]["rows"]}
        self.assertEqual(fm["I-PS-INTRO"]["preferredVariant"], "opus-32k-ogg")
        self.assertEqual(fm["I-GS-INTRO"]["preferredVariant"], "opus-32k-ogg")
        self.assertEqual(fm["E-PAIN"]["preferredVariant"], "wav")
        self.assertEqual(fm["H-CARD-CHIEN"]["preferredVariant"], "mp3-64k")
        self.assertEqual(fm["I-MS-POS"]["preferredVariant"], "no preference")


class PackageC(unittest.TestCase):
    """The built 07-C package (TEKA_PACKAGE_DIR): byte identity, decisions only on identical bytes, labels."""

    def setUp(self):
        self.root = Path(os.environ.get("TEKA_PACKAGE_DIR", "/out"))
        p = self.root / "package-manifest.json"
        if not p.exists() or json.loads(p.read_text())["schema"] != "teka-v2-listening-07c-manifest/1":
            self.skipTest("07-C package not built / not mounted")
        self.man = json.loads(p.read_text())
        self.page = json.loads((self.root / "site/data.js").read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
        self.acts = json.loads((self.root / "site/data-activities.js").read_text(encoding="utf-8").split("=", 1)[1]
                               .strip().rstrip(";"))

    def samples(self):
        return [(it, s) for it in self.page["items"] for s in it.get("samples", [])]

    def test_site_files_hash(self):
        for _, s in self.samples():
            self.assertEqual(hashlib.sha256((self.root / "site" / s["src"]).read_bytes()).hexdigest(), s["sha256"])
        for a in self.acts["activities"]:
            for st in a["steps"]:
                for c in st["audio"]:
                    self.assertEqual(hashlib.sha256((self.root / "site" / c["src"]).read_bytes()).hexdigest(), c["sha256"])

    def test_predecisions_only_on_identical_bytes(self):
        exp = json.loads((EV / "phase07c/owner-input/teka-ecoute-07b1-5cff2886253c34ff-2026-12-08T16-01-15-980Z.json")
                         .read_text(encoding="utf-8"))
        decided = {(f["sampleId"], f["sha256"]) for f in exp["files"] if f["decision"]}
        seen = set()
        for _, s in self.samples():
            for p in s["preDecisions"]:
                if p["from"].startswith("07-B.1"):
                    self.assertIn((p["sampleId"], s["sha256"]), decided)
                    seen.add((p["sampleId"], s["sha256"]))
        self.assertEqual(seen, decided)  # every 07-B.1 decision shown, on its own file

    def test_regenerated_plus_de_is_new_bytes_with_plys(self):
        it = [i for i in self.page["items"] if i["id"] == "I-PS-POS-OQLF"][0]
        new = [s for s in it["samples"] if s["sampleId"] == "I-PS-POS-OQLF-07c"][0]
        old = [s for s in it["samples"] if s["sampleId"] == "I-PS-POS-OQLF-07b"][0]
        self.assertNotEqual(new["sha256"], old["sha256"])
        self.assertEqual(new["preDecisions"], [])
        self.assertIn("plˈys də-", new["plan"]["segments"][0]["phonemes"])
        self.assertEqual(old["role"], "previous")

    def test_dsp_labelled_placeholder(self):
        for _, s in self.samples():
            if s.get("dsp") or s["role"] == "dsp":
                self.assertTrue(s.get("placeholder"), s["sampleId"])
                self.assertIn("placeholder", s["roleLabel"])

    def test_real_sounds_have_licence_and_untouched_original(self):
        n = 0
        for it, s in self.samples():
            if s["role"] != "real":
                continue
            n += 1
            self.assertTrue(s["license"] and s["author"] and s["sourcePage"], s["sampleId"])
            self.assertNotIn("NC", s["license"].upper().replace("NC-", "NC"), s["sampleId"])
            rec = [r for r in self.man["realSounds"] if r.get("originalSha256") == s["originalSha256"]][0]
            folder = EV / rec["dir"].split("/")[0] / "audio/real-sounds/originals" / rec["dir"].split("/")[1]
            orig = folder / rec["originalFile"]
            self.assertEqual(hashlib.sha256(orig.read_bytes()).hexdigest(), s["originalSha256"])
        self.assertGreater(n, 0)
        self.assertTrue(any(r.get("excluded") for r in self.man["realSounds"]))  # white noise never offered

    def test_activities_cover_three_grades_in_child_order(self):
        grades = {a["grade"] for a in self.acts["activities"]}
        self.assertEqual(grades, {"PS", "MS", "GS"})
        for a in self.acts["activities"]:
            keys = [s["key"] for s in a["steps"] if not s["key"].endswith("-real")]
            self.assertEqual(keys, ["intro", "prompt", "retry", "help", "positive"], a["id"])
            for st in a["steps"]:
                main = st["audio"][0]
                if main["kind"] == "accepted":
                    self.assertIn(main["decision"], ("correct", "accepter"))


if __name__ == "__main__":
    unittest.main()
