"""Policy 2.4 (Phase 09-B): owner counting-voice decision + OWNER_COUNTING_VOICE rule + TD-80 phrases. Pure tests, system
python3:

    cd tools/audio-qa && python3 -m unittest tests.test_counting_voice_09b
"""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from teka_audio_qa import autoaccept as AA
from tests.test_autoaccept_09a1 import F, OGA, rec

E89, C03 = sorted(AA.OWNER_COUNTING_DECIDED, reverse=True)
REAL_LEDGER = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a2-prod/counting/decisions.jsonl")


def row(sha, **kw):
    r = {"schema": "teka-v2-owner-counting-decision/1", "decidedBy": "owner (local page, 127.0.0.1)", "sha256": sha,
         "ref": AA.OWNER_COUNTING_DECIDED[sha], "decision": "correct", "coverage": 1.0,
         "pageSha256": AA.OWNER_COUNTING_PAGE_SHA256}
    r.update(kw)
    return r


OC = {"file": "x", "sha256": AA.OWNER_COUNTING_LEDGER_SHA256, "rows": [row(E89), row(C03)]}
GEN = {"provider": "piper", "voice": AA.COUNTING_VOICE["voice"], "lengthScale": 1.1}
GEN_PROV = dict(GEN, modelSha256=AA.COUNTING_VOICE_IF_PRESENT["modelSha256"], speaker=None, noiseScale=0.4,
                noiseWScale=0.28, markup="Oui : un, deux, trois.", planOverrides=[])
OK_MEAS = {"sensitive": False, "requestOk": True}


def un(op=("sub", "œ̃", "ɑ̃"), expected="un /œ̃/", **kw):
    return F("phone_substituted", expected=expected, observed=[list(op)], measurements=dict(OK_MEAS), **kw)


def deux(op=("sub", "ø", "ə"), expected="deux /dø/", **kw):
    return F("phone_substituted", expected=expected, observed=[list(op)], measurements=dict(OK_MEAS), **kw)


def crec(findings, text="Oui : un, deux, trois. Il y a trois mangues.", sha="f" * 64, **kw):
    kw.setdefault("ownerGeneralApproval", OGA)
    kw.setdefault("ownerCounting", OC)
    kw.setdefault("generation", dict(GEN))
    kw.setdefault("regenExhausted", True)
    return rec(findings, text=text, sha256=sha, **kw)


class DecidedFiles(unittest.TestCase):
    def test_decided_file_human_accepted(self):
        d = AA.decide(crec([un(), deux(), F("pause_missing", reason="pause")], sha=E89, generation=None))
        self.assertEqual(d["state"], "HUMAN_ACCEPTED")
        self.assertEqual(d["reasons"], ["human:owner_counting_decision"])
        self.assertIn("owner_counting:decision:MED2-P04-V-MS-0902-2-POS@1", d["notes"])

    def test_decided_file_other_number_not_covered(self):
        trois = F("phone_substituted", expected="trois /tʁwa/", observed=[["sub", "a", "ɛ"]], measurements=dict(OK_MEAS))
        self.assertNotIn(AA.decide(crec([un(), trois], sha=E89))["state"], AA.ELIGIBLE)

    def test_decided_file_without_ledger(self):
        self.assertNotIn(AA.decide(crec([un(), deux()], sha=E89, ownerCounting=None))["state"], AA.ELIGIBLE)


