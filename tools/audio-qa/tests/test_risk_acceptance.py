"""Phase 08.3 pure tests: risk classifier + acceptance statistics (known values).
Run: python3 -m unittest discover -s tests -t .   (from tools/audio-qa)"""
import hashlib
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
        self.assertEqual(ok["group"], "C-FULL")                # 1.3.0: known « plus » cause -> full listening
        self.assertIn("C.plus:known_cause", ok["reasons"])
        self.assertIn("B.plus_pass", ok["reasons"])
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
        self.assertEqual(risk.classify(facts(qa_status="HUMAN_REVIEW_REQUIRED", findings=f3, plus=pl))["group"], "C-FULL")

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
    """Evaluator v2 (review #2 MINOR-2; review #3 MAJOR-A, MAJOR-B, MINOR-B). Synthetic data only; the reviewer's
    adversarial scenarios T0b, T4, T8, T9, T10, T12 are reproduced by name."""
    frames = {"sept-jan": {"B-NUM": ["n1", "n2", "n3", "n4"], "B-LIA-OBL": ["l1", "l2", "l3"], "A-CLEAN": ["c1", "c2"]},
              "pilot": {"B-NUM": ["n4", "n1"]}}
    reasons = {"n1": ["B.number"], "n2": ["B.number", "B.liaison_obligatory"], "n3": ["B.number"], "n4": ["B.number"],
               "l1": ["B.liaison_obligatory"], "l2": ["B.liaison_obligatory"], "l3": ["B.liaison_obligatory", "B.number"],
               "c1": ["A.auto_pass"], "c2": ["A.no_finding"], "d1": ["D.articulation:retry", "B.liaison_obligatory"]}
    plans = {"sept-jan": {"groups": {"B-NUM": {"n1": 2, "n2": 3}, "B-LIA-OBL": {"n1": 2, "n2": 2}, "A-CLEAN": {"n1": 1, "n2": 1}}},
             "pilot": {"groups": {"B-NUM": {"n1": 1, "n2": 1}}}}
    FSHA = "f" * 64

    def manifest(self, mode="definitive", phrase="phrase du proprietaire"):
        from teka_audio_qa import sample_eval as S
        if mode == "preview":
            phrase = S.PREVIEW_PHRASE
        seed = S.seed_of(self.FSHA, phrase)
        fr = {"frameSets": {fs: {"groups": g} for fs, g in self.frames.items()}}
        drawn = S.redraw(fr, self.plans, seed)
        m = {"mode": mode, "drawKind": "DEFINITIVE" if mode == "definitive" else "PREVIEW — NOT THE SAMPLE",
             "phrase": phrase, "seed": seed, "framesSha256": self.FSHA, "frameSets": {}}
        for fs, gs in drawn.items():
            m["frameSets"][fs] = {"groups": {g: {"n1": self.plans[fs]["groups"][g]["n1"], "n2": self.plans[fs]["groups"][g]["n2"],
                                                 "sample": [{"rank": r, "stage": st, "sha256": sh} for r, st, sh in rows]}
                                             for g, rows in gs.items()}}
        return m, fr

    def drawn(self, m, fs="sept-jan", g="B-NUM", stage=1):
        return [r["sha256"] for r in m["frameSets"][fs]["groups"][g]["sample"] if r["stage"] <= stage]

    def export(self, rows, listener="Owner", role="owner", stamp=True):
        if stamp:
            rows = [dict(r, decidedBy={"listener": listener, "role": role}, stampedAtDecision=True) if r.get("decision") is not None and "decidedBy" not in r else r
                    for r in rows]
        return {"schema": "teka-v2-listening-083-decisions/1", "listener": listener, "role": role, "files": rows}

    def row(self, sha, d, t="2026-12-01T10:00:00Z", plays=1):
        r = {"sha256": sha, "updatedAt": "2026-12-01T10:00:00Z", "decision": d, "plays": plays, "passagePlays": 0}
        if t is not None:
            r["updatedAt"] = t
        return r

    def all_drawn_accepted(self, m, stage=1):
        return [self.row(s, "accepter") for fs in ("sept-jan", "pilot") for g in m["frameSets"][fs]["groups"]
                for s in self.drawn(m, fs, g, stage)]

    def ev(self, m, exports, stage=1, adj=None, fs="sept-jan", require_q=False, ledger=None, owner_may=False,
           reviewers=("R",)):
        from teka_audio_qa import sample_eval as S
        recs = []
        for i, e in enumerate(exports):
            recs += S.records_from_export(e, "x%d" % i)
        if ledger:
            recs += S.records_from_ledger(ledger)
        heard = {r["sha256"] for r in recs}
        ok = S.adjudications_merge(adj if isinstance(adj, list) else [adj], heard, {"R2", "Owner"},
                                   S.DEFAULT_QUALIFIED_ROLES, owner_may)[0] if adj else {}
        st = S.file_status(recs, ok, S.DEFAULT_QUALIFIED_ROLES, require_q, set(reviewers))
        return S.evaluate(m, fs, stage, st, self.reasons, self.frames[fs])

    def test_baseline_all_drawn_accepted_passes(self):
        m, _ = self.manifest()
        r = self.ev(m, [self.export(self.all_drawn_accepted(m))])
        self.assertEqual(r["acceptedGroups"], ["A-CLEAN", "B-LIA-OBL", "B-NUM"])
        self.assertEqual(r["escalations"], {})

    def test_T0b_relabelled_preview_is_refused(self):
        from teka_audio_qa import sample_eval as S
        m, fr = self.manifest("preview")
        self.assertEqual(S.verify_manifest(m, fr, self.FSHA, self.plans), [])
        r = self.ev(m, [self.export(self.all_drawn_accepted(m))])
        self.assertEqual(r["acceptedGroups"], [])                     # preview never accepts
        m["mode"] = "definitive"                                       # T0b: relabel the preview as definitive
        bad = S.verify_manifest(m, fr, self.FSHA, self.plans)
        self.assertTrue(any("preview phrase" in b for b in bad), bad)
        m["drawKind"] = "DEFINITIVE"
        self.assertTrue(S.verify_manifest(m, fr, self.FSHA, self.plans))

    def test_T10_tampered_row_is_refused(self):
        from teka_audio_qa import sample_eval as S
        m, fr = self.manifest()
        self.assertEqual(S.verify_manifest(m, fr, self.FSHA, self.plans), [])
        undrawn = [s for s in self.frames["sept-jan"]["B-NUM"] if s not in self.drawn(m, stage=2)][0]
        m["frameSets"]["sept-jan"]["groups"]["B-NUM"]["sample"][0]["sha256"] = undrawn
        self.assertTrue(any("drawn rows differ" in b for b in S.verify_manifest(m, fr, self.FSHA, self.plans)))
        m2, _ = self.manifest()
        m2["frameSets"]["sept-jan"]["groups"]["B-NUM"]["n1"] = 1
        self.assertTrue(any("n1/n2" in b for b in S.verify_manifest(m2, fr, self.FSHA, self.plans)))

    def test_T4_reviewer_refusal_not_overridden_by_later_owner_accept(self):
        m, _ = self.manifest()
        x = self.drawn(m)[0]
        exs = [self.export([self.row(x, "refuser", "2026-12-01T09:00:00Z")], "Relecteur", "francophone"),
               self.export(self.all_drawn_accepted(m))]
        r = self.ev(m, exs)
        self.assertNotIn("B-NUM", r["acceptedGroups"])
        self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("FAIL"))
        # only an explicit adjudication by a qualified reviewer lifts it; an owner « adjudication » is ignored
        r = self.ev(m, exs, adj={"adjudications": [{"sha256": x, "decision": "accepter", "reviewer": "Owner", "role": "owner"}]})
        self.assertNotIn("B-NUM", r["acceptedGroups"])
        r = self.ev(m, exs, adj={"adjudications": [{"sha256": x, "decision": "accepter", "reviewer": "R2", "role": "francophone",
                                                    "reason": "second listening"}]})
        self.assertIn("B-NUM", r["acceptedGroups"])

    def test_T8_tie_goes_to_defect_in_either_order(self):
        m, _ = self.manifest()
        x = self.drawn(m)[0]
        a = self.export([self.row(x, "refuser")], "A", "owner")
        b = self.export(self.all_drawn_accepted(m), "B", "owner")
        for order in ([a, b], [b, a]):
            self.assertNotIn("B-NUM", self.ev(m, order)["acceptedGroups"])

    def test_T9_refusal_without_updatedAt_counts(self):
        m, _ = self.manifest()
        x = self.drawn(m)[0]
        r = self.ev(m, [self.export(self.all_drawn_accepted(m)), self.export([self.row(x, "refuser", None)])])
        self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("FAIL"))

    def test_T12_defect_on_undrawn_frame_file_blocks_group(self):
        m, _ = self.manifest()
        undrawn = [s for s in self.frames["sept-jan"]["B-NUM"] if s not in self.drawn(m, stage=2)]
        self.assertTrue(undrawn)
        x = undrawn[0]                                       # e.g. drawn in the pilot set, heard there, refused
        r = self.ev(m, [self.export(self.all_drawn_accepted(m) + [self.row(x, "refuser")])])
        self.assertNotIn("B-NUM", r["acceptedGroups"])
        self.assertEqual(r["groups"]["B-NUM"]["defectsHeardElsewhereInFrame"], [x])
        self.assertIn("B-NUM", r["escalations"])
        self.assertIn("B-LIA-OBL", r["escalations"])          # l3 carries B.number

    def test_defect_from_CD_listening_or_ledger_escalates_by_cause(self):
        m, _ = self.manifest()
        r = self.ev(m, [self.export(self.all_drawn_accepted(m) + [self.row("d1", "a_regenerer")])])
        self.assertEqual(sorted(r["escalations"]), ["B-LIA-OBL", "B-NUM"])   # d1 is D, carries B.liaison_obligatory
        self.assertEqual(r["acceptedGroups"], ["A-CLEAN"])
        led = {"decisions": [{"sha256": "c2", "decision": "refuser", "import": "later"}]}
        r = self.ev(m, [self.export(self.all_drawn_accepted(m))], ledger=led)
        self.assertNotIn("A-CLEAN", r["acceptedGroups"])

    def test_L2_and_R5_2_ledger_rule_matches_freeze_time_records(self):
        from teka_audio_qa import sample_eval as S
        frz = {"decisions": [{"sha256": "k", "decision": "refuser", "import": "08-2026-12-10"},
                             {"sha256": "n4", "decision": "refuser", "import": "08-2026-12-10"}]}
        now = {"decisions": frz["decisions"] + [
            {"sha256": "k", "decision": "refuser", "import": "post-freeze"},       # L2: same sha + decision, new import
            {"sha256": "k", "decision": "refuser", "import": "08-2026-12-10"},     # R5-2: appended under a freeze-time id
            {"sha256": "k2", "decision": "refuser", "import": "08-2026-12-10", "comment": "new"}]}
        kept, dropped = S.ledger_split(S.records_from_ledger(now), S.records_from_ledger(frz), {"n4"})
        self.assertEqual([(r["sha256"], r["source"]) for r in dropped], [("k", "ledger:08-2026-12-10")])
        self.assertEqual(sorted((r["sha256"], r["source"]) for r in kept),
                         [("k", "ledger:08-2026-12-10"), ("k", "ledger:post-freeze"), ("k2", "ledger:08-2026-12-10"),
                          ("n4", "ledger:08-2026-12-10")])

    def test_R5_2_appended_refuser_under_freeze_import_id_escalates(self):
        from teka_audio_qa import sample_eval as S
        m, _ = self.manifest()
        x = self.drawn(m)[0]
        frz = {"decisions": [{"sha256": "k", "decision": "refuser", "import": "08-2026-12-10"}]}
        now = {"decisions": frz["decisions"] + [{"sha256": x, "decision": "refuser", "import": "08-2026-12-10"}]}
        kept, dropped = S.ledger_split(S.records_from_ledger(now), S.records_from_ledger(frz), set())
        recs = S.records_from_export(self.export(self.all_drawn_accepted(m)), "e") + kept
        r = S.evaluate(m, "sept-jan", 1, S.file_status(recs), self.reasons, self.frames["sept-jan"])
        self.assertNotIn("B-NUM", r["acceptedGroups"])
        self.assertIn("B-NUM", r["escalations"])

    def test_N1c_N1e_N2b_N2c_adjudication_binding(self):
        from teka_audio_qa import sample_eval as S
        m, _ = self.manifest()
        x = self.drawn(m)[0]
        exs = [self.export([self.row(x, "refuser")], "Relecteur", "francophone"), self.export(self.all_drawn_accepted(m))]
        # N1c: self-declared francophone, not the named qualified reviewer -> ignored
        r = self.ev(m, exs, adj={"adjudications": [{"sha256": x, "decision": "accepter", "reviewer": "Quelqu'un", "role": "francophone"}]})
        self.assertNotIn("B-NUM", r["acceptedGroups"])
        # N1e: owner adjudicates own refusal away: refused unless --owner-may-adjudicate
        oa = {"adjudications": [{"sha256": x, "decision": "accepter", "reviewer": "Owner", "role": "owner"}]}
        self.assertNotIn("B-NUM", self.ev(m, exs, adj=oa)["acceptedGroups"])
        self.assertIn("B-NUM", self.ev(m, exs, adj=oa, owner_may=True)["acceptedGroups"])
        # N2b: adjudication on a drawn file nobody listened to -> ignored, file stays undecided
        y = self.drawn(m)[1]
        rows = [r for r in self.all_drawn_accepted(m) if r["sha256"] != y]
        r = self.ev(m, [self.export(rows)], adj={"adjudications": [{"sha256": y, "decision": "accepter", "reviewer": "R2", "role": "francophone"}]})
        self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("NOT ACCEPTED"))
        heard = {"z"}
        ok, rej = S.adjudications_merge([{"adjudications": [{"sha256": y, "decision": "accepter", "reviewer": "R2", "role": "francophone"}]}],
                                        heard, {"R2"})
        self.assertEqual(ok, {}); self.assertIn("no listening record", rej[0]["rejectedBecause"])
        # N2c: two files, refuser then accepter, by the named reviewer -> conflict -> defect
        two = [{"adjudications": [{"sha256": x, "decision": "refuser", "reviewer": "R2", "role": "francophone"}]},
               {"adjudications": [{"sha256": x, "decision": "accepter", "reviewer": "R2", "role": "francophone"}]}]
        for order in (two, list(reversed(two))):
            r = self.ev(m, exs, adj=order)
            self.assertNotIn("B-NUM", r["acceptedGroups"])

    def test_N3c_stamped_attribution_and_imported_claims(self):
        m, _ = self.manifest()
        rows = [dict(r, decidedBy={"listener": "Owner", "role": "owner"}, stampedAtDecision=True) for r in self.all_drawn_accepted(m)]
        # N3c: page renamed to a francophone at export time; the decisions were stamped owner when made
        r = self.ev(m, [self.export(rows, "Rev B", "francophone")], require_q=True)
        self.assertEqual(r["acceptedGroups"], [])
        # N3b: accepts only as importedDecisions claiming francophone never qualify
        imp = [{"sha256": x["sha256"], "decision": None,
                "importedDecisions": [{"listener": "X", "role": "francophone", "decision": "accepter", "source": "s"}]}
               for x in self.all_drawn_accepted(m)]
        self.assertEqual(self.ev(m, [self.export(imp, "Owner", "owner", stamp=False)], require_q=True)["acceptedGroups"], [])

    def test_null_incertain_unknown_and_qualified_accept(self):
        m, _ = self.manifest()
        d = self.drawn(m)
        base = [x for x in self.all_drawn_accepted(m) if x["sha256"] != d[0]]
        r = self.ev(m, [self.export(base + [self.row(d[0], None)])])
        self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("NOT ACCEPTED"))
        self.assertNotIn("B-NUM", r["escalations"])               # undecided: blocks, does not escalate
        for dec in ("incertain", "Accepter", "a_corriger"):
            r = self.ev(m, [self.export(base + [self.row(d[0], dec)])])
            self.assertTrue(r["groups"]["B-NUM"]["status"].startswith("FAIL"), dec)
        r = self.ev(m, [self.export(self.all_drawn_accepted(m))], require_q=True)
        self.assertEqual(r["acceptedGroups"], [])                  # owner-only acceptances, qualified role required
        r = self.ev(m, [self.export(self.all_drawn_accepted(m), "R", "francophone")], require_q=True)
        self.assertEqual(len(r["acceptedGroups"]), 3)

    def test_R5_3_qualified_accept_needs_named_reviewer(self):
        # review #5 MINOR-R5-3: a stamped francophone acceptance by someone not named --qualified-reviewer never qualifies
        m, _ = self.manifest()
        ex = [self.export(self.all_drawn_accepted(m), "Quelqu'un", "francophone")]
        self.assertEqual(self.ev(m, ex, require_q=True, reviewers=("R",))["acceptedGroups"], [])
        self.assertEqual(self.ev(m, ex, require_q=True, reviewers=())["acceptedGroups"], [])
        self.assertEqual(len(self.ev(m, ex, require_q=True, reviewers=("Quelqu'un",))["acceptedGroups"]), 3)

    def test_N2_unstamped_import_never_qualifies(self):
        from teka_audio_qa import sample_eval as S
        m, _ = self.manifest()
        rows = [dict(r, decidedBy={"listener": "R", "role": "francophone"}, stampedAtDecision=False) for r in self.all_drawn_accepted(m)]
        e = self.export(rows, "R", "francophone", stamp=False)
        self.assertFalse(any(r["stamped"] for r in S.records_from_export(e, "x")))
        self.assertEqual(self.ev(m, [e], require_q=True)["acceptedGroups"], [])
        # review #7 m1: decidedBy present but stampedAtDecision MISSING (pre-revision-5 export) -> unstamped too
        rows = [dict(r, decidedBy={"listener": "R", "role": "francophone"}) for r in self.all_drawn_accepted(m)]
        e = self.export(rows, "R", "francophone", stamp=False)
        self.assertFalse(any(r["stamped"] for r in S.records_from_export(e, "x")))
        self.assertEqual(self.ev(m, [e], require_q=True)["acceptedGroups"], [])

    def test_imported_decisions_keep_their_listener(self):
        from teka_audio_qa import sample_eval as S
        e = self.export([{"sha256": "n1", "decision": None,
                          "importedDecisions": [{"listener": "A", "role": "owner", "decision": "refuser", "source": "s"}]}],
                        "B", "francophone")
        recs = S.records_from_export(e, "x")
        self.assertEqual([(r["listener"], r["role"], r["decision"]) for r in recs], [("A", "owner", "refuser")])

    def test_order_independence(self):
        from teka_audio_qa import sample_eval as S
        recs = [{"sha256": "s", "decision": d, "listener": l, "role": "owner", "source": l, "at": t, "played": True}
                for d, l, t in (("accepter", "a", "2"), ("refuser", "b", "1"), ("accepter", "c", None))]
        self.assertEqual(S.file_status(recs)["s"]["status"], S.file_status(list(reversed(recs)))["s"]["status"])
        self.assertEqual(S.file_status(recs)["s"]["status"], "defect")


