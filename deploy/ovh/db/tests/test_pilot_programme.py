"""Phase 09-A review #14 N1: teka_pilot_programme.py (dry run, validation, SQL shape). The live run on a migrated
teka_test_* database is part of the preflight rehearsal (EV/…/preflight-r4)."""
import contextlib
import io
import json
import os
import re
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import teka_pilot_programme as pp  # noqa: E402

OK = ["record", "--starts-on", "2026-12-15", "--recorded-by", "operateur", "--reference", "decision proprietaire 2026-12-11"]


def run(args):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        rc = pp.main(args)
    return rc, buf.getvalue()


class PilotProgrammeTests(unittest.TestCase):
    def test_dry_run_prints_sql_and_connects_to_nothing(self):
        with mock.patch.object(pp.subprocess, "run") as sp:
            rc, out = run(OK + ["--dbname", "postgres://x@y/teka_production"])
        sp.assert_not_called()
        self.assertEqual(rc, 0)
        self.assertIn("DRY RUN", out)
        self.assertIn('"starts_on": "2026-12-15"', out)
        self.assertIn("INSERT INTO teka_v2_release.pilot_programme", out)

    def test_values_are_psql_variables_and_every_column_is_written(self):
        self.assertNotRegex(pp.RECORD, r"2026-|operateur")
        for col in ("first_lesson_date", "last_lesson_date", "starts_on", "recorded_by", "reference", "recorded_at"):
            self.assertIn(col + " = excluded." + col, pp.RECORD)
        self.assertEqual(pp.WINDOW, ("2026-09-01", "2026-09-11"))

    def test_record_and_remove_refuse_with_a_switch_on_and_never_write_a_switch(self):
        for action in ("record", "remove"):
            self.assertIn(pp.SWITCHES_OFF, pp.script(action))
        for action in ("record", "remove", "verify"):
            self.assertFalse(re.search(r"\b(UPDATE|INSERT INTO|DELETE FROM)\s+teka_v2\w*\.runtime_toggle", pp.script(action), re.I))
            self.assertIn("current_user <> 'teka_migrator'", pp.script(action))

    def test_refusals(self):
        bad = {
            "starts_on_not_a_date": ["--starts-on", "15/12/2026"],
            "starts_on_must_be_after_the_window": ["--starts-on", "2026-09-05"],
            "starts_on_too_far": ["--starts-on", "2028-01-01"],
            "recorded_by_invalid": ["--recorded-by", "  "],
            "reference_invalid": ["--reference", "x\ny"],
        }
        for want, override in bad.items():
            args = list(OK)
            i = args.index(override[0])
            args[i + 1] = override[1]
            rc, out = run(args)
            self.assertEqual(rc, 2, want)
            self.assertTrue(json.loads(out)["refused"].startswith(want), out)
        rc, out = run(OK + ["--confirm"])
        self.assertEqual((rc, json.loads(out)["refused"]), (2, "dbname_required_with_confirm"))
        for conn in ("postgres://teka_migrator:s3cret@h/teka_test_x", "host=h user=teka_migrator password=s3cret dbname=teka_test_x"):
            with mock.patch.object(pp.subprocess, "run") as sp:
                rc, out = run(OK + ["--confirm", "--dbname", conn])
            sp.assert_not_called()
            self.assertEqual(rc, 2)
            self.assertTrue(json.loads(out)["refused"].startswith("password_in_dbname"))
            self.assertNotIn("s3cret", out)
        self.assertIn("session_user <> 'teka_migrator'", pp.GUARD)
        self.assertIn("FOR SHARE", pp.SWITCHES_OFF)

    def test_confirm_runs_one_transaction_with_variables(self):
        fake = mock.Mock(returncode=0, stdout=json.dumps({"database": "teka_test_x", "switchesOn": 0, "programme": [
            {"id": 1, "starts_on": "2026-12-15"}]}).encode(), stderr=b"")
        with mock.patch.object(pp.subprocess, "run", return_value=fake) as sp:
            rc, out = run(OK + ["--confirm", "--dbname", "postgres://teka_migrator@h/teka_test_x"])
        self.assertEqual(rc, 0, out)
        cmd = sp.call_args[0][0]
        self.assertIn("--single-transaction", cmd)
        self.assertIn("starts_on=2026-12-15", cmd)
        self.assertIn("ON_ERROR_STOP=1", cmd)


if __name__ == "__main__":
    unittest.main(verbosity=2)
