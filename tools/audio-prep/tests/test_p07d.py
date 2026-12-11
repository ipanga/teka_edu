"""Phase 07-D: pronunciation lexicon + rule registry + narration markup (pure text -> SSML/phoneme markup).

The pure tests need no voice and no espeak: they run on the host (python3 -m unittest tests.test_p07d) and in the
toolbox container. Voice-dependent examples run only in the container.
"""
import json
import os
from pathlib import Path
import re
import unittest
import xml.etree.ElementTree as ET

from teka_audio import markup as M
from teka_audio import rules as R
from tests.helpers import needs_voice, planner, word_final

CONFIG = Path(__file__).resolve().parent.parent / "config"
REG = json.loads((CONFIG / "pronunciation-rules.json").read_text(encoding="utf-8"))
LEX = json.loads((CONFIG / "lexicon.json").read_text(encoding="utf-8"))
EV = Path(os.environ.get("TEKA_EVIDENCE_ROOT", "/ev"))


def example_markup(ex):
    return ex["markup"] if "markup" in ex else M.auto_markup(ex["text"])


def find_word(words, display, occurrence=1):
    hits = [w for w in words if w["display"] == display]
    if len(hits) < occurrence:
        raise AssertionError("word %r (occurrence %d) not found in %r" % (display, occurrence, [w["display"] for w in words]))
    return hits[occurrence - 1]


class Registry(unittest.TestCase):
    def test_versions_are_recorded(self):
        v = M.versions()
        self.assertEqual(v["lexiconVersion"], LEX["version"])
        self.assertEqual(v["rulesVersion"], REG["version"])
        self.assertRegex(v["lexiconSha256"], r"^[0-9a-f]{64}$")
        self.assertRegex(v["rulesSha256"], r"^[0-9a-f]{64}$")

    def test_every_code_rule_is_registered_with_justification_and_citation(self):
        for r in R.RULES:
            self.assertIn(r.id, REG["rules"], r.id)
            e = REG["rules"][r.id]
            self.assertTrue(e["justification"].strip(), r.id)
            self.assertTrue(e["citations"], r.id)
            self.assertTrue(e["examples"], r.id + " has no executable example")

    def test_citation_keys_resolve_to_urls(self):
        for rid, e in REG["rules"].items():
            for c in e["citations"]:
                if re.fullmatch(r"(OQLF|TLFI|LAROUSSE|SSML)-[A-Z0-9.-]+", c):
                    self.assertIn(c, REG["citations"], "%s cites unknown key %s" % (rid, c))
                else:
                    self.assertTrue(c.startswith(("OWN-", "owner", "config/", "TEKA_", "Phase", "evidence", "https://")),
                                    "%s: unrecognised citation %r" % (rid, c))
        for k, url in REG["citations"].items():
            self.assertTrue(url.startswith("https://"), k)

    def test_lexicon_entries_justified(self):
        for w, e in LEX["entries"].items():
            self.assertTrue(e["phonemes"] and e["justification"] and e["citations"], w)
        self.assertEqual(set(LEX["letterNames"]["ipa"]), set("abcdefghijklmnopqrstuvwxyz"))


def _name_ref_approved(word):
    import json as _j
    from pathlib import Path as _P
    cfg = _j.loads((_P(__file__).resolve().parents[1] / "config" / "name-references.json").read_text(encoding="utf-8"))
    ents = cfg.get("entries") or cfg.get("names") or []
    if isinstance(ents, dict):
        ents = [dict(v, name=k) for k, v in ents.items()]
    return any(str(e.get("form") or e.get("name") or "").lower() == word.lower() and
               str(e.get("status", "")).startswith("approved") for e in ents)


