"""Phase 07-D.1: contextual pronunciation re-check (« plus », numbers, ordinals, liaison, phonemes, enumerations).

Pure tests (no voice, no espeak): host `cd tools/audio-prep && python3 -m unittest tests.test_p07d1` and the toolbox
container. The espeak-dependent rule OU-FINAL-VOWEL is checked by the registry voice examples in the container
(tests.test_p07d.VoiceMarkupPlan.test_voice_examples) and by VoiceOuFinal below.
"""
import json
from pathlib import Path
import unittest

from teka_audio import markup as M
from teka_audio.numbers import ordinal_to_words, spoken_number
from teka_audio.plan import SPLIT_KINDS
from teka_audio.text import NUMBER, tokenize
from tests.helpers import needs_voice, planner

CONFIG = Path(__file__).resolve().parent.parent / "config"
REG = json.loads((CONFIG / "pronunciation-rules.json").read_text(encoding="utf-8"))


def words_of(text, grade="GS"):
    _, words, bounds = M.analyse(M.auto_markup(text), grade)
    return words, bounds


def plus_forms(text):
    words, _ = words_of(text)
    return [(w["rule"], w["phonemes"]) for w in words if w["display"].lower() == "plus"]


def word(text, display, occurrence=1):
    words, _ = words_of(text)
    hits = [w for w in words if w["display"] == display]
    return hits[occurrence - 1]


def pause_kinds(text):
    words, bounds = words_of(text)
    order = [w["i"] for w in words]
    return [bounds[(a, b)][0] for a, b in zip(order, order[1:]) if bounds[(a, b)][0] in SPLIT_KINDS]


class Versions(unittest.TestCase):
    def test_rules_version_bumped_and_changelog(self):
        # 07-D.1 introduced d1.1; later versions (p08.1: media-scoped LIAISON-FORBIDDEN-SCOPED) append to the changelog
        self.assertIn("teka-rules/2026.12.09-d1.1", [c["version"] for c in REG["changelog"]])
        self.assertEqual(REG["version"], "teka-rules/2026.12.10-p083.1")
        self.assertEqual(REG["changelog"][-1]["version"], REG["version"])
        self.assertEqual(M.versions()["rulesVersion"], REG["version"])


class PlusContext(unittest.TestCase):
    def test_pas_plus_is_comparative_not_negation(self):
        self.assertEqual(plus_forms("Il n’en faut pas plus."), [("PLUS-PAS-COMPARATIVE", "plˈys")])
        self.assertEqual(plus_forms("Il en faut trois, pas plus."), [("PLUS-PAS-COMPARATIVE", "plˈys")])
        self.assertEqual(plus_forms("Ils ne sont pas plus nombreux."), [("PLUS-PAS-COMPARATIVE", "ply")])
        self.assertEqual(plus_forms("Ils ne sont pas plus amusants."), [("PLUS-PAS-COMPARATIVE", "plyz")])
        # p082.2 (fresh review 2026-12-10): « pas plus de » follows the quantity class, TEKA choice [plys] (was ply)
        self.assertEqual(plus_forms("Il n’y a pas plus de bananes ici."), [("PLUS-PAS-COMPARATIVE", "plˈys")])

    def test_ne_plus_negation_unchanged(self):
        self.assertEqual(plus_forms("Il n’y en a plus."), [("PLUS-NEG", "plyː")])
        self.assertEqual(plus_forms("Je n’en veux plus, merci."), [("PLUS-NEG", "plyː")])
        self.assertEqual(plus_forms("Il n’a plus que deux billes."), [("PLUS-NEG", "ply")])
        self.assertEqual(plus_forms("Il n’y a plus d’oranges."), [("PLUS-NEG", "ply")])

    def test_plus_before_vowel_liaison(self):
        self.assertEqual(plus_forms("Elle n’est plus à la maison."), [("PLUS-NEG", "plyz")])
        self.assertEqual(plus_forms("C’est le plus amusant."), [("PLUS-V", "plyz")])
        self.assertEqual(plus_forms("Il est plus intelligent que moi."), [("PLUS-V", "plyz")])
        self.assertEqual(plus_forms("Il est plus ou moins content."), [("PLUS-OU-MOINS", "plyz")])
        # no liaison before a proper noun, even with a vowel onset
        self.assertEqual(plus_forms("Il ne voit plus Awa."), [("PLUS-PROPER-NOUN", "ply")])
        self.assertEqual(plus_forms("Il voit plus Oka."), [("PLUS-PROPER-NOUN", "ply")])

    def test_plus_at_end_of_utterance(self):
        self.assertEqual(plus_forms("Il en faut plus."), [("PLUS-PAUSE", "plˈys")])
        self.assertEqual(plus_forms("Il en faut plus !"), [("PLUS-PAUSE", "plˈys")])
        self.assertEqual(plus_forms("Qui en a le plus ?"), [("PLUS-PAUSE", "plˈys")])
        self.assertEqual(plus_forms("Moi non plus."), [("PLUS-NON-NI", "plyː")])
        # p082.1: TEKA choice for the locution class changed [ply] -> [plys] (owner 08 export, « un citron en plus »)
        self.assertEqual(plus_forms("Et en plus, il pleut."), [("PLUS-LOCUTION-VAR", "plˈys")])

    def test_plus_de_quantity_never_under_negation(self):
        self.assertEqual(plus_forms("Oka a plus d’amis."), [("PLUS-DE-QUANTITY", "plˈys")])
        for t in ("Il ne veut plus de pain.", "Il n’y a pas plus de bananes ici.", "Il n’a jamais plus de place."):
            with self.subTest(t=t):
                self.assertNotIn("PLUS-DE-QUANTITY", [r for r, _ in plus_forms(t)])

    def test_addition(self):
        self.assertEqual(plus_forms("Trois plus un, ça fait quatre."), [("PLUS-ADD", "plˈys")])
        self.assertEqual(plus_forms("Un plus un égale deux."), [("PLUS-ADD", "plˈys")])


