"""Phase 08.3 speech: name-reference gate, approval reuse rule, review fixes (m3 labels/routing, N4 receipt)."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

from teka_audio import namerefs as NR
from teka_audio import speech_state as SS
from teka_audio.selective import render_reason
from tests.helpers import needs_voice, planner

APP = Path(__file__).resolve().parent.parent
REPO = APP.parent.parent
SHA_A = "a" * 64
SHA_B = "b" * 64
SHA_E = "e" * 64


def entry(status="pending_owner", approval=None, phon="okˈa", rr=SHA_A):
    return {"form": "Oka", "phonemes": phon, "status": status, "approval": approval,
            "referenceRender": {"sha256": rr}}


def good_approval(sha=SHA_A):
    return {"decision": "accepter", "sha256": sha, "exportSha256": SHA_E, "import": "names-083", "role": "owner"}


class NameReferenceGate(unittest.TestCase):
    def test_pending_entries_never_used(self):
        self.assertEqual(NR.approved({"entries": [entry()]}), {})

    def test_shipped_config_is_owner_approved(self):
        """Phase 09-A.1: the six references were accepted WITH playback in the owner's 08.3 references export
        (2109f28d…, import 083-references-2026-12-10T18:47); Malia's [maljˈa] confirmed by the 09-A choice."""
        cfg = NR.load()
        if not cfg["entries"]:
            self.skipTest("config/name-references.json not present")
        self.assertEqual({e["status"] for e in cfg["entries"]}, {"approved"})
        for e in cfg["entries"]:
            a = e["approval"]
            self.assertEqual(a["sha256"], e["referenceRender"]["sha256"])
            self.assertEqual(a["exportSha256"], "2109f28da480d797d5381babca4faa9ef589a441f1e92973f497f9542071a0ce")
            self.assertEqual(a["role"], "owner")
            self.assertGreater(a["playback"]["plays"], 0)
        self.assertEqual(sorted(NR.approved(cfg)), ["lisa", "malia", "moïse", "nino", "oka", "sara"])
        self.assertEqual(NR.approved(cfg)["malia"]["phonemes"], "maljˈa")
        self.assertEqual(NR.approved(cfg)["malia"]["ownerChoice"]["value"], "maljˈa")
        from teka_audio import rules as R
        self.assertEqual(sorted(R.NAME_REFS), ["lisa", "malia", "moïse", "nino", "oka", "sara"])

    def test_approved_with_matching_owner_accept_is_used(self):
        self.assertIn("oka", NR.approved({"entries": [entry("approved", good_approval())]}))

    def test_approval_for_other_bytes_fails_closed(self):
        with self.assertRaises(NR.NameRefError):
            NR.approved({"entries": [entry("approved", good_approval(SHA_B))]})

    def test_hand_edited_status_without_owner_export_fails_closed(self):
        for a in (None, dict(good_approval(), decision="refuser"), dict(good_approval(), exportSha256="x"),
                  dict(good_approval(), **{"import": ""})):
            with self.assertRaises(NR.NameRefError):
                NR.approved({"entries": [entry("approved", a)]})

    def test_pending_with_approval_record_is_inconsistent(self):
        with self.assertRaises(NR.NameRefError):
            NR.validate_entry(entry("pending_owner", good_approval()))

    def test_owner_export_import(self):
        cfg = {"entries": [entry(), dict(entry(rr=SHA_B), form="Sara")]}
        out = NR.apply_owner_decisions(cfg, [{"sha256": SHA_A, "decision": "accepter", "plays": 1},
                                             {"sha256": SHA_B, "decision": "refuser"}], "names-083", SHA_E,
                                       "Valery", "owner")
        self.assertEqual(set(NR.approved(out)), {"oka"})
        self.assertEqual(out["entries"][1]["status"], "refused")
        with self.assertRaises(NR.NameRefError):  # only the owner approves
            NR.apply_owner_decisions(cfg, [{"sha256": SHA_A, "decision": "accepter"}], "x", SHA_E, "x", "reviewer")
        self.assertEqual(cfg["entries"][0]["status"], "pending_owner")  # input never mutated

    def test_unplayed_owner_accept_never_approves(self):
        """Review #8 NOTE-7: « accepter » without recorded playback keeps the name pending (intent kept)."""
        cfg = {"entries": [entry()]}
        out = NR.apply_owner_decisions(cfg, [{"sha256": SHA_A, "decision": "accepter", "plays": 0, "passagePlays": 0}],
                                       "names-083", SHA_E, "Valery", "owner")
        self.assertEqual(NR.approved(out), {})
        self.assertEqual(out["entries"][0]["status"], "pending_owner")
        self.assertEqual(out["entries"][0]["unplayedDecision"]["decision"], "accepter")
        out = NR.apply_owner_decisions(cfg, [{"sha256": SHA_A, "decision": "accepter"}], "n", SHA_E, "V", "owner")
        self.assertEqual(NR.approved(out), {})               # no evidence field at all: fail-closed
        out = NR.apply_owner_decisions(cfg, [{"sha256": SHA_A, "decision": "accepter", "coverage": 0.99}], "n", SHA_E, "V", "owner")
        self.assertEqual(NR.approved(out), {})               # review #9: coverage without plays / full play is not evidence
        row = {"sha256": SHA_A, "decision": "accepter", "coverage": 0.99, "plays": 1, "updatedAt": "2026-12-01T10:00:05Z",
               "lastFullPlayEndedAt": "2026-12-01T10:00:03Z", "lastFullPlayCoverage": 0.99}
        out = NR.apply_owner_decisions(cfg, [row], "n", SHA_E, "V", "owner")
        self.assertEqual(set(NR.approved(out)), {"oka"})
        self.assertEqual(out["entries"][0]["approval"]["playback"]["lastFullPlayCoverage"], 0.99)
        out = NR.apply_owner_decisions(cfg, [dict(row, decidedBy={"listener": "R", "role": "francophone"})], "n", SHA_E, "V", "owner")
        self.assertEqual(NR.approved(out), {})               # a reviewer row never approves through the owner path

    def test_rule_registered_and_gated(self):
        from teka_audio import rules as R
        self.assertIn("NAME-REF", R.RULES_BY_ID)
        reg = json.loads((APP / "config/pronunciation-rules.json").read_text(encoding="utf-8"))
        self.assertEqual(reg["version"], "teka-rules/2026.12.10-p083.1")
        self.assertIn("NAME-REF", reg["rules"])


