"""Unit tests: teka_backup_include.py on SYNTHETIC backup scripts in marked disposable roots (python3 -I)."""
import contextlib
import importlib.util
import io
import json
import os
import shutil
import stat
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("inc", os.path.join(HERE, "..", "teka_backup_include.py"))
inc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inc)

# Synthetic stand-in. It mirrors only VERIFIED facts (MARIADB_DATABASES quoting style from the A9 receipts, the empty
# POSTGRES_DATABASES=() array from the 2026-11-18 handoff); its loop body is illustrative, not the real script.
SYNTH = """#!/usr/bin/env bash
set -Eeuo pipefail
AWS_SECRET_ACCESS_KEY=synthetic-not-a-secret
RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
MARIADB_DATABASES=("footrdc_production" "acturdc_production" "sportrdc_production")
POSTGRES_DATABASES=()
for db in "${MARIADB_DATABASES[@]}"; do echo "mariadb/$db"; done
for db in "${POSTGRES_DATABASES[@]}"; do
  echo "postgresql/$db/${db}_TS.sql.zst.age"  # pg_dump "$db" | zstd | age
done
"""


class Root:
    def __init__(self, text=SYNTH, mode=0o700):
        self.dir = tempfile.mkdtemp(prefix="teka-bkeg-inc.")
        open(os.path.join(self.dir, inc.TEST_MARKER), "w").close()
        d = os.path.join(self.dir, "usr/local/sbin")
        os.makedirs(d)
        self.script = os.path.join(d, "ovh-db-backup.sh")
        with open(self.script, "w", newline="") as fh:
            fh.write(text)
        os.chmod(self.script, mode)
        self.env = {"TEKA_BKEG_TEST_ROOT": self.dir, "TEKA_BKEG_TEST_SYSTEMCTL_JSON": json.dumps(
            {"ovh-db-backup.service:ActiveState": "inactive", "ovh-db-backup.timer:ActiveState": "active"})}

    def run(self, *argv, **extra):
        env = dict(self.env, **extra)
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = inc.main(list(argv), env)
        return rc, out.getvalue(), err.getvalue()

    def text(self):
        with open(self.script) as fh:
            return fh.read()

    def close(self):
        shutil.rmtree(self.dir)


