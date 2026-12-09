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

    def second_backup(self, stamp="20260109T000000Z", tag="M9"):
        os.chmod(self.src, 0o755)
        self.digests.append(add_manifest_dir(self.src, tag))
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
        code, out = run_mo("pull", "--dest-dir", self.dest, "--to", pulled, "--expect-snapshot-sha256", self.snap_sha)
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
        with open(o, "rb") as fh:
            tampered = fh.read()
        # A later push never overwrites it. Since review MAJOR-2 a push no longer re-reads files its ledger already
        # holds (same local SHA-256, same listed size), so a same-size alteration is found by `check`, not by push.
        self.second_backup()
        code, out = self.push_dir()
        self.assertEqual(code, 0, out)
        with open(o, "rb") as fh:
            self.assertEqual(fh.read(), tampered)
        code, out = run_mo("check", "--dest-dir", self.dest, "--ledger", self.ledger, "--full")
        self.assertEqual((code, {p["code"] for p in out["problems"]}), (1, {"remote_conflict"}))
        # A size change is seen from the listing alone, and push then refuses it and holds the next snapshot back.
        with open(o, "ab") as fh:
            fh.write(b"grown")
        self.second_backup("20260110T000000Z", tag="M10")
        code, out = self.push_dir()
        self.assertEqual(code, 1)
        self.assertEqual({p["code"] for p in out["problems"]}, {"remote_conflict", "snapshot_held_back"})
        self.assertFalse(os.path.exists(os.path.join(self.dest, "snapshots", "20260110T000000Z.json")))
        # The owner's restore path detects it too.
        pulled = os.path.join(self.t, "pulled")
        code, out = run_mo("pull", "--dest-dir", self.dest, "--to", pulled, "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual((code, out["snapshot"]), (0, "20260108T000000Z.json"), out)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", out["snapshot"], "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual(code, 1)
        self.assertIn("object_altered", json.dumps(out))

    def test_incomplete_destination(self):
        self.assertEqual(self.push_dir()[0], 0)
        o = self.obj(self.dest)
        os.unlink(o)
        code, out = run_mo("check", "--dest-dir", self.dest, "--ledger", self.ledger)
        self.assertEqual((code, out["problems"][0]["code"]), (1, "remote_missing"))
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--dest-dir", self.dest, "--to", pulled, "--expect-snapshot-sha256", self.snap_sha)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "latest")
        self.assertEqual(code, 1)
        self.assertIn("object_missing", json.dumps(out))
        # Repair: the next push copies the missing file again from the (append-only) source, and reports it as a
        # problem (a pushed file must never disappear; review 3 m-1).
        code, out = self.push_dir()
        self.assertEqual((code, out["pushed"], [p["code"] for p in out["problems"]]), (1, 1, ["remote_missing_reuploaded"]))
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
        code, out = run_mo("pull", "--dest-dir", self.dest, "--to", pulled, "--expect-snapshot-sha256", self.snap_sha)
        # The pull itself now refuses: no pulled snapshot hashes to the pinned out-of-band SHA-256.
        self.assertEqual((code, out["problems"][0]["code"]), (1, "expected_snapshot_not_found"))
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
        code, out = run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertEqual(out["snapshot"], "20260108T000000Z.json")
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
        # Review M-1: the bytes changed behind unchanged size + metadata; the ETag (recorded in the ledger) no longer matches.
        code, out = run_mo("check", "--ledger", self.ledger, *self.S3)
        self.assertEqual((code, [p["code"] for p in out["problems"]]), (1, ["remote_etag_changed"]), out)
        code, out = run_mo("pull", "--to", os.path.join(self.t, "pulled"), "--expect-snapshot-sha256", self.snap_sha, *self.S3)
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
        self.assertEqual(run_mo("check", "--ledger", self.ledger, "--full", *self.S3)[0], 1)  # the source's ledger still knows
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, *self.S3)[0], 0)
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
        p.stdout.close()
        self.assertTrue(os.listdir(os.path.join(self.dest, ".incoming")), "the partial copy stays in .incoming, never under a final name")
        self.assertFalse(os.path.exists(os.path.join(self.dest, "snapshots", "20260110T000000Z.json")))
        code, out = self.push_dir()
        self.assertEqual(code, 0, out)
        self.assertEqual(out["sweptPartials"], 1)
        pulled = os.path.join(self.t, "pulled")
        self.assertEqual(run_mo("pull", "--dest-dir", self.dest, "--to", pulled, "--expect-snapshot-sha256", snap)[0], 0)
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", "all", "--deep", "--identity", self.key)
        self.assertEqual(code, 0, out)
        self.assertEqual(run_mb("verify", "--repo", pulled, "--expect-snapshot-sha256", snap)[0], 0)

    def test_sigterm_mid_copy_cleans_up(self):
        _, p = self._interrupt(signal.SIGTERM)
        out = json.loads(p.stdout.read())
        p.stdout.close()
        self.assertEqual((p.returncode, out["code"]), (4, "interrupted"))
        self.assertEqual(os.listdir(os.path.join(self.dest, ".incoming")), [])