class RegistryExamples(unittest.TestCase):
    """Every example in config/pronunciation-rules.json is executed (pure layer)."""

    def test_all_pure_examples(self):
        n = 0
        for rid, e in REG["rules"].items():
            for ex in e["examples"]:
                if ex.get("needsVoice"):
                    continue
                with self.subTest(rule=rid, example=ex):
                    mk = example_markup(ex)
                    grade = ex.get("grade", "GS")
                    toks, words, bounds = M.analyse(mk, grade)
                    if "word" in ex:
                        w = find_word(words, ex["word"], ex.get("occurrence", 1))
                        want = ex.get("expectRule", rid)
                        if ex.get("gatedExample") and _name_ref_approved(ex["word"]):
                            # 09-A.1: the owner approved the name references (export 2109f28d); a gated example now fires
                            want = rid
                        self.assertEqual(w["rule"], want)
                        if "expect" in ex:
                            self.assertEqual(w["phonemes"], ex["expect"])
                    if "slot" in ex:
                        self.assertIn(ex["slot"], [w["annotation"]["soundId"] for w in words
                                                   if w["annotation"] and "soundId" in w["annotation"]])
                    if "imitation" in ex:
                        self.assertTrue(find_word(words, ex["imitation"])["imitation"])
                    if "pause" in ex:
                        self.assertIn(("explicit", ex["pause"]), [(k, ms) for k, _, ms in bounds.values()])
                    if "pauseKinds" in ex:
                        from teka_audio.plan import SPLIT_KINDS
                        order = [w["i"] for w in words]
                        kinds = [bounds[(a, b)][0] for a, b in zip(order, order[1:])]
                        self.assertEqual([k for k in kinds if k in SPLIT_KINDS], ex["pauseKinds"])
                    n += 1
        self.assertGreaterEqual(n, 40)


class PlusIsContextual(unittest.TestCase):
    """« plus » is never one universal rule (owner OWN-2026-12-08-PLUS-NOT-GENERAL)."""

    def forms(self, text):
        _, words, _ = M.analyse(M.auto_markup(text), "GS")
        return [(w["rule"], w["phonemes"]) for w in words if w["display"].lower() == "plus"]

    def test_four_forms_in_context(self):
        self.assertEqual(self.forms("Il y a plus de bananes."), [("PLUS-DE-QUANTITY", "plˈys")])
        self.assertEqual(self.forms("Il n’y a plus de bananes."), [("PLUS-NEG", "ply")])
        self.assertEqual(self.forms("Il est plus amusant."), [("PLUS-V", "plyz")])
        self.assertEqual(self.forms("Il n’y en a plus."), [("PLUS-NEG", "plyː")])

    def test_all_three_surface_forms_exist_and_no_single_rule_dominates(self):
        texts = ["Il y a plus de bananes.", "Il n’y a plus de bananes.", "Il est plus amusant.", "Il est plus grand.",
                 "Deux plus trois.", "Moi non plus.", "Il est plus ou moins content.", "Il y en a plus."]
        got = [f for t in texts for f in self.forms(t)]
        bases = {p.replace("ˈ", "").replace("ː", "") for _, p in got}
        self.assertEqual(bases, {"ply", "plys", "plyz"})
        self.assertGreaterEqual(len({r for r, _ in got}), 6)


