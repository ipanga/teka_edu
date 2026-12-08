"""Third fresh-context review 2026-12-08 (docs/v2-phase07b1/ops/REVIEW-3-BACKUP.md): M-1, M-2, MINOR-1..8.

Reproductions adapted from the reviewer's probes (review3/p1..p10). Synthetic, fictional data only; the "DB dump" is
a marker line followed by random bytes. Each test failed on the tool at 07dcf15 (fail-before log in the evidence dir).
Run: python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -v
"""
import fcntl
import json
import os
import signal
import subprocess
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import teka_media_backup as mb  # noqa: E402
from test_teka_media_backup import HAVE_AGE, Base, Kill, jload, readb, run  # noqa: E402

TOOL = os.path.join(os.path.dirname(HERE), "teka_media_backup.py")
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(HERE))))
UNIT = os.path.join(REPO_ROOT, "docs", "v2-phase07b", "ops", "systemd", "teka-v2-media-backup.service")
MARKER = b"SYNTHETIC-CHILD-RECORD fictional\n"


def plaintext_files(root: str):
    """Files under root whose bytes begin with the synthetic DB marker (plaintext of the dump)."""
    out = []
    for dp, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f)
            try:
                with open(p, "rb") as fh:
                    if fh.read(len(MARKER)) == MARKER:
                        out.append(os.path.relpath(p, root))
            except OSError:
                pass
    return out


def age_children_alive(tag: str) -> bool:
    r = subprocess.run(["pgrep", "-f", tag], capture_output=True, text=True)
    return r.returncode == 0 and bool(r.stdout.strip())


