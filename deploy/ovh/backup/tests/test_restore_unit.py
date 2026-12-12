"""Unit tests: teka_restore_rehearsal.py without Docker (scanner, input guards, seal judgement, source policy)."""
import importlib.util
import os
import re
import shutil
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("rr", os.path.join(HERE, "..", "teka_restore_rehearsal.py"))
rr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rr)

KEY = "postgresql/teka_production/teka_production_20261201T020011Z.sql.zst.age"
SYSID = "7400000000000000001"
HEADER = b"--\n-- PostgreSQL database dump\n--\n\n"


def scan(data: bytes, chunk=7):
    s = rr.PlainDumpScanner()
    forwarded = b""
    for i in range(0, len(data), chunk):
        forwarded += s.feed(data[i:i + chunk])
    forwarded += s.finish()
    return s, forwarded


class ScannerTests(unittest.TestCase):
    def test_accepts_plain_dump_with_restrict_and_copy_data_and_forwards_everything(self):
        data = (HEADER + b"\\restrict AbC123\nSET statement_timeout = 0;\nCOPY public.t (a) FROM stdin;\n"
                b"\\\\connect looks like data\n\\N\nx\n\\.\nCREATE TABLE public.u (a int);\n\\unrestrict AbC123\n")
        s, fwd = scan(data)
        self.assertEqual(fwd, data)
        self.assertEqual(s.statements_copy, 1)

    def test_refuses_meta_commands_and_database_statements(self):
        for bad in (b"\\connect teka_production\n", b"\\c teka_production\n", b"\\! rm -rf /\n", b"\\copy t to '/x'\n",
                    b"\\i /etc/passwd\n", b"CREATE DATABASE teka_production WITH TEMPLATE = template0;\n",
                    b"ALTER DATABASE teka_production OWNER TO teka_migrator;\n", b"DROP DATABASE x;\n"):
            with self.subTest(bad):
                with self.assertRaises(rr.DumpRefused):
                    scan(HEADER + b"SET x = 1;\n" + bad + b"SELECT 1;\n")

    def test_refused_line_is_never_forwarded_even_when_split_across_chunks(self):
        s = rr.PlainDumpScanner()
        fwd = s.feed(HEADER + b"SELECT 1;\n\\con")
        self.assertNotIn(b"\\con", fwd)
        with self.assertRaises(rr.DumpRefused):
            s.feed(b"nect other\n")

    def test_refuses_non_dump_and_truncated_copy(self):
        with self.assertRaises(rr.DumpRefused):
            scan(b"SELECT 1;\n")
        with self.assertRaises(rr.DumpRefused):
            scan(HEADER + b"COPY public.t (a) FROM stdin;\n1\n")


class GuardTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="teka-bkeg-rr.")
        open(os.path.join(self.dir, rr.TEST_MARKER), "w").close()
        self.idf = os.path.join(self.dir, "id")
        self.enc = os.path.join(self.dir, "enc")
        for p in (self.idf, self.enc):
            open(p, "w").close()
        self.env = {"TEKA_BKEG_TEST_ROOT": self.dir}

    def tearDown(self):
        shutil.rmtree(self.dir)

    def opts(self, **kw):
        o = {"encrypted": self.enc, "key": KEY, "expected-sha256": "ab" * 32, "expected-system-identifier": SYSID,
             "identity": self.idf}
        o.update(kw)
        return o

    def test_input_guards(self):
        bad = [dict(key="mariadb/footrdc_production/x.sql.zst.age"), {"expected-sha256": "AB" * 32},
               {"expected-sha256": "short"}, {"expected-system-identifier": "x1"}, {"target-db": "teka_production"},
               {"target-db": "teka_dev"}, {"target-db": "teka_restore_check_BAD"}, {"identity": "/nonexistent"},
               {"encrypted": "/nonexistent"}]
        for b in bad:
            with self.subTest(b):
                r = rr.Rehearsal(self.opts(**b), self.env)
                with self.assertRaises(rr.Refused):
                    r.check_inputs()
        rr.Rehearsal(self.opts(), self.env).check_inputs()

    def test_production_mode_refuses_mocks_and_test_variables(self):
        with self.assertRaises(rr.Refused):
            rr.Rehearsal(self.opts(**{"age-cmd": "python3 mock_age.py"}), {})
        with self.assertRaises(rr.Refused):
            rr.Rehearsal(self.opts(image="postgres:latest"), {})
        with self.assertRaises(rr.Refused):
            rr.Rehearsal(self.opts(), {"TEKA_BKEG_TEST_X": "1"})
        with self.assertRaises(rr.Refused):
            rr.Rehearsal(self.opts(), {"TEKA_BKEG_TEST_ROOT": "/nonexistent"})

    def test_ciphertext_must_match_expected_sha_before_decryption(self):
        with open(self.enc, "wb") as fh:
            fh.write(b"age-encryption.org/v1\n-> X25519 x\n--- y\nzzz")
        r = rr.Rehearsal(self.opts(), self.env)
        with self.assertRaises(rr.Refused) as cm:
            r.verify_ciphertext()
        self.assertIn("differs", str(cm.exception))
        with open(self.enc, "wb") as fh:
            fh.write(b"not age")
        with self.assertRaises(rr.Refused):
            rr.Rehearsal(self.opts(), self.env).verify_ciphertext()

    def test_seal_judgement(self):
        r = rr.Rehearsal(self.opts(**{"target-db": "teka_restore_check_x"}), self.env)
        r.ev["v2"] = {"after": {"v2_schemas": 0, "switch_columns": 0, "switches_on": 0, "toggle_rows": 0}}
        ok = {"database": "teka_restore_check_x", "system_identifier": "999", "purpose_class": "closed", "purpose_rows": 1,
              "migrations": 24, "purpose_row": {"purpose": "canonical_production", "database_name": "teka_production",
                                                "system_identifier": SYSID}}
        self.assertEqual(r.judge(ok), [])
        for change, needle in ((dict(purpose_class="canonical_production"), "not 'closed'"),
                               (dict(system_identifier=SYSID), "production system identifier"),
                               (dict(purpose_rows=2), "exactly one"), (dict(migrations=0), "migration journal"),
                               (dict(purpose_row=None), "binding"),
                               (dict(purpose_row={"purpose": "canonical_production", "database_name": "teka_production",
                                                  "system_identifier": "1"}), "another cluster")):
            bad = dict(ok, **change)
            with self.subTest(needle):
                self.assertTrue(any(needle in p for p in r.judge(bad)), r.judge(bad))


