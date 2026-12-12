"""Tests of teka_media_ops_check.py (Phase 10-A WEB media backup install check + disk guard). Synthetic files only.

The tests run as the invoking (non-root) user: --admin-uid is set to that user's uid, and --backup-user to that user's
name, so `backup_user_has_login_shell` is expected wherever the user has a login shell.
"""
import hashlib
import importlib.util
import io
import json
import os
import pwd
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("teka_media_ops_check", os.path.join(HERE, "..", "teka_media_ops_check.py"))
oc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(oc)

REC = "age1" + "q" * 58
REC2 = "age1" + "p" * 58
URL = "https://uptime.example.invalid/api/v1/heartbeat/FAKE-TOKEN-123"


def put(path, text):
    with open(path, "w") as fh:
        fh.write(text)


def append(path, text):
    with open(path, "a") as fh:
        fh.write(text)


def get(path):
    with open(path) as fh:
        return fh.read()


def run(*argv):
    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = oc.main(list(argv))
    return rc, json.loads(buf.getvalue())


class Base(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(prefix="teka-mopc-")
        self.me = pwd.getpwuid(os.getuid())
        w = self.t
        self.repo = os.path.join(w, "backup", "teka-v2-media")
        os.makedirs(os.path.join(self.repo, "snapshots"), mode=0o700)
        os.makedirs(os.path.join(self.repo, "objects"), mode=0o700)
        os.chmod(os.path.join(w, "backup"), 0o700)
        with open(os.path.join(self.repo, "config.json"), "w") as fh:
            json.dump({"format": "x", "encryption": "age", "recipients": [REC]}, fh)
        put(os.path.join(self.repo, "snapshots", "20261212T000000Z.json"), "{}")
        self.media = os.path.join(w, "media")
        os.makedirs(os.path.join(self.media, "a" * 64))
        put(os.path.join(self.media, "a" * 64, "manifest.json"), "{}")
        os.chmod(self.media, 0o755)
        os.chmod(os.path.join(self.media, "a" * 64), 0o755)
        os.chmod(os.path.join(self.media, "a" * 64, "manifest.json"), 0o644)
        self.etc = os.path.join(w, "etc")
        os.mkdir(self.etc)
        self.rec = self.write("media-backup-recipients.txt", REC + "\n", 0o644)
        self.env = self.write("media-offsite.env", get(os.path.join(HERE, "..", "..", "..", "..", "docs", "v2-phase10a", "ops", "media-offsite.env")), 0o644)
        self.creds = self.write("media-offsite-aws-credentials", "[ovh-media]\naws_access_key_id = AKFAKE\naws_secret_access_key = SKFAKE\n", 0o600)
        for job in ("teka-v2-media-backup", "teka-v2-media-offsite"):
            for kind in ("heartbeat", "alert"):
                self.write(f"{job}-{kind}.url", URL + "\n", 0o600)
        self.bin = os.path.join(w, "bin")
        os.mkdir(self.bin)
        aws = os.path.join(self.bin, "aws")
        put(aws, "#!/bin/sh\necho aws-cli/2.99.0 Python/3 Linux\n")
        os.chmod(aws, 0o755)
        self.old_path = os.environ["PATH"]
        os.environ["PATH"] = self.bin + os.pathsep + "/usr/bin:/bin"

    def tearDown(self):
        os.environ["PATH"] = self.old_path
        shutil.rmtree(self.t, ignore_errors=True)

    def write(self, name, text, mode):
        p = os.path.join(self.etc, name)
        with open(p, "w") as fh:
            fh.write(text)
        os.chmod(p, mode)
        return p

    def check(self, *extra, offsite=True):
        args = ["install-check", "--repo", self.repo, "--media-root", self.media, "--backup-user", self.me.pw_name,
                "--recipients", self.rec, "--env-file", self.env, "--aws-credentials", self.creds, "--url-dir", self.etc,
                "--admin-uid", str(os.getuid()), "--min-free-mib", "1"]
        if offsite:
            args.append("--offsite")
        rc, out = run(*(args + list(extra)))
        codes = sorted({p["code"] for p in out.get("problems", [])} - {"backup_user_has_login_shell"})
        return rc, out, codes


class InstallCheck(Base):
    def test_clean_install_passes(self):
        rc, out, codes = self.check()
        self.assertEqual(codes, [], out)
        self.assertEqual(out["facts"]["offsite"]["prefix"], "media/teka-v2")
        self.assertEqual(out["facts"]["offsite"]["retainDays"], 400)
        self.assertEqual(out["facts"]["repoSnapshots"], 1)
        self.assertTrue(out["facts"]["awsVersion"].startswith("aws-cli/"))

    def test_never_prints_secrets(self):
        os.chmod(self.creds, 0o644)  # make it fail too: still no value printed
        buf = io.StringIO()
        with redirect_stdout(buf):
            oc.main(["install-check", "--repo", self.repo, "--media-root", self.media, "--backup-user", self.me.pw_name,
                     "--recipients", self.rec, "--offsite", "--env-file", self.env, "--aws-credentials", self.creds,
                     "--url-dir", self.etc, "--admin-uid", str(os.getuid()), "--min-free-mib", "1"])
        s = buf.getvalue()
        for secret in ("AKFAKE", "SKFAKE", "FAKE-TOKEN", REC):
            self.assertNotIn(secret, s)

    def test_recipients_drift(self):
        put(self.rec, REC2 + "\n")
        self.assertIn("recipients_differ_from_repository", self.check()[2])

    def test_recipients_shape_and_mode(self):
        put(self.rec, "AGE-SECRET-KEY-1XYZ\n")
        self.assertIn("recipients_file_shape", self.check()[2])
        put(self.rec, REC + "\n")
        os.chmod(self.rec, 0o666)
        self.assertIn("recipients_file_group_or_world_writable", self.check()[2])

    def test_repo_ownership_and_parent_mode(self):
        os.chmod(os.path.dirname(self.repo), 0o755)
        self.assertIn("repo_parent_not_private_to_backup_user", self.check()[2])
        os.chmod(os.path.dirname(self.repo), 0o700)
        os.symlink("/etc/passwd", os.path.join(self.repo, "objects", "link"))
        self.assertIn("repo_not_owned_by_backup_user", self.check()[2])

    def test_plaintext_repo_refused(self):
        with open(os.path.join(self.repo, "config.json"), "w") as fh:
            json.dump({"format": "x", "encryption": "none", "recipients": []}, fh)
        self.assertIn("repo_not_age_encrypted", self.check()[2])

    def test_media_root_unreadable(self):
        f = os.path.join(self.media, "a" * 64, "manifest.json")
        os.chmod(f, 0o000)
        self.assertIn("media_root_not_readable_by_backup_user", self.check()[2])
        os.chmod(f, 0o644)

    def test_unknown_user(self):
        rc, out = run("install-check", "--repo", self.repo, "--media-root", self.media, "--backup-user",
                      "teka-no-such-user-xyz", "--recipients", self.rec, "--url-dir", self.etc, "--admin-uid", str(os.getuid()))
        self.assertEqual(rc, 1)
        self.assertIn("backup_user_missing", [p["code"] for p in out["problems"]])

    def test_env_secret_unknown_key_and_short_retention(self):
        append(self.env, "AWS_SECRET_ACCESS_KEY=abc\n")
        self.assertIn("env_unknown_key", self.check()[2])
        text = get(os.path.join(HERE, "..", "..", "..", "..", "docs", "v2-phase10a", "ops", "media-offsite.env"))
        put(self.env, text.replace("--retain-days 400", "--retain-days 30").replace("--expect-object-lock ", ""))
        codes = self.check()[2]
        self.assertIn("env_retain_days_too_short", codes)
        self.assertIn("env_check_without_object_lock", codes)

    def test_env_prefix_and_endpoint(self):
        text = get(os.path.join(HERE, "..", "..", "..", "..", "docs", "v2-phase10a", "ops", "media-offsite.env"))
        put(self.env, text.replace("media/teka-v2", "postgresql/teka_production"))
        self.assertIn("env_prefix_unsafe", self.check()[2])
        put(self.env, text.replace("https://s3.eu", "http://s3.eu"))
        self.assertIn("env_endpoint_not_https", self.check()[2])
        put(self.env, text.replace("--s3-prefix media/teka-v2 --s3-endpoint https://s3.eu-west-par.io.cloud.ovh.net --aws-profile ovh-media --expect", "--s3-prefix media/other --s3-endpoint https://s3.eu-west-par.io.cloud.ovh.net --aws-profile ovh-media --expect"))
        self.assertIn("env_dest_check_differ", self.check()[2])

    def test_credentials_shape_mode_and_section(self):
        os.chmod(self.creds, 0o640)
        self.assertIn("aws_credentials_mode_not_600", self.check()[2])
        os.chmod(self.creds, 0o600)
        put(self.creds, "[ovh-db-backup]\naws_access_key_id = A\naws_secret_access_key = B\n")
        self.assertIn("aws_credentials_sections", self.check()[2])
        put(self.creds, "[ovh-media]\naws_access_key_id = A\n")
        self.assertIn("aws_credentials_keys_missing", self.check()[2])
        os.remove(self.creds)
        self.assertIn("aws_credentials_missing", self.check()[2])

    def test_offsite_not_checked_without_flag(self):
        os.remove(self.creds)
        self.assertEqual(self.check(offsite=False)[2], [])

    def test_url_files(self):
        p = os.path.join(self.etc, "teka-v2-media-offsite-alert.url")
        put(p, "https://other.example.invalid/x\n")
        self.assertIn("url_files_differ", self.check()[2])
        put(p, "http://plain.example.invalid/x\n")
        self.assertIn("url_file_shape", self.check()[2])
        os.chmod(p, 0o644)
        self.assertIn("url_file_mode_not_600", self.check()[2])
        os.remove(p)
        self.assertIn("url_file_missing", self.check()[2])

    def test_aws_missing(self):
        os.remove(os.path.join(self.bin, "aws"))
        os.environ["PATH"] = self.bin
        self.assertIn("aws_cli_missing", self.check()[2])

    def test_pins(self):
        f = os.path.join(self.t, "tool.py")
        put(f, "print(1)\n")
        pins = os.path.join(self.t, "pins")
        put(pins, hashlib.sha256(b"print(1)\n").hexdigest() + "  " + f + "\n")
        rc, out, codes = self.check("--pins", pins)
        self.assertEqual(codes, [])
        self.assertEqual(out["facts"]["pinsChecked"], 1)
        put(f, "print(2)\n")
        self.assertIn("pin_mismatch", self.check("--pins", pins)[2])
        put(pins, "not a pin line\n")
        rc, out = run("install-check", "--repo", self.repo, "--pins", pins, "--admin-uid", str(os.getuid()))
        self.assertEqual(rc, 2)

    def test_checksum_env_keys_allowed_and_shaped(self):
        append(self.env, "AWS_REQUEST_CHECKSUM_CALCULATION=when_required\nAWS_RESPONSE_CHECKSUM_VALIDATION=when_required\n")
        self.assertEqual(self.check()[2], [])
        append(self.env, "AWS_REQUEST_CHECKSUM_CALCULATION=always\n")
        self.assertIn("env_value_shape", self.check()[2])

    def test_ancestor_not_traversable(self):
        os.chmod(self.etc, 0o600)  # owner without search: the recipients file cannot be reached
        try:
            rc, out, codes = self.check()
            self.assertIn("path_not_traversable_by_backup_user", codes)
        finally:
            os.chmod(self.etc, 0o755)

    def test_pins_not_utf8_is_usage_not_traceback(self):
        pins = os.path.join(self.t, "pins")
        with open(pins, "wb") as fh:
            fh.write(b"\xff\xfe\x00bad")
        rc, out = run("install-check", "--repo", self.repo, "--pins", pins, "--admin-uid", str(os.getuid()))
        self.assertEqual((rc, out["code"]), (2, "usage"))

    def test_disk_low_in_install_check(self):
        rc, out, codes = self.check("--min-free-mib", str(10 ** 12))
        self.assertIn("disk_low", codes)


class DiskGuard(unittest.TestCase):
    def test_ok_and_low(self):
        d = tempfile.mkdtemp(prefix="teka-mopc-")
        try:
            rc, out = run("disk-guard", "--path", d, "--min-free-mib", "1")
            self.assertEqual((rc, out["ok"]), (0, True))
            rc, out = run("disk-guard", "--path", d, "--min-free-mib", str(10 ** 12))
            self.assertEqual((rc, out["code"]), (3, "disk_low"))
            rc, out = run("disk-guard", "--path", os.path.join(d, "absent"), "--min-free-mib", "1")
            self.assertEqual((rc, out["code"]), (3, "disk_unknown"))
        finally:
            shutil.rmtree(d)

    def test_usage(self):
        self.assertEqual(run("disk-guard", "--path", "/tmp")[0], 2)

    def test_dropin_threshold_matches_install_check_default(self):
        dropin = os.path.join(HERE, "..", "..", "..", "..", "docs", "v2-phase10a", "ops", "systemd",
                              "teka-v2-media-backup.service.d", "10-disk-guard.conf")
        text = get(dropin)
        self.assertIn("disk-guard --path /srv/tootiye/backup/teka-media-backup --min-free-mib 2048", text)
        self.assertIn("/usr/local/lib/teka-edu-ops/media-backup/teka_media_ops_check.py", text)


class Pins(unittest.TestCase):
    def test_install_pins_match_this_tree(self):
        mp = os.path.join(HERE, "..", "..", "..", "..", "docs", "v2-phase10a", "ops", "make_pins.py")
        sp = importlib.util.spec_from_file_location("make_pins", mp)
        m = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(m)
        self.assertEqual(m.render(), get(os.path.join(os.path.dirname(mp), "install-pins.sha256")))
        self.assertEqual(len(m.MAP), 13)


if __name__ == "__main__":
    unittest.main()
