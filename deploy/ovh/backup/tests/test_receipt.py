"""Unit tests: teka_backup_receipt.py with SYNTHETIC receipts only (no S3, no PostgreSQL, no key). python3 -I."""
import contextlib
import copy
import datetime as dt
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, "..", file))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


rc_mod = load("receipt", "teka_backup_receipt.py")
rr_mod = load("rehearsal", "teka_restore_rehearsal.py")

SYSID = "7400000000000000001"          # synthetic production cluster id
OTHER = "7400000000000000999"          # synthetic rehearsal cluster id
KEY = "postgresql/teka_production/teka_production_20261201T020011Z.sql.zst.age"
SHA = "ab" * 32
NOW = dt.datetime(2026, 12, 1, 9, 0, 0, tzinfo=dt.timezone.utc)
DIGEST = "cd" * 32


def ident(captured, migrations=24, digest=DIGEST, sysid=SYSID, cls="canonical_production", db="teka_production"):
    return {"database": db, "system_identifier": sysid, "server_version_num": 170011, "purpose_class": cls,
            "purpose_row": {"purpose": "canonical_production", "database_name": "teka_production", "system_identifier": SYSID,
                            "sealed_at": "2026-11-30T10:00:00Z"},
            "purpose_rows": 1, "migrations": migrations, "latest_migration": "1764000000000", "public_tables": 40,
            "rls_enabled_tables": 12, "rls_forced_tables": 12, "schema_digest": digest, "captured_at": captured}


def good():
    host = {"hostname": "vps-34a67c11", "machine_id_sha256": "0" * 64}
    obj = {"kind": "teka-backup-object-evidence/1", "test_mode": False, "captured_at": "2026-12-01T08:10:00Z", "key": KEY,
           "bucket": "ovh-vps-db-backups-2026", "backup_ts": "2026-12-01T02:00:11Z", "bytes": 123456, "sha256": SHA,
           "head_content_length": 123456, "head_last_modified": "2026-12-01T02:00:40+00:00", "journal_bytes": 123456,
           "journal_backup_success": True, "temp_copy_removed": True, "host": host,
           "age": {"header": "age-encryption.org/v1", "x25519_stanzas": 1, "other_stanzas": 0, "header_terminated": True}}
    src = {"kind": "teka-db-identity/1", "test_mode": False, "host": host, "identity": ident("2026-12-01T02:05:00Z")}
    restored = ident("2026-12-01T08:40:00Z", sysid=OTHER, cls="closed", db="teka_restore_check_20261201")
    rst = {"kind": "teka-restore-evidence/1", "test_mode": False, "crypto": "age+zstd", "key": KEY, "encrypted_sha256": SHA,
           "encrypted_bytes": 123456, "decryption": "PASS", "decompression": "PASS", "result": "PASS",
           "finished_at": "2026-12-01T08:41:00Z", "restored": restored,
           "cleanup": {"container_removed": True, "workdir_removed": True, "identity_copies_found": 0, "identity_unchanged": True}}
    gate = {"kind": "teka-db-identity/1", "test_mode": False, "host": host, "identity": ident("2026-12-01T08:50:00Z")}
    return obj, src, rst, gate


def v(parts, **kw):
    o, s, r, g = parts
    return rc_mod.validate(o, s, r, g, kw.pop("sysid", SYSID), kw.pop("now", NOW), kw.pop("max_age", 24.0), **kw)


