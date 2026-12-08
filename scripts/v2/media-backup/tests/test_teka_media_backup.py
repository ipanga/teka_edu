"""Unit tests of teka_media_backup.py on synthetic, fictional stores in temporary directories.

Run: python3 -I -m unittest discover -s scripts/v2/media-backup/tests -v
The age tests run only when the `age` and `age-keygen` binaries exist (a disposable key is generated per test).
"""
import hashlib
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import teka_media_backup as mb  # noqa: E402

HAVE_AGE = shutil.which("age") is not None and shutil.which("age-keygen") is not None
# The pre-fix tool (before the review fixes) had no --plaintext flag; only used to record the fail-before run.
LEGACY = "check-repo" not in (mb.__doc__ or "")


def jload(path):
    with open(path, "rb") as fh:
        return json.loads(fh.read())


def readb(path):
    with open(path, "rb") as fh:
        return fh.read()


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def add_manifest_dir(root: str, tag: str, media: int = 3) -> str:
    """One content-addressed manifest directory with `media` fictional files. Returns its digest."""
    files = {}
    for i in range(media):
        body = f"FICTIF {tag} media {i}".encode() * (i + 1)
        files[f"{sha(body)}.{'webp' if i % 2 else 'wav'}"] = body
    assets = [{"sha256": n[:64], "mime": "image/webp" if n.endswith(".webp") else "audio/wav"} for n in sorted(files)]
    manifest = json.dumps({"schema": "fictif", "tag": tag, "assets": assets}, sort_keys=True).encode()
    digest = sha(manifest)
    d = os.path.join(root, digest)
    os.mkdir(d)
    with open(os.path.join(d, "manifest.json"), "wb") as fh:
        fh.write(manifest)
    for n, b in files.items():
        with open(os.path.join(d, n), "wb") as fh:
            fh.write(b)
    return digest


def run(*argv):
    import io
    from contextlib import redirect_stdout

    buf = io.StringIO()
    with redirect_stdout(buf):
        code = mb.main(list(argv))
    return code, json.loads(buf.getvalue())


def tree_hashes(root: str):
    out = {}
    for dp, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f)
            out[os.path.relpath(p, root)] = sha(readb(p))
    return out


def make_writable(root: str):
    for dp, dns, fs in os.walk(root):
        os.chmod(dp, 0o755)
        for f in fs:
            os.chmod(os.path.join(dp, f), 0o644)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="teka-mb-test-")
        self.src = os.path.join(self.tmp, "store")
        os.mkdir(self.src)
        self.d1 = add_manifest_dir(self.src, "septembre")
        self.d2 = add_manifest_dir(self.src, "octobre", media=4)
        with open(os.path.join(self.src, "manifests.txt"), "w") as fh:
            fh.write(f"{self.d2}\n{self.d1}\n")
        self.repo = os.path.join(self.tmp, "repo")
        self.dump = os.path.join(self.tmp, "db.dump")
        with open(self.dump, "wb") as fh:
            fh.write(b"FICTIF pg_dump bytes" * 100)

    def tearDown(self):
        make_writable(self.tmp)
        shutil.rmtree(self.tmp)

    def backup(self, *extra, stamp="20260108T100000Z", mode=True):
        flags = [] if LEGACY or not mode or "--encrypt-to" in extra else ["--plaintext"]
        return run("backup", "--media-root", self.src, "--repo", self.repo, "--stamp", stamp, *flags, *extra)


