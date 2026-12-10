"""Phase 08.2: French speech control. Host-runnable tests (pure) + container tests (needs_voice).

Host:      cd tools/audio-prep && python3 -m unittest tests.test_p082
Container: tools/audio-prep/run-tests.sh <label>
Owner regression fixtures come from the real Phase 08 owner export (config/plus-owner-statements.json).
"""
import json
from pathlib import Path
import tempfile
import unittest

from teka_audio import markup as M
from teka_audio import plusctx as PC
from teka_audio import rules as R
from teka_audio.phonctl import (PhonemeControlError, encode_ids, occurrence_id_spans, units,
                                verify_segment_decisions)
from teka_audio.store import AppendOnlyStore, StoreError
from teka_audio.versions import AmbiguousRef, VersionConflict, VersionRegistry
from tests.helpers import IN_CONTAINER, needs_voice, planner, provider_and_profile

CONFIG = Path(__file__).resolve().parent.parent / "config"
STATEMENTS = json.loads((CONFIG / "plus-owner-statements.json").read_text(encoding="utf-8"))
EV = Path("/ev") if Path("/ev/phase08").exists() else Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
DEFAULT_MAP = {"^": [1], "_": [0], "$": [2], " ": [3], ",": [8], ".": [10], "p": [28], "l": [24], "y": [37], "s": [31],
               "z": [38], "ˈ": [120], "ː": [122], "a": [14], "ɪ": [74]}


def plus_words(text):
    _, words, _ = M.analyse(M.auto_markup(text), "GS")
    return [(w["rule"], w["phonemes"]) for w in words if w["display"].lower() == "plus"]


def base(ph):
    return "".join(c for c in (ph or "") if c not in "ˈˌː-")


class OwnerPlusStatements(unittest.TestCase):
    """Every owner « plus » statement of the 08 export is a regression fixture: the p082 rules request the stated form
    at every occurrence it covers (pure rule layer, no voice)."""

    def test_twenty_statements_imported(self):
        self.assertEqual(len(STATEMENTS["statements"]), 20)
        forms = sorted(s["statedForm"] for s in STATEMENTS["statements"])
        self.assertEqual(forms.count("ply"), 2)
        self.assertEqual(forms.count("plys"), 18)

    def test_rules_request_the_owner_form(self):
        for s in STATEMENTS["statements"]:
            with self.subTest(item=s["where"]):
                got = [base(ph) for _, ph in plus_words(s["text"])]
                self.assertEqual(len(got), s["plusOccurrences"])
                self.assertTrue(all(g == s["statedForm"] for g in got), (s["text"], got, s["statedForm"]))

    def test_policy_agrees_with_owner(self):
        for s in STATEMENTS["statements"]:
            for k, n, ctx in PC.occurrences(s["text"]):
                c = PC.classify(ctx, k)
                with self.subTest(item=s["where"], occurrence=n):
                    self.assertEqual(PC.expected(c["class"], c["features"]), s["statedForm"])

    def test_no_comment_regeneration_is_not_a_plus_item(self):
        other = {o["where"]: o for o in STATEMENTS["otherDecisions"]}
        o = other["MED2-P04-VOICE-GS-0918-A3-PROMPT@1:original"]
        self.assertEqual((o["decision"], o["comment"], o["plusOccurrences"]), ("a_regenerer", "", 0))