class ValidateTests(unittest.TestCase):
    def test_complete_chain_is_valid_and_yields_the_evidenced_digest(self):
        errs, sha = v(good())
        self.assertEqual(errs, [])
        self.assertEqual(sha, SHA)

    def test_an_arbitrary_claimed_sha_is_never_accepted(self):
        errs, sha = v(good(), claimed="ef" * 32)
        self.assertIsNone(sha)
        self.assertTrue(any("arbitrary SHA" in e for e in errs))
        errs, sha = v(good(), claimed=SHA)
        self.assertEqual((errs, sha), ([], SHA))

    def mutate(self, fn):
        p = [copy.deepcopy(x) for x in good()]
        fn(p)
        return v(p)

    def assertInvalid(self, fn, needle):
        errs, sha = self.mutate(fn)
        self.assertIsNone(sha, needle)
        self.assertTrue(any(needle in e for e in errs), (needle, errs))

    def test_each_binding_is_enforced(self):
        cases = [
            (lambda p: p[2].update(encrypted_sha256="ef" * 32), "hashed different ciphertext"),
            (lambda p: p[2].update(encrypted_bytes=1), "hashed different ciphertext"),
            (lambda p: p[0].update(head_content_length=999), "ContentLength"),
            (lambda p: p[0].update(journal_bytes=None), "journal"),
            (lambda p: p[0].update(journal_backup_success=False), "BACKUP SUCCESS"),
            (lambda p: p[0]["age"].update(x25519_stanzas=0), "X25519"),
            (lambda p: p[0]["age"].update(other_stanzas=1), "passphrase"),
            (lambda p: p[0]["age"].update(header="absent"), "not an age v1"),
            (lambda p: p[0]["host"].update(hostname="vps-fd370808"), "not captured on the DB VPS"),
            (lambda p: p[0].update(temp_copy_removed=False), "temporary copy"),
            (lambda p: p[1]["identity"].update(database="teka_dev"), "source identity is not teka_production"),
            (lambda p: p[1]["identity"].update(system_identifier=OTHER), "source cluster system identifier"),
            (lambda p: p[1]["identity"].update(purpose_class="closed"), "source purpose class"),
            (lambda p: p[1]["identity"]["purpose_row"].update(system_identifier=OTHER), "seal row"),
            (lambda p: p[1]["identity"].update(captured_at="2026-11-30T10:00:00Z"), "within 6 h"),
            (lambda p: p[2].update(result="FAIL"), "did not PASS"),
            (lambda p: p[2].update(decryption="FAIL"), "decryption"),
            (lambda p: p[2]["restored"].update(purpose_class="canonical_production"), "not closed"),
            (lambda p: p[2]["restored"].update(database="teka_production"), "production database name"),
            (lambda p: p[2]["restored"]["purpose_row"].update(system_identifier=OTHER), "restored seal row"),
            (lambda p: p[2]["restored"].update(system_identifier=SYSID), "rehearsal cluster is the production cluster"),
            (lambda p: p[2]["restored"].update(migrations=23), "restored migrations/schema"),
            (lambda p: p[2]["restored"].update(schema_digest="00" * 32), "restored migrations/schema"),
            (lambda p: p[2]["cleanup"].update(identity_copies_found=1), "hygiene"),
            (lambda p: p[2]["cleanup"].update(identity_unchanged=False), "hygiene"),
            (lambda p: p[2].update(key=KEY.replace("0200", "0300")), "another key"),
            (lambda p: p[3]["identity"].update(migrations=25), "changed since the backup"),
            (lambda p: p[3]["identity"].update(schema_digest="11" * 32), "changed since the backup"),
            (lambda p: p[3]["identity"].update(captured_at="2026-12-01T07:00:00Z"), "older than 1 h"),
            (lambda p: p[3]["identity"].update(captured_at="2026-12-01T01:00:00Z"), "predates the backup"),
            (lambda p: p[3]["identity"].update(system_identifier=OTHER), "gate cluster system identifier"),
            (lambda p: p[0].update(key="postgresql/other/teka_production_20261201T020011Z.sql.zst.age"), "does not match"),
        ]
        for fn, needle in cases:
            with self.subTest(needle):
                self.assertInvalid(fn, needle)

    def test_staleness_and_test_evidence(self):
        errs, sha = v(good(), now=NOW + dt.timedelta(days=2))
        self.assertIsNone(sha)
        self.assertTrue(any("older than 24 h" in e for e in errs))
        p = [copy.deepcopy(x) for x in good()]
        p[2]["test_mode"] = True
        errs, sha = v(p)
        self.assertTrue(any("TEST mode" in e for e in errs))
        self.assertEqual(v(p, accept_test=True), ([], SHA))

    def test_bad_expected_sysid_and_missing_evidence(self):
        self.assertIsNone(v(good(), sysid="abc")[1])
        p = list(good())
        p[2] = {}
        self.assertIsNone(v(p)[1])


class CliTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="teka-bkeg-rcpt.")
        open(os.path.join(self.dir, rc_mod.TEST_MARKER), "w").close()
        self.env = {"TEKA_BKEG_TEST_ROOT": self.dir}

    def tearDown(self):
        shutil.rmtree(self.dir)

    def cli(self, argv, env):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = rc_mod.main(argv, env)
        return rc, out.getvalue(), err.getvalue()

    def write_parts(self, parts):
        paths = []
        for name, p in zip(("object", "source", "restore", "gate"), parts):
            path = os.path.join(self.dir, name + ".json")
            with open(path, "w") as fh:
                json.dump(p, fh)
            paths.append(f"--{name}={path}")
        return paths

    def test_validate_cli_valid_and_invalid(self):
        args = ["validate"] + self.write_parts(good()) + [f"--expected-system-identifier={SYSID}", "--now=2026-12-01T09:00:00Z"]
        rc, out, err = self.cli(args, self.env)
        self.assertEqual(rc, 0, out + err)
        self.assertIn(f"migrate --backup-sha256={SHA} --expect-final-tag ", out)
        p = good()
        p[3]["identity"]["migrations"] = 99
        args = ["validate"] + self.write_parts(p) + [f"--expected-system-identifier={SYSID}", "--now=2026-12-01T09:00:00Z"]
        rc, out, _ = self.cli(args, self.env)
        self.assertEqual(rc, 3)
        self.assertIn("RECEIPT INVALID", out)
        self.assertNotIn("--backup-sha256=", out)

    def test_production_mode_refuses_test_options(self):
        args = ["validate"] + self.write_parts(good()) + [f"--expected-system-identifier={SYSID}", "--now=2026-12-01T09:00:00Z"]
        rc, _, err = self.cli(args, {})
        self.assertEqual(rc, 3)
        self.assertIn("test-mode option", err)
        rc, _, err = self.cli(args[:-1] + ["--accept-test-evidence"], {})
        self.assertEqual(rc, 3)

    def test_duplicate_and_unknown_options(self):
        self.assertEqual(self.cli(["validate", "--object=a", "--object=b"], self.env)[0], 2)
        self.assertEqual(self.cli(["object-evidence", "--bogus=1"], self.env)[0], 2)
        self.assertEqual(self.cli(["nope"], self.env)[0], 2)

    def test_object_evidence_in_test_mode_with_mock_ciphertext(self):
        identity = os.path.join(self.dir, "id.txt")
        plain = os.path.join(self.dir, "plain")
        enc = os.path.join(self.dir, "enc")
        with open(plain, "wb") as fh:
            fh.write(b"synthetic dump bytes\n" * 100)
        mock = os.path.join(HERE, "mock_age.py")
        recip = subprocess.run([sys.executable, "-I", mock, "keygen", "-o", identity], capture_output=True, text=True).stdout.strip()
        subprocess.run([sys.executable, "-I", mock, "-r", recip, "-o", enc, plain], check=True)
        size = os.path.getsize(enc)
        journal = os.path.join(self.dir, "journal.txt")
        with open(journal, "w") as fh:
            fh.write(f"BACKUP START: 20261201T020011Z\nOK: {KEY} ({size} bytes)\nBACKUP SUCCESS: 2026-12-01T02:01:00Z\n")
        env = dict(self.env, TEKA_BKEG_TEST_OBJECT_FILE=enc, TEKA_BKEG_TEST_JOURNAL=journal,
                   TEKA_BKEG_TEST_HEAD_JSON=json.dumps({"ContentLength": size, "LastModified": "2026-12-01T02:00:40+00:00"}))
        rc, out, err = self.cli(["object-evidence", f"--key={KEY}"], env)
        self.assertEqual(rc, 0, err)
        ev = json.loads(out)
        self.assertEqual(ev["bytes"], size)
        self.assertEqual(ev["journal_bytes"], size)
        self.assertTrue(ev["journal_backup_success"])
        self.assertEqual(ev["age"]["x25519_stanzas"], 1)
        self.assertTrue(ev["temp_copy_removed"])
        self.assertTrue(ev["test_mode"])
        self.assertEqual(os.listdir(os.path.join(self.dir, "tmp")), [])
        rc, _, err = self.cli(["object-evidence", "--key=mariadb/footrdc_production/x.sql.zst.age"], env)
        self.assertEqual(rc, 3)

    def test_journal_success_must_follow_in_the_same_run(self):
        j = f"BACKUP START: A\nOK: {KEY} (10 bytes)\nERROR: upload\nBACKUP START: B\nBACKUP SUCCESS: later run\n"
        self.assertEqual(rc_mod.journal_bytes_for(j, KEY), (10, False))
        j = f"OK: {KEY} (10 bytes)\nOK: other (5 bytes)\nBACKUP SUCCESS: x\n"
        self.assertEqual(rc_mod.journal_bytes_for(j, KEY), (10, True))
        self.assertEqual(rc_mod.journal_bytes_for("OK: something-else (1 bytes)", KEY), (None, False))