class IncludeTests(unittest.TestCase):
    def setUp(self):
        self.r = Root()

    def tearDown(self):
        self.r.close()

    def token(self, kind="include"):
        return f"--confirm={kind}:{inc.sha256_file(self.r.script)[:12]}"

    def test_plan_is_read_only_masks_and_shows_one_line_diff(self):
        before = self.r.text()
        rc, out, _ = self.r.run("plan")
        self.assertEqual(rc, 0)
        self.assertEqual(self.r.text(), before)
        self.assertIn("state=not_included", out)
        self.assertIn('-POSTGRES_DATABASES=()', out)
        self.assertIn('+POSTGRES_DATABASES=("teka_production")', out)
        self.assertNotIn("synthetic-not-a-secret", out)
        self.assertNotIn("age1qqqq", out)
        self.assertEqual(sum(1 for l in out.splitlines() if l.startswith(("+P", "-P"))), 2)
        self.assertIn("will NOT start the backup", out)

    def test_apply_changes_exactly_one_line_keeps_backup_and_mode(self):
        before = self.r.text()
        rc, out, err = self.r.run("apply", self.token())
        self.assertEqual(rc, 0, err)
        after = self.r.text()
        diff = [(a, b) for a, b in zip(before.splitlines(), after.splitlines()) if a != b]
        self.assertEqual(diff, [("POSTGRES_DATABASES=()", 'POSTGRES_DATABASES=("teka_production")')])
        self.assertEqual(len(before.splitlines()), len(after.splitlines()))
        with open(self.r.script + ".bak-teka") as fh:
            self.assertEqual(fh.read(), before)
        self.assertEqual(stat.S_IMODE(os.stat(self.r.script).st_mode), 0o700)
        rec = json.loads(out.splitlines()[0])
        self.assertEqual(rec["units_touched"], [])
        self.assertFalse(rec["service_started"])
        leftovers = [f for f in os.listdir(os.path.dirname(self.r.script)) if ".new." in f]
        self.assertEqual(leftovers, [])

    def test_apply_refuses_wrong_or_stale_token(self):
        rc, _, err = self.r.run("apply", "--confirm=include:000000000000")
        self.assertEqual(rc, 3)
        self.assertIn("bound to the current script hash", err)
        rc, _, _ = self.r.run("apply")
        self.assertEqual(rc, 3)

    def test_apply_refuses_when_service_running(self):
        env = {"TEKA_BKEG_TEST_SYSTEMCTL_JSON": json.dumps({"ovh-db-backup.service:ActiveState": "active"})}
        rc, _, err = self.r.run("apply", self.token(), **env)
        self.assertEqual(rc, 3)
        self.assertIn("running now", err)
        self.assertFalse(os.path.exists(self.r.script + ".bak-teka"))

    def test_apply_refuses_failed_syntax_and_leaves_no_trace(self):
        before = self.r.text()
        rc, _, err = self.r.run("apply", self.token(), TEKA_BKEG_TEST_SYNTAX="fail")
        self.assertEqual(rc, 3)
        self.assertIn("bash -n", err)
        self.assertEqual(self.r.text(), before)
        self.assertEqual(sorted(os.listdir(os.path.dirname(self.r.script))), ["ovh-db-backup.sh"])

    def test_second_apply_refused_and_rollback_restores_exact_bytes(self):
        before = self.r.text()
        self.assertEqual(self.r.run("apply", self.token())[0], 0)
        self.assertEqual(self.r.run("apply", self.token())[0], 3)
        rc, out, err = self.r.run("rollback", self.token("rollback"))
        self.assertEqual(rc, 0, err)
        self.assertEqual(self.r.text(), before)
        # the backup copy is kept, so a re-apply needs a deliberate removal
        rc, _, err = self.r.run("apply", self.token())
        self.assertEqual(rc, 3)
        self.assertIn("already exists", err)

    def test_rollback_refuses_if_someone_else_edited_since(self):
        self.assertEqual(self.r.run("apply", self.token())[0], 0)
        with open(self.r.script, "a") as fh:
            fh.write("# later unrelated edit\n")
        rc, _, err = self.r.run("rollback", self.token("rollback"))
        self.assertEqual(rc, 3)
        self.assertIn("manual review", err)

    def test_refusals_on_unexpected_script_shapes(self):
        cases = {
            "two array lines": SYNTH.replace("POSTGRES_DATABASES=()\n", "POSTGRES_DATABASES=()\nPOSTGRES_DATABASES=()\n"),
            "changed list": SYNTH.replace("POSTGRES_DATABASES=()", 'POSTGRES_DATABASES=("other_db")'),
            "never iterated": SYNTH.replace('"${POSTGRES_DATABASES[@]}"', "nothing"),
            "missing array": SYNTH.replace("POSTGRES_DATABASES=()\n", ""),
        }
        for name, text in cases.items():
            with self.subTest(name):
                r = Root(text)
                try:
                    before = r.text()
                    rc, _, err = r.run("apply", f"--confirm=include:{inc.sha256_file(r.script)[:12]}")
                    self.assertEqual(rc, 3, name)
                    self.assertIn("REFUSE", err)
                    self.assertEqual(r.text(), before)
                finally:
                    r.close()

    def test_refuses_world_writable_and_symlink(self):
        r = Root(mode=0o766)
        try:
            self.assertEqual(r.run("plan")[0], 3)
        finally:
            r.close()
        r = Root()
        try:
            real = r.script + ".real"
            os.rename(r.script, real)
            os.symlink(real, r.script)
            rc, _, err = r.run("plan")
            self.assertEqual(rc, 3)
            self.assertIn("symlink", err)
        finally:
            r.close()

    def test_production_mode_refuses_test_variables_and_unmarked_root(self):
        rc, _, err = self.r.run("plan", TEKA_BKEG_TEST_ROOT="/nonexistent")
        self.assertEqual(rc, 3)
        out, errb = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(errb):
            rc = inc.main(["plan"], {"TEKA_BKEG_TEST_SYNTAX": "skip"})
        self.assertEqual(rc, 3)
        self.assertIn("test variables are refused", errb.getvalue())

    def test_usage(self):
        self.assertEqual(self.r.run("bogus")[0], 2)
        self.assertEqual(self.r.run("plan", "--confirm=x")[0], 2)
        self.assertEqual(self.r.run("apply", "--confirm=a", "--confirm=b")[0], 2)

    def test_preflight_reports_rc_only(self):
        rc, out, _ = self.r.run("preflight")
        self.assertEqual(rc, 0)
        self.assertIn("nothing uploaded", out)
        self.assertEqual(self.r.run("preflight", TEKA_BKEG_TEST_PREFLIGHT_RC="1")[0], 3)

    def test_tool_never_references_unit_mutation_verbs(self):
        with open(os.path.join(HERE, "..", "teka_backup_include.py")) as fh:
            src = fh.read()
        for verb in ('"start"', '"stop"', '"restart"', '"enable"', '"disable"', '"daemon-reload"', '"mask"', "aws", "s3 cp"):
            self.assertNotIn(verb, src, verb)


if __name__ == "__main__":
    unittest.main(verbosity=2)
