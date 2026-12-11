"""Unit tests for scripts/corrections_09a1.py (owner correction reports -> append-only ledger + plan) and the output
guard / queue filtering of scripts/build_site_09a1.py. Stdlib only, no audio listened to."""
import datetime as dt
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

_d = Path(__file__).resolve().parents[1] / "scripts"


def _load(name):
    s = importlib.util.spec_from_file_location(name, _d / (name + ".py"))
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


C = _load("corrections_09a1")
B = _load("build_site_09a1")
SHA_A, SHA_B = "a" * 64, "b" * 64
NOW = dt.datetime(2026, 12, 11, 12, 0, tzinfo=dt.timezone.utc)


def rep(sha=SHA_A, at="2026-12-11T10:00:00.000Z", status="open", cat="prononciation", **k):
    r = {"sha256": sha, "ref": "MED2-P04-VOICE-GS-0901-A1-POS@2", "lessonSlot": "2026-09-01-GS", "category": cat,
         "comment": "« plus » mal dit", "atSeconds": 1.5, "reportedAt": at, "listener": "Valery", "status": status,
         "withdrawnAt": None}
    r.update(k)
    return r


class Corrections(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory()
        self.dir = Path(self.t.name)
        self.out = self.dir / "ledger"
        self.n = 0

    def tearDown(self):
        self.t.cleanup()

    def export(self, reports, schema=C.EXPORT_SCHEMA, exported="2026-12-11T11:00:00.000Z"):
        self.n += 1
        p = self.dir / ("export-%d.json" % self.n)
        p.write_text(json.dumps({"schema": schema, "exportedAt": exported, "listener": "Valery", "pageBuild": "x",
                                 "acceptanceStateSha256": "c" * 64, "reports": reports}), encoding="utf-8")
        return p

    def run_import(self, p, state=None):
        return C.import_export(p, self.out, state, now=NOW)

    def ledger(self):
        return json.loads((self.out / "corrections-ledger.json").read_text(encoding="utf-8"))

    def test_schema_refused(self):
        with self.assertRaises(C.Refused):
            self.run_import(self.export([rep()], schema="teka-v2-listening-09a-decisions/1"))
        self.assertFalse((self.out / "corrections-ledger.json").exists())
        self.assertEqual(C.main(["import", str(self.export([], schema="nope")), "--out", str(self.out)]), 2)

    def test_ledger_has_exact_report_keys_and_provenance(self):
        p = self.export([rep()])
        s, led, plan = self.run_import(p)
        self.assertEqual(led["schema"], "teka-v2-audio-corrections-ledger/1")
        r = self.ledger()["reports"][0]
        self.assertEqual(set(r), set(C.LEDGER_KEYS))
        self.assertEqual(r["source"]["sha256"], hashlib.sha256(p.read_bytes()).hexdigest())
        self.assertEqual(r["status"], "open")
        self.assertEqual(s["added"], 1)

    def test_dedup_and_same_file_twice_is_noop(self):
        p = self.export([rep(), rep()])
        s, _, _ = self.run_import(p)
        self.assertEqual((s["added"], s["duplicates"]), (1, 1))
        s2, led, _ = self.run_import(p)
        self.assertTrue(s2.get("alreadyImported"))
        self.assertEqual(len(led["reports"]), 1)
        self.assertEqual(len(led["imports"]), 1)
        s3, led, _ = self.run_import(self.export([rep()], exported="2026-12-11T11:30:00Z"))   # cumulative re-export
        self.assertEqual((s3["added"], s3["duplicates"]), (0, 1))
        self.assertEqual(len(led["reports"]), 1)

    def test_withdraw_keeps_history_and_is_final(self):
        self.run_import(self.export([rep()]))
        s, led, plan = self.run_import(self.export([rep(status="withdrawn", withdrawnAt="2026-12-11T10:30:00Z")]))
        self.assertEqual(s["withdrawn"], 1)
        self.assertEqual(len(led["reports"]), 1)
        self.assertEqual(led["reports"][0]["status"], "withdrawn")
        self.assertEqual(plan["openReports"], 0)
        self.assertEqual(plan["withdrawnReports"], 1)
        self.assertTrue(any(e["event"] == "withdrawn" for e in led["events"]))
        s, led, _ = self.run_import(self.export([rep()], exported="2026-12-11T10:10:00Z"))   # older export, still « open »
        self.assertEqual(s["reopenIgnored"], 1)
        self.assertEqual(led["reports"][0]["status"], "withdrawn")

    def test_append_only_new_report_same_file(self):
        self.run_import(self.export([rep()]))
        _, led, plan = self.run_import(self.export([rep(at="2026-12-11T10:05:00Z", cat="volume_ou_coupure")]))
        self.assertEqual(len(led["reports"]), 2)
        self.assertEqual(plan["openReports"], 2)

    def test_invalid_rows_rejected_not_in_ledger(self):
        bad = [rep(sha="xyz"), rep(cat="joli"), rep(status="closed"), rep(listener=""), rep(atSeconds=-1),
               rep(at="pas une date"), rep(at="2026-12-11T13:00:00Z"), "nope"]
        s, led, _ = self.run_import(self.export(bad + [rep()]))
        self.assertEqual(len(s["rejected"]), len(bad))
        self.assertEqual(len(led["reports"]), 1)

    def test_future_export_refused(self):
        with self.assertRaises(C.Refused):
            self.run_import(self.export([rep()], exported="2027-01-01T00:00:00Z"))

    def test_conflicting_duplicate_kept_first(self):
        self.run_import(self.export([rep()]))
        s, led, _ = self.run_import(self.export([rep(comment="autre chose")]))
        self.assertEqual(s["conflicts"], 1)
        self.assertEqual(led["reports"][0]["comment"], "« plus » mal dit")

    def test_plan_actions(self):
        cats = ["prononciation", "mot_manquant_ou_errone", "volume_ou_coupure", "consigne_pedagogique", "son_ou_bruit", "autre"]
        rows = [rep(at="2026-12-11T10:0%d:00Z" % i, cat=c) for i, c in enumerate(cats)]
        _, _, plan = self.run_import(self.export(rows))
        act = {i["category"]: i["suggestedAction"] for i in plan["items"]}
        self.assertEqual(act["prononciation"], "targeted_regeneration")
        self.assertEqual(act["mot_manquant_ou_errone"], "targeted_regeneration")
        self.assertEqual(act["volume_ou_coupure"], "targeted_regeneration")
        self.assertEqual(act["consigne_pedagogique"], "content_edit_and_educator")
        self.assertTrue(all(i["activity"] == "1" and i["lessonSlot"] == "2026-09-01-GS" for i in plan["items"]))
        self.assertTrue((self.out / "correction-plan.md").read_text(encoding="utf-8").startswith("# Plan"))

    def test_plan_reads_state_human_accepted_can_be_reported(self):
        st = self.dir / "state.json"
        st.write_text(json.dumps({"schema": C.STATE_SCHEMA, "files": [{"sha256": SHA_B, "state": "HUMAN_ACCEPTED", "text": "Bonjour",
                                                                      "slots": ["2026-09-01-GS", "2026-10-01-GS"], "file": "/x.wav"}]}))
        _, _, plan = self.run_import(self.export([rep(sha=SHA_B)]), state=st)
        self.assertEqual(plan["items"][0]["stateBefore"], "HUMAN_ACCEPTED")
        self.assertEqual(plan["items"][0]["otherLessons"], ["2026-10-01-GS"])

    def test_existing_invalid_ledger_refused(self):
        self.out.mkdir()
        (self.out / "corrections-ledger.json").write_text('{"schema": "other"}')
        with self.assertRaises(C.Refused):
            self.run_import(self.export([rep()]))


class SiteBuilder(unittest.TestCase):
    def test_refuses_output_outside_phase09a1_site(self):
        with self.assertRaises(SystemExit) as c:
            B.main(["--state", "/nonexistent.json", "--queue", "/nonexistent.json", "--out", tempfile.mkdtemp()])
        self.assertIn("phase09a1/site", str(c.exception))

    def test_parse_ref(self):
        r = B.parse_ref("MED2-JAN-V-GS-0128-2-INTRO@1")
        self.assertEqual((r["slot"], r["activity"], r["role"], r["version"]), ("2027-01-28-GS", "2", "INTRO", 1))
        self.assertEqual(B.parse_ref("MED2-P04-VOICE-GS-0901-A1-POS@2")["activity"], "1")
        self.assertIsNone(B.parse_ref("MED2-PILOT-VOICE-MS-TRI-1-INTRO@1"))

    def _fixture(self, d):
        files = []
        for i, st in enumerate(["HUMAN_REVIEW_REQUIRED", "HUMAN_ACCEPTED", "AUTO_ACCEPTED"]):
            p = d / ("f%d.wav" % i)
            p.write_bytes(b"RIFF" + bytes([i]) * 40)
            files.append({"sha256": hashlib.sha256(p.read_bytes()).hexdigest(), "refs": ["MED2-OCT-V-GS-1001-1-INTRO@%d" % (i + 1)],
                          "slots": ["2026-10-01-GS"], "file": str(p), "text": "t%d" % i, "durationS": 1.0, "state": st,
                          "shipping": True, "pilot": False, "months": ["october"], "reasonsFr": ["son enseigné"],
                          "ownerDisposition": "pending_listening", "reviewerDisposition": "pending_listening"})
        state = {"schema": B.STATE_SCHEMA, "files": files}
        sb = json.dumps(state).encode()
        queue = {"schema": B.QUEUE_SCHEMA, "acceptanceStateSha256": hashlib.sha256(sb).hexdigest(),
                 "items": [{"rank": i + 1, "sha256": f["sha256"], "reasonsFr": ["son enseigné"]} for i, f in enumerate(files)]}
        return state, hashlib.sha256(sb).hexdigest(), queue

    def test_only_human_review_required_presented_and_all_shipping_reportable(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            state, ssha, queue = self._fixture(d)
            out = d / "site"
            out.mkdir()
            r = B.build(state, ssha, queue, "q", {"slots": []}, "m", None, out, B.Lessons(d / "none"))
            self.assertEqual(list(r["files"]), [state["files"][0]["sha256"]])
            self.assertEqual(sorted(e["why"] for e in r["excluded"]), ["state_AUTO_ACCEPTED", "state_HUMAN_ACCEPTED"])
            self.assertEqual(len(r["corrFiles"]), 3)                       # HUMAN_ACCEPTED still reportable
            self.assertEqual(r["files"][state["files"][0]["sha256"]]["reasonsFr"], ["son enseigné"])
            self.assertTrue((out / r["files"][state["files"][0]["sha256"]]["src"]).is_file())

    def test_queue_for_another_state_refused(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            state, ssha, queue = self._fixture(d)
            with self.assertRaises(SystemExit):
                B.build(state, "0" * 64, queue, "q", {"slots": []}, "m", None, d, B.Lessons(d))

    def test_changed_bytes_refused(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            state, ssha, queue = self._fixture(d)
            Path(state["files"][0]["file"]).write_bytes(b"changed")
            out = d / "site"
            out.mkdir()
            with self.assertRaises(SystemExit) as c:
                B.build(state, ssha, queue, "q", {"slots": []}, "m", None, out, B.Lessons(d))
            self.assertIn("sha256", str(c.exception))


if __name__ == "__main__":
    unittest.main()
