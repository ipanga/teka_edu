"""Phase 07-B.1 regressions: one test per owner « a_corriger » of the 07-B export (needs the container)."""
import importlib.util
import json
import unittest

if importlib.util.find_spec("numpy") is None:   # only a missing numpy skips; any other import error still fails
    raise unittest.SkipTest("numpy is not installed in this interpreter: run in the toolbox container "
                            "(tools/audio-prep/run-docker.sh, image teka-audio-prep:07b) where these tests belong")

import numpy as np  # noqa: E402

from tests.helpers import needs_voice, planner, speech_phonemes, word_final

PS, MS, GS = 1.28, 1.15, 1.10


@needs_voice
class OwnerB1PlanRules(unittest.TestCase):
    def plan(self, t, g="GS", disabled=()):
        return planner(tuple(disabled)).build("t", t, g)

    def test_negation_plus_group_final_is_long_vowel_not_plys(self):
        # B-NEG, B-NEG-REAL: [ply] at the end of a group is written plyː (no [s])
        self.assertEqual(word_final(self.plan("Il n’y en a plus.", "PS"), "plus"), "plyː")
        self.assertEqual(word_final(self.plan("Il ne pleut plus, et le jardin a encore soif."), "plus"), "plyː")
        self.assertEqual(word_final(self.plan("Moi non plus."), "plus"), "plyː")
        # unchanged contexts (nearest that must not move)
        self.assertEqual(word_final(self.plan("Il ne veut plus de pain."), "plus"), "ply")
        self.assertEqual(word_final(self.plan("Awa n’est plus à la maison."), "plus"), "plyz")
        self.assertEqual(word_final(self.plan("Il est plus grand."), "plus"), "ply")
        self.assertEqual(word_final(self.plan("En haut, il y en a plus."), "plus"), "plˈys")

    def test_owner_quantity_comparison_keeps_plys(self):
        # owner decision 2026-12-08: « Quel groupe contient le plus de coquillages ? » = /plys/
        self.assertEqual(word_final(self.plan("Quel groupe contient le plus de coquillages ?"), "plus"), "plˈys")
        self.assertEqual(word_final(self.plan("Deux plus trois, ça fait cinq."), "plus"), "plˈys")

    def test_cinq_name_before_consonant_held(self):
        # A-U12: « Le chiffre 5 se dit » -> [k] held
        p = self.plan("Le chiffre 5 se dit « cinq ».", "MS")
        self.assertEqual(word_final(p, "5"), "sˈɛ̃kː")
        self.assertEqual(word_final(p, "cinq"), "sˈɛ̃k")                      # quoted, before a pause
        self.assertEqual(word_final(self.plan("Range-la sous le bon chiffre : trois ou cinq.", "MS"), "cinq"), "sˈɛ̃k")
        self.assertEqual(word_final(self.plan("Trouve cinq objets."), "cinq"), "sˈɛ̃k")

    def test_phrase_final_z_held_before_vowel(self):
        p = self.plan("Écoute bien le verbe de la phrase avant de choisir.")
        self.assertEqual(word_final(p, "phrase"), "fʁˈazː")
        self.assertEqual(word_final(self.plan("Lis la phrase."), "phrase"), "fʁˈaz")        # before a pause
        self.assertEqual(word_final(self.plan("La phrase commence."), "phrase"), "fʁˈaz")   # before a consonant
        self.assertIn("le-z ɑ̃fˈɑ̃", speech_phonemes(self.plan("Les enfants jouent.")))       # liaison z untouched

    def test_hiatus_nasal_join(self):
        p = self.plan("En haut, il reste des tasses : en haut, il y en a plus.", "PS")
        ph = speech_phonemes(p)
        self.assertIn("ɑ̃ˈo,", ph)
        self.assertNotIn("ɑ̃ ˈo", ph)
        self.assertIn("HIATUS-NASAL-JOIN", [r["rule"] for r in p["rulesApplied"]])
        self.assertIn("le- aʁikˈo", speech_phonemes(self.plan("Il regarde les haricots.")))  # no nasal: untouched

    def test_sss_still_a_recording_slot(self):
        p = self.plan("Quel nom commence par le son « sss », comme « sac » ?")
        self.assertEqual(p["needsRecording"], ["phoneme.s.sustained"])


@needs_voice
class OwnerB1Acoustics(unittest.TestCase):
    """The defect measured on the owner-flagged files is absent in repeated syntheses of the new phoneme strings."""

    def test_plus_silent_s_no_fricative(self):
        from teka_audio.acoustics import fricative_after
        for ls in (PS, GS):
            old = fricative_after("il niʲ ɑ̃n a ply.", "a ply", ls, runs=4)
            self.assertGreater(min(old), 150, "baseline defect should reproduce")
            for ph, tgt in (("il niʲ ɑ̃n a plyː.", "a ply"),
                            ("il nə- plˈø plyː, e lə- ʒaʁdˈɛ̃ a ɑ̃kˌɔʁ swˈaf.", "plˈø ply"),
                            ("mwˈa nɔ̃ plyː.", "nɔ̃ ply")):
                self.assertLessEqual(max(fricative_after(ph, tgt, ls, runs=6)), 30, (ph, ls))

    def test_cinq_k_held_duration(self):
        from teka_audio.acoustics import symbol_ms
        old = symbol_ms("lə- ʃˈifʁ sˈɛ̃k sə- dˈi,", "ʃˈifʁ sˈɛ̃k", MS)
        new = symbol_ms("lə- ʃˈifʁ sˈɛ̃kː sə- dˈi,", "ʃˈifʁ sˈɛ̃k", MS)
        self.assertLess(np.mean(old), 50)
        self.assertGreater(min(new), 80)

    def test_phrase_z_audible(self):
        from teka_audio.acoustics import symbol_ms
        old = symbol_ms("də- la- fʁˈaz avˌɑ̃ də- ʃwazˈiʁ.", "la- fʁˈaz", GS)
        new = symbol_ms("də- la- fʁˈazː avˌɑ̃ də- ʃwazˈiʁ.", "la- fʁˈaz", GS)
        self.assertLess(np.mean(old), 40)
        self.assertGreater(min(new), 50)


