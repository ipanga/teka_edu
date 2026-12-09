"""Phase 07-D (release stream): fresh-context review of the 07-D off-site changes, MINOR-3/4/5 and NOTE-3.

MINOR-3  adoption under object lock refuses an object whose HEAD has no VersionId (adopt_no_version_id), like a put
         without one (put_no_version_id). Before: it was adopted and recorded without a version.
MINOR-4  after verify-after-put, ONE HEAD of the current version; when it is not the version the put created, a non-fatal
         remote_new_version problem (the verified version is still recorded; the snapshot is not held back).
MINOR-5  the put refusals put_no_version_id and s3_put_unparseable are exercised.
NOTE-3   pull --ledger: an "attention" field (first key of the sorted output) when names were skipped, and a FAILURE
         (pinned_snapshot_references_skipped) when the pinned snapshot needs a skipped name.

The MINOR-3/4 and NOTE-3 tests fail on the tool at 925b297 (fail-before log in the phase07d evidence dir). Synthetic data
only; the S3 destination is tests/fake_aws.py (a local STAND-IN, not OVHcloud).
Run: python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -v
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from test_offsite import OffsiteBase, run_mo  # noqa: E402


class Base(OffsiteBase):
    def push_s3(self, *extra, ledger=None):
        return run_mo("push", "--repo", self.repo, "--ledger", ledger or self.ledger, "--retain-days", "400", *extra, *self.S3)

    def entries(self, ledger=None):
        with open(ledger or self.ledger) as fh:
            return [e for e in (json.loads(x) for x in fh if x.strip()) if not e.get("pending")]


class PutRefusals(Base):
    def test_put_without_version_id_under_lock_is_refused(self):
        os.environ["FAKE_S3_UNVERSIONED"] = "1"
        code, out = self.push_s3()
        self.assertEqual((code, out.get("code")), (4, "put_no_version_id"), out)
        self.assertEqual(self.entries(), [])

    def test_put_with_unparseable_output_is_refused(self):
        os.environ["FAKE_S3_PUT_STDOUT_GARBAGE"] = "1"
        code, out = self.push_s3()
        self.assertEqual((code, out.get("code")), (4, "s3_put_unparseable"), out)
        self.assertEqual(self.entries(), [])


class AdoptionNeedsVersionUnderLock(Base):
    def test_adoption_of_object_without_version_id_is_refused(self):
        self.assertEqual(self.push_s3()[0], 0)
        # A second host state without ledger entries: every object at the destination is a candidate for ADOPTION.
        fresh = os.path.join(self.t, "fresh.ledger")
        os.environ["FAKE_S3_UNVERSIONED"] = "1"
        code, out = self.push_s3(ledger=fresh)
        self.assertEqual((code, out.get("code")), (4, "adopt_no_version_id"), out)
        self.assertEqual(self.entries(fresh), [])

    def test_adoption_with_version_id_still_works(self):
        self.assertEqual(self.push_s3()[0], 0)
        fresh = os.path.join(self.t, "fresh.ledger")
        code, out = self.push_s3(ledger=fresh)
        self.assertEqual(code, 0, out)
        self.assertTrue(all(e.get("versionId") == "v1" for e in self.entries(fresh)))


class NewVersionAfterPut(Base):
    def test_concurrent_reput_reported_non_fatally(self):
        os.environ["FAKE_S3_RACE_REPUT"] = "same"
        code, out = self.push_s3()
        self.assertEqual(code, 1, out)
        es = self.entries()
        self.assertEqual({p["code"] for p in out["problems"]}, {"remote_new_version"})
        self.assertEqual(out["problemCount"], len(es))
        # Non-fatal: every file is recorded at the version this host put, and the snapshot was NOT held back.
        self.assertEqual({e["versionId"] for e in es}, {"v1"})
        self.assertEqual(out["pushed"], len(es))
        self.assertTrue(any(e["name"].startswith("snapshots/") for e in es))

    def test_no_problem_without_race(self):
        code, out = self.push_s3()
        self.assertEqual((code, out["problemCount"]), (0, 0), out)


class PullSkippedProminentAndPinned(Base):
    def test_attention_field_and_pinned_reference_fails(self):
        self.assertEqual(self.push_s3()[0], 0)
        # A stale ledger that lost the entry of one object the pinned snapshot needs: the name is now listing-only.
        with open(self.ledger) as fh:
            lines = [x for x in fh if x.strip()]
        victim = next(json.loads(x)["name"] for x in lines if json.loads(x)["name"].startswith("objects/") and not json.loads(x).get("pending"))
        stale = os.path.join(self.t, "stale.ledger")
        with open(stale, "w") as fh:
            fh.writelines(x for x in lines if json.loads(x)["name"] != victim)
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p"), "--expect-snapshot-sha256", self.snap_sha, "--ledger", stale, *self.S3)
        self.assertEqual(code, 1, out)
        self.assertFalse(out["ok"])
        self.assertIn({"code": "pinned_snapshot_references_skipped", "name": victim}, out["problems"])
        self.assertEqual(out["skippedNotInLedgerCount"], 1)
        self.assertIn("1 name(s)", out["attention"])

    def test_no_attention_field_when_nothing_skipped(self):
        self.assertEqual(self.push_s3()[0], 0)
        code, out = run_mo("pull", "--to", os.path.join(self.t, "p"), "--expect-snapshot-sha256", self.snap_sha, "--ledger", self.ledger, *self.S3)
        self.assertEqual(code, 0, out)
        self.assertNotIn("attention", out)


if __name__ == "__main__":
    import unittest

    unittest.main()