class UnplayedDecisions(unittest.TestCase):
    """Review #8 BLOCKER-1 / NOTE-7: an acceptance without recorded playback is never listening evidence."""

    def test_unplayed_accept_is_undecided(self):
        from teka_audio_qa import sample_eval as S
        e = {"schema": "teka-v2-listening-083-decisions/1", "listener": "O", "role": "owner",
             "files": [{"sha256": "a", "updatedAt": "2026-12-01T10:00:00Z", "decision": "accepter", "plays": 0, "passagePlays": 0},
                       {"sha256": "b", "updatedAt": "2026-12-01T10:00:00Z", "decision": "accepter", "plays": 0, "passagePlays": 1},
                       {"sha256": "c", "updatedAt": "2026-12-01T10:00:00Z", "decision": "refuser", "plays": 0, "passagePlays": 0}]}
        st = S.file_status(S.records_from_export(e, "x"))
        self.assertEqual(st["a"]["status"], "undecided")
        self.assertIn("unplayed_decision", st["a"]["why"])
        self.assertEqual(st["b"]["status"], "accepted")
        self.assertEqual(st["c"]["status"], "defect")        # a refusal counts with or without playback

    def test_missing_evidence_fields_fail_closed(self):
        from teka_audio_qa import sample_eval as S
        self.assertFalse(S.playback({"decision": "accepter"})[0])
        self.assertEqual(S.file_status(S.records_from_ledger({"decisions": [{"sha256": "l", "decision": "accepter", "import": "i"}]}))["l"]["status"], "undecided")
        self.assertEqual(S.file_status(S.records_from_ledger({"decisions": [{"sha256": "l", "updatedAt": "2026-12-01T10:00:00Z", "decision": "accepter", "import": "i", "plays": 2}]}))["l"]["status"], "accepted")

    def test_09a_coverage_evidence(self):
        from teka_audio_qa import sample_eval as S
        ok = {"coverage": 0.97, "plays": 1, "updatedAt": "2026-12-01T10:00:05Z", "firstPlayAt": "2026-12-01T10:00:00Z",
              "lastFullPlayEndedAt": "2026-12-01T10:00:03Z", "lastFullPlayCoverage": 0.98}
        self.assertTrue(S.playback(ok)[0])
        # review #9 MAJOR-1/-2: coverage alone, or listenedToEnd alone, is no longer enough
        self.assertFalse(S.playback({"coverage": 0.97, "plays": 0})[0])                   # coverage without plays
        self.assertFalse(S.playback({"coverage": 0.2, "listenedToEnd": True, "plays": 1})[0])  # no full play bound
        self.assertFalse(S.playback(dict(ok, lastFullPlayCoverage=0.5))[0])
        self.assertEqual(S.playback(dict(ok, burstFlag=True))[1]["why"], "burst_flag")
        self.assertIn("full_play_after_decision", S.playback(dict(ok, lastFullPlayEndedAt="2026-12-01T10:00:09Z"))[1]["why"])
        self.assertIn("decision_before_first_play", S.playback(dict(ok, firstPlayAt="2026-12-01T10:00:09Z"))[1]["why"])
        self.assertIn("future_timestamp", S.playback(dict(ok, updatedAt="2099-01-01T00:00:00Z"))[1]["why"])
        self.assertIn("after_export", S.playback(ok, "2026-11-30T00:00:00Z")[1]["why"])
        self.assertIn("roleSlot_conflicts", S.playback(dict(ok, roleSlot="owner", decidedBy={"role": "francophone"}))[1]["why"])
        self.assertIn("listenedS_inconsistent", S.playback(dict(ok, duration=10, listenedS=2))[1]["why"])
        self.assertFalse(S.playback(dict(ok, updatedAt="2099-01-01T00:00:00Z", plays=5, passagePlays=5))[0])  # legacy too

    def test_adjudication_needs_listening_by_the_same_role(self):
        """Review #12 NOTE-B: a qualified reviewer's adjudication is not admitted on the owner's listening alone."""
        from teka_audio_qa import sample_eval as S
        adj = [{"adjudications": [{"sha256": "x", "decision": "accepter", "reviewer": "R2", "role": "francophone"}]}]
        ok, rej = S.adjudications_merge(adj, {"owner": {"x"}}, {"R2"})
        self.assertEqual(ok, {})
        self.assertIn("by role 'francophone'", rej[0]["rejectedBecause"])
        ok, rej = S.adjudications_merge(adj, {"owner": {"x"}, "francophone": {"x"}}, {"R2"})
        self.assertEqual(ok, {"x": "accepter"})

    def test_one_shared_played_definition(self):
        """Review #9 MINOR-5: every consumer delegates to tools/audio-prep/teka_audio/playback.py."""
        import importlib.util
        from pathlib import Path
        from teka_audio_qa import sample_eval as S
        root = Path(__file__).resolve().parents[3]
        shared = str(root / "tools/audio-prep/teka_audio/playback.py")
        self.assertEqual(S.PB.__file__, shared)
        for rel in ("scripts/v2/release-candidate/reconcile_candidate.py", "scripts/v2/release-candidate/build_audio_status.py"):
            spec = importlib.util.spec_from_file_location("c_" + Path(rel).stem, root / rel)
            m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(m)
            self.assertEqual(m.PB.__file__, shared, rel)
        for txt in ("tools/audio-prep/teka_audio/namerefs.py", "tools/audio-qa/scripts/pilot_manifest_09a.py"):
            self.assertIn("playback", (root / txt).read_text(encoding="utf-8"), txt)

    def test_imported_decisions_need_evidence(self):
        from teka_audio_qa import sample_eval as S
        e = {"schema": "teka-v2-listening-083-decisions/1", "listener": "O", "role": "owner",
             "files": [{"sha256": "a", "decision": None, "importedDecisions": [{"listener": "X", "role": "owner", "decision": "accepter"}]}]}
        self.assertEqual(S.file_status(S.records_from_export(e, "x"))["a"]["status"], "undecided")

    def test_real_083_export_1861_unplayed_never_count(self):
        from teka_audio_qa import sample_eval as S
        p = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/owner-export/"
                 "teka-ecoute-083-ecoute-818806061acbcc83-2026-12-10T22-16-37-757Z.json")
        if not p.is_file():
            self.skipTest("owner export not on this machine")
        b = p.read_bytes()
        recs = S.records_from_export(json.loads(b), hashlib.sha256(b).hexdigest())
        acc = [r for r in recs if r["decision"] in S.ACCEPT]
        self.assertEqual(len(acc), 1883)
        self.assertEqual(sum(1 for r in acc if not r["played"]), 1861)
        st = S.file_status(recs)
        self.assertEqual(sum(1 for v in st.values() if v["status"] == "accepted"), 22)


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