class PlusContexts(unittest.TestCase):
    def test_classes_and_forms(self):
        cases = [("Deux plus trois, ça fait cinq.", "addition", "plys"),
                 ("Oka ne bouge plus.", "negation", "ply"),
                 ("Awa n’est plus à la maison.", "negation", "plyz"),
                 ("Il y a plus de bananes.", "quantity_de", "plys"),
                 ("Touche le groupe qui a le plus de coquillages.", "superlative_quantity_de", "plys"),
                 ("Six, c’est plus que trois.", "comparison_que", "plys"),
                 ("Le groupe qui a un citron en plus en a davantage.", "locution", "plys"),
                 ("Il y en a plus en bas.", "davantage_before_function_word", "plys"),
                 ("Bravo : quatre mangues serrées, c’est le plus.", "superlative_final", "plys"),
                 ("Il en faut plus.", "davantage_final", "plys"),
                 ("Le plus petit nombre.", "comparative_consonant", "ply"),
                 ("C’est le plus amusant.", "comparative_liaison", "plyz"),
                 ("Il est plus ou moins content.", "plus_ou_moins", "plyz"),
                 ("Moi non plus.", "fixed_ply", "ply"),
                 ("Elle ne voit plus André.", "proper_noun", "ply"),
                 ("Maintenant, Oka fait de plus grands sauts.", "comparative_consonant", "ply"),
                 ("Le groupe qui prend le plus de place n’a pas forcément le plus de coquillages.",
                  "superlative_quantity_de", "plys"),
                 # p082.2 (fresh review): « pas plus de / que » follow the quantity / comparison classes
                 ("Il n’y a pas plus de pommes ici.", "quantity_de", "plys"),
                 ("Ce n’est pas plus que trois.", "comparison_que", "plys"),
                 ("Il n’est pas plus grand que toi.", "pas_plus_comparative", "ply"),
                 ("Il en faut trois, pas plus.", "pas_plus_comparative", "plys")]
        for text, cls, form in cases:
            with self.subTest(text=text):
                k, _, ctx = PC.occurrences(text)[-1]
                c = PC.classify(ctx, k)
                self.assertEqual(c["class"], cls)
                self.assertEqual(PC.expected(c["class"], c["features"]), form)
                self.assertEqual(base(plus_words(text)[-1][1]), form)

    def test_no_global_replacement(self):
        # three forms in one text: the decision is per occurrence
        got = [base(p) for _, p in plus_words("Il n’y en a plus, mais ici il y a plus de pommes, et c’est plus amusant.")]
        self.assertEqual(got, ["ply", "plys", "plyz"])

    def test_every_policy_rule_exists(self):
        for cls, e in PC.POLICY["classes"].items():
            if e["rule"]:
                self.assertIn(e["rule"], R.RULES_BY_ID, cls)