class PlainTests(Base):
    def test_backup_verify_restore_is_byte_identical(self):
        code, out = self.backup()
        self.assertEqual(code, 0, out)
        self.assertEqual(out["manifestDirs"], 2)
        self.assertEqual(out["newManifestDirs"], 2)
        self.assertEqual(run("verify", "--repo", self.repo, "--deep")[0], 0)
        target = os.path.join(self.tmp, "restored")
        code, out = run("restore", "--repo", self.repo, "--target", target)
        self.assertEqual(code, 0, out)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))
        # read-only after restore
        self.assertFalse(os.stat(target).st_mode & stat.S_IWUSR)
        self.assertEqual(run("compare", "--repo", self.repo, "--tree", target)[0], 0)

    def test_second_backup_is_incremental_and_tar_is_deterministic(self):
        self.assertEqual(self.backup()[0], 0)
        idx1 = jload(os.path.join(self.repo, "index", self.d1 + ".json"))
        d3 = add_manifest_dir(self.src, "novembre")
        code, out = self.backup(stamp="20260109T100000Z")
        self.assertEqual(code, 0, out)
        self.assertEqual(out["newManifestDirs"], 1)
        self.assertEqual(out["manifestDirs"], 3)
        # same directory -> same tar bytes, built twice
        t1 = os.path.join(self.tmp, "a.tar")
        t2 = os.path.join(self.tmp, "b.tar")
        self.assertEqual(mb.deterministic_tar(os.path.join(self.src, self.d1), idx1["files"], t1), idx1["tarSha256"])
        self.assertEqual(mb.deterministic_tar(os.path.join(self.src, self.d1), idx1["files"], t2), idx1["tarSha256"])
        self.assertIn(d3, [d["digest"] for d in jload(os.path.join(self.repo, "snapshots", "20260109T100000Z.json"))["manifestDirs"]])

    def test_old_manifest_root_deleted_is_refused_mh2(self):
        self.assertEqual(self.backup()[0], 0)
        shutil.rmtree(os.path.join(self.src, self.d1))
        code, out = self.backup(stamp="20260109T100000Z")
        self.assertEqual(code, 3)
        self.assertEqual(out["code"], "manifest_root_deleted")
        self.assertEqual(len(os.listdir(os.path.join(self.repo, "snapshots"))), 1)

    def test_manifest_root_rewritten_is_refused_mh2(self):
        self.assertEqual(self.backup()[0], 0)
        extra = b"FICTIF new file"
        with open(os.path.join(self.src, self.d1, f"{sha(extra)}.wav"), "wb") as fh:
            fh.write(extra)
        code, out = self.backup(stamp="20260109T100000Z")
        self.assertEqual((code, out["code"]), (3, "manifest_root_changed"))

    def test_corrupt_source_media_is_refused_before_any_write(self):
        name = next(n for n in os.listdir(os.path.join(self.src, self.d2)) if n != "manifest.json")
        with open(os.path.join(self.src, self.d2, name), "r+b") as fh:
            fh.write(b"X")
        code, out = self.backup()
        self.assertEqual((code, out["code"]), (3, "media_file_corrupt"))
        # minor 3: preconditions are checked before the repository is initialised: nothing at all is written
        self.assertFalse(os.path.exists(self.repo))

    def test_manifest_not_matching_directory_is_refused(self):
        with open(os.path.join(self.src, self.d1, "manifest.json"), "ab") as fh:
            fh.write(b" ")
        self.assertEqual(self.backup()[1]["code"], "manifest_digest_mismatch")

    def test_symlink_in_store_is_refused(self):
        os.symlink(os.path.join(self.src, self.d1), os.path.join(self.src, "a" * 64))
        self.assertEqual(self.backup()[1]["code"], "unexpected_entry")

    def test_required_digest_from_database_must_be_present(self):
        req = os.path.join(self.tmp, "required.txt")
        with open(req, "w") as fh:
            fh.write(f"{self.d1}\n{'f' * 64}\n")
        code, out = self.backup("--required-digests", req)
        self.assertEqual((code, out["code"]), (3, "required_manifest_missing"))
        with open(req, "w") as fh:
            fh.write(f"{self.d1}\n{self.d2}\n")
        code, out = self.backup("--required-digests", req)
        self.assertEqual((code, out["requiredDigests"]), (0, 2))

    def test_verify_detects_altered_and_missing_objects(self):
        self.assertEqual(self.backup()[0], 0)
        objs = os.path.join(self.repo, "objects")
        o1 = os.path.join(objs, self.d1 + ".tar")
        os.chmod(o1, 0o644)
        with open(o1, "r+b") as fh:
            fh.seek(600)
            fh.write(b"Z")
        os.unlink(os.path.join(objs, self.d2 + ".tar"))
        code, out = run("verify", "--repo", self.repo)
        self.assertEqual(code, 1)
        self.assertEqual(sorted(p["code"] for p in out["problems"]), ["object_altered", "object_missing"])

    def test_deep_verify_detects_member_altered_behind_a_consistent_object_hash(self):
        # An attacker who rewrites object AND snapshot hash is still caught by the index (member hashes).
        self.assertEqual(self.backup()[0], 0)
        idx_path = os.path.join(self.repo, "index", self.d1 + ".json")
        idx = jload(idx_path)
        bad = os.path.join(self.tmp, "bad")
        shutil.copytree(os.path.join(self.src, self.d1), bad)
        victim = next(f["name"] for f in idx["files"] if f["name"] != "manifest.json")
        with open(os.path.join(bad, victim), "r+b") as fh:
            fh.write(b"Q")
        obj = os.path.join(self.repo, "objects", self.d1 + ".tar")
        os.chmod(obj, 0o644)
        os.unlink(obj)
        new_tar = os.path.join(self.tmp, "x.tar")
        mb.deterministic_tar(bad, [{**f, "sha256": mb.sha256_file(os.path.join(bad, f["name"]))} for f in idx["files"]], new_tar)
        shutil.copyfile(new_tar, obj)
        snap_path = os.path.join(self.repo, "snapshots", "20260108T100000Z.json")
        snap = jload(snap_path)
        for d in snap["manifestDirs"]:
            if d["digest"] == self.d1:
                d["objectSha256"] = mb.sha256_file(obj)
        os.chmod(snap_path, 0o644)
        with open(snap_path, "w") as fh:
            json.dump(snap, fh)
        self.assertEqual(run("verify", "--repo", self.repo)[0], 0)  # shallow trusts the snapshot
        code, out = run("verify", "--repo", self.repo, "--deep")
        self.assertEqual(code, 1)
        self.assertIn("member_altered", [p["code"] for p in out["problems"]])

    def test_compare_detects_altered_missing_and_extra_files_on_a_restored_tree(self):
        self.assertEqual(self.backup()[0], 0)
        target = os.path.join(self.tmp, "restored")
        self.assertEqual(run("restore", "--repo", self.repo, "--target", target, "--writable")[0], 0)
        files = sorted(n for n in os.listdir(os.path.join(target, self.d2)) if n != "manifest.json")
        with open(os.path.join(target, self.d2, files[0]), "r+b") as fh:
            fh.write(b"!")
        os.unlink(os.path.join(target, self.d2, files[1]))
        with open(os.path.join(target, self.d1, "stray.txt"), "w") as fh:
            fh.write("x")
        code, out = run("compare", "--repo", self.repo, "--tree", target)
        self.assertEqual(code, 1)
        self.assertEqual(sorted(p["code"] for p in out["problems"]), ["extra_file", "file_altered", "file_missing"])

    def test_restore_refuses_a_non_empty_target(self):
        self.assertEqual(self.backup()[0], 0)
        target = os.path.join(self.tmp, "busy")
        os.mkdir(target)
        open(os.path.join(target, "x"), "w").close()
        self.assertEqual(run("restore", "--repo", self.repo, "--target", target)[1]["code"], "target_not_empty")

    def test_restore_reports_a_missing_object(self):
        self.assertEqual(self.backup()[0], 0)
        os.unlink(os.path.join(self.repo, "objects", self.d1 + ".tar"))
        code, out = run("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "r"))
        self.assertEqual(code, 1)
        self.assertEqual([p["code"] for p in out["problems"]], ["object_missing"])

    def test_repo_inside_source_is_refused(self):
        code, out = run("backup", "--media-root", self.src, "--repo", os.path.join(self.src, "bk"))
        self.assertEqual(out["code"], "repo_overlaps_source")


class ReviewRegressionTests(Base):
    """Fresh-context review 2026-12-08 (M1-M3, minor 1/2/6/8). Each test failed on the pre-fix tool (c7c5088)."""

    def test_m1_interrupted_run_between_object_and_index_recovers(self):
        real = mb.write_atomic

        def crash(tmp_dir, path, data, mode=0o444):
            if os.sep + "index" + os.sep in path:
                raise OSError("simulated kill between object and index")
            return real(tmp_dir, path, data, mode)

        mb.write_atomic = crash
        try:
            code, _ = self.backup()
        finally:
            mb.write_atomic = real
        self.assertNotEqual(code, 0)
        self.assertTrue(any(n.endswith(".tar") for n in os.listdir(os.path.join(self.repo, "objects"))))
        code, out = self.backup(stamp="20260108T100100Z")
        self.assertEqual(code, 0, out)
        target = os.path.join(self.tmp, "r")
        self.assertEqual(run("restore", "--repo", self.repo, "--target", target)[0], 0)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))

    def test_m2_forged_snapshot_name_cannot_write_outside_the_target(self):
        self.assertEqual(self.backup()[0], 0)
        snap_path = os.path.join(self.repo, "snapshots", "20260108T100000Z.json")
        for forged in ("../evil.txt", "/tmp/teka-mb-evil-%d.txt" % os.getpid()):
            snap = jload(snap_path)
            snap["rootFiles"][0]["name"] = forged
            os.chmod(snap_path, 0o644)
            with open(snap_path, "w") as fh:
                json.dump(snap, fh)
            target = os.path.join(self.tmp, "t-%d" % len(forged))
            code, out = run("restore", "--repo", self.repo, "--target", target)
            self.assertEqual((code, out.get("code")), (3, "snapshot_invalid"), out)
            self.assertFalse(os.path.exists(os.path.join(self.tmp, "evil.txt")))
            self.assertFalse(os.path.exists(forged if forged.startswith("/") else os.path.join(self.tmp, forged)))

    def test_m2_index_altered_after_snapshot_is_reported_and_snapshot_hash_can_be_pinned(self):
        self.assertEqual(self.backup()[0], 0)
        snap_path = os.path.join(self.repo, "snapshots", "20260108T100000Z.json")
        good = mb.sha256_file(snap_path)
        code, out = run("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "a"), "--expect-snapshot-sha256", "0" * 64)
        self.assertEqual((code, out.get("code")), (3, "snapshot_sha256_mismatch"))
        self.assertEqual(run("compare", "--repo", self.repo, "--tree", self.src, "--expect-snapshot-sha256", good)[0], 0)
        ip = os.path.join(self.repo, "index", self.d1 + ".json")
        idx = jload(ip)
        idx["files"] = idx["files"][:1]
        os.chmod(ip, 0o644)
        with open(ip, "w") as fh:
            json.dump(idx, fh)
        code, out = run("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "b"))
        self.assertEqual(code, 1)
        self.assertIn("index_altered", [p["code"] for p in out["problems"]])

    def test_m3_first_backup_needs_an_explicit_encryption_mode(self):
        code, out = self.backup(mode=False)
        self.assertEqual((code, out.get("code")), (3, "encryption_mode_required"))
        self.assertFalse(os.path.exists(self.repo))

    def test_m3_db_dump_is_refused_for_a_plaintext_repository(self):
        code, out = self.backup("--db-dump", self.dump)
        self.assertEqual((code, out.get("code")), (3, "db_dump_needs_encryption"))
        self.assertFalse(os.path.exists(self.repo))

    def test_m3_check_repo_fails_until_initialised_and_encrypted(self):
        self.assertEqual(run("check-repo", "--repo", self.repo)[1].get("code"), "repo_not_initialised")
        self.assertEqual(self.backup()[0], 0)
        self.assertEqual(run("check-repo", "--repo", self.repo)[0], 0)
        code, out = run("check-repo", "--repo", self.repo, "--require-encrypted")
        self.assertEqual((code, out.get("code")), (3, "repo_not_encrypted"))

    def test_minor1_tar_bytes_are_hashed_while_written(self):
        files = mb.scan_dir(os.path.join(self.src, self.d1), self.d1)
        files[1] = {**files[1], "sha256": "0" * 64}
        with self.assertRaises(mb.Refused) as e:
            mb.deterministic_tar(os.path.join(self.src, self.d1), files, os.path.join(self.tmp, "x.tar"))
        self.assertEqual(e.exception.code, "source_changed_during_backup")

    def test_minor2_every_manifest_asset_must_be_present(self):
        victim = next(n for n in os.listdir(os.path.join(self.src, self.d2)) if n != "manifest.json")
        os.unlink(os.path.join(self.src, self.d2, victim))
        code, out = self.backup()
        self.assertEqual((code, out.get("code")), (3, "manifest_asset_missing"))

    def test_minor6_a_corrupt_restored_directory_never_gets_its_digest_name(self):
        self.assertEqual(self.backup()[0], 0)
        idx = jload(os.path.join(self.repo, "index", self.d1 + ".json"))
        bad = os.path.join(self.tmp, "bad")
        shutil.copytree(os.path.join(self.src, self.d1), bad)
        victim = next(f["name"] for f in idx["files"] if f["name"] != "manifest.json")
        with open(os.path.join(bad, victim), "r+b") as fh:
            fh.write(b"Q")
        obj = os.path.join(self.repo, "objects", self.d1 + ".tar")
        os.chmod(obj, 0o644)
        os.unlink(obj)
        files = [{**f, "sha256": mb.sha256_file(os.path.join(bad, f["name"]))} for f in idx["files"]]
        mb.deterministic_tar(bad, files, obj)
        snap_path = os.path.join(self.repo, "snapshots", "20260108T100000Z.json")
        snap = jload(snap_path)
        for d in snap["manifestDirs"]:
            if d["digest"] == self.d1:
                d["objectSha256"] = mb.sha256_file(obj)
                d["objectBytes"] = os.path.getsize(obj)
        os.chmod(snap_path, 0o644)
        with open(snap_path, "w") as fh:
            json.dump(snap, fh)
        target = os.path.join(self.tmp, "r")
        code, out = run("restore", "--repo", self.repo, "--target", target, "--writable")
        self.assertEqual(code, 1)
        self.assertFalse(os.path.exists(os.path.join(target, self.d1)))
        self.assertTrue(os.path.isdir(os.path.join(target, ".corrupt-" + self.d1)))
        self.assertTrue(os.path.isdir(os.path.join(target, self.d2)))

    def test_minor8_install_staging_entries_are_ignored_and_reported(self):
        os.mkdir(os.path.join(self.src, ".partial-" + "a" * 64 + "-123"))
        code, out = self.backup()
        self.assertEqual(code, 0, out)
        self.assertEqual(len(out["ignoredStaging"]), 1)


@unittest.skipUnless(HAVE_AGE, "age not installed")
class AgeTests(Base):
    def setUp(self):
        super().setUp()
        self.identity = os.path.join(self.tmp, "identity.txt")
        subprocess.run(["age-keygen", "-o", self.identity], check=True, capture_output=True)
        pub = subprocess.run(["age-keygen", "-y", self.identity], check=True, capture_output=True, text=True).stdout.strip()
        self.recipients = os.path.join(self.tmp, "recipients.txt")
        with open(self.recipients, "w") as fh:
            fh.write(pub + "\n")

    def test_encrypted_backup_needs_the_identity_and_restores_identically(self):
        code, out = self.backup("--encrypt-to", self.recipients, "--db-dump", self.dump)
        self.assertEqual((code, out["encryption"]), (0, "age"), out)
        # objects are not plaintext tars
        obj = readb(os.path.join(self.repo, "objects", self.d1 + ".tar.age"))
        self.assertTrue(obj.startswith(b"age-encryption.org/v1"))
        self.assertEqual(run("verify", "--repo", self.repo)[0], 0)  # shallow works without the identity
        self.assertEqual(run("verify", "--repo", self.repo, "--deep")[0], 2)  # deep needs it
        self.assertEqual(run("verify", "--repo", self.repo, "--deep", "--identity", self.identity)[0], 0)
        target = os.path.join(self.tmp, "restored")
        dbout = os.path.join(self.tmp, "restored.dump")
        code, out = run("restore", "--repo", self.repo, "--target", target, "--identity", self.identity, "--db-out", dbout)
        self.assertEqual(code, 0, out)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))
        self.assertEqual(readb(self.dump), readb(dbout))

    def test_wrong_identity_fails_closed(self):
        self.assertEqual(self.backup("--encrypt-to", self.recipients)[0], 0)
        other = os.path.join(self.tmp, "other.txt")
        subprocess.run(["age-keygen", "-o", other], check=True, capture_output=True)
        code, out = run("verify", "--repo", self.repo, "--deep", "--identity", other)
        self.assertEqual(code, 1)
        self.assertTrue(all(p["code"] == "decrypt_failed" for p in out["problems"]))


