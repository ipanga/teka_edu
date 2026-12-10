"""Phase 08: French linguistic reference engine (teka_audio.lingref).

Every rule of config/lingref/rules.json has positive and negative examples; each example is checked here. Pure
examples run anywhere (host: `cd tools/audio-prep && python3 -m unittest tests.test_p08_lingref`) in rules-only mode;
examples marked needsVoice and the planner tests run inside the toolbox container (run-tests.sh), where the engine
compares the synthesis request with the acceptable variants.
"""
import json
import unittest

from teka_audio import lingref as L
from teka_audio.lingref import engine as E
from teka_audio.lingref import phones as P
from tests.helpers import IN_CONTAINER, needs_voice, planner

REG = L.REG


def norm(s):
    return s.replace(" ", "").replace("’", "'").lower()


def find_word(ex_, word, occurrence=1):
    hits = [w for w in ex_["words"] if norm(w["surface"]) == norm(word) or norm(w["spoken"]) == norm(word)]
    if not hits and word not in ("*",):
        raise AssertionError("word %r not in %r" % (word, [w["surface"] for w in ex_["words"]]))
    return hits[occurrence - 1] if hits else None


def run_example(e, voice):
    # disabledSynthesisRules: show the raw espeak-ng request the rule exists to catch (word now fixed by the lexicon)
    ctx = {"planner": planner(tuple(e.get("disabledSynthesisRules", ()))) if voice else None}
    text = e["text"]
    if e.get("markup"):
        ctx["markup"] = text
        from teka_audio.markup import strip
        text = strip(text)
    return L.expect(text, e.get("grade", "GS"), ctx)


def rule_seen(rid, ex_, e):
    if e["word"] == "*":
        return any(h["rule_id"] == rid for h in ex_["rule_hits"]) or any(t["rule_id"] == rid for t in ex_["textIssues"])
    w = find_word(ex_, e["word"], e.get("occurrence", 1))
    if rid in w["rule_hits"]:
        return True
    if any(p["rule_id"] == rid and p["after_word_index"] == w["index"] for p in ex_["pauses"]):
        return True
    if any(t["rule_id"] == rid and t["word_index"] == w["index"] for t in ex_["textIssues"]):
        return True
    return False


class Registry(unittest.TestCase):
    def test_versions(self):
        self.assertEqual(REG["version"], "teka-lingref-rules/2026.12.10-p082.1")
        self.assertEqual(L.LEX["version"], "teka-lingref-lexicon/2026.12.09-p08.1")
        self.assertEqual(REG["changelog"][-1]["version"], REG["version"])
        v = E.versions()
        # p08.1 synthesis registry: LIAISON-FORBIDDEN-SCOPED (audio-QA, media-scoped; request diff recorded)
        self.assertEqual(v["synthesisRules"], "teka-rules/2026.12.10-p083.1")
        self.assertEqual(v["synthesisLexicon"], "teka-lexicon/2026.12.10-p082.1")

    def test_every_rule_documented_and_sourced(self):
        for rid, r in REG["rules"].items():
            with self.subTest(rule=rid):
                self.assertTrue(r["sources"] and r["rationale"] and r["category"] and r["title"])
                self.assertTrue(any(s.startswith("http") for s in r["sources"]) or rid in
                                ("LR-PAUSE-SENTENCE", "LR-PAUSE-COLON", "LR-PAUSE-SEMICOLON", "LR-PAUSE-QUOTE",
                                 "LR-PAUSE-ENUMERATION", "LR-PAUSE-COUNTING", "LR-PAUSE-ELLIPSIS", "LR-PAUSE-MICRO",
                                 "LR-PAUSE-EXPLICIT", "LR-PAUSE-COMMA", "LR-RHYTHM-GRADE", "LR-MATH-SYMBOL",
                                 "LR-MARKUP-IPA", "LR-PHONEME-SLOT", "LR-REAL-SOUND-SLOT", "LR-SOUND-VOWEL",
                                 "LR-PROPER-NAME", "LR-ONOMATOPOEIA"), rid)
                self.assertTrue(r["examples"]["positive"], "no positive example")
                if rid != "LR-RHYTHM-GRADE":
                    self.assertTrue(r["examples"]["negative"], "no negative example")

    def test_every_rule_id_used_by_engine_exists(self):
        import re
        src = open(E.__file__, encoding="utf-8").read()
        used = set(re.findall(r'"(LR-[A-Z0-9-]+)"', src))
        self.assertEqual(sorted(used - set(REG["rules"])), [])
        self.assertEqual(sorted(set(REG["rules"]) - used), [])


