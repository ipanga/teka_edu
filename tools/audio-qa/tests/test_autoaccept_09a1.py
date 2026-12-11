"""Phase 09-A.1 risk-based automatic acceptance (teka_audio_qa/autoaccept.py). Pure tests, system python3:

    cd tools/audio-qa && python3 -m unittest tests.test_autoaccept_09a1
"""
import unittest

from teka_audio_qa import autoaccept as AA

OK = {"exists": True, "hashOk": True, "durationS": 3.2}
ITEM = {"registry": "instruction", "objective": "LAN.VOC.PS.01", "activityKind": "listen_and_choose", "role": "help",
        "reasons": ["A.auto_pass"], "text": "Écoute : la tasse. Regarde une image, puis l’autre."}


def F(cat, sev="review", **kw):
    f = {"category": cat, "severity": sev, "reason": kw.pop("reason", "x"), "expected": kw.pop("expected", None),
         "observed": kw.pop("observed", None), "measurements": kw.pop("measurements", None)}
    f.update(kw)
    return f


def rec(findings=(), status="HUMAN_REVIEW_REQUIRED", human=None, items=(ITEM,), kind="current", plus=(), **kw):
    r = {"integrity": dict(OK), "human": human or {}, "items": list(items), "kind": kind,
         "evidence": {"status": status, "findings": list(findings)}, "plus": list(plus), "replacesRefused": None,
         "nameForms": ["oka", "malia"]}
    r.update(kw)
    return r


SENS = {"sensitive": True, "requestOk": True}
OGA = {"id": "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11", "file": "x", "sha256": AA.OWNER_RECORD_SHA256}


class OrdinaryAudio(unittest.TestCase):
    def test_clean_ordinary_audio_is_auto_accepted_without_any_human_event(self):
        d = AA.decide(rec(status="AUTO_PASS"))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")
        self.assertNotIn("humanSlot", d)
        self.assertNotIn("human:accepted", d["reasons"])

    def test_cosmetic_findings_do_not_route_to_a_person(self):
        fs = [F("pause_missing"), F("rate"), F("click"), F("unreliable_category"),
              F("word_substituted", reason="mot remplacé selon la transcription seule (non confirmé)"),
              F("phone_added", expected="petite /pətit/", observed=[["ins", None, "ə"]],
                measurements={"sensitive": False, "requestOk": True}),
              # 2.3: an ordinary word (a number word with the same edit is a defect, test_23)
              F("phone_substituted", expected="feu /fø/", observed=[["sub", "ø", "ə"]],
                measurements={"sensitive": False, "requestOk": True})]
        d = AA.decide(rec(fs))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")
        self.assertIn("cosmetic:phone_equivalent_variant", d["notes"])

    def test_substantive_phone_edit_on_an_ordinary_word_regenerates(self):
        # 1.1.0, measured per class: nasal/oral and consonant edits discriminate -> bounded regeneration
        for ops in ([["del", "ʁ", None]], [["sub", "ɑ̃", "a"]], [["sub", "p", "b"]], [["ins", None, "t"]]):
            f = F("phone_substituted", expected="chat /ʃa/", observed=ops, measurements={"sensitive": False, "requestOk": True})
            self.assertIn("defect:phone_ordinary_word", AA.decide(rec([f]))["reasons"], ops)

    def test_non_discriminating_classes_stay_notes(self):
        # vowel quality (« chat » [ʃo]) and an inserted /s z/ flag clean renders more often than defects (measured):
        # documented residual risk, not regeneration
        for ops in ([["sub", "a", "o"]], [["ins", None, "z"]]):
            f = F("phone_substituted", expected="chat /ʃa/", observed=ops, measurements={"sensitive": False, "requestOk": True})
            self.assertEqual(AA.decide(rec([f]))["state"], "AUTO_ACCEPTED", ops)

    def test_glide_loss_and_signal_gap_regenerate(self):
        self.assertIn("defect:glide", AA.decide(rec([F("glide", observed=[["del", "j", None]])]))["reasons"])
        self.assertIn("defect:signal_review", AA.decide(rec([F("unexpected_silence")]))["reasons"])

    def test_substituted_obligatory_liaison_consonant_regenerates(self):
        f = F("liaison", expected="des /dez/", observed=[["sub", "z", "ʁ"]], measurements=SENS,
              reason="x (mot sensible : LR-LIAISON-OBLIG-DET)")
        self.assertIn("defect:liaison_obligatory_missing", AA.decide(rec([f]))["reasons"])

    def test_six_dix_final_s_is_a_documented_limitation_not_a_defect(self):
        f = F("phone_missing", expected="six /sis/", observed=[["del", "s", None]], measurements=SENS,
              reason="phonèmes différents (mot sensible : LR-NUM-SIX-DIX)")
        d = AA.decide(rec([f]))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")
        self.assertIn("limitation:num_final_s", d["notes"])

    def test_unplayed_owner_accept_is_not_human_acceptance(self):
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("unplayed_decision", "no playback")}))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")
        self.assertNotEqual(d["state"], "HUMAN_ACCEPTED")

    def test_burst_flagged_accept_is_not_human_acceptance(self):
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("burst_flag", "burst")}))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")