class Rule(unittest.TestCase):
    def test_decided_patterns_covered(self):
        for f in (un(), deux()):
            d = AA.decide(crec([f]))
            self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED", f)
            self.assertIn("owner_policy:counting_voice", d["reasons"])

    def test_systematic_classes_marked(self):
        for op in (("sub", "œ̃", "a"), ("sub", "œ̃", "ɔ"), ("del", "œ̃", None)):
            d = AA.decide(crec([un(op)]))
            self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED", op)
            self.assertTrue(any(n.endswith(":systematic_class") for n in d["notes"]), d["notes"])

    def test_provenance_profile_covered(self):
        self.assertEqual(AA.decide(crec([deux()], generation=dict(GEN_PROV)))["state"], "OWNER_POLICY_ACCEPTED")

    def test_trois_not_covered(self):
        trois = F("phone_substituted", expected="trois /tʁwa/", observed=[["sub", "a", "ə"]], measurements=dict(OK_MEAS))
        self.assertEqual(AA.decide(crec([trois]))["state"], "HUMAN_REVIEW_REQUIRED")

    def test_une_and_elided_forms_not_covered(self):
        une = F("phone_missing", expected="une /yn/", observed=[["del", "y", None]], measurements=dict(OK_MEAS))
        self.assertNotIn(AA.decide(crec([une], text="Compte : une, deux, trois."))["state"], AA.ELIGIBLE)
        lun = un(expected="l’un /lœ̃/")
        self.assertNotIn(AA.decide(crec([lun], text="un, deux : l’un après l’autre."))["state"], AA.ELIGIBLE)

    def test_other_voice_or_settings_not_covered(self):
        for g in (dict(GEN, voice="piper.fr_FR-upmc-medium"), dict(GEN, lengthScale=1.15), dict(GEN, provider="other"),
                  dict(GEN_PROV, modelSha256="0" * 64), dict(GEN_PROV, speaker=3), dict(GEN_PROV, noiseScale=0.667),
                  dict(GEN, conflict=True), None, {}):
            self.assertNotIn(AA.decide(crec([deux()], generation=g))["state"], AA.ELIGIBLE, g)

    def test_override_or_unplain_request_not_covered(self):
        cases = [crec([deux()], generation=dict(GEN_PROV, markup="Oui : un, {ipa:dˈø|deux}, trois.")),
                 crec([deux()], generation=dict(GEN_PROV, planOverrides=["deux"])),
                 crec([un(expected="un /œ̃n/")]),
                 crec([deux(expected="deux /døz/")]),
                 crec([deux(expected="deux")]),
                 crec([dict(deux(), measurements={"sensitive": False, "requestOk": False})]),
                 crec([dict(deux(), measurements={"sensitive": True, "requestOk": True})]),
                 crec([dict(deux(), reason="mot sensible : LR-NUM-DEUX")])]
        for r in cases:
            self.assertNotIn(AA.decide(r)["state"], AA.ELIGIBLE)

    def test_other_edits_not_covered(self):
        for f in (deux(("sub", "ø", "a")), un(("sub", "œ̃", "i")), deux(("del", "d", None)),
                  F("phone_substituted", expected="deux /dø/", observed=[["sub", "ø", "ə"], ["ins", None, "z"]],
                    measurements=dict(OK_MEAS))):
            self.assertNotIn(AA.decide(crec([f]))["state"], AA.ELIGIBLE, f)

    def test_transcriber_different_number(self):
        wd = F("word_substituted", expected="deux", observed="douze")
        self.assertNotIn(AA.decide(crec([deux(), wd]))["state"], AA.ELIGIBLE)
        wd3 = F("word_substituted", expected="un", observed="trois")
        self.assertNotIn(AA.decide(crec([un(), wd3]))["state"], AA.ELIGIBLE)
        miss = F("word_missing", expected="un", observed="")
        self.assertNotIn(AA.decide(crec([un(("del", "œ̃", None)), miss]))["state"], AA.ELIGIBLE)

    def test_article_un_not_covered(self):
        # a text with another number makes « un » a number for the 2.3 rule, but « c'est un triangle » is an article
        d = AA.decide(crec([un()], text="Trois côtés, c’est un triangle."))
        self.assertNotIn(d["state"], AA.ELIGIBLE)
        self.assertNotIn("owner_policy:counting_voice", d["reasons"])
        d = AA.decide(crec([un()], text="Oui : un, deux. C’est un triangle."))
        self.assertNotIn(d["state"], AA.ELIGIBLE)
        # a plain article (no number context) is not a number finding at all: untouched by the rule
        d = AA.decide(crec([un()], text="Regarde un chat.", regenExhausted=True))
        self.assertNotIn("owner_policy:counting_voice", d["reasons"])

    def test_counting_forms_of_un(self):
        for t in ("Compte les anneaux un par un.", "Reculer, c’est aller vers le un.", "Oui : six, et encore un, cela fait sept."):
            self.assertEqual(AA.decide(crec([un()], text=t))["state"], "OWNER_POLICY_ACCEPTED", t)

    def test_other_defect_still_blocks(self):
        other = F("phone_substituted", expected="chat /ʃa/", observed=[["sub", "a", "o"]],
                  measurements={"sensitive": True, "requestOk": True})
        self.assertNotIn(AA.decide(crec([deux(), other]))["state"], AA.ELIGIBLE)

    def test_needs_owner_general_record_for_other_files(self):
        self.assertNotIn(AA.decide(crec([deux()], ownerGeneralApproval=None))["state"], AA.ELIGIBLE)