class Examples(unittest.TestCase):
    def _check(self, voice):
        n = 0
        for rid, r in REG["rules"].items():
            for e in r["examples"]["positive"]:
                if e.get("needsVoice") and not voice:
                    continue
                with self.subTest(rule=rid, example=e["text"], kind="positive"):
                    ex_ = run_example(e, voice)
                    self.assertTrue(rule_seen(rid, ex_, e), "%s not hit" % rid)
                    w = None if e["word"] == "*" else find_word(ex_, e["word"], e.get("occurrence", 1))
                    if "variants" in e:
                        got = {P.key(v) for v in w["variants"]}
                        for v in e["variants"]:
                            self.assertIn(P.key(P.to_phones(v)), got, (v, w["variants"]))
                    if "liaison" in e:
                        self.assertEqual(w["liaison_after"], e["liaison"])
                    if "pause" in e:
                        self.assertIn(e["pause"], [p["kind"] for p in ex_["pauses"] if p["after_word_index"] == w["index"]]
                                      + [p["rule_id"].split("-")[-1].lower() for p in ex_["pauses"]
                                         if p["after_word_index"] == w["index"]])
                    if e.get("human"):
                        self.assertTrue(w["human_review"])
                    if "kind" in e:
                        self.assertIn(e["kind"], [x["kind"] for x in ex_["words"]])
                    if "spoken" in e:
                        self.assertEqual(w["spoken"], e["spoken"])
                    if "elision" in e:
                        self.assertEqual(w["elision"]["form"], e["elision"])
                    if e.get("conflict"):
                        self.assertIn(rid, [c["rule_id"] for c in ex_["conflicts"] if c["word_index"] == w["index"]])
                    if e.get("textIssue"):
                        self.assertIn(rid, [t["rule_id"] for t in ex_["textIssues"]])
                    n += 1
            for e in r["examples"]["negative"]:
                if e.get("needsVoice") and not voice:
                    continue
                with self.subTest(rule=rid, example=e["text"], kind="negative"):
                    ex_ = run_example(e, voice)
                    if e["word"] == "*":
                        self.assertNotIn(rid, [t["rule_id"] for t in ex_["textIssues"]])
                    else:
                        self.assertFalse(rule_seen(rid, ex_, e), "%s hit on a negative example" % rid)
                    if "pause" in e:
                        w = find_word(ex_, e["word"])
                        self.assertIn(e["pause"], [p["kind"] for p in ex_["pauses"] if p["after_word_index"] == w["index"]])
                    n += 1
        return n

    def test_examples_rules_only(self):
        self.assertGreater(self._check(False), 150)

    @needs_voice
    def test_examples_with_planner(self):
        self.assertGreater(self._check(True), 160)