class Defects(unittest.TestCase):
    def test_confirmed_word_error_requires_regeneration(self):
        d = AA.decide(rec([F("word_missing", "critical")], status="AUTO_FAIL"))
        self.assertEqual(d["state"], "REGENERATION_REQUIRED")
        self.assertIn("defect:word_confirmed", d["reasons"])

    def test_number_final_consonant_loss_requires_regeneration(self):
        f = F("phone_missing", expected="huit /ɥit/", observed=[["del", "t", None]], measurements=SENS,
              reason="phonèmes différents (mot sensible : LR-H-INITIAL,LR-NUM-HUIT)")
        self.assertEqual(AA.decide(rec([f]))["state"], "REGENERATION_REQUIRED")

    def test_wrong_synthesis_request_requires_regeneration(self):
        f = F("liaison", expected="grand /ɡʁɑ̃/", observed=[["ins", None, "t"]],
              measurements={"sensitive": True, "requestOk": False})
        self.assertIn("defect:request_wrong", AA.decide(rec([f]))["reasons"])

    def test_obligatory_liaison_missing_and_forbidden_liaison_added(self):
        a = F("phone_missing", expected="sert-il /sɛʁtil/", observed=[["del", "t", None]], measurements=SENS,
              reason="x (mot sensible : LR-LIAISON-OBLIG-INVERSION)")
        b = F("liaison", expected="vas /va/", observed=[["ins", None, "z"]], measurements=SENS,
              reason="x (mot sensible : LR-LIAISON-FORBIDDEN-TU-VERB)")
        self.assertIn("defect:liaison_obligatory_missing", AA.decide(rec([a]))["reasons"])
        self.assertIn("defect:liaison_forbidden_added", AA.decide(rec([b]))["reasons"])

    def test_plus_in_an_old_render_requires_regeneration_even_if_verifier_passes(self):
        d = AA.decide(rec(status="AUTO_PASS", plus=[{"verdict": "PASS"}], kind="current"))
        self.assertEqual(d["state"], "REGENERATION_REQUIRED")
        self.assertIn("defect:plus_old_render", d["reasons"])

    def test_plus_context_render_pass_is_auto_but_uncertain_goes_to_a_person(self):
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", plus=[{"verdict": "PASS"}], kind="regen_bound"))["state"],
                         "AUTO_ACCEPTED")
        d = AA.decide(rec(status="AUTO_PASS", plus=[{"verdict": "UNCERTAIN"}], kind="regen_bound"))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertEqual(AA.decide(rec(plus=[{"verdict": "FAIL"}], kind="regen_bound"))["state"], "REGENERATION_REQUIRED")

    def test_human_refusal_requires_regeneration_and_is_never_auto_accepted(self):
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("blocked", "owner « refuser » (x, played)")}))
        self.assertEqual(d["state"], "REGENERATION_REQUIRED")
        self.assertIn("human:refused", d["reasons"])

    def test_regeneration_exhausted_goes_to_a_person_and_failed_critical_is_blocked(self):
        d = AA.decide(rec([F("word_missing", "critical")], regenExhausted=True))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        d = AA.decide(rec([F("word_substituted", "critical")], regenFailedAllAttempts=True))
        self.assertEqual(d["state"], "BLOCKED")


