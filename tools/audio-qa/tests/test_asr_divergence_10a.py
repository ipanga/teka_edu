"""Policy 2.6 (TD-86, Phase 10-A): credible transcriber word substitutions block; recognition uncertainty does not.

Texts, transcriptions and phone findings are the real Phase 10-A evidence (phase10a/content, freeze-p10a-1 and the c2
attempts); the pronunciations are the espeak-ng 1.52.0 forms of the asr_phones_10a.py lexicon (content-r2/lexicon).
"""
import unittest

from teka_audio_qa import asrdiv
from teka_audio_qa import autoaccept as AA

LEX = {"chaussettes": "ʃosˈɛt", "chaussées": "ʃosˈe", "on": "ˈɔ̃", "met": "mˈɛ", "les": "lˈe-", "aux": "ˈo",
       "pieds": "pjˈe", "il": "ˈil", "elle": "ˈɛl", "c": "s", "est": "ˈɛ", "le": "lˈə-", "garçon": "ɡaʁsˈɔ̃",
       "compte": "kˈɔ̃t", "contre": "kˈɔ̃tʁ", "chaque": "ʃˈak", "tortue": "tɔʁtˈy", "dans": "dˈɑ̃", "gants": "ɡˈɑ̃",
       "avec": "avˈɛk", "un": "ˈœ̃", "adulte": "adˈylt", "dis": "dˈi", "où": "ˈu", "oka": "okˈa", "mot": "mˈo",
       "court": "kˈuʁ", "au": "ˈo", "cours": "kˈuʁ", "la": "lˈa-", "fille": "fˈij", "seau": "sˈo", "sceau": "sˈo",
       "montre": "mˈɔ̃tʁ", "balai": "balˈɛ", "ballet": "balˈɛ", "oui": "wˈi", "sourit": "suʁˈi", "souris": "suʁˈi",
       "répète": "ʁepˈɛt", "mets": "mˈɛ", "mais": "mˈɛ", "savonnées": "savɔnˈe", "savonnés": "savɔnˈe", "ils": "ˈil",
       "dorment": "dˈɔʁm", "bâille": "bˈaːj", "baille": "bˈaj", "puis": "pyˈi", "puits": "pyˈi", "dort": "dˈɔʁ",
       "d": "d", "or": "ˈɔʁ", "chat": "ʃˈa", "tasses": "tˈas", "que": "kˈə", "tasks": "(en)tˈasks(fr)", "pose": "pˈɔz",
       "autant": "otˈɑ̃", "de": "dˈə-", "sur": "sˈyʁ", "modèle": "modˈɛl", "essaie": "esˈɛ", "essaye": "esˈɛj",
       "mangues": "mˈɑ̃ɡ", "mangue": "mˈɑ̃ɡ", "aucun": "okˈœ̃", "cas": "kˈa", "rentre": "ʁˈɑ̃tʁ", "car": "kˈaʁ",
       "entre": "ˈɑ̃tʁ", "a": "ˈa", "goûter": "ɡutˈe", "jour": "ʒˈuʁ", "case": "kˈaz", "dessus": "dəsˈy",
       "sudoka": "sydokˈa", "cao": "kaˈo", "sara": "saʁˈa", "sarah": "saʁˈa", "cui": "kyˈi", "cuit": "kyˈi",
       "mêê": "mɛˈɛ", "mai": "mˈɛ", "exemple": "ɛɡzˈɑ̃pl", "cuillère": "kyijˈɛʁ", "mange": "mˈɑ̃ʒ", "tout": "tˈu",
       "pas": "pˈa", "voici": "vwasˈi", "trois": "tʁwˈa", "très": "tʁˈɛ", "toi": "twˈa", "deux": "dˈø",
       "range": "ʁˈɑ̃ʒ", "demander": "dəmɑ̃dˈe", "à": "ˈa", "grand": "ɡʁˈɑ̃"}
NAMES = ["oka", "sara", "nino", "malia", "moïse", "lisa", "d'oka", "d’oka", "qu'oka", "qu’oka"]
OGA = {"id": AA.OWNER_RECORD_ID, "file": "x", "sha256": AA.OWNER_RECORD_SHA256}


def ph(word, ipa, ops, cat="phone_substituted"):
    return {"category": cat, "severity": "review", "reason": "phonèmes différents de la prononciation attendue",
            "expected": "%s /%s/" % (word, ipa), "observed": ops, "measurements": {"sensitive": False, "requestOk": True}}


CHAUSSETTES_DEL_T = ph("chaussettes", "ʃosɛt|ʃosɛtz", [["del", "t", None]], "liaison")
CHAUSSETTES_TEXT = "Un autre exemple : on met les chaussettes aux pieds. Les chaussettes sont des habits."


def classes(text, asr, findings=(), lex=LEX):
    a = asrdiv.assess(text, asr, list(findings), NAMES, lex)
    return a["credible"], [(s["expected"], s["heard"], s["kind"], s["cls"]) for s in a["spans"]]


def rec(text, asr, findings=(), **kw):
    r = {"integrity": {"exists": True, "hashOk": True, "durationS": 3.0}, "human": {}, "items": [], "kind": "other",
         "evidence": {"status": "AUTO_PASS", "findings": list(findings), "asrText": asr}, "text": text, "plus": [],
         "nameForms": NAMES, "asrPhones": LEX, "sha256": "a" * 64}
    r.update(kw)
    return r