def asr(text, heard, p=0.99):
    """tokens as asr_tokens_09a2.py writes them (norm = textnorm.words of the token)."""
    from teka_audio_qa import textnorm
    toks = [{"w": t, "start": i * 0.3, "end": i * 0.3 + 0.3, "p": p, "norm": textnorm.words(t)} for i, t in enumerate(heard.split())]
    return {"sha256": "f" * 64, "evidenceKey": "k", "evidenceFileSha256": "h", "refWords": textnorm.words(text),
            "tokens": toks}


T = "Oui : un, deux, trois. Il y a trois mangues."


class LengthScale25(unittest.TestCase):
    G115 = dict(GEN_PROV, lengthScale=1.15)

    def test_covered_at_115_with_asr_confirmation(self):
        for f, heard in ((deux(), "Oui, un, deux, trois. Il y a trois mangues."),
                         (un(), "Oui, 1, 2, 3. Il y a trois mangues."),
                         (un(("sub", "œ̃", "a")), "Oui, un, deux, trois. Il y a trois mangues.")):
            d = AA.decide(crec([f], text=T, generation=dict(self.G115), asr=asr(T, heard)))
            self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED", heard)
            self.assertTrue(any(n.endswith(":ls=1.15:asr_confirmed") for n in d["notes"]), d["notes"])
            ev = d["countingEvidence"][0]
            self.assertEqual(ev["lengthScale"], 1.15)
            self.assertTrue(ev["occurrences"] and all(o["p"] >= AA.ASR_CONFIRM_MIN_P for o in ev["occurrences"]))
            self.assertEqual(sorted(ev["occurrences"][0]), ["asrWord", "end", "hypIndex", "p", "refIndex", "start", "tokenIndex"])

    def test_not_covered_at_115_without_confirmation(self):
        cases = [None, {}, dict(asr(T, "Oui, un, deux, trois."), conflict=True),
                 asr(T, "Oui, un, de, trois. Il y a trois mangues."),          # heard « de »
                 asr(T, "Oui, un, douze, trois. Il y a trois mangues."),       # another number
                 asr(T, "Oui, un, trois. Il y a trois mangues."),              # missing
                 asr(T, "Oui, un, deux, trois. Il y a trois mangues.", p=0.79)]  # low confidence
        for a in cases:
            d = AA.decide(crec([deux()], text=T, generation=dict(self.G115), asr=a))
            self.assertNotIn(d["state"], AA.ELIGIBLE, a and a.get("tokens") and [t["w"] for t in a["tokens"]])
            self.assertNotIn("countingEvidence", d)

    def test_every_occurrence_must_be_confirmed(self):
        t = "Oui : deux tasses, puis deux bols."
        d = AA.decide(crec([deux()], text=t, generation=dict(self.G115), asr=asr(t, "Oui, deux tasses, puis de bols.")))
        self.assertNotIn(d["state"], AA.ELIGIBLE)
        d = AA.decide(crec([deux()], text=t, generation=dict(self.G115), asr=asr(t, "Oui, deux tasses, puis deux bols.")))
        self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED")
        self.assertEqual(len(d["countingEvidence"][0]["occurrences"]), 2)

    def test_other_voice_or_settings_not_covered_even_with_asr(self):
        a = asr(T, "Oui, un, deux, trois. Il y a trois mangues.")
        for g in (dict(self.G115, voice="piper.fr_FR-upmc-medium"), dict(self.G115, modelSha256="0" * 64),
                  dict(self.G115, speaker=2), dict(self.G115, noiseScale=0.667), dict(self.G115, provider="x"),
                  dict(self.G115, conflict=True), dict(self.G115, lengthScale=None), dict(self.G115, lengthScale=9)):
            self.assertNotIn(AA.decide(crec([deux()], text=T, generation=g, asr=a))["state"], AA.ELIGIBLE, g)

    def test_trois_une_article_not_covered_even_with_asr(self):
        trois = F("phone_substituted", expected="trois /tʁwa/", observed=[["sub", "a", "ə"]], measurements=dict(OK_MEAS))
        self.assertNotIn(AA.decide(crec([trois], text=T, generation=dict(self.G115),
                                        asr=asr(T, "Oui, un, deux, trois. Il y a trois mangues.")))["state"], AA.ELIGIBLE)
        t = "Compte : une, deux, trois."
        une = F("phone_missing", expected="une /yn/", observed=[["del", "y", None]], measurements=dict(OK_MEAS))
        self.assertNotIn(AA.decide(crec([une], text=t, generation=dict(self.G115),
                                        asr=asr(t, "Compte une, deux, trois.")))["state"], AA.ELIGIBLE)
        t = "Trois côtés, c’est un triangle."
        self.assertNotIn(AA.decide(crec([un()], text=t, generation=dict(self.G115),
                                        asr=asr(t, "Trois côtés, c'est un triangle.")))["state"], AA.ELIGIBLE)

    def test_transcriber_different_number_still_blocks(self):
        wd = F("word_substituted", expected="deux", observed="douze")
        self.assertNotIn(AA.decide(crec([deux(), wd], text=T, generation=dict(self.G115),
                                        asr=asr(T, "Oui, un, deux, trois. Il y a trois mangues.")))["state"], AA.ELIGIBLE)

    def test_11_unchanged_and_needs_no_asr(self):
        d = AA.decide(crec([deux()], text=T))
        self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED")
        self.assertNotIn("countingEvidence", d)
        self.assertFalse(any("asr_confirmed" in n for n in d["notes"]))
        # an ASR record that would fail confirmation does not matter at 1.1
        d = AA.decide(crec([deux()], text=T, asr=asr(T, "Oui, un, de, trois.")))
        self.assertEqual(d["state"], "OWNER_POLICY_ACCEPTED")