class Markup(unittest.TestCase):
    def test_auto_markup_letter_vs_phoneme_vs_imitation(self):
        self.assertEqual(M.auto_markup("Quel nom commence par le son « sss » ?"),
                         "Quel nom commence par le son « {phoneme:s} » ?")
        self.assertEqual(M.auto_markup("« ch » fait « chut »."), "« {phoneme:ʃ} » fait « chut ».")
        self.assertEqual(M.auto_markup("Touche la lettre R en capitale."), "Touche la lettre {lettre:R} en capitale.")
        self.assertEqual(M.auto_markup("Touche la lettre a en minuscule."), "Touche la lettre {lettre:a} en minuscule.")
        self.assertEqual(M.auto_markup("Chaque lettre a deux formes."), "Chaque lettre a deux formes.")
        self.assertEqual(M.auto_markup("Il va à la maison."), "Il va à la maison.")
        self.assertEqual(M.auto_markup("Il dit : « miaou, miaou ! »."), "Il dit : « {imitation:miaou, miaou !} ».")
        self.assertEqual(M.auto_markup("Qui fait « cot-cot » ?"), "Qui fait « {imitation:cot-cot} » ?")

    def test_strip_returns_display_text(self):
        for t in ["Quel nom commence par le son « sss » ?", "On revoit quatre lettres : M, L, S et R.",
                  "Il dit : « miaou, miaou ! ».", "« ch » fait « chut »."]:
            self.assertEqual(M.strip(M.auto_markup(t)), t)

    def test_invalid_markup_refused(self):
        for bad in ["{lettre:RR}", "{phoneme:z}", "{pause:5}", "{ipa:plys}", "{son:chat}", "{voix:x}", "texte {"]:
            with self.assertRaises(M.MarkupError, msg=bad):
                M.parse(bad)

    def test_phoneme_is_never_spelled_letter_name(self):
        ssml = M.to_ssml(M.auto_markup("Le son « sss » siffle comme un serpent."), "GS")
        self.assertIn('teka:slot/phoneme.s.sustained', ssml)
        self.assertNotIn("ɛs", ssml)          # no letter name [ɛs]
        self.assertNotIn(">sss<", ssml)       # the spelling is not handed to the voice
        ssml = M.to_ssml(M.auto_markup("Touche la lettre S en capitale."), "GS")
        self.assertIn('interpret-as="characters"', ssml)
        self.assertIn('ph="ˈɛs"', ssml)
        self.assertNotIn("teka:slot", ssml)

    def test_real_sound_vs_imitation_distinct(self):
        ssml = M.to_ssml("Écoute : {son:animal.chat} Et maintenant la voix : « {imitation:miaou} ».", "PS")
        self.assertIn('<audio src="teka:sound/animal.chat" teka:kind="real-sound">', ssml)
        self.assertIn('<say-as interpret-as="teka:voice-imitation">miaou</say-as>', ssml)

    def test_ssml_well_formed_and_breaks_follow_grade_policy(self):
        pol = json.loads((CONFIG / "pauses.json").read_text(encoding="utf-8"))
        for g in ("PS", "MS", "GS"):
            ssml = M.to_ssml(M.auto_markup("Dis chaque nom : les sandales, la chemise, le pantalon. Bravo !"), g, 80)
            root = ET.fromstring(ssml)
            breaks = [b.get("time") for b in root.iter("{http://www.w3.org/2001/10/synthesis}break")]
            self.assertEqual(breaks, ["%dms" % pol["grades"][g][k] for k in ("colon", "enumeration", "enumeration", "sentence")])

    def test_numbers_and_quantities(self):
        ssml = M.to_ssml("Oui : trois points et trois poussins vont avec le 3 ; cinq points et cinq tomates vont avec le 5.", "MS")
        ET.fromstring(ssml)
        self.assertIn('<sub alias="trois">3</sub>', ssml)
        self.assertIn('ph="sˈɛ̃kː" teka:rule="NUM-CINQ-SIX-DIX-HUIT">cinq</phoneme> <teka:w', ssml)
        self.assertIn('ph="sˈɛ̃k" teka:rule="NUM-CINQ-SIX-DIX-HUIT">5</phoneme>.', ssml)

    def test_quoted_expression_pauses(self):
        _, words, bounds = M.analyse("Écoute : « sable » commence aussi par « {phoneme:s} ».", "GS")
        kinds = [k for k, _, _ in bounds.values()]
        self.assertEqual(kinds, ["colon", "quote", "none", "none", "quote"])

    def test_elision_kept_as_written(self):
        ssml = M.to_ssml("Écoute l’histoire. Il n’y a plus d’eau.", "PS")
        self.assertIn("l’histoire", ssml)
        self.assertIn("d’eau", ssml)

    def test_deterministic(self):
        mk = M.auto_markup("Oui : neuf cailloux. Neuf, c’est plus que huit et plus que six.")
        self.assertEqual(M.to_ssml(mk, "GS"), M.to_ssml(mk, "GS"))
        self.assertEqual(M.markup_sha(mk), M.markup_sha(mk))