class Credible(unittest.TestCase):
    def test_td86_chaussettes_chaussees_blocks(self):
        c, sp = classes(CHAUSSETTES_TEXT, "Un autre exemple. On met les chaussées aux pieds. Les chaussettes sont des habits.",
                        [CHAUSSETTES_DEL_T])
        self.assertEqual(c, ["defect:asr_word_substitution"])
        self.assertIn(("chaussettes", "chaussées", "credible", "substitution"), sp)

    def test_td86_case_never_covered_by_owner_approval(self):
        asr = "Un autre exemple. On met les chaussées aux pieds. Les chaussettes sont des habits."
        d = AA.decide(rec(CHAUSSETTES_TEXT, asr, [CHAUSSETTES_DEL_T]))
        self.assertEqual(d["state"], "REGENERATION_REQUIRED")
        self.assertIn("defect:asr_word_substitution", d["reasons"])
        # after bounded regeneration, with the owner record: 2.5 gave OWNER_POLICY_ACCEPTED; 2.6 keeps it out
        d = AA.decide(rec(CHAUSSETTES_TEXT, asr, [CHAUSSETTES_DEL_T], ownerGeneralApproval=OGA, regenExhausted=True))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertNotIn(d["state"], AA.ELIGIBLE)
        d = AA.decide(rec(CHAUSSETTES_TEXT, asr, [CHAUSSETTES_DEL_T], ownerGeneralApproval=OGA, regenExhausted=True,
                          regenFailedAllAttempts=True))
        self.assertEqual(d["state"], "BLOCKED")

    def test_substitution_needs_no_phone_finding(self):
        c, _ = classes(CHAUSSETTES_TEXT, "Un autre exemple. On met les chaussées aux pieds. Les chaussettes sont des habits.")
        self.assertEqual(c, ["defect:asr_word_substitution"])

    def test_il_elle(self):
        c, sp = classes("Oui : « il », c’est le garçon. Il lit un livre.", "Oui, elle, c'est le garçon. Il lit un livre.")
        self.assertEqual(c, ["defect:asr_word_substitution"])
        self.assertEqual(sp, [("il", "elle", "credible", "substitution")])

    def test_dans_gants_next_to_name_noise(self):
        c, sp = classes("Avec un adulte, dis où est Oka avec le mot « dans ».",
                        "Avec un adulte, dis où est-il qu'avec le mot « gants ».")
        self.assertEqual(c, ["defect:asr_word_substitution"])
        self.assertIn(("oka", "il qu", "uncertain", "name"), sp)
        self.assertIn(("dans", "gants", "credible", "substitution"), sp)

    def test_ou_au(self):
        c, sp = classes("Où court la fille ? Près de la maison.", "Au cours la fille, près de la maison.",
                        [ph("Où", "u", [["sub", "u", "o"]])])
        self.assertEqual(c, ["defect:asr_word_substitution"])

    def test_counting_word_compte_contre_is_number(self):
        c, sp = classes("La forme du groupe peut changer. Compte chaque tortue.",
                        "La forme du groupe peut changer contre chaque tortue.")
        self.assertEqual(c, ["defect:asr_number"])

    def test_numbers_always_block(self):
        self.assertEqual(classes("Voici trois tortues.", "Voici très tortues.")[0], ["defect:asr_number"])
        self.assertEqual(classes("Un, deux, trois.", "Un, trois.")[0], ["defect:asr_number"])
        # the transcriber hears a cardinal the script does not say
        self.assertEqual(classes("Voici toi.", "Voici trois.")[0], ["defect:asr_number"])
        # digits are the same number
        self.assertEqual(classes("Voici trois tortues.", "Voici 3 tortues.")[0], [])

    def test_article_un_is_not_a_number(self):
        # « Oka a un goûter » heard « aucun goûter »: the article « un » outside a counting context, name noise
        c, sp = classes("Chaque jour, Oka a un goûter.", "Chaque jour, aucun goûter.",
                        [ph("a", "a", [["del", "a", None]], "phone_missing"),
                         {"category": "human_form", "severity": "human", "expected": "Oka /oka/",
                          "observed": [["del", "a", None]]}])
        self.assertEqual(c, [])
        self.assertEqual(sp, [("oka a un", "aucun", "uncertain", "name")])

    def test_dropped_word_corroborated_by_phones(self):
        # a content word whose consonants the phone check also finds missing
        c, sp = classes("Viens tôt, le chat dort.", "Viens, le chat dort.",
                        [ph("tôt", "to", [["del", "t", None], ["del", "o", None]], "phone_missing")])
        self.assertEqual(c, ["defect:asr_word_missing"])
        # without phone corroboration, the transcriber alone does not prove a drop
        c, sp = classes("Viens tôt, le chat dort.", "Viens, le chat dort.")
        self.assertEqual(c, [])
        self.assertEqual(sp, [("tôt", "", "uncertain", "drop_phones_present")])

    def test_vowel_only_word_drop_is_uncertain(self):
        # « à », « on »: both recognisers lose a vowel in a vowel sequence; vowel deletions are the measured
        # non-discriminating class (policy 1.1), so this is recognition uncertainty, not a confirmed missing word
        c, sp = classes("Quand c’est difficile, tu peux demander à un grand.",
                        "Quand c'est difficile, tu peux demander un grand.",
                        [ph("à", "a", [["del", "a", None]], "phone_missing")])
        self.assertEqual(c, [])
        self.assertEqual(sp, [("à", "", "uncertain", "vowel_word_drop")])
        c, _ = classes("Le mot « qui » nous dit de quel enfant on parle.", "Le mot qui nous dit de quel enfant parle.",
                       [ph("on", "ɔ̃", [["del", "ɔ̃", None]], "phone_missing")])
        self.assertEqual(c, [])

    def test_extra_n_alone_is_the_liaison_homophone(self):
        self.assertEqual(classes("Oui, on a fini.", "Oui, on n'a fini.")[0], [])

    def test_extra_negation(self):
        self.assertEqual(classes("Le chat dort.", "Le chat ne dort pas.")[0], ["defect:asr_word_substitution"])

    def test_name_span_with_substantive_phone_edit_on_another_word(self):
        c, sp = classes("D’abord, Oka mange.", "D'abord, aucun range.", [ph("mange", "mɑ̃ʒ", [["sub", "m", "ʁ"]])])
        self.assertEqual(c, ["defect:asr_word_substitution"])

    def test_missing_pronunciation_fails_closed(self):
        self.assertEqual(classes("Montre le seau.", "Montre le sceau.", lex={})[0], ["defect:asr_word_substitution"])

    def test_missing_transcription_fails_closed(self):
        d = AA.decide(rec("Montre le seau.", None))
        self.assertIn("evidence:asr_missing", d["reasons"])
        self.assertNotIn(d["state"], AA.ELIGIBLE)

    def test_played_human_acceptance_still_wins_and_keeps_the_finding(self):
        d = AA.decide(rec("Des mangues serrées.", "Des manques serrées.",
                          human={"owner": ("heard_accepted", "")}))
        self.assertEqual(d["state"], "HUMAN_ACCEPTED")
        self.assertIn("automated:defect:asr_word_substitution", d["notes"])