class NumbersContext(unittest.TestCase):
    def test_six_dix_before_consonant_vowel_pause(self):
        cases = [("Il y a six pommes.", "six", "sˈi"), ("Il y a six oranges.", "six", "sˈiz"), ("Il y en a six.", "six", "sˈis"),
                 ("Il y a dix pommes.", "dix", "dˈi"), ("J’ai dix ans.", "dix", "dˈiz"), ("Il en reste dix.", "dix", "dˈis"),
                 ("Six, sept, huit.", "Six", "sˈis"), ("Six ou sept.", "Six", "sˈis"), ("Il y a six hiboux.", "six", "sˈi"),
                 ("Six hommes arrivent.", "Six", "sˈiz"), ("Regarde la page 6.", "6", "sˈis"),
                 ("Le 6 décembre, il pleut.", "6", "sˈi"), ("Le 6 avril, il pleut.", "6", "sˈiz")]
        for t, d, ph in cases:
            with self.subTest(t=t):
                self.assertEqual(word(t, d)["phonemes"], ph)

    def test_six_dix_before_mille_million(self):
        self.assertEqual(word("Il y a six mille étoiles.", "six")["phonemes"], "sˈi")
        self.assertEqual(word("Il y a dix millions de grains.", "dix")["phonemes"], "dˈi")
        self.assertEqual(word("Il y a six cents grains.", "six")["phonemes"], "sˈis")  # OQLF: usage hesitates, unchanged

    def test_ordinals_are_not_cardinals(self):
        for t, d in (("C’est la sixième case.", "sixième"), ("C’est le dixième jour.", "dixième"),
                     ("Le cinquième jour.", "cinquième")):
            with self.subTest(t=t):
                self.assertIsNone(word(t, d)["rule"])  # the cardinal rule never touches an ordinal word

    def test_ordinal_digits_spoken(self):
        for ex in REG["rules"]["ORDINAL-DIGITS"]["examples"]:
            toks = tokenize(ex["text"])
            for disp, spoken in ex["spokenAs"].items():
                with self.subTest(text=ex["text"]):
                    t = [x for x in toks if x.kind == NUMBER and x.text == disp]
                    self.assertEqual(len(t), 1, [x.text for x in toks])
                    self.assertEqual(spoken_number(disp), spoken)
        self.assertEqual(spoken_number("80e"), "quatre-vingtième")
        self.assertEqual(spoken_number("4e"), "quatrième")
        self.assertEqual(spoken_number("11e"), "onzième")
        self.assertEqual(spoken_number("1ers"), "premiers")
        with self.assertRaises(ValueError):
            ordinal_to_words(1, "e")
        self.assertIn('<sub alias="premier">1er</sub>', M.to_ssml("Le 1er janvier.", "GS"))

    def test_plain_digits_unchanged(self):
        self.assertEqual([x.text for x in tokenize("Le chiffre 5 et 12 pommes.") if x.kind == NUMBER], ["5", "12"])
        self.assertEqual(spoken_number("5"), "cinq")