class Ledger(unittest.TestCase):
    def test_missing_or_altered_ledger(self):
        bad = [None, {}, dict(OC, sha256="0" * 64), dict(OC, rows=[row(E89)]),
               dict(OC, rows=[row(E89), row(C03, decision="incorrect")]),
               dict(OC, rows=[row(E89), row(C03, coverage=0.9)]),
               dict(OC, rows=[row(E89), row(C03, pageSha256="0" * 64)]),
               dict(OC, rows=[row(E89), row(C03, decidedBy="agent")]),
               dict(OC, rows=[row(E89), row(C03, ref="MED2-X@1")])]
        for oc in bad:
            self.assertIsNone(AA.valid_owner_counting(oc))
            self.assertNotIn(AA.decide(crec([deux()], ownerCounting=oc))["state"], AA.ELIGIBLE)
            self.assertNotIn(AA.decide(crec([un(), deux()], sha=E89, ownerCounting=oc))["state"], AA.ELIGIBLE)

    def test_real_ledger_pinned(self):
        if not REAL_LEDGER.is_file():
            raise unittest.SkipTest("owner ledger not on this machine")
        b = REAL_LEDGER.read_bytes()
        oc = {"file": str(REAL_LEDGER), "sha256": hashlib.sha256(b).hexdigest(),
              "rows": [json.loads(x) for x in b.decode().splitlines() if x.strip()]}
        self.assertEqual(AA.valid_owner_counting(oc), set(AA.OWNER_COUNTING_DECIDED))


class TD80(unittest.TestCase):
    def test_phrases_are_numeral_context(self):
        for t in ("Prends une seule graine.", "Range-les une à une.", "Une par une, pose les perles.", "Prends-les un à un.",
                  "Il n’y a qu’un chat.", "Un grain chacun.", "L’un après l’autre, les enfants passent."):
            w = "une" if "une" in t.lower() else "un"
            self.assertTrue(AA._numeral_context(w, t), t)
        self.assertFalse(AA._numeral_context("un", "Regarde un chat sous la table."))

    def test_td80_edit_is_number_defect(self):
        f = F("phone_missing", expected="une /yn/", observed=[["del", "y", None]], measurements=dict(OK_MEAS))
        d = AA.decide(rec([f], text="Prends une seule graine.", ownerGeneralApproval=OGA, regenExhausted=True))
        self.assertNotIn(d["state"], AA.ELIGIBLE)