class Uncertainty(unittest.TestCase):
    """Regression: ordinary homophone, inflection, name and sound-form noise is NOT blocked."""

    def assertNotBlocked(self, text, asr, findings=(), cls=None):
        c, sp = classes(text, asr, findings)
        self.assertEqual(c, [], sp)
        self.assertTrue(sp, "expected a divergence")
        if cls:
            self.assertEqual({s[3] for s in sp}, {cls}, sp)
        d = AA.decide(rec(text, asr, findings))
        self.assertEqual(d["state"], "AUTO_ACCEPTED", d)
        self.assertTrue(any(n.startswith("asr_uncertain:") for n in d["notes"]))

    def test_homophones(self):
        for text, asr in (("Montre le seau.", "Montre le sceau."), ("Oui, c’est le balai.", "Oui, c'est le ballet."),
                          ("Répète : le garçon sourit.", "Répète, le garçon souris."),
                          ("Mets chaque ami avec sa famille.", "mais chaque ami avec sa famille."),
                          ("Je les sèche après les avoir savonnées.", "Je les sèche après les avoir savonnés."),
                          ("Ils dorment, on dit « ils ».", "Ils dorment, on dit « il »."),
                          ("Un garçon. Il bâille.", "Un garçon, il baille."),
                          ("Raconte avec le mot « puis ».", "Raconte avec le mot puits."),
                          ("Le chat dort.", "Le chat d'or."),
                          ("Pose sur la table autant de tasses que sur le modèle.",
                           "Pose sur la table autant de tasks sur le modèle."),
                          ("Où y a-t-il le plus de mangues ?", "Où y a-t-il le plus de mangue ?")):
            self.assertNotBlocked(text, asr)

    def test_inflection_spelling_variant(self):
        self.assertNotBlocked("Écoute encore. Essaie une autre image.", "Écoute encore. Essaye une autre image.",
                              cls="inflection")

    def test_names(self):
        for text, asr in (("D’abord, Oka mange.", "D'abord, aucun mange."),
                          ("Touche Oka qui marche.", "Touche au cas qui marche."),
                          ("Dis pourquoi Oka rentre.", "Dis pourquoi au car entre."),
                          ("Nino et Sara marchent.", "Nino et Sarah marchent.")):
            self.assertNotBlocked(text, asr, cls="name")

    def test_sound_forms(self):
        f = [{"category": "human_form", "severity": "human", "expected": None,
              "observed": ["cui-cui (LR-ONOMATOPOEIA)", "ouaf (LR-ONOMATOPOEIA)"]}]
        self.assertNotBlocked("Le chien fait « ouaf », l’oiseau fait « cui-cui ».",
                              "Le chien fait ouaf, l'oiseau fait cuit-cuit.", f, cls="sound_form")
        f = [{"category": "human_form", "severity": "human", "expected": None, "observed": ["mêê (LR-ONOMATOPOEIA)"]}]
        self.assertNotBlocked("La chèvre fait « mêê ».", "La chèvre fait mai.", f, cls="sound_form")

    def test_drop_with_phones_present(self):
        # whisper drops the sentence-initial « Exemple : »; the phone check finds every sound of it
        self.assertNotBlocked("Exemple : avec la cuillère, on mange.", "Avec la cuillère, on mange.",
                              cls="drop_phones_present")

    def test_identical_text_has_no_divergence(self):
        d = AA.decide(rec("Montre le seau.", "Montre le seau."))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")
        self.assertNotIn("asrDivergence", d)


