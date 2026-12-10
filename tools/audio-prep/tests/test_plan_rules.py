"""Pronunciation plans for context cases + expected phonemes from the phonemizer (needs the container)."""
import copy
import json
import unittest

from tests.helpers import needs_voice, planner, provider_and_profile, speech_phonemes, word_final


@needs_voice
class PhonemizerBaseline(unittest.TestCase):
    """What the bundled espeak-ng 1.52.0.1 does by default: the rules below exist because of these facts."""

    def ph(self, t):
        return " ".join(provider_and_profile()[0].phonemize(t))

    def test_required_liaisons_present_by_default(self):
        self.assertIn("le-z ɑ̃fˈɑ̃", self.ph("les enfants"))
        self.assertIn("œ̃n adˈylt", self.ph("un adulte"))
        self.assertIn("dˈøz ˈaʁbʁ", self.ph("deux arbres"))

    def test_known_defaults_that_need_rules(self):
        self.assertIn("ply də- banˈan", self.ph("le plus de bananes"))     # owner wants [plys]
        self.assertIn("sˈiz e", self.ph("plus que six et que huit"))       # pronoun six -> [sis]
        self.assertIn("sˈɛz ytilizˈe", self.ph("Tu sais utiliser"))        # excluded liaison
        self.assertIn("ʃˈy", self.ph("chut"))                               # final t lost
        self.assertNotIn("ʃˈyt", self.ph("chut"))
        self.assertEqual("ˌɛsˌɛsˈɛs", self.ph("sss"))                       # letter names, not [s:]
        self.assertEqual("sˌeˈaʃ", self.ph("ch"))                           # letter names C H
        self.assertIn("ʁˈuʒkɛl", self.ph("rouge… Quelle couleur"))          # ellipsis glues words

    def test_cinq_keeps_k_in_phonemes(self):
        self.assertIn("sˈɛ̃k ɡʁˈɛn", self.ph("cinq graines"))  # the [k] loss is acoustic, not phonemic


@needs_voice
class PlusRules(unittest.TestCase):
    def plan(self, t, g="GS", disabled=()):
        return planner(tuple(disabled)).build("t", t, g)

    def test_addition(self):
        self.assertEqual(word_final(self.plan("Deux plus trois, ça fait cinq."), "plus"), "plˈys")

    def test_negation_silent_s(self):
        # 07-B.1: group-final silent-s « plus » is written plyː (the model added a parasitic [s] after « ply »)
        self.assertEqual(word_final(self.plan("Il n’y en a plus."), "plus"), "plyː")
        self.assertEqual(word_final(self.plan("Il ne pleut plus, et le jardin a soif."), "plus"), "plyː")

    def test_negation_before_vowel_liaison(self):
        self.assertEqual(word_final(self.plan("Awa n’est plus à la maison."), "plus"), "plyz")

    def test_positive_quantity_before_pause_s_pronounced(self):
        self.assertEqual(word_final(self.plan("En haut, il y en a plus."), "plus"), "plˈys")

    def test_le_plus_de_owner_decision(self):
        p = self.plan("Où y a-t-il le plus de bananes ?", "PS")
        self.assertEqual(word_final(p, "plus"), "plˈys")
        self.assertIn("PLUS-LE-DE", [r["rule"] for r in p["rulesApplied"]])

    def test_plus_que(self):
        self.assertEqual(word_final(self.plan("C’est plus que six."), "plus"), "plˈys")

    def test_comparative_consonant_and_vowel(self):
        self.assertEqual(word_final(self.plan("Il est plus grand."), "plus"), "ply")
        self.assertEqual(word_final(self.plan("Il est plus amusant."), "plus"), "plyz")
        self.assertEqual(word_final(self.plan("C’est le plus petit nombre."), "plus"), "ply")

    def test_fixed_expressions(self):
        # p082.1: locution « en plus » closing its group = TEKA choice [plys] (owner 08 MS-0921-2-INTRO; plus-policy.json)
        self.assertEqual(word_final(self.plan("Il en veut en plus."), "plus"), "plˈys")
        self.assertEqual(word_final(self.plan("Il est plus ou moins content."), "plus"), "plyz")

    def test_quantity_rule_can_be_disabled(self):
        t = "Oui, ici il y a plus de bananes."
        self.assertEqual(word_final(self.plan(t), "plus"), "plˈys")
        self.assertEqual(word_final(self.plan(t, disabled=("PLUS-DE-QUANTITY",)), "plus"), "ply")


