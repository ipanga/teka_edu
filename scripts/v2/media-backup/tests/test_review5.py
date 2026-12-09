"""Phase 07-D (release stream): the off-site MINOR items of TD-30 (07-C fourth fresh review).

1. The verification HEAD and the retention read-back after a put are tied to the VersionId the put returned. Before:
   both read the CURRENT version, so a concurrent re-put by a holder of the write credential (a second version landing
   between the put and the HEAD) gave a false failure (`object_lock_missing`, `verify_after_put_failed`) or recorded
   the other writer's version in the ledger.
2. `pull --ledger` skips (and reports) names that are only in the destination listing and not in the push ledger.
   Before: they were fetched at their current version into the restore directory (a listing-only object without a
   digest even failed the pull).
3. The dead `ident()` methods are gone.

Each behavioural test fails on the tool at 3fb7b21 (fail-before log in the phase07d evidence dir). Synthetic data only;
the S3 destination is tests/fake_aws.py (a local STAND-IN, not OVHcloud).
Run: python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -v
"""
import json
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import teka_media_offsite as mo  # noqa: E402
from test_offsite import OffsiteBase, run_mo  # noqa: E402


class VersionTiedVerification(OffsiteBase):
    def push_s3(self, *extra):
        return run_mo("push", "--repo", self.repo, "--ledger", self.ledger, "--retain-days", "400", *extra, *self.S3)

    def entries(self):
        with open(self.ledger) as fh:
            return [e for e in (json.loads(x) for x in fh if x.strip()) if not e.get("pending")]

    def calls(self, op):
        with open(os.path.join(self.s3root, "calls.log")) as fh:
            return [json.loads(x) for x in fh if op in x]

    def test_concurrent_same_bytes_reput_no_false_lock_failure_and_own_version_recorded(self):
        os.environ["FAKE_S3_RACE_REPUT"] = "same"
        code, out = self.push_s3()
        # Review MINOR-4 (test_review6): the later version is now reported by push too, non-fatally (exit 1, all recorded).
        self.assertEqual(code, 1, out)
        self.assertEqual({p["code"] for p in out["problems"]}, {"remote_new_version"})
        es = self.entries()
        self.assertTrue(es)
        # Every ledger entry names the version THIS host put (v1), never the concurrent one (v2).
        self.assertEqual({e["versionId"] for e in es}, {"v1"})
        # The HEAD after each put and the retention read-back both named that version.
        heads = [c for c in self.calls("head-object") if "--version-id" in c]
        rets = self.calls("get-object-retention")
        self.assertEqual(len(rets), len(es))
        self.assertTrue(all("--version-id" in c and c[c.index("--version-id") + 1] == "v1" for c in rets), rets[:2])
        self.assertGreaterEqual(len(heads), len(es))
        # The concurrent version is tampering: check (full) still reports it on every key.
        del os.environ["FAKE_S3_RACE_REPUT"]
        code, chk = run_mo("check", "--ledger", self.ledger, "--full", *self.S3)
        self.assertEqual(code, 1, chk)
        self.assertEqual({p["code"] for p in chk["problems"]}, {"remote_new_version"})
        self.assertEqual(chk["problemCount"], len(es))

    def test_concurrent_forged_reput_does_not_fail_the_verified_upload(self):
        os.environ["FAKE_S3_RACE_REPUT"] = "forge"
        code, out = self.push_s3()
        self.assertEqual(code, 1, out)  # review MINOR-4: remote_new_version only, non-fatal
        self.assertEqual({p["code"] for p in out["problems"]}, {"remote_new_version"})
        self.assertEqual({e["versionId"] for e in self.entries()}, {"v1"})
        # With the ledger, the pull fetches the pushed versions and the pinned snapshot is found.
        del os.environ["FAKE_S3_RACE_REPUT"]
        pulled = os.path.join(self.t, "p")
        code, out = run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertEqual(out["byVersion"], out["files"])

    def test_without_race_retention_is_read_for_the_put_version(self):
        self.assertEqual(self.push_s3()[0], 0)
        rets = self.calls("get-object-retention")
        self.assertTrue(rets)
        self.assertTrue(all(c[c.index("--version-id") + 1] == "v1" for c in rets))


class PullLedgerSkipsListingOnly(OffsiteBase):
    def put_raw(self, key, body, sha=None):
        p = os.path.join(self.t, "raw")
        with open(p, "wb") as fh:
            fh.write(body)
        args = ["aws", "--endpoint-url", "x", "s3api", "put-object", "--bucket", "teka-test-bucket", "--key", "media/teka-v2/" + key, "--body", p]
        if sha:
            args += ["--metadata", "sha256=" + sha]
        subprocess.run(args, check=True, capture_output=True)

    def test_listing_only_names_are_skipped_and_reported(self):
        code, out = run_mo("push", "--repo", self.repo, "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        import hashlib
        snap = b'{"forged": true}\n'
        self.put_raw("snapshots/20990101T000000Z.json", snap, hashlib.sha256(snap).hexdigest())  # valid digest of itself
        self.put_raw("objects/" + "e" * 64 + ".tar.age", b"x")  # no digest at all
        pulled = os.path.join(self.t, "p")
        code, out = run_mo("pull", "--to", pulled, "--expect-snapshot-sha256", self.snap_sha, "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertFalse(os.path.exists(os.path.join(pulled, "snapshots", "20990101T000000Z.json")))
        self.assertFalse(os.path.exists(os.path.join(pulled, "objects", "e" * 64 + ".tar.age")))
        self.assertEqual(out["skippedNotInLedgerCount"], 2)
        self.assertEqual(sorted(x["name"] for x in out["notices"]),
                         ["objects/" + "e" * 64 + ".tar.age", "snapshots/20990101T000000Z.json"])
        self.assertEqual({x["code"] for x in out["notices"]}, {"remote_not_in_ledger_skipped"})
        self.assertEqual(out["byVersion"], out["files"])
        # Without the ledger nothing is skipped (the listing is the only source): the digest-less object fails as before.
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p2"), "--expect-snapshot-sha256", self.snap_sha, *self.S3)
        self.assertEqual(code, 1, out)
        self.assertIn({"code": "remote_no_digest", "name": "objects/" + "e" * 64 + ".tar.age"}, out["problems"])


class DeadCodeRemoved(unittest.TestCase):
    def test_no_ident_method(self):
        self.assertFalse(hasattr(mo.S3Dest, "ident"))
        self.assertFalse(hasattr(mo.DirDest, "ident"))


if __name__ == "__main__":
    unittest.main()