class Builder(unittest.TestCase):
    def test_policy_version(self):
        # 2.6.0 (TD-86) keeps every 2.5 counting rule; this file's tests pin that behaviour
        self.assertTrue(AA.POLICY_VERSION.startswith("teka-audio-acceptance/2.6."))

    def test_builder_refuses_altered_ledger(self):
        import importlib.util
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
        p = Path(__file__).resolve().parents[1] / "scripts" / "acceptance_state_09a1.py"
        spec = importlib.util.spec_from_file_location("asb", p)
        asb = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(asb)
        with tempfile.TemporaryDirectory() as td:
            led = Path(td) / "decisions.jsonl"
            led.write_text("".join(json.dumps(r) + "\n" for r in (row(E89), row(C03))))   # right rows, other bytes
            with self.assertRaises(SystemExit) as cm:
                asb.run(Path(td) / "out", owner_counting=led, ev=Path(td))
            self.assertIn("pinned", str(cm.exception))
            led.write_text(json.dumps(dict(row(E89), decidedBy="agent")) + "\n")
            with self.assertRaises(SystemExit):
                asb.run(Path(td) / "out", owner_counting=led, ev=Path(td))
        with self.assertRaises(SystemExit):
            asb.main(["--out", "x", "--no-corrections", "--owner-counting", "y"])     # needs --owner-policy + index

    def test_asr_tokens_index(self):
        import importlib.util
        p = Path(__file__).resolve().parents[1] / "scripts" / "asr_tokens_09a2.py"
        spec = importlib.util.spec_from_file_location("at", p)
        at = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(at)
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            (td / "results.json").write_text(json.dumps({"items": [
                {"sha256": "a" * 64, "evidenceKey": "aa11", "text": "Oui : un, deux."},
                {"sha256": "b" * 64, "evidenceKey": "bb22", "text": "x"},
                {"sha256": "c" * 64, "evidenceKey": "cc33", "text": "y"}]}))
            toks = [{"w": "Oui,", "start": 0, "end": 0.2, "p": 0.9}, {"w": "1,", "start": 0.2, "end": 0.4, "p": 0.95},
                    {"w": "deux.", "start": 0.4, "end": 0.7, "p": 0.97}]
            for root, key, sha, tk in (("r1", "aa11", "a" * 64, toks), ("r2", "aa11", "a" * 64, toks),
                                       ("r1", "bb22", "f" * 64, toks),                  # names another file: ignored
                                       ("r1", "cc33", "c" * 64, toks), ("r2", "cc33", "c" * 64, toks[:1])):
                d = td / root / "evidence" / key[:2]
                d.mkdir(parents=True, exist_ok=True)
                (d / (key + ".json")).write_text(json.dumps({"item": {"sha256": sha}, "asr": {"tokens": tk}}))
            idx = at.build([td / "results.json"], [td / "r1", td / "r2"])
        self.assertEqual(sorted(idx), ["a" * 64, "c" * 64])
        r = idx["a" * 64]["aa11"]
        self.assertEqual(r["refWords"], ["oui", "un", "deux"])
        self.assertEqual([t["norm"] for t in r["tokens"]], [["oui"], ["un"], ["deux"]])
        self.assertNotIn("conflict", r)
        self.assertTrue(idx["c" * 64]["cc33"]["conflict"])
        self.assertEqual(AA.asr_confirmation("deux", r)["occurrences"][0]["asrWord"], "deux.")
        self.assertIsNone(AA.asr_confirmation("deux", idx["c" * 64]["cc33"]))

    def test_generation_index(self):
        import importlib.util
        p = Path(__file__).resolve().parents[1] / "scripts" / "generation_index_09a2.py"
        spec = importlib.util.spec_from_file_location("gi", p)
        gi = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(gi)
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            (td / "reg.tsv").write_text("ref\tsha256\tsourceKind\tvoice\tlengthScale\n"
                                        "SND-1@1\t%s\tpiper-tts\t%s\t1.1\nSND-2@1\t%s\tpiper-tts\tv2\t1.1\n"
                                        % ("a" * 64, GEN["voice"], "b" * 64))
            (td / "s" / "provenance").mkdir(parents=True)
            prov = {"schema": "teka-v2-audio-provenance/1", "output": {"sha256": "b" * 64},
                    "engine": {"provider": "piper", "modelSha256": "m", "speaker": None},
                    "settings": {"voice": "v3", "lengthScale": 1.1}, "input": {"narrationMarkup": "x"},
                    "plan": {"segments": [{"words": [{"display": "Deux", "espeak": "dø", "final": "dˈø", "rule": None}]}]}}
            (td / "s" / "provenance" / ("b" * 64 + ".json")).write_text(json.dumps(prov))
            idx = gi.build(td / "reg.tsv", [td])
        self.assertEqual(idx["a" * 64]["provider"], "piper")
        self.assertTrue(AA.counting_voice_ok(idx["a" * 64]))
        self.assertTrue(idx["b" * 64].get("conflict"))          # registry v2 vs provenance v3
        self.assertEqual(idx["b" * 64]["planOverrides"], ["deux"])
        self.assertFalse(AA.counting_voice_ok(idx["b" * 64]))


if __name__ == "__main__":
    unittest.main()