class Scale(OffsiteBase):
    """Review MAJOR-2: aws calls are O(new files); a run with nothing new makes a constant number of calls."""

    def calls(self):
        p = os.path.join(self.s3root, "calls.log")
        if not os.path.exists(p):
            return []
        with open(p) as fh:
            out = [json.loads(x) for x in fh if x.strip()]
        os.unlink(p)
        return out

    @staticmethod
    def ops(calls):
        return [c[c.index("s3api") + 1] if "s3api" in c else "ls" for c in calls]

    def push_s3(self, *extra):
        return run_mo("push", "--repo", self.repo, "--ledger", self.ledger, "--retain-days", "400", *extra, *self.S3)

    def test_push_calls_constant_when_nothing_is_new(self):
        code, out = self.push_s3()
        self.assertEqual(code, 0, out)
        f = out["pushed"]
        self.assertGreater(f, 5)
        ops = self.ops(self.calls())
        # 1 listing, then per new file: HEAD (never overwrite) + PUT + HEAD (verify the put's version) + HEAD (current
        # version, Phase 07-D review MINOR-4) + get-object-retention.
        self.assertEqual(len(ops), 1 + 5 * f, ops)
        self.assertEqual((ops.count("ls"), ops.count("put-object"), ops.count("get-object-retention")), (1, f, f))
        for _ in range(2):
            code, out = self.push_s3()
            self.assertEqual((code, out["pushed"], out["present"]), (0, 0, f), out)
            self.assertEqual(self.ops(self.calls()), ["ls"])
        # A new backup: only the new files cost calls, and the new snapshot is still pushed last.
        new_sha = self.second_backup()
        code, out = self.push_s3()
        self.assertEqual(code, 0, out)
        k = out["pushed"]
        calls = self.calls()
        self.assertEqual(len(calls), 1 + 5 * k, self.ops(calls))
        self.assertLess(k, f)
        self.assertEqual(out["snapshotSha256"], new_sha)
        put_keys = [c[c.index("--key") + 1] for c in calls if "put-object" in c]
        self.assertTrue(put_keys[-1].startswith("media/teka-v2/snapshots/"), put_keys)

    def test_check_samples_a_bounded_rotating_window(self):
        self.assertEqual(self.push_s3()[0], 0)
        self.calls()
        code, out = run_mo("check", "--ledger", self.ledger, "--sample", "3", "--expect-object-lock", *self.S3)
        self.assertEqual(code, 0, out)
        self.assertEqual((out["checked"], out["mode"], out["objectLock"]), (3, "sample", True))
        self.assertEqual(sorted(self.ops(self.calls())), sorted(["ls"] + ["head-object"] * 3 + ["get-object-retention"] * 3))
        code, out = run_mo("check", "--ledger", self.ledger, "--sample", "0", *self.S3)
        self.assertEqual((code, out["checked"]), (0, 0), out)
        self.assertEqual(self.ops(self.calls()), ["ls"])
        code, out = run_mo("check", "--ledger", self.ledger, "--full", *self.S3)
        self.assertEqual((code, out["checked"], out["mode"]), (0, out["remoteFiles"], "full"), out)
        self.assertEqual(len(self.calls()), 1 + out["remoteFiles"])

    def test_rotation_covers_every_file_and_full_check_finds_forged_digest(self):
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        o = os.path.join(base, sorted(n for n in os.listdir(base) if "__" not in n)[-1])
        with open(o + ".__meta.json") as fh:
            m = json.load(fh)
        m["Metadata"]["sha256"] = "0" * 64  # forged metadata, same size: only a HEAD against the ledger can see it
        with open(o + ".__meta.json", "w") as fh:
            json.dump(m, fh)
        self.assertEqual(run_mo("check", "--ledger", self.ledger, "--sample", "0", *self.S3)[0], 0)
        code, out = run_mo("check", "--ledger", self.ledger, "--full", *self.S3)
        self.assertEqual((code, {p["code"] for p in out["problems"]}), (1, {"remote_conflict"}), out)
        total, n = out["remoteFiles"], 4
        found = []
        for rot in range((total + n - 1) // n):
            code, out = run_mo("check", "--ledger", self.ledger, "--sample", str(n), "--rotation", str(rot), *self.S3)
            if code == 1:
                found.append(rot)
        self.assertGreaterEqual(len(found), 1, found)  # one full rotation reaches every file
        names = [f"n{i:02d}" for i in range(10)]
        seen = set()
        for rot in range(3):
            w = mo.rotating_sample(names, 4, rot)
            self.assertEqual(len(w), 4)
            seen.update(w)
        self.assertEqual(seen, set(names))

    def test_listed_size_change_is_a_conflict_without_any_head(self):
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        o = os.path.join(base, sorted(n for n in os.listdir(base) if "__" not in n)[0])
        with open(o, "ab") as fh:
            fh.write(b"grown")
        self.calls()
        code, out = run_mo("check", "--ledger", self.ledger, "--sample", "0", *self.S3)
        self.assertEqual((code, out["problems"][0]["code"]), (1, "remote_conflict"))
        self.assertEqual(self.ops(self.calls()), ["ls"])
        code, out = self.push_s3()
        self.assertEqual((code, {p["code"] for p in out["problems"]}), (1, {"remote_conflict"}), out)

    def test_missing_object_lock_detected_on_push_and_check(self):
        os.environ["FAKE_S3_DROP_LOCK"] = "1"  # a bucket/provider that silently ignores the retention headers
        code, out = self.push_s3()
        self.assertEqual(code, 1, out)
        codes = {p["code"] for p in out["problems"]}
        self.assertEqual(codes, {"object_lock_missing", "snapshot_held_back"}, out)
        self.assertNotIn("snapshots/", json.dumps([c for c in self.calls() if "put-object" in c]))
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual((code, {p["code"] for p in out["problems"]}), (1, {"object_lock_missing", "remote_not_in_ledger"}), out)

    def test_expired_retention_is_a_notice_not_a_failure(self):
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        o = os.path.join(base, sorted(n for n in os.listdir(base) if "__" not in n)[0])
        with open(o + ".__meta.json") as fh:
            m = json.load(fh)
        m["until"] = "2020-01-01T00:00:00.000Z"
        with open(o + ".__meta.json", "w") as fh:
            json.dump(m, fh)
        # Without a ledger (nothing says what was asked): an expired COMPLIANCE retention is a notice.
        code, out = run_mo("check", "--full", "--expect-object-lock", *self.S3)
        self.assertEqual((code, out["noticeCount"], out["notices"][0]["code"]), (0, 1, "object_lock_expired"), out)
        # With the ledger: it is shorter than the retention asked at upload (review 3 M-1): a failure.
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual((code, [p["code"] for p in out["problems"]]), (1, ["object_lock_short"]), out)
        m["mode"] = "GOVERNANCE"
        with open(o + ".__meta.json", "w") as fh:
            json.dump(m, fh)
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual((code, out["problems"][0]["code"]), (1, "object_lock_missing"), out)

    def test_expect_object_lock_needs_s3(self):
        code, out = run_mo("check", "--dest-dir", self.dest, "--expect-object-lock")
        self.assertEqual((code, out["code"]), (2, "usage"))

    def test_parse_ts(self):
        for s in ("2027-01-01T00:00:00Z", "2027-01-01T00:00:00.000Z", "2027-01-01T00:00:00+00:00", "2027-01-01T01:00:00+01:00"):
            self.assertEqual(mo.parse_ts(s).isoformat(), "2027-01-01T00:00:00+00:00", s)
        for s in ("", None, "tomorrow", "2027-01-01"):
            self.assertIsNone(mo.parse_ts(s))


class PullPinned(OffsiteBase):
    """Review MINOR-3: pull refuses an S3 object without a valid digest and requires the pinned snapshot SHA-256."""

    def setUp(self):
        super().setUp()
        self.assertEqual(run_mo("push", "--repo", self.repo, "--ledger", self.ledger, *self.S3)[0], 0)

    def test_pull_requires_expect_snapshot_sha256(self):
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p"), *self.S3)
        self.assertEqual((code, out["code"]), (2, "usage"))
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p"), "--expect-snapshot-sha256", "abc", *self.S3)
        self.assertEqual((code, out["code"]), (2, "usage"))

    def test_pull_wrong_pin_fails(self):
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p"), "--expect-snapshot-sha256", "f" * 64, *self.S3)
        self.assertEqual((code, [p["code"] for p in out["problems"]]), (1, ["expected_snapshot_not_found"]))

    def _meta(self, fn):
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        o = os.path.join(base, sorted(n for n in os.listdir(base) if "__" not in n)[0])
        with open(o + ".__meta.json") as fh:
            m = json.load(fh)
        fn(m)
        with open(o + ".__meta.json", "w") as fh:
            json.dump(m, fh)
        return os.path.basename(o)

    def test_pull_refuses_object_without_digest(self):
        name = self._meta(lambda m: m["Metadata"].pop("sha256"))
        pulled = os.path.join(self.t, "p")
        code, out = run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, *self.S3)
        self.assertEqual((code, out["problems"]), (1, [{"code": "remote_no_digest", "name": "objects/" + name}]))
        self.assertFalse(os.path.exists(os.path.join(pulled, "objects", name)))

    def test_pull_refuses_object_with_invalid_digest(self):
        self._meta(lambda m: m["Metadata"].__setitem__("sha256", "not-hex"))
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p"), "--expect-snapshot-sha256", self.snap_sha, *self.S3)
        self.assertEqual((code, out["problems"][0]["code"]), (1, "remote_no_digest"))


