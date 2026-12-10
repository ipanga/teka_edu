"""Unit tests: teka_r50_capture.py time guard (fake clock), no extrapolation, record verification, name validation."""
import contextlib
import datetime as dt
import importlib.util
import io
import json
import os
import shutil
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("r50", os.path.join(HERE, "..", "teka_r50_capture.py"))
r50 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r50)
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
TEST_ENV = {"TEKA_R50_TEST": "1"}


def ts(s):
    return r50.parse_utc(s).timestamp()


class R50Tests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-r50-")
        self.inp = os.path.join(self.d, "in")
        os.makedirs(self.inp)

    def tearDown(self):
        shutil.rmtree(self.d)

    def write(self, qid, start, end, step=60, skip=None, counter=False, names=None):
        result = []
        for name in names or r50.CONTAINERS.values():
            vals, t, v = [], start, 0.0
            while t <= end:
                if not (skip and skip[0] <= t < skip[1]):
                    vals.append([t, str(v if counter else 100.0)])
                v += 1.0 if counter else 0
                t += step
            result.append({"metric": {"name": name}, "values": vals})
        with open(os.path.join(self.inp, qid + ".json"), "w") as fh:
            json.dump({"status": "success", "data": {"resultType": "matrix", "result": result}}, fh)

    def load(self, p):
        with open(p) as fh:
            return json.load(fh)

    def run_cli(self, *args, env=None):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = r50.main(list(args), env=env)
        return rc, json.loads(out.getvalue().strip().splitlines()[-1]) if out.getvalue().strip() else {}

    def full(self, now):
        end = ts(now)
        start = end - 14 * 86400
        for q in r50.PROMQL:
            if q["required"]:
                self.write(q["id"], start, end, counter=q["kind"] == "counter")

    def test_guard_refuses_one_second_before(self):
        out = os.path.join(self.d, "rec.json")
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--fake-now", "2026-12-12T15:39:59Z", env=TEST_ENV)
        self.assertEqual(rc, 3)
        self.assertIn("too_early", res["refused"])
        self.assertFalse(os.path.exists(out))  # nothing recorded

    def test_guard_on_the_real_clock_today(self):
        now = dt.datetime.now(dt.timezone.utc)
        if now >= r50.NOT_BEFORE:
            self.skipTest("the real clock is past the guard")
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "rec.json"), env={})
        self.assertEqual(rc, 3)
        self.assertIn("too_early", res["refused"])

    def test_fake_clock_needs_test_mode(self):
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "r.json"), "--fake-now", "2026-12-20T00:00:00Z", env={})
        self.assertEqual(rc, 3)
        self.assertIn("fake_clock_outside_test_mode", res["refused"])

    def test_complete_window_but_test_record_never_verifies(self):
        now = "2026-12-12T15:40:00Z"
        self.full(now)
        out = os.path.join(self.d, "rec.json")
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--fake-now", now, env=TEST_ENV)
        self.assertEqual(rc, 0, res)
        rec = self.load(out)
        self.assertEqual(rec["verdictProposal"], "COMPLETE")
        self.assertTrue(rec["testMode"])
        q1 = rec["queries"]["Q1"]["series"][0]
        self.assertEqual(q1["samples"], 20161)
        self.assertEqual(rec["queries"]["Q2"]["series"][0]["observedIncrease"], 20160.0)
        rc, res = self.run_cli("verify-record", out, "--input-dir", self.inp)
        self.assertEqual(rc, 1)
        self.assertIn("test_mode_record_never_acceptable", res["problems"])
        # an edited verdict or statistic is refused (the record must equal its recomputation)
        for edit in (lambda r: r.update(verdictProposal="PARTIAL"), lambda r: r["queries"]["Q1"]["series"][0].update(samples=1)):
            bad = json.loads(json.dumps(dict(rec, testMode=False)))
            edit(bad)
            self.assertIn("record_differs_from_recomputation", r50.verify_record(bad, self.inp, r50.parse_utc("2026-12-20T00:00:00Z")))
        self.assertIn("captured_in_the_future", r50.verify_record(dict(rec, testMode=False), self.inp, r50.parse_utc("2026-12-12T15:00:00Z")))
        self.assertIn("required_input_missing:Q1", r50.verify_record(dict(rec, testMode=False, inputs={}), self.inp, r50.parse_utc("2026-12-20T00:00:00Z")))
        # LIMITATION (recorded): a test record with testMode flipped equals a real capture at that instant; provenance
        # of the inputs is the owner's export session, not this check. The same record as if made on the real clock:
        # acceptable, until an input changes
        rec["testMode"] = False
        p2 = os.path.join(self.d, "rec2.json")
        with open(p2, "w") as fh:
            json.dump(rec, fh)
        later = r50.parse_utc("2026-12-20T00:00:00Z")
        self.assertEqual(r50.verify_record(self.load(p2), self.inp, later), [])
        rc, res = self.run_cli("verify-record", p2, "--input-dir", self.inp)  # real clock today: still in the future?
        if dt.datetime.now(dt.timezone.utc) < r50.NOT_BEFORE:
            self.assertIn("captured_in_the_future", res["problems"])
        with open(os.path.join(self.inp, "Q1.json"), "a") as fh:
            fh.write(" ")
        self.assertIn("input_changed_or_missing:Q1", r50.verify_record(self.load(p2), self.inp, later))

    def test_partial_history_is_recorded_not_extrapolated(self):
        now = "2026-12-13T00:00:00Z"
        end = ts(now)
        start_obs = ts("2026-11-30T00:00:00Z")  # history starts 13 days before now: no sample for the first day
        for q in r50.PROMQL:
            if q["required"]:
                self.write(q["id"], start_obs, end, counter=q["kind"] == "counter", skip=(ts("2026-12-05T00:00:00Z"), ts("2026-12-05T06:00:00Z")))
        out = os.path.join(self.d, "rec.json")
        rc, _ = self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--fake-now", now, env=TEST_ENV)
        self.assertEqual(rc, 0)
        rec = self.load(out)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertFalse(rec["extrapolated"])
        s = rec["queries"]["Q2"]["series"][0]
        self.assertEqual(s["gapCount"], 2)                 # the missing first day + the 6-hour hole
        self.assertEqual(s["first"], "2026-11-30T00:00:00Z")
        # increase = the counter's own observed rise between the first and last sample (a counter keeps counting across a
        # scrape hole, so the hole's events are in the next sample); the unobserved first day is NOT added (not 14 * 1440)
        self.assertEqual(s["observedIncrease"], 13 * 1440)
        self.assertNotEqual(s["observedIncrease"], 14 * 1440)
        self.assertEqual(s["coveredSeconds"], 13 * 86400 - 6 * 3600 - 60)

    def test_missing_required_query_or_container_is_partial(self):
        now = "2026-12-12T16:00:00Z"
        self.full(now)
        os.remove(os.path.join(self.inp, "Q3.json"))
        end = ts(now)
        self.write("Q4", end - 14 * 86400, end, names=["tootiye-prod-web", "footrdc-prod-wp"])
        out = os.path.join(self.d, "rec.json")
        self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--fake-now", now, env=TEST_ENV)
        rec = self.load(out)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("Q3", rec["notCaptured"])
        self.assertEqual(rec["queries"]["Q4"]["containersMissing"], ["mariadb-wp", "sportrdc-prod-wp"])

    def test_verify_refuses_early_or_short_records(self):
        base = {"schema": r50.SCHEMA, "testMode": False, "extrapolated": False, "inputs": {},
                "capturedAt": "2026-12-12T15:39:00Z", "window": {"from": "2026-11-28T15:39:00Z", "to": "2026-12-12T15:39:00Z"}}
        self.assertIn("captured_before_2026-12-12T15:40:00Z", r50.verify_record(base, self.inp))
        short = dict(base, capturedAt="2026-12-14T00:00:00Z", window={"from": "2026-12-01T00:00:00Z", "to": "2026-12-14T00:00:00Z"})
        self.assertIn("window_shorter_than_14_days", r50.verify_record(short, self.inp))

    def test_catalog_sql_is_read_only_and_promql_uses_recorded_names(self):
        for q in r50.SQL:
            self.assertFalse(any(f in q["text"].lower() for f in r50.FORBIDDEN_SQL), q["id"])
        names = ""
        for p in ("docs/v2-phase05c/evidence/monitoring-observed.md", "docs/v2-phase05b/ops/monitoring.md", "docs/v2-phase06/G6-CAPTURE-PROCEDURE.md"):
            with open(os.path.join(REPO, p), encoding="utf-8") as fh:
                names += fh.read()
        res = r50.validate_names(names)
        self.assertTrue(res["ok"], res["promql"])
        self.assertTrue(all(s["metricsUnknown"] for s in res["superseded"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
