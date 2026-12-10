"""Phase 08.3 pure tests: risk classifier + acceptance statistics (known values).
Run: python3 -m unittest discover -s tests -t .   (from tools/audio-qa)"""
import sys
import unittest
from fractions import Fraction
from math import comb
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import acceptance as A, risk  # noqa: E402


def facts(**kw):
    f = {"kind": "current", "superseded_by_regen": False, "regen_failed_all": False, "registry_category": "instruction",
         "registry_flags": [], "sound_sensitive": False, "objective": "MAT.CARD.GS.01", "activity_kind": "listen_and_choose",
         "role": "intro", "qa_status": "AUTO_PASS", "findings": [], "plus": None, "owner_current": None, "regen": None}
    f.update(kw)
    return f


def F(cat, sev="review", reason="", subcats=(), codes=()):
    return {"category": cat, "severity": sev, "reason": reason, "subcats": list(subcats), "codes": list(codes)}


class Classifier(unittest.TestCase):
    def test_clean_is_A(self):
        c = risk.classify(facts())
        self.assertEqual((c["category"], c["group"]), ("A", "A-CLEAN"))
        self.assertIn("A.auto_pass", c["reasons"])

    def test_recogniser_and_signal(self):
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=[F("phone_missing"), F("rate")]))
        self.assertEqual((c["category"], c["group"]), ("A", "A-RECOG"))
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=[F("pause_missing")]))
        self.assertEqual(c["group"], "A-SIGNAL")

    def test_number_liaison_name(self):
        f = [F("unreliable_category", subcats=["number", "liaison_obligatory"])]
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f))
        self.assertEqual((c["category"], c["group"]), ("B", "B-NUM"))
        self.assertIn("B.liaison_obligatory", c["reasons"])
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED",
                                findings=[F("human_form", "human", "forme à valider", codes=["LR-PROPER-NAME"])]))
        self.assertEqual((c["category"], c["group"]), ("B", "B-NAME"))
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=[F("phone_missing", codes=["LR-NUM-SIX-DIX"])]))
        self.assertEqual(c["group"], "B-NUM")

    def test_name_phone_gap_is_C(self):
        f = [F("human_form", "human", "forme à valider", codes=["LR-PROPER-NAME"]),
             F("human_form", "human", "écart phonémique sur une forme à valider à l'écoute")]
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f))
        self.assertEqual(c["category"], "C")
        self.assertIn("B.name", c["reasons"])            # lower-category reasons are kept

    def test_plus(self):
        f = [F("unreliable_category", subcats=["plus"])]
        ok = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f,
                                 plus={"acoustic": "PASS", "owner_question": False, "liaison_context": False}))
        self.assertEqual(ok["group"], "B-PLUS")
        for pl in ({"acoustic": "FAIL", "owner_question": False, "liaison_context": False},
                   {"acoustic": "UNCERTAIN", "owner_question": False, "liaison_context": False},
                   {"acoustic": "PASS", "owner_question": False, "liaison_context": True},
                   {"acoustic": "PASS", "owner_question": True, "liaison_context": False}):
            self.assertEqual(risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f, plus=pl))["category"], "C")
        # « plus » routed but never verified: never B
        self.assertEqual(risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f))["category"], "C")

    def test_C_sources(self):
        self.assertEqual(risk.classify(facts(kind="regen_bound", regen={"decision": "AUTO_PASS"}))["category"], "C")
        self.assertEqual(risk.classify(facts(superseded_by_regen=True))["category"], "C")
        self.assertEqual(risk.classify(facts(owner_current="refuser"))["category"], "C")
        self.assertEqual(risk.classify(facts(owner_current="a_regenerer"))["category"], "C")
        self.assertEqual(risk.classify(facts(qa_status="AUTO_FAIL"))["category"], "C")
        self.assertEqual(risk.classify(facts(findings=[F("phones_many", "critical")]))["category"], "C")
        c = risk.classify(facts(owner_current="accepter"))
        self.assertEqual(c["category"], "A")
        self.assertIn("info.owner:accepter", c["reasons"])

    def test_D_sources_and_precedence(self):
        self.assertEqual(risk.classify(facts(registry_category="letter_name"))["category"], "D")
        self.assertEqual(risk.classify(facts(registry_flags=["needs_sound_asset"]))["category"], "D")
        self.assertEqual(risk.classify(facts(sound_sensitive=True))["category"], "D")
        self.assertEqual(risk.classify(facts(findings=[F("imitation", "human")]))["category"], "D")
        self.assertEqual(risk.classify(facts(findings=[F("human_form", "human", codes=["LR-ONOMATOPOEIA"])]))["category"], "D")
        self.assertEqual(risk.classify(facts(findings=[F("unreliable_category", subcats=["letter_name"])]))["category"], "D")
        self.assertEqual(risk.classify(facts(objective="LAN.PHON.GS.02", role="prompt"))["category"], "D")
        self.assertEqual(risk.classify(facts(objective="LAN.PHON.GS.02", role="positive"))["category"], "A")
        self.assertEqual(risk.classify(facts(objective="LAN.PHON.GS.02", activity_kind="guided_practice", role="prompt"))["category"], "A")
        c = risk.classify(facts(kind="regen_bound", registry_category="syllable", regen={"decision": "FOCUSED_REVIEW"}))
        self.assertEqual(c["category"], "D")                 # D wins over C, C reason kept
        self.assertIn("C.regenerated", c["reasons"])

    def test_exactly_one_category_and_deterministic(self):
        f = facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=[F("liaison"), F("click")])
        a, b = risk.classify(f), risk.classify(dict(f))
        self.assertEqual(a, b)
        self.assertIn(a["category"], risk.CATEGORY_ORDER)
        self.assertEqual(a["group"], "B-LIA-MIS")