class Versions(OffsiteBase):
    """Review M-1 / m-1: a replaced version is detected by check; pull with the ledger restores the pushed version;
    a missing lock is never recorded as done."""

    def push_s3(self, *extra):
        return run_mo("push", "--repo", self.repo, "--ledger", self.ledger, "--retain-days", "400", *extra, *self.S3)

    def ledger_entries(self, pending=False):
        with open(self.ledger) as fh:
            return [e for e in (json.loads(x) for x in fh if x.strip()) if bool(e.get("pending")) == pending]

    def first_object(self):
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        return sorted(n for n in os.listdir(base) if "__" not in n)[0]

    def test_ledger_records_version_and_etag(self):
        self.assertEqual(self.push_s3()[0], 0)
        es = self.ledger_entries()
        self.assertTrue(es)
        for e in es:
            self.assertEqual(e["versionId"], "v1")
            self.assertRegex(e["etag"], "^[0-9a-f]{32}$")

    def test_replaced_version_same_size_same_metadata_detected_and_pull_gets_pushed_version(self):
        self.assertEqual(self.push_s3()[0], 0)
        name = self.first_object()
        led = {e["name"]: e for e in self.ledger_entries()}["objects/" + name]
        forged = os.path.join(self.t, "forged")
        with open(forged, "wb") as fh:
            fh.write(b"F" * led["bytes"])  # same size
        # Anyone holding the write credential: a new version under the same key, with the ORIGINAL digest as metadata.
        r = subprocess.run(["aws", "--endpoint-url", "x", "s3api", "put-object", "--bucket", "teka-test-bucket", "--key",
                            "media/teka-v2/objects/" + name, "--body", forged, "--metadata", "sha256=" + led["sha256"]],
                           capture_output=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        # The listing cannot see it (same size); a push neither (nothing new); check's HEAD does.
        self.assertEqual(run_mo("check", "--ledger", self.ledger, "--sample", "0", *self.S3)[0], 0)
        self.assertEqual(self.push_s3()[0], 0)
        code, out = run_mo("check", "--ledger", self.ledger, "--full", *self.S3)
        self.assertEqual((code, [p["code"] for p in out["problems"]]), (1, ["remote_new_version"]), out)
        # Without the ledger the restore sees the wrong bytes; with it, it fetches the pushed (locked) version.
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p1"), "--expect-snapshot-sha256", self.snap_sha, *self.S3)
        self.assertEqual((code, out["problems"][0]["code"]), (1, "remote_digest_mismatch"))
        pulled = os.path.join(self.t, "p2")
        code, out = run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertEqual(out["byVersion"], out["files"])
        code, out = run_mb("verify", "--repo", pulled, "--snapshot", out["snapshot"], "--deep", "--identity", self.key,
                           "--expect-snapshot-sha256", self.snap_sha)
        self.assertEqual(code, 0, out)

    def test_rehash_reads_the_bytes(self):
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        with open(os.path.join(base, self.first_object()), "r+b") as fh:
            fh.write(b"Z")
        os.unlink(os.path.join(self.s3root, "calls.log"))
        code, out = run_mo("check", "--ledger", self.ledger, "--sample", "0", "--rehash", "100", *self.S3)
        self.assertEqual(code, 1, out)
        self.assertEqual([p["code"] for p in out["problems"]], ["remote_bytes_mismatch"])
        with open(os.path.join(self.s3root, "calls.log")) as fh:
            gets = sum(1 for x in fh if "get-object" in x)
        self.assertEqual(gets, out["rehashed"])
        self.assertEqual(out["rehashed"], out["remoteFiles"])

    def test_missing_lock_is_never_recorded_and_keeps_failing(self):
        os.environ["FAKE_S3_DROP_LOCK"] = "1"
        code, out = self.push_s3()
        self.assertEqual(code, 1, out)
        self.assertFalse(os.path.exists(self.ledger) and self.ledger_entries(), "no ledger entry for an unlocked object")
        del os.environ["FAKE_S3_DROP_LOCK"]
        # Day 2: the objects are present (unlocked) but unrecorded: still a failure, the snapshot still held back.
        code, out = self.push_s3()
        self.assertEqual(code, 1, out)
        self.assertEqual({p["code"] for p in out["problems"]}, {"object_lock_missing", "snapshot_held_back"}, out)
        self.assertEqual(out["pushed"], 0)
        self.assertEqual(self.ledger_entries(), [])

    def test_known_object_gone_is_reuploaded_and_fails(self):
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        name = self.first_object()
        os.unlink(os.path.join(base, name))
        os.unlink(os.path.join(base, name + ".__meta.json"))
        code, out = self.push_s3()
        self.assertEqual((code, out["pushed"]), (1, 1), out)
        self.assertEqual(out["problems"], [{"code": "remote_missing_reuploaded", "name": "objects/" + name}])
        self.assertEqual(self.push_s3()[0], 0)  # repaired: the next run is clean

    # ------------------------------------------------------------------------------------------ third review
    def test_short_lock_is_never_adopted(self):
        """Review 3 M-1 repro: the provider stores COMPLIANCE for 2 days while 400 were asked."""
        os.environ["FAKE_S3_SHORT_LOCK"] = "1"
        for run in range(3):
            code, out = self.push_s3()
            self.assertEqual(code, 1, (run, out))
            self.assertEqual({p["code"] for p in out["problems"]}, {"object_lock_short", "snapshot_held_back"}, (run, out))
        with open(os.path.join(self.s3root, "calls.log")) as fh:
            puts = [json.loads(x) for x in fh if "put-object" in x]
        self.assertFalse([c for c in puts if any("snapshots/" in x for x in c)], "no snapshot ever published")
        self.assertEqual(self.ledger_entries(), [])
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual(code, 1, out)

    def test_short_lock_on_a_recorded_object_fails_check(self):
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        meta = os.path.join(base, self.first_object() + ".__meta.json")
        with open(meta) as fh:
            m = json.load(fh)
        m["until"] = "2027-01-01T00:00:00Z"  # COMPLIANCE, still running, but far shorter than asked
        with open(meta, "w") as fh:
            json.dump(m, fh)
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual((code, [p["code"] for p in out["problems"]]), (1, ["object_lock_short"]), out)
        # A pre-fix entry (no retainUntil) is held to --min-retain-days from its push time.
        es = self.ledger_entries()
        with open(self.ledger, "w") as fh:
            for e in es:
                e.pop("retainUntil", None)
                fh.write(json.dumps(e) + "\n")
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual(code, 0, out)
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", "--min-retain-days", "400", *self.S3)
        self.assertEqual((code, [p["code"] for p in out["problems"]]), (1, ["object_lock_short"]), out)

    def test_unrecorded_forged_version_is_never_adopted(self):
        """Review 3 M-2 repro: run 1 fails before the ledger entry; a same-size version with the original digest
        metadata and a valid lock is put; run 2 must not record it nor publish the snapshot."""
        os.environ["FAKE_S3_DROP_LOCK"] = "1"
        self.assertEqual(self.push_s3()[0], 1)
        del os.environ["FAKE_S3_DROP_LOCK"]
        name = self.first_object()
        local = os.path.join(self.repo, "objects", name)
        import hashlib
        with open(local, "rb") as fh:
            sha = hashlib.sha256(fh.read()).hexdigest()
        forged = os.path.join(self.t, "forged")
        with open(forged, "wb") as fh:
            fh.write(b"F" * os.path.getsize(local))
        r = subprocess.run(["aws", "--endpoint-url", "x", "s3api", "put-object", "--bucket", "teka-test-bucket", "--key",
                            "media/teka-v2/objects/" + name, "--body", forged, "--metadata", "sha256=" + sha,
                            "--object-lock-mode", "COMPLIANCE", "--object-lock-retain-until-date", "2030-01-01T00:00:00Z"],
                           capture_output=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2")
        for dp, _, fs in os.walk(base):  # the operator "fixes" every other lock
            for f in fs:
                if f.endswith(".__meta.json"):
                    q = os.path.join(dp, f)
                    with open(q) as fh:
                        m = json.load(fh)
                    if not m.get("mode"):
                        m["mode"], m["until"] = "COMPLIANCE", "2030-01-01T00:00:00Z"
                        with open(q, "w") as fh:
                            json.dump(m, fh)
        code, out = self.push_s3()
        self.assertEqual(code, 1, out)
        self.assertIn({"code": "remote_conflict", "name": "objects/" + name, "remoteBytes": os.path.getsize(local)}, out["problems"])
        self.assertIn("snapshot_held_back", {p["code"] for p in out["problems"]})
        self.assertNotIn("objects/" + name, {e["name"] for e in self.ledger_entries()})
        code, out = run_mo("check", "--ledger", self.ledger, "--full", "--expect-object-lock", *self.S3)
        self.assertEqual(code, 1, out)

    def test_etag_not_md5_refused(self):
        os.environ["FAKE_S3_MULTIPART_ETAG"] = "1"
        code, out = self.push_s3()
        self.assertEqual((code, out["code"]), (3, "etag_not_md5"), out)

    def test_ledger_records_local_md5(self):
        self.assertEqual(self.push_s3()[0], 0)
        for e in self.ledger_entries():
            self.assertEqual(e["md5"], e["etag"])
            self.assertIn("retainUntil", e)

    def test_check_reports_objects_not_in_ledger(self):
        self.assertEqual(self.push_s3()[0], 0)
        extra = os.path.join(self.t, "extra")
        with open(extra, "wb") as fh:
            fh.write(b"x")
        subprocess.run(["aws", "--endpoint-url", "x", "s3api", "put-object", "--bucket", "teka-test-bucket", "--key",
                        "media/teka-v2/objects/" + "e" * 64 + ".tar.age", "--body", extra], check=True, capture_output=True)
        code, out = run_mo("check", "--ledger", self.ledger, "--sample", "0", *self.S3)
        self.assertEqual((code, out["problems"]), (1, [{"code": "remote_not_in_ledger", "name": "objects/" + "e" * 64 + ".tar.age"}]))

    def test_pull_by_ledger_reaches_a_key_hidden_from_the_listing(self):
        """Review 3 m-2: a delete marker hides the key; its pushed version is still fetched by VersionId."""
        self.assertEqual(self.push_s3()[0], 0)
        base = os.path.join(self.s3root, "buckets", "teka-test-bucket", "media", "teka-v2", "objects")
        name = self.first_object()
        os.unlink(os.path.join(base, name))  # the current version is gone; .__ver.v1 stays
        pulled = os.path.join(self.t, "p")
        code, out = run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertTrue(os.path.isfile(os.path.join(pulled, "objects", name)))
        os.unlink(os.path.join(base, name + ".__ver.v1"))  # and now no version exists at all
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p2"), "--expect-snapshot-sha256", self.snap_sha, "--ledger", self.ledger, *self.S3)
        self.assertEqual((code, out["problems"]), (1, [{"code": "remote_missing", "name": "objects/" + name}]))


if __name__ == "__main__":
    unittest.main()


class TornLedger(unittest.TestCase):
    """07-C fourth review m-1: a line torn by a crash must not swallow the next appended entry."""

    def test_entry_after_torn_line_survives(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("teka_media_offsite_torn", OFFSITE)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        d = tempfile.mkdtemp()
        try:
            p = os.path.join(d, "ledger.jsonl")
            led = mod.Ledger(p)
            led.add("objects/a", "a" * 64, 1)
            led.close()
            with open(p, "ab") as f:
                f.write(b'{"name": "objects/b", "sha2')  # crash mid-write
            led = mod.Ledger(p)
            self.assertNotIn("objects/b", led.entries)
            led.add("objects/c", "c" * 64, 3)
            led.close()
            again = mod.Ledger(p, lock=False)
            self.assertEqual(sorted(again.entries), ["objects/a", "objects/c"])
            again.close()
        finally:
            shutil.rmtree(d)
