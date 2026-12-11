"""Unit tests: teka_r51_assess.py on SYNTHETIC R50 records (test mode only; no production data)."""
import contextlib
import importlib.util
import io
import json
import os
import shutil
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, "..", file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


r50 = load("r50", "teka_r50_capture.py")
r51 = load("r51", "teka_r51_assess.py")
NOW = "2026-12-27T16:00:00Z"
END = "2026-12-27T15:50:00Z"
TEST_ENV = {"TEKA_R51_TEST": "1"}
QUIET = {"Q3": {r51.TEKA: 0.06, r51.FOOT: 1.75, r51.SPORT: 1.00, r51.MARIADB: 0.67},
         "Q4": {r51.TEKA: 393.0 - 63.0 + 20.0, r51.FOOT: 776.0, r51.SPORT: 547.0, r51.MARIADB: 1532.0},
         "Q2": {r51.TEKA: 0.0, r51.FOOT: 0.0, r51.SPORT: 17.0, r51.MARIADB: 0.0}}


class R51Tests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-r51-")
        self.inp = os.path.join(self.d, "in")
        os.makedirs(self.inp)

    def tearDown(self):
        shutil.rmtree(self.d)

    def fixture(self, over=None, oom_step=None, gap=None):
        """Write Q1-Q4 matrices (300 s step, 14 days) with constant values per container; Q2 is a counter that stays at
        its value, or rises by one at mid-window for the containers in oom_step."""
        vals = {q: dict(v) for q, v in QUIET.items()}
        for (q, n), v in (over or {}).items():
            vals[q][n] = v
        end = r50.parse_utc(END).timestamp()
        start = end - 14 * 86400
        for qid in ("Q1", "Q2", "Q3", "Q4"):
            result = []
            for n in r50.CONTAINERS.values():
                pts, t = [], start
                while t <= end:
                    if not (gap and gap[0] == qid and gap[1] == n and start + 86400 <= t < start + 86400 + 3600):
                        if qid == "Q2":
                            v = vals["Q2"][n] + (1.0 if oom_step and n in oom_step and t >= start + 7 * 86400 else 0.0)
                        elif qid == "Q1":
                            v = vals["Q4"][n] * 1048576
                        else:
                            v = vals[qid][n]
                        pts.append([t, str(v)])
                    t += 300
                result.append({"metric": {"name": n}, "values": pts})
            with open(os.path.join(self.inp, qid + ".json"), "w") as fh:
                json.dump({"status": "success", "data": {"resultType": "matrix", "result": result}}, fh)
        rec = r50.capture(self.inp, r50.parse_utc(NOW), True, r50.parse_utc(END))
        p = os.path.join(self.d, "record.json")
        with open(p, "w") as fh:
            json.dump(rec, fh)
        return p

    def throttle(self, share):
        p = os.path.join(self.d, "throttle.json")
        with open(p, "w") as fh:
            json.dump({"data": {"resultType": "vector", "result": [{"metric": {"name": n}, "value": [0, str(v)]} for n, v in share.items()]}}, fh)
        return p

    def cli(self, *args, env=TEST_ENV):
        out_path = os.path.join(self.d, "out-%d.json" % len(os.listdir(self.d)))
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = r51.main(["assess", *args] + (["--out", out_path] if "--allow-test-record" in args else []), env=env)
        summary = json.loads(buf.getvalue().strip().splitlines()[-1])
        full = None
        if os.path.exists(out_path):
            with open(out_path) as fh:
                full = json.load(fh)
        return rc, summary, full

    def test_quiet_window_keeps_allocations(self):
        rc, s, full = self.cli(self.fixture(), "--allow-test-record")
        self.assertEqual(rc, 0)
        self.assertEqual(s["proposal"], "KEEP_ALLOCATIONS")
        self.assertTrue(full["testMode"])
        self.assertFalse(full["productionMeasurement"])
        self.assertEqual(full["sportrdc"]["change"], "NONE")
        self.assertFalse(full["footrdc"]["donor"])

    def test_lifetime_counter_without_increase_is_not_a_kill(self):
        rc, s, full = self.cli(self.fixture(), "--allow-test-record")
        self.assertEqual(full["measured"][r51.SPORT]["oomKillIncrease"], 0.0)

    def test_oom_kill_increase_holds(self):
        rc, s, _ = self.cli(self.fixture(oom_step={r51.SPORT}), "--allow-test-record")
        self.assertEqual(s["proposal"], "HOLD_INVESTIGATE_KEEP_ALLOCATIONS")
        self.assertIn("OOM_KILL_INCREASE", s["findings"])

    def test_teka_memory_headroom_is_a_candidate(self):
        rc, s, full = self.cli(self.fixture({("Q4", r51.TEKA): 400.0}), "--allow-test-record")
        self.assertEqual(s["proposal"], "CHANGE_CANDIDATE_FOR_OWNER")
        self.assertEqual(full["teka"]["memory"], "HEADROOM_AT_RISK")
        self.assertEqual(full["sportrdc"]["change"], "NONE")  # memory need never draws on SportRDC

    def test_teka_over_stop_line_holds(self):
        rc, s, full = self.cli(self.fixture({("Q4", r51.TEKA): 450.0}), "--allow-test-record")
        self.assertEqual(s["proposal"], "HOLD_INVESTIGATE_KEEP_ALLOCATIONS")
        self.assertEqual(full["teka"]["memory"], "TRIGGER_MEMORY_736_CANDIDATE")

    def test_cpu_need_without_throttle_is_not_evaluable(self):
        rc, s, full = self.cli(self.fixture({("Q3", r51.TEKA): 0.70}), "--allow-test-record")
        self.assertEqual(full["teka"]["cpu"], "HEADROOM_AT_RISK")
        self.assertEqual(full["sportrdc"]["change"], "NONE")
        self.assertIn("NOT EVALUABLE", full["sportrdc"]["reason"])

    def test_cpu_need_with_safe_sport_is_a_candidate(self):
        rec = self.fixture({("Q3", r51.TEKA): 0.70, ("Q4", r51.SPORT): 400.0})
        rc, s, full = self.cli(rec, "--allow-test-record", "--throttle", self.throttle({r51.SPORT: 0.20}))
        self.assertEqual(full["sportrdc"]["change"], "CANDIDATE")
        self.assertEqual(s["proposal"], "CHANGE_CANDIDATE_FOR_OWNER")

    def test_cpu_need_with_unsafe_sport_is_refused(self):
        # SportRDC at 547 MiB (> 70 % of 736) as observed on 2026-12-06: not safe
        rec = self.fixture({("Q3", r51.TEKA): 0.70})
        rc, s, full = self.cli(rec, "--allow-test-record", "--throttle", self.throttle({r51.SPORT: 0.20}))
        self.assertEqual(full["sportrdc"]["change"], "NONE")
        self.assertIn("NOT SAFE", full["sportrdc"]["reason"])
        rec2 = os.path.join(self.d, "r2.json")
        shutil.copy(self.fixture({("Q3", r51.TEKA): 0.70, ("Q4", r51.SPORT): 400.0}), rec2)
        rc, s, full = self.cli(rec2, "--allow-test-record", "--throttle", self.throttle({r51.SPORT: 0.556}))
        self.assertEqual(full["sportrdc"]["change"], "NONE")

    def test_footrdc_never_donor_and_high_memory_holds(self):
        rc, s, full = self.cli(self.fixture({("Q4", r51.FOOT): 900.0}), "--allow-test-record")
        self.assertEqual(s["proposal"], "HOLD_INVESTIGATE_KEEP_ALLOCATIONS")
        self.assertFalse(full["footrdc"]["donor"])

    def test_partial_window_is_inconclusive(self):
        rc, s, _ = self.cli(self.fixture(gap=("Q4", r51.TEKA)), "--allow-test-record")
        self.assertEqual(s["proposal"], "INCONCLUSIVE_PARTIAL_KEEP_ALLOCATIONS")

    def test_refusals(self):
        rec = self.fixture()
        rc, s, _ = self.cli(rec, env={})
        self.assertEqual((rc, s["refused"].split(":")[0]), (3, "input_dir_required"))
        rc, s, _ = self.cli(rec, "--allow-test-record", env={})
        self.assertEqual((rc, s["refused"]), (3, "test_record_outside_test_mode"))
        # the production path verifies the record: a test record is never acceptable
        rc, s, _ = self.cli(rec, "--input-dir", self.inp, env={})
        self.assertEqual(rc, 1)
        self.assertIn("test_mode_record_never_acceptable", s["problems"])
        rc, s, _ = self.cli(rec, "--allow-test-record", "--throttle", self.throttle({r51.SPORT: 1.5}))
        self.assertEqual((rc, s["refused"]), (3, "throttle_share_out_of_range"))
        bad = os.path.join(self.d, "bad.json")
        with open(bad, "w") as fh:
            json.dump({"schema": "x"}, fh)
        rc, s, _ = self.cli(bad, "--allow-test-record")
        self.assertEqual((rc, s["refused"]), (3, "not_an_r50_record"))


if __name__ == "__main__":
    unittest.main()