class Stats(unittest.TestCase):
    def test_zero_failure_known_values(self):
        self.assertEqual(A.zero_failure_n(0.05, 0.05), 59)    # classic « rule of 59 »
        self.assertEqual(A.zero_failure_n(0.03, 0.05), 99)
        self.assertEqual(A.zero_failure_n(0.01, 0.05), 299)
        self.assertEqual(A.zero_failure_n(0.05, 0.01), 90)
        self.assertEqual(A.zero_failure_n(0.10, 0.05), 29)

    def test_binomial_c_plans(self):
        self.assertEqual(A.binomial_n(0.05, 0.05, c=0), 59)
        self.assertEqual(A.binomial_n(0.05, 0.05, c=1), 93)    # P(X<=1|93,.05)=0.0487; n=92 gives 0.0505
        self.assertEqual(A.binomial_n(0.05, 0.05, c=2), 124)
        p = Fraction(1, 20)
        self.assertLessEqual(A.binom_cdf(1, 93, p), Fraction(1, 20))
        self.assertGreater(A.binom_cdf(1, 92, p), Fraction(1, 20))

    def test_hypergeometric(self):
        # direct product formula for P(X=0) = C(N-D, n) / C(N, n)
        N, D = 100, 6
        n = A.hypergeometric_n(N, 0.05, 0.05)
        self.assertEqual(A.defects_exceeding(N, 0.05), 6)
        self.assertLessEqual(Fraction(comb(N - D, n), comb(N, n)), Fraction(1, 20))
        self.assertGreater(Fraction(comb(N - D, n - 1), comb(N, n - 1)), Fraction(1, 20))
        self.assertEqual(n, 39)
        # finite-population plans are never larger than the binomial plan, and converge to it for large N
        self.assertLessEqual(A.hypergeometric_n(500, 0.05, 0.05), 59)
        self.assertIn(A.hypergeometric_n(200000, 0.05, 0.05), (58, 59))
        # tiny groups: census
        self.assertEqual(A.hypergeometric_n(10, 0.05, 0.05), 10)
        self.assertEqual(A.hypergeometric_n(1, 0.05, 0.05), 1)
        # cdf sums to one
        self.assertEqual(A.hyper_cdf(10, 50, 10, 20), 1)

    def test_clopper_pearson(self):
        self.assertAlmostEqual(A.clopper_pearson_upper(0, 59, 0.05), 1 - 0.05 ** (1 / 59), places=12)
        self.assertAlmostEqual(A.clopper_pearson_upper(0, 10, 0.05), 0.258866, places=5)
        # two-sided 95 % CI for 2/20 is [0.01235, 0.31698]: its upper end is the one-sided 97.5 % bound
        self.assertAlmostEqual(A.clopper_pearson_upper(2, 20, 0.025), 0.316984, places=5)
        # 1/100, one-sided 95 %: 0.04656
        self.assertAlmostEqual(A.clopper_pearson_upper(1, 100, 0.05), 0.046559, places=5)

    def test_hypergeometric_upper(self):
        # with 0 defects in 39 of 100: D <= 5 at 95 % (consistent with the plan above)
        d, rate = A.hypergeometric_upper(0, 39, 100, 0.05)
        self.assertEqual(d, 5)
        self.assertAlmostEqual(rate, 0.05)
        # census: no uncertainty
        self.assertEqual(A.hypergeometric_upper(0, 30, 30, 0.05)[0], 0)

    def test_multiplicity(self):
        self.assertAlmostEqual(A.sidak_alpha(0.05, 10), 0.0051162, places=7)
        self.assertAlmostEqual(A.bonferroni_alpha(0.05, 10), 0.005)
        self.assertAlmostEqual(A.family_risk_sidak(0.05, 10), 0.4012631, places=7)
        self.assertAlmostEqual(A.family_risk_sidak(A.sidak_alpha(0.05, 7), 7), 0.05, places=12)

    def test_allocate(self):
        al = A.allocate({"a": 50, "b": 30, "c": 20}, 10)
        self.assertEqual(al, {"a": 5, "b": 3, "c": 2})
        al = A.allocate({"a": 1, "b": 1, "c": 98}, 3)
        self.assertEqual(sum(al.values()), 3)
        self.assertEqual(A.allocate({"a": 2, "b": 3}, 9), {"a": 2, "b": 3})


if __name__ == "__main__":
    unittest.main()