class SnapshotKeyTests(unittest.TestCase):
    SKEY = "postgresql/teka_production/snap15/teka_production_20261201T020011Z.dump.zst.age"

    def test_snapshot_and_daily_keys_are_accepted_others_refused(self):
        for k in (self.SKEY, self.SKEY.replace("snap15/", "daily/"), KEY):
            self.assertEqual(rc_mod.key_time(k).strftime("%Y%m%dT%H%M%SZ"), "20261201T020011Z", k)
        self.assertTrue(rc_mod.is_snapshot_key(self.SKEY))
        self.assertFalse(rc_mod.is_snapshot_key(KEY))
        for k in ("postgresql/teka_production/weekly/teka_production_20261201T020011Z.dump.zst.age",
                  "postgresql/teka_production/snap15/../teka_production_20261201T020011Z.dump.zst.age",
                  "postgresql/teka_production/snap15/teka_production_20261201T020011Z.snap.json"):
            with self.assertRaises(rc_mod.Refused):
                rc_mod.key_time(k)

    def test_snapshot_journal_line(self):
        sha = "ab" * 32
        ok = f"TEKA_SNAPSHOT_OK kind=snap15 key={self.SKEY} ciphertext_bytes=42 ciphertext_sha256={sha} captured_at=x\n"
        self.assertEqual(rc_mod.snapshot_journal_for(ok, self.SKEY), (42, True, sha))
        self.assertEqual(rc_mod.snapshot_journal_for("TEKA_SNAPSHOT_FAILED code=upload\n", self.SKEY), (None, False, None))
        other = ok.replace("20261201T020011Z", "20261201T021511Z")
        self.assertEqual(rc_mod.snapshot_journal_for(other, self.SKEY), (None, False, None))
        self.assertEqual(rc_mod.snapshot_journal_for(ok + ok, self.SKEY), (None, False, None))
        self.assertEqual(rc_mod.snapshot_journal_for(ok.replace("kind=snap15", "kind=daily"), self.SKEY), (None, False, None))
        nightly = f"BACKUP START: A\nOK: {self.SKEY} (42 bytes)\nBACKUP SUCCESS: x\n"
        self.assertEqual(rc_mod.snapshot_journal_for(nightly, self.SKEY), (None, False, None))

    def snap_parts(self):
        p = [copy.deepcopy(x) for x in good()]
        p[0]["key"] = self.SKEY
        p[0]["journal_sha256"] = p[0]["sha256"]
        p[2]["key"] = self.SKEY
        return p

    def test_snapshot_chain_valid_and_journal_sha_bound(self):
        errs, sha = v(self.snap_parts())
        self.assertEqual((errs, sha), ([], SHA))
        p = self.snap_parts()
        p[0]["journal_sha256"] = "ef" * 32
        errs, sha = v(p)
        self.assertIsNone(sha)
        self.assertTrue(any("recorded ciphertext SHA-256" in e for e in errs), errs)
        p = self.snap_parts()
        p[0]["journal_sha256"] = None
        self.assertIsNone(v(p)[1])


class SharedSqlTests(unittest.TestCase):
    def test_identity_sql_is_byte_identical_in_both_tools(self):
        self.assertEqual(rc_mod.IDENTITY_SQL, rr_mod.IDENTITY_SQL)

    def test_identity_sql_is_read_only(self):
        sql = rc_mod.IDENTITY_SQL.upper()
        self.assertIn("BEGIN TRANSACTION READ ONLY", sql)
        for verb in ("INSERT", "UPDATE", "DELETE", "TRUNCATE", "ALTER ", "DROP ", "CREATE ", "GRANT", "REVOKE", "COPY "):
            self.assertNotIn(verb, sql, verb)


if __name__ == "__main__":
    unittest.main(verbosity=2)
