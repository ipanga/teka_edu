#!/usr/bin/env python3
"""Offline unit tests of teka_db_recovery.py (no Docker, no database, no network). Real ssh-keygen for signatures."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BK, "..", "..", ".."))
sys.path.insert(0, BK)
import teka_db_recovery as b  # noqa: E402

def rd(path, mode="r"):
    with open(path, mode, **({} if "b" in mode else {"encoding": "utf-8"})) as fh:
        return fh.read()


def wr(path, data):
    with open(path, "wb" if isinstance(data, bytes) else "w") as fh:
        fh.write(data)


BROKER_SRC = rd(os.path.join(BK, "teka_db_recovery.py"))


def toc(*entries):
    return "\n".join([";", "; Archive created at 2026-11-19 10:00:00 UTC", ";"] + list(entries)) + "\n"


class TestStaticSafety(unittest.TestCase):
    """T10: no standing power, no bypass. The broker text never disables a guard or edits the seal."""

    FORBIDDEN = (r"DISABLE\s+TRIGGER", r"NO\s+FORCE\s+ROW", r"DISABLE\s+ROW\s+LEVEL", r"session_replication_role", r"ALTER\s+SYSTEM",
                 r"SESSION\s+AUTHORIZATION\s+[a-z\"']", r"UPDATE\s+public\.database_purpose", r"DELETE\s+FROM\s+public\.database_purpose",
                 r"TRUNCATE", r"PROGRAM\s+'", r"CREATE\s+(OR\s+REPLACE\s+)?FUNCTION", r"CREATE\s+ROLE\s+(?!teka_)", r"ALTER\s+ROLE\s+\w+\s+(WITH\s+)?(SUPERUSER|BYPASSRLS)",
                 r"CREATE\s+EXTENSION", r"pg_read_server_files|pg_execute_server_program")

    def test_forbidden_constructs_absent(self):
        for pat in self.FORBIDDEN:
            self.assertIsNone(re.search(pat, BROKER_SRC), pat)
        # The only occurrences of these tokens are the refusal of a reference segment that would contain them.
        self.assertEqual([l.strip() for l in BROKER_SRC.splitlines() if "connect" in l and "\\\\" in l],
                         ['need(b"SESSION AUTHORIZATION" not in text and b"\\\\connect" not in text, "reference_segment_shape")'])

    def test_role_provisioning_only_in_disposable_clusters(self):
        uses = [l.strip() for l in BROKER_SRC.splitlines() if "PROVISION_SQL" in l and not l.startswith("PROVISION_SQL")]
        self.assertEqual(uses, ['self.psql("postgres").run("\\n".join(PROVISION_SQL) + "\\n")'])
        self.assertIn("class Disposable:", BROKER_SRC.split("def provision(self)")[0])

    def test_only_reviewed_temporary_grant_and_its_revoke(self):
        grants = re.findall(r"GRANT [A-Z, ]+ ON SCHEMA public TO [a-z_, ]+;", BROKER_SRC)
        self.assertEqual(set(grants), {"GRANT USAGE, CREATE ON SCHEMA public TO teka_authz, teka_editor;"})
        self.assertIn("REVOKE CREATE ON SCHEMA public FROM teka_authz, teka_editor;", BROKER_SRC)

    def test_seal_insert_names_only_id_and_purpose(self):
        ins = re.findall(r"INSERT INTO public\.database_purpose[^;]*;", BROKER_SRC)
        self.assertEqual(ins, ["INSERT INTO public.database_purpose (id, purpose) VALUES (1, 'canonical_production');"])

    def test_reconcile_plan_touches_only_listed_tables(self):
        targets = set(re.findall(r"(?:DELETE FROM|UPDATE) (public\.[a-z_]+)", b.RECONCILE_SQL))
        self.assertEqual(targets, set(b.RECONCILED_TABLES))
        self.assertNotIn("mail_outbox", b.RECONCILE_SQL)
        self.assertNotIn("audit_event", b.RECONCILE_SQL)
        self.assertNotIn("auth_two_factor", b.RECONCILE_SQL)
        self.assertNotIn("staff_role_grant", b.RECONCILE_SQL)

    def test_plan_sha_is_stable_and_bound(self):
        self.assertEqual(b.plan_sha256(), b.sha256_bytes(b.RECONCILE_SQL.encode()))

    def test_provisioning_lines_are_the_reviewed_ones(self):
        text = rd(os.path.join(REPO, "deploy/ovh/db/provision-teka-production.sql"))
        for line in b.PROVISION_SQL:
            self.assertIn(line, text)

    def test_token_ttls_pinned_to_auth(self):
        src = rd(os.path.join(REPO, "src/server/auth/auth.ts"))
        self.assertIn("VERIFICATION_EXPIRES_IN_SECONDS = 24 * 60 * 60;", src)
        self.assertIn("RESET_EXPIRES_IN_SECONDS = 30 * 60;", src)
        self.assertIn("cookieCache: { enabled: false }", src)
        self.assertEqual(b.EMAIL_VERIFICATION_TTL_SECONDS, 86400)
        self.assertEqual(b.RESET_TTL_SECONDS, 1800)

    def test_frozen_migrations_unchanged_by_this_branch(self):
        r = subprocess.run(["git", "-C", REPO, "diff", "--name-only", "46b9e7d658ce1d95723aea5e09be4308e3840384", "--", "src/server/db/migrations"],
                           capture_output=True, text=True)
        if r.returncode == 0:
            self.assertEqual(r.stdout.strip(), "")


class TestRecords(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")

    def tearDown(self):
        shutil.rmtree(self.d)

    def write(self, name, data):
        p = os.path.join(self.d, name)
        with open(p, "wb") as fh:
            fh.write(data)
        return p

    def test_non_canonical_record_refused(self):
        p = self.write("r.json", json.dumps({"a": 1}).encode())
        with self.assertRaises(b.Refused) as c:
            b.load_record(p)
        self.assertEqual(c.exception.code, "record_not_canonical")

    def test_symlink_record_refused(self):
        p = self.write("r.json", b.canonical_json({"a": 1}))
        os.symlink(p, os.path.join(self.d, "l.json"))
        with self.assertRaises(b.Refused):
            b.load_record(os.path.join(self.d, "l.json"))

    def fence(self, **over):
        f = {"datconnlimit": 0, "datallowconn": True, "app_login": False, "migrator_login": False, "other_backends": 0,
             "non_admin_backends_cluster": 0, "prepared_xacts": 0, "logical_slots": 0, "transaction_read_only": "on",
             "system_identifier": "7700000000000000001", "server_version_num": 170011, "database": "teka_production", "captured_at": "2026-11-19T10:00:00Z"}
        f.update(over)
        return f

    def test_fence_predicate_requires_every_exclusion(self):
        self.assertTrue(b.fence_predicate(self.fence()))
        for k, v in (("datconnlimit", 16), ("app_login", True), ("migrator_login", True), ("other_backends", 1),
                     ("non_admin_backends_cluster", 2), ("prepared_xacts", 1), ("logical_slots", 1), ("transaction_read_only", "off")):
            self.assertFalse(b.fence_predicate(self.fence(**{k: v})), k)

    def point(self, **over):
        p = {"schema": b.SCHEMA_POINT, "kind": "recovery_point", "interval_evidence": "fenced_equal", "recovery_point_id": "a" * 32,
             "source": {"database": "teka_production", "system_identifier": "7700000000000000001"},
             "archive": {"format": "custom", "plaintext_sha256": "1" * 64, "plaintext_bytes": 10, "ciphertext_sha256": "2" * 64,
                         "ciphertext_bytes": 20, "object_key": ""},
             "fence": {"t_dump_sha256": "3" * 64, "t_final_sha256": "4" * 64, "t_dump_captured_at": "2026-11-19T10:00:00Z",
                       "t_final_captured_at": "2026-11-19T10:05:00Z"},
             "manifest_digest": "5" * 64, "catalog_digest": "6" * 64, "globals_digest": "7" * 64, "journal": "x", "release_sha": "8" * 40,
             "issued_at": "2026-11-19T10:06:00Z"}
        p.update(over)
        return p

    def test_point_only_fenced_equal_is_adoptable(self):
        b.check_point(self.point())
        for ev in ("owner_attested", "unknown", "unplanned_snapshot", ""):
            with self.assertRaises(b.Refused) as c:
                b.check_point(self.point(interval_evidence=ev))
            self.assertEqual(c.exception.code, "hold_interval_evidence_not_fenced")

    def test_plain_archive_lane_refused(self):
        p = self.point()
        p["archive"] = dict(p["archive"], format="plain")
        with self.assertRaises(b.Refused) as c:
            b.check_point(p)
        self.assertEqual(c.exception.code, "archive_format_not_custom")

    def test_fence_order_required(self):
        p = self.point()
        p["fence"] = dict(p["fence"], t_final_captured_at="2026-11-19T09:00:00Z")
        with self.assertRaises(b.Refused):
            b.check_point(p)

    def target(self, **over):
        t = {"schema": b.SCHEMA_TARGET, "kind": "target_authorization", "operation": "adopt", "recovery_point_sha256": "1" * 64,
             "bundle_sha256": "2" * 64, "broker_sha256": "3" * 64, "plan_id": b.PLAN_ID, "plan_sha256": "4" * 64,
             "target": {"hostname": "db2.example", "system_identifier": "7711111111111111111", "database": "teka_production", "nonce": "c" * 32},
             "issued_at": "2026-11-19T10:00:00Z", "expires_at": "2026-11-19T12:00:00Z", "statement": b.TARGET_STATEMENT}
        t.update(over)
        return t

    def test_target_window_and_statement(self):
        now = b.parse_utc("2026-11-19T10:30:00Z", "x")
        b.check_target_record(self.target(), now)
        bad = [self.target(expires_at="2026-11-19T17:00:01Z"), self.target(statement="ok"), self.target(operation="restore"),
               self.target(plan_id="other/1")]
        for t in bad:
            with self.assertRaises(b.Refused):
                b.check_target_record(t, now)
        with self.assertRaises(b.Refused) as c:
            b.check_target_record(self.target(), b.parse_utc("2026-11-19T12:00:00Z", "x"))
        self.assertEqual(c.exception.code, "target_expired_or_future")


class TestSignatures(unittest.TestCase):
    """Real ssh-keygen: dedicated principal and namespaces; P3 namespace and other keys refused."""

    def setUp(self):
        if not os.path.isfile(b.SSH_KEYGEN):
            self.skipTest("ssh-keygen absent")
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")
        self.root = os.path.join(self.d, "root")
        os.makedirs(self.root)
        wr(os.path.join(self.root, b.TEST_MARKER), "")
        self.e = b.Env({"TEKA_DBREC_TEST_ROOT": self.root})
        self.key = os.path.join(self.d, "k")
        subprocess.run([b.SSH_KEYGEN, "-q", "-t", "ed25519", "-N", "", "-C", "unit", "-f", self.key], check=True)
        pub = rd(self.key + ".pub").split()[1]
        self.signers = os.path.join(self.d, "allowed_signers")
        wr(self.signers, 'teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n' % pub)
        self.pin = b.sha256_file(self.signers)
        self.rec = os.path.join(self.d, "rec.json")
        wr(self.rec, b.canonical_json({"x": 1}))

    def tearDown(self):
        shutil.rmtree(self.d)

    def sign(self, ns):
        sig = self.rec + ".sig"
        if os.path.exists(sig):
            os.unlink(sig)
        subprocess.run([b.SSH_KEYGEN, "-q", "-Y", "sign", "-f", self.key, "-n", ns, self.rec], check=True)
        return sig

    def test_valid_and_namespace_separation(self):
        fp = b.read_allowed_signers(self.signers, self.pin, self.e)
        data = rd(self.rec, "rb")
        b.verify_signature(data, self.sign(b.NS_POINT), self.signers, fp, b.NS_POINT)
        with self.assertRaises(b.Refused):
            b.verify_signature(data, self.sign(b.NS_POINT), self.signers, fp, b.NS_TARGET)
        with self.assertRaises(b.Refused):
            b.verify_signature(data, self.sign("teka-release-approval@v1"), self.signers, fp, b.NS_POINT)
        with self.assertRaises(b.Refused):
            b.verify_signature(data + b" ", self.sign(b.NS_POINT), self.signers, fp, b.NS_POINT)

    def test_pin_and_p3_signers_refused(self):
        with self.assertRaises(b.Refused):
            b.read_allowed_signers(self.signers, "0" * 64, self.e)
        p3 = os.path.join(self.d, "p3")
        wr(p3, rd(self.signers).replace('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1"',
                                                                  'teka-release-owner namespaces="teka-release-approval@v1"'))
        with self.assertRaises(b.Refused) as c:
            b.read_allowed_signers(p3, b.sha256_file(p3), self.e)
        self.assertEqual(c.exception.code, "signers_shape")


class TestArchiveInventory(unittest.TestCase):
    T = ["public.a", "public.b", "drizzle.__drizzle_migrations"]
    S = ["public.a_id_seq"]

    def good(self):
        return ["10; 0 16400 TABLE DATA public a teka_migrator", "11; 0 16401 TABLE DATA public b teka_migrator",
                "12; 0 16402 TABLE DATA drizzle __drizzle_migrations teka_migrator", "13; 0 0 SEQUENCE SET public a_id_seq teka_migrator"]

    def test_exact_inventory_selected(self):
        sel = b.select_archive_data(toc("5; 1259 16390 TABLE public a teka_migrator", *self.good(), "20; 2620 1 TRIGGER public a t teka_migrator"), self.T, self.S)
        self.assertEqual(sel, self.good())

    def test_refusals(self):
        cases = {
            "archive_table_data_not_in_reference": self.good() + ["14; 0 16403 TABLE DATA public evil teka_migrator"],
            "archive_inventory_incomplete": self.good()[1:],
            "archive_data_entry_refused": self.good() + ["15; 0 0 BLOB METADATA - 16500 postgres"],
            "archive_toc_line_shape": self.good() + ["garbage line"],
        }
        for code, lines in cases.items():
            with self.assertRaises(b.Refused) as c:
                b.select_archive_data(toc(*lines), self.T, self.S)
            self.assertEqual(c.exception.code, code, code)
        with self.assertRaises(b.Refused) as c:
            b.select_archive_data(toc(*(self.good() + [self.good()[0]])), self.T, self.S)
        self.assertEqual(c.exception.code, "archive_table_data_not_in_reference")
        with self.assertRaises(b.Refused) as c:
            b.select_archive_data(toc(*(self.good() + ["16; 0 1 MATERIALIZED VIEW DATA public mv teka_migrator"])), self.T, self.S)
        self.assertEqual(c.exception.code, "archive_data_entry_refused")
        with self.assertRaises(b.Refused):
            b.select_archive_data(toc(*(self.good() + ["17; 0 1 TABLE DATA other x teka_migrator"])), self.T, self.S)

    def test_owner_runs(self):
        e = [(1, "FUNCTION public f() teka_migrator", "teka_migrator"), (2, "FUNCTION public g() teka_authz", "teka_authz"),
             (3, "ACL public FUNCTION g() teka_authz", "teka_authz"), (4, "ACL - SCHEMA public pg_database_owner", "pg_database_owner"),
             (5, "FUNCTION public h() teka_editor", "teka_editor")]
        self.assertEqual(b.owner_runs(e), [(None, [1]), ("teka_authz", [2, 3]), (None, [4]), ("teka_editor", [5])])
        with self.assertRaises(b.Refused):
            b.owner_runs([(9, "FUNCTION public x() postgres", "postgres")])


class TestAdoptScript(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")
        os.makedirs(os.path.join(self.d, "schema"))
        segs = {}
        for i, (g, role) in enumerate((("pre", ""), ("pre", "teka_authz"), ("purpose_triggers", ""), ("post", ""), ("acl", "teka_editor"))):
            fn = "schema/%03d_%s.sql" % (i, g)
            text = ("-- trusted %s\n" % g).encode()
            wr(os.path.join(self.d, fn), text)
            segs.setdefault(g, []).append({"file": fn, "sha256": b.sha256_bytes(text), "role": role})
        tables = sorted(set(b.PRE_SEAL_TABLES + (b.SEAL_TABLE,) + b.RECONCILED_TABLES + b.MUST_BE_EMPTY + ("public.child_profile", "drizzle.__drizzle_migrations")))
        self.bundle = {"inventory": {"tables": tables, "sequences": ["public.audit_event_id_seq"], "copy_columns": {t: ["id"] for t in tables}},
                       "expected": {"tables": {t: [1, "a" * 64] for t in tables}, "sequences": {"public.audit_event_id_seq": "7"}},
                       "sequences": {"public.audit_event_id_seq": "7"},
                       "reference": {"catalog_digest": "b" * 64, "globals_digest": "c" * 64, "journal": "h:1", "schema_release": "0023_production_purpose"},
                       "segments": segs, "data": {t: {"file": "data/%03d.bin" % i} for i, t in enumerate(tables)}}
        self.e = b.Env({})

    def tearDown(self):
        shutil.rmtree(self.d)

    def script(self, **kw):
        return b.adopt_script(self.bundle, self.d, "/stage", "7711111111111111111", "2026-11-19T10:00:00Z", self.e, **kw)

    def test_order_and_single_transaction(self):
        s = self.script()
        self.assertEqual(s.count("\nBEGIN TRANSACTION"), 1)
        self.assertEqual(s.count("COMMIT;"), 1)
        self.assertTrue(s.rstrip().endswith("COMMIT;\n\\echo teka_phase:100".rstrip()))
        pos = lambda needle: s.index(needle)  # noqa: E731
        self.assertLess(pos("BEGIN TRANSACTION"), pos("$teka_g0$"))
        self.assertLess(pos("$teka_g0$"), pos("GRANT USAGE, CREATE ON SCHEMA public"))
        self.assertLess(pos("-- trusted pre"), pos("\\copy \"public\".\"staff_guard\""))
        self.assertLess(pos("\\copy \"public\".\"staff_guard\""), pos("-- trusted purpose_triggers"))
        self.assertLess(pos("-- trusted purpose_triggers"), pos("INSERT INTO public.database_purpose"))
        self.assertLess(pos("INSERT INTO public.database_purpose"), pos("\\copy \"public\".\"child_profile\""))
        self.assertLess(pos("\\copy \"public\".\"child_profile\""), pos("$teka_m$"))
        self.assertLess(pos("$teka_m$"), pos("teka-recovery-reconcile/1"))
        self.assertLess(pos("teka-recovery-reconcile/1"), pos("$teka_inv$"))
        self.assertLess(pos("$teka_inv$"), pos("-- trusted post"))  # invariants proven before ENABLE RLS exists
        self.assertLess(pos("-- trusted post"), pos("-- trusted acl"))
        self.assertLess(pos("-- trusted acl"), pos("REVOKE CREATE ON SCHEMA public"))
        self.assertIn("SET ROLE teka_editor;\n-- trusted acl", s)
        self.assertLess(pos("REVOKE CREATE ON SCHEMA public"), pos("$teka_final$"))
        self.assertLess(pos("$teka_final$"), pos("COMMIT;"))
        self.assertNotIn("\\copy \"public\".\"database_purpose\"", s)
        self.assertIn("SET ROLE teka_authz;", s)
        self.assertIn("setval('\"public\".\"audit_event_id_seq\"'::pg_catalog.regclass, 7::bigint, true)", s)
        for line in s.splitlines():
            if line.startswith("\\"):
                self.assertTrue(line.startswith(("\\set ", "\\echo teka_phase:", "\\copy \"")), line)
            if line.startswith("\\copy"):
                self.assertRegex(line, r"FROM '/stage/data/[0-9]{3}\.bin' WITH \(FORMAT binary\)$")

    def test_tampered_segment_refused(self):
        wr(os.path.join(self.d, self.bundle["segments"]["post"][0]["file"]), b"DROP TABLE x;")
        with self.assertRaises(b.Refused) as c:
            self.script()
        self.assertEqual(c.exception.code, "segment_sha_mismatch")

    def test_values_are_validated_not_interpolated(self):
        self.bundle["sequences"]["public.audit_event_id_seq"] = "7); DROP TABLE x; --"
        with self.assertRaises(b.Refused):
            self.script()
        self.bundle["sequences"]["public.audit_event_id_seq"] = "7"
        self.bundle["expected"]["tables"]["public.child_profile"] = [1, "x' OR '1'='1"]
        with self.assertRaises(b.Refused):
            self.script()
        self.bundle["expected"]["tables"]["public.child_profile"] = [1, "a" * 64]
        self.bundle["inventory"]["copy_columns"]["public.child_profile"] = ['id"; DROP']
        with self.assertRaises(b.Refused):
            self.script()

    def test_injection_only_in_test_mode(self):
        prod = self.script()
        self.assertNotIn("TR099", prod)
        self.assertNotIn("pg_sleep", prod)
        self.assertEqual(b.Env({"TEKA_DBREC_TEST_INJECT": "fail:10"}.copy() if False else {}).injection(), ("", -1, 0))


class TestEnvAndPrivacy(unittest.TestCase):
    def test_test_variables_refused_in_production(self):
        with self.assertRaises(b.Refused) as c:
            b.Env({"TEKA_DBREC_TEST_PSQL_ADMIN": "sh -c evil"})
        self.assertEqual(c.exception.code, "test_variables_refused")

    def test_test_root_requires_marker(self):
        d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")
        try:
            with self.assertRaises(b.Refused):
                b.Env({"TEKA_DBREC_TEST_ROOT": d})
        finally:
            shutil.rmtree(d)

    def test_sqlstates_only(self):
        err = (b"psql:<stdin>:12: ERROR:  23505\nDETAIL:  Key (email)=(rcanary@x.invalid) already exists.\n"
               b"psql:<stdin>:40: ERROR:  TR020\n")
        self.assertEqual(b.sqlstates(err), ["23505", "TR020"])

    def test_cli_usage(self):
        self.assertEqual(b.main([], {}), 2)
        self.assertEqual(b.main(["adopt", "--bogus=1"], {}), 2)
        self.assertEqual(b.main(["adopt", "--point=x"], {}), 2)


class TestPrivateCopy(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")
        self.src = os.path.join(self.d, "bundle")
        os.makedirs(os.path.join(self.src, "schema"))
        os.makedirs(os.path.join(self.src, "data"))
        seg = b"-- seg\n"
        dat = b"PGCOPY\n\xff\r\n\x00rows"
        wr(os.path.join(self.src, "schema", "001_pre.sql"), seg)
        wr(os.path.join(self.src, "data", "000.bin"), dat)
        self.doc = {"schema": b.SCHEMA_BUNDLE, "segments": {"pre": [{"file": "schema/001_pre.sql", "sha256": b.sha256_bytes(seg), "role": ""}],
                                                            "purpose_triggers": [], "post": [], "acl": []},
                    "data": {"public.a": {"file": "data/000.bin", "sha256": b.sha256_bytes(dat), "rows": 1}}}
        wr(os.path.join(self.src, "bundle.json"), b.canonical_json(self.doc))

    def tearDown(self):
        shutil.rmtree(self.d)

    def test_copy_and_verify(self):
        work = os.path.join(self.d, "w1")
        out = b.private_bundle_copy(self.src, work)
        self.assertEqual(out["_sha256"], b.sha256_file(os.path.join(self.src, "bundle.json")))
        self.assertEqual(oct(os.stat(os.path.join(work, "data", "000.bin")).st_mode & 0o777), "0o600")

    def test_symlink_and_mismatch_refused(self):
        os.unlink(os.path.join(self.src, "data", "000.bin"))
        wr(os.path.join(self.d, "elsewhere"), b"x")
        os.symlink(os.path.join(self.d, "elsewhere"), os.path.join(self.src, "data", "000.bin"))
        with self.assertRaises(OSError):
            b.private_bundle_copy(self.src, os.path.join(self.d, "w2"))
        os.unlink(os.path.join(self.src, "data", "000.bin"))
        wr(os.path.join(self.src, "data", "000.bin"), b"other")
        with self.assertRaises(b.Refused) as c:
            b.private_bundle_copy(self.src, os.path.join(self.d, "w3"))
        self.assertEqual(c.exception.code, "bundle_file_sha_mismatch")


if __name__ == "__main__":
    unittest.main()