class RealDrawAndCli(unittest.TestCase):
    """Review #3 scenarios on the real frozen frames / preview draw (skipped when the evidence is absent)."""
    EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/sampling-v3")
    ROOT = Path(__file__).resolve().parents[3]

    def setUp(self):
        if not (self.EV / "sample-preview.json").is_file():
            self.skipTest("preview draw absent")

    def run_cli(self, *args):
        import subprocess
        return subprocess.run([sys.executable] + list(args), capture_output=True, text=True, cwd=str(self.ROOT))

    def test_preview_manifest_recomputes_and_T0b_T10_refused(self):
        from teka_audio_qa import sample_eval as S
        man = json.loads((self.EV / "sample-preview.json").read_text())
        rec = json.loads((Path(__file__).resolve().parents[3] / man["freezeRecord"]).read_text())
        fr = json.loads(Path(rec["framesFile"]).read_text())
        self.assertEqual(S.verify_manifest(man, fr, rec["framesSha256"], rec["plans"]), [])
        t0b = json.loads(json.dumps(man)); t0b["mode"] = "definitive"; t0b["drawKind"] = "DEFINITIVE"
        self.assertTrue(S.verify_manifest(t0b, fr, rec["framesSha256"], rec["plans"]))
        t10 = json.loads(json.dumps(man))
        g = t10["frameSets"]["sept-jan"]["groups"]["B-NUM"]
        drawn = {r["sha256"] for r in g["sample"]}
        g["sample"][0]["sha256"] = [s for s in fr["frameSets"]["sept-jan"]["groups"]["B-NUM"] if s not in drawn][0]
        self.assertTrue(S.verify_manifest(t10, fr, rec["framesSha256"], rec["plans"]))

    def test_cli_refuses_tampered_manifest_and_definitive_allow_uncommitted(self):
        import tempfile
        man = json.loads((self.EV / "sample-preview.json").read_text())
        man["mode"] = "definitive"; man["drawKind"] = "DEFINITIVE"
        with tempfile.TemporaryDirectory() as d:
            mp, ep = Path(d) / "m.json", Path(d) / "e.json"
            mp.write_text(json.dumps(man)); ep.write_text(json.dumps({"schema": "teka-v2-listening-083-decisions/1", "files": []}))
            r = self.run_cli("tools/audio-qa/scripts/acceptance_evaluate.py", "--manifest", str(mp), "--export", str(ep), "--no-ledger")
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("REFUSED", r.stderr)
            r = self.run_cli("tools/audio-qa/scripts/acceptance_evaluate.py", "--manifest", str(self.EV / "sample-preview.json"),
                             "--export", str(ep), "--no-ledger")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("NOT ACCEPTED", r.stdout)
            r = self.run_cli("tools/audio-qa/scripts/acceptance_sample.py", "draw", "--record", "docs/v2-phase08.3/sampling/freeze-v3.json",
                             "--out", d, "--mode", "definitive", "--owner-phrase", "une phrase assez longue", "--allow-uncommitted")
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("--allow-uncommitted", r.stderr)
            self.assertFalse((Path(d) / "sample-definitive.json").exists())


