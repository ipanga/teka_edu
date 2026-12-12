"""Unit tests: teka_r50_capture.py time guard (fake clock), no extrapolation, record verification, name validation,
and the schema-2 edge rule (exact grid, strict end edge, retention start edge, Q1-count gate; TD-92)."""
import contextlib
import datetime as dt
import email.utils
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

    def write(self, qid, start, end, step=300, skip=None, counter=False, names=None):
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

    def count(self, end, counts=None, at=None):
        counts = counts or {}
        with open(os.path.join(self.inp, "Q1-count.json"), "w") as fh:
            json.dump({"status": "success", "data": {"resultType": "vector", "result": [
                {"metric": {"name": n}, "value": [at if at is not None else ts(end), str(counts.get(n, 20160))]}
                for n in r50.CONTAINERS.values()]}}, fh)

    def full(self, now, first_offset=0, last_trim=0, counts=None, skip=None):
        end = ts(now)
        start = end - 14 * 86400
        self.first_offset = first_offset
        for q in r50.PROMQL:
            if q["required"]:
                self.write(q["id"], start + first_offset, end - last_trim, counter=q["kind"] == "counter", skip=skip)
        self.count(now, counts)

    def cap(self, end, now, queried="END", extra=(), keep_log=False, declare=True):
        """Capture in test mode. Unless keep_log, (re)writes a matching export-log.json first (queriedAt = queried,
        default END, i.e. lag 0). declare=False omits --queried-at."""
        queried = end if queried == "END" else queried
        if not keep_log:
            self.write_log(end=end, first_offset=getattr(self, "first_offset", 0), queried=queried or end)
        out = os.path.join(self.d, "rec-%d.json" % len(os.listdir(self.d)))
        args = ["capture", "--input-dir", self.inp, "--out", out, "--export-end", end, "--fake-now", now]
        if queried and declare:
            args += ["--queried-at", queried]
        rc, res = self.run_cli(*(args + list(extra)), env=TEST_ENV)
        self.assertEqual(rc, 0, res)
        return self.load(out)

    def test_guard_refuses_one_second_before(self):
        out = os.path.join(self.d, "rec.json")
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--export-end", "2026-12-12T15:39:00Z",
                               "--fake-now", "2026-12-12T15:39:59Z", env=TEST_ENV)
        self.assertEqual(rc, 3)
        self.assertIn("too_early", res["refused"])
        self.assertFalse(os.path.exists(out))  # nothing recorded

    def test_guard_on_the_real_clock_today(self):
        now = dt.datetime.now(dt.timezone.utc)
        if now >= r50.NOT_BEFORE:
            self.skipTest("the real clock is past the guard")
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "rec.json"), "--export-end", "2026-12-12T16:00:00Z", env={})
        self.assertEqual(rc, 3)
        self.assertIn("too_early", res["refused"])

    def test_fake_clock_needs_test_mode(self):
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "r.json"), "--export-end", "2026-12-19T00:00:00Z",
                               "--fake-now", "2026-12-20T00:00:00Z", env={})
        self.assertEqual(rc, 3)
        self.assertIn("fake_clock_outside_test_mode", res["refused"])

    def test_window_comes_from_the_export_not_the_capture_clock(self):
        end = "2026-12-12T16:00:00Z"
        self.full(end)
        for i, now in enumerate(("2026-12-12T16:04:00Z", "2026-12-12T16:10:00Z", "2026-12-15T09:00:00Z")):
            rec = self.cap(end, now)
            self.assertEqual(rec["verdictProposal"], "COMPLETE", now)  # reviewer #10 M3: 16:10 used to give PARTIAL
            self.assertEqual(rec["window"], {"from": "2026-11-28T16:00:00Z", "to": end})
            self.assertEqual(rec["queries"]["Q1"]["series"][0]["samples"], 4033)
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "x.json"), "--export-end", "2026-12-12T17:00:00Z",
                               "--fake-now", "2026-12-12T16:30:00Z", env=TEST_ENV)
        self.assertEqual((rc, res["refused"]), (3, "export_end_after_capture_time"))
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "y.json"), "--export-end", "2026-12-12T15:00:00Z",
                               "--fake-now", "2026-12-13T00:00:00Z", env=TEST_ENV)
        self.assertEqual(rc, 3)
        self.assertIn("export_ends_before", res["refused"])
        for bad in (30, 60 * 1, 600):
            rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "s%d.json" % bad), "--export-end", end,
                                   "--step", str(bad), "--fake-now", "2026-12-13T00:00:00Z", env=TEST_ENV)
            self.assertEqual(rc, 3, bad)
            self.assertIn("step_out_of_range", res["refused"])
        rc, res = self.run_cli("capture", "--input-dir", self.inp, "--out", os.path.join(self.d, "z.json"), "--export-end", "2026-12-12 16:00",
                               "--fake-now", "2026-12-13T00:00:00Z", env=TEST_ENV)
        self.assertEqual(rc, 3)  # a malformed time is a refusal, not a traceback

    def test_raw_sample_count_gates_complete(self):
        end = "2026-12-12T16:00:00Z"
        self.full(end, counts={"mariadb-wp": 20159})  # MariaDB's 20,159 on 2026-12-12: one boundary scrape, accepted
        rec = self.cap(end, end)
        self.assertEqual(rec["verdictProposal"], "COMPLETE")
        self.assertEqual(rec["rawSamples"]["expectedPerContainer"], 20160)
        obs = {o["name"]: o for o in rec["rawSamples"]["observed"]}
        self.assertEqual((obs["mariadb-wp"]["count"], obs["mariadb-wp"]["minimumRequired"]), (20159.0, 20159))
        # a low raw count (a scrape outage the 300 s range cannot show) is PARTIAL, not COMPLETE
        self.count(end, {"tootiye-prod-web": 20150})
        rec = self.cap(end, end)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("Q1-count/tootiye-prod-web:low_raw_count:20150<20159", rec["partialReasons"])
        # missing Q1-count, a count not evaluated at END, a missing container or a NaN count: PARTIAL
        os.remove(os.path.join(self.inp, "Q1-count.json"))
        rec = self.cap(end, end)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("Q1-count", rec["notCaptured"])
        self.count(end, at=ts(end) + 420)
        self.assertIn("Q1-count/tootiye-prod-web:not_evaluated_at_exportEnd", self.cap(end, end)["partialReasons"])
        self.count(end, {"footrdc-prod-wp": "NaN"})
        self.assertEqual(self.cap(end, end)["verdictProposal"], "PARTIAL")
        with open(os.path.join(self.inp, "Q1-count.json"), "w") as fh:
            json.dump({"data": {"resultType": "vector", "result": [{"metric": {"name": "tootiye-prod-web"}, "value": [ts(end), "20160"]}]}}, fh)
        self.assertIn("Q1-count/footrdc-prod-wp:container_missing", self.cap(end, end)["partialReasons"])

    def test_one_missing_point_is_a_gap(self):
        end = "2026-12-12T16:00:00Z"
        e = ts(end)
        for q in r50.PROMQL:
            if q["required"]:
                self.write(q["id"], e - 14 * 86400, e, counter=q["kind"] == "counter", skip=(e - 86400, e - 86400 + 300))
        out = os.path.join(self.d, "rec.json")
        self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--export-end", end, "--fake-now", end, env=TEST_ENV)
        rec = self.load(out)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertEqual(rec["queries"]["Q1"]["series"][0]["gaps"][0]["seconds"], 600)
        self.assertEqual(rec["queries"]["Q1"]["series"][0]["gaps"][0]["kind"], "interior")

    def test_complete_window_but_test_record_never_verifies(self):
        now = "2026-12-12T15:40:00Z"
        self.full(now)
        rec = self.cap(now, now)
        out = os.path.join(self.d, "rec.json")
        with open(out, "w") as fh:
            json.dump(rec, fh)
        self.assertEqual(rec["verdictProposal"], "COMPLETE", rec["partialReasons"])
        self.assertTrue(rec["testMode"])
        q1 = rec["queries"]["Q1"]["series"][0]
        self.assertEqual(q1["samples"], 4033)
        self.assertEqual(rec["queries"]["Q2"]["series"][0]["observedIncrease"], 4032.0)
        rc, res = self.run_cli("verify-record", out, "--input-dir", self.inp)
        self.assertEqual(rc, 1)
        self.assertIn("test_mode_record_never_acceptable", res["problems"])
        later = r50.parse_utc("2026-12-20T00:00:00Z")
        # an edited verdict, statistic or export end is refused (the record must equal its recomputation)
        for edit in (lambda r: r.update(verdictProposal="PARTIAL"), lambda r: r["queries"]["Q1"]["series"][0].update(samples=1),
                     lambda r: r.update(step=120)):
            bad = json.loads(json.dumps(dict(rec, testMode=False)))
            edit(bad)
            self.assertIn("record_differs_from_recomputation", r50.verify_record(bad, self.inp, later))
        self.assertIn("captured_in_the_future", r50.verify_record(dict(rec, testMode=False), self.inp, r50.parse_utc("2026-12-12T15:00:00Z")))
        self.assertIn("required_input_missing:Q1", r50.verify_record(dict(rec, testMode=False, inputs={}), self.inp, later))
        self.assertIn("export_end_after_capture_time", r50.verify_record(dict(rec, testMode=False, exportEnd="2026-12-13T00:00:00Z"), self.inp, later))
        # LIMITATION (stated in the tool's docstring and the docs): the testMode flag is a label, not a protection. Flipped
        # to false, the test record verifies like a real capture of the same inputs (once the real clock is past it).
        rec["testMode"] = False
        p2 = os.path.join(self.d, "rec2.json")
        with open(p2, "w") as fh:
            json.dump(rec, fh)
        self.assertEqual(r50.verify_record(self.load(p2), self.inp, later), [])
        rc, res = self.run_cli("verify-record", p2, "--input-dir", self.inp)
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
        self.count(now)
        out = os.path.join(self.d, "rec.json")
        rc, _ = self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--export-end", now, "--fake-now", now, env=TEST_ENV)
        self.assertEqual(rc, 0)
        rec = self.load(out)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertFalse(rec["extrapolated"])
        s = rec["queries"]["Q2"]["series"][0]
        self.assertEqual(s["gapCount"], 2)                 # the missing first day + the 6-hour hole
        self.assertEqual(s["first"], "2026-11-30T00:00:00Z")
        # increase = the counter's own observed rise between the first and last sample (a counter keeps counting across a
        # scrape hole, so the hole's events are in the next sample); the unobserved first day is NOT added (not 14 * 1440)
        self.assertEqual(s["observedIncrease"], 13 * 288)   # 288 points a day at 300 s
        self.assertNotEqual(s["observedIncrease"], 14 * 288)
        self.assertEqual(s["coveredSeconds"], 13 * 86400 - 6 * 3600 - 300)

    def test_missing_required_query_or_container_is_partial(self):
        now = "2026-12-12T16:00:00Z"
        self.full(now)
        os.remove(os.path.join(self.inp, "Q3.json"))
        end = ts(now)
        self.write("Q4", end - 14 * 86400, end, names=["tootiye-prod-web", "footrdc-prod-wp"])
        out = os.path.join(self.d, "rec.json")
        self.run_cli("capture", "--input-dir", self.inp, "--out", out, "--export-end", now, "--fake-now", now, env=TEST_ENV)
        rec = self.load(out)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("Q3", rec["notCaptured"])
        self.assertEqual(rec["queries"]["Q4"]["containersMissing"], ["mariadb-wp", "sportrdc-prod-wp"])

    def test_verify_refuses_early_or_short_records(self):
        base = {"schema": r50.SCHEMA, "testMode": False, "extrapolated": False, "inputs": {}, "step": 300,
                "capturedAt": "2026-12-12T15:39:00Z", "exportEnd": "2026-12-12T15:39:00Z",
                "window": {"from": "2026-11-28T15:39:00Z", "to": "2026-12-12T15:39:00Z"}}
        self.assertIn("captured_before_2026-12-12T15:40:00Z", r50.verify_record(base, self.inp))
        self.assertIn("export_ends_before_2026-12-12T15:40:00Z", r50.verify_record(base, self.inp))
        short = dict(base, capturedAt="2026-12-14T00:00:00Z", exportEnd="2026-12-14T00:00:00Z",
                     window={"from": "2026-12-01T00:00:00Z", "to": "2026-12-14T00:00:00Z"})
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

    # ---- schema 2 edge rule (TD-92), cases measured on Grafana Cloud on 2026-12-12 ----
    END = "2026-12-12T15:40:00Z"

    def test_measured_reanchored_grid_is_partial(self):
        # END 15:40:00 queried 15:47 through the proxy: 4,031 points, first at START + 406 s, last at END - 194 s, no
        # interior gap, instant count 20,160 (MariaDB 20,159). The grid is off START + k x step and the end edge is not 0.
        end = ts(self.END)
        self.full(self.END, first_offset=406, last_trim=194, counts={"mariadb-wp": 20159})
        rec = self.cap(self.END, "2026-12-12T15:50:00Z", queried="2026-12-12T15:47:00Z")
        s = rec["queries"]["Q1"]["series"][0]
        self.assertEqual((s["samples"], s["expectedSamples"], s["startEdgeSeconds"], s["endEdgeSeconds"]), (4031, 4033, 406, 194))
        self.assertEqual(s["offGridPoints"], 4031)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("Q1/tootiye-prod-web:end_edge_gap:194.0s", rec["partialReasons"])
        self.assertIn("export_log_start_off_grid:Q1", rec["partialReasons"])
        self.assertIn("Q1/tootiye-prod-web:off_grid_points:4031", rec["partialReasons"])
        self.assertIsNone(rec["retentionEdge"]["unobserved"])
        self.assertEqual(end - 14 * 86400 + 406, ts(s["first"]))

    def test_retention_edge_on_exact_grid(self):
        # POST with start = first grid point inside retention: START + 600 (lag 420 s + 5 s margin -> 2 steps)
        self.full(self.END, first_offset=600, counts={"mariadb-wp": 20159})
        rec = self.cap(self.END, "2026-12-12T16:00:00Z", queried="2026-12-12T15:47:00Z")
        self.assertEqual(rec["verdictProposal"], "COMPLETE_WITH_RETENTION_EDGE", rec["partialReasons"])
        self.assertEqual(rec["partialReasons"], [])
        self.assertEqual(rec["window"], {"from": "2026-11-28T15:40:00Z", "to": self.END})  # still exactly 14 days
        e = rec["retentionEdge"]
        self.assertEqual((e["lagSeconds"], e["allowanceSeconds"], e["maxStartEdgeSeconds"]), (420, 720, 600))
        self.assertEqual(e["unobserved"], {"from": "2026-11-28T15:40:00Z", "to": "2026-11-28T15:50:00Z", "seconds": 600, "observed": False})
        s = rec["queries"]["Q2"]["series"][0]
        self.assertEqual((s["samples"], s["expectedSamples"], s["gaps"][0]["kind"]), (4031, 4033, "start_edge"))
        obs = {o["name"]: o["minimumRequired"] for o in rec["rawSamples"]["observed"]}
        self.assertEqual(obs["tootiye-prod-web"], 20160 - 7 - 1)  # min(edge 600, lag 420) / 60 -> 7
        # the record verifies (flag flipped as in the limitation test) and an edited queriedAt does not
        later = r50.parse_utc("2026-12-20T00:00:00Z")
        ok = dict(rec, testMode=False)
        self.assertEqual(r50.verify_record(ok, self.inp, later), [])
        self.assertIn("record_differs_from_recomputation", r50.verify_record(dict(ok, queriedAt="2026-12-12T15:52:00Z"), self.inp, later))
        self.assertIn("queried_at_outside_export_end_and_capture_time",
                      r50.verify_record(dict(ok, queriedAt="2026-12-12T16:30:00Z"), self.inp, later))
        # the allowance boundary: lag 300 -> allowance 600 = edge 600 passes; lag 299 -> 599 < 600 fails
        self.assertEqual(self.cap(self.END, "2026-12-12T16:00:00Z", queried="2026-12-12T15:45:00Z")["verdictProposal"],
                         "COMPLETE_WITH_RETENTION_EDGE")
        self.assertEqual(self.cap(self.END, "2026-12-12T16:00:00Z", queried="2026-12-12T15:44:59Z")["verdictProposal"], "PARTIAL")

    def test_retention_edge_negative_cases(self):
        cases = [  # (first_offset, last_trim, queried, counts, skip, expected reason fragment)
            (600, 0, "2026-12-12T15:40:00Z", None, None, "start_edge_not_explained_by_retention"),  # lag 0
            (900, 0, "2026-12-12T15:47:00Z", None, None, "start_edge_exceeds_retention_allowance:900.0s>720s"),
            (1200, 0, "2026-12-12T16:00:00Z", None, None, "start_edge_not_explained_by_retention"),  # lag 1200 > 900
            (600, 300, "2026-12-12T15:47:00Z", None, None, "end_edge_gap:300.0s"),
            (600, 0, "2026-12-12T15:47:00Z", {"tootiye-prod-web": 20151}, None, "low_raw_count:20151<20152"),
            (600, 0, "2026-12-12T15:47:00Z", {"tootiye-prod-web": 20162}, None, "count_above_expected:20162>20161"),
            (600, 0, "2026-12-12T15:47:00Z", None, (ts("2026-12-05T00:00:00Z"), ts("2026-12-05T00:05:00Z")), "interior_gap:600.0s"),
        ]
        for i, (off, trim, q, counts, skip, frag) in enumerate(cases):
            self.full(self.END, first_offset=off, last_trim=trim, counts=counts, skip=skip)
            rec = self.cap(self.END, "2026-12-12T16:10:00Z", queried=q)
            self.assertEqual(rec["verdictProposal"], "PARTIAL", i)
            self.assertTrue(any(frag in r for r in rec["partialReasons"]), (i, frag, rec["partialReasons"][:5]))
            self.assertIsNone(rec["retentionEdge"]["unobserved"], i)
        # no --queried-at at all (the log still says 15:47): not explained, and the log binding fails
        self.full(self.END, first_offset=600)
        rec = self.cap(self.END, "2026-12-12T16:10:00Z", queried="2026-12-12T15:47:00Z", declare=False)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("export_log_queried_at_differs_from_declared", rec["partialReasons"])
        self.assertTrue(any("start_edge_not_explained_by_retention" in r for r in rec["partialReasons"]))

    def test_review_f1_declared_lag_cannot_relabel_missing_data(self):
        # data really starts at START + 1200; the request asked for START + 300 at 15:40:30; the operator declares 15:55
        self.full(self.END, first_offset=1200)
        self.write_log(first_offset=300, queried="2026-12-12T15:40:30Z")
        rec = self.cap(self.END, "2026-12-12T16:10:00Z", queried="2026-12-12T15:55:00Z", keep_log=True)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        for frag in ("export_log_queried_at_differs_from_declared", "first_point_not_at_requested_start:Q1"):
            self.assertIn(frag, rec["partialReasons"])
        # honest log (same declared instant) still catches it: the first point is not at the requested start
        self.write_log(first_offset=300, queried="2026-12-12T15:55:00Z")
        rec = self.cap(self.END, "2026-12-12T16:10:00Z", queried="2026-12-12T15:55:00Z", keep_log=True)
        self.assertIn("first_point_not_at_requested_start:Q2", rec["partialReasons"])
        # and without any export log, no COMPLETE verdict at all
        os.remove(os.path.join(self.inp, "export-log.json"))
        rec = self.cap(self.END, "2026-12-12T16:10:00Z", queried="2026-12-12T15:55:00Z", keep_log=True)
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertTrue(any(r.startswith("export_log_missing") for r in rec["partialReasons"]))

    def test_review_f2_non_canonical_nan_is_not_a_value(self):
        self.full(self.END)
        q2 = os.path.join(self.inp, "Q2.json")
        doc = self.load(q2)
        doc["data"]["result"][0]["values"][100][1] = "nan"
        with open(q2, "w") as fh:
            json.dump(doc, fh)
        rec = self.cap(self.END, "2026-12-12T16:00:00Z")
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        self.assertIn("Q2/tootiye-prod-web:non_finite_points:1", rec["partialReasons"])

    def test_grid_defects_are_partial(self):
        end = ts(self.END)
        self.full(self.END)
        q1 = os.path.join(self.inp, "Q1.json")
        doc = self.load(q1)
        doc["data"]["result"][0]["values"].insert(5, doc["data"]["result"][0]["values"][5])  # duplicate timestamp
        doc["data"]["result"][1]["values"][7][0] += 7                                         # one point off the grid
        doc["data"]["result"][2]["values"].append([end + 300, "1"])                             # point after END
        doc["data"]["result"][3]["values"][-1][0] -= 1                                          # last point 1 s before END
        with open(q1, "w") as fh:
            json.dump(doc, fh)
        rec = self.cap(self.END, "2026-12-12T16:00:00Z")
        self.assertEqual(rec["verdictProposal"], "PARTIAL")
        joined = " ".join(rec["partialReasons"])
        for frag in ("duplicate_timestamps:1", "off_grid_points:1", "points_outside_window:1", "mariadb-wp:end_edge_gap:1.0s"):
            self.assertIn(frag, joined)

    def test_queried_at_and_step_refusals(self):
        self.full(self.END)
        base = ["capture", "--input-dir", self.inp, "--export-end", self.END, "--fake-now", "2026-12-12T16:00:00Z"]
        for q, why in (("2026-12-12T15:39:59Z", "queried_at_before_export_end"), ("2026-12-12T16:00:01Z", "queried_at_after_capture_time"),
                       ("2026-12-12 15:47", "queried_at_format")):
            rc, res = self.run_cli(*(base + ["--out", os.path.join(self.d, "q%s.json" % why), "--queried-at", q]), env=TEST_ENV)
            self.assertEqual(rc, 3)
            self.assertIn(why, res["refused"])
        rc, res = self.run_cli(*(base + ["--out", os.path.join(self.d, "s.json"), "--step", "250"]), env=TEST_ENV)
        self.assertEqual(rc, 3)  # 250 s does not divide 14 days: END could not be a grid point

    def write_log(self, first_offset=600, method="POST", queried="2026-12-12T15:47:00Z", tamper=None, end=None):
        end_s = end or self.END
        end = int(ts(end_s))
        req = queried.replace("Z", ".000Z")
        srv = email.utils.format_datetime(r50.parse_utc(queried), usegmt=True)
        files = []
        for q in r50.PROMQL:
            p = os.path.join(self.inp, q["id"] + ".json")
            if os.path.isfile(p):
                files.append({"file": q["id"] + ".json", "query": q["range"], "start": end - 14 * 86400 + first_offset, "end": end,
                              "step": 300, "httpStatus": 200, "serverDate": srv, "requestedAt": req, "sha256": r50.sha256_file(p)})
        p = os.path.join(self.inp, "Q1-count.json")
        if os.path.isfile(p):
            files.append({"file": "Q1-count.json", "query": r50.PROMQL[0]["instant"], "time": end, "httpStatus": 200,
                          "serverDate": srv, "requestedAt": req, "sha256": r50.sha256_file(p)})
        log = {"exportEnd": end_s, "step": 300, "method": method, "queriedAt": queried, "files": files}
        if tamper:
            tamper(log)
        with open(os.path.join(self.inp, "export-log.json"), "w") as fh:
            json.dump(log, fh)

    def test_export_log_is_cross_checked(self):
        self.full(self.END, first_offset=600)
        self.write_log()
        rec = self.cap(self.END, "2026-12-12T16:00:00Z", queried="2026-12-12T15:47:00Z", keep_log=True)
        self.assertEqual(rec["verdictProposal"], "COMPLETE_WITH_RETENTION_EDGE", rec["partialReasons"])
        self.assertIn("export-log", rec["inputs"])
        bad = [(dict(method="GET"), "export_log_method_not_post"),
               (dict(queried="2026-12-12T15:48:00Z"), "export_log_queried_at_differs_from_declared"),
               (dict(tamper=lambda l: l["files"].append(dict(l["files"][0]))), "export_log_duplicate_or_malformed_entries"),
               (dict(tamper=lambda l: [f.update(serverDate="Sat, 12 Dec 2026 15:39:00 GMT") for f in l["files"]]),
                "export_log_end_after_server_time:Q1"),
               (dict(tamper=lambda l: [f.pop("serverDate") for f in l["files"]]), "export_log_server_date_missing:Q1"),
               (dict(tamper=lambda l: l["files"][0].update(requestedAt="2026-12-12T15:41:00.000Z")),
                "export_log_start_not_explained_by_request_time:Q1"),
               (dict(tamper=lambda l: l["files"][0].update(sha256="0" * 64)), "export_log_sha256_mismatch:Q1"),
               (dict(tamper=lambda l: l["files"][1].update(start=l["files"][1]["start"] + 7)), "export_log_start_off_grid:Q2"),
               (dict(tamper=lambda l: l["files"].pop()), "export_log_missing_entry:Q1-count"),
               (dict(tamper=lambda l: l["files"][2].update(query="up")), "export_log_query_mismatch:Q3")]
        for kw, frag in bad:
            self.write_log(**kw)
            rec = self.cap(self.END, "2026-12-12T16:00:00Z", queried="2026-12-12T15:47:00Z", keep_log=True)
            self.assertEqual(rec["verdictProposal"], "PARTIAL", frag)
            self.assertIn(frag, rec["partialReasons"])

    def test_export_script_uses_post_and_the_catalog(self):
        js = r50.export_script("grafanacloud-prom")
        self.assertIn('"grafanacloud-prom"', js)
        self.assertIn("method: 'POST'", js)
        self.assertNotIn("method: 'GET'", js)
        for q in r50.PROMQL:
            self.assertIn(json.dumps(q["range"])[1:-1], js)
        self.assertIn(json.dumps(r50.PROMQL[0]["instant"])[1:-1], js)
        node = shutil.which("node")
        if node:
            p = os.path.join(self.d, "x.js")
            with open(p, "w") as fh:
                fh.write(js)
            import subprocess
            self.assertEqual(subprocess.run([node, "--check", p], capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