@unittest.skipUnless(HAVE_AGE, "age not installed")
class AgeReviewRegressionTests(AgeTests):
    def test_encrypted_backup_needs_the_identity_and_restores_identically(self):
        pass  # covered by AgeTests

    def test_wrong_identity_fails_closed(self):
        pass  # covered by AgeTests

    def test_m3_recipients_differing_from_the_repository_are_refused(self):
        self.assertEqual(self.backup("--encrypt-to", self.recipients)[0], 0)
        other = os.path.join(self.tmp, "other.txt")
        subprocess.run(["age-keygen", "-o", other], check=True, capture_output=True)
        pub = subprocess.run(["age-keygen", "-y", other], check=True, capture_output=True, text=True).stdout.strip()
        rec2 = os.path.join(self.tmp, "rec2.txt")
        with open(rec2, "w") as fh:
            fh.write(pub + "\n")
        code, out = self.backup("--encrypt-to", rec2, stamp="20260109T100000Z")
        self.assertEqual((code, out.get("code")), (3, "recipients_mismatch"))

    def test_m1_encrypted_orphan_without_identity_is_quarantined_not_deleted(self):
        real = mb.write_atomic

        def crash(tmp_dir, path, data, mode=0o444):
            if os.sep + "index" + os.sep in path:
                raise OSError("simulated kill")
            return real(tmp_dir, path, data, mode)

        mb.write_atomic = crash
        try:
            self.assertNotEqual(self.backup("--encrypt-to", self.recipients)[0], 0)
        finally:
            mb.write_atomic = real
        code, out = self.backup(stamp="20260108T100100Z", mode=False)
        self.assertEqual(code, 0, out)
        self.assertEqual(out["quarantinedObjects"], 1)
        self.assertEqual(len(os.listdir(os.path.join(self.repo, "orphans"))), 1)
        target = os.path.join(self.tmp, "r")
        self.assertEqual(run("restore", "--repo", self.repo, "--target", target, "--identity", self.identity)[0], 0)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))