class Registry(unittest.TestCase):
    """Review #4 R5/R6 and review #5 MINOR-R5-1, in a throw-away git repository (the project repository is not touched)."""
    ROOT = Path(__file__).resolve().parents[3]

    def load(self, name):
        import importlib.util
        sp = importlib.util.spec_from_file_location(name, self.ROOT / "tools/audio-qa/scripts" / (name + ".py"))
        mod = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(mod)
        return mod

    def setUp(self):
        import subprocess, tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name)
        for c in (["init", "-q"], ["config", "user.name", "t"], ["config", "user.email", "t@example.invalid"],
                  ["commit", "-q", "--allow-empty", "-m", "init"]):
            subprocess.run(["git", "-C", str(self.repo)] + c, check=True, capture_output=True)

    def tearDown(self):
        self.tmp.cleanup()

    def g(self, *a):
        import subprocess
        return subprocess.run(["git", "-C", str(self.repo)] + list(a), capture_output=True, text=True)

    def test_R5_1_draw_entry_committed_and_delete_redraw_refused(self):
        from teka_audio_qa import draw_registry as DR
        D = "d" * 64
        self.assertIsNone(DR.draw_blocks(self.repo, D))
        DR.commit_entry(self.repo, "draws", {"drawKey": "drawn:" + D, "framesContentDigest": D}, "draw")
        self.assertEqual(self.g("status", "--porcelain").stdout.strip(), "")       # committed by the call itself
        self.assertIn("already recorded", DR.draw_blocks(self.repo, D))
        DR.path(self.repo).unlink()                                                # delete, not committed
        self.assertIn("deleted", DR.draw_blocks(self.repo, D))
        self.g("rm", "-q", DR.REL); self.g("commit", "-q", "-m", "drop registry")  # delete and commit, then redraw
        self.assertIn("history", DR.draw_blocks(self.repo, D))

    def test_R5_1_staged_change_refused_and_preregistration_binding(self):
        from teka_audio_qa import draw_registry as DR
        E = "e" * 64
        DR.commit_entry(self.repo, "preregistrations", {"preregKey": "prereg:" + E, "phraseSha256": "ab" * 32}, "pre")
        self.assertEqual(DR.preregistered(self.repo, E), "ab" * 32)
        p = DR.path(self.repo)
        p.write_text(p.read_text().replace("ab" * 32, "cd" * 32)); self.g("add", DR.REL)
        with self.assertRaises(SystemExit):                                         # staged edit of the registry
            DR.commit_entry(self.repo, "draws", {"drawKey": "drawn:" + E}, "draw")
        self.g("commit", "-q", "-m", "rewrite prereg")
        self.assertEqual(DR.preregistered(self.repo, E), "ab" * 32)                # first pre-registration binds

    def test_M1_reflog_detects_reset_hard_reroll(self):
        from teka_audio_qa import draw_registry as DR
        D = "a" * 64
        DR.commit_entry(self.repo, "draws", {"drawKey": "drawn:" + D}, "draw 1")
        self.g("reset", "-q", "--hard", "HEAD~1")                                 # first draw made unreachable
        self.assertFalse(DR.path(self.repo).exists())
        self.assertIn("history", DR.draw_blocks(self.repo, D))                     # still found through the reflog

    def test_M1_anchor_catches_reroll_after_history_rewrite(self):
        from teka_audio_qa import draw_registry as DR
        E_ = self.load("acceptance_evaluate")
        E_.ROOT = self.repo
        D = "b" * 64
        man1, mb1 = {"seed": "s1", "phrase": "premiere phrase"}, b'{"m": 1}'
        c1 = DR.commit_entry(self.repo, "draws", {"drawKey": "drawn:" + D, "seed": "s1", "phraseSha256": E_.h(man1["phrase"].encode()),
                                                  "manifestSha256": E_.h(mb1)}, "draw 1")
        anchor = "%s:%s" % (c1, E_.h(mb1))                                        # the owner notes this on paper
        self.assertIsNone(E_.check_registry(man1, mb1, D, anchor))
        self.assertIn("--draw-anchor", E_.check_registry(man1, mb1, D, None))     # definitive needs the anchor
        # re-roll: reset --hard, expire the reflog, prune, draw again with another phrase
        self.g("reset", "-q", "--hard", "HEAD~1"); self.g("reflog", "expire", "--expire=now", "--all"); self.g("gc", "-q", "--prune=now")
        self.assertIsNone(DR.draw_blocks(self.repo, D))                            # the repository alone cannot tell
        man2, mb2 = {"seed": "s2", "phrase": "seconde phrase"}, b'{"m": 2}'
        c2 = DR.commit_entry(self.repo, "draws", {"drawKey": "drawn:" + D, "seed": "s2", "phraseSha256": E_.h(man2["phrase"].encode()),
                                                  "manifestSha256": E_.h(mb2)}, "draw 2")
        self.assertIsNone(E_.check_registry(man2, mb2, D, "%s:%s" % (c2, E_.h(mb2))))
        why = E_.check_registry(man2, mb2, D, anchor)                              # the owner's anchor from draw 1
        self.assertIn("not the commit that first added", why)
        self.assertIn("manifest sha256", E_.check_registry(man2, mb2, D, "%s:%s" % (c2, E_.h(mb1))))

    def test_m2_freeze_ledger_found_by_sha_in_this_repo(self):
        E_ = self.load("acceptance_evaluate")
        E_.ROOT = self.repo
        lp = self.repo / E_.LEDGER_REL
        lp.parent.mkdir(parents=True)
        old = b'{"decisions": [{"sha256": "k", "decision": "refuser", "import": "i1"}]}'
        lp.write_bytes(old); self.g("add", E_.LEDGER_REL); self.g("commit", "-q", "-m", "ledger")
        info = {"path": "/nonexistent/speech/worktree/" + E_.LEDGER_REL, "sha256": E_.h(old)}
        self.assertEqual(E_.freeze_ledger_bytes(info), old)                        # repo-relative file
        lp.write_bytes(old[:-1] + b', "x": 1}'); self.g("commit", "-q", "-am", "ledger grows")
        self.assertEqual(E_.freeze_ledger_bytes(info), old)                        # its git history
        self.assertIsNone(E_.freeze_ledger_bytes(dict(info, sha256="0" * 64)))     # nothing matches -> None (refused)

    def test_Nf_rebuild_manifest_cli_refuses_without_entry(self):
        import subprocess
        r = subprocess.run([sys.executable, "tools/audio-qa/scripts/acceptance_sample.py", "rebuild-manifest", "--record",
                            "docs/v2-phase08.3/sampling/freeze-v3.json", "--out", str(self.repo), "--owner-phrase", "x" * 10],
                           capture_output=True, text=True, cwd=str(self.ROOT))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("REFUSED", r.stderr)
        self.assertFalse((self.repo / "sample-definitive.json").exists())

    def test_R6_identical_frame_content_same_digest(self):
        from teka_audio_qa import sample_eval as S
        f1 = {"note": "one", "frameSets": {"fs": {"groups": {"G": ["b", "a"]}, "ownerDecidedExcluded": {}}}}
        f2 = {"note": "re-frozen", "frameSets": {"fs": {"groups": {"G": ["a", "b"]}, "ownerDecidedExcluded": {"q": 1}}}}
        self.assertEqual(S.frames_content_digest(f1), S.frames_content_digest(f2))
        self.assertNotEqual(S.frames_content_digest(f1), S.frames_content_digest({"frameSets": {"fs": {"groups": {"G": ["a", "c"]}}}}))

    def test_R5_rewritten_entry_and_preregistered_phrase_checked_by_evaluator(self):
        import json as J
        from teka_audio_qa import draw_registry as DR
        E_ = self.load("acceptance_evaluate")
        E_.ROOT = self.repo
        D = "f" * 64
        mb, man = b'{"m": 1}', {"seed": "s1", "phrase": "phrase du proprietaire"}
        entry = {"drawKey": "drawn:" + D, "seed": "s1", "phraseSha256": E_.h(man["phrase"].encode()), "manifestSha256": E_.h(mb)}
        DR.commit_entry(self.repo, "preregistrations", {"preregKey": "prereg:" + D, "phraseSha256": E_.h(man["phrase"].encode())}, "pre")
        c = DR.commit_entry(self.repo, "draws", entry, "draw")
        self.assertIsNone(E_.check_registry(man, mb, D, "%s:%s" % (c, E_.h(mb))))
        # R5: entry rewritten to a re-rolled phrase P2 with a hand-made manifest, committed
        man2, mb2 = {"seed": "s2", "phrase": "autre phrase choisie"}, b'{"m": 2}'
        d = J.load(open(DR.path(self.repo)))
        d["draws"] = [dict(entry, seed="s2", phraseSha256=E_.h(man2["phrase"].encode()), manifestSha256=E_.h(mb2))]
        DR.path(self.repo).write_text(J.dumps(d)); self.g("commit", "-q", "-am", "rewrite")
        why = E_.check_registry(man2, mb2, D)
        self.assertIsNotNone(why)
        self.assertRegex(why, "pre-registered|changed since")