class NumbersAndSoundForms(unittest.TestCase):
    LEX2 = dict(LEX, comptent="kˈɔ̃t", sans="sˈɑ̃", cent="sˈɑ̃", an="ˈɑ̃", ding="dˈiŋ", digne="dˈiɲ", dix="dˈis",
                boule="bˈul", boules="bˈul", t="t", thé="tˈe", râ="ʁˈɑ", teau="tˈo", ra="ʁˈa", to="tˈu",
                tortue="tɔʁtˈy", commence="kɔmˈɑ̃s", par="pˈaʁ")

    def c(self, text, asr, counting_ok=()):
        a = asrdiv.assess(text, asr, [], NAMES, self.LEX2, counting_ok=counting_ok)
        return a["credible"], [(s["expected"], s["heard"], s["cls"]) for s in a["spans"]]

    def test_counting_word_inflection_is_not_a_number_defect(self):
        self.assertEqual(self.c("Compte les tortues.", "Comptent les tortues.")[0], [])

    def test_heard_cardinal_homophone_of_script(self):
        # 2.6.5 (owner rule « numbers always block »): a cardinal heard where the script has no number blocks, even
        # a homophone (« sans » / « cent », « dis » / « dix » said [di] before a consonant)
        self.assertEqual(self.c("Il est sans chapeau.", "Il est cent chapeau.")[0], ["defect:asr_number"])
        self.assertEqual(self.c("Dis boule.", "Dix boules.")[0], ["defect:asr_number"])
        self.assertEqual(self.c("Voici toi.", "Voici trois.")[0], ["defect:asr_number"])

    def test_owner_counting_confusion_only_when_the_file_is_covered(self):
        text = "Un, deux, trois : un par un."
        self.assertEqual(self.c(text, "An, deux, trois, un par un.")[0], ["defect:asr_number"])
        c, sp = self.c(text, "An, deux, trois, un par un.", counting_ok={"un"})
        self.assertEqual(c, [])
        self.assertEqual(sp, [("un", "an", "owner_counting_confusion")])
        # never another number, never « deux » when only « un » is covered
        self.assertEqual(self.c(text, "Un, de, trois, un par un.", counting_ok={"un"})[0], ["defect:asr_number"])
        self.assertEqual(self.c(text, "Un, deux, six, un par un.", counting_ok={"un", "deux"})[0], ["defect:asr_number"])
        # « deux ding » heard « de digne »: the number part covered, the onomatopoeia judged as a sound form
        c, sp = self.c("Après deux « ding » ?", "Après de digne ?", counting_ok={"deux"})
        self.assertEqual(c, ["defect:asr_word_substitution"])  # « ding » is not tagged here: no sound-form finding

    def test_letters_and_syllable_lists_are_sound_forms(self):
        c, sp = self.c("Oui : c’est le T. « Tortue » commence par T.", "Oui, c'est le thé. Tortue commence par thé.")
        self.assertEqual(c, [])
        self.assertEqual({x[2] for x in sp}, {"sound_form"})
        c, sp = self.c("Écoute : râ, teau.", "Écoute, ra, to.")
        self.assertEqual(c, [])


REVIEW_LEX = dict(LEX, **{"chaussons": "ʃosˈɔ̃", "crayons": "kʁɛjˈɔ̃", "craie": "kʁˈɛ", "bouche": "bˈuʃ",
                          "bouchons": "buʃˈɔ̃", "pâtes": "pˈat", "pâté": "patˈe", "content": "kɔ̃tˈɑ̃", "conte": "kˈɔ̃t",
                          "danse": "dˈɑ̃s", "dent": "dˈɑ̃", "os": "ˈɔs", "eau": "ˈo", "laisse": "lˈɛs", "lait": "lˈɛ",
                          "bus": "bˈys", "bu": "bˈy", "ne": "nˈə", "touche": "tˈuʃ", "feu": "fˈø", "rouge": "ʁˈuʒ",
                          "vert": "vˈɛʁ", "mer": "mˈɛʁ", "bleu": "blˈø", "occa": "ɔkˈa", "mord": "mˈɔʁ",
                          "ses": "sˈe", "sous": "sˈu", "titres": "tˈitʁ", "réalisés": "ʁealizˈe", "par": "pˈaʁ",
                          "communauté": "kɔmynotˈe", "petit": "pətˈi", "petite": "pətˈit"})