class NameRefActiveInPlanner(unittest.TestCase):
    @needs_voice
    def test_gated_examples_fire_once_approved(self):
        """Phase 09-A.1: the entries are approved. NAME-REF is an « ensure » rule: the planned form of every approved name
        is the approved one; the rule is recorded only where espeak-ng's own form differs (p09a2 fix: « Bonjour, Oka ! »
        is already okˈa in espeak, so nothing is applied there, and that is correct)."""
        from teka_audio import markup as M
        from teka_audio import namerefs as NR
        reg = json.loads((APP / "config/pronunciation-rules.json").read_text(encoding="utf-8"))
        self.assertTrue([ex for ex in reg["rules"]["NAME-REF"]["examples"] if ex.get("gatedExample")])
        approved = NR.approved(NR.load())
        self.assertTrue(approved)
        base = lambda s: "".join(c for c in s if c not in "ˈˌ,.!?; ")
        for form, e in approved.items():
            p = planner().build_markup("t", M.auto_markup("Bonjour, %s !" % e["form"]), "GS", None)
            w = [w for seg in p["segments"] if seg.get("type") == "speech" for w in seg["words"]
                 if w["display"].lower() == form][0]
            self.assertEqual(base(w["final"]), base(e["phonemes"]), form)
            if base(w["espeak"]) != base(e["phonemes"]):
                self.assertEqual(w["rule"], "NAME-REF", form)
                self.assertIn("NAME-REF", [r["rule"] for r in p["rulesApplied"]], form)