class PhonemeNotLetter(unittest.TestCase):
    def test_single_quoted_letter_after_son_is_phoneme(self):
        for t, slot in (("Quel nom commence par le son « s » ?", "phoneme.s.sustained"),
                        ("Le mot commence par le son « m », comme « maman ».", "phoneme.m.sustained"),
                        ("Le son « S » de sac.", "phoneme.s.sustained")):
            with self.subTest(t=t):
                mk = M.auto_markup(t)
                self.assertEqual(M.strip(mk), t)
                ssml = M.to_ssml(mk, "GS")
                self.assertIn("teka:slot/" + slot, ssml)
                self.assertNotIn("ɛs", ssml)
                self.assertNotIn("ɛm", ssml)

    def test_quoted_letter_after_lettre_stays_letter_name(self):
        mk = M.auto_markup("Touche la lettre « s ».")
        self.assertIn("{lettre:s}", mk)
        self.assertNotIn("{phoneme", mk)

    def test_letter_without_slot_left_to_author(self):
        self.assertEqual(M.auto_markup("Le son « a » est ouvert."), "Le son « a » est ouvert.")

    def test_phoneme_display_form_validation(self):
        self.assertEqual(M.parse("{phoneme:s|s}")[0][:2], ("phoneme", "s"))
        for bad in ("{phoneme:z|z}", "{phoneme:s|}", "{phoneme:s|a|b}"):
            with self.assertRaises(M.MarkupError, msg=bad):
                M.parse(bad)


class Enumerations(unittest.TestCase):
    def test_lists_with_et(self):
        self.assertEqual(pause_kinds("On revoit quatre lettres : M, L, S et R."), ["colon", "enumeration", "enumeration", "micro"])
        self.assertEqual(pause_kinds("Je vois un chat, un chien, une poule et un coq."), ["enumeration", "enumeration"])
        self.assertEqual(pause_kinds("Oka a trois pommes, deux poires et une banane."), ["enumeration"])
        self.assertEqual(pause_kinds("Un, deux, trois et quatre."), ["counting", "counting"])
        self.assertEqual(pause_kinds("Dis chaque nom : les sandales, la chemise, le pantalon."), ["colon", "enumeration", "enumeration"])

    def test_not_lists(self):
        for t in ("Il pleut, et le jardin a soif.", "Quand il pleut, Oka court, saute et rit.",
                  "Il y a des pommes et des bananes.", "Le chat dort, le chien joue et la poule picore.",
                  "Range les cubes, puis les billes, puis les cartes."):
            with self.subTest(t=t):
                self.assertEqual(pause_kinds(t), [])


@needs_voice
class VoiceOuFinal(unittest.TestCase):
    def test_jouent_roues_have_vowel_and_no_liaison(self):
        p = planner().build_markup("t", "Chez Nino, les enfants jouent ensemble. Les roues tournent.", "PS")
        speech = " ".join(s["phonemes"] for s in p["segments"] if s["type"] == "speech")
        self.assertIn("ʒˈu ɑ̃sˈɑ̃bl", speech)
        self.assertIn("ʁˈu tˈuʁn", speech)
        self.assertNotIn("ʒw", speech)

    def test_singular_untouched(self):
        p = planner().build_markup("t", "Oka joue avec Awa.", "PS")
        self.assertNotIn("OU-FINAL-VOWEL", [r["rule"] for r in p["rulesApplied"]])


if __name__ == "__main__":
    unittest.main()