class EvaluatorCliLedger(unittest.TestCase):
    """Review #4 MINOR-6: the evaluator refuses to run without --ledger or an explicit --no-ledger."""
    def test_ledger_flag_required(self):
        import subprocess
        root = Path(__file__).resolve().parents[3]
        r = subprocess.run([sys.executable, "tools/audio-qa/scripts/acceptance_evaluate.py", "--manifest", "x", "--export", "y"],
                           capture_output=True, text=True, cwd=str(root))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--ledger", r.stderr)


class EvaluatorCliReview5(unittest.TestCase):
    """Review #5 N1, MINOR-R5-2 (CLI), item 6 (portable freezeRecord) on the real preview manifest."""
    ROOT = Path(__file__).resolve().parents[3]
    EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/sampling-v3")

    def setUp(self):
        if not (self.EV / "sample-preview.json").is_file():
            self.skipTest("evidence absent")

    def cli(self, *a):
        import subprocess
        return subprocess.run([sys.executable, "tools/audio-qa/scripts/acceptance_evaluate.py"] + list(a),
                              capture_output=True, text=True, cwd=str(self.ROOT))

    def test_preview_manifest_freeze_record_is_repo_relative(self):
        man = json.loads((self.EV / "sample-preview.json").read_text())
        self.assertFalse(Path(man["freezeRecord"]).is_absolute())

    def test_foreign_absolute_freeze_record_is_refused_cleanly(self):
        import tempfile
        man = json.loads((self.EV / "sample-preview.json").read_text())
        man["freezeRecord"] = "/nonexistent/worktree/docs/v2-phase08.3/sampling/freeze-v3.json"
        with tempfile.TemporaryDirectory() as d:
            mp, ep = Path(d) / "m.json", Path(d) / "e.json"
            mp.write_text(json.dumps(man)); ep.write_text(json.dumps({"schema": "teka-v2-listening-083-decisions/1", "files": []}))
            r = self.cli("--manifest", str(mp), "--export", str(ep), "--no-ledger")
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("REFUSED", r.stderr)
            self.assertNotIn("Traceback", r.stderr)

    def test_N1_skip_git_checks_accepts_nothing(self):
        import tempfile
        man = json.loads((self.EV / "sample-preview.json").read_text())
        rows = [{"sha256": x["sha256"], "updatedAt": "2026-12-01T10:00:00Z", "decision": "accepter", "decidedBy": {"listener": "R", "role": "francophone"}, "plays": 1}
                for b in man["frameSets"]["sept-jan"]["groups"].values() for x in b["sample"]]
        with tempfile.TemporaryDirectory() as d:
            ep, out = Path(d) / "e.json", Path(d) / "r.json"
            ep.write_text(json.dumps({"schema": "teka-v2-listening-083-decisions/1", "listener": "R", "role": "francophone", "files": rows}))
            r = self.cli("--manifest", str(self.EV / "sample-preview.json"), "--export", str(ep), "--no-ledger",
                         "--skip-git-checks", "--out", str(out))
            self.assertEqual(r.returncode, 0, r.stderr)
            res = json.loads(out.read_text())
            self.assertEqual(res["acceptedGroups"], [])
            self.assertTrue(all(v["status"] == "UNVERIFIED (git checks skipped)" for v in res["groups"].values()))

    def test_R5_2_ledger_with_altered_freeze_record_is_refused(self):
        import tempfile
        rec = json.loads((self.ROOT / "docs/v2-phase08.3/sampling/freeze-v3.json").read_text())
        lp = Path(rec["ledgerAtFreeze"]["path"])
        if not lp.is_file():
            self.skipTest("ledger absent")
        led = json.loads(lp.read_text())
        with tempfile.TemporaryDirectory() as d:
            ep = Path(d) / "e.json"
            ep.write_text(json.dumps({"schema": "teka-v2-listening-083-decisions/1", "files": []}))
            bad = json.loads(json.dumps(led))
            i = next(j for j, x in enumerate(bad["decisions"]) if x.get("sha256") and x.get("decision") == "refuser")
            bad["decisions"][i]["decision"] = "accepter"                        # a freeze-time refusal rewritten
            (Path(d) / "l1.json").write_text(json.dumps(bad))
            r = self.cli("--manifest", str(self.EV / "sample-preview.json"), "--export", str(ep), "--ledger", str(Path(d) / "l1.json"))
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("differs from the freeze-time ledger", r.stderr)
            ok = json.loads(json.dumps(led)); ok["decisions"].append({"sha256": "0" * 64, "decision": "refuser", "import": rec["ledgerAtFreeze"]["imports"][-1]})
            (Path(d) / "l2.json").write_text(json.dumps(ok))
            r = self.cli("--manifest", str(self.EV / "sample-preview.json"), "--export", str(ep), "--ledger", str(Path(d) / "l2.json"))
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("kept 1,", r.stdout)