@needs_voice
class VoiceMarkupPlan(unittest.TestCase):
    def test_voice_examples(self):
        for rid, e in REG["rules"].items():
            for ex in e["examples"]:
                if not ex.get("needsVoice"):
                    continue
                with self.subTest(rule=rid):
                    src = {"mediaRef": ex["mediaRef"]} if ex.get("mediaRef") else None
                    p = planner().build_markup("t", example_markup(ex), ex.get("grade", "GS"), src)
                    rules = [r["rule"] for r in p["rulesApplied"] if r["word"] == ex["word"]]
                    self.assertIn(rid, rules)
                    if "expect" in ex:
                        self.assertEqual(word_final(p, ex["word"]), ex["expect"])

    def test_scoped_forbidden_liaison_only_for_listed_media(self):
        mk = M.auto_markup("Oui, ce ballon est grand et rond.")
        on = planner().build_markup("t", mk, "MS", {"mediaRef": "MED2-P04-VOICE-MS-0910-1-POS@9"})
        off = planner().build_markup("t", mk, "MS", {"mediaRef": "MED2-OTHER@1"})
        none = planner().build_markup("t", mk, "MS")
        self.assertEqual(word_final(on, "grand"), "ɡʁˈɑ̃")
        self.assertEqual(word_final(off, "grand"), word_final(none, "grand"))
        self.assertNotIn("LIAISON-FORBIDDEN-SCOPED", [r["rule"] for r in off["rulesApplied"]])

    def test_plan_records_markup_and_versions(self):
        p = planner().build_markup("t", M.auto_markup("On revoit quatre lettres : M, L, S et R."), "GS")
        self.assertEqual(p["displayText"], "On revoit quatre lettres : M, L, S et R.")
        self.assertEqual(p["pronunciation"]["rulesVersion"], REG["version"])
        self.assertEqual(word_final(p, "S"), "ˈɛs")
        self.assertEqual([s["kind"] for s in p["segments"] if s["type"] == "pause"],
                         ["colon", "enumeration", "enumeration", "micro"])

    def test_phoneme_slot_and_imitation_in_plan(self):
        p = planner().build_markup("t", M.auto_markup("« sss » siffle. Il dit : « miaou ! »."), "PS")
        slot = [s for s in p["segments"] if s["type"] == "recording_slot"][0]
        self.assertEqual(slot["soundId"], "phoneme.s.sustained")
        self.assertTrue(slot["nature"].startswith("phoneme"))
        self.assertTrue(any(s.get("imitation") for s in p["segments"] if s["type"] == "speech"))

    def test_explicit_pause(self):
        p = planner().build_markup("t", "Écoute : natte,{pause:450} patte.", "MS")
        self.assertIn({"type": "pause", "ms": 450, "kind": "explicit", "reason": "markup {pause:450}"}, p["segments"])

    def test_provenance_carries_versions_and_hashes(self):
        from tests.helpers import provider_and_profile
        from teka_audio.render import check_provenance, render
        prov_, prof = provider_and_profile()
        p = planner().build_markup("t", "Oui, ici il y a plus de bananes.", "PS")
        data, prov = render(p, prov_, prof, "t", "test")
        self.assertEqual(check_provenance(prov, data), [])
        self.assertEqual(prov["pronunciation"]["lexiconVersion"], LEX["version"])
        self.assertRegex(prov["input"]["textSha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(prov["input"]["markupSha256"], M.markup_sha("Oui, ici il y a plus de bananes."))


class LedgerD(unittest.TestCase):
    def test_07c_import_zero_mismatches(self):
        from teka_audio import ledger_d
        import tempfile
        here = Path(__file__).resolve()
        docs = Path("/repo-docs") if Path("/repo-docs/v2-phase07c").exists() else \
            (here.parents[3] / "docs" if len(here.parents) > 3 else Path("/nonexistent"))
        if not (EV / "phase07d/owner-input").exists() or not (docs / "v2-phase07c/audio").exists():
            self.skipTest("evidence or docs not available")
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "docs").symlink_to(docs)
            led = ledger_d.build(t, EV)
        imp = led["imports"][-1]
        self.assertEqual(imp["exportSha256"], ledger_d.EXPORT_SHA)
        self.assertEqual(imp["hashMismatches"], [])
        self.assertEqual(imp["counts"], {"accepter": 5, "refuser": 5})
        by = {d["sampleId"]: d["decision"] for d in led["decisions"] if d["import"] == imp["id"]}
        for s in ("H-CARD-CHAT-chat-c3", "H-CARD-POULE-poule-c1", "H-CARD-POUSSIN-poussin-c1", "H-CARD-COQ-coq-c2",
                  "I-PS-POS-OQLF-07c"):
            self.assertEqual(by[s], "accepter", s)
        for s in ("H-CARD-CHAT-chat-c1", "H-CARD-CHAT-chat-c2", "H-CARD-POULE-poule-c2", "H-CARD-POULE-poule-c3",
                  "H-CARD-COQ-coq-c1"):
            self.assertEqual(by[s], "refuser", s)
        self.assertEqual({r["difference"] for r in led["formatBlindTestRound2"]["rows"]}, {"aucune"})


if __name__ == "__main__":
    unittest.main()