class PhonemeIds(unittest.TestCase):
    def test_encoding_matches_piper_algorithm(self):
        ids, us, owner = encode_ids("plˈys.", DEFAULT_MAP)
        self.assertEqual(ids, [1, 0, 28, 0, 24, 0, 120, 0, 37, 0, 31, 0, 10, 0, 2])
        self.assertEqual(us, ["p", "l", "ˈ", "y", "s", "."])
        self.assertEqual([o for o in owner if o is not None], [0, 1, 2, 3, 4, 5])

    def test_unknown_symbol_refused_not_dropped(self):
        with self.assertRaises(PhonemeControlError):
            encode_ids("plʤys", DEFAULT_MAP)

    def test_vowel_cluster_merge(self):
        self.assertEqual(units("aɪa", [["a", "ɪ"]]), ["aɪ", "a"])

    def test_discarded_override_detected(self):
        seg = {"phonemes": "il i a ply də bənˈan.", "words": [
            {"display": "il", "final": "il", "rule": None, "offset": 0},
            {"display": "y", "final": "i", "rule": None, "offset": 3},
            {"display": "a", "final": "a", "rule": None, "offset": 5},
            {"display": "plus", "final": "plˈys", "rule": "PLUS-DE-QUANTITY", "offset": 7},
            {"display": "de", "final": "də", "rule": None, "offset": 12},
            {"display": "bananes", "final": "bənˈan", "rule": None, "offset": 15}]}
        self.assertEqual(len(verify_segment_decisions(seg)["discarded"]), 1)
        seg["phonemes"] = "il i a plˈys də bənˈan."
        self.assertEqual(verify_segment_decisions(seg), {"checked": 1, "discarded": [], "unplaced": []})

    def test_requested_ply_not_satisfied_by_encoded_plys(self):
        # fresh review 2026-12-10: the earlier substring search let a requested « ply » pass when « plys » was encoded
        seg = {"phonemes": "a plys pa.", "words": [
            {"display": "a", "final": "a", "rule": None, "offset": 0},
            {"display": "plus", "final": "ply", "rule": "PLUS-C", "offset": 2},
            {"display": "pas", "final": "pa", "rule": None, "offset": 7}]}
        self.assertEqual(len(verify_segment_decisions(seg)["discarded"]), 1)
        ids, _, owner = encode_ids(seg["phonemes"], DEFAULT_MAP)
        sp = occurrence_id_spans(seg, owner, None, lambda w: w["display"] == "plus")
        self.assertIsNone(sp[0]["idFirst"])  # never the span of a partial token / another word
        seg["phonemes"] = "a ply pa."
        self.assertEqual(verify_segment_decisions(seg), {"checked": 1, "discarded": [], "unplaced": []})
        ids, _, owner = encode_ids(seg["phonemes"], DEFAULT_MAP)
        sp = occurrence_id_spans(seg, owner, None, lambda w: w["display"] == "plus")
        self.assertEqual([ids[k] for k in range(sp[0]["idFirst"], sp[0]["idLast"] + 1)], [28, 0, 24, 0, 37])

    def test_position_enforced_plys_a_ply(self):
        # p083 (independent review m1): the ruled first « plus » must not match the later token of the same form
        seg = {"phonemes": "plys a ply.", "words": [
            {"display": "plus", "final": "ply", "rule": "PLUS-C", "offset": 0},
            {"display": "a", "final": "a", "rule": None, "offset": 5},
            {"display": "plus", "final": "ply", "rule": "PLUS-C", "offset": 7}]}
        v = verify_segment_decisions(seg)
        self.assertEqual([d["offset"] for d in v["discarded"]], [0])
        ids, _, owner = encode_ids(seg["phonemes"], DEFAULT_MAP)
        sp = occurrence_id_spans(seg, owner, None, lambda w: w["display"] == "plus")
        self.assertIsNone(sp[0]["idFirst"])
        self.assertIsNotNone(sp[1]["idFirst"])

    def test_unplaceable_unruled_word_and_extra_token_refused(self):
        seg = {"phonemes": "a pa.", "words": [{"display": "a", "final": "o", "rule": None, "offset": 0},
                                              {"display": "pas", "final": "pa", "rule": None, "offset": 2}]}
        self.assertEqual(verify_segment_decisions(seg)["unplaced"], [{"display": "a", "final": "o", "offset": 0},
                                                                     {"token": "a"}])
        seg = {"phonemes": "a pa ʁjˈɛ̃.", "words": [{"display": "a", "final": "a", "rule": None, "offset": 0},
                                                     {"display": "pas", "final": "pa", "rule": None, "offset": 2}]}
        self.assertEqual(verify_segment_decisions(seg)["unplaced"], [{"token": "ʁjˈɛ̃"}])

    def test_glued_hiatus_token_and_commas(self):
        seg = {"phonemes": "ɑ̃ɑ̃bˈa, plˈys.", "words": [
            {"display": "en", "final": "ɑ̃", "rule": None, "offset": 0},
            {"display": "en haut", "final": "ɑ̃bˈa", "rule": "X", "offset": 3},
            {"display": "plus", "final": "plˈys", "rule": "Y", "offset": 9}]}
        self.assertEqual(verify_segment_decisions(seg), {"checked": 2, "discarded": [], "unplaced": []})

    def test_hyphenated_word_spans_two_tokens(self):
        seg = {"phonemes": "ʁapˈɛl twˈa le plˈys.", "words": [
            {"display": "Rappelle-toi", "final": "ʁapˈɛl twˈa", "rule": "X", "offset": 0},
            {"display": "les", "final": "le", "rule": None, "offset": 13},
            {"display": "plus", "final": "plˈys", "rule": "Y", "offset": 17}]}
        self.assertEqual(verify_segment_decisions(seg), {"checked": 2, "discarded": [], "unplaced": []})

    def test_occurrence_id_span(self):
        seg = {"phonemes": "a plˈys.", "words": [{"display": "a", "final": "a", "rule": None, "offset": 0},
                                                {"display": "plus", "final": "plˈys", "rule": "X", "offset": 2}]}
        ids, _, owner = encode_ids(seg["phonemes"], DEFAULT_MAP)
        sp = occurrence_id_spans(seg, owner, None, lambda w: w["display"] == "plus")
        self.assertEqual([ids[k] for k in range(sp[0]["idFirst"], sp[0]["idLast"] + 1)], [28, 0, 24, 0, 120, 0, 37, 0, 31])