class DspSustained(unittest.TestCase):
    def test_dsp_sounds_deterministic_and_shaped(self):
        from teka_audio.dsp_sounds import RATE, spectral_centroid, synthesize
        a, ma = synthesize("s")
        b, _ = synthesize("s")
        self.assertTrue(np.array_equal(a, b))
        self.assertAlmostEqual(len(a) / RATE, 1.3, places=2)
        sh, _ = synthesize("ʃ")
        m, _ = synthesize("m")
        cs, cc, cm = spectral_centroid(a), spectral_centroid(sh), spectral_centroid(m)
        self.assertGreater(cs, 5500)            # [s] bright
        self.assertTrue(2500 < cc < cs)         # [ʃ] lower than [s]
        self.assertLess(cm, 800)                # [m] low murmur
        self.assertIn("NOT a human voice", ma["status"])


class LedgerIntegrity(unittest.TestCase):
    def test_ledger_imported_verbatim_and_hashes_match(self):
        import hashlib
        import os
        led = os.environ.get("TEKA_LEDGER", "/repo-docs/v2-phase07b1/audio/decisions-ledger.json")
        if not os.path.exists(led):
            self.skipTest("ledger not mounted")
        d = json.load(open(led, encoding="utf-8"))
        b = d["imports"][-1]
        self.assertEqual(b["exportSha256"], "d1f0415a055af0ec22b509ac7beef26f6cf9d677691fe91052e3d32dadfdaa23")
        self.assertEqual(b["hashMismatches"], [])
        dec = [x for x in d["decisions"] if x["import"] == b["id"] and x.get("role") == "corrected"]
        self.assertEqual(sum(1 for x in dec if x["decision"] == "correct"), 35)
        self.assertEqual(sum(1 for x in dec if x["decision"] == "a_corriger"), 5)
        self.assertEqual(sum(1 for x in dec if x["decision"] is None), 2)


if __name__ == "__main__":
    unittest.main()


class PackageB1Outputs(unittest.TestCase):
    """The built 07-B.1 package (TEKA_PACKAGE_DIR, default /out): files, reuse of owner-decided bytes, defects gone."""

    def setUp(self):
        import os
        from pathlib import Path
        self.root = Path(os.environ.get("TEKA_PACKAGE_DIR", "/out"))
        p = self.root / "package-manifest.json"
        if not p.exists() or json.loads(p.read_text())["schema"] != "teka-v2-listening-07b1-manifest/1":
            self.skipTest("07-B.1 package not built / not mounted")
        self.man = json.loads(p.read_text())
        txt = (self.root / "site/data.js").read_text(encoding="utf-8")
        self.page = json.loads(txt.split("=", 1)[1].strip().rstrip(";"))

    def samples(self):
        return [(it, s) for it in self.page["items"] for s in it.get("samples", [])]

    def test_site_files_hash(self):
        import hashlib
        for it, s in self.samples():
            self.assertEqual(hashlib.sha256((self.root / "site" / s["src"]).read_bytes()).hexdigest(), s["sha256"], s["sampleId"])

    def test_owner_accepted_files_reused_byte_identical(self):
        ex = json.load(open("/owner07b/teka-ecoute-07b-0a0b38e2f19c54d2-2026-12-08T12-47-28-595Z.json", encoding="utf-8"))
        accepted = {s["sha256"] for i in ex["items"] for s in i.get("samples", []) if s["decision"] == "correct"}
        current = {s["sha256"] for it, s in self.samples() if s["role"] == "corrected"}
        orig = {s["sha256"] for it, s in self.samples() if s["role"] == "original"}
        self.assertTrue(accepted <= current | orig, accepted - current - orig)

    def test_flagged_items_have_new_candidates(self):
        flagged = {"A-U12", "B-NEG", "B-NEG-REAL", "G-S-DIAG", "I-PS-INTRO"}
        for it in self.page["items"]:
            if it["id"] in flagged:
                roles = [s["role"] for s in it["samples"]]
                self.assertIn("previous", roles, it["id"])
                prev = [s["sha256"] for s in it["samples"] if s["role"] == "previous"]
                new = [s["sha256"] for s in it["samples"] if s["role"] == "corrected"]
                self.assertTrue(new and not set(new) & set(prev), it["id"])

    def test_new_bneg_has_no_sibilant_tail(self):
        from teka_audio.acoustics import _frames
        from teka_audio.audio import read_wav_bytes
        it = [i for i in self.page["items"] if i["id"] == "B-NEG"][0]
        for role, limit in (("previous", None), ("corrected", 40)):
            s = [x for x in it["samples"] if x["role"] == role][0]
            x, rate = read_wav_bytes((self.root / "site" / s["src"]).read_bytes())
            fr = _frames(x, rate)
            pk = max(db for db, _ in fr)
            last_voiced = max(k for k, (db, hf) in enumerate(fr) if hf < 0.2 and db > pk - 25)
            hiss = 10 * sum(1 for db, hf in fr[last_voiced:] if hf > 0.6 and db > pk - 40)
            if limit is None:
                self.assertGreater(hiss, 150)     # the defect the owner heard is measurable in the old file
            else:
                self.assertLessEqual(hiss, limit)