@unittest.skipUnless(HAVE_AGE, "age not installed")
class M1PlaintextNeverOnRepoDisk(Base):
    """M-1: the plaintext DB dump never touches the repository disk; a SIGTERM leaves no plaintext and no age child."""

    BIG = 96 * 1024 * 1024

    def setUp(self):
        super().setUp()
        self.identity = os.path.join(self.tmp, "identity.txt")
        subprocess.run(["age-keygen", "-o", self.identity], check=True, capture_output=True)
        pub = subprocess.run(["age-keygen", "-y", self.identity], check=True, capture_output=True, text=True).stdout.strip()
        self.recipients = os.path.join(self.tmp, "recipients.txt")
        with open(self.recipients, "w") as fh:
            fh.write(pub + "\n")
        self.big = os.path.join(self.tmp, "big.dump")
        with open(self.big, "wb") as fh:
            fh.write(MARKER)
            fh.write(os.urandom(self.BIG))
        os.chmod(self.big, 0o600)

    def cli(self, *argv):
        return subprocess.Popen([sys.executable, "-I", TOOL, *argv], stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def term_when(self, proc, pred, limit=60.0):
        t0 = time.time()
        while time.time() - t0 < limit and proc.poll() is None:
            if pred():
                break
            time.sleep(0.01)
        if proc.poll() is None:
            proc.send_signal(signal.SIGTERM)
        proc.communicate(timeout=60)
        time.sleep(0.5)  # an orphaned age child would keep writing meanwhile

    def tmp_has_big_file(self):
        """The dump is being written (old tool: its plaintext copy; fixed tool: the age ciphertext)."""
        for dp, _, fs in os.walk(os.path.join(self.repo, "tmp")):
            for f in fs:
                try:
                    if os.path.getsize(os.path.join(dp, f)) > 8 << 20:
                        return True
                except OSError:
                    pass
        return False

    def test_backup_streams_the_dump_and_sigterm_leaves_no_plaintext(self):
        p = self.cli("backup", "--media-root", self.src, "--repo", self.repo, "--encrypt-to", self.recipients, "--db-dump", self.big, "--stamp", "20260108T100000Z")
        self.term_when(p, self.tmp_has_big_file)
        self.assertEqual(plaintext_files(self.repo), [])
        self.assertFalse(age_children_alive(self.recipients))

    def test_backup_with_dump_then_restore_and_deep_verify_write_no_plaintext_in_repo(self):
        code, out = run("backup", "--media-root", self.src, "--repo", self.repo, "--encrypt-to", self.recipients, "--db-dump", self.big, "--stamp", "20260108T100000Z")
        self.assertEqual(code, 0, out)
        self.assertEqual(plaintext_files(self.repo), [])
        # restore killed while decrypting the dump: nothing in the repository, no .partial left under --db-out's dir
        dbdir = os.path.join(self.tmp, "dbout")
        os.mkdir(dbdir)
        p = self.cli("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "r1"), "--identity", self.identity, "--db-out", os.path.join(dbdir, "out.dump"))
        self.term_when(p, lambda: any(n.startswith(".partial-") and os.path.getsize(os.path.join(dbdir, n)) > 1 << 20 for n in os.listdir(dbdir)))
        self.assertEqual(plaintext_files(self.repo), [])
        self.assertEqual(os.listdir(dbdir), [])
        self.assertFalse(age_children_alive(self.identity))
        # verify --deep killed: writes no plaintext anywhere in the repository
        p = self.cli("verify", "--repo", self.repo, "--deep", "--identity", self.identity)
        self.term_when(p, lambda: False, limit=1.5)
        self.assertEqual(plaintext_files(self.repo), [])
        self.assertFalse(age_children_alive(self.identity))
        # a complete restore still gives the exact dump, mode 0600
        out_path = os.path.join(dbdir, "full.dump")
        code, out = run("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "r2"), "--identity", self.identity, "--db-out", out_path)
        self.assertEqual(code, 0, out)
        self.assertEqual(readb(out_path), readb(self.big))
        self.assertEqual(os.stat(out_path).st_mode & 0o777, 0o600)
        self.assertEqual(run("verify", "--repo", self.repo, "--deep", "--identity", self.identity)[0], 0)


class M1UmaskAndSweep(Base):
    def test_umask_077_during_every_command_and_restored_after(self):
        seen = []
        real = mb.cmd_check_repo

        def spy(a):
            u = os.umask(0)
            os.umask(u)
            seen.append(u)
            return real(a)

        old = os.umask(0o022)
        mb.cmd_check_repo = spy
        try:
            run("check-repo", "--repo", self.repo)
            after = os.umask(0o022)
        finally:
            mb.cmd_check_repo = real
            os.umask(old)
        self.assertEqual(seen, [0o077])
        self.assertEqual(after, 0o022)

    def test_every_command_sweeps_tmp_under_the_lock(self):
        self.assertEqual(self.backup()[0], 0)
        for cmd in (["verify", "--repo", self.repo], ["compare", "--repo", self.repo, "--tree", self.src]):
            stray = os.path.join(self.repo, "tmp", "verify-stale")
            os.mkdir(stray)
            with open(os.path.join(stray, "db-x.plain"), "wb") as fh:
                fh.write(b"stale")
            self.assertEqual(run(*cmd)[0], 0)
            self.assertEqual(os.listdir(os.path.join(self.repo, "tmp")), [], cmd[0])


class M2MetadataCannotHang(Base):
    def cli(self, *argv, timeout=20):
        return subprocess.run([sys.executable, "-I", TOOL, *argv], capture_output=True, text=True, timeout=timeout)

    def test_fifo_index_and_dev_zero_snapshot_are_refused_not_hung(self):
        self.assertEqual(self.backup()[0], 0)
        ipath = os.path.join(self.repo, "index", self.d1 + ".json")
        os.rename(ipath, os.path.join(self.tmp, "idx.bak"))
        os.mkfifo(ipath)
        try:
            r = self.cli("verify", "--repo", self.repo)
            self.assertEqual(r.returncode, 1, r.stdout)
            self.assertIn("index_", r.stdout)
            r = self.cli("backup", "--media-root", self.src, "--repo", self.repo, "--stamp", "20260109T100000Z")
            self.assertIn(r.returncode, (0, 3), r.stdout)
        except subprocess.TimeoutExpired:
            self.fail("hung on a FIFO index")
        snap = os.path.join(self.repo, "snapshots", "29991231T000000Z.json")
        os.symlink("/dev/zero", snap)
        try:
            r = self.cli("backup", "--media-root", self.src, "--repo", self.repo, "--stamp", "20260110T000000Z")
            self.assertEqual((r.returncode, json.loads(r.stdout)["code"]), (3, "snapshot_corrupt"), r.stdout)
            r = self.cli("verify", "--repo", self.repo, "--snapshot", "all")
            self.assertEqual(r.returncode, 1, r.stdout)
        except subprocess.TimeoutExpired:
            self.fail("hung on a /dev/zero snapshot")
        finally:
            os.unlink(snap)  # tearDown's chmod would follow the link

    def test_oversized_config_is_corrupt(self):
        self.assertEqual(self.backup()[0], 0)
        cfg = os.path.join(self.repo, "config.json")
        os.chmod(cfg, 0o644)
        with open(cfg, "ab") as fh:
            fh.write(b" " * (2 * 1024 * 1024))
        code, out = run("verify", "--repo", self.repo)
        self.assertEqual((code, out.get("code")), (3, "repo_config_corrupt"), out)

    def test_systemd_unit_has_timeout_failure_alert_and_hardening(self):
        with open(UNIT, encoding="utf-8") as fh:
            lines = [l.strip() for l in fh if l.strip() and not l.lstrip().startswith("#")]
        kv = {}
        for l in lines:
            if "=" in l:
                k, v = l.split("=", 1)
                kv.setdefault(k, []).append(v)
        self.assertTrue(kv.get("TimeoutStartSec"), "TimeoutStartSec")
        self.assertTrue(any(v.startswith("teka-v2-media-backup-alert") for v in kv.get("OnFailure", [])))
        self.assertNotEqual(kv.get("User", ["root"])[0], "root")
        for k, v in {"PrivateNetwork": "yes", "ProtectHome": "yes", "PrivateDevices": "yes", "LockPersonality": "yes", "MemoryDenyWriteExecute": "yes",
                     "ProtectKernelTunables": "yes", "ProtectKernelModules": "yes", "ProtectKernelLogs": "yes", "SystemCallFilter": "@system-service",
                     "NoNewPrivileges": "yes"}.items():
            self.assertEqual(kv.get(k, [None])[0], v, k)
        self.assertEqual(kv.get("CapabilityBoundingSet", [None])[0], "")
        self.assertIn("RestrictAddressFamilies", kv)
        # the heartbeat runs only after success (OnSuccess=, after ExecStart and ExecStartPost succeeded), never from
        # ExecStopPost / ExecStartPost-on-failure paths
        self.assertTrue(any("heartbeat" in v for v in kv.get("OnSuccess", [])))
        self.assertFalse(any("heartbeat" in v for v in kv.get("ExecStopPost", []) + kv.get("ExecStartPost", []) + kv.get("OnFailure", [])))
        self.assertTrue(os.path.isfile(os.path.join(os.path.dirname(UNIT), "teka-v2-media-backup-heartbeat.service")))
        alert = os.path.join(os.path.dirname(UNIT), "teka-v2-media-backup-alert.service")
        self.assertTrue(os.path.isfile(alert))


class Minor1Malformed(Base):
    def test_deep_json_is_corrupt_not_a_traceback(self):
        self.assertEqual(self.backup()[0], 0)
        with open(os.path.join(self.repo, "snapshots", "29991231T000000Z.json"), "w") as fh:
            fh.write("[" * 200000 + "]" * 200000)
        code, out = run("verify", "--repo", self.repo, "--snapshot", "all")
        self.assertEqual(code, 1, out)
        self.assertIn("snapshot_corrupt", [p["code"] for p in out["problems"]])
        code, out = self.backup(stamp="20260110T000000Z")
        self.assertEqual((code, out.get("code")), (3, "snapshot_corrupt"))

    def test_config_fully_validated(self):
        for d in ("objects", "index", "snapshots", "tmp", "orphans"):
            os.makedirs(os.path.join(self.repo, d))
        for cfg in ({"format": mb.FORMAT, "encryption": "none"}, {"format": mb.FORMAT, "encryption": "age", "recipients": [1]},
                    {"format": mb.FORMAT, "encryption": "none", "recipients": ["age1" + "q" * 58]}, {"format": mb.FORMAT, "encryption": "none", "recipients": [], "x": 1}):
            with open(os.path.join(self.repo, "config.json"), "w") as fh:
                json.dump(cfg, fh)
            code, out = run("check-repo", "--repo", self.repo)
            self.assertEqual((code, out.get("code")), (3, "repo_invalid"), cfg)

    def test_snapshot_fields_cannot_override_tool_fields(self):
        self.assertEqual(self.backup()[0], 0)
        s = jload(os.path.join(self.repo, "snapshots", "20260108T100000Z.json"))
        s["manifestDirs"][0]["what"] = 5
        with open(os.path.join(self.repo, "snapshots", "20260108T100001Z.json"), "w") as fh:
            json.dump(s, fh)
        code, out = run("verify", "--repo", self.repo, "--snapshot", "latest")
        self.assertEqual((code, out.get("code")), (3, "snapshot_invalid"), out)
        self.assertEqual(mb.objects_of({"manifestDirs": [{"digest": "a" * 64, "what": "x"}], "rootFiles": [], "db": None})[0]["what"], "dir:" + "a" * 12)

    def test_unexpected_exception_is_json_exit_4(self):
        real = mb.cmd_check_repo

        def boom(a):
            raise KeyError("x")

        mb.cmd_check_repo = boom
        try:
            code, out = run("check-repo", "--repo", self.repo)
        finally:
            mb.cmd_check_repo = real
        self.assertEqual((code, out.get("code")), (4, "unexpected_error"))


class Minor2Regex(Base):
    def test_stamps_are_ascii_without_trailing_newline_and_newer_than_latest(self):
        self.assertEqual(self.backup(stamp="٢٠٢٦١٢٠٨T٠٠٠٠٠٠Z")[0], 2)
        self.assertEqual(self.backup(stamp="20260108T000000Z\n")[0], 2)
        self.assertFalse(os.path.exists(self.repo))
        self.assertEqual(self.backup(stamp="20260108T100000Z")[0], 0)
        code, out = self.backup(stamp="20260108T090000Z")
        self.assertEqual((code, out.get("code")), (3, "stamp_not_newer"))
        # a snapshot file with Unicode digits is not a snapshot (never "latest")
        os.link(os.path.join(self.repo, "snapshots", "20260108T100000Z.json"), os.path.join(self.repo, "snapshots", "٢٠٢٦١٢٠٨T٠٠٠٠٠٠Z.json"))
        self.assertEqual(run("verify", "--repo", self.repo)[1]["snapshots"], ["20260108T100000Z.json"])
        self.assertIsNone(mb.DIGEST.fullmatch("a" * 64 + "\n"))
        self.assertFalse(mb.is_digest("a" * 64 + "\n"))


class Minor3Layout(Base):
    def test_symlinked_tmp_is_refused_and_its_target_untouched(self):
        self.assertEqual(self.backup()[0], 0)
        victim = os.path.join(self.tmp, "victim")
        os.mkdir(victim)
        with open(os.path.join(victim, "important.txt"), "w") as fh:
            fh.write("keep")
        os.rmdir(os.path.join(self.repo, "tmp"))
        os.symlink(victim, os.path.join(self.repo, "tmp"))
        code, out = self.backup(stamp="20260109T100000Z")
        self.assertEqual((code, out.get("code")), (3, "repo_layout_invalid"), out)
        self.assertEqual(os.listdir(victim), ["important.txt"])
        self.assertEqual(run("verify", "--repo", self.repo)[0], 3)


class Minor4Locks(Base):
    def hold(self, kind):
        fd = os.open(os.path.join(self.repo, ".lock"), os.O_RDWR | os.O_CREAT, 0o600)
        fcntl.flock(fd, kind | fcntl.LOCK_NB)
        return fd

    def test_readers_share_backup_excludes(self):
        self.assertEqual(self.backup()[0], 0)
        fd = self.hold(fcntl.LOCK_EX)  # a running backup
        try:
            for cmd in (["verify", "--repo", self.repo], ["compare", "--repo", self.repo, "--tree", self.src], ["restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "r")]):
                code, out = run(*cmd)
                self.assertEqual((code, out.get("code")), (3, "repo_locked"), cmd[0])
        finally:
            os.close(fd)
        fd = self.hold(fcntl.LOCK_SH)  # a running verify
        try:
            stray = os.path.join(self.repo, "tmp", "verify-other")
            os.mkdir(stray)
            self.assertEqual(run("verify", "--repo", self.repo)[0], 0)
            self.assertTrue(os.path.isdir(stray), "a reader must not sweep while another reader runs")
            code, out = self.backup(stamp="20260109T100000Z")
            self.assertEqual((code, out.get("code")), (3, "repo_locked"))
        finally:
            os.close(fd)


class Minor4ReaderSweepWindow(Base):
    def test_a_reader_waits_out_another_readers_brief_exclusive_sweep(self):
        """Rehearsal finding 2026-12-08: two concurrent verifies, one sweeping (exclusive for an instant), must both pass."""
        self.assertEqual(self.backup()[0], 0)
        fd = os.open(os.path.join(self.repo, ".lock"), os.O_RDWR)
        fcntl.flock(fd, fcntl.LOCK_EX)
        import threading

        t = threading.Timer(0.3, lambda: os.close(fd))  # the other reader's sweep ends after 0.3 s
        t.start()
        try:
            code, out = run("verify", "--repo", self.repo)
        finally:
            t.join()
        self.assertEqual(code, 0, out)


class Minor5Init(Base):
    def test_a_kill_during_first_run_init_does_not_wedge_the_repository(self):
        real = mb.write_atomic

        def crash(tmp_dir, path, data, mode=0o444):
            if path.endswith("config.json"):
                raise Kill()
            return real(tmp_dir, path, data, mode)

        mb.write_atomic = crash
        try:
            with self.assertRaises(Kill):
                self.backup()
        finally:
            mb.write_atomic = real
        code, out = self.backup(stamp="20260108T100100Z")
        self.assertEqual(code, 0, out)
        self.assertEqual(run("verify", "--repo", self.repo)[0], 0)
        self.assertEqual([n for n in os.listdir(self.tmp) if ".init-" in n], [])


@unittest.skipUnless(HAVE_AGE, "age not installed")
class Minor6DbOut(Base):
    def setUp(self):
        super().setUp()
        self.identity = os.path.join(self.tmp, "identity.txt")
        subprocess.run(["age-keygen", "-o", self.identity], check=True, capture_output=True)
        pub = subprocess.run(["age-keygen", "-y", self.identity], check=True, capture_output=True, text=True).stdout.strip()
        self.recipients = os.path.join(self.tmp, "recipients.txt")
        with open(self.recipients, "w") as fh:
            fh.write(pub + "\n")

    def test_db_out_inside_target_or_in_a_missing_dir_is_refused_before_writing(self):
        self.assertEqual(self.backup("--encrypt-to", self.recipients, "--db-dump", self.dump)[0], 0)
        t1 = os.path.join(self.tmp, "t1")
        code, out = run("restore", "--repo", self.repo, "--target", t1, "--identity", self.identity, "--db-out", os.path.join(t1, "db.dump"))
        self.assertEqual((code, out.get("code")), (3, "db_out_in_target"), out)
        self.assertFalse(os.path.exists(t1))
        t2 = os.path.join(self.tmp, "t2")
        code, out = run("restore", "--repo", self.repo, "--target", t2, "--identity", self.identity, "--db-out", os.path.join(self.tmp, "nodir", "db.dump"))
        self.assertEqual((code, out.get("code")), (3, "db_out_dir_missing"), out)
        self.assertFalse(os.path.exists(t2))

    def test_make_read_only_never_loosens(self):
        d = os.path.join(self.tmp, "ro")
        os.mkdir(d, 0o700)
        p = os.path.join(d, "secret")
        with open(p, "w") as fh:
            fh.write("x")
        os.chmod(p, 0o600)
        os.chmod(d, 0o700)
        mb.make_read_only(d)
        self.assertEqual((os.stat(p).st_mode & 0o777, os.stat(d).st_mode & 0o777), (0o400, 0o500))
        os.chmod(d, 0o700)


class Minor8Case(Base):
    def test_case_duplicate_names_in_a_snapshot_are_invalid_and_leave_no_partial(self):
        self.assertEqual(self.backup(stamp="20260101T000000Z")[0], 0)
        p = os.path.join(self.repo, "snapshots", "20260101T000000Z.json")
        s = jload(p)
        rf = dict(s["rootFiles"][0])
        rf["name"] = s["manifestDirs"][0]["digest"].upper()
        s["rootFiles"].append(rf)
        with open(os.path.join(self.repo, "snapshots", "20260102T000000Z.json"), "w") as fh:
            json.dump(s, fh)
        t = os.path.join(self.tmp, "t")
        code, out = run("restore", "--repo", self.repo, "--target", t, "--snapshot", "20260102T000000Z.json")
        self.assertEqual((code, out.get("code")), (3, "snapshot_invalid"), out)
        self.assertFalse(os.path.exists(t) and [n for n in os.listdir(t) if n.startswith(".partial-")])
        self.assertEqual(mb.case_collisions(["a.txt", "B.txt", "A.TXT"]), ["a.txt"])

    def test_a_failed_copy_unlinks_its_partial(self):
        d = os.path.join(self.tmp, "pv")
        os.mkdir(d)
        src = os.path.join(self.tmp, "src.bin")
        with open(src, "wb") as fh:
            fh.write(b"x" * 10)
        real = mb.os.fsync

        def bad(fd):
            raise OSError("disk full")

        mb.os.fsync = bad
        try:
            with self.assertRaises(OSError):
                mb.place_verified(src, d, "f.bin", 0o644, "0" * 64)
        finally:
            mb.os.fsync = real
        self.assertEqual(os.listdir(d), [])


if __name__ == "__main__":
    unittest.main()