class Kill(BaseException):
    """A simulated kill / power loss: not an Exception, and the cleanup it interrupts does not run."""


def rewrite(path, data: bytes):
    os.chmod(path, 0o644)
    with open(path, "wb") as fh:
        fh.write(data)


class SecondReviewRegressionTests(Base):
    """Second fresh-context review 2026-12-08 (MAJOR-A, MINOR-D/E/F). Each failed on the tool at 2c3a11f."""

    SNAP = "20260108T100000Z.json"

    def snap_path(self):
        return os.path.join(self.repo, "snapshots", self.SNAP)

    def forge_snapshot(self, fn):
        snap = jload(self.snap_path())
        fn(snap)
        rewrite(self.snap_path(), json.dumps(snap).encode())

    def replace_object(self, name, data: bytes, entry):
        p = os.path.join(self.repo, "objects", name)
        rewrite(p, data)
        entry["objectSha256"] = sha(data)
        entry["objectBytes"] = len(data)

    def test_majorA_kill_while_writing_an_index_never_leaves_a_partial_index(self):
        real_open_new, real_unlink = mb.open_new, os.unlink
        state = {"killed": False}

        class Writer:
            def __init__(self, fh):
                self.fh = fh

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                self.fh.close()
                return False

            def write(self, data):
                if b"teka-v2-media-backup-index/1" in bytes(data):
                    state["killed"] = True
                    raise Kill()
                return self.fh.write(data)

            def __getattr__(self, k):
                return getattr(self.fh, k)

        def unlink(path, *a, **k):
            if state["killed"]:
                raise Kill()  # the process is dead: no cleanup runs
            return real_unlink(path, *a, **k)

        mb.open_new = lambda path, mode=0o600: Writer(real_open_new(path, mode))
        os.unlink = unlink
        try:
            with self.assertRaises(Kill):
                self.backup()
        finally:
            mb.open_new, os.unlink = real_open_new, real_unlink
        for n in os.listdir(os.path.join(self.repo, "index")):
            self.assertGreater(os.path.getsize(os.path.join(self.repo, "index", n)), 0, n)
        code, out = self.backup(stamp="20260108T100100Z")
        self.assertEqual(code, 0, out)
        target = os.path.join(self.tmp, "r")
        self.assertEqual(run("restore", "--repo", self.repo, "--target", target)[0], 0)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))

    def test_majorA_an_empty_index_is_orphaned_and_rebuilt(self):
        self.assertEqual(self.backup()[0], 0)
        d3 = add_manifest_dir(self.src, "novembre")
        with open(os.path.join(self.repo, "index", d3 + ".json"), "wb"):
            pass
        code, out = self.backup(stamp="20260108T100100Z")
        self.assertEqual(code, 0, out)
        self.assertTrue(any(n.startswith("index-" + d3) for n in os.listdir(os.path.join(self.repo, "orphans"))))
        self.assertEqual(run("verify", "--repo", self.repo, "--deep")[0], 0)

    def test_majorA_an_empty_snapshot_is_refused_and_reported_not_deleted(self):
        self.assertEqual(self.backup()[0], 0)
        later = os.path.join(self.repo, "snapshots", "20260109T000000Z.json")
        with open(later, "wb"):
            pass
        code, out = self.backup(stamp="20260109T100000Z")
        self.assertEqual((code, out.get("code")), (3, "snapshot_corrupt"), out)
        code, out = run("verify", "--repo", self.repo, "--snapshot", "all")
        self.assertEqual(code, 1, out)
        self.assertIn("snapshot_corrupt", [p["code"] for p in out["problems"]])
        self.assertTrue(os.path.exists(later))

    def test_majorA_an_empty_config_is_refused_not_a_crash(self):
        self.assertEqual(self.backup()[0], 0)
        rewrite(os.path.join(self.repo, "config.json"), b"")
        for argv in (("check-repo", "--repo", self.repo), ("verify", "--repo", self.repo)):
            code, out = run(*argv)
            self.assertEqual((code, out.get("code")), (3, "repo_config_corrupt"), out)
        code, out = self.backup(stamp="20260108T100100Z")
        self.assertEqual((code, out.get("code")), (3, "repo_config_corrupt"), out)

    def test_minorD_a_zero_length_root_file_object_is_not_reused(self):
        self.assertEqual(self.backup()[0], 0)
        body = b"FICTIF manifests v2\n"
        rewrite(os.path.join(self.src, "manifests.txt"), body)
        with open(os.path.join(self.repo, "objects", f"file-{sha(body)}.bin"), "wb"):
            pass
        code, out = self.backup(stamp="20260108T100100Z")
        self.assertEqual(code, 0, out)
        self.assertEqual(out["quarantinedObjects"], 1)
        target = os.path.join(self.tmp, "r")
        code, out = run("restore", "--repo", self.repo, "--target", target)
        self.assertEqual(code, 0, out)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))

    def test_minorE_index_entry_without_sha256_is_index_invalid_and_leaves_no_partial(self):
        self.assertEqual(self.backup()[0], 0)
        ip = os.path.join(self.repo, "index", self.d1 + ".json")
        idx = jload(ip)
        del idx["files"][1]["sha256"]
        data = json.dumps(idx).encode()
        rewrite(ip, data)

        def fix(snap):
            for d in snap["manifestDirs"]:
                if d["digest"] == self.d1:
                    d["indexSha256"] = sha(data)

        self.forge_snapshot(fix)
        target = os.path.join(self.tmp, "r")
        code, out = run("restore", "--repo", self.repo, "--target", target, "--writable")
        self.assertEqual(code, 1, out)
        self.assertIn("index_invalid", [p["code"] for p in out["problems"]])
        self.assertFalse([n for n in os.listdir(target) if n.startswith(".partial-")])
        code, out = run("compare", "--repo", self.repo, "--tree", self.src)
        self.assertEqual(code, 1, out)
        self.assertIn("index_invalid", [p["code"] for p in out["problems"]])

    def test_minorE_snapshot_root_file_without_sha256_is_snapshot_invalid(self):
        self.assertEqual(self.backup()[0], 0)
        self.forge_snapshot(lambda s: s["rootFiles"][0].pop("sha256"))
        code, out = run("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "r"))
        self.assertEqual((code, out.get("code")), (3, "snapshot_invalid"), out)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "r")))

    def test_minorF_a_root_file_failing_its_hash_is_left_as_corrupt(self):
        self.assertEqual(self.backup()[0], 0)

        def fix(snap):
            f = snap["rootFiles"][0]
            self.replace_object(f["object"], b"FICTIF altered root file", f)

        self.forge_snapshot(fix)
        target = os.path.join(self.tmp, "r")
        code, out = run("restore", "--repo", self.repo, "--target", target, "--writable")
        self.assertEqual(code, 1, out)
        self.assertFalse(os.path.exists(os.path.join(target, "manifests.txt")))
        self.assertTrue(os.path.exists(os.path.join(target, ".corrupt-manifests.txt")))


