"""Phase 08.3 pure tests: risk classifier + acceptance statistics (known values).
Run: python3 -m unittest discover -s tests -t .   (from tools/audio-qa)"""
import json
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

    def test_plus_conflicting_evidence_is_C(self):
        # MINOR-1: 08.1 aligner inserted a consonant on « plus » (LR-PLUS-*) while the verifier says PASS -> C
        f = [F("unreliable_category", subcats=["plus"]), F("phone_added", reason="(mot sensible : LR-PLUS-PAUSE)", codes=["LR-PLUS-PAUSE"])]
        pl = {"acoustic": "PASS", "owner_question": False, "liaison_context": False}
        c = risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f, plus=pl))
        self.assertEqual(c["category"], "C")
        self.assertIn("C.plus:conflicting_evidence", c["reasons"])
        f2 = [F("unreliable_category", subcats=["plus"]), F("phone_substituted", codes=["LR-PLUS-LOCUTION-VARIATION"])]
        self.assertEqual(risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f2, plus=pl))["category"], "C")
        # a phone_missing on « plus » with PASS is not a conflict of that kind (verifier measures the consonant)
        f3 = [F("unreliable_category", subcats=["plus"]), F("phone_missing", codes=["LR-PLUS-PAUSE"])]
        self.assertEqual(risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f3, plus=pl))["group"], "B-PLUS")

    def test_C_sources(self):
        self.assertEqual(risk.classify(facts(kind="regen_bound", regen={"decision": "AUTO_PASS"}))["category"], "C")
        self.assertEqual(risk.classify(facts(superseded_by_regen=True))["category"], "C")
        self.assertEqual(risk.classify(facts(superseded_by_adopted=True))["category"], "C")
        c = risk.classify(facts(kind="adopted", owner_current="accepter", qa_status=None))
        self.assertEqual(c["category"], "C")
        self.assertIn("C.adopted_owner_accepted_render", c["reasons"])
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
        # 1.1.0 (MAJOR-1): every role of a scored phonology / letter / sound activity is D
        for role in ("intro", "prompt", "help", "retry", "positive"):
            c = risk.classify(facts(objective="LAN.PHON.GS.02", role=role, qa_status="HUMAN_REVIEW_REQUIRED",
                                    findings=[F("unreliable_category", subcats=["number"])]))
            self.assertEqual(c["category"], "D", role)
            self.assertIn("D.scored_sound_id:LAN.PHON:" + role, c["reasons"])
        self.assertEqual(risk.classify(facts(objective="ART.SND.MS.01", role="retry", activity_kind="sort_by_group"))["category"], "D")
        self.assertEqual(risk.classify(facts(objective="LAN.LET.GS.03", role="help"))["category"], "D")
        # every LAN.ARTIC clip is D, whatever the activity kind (minimal-pair prompts in guided practice)
        for kind in ("guided_practice", "listen_and_choose"):
            c = risk.classify(facts(objective="LAN.ARTIC.GS.01", role="prompt", activity_kind=kind,
                                    qa_status="HUMAN_REVIEW_REQUIRED", findings=[F("phone_missing")]))
            self.assertEqual((c["category"], c["group"]), ("D", "D-FULL"))
            self.assertIn("D.articulation:prompt", c["reasons"])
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


POP = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/population/population.jsonl")


@unittest.skipUnless(POP.is_file(), "evidence population not present")
class CitedExamples(unittest.TestCase):
    """Independent review #2 examples, on the rebuilt population (classifier 1.1.0)."""
    @classmethod
    def setUpClass(cls):
        import json
        cls.p = {}
        for line in open(POP, encoding="utf-8"):
            it = json.loads(line)
            cls.p[it["key"]] = it

    def test_population_is_current_classifier(self):
        self.assertTrue(all(i["classifier"] == risk.VERSION for i in self.p.values()))

    def test_major1_examples_are_D(self):
        for k in ("MED2-OCT-V-GS-1022-1-RETRY@1", "MED2-OCT-V-GS-1022-2-HELP@1", "MED2-OCT-V-GS-1022-2-POS@1",
                  "MED2-OCT-V-GS-1022-2-RETRY@1", "MED2-OCT-V-GS-1016-1-PROMPT@1", "MED2-OCT-V-GS-1022-3-PROMPT@1",
                  "MED2-DEC-V-GS-1215-3-PROMPT@1"):
            self.assertIn(k, self.p)
            self.assertEqual(self.p[k]["category"], "D", k)

    def test_minor1_examples_are_C(self):
        for k in ("MED2-OCT-V-PS-1009-3-INTRO@1", "MED2-JAN-V-GS-0112-1-PROMPT@1"):
            self.assertEqual(self.p[k]["category"], "C", k)
            self.assertIn("C.plus:conflicting_evidence", self.p[k]["reasons"])
        self.assertEqual(self.p["MED2-P04-VOICE-GS-0910-A2-INTRO@1"]["category"], "C")   # owner-accepted, still C (conflict)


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


