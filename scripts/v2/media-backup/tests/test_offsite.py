"""Tests of teka_media_offsite.py (Phase 07-C off-site copy) on synthetic, fictional repositories.

Run: python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -p 'test_offsite.py' -v
Needs `age` / `age-keygen`. The S3 destination is tests/fake_aws.py (a local STAND-IN, not OVHcloud).
"""
import fcntl
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.dirname(HERE)
sys.path.insert(0, TOOLS)
sys.path.insert(0, HERE)
import teka_media_backup as mb  # noqa: E402
import teka_media_offsite as mo  # noqa: E402
from test_teka_media_backup import add_manifest_dir, run as run_mb, tree_hashes  # noqa: E402

HAVE_AGE = shutil.which("age") is not None and shutil.which("age-keygen") is not None
OFFSITE = os.path.join(TOOLS, "teka_media_offsite.py")


def run_mo(*argv):
    import io
    from contextlib import redirect_stdout

    buf = io.StringIO()
    with redirect_stdout(buf):
        code = mo.main(list(argv))
    return code, json.loads(buf.getvalue())


@unittest.skipUnless(HAVE_AGE, "age not installed")
class OffsiteBase(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(prefix="teka-offsite-")
        self.src = os.path.join(self.t, "store")
        os.mkdir(self.src)
        self.digests = [add_manifest_dir(self.src, f"M{i}") for i in range(3)]
        self.key = os.path.join(self.t, "id.agekey")
        subprocess.run(["age-keygen", "-o", self.key], check=True, capture_output=True)
        rec = subprocess.run(["age-keygen", "-y", self.key], check=True, capture_output=True).stdout
        self.recip = os.path.join(self.t, "recipients.txt")
        with open(self.recip, "wb") as fh:
            fh.write(rec)
        self.repo = os.path.join(self.t, "repo")
        code, out = run_mb("backup", "--media-root", self.src, "--repo", self.repo, "--encrypt-to", self.recip, "--stamp", "20260108T000000Z")
        self.assertEqual(code, 0, out)
        self.snap_sha = out["snapshotSha256"]
        self.dest = os.path.join(self.t, "offsite")
        os.mkdir(self.dest)
        self.ledger = os.path.join(self.t, "ledger.jsonl")
        self.s3root = os.path.join(self.t, "s3")
        os.mkdir(self.s3root)
        bindir = os.path.join(self.t, "bin")
        os.mkdir(bindir)
        shim = os.path.join(bindir, "aws")
        with open(shim, "w") as fh:
            fh.write(f"#!/bin/sh\nexec {sys.executable} -I {os.path.join(HERE, 'fake_aws.py')} \"$@\"\n")
        os.chmod(shim, 0o755)
        self.env_backup = dict(os.environ)
        os.environ["PATH"] = bindir + os.pathsep + os.environ["PATH"]
        os.environ["FAKE_S3_ROOT"] = self.s3root
        os.environ["TEKA_OFFSITE_TEST_ENDPOINT_OK"] = "1"

    def tearDown(self):
        os.environ.clear()
        os.environ.update(self.env_backup)
        for dp, dns, fs in os.walk(self.t):
            for d in dns:
                try:
                    os.chmod(os.path.join(dp, d), 0o755)
                except OSError:
                    pass
        shutil.rmtree(self.t, ignore_errors=True)

    S3 = ("--s3-bucket", "teka-test-bucket", "--s3-prefix", "media/teka-v2", "--s3-endpoint", "http://stand-in")

    def push_dir(self):
        return run_mo("push", "--repo", self.repo, "--dest-dir", self.dest, "--ledger", self.ledger)

    def second_backup(self, stamp="20260109T000000Z"):
        os.chmod(self.src, 0o755)
        self.digests.append(add_manifest_dir(self.src, "M9"))
        code, out = run_mb("backup", "--media-root", self.src, "--repo", self.repo, "--encrypt-to", self.recip, "--stamp", stamp)
        self.assertEqual(code, 0, out)
        return out["snapshotSha256"]


class CopySet(OffsiteBase):
    def test_push_copy_set_order_and_idempotence(self):
        code, out = self.push_dir()
        self.assertEqual(code, 0, out)
        self.assertGreater(out["pushed"], 0)
        self.assertIn("tmp", out["ignored"])
        self.assertIn(".lock", out["ignored"])
        self.assertFalse(os.path.exists(os.path.join(self.dest, "tmp")))
        self.assertFalse(os.path.exists(os.path.join(self.dest, ".lock")))
        self.assertEqual(out["snapshotSha256"], self.snap_sha)
        code, out2 = self.push_dir()
        self.assertEqual((code, out2["pushed"], out2["present"]), (0, 0, out["pushed"]))
        code, chk = run_mo("check", "--dest-dir", self.dest, "--ledger", self.ledger, "--repo", self.repo)
        self.assertEqual(code, 0, chk)

    def test_plaintext_repository_refused(self):
        plain = os.path.join(self.t, "plain")
        code, out = run_mb("backup", "--media-root", self.src, "--repo", plain, "--plaintext", "--stamp", "20260108T000000Z")
        self.assertEqual(code, 0, out)
        code, out = run_mo("push", "--repo", plain, "--dest-dir", self.dest)
        self.assertEqual((code, out["code"]), (3, "repo_not_encrypted"))
        self.assertEqual(os.listdir(self.dest), [])

    def test_backup_lock_held_refused(self):
        fd = os.open(os.path.join(self.repo, ".lock"), os.O_RDWR)
        fcntl.flock(fd, fcntl.LOCK_EX)
        old = mo.LOCK_WAIT_S
        mo.LOCK_WAIT_S = 1
        try:
            code, out = self.push_dir()
        finally:
            mo.LOCK_WAIT_S = old
            os.close(fd)
        self.assertEqual((code, out["code"]), (3, "repo_locked"))
        self.assertEqual(os.listdir(self.dest), [])

    def test_restore_from_offsite_copy(self):
        self.assertEqual(self.push_dir()[0], 0)
        pulled = os.path.join(self.t, "pulled")
        code, out = run_mo("pull", "--dest-dir", self.dest, "--to", pulled)
        self.assertEqual(code, 0, out)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "latest", "--deep", "--identity", self.key, "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual(code, 0, out)
        target = os.path.join(self.t, "restored")
        code, out = run_mb("restore", "--repo", pulled, "--snapshot", "latest", "--target", target, "--identity", self.key, "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual(code, 0, out)
        self.assertEqual(tree_hashes(target), tree_hashes(self.src))


class Tamper(OffsiteBase):
    def obj(self, root):
        return sorted(os.path.join(root, "objects", n) for n in os.listdir(os.path.join(root, "objects")))[0]

    def test_tampered_object_at_destination(self):
        self.assertEqual(self.push_dir()[0], 0)
        o = self.obj(self.dest)
        os.chmod(o, 0o600)
        with open(o, "r+b") as fh:
            fh.seek(40)
            fh.write(b"X")
        code, out = run_mo("check", "--dest-dir", self.dest, "--ledger", self.ledger)
        self.assertEqual(code, 1)
        self.assertEqual({p["code"] for p in out["problems"]}, {"remote_conflict"})
        # A later push never overwrites it and holds the next snapshot back.
        self.second_backup()
        code, out = self.push_dir()
        self.assertEqual(code, 1)
        codes = {p["code"] for p in out["problems"]}
        self.assertEqual(codes, {"remote_conflict", "snapshot_held_back"})
        self.assertFalse(os.path.exists(os.path.join(self.dest, "snapshots", "20260109T000000Z.json")))
        # The owner's restore path detects it too.
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--dest-dir", self.dest, "--to", pulled)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "latest", "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual(code, 1)
        self.assertIn("object_altered", json.dumps(out))

    def test_incomplete_destination(self):
        self.assertEqual(self.push_dir()[0], 0)
        o = self.obj(self.dest)
        os.unlink(o)
        code, out = run_mo("check", "--dest-dir", self.dest, "--ledger", self.ledger)
        self.assertEqual((code, out["problems"][0]["code"]), (1, "remote_missing"))
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--dest-dir", self.dest, "--to", pulled)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "latest")
        self.assertEqual(code, 1)
        self.assertIn("object_missing", json.dumps(out))
        # Repair: the next push copies the missing file again from the (append-only) source.
        code, out = self.push_dir()
        self.assertEqual((code, out["pushed"]), (0, 1))
        self.assertEqual(run_mo("check", "--dest-dir", self.dest, "--ledger", self.ledger)[0], 0)

    def test_forged_snapshot_at_destination(self):
        self.assertEqual(self.push_dir()[0], 0)
        s = os.path.join(self.dest, "snapshots", "20260108T000000Z.json")
        with open(s) as fh:
            d = json.load(fh)
        d["label"] = "forged"
        os.chmod(s, 0o600)
        with open(s, "w") as fh:
            fh.write(json.dumps(d))
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--dest-dir", self.dest, "--to", pulled)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "latest", "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual((code, out.get("code")), (3, "snapshot_sha256_mismatch"))

    def test_local_change_after_push_reported(self):
        self.assertEqual(self.push_dir()[0], 0)
        o = self.obj(self.repo)
        os.chmod(o, 0o600)
        with open(o, "ab") as fh:
            fh.write(b"tamper")
        code, out = self.push_dir()
        self.assertEqual(code, 1)
        self.assertEqual({p["code"] for p in out["problems"]}, {"local_changed"})


class S3StandIn(OffsiteBase):
    def test_s3_push_check_pull_restore(self):
        code, out = run_mo("push", "--repo", self.repo, "--ledger", self.ledger, "--retain-days", "400", *self.S3)
        self.assertEqual(code, 0, out)
        with open(os.path.join(self.s3root, "calls.log")) as fh:
            calls = fh.read()
        self.assertIn("COMPLIANCE", calls)
        self.assertIn("--content-md5", calls)
        code, out = run_mo("check", "--ledger", self.ledger, "--repo", self.repo, *self.S3)
        self.assertEqual(code, 0, out)
        pulled = os.path.join(self.t, "pulled")
        code, out = run_mo("pull", "--to", pulled, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertEqual(run_mb("verify", "--repo", pulled, "--deep", "--identity", self.key, "--expect-snapshot-sha256", self.snap_sha)[0], 0)

    def test_interrupted_upload_never_publishes_snapshot(self):
        os.environ["FAKE_S3_FAIL_PUT_AFTER"] = "2"
        code, out = run_mo("push", "--repo", self.repo, "--ledger", self.ledger, *self.S3)
        self.assertEqual((code, out["code"]), (4, "s3_put_failed"))
        listed = subprocess.run(["aws", "--endpoint-url", "x", "s3", "ls", "--recursive", "s3://teka-test-bucket/media/teka-v2/"], capture_output=True, text=True).stdout
        self.assertNotIn("snapshots/", listed)
        del os.environ["FAKE_S3_FAIL_PUT_AFTER"]
        code, out = run_mo("push", "--repo", self.repo, "--ledger", self.ledger, *self.S3)
        self.assertEqual((code, out["present"]), (0, 2), out)
        self.assertEqual(run_mo("check", "--ledger", self.ledger, "--repo", self.repo, *self.S3)[0], 0)

    def test_tampered_s3_object_detected_on_pull(self):
        self.assertEqual(run_mo("push", "--repo", self.repo, "--ledger", self.ledger, *self.S3)[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        o = sorted(n for n in os.listdir(base) if "__" not in n)[0]
        with open(os.path.join(base, o), "r+b") as fh:
            fh.write(b"Z")
        # HEAD-level check cannot see bytes changed behind unchanged metadata (documented limit); the pull re-hash does.
        code, out = run_mo("check", "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        code, out = run_mo("pull", "--to", os.path.join(self.t, "pulled"), *self.S3)
        self.assertEqual(code, 1)
        self.assertEqual(out["problems"][0]["code"], "remote_digest_mismatch")

    def test_forged_s3_object_with_forged_metadata_caught_by_restore_verify(self):
        self.assertEqual(run_mo("push", "--repo", self.repo, "--ledger", self.ledger, *self.S3)[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        o = os.path.join(base, sorted(n for n in os.listdir(base) if "__" not in n)[0])
        import hashlib
        with open(o, "r+b") as fh:
            fh.seek(60)
            fh.write(b"Q")
        with open(o, "rb") as fh:
            forged = hashlib.sha256(fh.read()).hexdigest()
        with open(o + ".__meta.json") as fh:
            m = json.load(fh)
        m["Metadata"]["sha256"] = forged  # a writer with bucket credentials re-uploads with matching metadata
        with open(o + ".__meta.json", "w") as fh:
            json.dump(m, fh)
        self.assertEqual(run_mo("check", "--ledger", self.ledger, *self.S3)[0], 1)  # the source's ledger still knows
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--to", pulled, *self.S3)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual(code, 1)
        self.assertIn("object_altered", json.dumps(out))

    def test_credentials_in_environment_refused(self):
        os.environ["AWS_SECRET_ACCESS_KEY"] = "fictional"
        code, out = run_mo("push", "--repo", self.repo, *self.S3)
        self.assertEqual((code, out["code"]), (3, "credentials_in_environment"))

    def test_plain_http_endpoint_refused_outside_tests(self):
        del os.environ["TEKA_OFFSITE_TEST_ENDPOINT_OK"]
        code, out = run_mo("push", "--repo", self.repo, *self.S3)
        self.assertEqual((code, out["code"]), (3, "endpoint_not_https"))


class Interruption(OffsiteBase):
    def big_repo(self):
        os.chmod(self.src, 0o755)
        d = os.path.join(self.t, "big")
        os.mkdir(d)
        # One manifest directory with a 96 MiB fictional file, so the copy is long enough to be interrupted.
        import hashlib
        body = os.urandom(1 << 20) * 96
        name = hashlib.sha256(body).hexdigest() + ".wav"
        with open(os.path.join(d, name), "wb") as fh:
            fh.write(body)
        manifest = json.dumps({"schema": "fictif", "tag": "BIG", "assets": [{"sha256": name[:64], "mime": "audio/wav"}]}, sort_keys=True).encode()
        dg = hashlib.sha256(manifest).hexdigest()
        with open(os.path.join(d, "manifest.json"), "wb") as fh:
            fh.write(manifest)
        os.rename(d, os.path.join(self.src, dg))
        code, out = run_mb("backup", "--media-root", self.src, "--repo", self.repo, "--encrypt-to", self.recip, "--stamp", "20260110T000000Z")
        self.assertEqual(code, 0, out)
        return out["snapshotSha256"]

    def _interrupt(self, sig):
        snap = self.big_repo()
        p = subprocess.Popen([sys.executable, "-I", OFFSITE, "push", "--repo", self.repo, "--dest-dir", self.dest, "--ledger", self.ledger], stdout=subprocess.PIPE)
        inc = os.path.join(self.dest, ".incoming")
        deadline = time.time() + 30
        while time.time() < deadline:
            if os.path.isdir(inc) and any(os.path.getsize(os.path.join(inc, x)) > (8 << 20) for x in os.listdir(inc)):
                break
            time.sleep(0.01)
        p.send_signal(sig)
        p.wait(timeout=30)
        return snap, p

    def test_sigkill_mid_copy_then_rerun(self):
        snap, p = self._interrupt(signal.SIGKILL)
        self.assertEqual(p.returncode, -signal.SIGKILL)
        self.assertTrue(os.listdir(os.path.join(self.dest, ".incoming")), "the partial copy stays in .incoming, never under a final name")
        self.assertFalse(os.path.exists(os.path.join(self.dest, "snapshots", "20260110T000000Z.json")))
        code, out = self.push_dir()
        self.assertEqual(code, 0, out)
        self.assertEqual(out["sweptPartials"], 1)
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--dest-dir", self.dest, "--to", pulled)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "all", "--deep", "--identity", self.key)
        self.assertEqual(code, 0, out)
        self.assertEqual(run_mb("verify", "--repo", pulled, "--expect-snapshot-sha256", snap)[0], 0)

    def test_sigterm_mid_copy_cleans_up(self):
        _, p = self._interrupt(signal.SIGTERM)
        out = json.loads(p.stdout.read())
        self.assertEqual((p.returncode, out["code"]), (4, "interrupted"))
        self.assertEqual(os.listdir(os.path.join(self.dest, ".incoming")), [])


if __name__ == "__main__":
    unittest.main()