@needs_voice
class NumberRules(unittest.TestCase):
    def plan(self, t, g="GS"):
        return planner().build("t", t, g)

    def test_cinq(self):
        self.assertEqual(word_final(self.plan("J’en ai cinq."), "cinq"), "sˈɛ̃k")
        self.assertEqual(word_final(self.plan("Mets cinq graines."), "cinq"), "sˈɛ̃kː")
        self.assertEqual(word_final(self.plan("Trouve cinq objets."), "cinq"), "sˈɛ̃k")

    def test_six_dix(self):
        self.assertEqual(word_final(self.plan("Il y a six billes."), "six"), "sˈi")
        self.assertEqual(word_final(self.plan("Il y a six oiseaux."), "six"), "sˈiz")
        self.assertEqual(word_final(self.plan("Six et quatre, cela fait dix."), "Six"), "sˈis")
        self.assertEqual(word_final(self.plan("Six et quatre, cela fait dix."), "dix"), "dˈis")
        self.assertEqual(word_final(self.plan("Écoute bien : « dix »."), "dix"), "dˈis")
        self.assertEqual(word_final(self.plan("Il a dix poules."), "dix"), "dˈi")
        self.assertEqual(word_final(self.plan("Il a dix ânes."), "dix"), "dˈiz")

    def test_huit(self):
        self.assertEqual(word_final(self.plan("Il a huit chats."), "huit"), "yˈi")
        self.assertEqual(word_final(self.plan("Il a huit ours."), "huit"), "yˈit")
        self.assertEqual(word_final(self.plan("Compte jusqu’à huit."), "huit"), "yˈit")

    def test_digits_spoken_display_unchanged(self):
        p = self.plan("Le chiffre 5 se dit « cinq ».", "MS")
        self.assertEqual(p["displayText"], "Le chiffre 5 se dit « cinq ».")
        self.assertIn("cinq", p["spokenText"])
        self.assertIn("sˈɛ̃k", speech_phonemes(p))

    def test_counting_sequence_pauses(self):
        p = self.plan("Exemple : un, deux, trois, quatre, cinq, six.", "MS")
        kinds = [s["kind"] for s in p["segments"] if s["type"] == "pause"]
        self.assertEqual(kinds, ["colon"] + ["counting"] * 5)
        self.assertTrue(all(s["ms"] == 330 for s in p["segments"] if s["type"] == "pause" and s["kind"] == "counting"))


@needs_voice
class LiaisonRules(unittest.TestCase):
    def plan(self, t, g="GS"):
        return planner().build("t", t, g)

    def test_required_liaisons_kept(self):
        ph = speech_phonemes(self.plan("Avec un adulte, regarde les enfants."))
        self.assertIn("œ̃n adˈylt", ph)
        self.assertIn("le-z ɑ̃fˈɑ̃", ph)
        ph = speech_phonemes(self.plan("Les deux amis ont trois ours.", "MS"))
        self.assertIn("dˈøz amˈi", ph)
        self.assertIn("tʁwˈaz ˈuʁs", ph)

    def test_excluded_liaisons_removed(self):
        self.assertEqual(word_final(self.plan("Tu sais utiliser la souris."), "sais"), "sˈɛ")
        ph = speech_phonemes(self.plan("Un enfant et un adulte regardent les haricots."))
        self.assertIn("e œ̃n", ph)          # no [t] after « et »
        self.assertIn("le- aʁikˈo", ph)     # no [z] before h aspiré

    def test_optional_liaisons_after_plural_nouns_omitted(self):
        p = self.plan("Oka coupe les mots en morceaux en tapant.", "MS")
        self.assertEqual(word_final(p, "mots"), "mˈo")
        self.assertEqual(word_final(p, "morceaux"), "mɔʁsˈo")