class Evaluator(unittest.TestCase):
    """MINOR-2: deterministic c = 0 evaluation of exactly the drawn files, with escalation."""
    def man(self, mode="definitive"):
        def rows(shas, n1):
            return [{"rank": i + 1, "stage": 1 if i < n1 else 2, "sha256": s} for i, s in enumerate(shas)]
        return {"mode": mode, "drawKind": mode, "frameSets": {"fs": {"groups": {
            "B-NUM": {"sample": rows(["n1", "n2", "n3"], 2)},
            "B-LIA-OBL": {"sample": rows(["l1", "l2"], 2)},
            "A-CLEAN": {"sample": rows(["c1"], 1)}}}}}

    frames = {"B-NUM": ["n1", "n2", "n3", "n4"], "B-LIA-OBL": ["l1", "l2", "l3"], "A-CLEAN": ["c1", "c2"]}
    reasons = {"n1": ["B.number"], "n2": ["B.number", "B.liaison_obligatory"], "n3": ["B.number"], "n4": ["B.number"],
               "l1": ["B.liaison_obligatory"], "l2": ["B.liaison_obligatory"], "l3": ["B.liaison_obligatory", "B.number"],
               "c1": ["A.auto_pass"], "c2": ["A.no_finding"]}

    def run_eval(self, dec, stage=1, mode="definitive", causes=None):
        from teka_audio_qa import sample_eval as S
        return S.evaluate(self.man(mode), "fs", stage, dec, self.reasons, self.frames, causes)

    def test_all_accepted_passes_only_drawn_files_count(self):
        dec = {"n1": "accepter", "n2": "accepter", "l1": "accepter", "l2": "accepter", "c1": "accepter",
               "n4": "refuser"}                                   # n4 not drawn: never counts
        r = self.run_eval(dec)
        self.assertEqual(r["acceptedGroups"], ["A-CLEAN", "B-LIA-OBL", "B-NUM"])
        self.assertEqual(r["escalations"], {})
        # stage 2 needs n3 too
        r2 = self.run_eval(dec, stage=2)
        self.assertNotIn("B-NUM", r2["acceptedGroups"])
        self.assertEqual(r2["groups"]["B-NUM"]["undecided"], 1)

    def test_null_and_incertain_are_defects(self):
        r = self.run_eval({"n1": "accepter", "l1": "accepter", "l2": "accepter", "c1": "accepter"})   # n2 null
        self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("NOT ACCEPTED"))
        self.assertEqual(r["groups"]["B-NUM"]["defectsCounted"], 1)
        self.assertEqual(r["escalations"], {})                    # unheard: blocks own group, escalates nothing
        r = self.run_eval({"n1": "accepter", "n2": "incertain", "l1": "accepter", "l2": "accepter", "c1": "accepter"})
        self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("FAIL"))
        self.assertIn("B-NUM", r["escalations"])

    def test_escalation_to_groups_sharing_the_cause(self):
        dec = {"n1": "refuser", "n2": "accepter", "l1": "accepter", "l2": "accepter", "c1": "accepter"}
        r = self.run_eval(dec)
        # n1's cause B.number is carried by l3 in B-LIA-OBL -> both escalate; A-CLEAN untouched
        self.assertEqual(sorted(r["escalations"]), ["B-LIA-OBL", "B-NUM"])
        self.assertNotIn("B-NUM", r["acceptedGroups"])
        # a human-narrowed cause that no other group carries escalates the own group only
        r = self.run_eval(dec, causes={"n1": ["B.sensitive_word"]})
        self.assertEqual(sorted(r["escalations"]), ["B-NUM"])

    def test_preview_never_accepts(self):
        dec = {"n1": "accepter", "n2": "accepter", "l1": "accepter", "l2": "accepter", "c1": "accepter"}
        r = self.run_eval(dec, mode="preview")
        self.assertEqual(r["acceptedGroups"], [])
        self.assertTrue(all(v["status"].startswith("WOULD PASS") for v in r["groups"].values()))

    def test_latest_decision_wins(self):
        from teka_audio_qa import sample_eval as S
        ex = [{"files": [{"sha256": "x", "decision": "accepter", "updatedAt": "2026-12-10T10:00:00Z"}]},
              {"files": [{"sha256": "x", "decision": "refuser", "updatedAt": "2026-12-10T11:00:00Z"},
                         {"sha256": "y", "decision": None, "updatedAt": None}]}]
        d = S.latest_decisions(ex)
        self.assertEqual(d["x"][0], "refuser")
        self.assertIsNone(d["y"][0])


class SharedBytes(unittest.TestCase):
    def test_one_category_per_sha(self):
        its = [{"key": "X-POS@1", "sha256": "s", "category": "A", "group": "A-CLEAN", "reasons": ["A.auto_pass"]},
               {"key": "Y-POS@1", "sha256": "s", "category": "D", "group": "D-FULL", "reasons": ["D.articulation:positive"]},
               {"key": "Z@1", "sha256": "t", "category": "B", "group": "B-NUM", "reasons": ["B.number"]}]
        self.assertEqual(risk.unify_shared_bytes(its), 1)
        self.assertEqual((its[0]["category"], its[0]["group"]), ("D", "D-FULL"))
        self.assertEqual(its[0]["reasons"][0], "D.same_bytes_as:Y-POS@1")
        self.assertEqual(its[2]["category"], "B")

    def test_population_has_no_sha_in_two_categories(self):
        p = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/population/counts.json")
        if not p.is_file():
            self.skipTest("population absent")
        self.assertEqual(json.load(open(p))["sha256InSeveralCategories"], 0)
