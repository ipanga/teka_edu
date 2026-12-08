"""Fresh-context review of the review-3 fixes (2026-12-08): regressions B-1, B-2, B-3, B-6.

Each test failed on the tool at 47dc34d (fail-before log in the evidence dir). Synthetic fictional data only.
Run: python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -v
"""
import os
import shutil
import stat
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from test_teka_media_backup import Base, run, tree_hashes  # noqa: E402

OFFSITE_SET = ("config.json", "objects", "index", "snapshots", "orphans")  # MEDIA-BACKUP.md § 3.1 / § 4.1 step 3


def read_only(root: str):
    for dp, dns, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f)
            os.chmod(p, stat.S_IMODE(os.lstat(p).st_mode) & ~0o222)
    for dp, dns, fs in os.walk(root, topdown=False):
        os.chmod(dp, stat.S_IMODE(os.lstat(dp).st_mode) & ~0o222)


class B1OffsiteCopy(Base):
    def offsite_copy(self) -> str:
        copy = os.path.join(self.tmp, "offsite")
        os.mkdir(copy, 0o700)
        for n in OFFSITE_SET:
            src = os.path.join(self.repo, n)
            if os.path.isdir(src):
                shutil.copytree(src, os.path.join(copy, n))
            else:
                shutil.copy2(src, os.path.join(copy, n))
        return copy

    def test_the_documented_offsite_copy_set_verifies_and_restores(self):
        self.assertEqual(self.backup()[0], 0)
        copy = self.offsite_copy()
        self.assertFalse(os.path.exists(os.path.join(copy, "tmp")) or os.path.exists(os.path.join(copy, ".lock")))
        self.assertEqual(run("check-repo", "--repo", copy)[0], 0)
        code, out = run("verify", "--repo", copy, "--snapshot", "all")
        self.assertEqual(code, 0, out)
        target = os.path.join(self.tmp, "restored")
        code, out = run("restore", "--repo", copy, "--target", target)
        self.assertEqual(code, 0, out)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))
        self.assertEqual(run("compare", "--repo", copy, "--tree", target)[0], 0)

    def test_a_backup_into_the_copy_recreates_tmp(self):
        self.assertEqual(self.backup()[0], 0)
        copy = self.offsite_copy()
        code, out = run("backup", "--media-root", self.src, "--repo", copy, "--stamp", "20260109T100000Z")
        self.assertEqual(code, 0, out)
        st = os.lstat(os.path.join(copy, "tmp"))
        self.assertTrue(stat.S_ISDIR(st.st_mode))
        self.assertEqual(stat.S_IMODE(st.st_mode), 0o700)


class B2FutureStamp(Base):
    def test_a_stamp_far_in_the_future_is_refused_before_anything_is_written(self):
        code, out = self.backup(stamp="20621208T000000Z")
        self.assertEqual((code, out.get("code")), (3, "stamp_in_future"), out)
        self.assertFalse(os.path.exists(self.repo))
        self.assertEqual(self.backup(stamp="20261399T000000Z")[0], 2)  # not a date
        self.assertEqual(self.backup(stamp="20260108T100000Z")[0], 0)  # the past is fine


class B3ReadOnlyRepo(Base):
    def test_a_read_only_repository_still_verifies_restores_and_compares(self):
        self.assertEqual(self.backup()[0], 0)
        for with_lock in (True, False):
            if not with_lock:
                os.chmod(self.repo, 0o700)
                os.unlink(os.path.join(self.repo, ".lock"))
            read_only(self.repo)
            for cmd in (["check-repo", "--repo", self.repo], ["verify", "--repo", self.repo, "--snapshot", "all"], ["compare", "--repo", self.repo, "--tree", self.src]):
                code, out = run(*cmd)
                self.assertEqual(code, 0, (with_lock, cmd[0], out))
            target = os.path.join(self.tmp, f"r-{with_lock}")
            code, out = run("restore", "--repo", self.repo, "--target", target)
            self.assertEqual(code, 0, (with_lock, out))
            self.assertEqual(tree_hashes(self.src), tree_hashes(target))
            for dp, dns, fs in os.walk(self.repo):
                os.chmod(dp, 0o700)


class B6CheckRepoSnapshots(Base):
    def test_check_repo_reports_a_corrupt_snapshot_like_verify(self):
        self.assertEqual(self.backup()[0], 0)
        snap = os.path.join(self.repo, "snapshots", "29991231T000000Z.json")
        os.symlink("/dev/zero", snap)
        try:
            code, out = run("check-repo", "--repo", self.repo)
            self.assertEqual((code, out.get("code")), (3, "snapshot_corrupt"), out)
            self.assertEqual(run("verify", "--repo", self.repo, "--snapshot", "all")[0], 1)
        finally:
            os.unlink(snap)
        self.assertEqual(run("check-repo", "--repo", self.repo)[0], 0)


if __name__ == "__main__":
    unittest.main()