class ApprovalReuse(unittest.TestCase):
    def ctx(self, **kw):
        c = {"sha256": SHA_A, "decision": "accepter", "text": "Touche le groupe qui a le plus de coquillages.",
             "role": "prompt", "requestSha256": SHA_B, "policyVersion": "teka-rules/2026.12.10-p082.3"}
        c.update(kw)
        return c

    def test_same_bytes_same_context_reusable(self):
        ok, why = SS.reuse_check(self.ctx(), self.ctx())
        self.assertTrue(ok, why)

    def test_policy_version_moved_with_identical_request_is_reusable_and_noted(self):
        ok, why = SS.reuse_check(self.ctx(), self.ctx(policyVersion="teka-rules/2026.12.10-p083.1"))
        self.assertTrue(ok)
        self.assertIn("identical request", why[0])

    def test_any_change_refuses(self):
        for change in ({"sha256": SHA_B}, {"text": "Touche le groupe."}, {"role": "retry"},
                       {"requestSha256": SHA_E}, {"requestSha256": None}):
            with self.subTest(change=change):
                ok, why = SS.reuse_check(self.ctx(), self.ctx(**change))
                self.assertFalse(ok)
                with self.assertRaises(SS.StateError):
                    SS.require_reusable(self.ctx(), self.ctx(**change))

    def test_refused_file_never_reused(self):
        self.assertFalse(SS.reuse_check(self.ctx(decision="refuser"), self.ctx())[0])

    def test_request_digest_depends_on_phonemes_and_pauses(self):
        a = [{"type": "speech", "phonemes": "a."}, {"type": "pause", "ms": 300}]
        self.assertNotEqual(SS.request_sha256(a), SS.request_sha256([a[0], {"type": "pause", "ms": 320}]))
        self.assertEqual(SS.request_sha256(a), SS.request_sha256([dict(x) for x in a]))


def load_tool(name):
    p = REPO / "docs/v2-phase08.2/tools" / name
    if not p.exists():
        raise unittest.SkipTest("repo docs not mounted")
    spec = importlib.util.spec_from_file_location(name.replace("-", "_")[:-3], p)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class ReviewFixes(unittest.TestCase):
    def test_reason_labels_m3(self):
        self.assertEqual(render_reason({"changedWords": [{"rule": "LEX-WORD"}]}), ["LEX-WORD"])
        self.assertEqual(render_reason({"changedWords": [], "ownerRegenerate": True}), ["owner a_regenerer"])
        self.assertEqual(render_reason({"changedWords": [], "verifierAcousticFail": "phase08 AUTO_FAIL (x@1)"}),
                         ["targeted failure: phase08 AUTO_FAIL (x@1)"])
        self.assertEqual(render_reason({"changedWords": [], "explicitReason": "COMPARE5"}), ["explicit: COMPARE5"])

    def test_auto_pass_needs_targeted_check_m3(self):
        rd = load_tool("regen_decide.py")
        self.assertTrue(rd.targeted(["PLUS-LE-DE", "PLUS-QUE"]))
        for r in (["LEX-WORD"], ["owner a_regenerer"], ["targeted failure: x"], ["PLUS-QUE", "LEX-WORD"], []):
            self.assertFalse(rd.targeted(r), r)

    def test_plus_check_receipt_exit_honoured_n4(self):
        rd = load_tool("regen_decide.py")
        self.assertTrue(rd.check_exit("exit=0 expect=0 batch=0 cases=0 measure=0 export=0 head= at=x"))
        for bad in ("exit=1 expect=0 batch=1", "exit=2 step=prep", "nothing"):
            with self.assertRaises(SystemExit):
                rd.check_exit(bad)


class HistoricalStoresCrossCheck(unittest.TestCase):
    def test_loops_cross_check_each_other_m6(self):
        cfg = json.loads((APP / "config/historical-stores.json").read_text(encoding="utf-8"))
        paths = {r["path"] for r in cfg["roots"]}
        for p in ("phase08/audioqa/liaison-forbidden/diag/store", "phase082/speech/regen/store",
                  "phase082/speech/regen-delta/store", "phase082/speech/regen-unresolved/store",
                  "phase082/speech/regen-1103-2/store", "phase083/speech/regen-p083/store", "phase082/challenge/audio"):
            self.assertIn(p, paths)

    def test_fail_closed_on_missing_root(self):
        from teka_audio.selective import HistoricalIndex
        from teka_audio.store import StoreError
        with tempfile.TemporaryDirectory() as d:
            cfg = Path(d) / "c.json"
            cfg.write_text(json.dumps({"version": "t", "roots": [{"path": "nope", "layout": "store"}]}))
            with self.assertRaises(StoreError):
                HistoricalIndex(d, cfg)


if __name__ == "__main__":
    unittest.main()