class ReviewFindings(unittest.TestCase):
    """Fresh-context review of 2.6 (2026-12-12): each confirmed false acceptance, now blocked."""

    def blocked(self, text, asr, findings=(), code="defect:asr_word_substitution"):
        a = asrdiv.assess(text, asr, list(findings), NAMES, REVIEW_LEX)
        self.assertIn(code, a["credible"], [(x["expected"], x["heard"], x["cls"]) for x in a["spans"]])

    def test_1_a_name_never_clears_its_neighbours(self):
        self.blocked("Oka, il dort.", "Au cas, elle dort.")
        self.blocked("Oka dort.", "Occa mord.")
        self.blocked("Oka met ses chaussettes.", "Sous-titres réalisés par la communauté.", code="defect:asr_word_missing")
        self.blocked("Regarde la case au-dessus d’Oka.", "Regarde la CAO de Sudoka.")

    def test_2_empty_transcript_and_lost_content_words(self):
        self.blocked("Le chat met ses chaussettes.", "", code="defect:asr_word_missing")
        self.blocked("Le chat met ses chaussettes aux pieds.", "Le chat aux pieds.", code="defect:asr_word_missing")

    def test_3_stem_without_pronunciation_is_not_inflection(self):
        for a, b in (("chaussons", "chaussées"), ("crayons", "craie"), ("bouche", "bouchons"), ("pâtes", "pâté"),
                     ("content", "conte")):
            self.assertFalse(asrdiv.same_lemma(a, b, REVIEW_LEX), (a, b))
        self.assertTrue(asrdiv.same_lemma("petit", "petite", REVIEW_LEX))
        # a script consonant not heard is never an inflection (« bus » / « bu », « dix » / « dit »)
        self.assertFalse(asrdiv.same_lemma("bus", "bu", REVIEW_LEX))
        self.assertFalse(asrdiv.same_lemma("dix", "dit", dict(REVIEW_LEX, dix="dˈis", dit="dˈi")))
        self.blocked("Il met ses chaussons.", "Il met ses chaussées.")

    def test_4_a_script_s_not_heard_is_not_the_parasitic_s(self):
        for a, b in (("danse", "dent"), ("os", "eau"), ("laisse", "lait"), ("bus", "bu")):
            self.assertFalse(asrdiv.homophone([a], [b], REVIEW_LEX), (a, b))
        self.assertTrue(asrdiv.homophone(["tasses", "que"], ["tasks"], REVIEW_LEX))

    def test_5_a_dropped_negation_blocks(self):
        self.blocked("Ne touche pas le feu.", "Ne touche le feu.", code="defect:asr_word_missing")

    def test_6_a_list_of_short_words_is_not_a_syllable_list(self):
        self.assertNotIn("vert", asrdiv.letter_and_syllable_tokens("Rouge, vert, bleu."))
        self.blocked("Rouge, vert, bleu.", "Rouge, mer, bleu.")
        self.assertIn("teau", asrdiv.letter_and_syllable_tokens("Écoute : râ, teau."))

    def test_8_content_vowel_word_drop_is_not_the_vowel_class(self):
        f = [ph("oui", "wi", [["del", "w", None], ["del", "i", None]], "phone_missing")]
        self.blocked("Oui, la balle roule.", "La balle roule.", f, code="defect:asr_word_missing")

    def test_9_owner_counting_cover_counts_one_confusion_per_covered_finding(self):
        a = asrdiv.assess("Compte : un, deux, un, deux.", "Compte : an, de, an, de.", [], NAMES, REVIEW_LEX, counting_ok=["un", "deux"])
        self.assertIn("defect:asr_number", a["credible"])
        a = asrdiv.assess("Compte : un, deux, un, deux.", "Compte : an, de, an, de.", [], NAMES, REVIEW_LEX,
                          counting_ok=["un", "deux", "un", "deux"])
        self.assertEqual(a["credible"], [])


class ShortCardinal(unittest.TestCase):
    def test_dix_before_a_consonant_heard_dit_is_the_number(self):
        lex = dict(REVIEW_LEX, **{"dix": "dˈis", "dit": "dˈi", "perles": "pˈɛʁl", "perle": "pˈɛʁl", "oui": "wˈi",
                                  "amis": "amˈi"})
        a = asrdiv.assess("Oui, dix perles !", "Oui, dit perle !", [], NAMES, lex)
        self.assertEqual(a["credible"], [], a["spans"])
        # before a vowel « dix » is [diz]: « dit amis » is not the number
        a = asrdiv.assess("Oui, dix amis !", "Oui, dit amis !", [], NAMES, lex)
        self.assertIn("defect:asr_number", a["credible"])
        # another cardinal is never the short form
        a = asrdiv.assess("Oui, dix perles !", "Oui, deux perles !", [], NAMES, dict(lex, deux="dˈø"))
        self.assertIn("defect:asr_number", a["credible"])