class VersionsAndImmutability(unittest.TestCase):
    """Review finding m5: one id@version names exactly one byte set."""

    def test_each_attempt_gets_its_own_version(self):
        reg = VersionRegistry()
        reg.observe("MED2-X@1", "a" * 64, "original")
        r1 = reg.allocate("MED2-X", "b" * 64, "attempt 1")
        r2 = reg.allocate("MED2-X", "c" * 64, "attempt 2")
        self.assertEqual((r1, r2), ("MED2-X@2", "MED2-X@3"))
        self.assertEqual(reg.allocate("MED2-X", "b" * 64), "MED2-X@2")  # identical bytes: same version
        with self.assertRaises(VersionConflict):
            reg.bind_existing("MED2-X@2", "c" * 64)

    def test_legacy_shared_version_is_ambiguous(self):
        reg = VersionRegistry()
        reg.observe("MED2-Y@2", "a" * 64, "phase08 a1")
        reg.observe("MED2-Y@2", "b" * 64, "phase08 a2")
        with self.assertRaises(AmbiguousRef):
            reg.resolve("MED2-Y@2")
        self.assertEqual(reg.allocate("MED2-Y", "c" * 64), "MED2-Y@3")

    def test_tool_keyed_on_ref_gets_exact_bytes(self):
        with tempfile.TemporaryDirectory() as d:
            reg = VersionRegistry(Path(d) / "versions.jsonl")
            store = AppendOnlyStore(Path(d) / "store")
            from hashlib import sha256
            refs = {}
            for k, data in enumerate((b"RIFF attempt one", b"RIFF attempt two")):
                h = sha256(data).hexdigest()
                store.put(data, {"output": {"sha256": h}, "assetKey": "MED2-Z", "createdAt": "t%d" % k})
                refs[reg.allocate("MED2-Z", h, "attempt %d" % (k + 1))] = data
            self.assertEqual(len(refs), 2)
            reg2 = VersionRegistry(Path(d) / "versions.jsonl")  # reloaded from the append-only file
            for ref, data in refs.items():
                got = (Path(d) / "store/audio" / (reg2.resolve(ref) + ".wav")).read_bytes()
                self.assertEqual(got, data)

    def test_historical_file_cannot_be_silently_replaced(self):
        with tempfile.TemporaryDirectory() as d:
            from hashlib import sha256
            store = AppendOnlyStore(d)
            data = b"original bytes"
            h = sha256(data).hexdigest()
            store.put(data, {"output": {"sha256": h}, "assetKey": "A", "createdAt": "1"})
            # the same name can only ever hold the same bytes; a tampered existing file is refused, never rewritten
            (Path(d) / "audio" / (h + ".wav")).write_bytes(b"tampered")
            with self.assertRaises(StoreError):
                store.put(data, {"output": {"sha256": h}, "assetKey": "A", "createdAt": "2"})
            self.assertEqual((Path(d) / "audio" / (h + ".wav")).read_bytes(), b"tampered")