class Units(unittest.TestCase):
    def test_phones(self):
        self.assertEqual(P.to_phones("plˈyː"), ["p", "l", "y"])
        self.assertEqual(P.to_phones("ɑ̃fˈɑ̃"), ["ɑ̃", "f", "ɑ̃"])
        self.assertEqual(P.to_phones("iʲ"), ["i", "j"])
        self.assertEqual(P.to_phones("le-z"), ["l", "e", "z"])
        self.assertTrue(P.same(["ɛ", "ɡ", "y"], ["e", "ɡ", "y"]))
        self.assertTrue(P.same(["ɔ", "ɲ", "ɔ̃"], ["o", "n", "j", "ɔ̃"]))
        self.assertFalse(P.same(["p", "l", "y"], ["p", "l", "y", "s"]))
        with self.assertRaises(ValueError):
            P.to_phones("θ")

    def test_schwa_variants(self):
        ph = P.to_phones("pətit")
        v, kept = E.schwa_variants(ph, prev_last="a", next_first=None)
        self.assertIn(["p", "t", "i", "t"], v)                       # la petite -> [laptit]
        v, kept = E.schwa_variants(ph, prev_last="ʁ", next_first=None)
        self.assertNotIn(["p", "t", "i", "t"], v)                    # three consonants: [ʁ p t] -> kept
        self.assertEqual(kept, [1])
        v, _ = E.schwa_variants(P.to_phones("samədi"))
        self.assertIn(P.to_phones("samdi"), v)                       # samedi -> [samdi]
        v, kept = E.schwa_variants(P.to_phones("lə"), prev_last="s", next_first="ʃ", clitic=True)
        self.assertEqual(v, [])                                      # [s lə ʃ]: le kept
        v, _ = E.schwa_variants(P.to_phones("lə"), prev_last="a", next_first="ʃ", clitic=True)
        self.assertEqual(v, [["l"]])                                 # [a l ʃ]: le may drop
        v, kept = E.schwa_variants(P.to_phones("lə"), stressed=True)
        self.assertEqual((v, kept), ([], [1]))                       # « Tiens-le » stressed

    def test_epenthetic(self):
        self.assertEqual(E.epenthetic(P.to_phones("aʁbʁ"), "v"), P.to_phones("aʁbʁə"))
        self.assertIsNone(E.epenthetic(P.to_phones("aʁbʁ"), "ɛ"))
        self.assertIsNone(E.epenthetic(P.to_phones("ʃa"), "v"))

    def test_latent_consonant(self):
        for w, c in (("les", "z"), ("petit", "t"), ("grand", "t"), ("un", "n"), ("premier", "ʁ"), ("trop", "p"),
                     ("chat", "t"), ("aux", "z"), ("et", "t"), ("sept", None), ("table", None), ("pomme", None)):
            with self.subTest(w=w):
                self.assertEqual(E.latent_consonant(w), c)

    def test_expectation_shape_and_fingerprint(self):
        ex_ = L.expect("Il y a six oranges, et Oka en mange plus.", "PS", {"planner": None})
        json.dumps(ex_, ensure_ascii=False)
        self.assertEqual(ex_["fingerprint"], E.fingerprint(ex_))
        self.assertEqual(ex_["fingerprint"], L.expect("Il y a six oranges, et Oka en mange plus.", "PS",
                                                      {"planner": None})["fingerprint"])
        self.assertNotEqual(ex_["fingerprint"], L.expect("Il y a six oranges, et Oka en mange plus.", "GS",
                                                         {"planner": None})["fingerprint"])
        for k in ("normalizedText", "words", "pauses", "numbers", "maths", "rule_hits", "versions", "humanReview",
                  "conflicts", "textIssues", "rhythm"):
            self.assertIn(k, ex_)
        w = ex_["words"][0]
        for k in ("surface", "normalized", "index", "variants", "liaison_after", "elision", "silent_letters"):
            self.assertIn(k, w)
        for h in ex_["rule_hits"]:
            self.assertIn("source_url", h)
            self.assertIn("rationale", h)

    def test_no_letter_name_for_sustained_phoneme(self):
        ex_ = L.expect("Le mot commence par le son « sss », comme « sac ».", "GS", {"planner": None})
        slots = [w for w in ex_["words"] if w["kind"] == "sustained_sound_slot"]
        self.assertEqual(len(slots), 1)
        self.assertEqual(slots[0]["slot"]["phone"], "s")
        self.assertEqual(slots[0]["variants"], [])

    def test_cli_rules_only(self):
        import io
        import contextlib
        from teka_audio.lingref.__main__ import main
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            main(["expect", "--text", "Les amis.", "--grade", "PS", "--rules-only"])
        self.assertEqual(json.loads(buf.getvalue())["words"][0]["liaison_after"], "obligatory")
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            main(["inventory"])
        inv = json.loads(buf.getvalue())
        self.assertIn("ɑ̃", [r["phone"] for r in inv["phones"]])