@needs_voice
class WordAndSoundRules(unittest.TestCase):
    def plan(self, t, g="GS"):
        return planner().build("t", t, g)

    def test_chut_final_t(self):
        self.assertEqual(word_final(self.plan("« ch » fait « chut »."), "chut"), "ʃˈyt")

    def test_phoneme_standins_become_recording_slots(self):
        p = self.plan("Quel nom commence par le son « sss », comme « sac » ?")
        slots = [s for s in p["segments"] if s["type"] == "recording_slot"]
        self.assertEqual([s["soundId"] for s in slots], ["phoneme.s.sustained"])
        self.assertEqual(slots[0]["status"], "needs_recording")
        self.assertEqual(slots[0]["request"], "REQ-PHON-S")
        self.assertNotIn("ɛsɛs", speech_phonemes(p).replace("ˌ", "").replace("ˈ", ""))
        p = self.plan("« ch » fait « chut ».")
        self.assertEqual(p["needsRecording"], ["phoneme.ch.sustained"])

    def test_mangue_voiced_stop_hold(self):
        self.assertEqual(word_final(self.plan("Les mangues sont propres.", "PS"), "mangues"), "mˈɑ̃ɡː")
        self.assertEqual(word_final(self.plan("Deux mangues.", "PS"), "mangues"), "mˈɑ̃ɡ")  # before a pause: untouched

    def test_imperative_clitic(self):
        self.assertEqual(word_final(self.plan("Recolle-les."), "Recolle-les"), "ʁəkˈɔl lˈe")
        self.assertEqual(word_final(self.plan("Range-la sous le bon chiffre.", "MS"), "Range-la"), "ʁˈɑ̃ʒ lˈa")
        self.assertEqual(word_final(self.plan("Quel mot entends-tu ?"), "entends-tu"), "ɑ̃tˈɑ̃tˈy")  # untouched

    def test_unknown_override_symbol_refused(self):
        from teka_audio.providers.base import UnknownPhoneme
        prov = provider_and_profile()[0]
        with self.assertRaises(UnknownPhoneme):
            prov.check_inventory("ʤa")  # Piper would silently drop it


@needs_voice
class PausePlanning(unittest.TestCase):
    def test_grade_pause_values(self):
        pol = json.load(open("/app/config/pauses.json"))
        for g in ("PS", "MS", "GS"):
            p = planner().build("t", "Écoute : « pain », « main ». Touche le pain.", g)
            ms = {s["kind"]: s["ms"] for s in p["segments"] if s["type"] == "pause"}
            self.assertEqual(ms, {"colon": pol["grades"][g]["colon"], "quote": pol["grades"][g]["quote"],
                                  "sentence": pol["grades"][g]["sentence"]})

    def test_ordinary_commas_not_split(self):
        p = planner().build("t", "Sur la bande, il y a sept cases.", "MS")
        self.assertEqual([s["type"] for s in p["segments"]], ["speech"])

    def test_ellipsis_split_and_not_glued(self):
        p = planner().build("t", "Rouge, bleu, rouge… et après ?", "PS")
        self.assertIn("ellipsis", [s.get("kind") for s in p["segments"]])
        self.assertNotIn("ʁˈuʒe", speech_phonemes(p))

    def test_owner_micro_pause_after_ou(self):
        p = planner().build("t", "Où y a-t-il le plus de bananes ?", "PS")
        self.assertEqual(p["segments"][1], {"type": "pause", "ms": 60, "kind": "micro", "reason": "OWNER-07A-U07-OU"})

    def test_micro_pause_never_breaks_a_liaison(self):
        from teka_audio.plan import PAUSES, Planner
        pol = copy.deepcopy(PAUSES)
        pol["microPauses"] = [{"id": "TEST", "after": "les", "position": "sentence_initial"}]
        p = Planner(provider_and_profile()[0], policy=pol).build("t", "Les enfants jouent.", "GS")
        self.assertEqual([s["type"] for s in p["segments"]], ["speech"])
        self.assertIn("refused", p["warnings"][0])
        self.assertIn("le-z ɑ̃fˈɑ̃", speech_phonemes(p))

    def test_listening_texts_map_without_fallback(self):
        spec = json.load(open("/app/listening/samples-07b.json"))
        utts = {u["id"]: u for u in json.load(open("/src07a/ws/utterances.resolved.json"))}
        for it in spec["items"]:
            if "from07a" in it:
                u = utts[it["from07a"]]
                p = planner().build(it["id"], u["transcriptFr"], u["grade"])
                self.assertFalse([w for w in p["warnings"] if "fallback" in w], it["id"])


if __name__ == "__main__":
    unittest.main()