class Critical(unittest.TestCase):
    def test_taught_sound_goes_to_a_person_even_when_clean(self):
        it = dict(ITEM, registry="phoneme", objective="LAN.PHON.GS.01",
                  text="Quel nom commence par le son « sss », comme « sac » ?", reasons=["D.flag:tts_phoneme_standin"])
        d = AA.decide(rec(status="AUTO_PASS", items=[it]))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertIn("critical:phoneme_standin", d["reasons"])

    def test_generic_feedback_in_a_phonics_activity_is_ordinary(self):
        it = dict(ITEM, registry="feedback", objective="LAN.PHON.GS.01", role="retry",
                  text="Vous pouvez recommencer ensemble, tranquillement.", reasons=["D.scored_sound_id:x"])
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", items=[it]))["state"], "AUTO_ACCEPTED")

    def test_quoted_target_word_in_a_phonics_activity_is_critical(self):
        it = dict(ITEM, objective="LAN.PHON.PS.01", role="prompt", text="Écoute : « poisson ». Touche l’image.",
                  reasons=["D.scored_sound_id:x"])
        self.assertIn("critical:phonics_target", AA.decide(rec(status="AUTO_PASS", items=[it]))["reasons"])

    def test_minimal_pair_is_critical_and_defect_still_regenerates_first(self):
        it = dict(ITEM, registry="minimal_pair", objective="LAN.PHON.GS.01")
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", items=[it]))["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertEqual(AA.decide(rec([F("word_missing", "critical")], items=[it]))["state"], "REGENERATION_REQUIRED")

    def test_onomatopoeia_in_ordinary_feedback_is_not_critical(self):
        it = dict(ITEM, registry="feedback", objective="MAT.CARD.PS.01", activityKind="build_collection",
                  role="positive", text="Chaque poussin a son grain. Piou, piou !", reasons=["D.form:onomatopoeia"])
        d = AA.decide(rec(status="AUTO_PASS", items=[it]))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")