class V2DisabledAfterRestoreTests(unittest.TestCase):
    """Phase 09-A: a restored copy never starts with V2 on."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        enc = os.path.join(self.tmp, "x.age")
        open(enc, "wb").close()
        idf = os.path.join(self.tmp, "id.txt")
        open(idf, "w").close()
        self.r = rr.Rehearsal({"encrypted": enc, "key": KEY, "expected-sha256": "0" * 64, "expected-system-identifier": SYSID,
                               "identity": idf, "target-db": "teka_restore_check_x"}, {"HOME": self.tmp, "PATH": os.environ.get("PATH", "")})
        self.ident = {"database": "teka_restore_check_x", "system_identifier": "999", "purpose_class": "closed", "purpose_rows": 1,
                      "migrations": 32, "purpose_row": {"purpose": "canonical_production", "database_name": "teka_production",
                                                        "system_identifier": SYSID}}

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_byte_identical_to_the_broker(self):
        import sys
        sys.path.insert(0, os.path.join(HERE, ".."))
        import teka_db_recovery as broker
        self.assertEqual(rr.V2_SWITCHES_OFF_SQL, broker.V2_RECONCILE_SQL)
        self.assertEqual(rr.V2_INVARIANT_SQL, broker.V2_INVARIANT_DO)

    def test_off_sql_only_updates_the_three_switch_singletons_to_false(self):
        upd = re.findall(r"UPDATE\s+(\S+)\s+SET\s+([^;]+);", rr.V2_SWITCHES_OFF_SQL)
        self.assertEqual(sorted(t for t, _ in upd), ["teka_v2.runtime_toggle", "teka_v2_pilot.runtime_toggle", "teka_v2_release.runtime_toggle"])
        for _, sets in upd:
            for a in sets.split(","):
                col, val = [x.strip() for x in a.split("=", 1)]
                self.assertIn(val, ("false", "pg_catalog.now()"), a)
        for f in ("DELETE ", "INSERT ", "TRUNCATE", "ALTER ", "DROP ", "GRANT ", "REVOKE ", "database_purpose"):
            self.assertNotIn(f, rr.V2_SWITCHES_OFF_SQL + rr.V2_INVARIANT_SQL)

    def test_state_query_is_read_only(self):
        self.assertIn("BEGIN TRANSACTION READ ONLY", rr.V2_STATE_SQL)
        for f in SourcePolicyTests.FORBIDDEN:
            self.assertNotIn(f, rr.V2_STATE_SQL.upper(), f)

    def judge(self, after):
        self.r.ev["v2"] = {"restored": {}, "after": after}
        return self.r.judge(self.ident)

    def test_judgement(self):
        off = {"v2_schemas": 3, "switch_columns": 8, "switches_on": 0, "toggle_rows": 3, "admitted_households": 2, "canonical_db": False,
               "family_open_read": False, "family_open_write": False, "pilot_programme_rows": 1}
        self.assertEqual(self.judge(off), [])
        self.assertEqual(self.judge({"v2_schemas": 0, "switch_columns": 0, "switches_on": 0, "toggle_rows": 0}), [])  # V1 backup
        # 0032 (APP stream): a restored pilot_programme row is kept and enables nothing: the family gates must read closed
        for change in (dict(switches_on=1), dict(toggle_rows=2), dict(canonical_db=True), dict(canonical_db=None),
                       dict(family_open_read=True), dict(family_open_write=True), dict(family_open_read=None)):
            with self.subTest(change):
                self.assertTrue(any("V2 disabled" in p for p in self.judge(dict(off, **change))))
        self.assertTrue(any("unreviewed V2 schema set" in p for p in self.judge(dict(off, v2_schemas=1))))
        self.assertTrue(any("unreviewed V2 schema set" in p for p in self.judge({"v2_schemas": 0, "superadmin": 1, "switches_on": 0, "toggle_rows": 0})))
        self.r.ev.pop("v2", None)
        self.assertTrue(any("not established" in p for p in self.r.judge(self.ident)))

    def test_switch_off_runs_before_the_judgement_in_one_transaction(self):
        with open(os.path.join(HERE, "..", "teka_restore_rehearsal.py")) as fh:
            src = fh.read()
        self.assertLess(src.index("self.restore(zst)\n            self.v2_disable()"), src.index("problems = self.judge(ident)"))
        self.assertIn('"\\\\set ON_ERROR_STOP on\\nBEGIN;\\n" + V2_SWITCHES_OFF_SQL + V2_INVARIANT_SQL + "\\nCOMMIT;\\n"', src)


class SourcePolicyTests(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(HERE, "..", "teka_restore_rehearsal.py")) as fh:
            self.src = fh.read()

    FORBIDDEN = ("UPDATE ", "DELETE ", "TRUNCATE", "DISABLE TRIGGER", "ALTER ", "RENAME", "INSERT ", "DROP ",
                 "SESSION_REPLICATION_ROLE", "GRANT ", "REVOKE ", "COPY ")

    def test_every_sql_the_tool_executes_is_fixed_and_never_mutates_or_reseals(self):
        # Everything sent to psql: the two fixed scripts and the literal statements of self.psql(...) calls.
        calls = re.findall(r"self\.psql\(([^\n]*)\)", self.src)
        literals = [c for c in calls if "SQL" not in c]
        self.assertTrue(literals)
        for text in [rr.IDENTITY_SQL] + literals:
            for f in self.FORBIDDEN:
                self.assertNotIn(f, text.upper(), (f, text[:80]))
        setup = [l for l in rr.SETUP_SQL.splitlines() if l and not l.startswith("\\set")]
        self.assertEqual(len(setup), 5)  # 09-B: + teka_preflight (AUTH-ROLE)
        self.assertTrue(all(l.startswith("CREATE ROLE teka_") and "NOLOGIN" in l and "PASSWORD" not in l for l in setup))
        create_db = [c for c in literals if "CREATE DATABASE" in c]
        self.assertEqual(len(create_db), 1)  # only the disposable target, name checked by TARGET_RE

    def test_no_adopt_or_reseal_mode_exists(self):
        code = re.sub(r'"""[\s\S]*?"""', "", self.src)  # docstrings describe what is NOT done
        for word in ("adopt", "reseal", "promote", "teka_production\" OWNER", "pg_terminate"):
            self.assertNotIn(word, code.lower() if word.islower() else code, word)

    def test_container_is_offline_volume_free_and_labelled(self):
        run_call = re.search(r'self\.docker\.run\(\["run", "-d"[\s\S]*?\]\)', self.src).group(0)
        for needle in ('"--network", "none"', '"--tmpfs"', '"--pull", "never"', "LABEL"):
            self.assertIn(needle, run_call)
        for bad in ('"-v"', "--volume", "--mount", '"-p"', "--publish", "--privileged", "host"):
            self.assertNotIn(bad, run_call)
        self.assertIn('"rm", "-fv"', self.src)

    def test_identity_is_only_passed_by_path(self):
        self.assertIn('"-i", self.identity', self.src)
        self.assertNotIn("read_identity", self.src)


if __name__ == "__main__":
    unittest.main(verbosity=2)


class SnapshotKeyLayout(unittest.TestCase):
    """09-B: the drill accepts the teka-db-snapshot-job keys (snap15/, daily/) and still refuses anything else."""

    def test_snapshot_prefixes(self):
        ok = ["postgresql/teka_production/teka_production_20261211T175311Z.dump.zst.age",
              "postgresql/teka_production/snap15/teka_production_20261211T175311Z.dump.zst.age",
              "postgresql/teka_production/daily/teka_production_20261211T000711Z.dump.zst.age"]
        bad = ["postgresql/teka_production/weekly/teka_production_20261211T175311Z.dump.zst.age",
               "postgresql/teka_production/snap15/../teka_production_20261211T175311Z.dump.zst.age",
               "postgresql/footrdc/snap15/teka_production_20261211T175311Z.dump.zst.age",
               "postgresql/teka_production/snap15/snap15/teka_production_20261211T175311Z.dump.zst.age"]
        for k in ok:
            self.assertTrue(rr.KEY_RE.match(k), k)
        for k in bad:
            self.assertFalse(rr.KEY_RE.match(k), k)