@needs_voice
class WithPlanner(unittest.TestCase):
    def ex(self, t, g="PS"):
        return L.expect(t, g, {"planner": planner()})

    def test_first_variant_is_the_request_when_acceptable(self):
        ex_ = self.ex("Les enfants jouent ensemble. Il y a six oranges et un petit arbre vert.")
        self.assertEqual(ex_["mode"], "planner")
        for w in ex_["words"]:
            if w["request_ok"]:
                self.assertEqual(w["variants"][0], w["requested"], w["surface"])
        self.assertEqual(ex_["conflicts"], [])

    def test_optional_liaison_both_variants(self):
        ex_ = self.ex("Les enfants arrivent.")
        w = find_word(ex_, "enfants")
        self.assertEqual(w["liaison_after"], "optional")
        self.assertIn(P.to_phones("ɑ̃fɑ̃"), w["variants"])
        self.assertIn(P.to_phones("ɑ̃fɑ̃z"), w["variants"])

    def test_obligatory_liaison_requested(self):
        ex_ = self.ex("Les amis arrivent.")
        w = find_word(ex_, "Les")
        self.assertEqual(w["liaison_after"], "obligatory")
        self.assertEqual(w["variants"], [P.to_phones("lez")])
        self.assertTrue(w["request_ok"])

    def test_conflict_detected_with_forced_markup(self):
        # a reviewed markup forcing [plys] in « ne… plus » before a consonant is outside the OQLF variants
        ex_ = L.expect("Il ne veut plus de pain.", "GS", {"planner": planner(),
                                                         "markup": "Il ne veut {ipa:plˈys|plus} de pain."})
        self.assertEqual([c["surface"] for c in ex_["conflicts"]], ["plus"])
        self.assertEqual(ex_["conflicts"][0]["rule_id"], "LR-PLUS-NEGATION")

    def test_lexicon_and_inversion(self):
        ex_ = self.ex("La femme demande : où est-il ? Combien y a-t-il de mangues ?")
        self.assertTrue(find_word(ex_, "femme")["request_ok"])
        self.assertTrue(find_word(ex_, "est-il")["request_ok"] is not False)
        self.assertEqual([c for c in ex_["conflicts"] if c["rule_id"] in ("LR-LIAISON-OBLIG-INVERSION",
                                                                          "LR-T-EUPHONIQUE")], [])

    def test_syllables_oral(self):
        ex_ = self.ex("Écoute : cho, co, lat. Trois tapes : le mot chocolat a trois syllabes.", "MS")
        self.assertIn("LR-SYLLABLE-ORAL", find_word(ex_, "lat")["rule_hits"])


if __name__ == "__main__":
    unittest.main()


class LingrefP082(unittest.TestCase):
    """re-review 2026-12-09 (c): no doubled liaison consonant, no [ʁ] variant after an -er infinitive."""

    def test_no_liaison_variant_helper(self):
        self.assertTrue(E._no_liaison_variant("LR-LIAISON-OPTIONAL-PLURAL", "z", ["ʃ", "o", "z"]))
        self.assertTrue(E._no_liaison_variant("LR-LIAISON-OPTIONAL-INFINITIVE", "ʁ", ["a", "v", "ɑ̃", "s", "e"]))
        self.assertFalse(E._no_liaison_variant("LR-LIAISON-OPTIONAL-PLURAL", "z", ["ʃ", "a"]))
        self.assertFalse(E._no_liaison_variant("LR-LIAISON-OBLIG-DET", "z", ["l", "e"]))

    @needs_voice
    def test_choses_and_avancer_with_planner(self):
        ex_ = L.expect("Il range les choses avec soin. Il faut avancer un peu.", "MS", {"planner": planner()})
        w = {x["surface"]: x for x in ex_["words"]}
        self.assertNotIn("ʃozz", ["".join(v) if isinstance(v, list) else v for v in w["choses"]["variants"]])
        self.assertFalse(any(("".join(v) if isinstance(v, list) else v).endswith("eʁ") for v in w["avancer"]["variants"]))