@unittest.skipUnless(HAVE_AGE, "age not installed")
class AgeSecondReviewRegressionTests(AgeTests):
    def test_encrypted_backup_needs_the_identity_and_restores_identically(self):
        pass  # covered by AgeTests

    def test_wrong_identity_fails_closed(self):
        pass  # covered by AgeTests

    def test_minorD_a_zero_length_encrypted_root_file_object_is_not_reused(self):
        self.assertEqual(self.backup("--encrypt-to", self.recipients)[0], 0)
        body = b"FICTIF manifests chiffres\n"
        rewrite(os.path.join(self.src, "manifests.txt"), body)
        with open(os.path.join(self.repo, "objects", f"file-{sha(body)}.bin.age"), "wb"):
            pass
        code, out = self.backup("--encrypt-to", self.recipients, stamp="20260108T100100Z")
        self.assertEqual(code, 0, out)
        self.assertEqual(out["quarantinedObjects"], 1)
        target = os.path.join(self.tmp, "r")
        code, out = run("restore", "--repo", self.repo, "--target", target, "--identity", self.identity)
        self.assertEqual(code, 0, out)
        self.assertEqual(tree_hashes(self.src), tree_hashes(target))

    def test_minorF_restore_without_identity_creates_nothing(self):
        self.assertEqual(self.backup("--encrypt-to", self.recipients)[0], 0)
        target = os.path.join(self.tmp, "r")
        code, _ = run("restore", "--repo", self.repo, "--target", target)
        self.assertEqual(code, 2)
        self.assertFalse(os.path.exists(target))

    def test_minorF_a_db_dump_failing_its_hash_is_left_as_corrupt(self):
        self.assertEqual(self.backup("--encrypt-to", self.recipients, "--db-dump", self.dump)[0], 0)
        other = os.path.join(self.tmp, "other.dump")
        with open(other, "wb") as fh:
            fh.write(b"FICTIF other dump")
        enc = os.path.join(self.tmp, "other.dump.age")
        subprocess.run(["age", "-R", self.recipients, "-o", enc, other], check=True)
        snap_path = os.path.join(self.repo, "snapshots", "20260108T100000Z.json")
        snap = jload(snap_path)
        data = readb(enc)
        rewrite(os.path.join(self.repo, "objects", snap["db"]["object"]), data)
        snap["db"]["objectSha256"], snap["db"]["objectBytes"] = sha(data), len(data)
        rewrite(snap_path, json.dumps(snap).encode())
        dbout = os.path.join(self.tmp, "restored.dump")
        code, out = run("restore", "--repo", self.repo, "--target", os.path.join(self.tmp, "r"), "--identity", self.identity, "--db-out", dbout)
        self.assertEqual(code, 1, out)
        self.assertFalse(os.path.exists(dbout))
        self.assertTrue(os.path.exists(os.path.join(self.tmp, ".corrupt-restored.dump")))


if __name__ == "__main__":
    unittest.main()