class HistoricalStoresFailClosed(unittest.TestCase):
    """Fresh review 2026-12-10 item 4: every configured store is covered; an unknown / missing root fails closed."""

    def make(self, d, roots):
        cfg = Path(d) / "cfg.json"
        cfg.write_text(json.dumps({"version": "t", "roots": roots}), encoding="utf-8")
        return cfg

    def test_each_layout_is_checked(self):
        from teka_audio.selective import HistoricalIndex
        with tempfile.TemporaryDirectory() as d:
            ev = Path(d) / "ev"
            (ev / "flat").mkdir(parents=True)
            (ev / "st/audio").mkdir(parents=True)
            (ev / "bs/pkg1").mkdir(parents=True)
            a, b, c = "a" * 64, "b" * 64, "c" * 64
            (ev / "flat" / (a + ".wav")).write_bytes(b"1")
            (ev / "st/audio" / (b + ".wav")).write_bytes(b"2")
            (ev / "bs/pkg1" / (c + ".wav")).write_bytes(b"3")
            cfg = self.make(d, [{"path": "flat", "layout": "flat"}, {"path": "st", "layout": "store"},
                                {"path": "bs", "layout": "builder-store"}])
            idx = HistoricalIndex(ev, cfg)
            for h in (a, b, c):
                with self.assertRaises(StoreError):
                    idx.check(h)
            self.assertTrue(idx.check("d" * 64))

    def test_missing_root_or_unknown_layout_fails_closed(self):
        from teka_audio.selective import HistoricalIndex
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(StoreError):
                HistoricalIndex(d, self.make(d, [{"path": "nope", "layout": "flat"}]))
            (Path(d) / "x").mkdir()
            with self.assertRaises(StoreError):
                HistoricalIndex(d, self.make(d, [{"path": "x", "layout": "zip"}]))

    @unittest.skipUnless((EV / "phase08/audioqa/batch/results.json").exists(), "evidence not available")
    def test_real_config_covers_library_originals_and_candidates(self):
        from teka_audio.selective import HistoricalIndex
        idx = HistoricalIndex(EV)
        items = json.loads((EV / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]
        missing = [it["id"] for it in items if it["sha256"] not in idx.shas]
        self.assertEqual(missing, [], "library originals / 07-D.1 candidates not covered by any configured root")


@unittest.skipUnless((EV / "phase082/owner-export").exists(), "owner export not available")
class Ledger08Import(unittest.TestCase):
    def test_import_counts_and_hashes(self):
        from teka_audio.ledger_p082 import build
        parents = Path(__file__).resolve().parents
        repo = parents[3] if len(parents) > 3 else Path("/nonexistent")
        if not (repo / "docs/v2-phase07d/audio/decisions-ledger.json").exists():
            self.skipTest("repo docs not mounted")
        led = build(repo, EV)
        imp = led["imports"][-1]
        self.assertEqual(imp["counts"], {"accepter": 28, "a_regenerer": 21, "refuser": 6})
        self.assertEqual(imp["countsByUniqueFile"]["accepter"], 27)  # one file accepted twice (same bytes)
        self.assertEqual(imp["hashMismatches"], [])
        self.assertEqual(len(imp["ambiguousPageLabels"]), 2)
        carried = [d for d in led["decisions"] if d["import"] != "08-2026-12-10"]
        old = json.loads((repo / "docs/v2-phase07d/audio/decisions-ledger.json").read_text(encoding="utf-8"))
        self.assertEqual(carried, old["decisions"])  # previous decisions preserved verbatim


class FakeProvider:
    """Voice-free phonemizer stub: word -> phonemes, no liaison (enough to exercise the lingref call sites)."""
    LEX = {"marcher": "maʁʃˈe", "c'est": "sɛ", "avancer": "avɑ̃sˈe", "un": "œ̃", "pied": "pjˈe", "puis": "pɥˈi",
           "l'autre": "lˈotʁ", "premier": "pʁəmjˈe", "enfant": "ɑ̃fˈɑ̃", "le": "lə", "arrive": "aʁˈiv"}

    def phonemize(self, text):
        import re
        out = []
        for tok in re.findall(r"[\w'’]+|[.,;:!?]", text.replace("’", "'").lower()):
            out.append(self.LEX.get(tok, tok) if tok not in ".,;:!?" else tok)
        return [" ".join(out)]


class LingrefNoRVariantAfterErVerb(unittest.TestCase):
    """Fresh review of 08.1 round 2, item 1: engine-level exclusion, label independent, no voice needed."""

    def test_unclassified_label_gets_no_r_variant(self):
        from teka_audio.lingref import engine as E
        self.assertTrue(E._no_liaison_variant("LR-LIAISON-UNCLASSIFIED", "ʁ", ["a", "v", "ɑ̃", "s", "e"], "avancer"))
        self.assertFalse(E._no_liaison_variant("LR-LIAISON-OBLIG-ADJECTIVE", "ʁ", ["p", "ʁ", "ə", "m", "j", "e"],
                                               "premier"))

    def test_corpus_sentence_with_stub_planner(self):
        from teka_audio import lingref as L
        from teka_audio.plan import Planner
        ex = L.expect("Marcher, c’est avancer un pied, puis l’autre.", "MS", {"planner": Planner(FakeProvider())})
        w = [x for x in ex["words"] if x["surface"] == "avancer"][0]
        self.assertTrue(w["variants"])
        self.assertFalse(any("".join(v).endswith("eʁ") for v in w["variants"]), w["variants"])


@needs_voice
class ControlledSynthesisVoice(unittest.TestCase):
    def test_alignment_output_does_not_change_audio(self):
        from teka_audio.profiles import load_profile, make_provider
        from teka_audio.render import render
        prof = load_profile("siwis-07b-poc")
        a, b = make_provider(prof), make_provider(prof)
        a.enable_alignments()
        plan = planner().build_markup("t", M.auto_markup("Il y a plus de bananes."), "GS", None)
        da, pa = render(plan, a, prof, "t", "test")
        db, _ = render(plan, b, prof, "t", "test")
        self.assertEqual(da, db)
        sp = [t for t in pa["timeline"] if t["type"] == "speech"][0]
        self.assertTrue(sp["samplesPerId"] and len(sp["samplesPerId"]) == len(sp["phonemeIds"]))

    def test_forced_variants_reach_the_model(self):
        prov, prof = provider_and_profile()
        from teka_audio.render import render
        for form in ("ply", "plˈys", "plyz"):
            mk = "Il y a {ipa:%s|plus} de bananes." % form
            plan = planner().build_markup("t", mk, "GS", None)
            _, pv = render(plan, prov, prof, "t", "test")
            ids = [t for t in pv["timeline"] if t["type"] == "speech"][0]["phonemeIds"]
            want, _, _ = encode_ids(form, prov.cfg.phoneme_id_map, prov.cfg.vowel_clusters)
            core = want[2:-1]  # without BOS/PAD and EOS
            self.assertTrue(any(ids[k:k + len(core)] == core for k in range(len(ids))), form)

    def test_liaison_and_sentence_end(self):
        plan = planner().build_markup("t", M.auto_markup("C’est le plus amusant. Il y en a plus."), "GS", None)
        segs = [s["phonemes"] for s in plan["segments"] if s["type"] == "speech"]
        self.assertIn("plyz ", " | ".join(segs))      # liaison consonant stays on « plus », words stay separate
        self.assertTrue(segs[-1].endswith("plˈys."))  # sentence-final: [plys] + terminal punctuation kept

    def test_inversion_t_and_lexicon(self):
        from tests.helpers import word_final
        p = planner().build_markup("t", M.auto_markup("Où court-elle avec son pull ? Ding !"), "GS", None)
        self.assertIn("tɛl", word_final(p, "court-elle"))
        self.assertEqual(word_final(p, "pull"), "pˈyl")

    def test_before_et_liaison_dropped(self):
        from tests.helpers import word_final
        p = planner().build_markup("t", M.auto_markup("Le ballon est grand et rond."), "MS", None)
        self.assertFalse(base(word_final(p, "grand")).endswith("t"))


class SpeechStateModel(unittest.TestCase):
    def test_full_path_and_refusals(self):
        from teka_audio.speech_state import StateError, advance
        r = advance({}, "expectation_established", "speech")
        with self.assertRaises(StateError):
            advance(r, "audio_generated", "speech", "a" * 64)  # skipping intended_phonemes_verified
        r = advance(r, "intended_phonemes_verified", "speech")
        r = advance(r, "audio_generated", "speech", "a" * 64)
        with self.assertRaises(StateError):
            advance(r, "acoustic_pass", "speech", "a" * 64)  # only the verifier sets acoustic states
        with self.assertRaises(StateError):
            advance(r, "acoustic_pass", "verifier", "b" * 64)  # other bytes
        r = advance(r, "acoustic_uncertain", "verifier", "a" * 64)
        r = advance(r, "human_review_done", "owner-export-import", "a" * 64, decision="refuser")
        with self.assertRaises(StateError):
            advance(r, "production_approved", "owner", "a" * 64)  # refused bytes are never approved


class PlusGuards(unittest.TestCase):
    """Coordinator conditions for regeneration: phrase-final [ply] only as plyː; never [plyz] before a consonant/pause."""
    @staticmethod
    def fake_plan(text, final):
        o = text.index("plus")
        return {"segments": [{"type": "speech", "words": [{"display": "plus", "offset": o, "final": final}]}]}

    def test_guards(self):
        from teka_audio.selective import plus_guard_violations as G
        self.assertTrue(G(self.fake_plan("Oka ne bouge plus.", "ply"), "Oka ne bouge plus."))
        self.assertTrue(G(self.fake_plan("Oka ne bouge plus.", "plˈy"), "Oka ne bouge plus."))
        self.assertEqual(G(self.fake_plan("Oka ne bouge plus.", "plyː"), "Oka ne bouge plus."), [])
        self.assertTrue(G(self.fake_plan("Il est plus petit.", "plyz"), "Il est plus petit."))
        self.assertEqual(G(self.fake_plan("Il est plus petit.", "ply"), "Il est plus petit."), [])
        self.assertEqual(G(self.fake_plan("Il est plus amusant.", "plyz"), "Il est plus amusant."), [])


def _load_tool(name):
    import importlib.util
    path = Path(__file__).resolve().parents[3] / "docs/v2-phase08.2/tools" / name
    spec = importlib.util.spec_from_file_location(name.replace("-", "_").replace(".py", ""), path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@unittest.skipUnless((Path(__file__).resolve().parents[3] / "docs/v2-phase08.2/tools").exists() if
                     len(Path(__file__).resolve().parents) > 3 else False, "repo docs not mounted")
class StateModelWired(unittest.TestCase):
    """Fresh review 2026-12-10 item 5: real decision and binding records pass through teka_audio.speech_state."""
    SHA = "e" * 64

    def render(self, requested_ok=True):
        return {"sha256": self.SHA, "renderProblems": False,
                "occurrences": [{"occurrence": 1, "offset": 3, "policyForm": "plys", "requestEqualsPolicy": requested_ok}]}

    def test_decide_builds_states_through_roles(self):
        D = _load_tool("regen_decide.py")
        recs, probs = D.occurrence_states(self.render(), {"occurrences": [{"ordinal": 0, "verdict": "PASS"}]})
        self.assertEqual(recs[0]["state"], "acoustic_pass")
        self.assertEqual([h["actor"] for h in recs[0]["history"]], ["speech", "speech", "speech", "verifier"])
        recs, probs = D.occurrence_states(self.render(False), {"occurrences": [{"ordinal": 0, "verdict": "PASS"}]})
        self.assertEqual(recs[0]["state"], "expectation_established")   # never reaches an acoustic state
        self.assertTrue(probs)
        recs, probs = D.occurrence_states(self.render(), None)          # no verifier output
        self.assertEqual(recs[0]["state"], "audio_generated")

    def test_binder_replays_and_refuses_tampering(self):
        D = _load_tool("regen_decide.py")
        B = _load_tool("bind-regen.py")
        recs, _ = D.occurrence_states(self.render(), {"occurrences": [{"ordinal": 0, "verdict": "UNCERTAIN"}]})
        c = {"sha256": self.SHA, "occurrenceStates": recs}
        self.assertIsNone(B.states_ok(c))
        bad = json.loads(json.dumps(recs))
        bad[0]["history"][3]["actor"] = "speech"          # acoustic state self-declared by the speech stream
        self.assertIn("verifier", B.states_ok({"sha256": self.SHA, "occurrenceStates": bad}))
        self.assertIn("other bytes", B.states_ok({"sha256": "f" * 64, "occurrenceStates": recs}))
        self.assertIsNotNone(B.states_ok({"sha256": self.SHA}))   # no records at all: refused



class ScopedOptionalLiaison(unittest.TestCase):
    """p082.3: « mais‿ils » made only for the pinned media id; LIAISON-OPTIONAL-OMIT everywhere else."""

    @needs_voice
    def test_made_only_for_listed_media(self):
        from tests.helpers import word_final
        mk = M.auto_markup("Écartés, ils prennent plus de place, mais ils ne sont pas plus nombreux.")
        on = planner().build_markup("t", mk, "MS", {"mediaRef": "MED2-NOV-V-MS-1103-2-INTRO@9"})
        off = planner().build_markup("t", mk, "MS", {"mediaRef": "MED2-OTHER@1"})
        self.assertEqual(base(word_final(on, "mais")), "mɛz")
        self.assertEqual(base(word_final(off, "mais")), "mɛ")
        self.assertIn("LIAISON-OPTIONAL-MADE-SCOPED", [r["rule"] for r in on["rulesApplied"]])
        self.assertNotIn("LIAISON-OPTIONAL-MADE-SCOPED", [r["rule"] for r in off["rulesApplied"]])

    def test_scope_file_is_pinned(self):
        self.assertEqual(R.LIAISON_MADE, {("MED2-NOV-V-MS-1103-2-INTRO", "mais", "ils"): "z"})


if __name__ == "__main__":
    unittest.main()
