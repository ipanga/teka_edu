"""Pure tests (no models, no audio): python3 -m unittest discover -s tests -t .  (from tools/audio-qa)."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import compare, decide, expect, inventory, phoneset as P, textnorm  # noqa: E402


def exp_of(words, pauses=()):
    e = {"words": [{"display": w, "spoken": w, "variants": v if isinstance(v, list) else [v], "rule": r,
                    "imitation": False} for w, v, r in words],
         "pauses": list(pauses), "slots": [], "ruleHits": [], "versions": {"rulesVersion": "t"}}
    e["fingerprint"] = expect.fingerprint(e)
    return e


class TextNorm(unittest.TestCase):
    def test_numbers_elision_punct(self):
        self.assertEqual(textnorm.words("Le 1er jour, l’enfant compte 5 « mangues » !"),
                         ["le", "premier", "jour", "l", "enfant", "compte", "cinq", "mangues"])

    def test_both_sides_same(self):
        self.assertEqual(textnorm.words("21 billes"), textnorm.words("vingt-et-un billes"))


class Phones(unittest.TestCase):
    def test_split_and_fold(self):
        self.assertEqual(P.split_phones("sɛ̃k"), ["s", "ɛ̃", "k"])
        self.assertEqual(P.fold_expected("ɥit"), ["y", "i", "t"])
        self.assertEqual(P.fold_expected("niʲ"), ["n", "i"])
        self.assertEqual(P.fold_expected("ɡaʁˈɑ̃"), ["ɡ", "a", "ʁ", "ɑ̃"])

    def test_model_inventory_has_no_unmapped_expected(self):
        for s in ["a", "ɑ̃", "ɔ̃", "ɛ̃", "œ̃", "ʁ", "ʒ", "ʃ", "ɲ", "ɡ"]:
            self.assertIn(s, P.MODEL_PHONES)


class Diffs(unittest.TestCase):
    def test_word_categories(self):
        ref = "le chiffre cinq se dit six".split()
        d = compare.word_diff(ref, "le chiffre se dit six six".split())
        types = sorted(x["type"] for x in d)
        self.assertEqual(types, ["missing", "repeated"])
        d2 = compare.word_diff(ref, "le chiffre cinq".split())
        self.assertTrue(all(x["type"] == "truncated" for x in d2))
        d3 = compare.word_diff(["sss", "comme", "sac"], ["comme", "sac"], soft={"sss"})
        self.assertEqual([x["type"] for x in d3], ["soft"])

    def test_final_consonant_drop_is_critical(self):
        e = exp_of([("cinq", "sɛ̃k", "NUM")])
        pd = compare.phone_diff(e, ["s", "ɛ̃"])
        crit = [o for o in pd["ops"] if decide.op_class(o) == "critical"]
        self.assertEqual(len(crit), 1)
        self.assertEqual(crit[0]["expected"], "k")

    def test_confusable_is_minor(self):
        e = exp_of([("fait", "fɛ", None)])
        pd = compare.phone_diff(e, ["f", "e"])
        self.assertEqual([decide.op_class(o) for o in pd["ops"] if o["op"] != "match"], ["minor"])

    def test_variants_pick_best(self):
        e = exp_of([("plus", ["plys", "ply"], "PLUS-LOCUTION-VAR")])
        pd = compare.phone_diff(e, ["p", "l", "y"])
        self.assertEqual(pd["variantChoice"], {0: 1})
        self.assertTrue(all(o["op"] == "match" for o in pd["ops"]))


class Decisions(unittest.TestCase):
    T = decide.load_thresholds()

    def base_ev(self, **kw):
        ev = {"item": {"grade": "GS", "track": "narration"}, "errors": [],
              "acoustic": {"probe": {"codec": "pcm_s16le", "channels": 1, "sampleRate": 22050},
                           "loudness": {"integratedLufs": -20, "truePeakDbtp": -1.6}, "clipping": {},
                           "silence": {"tailMs": 250, "leadMs": 120, "endEdgeDb": -30, "speechStart": 0.12,
                                       "speechEnd": 1.2, "internalGaps": []}, "clicks": {}},
              "expect": exp_of([("cinq", "sɛ̃k", "NUM")]), "asr": {"refWords": ["cinq"]}, "wordDiff": [],
              "expectedPhones": 3}
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], ["s", "ɛ̃", "k"])
        ev.update(kw)
        return ev

    def test_clean_non_risk_word_passes(self):
        ev = self.base_ev(expect=exp_of([("chat", "ʃa", None)]), asr={"refWords": ["chat"]})
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], ["ʃ", "a"])
        self.assertEqual(decide.decide(ev, self.T)["status"], "AUTO_PASS")

    def test_clean_number_goes_to_humans(self):
        d = decide.decide(self.base_ev(), self.T)   # « cinq » heard correctly: still an unreliable category
        self.assertEqual(d["status"], "HUMAN_REVIEW_REQUIRED")
        self.assertIn("unreliable_category", {f["category"] for f in d["findings"]})

    def test_oral_vowel_substitution_is_critical(self):
        self.assertEqual(decide.op_class({"op": "sub", "expected": "ø", "observed": "ə"}), "critical")
        self.assertEqual(decide.op_class({"op": "sub", "expected": "e", "observed": "ɛ"}), "minor")
        self.assertEqual(decide.op_class({"op": "sub", "expected": "ɛ̃", "observed": "a"}), "critical")

    def test_downgrade_config_refused(self):
        import copy, json, tempfile
        t = json.loads(decide.CONFIG.read_text(encoding="utf-8")) if hasattr(decide.CONFIG, "read_text") else None
        if t is None:
            self.skipTest("config path")
        t["phones"]["recognizerConfusions"] = [["ɛ̃", "a"]]
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(t, f)
        with self.assertRaises(ValueError):
            decide.load_thresholds(f.name)

    def _one(self, word, ipa, heard):
        ev = self.base_ev(expect=exp_of([(word, ipa, None)]), asr={"refWords": [word]}, expectedPhones=len(ipa))
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], heard)
        return decide.decide(ev, self.T)

    def test_glide_loss_is_reviewed(self):  # re-review 2026-12-09 MAJOR-1
        for word, ipa, heard in (("fille", "fij", ["f", "i"]), ("moi", "mwa", ["m", "a"]), ("oui", "wi", ["i"])):
            d = self._one(word, ipa, heard)
            self.assertEqual(d["status"], "HUMAN_REVIEW_REQUIRED", word)
            self.assertIn("glide", {f["category"] for f in d["findings"]}, word)

    def test_hiatus_glide_insertion_stays_minor(self):
        self.assertEqual(decide.op_class({"op": "ins", "expected": None, "observed": "j"}, "i", "a"), "minor")
        # Phase 08.2 m3: not a hiatus unless a vowel follows
        self.assertEqual(decide.op_class({"op": "ins", "expected": None, "observed": "j"}, "i", "t"), "glide")
        self.assertEqual(decide.op_class({"op": "ins", "expected": None, "observed": "j"}, "i"), "glide")
        self.assertEqual(decide.op_class({"op": "ins", "expected": None, "observed": "j"}, "a"), "glide")
        self.assertEqual(decide.op_class({"op": "del", "expected": "j", "observed": None}, "i"), "glide")

    def test_more_downgrades_refused(self):  # re-review 2026-12-09 (e)
        import json, tempfile
        for sec, key, val in (("phones", "reviewMinWords", 2), ("words", "unconfirmedSeverity", "info")):
            t = json.loads(decide.CONFIG.read_text(encoding="utf-8"))
            t[sec][key] = val
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
                json.dump(t, f)
            with self.assertRaises(ValueError):
                decide.load_thresholds(f.name)
        self.assertFalse(hasattr(decide, "set_confusions"))

    def _cfg(self, sec, key, val):
        import json, tempfile
        t = json.loads(decide.CONFIG.read_text(encoding="utf-8"))
        t.setdefault(sec, {})[key] = val
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(t, f)
        return f.name

    def test_allowlists_refuse_other_values(self):  # Phase 08.2 m1, m2
        for val in ("minor", "INFO", "none", "Review", None):
            with self.assertRaises(ValueError, msg=val):
                decide.load_thresholds(self._cfg("words", "unconfirmedSeverity", val))
        for val in (0, 2, 3):
            with self.assertRaises(ValueError, msg=val):
                decide.load_thresholds(self._cfg("phones", "reviewMinWords", val))
        with self.assertRaises(ValueError):
            decide.load_thresholds(self._cfg("glides", "hiatusWords", ["qui", "y", "voici", "moi"]))
        for val in ("review", "human", "critical"):
            decide.load_thresholds(self._cfg("words", "unconfirmedSeverity", val))

    def test_voici_w_loss_is_a_finding(self):  # Phase 08.2 m2
        d = self._one("voici", "vwasi", ["v", "a", "s", "i"])
        self.assertIn("glide", {f["category"] for f in d["findings"]})
        ev = self.base_ev(expect=exp_of([("voici", "vwasi", None), ("un", "œ̃", None)]),
                          asr={"refWords": ["voici", "un"]}, expectedPhones=6)
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], ["v", "w", "a", "s", "i", "j", "œ̃"])
        self.assertNotIn("glide", {f["category"] for f in decide.decide(ev, self.T)["findings"]})

    def test_routing_ordinals_counting_punct(self):  # re-review (a) (b) (c) (d)
        def cats(words):
            e = exp_of([(w, "x", None) for w in words])
            return {h["category"] for h in decide.unreliable_hits(e, self.T)}
        self.assertIn("number", cats(["le", "premier"]))
        self.assertIn("number", cats(["la", "troisième,"]))
        self.assertIn("number", cats(["«deux»"]))
        self.assertIn("number", cats(["compte", "un", "par", "un"]))
        self.assertIn("number", cats(["une", "seule"]))
        self.assertEqual(cats(["un", "chat"]), set())
        e = exp_of([("quand", "kɑ̃", None), ("il", "il", None)])
        e["words"][0]["liaisonAfter"] = "optional"
        self.assertIn("liaison_normative", {h["category"] for h in decide.unreliable_hits(e, self.T)})
        self.assertEqual(decide._norm("(deux),"), "deux")
        self.assertEqual(decide._norm("l’un"), "un")

    def test_phone_drop_goes_to_review_not_pass(self):
        ev = self.base_ev()
        ev["phoneDiff"] = compare.phone_diff(ev["expect"], ["s", "ɛ̃"])
        self.assertEqual(decide.decide(ev, self.T)["status"], "HUMAN_REVIEW_REQUIRED")

    def test_missing_analysis_is_unverified(self):
        ev = self.base_ev()
        del ev["phoneDiff"]
        self.assertEqual(decide.decide(ev, self.T)["status"], "UNVERIFIED")

    def test_phoneme_track_always_human(self):
        ev = self.base_ev()
        ev["item"]["track"] = "phoneme"
        self.assertEqual(decide.decide(ev, self.T)["status"], "HUMAN_REVIEW_REQUIRED")

    def test_truncation_fails(self):
        ev = self.base_ev()
        ev["acoustic"]["silence"].update(tailMs=0, endEdgeDb=-3)
        self.assertEqual(decide.decide(ev, self.T)["status"], "AUTO_FAIL")


class Inventory(unittest.TestCase):
    def test_assessment_class_mirror(self):
        self.assertEqual(inventory.assessment_class("guided_practice", "LAN.VOC.PS.01"), "adult_guided")
        self.assertEqual(inventory.assessment_class("listen_and_choose", "LAN.VOC.PS.01"), "audio_dependent")
        self.assertEqual(inventory.assessment_class("x", "ART.SND.MS.02"), "audio_dependent")
        self.assertEqual(inventory.assessment_class("x", "MAT.CARD.PS.01"), "visual")
        self.assertEqual(inventory.assessment_class("x", "bad"), "audio_dependent")


def _lr(words, pauses=(), hr=()):
    return {"text": "t", "grade": "GS", "words": words, "pauses": list(pauses), "humanReview": list(hr),
            "fingerprint": "f", "versions": {"lingrefRules": "r"}}


class LingrefTests(unittest.TestCase):
    def test_liaison_variants(self):
        e = expect.from_lingref(_lr([
            {"index": 0, "surface": "six", "variants": [["s", "i"]], "liaison_after": "obligatory", "liaison_consonant": "z"},
            {"index": 1, "surface": "mets", "variants": [["m", "ɛ"]], "liaison_after": "optional", "liaison_consonant": "z"},
            {"index": 2, "surface": "bien", "variants": [["b", "j", "ɛ̃"]], "liaison_after": "forbidden", "liaison_consonant": "n"}]))
        self.assertEqual([w["variants"] for w in e["words"]], [["siz"], ["mɛ", "mɛz"], ["bjɛ̃"]])
        self.assertEqual(e["ruleVersion"], "r")

    def test_er_verb_never_accepts_r_liaison(self):  # Phase 08.2 M1 (adapter, no voice needed)
        e = expect.from_lingref(_lr([
            {"index": 0, "surface": "avancer", "variants": [["a", "v", "ɑ̃", "s", "e"]], "liaison_after": "optional",
             "liaison_consonant": "ʁ", "rule_hits": ["LR-LIAISON-UNCLASSIFIED"]},
            {"index": 1, "surface": "chercher", "variants": [["ʃ", "ɛ", "ʁ", "ʃ", "e"]], "liaison_after": "optional",
             "liaison_consonant": "ʁ", "rule_hits": ["LR-LIAISON-OPTIONAL-INFINITIVE"]},
            {"index": 2, "surface": "premier", "variants": [["p", "ʁ", "ə", "m", "j", "e"]], "liaison_after": "optional",
             "liaison_consonant": "ʁ"},
            {"index": 3, "surface": "un", "variants": [["œ̃"]]}]))
        self.assertEqual(e["words"][0]["variants"], ["avɑ̃se"])
        self.assertEqual(e["words"][1]["variants"], ["ʃɛʁʃe"])
        self.assertEqual(e["words"][2]["variants"], ["pʁəmje", "pʁəmjeʁ"])
        # lingref p08.2 lists the [ʁ] form itself among the variants (LR-LIAISON-UNCLASSIFIED): still refused
        e = expect.from_lingref(_lr([
            {"index": 0, "surface": "avancer", "variants": [["a", "v", "ɑ̃", "s", "e"], ["a", "v", "ɑ̃", "s", "e", "ʁ"]],
             "liaison_after": "optional", "liaison_consonant": "ʁ", "rule_hits": ["LR-LIAISON-UNCLASSIFIED"]},
            {"index": 1, "surface": "un", "variants": [["œ̃"]]}]))
        self.assertEqual(e["words"][0]["variants"], ["avɑ̃se"])
        # a lexical final [ʁ] is untouched (« hiver », « mer » are not -er verb forms with a latent ʁ variant pair)
        e = expect.from_lingref(_lr([{"index": 0, "surface": "hiver", "variants": [["i", "v", "ɛ", "ʁ"]],
                                      "liaison_after": "none"}]))
        self.assertEqual(e["words"][0]["variants"], ["ivɛʁ"])

    def test_slot_and_pause_remap(self):
        e = expect.from_lingref(_lr([
            {"index": 0, "surface": "son", "variants": [["s", "ɔ̃"]]},
            {"index": 1, "surface": "sss", "slot": {"soundId": "phoneme.s"}, "kind": "sustained_sound_slot"},
            {"index": 2, "surface": "comme", "variants": [["k", "ɔ", "m"]]}],
            pauses=[{"after_word_index": 1, "kind": "quote", "required": True, "planned_ms": 220}]))
        self.assertEqual(len(e["words"]), 2)
        self.assertEqual(e["slots"][0]["soundId"], "phoneme.s")
        self.assertEqual(e["pauses"][0]["afterWord"], 0)

    def test_human_form_never_auto_fails(self):
        T = decide.load_thresholds()
        exp = expect.from_lingref(_lr([{"index": 0, "surface": "Oka", "variants": [["o", "k", "a"]], "human_review": True}],
                                      hr=[{"surface": "Oka", "rule_id": "LR-PROPER"}]))
        ev = {"item": {"track": "narration", "grade": "GS"}, "expect": exp, "asr": {"text": "aucun", "refWords": ["oka"], "words": []},
              "wordDiff": [{"type": "substituted", "refIndex": 0, "expected": "oka", "observed": "aucun"}],
              "phoneDiff": {"ops": [{"op": "sub", "expected": "a", "observed": "ɛ̃", "word": 0, "refIndex": 2, "hypIndex": 2},
                                    {"op": "del", "expected": "k", "observed": None, "word": 0, "refIndex": 1, "hypIndex": None}]},
              "acoustic": {}}
        d = decide.decide(ev, T)
        self.assertNotEqual(d["status"], "AUTO_FAIL")
        self.assertIn("human_form", {f["category"] for f in d["findings"]})


class LedgerTests(unittest.TestCase):  # Phase 08.2 m4
    def test_text_set_and_split_keys(self):
        import tempfile
        from teka_audio_qa import ledger as L
        p = Path(tempfile.mkdtemp()) / "ledger.jsonl"
        ts = L.text_set_sha(["Il n’y en a plus.", "Deux plus trois."])
        self.assertEqual(ts, L.text_set_sha(["deux plus trois", "il n y en a plus"]))
        L.check("e", "s1", ts, "t1", path=p)
        rec = L.REPO / "tools/audio-qa/tests/__init__.py"
        L.append("e", "s1", ts, "t1", rec, "held-out, first evaluation", path=p)
        with self.assertRaises(L.Refused):          # same split
            L.check("e", "s1", "other", "t1", path=p)
        with self.assertRaises(L.Refused):          # regenerated split, same held-out texts
            L.check("e", "s2", ts, "t2", path=p)
        L.check("other-eval", "s1", ts, "t1", path=p)  # another evaluation has its own key
        with self.assertRaises(L.Refused):          # posthoc with identical thresholds
            L.check("e", "s1", ts, "t1", posthoc=True, path=p)
        L.check("e", "s1", ts, "t2", posthoc=True, path=p)
        with self.assertRaises(L.Refused):          # posthoc without any prior evaluation
            L.check("e", "s9", "x", "t2", posthoc=True, path=p)
        row = json.loads(p.read_text().splitlines()[0])
        self.assertEqual(row["record"], "tools/audio-qa/tests/__init__.py")

    def test_missing_ledger_known_to_git_is_refused(self):
        from teka_audio_qa import ledger as L
        self.assertTrue(L._in_git_history(L.LEDGER))  # the committed ledger is known to Git
        orig = L._in_git_history
        try:
            L._in_git_history = lambda path: True    # a deleted ledger that Git still knows
            with self.assertRaises(L.Refused):
                L.load(L.LEDGER.with_name("does-not-exist.jsonl"))
        finally:
            L._in_git_history = orig


if __name__ == "__main__":
    unittest.main()