class Review262(unittest.TestCase):
    """Fresh-context review of 2.6.1 -> 2.6.2 (2026-12-12): every reproducer, now blocked (policy 2.6.3)."""
    LX = dict(REVIEW_LEX, **{"porte": "pˈɔʁt", "port": "pˈɔʁ", "dix": "dˈis", "dit": "dˈi", "roues": "ʁˈu",
                             "trous": "tʁˈu", "chatte": "ʃˈat", "comptent": "kˈɔ̃t", "tôt": "tˈo", "j": "ʒ",
                             "en": "ˈɑ̃", "veux": "vˈø", "merci": "mɛʁsˈi", "jusqu": "ʒysk", "neuf": "nˈœf",
                             "prends": "pʁˈɑ̃", "quatre": "kˈatʁ", "cinq": "sˈɛ̃k", "saint": "sˈɛ̃", "six": "sˈis",
                             "billes": "bˈij", "sept": "sˈɛt", "rat": "ʁˈa", "rate": "ʁˈat", "pot": "pˈo",
                             "pote": "pˈɔt", "sort": "sˈɔʁ", "sorte": "sˈɔʁt", "vers": "vˈɛʁ", "verse": "vˈɛʁs",
                             "grand": "ɡʁˈɑ̃", "grande": "ɡʁˈɑ̃d", "perles": "pˈɛʁl", "perle": "pˈɛʁl"})

    def codes(self, text, asr):
        return asrdiv.assess(text, asr, [], NAMES, self.LX)["credible"]

    def test_major1_no_cancelling_across_a_removed_number(self):
        self.assertNotEqual(self.codes("La porte dix roues.", "La port dit trous."), [])
        self.assertNotEqual(self.codes("La chatte compte eau.", "La chat comptent tôt."), [])
        # the 2.6.2 case still passes
        self.assertEqual(self.codes("Oui, dix perles !", "Oui, dit perle !"), [])

    def test_minor2_short_cardinal_needs_a_following_word_without_punctuation(self):
        self.assertIn("defect:asr_number", self.codes("J’en veux dix. Merci !", "J'en veux dit. Merci !"))
        self.assertIn("defect:asr_number", self.codes("Compte jusqu’à neuf, dix, puis prends.",
                                                      "Compte jusqu'à neuf, dit, puis prends."))
        self.assertIn("defect:asr_number", self.codes("Quatre, cinq, six.", "Quatre, saint, six."))
        self.assertIn("defect:asr_number", self.codes("Il a dix-neuf billes.", "Il a dit neuf billes."))
        self.assertIn("defect:asr_number", self.codes("Il a dix-sept billes.", "Il a dit sept billes."))

    def test_major3_heard_longer_is_not_another_word(self):
        for a, b in (("port", "porte"), ("rat", "rate"), ("pot", "pote"), ("sort", "sorte"), ("vers", "verse")):
            self.assertFalse(asrdiv.same_lemma(a, b, self.LX), (a, b))
        self.assertIn("defect:asr_word_substitution", self.codes("Il voit le port.", "Il voit le porte."))
        self.assertIn("defect:asr_word_substitution", self.codes("Il sort.", "Il sorte."))
        for a, b in (("plat", "plates"), ("point", "pointes"), ("coup", "coupe"), ("dans", "danse"), ("cours", "courses"),
                     ("suit", "suite"), ("saut", "saute"), ("cas", "case"), ("chut", "chute"), ("agit", "agite")):
            self.assertFalse(asrdiv.same_lemma(a, b, dict(self.LX, **{a: "pˈa", b: "pˈat"})), (a, b))
        # the regular feminine stays an inflection
        self.assertTrue(asrdiv.same_lemma("grand", "grande", self.LX))
        self.assertTrue(asrdiv.same_lemma("essaie", "essaye", LEX))