class HumanAndIntegrity(unittest.TestCase):
    def test_played_human_acceptance_wins_and_keeps_the_automated_defect_as_a_note(self):
        d = AA.decide(rec([F("word_missing", "critical")], human={"owner": ("heard_accepted", "played")}))
        self.assertEqual(d["state"], "HUMAN_ACCEPTED")
        self.assertIn("automated:defect:word_confirmed", d["notes"])

    def test_reviewer_slot_acceptance_is_attributed_to_the_reviewer(self):
        d = AA.decide(rec(human={"owner": ("pending_listening", ""), "reviewer": ("heard_accepted", "played")}))
        self.assertEqual((d["state"], d["humanSlot"]), ("HUMAN_ACCEPTED", "reviewer"))

    def test_changed_bytes_are_blocked_and_new_bytes_need_new_evidence(self):
        r = rec(status="AUTO_PASS")
        r["integrity"]["hashOk"] = False
        self.assertEqual(AA.decide(r)["state"], "BLOCKED")
        r = rec()
        r["evidence"] = None                       # a new sha256: no automated evidence yet, no human decision
        d = AA.decide(r)
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertIn("evidence:missing", d["reasons"])

    def test_missing_or_empty_file_is_blocked(self):
        r = rec(status="AUTO_PASS")
        r["integrity"] = {"exists": False}
        self.assertEqual(AA.decide(r)["state"], "BLOCKED")
        r = rec(status="AUTO_PASS")
        r["integrity"]["durationS"] = 0.0
        self.assertEqual(AA.decide(r)["state"], "BLOCKED")

    def test_replacement_of_refused_original(self):
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", kind="regen_bound",
                                       replacesRefused={"refusalCause": "other"}))["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", kind="regen_bound", plus=[{"verdict": "PASS"}],
                                       replacesRefused={"refusalCause": "plus"}))["state"], "AUTO_ACCEPTED")

    def test_name_rules(self):
        merge = F("human_form", "human", expected="Oka /oka/", observed=[["del", "a", None]])
        sib = F("human_form", "human", expected="Oka /oka/", observed=[["ins", None, "z"]])
        cons = F("human_form", "human", expected="Oka /oka/", observed=[["sub", "k", "ɡ"]])
        self.assertEqual(AA.decide(rec([merge]))["state"], "AUTO_ACCEPTED")
        self.assertEqual(AA.decide(rec([sib]))["state"], "AUTO_ACCEPTED")
        self.assertIn("defect:name_phone_gap", AA.decide(rec([cons]))["reasons"])

    def test_open_report_blocks_even_human_accepted_bytes_and_withdrawn_does_not(self):
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("heard_accepted", "played")}, reports=[{"status": "open"}]))
        self.assertEqual(d["state"], "REGENERATION_REQUIRED")
        self.assertIn("human:reported_problem", d["reasons"])
        d = AA.decide(rec(status="AUTO_PASS", reports=[{"status": "withdrawn"}]))
        self.assertEqual(d["state"], "AUTO_ACCEPTED")

    # ---- independent review 2026-12-11 (REVIEW-09A1.md) regressions
    def test_M2_confirmed_word_error_on_a_name_is_not_cosmetic(self):
        f = F("word_substituted", "human", reason="mot remplacé (transcription + phonèmes)", expected="d'Oka", observed="K")
        self.assertIn("defect:word_confirmed", AA.decide(rec([f]))["reasons"])

    def test_M3_unquoted_phonics_target_letter_and_listening_required_flag_are_critical(self):
        a = dict(ITEM, objective="LAN.PHON.PS.01", role="retry", text="Écoute bien la fin : chapeau.", reasons=[])
        b = dict(ITEM, objective="LAN.LET.GS.01", role="intro", text="Le a minuscule est rond.", reasons=[])
        c = dict(ITEM, reasons=["D.flag:listening_required"])
        for it, code in ((a, "critical:phonics_target"), (b, "critical:letter_name"), (c, "critical:listening_required")):
            d = AA.decide(rec(status="AUTO_PASS", items=[it]))
            self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
            self.assertIn(code, d["reasons"])

    def test_M4_refusal_in_either_slot_wins_and_uncertain_contradiction_goes_to_a_person(self):
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("blocked", "owner « refuser » (played)"),
                                                     "reviewer": ("heard_accepted", "played")}))
        self.assertEqual(d["state"], "REGENERATION_REQUIRED")
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("blocked", "owner « incertain »"),
                                                     "reviewer": ("heard_accepted", "played")}))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")

    def test_M5_unknown_or_incomplete_evidence_fails_closed(self):
        for f in (F("analysis", "unverified"), F("something_new"), F(None), F("human_track", "human")):
            self.assertNotEqual(AA.decide(rec([f]))["state"], "AUTO_ACCEPTED", f["category"])
        self.assertEqual(AA.decide(rec(status="UNVERIFIED"))["state"], "HUMAN_REVIEW_REQUIRED")

    def test_N1_quoted_target_in_positive_feedback_stays_critical(self):
        it = dict(ITEM, objective="LAN.PHON.GS.01", role="positive",
                  text="Oui : « marteau » commence comme « maman ».", reasons=[])
        self.assertIn("critical:phonics_target", AA.decide(rec(status="AUTO_PASS", items=[it]))["reasons"])
        bravo = dict(it, text="Bravo : tu as bien écouté.")
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", items=[bravo]))["state"], "AUTO_ACCEPTED")

    def test_M5_human_track_goes_to_a_person_without_items(self):
        d = AA.decide(rec([F("human_track", "human")], items=[]))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")

    def test_N3_reviewer_refusal_of_owner_accepted_bytes_goes_back_to_a_person(self):
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("heard_accepted", "played"),
                                                     "reviewer": ("blocked", "reviewer « refuser » (played)")}))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")

    def test_m8_glide_edit_on_a_name_is_a_defect(self):
        f = F("human_form", "human", expected="Malia /maljˈa/", observed=[["del", "j", None]])
        self.assertIn("defect:name_phone_gap", AA.decide(rec([f]))["reasons"])

    # ---- policy 2.0: owner general approval (2026-12-11), a POLICY decision, never a listening event
    def test_20_without_the_owner_record_nothing_changes(self):
        d = AA.decide(rec([F("phone_missing", expected="mangues /mɑ̃ɡ/", observed=[["del", "ɡ", None]],
                             measurements={"sensitive": False, "requestOk": True})], regenExhausted=True))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")

    def test_20_uncorroborated_persistent_finding_is_covered_but_not_human(self):
        f = F("phone_missing", expected="chaise /ʃɛz/", observed=[["del", "z", None]], measurements={"sensitive": False, "requestOk": True})
        d = AA.decide(rec([f], regenExhausted=True, ownerGeneralApproval=OGA))
        self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED")
        self.assertNotIn("humanSlot", d)
        self.assertIn("owner_policy:resolved:defect:phone_ordinary_word", d["notes"])

    def test_20_transcriber_corroboration_on_the_same_word_keeps_it_actionable(self):
        ph = F("phone_missing", expected="mangues /mɑ̃ɡ/", observed=[["del", "ɡ", None]], measurements={"sensitive": False, "requestOk": True})
        asr = F("word_substituted", expected="mangues", observed="manques", reason="mot remplacé selon la transcription seule (non confirmé)")
        d = AA.decide(rec([ph, asr], regenExhausted=True, ownerGeneralApproval=OGA))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        other = F("word_substituted", expected="chaque", observed="chac", reason="non confirmé")
        d = AA.decide(rec([ph, other], regenExhausted=True, ownerGeneralApproval=OGA))
        self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED")

    def test_20_never_covers_confirmed_or_consequential_defects(self):
        for f in (F("word_missing", "critical"),
                  F("phone_missing", expected="huit /ɥit/", observed=[["del", "t", None]], measurements=SENS,
                    reason="x (mot sensible : LR-NUM-HUIT)"),
                  F("liaison", expected="grand /ɡʁɑ̃/", observed=[["ins", None, "t"]], measurements={"sensitive": True, "requestOk": False})):
            d = AA.decide(rec([f], regenExhausted=True, ownerGeneralApproval=OGA))
            self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED", f["category"])
        self.assertEqual(AA.decide(rec([F("word_missing", "critical")], ownerGeneralApproval=OGA))["state"], "REGENERATION_REQUIRED")
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", plus=[{"verdict": "PASS"}], kind="current",
                                       ownerGeneralApproval=OGA))["state"], "REGENERATION_REQUIRED")

    def test_20_clean_critical_content_covered_but_assessment_sounds_and_humans_are_not(self):
        word = dict(ITEM, objective="LAN.PHON.PS.01", role="prompt", text="Écoute : « poisson ».", reasons=[])
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", items=[word], ownerGeneralApproval=OGA))["state"], "OWNER_POLICY_ACCEPTED")
        snd = dict(ITEM, registry="onomatopoeia", objective="ART.SND.PS.01", activityKind="listen_and_choose",
                   role="prompt", text="Qui fait « meuh » ?", reasons=["D.form:onomatopoeia"])
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", items=[snd], ownerGeneralApproval=OGA))["state"], "HUMAN_REVIEW_REQUIRED")
        ph = dict(ITEM, registry="phoneme", objective="LAN.PHON.GS.01")
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", items=[ph], ownerGeneralApproval=OGA))["state"], "HUMAN_REVIEW_REQUIRED")
        d = AA.decide(rec(status="AUTO_PASS", human={"owner": ("blocked", "owner « incertain »")}, ownerGeneralApproval=OGA))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")
        r = rec(ownerGeneralApproval=OGA)
        r["evidence"] = None
        self.assertEqual(AA.decide(r)["state"], "HUMAN_REVIEW_REQUIRED")

    def test_20_integrity_and_reports_still_win(self):
        r = rec(status="AUTO_PASS", ownerGeneralApproval=OGA)
        r["integrity"]["hashOk"] = False
        self.assertEqual(AA.decide(r)["state"], "BLOCKED")
        self.assertEqual(AA.decide(rec(status="AUTO_PASS", reports=[{"status": "open"}], ownerGeneralApproval=OGA))["state"],
                         "REGENERATION_REQUIRED")

    def test_20_chosen_version_of_a_spent_lineage_is_exhausted(self):
        A = lambda *x: [{"sha256": y} for y in x]
        st = {"a": {"exhausted": False, "chosenSha256": "b", "attempts": A("x", "b", "y")},
              "c": {"exhausted": False, "chosenSha256": "d", "attempts": A("d")},
              "e": {"exhausted": True, "failedAllAttempts": True, "chosenSha256": "f", "attempts": A("f", "p", "q")},
              "g": {"chosenSha256": "h", "attempts": A("h", "r", "s")}, "h": {"exhausted": False},
              "u": {"chosenSha256": "zz", "attempts": A("k", "l", "m")},          # chosen is not an attempt
              "v": {"chosenSha256": "w", "attempts": [{}, {}, {}]}}               # attempts without sha
        out = AA.inherit_exhaustion(st)
        self.assertEqual(out["b"], {"exhausted": True, "inheritedFrom": "a"})
        self.assertNotIn("d", out)                      # bound not spent: a new round is still owed
        self.assertNotIn("failedAllAttempts", out["f"])  # about the old bytes only
        self.assertEqual(out["h"], {"exhausted": False})  # never overwrites an existing entry
        self.assertNotIn("b", st)                       # input untouched
        self.assertNotIn("zz", out)
        h = "9" * 64
        out = AA.inherit_exhaustion({"o": {"chosenSha256": h, "attempts": A("x", "y", "z"),
                                           "task3": {"attempts": [[1, "8" * 64, "HUMAN_REVIEW_REQUIRED"], [2, h, "AUTO_ACCEPTED"]]}}})
        self.assertEqual(out[h], {"exhausted": True, "inheritedFrom": "o"})
        self.assertNotIn("w", out)

    # ---- 2.1: review 09A2 fixes
    def test_21_critical_content_keeps_a_persistent_defect(self):
        word = dict(ITEM, objective="LAN.PHON.PS.01", role="prompt", text="Écoute : « bol ».", reasons=[])
        f = F("phone_substituted", expected="bol /bɔl/", observed=[["sub", "b", "p"]], measurements={"sensitive": False, "requestOk": True})
        d = AA.decide(rec([f], items=[word], regenExhausted=True, ownerGeneralApproval=OGA))
        self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED")

    def test_21_number_words_never_covered(self):
        for f in (F("glide", expected="huit /ɥit/", observed=[["del", "ɥ", None]], measurements=SENS,
                    reason="x (mot sensible : LR-NUM-HUIT)"),
                  F("phone_substituted", expected="un /œ̃/", observed=[["sub", "œ̃", "a"]], measurements={"sensitive": False, "requestOk": True}),
                  F("phone_substituted", expected="moins /mwɛ̃/", observed=[["sub", "ɛ̃", "a"]], measurements={"sensitive": False, "requestOk": True})):
            d = AA.decide(rec([f], regenExhausted=True, ownerGeneralApproval=OGA))
            self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED", f["expected"])

    def test_22_number_words_never_covered_even_with_a_matching_transcript(self):
        for w, ph in (("un", "œ̃"), ("moins", "mwɛ̃"), ("dix-sept", "dissɛt"), ("quatrième", "katʁijɛm"), ("premiers", "pʁəmje")):
            f = F("phone_substituted", expected="%s /%s/" % (w, ph), observed=[["sub", "t", "d"]], measurements={"sensitive": False, "requestOk": True})
            r = rec([f], regenExhausted=True, ownerGeneralApproval=OGA)
            r["text"], r["evidence"] = "Un, deux, trois.", dict(r["evidence"], asrText="1, 2, 3.")
            self.assertEqual(AA.decide(r)["state"], "HUMAN_REVIEW_REQUIRED", w)

    def test_22_transcriber_extra_or_missing_word_corroborates_insertions_and_deletions(self):
        ins = F("phone_added", expected="ouvres /uvʁ/", observed=[["ins", None, "v"]], measurements={"sensitive": False, "requestOk": True})
        extra = F("word_extra", observed="vous", reason="non confirmé")
        extra["expected"] = None
        self.assertEqual(AA.decide(rec([ins, extra], regenExhausted=True, ownerGeneralApproval=OGA))["state"], "HUMAN_REVIEW_REQUIRED")
        dl = F("phone_missing", expected="chaise /ʃɛz/", observed=[["del", "z", None]], measurements={"sensitive": False, "requestOk": True})
        miss = F("word_missing", expected="la", reason="non confirmé")
        self.assertEqual(AA.decide(rec([dl, miss], regenExhausted=True, ownerGeneralApproval=OGA))["state"], "HUMAN_REVIEW_REQUIRED")
        self.assertEqual(AA.decide(rec([dl], regenExhausted=True, ownerGeneralApproval=OGA))["state"], "OWNER_POLICY_ACCEPTED")

    def test_23_number_identity_edits_are_defects_on_the_auto_path(self):
        cases = [("deux /dø/", [["sub", "ø", "ə"]], "Un, deux, trois.", "REGENERATION_REQUIRED"),
                 ("un /œ̃/", [["sub", "œ̃", "ɑ̃"]], "Regardons un par un.", "REGENERATION_REQUIRED"),
                 ("un /œ̃/", [["del", "œ̃", None]], "Dis « un ».", "REGENERATION_REQUIRED"),
                 ("un /œ̃/", [["sub", "œ̃", "ɑ̃"]], "Voici un chat.", "AUTO_ACCEPTED"),     # article, no number context
                 ("trois /tʁwa/", [["ins", None, "z"]], "Trois enfants.", "AUTO_ACCEPTED")]  # liaison consonant
        for exp, ops, text, want in cases:
            f = F("phone_substituted", expected=exp, observed=ops, measurements={"sensitive": False, "requestOk": True})
            r = rec([f], status="AUTO_PASS")
            r["text"] = text
            self.assertEqual(AA.decide(r)["state"], want, (exp, ops, text))
        f = F("phone_substituted", expected="deux /dø/", observed=[["sub", "ø", "ə"]], measurements={"sensitive": False, "requestOk": True})
        r = rec([f], status="AUTO_PASS", regenExhausted=True, ownerGeneralApproval=OGA)
        r["text"] = "Un, deux."
        self.assertEqual(AA.decide(r)["state"], "HUMAN_REVIEW_REQUIRED")

    def test_22_names_never_covered_glides_included(self):
        g = F("glide", expected="Malia /maljˈa/", observed=[["del", "j", None]])
        self.assertEqual(AA.decide(rec([g], regenExhausted=True, ownerGeneralApproval=OGA, nameForms=["Malia"]))["state"],
                         "HUMAN_REVIEW_REQUIRED")

    def test_21_sensitive_and_rule_tagged_words_never_covered(self):
        for f in (F("phone_substituted", expected="qu'on /kɔ̃/", observed=[["sub", "ɔ̃", "u"]], measurements=SENS,
                    reason="x (mot sensible : None)"),
                  F("phone_added", expected="arbre /aʁbʁ/", observed=[["ins", None, "z"]], measurements=SENS,
                    reason="x (mot sensible : LR-H-INITIAL)")):
            d = AA.decide(rec([f], regenExhausted=True, ownerGeneralApproval=OGA))
            self.assertEqual(d["state"], "HUMAN_REVIEW_REQUIRED", f["expected"])

    def test_21_human_track_in_scored_activity_kept_in_every_role(self):
        it = dict(ITEM, activityKind="listen_and_choose", role="positive", reasons=[])
        r = rec(status="AUTO_PASS", items=[it], ownerGeneralApproval=OGA)
        self.assertTrue(AA._assessment_sound(r, any_role=True))
        self.assertFalse(AA._assessment_sound(r))

    def test_21_only_the_exact_owner_record_enables_the_policy(self):
        f = F("phone_missing", expected="chaise /ʃɛz/", observed=[["del", "z", None]], measurements={"sensitive": False, "requestOk": True})
        for bad in ("yes", {"bogus": 1}, dict(OGA, id="OTHER"), dict(OGA, sha256="xyz"), dict(OGA, sha256="z" * 64),
                    dict(OGA, sha256="0" * 64), dict(OGA, file="")):
            self.assertEqual(AA.decide(rec([f], regenExhausted=True, ownerGeneralApproval=bad))["state"], "HUMAN_REVIEW_REQUIRED")

    def test_21_elided_transcriber_word_corroborates(self):
        ph = F("phone_missing", expected="arbre /aʁbʁ/", observed=[["del", "ʁ", None]], measurements={"sensitive": False, "requestOk": True})
        asr = F("word_substituted", expected="l'arbre", observed="l'herbe", reason="non confirmé")
        self.assertEqual(AA.decide(rec([ph, asr], regenExhausted=True, ownerGeneralApproval=OGA))["state"], "HUMAN_REVIEW_REQUIRED")

    def test_every_state_has_french_reasons(self):
        for code in AA.FR:
            self.assertTrue(AA.reasons_fr([code])[0])


if __name__ == "__main__":
    unittest.main()