class Review263(unittest.TestCase):
    """Independent re-check of 2.6.3 (2026-12-12): two older false-acceptance paths, blocked in policy 2.6.4."""
    LX = dict(Review262.LX, **{"oka": "ˈoka", "o": "ˈo", "caisse": "kˈɛs", "voit": "vwˈa", "ici": "isˈi", "et": "e",
                               "dans": "dˈɑ̃", "danse": "dˈɑ̃s", "cas": "kˈa", "case": "kˈaz", "bris": "bʁˈi",
                               "brise": "bʁˈiz", "vis": "vˈis", "vise": "vˈiz", "dos": "dˈo", "dose": "dˈoz",
                               "bas": "bˈa", "base": "bˈaz", "il": "ˈil", "sara": "saʁˈa", "joue": "ʒˈu",
                               "tasses": "tˈas", "que": "kə", "tasks": "tˈask", "bus": "bˈys"})

    def codes(self, text, asr):
        return asrdiv.assess(text, asr, [], NAMES, self.LX)["credible"]

    def test_major_name_does_not_clear_a_word_merely_contained(self):
        self.assertIn("defect:asr_word_substitution", self.codes("Il voit Oka et roues ici.",
                                                                 "Il voit O caisse trous ici."))
        self.assertNotEqual(self.codes("Il voit Oka et dix roues ici.", "Il voit O caisse dit trous ici."), [])
        # a name heard split, neighbours intact, still a note
        self.assertEqual(self.codes("Il voit Oka et roues ici.", "Il voit O ca et roues ici."), [])
        # a function word never explains extra sounds: the name heard exactly, then « caisse »
        self.assertIn("defect:asr_word_substitution", self.codes("Il voit Oka et roues ici.",
                                                                 "Il voit Oka caisse trous ici."))
        lx0 = dict(self.LX, au="ˈo", cas="kˈa", de="də", trouvé="tʁuvˈe", trouver="tʁuvˈe", cette="sˈɛt",
                   pièce="pjˈɛs")
        self.assertIn("defect:asr_word_substitution", asrdiv.assess(
            "Oka a trouvé cette pièce.", "Au cas de trouver cette pièce.", [], NAMES, lx0)["credible"])
        # a span of names only stays name noise (no other word to blame)
        self.assertEqual(asrdiv.assess("Oui, Oka et Sara jouent ici.", "Oui, Oka et Sarah s jouent ici.", [], NAMES,
                                       dict(self.LX, jouent="ʒˈu", oui="wˈi", s="ˈɛs"))["credible"], [])
        # Sept-Jan cases: the verb « a » merged into the name (« Sara a » heard « Sarah ») stays a note
        lx = dict(self.LX, sarah="saʁˈa", sommeil="sɔmˈɛj", sommeille="sɔmˈɛj", très="tʁˈɛ")
        self.assertEqual(asrdiv.assess("Oui : Sara a sommeil, alors elle dort.", "Oui, Sarah sommeille, alors elle dort.",
                                       [], NAMES, lx)["credible"], [])
        self.assertEqual(asrdiv.assess("Écoute : Sara a très sommeil.", "Écoute, Sarah très sommeil.", [], NAMES,
                                       lx)["credible"], [])

    def test_minor_listed_distinct_pairs_block_through_the_parasitic_s_rule(self):
        for a, b in (("dans", "danse"), ("cas", "case"), ("bris", "brise"), ("vers", "verse"), ("vis", "vise"),
                     ("dos", "dose"), ("bas", "base")):
            self.assertFalse(asrdiv.homophone([a], [b], self.LX), (a, b))
        lx = dict(self.LX, chaud="ʃˈo", chose="ʃˈoz", pieds="pjˈe", pièces="pjˈɛs", si="sˈi", six="sˈis")
        self.assertFalse(asrdiv.homophone(["chaud"], ["chose"], lx))
        self.assertFalse(asrdiv.homophone(["pieds"], ["pièces"], lx))     # plural forms of a listed pair
        self.assertTrue(asrdiv.homophone(["si"], ["six"], lx))            # cardinals stay with the number rule
        # an unlisted word keeps the parasitic /s/ allowance
        self.assertTrue(asrdiv.homophone(["joue"], ["joue", "s"], dict(self.LX, s="ˈs")) or
                        asrdiv.homophone(["tasses", "que"], ["tasks"], self.LX))


    def test_month_scan_helper(self):
        import importlib.util
        from pathlib import Path
        spec = importlib.util.spec_from_file_location(
            "dls", Path(__file__).resolve().parents[1] / "scripts" / "distinct_lemma_scan.py")
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        rows = {(r["script"], r["heard"]): r["status"] for r in m.scan(
            {"chat": "ʃˈa", "chate": "ʃˈat", "dans": "dˈɑ̃", "danse": "dˈɑ̃s", "mou": "mˈu", "mousse": "mˈus"})}
        self.assertEqual(rows[("chat", "chate")], "UNLISTED")
        self.assertEqual(rows[("dans", "danse")], "listed")
        self.assertEqual(rows[("mou", "mousse")], "listed")


class Review264(unittest.TestCase):
    """Independent re-check of 2.6.4 (2026-12-12): gaps present since 2.6.1, blocked in policy 2.6.5."""
    LX = dict(Review263.LX, **{"je": "ʒə", "vois": "vwˈa", "moïse": "mɔˈiz", "moi": "mwˈa", "rit": "ʁˈi",
                               "prit": "pʁˈi", "lit": "lˈi", "élit": "elˈi", "aime": "ˈɛm", "crème": "kʁˈɛm",
                               "le": "lə", "t": "tˈe", "thé": "tˈe", "roule": "ʁˈul", "proule": "pʁˈul", "son": "sˈɔ̃",
                               "r": "ˈɛʁ", "air": "ˈɛʁ", "range": "ʁˈɑ̃ʒ", "dérange": "deʁˈɑ̃ʒ", "viens": "vjˈɛ̃",
                               "pas": "pˈa", "à": "a", "dis": "dˈi", "dix": "dˈis", "bonjour": "bɔ̃ʒˈuʁ",
                               "si": "sˈi", "six": "sˈis", "tu": "ty", "veux": "vˈø", "l": "l"})

    def codes(self, text, asr, f=()):
        return asrdiv.assess(text, asr, list(f), NAMES, self.LX)["credible"]

    def test_major_a_a_misheard_name_or_sound_form_bounds_the_extra_sounds(self):
        self.assertIn("defect:asr_word_substitution", self.codes("Je vois Moïse rit ici.", "Je vois moi prit ici."))
        self.assertIn("defect:asr_word_substitution", self.codes("Je vois Moïse lit ici.", "Je vois moi élit ici."))
        self.assertIn("defect:asr_word_substitution", self.codes("Je vois Sara l’aime ici.", "Je vois Sarah crème ici."))
        t = [{"category": "human_form", "severity": "human", "expected": None, "observed": ["T (LR-LETTER)"]}]
        self.assertIn("defect:asr_word_substitution", self.codes("Je vois le T roule ici.",
                                                                 "Je vois le thé proule ici.", t))
        # with the bare-consonant lexicon form of the letter (« t » [t]) the letter-name vowel is allowed, nothing more
        self.assertIn("defect:asr_word_substitution", asrdiv.assess("Je vois le T roule ici.",
                                                                    "Je vois le thé proule ici.", t, NAMES,
                                                                    dict(self.LX, t="t"))["credible"])
        r = [{"category": "human_form", "severity": "human", "expected": None, "observed": ["R (LR-LETTER)"]}]
        self.assertIn("defect:asr_word_substitution", self.codes("Je vois le son R range ici.",
                                                                 "Je vois le son air dérange ici.", r))

    def test_sound_forms_and_name_transcription_still_notes(self):
        lx = dict(self.LX, aucun="okˈœ̃", balaie="balˈɛ", balai="balˈɛ", oui="wˈi", capitale="kapitˈal",
                  técapital="tekapitˈal", o="ˈo", range="ʁˈɑ̃ʒ", orange="oʁˈɑ̃ʒ", to="tˈu", mate="mˈat",
                  tomate="tomˈat", t="t")
        self.assertEqual(asrdiv.assess("Oui, Oka balaie ici.", "Oui, aucun balai ici.", [], NAMES, lx)["credible"], [])
        t = [{"category": "human_form", "severity": "human", "expected": None, "observed": ["T (LR-LETTER)"]}]
        self.assertEqual(asrdiv.assess("Oui, le T capitale ici.", "Oui, le técapital ici.", t, NAMES, lx)["credible"], [])
        f = [{"category": "human_form", "severity": "human", "expected": None,
              "observed": ["o (LR-SYLLABLE)", "to (LR-SYLLABLE)"]}]
        self.assertEqual(asrdiv.assess("Oui : « O, range », « to, mate », deux claps.", "Oui, orange, tomate, deux claps.",
                                       f, NAMES, dict(lx, deux="dˈø", claps="klˈap"))["credible"], [])

    def test_major_b_heard_negation_in_a_name_span(self):
        self.assertIn("defect:asr_word_substitution", self.codes("Viens, Oka.", "Viens pas, au cas."))
        self.assertIn("defect:asr_word_substitution", self.codes("Il dit à Moïse viens ici.",
                                                                 "Il dit à moi pas viens ici."))
        # « Oka » transcribed « aucun » (the documented name confusion) is the name; an extra « pas » still blocks
        lx = dict(self.LX, aucun="okˈœ̃", mange="mˈɑ̃ʒ", oui="wˈi")
        self.assertEqual(asrdiv.assess("Oui, Oka mange ici.", "Oui, aucun mange ici.", [], NAMES, lx)["credible"], [])
        self.assertNotEqual(asrdiv.assess("Oui, Oka mange ici.", "Oui, aucun pas mange ici.", [], NAMES, lx)["credible"],
                            [])
        self.assertNotEqual(asrdiv.assess("Oui, Moïse mange ici.", "Oui, aucun mange ici.", [], NAMES, lx)["credible"],
                            [])

    def test_minor_heard_cardinal_without_a_script_number(self):
        self.assertIn("defect:asr_number", self.codes("Je dis bonjour ici.", "Je dix bonjour ici."))
        self.assertIn("defect:asr_number", self.codes("Si tu veux ici.", "Six tu veux ici."))
        # the number rule's own short form for a SCRIPT number still passes
        self.assertEqual(self.codes("Oui, dix perles !", "Oui, dit perle !"), [])

    def test_minor_list_entries(self):
        self.assertTrue(asrdiv.homophone(["sent"], ["sens"], dict(self.LX, sent="sˈɑ̃", sens="sˈɑ̃s")))
        flat = {w for p in asrdiv.DISTINCT_LEMMAS for w in p}
        self.assertFalse({"ence", "cess"} & flat)


class Helpers(unittest.TestCase):
    def test_phones(self):
        self.assertEqual(asrdiv.phones("(en)tˈasks(fr)"), ["t", "a", "s", "k", "s"])
        self.assertEqual(asrdiv.phones("ʃosˈɛt"), ["ʃ", "o", "s", "ɛ", "t"])
        self.assertEqual(asrdiv.phones("ɡˈɑ̃"), ["ɡ", "ɑ̃"])
        self.assertEqual(asrdiv.norm_phones(asrdiv.phones("bˈaːj")), asrdiv.norm_phones(asrdiv.phones("bˈaj")))

    def test_same_lemma_is_narrow(self):
        self.assertTrue(asrdiv.same_lemma("essaie", "essaye", LEX))
        self.assertTrue(asrdiv.same_lemma("savonnées", "savonnés", LEX))
        self.assertFalse(asrdiv.same_lemma("chaussettes", "chaussées", LEX))
        self.assertFalse(asrdiv.same_lemma("il", "elle", LEX))
        self.assertFalse(asrdiv.same_lemma("dans", "gants", LEX))
        self.assertFalse(asrdiv.same_lemma("compte", "contre", LEX))

    def test_policy_version(self):
        self.assertTrue(AA.POLICY_VERSION.startswith("teka-audio-acceptance/2.6."))
        self.assertFalse(AA.ASR_DEFECTS & AA.UNCORROBORATED_RESOLVABLE)


if __name__ == "__main__":
    unittest.main()
